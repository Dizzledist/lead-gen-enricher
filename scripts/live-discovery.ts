import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { connectDatabase, migrate } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { BusinessService, runDiscoveryJob } from '../apps/server/src/service';
import { DEFAULT_SEARCH } from '@businessos/core';
import { CensusGeography, SafeJsonTransport, planPartitions } from '@businessos/providers';
const source = process.argv.includes('--overture') ? 'overture' : 'osm';
// Deliberately bounded and separate from the user's running application database.
const db = await connectDatabase({ mode: 'portable', dataDir: '.data/live-validation' });
try {
  await migrate(db);
  await seed(db);
  const service = new BusinessService(db);
  const config = {
    ...DEFAULT_SEARCH,
    name: `LIVE VALIDATION · Charlotte · ${source}`,
    scope: 'radius' as const,
    radiusMiles: 3,
    sources: [source as 'osm' | 'overture'],
    maxRequests: 4,
    maxRecords: 30,
  };
  const job = await service.createJob('local-admin', 'dizzle', config, randomUUID());
  await runDiscoveryJob(db, 'dizzle', job.id, 0);
  const snapshot = await service.snapshot('local-admin', 'dizzle');
  const saved = snapshot.jobs.find((j) => j.id === job.id)!;
  const records = await service.results('local-admin', 'dizzle', job.id);
  const http = new SafeJsonTransport();
  const ca = await new CensusGeography(http).resolve(
    { ...DEFAULT_SEARCH, city: 'San Diego', states: ['CA'] },
    AbortSignal.timeout(60000),
  );
  await mkdir('artifacts', { recursive: true });
  const report = {
    source,
    observedAt: new Date().toISOString(),
    job: saved,
    recordCount: records.length,
    records,
    secondState: {
      state: 'CA',
      geography: ca.map((b) => ({ id: b.id, name: b.name, sourceUrl: b.sourceUrl })),
      partitions: planPartitions(ca).length,
    },
  };
  await writeFile(`artifacts/live-${source}-report.json`, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        source,
        state: saved.state,
        partial: saved.coveragePartial,
        count: records.length,
        sourceStats: saved.sourceStats,
        secondState: report.secondState,
        report: `artifacts/live-${source}-report.json`,
      },
      null,
      2,
    ),
  );
  if (saved.state !== 'completed') process.exitCode = 1;
} finally {
  await db.close();
}
