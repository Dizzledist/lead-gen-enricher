import { randomUUID } from 'node:crypto';
import {
  AppError,
  DatasetRecord,
  ResearchClaim,
  WebsiteResult,
  websiteAssociation,
  matchBusiness,
  type ResearchPage,
} from '@businessos/core';
import { rows, scoped, sql } from '@businessos/db';
import { researchUrl, researchQueries, SearchHit } from '@businessos/providers';
import {
  researchWithHarness,
  WebsiteOutput,
  ClaimOutput,
} from '../../../../packages/agents/src/enrichment';
import { digest, persistClaims, savePage, saveWebsiteAttempt } from './store';
import { queueLeadReview, correctLocation } from './recovery-store';
import type { StageContext } from './research-workflow';
function allowedUrl(value: string, example: boolean) {
  if (example && new URL(value).hostname.endsWith('.example')) return new URL(value).href;
  return researchUrl(value).href;
}
export function supportedWebsiteClaims(ctx: Pick<StageContext, 'location'>, pages: ResearchPage[]) {
  const association = websiteAssociation(
    ctx.location,
    pages
      .filter((p) => p.status === 'success')
      .map((p) => p.identityText ?? '')
      .join('\n'),
  );
  return pages
    .filter((p) => p.status === 'success')
    .flatMap((p) => p.claims)
    .map((c) =>
      ResearchClaim.parse({
        ...c,
        ...(!ctx.location.is_example
          ? {
              association: association.supported
                ? c.association
                : c.association === 'third_party'
                  ? 'third_party'
                  : 'unconfirmed',
              businessConfidence: association.supported
                ? Math.max(c.businessConfidence, 90)
                : Math.min(c.businessConfidence, 55),
              personConfidence:
                association.supported && c.person && c.roleConfidence >= 80
                  ? Math.max(c.personConfidence, 85)
                  : c.personConfidence,
              roleConfidence:
                association.supported && c.person && c.roleConfidence >= 80
                  ? Math.max(c.roleConfidence, 85)
                  : c.roleConfidence,
              emailBusinessConfidence:
                association.supported && c.association === 'business'
                  ? 90
                  : Math.min(c.emailBusinessConfidence, 55),
            }
          : {}),
      }),
    );
}
export async function resolveBusinessWebsite(
  ctx: StageContext,
  current: WebsiteResult,
  currentState: string,
) {
  const { db, workspaceId: w, location, jobId, signal } = ctx;
  const originalWebsite = location.website;
  const hash = digest({
    website: location.website,
    name: location.name,
    address: location.address,
    phone: location.phone,
    version: 1,
  });
  const currentProof = websiteAssociation(
    location,
    current.pages
      .filter((p) => p.status === 'success')
      .map((p) => p.identityText ?? '')
      .join('\n'),
  );
  const candidates = new Map<
    string,
    {
      url: string;
      sourceUrl: string;
      origin: string;
      accessReviewed: boolean;
      requiresReview: boolean;
    }
  >();
  let normalizedCurrent: string | null = null;
  try {
    normalizedCurrent = location.website ? allowedUrl(location.website, location.is_example) : null;
  } catch {
    /* Invalid saved URLs are retained for review. */
  }
  const add = (
    value: string | null | undefined,
    sourceUrl: string,
    origin: string,
    accessReviewed = false,
    requiresReview = false,
  ) => {
    if (!value) return;
    try {
      const url = allowedUrl(value, location.is_example);
      if (/\.(?:js|css|png|jpe?g|gif|svg|ico|woff2?|json)$/i.test(new URL(url).pathname)) return;
      if (url !== normalizedCurrent)
        candidates.set(url, {
          url,
          sourceUrl,
          origin,
          accessReviewed,
          requiresReview: requiresReview || origin === 'search-index',
        });
    } catch {
      /* Unsafe or blocked destinations are never candidates. */
    }
  };
  const data = await scoped(db, w, async (tx) => {
    await ctx.active(tx);
    const [authority] = await rows<{ authority: string }>(
      tx,
      sql`SELECT authority FROM lead_corrections WHERE workspace_id=${w} AND location_id=${location.id} AND field='website'`,
    );
    const previous = await rows<{
      id: string;
      url: string;
      source_url: string;
      origin: string;
      access_reviewed: boolean;
      state: string;
      evidence: { result?: WebsiteResult };
      input_hash: string;
      created_at: string;
    }>(
      tx,
      sql`SELECT * FROM website_candidates WHERE workspace_id=${w} AND location_id=${location.id} ORDER BY created_at DESC LIMIT 20`,
    );
    const observations = await rows<{ value: unknown; source_url: string }>(
      tx,
      sql`SELECT o.normalized AS value,s.source_url FROM source_records s JOIN source_observations o ON o.source_record_id=s.id AND o.workspace_id=s.workspace_id WHERE s.workspace_id=${w} AND s.location_id=${location.id} ORDER BY o.created_at DESC LIMIT 30`,
    );
    const records = await rows<{ record: unknown }>(
      tx,
      sql`SELECT r.record FROM research_dataset_records r JOIN research_datasets d ON d.id=r.dataset_id AND d.workspace_id=r.workspace_id WHERE r.workspace_id=${w} AND r.state=${location.state} AND coalesce(r.record->>'isExample','false')=${location.is_example ? 'true' : 'false'} ORDER BY r.created_at DESC LIMIT 500`,
    );
    return { authority: authority?.authority, previous, observations, records };
  });
  for (const old of data.previous)
    if (old.state !== 'rejected') add(old.url, old.source_url, old.origin, old.access_reviewed);
  for (const o of data.observations) {
    const v = o.value as { website?: string; websites?: string[]; raw?: { websites?: unknown[] } };
    add(v.website, o.source_url, 'discovery-observation');
    for (const url of v.websites ?? []) add(url, o.source_url, 'discovery-observation');
    for (const url of v.raw?.websites ?? [])
      if (typeof url === 'string') add(url, o.source_url, 'original-listing-website');
  }
  if (location.website && current.pages.some((p) => p.failureCategory === 'dns_failure')) {
    try {
      const alias = new URL(location.website);
      alias.hostname = alias.hostname.startsWith('www.')
        ? alias.hostname.slice(4)
        : 'www.' + alias.hostname;
      add(alias.href, location.website, 'same-domain-host-alias');
    } catch {
      /* Invalid originals remain review items. */
    }
  }
  for (const r of data.records) {
    const record = DatasetRecord.parse(r.record);
    if (matchBusiness(location, record).matched)
      add(record.website, record.sourceUrl, 'matched-public-record');
  }
  for (const p of current.pages)
    if (p.proposedUrl) {
      const url = new URL(p.proposedUrl);
      add(
        url.pathname.endsWith('/robots.txt') ? url.origin + '/' : url.href,
        p.url,
        'published-redirect',
        false,
        true,
      );
    }
  const blocked = current.pages.some(
    (p) =>
      /ROBOTS_|TERMS_|ACCESS_RESTRICTED|SOURCE_BLOCKED/.test(p.error ?? '') ||
      ['robots_restriction', 'access_challenge'].includes(p.failureCategory ?? ''),
  );
  // Search uses the same grant and durable metered reservation as contact research.
  let searches = 0;
  if (!blocked && !currentProof.supported && ctx.search && (!location.is_example || ctx.fixtures)) {
    try {
      const grant = await ctx.grant('dizzle-search', 'research.search');
      for (const query of researchQueries({
        ...location,
        workspaceId: w,
        locationId: location.id,
        missingFields: ['website', 'business_email'],
        inputHash: hash,
        budgetCents: 0,
      }).slice(0, ctx.settings.maxSearches)) {
        const qh = digest({ query, provider: 'search-query', version: 2 }),
          [cached] = await scoped(db, w, (tx) =>
            rows<{ result: { hits: SearchHit[] } }>(
              tx,
              sql`SELECT result FROM research_attempts WHERE workspace_id=${w} AND location_id=${location.id} AND provider='search-query' AND input_hash=${qh} AND retry_after>now()`,
            ),
          );
        let hits = cached?.result.hits;
        if (!hits) {
          if (ctx.fixtures && !ctx.search.metered) await ctx.beforeRequest('serpapi.com');
          searches++;
          hits = await researchWithHarness(
            'research.search',
            { locationId: location.id, query },
            SearchHit.array().max(100),
            () => ctx.search!.search(query, signal),
            grant,
            w,
            signal,
          );
          await scoped(db, w, async (tx) => {
            await ctx.active(tx);
            await tx.execute(
              sql`INSERT INTO research_attempts(id,workspace_id,location_id,provider,input_hash,status,result) VALUES(${randomUUID()},${w},${location.id},'search-query',${qh},'success',${JSON.stringify({ query, hits })}::jsonb) ON CONFLICT DO NOTHING`,
            );
          });
        }
        for (const hit of hits.slice(0, ctx.settings.maxResults))
          add(hit.url, hit.url, 'search-index');
      }
    } catch (error) {
      signal.throwIfAborted();
      if (
        error instanceof AppError &&
        ['TOOL_FORBIDDEN', 'LEASE_LOST', 'WORKSPACE_FORBIDDEN'].includes(error.code)
      )
        throw error;
      await scoped(db, w, async (tx) => {
        await ctx.active(tx);
        await queueLeadReview(tx, w, location.id, 'evidence', {
          sourceUrl: 'https://serpapi.com/search-api',
          key: 'website-search-' + hash,
          evidence: {
            provider: 'search',
            reason:
              'Website search did not complete; independent source candidates remain eligible.',
            error: error instanceof Error ? error.message : 'Search provider failed',
          },
        });
      });
    }
  }
  let corrected = 0,
    recovered = 0,
    proposed = 0,
    operations = 0;
  let recoveredResult: WebsiteResult | undefined;
  if (location.website && (!currentProof.supported || currentState !== 'success'))
    await scoped(db, w, async (tx) => {
      await ctx.active(tx);
      await queueLeadReview(tx, w, location.id, 'website', {
        proposal: location.website,
        sourceUrl: location.website,
        evidence: {
          currentState,
          association: currentProof,
          failures: current.pages
            .filter((p) => p.error)
            .map((p) => ({ url: p.url, error: p.error })),
        },
        key: 'current-' + hash,
      });
    });
  for (const candidate of [...candidates.values()].slice(0, 3)) {
    signal.throwIfAborted();
    const rejected = await scoped(db, w, (tx) =>
      rows(
        tx,
        sql`SELECT id FROM website_candidates WHERE workspace_id=${w} AND location_id=${location.id} AND url=${candidate.url} AND state='rejected' LIMIT 1`,
      ),
    );
    if (rejected.length) continue;
    const old = data.previous.find((p) => p.url === candidate.url && p.input_hash === hash),
      protectedSite = data.authority === 'human';
    let result: WebsiteResult | undefined = old?.evidence.result,
      proof = websiteAssociation(location, ''),
      state = 'proposed',
      error: string | null = null;
    if (blocked) {
      state = 'blocked';
      error = 'Published source restriction remains in force; no alternate fetch was attempted.';
    } else if (!currentProof.supported && !protectedSite) {
      try {
        if (!result || Date.now() - new Date(old!.created_at).getTime() > 7 * 86400000) {
          const grant = await ctx.grant('dizzle-website', 'research.website');
          result = await researchWithHarness(
            'research.website',
            { locationId: location.id, website: candidate.url },
            WebsiteOutput,
            () =>
              ctx.website({
                website: candidate.url,
                maxPages: Math.min(3, ctx.settings.maxResults),
                signal,
                beforeRequest: ctx.beforeRequest,
                allowRendering: ctx.settings.allowRendering,
                maxRetries: ctx.settings.maxRetries,
                onPage: async (page) =>
                  scoped(db, w, async (tx) => {
                    await ctx.active(tx);
                    await savePage(tx, w, jobId, location.id, page);
                  }),
              }),
            grant,
            w,
            signal,
          );
          operations += result.requests;
        }
        proof = websiteAssociation(
          location,
          result.pages
            .filter((p) => p.status === 'success')
            .map((p) => p.identityText ?? '')
            .join('\n'),
        );
        state = proof.supported
          ? candidate.requiresReview
            ? 'proposed'
            : 'supported'
          : result.pages.some((p) => p.status === 'success')
            ? 'proposed'
            : 'failed';
      } catch (e) {
        if (e instanceof AppError) throw e;
        signal.throwIfAborted();
        error = e instanceof Error ? e.message : 'Website check failed';
        state = 'failed';
      }
    }
    const candidateClaims =
      proof.supported && result
        ? await researchWithHarness(
            'research.evaluate',
            { locationId: location.id },
            ClaimOutput,
            async () => supportedWebsiteClaims(ctx, result!.pages),
            await ctx.grant('dizzle-evidence', 'research.evaluate'),
            w,
            signal,
          )
        : [];
    await scoped(db, w, async (tx) => {
      await ctx.active(tx);
      const [saved] = await rows<{ id: string; state: string }>(
        tx,
        sql`INSERT INTO website_candidates(id,workspace_id,location_id,url,origin,source_url,input_hash,state,confidence,signals,evidence,access_reviewed) VALUES(${randomUUID()},${w},${location.id},${candidate.url},${candidate.origin},${candidate.sourceUrl},${hash},${state},${proof.confidence},${JSON.stringify(proof.signals)}::jsonb,${JSON.stringify({ proof, error, result: result ?? null, checkedAt: new Date().toISOString() })}::jsonb,${candidate.accessReviewed}) ON CONFLICT(workspace_id,location_id,url,input_hash) DO UPDATE SET state=CASE WHEN website_candidates.state IN('approved','rejected') THEN website_candidates.state ELSE excluded.state END,confidence=excluded.confidence,signals=excluded.signals,evidence=excluded.evidence,updated_at=now() RETURNING id,state`,
      );
      const review = await queueLeadReview(tx, w, location.id, 'website', {
        proposal: candidate.url,
        sourceUrl: candidate.sourceUrl,
        relatedId: saved.id,
        evidence: {
          ...proof,
          origin: candidate.origin,
          error,
          requiresAccessReview: candidate.requiresReview || blocked,
          requiresOfficialWebsiteReview: candidate.origin === 'search-index',
          originalWebsite: location.website,
        },
        key: 'candidate-' + saved.id,
      });
      proposed++;
      if (
        proof.supported &&
        result &&
        !protectedSite &&
        !blocked &&
        candidate.origin !== 'search-index' &&
        saved.state !== 'rejected'
      ) {
        const changed = await correctLocation(tx, w, location, 'website', candidate.url, {
          authority: 'supported',
          reviewId: review.id,
          sourceUrl: candidate.sourceUrl,
          note: proof.reason,
        });
        if (changed) {
          await tx.execute(
            sql`UPDATE website_candidates SET state='approved' WHERE workspace_id=${w} AND id=${saved.id}`,
          );
          await tx.execute(
            sql`UPDATE lead_review_items SET state='approved',revision=revision+1,note=${proof.reason},decided_at=now() WHERE workspace_id=${w} AND id=${review.id} AND state='pending'`,
          );
          location.website = candidate.url;
          corrected++;
          recovered++;
          recoveredResult = result;
          await tx.execute(
            sql`UPDATE lead_review_items SET state='resolved',revision=revision+1,note='Superseded by a separately supported website correction.',decided_at=now() WHERE workspace_id=${w} AND location_id=${location.id} AND kind='website' AND proposal=${originalWebsite} AND state='pending' AND id<>${review.id}`,
          );
          const cacheHash = digest({
            website: candidate.url,
            name: location.name,
            city: location.city,
            state: location.state,
            version: 4,
          });
          await tx.execute(
            sql`INSERT INTO research_attempts(id,workspace_id,location_id,provider,input_hash,status,result,retry_after) VALUES(${randomUUID()},${w},${location.id},'website',${cacheHash},${result.limited ? 'limited' : 'success'},${JSON.stringify(result)}::jsonb,now()+interval '7 days') ON CONFLICT(workspace_id,location_id,provider,input_hash) DO UPDATE SET status=excluded.status,result=excluded.result,retry_after=excluded.retry_after`,
          );
          await persistClaims(tx, w, location, candidateClaims, ctx.phoneChecks);
          await saveWebsiteAttempt(tx, w, jobId, location.id, candidate.url, result);
        }
      }
    });
    if (corrected) break;
  }
  await scoped(db, w, async (tx) => {
    await ctx.active(tx);
    await tx.execute(
      sql`INSERT INTO research_provider_runs(id,workspace_id,job_id,location_id,provider,input_hash,state,requests,result,finished_at) VALUES(${randomUUID()},${w},${jobId},${location.id},'website-resolution',${hash},${corrected ? 'success' : currentProof.supported ? 'success' : proposed ? 'review' : 'unresolved'},${operations + searches},${JSON.stringify({ checkedSavedWebsite: !!location.website, savedAssociation: currentProof, candidates: proposed, websitesCorrected: corrected, usableRecovered: recovered, search: ctx.search?.metered ? 'Guarded provider queries or cached results; actual dispatch is recorded in metered history.' : 'Existing permitted evidence or EXAMPLE fixture search.' })}::jsonb,now()) ON CONFLICT(workspace_id,job_id,provider,input_hash) DO UPDATE SET result=excluded.result,state=excluded.state,finished_at=now()`,
    );
  });
  return { corrected, recovered, proposed, result: recoveredResult };
}
