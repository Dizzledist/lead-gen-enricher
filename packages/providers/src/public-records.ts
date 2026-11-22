import { z } from 'zod';
import { DatasetRecord, STATES, AppError } from '@businessos/core';
import { SafeJsonTransport } from './http';
import type { JsonTransport } from './types';
export const PublicRecordRequest = z
  .object({
    sourceId: z.literal('co-tobacco'),
    city: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[a-zA-Z .'-]+$/)
      .optional(),
    limit: z.number().int().min(1).max(100).default(25),
    after: z.string().max(800).optional(),
    accessReviewed: z.literal(true),
  })
  .strict();
export const publicRecordSources = STATES.map(([state, name]) => ({
  state,
  name,
  sourceId: state === 'CO' ? 'co-tobacco' : null,
  available: state === 'CO',
  provider: 'licensing',
  sourceUrl:
    state === 'CO' ? 'https://data.colorado.gov/Business/Tobacco-Licenses/ejz2-rwds' : null,
  license:
    state === 'CO' ? 'Public Domain (publisher metadata)' : 'Unreviewed; permitted import only',
  fields:
    state === 'CO'
      ? ['legal_name', 'trade_name', 'license_number', 'physical_address', 'expiration_date']
      : [],
  contactsAvailable: false,
}));
function quote(s: string) {
  return s.replaceAll("'", "''");
}
export function publicRecordUrl(input: unknown) {
  const v = PublicRecordRequest.parse(input),
    url = new URL('https://data.colorado.gov/resource/ejz2-rwds.json'),
    where: string[] = [];
  if (v.city) where.push(`upper(city)='${quote(v.city.toUpperCase())}'`);
  if (v.after) {
    let cursor;
    try {
      cursor = z
        .object({ license: z.string().max(150), address: z.string().max(300) })
        .parse(JSON.parse(Buffer.from(v.after, 'base64url').toString()));
    } catch {
      throw new AppError('CURSOR_INVALID', 'Public-record cursor is invalid.');
    }
    where.push(
      `(license_no>'${quote(cursor.license)}' OR (license_no='${quote(cursor.license)}' AND street_address>'${quote(cursor.address)}'))`,
    );
  }
  url.searchParams.set('$limit', String(v.limit + 1));
  url.searchParams.set('$order', 'license_no,street_address');
  if (where.length) url.searchParams.set('$where', where.join(' AND '));
  return url.href;
}
export async function fetchPublicRecords(
  input: unknown,
  signal: AbortSignal,
  http: JsonTransport = new SafeJsonTransport(['data.colorado.gov'], 1500),
  fixtures = false,
) {
  const config = PublicRecordRequest.parse(input),
    sourceUrl = publicRecordUrl(config);
  const meta = await http.json<{
    licenseId?: string;
    license?: { name?: string };
    rowsUpdatedAt?: number;
    name?: string;
  }>('https://data.colorado.gov/api/views/ejz2-rwds.json', { signal, maxBytes: 300000 });
  if (meta.licenseId !== 'PUBLIC_DOMAIN')
    throw new AppError(
      'LICENSE_UNREVIEWED',
      'Publisher metadata no longer confirms the reviewed Public Domain license; import stopped.',
      422,
    );
  const raw = z
    .array(
      z.object({
        licensee_name: z.string(),
        doing_business_as: z.string().optional(),
        license_no: z.string(),
        license_type: z.string().optional(),
        expires: z.string().optional(),
        street_address: z.string(),
        city: z.string(),
        state: z.string(),
        zip: z.union([z.string(), z.number()]).optional(),
      }),
    )
    .max(101)
    .parse(await http.json(sourceUrl, { signal, maxBytes: 400000 }));
  const hasMore = raw.length > config.limit,
    selected = raw.slice(0, config.limit),
    last = selected.at(-1),
    next =
      hasMore && last
        ? Buffer.from(
            JSON.stringify({ license: last.license_no, address: last.street_address }),
          ).toString('base64url')
        : null,
    observedAt = new Date().toISOString();
  if (fixtures && selected.some((r) => !r.licensee_name.includes('EXAMPLE')))
    throw new AppError('FIXTURE_REQUIRED', 'Public-record fixtures require EXAMPLE names.');
  const records = selected.map((r) =>
    DatasetRecord.parse({
      id: r.license_no + '|' + r.street_address,
      legalName: r.licensee_name,
      tradeNames: r.doing_business_as ? [r.doing_business_as] : [],
      entityId: r.license_no,
      address: r.street_address,
      city: r.city,
      state: r.state,
      zip: String(r.zip ?? ''),
      sourceUrl: fixtures
        ? 'https://colorado-records.example/licenses'
        : 'https://data.colorado.gov/Business/Tobacco-Licenses/ejz2-rwds',
      observedAt,
      isExample: fixtures,
      sourceDetails: {
        sourceId: 'co-tobacco',
        licenseNumber: r.license_no,
        licenseType: r.license_type ?? null,
        expires: r.expires ?? null,
        publisherUpdatedAt: meta.rowsUpdatedAt
          ? new Date(meta.rowsUpdatedAt * 1000).toISOString()
          : null,
        termExpiredAtRetrieval: !!r.expires && new Date(r.expires).getTime() < Date.now(),
        currentLicenseStatus:
          'Unknown; a published term does not establish current renewal or eligibility.',
        license: 'Public Domain',
        nextCursor: next,
        raw: r,
      },
    }),
  );
  return {
    records,
    nextCursor: next,
    hasMore,
    sourceUrl: fixtures
      ? sourceUrl.replace('https://data.colorado.gov', 'https://colorado-records.example')
      : sourceUrl,
    requests: 2,
    publisherUpdatedAt: meta.rowsUpdatedAt
      ? new Date(meta.rowsUpdatedAt * 1000).toISOString()
      : null,
    expiredPublishedTerms: selected.filter(
      (r) => r.expires && new Date(r.expires).getTime() < Date.now(),
    ).length,
    license:
      'Public Domain — Colorado Information Marketplace publisher metadata; license currency and ownership are not inferred.',
    observedAt,
  };
}
