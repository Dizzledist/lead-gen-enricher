import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SourceError,
  type JsonTransport,
  type PagedDiscoveryAdapter,
  type DiscoveryContext,
  type DiscoveryPage,
  type SourceRecord,
} from './types';
import {
  clean,
  normalizeState,
  normalizeEmail,
  normalizePhone,
  normalizeWebsite,
  matchDiscoveryCategory,
} from './normalize';
import { containsCoordinate } from './geography';
type Stac = {
  id: string;
  links: { rel: string; href: string; title?: string; latest?: boolean }[];
  assets?: Record<string, { href: string }>;
  bbox?: number[];
};
const STAC = 'https://stac.overturemaps.org/catalog.json';
export async function latestOvertureRelease(http: JsonTransport, signal: AbortSignal) {
  const catalog = await http.json<Stac>(STAC, { signal });
  const links = catalog.links
    .filter(
      (l) =>
        l.rel === 'child' &&
        /^https:\/\/stac\.overturemaps\.org\/\d{4}-\d{2}-\d{2}\.\d+\/catalog\.json$/.test(l.href),
    )
    .sort((a, b) => b.href.localeCompare(a.href));
  if (!links.length)
    throw new SourceError('RELEASE_UNAVAILABLE', 'Overture STAC has no dated release.');
  return links[0].href.split('/')[3];
}
export function parsePointWkb(hex: string): [number, number] | null {
  try {
    const buffer = Buffer.from(hex, 'hex');
    if (buffer.length < 21) return null;
    const little = buffer[0] === 1;
    const type = little ? buffer.readUInt32LE(1) : buffer.readUInt32BE(1);
    if ((type & 0xffff) !== 1) return null;
    const offset = type & 0x20000000 ? 9 : 5;
    return little
      ? [buffer.readDoubleLE(offset), buffer.readDoubleLE(offset + 8)]
      : [buffer.readDoubleBE(offset), buffer.readDoubleBE(offset + 8)];
  } catch {
    return null;
  }
}
function parsed<T>(value: unknown, fallback: T): T {
  try {
    return typeof value === 'string' ? (JSON.parse(value) as T) : ((value as T) ?? fallback);
  } catch {
    return fallback;
  }
}
export function normalizeOverture(
  row: Record<string, unknown>,
  context: DiscoveryContext,
): SourceRecord | null {
  const coordinates = parsePointWkb(String(row.geometry_hex ?? ''));
  if (!coordinates || !containsCoordinate(context.boundary, ...coordinates)) return null;
  const taxonomy = parsed<{ primary?: string; hierarchy?: string[]; alternates?: string[] }>(
    row.taxonomy_json,
    {},
  );
  const categories = [
    taxonomy.primary,
    ...(taxonomy.hierarchy ?? []),
    ...(taxonomy.alternates ?? []),
    row.basic_category,
  ].filter((v): v is string => typeof v === 'string');
  const categoryMatch = matchDiscoveryCategory(
    categories,
    context.config.categories,
    clean(row.name),
  );
  if (!categoryMatch || !clean(row.name)) return null;
  const addresses = parsed<
    { freeform?: string; locality?: string; region?: string; postcode?: string; country?: string }[]
  >(row.addresses_json, []);
  const address = addresses.find((a) => a.country === 'US') ?? addresses[0] ?? {};
  if (address.country && address.country !== 'US') return null;
  const first = (key: string) => parsed<unknown[]>(row[key], [])[0];
  return {
    sourceId: 'overture',
    origin: 'real',
    externalId: String(row.id),
    name: clean(row.name),
    address: clean(address.freeform),
    city: clean(address.locality),
    state: normalizeState(address.region),
    zip: clean(address.postcode).match(/^\d{5}/)?.[0] ?? '',
    category: categoryMatch.category,
    categories,
    website: normalizeWebsite(first('websites_json')),
    phone: normalizePhone(first('phones_json')),
    email: normalizeEmail(first('emails_json')),
    longitude: coordinates[0],
    latitude: coordinates[1],
    sourceUrl: `https://stac.overturemaps.org/${context.release}/places/place/collection.json`,
    isExample: false,
    license:
      'Overture Places · CDLA-Permissive-2.0 and Apache-2.0 as applicable; retain per-source metadata',
    release: context.release,
    retrievedAt: new Date().toISOString(),
    raw: row,
    socials: parsed<unknown[]>(row.socials_json, [])
      .map(normalizeWebsite)
      .filter((v): v is string => !!v),
    operatingStatus: clean(row.operating_status) || null,
    evidence: {
      categoryMatch,
      existenceConfidence: row.confidence ?? null,
      upstreamSources: parsed(row.sources_json, []),
      release: context.release,
      assetUrls: row.source_assets ?? [],
      identity: 'Existence confidence is not contact verification',
    },
  };
}
export type OvertureReader = (
  files: string[],
  context: DiscoveryContext,
) => Promise<Record<string, unknown>[]>;
export async function duckdbRead(
  files: string[],
  context: DiscoveryContext,
): Promise<Record<string, unknown>[]> {
  const extensionDir = resolve('.data/duckdb-extensions'),
    tempDir = resolve('.data/duckdb-tmp');
  await mkdir(extensionDir, { recursive: true });
  await mkdir(tempDir, { recursive: true });
  const childPath = resolve(dirname(fileURLToPath(import.meta.url)), 'duckdb-child.mjs');
  const pattern = context.config.categories
    .map(
      (category) =>
        ({
          'Smoke shops': 'smoke|smoking|tobacco',
          'Vape shops': 'vape|vaping|e_cigarette|electronic_cigarette',
          'Tobacco shops': 'tobacco|cigar',
          'Head shops': 'head_?shop|cannabis_accessories',
          'CBD stores': 'cbd|cannabidiol|hemp',
        })[category] ?? category.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
    )
    .join('|');
  return new Promise((resolveResult, reject) => {
    const env: Record<string, string> = {};
    for (const key of ['PATH', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP'])
      if (process.env[key]) env[key] = process.env[key]!;
    const child = spawn(process.execPath, [childPath], {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '',
      errorText = '',
      settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      context.signal.removeEventListener('abort', abort);
      if (error) reject(error);
      else
        try {
          resolveResult(JSON.parse(output));
        } catch {
          reject(new SourceError('DUCKDB_RESPONSE', 'DuckDB returned invalid JSON.'));
        }
    };
    const abort = () => {
      child.kill();
      finish(new SourceError('CANCELLED', 'Overture query cancelled.'));
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(
        new SourceError('DUCKDB_TIMEOUT', 'Bounded Overture query exceeded 60 seconds.', true),
      );
    }, 60000);
    context.signal.addEventListener('abort', abort, { once: true });
    if (context.signal.aborted) {
      abort();
      return;
    }
    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.length > 8 * 1024 * 1024) {
        child.kill();
        finish(new SourceError('RESULT_LIMIT', 'Overture page exceeds 8 MB.'));
      }
    });
    child.stderr.on('data', (chunk) => {
      if (errorText.length < 5000) errorText += chunk;
    });
    child.on('error', finish);
    child.on('exit', (code) => {
      const concise =
        errorText.match(/\[Error: ([^\r\n]+)/)?.[1] ??
        'Overture query failed; inspect server logs.';
      if (code)
        console.error(
          JSON.stringify({
            event: 'overture.query_error',
            partition: context.partition.id,
            detail: errorText.slice(-3000),
          }),
        );
      finish(code ? new SourceError('DUCKDB_QUERY', concise, true) : undefined);
    });
    child.stdin.end(
      JSON.stringify({
        files,
        bbox: context.partition.bbox,
        cursor: context.cursor,
        pageSize: context.pageSize,
        pattern,
        includeCbdNames: context.config.categories.includes('CBD stores'),
        extensionDir,
        tempDir,
      }),
    );
  });
}
export class OvertureDiscoveryAdapter implements PagedDiscoveryAdapter {
  id = 'overture' as const;
  private indexes = new Map<string, Promise<Stac[]>>();
  constructor(
    private http: JsonTransport,
    private reader: OvertureReader = duckdbRead,
  ) {}
  private async items(release: string, signal: AbortSignal) {
    let cached = this.indexes.get(release);
    if (cached) return cached;
    cached = (async () => {
      const collection = await this.http.json<Stac>(
        `https://stac.overturemaps.org/${release}/places/place/collection.json`,
        { signal },
      );
      const links = collection.links.filter((l) => l.rel === 'item');
      if (links.length > 1000)
        throw new SourceError(
          'MANIFEST_LIMIT',
          'Overture manifest exceeds the supported index size.',
        );
      const result: Stac[] = [];
      for (const link of links) result.push(await this.http.json<Stac>(link.href, { signal }));
      return result;
    })();
    this.indexes.set(release, cached);
    return cached;
  }
  async discoverPage(context: DiscoveryContext): Promise<DiscoveryPage> {
    const release = context.release ?? (await latestOvertureRelease(this.http, context.signal));
    if (!/^\d{4}-\d{2}-\d{2}\.\d+$/.test(release))
      throw new SourceError('INVALID_RELEASE', 'Invalid Overture release.');
    const [w, s, e, n] = context.partition.bbox;
    const items = (await this.items(release, context.signal)).filter(
      (item) =>
        item.bbox &&
        item.bbox[0] <= e &&
        item.bbox[2] >= w &&
        item.bbox[1] <= n &&
        item.bbox[3] >= s,
    );
    const files = items.map((item) => item.assets?.aws?.href).filter((v): v is string => !!v);
    if (!files.length)
      return {
        records: [],
        cursor: null,
        done: true,
        requests: 1,
        scanned: 0,
        rejected: 0,
        warnings: [],
      };
    const rows = await this.reader(files, { ...context, release });
    const more = rows.length > context.pageSize;
    const page = rows
      .slice(0, context.pageSize)
      .map((row): Record<string, unknown> => ({ ...row, source_assets: files }));
    const records = page
      .map((row) => normalizeOverture(row, { ...context, release }))
      .filter((r): r is SourceRecord => !!r);
    return {
      records,
      cursor: more ? String(page.at(-1)!.id) : null,
      done: !more,
      requests: 1,
      scanned: page.length,
      rejected: page.length - records.length,
      warnings: [],
    };
  }
}
