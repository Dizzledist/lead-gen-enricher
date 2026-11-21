import { Queue, Worker } from 'bullmq';
import { sql, rows, scoped, schema, type Database } from '@businessos/db';
import { runDiscoveryJob } from './service';
import { randomUUID } from 'node:crypto';
import { pendingEnrichment, runEnrichmentBatch } from './enrichment/engine';
export function redisConnection() {
  const url = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  if (!['redis:', 'rediss:'].includes(url.protocol)) throw new Error('Invalid REDIS_URL protocol.');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
  };
}
export function createQueue() {
  const queue = new Queue('businessos-discovery', {
    connection: redisConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: { age: 604800, count: 5000 },
    },
  });
  queue.on('error', (error) =>
    console.error(JSON.stringify({ event: 'queue.error', message: error.message })),
  );
  return queue;
}
export async function dispatchOutbox(db: Database, queue: Queue) {
  for (const batch of await pendingEnrichment(db))
    await scoped(db, batch.workspaceId, async (tx) => {
      await tx.execute(
        sql`INSERT INTO enrichment_outbox(id,workspace_id,batch_id) SELECT ${randomUUID()},${batch.workspaceId},${batch.id} WHERE NOT EXISTS(SELECT 1 FROM enrichment_outbox WHERE workspace_id=${batch.workspaceId} AND batch_id=${batch.id} AND (dispatched_at IS NULL OR dispatched_at>now()-interval '30 seconds'))`,
      );
    });
  const workspaces = await db.orm.select({ id: schema.workspaces.id }).from(schema.workspaces);
  for (const workspace of workspaces) {
    const enrichmentEvents = await scoped(db, workspace.id, (tx) =>
      rows<{ id: string; batch_id: string }>(
        tx,
        sql`SELECT id,batch_id FROM enrichment_outbox WHERE workspace_id=${workspace.id} AND dispatched_at IS NULL ORDER BY created_at LIMIT 20`,
      ),
    );
    for (const event of enrichmentEvents) {
      await queue.add(
        'enrich',
        { id: event.batch_id, workspaceId: workspace.id, kind: 'enrichment' },
        { jobId: event.id },
      );
      await scoped(db, workspace.id, async (tx) => {
        await tx.execute(
          sql`UPDATE enrichment_outbox SET dispatched_at=now() WHERE workspace_id=${workspace.id} AND id=${event.id}`,
        );
      });
    }
    // Reconcile DB work that lost a Redis notification. Claims and checkpoints are idempotent.
    await scoped(db, workspace.id, async (tx) => {
      const stranded = await rows<{ id: string }>(
        tx,
        sql`SELECT j.id FROM discovery_jobs j WHERE j.workspace_id=${workspace.id} AND ((j.state='queued' AND j.updated_at<now()-interval '30 seconds') OR (j.state='running' AND j.lease_until<now())) AND NOT EXISTS(SELECT 1 FROM outbox_events o WHERE o.job_id=j.id AND o.workspace_id=j.workspace_id AND o.dispatched_at IS NULL) LIMIT 20`,
      );
      for (const job of stranded)
        await tx.execute(
          sql`INSERT INTO outbox_events(id,workspace_id,job_id) VALUES(${randomUUID()},${workspace.id},${job.id})`,
        );
    });
    const pending = await scoped(db, workspace.id, (tx) =>
      rows<{ id: string; job_id: string }>(
        tx,
        sql`SELECT id,job_id FROM outbox_events WHERE workspace_id=${workspace.id} AND dispatched_at IS NULL ORDER BY created_at LIMIT 50`,
      ),
    );
    for (const event of pending) {
      await queue.add(
        'discover',
        { id: event.job_id, workspaceId: workspace.id },
        { jobId: event.id },
      );
      await scoped(db, workspace.id, async (tx) => {
        await tx.execute(
          sql`UPDATE outbox_events SET dispatched_at=now() WHERE id=${event.id} AND workspace_id=${workspace.id}`,
        );
      });
    }
  }
}
export function createWorker(db: Database) {
  const worker = new Worker<{ id: string; workspaceId: string; kind?: string }>(
    'businessos-discovery',
    async (job) => {
      if (job.data.kind === 'enrichment')
        await runEnrichmentBatch(db, job.data.workspaceId, job.data.id);
      else await runDiscoveryJob(db, job.data.workspaceId, job.data.id);
    },
    { connection: redisConnection(), concurrency: 2 },
  );
  worker.on('error', (error) =>
    console.error(JSON.stringify({ event: 'worker.error', message: error.message })),
  );
  worker.on('failed', (job, error) =>
    console.error(
      JSON.stringify({ event: 'worker.failed', jobId: job?.id, message: error.message }),
    ),
  );
  return worker;
}
