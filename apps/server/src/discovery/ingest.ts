import { createHash, randomUUID } from 'node:crypto';
import { sql, rows, type Executor } from '@businessos/db';
import { normalize, canonicalDomain, canonicalJson, type Candidate } from '@businessos/core';
import { matchSourceRecord, normalizeAddress, type SourceRecord } from '@businessos/providers';
type Location = Record<string, unknown> & {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  phone: string | null;
  website: string | null;
  latitude: number;
  longitude: number;
  is_example: boolean;
};
export async function ingestPage(
  tx: Executor,
  workspaceId: string,
  jobId: string,
  records: SourceRecord[],
) {
  const stats = { inserted: 0, matched: 0, reviewCount: 0 };
  // Tenant-scoped advisory lock prevents races between sources/jobs importing the same entity.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId + '|lead-ingestion'}))`);
  for (const record of records) {
    const exact = await rows<{ id: string; location_id: string }>(
      tx,
      sql`SELECT id,location_id FROM source_records WHERE workspace_id=${workspaceId} AND source_id=${record.sourceId} AND external_id=${record.externalId} LIMIT 1`,
    );
    let locationId = exact[0]?.location_id,
      decision = 'source_id',
      reason = 'Previously imported exact source identity',
      confidence = 100;
    let review: Location | undefined;
    if (!locationId) {
      // Candidate blocking is intentionally conservative; far-away branches are never collapsed.
      const candidates = await rows<Location>(
        tx,
        sql`SELECT * FROM store_locations WHERE workspace_id=${workspaceId} AND merged_into_id IS NULL AND is_example=${record.isExample} AND ((latitude BETWEEN ${record.latitude - 0.002} AND ${record.latitude + 0.002} AND longitude BETWEEN ${record.longitude - 0.002} AND ${record.longitude + 0.002}) OR (normalized_name=${normalize(record.name)} AND address=${record.address} AND city=${record.city} AND state=${record.state})) LIMIT 200`,
      );
      for (const candidate of candidates) {
        const match = matchSourceRecord(record, {
          ...candidate,
          isExample: candidate.is_example,
        } as unknown as Candidate);
        if (match.decision === 'merge') {
          locationId = candidate.id;
          decision = 'auto_merge';
          reason = match.reason;
          confidence = match.confidence;
          break;
        }
        if (match.decision === 'review') {
          review = candidate;
          reason = match.reason;
          confidence = match.confidence;
        }
      }
    }
    if (locationId) stats.matched++;
    else {
      const companyId = randomUUID();
      locationId = randomUUID();
      const key =
        record.address && record.city && record.state
          ? [normalizeAddress(record.address), normalize(record.city), record.state].join('|')
          : `geo|${record.latitude.toFixed(5)}|${record.longitude.toFixed(5)}`;
      await tx.execute(
        sql`INSERT INTO companies(id,workspace_id,name,normalized_name,domain,is_example) VALUES(${companyId},${workspaceId},${record.name},${normalize(record.name)},${canonicalDomain(record.website)},${record.isExample})`,
      );
      await tx.execute(
        sql`INSERT INTO store_locations(id,workspace_id,company_id,name,address,city,state,zip,latitude,longitude,location_key,normalized_name,category,website,phone,email,is_example,data_origin,source_url,sources_checked,socials,operating_status,research_status) VALUES(${locationId},${workspaceId},${companyId},${record.name},${record.address},${record.city},${record.state},${record.zip},${record.latitude},${record.longitude},${key},${normalize(record.name)},${record.category},${record.website},${record.phone},${record.email},${record.isExample},${record.origin},${record.sourceUrl},${JSON.stringify([record.sourceId])}::jsonb,${JSON.stringify(record.socials)}::jsonb,${record.operatingStatus},${record.isExample ? 'simulated' : 'discovered'})`,
      );
      stats.inserted++;
      decision = review ? 'review' : 'new_location';
      if (review) {
        stats.reviewCount++;
        await tx.execute(
          sql`INSERT INTO duplicate_candidates(id,workspace_id,location_a,location_b,reason,confidence) VALUES(${randomUUID()},${workspaceId},${review.id},${locationId},${reason},${confidence}) ON CONFLICT DO NOTHING`,
        );
      }
    }
    const sourceRecordId = exact[0]?.id ?? randomUUID();
    await tx.execute(
      sql`INSERT INTO source_records(id,workspace_id,source_id,external_id,location_id,source_url,license,raw,observed_at) VALUES(${sourceRecordId},${workspaceId},${record.sourceId},${record.externalId},${locationId},${record.sourceUrl},${record.license},${JSON.stringify(record.raw)}::jsonb,${record.retrievedAt}) ON CONFLICT DO NOTHING`,
    );
    await tx.execute(
      sql`UPDATE source_records SET last_seen_at=now(),source_url=${record.sourceUrl} WHERE id=${sourceRecordId} AND workspace_id=${workspaceId}`,
    );
    const { retrievedAt: _observedAt, ...stableObservation } = record;
    await tx.execute(
      sql`INSERT INTO source_observations(id,workspace_id,source_record_id,observation_hash,raw,normalized,evidence,observed_at) VALUES(${randomUUID()},${workspaceId},${sourceRecordId},${createHash('sha256').update(canonicalJson(stableObservation)).digest('hex')},${JSON.stringify(record.raw)}::jsonb,${JSON.stringify(record)}::jsonb,${JSON.stringify(record.evidence)}::jsonb,${record.retrievedAt}) ON CONFLICT DO NOTHING`,
    );
    await tx.execute(
      sql`UPDATE store_locations SET sources_checked=(SELECT jsonb_agg(DISTINCT value) FROM jsonb_array_elements(sources_checked||${JSON.stringify([record.sourceId])}::jsonb)),address=coalesce(nullif(address,''),${record.address}),city=coalesce(nullif(city,''),${record.city}),state=coalesce(nullif(state,''),${record.state}),zip=coalesce(nullif(zip,''),${record.zip}),website=CASE WHEN EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=store_locations.id AND lc.field='website') THEN website ELSE coalesce(website,${record.website}) END,phone=coalesce(phone,${record.phone}),email=coalesce(email,${record.email}),updated_at=now() WHERE id=${locationId} AND workspace_id=${workspaceId}`,
    );
    await tx.execute(
      sql`INSERT INTO discovery_job_leads(workspace_id,job_id,location_id) VALUES(${workspaceId},${jobId},${locationId}) ON CONFLICT DO NOTHING`,
    );
    await tx.execute(
      sql`INSERT INTO merge_decisions(id,workspace_id,job_id,location_id,other_location_id,source_record_id,decision,reason,confidence,actor_id,evidence) VALUES(${randomUUID()},${workspaceId},${jobId},${locationId},${review?.id ?? null},${sourceRecordId},${decision},${reason},${confidence},'discovery-engine',${JSON.stringify({ source: record.sourceId, externalId: record.externalId })}::jsonb)`,
    );
  }
  return stats;
}
