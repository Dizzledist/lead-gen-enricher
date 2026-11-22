import { randomUUID } from 'node:crypto';
import { rows, sql, type Executor } from '@businessos/db';
import { type LeadReview } from '@businessos/core';
import { digest, researchAudit } from './store';
export async function queueLeadReview(
  tx: Executor,
  w: string,
  locationId: string,
  kind: LeadReview['kind'],
  input: {
    proposal?: string | null;
    sourceUrl?: string | null;
    relatedId?: string | null;
    evidence?: Record<string, unknown>;
    key?: string;
  },
) {
  if (kind === 'website' || input.relatedId) {
    const [existing] = await rows<LeadReview>(
      tx,
      sql`SELECT * FROM lead_review_items WHERE workspace_id=${w} AND location_id=${locationId} AND kind=${kind} AND proposal IS NOT DISTINCT FROM ${input.proposal ?? null} AND (${!input.relatedId} OR related_id=${input.relatedId ?? null}) ORDER BY created_at DESC LIMIT 1`,
    );
    if (existing) {
      await tx.execute(
        sql`UPDATE lead_review_items SET evidence=evidence||${JSON.stringify(input.evidence ?? {})}::jsonb WHERE workspace_id=${w} AND id=${existing.id}`,
      );
      return existing;
    }
  }
  const id = randomUUID(),
    key = input.key ?? digest({ kind, proposal: input.proposal, relatedId: input.relatedId });
  const [review] = await rows<LeadReview>(
    tx,
    sql`INSERT INTO lead_review_items(id,workspace_id,location_id,kind,proposal,source_url,related_id,evidence,dedupe_key) VALUES(${id},${w},${locationId},${kind},${input.proposal ?? null},${input.sourceUrl ?? null},${input.relatedId ?? null},${JSON.stringify(input.evidence ?? {})}::jsonb,${key}) ON CONFLICT(workspace_id,location_id,kind,dedupe_key) DO UPDATE SET evidence=lead_review_items.evidence||excluded.evidence RETURNING *`,
  );
  return review;
}
export async function correctLocation(
  tx: Executor,
  w: string,
  location: { id: string; website: string | null; category?: string },
  field: 'website' | 'category',
  value: string | null,
  input: {
    authority: 'human' | 'supported';
    actor?: string;
    reviewId?: string;
    sourceUrl: string;
    note: string;
  },
) {
  await tx.execute(
    sql`SELECT id FROM store_locations WHERE workspace_id=${w} AND id=${location.id} FOR UPDATE`,
  );
  const [old] = await rows<{ authority: string }>(
    tx,
    sql`SELECT authority FROM lead_corrections WHERE workspace_id=${w} AND location_id=${location.id} AND field=${field} FOR UPDATE`,
  );
  if (old?.authority === 'human' && input.authority !== 'human') return false;
  const before = field === 'website' ? location.website : (location.category ?? null);
  const changed =
    field === 'website'
      ? await rows(
          tx,
          sql`UPDATE store_locations SET website=${value},updated_at=now() WHERE workspace_id=${w} AND id=${location.id} AND website IS NOT DISTINCT FROM ${before} RETURNING id`,
        )
      : await rows(
          tx,
          sql`UPDATE store_locations SET category=${value},updated_at=now() WHERE workspace_id=${w} AND id=${location.id} AND category IS NOT DISTINCT FROM ${before} RETURNING id`,
        );
  if (!changed.length) return false;
  await tx.execute(
    sql`INSERT INTO lead_corrections(workspace_id,location_id,field,original_value,value,authority,review_id,source_url,note,approved_by) VALUES(${w},${location.id},${field},${before},${value},${input.authority},${input.reviewId ?? null},${input.sourceUrl},${input.note},${input.actor ?? null}) ON CONFLICT(workspace_id,location_id,field) DO UPDATE SET value=excluded.value,revision=lead_corrections.revision+1,authority=excluded.authority,review_id=excluded.review_id,source_url=excluded.source_url,note=excluded.note,approved_by=excluded.approved_by,updated_at=now()`,
  );
  await researchAudit(tx, w, input.actor ?? 'website-resolution', 'lead.corrected', location.id, {
    field,
    before,
    value,
    ...input,
  });
  return true;
}
