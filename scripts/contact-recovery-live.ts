import 'dotenv/config';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { connectDatabase, migrate, rows, scoped, sql } from '@businessos/db';
import { canonicalDomain, normalize } from '@businessos/core';
import { seed } from '../packages/db/src/seed';
import { PipelineService, reconcilePipelines } from '../apps/server/src/pipeline/service';
import { RecoveryService } from '../apps/server/src/enrichment/recovery-service';
import { EnrichmentService } from '../apps/server/src/enrichment/service';
import { pendingEnrichment, runEnrichmentBatch } from '../apps/server/src/enrichment/engine';
const reportOnly = process.argv.includes('--report-only');
const followup = process.argv.includes('--candidate-followup');
if (!reportOnly && !followup && !process.argv.includes('--run'))
  throw new Error(
    'Use --run for the bounded permitted pilot, or --report-only to inspect saved results. This script never opens the normal app database.',
  );
type Row = Record<string, unknown>;
const vegas = JSON.parse(
  await readFile('.data/contact-recovery-work/vegas-baseline.json', 'utf8'),
) as {
  selected: Row[];
  details: { location: Row; people: Row[]; emails: Row[]; evidence: Row[] }[];
};
const charlotte = JSON.parse(
  await readFile('.data/contact-recovery-work/charlotte-baseline.json', 'utf8'),
) as {
  locations: Row[];
  companies: Row[];
  sources: Row[];
  observations: Row[];
  emails: Row[];
  contacts: Row[];
  contact_phones: Row[];
  research_profiles: Row[];
  research_evidence: Row[];
};
const charlotteNames = [
  'Crowntown Dispensary - Central',
  'Crowntown Dispensary - Noda',
  'High Life Smoke Shop Central',
  'Kanna CBD',
  'Lifted CBD Charlotte',
  "Smokes N' Stuff",
  'The Happy Camper Cannabis Dispensary',
  'The Happy Camper Cannabis Dispensary - Thca Flower, Delta 9 Thc, Thcp, Cbd,',
];
const selectedCharlotte = charlotte.locations.filter((l) =>
    charlotteNames.includes(String(l.name)),
  ),
  allLocations = [...vegas.details.map((d) => d.location), ...selectedCharlotte],
  ids = new Set(allLocations.map((l) => String(l.id)));
if (allLocations.some((l) => l.is_example !== false) || allLocations.length > 15)
  throw new Error('Pilot requires at most 15 existing real records, with preserved provenance.');
