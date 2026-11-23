import { randomUUID } from 'node:crypto';
import {
  AppError,
  PipelineOptions,
  ResearchSettings,
  PAID_RESEARCH,
  type SearchConfig,
} from '@businessos/core';
import { rows, sql, type Executor } from '@businessos/db';
import { researchAudit } from '../enrichment/store';
import { availableMetered } from '../enrichment/metered-service';
export async function pipelinePermission(
  tx: Executor,
  workspaceId: string,
  actor: string,
  permission = 'enrichment:manage',
) {
  const [member] = await rows<{ permissions: string[] }>(
    tx,
    sql`SELECT r.permissions FROM memberships m JOIN roles r ON r.id=m.role_id WHERE m.workspace_id=${workspaceId} AND m.user_id=${actor}`,
  );
  if (!member?.permissions.includes(permission))
    throw new AppError('WORKSPACE_FORBIDDEN', 'Workspace research permission is required.', 403);
}
export async function insertPipeline(
  tx: Executor,
  workspaceId: string,
  actor: string,
  input: {
    name: string;
    kind: 'discovery' | 'backfill';
    discoveryId?: string;
    enrichment: unknown;
    selection?: unknown;
    request?: unknown;
    exampleDiscovery?: boolean;
  },
  key: string,
  agentId?: string,
) {
  await pipelinePermission(tx, workspaceId, actor);
  const options = PipelineOptions.parse(input.enrichment);
  const metered = options.includeExamples ? [] : await availableMetered(tx, workspaceId);
  if (
    options.providers?.some(
      (id) => PAID_RESEARCH.has(id) && !metered.some((p) => p.provider === id),
    )
  )
    throw new AppError('PAID_EXECUTION_DISABLED', 'Paid research sources remain disabled.', 403);
  const [stored] = await rows<{ settings: unknown }>(
    tx,
    sql`SELECT settings FROM research_settings WHERE workspace_id=${workspaceId}`,
  );
  const settings = ResearchSettings.parse(stored?.settings ?? {});
  const counts = await rows<{ provider: string }>(
    tx,
    sql`SELECT DISTINCT d.provider FROM research_datasets d JOIN research_dataset_records r ON r.dataset_id=d.id AND r.workspace_id=d.workspace_id WHERE d.workspace_id=${workspaceId} AND coalesce(r.record->>'isExample','false')=${options.includeExamples ? 'true' : 'false'}`,
  );
  const desired = options.providers ?? settings.enabled;
  const unconfigured = settings.enabled.filter(
    (id) =>
      !['website', 'verification'].includes(id) &&
      !counts.some((p) => p.provider === id) &&
      !metered.some((p) => p.provider === id),
  );
  const providers = desired
    .filter(
      (id) =>
        settings.enabled.includes(id) &&
        (!PAID_RESEARCH.has(id) || metered.some((p) => p.provider === id)) &&
        (['website', 'verification'].includes(id) ||
          counts.some((p) => p.provider === id) ||
          metered.some((p) => p.provider === id)),
    )
    .filter(
      (id) =>
        (id !== 'website' || options.website) && (id !== 'verification' || options.verifyEmail),
    );
  const prepared = {
    ...options,
    providers,
    maxRequests: Math.min(options.maxRequests, settings.maxRequestsPerJob),
  };
  const config = {
    meteredPolicy: metered.length
      ? await rows(
          tx,
          sql`SELECT id,provider,expires_at FROM metered_authorizations WHERE workspace_id=${workspaceId} AND revoked_at IS NULL AND expires_at>now() ORDER BY id LIMIT 100`,
        )
      : undefined,
    enrichment: prepared,
    settings: { ...settings, enabled: providers },
    unconfigured,
    selection: input.selection ?? null,
    request: input.request ?? null,
    exampleDiscovery: input.exampleDiscovery ?? false,
  };
  const id = randomUUID(),
    executionId = randomUUID(),
    workflowId = workspaceId + '-lead-research-v1';
  if (!agentId) {
    const [agent] = await rows<{ id: string }>(
      tx,
      sql`SELECT id FROM agents WHERE workspace_id=${workspaceId} AND definition_id='dizzle-enrichment' AND enabled=true ORDER BY id LIMIT 1`,
    );
    agentId = agent?.id;
  }
  if (!agentId)
    throw new AppError('AGENT_UNAVAILABLE', 'No research coordinator is configured.', 422);
  await tx.execute(
    sql`INSERT INTO workflows(id,workspace_id,name,definition) VALUES(${workflowId},${workspaceId},'Unified lead research','{"key":"lead-research-v1"}'::jsonb) ON CONFLICT DO NOTHING`,
  );
  await tx.execute(
    sql`INSERT INTO workflow_executions(id,workspace_id,workflow_id,state,input) VALUES(${executionId},${workspaceId},${workflowId},'queued',${JSON.stringify(config)}::jsonb)`,
  );
  await tx.execute(
    sql`INSERT INTO lead_research_jobs(id,workspace_id,execution_id,discovery_job_id,requested_by,name,kind,config,idempotency_key,warnings) VALUES(${id},${workspaceId},${executionId},${input.discoveryId ?? null},${actor},${input.name},${input.kind},${JSON.stringify(config)}::jsonb,${key},${JSON.stringify(unconfigured.map((id) => id + ': unconfigured; skipped without provider calls.'))}::jsonb)`,
  );
  await tx.execute(
    sql`INSERT INTO tasks(id,workspace_id,execution_id,assigned_agent_id,title,input) VALUES(${id},${workspaceId},${executionId},${agentId},${input.name},${JSON.stringify({ parentId: id })}::jsonb)`,
  );
  await researchAudit(tx, workspaceId, actor, 'pipeline.created', id, {
    kind: input.kind,
    discoveryId: input.discoveryId ?? null,
    config,
  });
  return id;
}
export async function pipelineForDiscovery(
  tx: Executor,
  workspaceId: string,
  actor: string,
  discoveryId: string,
  config: SearchConfig,
  agentId: string,
) {
  if (config.workflowMode === 'outreach_preparation')
    throw new AppError(
      'OUTREACH_DISABLED',
      'Outreach preparation is not implemented for this workflow.',
      422,
    );
  if (config.workflowMode === 'discovery_only') return null;
  if (config.budgetCents !== 0 || config.mode !== 'research')
    throw new AppError(
      'PAID_EXECUTION_DISABLED',
      'Unified workflows support zero spend and research only.',
      422,
    );
  return insertPipeline(
    tx,
    workspaceId,
    actor,
    {
      name: config.name,
      kind: 'discovery',
      exampleDiscovery: config.sources.includes('mock'),
      discoveryId,
      enrichment: {
        ...config.enrichment,
        maxLeads: Math.min(config.enrichment.maxLeads, config.maxRecords ?? 1000),
      },
    },
    'discovery-' + discoveryId,
    agentId,
  );
}
