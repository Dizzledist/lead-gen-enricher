import {
  bbox,
  booleanPointInPolygon,
  booleanIntersects,
  bboxPolygon,
  circle,
  point,
  bboxClip,
} from '@turf/turf';
import type { Feature, Polygon, MultiPolygon, FeatureCollection } from 'geojson';
import { STATES, type SearchConfig } from '@businessos/core';
import { SourceError, type Boundary, type Partition, type JsonTransport } from './types';
export const STATE_FIPS: Record<string, string> = Object.fromEntries(
  'AL:01 AK:02 AZ:04 AR:05 CA:06 CO:08 CT:09 DE:10 FL:12 GA:13 HI:15 ID:16 IL:17 IN:18 IA:19 KS:20 KY:21 LA:22 ME:23 MD:24 MA:25 MI:26 MN:27 MS:28 MO:29 MT:30 NE:31 NV:32 NH:33 NJ:34 NM:35 NY:36 NC:37 ND:38 OH:39 OK:40 OR:41 PA:42 RI:44 SC:45 SD:46 TN:47 TX:48 UT:49 VT:50 VA:51 WA:53 WV:54 WI:55 WY:56'
    .split(' ')
    .map((pair) => pair.split(':')),
);
const BASE =
  'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/tigerWMS_Current/MapServer';
