import { randomUUID } from 'node:crypto';
import {
  AppError,
  ReviewProposal,
  ReviewDecision,
  RetryMissing,
  PipelineOptions,
  ProviderPreparation,
  PreparedProvider,
  ResearchSettings,
  ResearchGoals,
  type LeadReview,
  type ResearchConfidence,
  canonicalJson,
} from '@businessos/core';
import { rows, scoped, sql, type Database, type Executor } from '@businessos/db';
import {
  researchUrl,
  PublicRecordRequest,
  publicRecordUrl,
  publicRecordSources,
  fetchPublicRecords,
  type JsonTransport,
} from '@businessos/providers';
import { BusinessService } from '../service';
import { insertPipeline, pipelinePermission } from '../pipeline/store';
import { queueLeadReview, correctLocation } from './recovery-store';
import { resolvedFields } from './research-workflow';
import { researchAudit, digest } from './store';
import { CoverageService } from './coverage-service';
type Location = {
  id: string;
  name: string;
  website: string | null;
  category: string;
  is_example: boolean;
  address: string;
  city: string;
  state: string;
  phone: string | null;
};
function validateEvidenceUrl(value: string, example: boolean) {
  if (example && new URL(value).hostname.endsWith('.example')) return new URL(value).href;
  return researchUrl(value).href;
}
export async function enqueueMissingResearch(
  tx: Executor,
  w: string,
  actor: string,
  location: Location,
  key: string,
  limits = { maxRequests: 200, maxPages: 8 },
) {
  await pipelinePermission(tx, w, actor);
  const [saved] = await rows<{ settings: unknown }>(
      tx,
      sql`SELECT settings FROM research_settings WHERE workspace_id=${w}`,
    ),
    settings = ResearchSettings.parse(saved?.settings ?? {}),
    resolved = await resolvedFields(tx, w, location.id, settings);
  const goals = ResearchGoals.options.filter((f) => !resolved[f]);
  const pending = await rows(
    tx,
    sql`SELECT 1 FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE c.workspace_id=${w} AND c.location_id=${location.id} AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability='unknown' LIMIT 1`,
  );
  if (!goals.length && !pending.length) return null;
  const [existing] = await rows<{ id: string }>(
    tx,
    sql`SELECT id FROM lead_research_jobs WHERE workspace_id=${w} AND idempotency_key=${key}`,
  );
  if (existing) return existing.id;
  return insertPipeline(
    tx,
    w,
    actor,
    {
      name: 'Retry missing fields: ' + location.name,
      kind: 'backfill',
      enrichment: PipelineOptions.parse({
        ...limits,
        maxLeads: 1,
        batchSize: 1,
        includeExamples: location.is_example,
        retryMissing: true,
        requestedFields: goals.length ? goals : ['owner_email'],
      }),
      selection: { scope: 'selected', locationIds: [location.id] },
    },
    key,
  );
}
export class RecoveryService {
  private business: BusinessService;
  constructor(private db: Database) {
    this.business = new BusinessService(db);
  }
  async publicSources(actor: string, w: string) {
    await this.business.authorize(actor, w);
    return publicRecordSources;
  }
  async importPublic(
    actor: string,
    w: string,
    input: unknown,
    http?: JsonTransport,
    fixtures = false,
  ) {
    await this.business.authorize(actor, w, 'sources:manage');
    const v = PublicRecordRequest.parse(input),
      sourceUrl = publicRecordUrl(v).replace(
        'https://data.colorado.gov',
        fixtures ? 'https://colorado-records.example' : 'https://data.colorado.gov',
      );
    const [old] = await scoped(this.db, w, (tx) =>
      rows<{
        id: string;
        record_count: number;
        next_cursor: string | null;
        publisher_updated_at: string | null;
        expired_terms: number;
      }>(
        tx,
        sql`SELECT d.id,d.record_count,(SELECT r.record->'sourceDetails'->>'nextCursor' FROM research_dataset_records r WHERE r.workspace_id=${w} AND r.dataset_id=d.id LIMIT 1) AS next_cursor,(SELECT r.record->'sourceDetails'->>'publisherUpdatedAt' FROM research_dataset_records r WHERE r.workspace_id=${w} AND r.dataset_id=d.id LIMIT 1) AS publisher_updated_at,(SELECT count(*)::int FROM research_dataset_records r WHERE r.workspace_id=${w} AND r.dataset_id=d.id AND r.record->'sourceDetails'->>'termExpiredAtRetrieval'='true') AS expired_terms FROM research_datasets d WHERE d.workspace_id=${w} AND d.source_url=${sourceUrl} AND d.created_at>now()-interval '1 day' ORDER BY d.created_at DESC LIMIT 1`,
      ),
    );
    if (old)
      return {
        id: old.id,
        count: old.record_count,
        cached: true,
        nextCursor: old.next_cursor,
        hasMore: !!old.next_cursor,
        publisherUpdatedAt: old.publisher_updated_at,
        expiredPublishedTerms: old.expired_terms,
        requests: 0,
      };
    const result = await fetchPublicRecords(v, AbortSignal.timeout(45000), http, fixtures);
    if (!result.records.length)
      return { count: 0, nextCursor: null, cached: false, requests: result.requests };
    const imported = await new CoverageService(this.db).import(actor, w, {
      provider: 'licensing',
      sourceName: (fixtures ? 'EXAMPLE ' : '') + 'Colorado tobacco-license public records',
      sourceUrl: result.sourceUrl,
      license: result.license,
      accessReviewed: true,
      format: 'json',
      content: JSON.stringify(result.records),
    });
    return {
      ...imported,
      nextCursor: result.nextCursor,
      hasMore: result.hasMore,
      requests: result.requests,
      publisherUpdatedAt: result.publisherUpdatedAt,
      expiredPublishedTerms: result.expiredPublishedTerms,
      coverage:
        'Bounded published records; license currency, owners and contacts are not inferred.',
    };
  }
  async list(actor: string, w: string, locationId?: string) {
    await this.business.authorize(actor, w);
    return scoped(this.db, w, async (tx) => {
      const reviews = await rows<LeadReview>(
        tx,
        sql`SELECT r.*,l.name,l.is_example FROM lead_review_items r JOIN store_locations l ON l.id=r.location_id AND l.workspace_id=r.workspace_id WHERE r.workspace_id=${w} AND l.merged_into_id IS NULL AND (${!locationId} OR r.location_id=${locationId ?? ''}) ORDER BY (r.state='pending') DESC,r.created_at DESC LIMIT 200`,
      );
      const candidates = await rows(
        tx,
        sql`SELECT c.*,l.name,l.is_example FROM website_candidates c JOIN store_locations l ON l.id=c.location_id AND l.workspace_id=c.workspace_id WHERE c.workspace_id=${w} AND (${!locationId} OR c.location_id=${locationId ?? ''}) ORDER BY c.created_at DESC LIMIT 200`,
      );
      const corrections = await rows(
        tx,
        sql`SELECT c.*,l.name FROM lead_corrections c JOIN store_locations l ON l.id=c.location_id AND l.workspace_id=c.workspace_id WHERE c.workspace_id=${w} AND (${!locationId} OR c.location_id=${locationId ?? ''}) ORDER BY c.updated_at DESC LIMIT 200`,
      );
      const metrics = await rows(
        tx,
        sql`SELECT count(DISTINCT location_id) FILTER(WHERE field='website')::int AS websites_corrected,count(DISTINCT location_id) FILTER(WHERE field='category')::int AS categories_corrected FROM lead_corrections WHERE workspace_id=${w}`,
      );
      const confidences = await rows<ResearchConfidence>(
        tx,
        sql`SELECT l.id AS location_id,greatest(coalesce(max(c.identity_confidence),0),coalesce(max(e.business_confidence),0))::int AS business_identity,coalesce(max(least(c.identity_confidence,c.role_confidence)) FILTER(WHERE c.role='owner'),0)::int AS owner_association,coalesce(max(least(c.identity_confidence,c.role_confidence)) FILTER(WHERE c.role='manager'),0)::int AS manager_association,coalesce(max(least(c.identity_confidence,c.role_confidence)) FILTER(WHERE c.role='buyer'),0)::int AS purchasing_authority,coalesce(max(least(e.person_confidence,e.contact_confidence)) FILTER(WHERE e.association='person'),0)::int AS person_email_association,CASE WHEN bool_or(e.deliverability='deliverable' AND e.association='person') THEN 'deliverable' ELSE 'unknown' END AS email_deliverability FROM store_locations l LEFT JOIN contacts c ON c.workspace_id=l.workspace_id AND c.location_id=l.id AND c.review_status<>'rejected' LEFT JOIN contact_emails e ON e.workspace_id=c.workspace_id AND e.contact_id=c.id AND e.review_status<>'rejected' WHERE l.workspace_id=${w} AND l.merged_into_id IS NULL AND (${!locationId} OR l.id=${locationId ?? ''}) GROUP BY l.id ORDER BY l.id LIMIT 200`,
      );
      return { reviews, candidates, corrections, confidences, metrics: metrics[0], window: 200 };
    });
  }
  async propose(actor: string, w: string, input: unknown) {
    await this.business.authorize(actor, w, 'contacts:review');
    const v = ReviewProposal.parse(input);
    return scoped(this.db, w, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${w + ':pipeline-work'}))`);
      const [l] = await rows<Location>(
        tx,
        sql`SELECT * FROM store_locations WHERE workspace_id=${w} AND id=${v.locationId} AND merged_into_id IS NULL`,
      );
      if (!l) throw new AppError('NOT_FOUND', 'Location not found.', 404);
      if (v.sourceUrl) validateEvidenceUrl(v.sourceUrl, l.is_example);
      if (v.kind === 'website') {
        if (!v.proposal || !v.sourceUrl)
          throw new AppError(
            'EVIDENCE_REQUIRED',
            'A proposed website and source URL are required.',
          );
        const url = validateEvidenceUrl(v.proposal, l.is_example),
          hash = digest({
            website: l.website,
            name: l.name,
            address: l.address,
            phone: l.phone,
            version: 1,
          }),
          id = randomUUID();
        const [candidate] = await rows<{ id: string }>(
          tx,
          sql`INSERT INTO website_candidates(id,workspace_id,location_id,url,origin,source_url,input_hash,access_reviewed,evidence) VALUES(${id},${w},${l.id},${url},'human-proposal',${v.sourceUrl},${hash},${v.accessReviewed},${JSON.stringify({ note: v.note, proposedBy: actor })}::jsonb) ON CONFLICT(workspace_id,location_id,url,input_hash) DO UPDATE SET access_reviewed=website_candidates.access_reviewed OR excluded.access_reviewed RETURNING id`,
        );
        const review = await queueLeadReview(tx, w, l.id, 'website', {
          proposal: url,
          sourceUrl: v.sourceUrl,
          relatedId: candidate.id,
          evidence: { note: v.note, originalWebsite: l.website, accessReviewed: v.accessReviewed },
          key: 'candidate-' + candidate.id,
        });
        await researchAudit(tx, w, actor, 'website.proposed', review.id, v);
        await pipelinePermission(tx, w, actor);
        const validationKey = 'proposal-' + review.id,
          [existing] = await rows<{ id: string }>(
            tx,
            sql`SELECT id FROM lead_research_jobs WHERE workspace_id=${w} AND idempotency_key=${validationKey}`,
          );
        const validationParentId =
          existing?.id ??
          (await insertPipeline(
            tx,
            w,
            actor,
            {
              name: 'Validate proposed website: ' + l.name,
              kind: 'backfill',
              enrichment: PipelineOptions.parse({
                maxRequests: 40,
                maxPages: 4,
                maxLeads: 1,
                batchSize: 1,
                includeExamples: l.is_example,
              }),
              selection: { scope: 'selected', locationIds: [l.id] },
            },
            validationKey,
          ));
        return { id: review.id, validationParentId };
      }
      if (v.kind === 'category' && (!v.proposal || !v.sourceUrl))
        throw new AppError(
          'EVIDENCE_REQUIRED',
          'Category corrections require a proposed category and supporting source.',
        );
      if (v.relatedId && ['contact', 'owner_conflict', 'email', 'evidence'].includes(v.kind)) {
        const valid =
          v.kind === 'email'
            ? await rows(
                tx,
                sql`SELECT e.id FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${w} AND e.id=${v.relatedId} AND c.location_id=${l.id}`,
              )
            : v.kind === 'evidence'
              ? await rows(
                  tx,
                  sql`SELECT id FROM research_evidence WHERE workspace_id=${w} AND location_id=${l.id} AND id=${v.relatedId}`,
                )
              : await rows(
                  tx,
                  sql`SELECT id FROM contacts WHERE workspace_id=${w} AND location_id=${l.id} AND id=${v.relatedId}`,
                );
        if (!valid.length)
          throw new AppError(
            'CONTACT_MISMATCH',
            'Review evidence must belong to this location.',
            403,
          );
      }
      const review = await queueLeadReview(tx, w, l.id, v.kind, {
        proposal: v.proposal,
        sourceUrl: v.sourceUrl,
        relatedId: v.relatedId,
        evidence: { note: v.note, proposedBy: actor },
      });
      await researchAudit(tx, w, actor, 'lead.review.created', review.id, v);
      return { id: review.id };
    });
  }
  async decide(actor: string, w: string, input: unknown) {
    await this.business.authorize(actor, w, 'contacts:review');
    const v = ReviewDecision.parse(input);
    return scoped(this.db, w, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${w + ':pipeline-work'}))`);
      const [item] = await rows<LeadReview>(
        tx,
        sql`SELECT * FROM lead_review_items WHERE workspace_id=${w} AND id=${v.id} FOR UPDATE`,
      );
      if (!item) throw new AppError('NOT_FOUND', 'Review item not found.', 404);
      if (item.revision !== v.revision || item.state !== 'pending')
        throw new AppError('REVIEW_CONFLICT', 'Review changed; reload before deciding.', 409);
      // Lock batches before jobs/location, matching the existing worker fence order.
      const clearWebsite =
        item.kind === 'website' && v.decision === 'reject' && 'currentState' in item.evidence;
      if (['website', 'category'].includes(item.kind) && (v.decision === 'approve' || clearWebsite))
        await tx.execute(
          sql`SELECT b.id FROM enrichment_batches b WHERE b.workspace_id=${w} AND b.id IN(SELECT batch_id FROM enrichment_jobs WHERE workspace_id=${w} AND location_id=${item.location_id} AND state IN('queued','running','paused')) ORDER BY b.id FOR UPDATE OF b`,
        );
      const [l] = await rows<Location>(
        tx,
        sql`SELECT * FROM store_locations WHERE workspace_id=${w} AND id=${item.location_id} AND merged_into_id IS NULL FOR UPDATE`,
      );
      if (!l) throw new AppError('NOT_FOUND', 'Canonical location unavailable.', 404);
      let parentId: string | null = null;
      if (clearWebsite && item.proposal === l.website && item.source_url) {
        await pipelinePermission(tx, w, actor);
        await tx.execute(
          sql`UPDATE enrichment_jobs SET state='failed',lease_token=NULL,lease_until=NULL,error='{"code":"LOCATION_CORRECTED","message":"Saved website rejected by a reviewer."}'::jsonb WHERE workspace_id=${w} AND location_id=${l.id} AND state IN('queued','running','paused')`,
        );
        await correctLocation(tx, w, l, 'website', null, {
          authority: 'human',
          actor,
          reviewId: item.id,
          sourceUrl: item.source_url,
          note: v.note,
        });
        l.website = null;
        parentId = await enqueueMissingResearch(tx, w, actor, l, 'review-' + item.id);
      }
      if (['website', 'category'].includes(item.kind) && v.decision === 'approve') {
        await pipelinePermission(tx, w, actor);
        if (!item.proposal || !item.source_url)
          throw new AppError(
            'EVIDENCE_REQUIRED',
            'Correction requires a proposed value and source evidence.',
          );
        if (item.kind === 'website') {
          validateEvidenceUrl(item.proposal, l.is_example);
          if (!v.accessReviewed)
            throw new AppError(
              'ACCESS_REVIEW_REQUIRED',
              'Review the proposed website association and access terms first. This never overrides robots or access restrictions.',
            );
          if (
            typeof item.evidence.originalWebsite === 'string' &&
            l.website !== item.evidence.originalWebsite &&
            l.website !== item.proposal
          )
            throw new AppError(
              'CORRECTION_CONFLICT',
              'The saved website changed after this proposal.',
              409,
            );
        }
        await tx.execute(
          sql`UPDATE enrichment_jobs SET state='failed',lease_token=NULL,lease_until=NULL,error='{"code":"LOCATION_CORRECTED","message":"A human correction superseded this input; replacement research queued."}'::jsonb WHERE workspace_id=${w} AND location_id=${l.id} AND state IN('queued','running','paused')`,
        );
        await correctLocation(tx, w, l, item.kind as 'website' | 'category', item.proposal, {
          authority: 'human',
          actor,
          reviewId: item.id,
          sourceUrl: item.source_url,
          note: v.note,
        });
        await tx.execute(
          sql`UPDATE lead_review_items SET state='resolved',revision=revision+1,note='Superseded by a reviewed correction.',decided_by=${actor},decided_at=now() WHERE workspace_id=${w} AND location_id=${l.id} AND kind=${item.kind} AND state='pending' AND id<>${item.id} AND (${item.kind === 'category'} OR proposal=${l.website})`,
        );
        if (item.kind === 'website' && item.related_id)
          await tx.execute(
            sql`UPDATE website_candidates SET state='approved',access_reviewed=true WHERE workspace_id=${w} AND location_id=${l.id} AND id=${item.related_id}`,
          );
        if (item.kind === 'website' && l.website && l.website !== item.proposal) {
          const host = new URL(l.website).hostname;
          await tx.execute(
            sql`UPDATE contact_emails SET association='unconfirmed',email_business_confidence=0 WHERE workspace_id=${w} AND review_status='unreviewed' AND contact_id IN(SELECT id FROM contacts WHERE workspace_id=${w} AND location_id=${l.id}) AND (source_url LIKE ${'https://' + host + '/%'} OR source_url LIKE ${'http://' + host + '/%'})`,
          );
          await tx.execute(
            sql`UPDATE contacts SET identity_confidence=least(identity_confidence,55),role_confidence=least(role_confidence,55) WHERE workspace_id=${w} AND location_id=${l.id} AND review_status='unreviewed' AND EXISTS(SELECT 1 FROM jsonb_array_elements(evidence) e WHERE e->>'sourceUrl' LIKE ${'https://' + host + '/%'} OR e->>'sourceUrl' LIKE ${'http://' + host + '/%'})`,
          );
        }
        if (item.kind === 'website') l.website = item.proposal;
        else l.category = item.proposal;
        await tx.execute(
          sql`UPDATE research_attempts SET retry_after=now() WHERE workspace_id=${w} AND location_id=${l.id} AND provider<>'website'`,
        );
        parentId = await enqueueMissingResearch(tx, w, actor, l, 'review-' + item.id);
      } else if (item.kind === 'website' && v.decision === 'reject' && item.related_id) {
        await tx.execute(
          sql`UPDATE website_candidates SET state='rejected' WHERE workspace_id=${w} AND location_id=${l.id} AND id=${item.related_id}`,
        );
      } else if (
        v.decision !== 'resolve' &&
        ['contact', 'owner_conflict'].includes(item.kind) &&
        item.related_id
      ) {
        await tx.execute(
          sql`UPDATE contacts SET review_status=${v.decision === 'reject' ? 'rejected' : 'confirmed'},updated_at=now() WHERE workspace_id=${w} AND location_id=${l.id} AND id=${item.related_id}`,
        );
      } else if (v.decision !== 'resolve' && item.kind === 'email' && item.related_id) {
        await tx.execute(
          sql`UPDATE contact_emails SET review_status=${v.decision === 'reject' ? 'rejected' : 'confirmed'} WHERE workspace_id=${w} AND id=${item.related_id} AND contact_id IN(SELECT id FROM contacts WHERE workspace_id=${w} AND location_id=${l.id})`,
        );
      } else if (v.decision !== 'resolve' && item.kind === 'evidence' && item.related_id) {
        await tx.execute(
          sql`UPDATE research_evidence SET review_status=${v.decision === 'reject' ? 'rejected' : 'confirmed'} WHERE workspace_id=${w} AND location_id=${l.id} AND id=${item.related_id}`,
        );
      }
      if (item.kind === 'duplicate' && v.decision === 'approve')
        throw new AppError(
          'DUPLICATE_REVIEW_REQUIRED',
          'Use the existing duplicate review controls to preserve physical locations and source evidence.',
        );
      if (item.kind === 'duplicate' && v.decision === 'reject' && item.related_id) {
        await pipelinePermission(tx, w, actor, 'duplicates:review');
        const [duplicate] = await rows<{
          location_a: string;
          location_b: string;
          reason: string;
          confidence: number;
        }>(
          tx,
          sql`SELECT * FROM duplicate_candidates WHERE workspace_id=${w} AND id=${item.related_id} AND status='review' AND (location_a=${l.id} OR location_b=${l.id}) FOR UPDATE`,
        );
        if (!duplicate)
          throw new AppError(
            'REVIEW_CONFLICT',
            'Duplicate review changed; reload before deciding.',
            409,
          );
        await tx.execute(
          sql`UPDATE duplicate_candidates SET status='distinct' WHERE workspace_id=${w} AND id=${item.related_id}`,
        );
        await tx.execute(
          sql`INSERT INTO merge_decisions(id,workspace_id,location_id,other_location_id,decision,reason,confidence,actor_id,evidence) VALUES(${randomUUID()},${w},${duplicate.location_a},${duplicate.location_b},'distinct',${v.note},${duplicate.confidence},${actor},${JSON.stringify({ reviewId: item.id })}::jsonb)`,
        );
      }
      await tx.execute(
        sql`UPDATE lead_review_items SET state=${v.decision === 'approve' ? 'approved' : v.decision === 'reject' ? 'rejected' : 'resolved'},revision=revision+1,note=${v.note},decided_by=${actor},decided_at=now() WHERE workspace_id=${w} AND id=${item.id}`,
      );
      await researchAudit(tx, w, actor, 'lead.review.decided', l.id, {
        ...v,
        kind: item.kind,
        parentId,
      });
      return { ok: true, parentId };
    });
  }
  async retry(actor: string, w: string, input: unknown, key: string) {
    await this.business.authorize(actor, w, 'enrichment:manage');
    const v = RetryMissing.parse(input);
    if (!/^[a-zA-Z0-9-]{8,150}$/.test(key))
      throw new AppError('IDEMPOTENCY_REQUIRED', 'Provide an idempotency key.');
    return scoped(this.db, w, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${w + ':pipeline-work'}))`);
      const locations = await rows<Location>(
        tx,
        sql`SELECT * FROM store_locations WHERE workspace_id=${w} AND id IN(SELECT jsonb_array_elements_text(${JSON.stringify(v.locationIds)}::jsonb)) AND merged_into_id IS NULL ORDER BY id`,
      );
      if (locations.length !== new Set(v.locationIds).size)
        throw new AppError(
          'LOCATION_UNAVAILABLE',
          'A selected location is outside this workspace.',
          403,
        );
      if (new Set(locations.map((l) => l.is_example)).size > 1)
        throw new AppError(
          'ORIGIN_MISMATCH',
          'Select real records or EXAMPLE records in separate research jobs.',
        );
      const idempotency = 'missing-' + key,
        [old] = await rows<{ id: string; config: { request: unknown } }>(
          tx,
          sql`SELECT id,config FROM lead_research_jobs WHERE workspace_id=${w} AND idempotency_key=${idempotency}`,
        );
      if (old) {
        if (canonicalJson(old.config.request) !== canonicalJson(v))
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'The retry key was used with different locations or limits.',
            409,
          );
        return { parentIds: [old.id], alreadyComplete: 0 };
      }
      const [stored] = await rows<{ settings: unknown }>(
          tx,
          sql`SELECT settings FROM research_settings WHERE workspace_id=${w}`,
        ),
        settings = ResearchSettings.parse(stored?.settings ?? {}),
        eligible: Location[] = [],
        goals = new Set<(typeof ResearchGoals.options)[number]>();
      for (const l of locations) {
        const resolved = await resolvedFields(tx, w, l.id, settings),
          missing = ResearchGoals.options.filter(
            (f) => !resolved[f] || (f === 'owner' && resolved.conflicting),
          ),
          pending = await rows(
            tx,
            sql`SELECT 1 FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${w} AND c.location_id=${l.id} AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability='unknown' LIMIT 1`,
          );
        if (missing.length || pending.length) {
          eligible.push(l);
          for (const f of missing) goals.add(f);
        }
      }
      if (!eligible.length) return { parentIds: [], alreadyComplete: locations.length };
      const id = await insertPipeline(
        tx,
        w,
        actor,
        {
          name: 'Retry missing fields',
          kind: 'backfill',
          enrichment: PipelineOptions.parse({
            maxRequests: v.maxRequests,
            maxPages: v.maxPages,
            maxLeads: eligible.length,
            batchSize: 10,
            retryMissing: true,
            includeExamples: eligible[0].is_example,
            requestedFields: goals.size ? [...goals] : ['owner_email'],
          }),
          selection: { scope: 'selected', locationIds: eligible.map((l) => l.id) },
          request: v,
        },
        idempotency,
      );
      return { parentIds: [id], alreadyComplete: locations.length - eligible.length };
    });
  }
  async providers(actor: string, w: string, input?: unknown) {
    await this.business.authorize(actor, w, input ? 'sources:manage' : 'read');
    return scoped(this.db, w, async (tx) => {
      if (input) {
        const v = ProviderPreparation.parse(input);
        await tx.execute(
          sql`INSERT INTO provider_preparations(workspace_id,provider,config,updated_by) VALUES(${w},${v.provider},${JSON.stringify(v)}::jsonb,${actor}) ON CONFLICT(workspace_id,provider) DO UPDATE SET config=excluded.config,updated_by=excluded.updated_by,updated_at=now()`,
        );
        await researchAudit(tx, w, actor, 'provider.preparation.saved', v.provider, {
          ...v,
          liveExecution: false,
        });
      }
      const stored = await rows<{ provider: string; config: unknown }>(
        tx,
        sql`SELECT provider,config FROM provider_preparations WHERE workspace_id=${w}`,
      );
      return {
        liveExecution: false,
        providers: PreparedProvider.options.map((provider) => ({
          provider,
          config: ProviderPreparation.parse(
            stored.find((s) => s.provider === provider)?.config ?? { provider },
          ),
          credentialsConfigured: provider === 'search' ? !!process.env.SERPAPI_API_KEY : false,
          costCents: 0,
          costPerNewContactCents: null,
        })),
      };
    });
  }
}
