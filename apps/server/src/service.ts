import { randomUUID } from 'node:crypto';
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
  constructor(public db: Database) {}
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
      const leads = (
        await rows<Record<string, unknown>>(
          tx,
          sql`SELECT *,score_reasons AS reasons FROM store_locations WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 500`,
        )
      ).map((row) => camel<Lead>(row));
      const events = (
        await rows<Record<string, unknown>>(
          tx,
          sql`SELECT * FROM audit_events WHERE workspace_id=${workspaceId} ORDER BY created_at DESC LIMIT 100`,
        )
      ).map((row) => camel<AuditEvent>(row));
      return { workspaces, jobs, leads, events, runtimeMode: this.db.mode };
    });
  }
  async preview(userId: string, workspaceId: string, input: unknown) {
    await this.authorize(userId, workspaceId, 'write');
    const config = SearchSchema.parse(input);
    for (const id of config.sources) getDiscoveryAdapter(id);
    const workspace = (await this.workspaces(userId)).find((w) => w.id === workspaceId);
    if (!workspace?.enabledModules.includes('lead-engine'))
      throw new AppError(
        'MODULE_DISABLED',
        'The Lead Engine is not enabled in this workspace.',
        422,
      );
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
    await this.preview(userId, workspaceId, input);
    const config = SearchSchema.parse(input);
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
      await audit(tx, workspaceId, userId, 'job.created', id, { mode: 'mock', config });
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
    const target = (
      { pause: 'paused', resume: 'queued', cancel: 'cancelled', retry: 'queued' } as const
    )[action as 'pause' | 'resume' | 'cancel' | 'retry'];
    if (!target) throw new AppError('INVALID_ACTION', 'Unknown job action.');
    return scoped(this.db, workspaceId, async (tx) => {
      const [job] = await rows<JobRow>(
        tx,
        sql`SELECT * FROM discovery_jobs WHERE id=${id} AND workspace_id=${workspaceId} FOR UPDATE`,
      );
      if (!job) throw new AppError('NOT_FOUND', 'Job not found.', 404);
      if (
        (action === 'resume' && job.state !== 'paused') ||
        (action === 'retry' && job.state !== 'failed')
      )
        throw new AppError('INVALID_TRANSITION', `Cannot ${action} a ${job.state} job.`, 409);
      assertTransition(job.state, target);
      await tx.execute(
        sql`UPDATE discovery_jobs SET state=${target},lease_token=NULL,lease_until=NULL,error=NULL,attempts=CASE WHEN ${action}='retry' THEN 0 ELSE attempts END,updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
      );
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
    });
  }
  async results(userId: string, workspaceId: string, jobId?: string) {
    await this.authorize(userId, workspaceId);
    return scoped(this.db, workspaceId, async (tx) => {
      const result = jobId
        ? await rows<Record<string, unknown>>(
            tx,
            sql`SELECT l.*,l.score_reasons AS reasons FROM store_locations l JOIN discovery_job_leads j ON j.location_id=l.id AND j.workspace_id=l.workspace_id WHERE l.workspace_id=${workspaceId} AND j.job_id=${jobId} ORDER BY l.name LIMIT 500`,
          )
        : await rows<Record<string, unknown>>(
            tx,
            sql`SELECT *,score_reasons AS reasons FROM store_locations WHERE workspace_id=${workspaceId} ORDER BY name LIMIT 500`,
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
        ? sql`SELECT l.*, l.score_reasons AS reasons FROM store_locations l JOIN discovery_job_leads j ON j.location_id=l.id AND j.workspace_id=l.workspace_id WHERE l.workspace_id=${workspaceId} AND j.job_id=${jobId} ORDER BY l.name`
        : sql`SELECT *,score_reasons AS reasons FROM store_locations WHERE workspace_id=${workspaceId} ORDER BY name`;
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
      const candidates =
        step === 0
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
        if (step === 0) await insertCandidates(tx, workspaceId, id, candidates);
        if (step === 2 || step === 3)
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
              sql`INSERT INTO lead_scores(id,workspace_id,location_id,store_fit,contact_confidence,reasons,version) VALUES(${randomUUID()},${workspaceId},${String(lead.id)},${score.storeFit},${score.contactConfidence},${JSON.stringify(score.reasons)}::jsonb,'mock-v1') ON CONFLICT DO NOTHING`,
            );
          }
        }
        const complete = step === 5;
        await tx.execute(
          sql`UPDATE discovery_jobs SET checkpoint=${step + 1},progress=${Math.round(((step + 1) / 6) * 100)},state=${complete ? 'completed' : 'running'},lease_until=now()+${leaseMs}*interval '1 millisecond',updated_at=now(),error=NULL WHERE id=${id} AND workspace_id=${workspaceId}`,
        );
        await audit(
          tx,
          workspaceId,
          claim.agentId,
          complete ? 'job.completed' : 'job.step_completed',
          id,
          { step: WORKFLOW_STEPS[step], isExample: true },
        );
        if (complete) {
          await tx.execute(
            sql`UPDATE workflow_executions SET state='completed',output='{"simulated":true}'::jsonb,updated_at=now() WHERE id=${claim.execution_id} AND workspace_id=${workspaceId}`,
          );
          await tx.execute(
            sql`UPDATE tasks SET state='completed',output='{"simulated":true}'::jsonb,updated_at=now() WHERE id=${id} AND workspace_id=${workspaceId}`,
          );
          await tx.execute(
            sql`UPDATE agent_runs SET state='completed',output='{"simulated":true,"llmCalls":0}'::jsonb,finished_at=now() WHERE id=${runId} AND workspace_id=${workspaceId}`,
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
