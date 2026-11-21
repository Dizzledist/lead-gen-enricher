import { randomUUID, createHash } from 'node:crypto';
import { canonicalJson, ResearchClaim, type ResearchPage } from '@businessos/core';
import { sql, rows, type Executor } from '@businessos/db';
import { verifyPhone } from '@businessos/providers';
export const digest = (value: unknown) =>
  createHash('sha256').update(canonicalJson(value)).digest('hex');
export async function researchAudit(
  tx: Executor,
  workspaceId: string,
  actor: string,
  action: string,
  id: string,
  details: unknown,
) {
  await tx.execute(
    sql`INSERT INTO audit_events(id,workspace_id,actor_id,action,entity_id,details) VALUES(${randomUUID()},${workspaceId},${actor},${action},${id},${JSON.stringify(details)}::jsonb)`,
  );
}
export async function persistClaims(
  tx: Executor,
  workspaceId: string,
  location: { id: string; company_id: string },
  claims: ResearchClaim[],
) {
  let useful = 0;
  for (const raw of claims) {
    const claim = ResearchClaim.parse(raw),
      hash = digest({ ...claim, retrievedAt: undefined });
    const added = await rows(
      tx,
      sql`INSERT INTO research_evidence(id,workspace_id,location_id,claim_hash,claim) VALUES(${randomUUID()},${workspaceId},${location.id},${hash},${JSON.stringify(claim)}::jsonb) ON CONFLICT DO NOTHING RETURNING id`,
    );
    useful += added.length;
    const rejected = await rows(
      tx,
      sql`SELECT 1 FROM research_evidence WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND claim_hash=${hash} AND review_status='rejected'`,
    );
    if (rejected.length) continue;
    if (claim.association === 'third_party') continue;
    if (!['email', 'phone', 'person'].includes(claim.kind)) continue;
    const identity = claim.person
      ? claim.person.toLowerCase().trim() + '|' + claim.role
      : 'business-inbox';
    let [contact] = await rows<{ id: string; review_status: string }>(
      tx,
      sql`SELECT id,review_status FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND identity_key=${identity}`,
    );
    if (!contact) {
      const id = randomUUID();
      [contact] = await rows<{ id: string; review_status: string }>(
        tx,
        sql`INSERT INTO contacts(id,workspace_id,company_id,location_id,name,role,identity_confidence,evidence,identity_key) VALUES(${id},${workspaceId},${location.company_id},${location.id},${claim.person},${claim.person ? claim.role : 'store'},${claim.personConfidence},${JSON.stringify([claim])}::jsonb,${identity}) ON CONFLICT(workspace_id,location_id,identity_key) WHERE identity_key IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id,review_status`,
      );
    }
    if (contact.review_status === 'rejected') continue;
    if (claim.kind === 'email')
      await tx.execute(
        sql`INSERT INTO contact_emails(id,workspace_id,contact_id,email,kind,source_url,original_text,association,business_confidence,person_confidence,contact_confidence) VALUES(${randomUUID()},${workspaceId},${contact.id},${claim.value},${claim.person ? 'person' : 'store'},${claim.sourceUrl},${claim.original},${claim.association},${claim.businessConfidence},${claim.personConfidence},${claim.contactConfidence}) ON CONFLICT(workspace_id,contact_id,email) DO NOTHING`,
      );
    if (claim.kind === 'phone') {
      const check = verifyPhone(claim.value);
      await tx.execute(
        sql`INSERT INTO contact_phones(id,workspace_id,contact_id,number,classification,verification_status,source_url) VALUES(${randomUUID()},${workspaceId},${contact.id},${check.normalized ?? claim.value},'unknown',${check.valid ? 'numbering_plan_valid' : 'invalid'},${claim.sourceUrl}) ON CONFLICT(workspace_id,contact_id,number) DO NOTHING`,
      );
    }
  }
  return useful;
}
export async function savePage(
  tx: Executor,
  workspaceId: string,
  jobId: string,
  locationId: string,
  page: ResearchPage,
) {
  await tx.execute(
    sql`INSERT INTO research_pages(id,workspace_id,job_id,location_id,url,page) VALUES(${randomUUID()},${workspaceId},${jobId},${locationId},${page.url},${JSON.stringify(page)}::jsonb) ON CONFLICT(workspace_id,job_id,url) DO UPDATE SET page=excluded.page`,
  );
}
