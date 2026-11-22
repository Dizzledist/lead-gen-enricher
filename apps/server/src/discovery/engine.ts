import { randomUUID } from 'node:crypto';
import { sql, rows, scoped, type Database, type Executor } from '@businessos/db';
import { AppError, type SearchConfig } from '@businessos/core';
import {
  SafeJsonTransport,
  CensusGeography,
  planPartitions,
  OsmDiscoveryAdapter,
  OvertureDiscoveryAdapter,
  latestOvertureRelease,
  SourceError,
  subdivideOsmPartition,
  type Boundary,
  type Partition,
  type PagedDiscoveryAdapter,
  type JsonTransport,
  type SourceId,
} from '@businessos/providers';
import { type AgentDefinition } from '@businessos/agents';
import { discoverPageWithHarness } from '../../../../packages/agents/src/discovery';
import { boundaryCache, sourceSettings } from './sources';
import { ingestPage } from './ingest';
export type DiscoveryRuntime = {
  geography: Pick<CensusGeography, 'resolve'>;
  adapters: Partial<Record<SourceId, PagedDiscoveryAdapter>>;
  release: (signal: AbortSignal) => Promise<string>;
};
const transport = new SafeJsonTransport([
  'tigerweb.geo.census.gov',
  'stac.overturemaps.org',
  'overpass-api.de',
  ...(process.env.APPROVED_DISCOVERY_HOSTS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
]);
export function discoveryRuntime(db: Database, http: JsonTransport = transport): DiscoveryRuntime {
  return {
    geography: new CensusGeography(http, boundaryCache(db)),
    adapters: { osm: new OsmDiscoveryAdapter(http), overture: new OvertureDiscoveryAdapter(http) },
    release: (signal) => latestOvertureRelease(http, signal),
  };
}
async function sourceLease<T>(
  db: Database,
  id: string,
  signal: AbortSignal,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const token = randomUUID();
  await db.orm.execute(
    sql`INSERT INTO provider_leases(source_id) VALUES(${id}) ON CONFLICT DO NOTHING`,
  );
  while (true) {
    signal.throwIfAborted();
    const lock = await rows(
      db.orm,
      sql`UPDATE provider_leases SET owner=${token},expires_at=now()+interval '90 seconds' WHERE source_id=${id} AND expires_at<=now() AND next_request_at<=now() RETURNING source_id`,
    );
    if (lock.length) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  const leaseController = new AbortController();
  let renewing = false;
  const renewal = setInterval(() => {
    if (renewing) return;
    renewing = true;
    void rows(
      db.orm,
      sql`UPDATE provider_leases SET expires_at=now()+interval '90 seconds' WHERE source_id=${id} AND owner=${token} RETURNING source_id`,
    )
      .then((result) => {
        if (!result.length) leaseController.abort();
      })
      .catch(() => leaseController.abort())
      .finally(() => {
        renewing = false;
      });
  }, 10000);
  try {
    return await operation(AbortSignal.any([signal, leaseController.signal]));
  } finally {
    clearInterval(renewal);
    while (renewing) await new Promise((resolve) => setTimeout(resolve, 10));
    await db.orm.execute(
      sql`UPDATE provider_leases SET owner=NULL,expires_at=now(),next_request_at=now()+interval '1500 milliseconds' WHERE source_id=${id} AND owner=${token}`,
    );
  }
}
export async function runRealDiscovery(
  db: Database,
  workspaceId: string,
  jobId: string,
  leaseToken: string,
  agentId: string,
  config: SearchConfig,
  runtime = discoveryRuntime(db),
) {
  const controller = new AbortController();
  let heartbeatBusy = false;
  const fence = async <T>(fn: (tx: Executor) => Promise<T>) =>
    scoped(db, workspaceId, async (tx) => {
      const current = await rows(
        tx,
        sql`SELECT id FROM discovery_jobs WHERE id=${jobId} AND workspace_id=${workspaceId} AND state='running' AND lease_token=${leaseToken} FOR UPDATE`,
      );
      if (!current.length) {
        controller.abort();
        return undefined;
      }
      return fn(tx);
    });
  const heartbeat = setInterval(() => {
    if (heartbeatBusy) return;
    heartbeatBusy = true;
    void scoped(db, workspaceId, async (tx) => {
      const result = await rows(
        tx,
        sql`UPDATE discovery_jobs SET lease_until=now()+interval '30 seconds' WHERE id=${jobId} AND workspace_id=${workspaceId} AND state='running' AND lease_token=${leaseToken} RETURNING id`,
      );
      if (!result.length) controller.abort();
    })
      .catch(() => controller.abort())
      .finally(() => {
        heartbeatBusy = false;
      });
  }, 1000);
  try {
    let boundaries = await scoped(db, workspaceId, (tx) =>
      rows<{ boundary: Boundary }>(
        tx,
        sql`SELECT boundary FROM job_geographies WHERE workspace_id=${workspaceId} AND job_id=${jobId}`,
      ),
    );
    if (!boundaries.length) {
      const resolved = await sourceLease(db, 'census', controller.signal, (activeSignal) =>
        runtime.geography.resolve(config, activeSignal),
      );
      const partitions = planPartitions(resolved);
      await fence(async (tx) => {
        for (const boundary of resolved)
          await tx.execute(
            sql`INSERT INTO job_geographies(workspace_id,job_id,boundary_id,boundary) VALUES(${workspaceId},${jobId},${boundary.id},${JSON.stringify(boundary)}::jsonb) ON CONFLICT DO NOTHING`,
          );
        if (db.mode === 'postgres')
          await tx.execute(
            sql`UPDATE job_geographies SET geom=ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON((boundary->'geometry'->'geometry')::text),4326)) WHERE workspace_id=${workspaceId} AND job_id=${jobId}`,
          );
        for (const sourceId of config.sources) {
          await tx.execute(
            sql`INSERT INTO discovery_source_runs(id,workspace_id,job_id,source_id) VALUES(${randomUUID()},${workspaceId},${jobId},${sourceId}) ON CONFLICT DO NOTHING`,
          );
          for (const partition of partitions)
            await tx.execute(
              sql`INSERT INTO discovery_partitions(id,workspace_id,job_id,source_id,partition_key,boundary_id,partition) VALUES(${randomUUID()},${workspaceId},${jobId},${sourceId},${partition.id},${partition.boundaryId},${JSON.stringify(partition)}::jsonb) ON CONFLICT DO NOTHING`,
            );
        }
        await tx.execute(
          sql`INSERT INTO audit_events(id,workspace_id,actor_id,action,entity_id,details) VALUES(${randomUUID()},${workspaceId},${agentId},'discovery.geography_planned',${jobId},${JSON.stringify({ boundaries: resolved.map((b) => ({ id: b.id, name: b.name, sourceUrl: b.sourceUrl })), partitions: partitions.length })}::jsonb)`,
        );
      });
      boundaries = resolved.map((boundary) => ({ boundary }));
    }
    if (controller.signal.aborted) return false;
    for (const sourceId of config.sources) {
      const adapter = runtime.adapters[sourceId];
      const setting = (await sourceSettings(db, workspaceId)).find((s) => s.id === sourceId);
      if (!adapter || !setting?.enabled) {
        await fence(async (tx) => {
          await tx.execute(
            sql`UPDATE discovery_source_runs SET state='failed',error_count=error_count+1,last_error='Source is disabled or unavailable',coverage_partial=true WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
          );
        });
        continue;
      }
      let release: string | undefined;
      try {
        if (sourceId === 'overture') {
          const [stored] = await scoped(db, workspaceId, (tx) =>
            rows<{ release: string | null }>(
              tx,
              sql`SELECT release FROM discovery_source_runs WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
            ),
          );
          release = stored?.release ?? (await runtime.release(controller.signal));
        }
        await fence(async (tx) => {
          await tx.execute(
            sql`UPDATE discovery_source_runs SET state='running',release=${release ?? null},started_at=coalesce(started_at,now()) WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
          );
        });
        while (!controller.signal.aborted) {
          const [part] = await scoped(db, workspaceId, (tx) =>
            rows<{ id: string; partition: Partition; boundary_id: string; cursor: string | null }>(
              tx,
              sql`SELECT id,partition,boundary_id,cursor FROM discovery_partitions WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId} AND state IN ('pending','running') ORDER BY partition_key LIMIT 1`,
            ),
          );
          if (!part) break;
          const [usage] = await scoped(db, workspaceId, (tx) =>
            rows<{ requests: number; count: string }>(
              tx,
              sql`SELECT r.requests,(SELECT count(*)::text FROM discovery_job_leads l WHERE l.workspace_id=${workspaceId} AND l.job_id=${jobId}) AS count FROM discovery_source_runs r WHERE r.workspace_id=${workspaceId} AND r.job_id=${jobId} AND r.source_id=${sourceId}`,
            ),
          );
          if (
            usage.requests >=
              Math.min(setting.maxRequests, config.maxRequests ?? setting.maxRequests) ||
            Number(usage.count) >= (config.maxRecords ?? 1000)
          ) {
            await fence(async (tx) => {
              await tx.execute(
                sql`UPDATE discovery_partitions SET state='limited',updated_at=now() WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId} AND state IN ('pending','running')`,
              );
              await tx.execute(
                sql`UPDATE discovery_source_runs SET state='limited',coverage_partial=true,last_error='Configured request or record limit reached; geographic coverage is partial.' WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
              );
            });
            break;
          }
          const boundary = boundaries.find((b) => b.boundary.id === part.boundary_id)!.boundary;
          const grants = await scoped(db, workspaceId, (tx) =>
            rows<{ tool_id: string; definition: AgentDefinition }>(
              tx,
              sql`SELECT g.tool_id,d.definition FROM tool_grants g JOIN agents a ON a.id=g.agent_id AND a.workspace_id=g.workspace_id JOIN agent_definitions d ON d.id=a.definition_id WHERE g.workspace_id=${workspaceId} AND g.agent_id=${agentId} AND g.workflow_key='lead-discovery-v1' AND a.enabled=true`,
            ),
          );
          if (!grants.length)
            throw new SourceError(
              'TOOL_FORBIDDEN',
              'The discovery agent is disabled or has no grants.',
            );
          if (!(await sourceSettings(db, workspaceId)).find((s) => s.id === sourceId)?.enabled)
            throw new SourceError('SOURCE_DISABLED', 'Administrator disabled this source.');
          const started = Date.now();
          try {
            const page = await sourceLease(db, sourceId, controller.signal, (activeSignal) =>
              discoverPageWithHarness(
                adapter,
                {
                  config,
                  boundary,
                  partition: part.partition,
                  cursor: part.cursor,
                  pageSize: Math.min(
                    setting.pageSize,
                    Math.max(1, (config.maxRecords ?? 1000) - Number(usage.count)),
                  ),
                  release,
                  signal: activeSignal,
                },
                workspaceId,
                {
                  agent: { ...grants[0].definition, id: agentId, workspaceId },
                  tools: grants.map((g) => g.tool_id),
                },
              ),
            );
            if (!page.done && page.cursor === part.cursor)
              throw new SourceError('CURSOR_STALLED', 'Provider cursor did not advance.');
            await fence(async (tx) => {
              const remaining = Math.max(0, (config.maxRecords ?? 1000) - Number(usage.count));
              const accepted = page.records.slice(0, remaining);
              const limited = accepted.length < page.records.length;
              const imported = await ingestPage(tx, workspaceId, jobId, accepted);
              if (db.mode === 'postgres')
                await tx.execute(
                  sql`UPDATE store_locations SET geo=ST_SetSRID(ST_MakePoint(longitude,latitude),4326)::geography WHERE workspace_id=${workspaceId} AND id IN (SELECT location_id FROM discovery_job_leads WHERE workspace_id=${workspaceId} AND job_id=${jobId}) AND latitude IS NOT NULL AND longitude IS NOT NULL AND is_example=false`,
                );
              await tx.execute(
                sql`UPDATE discovery_partitions SET state=${page.done ? 'completed' : 'running'},cursor=${page.cursor},requests=requests+${page.requests},updated_at=now() WHERE id=${part.id} AND workspace_id=${workspaceId}`,
              );
              await tx.execute(
                sql`UPDATE discovery_source_runs SET requests=requests+${page.requests},listings=listings+${page.records.length},inserted=inserted+${imported.inserted},matched=matched+${imported.matched},review_count=review_count+${imported.reviewCount},rejected=rejected+${page.rejected},elapsed_ms=elapsed_ms+${Date.now() - started},coverage_partial=coverage_partial OR ${limited} WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
              );
              await tx.execute(
                sql`UPDATE discovery_jobs SET records_found=(SELECT count(*) FROM discovery_job_leads WHERE workspace_id=${workspaceId} AND job_id=${jobId}),duplicates=duplicates+${imported.matched},progress=least(80,1+(SELECT count(*)*79/greatest(1,(SELECT count(*) FROM discovery_partitions WHERE workspace_id=${workspaceId} AND job_id=${jobId})) FROM discovery_partitions WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND state='completed')),updated_at=now() WHERE workspace_id=${workspaceId} AND id=${jobId}`,
              );
              await tx.execute(
                sql`INSERT INTO audit_events(id,workspace_id,actor_id,action,entity_id,details) VALUES(${randomUUID()},${workspaceId},${agentId},'discovery.page_imported',${jobId},${JSON.stringify({ sourceId, partition: part.partition.id, scanned: page.scanned, accepted: accepted.length, ...imported, cursor: page.cursor })}::jsonb)`,
              );
            });
          } catch (error) {
            if (controller.signal.aborted) return false;
            if (
              sourceId === 'osm' &&
              error instanceof SourceError &&
              ['PARTITION_TOO_DENSE', 'RESULT_LIMIT'].includes(error.code)
            ) {
              const children = subdivideOsmPartition(part.partition);
              if (children.length) {
                await fence(async (tx) => {
                  await tx.execute(
                    sql`UPDATE discovery_partitions SET state='completed',requests=requests+1,error=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND id=${part.id}`,
                  );
                  for (const child of children)
                    await tx.execute(
                      sql`INSERT INTO discovery_partitions(id,workspace_id,job_id,source_id,partition_key,boundary_id,partition) VALUES(${randomUUID()},${workspaceId},${jobId},${sourceId},${child.id},${part.boundary_id},${JSON.stringify(child)}::jsonb) ON CONFLICT DO NOTHING`,
                    );
                  await tx.execute(
                    sql`UPDATE discovery_source_runs SET requests=requests+1,elapsed_ms=elapsed_ms+${Date.now() - started} WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
                  );
                  await tx.execute(
                    sql`INSERT INTO audit_events(id,workspace_id,actor_id,action,entity_id,details) VALUES(${randomUUID()},${workspaceId},${agentId},'discovery.partition_subdivided',${jobId},${JSON.stringify({ sourceId, parent: part.partition.id, children: children.map((c) => c.id), reason: error.code })}::jsonb)`,
                  );
                });
                continue;
              }
            }
            const message = error instanceof Error ? error.message : 'Source page failed.';
            await fence(async (tx) => {
              await tx.execute(
                sql`UPDATE discovery_partitions SET state='failed',error=${message},updated_at=now() WHERE id=${part.id} AND workspace_id=${workspaceId}`,
              );
              await tx.execute(
                sql`UPDATE discovery_source_runs SET requests=requests+1,error_count=error_count+1,last_error=${message},coverage_partial=true,elapsed_ms=elapsed_ms+${Date.now() - started} WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
              );
              await tx.execute(
                sql`UPDATE workspace_sources SET last_error=${message},updated_at=now() WHERE workspace_id=${workspaceId} AND source_id=${sourceId}`,
              );
            });
          }
        }
        await fence(async (tx) => {
          await tx.execute(
            sql`UPDATE discovery_source_runs SET state=CASE WHEN state='limited' THEN 'limited' WHEN error_count>0 THEN 'partial' ELSE 'completed' END,finished_at=now() WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
          );
          await tx.execute(
            sql`UPDATE workspace_sources SET last_success_at=CASE WHEN EXISTS(SELECT 1 FROM discovery_source_runs WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId} AND requests>error_count) THEN now() ELSE last_success_at END,last_error=CASE WHEN EXISTS(SELECT 1 FROM discovery_source_runs WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId} AND error_count=0) THEN NULL ELSE last_error END WHERE workspace_id=${workspaceId} AND source_id=${sourceId}`,
          );
        });
      } catch (error) {
        if (controller.signal.aborted) return false;
        const message = error instanceof Error ? error.message : 'Source unavailable.';
        await fence(async (tx) => {
          await tx.execute(
            sql`UPDATE discovery_source_runs SET state='failed',last_error=${message},error_count=error_count+1,coverage_partial=true,finished_at=now() WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND source_id=${sourceId}`,
          );
          await tx.execute(
            sql`UPDATE workspace_sources SET last_error=${message} WHERE workspace_id=${workspaceId} AND source_id=${sourceId}`,
          );
        });
      }
    }
    if (controller.signal.aborted) return false;
    const results = await scoped(db, workspaceId, (tx) =>
      rows<{
        source_id: string;
        requests: number;
        error_count: number;
        last_error: string | null;
        coverage_partial: boolean;
      }>(
        tx,
        sql`SELECT * FROM discovery_source_runs WHERE workspace_id=${workspaceId} AND job_id=${jobId}`,
      ),
    );
    const warnings = results
      .filter((r) => r.coverage_partial)
      .map((r) => `${r.source_id}: ${r.last_error ?? 'Partial coverage'}`);
    await fence(async (tx) => {
      await tx.execute(
        sql`UPDATE discovery_jobs SET coverage_partial=${warnings.length > 0},warnings=${JSON.stringify(warnings)}::jsonb WHERE workspace_id=${workspaceId} AND id=${jobId}`,
      );
    });
    if (!results.some((r) => r.requests > r.error_count))
      throw new AppError(
        'ALL_SOURCES_FAILED',
        'All selected sources failed. Inspect the source-level errors before retrying.',
        422,
      );
    return true;
  } finally {
    clearInterval(heartbeat);
    controller.abort();
    while (heartbeatBusy) await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
