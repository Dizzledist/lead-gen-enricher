import 'dotenv/config';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { connectDatabase, migrate, rows, scoped, sql } from '@businessos/db';
import { seed } from '../packages/db/src/seed';
import { matchBusiness } from '@businessos/core';
import { nevadaDatasetRecord } from '@businessos/providers';
import { StateSourceService } from '../apps/server/src/enrichment/state-source-service';
type BaselineLead = {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  is_example: boolean;
  emails: Record<string, unknown>[];
  people: Record<string, unknown>[];
  baselineSource: string;
  [key: string]: unknown;
};
const root = '.data/live-research-work',
  manifestPath = root + '/pilot-baseline.json',
  reportPath = 'artifacts/live-research-validation.json';
await mkdir(root, { recursive: true });
await mkdir('artifacts', { recursive: true });
if (process.argv.includes('--report-only')) {
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  console.log(JSON.stringify(report.summary ?? report, null, 2));
  process.exit(0);
}
if (!process.argv.includes('--prepare') && !process.argv.includes('--import-nevada'))
  throw Error(
    'Use --prepare (read-only baseline) or --import-nevada (bounded official public import in an isolated database). No command runs metered research.',
  );
if (process.argv.includes('--prepare')) {
  const headers = {
    authorization:
      'Bearer ' + (process.env.INTERNAL_API_TOKEN || 'businessos-local-internal-demo-token'),
    'x-actor-id': 'local-admin',
  };
  const get = async (path: string) => {
    const r = await fetch('http://127.0.0.1:4000/api/workspaces/dizzle/' + path, {
      headers,
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw Error('Local API returned HTTP ' + r.status);
    return r.json();
  };
  const pages = await Promise.all([
    get('enrichment?page=1&pageSize=100'),
    get('enrichment?page=2&pageSize=100'),
  ]);
  const normal = (pages.flatMap((p) => p.leads) as BaselineLead[])
    .filter((l) => !l.is_example && ['NV', 'NC'].includes(l.state))
    .map((l) => ({ ...l, baselineSource: 'Normal workspace API, first 200 ordered records' }));
  let historical: BaselineLead[] = [];
  try {
    const saved = JSON.parse(
      await readFile('.data/contact-recovery-work/charlotte-baseline.json', 'utf8'),
    );
    historical = saved.locations
      .filter((l: BaselineLead) => !l.is_example && !l.merged_into_id && l.state === 'NC')
      .map((l: BaselineLead) => {
        const people = saved.contacts.filter(
            (c: Record<string, unknown>) => c.location_id === l.id,
          ),
          emails = saved.emails.filter((e: Record<string, unknown>) =>
            people.some((c: Record<string, unknown>) => c.id === e.contact_id),
          );
        return {
          ...l,
          people,
          emails,
          baselineSource: 'Existing Charlotte validation export ' + saved.observedAt,
          sourceRecords: saved.sources.filter(
            (s: Record<string, unknown>) => s.location_id === l.id,
          ),
        };
      });
  } catch {
    /* A fresh checkout must not invent the previous validation businesses. */
  }
  const all = [...new Map([...historical, ...normal].map((l) => [l.id, l])).values()];
  const rank = (l: BaselineLead) =>
    (!l.website ? 8 : 0) +
    (!l.email && !l.emails.length ? 4 : 0) +
    (!l.people.some((p) => p.role === 'owner') ? 2 : 0) +
    (!l.people.some((p) => p.role === 'buyer') ? 1 : 0);
  all.sort(
    (a, b) =>
      rank(b) - rank(a) ||
      a.state.localeCompare(b.state) ||
      a.name.localeCompare(b.name) ||
      a.id.localeCompare(b.id),
  );
  const sample = [
    ...all.filter((l) => l.state === 'NV').slice(0, 25),
    ...all.filter((l) => l.state === 'NC').slice(0, 25),
  ];
  if (sample.some((l) => l.state === 'NV') && sample.some((l) => l.state === 'NC'))
    for (const l of all)
      if (sample.length < 50 && !sample.some((s) => s.id === l.id)) sample.push(l);
  const credentialsConfigured = {
    search: !!process.env.SERPAPI_API_KEY,
    openmart: !!process.env.OPENMART_API_KEY,
  };
  const status =
    sample.length < 50 ||
    !sample.some((l) => l.state === 'NV') ||
    !sample.some((l) => l.state === 'NC')
      ? 'BLOCKED_BY_SAMPLE'
      : !credentialsConfigured.search || !credentialsConfigured.openmart
        ? 'BLOCKED_BY_CONFIG'
        : 'AWAITING_ADMIN_APPROVAL';
  const manifest = {
    baselineCommit: 'ccf20db',
    selectedAt: new Date().toISOString(),
    selection:
      'Real canonical NV/NC records, prioritize missing website/email/owner/buyer; stable score/name/id; up to 25 per state then fill from remaining. The normal API scan is bounded to 200; historical NC export is separately identified.',
    credentialsConfigured,
    pilotStatus: status,
    reason:
      'No command in this script enables or calls a metered provider. The user requested implementation with the metered pilot blocked by configuration.',
    available: all.length,
    byState: Object.fromEntries(
      ['NV', 'NC'].map((s) => [s, sample.filter((l) => l.state === s).length]),
    ),
    sample,
  };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(
    JSON.stringify({ selected: sample.length, byState: manifest.byState, pilotStatus: status }),
  );
}
const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as {
  pilotStatus: string;
  sample: BaselineLead[];
  byState: Record<string, number>;
  selectedAt: string;
};
const baseline = {
  stores: manifest.sample.length,
  byState: manifest.byState,
  missingSavedWebsite: manifest.sample.filter((l) => !l.website).length,
  missingAnyEmail: manifest.sample.filter((l) => !l.email && !l.emails.length).length,
  uniqueEmailCandidates: new Set(
    manifest.sample.flatMap((l) => [l.email, ...l.emails.map((e) => e.email)].filter(Boolean)),
  ).size,
  supportedOwners: manifest.sample.filter((l) =>
    l.people.some(
      (p) =>
        p.role === 'owner' &&
        Number(p.identity_confidence) >= 85 &&
        Number(p.role_confidence) >= 85,
    ),
  ).length,
  supportedBuyers: manifest.sample.filter((l) =>
    l.people.some(
      (p) =>
        p.role === 'buyer' &&
        Number(p.identity_confidence) >= 85 &&
        Number(p.role_confidence) >= 85,
    ),
  ).length,
  websiteValidity: 'Not rechecked in this phase',
};
const report: { summary: Record<string, unknown>; publicImport?: unknown; matching?: unknown } = {
  summary: {
    observedAt: new Date().toISOString(),
    pilotStatus: manifest.pilotStatus,
    baseline,
    researchStoresProcessed: 0,
    meteredRequests: 0,
    websiteRecoveryRate: null,
    newPublishedEmails: null,
    newOwners: null,
    newBuyers: null,
    verifiedPersonEmails: null,
    providerFeesCents: 0,
    infrastructureCost: 'Unmeasured',
    note: 'Metered pilot not executed. Baseline preparation and official-dataset validation are separate activities.',
  },
};
if (process.argv.includes('--import-nevada')) {
  const db = await connectDatabase({
    mode: 'portable',
    dataDir: resolve('.data/live-research-validation'),
  });
  try {
    await migrate(db);
    await seed(db);
    report.publicImport = await new StateSourceService(db).import('local-admin', 'dizzle', {
      sourceId: 'nv-tobacco',
      city: 'Las Vegas',
      limit: 50,
      accessReviewed: true,
    });
    const [snapshot] = await scoped(db, 'dizzle', (tx) =>
      rows<{
        records: Record<string, string>[];
        source_url: string;
        publication_date: string;
        sha256: string;
      }>(
        tx,
        sql`SELECT * FROM public_record_snapshots WHERE workspace_id='dizzle' AND source_id='nv-tobacco' ORDER BY created_at DESC LIMIT 1`,
      ),
    );
    const records = snapshot.records.map((raw) =>
      nevadaDatasetRecord(raw, snapshot.source_url, snapshot.publication_date, snapshot.sha256),
    );
    report.matching = manifest.sample
      .filter((l) => l.state === 'NV')
      .map((lead) => {
        const supported = records.flatMap((record) => {
          const match = matchBusiness(lead, record);
          return match.matched
            ? [
                {
                  sourceId: record.id,
                  publishedName: record.legalName,
                  address: record.address,
                  state: record.state,
                  confidence: match.confidence,
                  reasons: match.reasons,
                },
              ]
            : [];
        });
        return { locationId: lead.id, name: lead.name, matches: supported };
      });
    report.summary.publicSourceMatchingLocations = (
      report.matching as { matches: unknown[] }[]
    ).filter((l) => l.matches.length).length;
    report.summary.canonicalWebsiteOrContactChanges = 0;
  } finally {
    await db.close();
  }
}
await writeFile(reportPath, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.summary, null, 2));
