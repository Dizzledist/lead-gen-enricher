import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  AppError,
  EnrichmentRequest,
  canonicalJson,
  contactClassification,
  PAID_RESEARCH,
  type EnrichmentLead,
  type EnrichmentSnapshot,
  type EnrichmentBatch,
  type EnrichmentConfig,
} from '@businessos/core';
import { researchProviders } from '@businessos/providers';
import { rows, scoped, sql, type Database, type Executor } from '@businessos/db';
import { BusinessService } from '../service';
import { researchAudit } from './store';
import { storedResearchSettings } from './coverage-service';
import { availableMetered } from './metered-service';
export class EnrichmentService {
  private business: BusinessService;
  constructor(private db: Database) {
    this.business = new BusinessService(db);
  }
  async create(userId: string, workspaceId: string, input: unknown, key: string) {
    await this.business.authorize(userId, workspaceId, 'enrichment:manage');
    const config = EnrichmentRequest.parse(input);
    const saved = await storedResearchSettings(this.db, workspaceId);
    config.researchSettings = saved.settings;
    if (config.fullResearch)
      config.providers = saved.settings.enabled.filter(
        (id) => !config.sourceSelection || config.sourceSelection.includes(id),
      );
    const metered = await scoped(this.db, workspaceId, (tx) => availableMetered(tx, workspaceId));
    if (
      !config.fullResearch &&
      config.providers.some(
        (id) => PAID_RESEARCH.has(id) && !metered.some((m) => m.provider === id),
      )
    )
      throw new AppError(
        'PAID_EXECUTION_DISABLED',
        'Live paid research is disabled in this phase.',
        422,
      );
    config.providers = config.providers.filter(
      (id) =>
        saved.settings.enabled.includes(id) &&
        (!PAID_RESEARCH.has(id) || metered.some((m) => m.provider === id)),
    );
    config.maxRequests = Math.min(config.maxRequests, saved.settings.maxRequestsPerJob);
    if (!key || key.length > 150)
      throw new AppError('IDEMPOTENCY_REQUIRED', 'Provide an idempotency key.');
    return scoped(this.db, workspaceId, (tx) =>
      createEnrichmentBatch(tx, userId, workspaceId, config, key),
    );
  }

  async command(userId: string, workspaceId: string, id: string, action: string) {
    await this.business.authorize(userId, workspaceId, 'enrichment:manage');
    return scoped(this.db, workspaceId, async (tx) => {
      const owned = await rows(
        tx,
        sql`SELECT 1 FROM lead_research_targets WHERE workspace_id=${workspaceId} AND batch_id=${id} LIMIT 1`,
      );
      if (owned.length)
        throw new AppError(
          'PARENT_MANAGED',
          'Manage this batch from its unified research workflow.',
          409,
        );
      return commandEnrichmentBatch(tx, userId, workspaceId, id, action);
    });
  }

