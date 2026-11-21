import { describe, it, expect } from 'vitest';
import { randomUUID } from 'node:crypto';
import { connectDatabase, migrate, rows, sql } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { BusinessService } from '../apps/server/src/service';
import { createQueue, createWorker, dispatchOutbox } from '../apps/server/src/queue';
import { DEFAULT_SEARCH } from '@businessos/core';

// Opt-in: use a dedicated local/CI database. This test creates clearly labeled fixtures.
describe.skipIf(process.env.RUN_INFRASTRUCTURE_TESTS !== 'true')(
  'PostgreSQL/PostGIS + Redis/BullMQ',
  () => {
    it('migrates PostGIS, dispatches transactionally, and completes through a real worker', async () => {
      const db = await connectDatabase({ mode: 'postgres' });
      const queue = createQueue();
      const worker = createWorker(db);
      try {
        await migrate(db);
        await seed(db);
        const spatial = await rows<{ inside: boolean }>(
          db.orm,
          sql`SELECT ST_DWithin(ST_SetSRID(ST_MakePoint(-80.8431,35.2271),4326)::geography,ST_SetSRID(ST_MakePoint(-80.8431,35.2271),4326)::geography,1000) AS inside`,
        );
        expect(spatial[0].inside).toBe(true);
        const service = new BusinessService(db);
        const job = await service.createJob(
          'local-admin',
          'dizzle',
          { ...DEFAULT_SEARCH, name: 'EXAMPLE infrastructure validation' },
          randomUUID(),
        );
        await dispatchOutbox(db, queue);
        await expect
          .poll(
            async () => {
              await dispatchOutbox(db, queue);
              return (await service.snapshot('local-admin', 'dizzle')).jobs.find(
                (j) => j.id === job.id,
              )?.state;
            },
            { timeout: 20000 },
          )
          .toBe('completed');
        expect(await service.results('local-admin', 'dizzle', job.id)).toHaveLength(8);
      } finally {
        await worker.close();
        await queue.close();
        await db.close();
      }
    }, 30000);
  },
);
