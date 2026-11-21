import 'dotenv/config';
import { connectDatabase, migrate, rows, sql } from './index';
import { seed } from './seed';
const command = process.argv[2];
// Validation always uses a clean, in-memory PostgreSQL engine, never the running data directory.
const db = await connectDatabase(
  command === 'validate' ? { memory: true, mode: 'portable' } : undefined,
);
try {
  await migrate(db);
  if (command === 'seed' || command === 'validate') await seed(db);
  if (command === 'validate') {
    await migrate(db);
    const tables = await rows<{ count: string }>(
      db.orm,
      sql`SELECT count(*)::text AS count FROM information_schema.tables WHERE table_schema='public'`,
    );
    console.log(
      `PASS: clean migrations, seed, repeat migration; ${tables[0].count} tables. PostGIS validation requires infrastructure mode.`,
    );
  } else console.log(`Database ${command} complete (${db.mode}).`);
} finally {
  await db.close();
}