  async snapshot(
    userId: string,
    workspaceId: string,
    input: unknown = {},
  ): Promise<EnrichmentSnapshot> {
    await this.business.authorize(userId, workspaceId);
    const config = z
      .object({
        page: z.coerce.number().int().min(1).max(100000).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
        state: z.string().default(''),
        city: z.string().default(''),
        category: z.string().default(''),
        filter: z.string().default(''),
        source: z.string().default(''),
        confidence: z.string().default(''),
        searchId: z.string().default(''),
      })
      .parse(input);
    return scoped(this.db, workspaceId, async (tx) => {
      const summary = await this.summary(tx, workspaceId);
      const all = await rows<EnrichmentLead & { full_count: number }>(
        tx,
        sql`WITH records AS (SELECT l.id,l.name,l.city,l.state,l.address,l.category,l.website,l.phone,CASE WHEN EXISTS(SELECT 1 FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=l.id AND e.email=l.email AND e.review_status='rejected') THEN NULL ELSE l.email END AS email,l.is_example,coalesce(p.status,'pending') AS status,p.last_researched,coalesce(p.fields,'{}'::jsonb) AS fields,coalesce(p.classification,'Unverified business email') AS classification,coalesce(p.cost_cents,0) AS cost_cents,(SELECT coalesce(sum(m.estimate_cents),0)::int FROM metered_requests m WHERE m.workspace_id=${workspaceId} AND m.location_id=l.id) AS metered_reserved_cents,(SELECT CASE WHEN count(*)=0 THEN 'No metered requests' WHEN count(*) FILTER(WHERE actual_cents IS NULL)>0 THEN 'Actual billing unconfirmed' ELSE 'Provider receipts recorded' END FROM metered_requests m WHERE m.workspace_id=${workspaceId} AND m.location_id=l.id) AS metered_billing_status,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'email',e.email,'kind',e.kind,'association',e.association,'verification_status',e.verification_status,'verified_at',e.verified_at,'source_url',e.source_url,'person_name',c.name,'role',c.role,'business_confidence',e.business_confidence,'person_confidence',e.person_confidence,'role_confidence',c.role_confidence,'email_business_confidence',e.email_business_confidence,'contact_confidence',e.contact_confidence,'deliverability',e.deliverability,'review_status',e.review_status)) FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=l.id AND e.review_status<>'rejected' AND c.review_status<>'rejected'),'[]'::jsonb) AS emails,
    coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'role',c.role,'identity_confidence',c.identity_confidence,'evidence',c.evidence,'review_status',c.review_status)) FROM contacts c WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND c.name IS NOT NULL AND c.review_status<>'rejected'),'[]'::jsonb) AS people,
    coalesce((SELECT jsonb_agg(jsonb_build_object('number',ph.number,'classification',ph.classification,'verification_status',ph.verification_status)) FROM contact_phones ph JOIN contacts c ON c.id=ph.contact_id AND c.workspace_id=ph.workspace_id WHERE ph.workspace_id=${workspaceId} AND c.location_id=l.id AND c.review_status<>'rejected'),'[]'::jsonb) AS phones,
    coalesce((SELECT jsonb_agg(DISTINCT a.provider) FROM research_attempts a WHERE a.workspace_id=${workspaceId} AND a.location_id=l.id),'[]'::jsonb) AS sources
    FROM store_locations l LEFT JOIN research_profiles p ON p.workspace_id=l.workspace_id AND p.location_id=l.id WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL AND (${!config.state} OR l.state=${config.state}) AND (${!config.city} OR l.city ILIKE ${'%' + config.city + '%'}) AND (${!config.category} OR l.category=${config.category}) AND (${!config.searchId} OR EXISTS(SELECT 1 FROM discovery_job_leads dl WHERE dl.workspace_id=${workspaceId} AND dl.location_id=l.id AND dl.job_id=${config.searchId})) ORDER BY l.created_at DESC), filtered AS (SELECT * FROM records r WHERE
    (${!config.source} OR r.sources ? ${config.source})
    AND (${!config.confidence} OR CASE WHEN ${config.confidence}='high' THEN EXISTS(SELECT 1 FROM jsonb_array_elements(r.emails) e WHERE (e->>'business_confidence')::int>=80) ELSE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r.emails) e WHERE (e->>'business_confidence')::int>=80) END)
    AND (${!config.filter} OR CASE ${config.filter}
     WHEN 'website' THEN r.website IS NOT NULL
     WHEN 'store-email' THEN r.email IS NOT NULL OR EXISTS(SELECT 1 FROM jsonb_array_elements(r.emails) e WHERE e->>'kind'='store')
     WHEN 'owner-email' THEN EXISTS(SELECT 1 FROM jsonb_array_elements(r.emails) e WHERE e->>'kind'='person' AND e->>'role' IN ('owner','buyer'))
     WHEN 'verified-email' THEN EXISTS(SELECT 1 FROM jsonb_array_elements(r.emails) e WHERE e->>'deliverability'='deliverable')
     WHEN 'missing-owner' THEN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r.people) e WHERE e->>'role'='owner')
     WHEN 'missing-buyer' THEN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(r.people) e WHERE e->>'role'='buyer')
     WHEN 'missing-email' THEN r.email IS NULL AND jsonb_array_length(r.emails)=0
     WHEN 'exhausted' THEN r.status='research_exhausted' WHEN 'unresolved' THEN r.status NOT IN ('completed','research_complete') WHEN 'needs-verification' THEN EXISTS(SELECT 1 FROM jsonb_array_elements(r.emails) e WHERE e->>'deliverability'='unknown') ELSE false END))
    SELECT *,count(*) OVER()::int AS full_count FROM filtered LIMIT ${config.pageSize} OFFSET ${(config.page - 1) * config.pageSize}`,
      );
      const jobs = await rows<EnrichmentBatch>(
        tx,
        sql`SELECT b.id,b.state,b.mode,b.total,b.requests,b.cost_cents,b.error,b.created_at,(SELECT t.parent_id FROM lead_research_targets t WHERE t.workspace_id=${workspaceId} AND t.batch_id=b.id ORDER BY t.created_at DESC LIMIT 1) AS parent_id,(SELECT count(*)::int FROM enrichment_jobs j WHERE j.workspace_id=${workspaceId} AND j.batch_id=b.id AND j.state NOT IN ('queued','running','paused')) AS done FROM enrichment_batches b WHERE b.workspace_id=${workspaceId} ORDER BY b.created_at DESC LIMIT 100`,
      );
      return {
        leads: all.map((l) => ({
          ...l,
          classification: contactClassification(l.people, l.emails, l.status),
        })),
        total: all[0]?.full_count ?? 0,
        page: config.page,
        pageSize: config.pageSize,
        jobs,
        summary,
        providers: researchProviders,
      };
    });
  }
  private async summary(tx: Executor, workspaceId: string) {
    const [r] = await rows<Record<string, number>>(
      tx,
      sql`SELECT count(*)::int AS businesses,count(*) FILTER(WHERE l.is_example)::int AS example_businesses,count(*) FILTER(WHERE (l.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM contact_emails x JOIN contacts c ON c.id=x.contact_id AND c.workspace_id=x.workspace_id WHERE x.workspace_id=${workspaceId} AND c.location_id=l.id AND x.email=l.email AND x.review_status='rejected')) OR EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND e.review_status<>'rejected' AND c.review_status<>'rejected'))::int AS with_email,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND c.role='owner' AND c.name IS NOT NULL AND c.review_status<>'rejected'))::int AS owners,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND c.role='buyer' AND c.name IS NOT NULL AND c.review_status<>'rejected'))::int AS buyers,count(*) FILTER(WHERE p.status='research_exhausted')::int AS exhausted,coalesce(sum(p.cost_cents),0)::int AS cost_cents FROM store_locations l LEFT JOIN research_profiles p ON p.workspace_id=l.workspace_id AND p.location_id=l.id WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL`,
    );
    const [verified] = await rows<{ person: number; owner: number }>(
      tx,
      sql`SELECT count(DISTINCT c.location_id)::int AS person,count(DISTINCT c.location_id) FILTER(WHERE c.role='owner')::int AS owner FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND c.name IS NOT NULL AND c.identity_confidence>=85 AND e.person_confidence>=85 AND e.contact_confidence>=85 AND e.association='person' AND e.deliverability='deliverable'`,
    );
    return {
      ...r,
      missing_email: r.businesses - r.with_email,
      verified_owner_emails: verified?.owner ?? 0,
      verified_person_emails: verified?.person ?? 0,
    };
  }
  async detail(userId: string, workspaceId: string, locationId: string) {
    await this.business.authorize(userId, workspaceId);
    return scoped(this.db, workspaceId, async (tx) => {
      const [location] = await rows(
        tx,
        sql`SELECT * FROM store_locations WHERE workspace_id=${workspaceId} AND id=${locationId} AND merged_into_id IS NULL`,
      );
      if (!location) throw new AppError('NOT_FOUND', 'Lead not found.', 404);
      const evidence = await rows(
        tx,
        sql`SELECT * FROM research_evidence WHERE workspace_id=${workspaceId} AND location_id=${locationId} ORDER BY created_at DESC LIMIT 500`,
      );
      const attempts = await rows(
        tx,
        sql`SELECT id,provider,status,error,cost_cents,useful_count,attempted_at,retry_after FROM research_attempts WHERE workspace_id=${workspaceId} AND location_id=${locationId} ORDER BY attempted_at DESC LIMIT 100`,
      );
      const pages = await rows(
        tx,
        sql`SELECT page FROM research_pages WHERE workspace_id=${workspaceId} AND location_id=${locationId} ORDER BY created_at DESC LIMIT 100`,
      );
      const people = await rows(
        tx,
        sql`SELECT * FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${locationId}`,
      );
      const emails = await rows(
        tx,
        sql`SELECT e.* FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id WHERE e.workspace_id=${workspaceId} AND c.location_id=${locationId}`,
      );
      const sources = await rows(
        tx,
        sql`SELECT source_id,source_url,license,observed_at FROM source_records WHERE workspace_id=${workspaceId} AND location_id=${locationId}`,
      );
      const reviews = await rows(
        tx,
        sql`SELECT * FROM audit_events WHERE workspace_id=${workspaceId} AND entity_id=${locationId} AND action='contact.reviewed' ORDER BY created_at DESC LIMIT 50`,
      );
      return { location, evidence, attempts, pages, people, emails, sources, reviews };
    });
  }
  async review(userId: string, workspaceId: string, input: unknown) {
    await this.business.authorize(userId, workspaceId, 'contacts:review');
    const v = z
      .object({
        locationId: z.string(),
        entity: z.enum(['email', 'person', 'evidence']),
        id: z.string(),
        decision: z.enum(['confirmed', 'rejected', 'unreviewed']),
        name: z.string().min(2).max(150).optional(),
        email: z.email().max(254).optional(),
        role: z
          .enum(['owner', 'buyer', 'manager', 'officer', 'registered_agent', 'unknown'])
          .optional(),
        personId: z.string().nullable().optional(),
        association: z.enum(['business', 'person', 'unconfirmed', 'third_party']).optional(),
        note: z.string().min(3).max(1000),
      })
      .parse(input);
    return scoped(this.db, workspaceId, async (tx) => {
      let changed: unknown[] = [];
      if (v.entity === 'person')
        changed = await rows(
          tx,
          sql`UPDATE contacts SET review_status=${v.decision},name=coalesce(${v.name ?? null},name),role=coalesce(${v.role ?? null},role),updated_at=now() WHERE workspace_id=${workspaceId} AND id=${v.id} AND location_id=${v.locationId} RETURNING id`,
        );
      if (v.entity === 'evidence') {
        changed = await rows(
          tx,
          sql`UPDATE research_evidence SET review_status=${v.decision} WHERE workspace_id=${workspaceId} AND id=${v.id} AND location_id=${v.locationId} RETURNING id`,
        );
        if (v.decision === 'rejected') {
          const [evidence] = await rows<{ claim: { kind: string; value: string } }>(
            tx,
            sql`SELECT claim FROM research_evidence WHERE workspace_id=${workspaceId} AND location_id=${v.locationId} AND id=${v.id}`,
          );
          if (evidence?.claim.kind === 'email')
            await tx.execute(
              sql`UPDATE contact_emails SET review_status='rejected' WHERE workspace_id=${workspaceId} AND email=${evidence.claim.value} AND contact_id IN (SELECT id FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${v.locationId})`,
            );
          if (evidence?.claim.kind === 'person')
            await tx.execute(
              sql`UPDATE contacts SET review_status='rejected' WHERE workspace_id=${workspaceId} AND location_id=${v.locationId} AND name=${evidence.claim.value}`,
            );
        }
      }
      if (v.entity === 'email') {
        let personId = v.personId;
        if (personId) {
          const check = await rows(
            tx,
            sql`SELECT id FROM contacts WHERE workspace_id=${workspaceId} AND id=${personId} AND location_id=${v.locationId}`,
          );
          if (!check.length)
            throw new AppError(
              'CONTACT_MISMATCH',
              'Person must belong to this business location.',
              422,
            );
        }
        if (personId === null) {
          const [generic] = await rows<{ id: string }>(
            tx,
            sql`SELECT id FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${v.locationId} AND identity_key='business-inbox'`,
          );
          personId = generic?.id;
          if (!personId)
            throw new AppError(
              'CONTACT_MISMATCH',
              'Research the business inbox before removing a person association.',
              422,
            );
        }
        changed = await rows(
          tx,
          sql`UPDATE contact_emails SET review_status=${v.decision},email=coalesce(${v.email?.toLowerCase() ?? null},email),verification_status=CASE WHEN ${!!v.email} THEN 'unverified' ELSE verification_status END,verified_at=CASE WHEN ${!!v.email} THEN NULL ELSE verified_at END,deliverability=CASE WHEN ${!!v.email} THEN 'unknown' ELSE deliverability END,last_check=CASE WHEN ${!!v.email} THEN NULL ELSE last_check END,contact_id=coalesce(${personId ?? null},contact_id),association=coalesce(${v.association ?? null},association),kind=CASE WHEN ${v.association === 'person'} THEN 'person' WHEN ${v.association === 'business'} THEN 'store' ELSE kind END WHERE workspace_id=${workspaceId} AND id=${v.id} AND contact_id IN (SELECT id FROM contacts WHERE workspace_id=${workspaceId} AND location_id=${v.locationId}) RETURNING id`,
        );
      }
      if (!changed.length)
        throw new AppError('NOT_FOUND', 'Contact evidence not found in this location.', 404);
      await researchAudit(tx, workspaceId, userId, 'contact.reviewed', v.locationId, v);
      await tx.execute(
        sql`UPDATE lead_review_items SET state=${v.decision === 'rejected' ? 'rejected' : v.decision === 'confirmed' ? 'approved' : 'pending'},revision=revision+1,note=${v.note},decided_by=${userId},decided_at=now() WHERE workspace_id=${workspaceId} AND location_id=${v.locationId} AND related_id=${v.id} AND kind IN('contact','owner_conflict','email','evidence') AND state='pending'`,
      );
      return { ok: true };
    });
  }
}

