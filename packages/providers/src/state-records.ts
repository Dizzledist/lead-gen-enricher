import { z } from 'zod';
import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import robotsParser from 'robots-parser';
import { load } from 'cheerio';
import { AppError, DatasetRecord } from '@businessos/core';
import { ResearchHttp, type ResearchTransport } from './research-http';
import { normalizeState } from './normalize';
export const NevadaImport = z
  .object({
    sourceId: z.literal('nv-tobacco'),
    city: z.string().max(100).optional(),
    names: z.array(z.string().min(1).max(200)).max(100).default([]),
    limit: z.number().int().min(1).max(100).default(50),
    cursor: z.string().max(500).optional(),
    accessReviewed: z.literal(true),
  })
  .strict();
const columns = [
  'id',
  'legalName',
  'tradeName',
  'address',
  'city',
  'state',
  'zip',
  'status',
  'officers',
  'registeredAgent',
] as const;
export const NorthCarolinaImport = z
  .object({
    sourceId: z.enum(['nc-sos-authorized', 'nc-dor-authorized']),
    sourceUrl: z.string().url(),
    publicationDate: z.iso.date(),
    license: z.string().trim().min(12).max(500),
    accessReviewed: z.literal(true),
    format: z.enum(['csv', 'json']),
    content: z.string().min(1).max(430000),
    mapping: z
      .object(Object.fromEntries(columns.map((key) => [key, z.string().max(150).optional()])))
      .refine(
        (v) =>
          ['id', 'legalName', 'address', 'city', 'state'].every(
            (key) => !!v[key as keyof typeof v],
          ),
        'Map ID, name, address, city and published address-state columns.',
      ),
  })
  .strict();
