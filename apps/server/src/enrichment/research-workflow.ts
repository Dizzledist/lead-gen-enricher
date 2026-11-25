import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  canonicalDomain,
  DatasetRecord,
  ResearchClaim,
  ResearchPage as ResearchPageSchema,
  classifyResearchFailure,
  fieldCoverage,
  matchBusiness,
  type ProviderId,
  type ResearchSettings,
  type ResearchPage,
  type BusinessMatchInput,
} from '@businessos/core';
import {
  datasetClaims,
  providerDefinitions,
  researchQueries,
  corroborateSearchPage,
  SearchHit,
  SourceError,
  type SearchApi,
  type WebsiteOptions,
} from '@businessos/providers';
import { rows, scoped, sql, type Database, type Executor } from '@businessos/db';
import {
  researchWithHarness,
  ClaimOutput,
  WebsiteOutput,
} from '../../../../packages/agents/src/enrichment';
import { type AgentDefinition } from '@businessos/agents';
import { digest, persistClaims, savePage } from './store';
import { availableMetered } from './metered-service';
export type ResearchLocation = BusinessMatchInput & {
  id: string;
  company_id: string;
  is_example: boolean;
};
export type StageContext = {
  db: Database;
  workspaceId: string;
  jobId: string;
  location: ResearchLocation;
  signal: AbortSignal;
  settings: ResearchSettings;
  active: (tx: Executor) => Promise<void>;
  grant: (agent: string, tool: string) => Promise<{ agent: AgentDefinition; tools: string[] }>;
  website: (
    options: WebsiteOptions,
  ) => Promise<{ pages: ResearchPage[]; requests: number; limited: boolean; remaining: string[] }>;
  beforeRequest: (host: string) => Promise<void>;
  search?: SearchApi;
  commercial?: (context: StageContext) => Promise<ResearchClaim[]>;
  fixtures?: boolean;
  requestedFields?: string[];
  phoneChecks?: boolean;
  pendingProviders?: string[];
};
export async function resolvedFields(
  tx: Executor,
  workspaceId: string,
  locationId: string,
  settings: ResearchSettings,
) {
  const emails = await rows<{
    association: string;
    role: string;
    business_confidence: number;
    person_confidence: number;
    contact_confidence: number;
    email_business_confidence: number;
  }>(
    tx,
    sql`SELECT e.*,c.role FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=${locationId} AND e.review_status<>'rejected' AND c.review_status<>'rejected' AND e.deliverability<>'invalid'`,
  );
  const people = await rows<{
    name: string;
    role: string;
    identity_confidence: number;
    role_confidence: number;
  }>(
    tx,
    sql`SELECT name,role,identity_confidence,role_confidence FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${locationId} AND name IS NOT NULL AND review_status<>'rejected'`,
  );
  return {
    business_email: emails.some(
      (e) =>
        e.association === 'business' &&
        e.business_confidence >= settings.thresholds.business_email &&
        e.email_business_confidence >= settings.thresholds.business_email,
    ),
    owner: people.some(
      (p) =>
        p.role === 'owner' &&
        p.identity_confidence >= settings.thresholds.owner &&
        p.role_confidence >= settings.thresholds.owner,
    ),
    buyer: people.some(
      (p) =>
        p.role === 'buyer' &&
        p.identity_confidence >= settings.thresholds.buyer &&
        p.role_confidence >= settings.thresholds.buyer,
    ),
    manager: people.some(
      (p) => p.role === 'manager' && p.identity_confidence >= 75 && p.role_confidence >= 75,
    ),
    owner_email: emails.some(
      (e) =>
        ['owner', 'buyer', 'manager'].includes(e.role) &&
        e.association === 'person' &&
        Math.min(e.business_confidence, e.person_confidence, e.contact_confidence) >=
          settings.thresholds.owner_email,
    ),
    conflicting: people.filter((p) => p.role === 'owner').length > 1,
    people,
    emails,
  };
}
export async function processResearchStages(providers: ProviderId[], ctx: StageContext) {
  if (ctx.requestedFields?.length === 0) return;
  const { db, workspaceId, jobId, location, signal, settings } = ctx;
  for (const provider of providers) {
    if (['website', 'verification'].includes(provider) || !settings.enabled.includes(provider))
      continue;
    signal.throwIfAborted();
    const finished = await scoped(db, workspaceId, (tx) =>
      rows(
        tx,
        sql`SELECT id FROM research_provider_runs WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND provider=${provider} AND state IN('success','cached','unconfigured','disabled') LIMIT 1`,
      ),
    );
    if (finished.length) continue;
    const resolved = await scoped(db, workspaceId, (tx) =>
      resolvedFields(tx, workspaceId, location.id, settings),
    );
    const goals = ctx.requestedFields ?? [
      'business_email',
      'owner',
      'manager',
      'buyer',
      'owner_email',
    ];
    if (
      goals.every(
        (field) =>
          Boolean(resolved[field as keyof typeof resolved]) &&
          !(field === 'owner' && resolved.conflicting),
      )
    )
      continue;
    const records = await scoped(db, workspaceId, (tx) =>
      rows<{ id: string; record: unknown; content_hash: string }>(
        tx,
        sql`SELECT r.id,r.record,d.content_hash FROM research_dataset_records r JOIN research_datasets d ON d.id=r.dataset_id AND d.workspace_id=r.workspace_id WHERE r.workspace_id=${workspaceId} AND r.state=${location.state} AND coalesce(r.record->>'isExample','false')=${location.is_example ? 'true' : 'false'} AND d.provider=${provider} ORDER BY r.created_at DESC,r.id LIMIT 500`,
      ),
    );
    const hash = digest({
        provider,
        location,
        inputs: records.map((r) => r.content_hash),
        goals:
          provider === 'search' || provider === 'openmart'
            ? goals.filter((field) => !resolved[field as keyof typeof resolved])
            : undefined,
        knownPeople: provider === 'search' ? resolved.people.map((p) => p.name).sort() : undefined,
        version: 1,
      }),
      runId = randomUUID();
    const completed = await scoped(db, workspaceId, (tx) =>
      rows(
        tx,
        sql`SELECT id FROM research_provider_runs WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND provider=${provider} AND input_hash=${hash} AND state IN ('success','cached','unconfigured','disabled')`,
      ),
    );
    if (completed.length) continue;
    await scoped(db, workspaceId, async (tx) => {
      await ctx.active(tx);
      await tx.execute(
        sql`INSERT INTO research_provider_runs(id,workspace_id,job_id,location_id,provider,input_hash,state) VALUES(${runId},${workspaceId},${jobId},${location.id},${provider},${hash},'running') ON CONFLICT(workspace_id,job_id,provider,input_hash) DO UPDATE SET state='running',error=NULL`,
      );
    });
    try {
      let claims: ResearchClaim[] = [],
        state = 'success',
        reviewed = 0,
        limitReason: string | undefined;
      const [cached] = await scoped(db, workspaceId, (tx) =>
        rows<{ result: { claims: ResearchClaim[]; limitReason?: string }; status: string }>(
          tx,
          sql`SELECT result,status FROM research_attempts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND provider=${provider} AND input_hash=${hash} AND retry_after>now()`,
        ),
      );
      if (cached) {
        claims = cached.result.claims ?? [];
        limitReason = cached.result.limitReason;
        state = cached.status === 'success' ? 'cached' : cached.status;
      } else if (provider === 'search') {
        if (!ctx.search || (location.is_example && !ctx.fixtures)) state = 'disabled';
        else {
          const grant = await ctx.grant('dizzle-search', 'research.search');
          const websiteGrant = await ctx.grant('dizzle-website', 'research.website');
          const input = {
            workspaceId,
            locationId: location.id,
            name: location.name,
            city: location.city,
            state: location.state,
            website: location.website,
            phone: location.phone,
            address: location.address,
            missingFields: Object.entries(resolved)
              .filter(
                ([k, v]) =>
                  v === false && (!ctx.requestedFields || ctx.requestedFields.includes(k)),
              )
              .map(([k]) => k),
            inputHash: hash,
            budgetCents: 0,
            personName: (
              await scoped(db, workspaceId, (tx) =>
                rows<{ name: string }>(
                  tx,
                  sql`SELECT name FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND role IN('owner','manager','buyer') AND name IS NOT NULL AND review_status<>'rejected' ORDER BY identity_confidence DESC LIMIT 1`,
                ),
              )
            )[0]?.name,
          };
          const allHits: SearchHit[] = [];
          for (const query of researchQueries(input).slice(0, settings.maxSearches)) {
            const queryHash = digest({ query, provider: 'search-query', version: 2 });
            const [saved] = await scoped(db, workspaceId, (tx) =>
              rows<{ result: { hits: SearchHit[] } }>(
                tx,
                sql`SELECT result FROM research_attempts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND provider='search-query' AND input_hash=${queryHash} AND retry_after>now()`,
              ),
            );
            let hits: SearchHit[];
            try {
              hits =
                saved?.result.hits ??
                (await researchWithHarness(
                  'research.search',
                  { locationId: location.id, query },
                  z.array(SearchHit).max(100),
                  async () => {
                    if (ctx.fixtures && !ctx.search!.metered)
                      await ctx.beforeRequest('serpapi.com');
                    return ctx.search!.search(query, signal);
                  },
                  grant,
                  workspaceId,
                  signal,
                ));
            } catch (error) {
              signal.throwIfAborted();
              if (
                !(error instanceof AppError) ||
                !['BUDGET_LIMIT', 'QUOTA_EXHAUSTED'].includes(error.code)
              )
                throw error;
              state = 'limited';
              limitReason = error.code;
              break;
            }
            if (!saved)
              await scoped(db, workspaceId, async (tx) => {
                await ctx.active(tx);
                await tx.execute(
                  sql`INSERT INTO research_attempts(id,workspace_id,location_id,provider,input_hash,status,result) VALUES(${randomUUID()},${workspaceId},${location.id},'search-query',${queryHash},'success',${JSON.stringify({ query, hits })}::jsonb) ON CONFLICT DO NOTHING`,
                );
              });
            allHits.push(...hits);
          }
          if (state === 'limited') {
            // Website recovery and contact research share the same query allowance.
            // Its completed queries remain useful without another provider dispatch.
            const completedQueries = await scoped(db, workspaceId, (tx) =>
              rows<{ result: { hits: SearchHit[] } }>(
                tx,
                sql`SELECT result FROM research_attempts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND provider='search-query' AND status='success' AND retry_after>now() ORDER BY attempted_at DESC LIMIT ${settings.maxSearches}`,
              ),
            );
            for (const query of completedQueries)
              allHits.push(...z.array(SearchHit).max(100).parse(query.result.hits));
          }
          for (const hit of [...new Map(allHits.map((h) => [h.url, h])).values()].slice(
            0,
            settings.maxResults,
          )) {
            let pageResult;
            try {
              pageResult = await researchWithHarness(
                'research.website',
                { locationId: location.id, website: hit.url },
                WebsiteOutput,
                () =>
                  ctx.website({
                    website: hit.url,
                    maxPages: 2,
                    signal,
                    beforeRequest: ctx.beforeRequest,
                    allowRendering: settings.allowRendering,
                    maxRetries: settings.maxRetries,
                  }),
                websiteGrant,
                workspaceId,
                signal,
              );
            } catch (error) {
              signal.throwIfAborted();
              if (error instanceof AppError && error.code === 'BUDGET_LIMIT') {
                state = 'limited';
                limitReason = error.code;
                break;
              }
              if (!(error instanceof SourceError)) throw error;
              const diagnostic = classifyResearchFailure(error);
              pageResult = {
                pages: [
                  ResearchPageSchema.parse({
                    url: hit.url,
                    title: hit.title,
                    status: /SOURCE_BLOCKED|ROBOTS|TERMS|ACCESS/.test(diagnostic.code)
                      ? 'restricted'
                      : 'failed',
                    error: diagnostic.code + ': ' + diagnostic.message,
                    retrievedAt: new Date().toISOString(),
                    hash: '',
                    claims: [],
                    links: [],
                    depth: 0,
                    bytes: 0,
                    failureCategory: diagnostic.category,
                    retryEligible: diagnostic.retryable,
                  }),
                ],
                requests: 0,
                limited: false,
                remaining: [],
              };
            }
            reviewed++;
            for (const page of pageResult.pages) {
              await scoped(db, workspaceId, async (tx) => {
                await ctx.active(tx);
                await savePage(tx, workspaceId, jobId, location.id, page);
              });
              if (page.status !== 'success') continue;
              const matched = corroborateSearchPage(
                location,
                page.identityText ?? '',
                page.url,
                ctx.fixtures,
              );
              claims.push(
                ...page.claims.map((c) => {
                  const publisherHost = canonicalDomain(page.url);
                  const emailHost = c.value.split('@').at(-1)?.toLowerCase();
                  const publisherInbox =
                    c.kind === 'email' &&
                    !!publisherHost &&
                    !!emailHost &&
                    (emailHost === publisherHost || publisherHost.endsWith('.' + emailHost)) &&
                    publisherHost !== canonicalDomain(location.website);
                  return ResearchClaim.parse({
                    ...c,
                    provider: 'search',
                    businessConfidence: matched.confidence,
                    personConfidence: matched.matched
                      ? c.person && c.roleConfidence >= 80
                        ? Math.max(85, c.personConfidence)
                        : c.personConfidence
                      : Math.min(55, c.personConfidence),
                    roleConfidence:
                      matched.matched && c.person && c.roleConfidence >= 80
                        ? Math.max(85, c.roleConfidence)
                        : c.roleConfidence,
                    association: matched.matched && !publisherInbox ? c.association : 'unconfirmed',
                    emailBusinessConfidence: publisherInbox
                      ? Math.min(55, c.emailBusinessConfidence)
                      : c.emailBusinessConfidence,
                    contactConfidence: publisherInbox
                      ? Math.min(55, c.contactConfidence)
                      : c.contactConfidence,
                    classificationReason: publisherInbox
                      ? 'Publisher-domain inbox on a third-party candidate page; store association requires review.'
                      : c.classificationReason,
                    method: 'search-supported-page/' + c.method,
                  });
                }),
              );
            }
          }
        }
      } else if (
        provider === 'openmart' &&
        ctx.commercial &&
        (!location.is_example || ctx.fixtures)
      ) {
        const grant = await ctx.grant('dizzle-identity', 'research.identity');
        claims = await researchWithHarness(
          'research.identity',
          { locationId: location.id, provider },
          ClaimOutput,
          () => ctx.commercial!(ctx),
          grant,
          workspaceId,
          signal,
        );
      } else if (['identity', 'licensing', 'directory', 'profile'].includes(provider)) {
        if (!records.length) state = 'unconfigured';
        else {
          const tool =
              provider === 'identity' || provider === 'licensing'
                ? 'research.identity'
                : 'research.directory',
            grant = await ctx.grant('dizzle-identity', tool);
          claims = await researchWithHarness(
            tool,
            { locationId: location.id, provider },
            ClaimOutput,
            async () => {
              const output: ResearchClaim[] = [];
              for (const candidate of records) {
                const record = DatasetRecord.parse(candidate.record);
                if (record.isExample !== location.is_example) continue;
                const match = matchBusiness(location, record);
                if (!match.matched && !match.review) continue;
                reviewed++;
                const [old] = await scoped(db, workspaceId, (tx) =>
                  rows<{ decision: string }>(
                    tx,
                    sql`SELECT decision FROM research_entity_links WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND record_id=${candidate.id}`,
                  ),
                );
                const decision = old?.decision ?? (match.matched ? 'matched' : 'review');
                await scoped(db, workspaceId, async (tx) => {
                  await ctx.active(tx);
                  await tx.execute(
                    sql`INSERT INTO research_entity_links(id,workspace_id,location_id,record_id,confidence,decision,reasons) VALUES(${randomUUID()},${workspaceId},${location.id},${candidate.id},${match.confidence},${decision},${JSON.stringify(match.reasons)}::jsonb) ON CONFLICT(workspace_id,location_id,record_id) DO NOTHING`,
                  );
                });
                if (decision === 'rejected') continue;
                output.push(
                  ...datasetClaims(
                    record,
                    provider,
                    decision === 'matched' ? Math.max(match.confidence, 85) : 55,
                  ).map((c) =>
                    ResearchClaim.parse({
                      ...c,
                      association: decision === 'matched' ? c.association : 'unconfirmed',
                    }),
                  ),
                );
                if (reviewed >= settings.maxRequestsPerProvider) break;
              }
              return output.slice(0, 2000);
            },
            grant,
            workspaceId,
            signal,
          );
        }
      } else state = 'disabled';
      await scoped(db, workspaceId, async (tx) => {
        await ctx.active(tx);
        const unique = await persistClaims(tx, workspaceId, location, claims, ctx.phoneChecks);
        await tx.execute(
          sql`INSERT INTO research_attempts(id,workspace_id,location_id,provider,input_hash,status,result,useful_count) VALUES(${randomUUID()},${workspaceId},${location.id},${provider},${hash},${state},${JSON.stringify({ claims, reviewed, limitReason })}::jsonb,${unique}) ON CONFLICT(workspace_id,location_id,provider,input_hash) DO UPDATE SET status=excluded.status,result=excluded.result,useful_count=research_attempts.useful_count+excluded.useful_count,attempted_at=now()`,
        );
        await tx.execute(
          sql`UPDATE research_provider_runs SET state=${state},new_contacts=${unique},requests=${reviewed},result=${JSON.stringify({ claims: claims.length, reviewed, limitReason })}::jsonb,finished_at=now() WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND provider=${provider} AND input_hash=${hash}`,
        );
      });
    } catch (error) {
      signal.throwIfAborted();
      const pending =
        error instanceof Error && 'code' in error && error.code === 'PROVIDER_PENDING';
      if (pending) ctx.pendingProviders?.push(provider);
      await scoped(db, workspaceId, async (tx) => {
        await ctx.active(tx);
        await tx.execute(
          sql`UPDATE research_provider_runs SET state=${pending ? 'pending' : 'failed'},error=${JSON.stringify({ message: error instanceof Error ? error.message : 'Provider failed' })}::jsonb,finished_at=now() WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND provider=${provider} AND input_hash=${hash}`,
        );
      });
    }
  }
}
export async function coverageFields(
  tx: Executor,
  workspaceId: string,
  locationId: string,
  settings: ResearchSettings,
  providers: ProviderId[],
  budgetExhausted: boolean,
  websiteState: string,
) {
  const resolution = await resolvedFields(tx, workspaceId, locationId, settings);
  const [location] = await rows<{ website: string | null }>(
    tx,
    sql`SELECT website FROM store_locations WHERE workspace_id=${workspaceId} AND id=${locationId}`,
  );
  const attempts = await rows<{ provider: string; state: string }>(
    tx,
    sql`SELECT provider,state FROM research_provider_runs WHERE workspace_id=${workspaceId} AND location_id=${locationId} ORDER BY started_at DESC LIMIT 200`,
  );
  const available = await rows<{ provider: string; count: number }>(
    tx,
    sql`SELECT d.provider,count(*)::int AS count FROM research_dataset_records r JOIN research_datasets d ON d.id=r.dataset_id AND d.workspace_id=r.workspace_id WHERE r.workspace_id=${workspaceId} AND r.state=(SELECT state FROM store_locations WHERE workspace_id=${workspaceId} AND id=${locationId}) AND coalesce(r.record->>'isExample','false')=(SELECT is_example::text FROM store_locations WHERE workspace_id=${workspaceId} AND id=${locationId}) GROUP BY d.provider`,
  );
  const metered = await availableMetered(tx, workspaceId);
  const origin = await rows<{ is_example: boolean }>(
    tx,
    sql`SELECT is_example FROM store_locations WHERE workspace_id=${workspaceId} AND id=${locationId}`,
  );
  if (!origin[0]?.is_example)
    available.push(...metered.map((p) => ({ provider: p.provider, count: 1 })));
  const fields: Record<string, unknown> = {};
  for (const field of ['business_email', 'owner', 'manager', 'buyer', 'owner_email'] as const) {
    const applicable = providerDefinitions.filter(
      (p) => p.fields.includes(field) || (field === 'manager' && p.fields.includes('owner')),
    );
    const attempted = applicable
      .filter((p) =>
        p.id === 'website'
          ? websiteState !== 'not_applicable'
          : attempts.some(
              (a) =>
                a.provider === p.id &&
                ['success', 'cached', 'completed', 'limited'].includes(a.state),
            ),
      )
      .map((p) => p.id);
    const blocked = applicable
      .filter((p) =>
        p.id === 'website'
          ? ['restricted', 'permanent_failure'].includes(websiteState)
          : attempts.some((a) => a.provider === p.id && a.state === 'blocked'),
      )
      .map((p) => p.id);
    const unconfigured = applicable
      .filter(
        (p) =>
          (p.id === 'website' && !location?.website) ||
          (!['website', 'verification'].includes(p.id) &&
            !available.some((a) => a.provider === p.id && a.count > 0)),
      )
      .map((p) => p.id);
    const unavailable = applicable
      .filter((p) =>
        attempts.some((a) => a.provider === p.id && ['failed', 'disabled'].includes(a.state)),
      )
      .map((p) => p.id);
    const remaining = applicable
      .filter(
        (p) =>
          !attempted.includes(p.id) &&
          !blocked.includes(p.id) &&
          !unconfigured.includes(p.id) &&
          !unavailable.includes(p.id) &&
          (!providers.includes(p.id) || settings.enabled.includes(p.id)),
      )
      .map((p) => p.id);
    const report = fieldCoverage({
      found: resolution[field],
      conflict: field === 'owner' && resolution.conflicting,
      attempted,
      blocked,
      unavailable,
      unconfigured,
      remaining,
      budgetExhausted:
        budgetExhausted ||
        applicable.some((p) => attempts.find((a) => a.provider === p.id)?.state === 'limited'),
    });
    fields[field] = {
      ...report,
      reason: report.nextAction,
      providers: attempted,
      lastChecked: new Date().toISOString(),
      budgetRemainingCents: 0,
    };
  }
  return { fields, resolution };
}