export async function createEnrichmentBatch(
  tx: Executor,
  userId: string,
  workspaceId: string,
  input: EnrichmentConfig,
  key: string,
) {
  const config = EnrichmentRequest.parse(input);
  const metered = await availableMetered(tx, workspaceId);
  if (
    config.providers.some((id) => PAID_RESEARCH.has(id) && !metered.some((p) => p.provider === id))
  )
    throw new AppError('PAID_EXECUTION_DISABLED', 'Paid execution remains disabled.', 403);
  const [workspace] = await rows<{ enabled_modules: string[] }>(
    tx,
    sql`SELECT enabled_modules FROM workspaces WHERE id=${workspaceId}`,
  );
  if (!workspace?.enabled_modules.includes('lead-engine'))
    throw new AppError(
      'MODULE_DISABLED',
      'Contact research is not enabled for this workspace.',
      422,
    );
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId + ':enrichment-create'}))`,
  );
  const [existing] = await rows<{ id: string; config: unknown }>(
    tx,
    sql`SELECT id,config FROM enrichment_batches WHERE workspace_id=${workspaceId} AND idempotency_key=${key}`,
  );
  if (existing) {
    if (canonicalJson(existing.config) !== canonicalJson(config))
      throw new AppError(
        'IDEMPOTENCY_CONFLICT',
        'Key was used for a different enrichment request.',
        409,
      );
    return { id: existing.id, state: 'queued' };
  }
  const locations = await rows<{ id: string; is_example: boolean }>(
    tx,
    sql`SELECT l.id,l.is_example FROM store_locations l LEFT JOIN research_profiles p ON p.location_id=l.id AND p.workspace_id=l.workspace_id WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL AND (${!config.locationIds} OR l.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(config.locationIds ?? [])}::jsonb))) AND (${!config.searchId} OR EXISTS(SELECT 1 FROM discovery_job_leads dl WHERE dl.workspace_id=${workspaceId} AND dl.location_id=l.id AND dl.job_id=${config.searchId ?? ''})) AND (${config.mode !== 'missing'} OR NOT EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND e.review_status<>'rejected')) AND (${config.mode !== 'retry'} OR p.status IN ('failed','partially_completed') OR EXISTS(SELECT 1 FROM enrichment_jobs j WHERE j.workspace_id=${workspaceId} AND j.location_id=l.id AND j.state='failed')) AND (${config.mode !== 'owners' || !!config.locationIds} OR NOT EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND c.role='owner' AND c.name IS NOT NULL AND c.review_status<>'rejected')) AND (${config.mode !== 'buyers' || !!config.locationIds} OR NOT EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${workspaceId} AND c.location_id=l.id AND c.role='buyer' AND c.name IS NOT NULL AND c.review_status<>'rejected')) AND (${config.mode !== 'unresolved'} OR p.status IS NULL OR p.status NOT IN ('completed','research_complete')) ORDER BY l.created_at DESC LIMIT ${config.maxLeads}`,
  );
  if (!locations.length)
    throw new AppError('NO_LEADS', 'No eligible leads match the selection.', 422);
  if (config.mode === 'retry')
    for (const location of locations)
      await tx.execute(
        sql`UPDATE research_attempts SET retry_after=now() WHERE workspace_id=${workspaceId} AND location_id=${location.id} AND (status='limited' OR (status='failed' AND (provider<>'website' OR EXISTS(SELECT 1 FROM jsonb_array_elements(result->'pages') p WHERE p->>'retryEligible'='true'))))`,
      );
  if (
    config.locationIds &&
    config.mode !== 'missing' &&
    config.mode !== 'retry' &&
    new Set(config.locationIds).size !== locations.length
  )
    throw new AppError(
      'LOCATION_UNAVAILABLE',
      'Some selected locations are outside this workspace, merged, or exceed the job limit.',
      422,
    );
  const batchId = randomUUID(),
    executionId = randomUUID();
  await tx.execute(
    sql`INSERT INTO workflows(id,workspace_id,name,definition) VALUES(${workspaceId + '-enrichment-v1'},${workspaceId},'Contact enrichment v1','{"key":"contact-enrichment-v1"}'::jsonb) ON CONFLICT DO NOTHING`,
  );
  await tx.execute(
    sql`INSERT INTO workflow_executions(id,workspace_id,workflow_id,state,input) VALUES(${executionId},${workspaceId},${workspaceId + '-enrichment-v1'},'queued',${JSON.stringify(config)}::jsonb)`,
  );
  await tx.execute(
    sql`INSERT INTO enrichment_batches(id,workspace_id,execution_id,mode,config,idempotency_key,total) VALUES(${batchId},${workspaceId},${executionId},${config.mode},${JSON.stringify(config)}::jsonb,${key},${locations.length})`,
  );
  for (const loc of locations)
    await tx.execute(
      sql`INSERT INTO enrichment_jobs(id,workspace_id,location_id,batch_id,missing_fields) VALUES(${randomUUID()},${workspaceId},${loc.id},${batchId},'["business_email","owner","buyer","owner_email"]'::jsonb)`,
    );
  const [assigned] = await rows<{ id: string }>(
    tx,
    sql`SELECT id FROM agents WHERE workspace_id=${workspaceId} AND enabled=true AND definition_id='dizzle-enrichment' ORDER BY id LIMIT 1`,
  );
  if (!assigned)
    throw new AppError('AGENT_UNAVAILABLE', 'No enabled enrichment agent is configured.', 422);
  await tx.execute(
    sql`INSERT INTO tasks(id,workspace_id,execution_id,assigned_agent_id,title,input) VALUES(${randomUUID()},${workspaceId},${executionId},${assigned.id},${'Contact research: ' + locations.length + ' locations'},${JSON.stringify({ batchId })}::jsonb)`,
  );
  await tx.execute(
    sql`INSERT INTO enrichment_outbox(id,workspace_id,batch_id) VALUES(${randomUUID()},${workspaceId},${batchId})`,
  );
  await researchAudit(tx, workspaceId, userId, 'enrichment.created', batchId, {
    config,
    total: locations.length,
  });
  return { id: batchId, state: 'queued' };
}

export async function commandEnrichmentBatch(
  tx: Executor,
  userId: string,
  workspaceId: string,
  id: string,
  action: string,
) {
  const [batch] = await rows<{ state: string; execution_id: string }>(
    tx,
    sql`SELECT state,execution_id FROM enrichment_batches WHERE workspace_id=${workspaceId} AND id=${id} FOR UPDATE`,
  );
  if (!batch) throw new AppError('NOT_FOUND', 'Research job not found.', 404);
  const allowed: Record<string, string[]> = {
    pause: ['queued', 'running'],
    resume: ['paused'],
    cancel: ['queued', 'running', 'paused'],
    retry: ['failed', 'partially_completed'],
  };
  if (!allowed[action]?.includes(batch.state))
    throw new AppError('INVALID_TRANSITION', 'This job action is unavailable.', 409);
  const target = action === 'pause' ? 'paused' : action === 'cancel' ? 'cancelled' : 'queued';
  await tx.execute(
    sql`UPDATE enrichment_batches SET state=${target},error=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND id=${id}`,
  );
  if (action === 'retry') {
    await tx.execute(
      sql`UPDATE enrichment_jobs SET state='queued',lease_token=NULL,lease_until=NULL,error=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND batch_id=${id} AND state IN ('failed','partially_completed')`,
    );
    await tx.execute(
      sql`UPDATE research_attempts SET retry_after=now() WHERE workspace_id=${workspaceId} AND location_id IN (SELECT location_id FROM enrichment_jobs WHERE workspace_id=${workspaceId} AND batch_id=${id} AND state='queued') AND (status='limited' OR (status='failed' AND (provider<>'website' OR EXISTS(SELECT 1 FROM jsonb_array_elements(result->'pages') p WHERE p->>'retryEligible'='true'))))`,
    );
  } else
    await tx.execute(
      sql`UPDATE enrichment_jobs SET state=${target},lease_token=NULL,lease_until=NULL,updated_at=now() WHERE workspace_id=${workspaceId} AND batch_id=${id} AND state IN ('queued','running','paused')`,
    );
  await tx.execute(
    sql`UPDATE workflow_executions SET state=${target},updated_at=now() WHERE workspace_id=${workspaceId} AND id=${batch.execution_id}`,
  );
  await tx.execute(
    sql`UPDATE tasks SET state=${target},updated_at=now() WHERE workspace_id=${workspaceId} AND execution_id=${batch.execution_id}`,
  );
  if (target === 'queued')
    await tx.execute(
      sql`INSERT INTO enrichment_outbox(id,workspace_id,batch_id) VALUES(${randomUUID()},${workspaceId},${id})`,
    );
  await researchAudit(tx, workspaceId, userId, 'enrichment.' + action, id, {});
  return { ok: true };
}