export const StateRecordImport = z.union([NevadaImport, NorthCarolinaImport]);
export type PdfCell = { text: string; x: number; y: number };
export function nevadaRows(cells: PdfCell[], page: number) {
  const lines = new Map<string, PdfCell[]>();
  for (const cell of cells)
    if (cell.text.trim()) {
      const key = cell.y.toFixed(1);
      lines.set(key, [...(lines.get(key) ?? []), cell]);
    }
  const output: Record<string, string>[] = [];
  for (const [, line] of [...lines].sort((a, b) => Number(b[0]) - Number(a[0]))) {
    const row = Array.from({ length: 7 }, () => [] as string[]);
    for (const cell of line.sort((a, b) => a.x - b.x)) {
      const col = [100, 190, 400, 560, 640, 670, Infinity].findIndex((edge) => cell.x < edge);
      row[col].push(cell.text.trim());
    }
    const [locationId, accountId, name, address, city, state, zip] = row.map((parts) =>
      parts.join(' ').trim(),
    );
    if (!/^(?:\d{10}-\d{3}|\d{3}(?:-\d{3}){4})$/.test(locationId)) continue;
    if (
      !/^TRL-\d{4}-\d{4}-\d{4}$/.test(accountId) ||
      !name ||
      !address ||
      !city ||
      !/^[A-Z]{2}$/.test(state) ||
      zip.length > 12
    )
      throw new AppError(
        'STATE_SOURCE_FORMAT_CHANGED',
        'Nevada row format changed on page ' +
          page +
          '; no partial misaligned record was accepted.',
        422,
      );
    output.push({
      locationId,
      accountId,
      name,
      address: address.replace(/,\s*$/, ''),
      city,
      state,
      zip,
      page: String(page),
    });
  }
  return output;
}
const nvIndex = 'https://tax.nv.gov/tax-types/cigarette-other-tobacco-products-tax/';
export async function fetchNevadaSnapshot(
  signal: AbortSignal,
  http: ResearchTransport = new ResearchHttp(),
) {
  let requests = 0;
  const get = async (url: string) => {
    requests++;
    const r = await http.get(url, signal);
    if (r.status !== 200)
      throw new AppError(
        'STATE_SOURCE_HTTP',
        'Official Nevada source returned HTTP ' +
          r.status +
          '. No alternate restricted interface was attempted.',
        502,
      );
    return r;
  };
  const robots = await get('https://tax.nv.gov/robots.txt'),
    rules = robotsParser('https://tax.nv.gov/robots.txt', robots.body.toString('utf8'));
  const allowed = (url: string) => {
    if (
      ['BusinessOSResearch', 'ChatGPT-User', 'GPTBot'].some(
        (agent) => rules.isAllowed(url, agent) === false,
      )
    )
      throw new AppError(
        'ROBOTS_RESTRICTED',
        'Nevada excludes this source path; import stopped.',
        403,
      );
  };
  allowed(nvIndex);
  const index = await get(nvIndex),
    $ = load(index.body.toString('utf8'));
  const link = $('a[href]')
    .toArray()
    .find((a) => /^List of Licensed Tobacco Retail Accounts\b/i.test($(a).text().trim()));
  if (!link)
    throw new AppError(
      'STATE_SOURCE_FORMAT_CHANGED',
      'The official tobacco listing link was not found.',
      422,
    );
  const sourceUrl = new URL($(link).attr('href')!, nvIndex);
  if (
    sourceUrl.origin !== 'https://tax.nv.gov' ||
    !sourceUrl.pathname.startsWith('/wp-content/uploads/') ||
    !sourceUrl.pathname.endsWith('.pdf')
  )
    throw new AppError(
      'SOURCE_ACCESS_REVIEW_REQUIRED',
      'Nevada changed download hosts or formats; review access again.',
      422,
    );
  allowed(sourceUrl.href);
  const pdf = await get(sourceUrl.href);
  if (!pdf.body.subarray(0, 5).equals(Buffer.from('%PDF-')))
    throw new AppError(
      'STATE_SOURCE_NOT_PDF',
      'Official download is not a public PDF; import stopped.',
      422,
    );
  return {
    ...(await parseNevadaPdf(pdf.body, signal)),
    sourceUrl: sourceUrl.href,
    requests,
    sha256: createHash('sha256').update(pdf.body).digest('hex'),
    indexUrl: nvIndex,
  };
}
export async function parseNevadaPdf(bytes: Buffer, signal: AbortSignal) {
  if (bytes.length > 2 * 1024 * 1024)
    throw new AppError('SOURCE_SIZE_LIMIT', 'Nevada PDF exceeds 2 MB.', 422);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: false,
    disableFontFace: true,
  });
  const doc = await task.promise;
  try {
    if (doc.numPages > 100)
      throw new AppError('SOURCE_PAGE_LIMIT', 'Nevada PDF exceeds one hundred pages.', 422);
    const all: Record<string, string>[] = [];
    let publicationDate = '';
    for (let p = 1; p <= doc.numPages; p++) {
      signal.throwIfAborted();
      const text = await (await doc.getPage(p)).getTextContent();
      const cells = text.items
        .filter((i) => 'str' in i)
        .map((i) => ({
          text: 'str' in i ? i.str : '',
          x: 'transform' in i ? i.transform[4] : 0,
          y: 'transform' in i ? i.transform[5] : 0,
        }));
      if (p === 1) {
        const heading = cells.map((c) => c.text).join(' ');
        if (!heading.includes('List of Licensed Tobacco Retail Accounts'))
          throw new AppError(
            'STATE_SOURCE_FORMAT_CHANGED',
            'Unexpected official document title.',
            422,
          );
        const date = heading.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
        if (!date)
          throw new AppError(
            'PUBLICATION_DATE_MISSING',
            'Nevada publication date is not present.',
            422,
          );
        publicationDate = z.iso
          .date()
          .parse(`${date[3]}-${date[1].padStart(2, '0')}-${date[2].padStart(2, '0')}`);
      }
      const pageRows = nevadaRows(cells, p);
      if (!pageRows.length)
        throw new AppError(
          'STATE_SOURCE_FORMAT_CHANGED',
          'A Nevada data page contains no recognized rows.',
          422,
        );
      all.push(...pageRows);
      if (all.length > 10000)
        throw new AppError(
          'SOURCE_RECORD_LIMIT',
          'Nevada document exceeds ten thousand rows.',
          422,
        );
    }
    const duplicatePublishedIds = all.length - new Set(all.map((r) => r.locationId)).size;
    return { records: all, publicationDate, pages: doc.numPages, duplicatePublishedIds };
  } finally {
    await task.destroy();
  }
}
export function nevadaDatasetRecord(
  raw: Record<string, string>,
  sourceUrl: string,
  publicationDate: string,
  sha256: string,
  fixtures = false,
) {
  if (
    fixtures &&
    (!raw.name.includes('EXAMPLE') || !new URL(sourceUrl).hostname.endsWith('.example'))
  )
    throw new AppError(
      'FIXTURE_REQUIRED',
      'Nevada fixtures require EXAMPLE names and reserved source URLs.',
    );
  const rowKey = createHash('sha256')
    .update(
      JSON.stringify([
        raw.locationId,
        raw.accountId,
        raw.name,
        raw.address,
        raw.city,
        raw.state,
        raw.zip,
      ]),
    )
    .digest('hex')
    .slice(0, 20);
  return DatasetRecord.parse({
    id: raw.locationId + '|' + rowKey,
    legalName: raw.name,
    address: raw.address,
    city: raw.city,
    state: raw.state,
    zip: raw.zip,
    sourceUrl,
    observedAt: new Date().toISOString(),
    isExample: fixtures,
    sourceDetails: {
      sourceId: 'nv-tobacco',
      sourceRecordId: raw.locationId,
      accountId: raw.accountId,
      publicationDate,
      publishedStatus: 'Included in licensed retailer listing as of publication only',
      currentStatus: 'Unknown; not a current-license verification',
      nameType: 'Published retailer name; legal identity not independently confirmed',
      category: 'Unclassified tobacco retailer; no smoke-shop inference',
      sha256,
      raw,
    },
  });
}
export function parseNorthCarolina(input: unknown, fixtures = false) {
  const v = NorthCarolinaImport.parse(input),
    url = new URL(v.sourceUrl);
  if (
    !(fixtures && url.hostname.endsWith('.example')) &&
    !(
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      (v.sourceId === 'nc-sos-authorized'
        ? ['www.sosnc.gov', 'sosnc.gov']
        : ['www.ncdor.gov', 'ncdor.gov']
      ).includes(url.hostname)
    )
  )
    throw new AppError(
      'SOURCE_URL_INVALID',
      'Use the original official North Carolina source URL. No source is fetched by this file import.',
      422,
    );
  if (Buffer.byteLength(v.content) > 450000)
    throw new AppError('IMPORT_SIZE', 'State file exceeds 450 KB.', 422);
  const raw = z
    .array(z.record(z.string(), z.unknown()))
    .min(1)
    .max(500)
    .parse(
      v.format === 'json'
        ? JSON.parse(v.content)
        : parse(v.content, {
            columns: true,
            bom: true,
            skip_empty_lines: true,
            max_record_size: 12000,
          }),
    );
  const records = raw.map((row, index) => {
    const field = (key: (typeof columns)[number]) => String(row[v.mapping[key] ?? ''] ?? '').trim();
    const people: { name: string; role: 'officer' | 'registered_agent'; evidence: string }[] = [];
    if (field('registeredAgent'))
      people.push({
        name: field('registeredAgent'),
        role: 'registered_agent',
        evidence:
          'Named in the authorized source registered-agent column; ownership and purchasing authority are not inferred.',
      });
    if (field('officers')) {
      const officers = z
        .array(
          z.object({ name: z.string().min(2).max(150), title: z.string().max(150).optional() }),
        )
        .max(20)
        .parse(JSON.parse(field('officers')));
      people.push(
        ...officers.map((p) => ({
          name: p.name,
          role: 'officer' as const,
          evidence:
            'Published officer record' +
            (p.title ? ': ' + p.title : '. No more specific title supplied.') +
            '; ownership and purchasing authority are not inferred.',
        })),
      );
    }
    const legalName = field('legalName');
    if (fixtures && !legalName.includes('EXAMPLE'))
      throw new AppError('FIXTURE_REQUIRED', 'NC fixtures require EXAMPLE names.', 422);
    const physicalState =
      normalizeState(field('state')) ||
      (/^[A-Z]{2}$/.test(field('state').toUpperCase()) ? field('state').toUpperCase() : '');
    if (!field('id') || !legalName || !field('address') || !field('city') || !physicalState)
      throw new AppError(
        'STATE_ROW_INVALID',
        'Mapped NC identity/location fields are missing on row ' + (index + 1),
        422,
      );
    return DatasetRecord.parse({
      id: field('id'),
      legalName,
      tradeNames: field('tradeName') ? [field('tradeName')] : [],
      address: field('address'),
      city: field('city'),
      state: physicalState,
      zip: field('zip'),
      people,
      sourceUrl: v.sourceUrl,
      observedAt: new Date().toISOString(),
      isExample: fixtures,
      sourceDetails: {
        sourceId: v.sourceId,
        registrationJurisdiction: 'NC',
        publicationDate: v.publicationDate,
        publishedStatus: field('status') || 'Not supplied',
        currentStatus:
          'Published status only; current eligibility and purchasing authority are not inferred',
        raw: row,
      },
    });
  });
  if (new Set(records.map((r) => r.id)).size !== records.length)
    throw new AppError(
      'SOURCE_DUPLICATE_ID',
      'NC file contains duplicate source IDs; resolve before importing.',
      422,
    );
  return { config: v, records };
}
