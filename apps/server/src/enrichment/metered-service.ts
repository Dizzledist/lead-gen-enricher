import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, MeteredCommand, ResearchSettings, type MeteredProvider } from '@businessos/core';
import { rows, scoped, sql, type Database, type Executor } from '@businessos/db';
import {
  MeteredHttp,
  MeteredApiError,
  SerpApiSearch,
  OpenmartClient,
  openmartClaims,
  type MeteredTransport,
  type SearchApi,
  type SearchHit,
} from '@businessos/providers';
import { BusinessService } from '../service';
import { pipelinePermission } from '../pipeline/store';
import { digest, researchAudit } from './store';
import type { StageContext } from './research-workflow';
type Setting = {
  provider: MeteredProvider;
  enabled: boolean;
  revision: number;
  max_requests: number;
  budget_cents: number;
  quoted_request_cents: number;
  quota_units_per_request: number;
  min_interval_ms: number;
  quota_remaining: number | null;
  quota_checked_at: string | null;
  credential_fingerprint: string | null;
  last_error: unknown;
};
type Authorization = {
  id: string;
  approved_by: string;
  max_requests: number;
  budget_cents: number;
  quoted_request_cents: number;
  quota_units_per_request: number;
};
type Receipt = {
  id: string;
  state: string;
  result: unknown;
  external_ref: Record<string, unknown>;
  error: { code?: string } | null;
  authorization_id: string;
  job_id: string;
};
const normalizedQuery = (query: string) =>
  query.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