await mkdir('artifacts', { recursive: true });
const db = await connectDatabase({ mode: 'portable', dataDir: '.data/contact-recovery-pilot' });
try {
  await migrate(db);
  await seed(db);
  async function insert(
    table:
      | 'companies'
      | 'store_locations'
      | 'source_records'
      | 'source_observations'
      | 'contacts'
      | 'contact_emails'
      | 'contact_phones'
      | 'research_profiles'
      | 'research_evidence',
    values: Row[],
  ) {
    await scoped(db, 'dizzle', async (tx) => {
      for (const row of values) {
        await tx.execute(
          sql`INSERT INTO ${sql.raw(table)} SELECT * FROM jsonb_populate_record(NULL::${sql.raw(table)},${JSON.stringify(row)}::jsonb) ON CONFLICT DO NOTHING`,
        );
      }
    });
  }
  if (!reportOnly && !followup) {
    const companies = [
      ...charlotte.companies.filter((c) => allLocations.some((l) => l.company_id === c.id)),
      ...vegas.details.map((d) => ({
        id: d.location.company_id,
        workspace_id: 'dizzle',
        name: d.location.name,
        normalized_name: normalize(String(d.location.name)),
        domain: canonicalDomain(d.location.website as string | null),
        is_customer: false,
        is_example: false,
        created_at: d.location.created_at,
        updated_at: d.location.updated_at,
      })),
    ];
    await insert('companies', companies);
    await insert('store_locations', allLocations);
    const sources = charlotte.sources.filter((s) => ids.has(String(s.location_id))),
      observations = charlotte.observations.filter((o) =>
        sources.some((s) => s.id === o.source_record_id),
      );
    for (const lead of vegas.selected) {
      for (const evidence of (lead.sourceEvidence ?? []) as {
        sourceId: string;
        externalId: string;
        sourceUrl: string;
        license: string;
        observedAt: string;
        categoryMatch?: unknown;
      }[]) {
        const id =
            'saved-export-' +
            createHash('sha256')
              .update(String(lead.id) + '|' + evidence.sourceId + '|' + evidence.externalId)
              .digest('hex')
              .slice(0, 32),
          raw = { savedWorkspaceExport: true, record: lead };
        sources.push({
          id,
          workspace_id: 'dizzle',
          source_id: evidence.sourceId,
          external_id: evidence.externalId,
          location_id: lead.id,
          source_url: evidence.sourceUrl,
          license: evidence.license,
          raw,
          observed_at: evidence.observedAt,
          created_at: evidence.observedAt,
          last_seen_at: evidence.observedAt,
        });
        observations.push({
          id: randomUUID(),
          workspace_id: 'dizzle',
          source_record_id: id,
          observation_hash: createHash('sha256').update(JSON.stringify(raw)).digest('hex'),
          raw,
          normalized: { ...lead, isExample: false, origin: 'imported' },
          evidence: {
            categoryMatch: evidence.categoryMatch ?? null,
            importedFromSavedWorkspace: true,
          },
          observed_at: evidence.observedAt,
          created_at: evidence.observedAt,
        });
      }
    }
    await insert('source_records', sources);
    await insert('source_observations', observations);
    const contacts = [
        ...charlotte.contacts.filter((c) => ids.has(String(c.location_id))),
        ...vegas.details.flatMap((d) => d.people),
      ],
      contactIds = new Set(contacts.map((c) => String(c.id)));
    await insert('contacts', contacts);
    await insert('contact_emails', [
      ...charlotte.emails.filter((e) => contactIds.has(String(e.contact_id))),
      ...vegas.details.flatMap((d) => d.emails),
    ]);
    await insert(
      'contact_phones',
      charlotte.contact_phones.filter((p) => contactIds.has(String(p.contact_id))),
    );
    await insert(
      'research_profiles',
      charlotte.research_profiles.filter((p) => ids.has(String(p.location_id))),
    );
    await insert('research_evidence', [
      ...charlotte.research_evidence.filter((e) => ids.has(String(e.location_id))),
      ...vegas.details.flatMap((d) => d.evidence),
    ]);
  }
  const service = new PipelineService(db),
    recovery = new RecoveryService(db),
    enrichment = new EnrichmentService(db),
    created: string[] = [];
  let publicImport: unknown = null;
  if (!reportOnly) {
    if (!followup) {
      publicImport = await recovery.importPublic('local-admin', 'dizzle', {
        sourceId: 'co-tobacco',
        city: 'Denver',
        limit: 20,
        accessReviewed: true,
      });
      for (const [name, locations, maxRequests] of [
        ['Las Vegas', vegas.details.map((d) => d.location), 120],
        ['Charlotte', selectedCharlotte, 160],
      ] as const) {
        const job = await service.createBackfill(
          'local-admin',
          'dizzle',
          {
            name: name + ' contact recovery pilot',
            scope: 'selected',
            locationIds: locations.map((l) => l.id),
            enrichment: {
              maxLeads: locations.length,
              batchSize: 3,
              maxPages: 6,
              maxRequests,
              includeExamples: false,
            },
          },
          randomUUID(),
        );
        created.push(job.id);
        console.log(
          JSON.stringify({
            event: 'started',
            region: name,
            parentId: job.id,
            records: locations.length,
            maxRequests,
            providerBudget: 0,
          }),
        );
      }
      await writeFile(
        'artifacts/contact-recovery-pilot-start.json',
        JSON.stringify(
          { startedAt: new Date().toISOString(), parentIds: created, publicImport },
          null,
          2,
        ),
      );
    } else {
      const prior = JSON.parse(
          await readFile('artifacts/contact-recovery-pilot-start.json', 'utf8'),
        ),
        target = selectedCharlotte.find((l) => l.name === "Smokes N' Stuff")!;
      const proposed = await recovery.propose('local-admin', 'dizzle', {
        locationId: target.id,
        kind: 'website',
        proposal: 'https://smokesnstuffnc.com/',
        sourceUrl: 'https://smokesnstuffnc.com/',
        note: 'Candidate identified through interactive public search; independently published name and physical address. Worker must check access rules and corroborate the supporting page; no contact is accepted from a snippet.',
      });
      if ('validationParentId' in proposed) {
        created.push(String(proposed.validationParentId));
        prior.parentIds = [...new Set([...prior.parentIds, ...created])];
        prior.assistedCandidate = {
          locationId: target.id,
          url: 'https://smokesnstuffnc.com/',
          method:
            'Interactive public search candidate; association and contacts validated by the application worker.',
        };
        await writeFile(
          'artifacts/contact-recovery-pilot-start.json',
          JSON.stringify(prior, null, 2),
        );
        console.log(JSON.stringify({ event: 'candidate_validation_queued', ...proposed }));
      }
    }
    for (let i = 0; i < 30; i++) {
      await reconcilePipelines(db);
      const pending = await pendingEnrichment(db);
      if (!pending.length) {
        const parents = await service.list('local-admin', 'dizzle');
        if (
          created.every(
            (id) =>
              ![
                'created',
                'discovering',
                'deduplicating',
                'enriching',
                'verifying',
                'scoring',
              ].includes(parents.find((p) => p.id === id)?.state ?? ''),
          )
        )
          break;
      }
      for (const batch of pending) {
        await runEnrichmentBatch(db, batch.workspaceId, batch.id);
        console.log(JSON.stringify({ event: 'batch_finished', batchId: batch.id }));
      }
      await reconcilePipelines(db);
    }
  }
  const start = JSON.parse(
      await readFile('artifacts/contact-recovery-pilot-start.json', 'utf8'),
    ) as { startedAt: string; parentIds: string[]; publicImport: unknown },
    parents = (await service.list('local-admin', 'dizzle')).filter((p) =>
      start.parentIds.includes(p.id),
    );
  const detail = await Promise.all(
      parents.map((p) => service.detail('local-admin', 'dizzle', p.id)),
    ),
    snapshot = await enrichment.snapshot('local-admin', 'dizzle', { pageSize: 100 }),
    leads = snapshot.leads.filter((l) => ids.has(l.id)),
    evidence = await Promise.all(
      leads.map((l) => enrichment.detail('local-admin', 'dizzle', l.id)),
    ),
    review = await recovery.list('local-admin', 'dizzle');
  const beforeEmails = new Set(
      [
        ...charlotte.emails
          .filter((e) => ids.has(String(e.location_id)))
          .map((e) => String(e.email)),
        ...allLocations
          .map((l) => l.email)
          .filter(Boolean)
          .map(String),
        ...vegas.details.flatMap((d) => d.emails.map((e) => String(e.email))),
      ].map((e) => e.toLowerCase()),
    ),
    afterEmails = [
      ...new Set(
        leads.flatMap((l) =>
          l.emails.filter((e) => e.review_status !== 'rejected').map((e) => e.email.toLowerCase()),
        ),
      ),
    ],
    newEmails = afterEmails.filter((e) => !beforeEmails.has(e));
  const siteRows = await scoped(db, 'dizzle', (tx) =>
    rows(
      tx,
      sql`SELECT s.*,l.name,l.city FROM research_site_attempts s JOIN store_locations l ON l.id=s.location_id AND l.workspace_id=s.workspace_id WHERE s.workspace_id='dizzle' ORDER BY l.city,l.name`,
    ),
  );
  const report = {
    observedAt: new Date().toISOString(),
    startedAt: start.startedAt,
    isolatedDataDir: '.data/contact-recovery-pilot',
    publicImport: start.publicImport,
    baselineLocations: allLocations.map((l) => ({
      id: l.id,
      name: l.name,
      website: l.website,
      email: l.email,
    })),
    beforeEmails: [...beforeEmails],
    parents,
    detail,
    leads,
    evidence,
    review,
    siteRows,
    newEmails,
    providerCostCents: parents.reduce((n, p) => n + p.cost_cents, 0),
    researchOperations: parents.reduce((n, p) => n + p.requests, 0),
  };
  await writeFile('artifacts/contact-recovery-live-report.json', JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify({
      event: 'reported',
      processed: leads.length,
      websitesCorrected: review.corrections.filter((c) => c.field === 'website').length,
      usableRecovered: parents.reduce((n, p) => n + (p.counts.usable_websites_recovered ?? 0), 0),
      newEmails,
      owners: parents.reduce((n, p) => n + (p.counts.owners ?? 0), 0),
      buyers: parents.reduce((n, p) => n + (p.counts.buyers ?? 0), 0),
      providerCostCents: report.providerCostCents,
      researchOperations: report.researchOperations,
      parentStates: parents.map((p) => p.state),
    }),
  );
} finally {
  await db.close();
}
