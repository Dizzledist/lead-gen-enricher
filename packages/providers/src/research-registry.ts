import {
  STATES,
  RESEARCH_PROVIDERS,
  PAID_RESEARCH,
  type ProviderId,
  type DatasetRecord,
} from '@businessos/core';
export type ProviderDefinition = {
  id: ProviderId;
  name: string;
  category: 'public' | 'commercial';
  coverage: string[];
  fields: string[];
  requiredInputs: string[];
  access: string;
  availability: string;
  restrictions: string;
  updateFrequency: string;
  estimatedCostCents: number;
  requestLimit: number;
  termsUrl: string | null;
};
const labels: Record<ProviderId, string> = {
  website: 'Website crawler',
  search: 'Search engine research (SerpApi)',
  identity: 'Business registration records',
  licensing: 'Licensing records',
  directory: 'Public business directories',
  profile: 'Public business profiles',
  openmart: 'Openmart',
  'data-axle': 'Data Axle / Salesgenie',
  clay: 'Clay',
  fullenrich: 'FullEnrich',
  apollo: 'Apollo',
  'people-data-labs': 'People Data Labs',
  hunter: 'Hunter',
  rocketreach: 'RocketReach',
  verification: 'Syntax / DNS verification',
};
export const providerDefinitions: ProviderDefinition[] = RESEARCH_PROVIDERS.map((id) => ({
  id,
  name: labels[id],
  category: PAID_RESEARCH.has(id) && id !== 'search' ? 'commercial' : 'public',
  coverage: STATES.map(([code]) => code),
  fields:
    id === 'verification'
      ? ['email_syntax', 'email_domain_mx']
      : id === 'website'
        ? ['business_email', 'phone', 'owner', 'manager', 'buyer', 'owner_email', 'social']
        : ['legal_identity', 'business_email', 'phone', 'owner', 'manager', 'buyer', 'owner_email'],
  requiredInputs:
    id === 'website'
      ? ['website']
      : id === 'verification'
        ? ['email']
        : ['name', 'city', 'state', 'address or phone'],
  access: ['identity', 'licensing', 'directory', 'profile'].includes(id)
    ? 'reviewed CSV/JSON import'
    : id === 'search'
      ? 'optional API'
      : PAID_RESEARCH.has(id)
        ? 'licensed API'
        : 'public HTTPS',
  availability: ['search', 'openmart'].includes(id)
    ? 'approval_required'
    : PAID_RESEARCH.has(id)
      ? 'disabled_paid'
      : 'available',
  restrictions: ['search', 'openmart'].includes(id)
    ? 'Server credentials, deliberate administrator enablement, checked quota, reviewed quote and bounded approval required. Results remain candidate evidence until corroborated.'
    : PAID_RESEARCH.has(id)
      ? 'Live paid execution disabled. Fields are normalized integration targets; vendor capabilities and geographic coverage are unverified. Credentials alone never enable calls.'
      : id === 'profile'
        ? 'Authorized business data only. No Facebook/Instagram scraping or private personal details.'
        : 'Permitted public data only; robots, terms, evidence and workspace scope required.',
  updateFrequency:
    'Source-dependent; imported observations retain their publication/retrieval time.',
  estimatedCostCents: 0,
  requestLimit: 30,
  termsUrl: id === 'search' ? 'https://serpapi.com/terms' : null,
}));
export const publicSourceRegistry = [
  ...STATES.flatMap(([state, name]) =>
    ['secretary_of_state', 'tobacco_vape_licensing'].map((category) => ({
      id: state + '-' + category,
      name: name + ' ' + category.replaceAll('_', ' '),
      coverage: [state],
      category,
      fields:
        category === 'secretary_of_state'
          ? ['legalName', 'tradeNames', 'entityId', 'address', 'officers', 'registered_agent']
          : ['legalName', 'tradeNames', 'license_id', 'address'],
      access: 'reviewed import',
      apiAvailable: state === 'CO' && category === 'tobacco_vape_licensing' ? true : null,
      downloadAvailable: state === 'CO' && category === 'tobacco_vape_licensing' ? true : null,
      enabled: false,
      restrictions:
        state === 'CO' && category === 'tobacco_vape_licensing'
          ? 'Reviewed Public Domain portal API; bounded import. License currency, business owners and contacts are not inferred.'
          : 'State-specific access and field availability unverified; import only data you are permitted to use.',
      updateFrequency: 'Unverified',
      sourceUrl:
        state === 'CO' && category === 'tobacco_vape_licensing'
          ? 'https://data.colorado.gov/Business/Tobacco-Licenses/ejz2-rwds'
          : (null as string | null),
    })),
  ),
  {
    id: 'nc-sos-subscription',
    name: 'North Carolina business registration CSV subscription',
    coverage: ['NC'],
    category: 'secretary_of_state',
    fields: ['legalName', 'entityId', 'address', 'company_officials'],
    access: 'licensed CSV subscription import',
    apiAvailable: false,
    downloadAvailable: true,
    enabled: false,
    restrictions:
      'Subscription/permission required; no subscription purchased. Registered agents and officials are not automatically owners.',
    updateFrequency: 'Weekly per publisher',
    sourceUrl: 'https://www.sosnc.gov/online_services/data_subscriptions/about_the_data',
  },
  ...[
    'OpenCorporates',
    'Local chambers',
    'BBB',
    'Business announcements',
    'Company websites',
    'Industry directories',
    'Brand store locators',
    'Facebook business profiles',
    'Instagram business profiles',
  ].map((name) => ({
    id: name.toLowerCase().replace(/\W+/g, '-'),
    name,
    coverage: STATES.map(([code]) => code),
    category: 'public_directory',
    fields: ['published_business_contacts', 'explicit_roles', 'source_evidence'],
    access: /Facebook|Instagram/.test(name)
      ? 'authorized API/export only'
      : name === 'BBB'
        ? 'licensed/authorized import only'
        : 'reviewed import or permitted public page',
    apiAvailable: null,
    downloadAvailable: null,
    enabled: false,
    restrictions:
      'Public visibility does not establish automation permission. No scraping until actual source access is reviewed.',
    updateFrequency: 'Source-dependent',
    sourceUrl: name === 'BBB' ? 'https://www.bbb.org/terms-of-use' : null,
  })),
];
export function datasetClaims(record: DatasetRecord, provider: string, identityConfidence: number) {
  const base = {
    sourceUrl: record.sourceUrl,
    title: record.legalName,
    retrievedAt: record.observedAt,
    provider,
    businessConfidence: identityConfidence,
    personConfidence: 0,
    contactConfidence: 0,
    roleConfidence: 0,
    emailBusinessConfidence: identityConfidence,
    association: 'business' as const,
    person: null,
    role: 'unknown' as const,
    excerpt: `Published ${provider} record ${record.entityId ?? record.id}. Legal entity and physical store remain separate.`,
    method: 'permitted-dataset-import',
  };
  return [
    ...(record.email
      ? [
          {
            ...base,
            kind: 'email' as const,
            value: record.email.toLowerCase(),
            original: record.email,
          },
        ]
      : []),
    ...(record.phone
      ? [{ ...base, kind: 'phone' as const, value: record.phone, original: record.phone }]
      : []),
    ...record.people.flatMap((person) => [
      {
        ...base,
        kind: 'person' as const,
        value: person.name,
        original: person.name,
        person: person.name,
        role: person.role,
        personConfidence: identityConfidence,
        roleConfidence: 85,
        association: 'person' as const,
        excerpt: person.evidence,
      },
      ...(person.email
        ? [
            {
              ...base,
              kind: 'email' as const,
              value: person.email.toLowerCase(),
              original: person.email,
              person: person.name,
              role: person.role,
              personConfidence: identityConfidence,
              roleConfidence: 85,
              contactConfidence: 80,
              association: 'person' as const,
              excerpt: person.evidence,
            },
          ]
        : []),
    ]),
  ];
}