export class MeteredService {
  private business: BusinessService;
  constructor(
    private db: Database,
    private http: MeteredTransport = new MeteredHttp(),
    private credentials: (p: MeteredProvider) => string | undefined = (p) =>
      process.env[p === 'search' ? 'SERPAPI_API_KEY' : 'OPENMART_API_KEY'],
    private fixtureMode = false,
  ) {
    this.business = new BusinessService(db);
    if (fixtureMode && (!http.fixture || process.env.NODE_ENV === 'production'))
      throw new AppError(
        'FIXTURE_REQUIRED',
        'Metered fixture mode requires an injected fixture transport outside production.',
      );
  }
  async status(actor: string, w: string) {
    await this.business.authorize(actor, w);
    return scoped(this.db, w, async (tx) => {
      const settings = await rows<Setting>(
        tx,
        sql`SELECT provider,enabled,revision,max_requests,budget_cents,quoted_request_cents,quota_units_per_request,min_interval_ms,quota_remaining,quota_checked_at,quota_usage,last_error FROM metered_provider_settings WHERE workspace_id=${w} ORDER BY provider`,
      );
      const authorizations = await rows(
        tx,
        sql`SELECT id,provider,max_requests,budget_cents,location_ids,expires_at,revoked_at,note,created_at FROM metered_authorizations WHERE workspace_id=${w} ORDER BY created_at DESC LIMIT 100`,
      );
      const usage = await rows(
        tx,
        sql`SELECT id,provider,location_id,job_id,operation,state,estimate_cents,actual_cents,quota_units,request,result,external_ref,error,created_at FROM metered_requests WHERE workspace_id=${w} ORDER BY created_at DESC LIMIT 200`,
      );
      const metrics = await rows(
        tx,
        sql`SELECT provider,count(*)::int AS requests,(count(*) FILTER(WHERE dispatched_at IS NOT NULL)+coalesce(sum((external_ref->>'readAttempts')::int),0))::int AS api_attempts,count(DISTINCT location_id)::int AS businesses,sum(estimate_cents)::int AS estimated_cents,sum(actual_cents)::int AS reported_cents,count(*) FILTER(WHERE actual_cents IS NULL)::int AS unreconciled,count(*) FILTER(WHERE state IN('failed','uncertain'))::int AS failures,sum(quota_units)::int AS reserved_quota FROM metered_requests WHERE workspace_id=${w} GROUP BY provider`,
      );
      const contributions = await rows<{ provider: string; kind: string; count: number }>(
        tx,
        sql`SELECT c.first_provider AS provider,c.kind,count(*)::int AS count FROM research_contact_contributions c JOIN research_evidence e ON e.workspace_id=c.workspace_id AND e.id=c.evidence_id WHERE c.workspace_id=${w} AND c.first_provider IN('search','openmart') AND e.review_status<>'rejected' AND e.claim->>'association' IN('business','person') GROUP BY c.first_provider,c.kind`,
      );
      const roleContributions = await rows<{ provider: string; role: string; count: number }>(
        tx,
        sql`SELECT c.first_provider AS provider,e.claim->>'role' AS role,count(*)::int AS count FROM research_contact_contributions c JOIN research_evidence e ON e.workspace_id=c.workspace_id AND e.id=c.evidence_id WHERE c.workspace_id=${w} AND c.kind='person' AND c.first_provider IN('search','openmart') AND e.review_status<>'rejected' AND e.claim->>'association' IN('business','person') AND (e.claim->>'personConfidence')::int>=85 AND (e.claim->>'roleConfidence')::int>=85 GROUP BY c.first_provider,e.claim->>'role'`,
      );
      const rejections = await rows<{ provider: string; count: number }>(
        tx,
        sql`SELECT claim->>'provider' AS provider,count(DISTINCT (location_id,lower(claim->>'value')))::int AS count FROM research_evidence WHERE workspace_id=${w} AND review_status='rejected' AND claim->>'provider' IN('search','openmart') GROUP BY claim->>'provider'`,
      );
      const websites = await rows<{ count: number }>(
        tx,
        sql`SELECT count(DISTINCT c.location_id)::int AS count FROM website_candidates c JOIN store_locations l ON l.workspace_id=c.workspace_id AND l.id=c.location_id JOIN lead_corrections k ON k.workspace_id=c.workspace_id AND k.location_id=c.location_id AND k.field='website' WHERE c.workspace_id=${w} AND c.origin='search-index' AND c.state='approved' AND l.website=c.url AND k.value=c.url AND k.value IS DISTINCT FROM k.original_value`,
      );
      return {
        providers: (['search', 'openmart'] as const).map((provider) => ({
          provider,
          credentialsConfigured: !!this.credentials(provider),
          settings: settings.find((s) => s.provider === provider) ?? null,
        })),
        authorizations,
        usage,
        metrics: metrics.map((m) => {
          const emails =
            contributions.find((c) => c.provider === m.provider && c.kind === 'email')?.count ?? 0;
          const people =
            contributions.find((c) => c.provider === m.provider && c.kind === 'person')?.count ?? 0;
          return {
            ...m,
            new_emails: emails,
            new_people: people,
            new_owners:
              roleContributions.find((r) => r.provider === m.provider && r.role === 'owner')
                ?.count ?? 0,
            new_buyers:
              roleContributions.find((r) => r.provider === m.provider && r.role === 'buyer')
                ?.count ?? 0,
            unique_contributions: emails + people,
            rejected_claims: rejections.find((r) => r.provider === m.provider)?.count ?? 0,
            new_websites: m.provider === 'search' ? (websites[0]?.count ?? 0) : 0,
            estimated_cost_per_useful_contact_cents:
              emails + people ? Number(m.estimated_cents) / (emails + people) : null,
          };
        }),
        window: 200,
      };
    });
  }
  async command(actor: string, w: string, input: unknown) {
    await this.business.authorize(actor, w, 'sources:manage');
    const v = MeteredCommand.parse(input);
    if (v.action === 'test') return this.test(actor, w, v.provider);
    return scoped(this.db, w, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${w + ':metered:' + v.provider}))`,
      );
      const [old] = await rows<Setting>(
        tx,
        sql`SELECT * FROM metered_provider_settings WHERE workspace_id=${w} AND provider=${v.provider} FOR UPDATE`,
      );
      if (v.action === 'configure') {
        if ((old?.revision ?? 0) !== v.revision)
          throw new AppError(
            'SETTINGS_CONFLICT',
            'Provider settings changed; reload before saving.',
            409,
          );
        await tx.execute(
          sql`INSERT INTO metered_provider_settings(workspace_id,provider,enabled,max_requests,budget_cents,quoted_request_cents,quota_units_per_request,min_interval_ms,access_reviewed,updated_by) VALUES(${w},${v.provider},${v.enabled},${v.maxRequests},${v.budgetCents},${v.quotedRequestCents},${v.quotaUnitsPerRequest},${v.minIntervalMs},true,${actor}) ON CONFLICT(workspace_id,provider) DO UPDATE SET enabled=excluded.enabled,revision=metered_provider_settings.revision+1,max_requests=excluded.max_requests,budget_cents=excluded.budget_cents,quoted_request_cents=excluded.quoted_request_cents,quota_units_per_request=excluded.quota_units_per_request,min_interval_ms=excluded.min_interval_ms,access_reviewed=true,updated_by=excluded.updated_by,updated_at=now()`,
        );
        const [saved] = await rows<{ settings: unknown }>(
          tx,
          sql`SELECT settings FROM research_settings WHERE workspace_id=${w} FOR UPDATE`,
        );
        const settings = ResearchSettings.parse(saved?.settings ?? {});
        settings.enabled = settings.enabled.filter((p) => p !== v.provider);
        if (v.enabled) settings.enabled.push(v.provider);
        await tx.execute(
          sql`INSERT INTO research_settings(workspace_id,settings,updated_by) VALUES(${w},${JSON.stringify(settings)}::jsonb,${actor}) ON CONFLICT(workspace_id) DO UPDATE SET settings=excluded.settings,revision=research_settings.revision+1,updated_by=excluded.updated_by,updated_at=now()`,
        );
        await researchAudit(tx, w, actor, 'metered.configured', v.provider, v);
        return { ok: true, enabled: v.enabled, liveReady: false };
      }
      if (!old) throw new AppError('PROVIDER_NOT_CONFIGURED', 'Save provider limits first.', 422);
      if (v.action === 'revoke') {
        const changed = await rows(
          tx,
          sql`UPDATE metered_authorizations SET revoked_at=now() WHERE workspace_id=${w} AND provider=${v.provider} AND id=${v.approvalId} RETURNING id`,
        );
        if (!changed.length) throw new AppError('NOT_FOUND', 'Provider approval not found.', 404);
        await researchAudit(tx, w, actor, 'metered.revoked', v.approvalId, {});
        return { ok: true };
      }
      if (!this.credentials(v.provider))
        throw new AppError(
          'PROVIDER_NOT_CONFIGURED',
          'Configure the server-side key before approving metered use.',
          422,
        );
      if (!old.enabled)
        throw new AppError(
          'PROVIDER_DISABLED',
          'Deliberately enable the provider before approval.',
          422,
        );
      if (
        !old.quota_checked_at ||
        Date.now() - Date.parse(old.quota_checked_at) > 3600000 ||
        old.credential_fingerprint !== digest(this.credentials(v.provider))
      )
        throw new AppError(
          'QUOTA_UNKNOWN',
          'Test this credential connection and quota before approval.',
          422,
        );
      if ((old.quota_remaining ?? 0) < old.quota_units_per_request)
        throw new AppError('QUOTA_EXHAUSTED', 'Checked provider quota is exhausted.', 422);
      if (v.maxRequests > old.max_requests || v.budgetCents > old.budget_cents)
        throw new AppError('BUDGET_LIMIT', 'Approval exceeds configured provider limits.', 422);
      if (v.locationIds.length) {
        const found = await rows(
          tx,
          sql`SELECT id FROM store_locations WHERE workspace_id=${w} AND id IN(SELECT jsonb_array_elements_text(${JSON.stringify(v.locationIds)}::jsonb)) AND (${this.fixtureMode} OR is_example=false) AND merged_into_id IS NULL`,
        );
        if (found.length !== new Set(v.locationIds).size)
          throw new AppError(
            'SCOPE_INVALID',
            'Approval contains unavailable or EXAMPLE locations.',
            422,
          );
      }
      const id = randomUUID();
      await tx.execute(
        sql`INSERT INTO metered_authorizations(id,workspace_id,provider,approved_by,max_requests,budget_cents,quoted_request_cents,quota_units_per_request,location_ids,expires_at,note) VALUES(${id},${w},${v.provider},${actor},${v.maxRequests},${v.budgetCents},${old.quoted_request_cents},${old.quota_units_per_request},${JSON.stringify([...new Set(v.locationIds)])}::jsonb,now()+${v.hours}*interval '1 hour',${v.note})`,
      );
      await researchAudit(tx, w, actor, 'metered.approved', id, {
        ...v,
        quotedRequestCents: old.quoted_request_cents,
      });
      return { id, ok: true };
    });
  }
  private async test(actor: string, w: string, p: MeteredProvider) {
    const credential = this.credentials(p);
    if (!credential) {
      await scoped(this.db, w, (tx) =>
        tx.execute(
          sql`UPDATE metered_provider_settings SET last_error='{"code":"PROVIDER_NOT_CONFIGURED","message":"Server credential is absent; no provider request made."}'::jsonb,quota_checked_at=NULL WHERE workspace_id=${w} AND provider=${p}`,
        ),
      );
      throw new AppError(
        'PROVIDER_NOT_CONFIGURED',
        'Server-side ' +
          (p === 'search' ? 'SERPAPI_API_KEY' : 'OPENMART_API_KEY') +
          ' is absent. No provider request was made.',
        422,
      );
    }
    const started = new Date().toISOString();
    try {
      const account =
        p === 'search'
          ? z
              .object({
                total_searches_left: z.number().int().nonnegative(),
                this_month_usage: z.number().int().nonnegative().optional(),
              })
              .parse(
                await this.http.json('search', '/account.json', {
                  credential,
                  signal: AbortSignal.timeout(20000),
                }),
              )
          : await new OpenmartClient(credential, this.http).account(AbortSignal.timeout(20000));
      const remaining =
        'total_searches_left' in account ? account.total_searches_left : account.balance;
      const usage = 'this_month_usage' in account ? (account.this_month_usage ?? null) : null;
      await scoped(this.db, w, async (tx) => {
        await tx.execute(
          sql`UPDATE metered_provider_settings SET quota_remaining=${remaining},quota_usage=${usage},quota_checked_at=${started}::timestamptz,credential_fingerprint=${digest(credential)},last_error=NULL WHERE workspace_id=${w} AND provider=${p}`,
        );
        await researchAudit(tx, w, actor, 'metered.connection_tested', p, { remaining });
      });
      return {
        ok: true,
        remaining,
        usage,
        quotaUnit: p === 'search' ? 'searches' : 'provider credits',
        checkedAt: started,
      };
    } catch (error) {
      const code = error instanceof AppError ? error.code : 'PROVIDER_CONNECTION_FAILED';
      await scoped(this.db, w, (tx) =>
        tx.execute(
          sql`UPDATE metered_provider_settings SET last_error=${JSON.stringify({ code, message: 'Connection test failed. No credential or provider body is exposed.' })}::jsonb,quota_checked_at=NULL WHERE workspace_id=${w} AND provider=${p}`,
        ),
      );
      throw new AppError(
        code,
        'Provider connection test failed; check credentials, access and provider availability.',
        502,
      );
    }
  }
  search(ctx: StageContext): SearchApi | undefined {
    if ((ctx.location.is_example && !this.fixtureMode) || !this.credentials('search'))
      return undefined;
    return {
      metered: true,
      search: async (query, signal) => {
        const input = {
          query: normalizedQuery(query),
          engine: 'google',
          gl: 'us',
          hl: 'en',
          num: 10,
        };
        const result = await this.execute(ctx, 'search', 'search', input, async () => {
          const client = new SerpApiSearch(
            this.credentials('search'),
            { enabled: true, approvedCents: 1, spentCents: 0, requests: 0, maxRequests: 1 },
            this.http,
            (operation) => operation(),
          );
          return {
            hits: await client.search(query, signal),
            retrievedAt: new Date().toISOString(),
          };
        });
        return z
          .object({
            hits: z.array(
              z.object({ url: z.string().url(), title: z.string(), snippet: z.string() }),
            ),
            retrievedAt: z.string(),
          })
          .parse(result).hits as SearchHit[];
      },
    };
  }
  async execute(
    ctx: StageContext,
    p: MeteredProvider,
    operation: string,
    input: unknown,
    run: (
      receipt: Receipt,
      checkpoint: (ref: Record<string, unknown>) => Promise<void>,
    ) => Promise<unknown>,
  ) {
    const w = ctx.workspaceId,
      credential = this.credentials(p);
    if (!credential)
      throw new AppError('PROVIDER_NOT_CONFIGURED', 'Provider credentials are absent.', 422);
    if (ctx.location.is_example && !this.fixtureMode)
      throw new AppError(
        'EXAMPLE_PAID_DENIED',
        'Live providers cannot process EXAMPLE locations.',
        403,
      );
    if (JSON.stringify(input).includes(credential))
      throw new AppError(
        'SENSITIVE_PROVIDER_INPUT',
        'A credential-like value was detected in research input; nothing was persisted.',
        422,
      );
    const cacheKey = digest({
      provider: p,
      operation,
      input,
      credential: digest(credential),
      version: 1,
    });
    const reserve = (): Promise<{ receipt: Receipt; cached: boolean; approvalId?: string }> =>
      scoped(this.db, w, async (tx) => {
        await ctx.active(tx);
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${w + ':metered:' + p}))`);
        const [setting] = await rows<Setting>(
          tx,
          sql`SELECT * FROM metered_provider_settings WHERE workspace_id=${w} AND provider=${p} FOR UPDATE`,
        );
        if (!setting?.enabled)
          throw new AppError(
            'PROVIDER_DISABLED',
            'Provider is not enabled by an administrator.',
            403,
          );
        const [previous] = await rows<Receipt>(
          tx,
          sql`SELECT * FROM metered_requests WHERE workspace_id=${w} AND provider=${p} AND cache_key=${cacheKey} ORDER BY created_at DESC LIMIT 1`,
        );
        if (previous?.state === 'success') {
          const fresh = await rows(
            tx,
            sql`SELECT id FROM metered_requests WHERE workspace_id=${w} AND id=${previous.id} AND (cache_until>now() OR job_id=${ctx.jobId})`,
          );
          if (fresh.length) return { receipt: previous, cached: true };
        }
        if (
          previous?.state === 'uncertain' ||
          (previous?.state === 'reserved' && !previous.external_ref.batchId)
        )
          throw new AppError(
            'PROVIDER_OUTCOME_UNKNOWN',
            'An earlier request has an uncertain/in-flight outcome. Automatic repeat spending is blocked.',
            409,
          );
        if (previous?.state === 'failed') {
          const [cooldown] = await rows(
            tx,
            sql`SELECT id FROM metered_requests WHERE workspace_id=${w} AND id=${previous.id} AND (cache_until>now() OR job_id=${ctx.jobId})`,
          );
          if (cooldown)
            throw new AppError(
              'PROVIDER_COOLDOWN',
              'A prior failure is cooling down; unchanged paid lookups are not repeated.',
              429,
            );
        }
        const [authorization] = await rows<Authorization>(
          tx,
          sql`SELECT * FROM metered_authorizations WHERE workspace_id=${w} AND provider=${p} AND revoked_at IS NULL AND expires_at>now() AND quoted_request_cents=${setting.quoted_request_cents} AND quota_units_per_request=${setting.quota_units_per_request} AND (location_ids='[]'::jsonb OR location_ids @> ${JSON.stringify([ctx.location.id])}::jsonb) ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        );
        if (!authorization)
          throw new AppError(
            'METERED_APPROVAL_REQUIRED',
            'A current bounded administrator approval is required.',
            403,
          );
        await pipelinePermission(tx, w, authorization.approved_by, 'sources:manage');
        if (previous?.state === 'reserved' && previous.external_ref.batchId)
          return { receipt: previous, cached: false, approvalId: authorization.id };
        if (
          !setting.quota_checked_at ||
          Date.now() - Date.parse(setting.quota_checked_at) > 3600000 ||
          setting.credential_fingerprint !== digest(credential)
        )
          throw new AppError(
            'QUOTA_UNKNOWN',
            'Refresh the credential quota check before metered research.',
            422,
          );
        const [usage] = await rows<{
          requests: number;
          cost: number;
          approval_requests: number;
          approval_cost: number;
          quota: number;
        }>(
          tx,
          sql`SELECT count(*)::int AS requests,coalesce(sum(estimate_cents),0)::int AS cost,count(*) FILTER(WHERE authorization_id=${authorization.id})::int AS approval_requests,coalesce(sum(estimate_cents) FILTER(WHERE authorization_id=${authorization.id}),0)::int AS approval_cost,coalesce(sum(quota_units) FILTER(WHERE created_at>=${setting.quota_checked_at}::timestamptz),0)::int AS quota FROM metered_requests WHERE workspace_id=${w} AND provider=${p}`,
        );
        if (
          usage.requests >= setting.max_requests ||
          usage.approval_requests >= authorization.max_requests ||
          usage.cost + setting.quoted_request_cents > setting.budget_cents ||
          usage.approval_cost + setting.quoted_request_cents > authorization.budget_cents
        )
          throw new AppError(
            'BUDGET_LIMIT',
            'Metered request or monetary reservation limit reached.',
            422,
          );
        if ((setting.quota_remaining ?? 0) - usage.quota < setting.quota_units_per_request)
          throw new AppError('QUOTA_EXHAUSTED', 'Insufficient checked provider quota.', 422);
        if (p === 'search') {
          const [jobUsage] = await rows<{ count: number }>(
            tx,
            sql`SELECT count(*)::int AS count FROM metered_requests WHERE workspace_id=${w} AND provider='search' AND job_id=${ctx.jobId}`,
          );
          if (jobUsage.count >= ctx.settings.maxSearches)
            throw new AppError(
              'BUDGET_LIMIT',
              'The shared per-business search-query limit was reached.',
              422,
            );
        }
        const ready = await rows(
          tx,
          sql`UPDATE metered_provider_settings SET next_request_at=now()+min_interval_ms*interval '1 millisecond' WHERE workspace_id=${w} AND provider=${p} AND next_request_at<=now() RETURNING provider`,
        );
        if (!ready.length)
          throw new AppError(
            'PROVIDER_RATE_LIMIT',
            'Provider pacing limit reached; retry later without repeated spending.',
            429,
          );
        const id = randomUUID();
        const [receipt] = await rows<Receipt>(
          tx,
          sql`INSERT INTO metered_requests(id,workspace_id,provider,authorization_id,job_id,location_id,request_key,cache_key,operation,state,estimate_cents,quota_units,request) VALUES(${id},${w},${p},${authorization.id},${ctx.jobId},${ctx.location.id},${digest({ cacheKey, jobId: ctx.jobId })},${cacheKey},${operation},'reserved',${setting.quoted_request_cents},${setting.quota_units_per_request},${JSON.stringify(input)}::jsonb) RETURNING *`,
        );
        await researchAudit(tx, w, authorization.approved_by, 'metered.reserved', id, {
          provider: p,
          jobId: ctx.jobId,
          estimatedCents: setting.quoted_request_cents,
        });
        return { receipt, cached: false, approvalId: authorization.id };
      });
    let claim: Awaited<ReturnType<typeof reserve>>;
    for (;;) {
      ctx.signal.throwIfAborted();
      try {
        claim = await reserve();
        break;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== 'PROVIDER_RATE_LIMIT') throw error;
        await new Promise<void>((resolve, reject) => {
          const done = () => {
            ctx.signal.removeEventListener('abort', abort);
            resolve();
          };
          const timer = setTimeout(done, 200);
          const abort = () => {
            clearTimeout(timer);
            reject(ctx.signal.reason);
          };
          ctx.signal.addEventListener('abort', abort, { once: true });
        });
      }
    }
    if (claim.cached) return claim.receipt.result;
    const checkpoint = async (ref: Record<string, unknown>) => {
      if (JSON.stringify(ref).includes(credential))
        throw new AppError(
          'PROVIDER_SECRET_IN_RESPONSE',
          'Provider response contained sensitive credential data; it was not retained.',
          502,
        );
      await scoped(this.db, w, (tx) =>
        tx.execute(
          sql`UPDATE metered_requests SET external_ref=external_ref||${JSON.stringify(ref)}::jsonb,updated_at=now() WHERE workspace_id=${w} AND id=${claim.receipt.id} AND state='reserved'`,
        ),
      );
    };
    try {
      // Logical website/host request budget is separate from the monetary reservation.
      await ctx.beforeRequest(p === 'search' ? 'serpapi.com' : 'api.openmart.ai');
      await scoped(this.db, w, async (tx) => {
        await ctx.active(tx);
        if (this.credentials(p) !== credential)
          throw new AppError(
            'METERED_APPROVAL_REQUIRED',
            'Provider credentials changed before dispatch. Test the new connection first.',
            403,
          );
        const allowed = await rows<{ approved_by: string }>(
          tx,
          sql`SELECT a.approved_by FROM metered_authorizations a JOIN metered_provider_settings s ON s.workspace_id=a.workspace_id AND s.provider=a.provider WHERE a.workspace_id=${w} AND a.id=${claim.approvalId!} AND a.revoked_at IS NULL AND a.expires_at>now() AND s.enabled=true AND a.quoted_request_cents=s.quoted_request_cents AND a.quota_units_per_request=s.quota_units_per_request`,
        );
        if (!allowed.length)
          throw new AppError(
            'METERED_APPROVAL_REQUIRED',
            'Approval or provider settings changed before dispatch. No request was sent.',
            403,
          );
        await pipelinePermission(tx, w, allowed[0].approved_by, 'sources:manage');
        await tx.execute(
          sql`UPDATE metered_requests SET dispatched_at=coalesce(dispatched_at,now()) WHERE workspace_id=${w} AND id=${claim.receipt.id}`,
        );
      });
      const result = await run(claim.receipt, checkpoint);
      if (JSON.stringify(result).includes(credential))
        throw new AppError(
          'PROVIDER_SECRET_IN_RESPONSE',
          'Provider response contained sensitive credential data; it was not retained.',
          502,
        );
      await scoped(this.db, w, (tx) =>
        tx.execute(
          sql`UPDATE metered_requests SET state='success',result=${JSON.stringify(result)}::jsonb,updated_at=now() WHERE workspace_id=${w} AND id=${claim.receipt.id}`,
        ),
      );
      return result;
    } catch (error) {
      const code =
        error instanceof Error && 'code' in error && typeof error.code === 'string'
          ? error.code
          : 'PROVIDER_OUTCOME_UNKNOWN';
      const pending = code === 'PROVIDER_PENDING';
      const definite =
        error instanceof MeteredApiError &&
        [400, 401, 402, 403, 404, 422, 429].includes(error.httpStatus);
      const beforeDispatch = [
        'BUDGET_LIMIT',
        'PROVIDER_RATE_LIMIT',
        'METERED_APPROVAL_REQUIRED',
        'WORKSPACE_FORBIDDEN',
        'LEASE_LOST',
      ].includes(code);
      const state = pending ? 'reserved' : definite || beforeDispatch ? 'failed' : 'uncertain';
      await scoped(this.db, w, async (tx) => {
        await tx.execute(
          sql`UPDATE metered_requests SET state=${state},error=${JSON.stringify({ code, message: 'Provider operation did not complete. Reservation retained; no automatic duplicate submission.' })}::jsonb,cache_until=now()+${error instanceof MeteredApiError ? error.retryAfterSeconds : 60}*interval '1 second',updated_at=now() WHERE workspace_id=${w} AND id=${claim.receipt.id}`,
        );
        await tx.execute(
          sql`UPDATE metered_provider_settings SET last_error=${JSON.stringify({ code })}::jsonb WHERE workspace_id=${w} AND provider=${p}`,
        );
      });
      throw error;
    }
  }
  async openmart(ctx: StageContext) {
    const website = ctx.location.website;
    if (!website)
      throw new AppError(
        'WEBSITE_REQUIRED',
        'A supported domain is needed for targeted Openmart research.',
        422,
      );
    const domain = new URL(website).hostname.replace(/^www\./, ''),
      title = ctx.requestedFields?.includes('buyer')
        ? 'Owner or Purchasing Manager'
        : 'Owner or General Manager';
    const client = new OpenmartClient(this.credentials('openmart') ?? '', this.http);
    const result = await this.execute(
      ctx,
      'openmart',
      'find_people',
      {
        domain,
        name: ctx.location.name,
        city: ctx.location.city,
        state: ctx.location.state,
        title,
        max_k: 1,
      },
      async (receipt, checkpoint) => {
        let batchId = String(receipt.external_ref.batchId ?? '');
        if (!batchId) {
          const submitted = await client.submit(
            {
              domain,
              name: ctx.location.name,
              city: ctx.location.city,
              state: ctx.location.state,
              title,
              trackingId: receipt.id,
            },
            ctx.signal,
          );
          batchId = submitted.batch_id;
          await checkpoint({ batchId });
        }
        const beforeRead = async () => {
          await ctx.beforeRequest('api.openmart.ai');
          await scoped(this.db, ctx.workspaceId, (tx) =>
            tx.execute(
              sql`UPDATE metered_requests SET external_ref=jsonb_set(external_ref,'{readAttempts}',to_jsonb(coalesce((external_ref->>'readAttempts')::int,0)+1)) WHERE workspace_id=${ctx.workspaceId} AND id=${receipt.id}`,
            ),
          );
        };
        await beforeRead();
        if (!(await client.status(batchId, ctx.signal)).batch_ready)
          throw new AppError(
            'PROVIDER_PENDING',
            'Openmart task is still processing; saved batch will be resumed without resubmission.',
            409,
          );
        await beforeRead();
        const tasks = await client.tasks(batchId, ctx.signal);
        const results = [];
        for (const task of tasks.slice(0, 1)) {
          await beforeRead();
          results.push(await client.result(task, ctx.signal));
        }
        return { results, batchId };
      },
    );
    const validated = z
      .object({ results: z.array(z.unknown()), batchId: z.string() })
      .parse(result);
    return validated.results.flatMap((r) =>
      openmartClaims(r as Awaited<ReturnType<OpenmartClient['result']>>, this.fixtureMode),
    );
  }
}

// Selection is checked again at dispatch. An environment key alone is insufficient.
export async function availableMetered(tx: Executor, w: string) {
  const configured = await rows<{ provider: MeteredProvider; credential_fingerprint: string }>(
    tx,
    sql`SELECT s.provider,s.credential_fingerprint FROM metered_provider_settings s WHERE s.workspace_id=${w} AND s.enabled=true AND s.quota_remaining>0 AND s.quota_checked_at>now()-interval '1 hour' AND EXISTS(SELECT 1 FROM metered_authorizations a WHERE a.workspace_id=${w} AND a.provider=s.provider AND a.revoked_at IS NULL AND a.expires_at>now())`,
  );
  return configured.filter((p) => {
    const key = process.env[p.provider === 'search' ? 'SERPAPI_API_KEY' : 'OPENMART_API_KEY'];
    return !!key && p.credential_fingerprint === digest(key);
  });
}
