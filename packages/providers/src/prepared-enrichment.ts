import { z } from 'zod';
import {
  AppError,
  ResearchClaim,
  ProviderPreparation,
  type ResearchClaim as Claim,
} from '@businessos/core';
import { DisabledContactProvider, type ProviderInput } from './research-providers';
const FixtureResult = z.object({
  sourceUrl: z.string().url(),
  claims: z.array(ResearchClaim).max(100).default([]),
  emailVerification: z
    .object({ email: z.email(), deliverability: z.enum(['unknown', 'invalid', 'deliverable']) })
    .optional(),
  phoneVerification: z
    .object({ phone: z.string(), lineType: z.enum(['unknown', 'mobile', 'landline', 'voip']) })
    .optional(),
});
export class PreparedEnrichmentAdapter extends DisabledContactProvider {
  readonly configuration: ReturnType<typeof ProviderPreparation.parse>;
  constructor(config: unknown) {
    const v = ProviderPreparation.parse(config);
    super(v.provider);
    this.configuration = v;
  }
  fixture(input: ProviderInput, payload: unknown) {
    const value = FixtureResult.parse(payload);
    const claims: Claim[] = value.claims;
    if (
      !input.name.includes('EXAMPLE') ||
      ![value.sourceUrl, ...claims.map((c) => c.sourceUrl)].every((url) =>
        new URL(url).hostname.endsWith('.example'),
      ) ||
      claims.some((c) => c.kind === 'email' && !c.value.endsWith('.example')) ||
      (value.emailVerification && !value.emailVerification.email.endsWith('.example'))
    )
      throw new AppError(
        'FIXTURE_REQUIRED',
        'Prepared provider fixtures require EXAMPLE identity and reserved-domain evidence.',
      );
    return {
      ...value,
      provider: this.id,
      isExample: true,
      costCents: 0,
      quotedRequestCents: this.configuration.quotedRequestCents,
      claims,
    };
  }
}
