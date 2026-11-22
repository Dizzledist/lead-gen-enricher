import {
  SourceError,
  type PagedDiscoveryAdapter,
  type DiscoveryContext,
  type DiscoveryPage,
  type SourceRecord,
  type JsonTransport,
  type Partition,
} from './types';
export function subdivideOsmPartition(partition: Partition) {
  if (partition.id.split('~').length > 3) return [];
  const [w, s, e, n] = partition.bbox;
  if (e - w < 0.005 || n - s < 0.005) return [];
  const x = (w + e) / 2,
    y = (s + n) / 2;
  return (
    [
      [w, s, x, y],
      [x, s, e, y],
      [w, y, x, n],
      [x, y, e, n],
    ] as Partition['bbox'][]
  ).map((bbox, i) => ({ ...partition, id: partition.id + '~' + i, bbox }));
}
import {
  clean,
  normalizeState,
  normalizeEmail,
  normalizePhone,
  normalizeWebsite,
  matchDiscoveryCategory,
} from './normalize';
import { containsCoordinate } from './geography';
export type OsmElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};
export function buildOverpassQuery(context: DiscoveryContext) {
  const [west, south, east, north] = context.partition.bbox;
  return `[out:json][timeout:20][maxsize:16777216];nwr[shop~"^(tobacco|e-cigarette|cannabis|headshop|cbd)$"](${south},${west},${north},${east});out center tags;`;
}
export function normalizeOsm(element: OsmElement, context: DiscoveryContext): SourceRecord | null {
  const tags = element.tags ?? {},
    latitude = element.lat ?? element.center?.lat,
    longitude = element.lon ?? element.center?.lon;
  if (
    latitude === undefined ||
    longitude === undefined ||
    !containsCoordinate(context.boundary, longitude, latitude)
  )
    return null;
  const [w, s, e, n] = context.partition.bbox;
  if (longitude < w || longitude >= e || latitude < s || latitude >= n) return null;
  const categoryMatch = matchDiscoveryCategory(
    [tags.shop ?? '', tags['tobacco:type'] ?? '', tags['cannabis:type'] ?? ''],
    context.config.categories,
    tags.name ?? '',
    context.config.categories,
  );
  if (!categoryMatch || !clean(tags.name)) return null;
  // Missing address components remain missing. Scope selection is not evidence of a postal address.
  return {
    sourceId: 'osm',
    origin: 'real',
    externalId: `${element.type}/${element.id}`,
    name: clean(tags.name),
    address: clean(
      [
        tags['addr:housenumber'],
        tags['addr:street'],
        tags['addr:unit'] ? `Unit ${tags['addr:unit']}` : '',
      ]
        .filter(Boolean)
        .join(' '),
    ),
    city: clean(tags['addr:city']),
    state: normalizeState(tags['addr:state']),
    zip: clean(tags['addr:postcode']).match(/^\d{5}/)?.[0] ?? '',
    category: categoryMatch.category,
    categories: [tags.shop].filter(Boolean),
    website: normalizeWebsite(tags.website ?? tags['contact:website']),
    email: normalizeEmail(tags.email ?? tags['contact:email']),
    phone: normalizePhone(tags.phone ?? tags['contact:phone']),
    latitude,
    longitude,
    sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
    isExample: false,
    license: 'Open Database License (ODbL) 1.0 · © OpenStreetMap contributors',
    retrievedAt: new Date().toISOString(),
    raw: element as unknown as Record<string, unknown>,
    socials: [tags['contact:facebook'], tags['contact:instagram'], tags['contact:twitter']]
      .map(normalizeWebsite)
      .filter((v): v is string => !!v),
    operatingStatus: tags.disused === 'yes' ? 'disused' : null,
    evidence: {
      categoryMatch,
      coordinates: element.center ? 'OSM element representative center' : 'OSM node point',
      address: 'Only published addr:* tags',
      identity: 'Unverified business listing',
    },
  };
}
export class OsmDiscoveryAdapter implements PagedDiscoveryAdapter {
  id = 'osm' as const;
  constructor(
    private http: JsonTransport,
    private endpoint = process.env.OVERPASS_ENDPOINT || 'https://overpass-api.de/api/interpreter',
  ) {}
  async discoverPage(context: DiscoveryContext): Promise<DiscoveryPage> {
    if (
      this.endpoint === 'https://overpass-api.de/api/interpreter' &&
      process.env.NODE_ENV === 'production'
    )
      throw new SourceError(
        'PUBLIC_INSTANCE_PRODUCTION',
        'Production OSM discovery requires an approved dedicated endpoint; the public instance is evaluation-only.',
      );
    if (context.cursor)
      return {
        records: [],
        cursor: null,
        done: true,
        requests: 0,
        scanned: 0,
        rejected: 0,
        warnings: [],
      };
    if (
      this.endpoint === 'https://overpass-api.de/api/interpreter' &&
      !['city', 'county', 'zip', 'radius'].includes(context.config.scope)
    )
      throw new SourceError(
        'PUBLIC_INSTANCE_SCOPE',
        'Public Overpass is restricted to bounded local evaluations. Configure an approved managed/self-hosted endpoint for state or nationwide jobs.',
      );
    const result = await this.http
      .json<{ elements?: OsmElement[]; remark?: string }>(this.endpoint, {
        method: 'POST',
        body: new URLSearchParams({ data: buildOverpassQuery(context) }).toString(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        signal: context.signal,
        maxBytes: 8 * 1024 * 1024,
      })
      .catch((error) => {
        if (error instanceof SourceError && error.status) {
          error.message = `OpenStreetMap endpoint returned HTTP ${error.status} after ${error.attempts ?? 1} attempt(s). This source partition is incomplete; successful sources are retained.`;
        }
        throw error;
      });
    if (result.remark || !Array.isArray(result.elements))
      throw new SourceError(
        'OVERPASS_INCOMPLETE',
        result.remark ?? 'OSM response has no elements.',
        true,
      );
    if (result.elements.length > 10000)
      throw new SourceError(
        'RESULT_LIMIT',
        'OSM partition returned too many elements. Use a smaller geography.',
      );
    const records = result.elements
      .map((element) => normalizeOsm(element, context))
      .filter((r): r is SourceRecord => r !== null);
    if (records.length > context.pageSize)
      throw new SourceError(
        'PARTITION_TOO_DENSE',
        'OSM partition exceeds the page limit; reduce partition size. No truncated response is marked complete.',
      );
    return {
      records,
      cursor: null,
      done: true,
      requests: 1,
      scanned: result.elements.length,
      rejected: result.elements.length - records.length,
      warnings: [],
    };
  }
}
