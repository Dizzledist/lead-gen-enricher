import { describe, it, expect } from 'vitest';
import { DEFAULT_SEARCH, STATES } from '@businessos/core';
import {
  normalizeState,
  normalizePhone,
  normalizeWebsite,
  normalizeEmail,
  extractEmails,
  categoryFor,
  matchDiscoveryCategory,
  matchSourceRecord,
  normalizeOsm,
  normalizeOverture,
  planPartitions,
  STATE_FIPS,
  containsCoordinate,
  validateOutboundUrl,
  publicAddress,
  SourceError,
  OsmDiscoveryAdapter,
  type DiscoveryContext,
} from '@businessos/providers';
import { fixtureBoundary, fixtureRecord } from '../apps/server/src/discovery/test-fixtures';
import { normalizeBoundaryGeometry } from '@businessos/providers';
const context: DiscoveryContext = {
  config: DEFAULT_SEARCH,
  boundary: fixtureBoundary,
  partition: planPartitions([fixtureBoundary])[0],
  cursor: null,
  pageSize: 200,
  signal: new AbortController().signal,
  release: '2026-11-18.0',
};
describe('source normalization', () => {
  it('normalizes states, phones, URLs, and published emails without inventing missing values', () => {
    expect(normalizeState('North Carolina')).toBe('NC');
    expect(normalizePhone('(704) 555-0100')).toBe('+17045550100');
    expect(normalizePhone('not given')).toBeNull();
    expect(normalizeEmail('MAILTO:STORE@EXAMPLE.COM?subject=x')).toBe('store@example.com');
    expect(extractEmails('Email store@example.com or store@example.com')).toEqual([
      'store@example.com',
    ]);
    expect(normalizeEmail('firstname.lastname at website')).toBeNull();
    expect(normalizeWebsite('WWW.EXAMPLE.COM/#top')).toBe('https://www.example.com/');
    expect(normalizeWebsite('javascript:alert(1)')).toBeNull();
  });
  it('maps only requested retail categories', () => {
    expect(categoryFor(['e-cigarette'], ['Vape shops'])).toBe('Vape shops');
    expect(categoryFor(['tobacco'], ['Tobacco shops'])).toBe('Tobacco shops');
    expect(categoryFor(['restaurant'], ['Smoke shops'])).toBeNull();
  });
  it('retains explicit CBD or hemp business names as review candidates without assuming cannabis means CBD', () => {
    for (const name of ['EXAMPLE Vapery + CBD', 'EXAMPLE Hemp Market', 'EXAMPLE Cannabidiol Store'])
      expect(matchDiscoveryCategory(['tobacco_shop'], ['CBD stores'], name)).toMatchObject({
        category: 'CBD stores',
        basis: 'business_name',
        reviewRequired: true,
        matchedValues: [name],
      });
    for (const name of [
      'EXAMPLE Hempstead Market',
      'EXAMPLE CBDistrict',
      'EXAMPLE Cannabis Dispensary',
    ])
      expect(matchDiscoveryCategory(['cannabis_dispensary'], ['CBD stores'], name)).toBeNull();
    expect(matchDiscoveryCategory(['cbd_store'], ['CBD stores'], 'EXAMPLE Retail')).toMatchObject({
      basis: 'source_category',
      reviewRequired: false,
    });
    expect(
      matchDiscoveryCategory(['restaurant'], ['Smoke shops'], 'EXAMPLE Smoke Grill'),
    ).toBeNull();
  });
  it('keeps CBD name-match evidence and original taxonomy through Overture and OSM normalization', () => {
    const cbdContext = { ...context, config: { ...DEFAULT_SEARCH, categories: ['CBD stores'] } };
    const bytes = Buffer.alloc(21);
    bytes[0] = 1;
    bytes.writeUInt32LE(1, 1);
    bytes.writeDoubleLE(-80.831, 5);
    bytes.writeDoubleLE(35.209, 13);
    const record = normalizeOverture(
      {
        id: 'EXAMPLE-cbd-name',
        name: 'EXAMPLE Vapery + CBD',
        geometry_hex: bytes.toString('hex'),
        taxonomy_json: JSON.stringify({ primary: 'tobacco_shop', hierarchy: ['shopping'] }),
      },
      cbdContext,
    )!;
    expect(record.category).toBe('CBD stores');
    expect(record.categories).toContain('tobacco_shop');
    expect(record.evidence.categoryMatch).toMatchObject({
      basis: 'business_name',
      reviewRequired: true,
    });
    const osm = normalizeOsm(
      {
        type: 'node',
        id: 101,
        lat: 35.209,
        lon: -80.831,
        tags: { name: 'EXAMPLE Hemp Market', shop: 'tobacco' },
      },
      cbdContext,
    )!;
    expect(osm.evidence.categoryMatch).toMatchObject({
      basis: 'business_name',
      reviewRequired: true,
    });
    expect(osm.raw).toHaveProperty('tags.shop', 'tobacco');
  });
  it('extracts actual OSM tags and preserves missing address components', () => {
    const record = normalizeOsm(
      {
        type: 'node',
        id: 100,
        lat: 35.209,
        lon: -80.831,
        tags: {
          name: 'EXAMPLE Smoke',
          shop: 'tobacco',
          'contact:email': 'STORE@SHOP.EXAMPLE',
          'contact:phone': '7045550100',
        },
      },
      context,
    )!;
    expect(record.email).toBe('store@shop.example');
    expect(record.address).toBe('');
    expect(record.city).toBe('');
    expect(record.state).toBe('');
    expect(record.sourceUrl).toContain('/node/100');
    expect(record.evidence.address).toContain('addr:');
  });
  it('uses v2 Overture taxonomy and WKB coordinates', () => {
    const bytes = Buffer.alloc(21);
    bytes[0] = 1;
    bytes.writeUInt32LE(1, 1);
    bytes.writeDoubleLE(-80.831, 5);
    bytes.writeDoubleLE(35.209, 13);
    const record = normalizeOverture(
      {
        id: 'test-gers',
        name: 'EXAMPLE Store',
        geometry_hex: bytes.toString('hex'),
        taxonomy_json: JSON.stringify({
          primary: 'tobacco_shop',
          hierarchy: ['shopping', 'tobacco_shop'],
        }),
        addresses_json: JSON.stringify([
          { freeform: '100 Published Street', locality: 'Charlotte', region: 'NC', country: 'US' },
        ]),
        emails_json: '[]',
        phones_json: '[]',
      },
      context,
    )!;
    expect(record).toMatchObject({
      sourceId: 'overture',
      address: '100 Published Street',
      email: null,
      latitude: 35.209,
      longitude: -80.831,
    });
    expect(record.release).toBe(context.release);
  });
});
describe('geographic and entity contracts', () => {
  it('normalizes ISO subdivision codes and Alaska-style antimeridian components', () => {
    expect(normalizeState('US-NC')).toBe('NC');
    const geometry = normalizeBoundaryGeometry({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [179, 51],
            [-179, 51],
            [-179, 52],
            [179, 52],
            [179, 51],
          ],
        ],
      },
    });
    expect(geometry.geometry.type).toBe('MultiPolygon');
    const plan = planPartitions([{ ...fixtureBoundary, id: '02-dateline', state: 'AK', geometry }]);
    expect(plan.length).toBeGreaterThan(0);
    expect(plan.length).toBeLessThan(100);
  });
  it('maps all fifty states to unique FIPS codes and partitions without duplicate keys', () => {
    expect(Object.keys(STATE_FIPS)).toHaveLength(50);
    expect(new Set(Object.values(STATE_FIPS)).size).toBe(50);
    for (const [state] of STATES) expect(STATE_FIPS[state]).toMatch(/^\d{2}$/);
    const partitions = planPartitions([fixtureBoundary, fixtureBoundary]);
    expect(new Set(partitions.map((p) => p.id)).size).toBe(partitions.length);
    expect(containsCoordinate(fixtureBoundary, -80.831, 35.209)).toBe(true);
    expect(containsCoordinate(fixtureBoundary, -122.4, 37.7)).toBe(false);
    const ca = { ...fixtureBoundary, id: '06-test', state: 'CA' };
    expect(planPartitions([ca])[0].state).toBe('CA');
  });
  it('supports exact-radius filtering independently of text labels', () => {
    const radius = {
      ...fixtureBoundary,
      center: [-80.831, 35.209] as [number, number],
      radiusMiles: 1,
    };
    expect(containsCoordinate(radius, -80.831, 35.209)).toBe(true);
    expect(containsCoordinate(radius, -80.5, 35.2)).toBe(false);
  });
  it('merges strong cross-source matches and preserves chain locations', () => {
    const source = fixtureRecord();
    expect(matchSourceRecord({ ...source, sourceId: 'overture' }, source).decision).toBe('merge');
    expect(
      matchSourceRecord({ ...source, address: '999 Other Road', latitude: 36 }, source).decision,
    ).toBe('distinct');
    expect(
      matchSourceRecord({ ...source, name: 'EXAMPLE Different Retailer' }, source).decision,
    ).toBe('review');
    expect(
      matchSourceRecord({ ...source, isExample: false, origin: 'real' }, source).decision,
    ).toBe('distinct');
  });
});
describe('outbound safety and source failures', () => {
  it('rejects private addresses, unsafe schemes, credentials, ports and unapproved hosts', () => {
    for (const address of [
      '127.0.0.1',
      '10.2.3.4',
      '169.254.169.254',
      '172.16.0.1',
      '192.168.1.1',
      '::1',
      '::ffff:127.0.0.1',
      'fc00::1',
    ])
      expect(publicAddress(address)).toBe(false);
    expect(publicAddress('8.8.8.8')).toBe(true);
    for (const url of [
      'http://overpass-api.de/api/interpreter',
      'https://127.0.0.1/',
      'https://overpass-api.de:4000/',
      'https://user:pass@overpass-api.de/',
      'https://evil.example/',
    ])
      expect(() => validateOutboundUrl(url)).toThrow();
  });
  it('reports incomplete Overpass responses and disallows public nationwide runs', async () => {
    const adapter = new OsmDiscoveryAdapter({
      json: async <T>() => ({ remark: 'query timed out', elements: [] }) as T,
    });
    await expect(adapter.discoverPage(context)).rejects.toMatchObject({
      code: 'OVERPASS_INCOMPLETE',
    });
    await expect(
      adapter.discoverPage({ ...context, config: { ...DEFAULT_SEARCH, scope: 'nationwide' } }),
    ).rejects.toMatchObject({ code: 'PUBLIC_INSTANCE_SCOPE' });
    expect(new SourceError('TEST', 'failure', true).retryable).toBe(true);
  });
});
