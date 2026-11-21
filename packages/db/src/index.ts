import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { sql, type SQL } from 'drizzle-orm';
import { readFile, readdir, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import lockfile from 'proper-lockfile';
import * as schema from './schema';
export type Db =
  ReturnType<typeof drizzlePglite<typeof schema>> | ReturnType<typeof drizzlePg<typeof schema>>;
export type Executor = Pick<Db, 'execute'>;
export type Database = {
  orm: Db;
  mode: 'portable' | 'postgres';
  close: () => Promise<void>;
  raw: (query: string) => Promise<unknown>;
  applyMigration: (content: string, name: string, checksum: string) => Promise<void>;
};
export async function connectDatabase(options?: {
  memory?: boolean;
  dataDir?: string;
  mode?: string;
}): Promise<Database> {
  const mode = options?.mode ?? process.env.RUNTIME_MODE ?? 'portable';
  if (mode === 'postgres') {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required in postgres mode.');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
    return {
      orm: drizzlePg(pool, { schema }),
      mode,
      close: () => pool.end(),
      raw: (q) => pool.query(q),
      applyMigration: async (content, name, checksum) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SELECT pg_advisory_xact_lock(98761234)');
          const existing = await client.query(
            'SELECT checksum FROM schema_migrations WHERE name=$1',
            [name],
          );
          if (existing.rows.length) {
            if (existing.rows[0].checksum !== checksum)
              throw new Error(`Migration checksum mismatch: ${name}`);
          } else {
            await client.query(content);
            await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [
              name,
              checksum,
            ]);
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
      },
    };
  }
  if (mode !== 'portable') throw new Error('RUNTIME_MODE must be portable or postgres.');
  const dataDir = options?.memory
    ? undefined
    : resolve(options?.dataDir ?? process.env.DATA_DIR ?? '.data/postgres');
  if (dataDir) await mkdir(dataDir, { recursive: true });
  // PGlite is not a multi-process server. Never allow a second owner of a data directory.
  const unlock = dataDir
    ? await lockfile.lock(dataDir, { realpath: false, retries: 0, stale: 60000, update: 10000 })
    : undefined;
  const pg = new PGlite(dataDir);
  try {
    await pg.waitReady;
  } catch (error) {
    await unlock?.();
    throw error;
  }
  return {
    orm: drizzlePglite(pg, { schema }),
    mode: 'portable',
    close: async () => {
      try {
        await pg.close();
      } finally {
        await unlock?.();
      }
    },
    raw: (q) => pg.exec(q),
    applyMigration: async (content, name, checksum) => {
      await pg.transaction(async (tx) => {
        await tx.exec(content);
        await tx.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)', [
          name,
          checksum,
        ]);
      });
    },
  };
}
export async function rows<T extends Record<string, unknown>>(
  db: Executor,
  statement: SQL,
): Promise<T[]> {
  return (await db.execute(statement)).rows as T[];
}
export async function migrate(db: Database) {
  await db.raw(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
  );
  const folder = resolve(dirname(fileURLToPath(import.meta.url)), '../migrations');
  for (const name of (await readdir(folder)).filter((n) => n.endsWith('.sql')).sort()) {
    if (name.includes('postgis') && db.mode === 'portable') continue;
    const content = await readFile(resolve(folder, name), 'utf8');
    const checksum = createHash('sha256').update(content).digest('hex');
    const existing = await rows<{ checksum: string }>(
      db.orm,
      sql`SELECT checksum FROM schema_migrations WHERE name=${name}`,
    );
    if (existing.length) {
      if (existing[0].checksum !== checksum)
        throw new Error(`Migration checksum mismatch: ${name}`);
      continue;
    }
    await db.applyMigration(content, name, checksum);
  }
}
export async function scoped<T>(
  db: Database,
  workspaceId: string,
  fn: (tx: Executor) => Promise<T>,
): Promise<T> {
  return db.orm.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.workspace_id',${workspaceId},true)`);
    return fn(tx);
  });
}
export { sql, schema };
