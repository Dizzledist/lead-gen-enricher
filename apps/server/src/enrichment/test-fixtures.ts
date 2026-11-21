import { extractResearch } from '@businessos/providers';
import type { EnrichmentRuntime } from './engine';
export function fixtureEnrichmentRuntime(): EnrichmentRuntime {
  return {
    fixtures: true,
    website: async (options) => {
      options.signal.throwIfAborted();
      const page = extractResearch(
        '<html><title>EXAMPLE business contact</title><body><a href="mailto:store@fixture.example">Contact our EXAMPLE store</a><p>Alex Example - Owner</p><script type="application/ld+json">{"@type":"Person","name":"Alex Example","jobTitle":"Owner","email":"alex@fixture.example"}</script></body></html>',
        options.website,
      );
      await options.onPage?.(page);
      return { pages: [page], requests: 0, limited: false, remaining: [] };
    },
    verify: async () => ({
      syntax: 'valid',
      domain: 'not_checked',
      deliverability: 'unknown',
      checkedAt: new Date().toISOString(),
      reason: 'EXAMPLE fixture; no DNS or deliverability check.',
    }),
  };
}
