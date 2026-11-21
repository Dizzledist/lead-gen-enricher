import { sql, rows, scoped, type Database } from '@businessos/db';
import { sourceCatalog, type Boundary, type BoundaryCache } from '@businessos/providers';
import { AppError, type SourceSetting } from '@businessos/core';
export async function sourceSettings(db: Database, workspaceId: string): Promise<SourceSetting[]> {
  return scoped(db, workspaceId, async (tx) => {
    const settings = await rows<{
      source_id: string;
      enabled: boolean;
      max_requests: number;
      page_size: number;
      last_success_at: string | null;
      last_error: string | null;
    }>(tx, sql`SELECT * FROM workspace_sources WHERE workspace_id=${workspaceId}`);
    const counts = await rows<{ source_id: string; count: string }>(
      tx,
      sql`SELECT source_id,count(DISTINCT location_id)::text AS count FROM source_records WHERE workspace_id=${workspaceId} GROUP BY source_id`,
    );
    return sourceCatalog.map((source) => {
      const config = settings.find((s) => s.source_id === source.id);
      return {
        id: source.id,
        name: source.name,
        enabled: config?.enabled ?? source.id === 'mock',
        configured: source.id !== 'smokeshops',
        availability: config?.last_error
          ? 'degraded'
          : source.status === 'available'
            ? config?.last_success_at
              ? 'available'
              : 'not_checked'
            : source.status,
        description: source.description,
        attribution: source.attribution,
        maxRequests: config?.max_requests ?? 20,
        pageSize: config?.page_size ?? 200,
        lastSuccessAt: config?.last_success_at ?? null,
        lastError: config?.last_error ?? null,
        collected: Number(counts.find((c) => c.source_id === source.id)?.count ?? 0),
      };
    });
  });
}
export async function assertSourcesEnabled(db: Database, workspaceId: string, ids: string[]) {
  const settings = await sourceSettings(db, workspaceId);
  for (const id of ids) {
    const source = settings.find((s) => s.id === id);
    if (!source?.enabled || !source.configured)
      throw new AppError(
        'SOURCE_DISABLED',
        `${source?.name ?? id} is disabled or unconfigured. Enable an available provider in Sources.`,
        422,
      );
  }
}
export function boundaryCache(db: Database): BoundaryCache {
  return {
    get: async (key) => {
      const [row] = await rows<{ boundary: Boundary }>(
        db.orm,
        sql`SELECT boundary FROM geography_cache WHERE cache_key=${key} AND valid_until>now()`,
      );
      return row?.boundary ?? null;
    },
    set: async (key, boundary) => {
      await db.orm.execute(
        sql`INSERT INTO geography_cache(cache_key,boundary,source_url) VALUES(${key},${JSON.stringify(boundary)}::jsonb,${boundary.sourceUrl}) ON CONFLICT(cache_key) DO UPDATE SET boundary=excluded.boundary,source_url=excluded.source_url,retrieved_at=now(),valid_until=now()+interval '7 days'`,
      );
    },
  };
}
