import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { connectDatabase, migrate, rows, scoped, sql } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { evaluateWebsiteClaims } from '@businessos/providers';
import { persistClaims } from '../apps/server/src/enrichment/store';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { CoverageService } from '../apps/server/src/enrichment/coverage-service';
import { runEnrichmentBatch } from '../apps/server/src/enrichment/engine';
const baseline = JSON.parse(await readFile('artifacts/live-enrichment-report.json', 'utf8')) as {
  leads: { id: string; emails: { email: string }[]; people: { name: string; role: string }[] }[];
  currentPages: { locationId: string; pages: { page: { status: string; url: string } }[] }[];
};
const db = await connectDatabase({ mode: 'portable', dataDir: '.data/live-validation' });
try {
  await migrate(db);
  await seed(db);
  const service = new EnrichmentService(db),
    coverage = new CoverageService(db),
    reportOnly = process.argv.includes('--report-only');
  const batch = reportOnly
    ? (await service.snapshot('local-admin', 'dizzle')).jobs[0]
    : await service.create(
        'local-admin',
        'dizzle',
        {
          locationIds: baseline.leads.map((l) => l.id),
          mode: 'all',
          fullResearch: true,
          maxLeads: 30,
          maxPages: 8,
          maxRequests: 240,
          budgetCents: 0,
        },
        randomUUID(),
      );
  console.log(
    JSON.stringify({
      event: reportOnly ? 'reporting' : 'started',
      batchId: batch.id,
      records: 27,
      scope: 'isolated Charlotte validation; no paid calls',
    }),
  );
  if (!reportOnly) await runEnrichmentBatch(db, 'dizzle', batch.id);
  if (reportOnly && process.argv.includes('--reclassify')) {
    const records = await scoped(db, 'dizzle', (tx) =>
      rows<{
        location_id: string;
        page: { claims: unknown[] };
        company_id: string;
        is_example: boolean;
      }>(
        tx,
        sql`SELECT p.location_id,p.page,l.company_id,l.is_example FROM research_pages p JOIN enrichment_jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id JOIN store_locations l ON l.id=p.location_id AND l.workspace_id=p.workspace_id WHERE p.workspace_id='dizzle' AND j.batch_id=${batch.id} AND p.page->>'status'='success'`,
      ),
    );
    for (const record of records)
      await scoped(db, 'dizzle', async (tx) => {
        const { ResearchClaim } = await import('@businessos/core');
        await persistClaims(
          tx,
          'dizzle',
          { id: record.location_id, company_id: record.company_id },
          evaluateWebsiteClaims(
            record.page.claims.map((c) => ResearchClaim.parse(c)),
            record.is_example,
          ),
        );
      });
  }
  const snapshot = await service.snapshot('local-admin', 'dizzle', { pageSize: 100 }),
    leads = snapshot.leads.filter((l) => baseline.leads.some((b) => b.id === l.id)),
    report = await coverage.report('local-admin', 'dizzle');
  const pages = await scoped(db, 'dizzle', (tx) =>
    rows<{
      location_id: string;
      page: {
        status: string;
        url: string;
        rendered?: boolean;
        claims: {
          kind: string;
          value: string;
          person: string | null;
          association: string;
          sourceUrl: string;
        }[];
      };
    }>(
      tx,
      sql`SELECT p.location_id,p.page FROM research_pages p JOIN enrichment_jobs j ON j.id=p.job_id AND j.workspace_id=p.workspace_id WHERE p.workspace_id='dizzle' AND j.batch_id=${batch.id} ORDER BY p.created_at`,
    ),
  );
  const oldEmails = new Set(baseline.leads.flatMap((l) => l.emails.map((e) => e.email))),
    oldPeople = new Set(baseline.leads.flatMap((l) => l.people.map((p) => p.name + '|' + p.role))),
    emails = [...new Set(leads.flatMap((l) => l.emails.map((e) => e.email)))];
  const previouslyUsable = new Set(
    baseline.currentPages
      .filter((l) => l.pages.some((p) => p.page.status === 'success'))
      .map((l) => l.locationId),
  );
  const usable = new Set(
    pages.filter((p) => p.page.status === 'success').map((p) => p.location_id),
  );
  const output = {
    observedAt: new Date().toISOString(),
    batch: snapshot.jobs.find((j) => j.id === batch.id),
    businessesProcessed: leads.length,
    websitesAttempted: report.sites.filter((s) =>
      pages.some((p) => p.location_id === s.location_id),
    ).length,
    usableWebsiteLocations: usable.size,
    recoveredLocations: [...usable].filter((id) => !previouslyUsable.has(id)),
    usablePages: pages.filter((p) => p.page.status === 'success').length,
    renderedPages: pages.filter((p) => p.page.rendered).length,
    renderedUsablePages: pages.filter((p) => p.page.rendered && p.page.status === 'success').length,
    newUniqueEmails: emails.filter((e) => !oldEmails.has(e)),
    newEmailAssociations: leads.flatMap((l) =>
      l.emails
        .filter((e) => !oldEmails.has(e.email))
        .map((e) => ({
          business: l.name,
          email: e.email,
          association: e.association,
          sourceUrl: e.source_url,
        })),
    ),
    newPeople: leads.flatMap((l) =>
      l.people
        .filter((p) => !oldPeople.has((p.name ?? '') + '|' + p.role))
        .map((p) => ({ business: l.name, ...p })),
    ),
    personEmailAssociations: leads.flatMap((l) =>
      l.emails.filter((e) => e.association === 'person'),
    ),
    stillMissingEmails: leads.filter((l) => !l.emails.length && !l.email).length,
    reviewCandidates: report.entities.filter((e) => e.decision === 'review').length,
    unknownDeliverability: leads
      .flatMap((l) => l.emails)
      .every((e) => e.deliverability !== 'deliverable'),
    providerCostCents: 0,
    report,
    pages,
    leads,
  };
  await writeFile('artifacts/phase4-live-report.json', JSON.stringify(output, null, 2));
  console.log(
    JSON.stringify({ ...output, report: undefined, pages: undefined, leads: undefined }, null, 2),
  );
} finally {
  await db.close();
}
