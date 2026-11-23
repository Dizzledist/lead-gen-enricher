import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  EnrichmentRequest,
  ResearchClaim,
  contactClassification,
  ResearchSettings,
  classifyResearchFailure,
  type EnrichmentConfig,
  type ResearchPage,
  type WebsiteResult,
} from '@businessos/core';
import {
  researchWebsite,
  verifyEmail,
  SourceError,
  type WebsiteOptions,
  type EmailCheck,
  type SearchApi,
  evaluateWebsiteClaims,
} from '@businessos/providers';
import { rows, scoped, sql, schema, type Database, type Executor } from '@businessos/db';
import { type AgentDefinition } from '@businessos/agents';
import {
  researchWithHarness,
  WebsiteOutput,
  ClaimOutput,
} from '../../../../packages/agents/src/enrichment';
import { digest, persistClaims, researchAudit, savePage, saveWebsiteAttempt } from './store';
import {
  processResearchStages,
  coverageFields,
  resolvedFields,
  type StageContext,
} from './research-workflow';
import { resolveBusinessWebsite, supportedWebsiteClaims } from './website-resolution';
import { queueLeadReview } from './recovery-store';
import { MeteredService } from './metered-service';
export type EnrichmentRuntime = {
  website: (options: WebsiteOptions) => Promise<WebsiteResult>;
  verify: (email: string, signal: AbortSignal) => Promise<EmailCheck>;
  fixtures?: boolean;
  search?: SearchApi;
  metered?: MeteredService;
};
export const enrichmentRuntime = (): EnrichmentRuntime => ({
  website: researchWebsite,
  verify: verifyEmail,
});
type Location = {
  id: string;
  company_id: string;
  name: string;
  website: string | null;
  email: string | null;
  phone: string | null;
  source_url: string;
  is_example: boolean;
  state: string;
  city: string;
  address: string;
};
type Job = {
  id: string;
  location_id: string;
  batch_id: string;
  checkpoint: Record<string, unknown>;
  config: EnrichmentConfig;
  mode: string;
  execution_id: string;
};
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
export async function enrichmentGrants(
  db: Database,
  workspaceId: string,
  agentId: string,
  tool: string,
) {
  const grants = await scoped(db, workspaceId, (tx) =>
    rows<{ tool_id: string; definition: AgentDefinition; agent_id: string }>(
      tx,
      sql`SELECT g.tool_id,d.definition,a.id AS agent_id FROM tool_grants g JOIN agents a ON a.id=g.agent_id AND a.workspace_id=g.workspace_id JOIN agent_definitions d ON d.id=a.definition_id WHERE g.workspace_id=${workspaceId} AND (g.agent_id=${agentId} OR a.definition_id=${agentId}) AND a.enabled=true AND g.workflow_key='contact-enrichment-v1' AND g.tool_id=${tool}`,
    ),
  );
  if (!grants.length)
    throw new AppError('TOOL_FORBIDDEN', 'Enrichment agent/workflow grant is missing.', 403);
  return {
    agent: { ...grants[0].definition, id: grants[0].agent_id, workspaceId },
    tools: grants.map((g) => g.tool_id),
  };
}
export async function pendingEnrichment(db: Database) {
  const workspaces = await db.orm.select({ id: schema.workspaces.id }).from(schema.workspaces);
  const result: { workspaceId: string; id: string }[] = [];
  for (const w of workspaces)
    result.push(
      ...(await scoped(db, w.id, async (tx) =>
        (
          await rows<{ id: string }>(
            tx,
            sql`SELECT b.id FROM enrichment_batches b WHERE b.workspace_id=${w.id} AND b.state IN ('queued','running') ORDER BY b.created_at LIMIT 10`,
          )
        ).map((b) => ({ workspaceId: w.id, id: b.id })),
      )),
    );
  return result;
}
export async function runEnrichmentBatch(
  db: Database,
  workspaceId: string,
  batchId: string,
  runtime = enrichmentRuntime(),
) {
  await scoped(db, workspaceId, async (tx) => {
    await tx.execute(
      sql`UPDATE enrichment_batches SET state='running',updated_at=now() WHERE workspace_id=${workspaceId} AND id=${batchId} AND state='queued'`,
    );
    await tx.execute(
      sql`UPDATE workflow_executions SET state='running',updated_at=now() WHERE workspace_id=${workspaceId} AND id=(SELECT execution_id FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${batchId} AND state='running')`,
    );
    await tx.execute(
      sql`UPDATE tasks SET state='running',updated_at=now() WHERE workspace_id=${workspaceId} AND execution_id=(SELECT execution_id FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${batchId} AND state='running')`,
    );
  });
  const candidates = await scoped(db, workspaceId, (tx) =>
    rows<{ id: string }>(
      tx,
      sql`SELECT j.id FROM enrichment_jobs j JOIN enrichment_batches b ON b.id=j.batch_id AND b.workspace_id=j.workspace_id WHERE j.workspace_id=${workspaceId} AND j.batch_id=${batchId} AND b.state='running' AND ((j.state='queued' AND (j.checkpoint->>'retryAfter' IS NULL OR (j.checkpoint->>'retryAfter')::timestamptz<=now())) OR (j.state='running' AND j.lease_until<now())) ORDER BY EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND c.location_id=j.location_id AND c.review_status<>'rejected' AND e.review_status<>'rejected'),j.created_at,j.id`,
    ),
  );
  for (const candidate of candidates)
    await runEnrichmentLead(db, workspaceId, candidate.id, runtime);
  await scoped(db, workspaceId, async (tx) => {
    const jobs = await rows<{ state: string }>(
      tx,
      sql`SELECT state FROM enrichment_jobs WHERE workspace_id=${workspaceId} AND batch_id=${batchId}`,
    );
    if (!jobs.length || jobs.some((j) => ['queued', 'running', 'paused'].includes(j.state))) return;
    const failed = jobs.filter((j) => j.state === 'failed').length,
      partial = jobs.some((j) => ['partially_completed', 'simulated'].includes(j.state));
    const state =
      failed === jobs.length
        ? 'failed'
        : failed || partial
          ? 'partially_completed'
          : jobs.every((j) => j.state === 'research_exhausted')
            ? 'research_exhausted'
            : 'completed';
    const changed = await rows(
      tx,
      sql`UPDATE enrichment_batches SET state=${state},updated_at=now() WHERE workspace_id=${workspaceId} AND id=${batchId} AND state='running' RETURNING id`,
    );
    if (!changed.length) return;
    await tx.execute(
      sql`UPDATE workflow_executions SET state=${state},updated_at=now() WHERE workspace_id=${workspaceId} AND id=(SELECT execution_id FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${batchId})`,
    );
    await tx.execute(
      sql`UPDATE tasks SET state=${state},updated_at=now() WHERE workspace_id=${workspaceId} AND execution_id=(SELECT execution_id FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${batchId})`,
    );
  });
}
export async function runEnrichmentLead(
  db: Database,
  workspaceId: string,
  id: string,
  runtime = enrichmentRuntime(),
) {
  const [assigned] = await scoped(db, workspaceId, (tx) =>
    rows<{ id: string }>(
      tx,
      sql`SELECT id FROM agents WHERE workspace_id=${workspaceId} AND definition_id='dizzle-enrichment' AND enabled=true ORDER BY id LIMIT 1`,
    ),
  );
  if (!assigned) throw new AppError('AGENT_UNAVAILABLE', 'No enrichment agent is configured.', 422);
  const token = randomUUID(),
    controller = new AbortController(),
    signal = controller.signal;
  const claim = await scoped(db, workspaceId, async (tx) => {
    // Commands and workers take the batch lock before the item lock.
    await tx.execute(
      sql`SELECT b.id FROM enrichment_batches b JOIN enrichment_jobs j ON j.batch_id=b.id AND j.workspace_id=b.workspace_id WHERE b.workspace_id=${workspaceId} AND j.workspace_id=${workspaceId} AND j.id=${id} FOR UPDATE OF b`,
    );
    const [candidate] = await rows<Job>(
      tx,
      sql`SELECT j.*,b.config,b.mode,b.execution_id FROM enrichment_jobs j JOIN enrichment_batches b ON b.id=j.batch_id AND b.workspace_id=j.workspace_id WHERE j.workspace_id=${workspaceId} AND j.id=${id} AND b.state='running' AND ((j.state='queued' AND (j.checkpoint->>'retryAfter' IS NULL OR (j.checkpoint->>'retryAfter')::timestamptz<=now())) OR (j.state='running' AND j.lease_until<now())) FOR UPDATE OF j`,
    );
    if (!candidate) return;
    const key = 'research-lead:' + workspaceId + ':' + candidate.location_id;
    const lock = await rows(
      tx,
      sql`INSERT INTO provider_leases(source_id,owner,expires_at) VALUES(${key},${token},now()+interval '30 seconds') ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE provider_leases.expires_at<now() RETURNING source_id`,
    );
    if (!lock.length) return;
    await tx.execute(
      sql`UPDATE enrichment_jobs SET state='running',lease_token=${token},lease_until=now()+interval '30 seconds',attempts=attempts+1,error=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND id=${id}`,
    );
    await tx.execute(
      sql`INSERT INTO agent_runs(id,workspace_id,agent_id,execution_id,state,input) VALUES(${token},${workspaceId},${assigned.id},${candidate.execution_id},'running',${JSON.stringify({ jobId: id, locationId: candidate.location_id })}::jsonb)`,
    );
    await researchAudit(tx, workspaceId, 'dizzle-enrichment', 'enrichment.started', id, {});
    return { ...candidate, config: EnrichmentRequest.parse(candidate.config) };
  });
  if (!claim) return;
  const job = claim;
  const active = async (tx: Executor) => {
    await tx.execute(
      sql`SELECT id FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${job.batch_id} FOR UPDATE`,
    );
    const r = await rows(
      tx,
      sql`SELECT 1 FROM enrichment_jobs j JOIN enrichment_batches b ON b.id=j.batch_id AND b.workspace_id=j.workspace_id WHERE j.workspace_id=${workspaceId} AND j.id=${id} AND j.state='running' AND j.lease_token=${token} AND j.lease_until>now() AND b.state='running' AND EXISTS(SELECT 1 FROM provider_leases WHERE source_id=${'research-lead:' + workspaceId + ':' + job.location_id} AND owner=${token} AND expires_at>now()) FOR UPDATE OF j`,
    );
    if (!r.length)
      throw new AppError('LEASE_LOST', 'Enrichment was paused, cancelled or reclaimed.', 409);
  };
  const stage = async (value: string) =>
    scoped(db, workspaceId, async (tx) => {
      await active(tx);
      await tx.execute(
        sql`UPDATE enrichment_jobs SET stage=${value},updated_at=now() WHERE workspace_id=${workspaceId} AND id=${id} AND lease_token=${token}`,
      );
    });
  let heartbeating = false;
  const heartbeat = setInterval(() => {
    if (heartbeating || signal.aborted) return;
    heartbeating = true;
    void scoped(db, workspaceId, async (tx) => {
      await active(tx);
      await tx.execute(
        sql`UPDATE enrichment_jobs SET lease_until=now()+interval '30 seconds' WHERE workspace_id=${workspaceId} AND id=${id} AND lease_token=${token}`,
      );
      await tx.execute(
        sql`UPDATE provider_leases SET expires_at=now()+interval '30 seconds' WHERE owner=${token}`,
      );
    })
      .catch((e) => controller.abort(e))
      .finally(() => {
        heartbeating = false;
      });
  }, 500);
  try {
    const [location] = await scoped(db, workspaceId, (tx) =>
      rows<Location>(
        tx,
        sql`SELECT * FROM store_locations WHERE workspace_id=${workspaceId} AND id=${job!.location_id} AND merged_into_id IS NULL`,
      ),
    );
    if (!location) throw new AppError('LOCATION_UNAVAILABLE', 'Canonical location is unavailable.');
    const initial: ResearchClaim[] = [];
    const stamp = new Date().toISOString();
    for (const [kind, value] of [
      ['email', location.email],
      ['phone', location.phone],
    ] as const)
      if (value)
        initial.push(
          ResearchClaim.parse({
            kind,
            value,
            original: value,
            association: 'business',
            sourceUrl: location.source_url,
            title: 'Published discovery listing',
            method: 'existing-source',
            excerpt: 'Published listing; contact and person association remain unverified.',
            retrievedAt: stamp,
            businessConfidence: 65,
          }),
        );
    const orchestrator = await enrichmentGrants(
      db,
      workspaceId,
      'dizzle-enrichment',
      'research.evaluate',
    );
    const initialClaims = await researchWithHarness(
      'research.evaluate',
      { locationId: location.id },
      ClaimOutput,
      async () => initial,
      orchestrator,
      workspaceId,
      signal,
    );
    await scoped(db, workspaceId, async (tx) => {
      await active(tx);
      await persistClaims(tx, workspaceId, location, initialClaims, job.config.phoneChecks);
    });
    let websiteResult: WebsiteResult = { pages: [], requests: 0, limited: false, remaining: [] },
      websiteState = 'not_applicable',
      websiteCached = false;
    await stage('enriching');
    const settings = ResearchSettings.parse(job.config.researchSettings ?? {}),
      ordered = settings.order.filter((p) => job.config.providers.includes(p));
    if (job.config.retryMissing) {
      const resolution = await scoped(db, workspaceId, (tx) =>
        resolvedFields(tx, workspaceId, location.id, settings),
      );
      job.config.requestedFields = job.config.requestedFields.filter(
        (f) => !resolution[f] || (f === 'owner' && resolution.conflicting),
      );
    }
    const beforeRequest: StageContext['beforeRequest'] = async (host) => {
      for (;;) {
        signal.throwIfAborted();
        const reserved = await scoped(db, workspaceId, async (tx) => {
          await active(tx);
          const [budget] = await rows<{ requests: number }>(
            tx,
            sql`SELECT requests FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${job.batch_id} FOR UPDATE`,
          );
          const [lead] = await rows<{ requests: number }>(
            tx,
            sql`SELECT requests FROM enrichment_jobs WHERE workspace_id=${workspaceId} AND id=${id}`,
          );
          if (
            budget.requests >= job.config.maxRequests ||
            lead.requests >=
              Math.min(settings.maxRequestsPerBusiness, settings.maxRequestsPerProvider)
          )
            throw new SourceError('BUDGET_LIMIT', 'Research request budget reached.');
          const lease = await rows(
            tx,
            sql`INSERT INTO provider_leases(source_id,owner,expires_at,next_request_at) VALUES(${`research-host:${host}`},${token},now()+interval '30 seconds',now()+interval '1500 milliseconds') ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at,next_request_at=excluded.next_request_at WHERE (provider_leases.owner=${token} OR provider_leases.expires_at<now()) AND provider_leases.next_request_at<=now() RETURNING source_id`,
          );
          if (!lease.length) return false;
          await tx.execute(
            sql`UPDATE enrichment_batches SET requests=requests+1 WHERE workspace_id=${workspaceId} AND id=${job.batch_id}`,
          );
          await tx.execute(
            sql`UPDATE enrichment_jobs SET requests=requests+1 WHERE workspace_id=${workspaceId} AND id=${id} AND lease_token=${token}`,
          );
          return true;
        });
        if (reserved) return;
        await sleep(200, signal);
      }
    };
    const context: StageContext = {
      db,
      workspaceId,
      jobId: id,
      location,
      signal,
      settings,
      active,
      grant: (agent, tool) => enrichmentGrants(db, workspaceId, agent, tool),
      website: runtime.website,
      beforeRequest,
      search: location.is_example ? runtime.search : undefined,
      commercial: (context) => (runtime.metered ?? new MeteredService(db)).openmart(context),
      fixtures: runtime.fixtures,
      requestedFields: job.config.requestedFields,
      phoneChecks: job.config.phoneChecks,
      pendingProviders: [],
    };
    if (!location.is_example && job.config.providers.includes('search'))
      context.search = (runtime.metered ?? new MeteredService(db)).search(context);
    const websiteIndex = ordered.indexOf('website');
    if (job.mode !== 'verify')
      await processResearchStages(
        websiteIndex < 0 ? ordered : ordered.slice(0, websiteIndex),
        context,
      );
    const fingerprint = digest({
      website: location.website,
      name: location.name,
      city: location.city,
      state: location.state,
      version: 4,
    });
    try {
      if (
        job.mode !== 'verify' &&
        (!job.config.retryMissing || job.config.requestedFields.length > 0) &&
        job.config.providers.includes('website') &&
        location.website &&
        (!location.is_example || runtime.fixtures)
      ) {
        const [cached] = await scoped(db, workspaceId, (tx) =>
          rows<{ result: WebsiteResult; status: string }>(
            tx,
            sql`SELECT result,status FROM research_attempts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND provider='website' AND input_hash=${fingerprint} AND retry_after>now() AND status IN ('success','restricted','limited','failed','permanent_failure')`,
          ),
        );
        if (cached) {
          websiteCached = true;
          websiteResult = cached.result;
          websiteState = cached.status;
        } else {
          const authorization = await enrichmentGrants(
            db,
            workspaceId,
            'dizzle-website',
            'research.website',
          );
          const pages = await scoped(db, workspaceId, (tx) =>
            rows<{ page: ResearchPage }>(
              tx,
              sql`SELECT page FROM research_pages WHERE workspace_id=${workspaceId} AND job_id=${id}`,
            ),
          );
          websiteResult = await researchWithHarness(
            'research.website',
            { locationId: location.id, website: location.website },
            WebsiteOutput,
            () =>
              runtime.website({
                website: location.website!,
                maxPages: job!.config.maxPages,
                signal,
                cached: pages.map((p) => p.page),
                allowRendering: settings.allowRendering,
                maxRetries: settings.maxRetries,
                beforeRequest,
                onPage: async (page) => {
                  await scoped(db, workspaceId, async (tx) => {
                    await active(tx);
                    await savePage(tx, workspaceId, id, location.id, page);
                  });
                },
              }),
            authorization,
            workspaceId,
            signal,
          );
          websiteState = websiteResult.pages.some((p) => p.status === 'restricted')
            ? 'restricted'
            : websiteResult.limited
              ? 'limited'
              : websiteResult.pages.some((p) => p.status === 'failed')
                ? websiteResult.pages.some((p) => p.retryEligible)
                  ? 'failed'
                  : 'permanent_failure'
                : 'success';
          await scoped(db, workspaceId, async (tx) => {
            await active(tx);
            await tx.execute(
              sql`INSERT INTO research_attempts(id,workspace_id,location_id,provider,input_hash,status,result,error,retry_after) VALUES(${randomUUID()},${workspaceId},${location.id},'website',${fingerprint},${websiteState},${JSON.stringify(websiteResult)}::jsonb,${
                websiteResult.pages
                  .filter((p) => p.error)
                  .map((p) => p.error)
                  .join('; ') || null
              },now()+${websiteState === 'failed' ? 1 : 168}*interval '1 hour') ON CONFLICT(workspace_id,location_id,provider,input_hash) DO UPDATE SET status=excluded.status,result=excluded.result,error=excluded.error,attempted_at=now(),retry_after=excluded.retry_after`,
            );
          });
        }
        const authorization = await enrichmentGrants(
          db,
          workspaceId,
          'dizzle-evidence',
          'research.evaluate',
        );
        const claims = await researchWithHarness(
          'research.evaluate',
          { locationId: location.id },
          ClaimOutput,
          async () =>
            evaluateWebsiteClaims(
              supportedWebsiteClaims({ location }, websiteResult.pages),
              location.is_example,
            ),
          authorization,
          workspaceId,
          signal,
        );
        await scoped(db, workspaceId, async (tx) => {
          await active(tx);
          const useful = await persistClaims(
            tx,
            workspaceId,
            location,
            claims,
            job.config.phoneChecks,
          );
          await saveWebsiteAttempt(
            tx,
            workspaceId,
            id,
            location.id,
            location.website!,
            websiteResult,
          );
          await tx.execute(
            sql`INSERT INTO research_provider_runs(id,workspace_id,job_id,location_id,provider,input_hash,state,requests,new_contacts,result,finished_at) VALUES(${randomUUID()},${workspaceId},${id},${location.id},'website',${fingerprint},${websiteCached ? 'cached' : websiteState === 'restricted' ? 'blocked' : websiteState},${websiteCached ? 0 : websiteResult.requests},${useful},${JSON.stringify({ pages: websiteResult.pages.length, limited: websiteResult.limited })}::jsonb,now()) ON CONFLICT(workspace_id,job_id,provider,input_hash) DO UPDATE SET state=excluded.state,new_contacts=research_provider_runs.new_contacts+excluded.new_contacts,finished_at=now()`,
          );
          await tx.execute(
            sql`UPDATE research_attempts SET useful_count=useful_count+${useful} WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND provider='website' AND input_hash=${fingerprint}`,
          );
        });
      }
    } catch (error) {
      if (!job.config.fullResearch || error instanceof AppError || error instanceof z.ZodError)
        throw error;
      signal.throwIfAborted();
      const diagnostic = classifyResearchFailure(error);
      const page: ResearchPage = {
        url: location.website!,
        originalUrl: location.website!,
        finalUrl: null,
        httpStatus: diagnostic.status,
        failureCategory: diagnostic.category,
        retryEligible: diagnostic.retryable,
        title: '',
        status: 'failed',
        error: diagnostic.code + ': ' + diagnostic.message,
        retrievedAt: new Date().toISOString(),
        hash: '',
        claims: [],
        links: [],
        depth: 0,
        bytes: 0,
      };
      websiteResult = { pages: [page], requests: 0, limited: true, remaining: [] };
      websiteState = 'failed';
      await scoped(db, workspaceId, async (tx) => {
        await active(tx);
        await savePage(tx, workspaceId, id, location.id, page);
        await tx.execute(
          sql`INSERT INTO research_provider_runs(id,workspace_id,job_id,location_id,provider,input_hash,state,error,finished_at) VALUES(${randomUUID()},${workspaceId},${id},${location.id},'website',${fingerprint},'failed',${JSON.stringify(diagnostic)}::jsonb,now()) ON CONFLICT(workspace_id,job_id,provider,input_hash) DO UPDATE SET state='failed',error=excluded.error,finished_at=now()`,
        );
      });
    }
    if (
      job.config.fullResearch &&
      job.mode !== 'verify' &&
      job.config.providers.includes('website') &&
      (!job.config.retryMissing || job.config.requestedFields.length > 0)
    ) {
      const recovery = await resolveBusinessWebsite(context, websiteResult, websiteState);
      if (recovery.result) {
        websiteResult = recovery.result;
        websiteState = websiteResult.limited ? 'limited' : 'success';
      }
    }
    if (job.mode !== 'verify' && websiteIndex >= 0)
      await processResearchStages(ordered.slice(websiteIndex + 1), context);
    await stage('verifying');
    const emails = await scoped(db, workspaceId, (tx) =>
      rows<{
        id: string;
        email: string;
        last_check: EmailCheck | null;
        verified_at: string | null;
        deliverability: string;
      }>(
        tx,
        sql`SELECT e.id,e.email,e.last_check,e.verified_at,e.deliverability FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=${location.id} AND e.review_status<>'rejected' AND c.review_status<>'rejected'`,
      ),
    );
    const verifyGrant =
      job.mode === 'verify' || job.config.providers.includes('verification')
        ? await enrichmentGrants(db, workspaceId, 'dizzle-verification', 'research.verify')
        : undefined;
    const verificationCap = Math.min(30, settings.maxRequestsPerProvider);
    let verificationLimited = emails.length > verificationCap;
    let verificationUsed = false;
    for (const email of job.mode === 'verify' || job.config.providers.includes('verification')
      ? emails.slice(0, verificationCap)
      : []) {
      verificationUsed = true;
      if (email.deliverability === 'deliverable') continue;
      if (
        email.verified_at &&
        Date.now() - new Date(email.verified_at).getTime() < 7 * 86400000 &&
        email.last_check?.domain !== 'dns_error'
      )
        continue;
      const reserved = await scoped(db, workspaceId, async (tx) => {
        await active(tx);
        const [lead] = await rows<{ requests: number }>(
          tx,
          sql`SELECT requests FROM enrichment_jobs WHERE workspace_id=${workspaceId} AND id=${id}`,
        );
        if (lead.requests >= settings.maxRequestsPerBusiness) return false;
        const budget = await rows(
          tx,
          sql`UPDATE enrichment_batches SET requests=requests+1 WHERE workspace_id=${workspaceId} AND id=${job.batch_id} AND requests<${job.config.maxRequests} RETURNING id`,
        );
        if (!budget.length) return false;
        await tx.execute(
          sql`UPDATE enrichment_jobs SET requests=requests+1 WHERE workspace_id=${workspaceId} AND id=${id} AND lease_token=${token}`,
        );
        return true;
      });
      if (!reserved) {
        verificationLimited = true;
        break;
      }
      const checked = await researchWithHarness(
        'research.verify',
        { locationId: location.id, email: email.email },
        z.object({
          syntax: z.enum(['valid', 'invalid']),
          domain: z.enum(['mx_present', 'null_mx', 'no_mx', 'dns_error', 'not_checked']),
          deliverability: z.enum(['unknown', 'invalid']),
          checkedAt: z.string(),
          reason: z.string(),
        }),
        () => runtime.verify(email.email, signal),
        verifyGrant!,
        workspaceId,
        signal,
      );
      await scoped(db, workspaceId, async (tx) => {
        await active(tx);
        await tx.execute(
          sql`UPDATE contact_emails SET verification_status=${checked.syntax === 'invalid' ? 'invalid' : checked.domain},deliverability=${checked.deliverability},verified_at=${checked.checkedAt}::timestamptz,last_check=${JSON.stringify(checked)}::jsonb WHERE workspace_id=${workspaceId} AND id=${email.id}`,
        );
        await tx.execute(
          sql`INSERT INTO verification_results(id,workspace_id,field,status,provider,confidence,evidence) VALUES(${randomUUID()},${workspaceId},${email.email},${checked.domain},'syntax-dns',0,${JSON.stringify({ ...checked, locationId: location.id, emailId: email.id })}::jsonb)`,
        );
      });
    }
    await stage('scoring');
    await scoped(db, workspaceId, async (tx) => {
      await active(tx);
      const people = await rows<{ name: string; role: string; review_status: string }>(
        tx,
        sql`SELECT name,role,review_status FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND name IS NOT NULL AND review_status<>'rejected'`,
      );
      const owners = people.filter((p) => p.role === 'owner'),
        buyers = people.filter((p) => p.role === 'buyer');
      const contacts = await rows<{
        email: string;
        kind: string;
        role: string;
        person_name: string | null;
        association: string;
        deliverability: string;
        review_status: string;
      }>(
        tx,
        sql`SELECT e.*,c.role,c.name AS person_name FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=${location.id} AND e.review_status<>'rejected' AND c.review_status<>'rejected'`,
      );
      const errors = websiteResult.pages.some((p) => ['failed', 'restricted'].includes(p.status)),
        partial = websiteResult.limited || errors || verificationLimited,
        simulated = location.is_example && !runtime.fixtures;
      const [prior] = await rows<{ fields: Record<string, unknown>; status: string }>(
        tx,
        sql`SELECT fields,status FROM research_profiles WHERE workspace_id=${workspaceId} AND location_id=${location.id}`,
      );
      const targeted =
        job.mode === 'verify'
          ? []
          : job.mode === 'owners'
            ? ['owner', 'owner_email']
            : job.config.fullResearch
              ? job.config.requestedFields
              : ['business_email', 'owner', 'buyer', 'owner_email', 'phone', 'website'];
      const attemptedProviders = [
        'existing',
        ...(websiteState !== 'not_applicable' ? ['website'] : []),
        ...(verificationUsed ? ['verification'] : []),
      ];
      const fields: Record<string, unknown> = {};
      for (const [field, present] of Object.entries({
        business_email: contacts.length > 0,
        owner: owners.length > 0,
        buyer: buyers.length > 0,
        owner_email: contacts.some(
          (e) => e.association === 'person' && ['owner', 'buyer'].includes(e.role),
        ),
        phone: !!location.phone,
        website: !!location.website,
      }))
        fields[field] = {
          state: present
            ? 'found'
            : simulated
              ? 'simulated'
              : !targeted.includes(field)
                ? 'not_requested'
                : errors
                  ? 'blocked'
                  : 'exhausted',
          providers: attemptedProviders,
          reason: present
            ? 'Published evidence; see independent confidence and verification.'
            : partial
              ? 'Permitted source failed, was restricted or reached its bounded request/page budget.'
              : job!.mode === 'verify'
                ? 'Identity research was not requested.'
                : 'All currently enabled applicable sources attempted; disabled commercial sources were not called.',
          lastAttempt: stamp,
          retryEligible: partial,
          costCents: 0,
        };
      for (const [field, value] of Object.entries(fields))
        if (
          !targeted.includes(field) &&
          (value as { state: string }).state === 'not_requested' &&
          prior?.fields[field]
        )
          fields[field] = prior.fields[field];
      const conflicting = owners.length > 1;
      let state = simulated
        ? 'simulated'
        : partial
          ? 'partially_completed'
          : Object.entries(fields).some(
                ([field, v]) =>
                  targeted.includes(field) && (v as { state: string }).state === 'exhausted',
              )
            ? 'research_exhausted'
            : 'completed';
      const classification = contactClassification(people, contacts, state);
      let profileState = job.mode === 'verify' && !partial && prior?.status ? prior.status : state;
      if (job.mode !== 'verify' && !simulated) {
        const coverage = await coverageFields(
          tx,
          workspaceId,
          location.id,
          settings,
          ordered,
          websiteResult.limited || verificationLimited,
          websiteState,
        );
        for (const field of targeted)
          if (coverage.fields[field]) fields[field] = coverage.fields[field];
        const unresolved = targeted.filter(
          (field) =>
            coverage.fields[field] &&
            (coverage.fields[field] as { state: string }).state !== 'research_complete',
        );
        if (unresolved.length) {
          state = 'partially_completed';
          profileState = unresolved.some(
            (field) =>
              (coverage.fields[field] as { state: string }).state === 'human_review_required',
          )
            ? 'human_review_required'
            : (coverage.fields[unresolved[0]] as { state: string }).state;
        }
      }
      await tx.execute(
        sql`INSERT INTO research_profiles(workspace_id,location_id,status,fields,classification,last_researched) VALUES(${workspaceId},${location.id},${profileState},${JSON.stringify(fields)}::jsonb,${classification},now()) ON CONFLICT(workspace_id,location_id) DO UPDATE SET status=excluded.status,fields=research_profiles.fields||excluded.fields,classification=excluded.classification,last_researched=now()`,
      );
      if (job.config.fullResearch) {
        for (const duplicate of await rows<{ id: string; reason: string }>(
          tx,
          sql`SELECT id,reason FROM duplicate_candidates WHERE workspace_id=${workspaceId} AND status='review' AND (location_a=${location.id} OR location_b=${location.id}) LIMIT 20`,
        ))
          await queueLeadReview(tx, workspaceId, location.id, 'duplicate', {
            relatedId: duplicate.id,
            sourceUrl: location.source_url,
            evidence: { reason: duplicate.reason },
            key: 'duplicate-' + duplicate.id,
          });
        if (owners.length > 1)
          for (const owner of await rows<{ id: string; name: string }>(
            tx,
            sql`SELECT id,name FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND role='owner' AND name IS NOT NULL AND review_status<>'rejected'`,
          ))
            await queueLeadReview(tx, workspaceId, location.id, 'owner_conflict', {
              relatedId: owner.id,
              proposal: owner.name,
              sourceUrl: location.source_url,
              evidence: {
                reason: 'Conflicting published owner identities; confirm or reject each claim.',
              },
            });
        for (const email of await rows<{
          id: string;
          email: string;
          source_url: string;
          association: string;
          deliverability: string;
        }>(
          tx,
          sql`SELECT e.* FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=${location.id} AND e.review_status='unreviewed' AND c.review_status<>'rejected' LIMIT 30`,
        ))
          await queueLeadReview(tx, workspaceId, location.id, 'email', {
            relatedId: email.id,
            proposal: email.email,
            sourceUrl: email.source_url,
            evidence: {
              deliverability: email.deliverability,
              association: email.association,
              emailId: email.id,
              reason: 'Review association independently of mailbox deliverability.',
            },
          });
        if (
          (!owners.length && job.config.requestedFields.includes('owner')) ||
          (!buyers.length && job.config.requestedFields.includes('buyer'))
        )
          await queueLeadReview(tx, workspaceId, location.id, 'decision_maker', {
            sourceUrl: location.source_url,
            evidence: {
              ownerMissing: !owners.length,
              buyerMissing: !buyers.length,
              reason: 'Identity remains missing; resolving this review cannot invent a contact.',
            },
            key: 'missing-decision-maker',
          });
        const category = await rows(
          tx,
          sql`SELECT 1 FROM source_records s JOIN source_observations o ON o.source_record_id=s.id AND o.workspace_id=s.workspace_id WHERE s.workspace_id=${workspaceId} AND s.location_id=${location.id} AND o.evidence->'categoryMatch'->>'reviewRequired'='true' AND NOT EXISTS(SELECT 1 FROM lead_corrections c WHERE c.workspace_id=${workspaceId} AND c.location_id=${location.id} AND c.field='category') LIMIT 1`,
        );
        if (category.length) {
          const [l] = await rows<{ category: string }>(
            tx,
            sql`SELECT category FROM store_locations WHERE workspace_id=${workspaceId} AND id=${location.id}`,
          );
          await queueLeadReview(tx, workspaceId, location.id, 'category', {
            proposal: l.category,
            sourceUrl: location.source_url,
            evidence: {
              reason: 'Source name suggests this category; product inventory is unverified.',
            },
            key: 'category-candidate',
          });
        }
        if (websiteResult.pages.some((p) => p.error))
          await queueLeadReview(tx, workspaceId, location.id, 'evidence', {
            sourceUrl: location.website ?? location.source_url,
            evidence: {
              errors: websiteResult.pages
                .filter((p) => p.error)
                .map((p) => ({ url: p.url, error: p.error })),
              reason: 'Unresolved source failure; access restrictions remain in force.',
            },
            key: 'website-failure-' + fingerprint,
          });
      }
      const waiting = !!context.pendingProviders?.length;
      const checkpoint = waiting
        ? {
            completed: false,
            pendingProviders: context.pendingProviders,
            retryAfter: new Date(Date.now() + 15000).toISOString(),
          }
        : { completed: true };
      await tx.execute(
        sql`UPDATE enrichment_jobs SET state=${waiting ? 'queued' : state},stage=${waiting ? 'enriching' : 'finished'},providers_checked=${JSON.stringify(attemptedProviders)}::jsonb,checkpoint=${JSON.stringify(checkpoint)}::jsonb,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND id=${id} AND lease_token=${token}`,
      );
      await tx.execute(
        sql`UPDATE agent_runs SET state=${waiting ? 'completed' : state},output=${JSON.stringify({ websiteState, emailsChecked: emails.length, conflicting, pendingProviders: context.pendingProviders })}::jsonb,finished_at=now() WHERE workspace_id=${workspaceId} AND id=${token}`,
      );
      await researchAudit(
        tx,
        workspaceId,
        'dizzle-enrichment',
        waiting ? 'enrichment.awaiting_provider' : 'enrichment.finished',
        id,
        {
          state,
          websiteState,
          classification,
        },
      );
    });
  } catch (error) {
    if (!signal.aborted)
      await scoped(db, workspaceId, async (tx) => {
        const message = error instanceof Error ? error.message : 'Research failed';
        const changed = await rows(
          tx,
          sql`UPDATE enrichment_jobs SET state='failed',error=${JSON.stringify({ code: error instanceof AppError || error instanceof SourceError ? error.code : 'RESEARCH_FAILED', message })}::jsonb,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND id=${id} AND lease_token=${token} RETURNING id`,
        );
        if (!changed.length) return;
        await tx.execute(
          sql`INSERT INTO research_profiles(workspace_id,location_id,status) VALUES(${workspaceId},${job.location_id},'failed') ON CONFLICT(workspace_id,location_id) DO UPDATE SET status='failed'`,
        );
        await tx.execute(
          sql`UPDATE agent_runs SET state='failed',error=${message},finished_at=now() WHERE workspace_id=${workspaceId} AND id=${token}`,
        );
        await researchAudit(tx, workspaceId, 'dizzle-enrichment', 'enrichment.failed', id, {
          message,
        });
      });
  } finally {
    clearInterval(heartbeat);
    controller.abort();
    await scoped(db, workspaceId, async (tx) => {
      await tx.execute(
        sql`UPDATE provider_leases SET owner=NULL,expires_at=now(),next_request_at=now()+interval '1500 milliseconds' WHERE owner=${token}`,
      );
      await tx.execute(
        sql`UPDATE agent_runs SET state='interrupted',finished_at=now() WHERE workspace_id=${workspaceId} AND id=${token} AND state='running'`,
      );
    });
  }
}
