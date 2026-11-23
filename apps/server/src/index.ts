import 'dotenv/config';
import { createServer, type IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { connectDatabase, migrate } from '@businessos/db';
import { seed } from '../../../packages/db/src/seed';
import { AppError, csvCell } from '@businessos/core';
import { agents } from '@businessos/agents';
import { sourceCatalog, SourceError } from '@businessos/providers';
import { BusinessService, pendingJobs, runDiscoveryJob } from './service';
import { runtimeConfig } from './config';
import { createQueue, dispatchOutbox } from './queue';
import { fixtureDiscoveryRuntime } from './discovery/test-fixtures';
import { EnrichmentService } from './enrichment/service';
import { CoverageService } from './enrichment/coverage-service';
import { pendingEnrichment, runEnrichmentBatch } from './enrichment/engine';
import { fixtureEnrichmentRuntime } from './enrichment/test-fixtures';
import { PipelineService, reconcilePipelines } from './pipeline/service';
import { RecoveryService } from './enrichment/recovery-service';
import { MeteredService } from './enrichment/metered-service';
import { StateSourceService } from './enrichment/state-source-service';
const config = runtimeConfig();
if (process.env.BUSINESSOS_TEST_FIXTURES === 'true' && process.env.NODE_ENV === 'production')
  throw new Error('Automated test fixtures cannot be enabled in production.');
const db = await connectDatabase();
await migrate(db);
await seed(db);
const fixtureRuntime =
  process.env.BUSINESSOS_TEST_FIXTURES === 'true' ? fixtureDiscoveryRuntime() : undefined;
const service = new BusinessService(db, fixtureRuntime);
const enrichment = new EnrichmentService(db);
const coverage = new CoverageService(db);
const pipelines = new PipelineService(db);
const recovery = new RecoveryService(db);
const metered = new MeteredService(db);
const stateSources = new StateSourceService(db);
const enrichmentFixtures =
  process.env.BUSINESSOS_TEST_FIXTURES === 'true' ? fixtureEnrichmentRuntime() : undefined;
const queue = db.mode === 'postgres' ? createQueue() : undefined;
let stopping = false,
  busy = false,
  coordinating = false;
function runtimeError(error: unknown) {
  console.error(
    JSON.stringify({
      event: 'runtime.error',
      message: error instanceof Error ? error.message : 'Unknown error',
    }),
  );
}
const tick = async () => {
  if (stopping || coordinating) return;
  coordinating = true;
  try {
    await reconcilePipelines(db);
    if (queue) await dispatchOutbox(db, queue);
    else if (!busy) {
      busy = true;
      void (async () => {
        for (const job of (await pendingJobs(db)).slice(0, 1))
          await runDiscoveryJob(db, job.workspaceId, job.id, undefined, fixtureRuntime);
        await reconcilePipelines(db);
        for (const job of (await pendingEnrichment(db)).slice(0, 1))
          await runEnrichmentBatch(db, job.workspaceId, job.id, enrichmentFixtures);
        await reconcilePipelines(db);
      })()
        .catch(runtimeError)
        .finally(() => {
          busy = false;
        });
    }
  } catch (error) {
    runtimeError(error);
  } finally {
    coordinating = false;
  }
};
const timer = setInterval(() => {
  void tick();
}, 500);
async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  const large = ['/research-import', '/state-records'].some((path) => req.url?.endsWith(path));
  for await (const chunk of req) {
    size += chunk.length;
    if (size > (large ? 524288 : 32768))
      throw new AppError('BODY_TOO_LARGE', 'Request exceeds its endpoint byte limit.', 413);
    chunks.push(Buffer.from(chunk));
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
  } catch {
    throw new AppError('INVALID_JSON', 'Request body must contain valid JSON.');
  }
}
function matches(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/health') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ status: 'ok', mode: db.mode, version: '0.2.0' }));
      return;
    }
    if (!matches(req.headers.authorization ?? '', `Bearer ${config.token}`))
      throw new AppError('UNAUTHORIZED', 'Internal API authentication is required.', 401);
    const userId = String(req.headers['x-actor-id'] ?? '');
    if (!userId) throw new AppError('UNAUTHORIZED', 'An authenticated actor is required.', 401);
    let result: unknown;
    if (req.method === 'GET' && url.pathname === '/api/workspaces')
      result = await service.workspaces(userId);
    else if (req.method === 'GET' && url.pathname === '/api/catalog')
      result = { sources: sourceCatalog, agents };
    else {
      const match = url.pathname.match(
        /^\/api\/workspaces\/([a-zA-Z0-9-]+)\/(snapshot|preview|jobs|export|results|approvals|sources|duplicates|enrichment|enrichment-export|enrichment-detail|contact-review|research-settings|research-import|research-report|research-identity-review|research-workflows|research-workflow-detail|research-dashboard|lead-reviews|lead-review-decision|retry-missing|provider-preparations|public-record-sources|public-record-import|metered-providers|state-records)(?:\/([a-zA-Z0-9-]+)\/(pause|resume|cancel|retry))?$/,
      );
      if (!match) throw new AppError('NOT_FOUND', 'Endpoint not found.', 404);
      const [, workspaceId, resource, jobId, action] = match;
      if (resource === 'state-records' && req.method === 'GET')
        result = await stateSources.sources(userId, workspaceId);
      else if (resource === 'state-records' && req.method === 'POST')
        result = await stateSources.import(userId, workspaceId, await body(req));
      else if (resource === 'metered-providers' && req.method === 'GET')
        result = await metered.status(userId, workspaceId);
      else if (resource === 'metered-providers' && req.method === 'POST')
        result = await metered.command(userId, workspaceId, await body(req));
      else if (resource === 'lead-reviews' && req.method === 'GET')
        result = await recovery.list(
          userId,
          workspaceId,
          url.searchParams.get('locationId') ?? undefined,
        );
      else if (resource === 'lead-reviews' && req.method === 'POST')
        result = await recovery.propose(userId, workspaceId, await body(req));
      else if (resource === 'lead-review-decision' && req.method === 'POST')
        result = await recovery.decide(userId, workspaceId, await body(req));
      else if (resource === 'retry-missing' && req.method === 'POST')
        result = await recovery.retry(
          userId,
          workspaceId,
          await body(req),
          String(req.headers['idempotency-key'] ?? ''),
        );
      else if (resource === 'provider-preparations' && req.method === 'GET')
        result = await recovery.providers(userId, workspaceId);
      else if (resource === 'provider-preparations' && req.method === 'POST')
        result = await recovery.providers(userId, workspaceId, await body(req));
      else if (resource === 'public-record-sources' && req.method === 'GET')
        result = await recovery.publicSources(userId, workspaceId);
      else if (resource === 'public-record-import' && req.method === 'POST')
        result = await recovery.importPublic(userId, workspaceId, await body(req));
      else if (resource === 'research-dashboard' && req.method === 'GET')
        result = await pipelines.dashboard(userId, workspaceId);
      else if (resource === 'research-workflows' && req.method === 'GET')
        result = await pipelines.list(userId, workspaceId);
      else if (resource === 'research-workflow-detail' && req.method === 'GET')
        result = await pipelines.detail(userId, workspaceId, url.searchParams.get('jobId') ?? '');
      else if (resource === 'research-workflows' && req.method === 'POST' && action)
        result = await pipelines.command(userId, workspaceId, jobId, action);
      else if (resource === 'research-workflows' && req.method === 'POST')
        result = await pipelines.createBackfill(
          userId,
          workspaceId,
          await body(req),
          String(req.headers['idempotency-key'] ?? ''),
        );
      else if (resource === 'research-settings' && req.method === 'GET')
        result = await coverage.settings(userId, workspaceId);
      else if (resource === 'research-settings' && req.method === 'POST')
        result = await coverage.configure(userId, workspaceId, await body(req));
      else if (resource === 'research-import' && req.method === 'POST')
        result = await coverage.import(userId, workspaceId, await body(req));
      else if (resource === 'research-report' && req.method === 'GET')
        result = await coverage.report(
          userId,
          workspaceId,
          url.searchParams.get('locationId') ?? undefined,
        );
      else if (resource === 'research-identity-review' && req.method === 'POST')
        result = await coverage.reviewLink(userId, workspaceId, await body(req));
      else if (resource === 'enrichment-export' && req.method === 'GET') {
        await service.authorize(userId, workspaceId, 'export');
        const records = [];
        let page = 1;
        for (;;) {
          const snapshot = await enrichment.snapshot(userId, workspaceId, {
            ...Object.fromEntries(url.searchParams),
            page,
            pageSize: 100,
          });
          if (snapshot.total > 10000)
            throw new AppError(
              'EXPORT_LIMIT',
              'Filter the export to 10,000 or fewer businesses.',
              422,
            );
          records.push(...snapshot.leads);
          if (page++ * 100 >= snapshot.total) break;
        }
        const keys = [
          'isExample',
          'store',
          'city',
          'state',
          'website',
          'people',
          'emails',
          'phones',
          'classification',
          'status',
          'fields',
          'sources',
          'lastResearched',
          'costCents',
          'costScope',
          'meteredReservedCents',
          'meteredBillingStatus',
        ];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="businessos-contact-research.csv"',
        );
        res.end(
          '\uFEFF' +
            [
              keys.map(csvCell).join(','),
              ...records.map((l) =>
                [
                  l.is_example,
                  l.name,
                  l.city,
                  l.state,
                  l.website,
                  JSON.stringify(l.people),
                  JSON.stringify(l.emails),
                  JSON.stringify(l.phones),
                  l.classification,
                  l.status,
                  JSON.stringify(l.fields),
                  JSON.stringify(l.sources),
                  l.last_researched,
                  l.cost_cents,
                  'Public-provider fees only; metered reservations are separate',
                  l.metered_reserved_cents ?? 0,
                  l.metered_billing_status ?? 'No metered requests',
                ]
                  .map(csvCell)
                  .join(','),
              ),
            ].join('\r\n'),
        );
        return;
      } else if (resource === 'enrichment' && req.method === 'GET')
        result = await enrichment.snapshot(
          userId,
          workspaceId,
          Object.fromEntries(url.searchParams),
        );
      else if (resource === 'enrichment' && req.method === 'POST' && action)
        result = await enrichment.command(userId, workspaceId, jobId, action);
      else if (resource === 'enrichment' && req.method === 'POST')
        result = await enrichment.create(
          userId,
          workspaceId,
          await body(req),
          String(req.headers['idempotency-key'] ?? ''),
        );
      else if (resource === 'enrichment-detail' && req.method === 'GET')
        result = await enrichment.detail(
          userId,
          workspaceId,
          url.searchParams.get('locationId') ?? '',
        );
      else if (resource === 'contact-review' && req.method === 'POST')
        result = await enrichment.review(userId, workspaceId, await body(req));
      else if (req.method === 'GET' && resource === 'snapshot')
        result = await service.snapshot(userId, workspaceId);
      else if (req.method === 'GET' && resource === 'sources')
        result = await service.sources(userId, workspaceId);
      else if (req.method === 'POST' && resource === 'sources')
        result = await service.configureSource(userId, workspaceId, await body(req));
      else if (req.method === 'GET' && resource === 'duplicates')
        result = await service.duplicates(userId, workspaceId);
      else if (req.method === 'POST' && resource === 'duplicates')
        result = await service.reviewDuplicate(userId, workspaceId, await body(req));
      else if (req.method === 'GET' && resource === 'results')
        result = await service.results(
          userId,
          workspaceId,
          url.searchParams.get('jobId') ?? undefined,
        );
      else if (req.method === 'GET' && resource === 'approvals')
        result = await service.approvals(userId, workspaceId);
      else if (req.method === 'POST' && resource === 'preview')
        result = await service.preview(userId, workspaceId, await body(req));
      else if (req.method === 'POST' && resource === 'jobs' && action)
        result = await pipelines.commandByDiscovery(userId, workspaceId, jobId, action);
      else if (req.method === 'POST' && resource === 'jobs' && !jobId) {
        result = await service.createJob(
          userId,
          workspaceId,
          await body(req),
          String(req.headers['idempotency-key'] ?? ''),
        );
        res.statusCode = 201;
      } else if (req.method === 'GET' && resource === 'export') {
        const leads = await service.exportLeads(
          userId,
          workspaceId,
          url.searchParams.get('jobId') ?? undefined,
        );
        const keys = [
          'isExample',
          'dataOrigin',
          'name',
          'address',
          'city',
          'state',
          'zip',
          'category',
          'website',
          'phone',
          'email',
          'storeFit',
          'contactConfidence',
          'researchStatus',
          'sourceUrl',
          'sourcesChecked',
          'sourceEvidence',
          'categoryReviewed',
          'corrections',
          'createdAt',
        ] as const;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="businessos-leads.csv"');
        res.end(
          '\uFEFF' +
            [
              keys.map(csvCell).join(','),
              ...leads.map((lead) =>
                keys
                  .map((key) =>
                    csvCell(typeof lead[key] === 'object' ? JSON.stringify(lead[key]) : lead[key]),
                  )
                  .join(','),
              ),
            ].join('\r\n'),
        );
        return;
      } else throw new AppError('METHOD_NOT_ALLOWED', 'Method not allowed.', 405);
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result));
  } catch (error) {
    const known = error instanceof AppError;
    const provider = error instanceof SourceError;
    const invalid = error instanceof z.ZodError;
    res.statusCode = known
      ? error.status
      : provider
        ? error.retryable
          ? 503
          : 422
        : invalid
          ? 422
          : 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: {
          code: known || provider ? error.code : invalid ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR',
          message:
            known || provider
              ? error.message
              : invalid
                ? error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
                : 'Unexpected server error.',
          ...(invalid ? { issues: error.issues } : {}),
        },
      }),
    );
    if (!known && !invalid && !provider) console.error(error);
  }
});
server.requestTimeout = 20000;
server.listen(config.port, '127.0.0.1', () =>
  console.log(`BusinessOS API ready at http://127.0.0.1:${config.port} (${db.mode})`),
);
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  server.close();
  while (busy || coordinating) await new Promise((resolve) => setTimeout(resolve, 100));
  await queue?.close();
  await db.close();
  process.exit(0);
}
process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
