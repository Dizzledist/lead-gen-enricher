import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { eq, and, desc } from 'drizzle-orm';
import {
  AppError,
  SearchSchema,
  assertTransition,
  locationKey,
  normalize,
  canonicalDomain,
  canonicalJson,
  scoreLead,
  WORKFLOW_STEPS,
  type Candidate,
  type SearchConfig,
  type DiscoveryJob,
  type Lead,
  type AuditEvent,
  type Workspace,
  type JobState,
} from '@businessos/core';
import { discoverWithHarness, type AgentDefinition } from '@businessos/agents';
import { getDiscoveryAdapter } from '@businessos/providers';
import { sql, rows, scoped, schema, type Database, type Executor } from '@businessos/db';
import { runRealDiscovery, discoveryRuntime, type DiscoveryRuntime } from './discovery/engine';
import { assertSourcesEnabled, sourceSettings } from './discovery/sources';
import { pipelineForDiscovery } from './pipeline/store';

type JobRow = Record<string, unknown> & {
  id: string;
  workspace_id: string;
  state: JobState;
  config: SearchConfig;
  checkpoint: number;
  attempts: number;
  execution_id: string;
  lease_token: string;
};
function camel<T>(row: Record<string, unknown>): T {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [
      k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()),
      v instanceof Date ? v.toISOString() : v,
    ]),
  ) as T;
}
async function audit(
  tx: Executor,
  workspaceId: string,
  actorId: string,
  action: string,
  entityId: string,
  details: Record<string, unknown> = {},
) {
  await tx.execute(
    sql`INSERT INTO audit_events(id,workspace_id,actor_id,action,entity_id,details) VALUES(${randomUUID()},${workspaceId},${actorId},${action},${entityId},${JSON.stringify(details)}::jsonb)`,
  );
}
export class BusinessService {
  constructor(
    public db: Database,
    private runtime?: DiscoveryRuntime,
  ) {}
  async authorize(userId: string, workspaceId: string, permission = 'read') {
    const member = await rows<{ permissions: string[] }>(
      this.db.orm,
      sql`SELECT r.permissions FROM memberships m JOIN roles r ON r.id=m.role_id WHERE m.user_id=${userId} AND m.workspace_id=${workspaceId}`,
    );
    if (!member.length || !member[0].permissions.includes(permission))
      throw new AppError(
        'WORKSPACE_FORBIDDEN',
        'You do not have permission for this workspace.',
        403,
      );
  }
  async workspaces(userId: string): Promise<Workspace[]> {
    const result = await this.db.orm
      .select({
        id: schema.workspaces.id,
        name: schema.workspaces.name,
        slug: schema.workspaces.slug,
        industry: schema.workspaces.industry,
        enabledModules: schema.workspaces.enabledModules,
      })
      .from(schema.workspaces)
      .innerJoin(
        schema.memberships,
        and(
          eq(schema.memberships.workspaceId, schema.workspaces.id),
          eq(schema.memberships.userId, userId),
        ),
      )
      .orderBy(schema.workspaces.createdAt, schema.workspaces.name);
    return result;
  }
  async sources(userId: string, workspaceId: string) {
    await this.authorize(userId, workspaceId);
    return sourceSettings(this.db, workspaceId);
  }
  async configureSource(userId: string, workspaceId: string, input: unknown) {
    await this.authorize(userId, workspaceId, 'sources:manage');
    const config = z
      .object({
        sourceId: z.enum(['mock', 'osm', 'overture', 'smokeshops']),
        enabled: z.boolean(),
        maxRequests: z.number().int().min(1).max(1000).optional(),
      })
      .parse(input);
    if (config.sourceId === 'smokeshops' && config.enabled)
      throw new AppError(
        'SOURCE_ACCESS_UNVERIFIED',
        'SmokeShops.com collection remains disabled until access rules and reuse permission are verified.',
        422,
      );
    return scoped(this.db, workspaceId, async (tx) => {
      await tx.execute(
        sql`INSERT INTO workspace_sources(workspace_id,source_id,enabled,max_requests) VALUES(${workspaceId},${config.sourceId},${config.enabled},${config.maxRequests ?? 20}) ON CONFLICT(workspace_id,source_id) DO UPDATE SET enabled=excluded.enabled,max_requests=CASE WHEN ${config.maxRequests !== undefined} THEN excluded.max_requests ELSE workspace_sources.max_requests END,updated_at=now()`,
      );
      await audit(tx, workspaceId, userId, 'source.configured', config.sourceId, config);
      return { ok: true };
    });
  }
  async duplicates(userId: string, workspaceId: string) {
    await this.authorize(userId, workspaceId);
    return scoped(this.db, workspaceId, (tx) =>
      rows<Record<string, unknown>>(
        tx,
        sql`SELECT d.*,a.name AS name_a,a.address AS address_a,b.name AS name_b,b.address AS address_b FROM duplicate_candidates d JOIN store_locations a ON a.id=d.location_a AND a.workspace_id=d.workspace_id JOIN store_locations b ON b.id=d.location_b AND b.workspace_id=d.workspace_id WHERE d.workspace_id=${workspaceId} AND d.status='review' ORDER BY d.created_at DESC LIMIT 100`,
      ),
    );
  }
  async reviewDuplicate(userId: string, workspaceId: string, input: unknown) {
    await this.authorize(userId, workspaceId, 'duplicates:review');
    const config = z
      .object({ id: z.string(), decision: z.enum(['merge', 'distinct']) })
      .parse(input);
    return scoped(this.db, workspaceId, async (tx) => {
      const [candidate] = await rows<{
        location_a: string;
        location_b: string;
        reason: string;
        confidence: number;
      }>(
        tx,
        sql`SELECT * FROM duplicate_candidates WHERE id=${config.id} AND workspace_id=${workspaceId} AND status='review' FOR UPDATE`,
      );
      if (!candidate) throw new AppError('NOT_FOUND', 'Review candidate not found.', 404);
      if (config.decision === 'merge') {
        const locations = await rows<{ id: string; is_example: boolean }>(
          tx,
          sql`SELECT id,is_example FROM store_locations WHERE workspace_id=${workspaceId} AND id IN (${candidate.location_a},${candidate.location_b}) AND merged_into_id IS NULL FOR UPDATE`,
        );
        if (locations.length !== 2 || locations[0].is_example !== locations[1].is_example)
          throw new AppError(
            'MERGE_FORBIDDEN',
            'Real and mock data, or already merged locations, cannot be combined.',
            409,
          );
        const contactWork = await rows(
          tx,
          sql`SELECT 1 FROM contacts WHERE workspace_id=${workspaceId} AND location_id IN (${candidate.location_a},${candidate.location_b}) UNION ALL SELECT 1 FROM enrichment_jobs WHERE workspace_id=${workspaceId} AND location_id IN (${candidate.location_a},${candidate.location_b}) LIMIT 1`,
        );
        if (contactWork.length)
          throw new AppError(
            'CONTACT_RECONCILIATION_REQUIRED',
            'These locations have contact research. Preserve them until a reviewer can reconcile their contact evidence.',
            409,
          );
        const conflicts = await rows(
          tx,
          sql`SELECT 1 FROM source_records a JOIN source_records b ON a.source_id=b.source_id AND a.external_id=b.external_id AND a.workspace_id=b.workspace_id WHERE a.workspace_id=${workspaceId} AND a.location_id=${candidate.location_a} AND b.location_id=${candidate.location_b} LIMIT 1`,
        );
        if (conflicts.length)
          throw new AppError(
            'MERGE_REVIEW_REQUIRED',
            'Overlapping source observations require a separate evidence-preserving reconciliation.',
            409,
          );
        await tx.execute(
          sql`UPDATE source_records SET location_id=${candidate.location_a} WHERE workspace_id=${workspaceId} AND location_id=${candidate.location_b}`,
        );
        await tx.execute(
          sql`INSERT INTO discovery_job_leads(workspace_id,job_id,location_id) SELECT workspace_id,job_id,${candidate.location_a} FROM discovery_job_leads WHERE workspace_id=${workspaceId} AND location_id=${candidate.location_b} ON CONFLICT DO NOTHING`,
        );
        await tx.execute(
          sql`DELETE FROM discovery_job_leads WHERE workspace_id=${workspaceId} AND location_id=${candidate.location_b}`,
        );
        await tx.execute(
          sql`UPDATE store_locations SET merged_into_id=${candidate.location_a},updated_at=now() WHERE workspace_id=${workspaceId} AND id=${candidate.location_b}`,
        );
        await tx.execute(
          sql`UPDATE store_locations SET sources_checked=(SELECT jsonb_agg(DISTINCT source_id) FROM source_records WHERE workspace_id=${workspaceId} AND location_id=${candidate.location_a}),updated_at=now() WHERE workspace_id=${workspaceId} AND id=${candidate.location_a}`,
        );
      }
      await tx.execute(
        sql`UPDATE duplicate_candidates SET status=${config.decision} WHERE workspace_id=${workspaceId} AND id=${config.id}`,
      );
      await tx.execute(
        sql`INSERT INTO merge_decisions(id,workspace_id,location_id,other_location_id,decision,reason,confidence,actor_id) VALUES(${randomUUID()},${workspaceId},${candidate.location_a},${candidate.location_b},${config.decision},${candidate.reason},${candidate.confidence},${userId})`,
      );
      await audit(tx, workspaceId, userId, 'duplicate.reviewed', config.id, config);
      await tx.execute(
        sql`UPDATE lead_review_items SET state='resolved',revision=revision+1,note=${'Duplicate decision: ' + config.decision},decided_by=${userId},decided_at=now() WHERE workspace_id=${workspaceId} AND kind='duplicate' AND related_id=${config.id} AND state='pending'`,
      );
      return { ok: true };
    });
  }
  async snapshot(userId: string, workspaceId: string) {
    await this.authorize(userId, workspaceId);
    const workspaces = await this.workspaces(userId);
    return scoped(this.db, workspaceId, async (tx) => {
      const jobs = (
        await rows<Record<string, unknown>>(
          tx,
          sql`SELECT * FROM discovery_jobs WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 200`,
        )
      ).map((row) => camel<DiscoveryJob>(row));
      const stats = await rows<Record<string, unknown>>(
        tx,
        sql`SELECT * FROM discovery_source_runs WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 1000`,
      );
      for (const job of jobs)
        job.sourceStats = stats.filter((s) => s.job_id === job.id).map((s) => camel(s));
      const leads = (
        await rows<Record<string, unknown>>(
          tx,
          sql`SELECT l.*,EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id AND lc.field='category') AS category_reviewed,(SELECT jsonb_agg(jsonb_build_object('field',lc.field,'originalValue',lc.original_value,'value',lc.value,'authority',lc.authority,'sourceUrl',lc.source_url,'note',lc.note)) FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id) AS corrections,l.score_reasons AS reasons,coalesce((SELECT jsonb_agg(jsonb_build_object('sourceId',s.source_id,'externalId',s.external_id,'sourceUrl',s.source_url,'license',s.license,'observedAt',s.observed_at,'categoryMatch',(SELECT o.evidence->'categoryMatch' FROM source_observations o WHERE o.workspace_id=${workspaceId} AND o.source_record_id=s.id ORDER BY o.created_at DESC,o.observed_at DESC,o.id DESC LIMIT 1))) FROM source_records s WHERE s.workspace_id=${workspaceId} AND s.location_id=l.id),'[]'::jsonb) AS source_evidence FROM store_locations l WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL ORDER BY l.created_at DESC LIMIT 500`,
        )
      ).map((row) => camel<Lead>(row));
      const events = (
        await rows<Record<string, unknown>>(
          tx,
          sql`SELECT * FROM audit_events WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 100`,
        )
      ).map((row) => camel<AuditEvent>(row));
      const pipelines = await rows<import('@businessos/core').PipelineJob>(
        tx,
        sql`SELECT id,discovery_job_id,name,kind,state,config,counts,stages,warnings,requests,cost_cents,error,created_at,updated_at FROM lead_research_jobs WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 200`,
      );
      return { workspaces, jobs, leads, events, pipelines, runtimeMode: this.db.mode };
    });
  }
  async preview(userId: string, workspaceId: string, input: unknown) {
    await this.authorize(userId, workspaceId, 'write');
    const config = SearchSchema.parse(input);
    await assertSourcesEnabled(this.db, workspaceId, config.sources);
    if (config.sources.includes('mock')) getDiscoveryAdapter('mock');
    const workspace = (await this.workspaces(userId)).find((w) => w.id === workspaceId);
    if (!workspace?.enabledModules.includes('lead-engine'))
      throw new AppError(
        'MODULE_DISABLED',
        'The Lead Engine is not enabled in this workspace.',
        422,
      );
    if (!config.sources.includes('mock')) {
      if (['nationwide', 'states', 'state'].includes(config.scope))
        return {
          config,
          isExample: false,
          estimatedCostCents: 0,
          message: `A persistent job will resolve Census state boundaries and process bounded partitions for ${config.scope === 'nationwide' ? 'all 50 states' : config.states.join(', ')}. No businesses are queried during preview. Public Overpass cannot run broad searches; use Overture or an approved managed Overpass endpoint. Configured limits may yield partial coverage.`,
        };
      const runtime = this.runtime ?? discoveryRuntime(this.db);
      const boundaries = await runtime.geography.resolve(config, AbortSignal.timeout(15000));
      return {
        config,
        isExample: false,
        estimatedCostCents: 0,
        boundaries: boundaries.map((b) => ({ id: b.id, name: b.name, sourceUrl: b.sourceUrl })),
        message: `Real discovery using ${config.sources.join(', ')}. Census geography: ${boundaries.map((b) => b.name + ' [' + b.id + ']').join(', ')}. Results and contact completeness are unknown until the sources are queried. Request and record limits may produce partial coverage. ZIP scopes use Census ZCTAs; radius scopes use the Census place internal point.`,
      };
    }
    return {
      config,
      estimatedRecords: 8,
      estimatedCostCents: 0,
      isExample: true,
      message:
        '10 synthetic source records, 8 unique locations. No real businesses are searched. Geography and research options configure the future adapters; coverage and enrichment are simulated.',
    };
  }
  async createJob(userId: string, workspaceId: string, input: unknown, idempotencyKey: string) {
    await this.authorize(userId, workspaceId, 'write');
    const enabled = (await this.workspaces(userId))
      .find((w) => w.id === workspaceId)
      ?.enabledModules.includes('lead-engine');
    if (!enabled)
      throw new AppError(
        'MODULE_DISABLED',
        'The Lead Engine is not enabled in this workspace.',
        422,
      );
    const config = SearchSchema.parse(input);
    await assertSourcesEnabled(this.db, workspaceId, config.sources);
    if (!/^[a-zA-Z0-9-]{8,100}$/.test(idempotencyKey))
      throw new AppError('INVALID_IDEMPOTENCY_KEY', 'A valid idempotency key is required.');
    return scoped(this.db, workspaceId, async (tx) => {
      // Serialize concurrent requests for the same key, including across PostgreSQL processes.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId + '|' + idempotencyKey}))`,
      );
      const existing = await rows<JobRow>(
        tx,
        sql`SELECT * FROM discovery_jobs WHERE workspace_id=${workspaceId} AND idempotency_key=${idempotencyKey}`,
      );
      if (existing.length) {
        if (canonicalJson(SearchSchema.parse(existing[0].config)) !== canonicalJson(config))
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'This key was already used with different search settings.',
            409,
          );
        return camel<DiscoveryJob>(existing[0]);
      }
      const id = randomUUID(),
        executionId = randomUUID();
      const workflow = await rows<{ id: string }>(
        tx,
        sql`SELECT id FROM workflows WHERE workspace_id=${workspaceId} AND definition->>'key'='lead-discovery-v1' LIMIT 1`,
      );
      if (!workflow.length)
        throw new AppError('WORKFLOW_UNAVAILABLE', 'No discovery workflow is configured.', 422);
      const [agent] = await rows<{ id: string }>(
        tx,
        sql`SELECT a.id FROM agents a JOIN agent_definitions d ON d.id=a.definition_id WHERE a.workspace_id=${workspaceId} AND d.definition->'tools' @> '["discovery.mock"]'::jsonb ORDER BY a.id LIMIT 1`,
      );
      if (!agent)
        throw new AppError(
          'AGENT_UNAVAILABLE',
          'No discovery agent is configured for this workspace.',
          422,
        );
      await tx.execute(
        sql`INSERT INTO workflow_executions(id,workspace_id,workflow_id,state,input) VALUES(${executionId},${workspaceId},${workflow[0].id},'queued',${JSON.stringify(config)}::jsonb)`,
      );
      await tx.execute(
        sql`INSERT INTO discovery_jobs(id,workspace_id,execution_id,name,config,idempotency_key) VALUES(${id},${workspaceId},${executionId},${config.name},${JSON.stringify(config)}::jsonb,${idempotencyKey})`,
      );
      await tx.execute(
        sql`INSERT INTO tasks(id,workspace_id,execution_id,assigned_agent_id,title,input) VALUES(${id},${workspaceId},${executionId},${agent.id},${config.name},${JSON.stringify(config)}::jsonb)`,
      );
      await tx.execute(
        sql`INSERT INTO outbox_events(id,workspace_id,job_id) VALUES(${randomUUID()},${workspaceId},${id})`,
      );
      await pipelineForDiscovery(tx, workspaceId, userId, id, config, agent.id);
      await audit(tx, workspaceId, userId, 'job.created', id, {
        mode: config.sources.includes('mock') ? 'mock' : 'public',
        config,
      });
      return camel<DiscoveryJob>(
        (
          await rows<JobRow>(
            tx,
            sql`SELECT * FROM discovery_jobs WHERE id=${id} AND workspace_id=${workspaceId}`,
          )
        )[0],
      );
    });
  }
  async command(userId: string, workspaceId: string, id: string, action: string) {
    await this.authorize(userId, workspaceId, 'jobs:manage');
    return scoped(this.db, workspaceId, (tx) =>
      commandDiscoveryJob(tx, userId, workspaceId, id, action),
    );
  }

  async results(userId: string, workspaceId: string, jobId?: string) {
    await this.authorize(userId, workspaceId);
    return scoped(this.db, workspaceId, async (tx) => {
      const result = jobId
        ? await rows<Record<string, unknown>>(
            tx,
            sql`SELECT l.*,EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id AND lc.field='category') AS category_reviewed,(SELECT jsonb_agg(jsonb_build_object('field',lc.field,'originalValue',lc.original_value,'value',lc.value,'authority',lc.authority,'sourceUrl',lc.source_url,'note',lc.note)) FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id) AS corrections,l.score_reasons AS reasons,coalesce((SELECT jsonb_agg(jsonb_build_object('sourceId',s.source_id,'externalId',s.external_id,'sourceUrl',s.source_url,'license',s.license,'observedAt',s.observed_at,'categoryMatch',(SELECT o.evidence->'categoryMatch' FROM source_observations o WHERE o.workspace_id=${workspaceId} AND o.source_record_id=s.id ORDER BY o.created_at DESC,o.observed_at DESC,o.id DESC LIMIT 1))) FROM source_records s WHERE s.workspace_id=${workspaceId} AND s.location_id=l.id),'[]'::jsonb) AS source_evidence FROM store_locations l JOIN discovery_job_leads j ON j.location_id=l.id AND j.workspace_id=l.workspace_id WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL AND j.job_id=${jobId} ORDER BY l.name LIMIT 500`,
          )
        : await rows<Record<string, unknown>>(
            tx,
            sql`SELECT l.*,EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id AND lc.field='category') AS category_reviewed,(SELECT jsonb_agg(jsonb_build_object('field',lc.field,'originalValue',lc.original_value,'value',lc.value,'authority',lc.authority,'sourceUrl',lc.source_url,'note',lc.note)) FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id) AS corrections,l.score_reasons AS reasons,coalesce((SELECT jsonb_agg(jsonb_build_object('sourceId',s.source_id,'externalId',s.external_id,'sourceUrl',s.source_url,'license',s.license,'observedAt',s.observed_at,'categoryMatch',(SELECT o.evidence->'categoryMatch' FROM source_observations o WHERE o.workspace_id=${workspaceId} AND o.source_record_id=s.id ORDER BY o.created_at DESC,o.observed_at DESC,o.id DESC LIMIT 1))) FROM source_records s WHERE s.workspace_id=${workspaceId} AND s.location_id=l.id),'[]'::jsonb) AS source_evidence FROM store_locations l WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL ORDER BY l.name LIMIT 500`,
          );
      return result.map((row) => camel<Lead>(row));
    });
  }
  async approvals(userId: string, workspaceId: string) {
    await this.authorize(userId, workspaceId);
    return scoped(this.db, workspaceId, (tx) =>
      rows<Record<string, unknown>>(
        tx,
        sql`SELECT id,action,status,created_at FROM approvals WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 100`,
      ),
    );
  }
  async exportLeads(userId: string, workspaceId: string, jobId?: string) {
    await this.authorize(userId, workspaceId, 'export');
    return scoped(this.db, workspaceId, async (tx) => {
      const query = jobId
        ? sql`SELECT l.*,EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id AND lc.field='category') AS category_reviewed,(SELECT jsonb_agg(jsonb_build_object('field',lc.field,'originalValue',lc.original_value,'value',lc.value,'authority',lc.authority,'sourceUrl',lc.source_url,'note',lc.note)) FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id) AS corrections, l.score_reasons AS reasons,(SELECT jsonb_agg(jsonb_build_object('sourceId',s.source_id,'externalId',s.external_id,'sourceUrl',s.source_url,'license',s.license,'observedAt',s.observed_at,'categoryMatch',(SELECT o.evidence->'categoryMatch' FROM source_observations o WHERE o.workspace_id=${workspaceId} AND o.source_record_id=s.id ORDER BY o.created_at DESC,o.observed_at DESC,o.id DESC LIMIT 1))) FROM source_records s WHERE s.workspace_id=${workspaceId} AND s.location_id=l.id) AS source_evidence FROM store_locations l JOIN discovery_job_leads j ON j.location_id=l.id AND j.workspace_id=l.workspace_id WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL AND j.job_id=${jobId} ORDER BY l.name`
        : sql`SELECT l.*,EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id AND lc.field='category') AS category_reviewed,(SELECT jsonb_agg(jsonb_build_object('field',lc.field,'originalValue',lc.original_value,'value',lc.value,'authority',lc.authority,'sourceUrl',lc.source_url,'note',lc.note)) FROM lead_corrections lc WHERE lc.workspace_id=${workspaceId} AND lc.location_id=l.id) AS corrections,score_reasons AS reasons,(SELECT jsonb_agg(jsonb_build_object('sourceId',s.source_id,'externalId',s.external_id,'sourceUrl',s.source_url,'license',s.license,'observedAt',s.observed_at,'categoryMatch',(SELECT o.evidence->'categoryMatch' FROM source_observations o WHERE o.workspace_id=${workspaceId} AND o.source_record_id=s.id ORDER BY o.created_at DESC,o.observed_at DESC,o.id DESC LIMIT 1))) FROM source_records s WHERE s.workspace_id=${workspaceId} AND s.location_id=l.id) AS source_evidence FROM store_locations l WHERE l.workspace_id=${workspaceId} AND l.merged_into_id IS NULL ORDER BY name`;
      const result = (await rows<Record<string, unknown>>(tx, query)).map((row) =>
        camel<Lead>(row),
      );
      await audit(tx, workspaceId, userId, 'leads.exported', jobId ?? workspaceId, {
        count: result.length,
      });
      return result;
    });
  }
}

