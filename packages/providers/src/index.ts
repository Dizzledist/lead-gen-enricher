import type { Candidate, SearchConfig } from '@businessos/core';
import { AppError } from '@businessos/core';
export interface DiscoveryAdapter {
  id: string;
  kind: 'mock' | 'public' | 'commercial';
  enabled: boolean;
  discover(config: SearchConfig, signal: AbortSignal): Promise<Candidate[]>;
}
export const sourceCatalog = [
  {
    id: 'mock',
    name: 'Example directory',
    status: 'simulated',
    description: 'Deterministic synthetic fixtures. No external requests.',
    attribution: 'BusinessOS synthetic test data',
    paid: false,
  },
  {
    id: 'smokeshops',
    name: 'SmokeShops.com',
    status: 'blocked_access_unverified',
    description:
      'Canonical robots.txt explicitly excludes ChatGPT-User and GPTBot. Collection is disabled; reuse terms and listing fields remain unverified.',
    attribution: 'Not collected',
    paid: false,
  },
  {
    id: 'overture',
    name: 'Overture Maps',
    status: 'available',
    description:
      'Bounded DuckDB GeoParquet queries against STAC-selected, pinned Overture releases.',
    attribution: 'Overture Maps contributors; release-specific licenses required',
    paid: false,
  },
  {
    id: 'osm',
    name: 'OpenStreetMap',
    status: 'available',
    description:
      'Bounded OSM Overpass queries with ODbL attribution. Public endpoint is for small local evaluations; expanded use requires an approved managed instance.',
    attribution: '© OpenStreetMap contributors / ODbL',
    paid: false,
  },
] as const;
export class MockDiscoveryAdapter implements DiscoveryAdapter {
  id = 'mock';
  kind = 'mock' as const;
  enabled = true;
  async discover(config: SearchConfig, signal: AbortSignal): Promise<Candidate[]> {
    signal.throwIfAborted();
    const states =
      config.scope === 'nationwide'
        ? ['NC', 'CA', 'TX', 'NY']
        : config.states.length
          ? config.states
          : ['NC'];
    const names = ['Juniper', 'Cobalt', 'Summit', 'Cedar', 'Orchard', 'Harbor', 'Willow', 'Atlas'];
    const rows: Candidate[] = names.map((name, i) => ({
      externalId: `fixture-${states[i % states.length]}-${i}`,
      name: `EXAMPLE · ${name} ${i % 2 ? 'Vape' : 'Smoke'} Market`,
      address: `${100 + i * 20} Example Avenue`,
      city:
        config.city ||
        (config.scope === 'zip' ? `Example ZIP ${config.zip}` : `Example City ${i + 1}`),
      state: states[i % states.length],
      zip: config.zip || '00000',
      category: config.categories[i % config.categories.length],
      website: i % 3 ? `https://${name.toLowerCase()}.example` : null,
      phone: i % 4 ? `+1-202-555-01${String(i).padStart(2, '0')}` : null,
      email: i % 3 ? `store@${name.toLowerCase()}.example` : null,
      // Fixtures do not claim accurate geographic coordinates or radius coverage.
      latitude: 0,
      longitude: 0,
      sourceUrl: `https://directory.example/fixtures/${i}`,
      isExample: true,
    }));
    return [
      ...rows,
      { ...rows[0], externalId: 'fixture-duplicate-0' },
      { ...rows[1], externalId: 'fixture-duplicate-1' },
    ];
  }
}
export * from './types';
export * from './normalize';
export * from './geography';
export * from './http';
export * from './osm';
export * from './overture';
export function getDiscoveryAdapter(id: string): DiscoveryAdapter {
  if (id === 'mock') return new MockDiscoveryAdapter();
  throw new AppError(
    'PROVIDER_UNAVAILABLE',
    `${id} is not enabled in Phase 1. Select Example directory.`,
    422,
  );
}
export interface EnrichmentResult {
  provider: string;
  resolvedFields: string[];
  evidence: { url: string; observedAt: string; field: string; value: string; confidence: number }[];
  costCents: number;
}
export interface EnrichmentProvider {
  id: string;
  paid: boolean;
  capabilities: string[];
  lookup(
    input: { workspaceId: string; businessName: string; missingFields: string[] },
    signal: AbortSignal,
  ): Promise<EnrichmentResult>;
}
export async function enrichmentWaterfall(
  providers: EnrichmentProvider[],
  input: { workspaceId: string; businessName: string; missingFields: string[] },
  budgetCents: number,
  signal: AbortSignal,
) {
  let remaining = [...input.missingFields];
  let spent = 0;
  const results: EnrichmentResult[] = [];
  for (const provider of providers) {
    if (!remaining.length || signal.aborted) break;
    // Paid providers require explicit upper-bound cost quotes and approval in Phase 2.
    if (provider.paid) continue;
    if (!provider.capabilities.some((field) => remaining.includes(field))) continue;
    const result = await provider.lookup({ ...input, missingFields: remaining }, signal);
    if (result.costCents > budgetCents - spent)
      throw new AppError('BUDGET_EXCEEDED', 'Provider exceeded its permitted budget.');
    spent += result.costCents;
    remaining = remaining.filter((field) => !result.resolvedFields.includes(field));
    results.push(result);
  }
  return { results, remaining, spent };
}
export * from './research-http';
export * from './research-extract';
export * from './website-research';
export * from './research-providers';
export * from './contact-verification';
export * from './research-registry';
export * from './research-datasets';
export * from './research-search';
export * from './public-records';
export * from './prepared-enrichment';
export * from './metered-http';
export * from './openmart';
export * from './state-records';
