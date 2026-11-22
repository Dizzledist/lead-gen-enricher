import { AppError, STATES, type ResearchClaim } from '@businessos/core';
export const stateResearchCapabilities = STATES.map(([state, name]) => ({
  state,
  name,
  registry: {
    access: 'unconfigured',
    enabled: false,
    reason: 'Requires state-specific permitted API, bulk dataset or licensed access review.',
  },
  licensing: {
    access: 'unconfigured',
    enabled: false,
    reason:
      state === 'CO'
        ? 'A reviewed, bounded Public Domain API importer is available; matching requires saved source records.'
        : 'No state licensing transport is activated.',
  },
}));
export const researchProviders = [
  {
    id: 'existing',
    name: 'Existing evidence',
    status: 'enabled',
    reason: 'Published discovery contact data; associations remain unverified.',
  },
  {
    id: 'website',
    name: 'Official website research',
    status: 'enabled',
    reason: 'Bounded public pages, robots and terms checks.',
  },
  ...[
    'SerpApi',
    'OpenCorporates',
    'State registries',
    'State licensing',
    'Openmart',
    'Data Axle / Salesgenie',
    'Clay',
    'FullEnrich',
    'Apollo',
    'People Data Labs',
    'Hunter',
    'RocketReach',
  ].map((name) => ({
    id: name.toLowerCase().replace(/[^a-z]+/g, '-'),
    name,
    status: 'disabled',
    reason: 'Interface/mock only. No live transport, credentials or spending approval.',
  })),
  {
    id: 'verification',
    name: 'DNS and syntax verification',
    status: 'enabled',
    reason: 'Syntax/MX checks only; no SMTP probes and no deliverability or identity proof.',
  },
];
export type ProviderInput = {
  workspaceId: string;
  locationId: string;
  name: string;
  city: string;
  state: string;
  website: string | null;
  phone: string | null;
  legalName?: string;
  personName?: string;
  missingFields: string[];
  inputHash: string;
  budgetCents: number;
};
export interface ContactProvider {
  id: string;
  paid: boolean;
  research(
    input: ProviderInput,
    signal: AbortSignal,
  ): Promise<{ claims: ResearchClaim[]; costCents: number; sourceUrls: string[] }>;
}
export interface BusinessIdentityProvider extends ContactProvider {
  states: readonly string[];
  access: 'api' | 'bulk' | 'licensed' | 'mock';
}
export interface SearchResearchProvider extends ContactProvider {
  queries(input: ProviderInput): string[];
}
export class DisabledContactProvider implements ContactProvider {
  paid = true;
  constructor(public id: string) {}
  async research(_input: ProviderInput, _signal: AbortSignal): Promise<never> {
    throw new AppError(
      'PROVIDER_DISABLED',
      'Live contact providers require a reviewed transport, explicit enablement, credentials, spending approval, limits and accounting.',
      422,
    );
  }
}
export class MockContactProvider implements ContactProvider {
  paid = false;
  constructor(
    public id: string,
    private claims: ResearchClaim[] = [],
  ) {}
  async research(input: ProviderInput, signal: AbortSignal) {
    signal.throwIfAborted();
    if (
      !input.name.includes('EXAMPLE') ||
      this.claims.some((c) => !new URL(c.sourceUrl).hostname.endsWith('.example'))
    )
      throw new AppError(
        'FIXTURE_REQUIRED',
        'Mock provider results require EXAMPLE/reserved-domain evidence.',
      );
    return { claims: this.claims, costCents: 0, sourceUrls: this.claims.map((c) => c.sourceUrl) };
  }
}
export function assertProviderBudget(input: {
  enabled: boolean;
  credentials: boolean;
  approvedCents: number;
  spentCents: number;
  requestCostCents: number;
  requests: number;
  maxRequests: number;
}) {
  if (
    !input.enabled ||
    !input.credentials ||
    input.approvedCents < input.spentCents + input.requestCostCents ||
    input.requests >= input.maxRequests
  )
    throw new AppError(
      'PROVIDER_BUDGET_DENIED',
      'Provider enablement, credentials, approval and request budget are required.',
      403,
    );
}
export function searchQueries(input: ProviderInput) {
  return [
    ...new Set(
      [
        `"${input.name}" ${input.city} ${input.state}`,
        input.phone ? `"${input.phone}"` : null,
        input.website ? `"${new URL(input.website).hostname}" owner` : null,
        input.legalName ? `"${input.legalName}"` : null,
        input.personName ? `"${input.personName}" "${input.name}"` : null,
      ].filter((q): q is string => !!q),
    ),
  ];
}