export function normalizeBoundaryGeometry(
  feature: Feature<Polygon | MultiPolygon>,
): Feature<Polygon | MultiPolygon> {
  const components =
    feature.geometry.type === 'Polygon'
      ? [feature.geometry.coordinates]
      : feature.geometry.coordinates;
  const normalized: Polygon['coordinates'][] = [];
  for (const coordinates of components) {
    const polygon: Feature<Polygon> = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates },
    };
    const [west, , east] = bbox(polygon);
    if (east - west <= 180) {
      normalized.push(coordinates);
      continue;
    }
    const shifted: Feature<Polygon> = {
      ...polygon,
      geometry: {
        type: 'Polygon',
        coordinates: coordinates.map((ring) =>
          ring.map(([lon, lat]) => [lon < 0 ? lon + 360 : lon, lat]),
        ),
      },
    };
    for (const half of [0, 1]) {
      const clipped = bboxClip(shifted, half === 0 ? [0, -90, 180, 90] : [180, -90, 360, 90]);
      if (clipped.geometry.type !== 'Polygon')
        throw new SourceError('GEOMETRY_CLIP', 'Unexpected polygon clipping result.');
      if (clipped.geometry.coordinates[0]?.length >= 4)
        normalized.push(
          clipped.geometry.coordinates.map((ring) =>
            ring.map(([lon, lat]) => [half ? lon - 360 : lon, lat]),
          ),
        );
    }
  }
  return {
    ...feature,
    geometry:
      normalized.length === 1
        ? { type: 'Polygon', coordinates: normalized[0] }
        : { type: 'MultiPolygon', coordinates: normalized },
  };
}
export interface BoundaryCache {
  get(key: string): Promise<Boundary | null>;
  set(key: string, boundary: Boundary): Promise<void>;
}
type CensusCollection = FeatureCollection<Polygon | MultiPolygon, Record<string, string>> & {
  error?: { message: string };
  exceededTransferLimit?: boolean;
};
export class CensusGeography {
  private layers: Promise<{ layers: { id: number; name: string }[] }> | undefined;
  constructor(
    private http: JsonTransport,
    private cache?: BoundaryCache,
  ) {}
  async resolve(config: SearchConfig, signal: AbortSignal): Promise<Boundary[]> {
    if (config.scope === 'nationwide')
      return this.states(
        STATES.map(([s]) => s),
        signal,
      );
    if (config.scope === 'state' || config.scope === 'states')
      return this.states([...new Set(config.states)], signal);
    const state = config.states[0] ?? '';
    const key = JSON.stringify([
      config.scope,
      state,
      config.city,
      config.county,
      config.zip,
      config.radiusMiles,
    ]);
    const cached = await this.cache?.get(key);
    if (cached) return [cached];
    let collection: CensusCollection, sourceUrl: string;
    if (config.scope === 'zip') {
      ({ collection, sourceUrl } = await this.query(
        '2020 Census ZIP Code Tabulation Areas',
        `ZCTA5='${config.zip}'`,
        signal,
      ));
    } else if (config.scope === 'county') {
      ({ collection, sourceUrl } = await this.query(
        'Counties',
        `STATE='${STATE_FIPS[state]}' AND BASENAME='${this.escape(config.county.replace(/ County$/i, ''))}'`,
        signal,
      ));
    } else {
      const where = `STATE='${STATE_FIPS[state]}' AND BASENAME='${this.escape(config.city)}'`;
      ({ collection, sourceUrl } = await this.query('Incorporated Places', where, signal));
      if (!collection.features.length)
        ({ collection, sourceUrl } = await this.query('Census Designated Places', where, signal));
    }
    if (collection.features.length !== 1)
      throw new SourceError(
        'GEOGRAPHY_NOT_FOUND',
        'Select an unambiguous Census place, county, or ZIP/ZCTA. No text-only geographic fallback is used.',
      );
    const feature = normalizeBoundaryGeometry(collection.features[0]),
      properties = feature.properties!;
    const center: [number, number] = [Number(properties.INTPTLON), Number(properties.INTPTLAT)];
    if (!center.every(Number.isFinite))
      throw new SourceError('GEOGRAPHY_INVALID', 'Census internal point is missing.');
    const boundary: Boundary = {
      id:
        String(properties.GEOID) +
        (config.scope === 'radius' ? `-radius-${config.radiusMiles}` : ''),
      name: String(properties.NAME),
      state,
      geometry:
        config.scope === 'radius'
          ? circle(center, config.radiusMiles, { units: 'miles', steps: 128 })
          : feature,
      sourceUrl,
      retrievedAt: new Date().toISOString(),
      ...(config.scope === 'radius' ? { center, radiusMiles: config.radiusMiles } : {}),
    };
    await this.cache?.set(key, boundary);
    return [boundary];
  }
  private escape(value: string) {
    return value.replaceAll("'", "''");
  }
  private async states(states: string[], signal: AbortSignal) {
    const result: Boundary[] = [];
    for (const state of states) {
      signal.throwIfAborted();
      const key = 'state:' + state;
      const cached = await this.cache?.get(key);
      if (cached) {
        result.push(cached);
        continue;
      }
      const { collection, sourceUrl } = await this.query('States', `STUSAB='${state}'`, signal);
      if (collection.features.length !== 1)
        throw new SourceError(
          'GEOGRAPHY_NOT_FOUND',
          `Census boundary for ${state} is unavailable.`,
        );
      const feature = normalizeBoundaryGeometry(collection.features[0]);
      const boundary: Boundary = {
        id: STATE_FIPS[state],
        name: String(feature.properties!.NAME),
        state,
        geometry: feature,
        sourceUrl,
        retrievedAt: new Date().toISOString(),
      };
      await this.cache?.set(key, boundary);
      result.push(boundary);
    }
    return result;
  }
  private async query(layerName: string, where: string, signal: AbortSignal) {
    this.layers ??= this.http.json<{ layers: { id: number; name: string }[] }>(BASE + '?f=json', {
      signal,
    });
    const layer = (await this.layers).layers.find((l) => l.name === layerName);
    if (!layer)
      throw new SourceError(
        'GEOGRAPHY_SCHEMA_CHANGED',
        `Census layer ${layerName} is unavailable.`,
      );
    const params = new URLSearchParams({
      where,
      outFields: '*',
      returnGeometry: 'true',
      outSR: '4326',
      geometryPrecision: '6',
      resultRecordCount: '3',
      f: 'geojson',
    });
    const sourceUrl = `${BASE}/${layer.id}/query?${params}`;
    const collection = await this.http.json<CensusCollection>(sourceUrl, {
      signal,
      maxBytes: 32 * 1024 * 1024,
    });
    if (collection.error || collection.exceededTransferLimit || !Array.isArray(collection.features))
      throw new SourceError(
        'GEOGRAPHY_ERROR',
        collection.error?.message ?? 'Census returned an incomplete boundary.',
      );
    return { collection, sourceUrl };
  }
}
export function containsCoordinate(boundary: Boundary, longitude: number, latitude: number) {
  if (
    !Number.isFinite(longitude) ||
    !Number.isFinite(latitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return false;
  if (boundary.center && boundary.radiusMiles) {
    const [lon, lat] = boundary.center;
    const rad = Math.PI / 180;
    const a =
      Math.sin(((latitude - lat) * rad) / 2) ** 2 +
      Math.cos(lat * rad) * Math.cos(latitude * rad) * Math.sin(((longitude - lon) * rad) / 2) ** 2;
    return 3958.7613 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) <= boundary.radiusMiles;
  }
  return booleanPointInPolygon(point([longitude, latitude]), boundary.geometry);
}
export function planPartitions(boundaries: Boundary[], size = 0.25): Partition[] {
  const output = new Map<string, Partition>();
  for (const boundary of boundaries) {
    const polygons =
      boundary.geometry.geometry.type === 'MultiPolygon'
        ? boundary.geometry.geometry.coordinates.map(
            (coordinates) =>
              ({
                type: 'Feature',
                properties: {},
                geometry: { type: 'Polygon', coordinates },
              }) as Feature<Polygon>,
          )
        : [boundary.geometry];
    for (const polygon of polygons) {
      const [west, south, east, north] = bbox(polygon);
      if (east - west > 180)
        throw new SourceError(
          'DATELINE_GEOMETRY',
          'A boundary crosses the date line. Split the polygon into longitude-contiguous components before processing.',
        );
      for (let x = Math.floor(west / size); x < Math.ceil(east / size); x++)
        for (let y = Math.floor(south / size); y < Math.ceil(north / size); y++) {
          const bounds: [number, number, number, number] = [
            x * size,
            y * size,
            Math.min(180, (x + 1) * size),
            Math.min(90, (y + 1) * size),
          ];
          if (!booleanIntersects(polygon, bboxPolygon(bounds))) continue;
          // The boundary ID preserves state ownership; shared edges are half-open at ingestion.
          const id = `${boundary.id}:${size}:${x}:${y}`;
          output.set(id, { id, boundaryId: boundary.id, state: boundary.state, bbox: bounds });
          if (output.size > 50000)
            throw new SourceError(
              'PARTITION_LIMIT',
              'Geographic plan exceeds 50,000 bounded partitions.',
            );
        }
    }
  }
  return [...output.values()].sort((a, b) => a.id.localeCompare(b.id));
}
