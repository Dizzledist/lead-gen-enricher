import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  SearchSchema,
  DEFAULT_SEARCH,
  STATES,
  assertTransition,
  csvCell,
  matchCandidate,
  scoreLead,
  canonicalJson,
} from '@businessos/core';
import {
  MockDiscoveryAdapter,
  getDiscoveryAdapter,
  enrichmentWaterfall,
  type EnrichmentProvider,
} from '@businessos/providers';
import { executeTool, ConfigurableModelAdapter, outreachEligibility } from '@businessos/agents';
describe('search contracts', () => {
  it('accepts Charlotte and every US state', () => {
    expect(SearchSchema.parse(DEFAULT_SEARCH).city).toBe('Charlotte');
    expect(STATES).toHaveLength(50);
    for (const [state] of STATES)
      expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, states: [state] }).success).toBe(true);
  });
  it('supports all geographic scopes with their required fields', () => {
    for (const scope of ['nationwide', 'state', 'states', 'county', 'city', 'zip', 'radius'])
      expect(
        SearchSchema.safeParse({ ...DEFAULT_SEARCH, scope, county: 'Mecklenburg', zip: '28202' })
          .success,
      ).toBe(true);
    expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, scope: 'zip', zip: 'abc' }).success).toBe(
      false,
    );
    expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, scope: 'county', county: '' }).success).toBe(
      false,
    );
    expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, states: ['NC', 'SC'] }).success).toBe(false);
    expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, city: '' }).success).toBe(false);
    expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, states: ['ZZ'] }).success).toBe(false);
    expect(SearchSchema.safeParse({ ...DEFAULT_SEARCH, categories: [] }).success).toBe(false);
  });
  it('does not activate unavailable sources', () => {
    expect(() => getDiscoveryAdapter('overture')).toThrow('not enabled');
  });
});
describe('fixtures and deduplication', () => {
  it('labels every record, uses reserved domains, and preserves physical locations', async () => {
    const records = await new MockDiscoveryAdapter().discover(
      DEFAULT_SEARCH,
      new AbortController().signal,
    );
    expect(records).toHaveLength(10);
    expect(records.every((r) => r.isExample && r.name.startsWith('EXAMPLE'))).toBe(true);
    expect(records.filter((r) => r.website).every((r) => r.website!.endsWith('.example'))).toBe(
      true,
    );
    expect(matchCandidate(records[0], records[8])).toBe('exact');
    expect(matchCandidate(records[0], { ...records[0], address: '999 Other Avenue' })).toBe(
      'distinct',
    );
    expect(matchCandidate(records[0], { ...records[0], name: 'Other retailer' })).toBe('review');
  });
  it('separates fit from unverified contact confidence', async () => {
    const [record] = await new MockDiscoveryAdapter().discover(
      DEFAULT_SEARCH,
      new AbortController().signal,
    );
    const score = scoreLead({ ...record, email: 'buyer@example.example' });
    expect(score.storeFit).toBeGreaterThan(score.contactConfidence);
    expect(score.contactConfidence).toBeLessThan(50);
    expect(score.reasons.join(' ')).toContain('not verified');
  });
});
describe('execution safety', () => {
  it('prevents illegal terminal transitions', () => {
    expect(() => assertTransition('completed', 'running')).toThrow();
    expect(() => assertTransition('cancelled', 'queued')).toThrow();
    expect(() => assertTransition('paused', 'queued')).not.toThrow();
  });
  it('escapes quotes and guards CSV formulas hidden behind whitespace', () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    for (const input of ['=HYPERLINK("bad")', ' +cmd', '\t@SUM(1)', '-1'])
      expect(csvCell(input)).toBe('"\'' + input.replaceAll('"', '""') + '"');
  });
  it('canonicalizes database jsonb key ordering', () => {
    expect(canonicalJson({ z: { b: 1, a: 2 }, a: 3 })).toBe(
      canonicalJson({ a: 3, z: { a: 2, b: 1 } }),
    );
  });
  const tool = {
    id: 'discovery.mock',
    input: z.object({ ok: z.boolean() }),
    output: z.object({ done: z.boolean() }),
    requiresApproval: false,
    execute: async () => ({ done: true }),
  };
  const context = {
    workspaceId: 'dizzle',
    workflowId: 'lead-discovery-v1',
    agentId: 'dizzle-discovery',
    allowedTools: ['discovery.mock'],
    signal: new AbortController().signal,
  };
  it('requires agent, workspace, and workflow tool grants', async () => {
    await expect(executeTool(tool, { ok: true }, context)).resolves.toEqual({ done: true });
    await expect(
      executeTool(tool, { ok: true }, { ...context, workspaceId: 'cheddr' }),
    ).rejects.toThrow('authorize');
    await expect(
      executeTool(tool, { ok: true }, { ...context, agentId: 'master' }),
    ).rejects.toThrow('authorize');
    await expect(executeTool(tool, { ok: true }, { ...context, allowedTools: [] })).rejects.toThrow(
      'authorize',
    );
    await expect(
      executeTool(tool, { ok: true }, { ...context, workflowId: 'unknown' }),
    ).rejects.toThrow('authorize');
  });
  it('validates outputs, cancellation, and approval requirements', async () => {
    await expect(
      executeTool(
        { ...tool, execute: async () => ({ done: 'bad' }) } as unknown as typeof tool,
        { ok: true },
        context,
      ),
    ).rejects.toThrow();
    await expect(
      executeTool(
        { ...tool, requiresApproval: true },
        { ok: true },
        { ...context, approvalId: 'invented' },
      ),
    ).rejects.toThrow('disabled');
    await expect(
      executeTool(tool, { ok: true }, { ...context, signal: AbortSignal.abort() }),
    ).rejects.toThrow();
  });
  it('keeps both live model transports and outreach disabled', async () => {
    for (const id of ['openai', 'anthropic'] as const)
      await expect(
        new ConfigurableModelAdapter(id, 'configured-model').generate(
          { system: '', input: {}, schema: {}, maxOutputTokens: 10, timeoutMs: 100 },
          new AbortController().signal,
        ),
      ).rejects.toThrow('disabled');
    expect(outreachEligibility().eligible).toBe(false);
  });
  it('stops the research waterfall after missing fields are resolved and skips paid providers', async () => {
    let calls = 0;
    const free: EnrichmentProvider = {
      id: 'public',
      paid: false,
      capabilities: ['email'],
      lookup: async () => {
        calls++;
        return { provider: 'public', resolvedFields: ['email'], evidence: [], costCents: 0 };
      },
    };
    const result = await enrichmentWaterfall(
      [{ ...free, id: 'paid', paid: true }, free, free],
      { workspaceId: 'dizzle', businessName: 'Example', missingFields: ['email'] },
      0,
      new AbortController().signal,
    );
    expect(calls).toBe(1);
    expect(result.remaining).toEqual([]);
    expect(result.spent).toBe(0);
  });
});
