import { randomUUID, createHash } from 'node:crypto';
import { canonicalJson, ResearchClaim, type ResearchPage } from '@businessos/core';
import { sql, rows, type Executor } from '@businessos/db';
import { verifyPhone } from '@businessos/providers';
import { classifyResearchFailure, type WebsiteResult } from '@businessos/core';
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
  phoneChecks = true,
) {
  let useful = 0;
  for (const raw of claims) {
    const claim = ResearchClaim.parse(raw),
      hash = digest({ ...claim, retrievedAt: undefined });
    await rows(
      tx,
      sql`INSERT INTO research_evidence(id,workspace_id,location_id,claim_hash,claim) VALUES(${randomUUID()},${workspaceId},${location.id},${hash},${JSON.stringify(claim)}::jsonb) ON CONFLICT DO NOTHING RETURNING id`,
    );
    const rejected = await rows(
      tx,
      sql`SELECT 1 FROM research_evidence WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND claim_hash=${hash} AND review_status='rejected'`,
    );
    if (rejected.length) continue;
    if (claim.association === 'third_party') continue;
    if (claim.businessConfidence < 65 || (claim.person && claim.personConfidence < 75)) continue;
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
    const [evidence] = await rows<{ id: string }>(
      tx,
      sql`SELECT id FROM research_evidence WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND claim_hash=${hash}`,
    );
    if (
      ['email', 'person'].includes(claim.kind) &&
      claim.association !== 'unconfirmed' &&
      claim.businessConfidence >= 65
    ) {
      const key =
        claim.kind === 'person'
          ? location.id + '|' + claim.value.toLowerCase().trim()
          : claim.value.toLowerCase().trim();
      const contribution = await rows(
        tx,
        sql`INSERT INTO research_contact_contributions(id,workspace_id,location_id,kind,normalized_value,dedupe_key,first_provider,evidence_id) VALUES(${randomUUID()},${workspaceId},${location.id},${claim.kind},${claim.value.toLowerCase().trim()},${key},${claim.provider ?? (claim.method === 'existing-source' ? 'existing' : 'website')},${evidence.id}) ON CONFLICT(workspace_id,kind,dedupe_key) DO NOTHING RETURNING id`,
      );
      useful += contribution.length;
    }
    if (claim.person)
      await tx.execute(
        sql`UPDATE contacts SET role_confidence=greatest(role_confidence,${claim.roleConfidence}) WHERE workspace_id=${workspaceId} AND id=${contact.id} AND review_status='unreviewed'`,
      );
    if (claim.kind === 'email')
      await tx.execute(
        sql`INSERT INTO contact_emails(id,workspace_id,contact_id,email,kind,source_url,original_text,association,business_confidence,person_confidence,contact_confidence,email_business_confidence) VALUES(${randomUUID()},${workspaceId},${contact.id},${claim.value},${claim.person ? 'person' : 'store'},${claim.sourceUrl},${claim.original},${claim.association},${claim.businessConfidence},${claim.personConfidence},${claim.contactConfidence},${claim.emailBusinessConfidence}) ON CONFLICT(workspace_id,contact_id,email) DO UPDATE SET association=CASE WHEN contact_emails.review_status='unreviewed' AND contact_emails.source_url=excluded.source_url AND excluded.association='unconfirmed' THEN excluded.association ELSE contact_emails.association END,email_business_confidence=CASE WHEN contact_emails.review_status='unreviewed' AND contact_emails.source_url=excluded.source_url AND excluded.association='unconfirmed' THEN excluded.email_business_confidence ELSE contact_emails.email_business_confidence END`,
      );
    if (claim.kind === 'phone') {
      const check = verifyPhone(claim.value);
      await tx.execute(
        sql`INSERT INTO contact_phones(id,workspace_id,contact_id,number,classification,verification_status,source_url) VALUES(${randomUUID()},${workspaceId},${contact.id},${check.normalized ?? claim.value},'unknown',${!phoneChecks ? 'unchecked' : check.valid ? 'numbering_plan_valid' : 'invalid'},${claim.sourceUrl}) ON CONFLICT(workspace_id,contact_id,number) DO NOTHING`,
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
  const [location] = await rows<{ website: string | null }>(
    tx,
    sql`SELECT website FROM store_locations WHERE workspace_id=${workspaceId} AND id=${locationId}`,
  );
  if (location?.website) {
    const pages = await rows<{ page: ResearchPage }>(
      tx,
      sql`SELECT page FROM research_pages WHERE workspace_id=${workspaceId} AND job_id=${jobId} AND location_id=${locationId}`,
    );
    await saveWebsiteAttempt(tx, workspaceId, jobId, locationId, location.website, {
      pages: pages.map((p) => p.page),
      requests: 0,
      limited: false,
      remaining: [],
    });
  }
}
export async function saveWebsiteAttempt(
  tx: Executor,
  workspaceId: string,
  jobId: string,
  locationId: string,
  originalUrl: string,
  result: WebsiteResult,
) {
  const pages = result.pages.filter((p) => {
    try {
      return (
        new URL(p.url).hostname.replace(/^www\./, '') ===
        new URL(originalUrl).hostname.replace(/^www\./, '')
      );
    } catch {
      return false;
    }
  });
  const success = pages.filter((p) => p.status === 'success'),
    failed = pages.filter((p) => p.error),
    last = failed.at(-1) ?? success.at(-1) ?? pages.at(-1);
  const diagnosis = last?.error
    ? classifyResearchFailure({ message: last.error, status: last.httpStatus ?? undefined })
    : null;
  const contacts = new Set(
    success.flatMap((p) =>
      p.claims
        .filter(
          (c) => ['email', 'phone', 'person'].includes(c.kind) && c.association !== 'third_party',
        )
        .map((c) => c.kind + ':' + c.value.toLowerCase()),
    ),
  );
  const category =
    last?.failureCategory && last.failureCategory !== 'none'
      ? last.failureCategory
      : (diagnosis?.category ??
        (success.length && !contacts.size ? 'no_useful_contact_content' : 'none'));
  await tx.execute(
    sql`INSERT INTO research_site_attempts(id,workspace_id,job_id,location_id,original_url,final_url,http_status,failure_category,retry_eligible,pages_processed,contacts_discovered,details) VALUES(${randomUUID()},${workspaceId},${jobId},${locationId},${originalUrl},${last?.finalUrl ?? success.at(-1)?.url ?? null},${last?.httpStatus ?? null},${category},${failed.length > 0 && failed.every((p) => p.retryEligible ?? false)},${success.length},${contacts.size},${JSON.stringify({ requests: result.requests, limited: result.limited, remaining: result.remaining, errors: failed.map((p) => ({ url: p.url, error: p.error, category: p.failureCategory, httpStatus: p.httpStatus, retryEligible: p.retryEligible })), rendered: pages.some((p) => p.rendered) })}::jsonb) ON CONFLICT(workspace_id,job_id) DO UPDATE SET final_url=excluded.final_url,http_status=excluded.http_status,failure_category=excluded.failure_category,retry_eligible=excluded.retry_eligible,pages_processed=excluded.pages_processed,contacts_discovered=excluded.contacts_discovered,details=excluded.details,observed_at=now()`,
  );
}
