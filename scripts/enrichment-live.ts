import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { connectDatabase, migrate, rows, scoped, sql } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { runEnrichmentBatch } from '../apps/server/src/enrichment/engine';
const report = JSON.parse(await readFile('artifacts/live-overture-report.json', 'utf8')) as {
  records: { id: string; name: string; email: string | null; website: string | null }[];
};
const db = await connectDatabase({ mode: 'portable', dataDir: '.data/live-validation' });
try {
  await migrate(db);
  await seed(db);
  const service = new EnrichmentService(db);
  const batch = process.argv.includes('--report-only')
    ? (await service.snapshot('local-admin', 'dizzle')).jobs[0]
    : await service.create(
        'local-admin',
        'dizzle',
        {
          locationIds: report.records.map((l) => l.id),
          mode: 'all',
          maxLeads: 30,
          maxPages: 5,
          maxRequests: 180,
          budgetCents: 0,
        },
        randomUUID(),
      );
  console.log(
    JSON.stringify({
      event: 'started',
      batchId: batch.id,
      leads: report.records.length,
      websites: report.records.filter((l) => l.website).length,
    }),
  );
  if (!process.argv.includes('--report-only')) await runEnrichmentBatch(db, 'dizzle', batch.id);
  const snapshot = await service.snapshot('local-admin', 'dizzle', { pageSize: 100 });
  const leads = snapshot.leads.filter((l) => report.records.some((r) => r.id === l.id));
  const details = [];
  const currentPages: {
    locationId: string;
    pages: { page: { status: string; url: string; error: string | null } }[];
  }[] = [];
  for (const lead of leads) {
    const pages = await scoped(db, 'dizzle', (tx) =>
      rows<{ page: { status: string; url: string; error: string | null } }>(
        tx,
        sql`SELECT p.page FROM research_pages p JOIN enrichment_jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id WHERE p.workspace_id='dizzle' AND j.batch_id=${batch.id} AND p.location_id=${lead.id}`,
      ),
    );
    currentPages.push({ locationId: lead.id, pages });
  }
  for (const l of leads) details.push(await service.detail('local-admin', 'dizzle', l.id));
  const existing = new Set(report.records.flatMap((l) => (l.email ? [l.email.toLowerCase()] : [])));
  const emails = [...new Set(leads.flatMap((l) => l.emails.map((e) => e.email)))];
  const output = {
    observedAt: new Date().toISOString(),
    batch: snapshot.jobs.find((j) => j.id === batch.id),
    businessesResearched: leads.length,
    websitesAvailable: report.records.filter((l) => l.website).length,
    websitesSuccessfullyResearched: currentPages.filter((d) =>
      d.pages.some((p) => p.page.status === 'success'),
    ).length,
    currentPages,
    newUniqueBusinessEmails: emails.filter((e) => !existing.has(e)),
    existingEmailChecks: leads.flatMap((l) => l.emails.filter((e) => existing.has(e.email))),
    owners: leads.flatMap((l) =>
      l.people.filter((p) => p.role === 'owner').map((p) => ({ business: l.name, ...p })),
    ),
    buyers: leads.flatMap((l) =>
      l.people.filter((p) => p.role === 'buyer').map((p) => ({ business: l.name, ...p })),
    ),
    personEmailAssociations: leads.flatMap((l) => l.emails.filter((e) => e.kind === 'person')),
    stillMissingEmails: leads.filter((l) => !l.emails.length && !l.email).length,
    providerCostCents: 0,
    details,
    leads,
  };
  await mkdir('artifacts', { recursive: true });
  await writeFile('artifacts/live-enrichment-report.json', JSON.stringify(output, null, 2));
  console.log(
    JSON.stringify(
      { ...output, details: undefined, leads: undefined, currentPages: undefined },
      null,
      2,
    ),
  );
} finally {
  await db.close();
}