async function insertCandidates(
  tx: Executor,
  workspaceId: string,
  jobId: string,
  candidates: Candidate[],
) {
  let duplicateCount = 0;
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = locationKey(candidate),
      normalizedName = normalize(candidate.name),
      sameKey = key + '|' + normalizedName;
    if (seen.has(sameKey)) duplicateCount++;
    seen.add(sameKey);
    let [location] = await rows<{ id: string }>(
      tx,
      sql`SELECT id FROM store_locations WHERE workspace_id=${workspaceId} AND location_key=${key} AND normalized_name=${normalizedName}`,
    );
    if (!location) {
      const companyId = randomUUID(),
        locationId = randomUUID();
      await tx.execute(
        sql`INSERT INTO companies(id,workspace_id,name,normalized_name,domain,is_example) VALUES(${companyId},${workspaceId},${candidate.name},${normalizedName},${canonicalDomain(candidate.website)},true)`,
      );
      await tx.execute(
        sql`INSERT INTO store_locations(id,workspace_id,company_id,name,address,city,state,zip,location_key,normalized_name,category,website,phone,email,is_example,source_url,sources_checked) VALUES(${locationId},${workspaceId},${companyId},${candidate.name},${candidate.address},${candidate.city},${candidate.state},${candidate.zip},${key},${normalizedName},${candidate.category},${candidate.website},${candidate.phone},${candidate.email},true,${candidate.sourceUrl},'["mock"]'::jsonb)`,
      );
      location = { id: locationId };
      const ambiguous = await rows<{ id: string }>(
        tx,
        sql`SELECT id FROM store_locations WHERE workspace_id=${workspaceId} AND location_key=${key} AND id<>${locationId}`,
      );
      for (const other of ambiguous)
        await tx.execute(
          sql`INSERT INTO duplicate_candidates(id,workspace_id,location_a,location_b,reason) VALUES(${randomUUID()},${workspaceId},${other.id},${locationId},'Shared physical address with different business names; human review required') ON CONFLICT DO NOTHING`,
        );
    }
    await tx.execute(
      sql`INSERT INTO discovery_job_leads(workspace_id,job_id,location_id) VALUES(${workspaceId},${jobId},${location.id}) ON CONFLICT DO NOTHING`,
    );
    await tx.execute(
      sql`INSERT INTO source_records(id,workspace_id,source_id,external_id,location_id,source_url,license,raw) VALUES(${randomUUID()},${workspaceId},'mock',${candidate.externalId},${location.id},${candidate.sourceUrl},'Synthetic fixture; no actual collected business',${JSON.stringify(candidate)}::jsonb) ON CONFLICT DO NOTHING`,
    );
  }
  await tx.execute(
    sql`UPDATE discovery_jobs SET records_found=${seen.size},duplicates=${duplicateCount} WHERE id=${jobId} AND workspace_id=${workspaceId}`,
  );
}

