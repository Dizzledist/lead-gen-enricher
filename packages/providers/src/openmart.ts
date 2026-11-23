import { z } from 'zod';
import { AppError, ResearchClaim, type ResearchClaim as Claim } from '@businessos/core';
import { MeteredHttp, type MeteredTransport } from './metered-http';
export class OpenmartClient {
  constructor(
    private credential: string,
    private http: MeteredTransport = new MeteredHttp(),
  ) {}
  private send(path: string, signal: AbortSignal, body?: unknown, query?: Record<string, string>) {
    if (!this.credential)
      throw new AppError(
        'PROVIDER_NOT_CONFIGURED',
        'Configure OPENMART_API_KEY on the server.',
        422,
      );
    return this.http.json('openmart', path, {
      credential: this.credential,
      signal,
      body,
      query,
      method: body === undefined ? 'GET' : 'POST',
    });
  }
  async account(signal: AbortSignal) {
    return z
      .object({ balance: z.number().int().nonnegative(), period_end: z.string().optional() })
      .parse(await this.send('/api/v2/credit-balance', signal));
  }
  search(
    input: { name: string; city: string; state: string; website?: string | null },
    signal: AbortSignal,
  ) {
    return this.send('/api/v1/search', signal, {
      query: input.name,
      location: [{ country: 'USA', state: input.state, city: input.city }],
      limit: 3,
      ...(input.website ? { website: new URL(input.website).hostname } : {}),
    });
  }
  async submit(
    input: {
      domain: string;
      name: string;
      city: string;
      state: string;
      trackingId: string;
      title: string;
    },
    signal: AbortSignal,
  ) {
    return z.object({ batch_id: z.string().min(1).max(150) }).parse(
      await this.send('/api/v1/task/batch/find_people', signal, [
        {
          domain: input.domain,
          company_name: input.name,
          city: input.city,
          state: input.state,
          country: 'US',
          title: input.title,
          max_k: 1,
          include_phone_grade: false,
          info_access: ['EMAIL'],
          tracking_id: input.trackingId,
        },
      ]),
    );
  }
  async status(batchId: string, signal: AbortSignal) {
    return z
      .object({ batch_ready: z.boolean(), errored: z.number().optional() })
      .parse(
        await this.send('/api/v1/task/batch/' + encodeURIComponent(batchId) + '/status', signal),
      );
  }
  async tasks(batchId: string, signal: AbortSignal) {
    return z
      .array(z.string().min(1).max(150))
      .max(100)
      .parse(
        await this.send(
          '/api/v1/task/batch/' + encodeURIComponent(batchId) + '/task_ids',
          signal,
          undefined,
          { status: 'COMPLETED' },
        ),
      );
  }
  async result(taskId: string, signal: AbortSignal) {
    return z
      .object({
        task_id: z.string(),
        status: z.string(),
        data: z
          .array(
            z.object({
              first_name: z.string().optional(),
              last_name: z.string().optional(),
              title: z.string().optional(),
              email: z
                .object({ email: z.string(), verified: z.boolean().optional() })
                .nullable()
                .optional(),
              source_url: z.string().url().optional(),
            }),
          )
          .default([]),
      })
      .parse(await this.send('/api/v1/task/' + encodeURIComponent(taskId), signal));
  }
}
export function openmartClaims(
  result: Awaited<ReturnType<OpenmartClient['result']>>,
  fixtures = false,
): Claim[] {
  if (result.status !== 'COMPLETED') return [];
  return result.data.flatMap((person) => {
    const name = [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
    if (!name) return [];
    const title = person.title ?? '',
      role = /registered agent/i.test(title)
        ? 'registered_agent'
        : /officer|president|director|secretary|treasurer/i.test(title)
          ? 'officer'
          : /purchas|buyer/i.test(title)
            ? 'buyer'
            : /\b(?:co[- ]?)?owner\b/i.test(title)
              ? 'owner'
              : /manager/i.test(title)
                ? 'manager'
                : 'unknown';
    const base = {
      sourceUrl: fixtures
        ? 'https://openmart.example/task/' + result.task_id
        : 'https://api.openmart.ai/api/v1/task/' + result.task_id,
      title: 'Openmart reported contact',
      retrievedAt: new Date().toISOString(),
      method: 'openmart-reported-contact',
      excerpt:
        name +
        ' — ' +
        title +
        '; vendor association requires independent evidence. Mailbox verification is vendor-reported only.',
      person: name,
      role,
      association: 'unconfirmed',
      businessConfidence: 55,
      personConfidence: 55,
      contactConfidence: 55,
      roleConfidence: 60,
      emailBusinessConfidence: 55,
      provider: 'openmart',
    };
    const claims = [ResearchClaim.parse({ ...base, kind: 'person', value: name, original: name })];
    if (person.email?.email)
      claims.push(
        ResearchClaim.parse({
          ...base,
          kind: 'email',
          value: person.email.email,
          original: person.email.email,
        }),
      );
    return claims;
  });
}
