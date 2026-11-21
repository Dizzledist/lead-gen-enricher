// Explicit automated-test transport. Every returned record is a reserved-domain EXAMPLE.
import type { Boundary, SourceRecord, SourceId } from '@businessos/providers';
import type { DiscoveryRuntime } from './engine';
export const fixtureBoundary: Boundary = {
  id: '3712000-test-fixture',
  name: 'EXAMPLE Charlotte boundary',
  state: 'NC',
  sourceUrl: 'https://census.example/fixtures/charlotte',
  retrievedAt: '2026-01-01T00:00:00.000Z',
  geometry: {
    type: 'Feature',
    properties: { fixture: true },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [-81, 35],
          [-80.75, 35],
          [-80.75, 35.25],
          [-81, 35.25],
          [-81, 35],
        ],
      ],
    },
  },
};
export function fixtureRecord(sourceId: SourceId = 'osm', suffix = 'one'): SourceRecord {
  return {
    sourceId,
    externalId: `fixture-${sourceId}-${suffix}`,
    name: `EXAMPLE · ${suffix === 'one' ? 'Pine Smoke' : 'Cedar Vape'} Market`,
    address: suffix === 'one' ? '100 Example Avenue' : '200 Example Road',
    city: 'Charlotte',
    state: 'NC',
    zip: '00000',
    category: suffix === 'one' ? 'Smoke shops' : 'Vape shops',
    categories: ['tobacco'],
    website: `https://${suffix}.example`,
    phone: '+12025550101',
    email: `store@${suffix}.example`,
    latitude: 35.209,
    longitude: -80.831,
    sourceUrl: `https://${sourceId}.example/fixtures/${suffix}`,
    isExample: true,
    origin: 'mock',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    license: 'Synthetic fixture. Not a collected business.',
    raw: { fixture: true, sourceId, suffix },
    socials: [],
    operatingStatus: null,
    evidence: { fixture: true, verified: false },
  };
}
export function fixtureDiscoveryRuntime(): DiscoveryRuntime {
  return {
    geography: { resolve: async () => [fixtureBoundary] },
    release: async () => '2026-11-18.0',
    adapters: {
      osm: {
        id: 'osm',
        discoverPage: async () => ({
          records: [fixtureRecord('osm')],
          cursor: null,
          done: true,
          requests: 1,
          scanned: 1,
          rejected: 0,
          warnings: [],
        }),
      },
      overture: {
        id: 'overture',
        discoverPage: async () => ({
          records: [fixtureRecord('overture')],
          cursor: null,
          done: true,
          requests: 1,
          scanned: 1,
          rejected: 0,
          warnings: [],
        }),
      },
    },
  };
}