export async function runDiscoveryJob(
  db: Database,
  workspaceId: string,
  id: string,
  delayMs = Number(process.env.JOB_STEP_DELAY_MS ?? 600),
  runtime?: DiscoveryRuntime,
) {
  const leaseToken = randomUUID(),
    runId = randomUUID(),
    leaseMs = Number(process.env.JOB_LEASE_MS ?? 30000);
  const claim = await scoped(db, workspaceId, async (tx) => {
    const [job] = await rows<JobRow>(
      tx,
      sql`UPDATE discovery_jobs SET state='running',lease_token=${leaseToken},lease_until=now()+${leaseMs}*interval '1 millisecond',attempts=attempts+1,updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId} AND (state='queued' OR (state='running' AND lease_until<now())) RETURNING *`,
    );
    if (!job) return undefined;
    const [task] = await rows<{ assigned_agent_id: string }>(
      tx,
      sql`SELECT assigned_agent_id FROM tasks WHERE id=${id} AND workspace_id=${workspaceId}`,
    );
    await tx.execute(
      sql`UPDATE agent_runs SET state='recovered',finished_at=now() WHERE execution_id=${job.execution_id} AND workspace_id=${workspaceId} AND state='running'`,
    );
    await tx.execute(
      sql`INSERT INTO agent_runs(id,workspace_id,agent_id,execution_id,state,input) VALUES(${runId},${workspaceId},${task.assigned_agent_id},${job.execution_id},'running',${JSON.stringify(job.config)}::jsonb)`,
    );
    await tx.execute(
      sql`UPDATE workflow_executions SET state='running',updated_at=now() WHERE id=${job.execution_id} AND workspace_id=${workspaceId}`,
    );
    await tx.execute(
      sql`UPDATE tasks SET state='running',updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
    );
    await audit(tx, workspaceId, task.assigned_agent_id, 'job.started', id, {
      attempt: job.attempts,
      checkpoint: job.checkpoint,
    });
    return { ...job, agentId: task.assigned_agent_id };
  });
  if (!claim) return;
  const isMock = claim.config.sources.includes('mock');
  try {
    for (let step = claim.checkpoint; step < WORKFLOW_STEPS.length; step++) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      const grants =
        step === 0
          ? await scoped(db, workspaceId, (tx) =>
              rows<{ tool_id: string; definition: AgentDefinition }>(
                tx,
                sql`SELECT g.tool_id,d.definition FROM tool_grants g JOIN agents a ON a.id=g.agent_id AND a.workspace_id=g.workspace_id JOIN agent_definitions d ON d.id=a.definition_id WHERE g.workspace_id=${workspaceId} AND g.agent_id=${claim.agentId} AND g.workflow_key='lead-discovery-v1' AND a.enabled=true`,
              ),
            )
          : [];
      if (step === 0 && !grants.length)
        throw new AppError(
          'TOOL_FORBIDDEN',
          'The agent has no enabled, approved discovery tools.',
          403,
        );
      if (step === 0 && !isMock) {
        const continued = await runRealDiscovery(
          db,
          workspaceId,
          id,
          leaseToken,
          claim.agentId,
          claim.config,
          runtime,
        );
        if (!continued) return;
      }
      const candidates =
        step === 0 && isMock
          ? await discoverWithHarness(claim.config, workspaceId, AbortSignal.timeout(15000), {
              agent: { ...grants[0].definition, id: claim.agentId, workspaceId },
              tools: grants.map((g) => g.tool_id),
            })
          : [];
      const continued = await scoped(db, workspaceId, async (tx) => {
        const [current] = await rows<JobRow>(
          tx,
          sql`SELECT * FROM discovery_jobs WHERE id=${id} AND workspace_id=${workspaceId} FOR UPDATE`,
        );
        if (current?.state !== 'running' || current.lease_token !== leaseToken) return false;
        if (step === 0 && isMock) await insertCandidates(tx, workspaceId, id, candidates);
        if ((step === 2 || step === 3) && isMock)
          await tx.execute(
            sql`UPDATE store_locations SET research_status='simulated',updated_at=now() WHERE workspace_id=${workspaceId} AND id IN (SELECT location_id FROM discovery_job_leads WHERE job_id=${id} AND workspace_id=${workspaceId})`,
          );
        if (step === 4) {
          const leads = await rows<Record<string, unknown>>(
            tx,
            sql`SELECT * FROM store_locations WHERE workspace_id=${workspaceId} AND id IN (SELECT location_id FROM discovery_job_leads WHERE job_id=${id} AND workspace_id=${workspaceId})`,
          );
          for (const lead of leads) {
            const score = scoreLead(camel<Candidate>(lead));
            await tx.execute(
              sql`UPDATE store_locations SET store_fit=${score.storeFit},contact_confidence=${score.contactConfidence},score_reasons=${JSON.stringify(score.reasons)}::jsonb,updated_at=now() WHERE id=${String(lead.id)} AND workspace_id=${workspaceId}`,
            );
            await tx.execute(
              sql`INSERT INTO lead_scores(id,workspace_id,location_id,store_fit,contact_confidence,reasons,version) VALUES(${randomUUID()},${workspaceId},${String(lead.id)},${score.storeFit},${score.contactConfidence},${JSON.stringify(score.reasons)}::jsonb,${isMock ? 'mock-v1' : 'public-discovery-v1'}) ON CONFLICT DO NOTHING`,
            );
          }
        }
        const complete = step === 5;
        await tx.execute(
          sql`UPDATE discovery_jobs SET checkpoint=${step + 1},progress=${isMock ? Math.round(((step + 1) / 6) * 100) : Math.round(Math.min(100, 80 + ((step + 1) * 20) / 6))},state=${complete ? 'completed' : 'running'},lease_until=now()+${leaseMs}*interval '1 millisecond',updated_at=now(),error=NULL WHERE id=${id} AND workspace_id=${workspaceId}`,
        );
        await audit(
          tx,
          workspaceId,
          claim.agentId,
          complete ? 'job.completed' : 'job.step_completed',
          id,
          {
            step: isMock
              ? WORKFLOW_STEPS[step]
              : [
                  'Discover businesses',
                  'Normalize and deduplicate',
                  'Save published source contacts',
                  'Record listing verification limits',
                  'Score discovered locations',
                  'Prepare discovery results',
                ][step],
            isExample: isMock,
          },
        );
        if (complete) {
          await tx.execute(
            sql`UPDATE workflow_executions SET state='completed',output=${JSON.stringify({ simulated: isMock })}::jsonb,updated_at=now() WHERE id=${claim.execution_id} AND workspace_id=${workspaceId}`,
          );
          await tx.execute(
            sql`UPDATE tasks SET state='completed',output=${JSON.stringify({ simulated: isMock })}::jsonb,updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
          );
          await tx.execute(
            sql`UPDATE agent_runs SET state='completed',output=${JSON.stringify({ simulated: isMock, llmCalls: 0 })}::jsonb,finished_at=now() WHERE id=${runId} AND workspace_id=${workspaceId}`,
          );
          if (claim.config.mode === 'prepare_outreach')
            await tx.execute(
              sql`INSERT INTO approvals(id,workspace_id,requested_by,action,payload) VALUES(${randomUUID()},${workspaceId},${claim.agentId},'Review simulated outreach preparation',${JSON.stringify({ jobId: id, simulation: true, liveOutreachEnabled: false })}::jsonb)`,
            );
        }
        return true;
      });
      if (!continued) return;
    }
  } catch (error) {
    await scoped(db, workspaceId, async (tx) => {
      const [current] = await rows<JobRow>(
        tx,
        sql`SELECT * FROM discovery_jobs WHERE id=${id} AND workspace_id=${workspaceId} FOR UPDATE`,
      );
      if (current?.state !== 'running' || current.lease_token !== leaseToken) return;
      const state = current.attempts < 3 ? 'queued' : 'failed';
      const message =
        error instanceof AppError
          ? error.message
          : 'Discovery failed. Check server logs using this job ID.';
      console.error(
        JSON.stringify({
          event: 'job.error',
          jobId: id,
          message: error instanceof Error ? error.message : 'Unknown error',
        }),
      );
      await tx.execute(
        sql`UPDATE discovery_jobs SET state=${state},error=${message},lease_until=NULL,lease_token=NULL,updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
      );
      await tx.execute(
        sql`UPDATE agent_runs SET state='failed',error=${message},finished_at=now() WHERE id=${runId} AND workspace_id=${workspaceId}`,
      );
      await tx.execute(
        sql`UPDATE workflow_executions SET state=${state},updated_at=now() WHERE id=${claim.execution_id} AND workspace_id=${workspaceId}`,
      );
      await tx.execute(
        sql`UPDATE tasks SET state=${state},updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
      );
      if (state === 'queued')
        await tx.execute(
          sql`INSERT INTO outbox_events(id,workspace_id,job_id) VALUES(${randomUUID()},${workspaceId},${id})`,
        );
      await audit(
        tx,
        workspaceId,
        'system',
        state === 'queued' ? 'job.retry_scheduled' : 'job.failed',
        id,
        { message, attempt: current.attempts },
      );
    });
  }
}

export async function pendingJobs(db: Database) {
  const workspaces = await db.orm
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .orderBy(desc(schema.workspaces.createdAt));
  const pending: { id: string; workspaceId: string }[] = [];
  for (const workspace of workspaces)
    await scoped(db, workspace.id, async (tx) => {
      const jobs = await rows<{ id: string }>(
        tx,
        sql`SELECT id FROM discovery_jobs WHERE workspace_id=${workspace.id} AND (state='queued' OR (state='running' AND lease_until<now())) ORDER BY created_at LIMIT 20`,
      );
      pending.push(...jobs.map((j) => ({ ...j, workspaceId: workspace.id })));
    });
  return pending;
}

export async function commandDiscoveryJob(
  tx: Executor,
  userId: string,
  workspaceId: string,
  id: string,
  action: string,
) {
  const target = (
    { pause: 'paused', resume: 'queued', cancel: 'cancelled', retry: 'queued' } as const
  )[action as 'pause' | 'resume' | 'cancel' | 'retry'];
  if (!target) throw new AppError('INVALID_ACTION', 'Unknown job action.');
  const [job] = await rows<JobRow>(
    tx,
    sql`SELECT * FROM discovery_jobs WHERE id=${id} AND workspace_id=${workspaceId} FOR UPDATE`,
  );
  if (!job) throw new AppError('NOT_FOUND', 'Job not found.', 404);
  const retryPartial =
    action === 'retry' && job.state === 'completed' && job.coverage_partial === true;
  if (
    (action === 'resume' && job.state !== 'paused') ||
    (action === 'retry' && job.state !== 'failed' && !retryPartial)
  )
    throw new AppError('INVALID_TRANSITION', `Cannot ${action} a ${job.state} job.`, 409);
  if (!retryPartial) assertTransition(job.state, target);
  await tx.execute(
    sql`UPDATE discovery_jobs SET state=${target},lease_token=NULL,lease_until=NULL,error=NULL,attempts=CASE WHEN ${action}='retry' THEN 0 ELSE attempts END,updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
  );
  if (action === 'retry' && !job.config.sources.includes('mock')) {
    await tx.execute(
      sql`UPDATE discovery_jobs SET checkpoint=0,progress=0 WHERE id=${id} AND workspace_id=${workspaceId}`,
    );
    await tx.execute(
      sql`UPDATE discovery_partitions SET state='pending',error=NULL WHERE job_id=${id} AND workspace_id=${workspaceId} AND state='failed'`,
    );
  }
  await tx.execute(
    sql`UPDATE workflow_executions SET state=${target},updated_at=now() WHERE id=${job.execution_id} AND workspace_id=${workspaceId}`,
  );
  await tx.execute(
    sql`UPDATE tasks SET state=${target},updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
  );
  await tx.execute(
    sql`UPDATE agent_runs SET state='interrupted',finished_at=now() WHERE execution_id=${job.execution_id} AND workspace_id=${workspaceId} AND state='running'`,
  );
  if (target === 'queued')
    await tx.execute(
      sql`INSERT INTO outbox_events(id,workspace_id,job_id) VALUES(${randomUUID()},${workspaceId},${id})`,
    );
  await audit(tx, workspaceId, userId, `job.${action}`, id, { from: job.state, to: target });
  return { id, state: target };
}
