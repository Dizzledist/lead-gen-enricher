import { randomUUID } from 'node:crypto';
import {
  AppError,
  BackfillRequest,
  EnrichmentRequest,
  PIPELINE_ACTIVE,
  canonicalJson,
  type PipelineOptions,
  type PipelineJob,
  type ResearchSettings,
} from '@businessos/core';
import { rows, scoped, sql, schema, type Database, type Executor } from '@businessos/db';
import { BusinessService, commandDiscoveryJob } from '../service';
import { createEnrichmentBatch, commandEnrichmentBatch } from '../enrichment/service';
import { digest, researchAudit } from '../enrichment/store';
import { insertPipeline, pipelinePermission } from './store';
type Parent = PipelineJob & {
  workspace_id: string;
  execution_id: string;
  requested_by: string;
  planned: boolean;
  config: {
    enrichment: PipelineOptions;
    settings: ResearchSettings;
    unconfigured: string[];
    selection: { scope: string; locationIds?: string[]; searchId?: string } | null;
    request?: unknown;
    meteredPolicy?: unknown;
  };
};
type Target = {
  location_id: string;
  enrichment_job_id: string | null;
  batch_id: string | null;
  reused: boolean;
  state: string;
  job_state: string | null;
  stage: string | null;
  input_hash: string;
  fields: Record<string, { state: string }>;
  profile_status: string | null;
};
const finalChild = [
  'completed',
  'research_exhausted',
  'simulated',
  'partially_completed',
  'failed',
  'cancelled',
];
async function workspaceLock(tx: Executor, w: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${w + ':pipeline-work'}))`);
}
async function setState(
  tx: Executor,
  w: string,
  p: Parent,
  state: string,
  counts: Record<string, number>,
  stages: PipelineJob['stages'],
  warnings: string[],
  error: string | null = null,
) {
  const terminal = [
    'research_completed',
    'awaiting_review',
    'partially_completed',
    'failed',
    'cancelled',
  ].includes(state);
  await tx.execute(
    sql`UPDATE lead_research_jobs SET state=${state},counts=${JSON.stringify(counts)}::jsonb,stages=${JSON.stringify(stages)}::jsonb,warnings=${JSON.stringify([...new Set(warnings)])}::jsonb,requests=${counts.requests ?? 0},error=${error},updated_at=now() WHERE workspace_id=${w} AND id=${p.id}`,
  );
  const executionState =
    state === 'failed'
      ? 'failed'
      : state === 'cancelled'
        ? 'cancelled'
        : state === 'paused'
          ? 'paused'
          : terminal
            ? 'completed'
            : 'running';
  await tx.execute(
    sql`UPDATE workflow_executions SET state=${executionState},output=${JSON.stringify({ parentId: p.id, state, counts })}::jsonb,updated_at=now() WHERE workspace_id=${w} AND id=${p.execution_id}`,
  );
  await tx.execute(
    sql`UPDATE tasks SET state=${executionState},output=${JSON.stringify({ parentId: p.id, state, counts })}::jsonb,updated_at=now() WHERE workspace_id=${w} AND execution_id=${p.execution_id}`,
  );
  if (p.state !== state)
    await researchAudit(tx, w, p.requested_by, 'pipeline.stage', p.id, {
      from: p.state,
      to: state,
      counts,
    });
}
async function selectLocations(tx: Executor, w: string, p: Parent) {
  const s = p.config.selection;
  return rows<{
    id: string;
    is_example: boolean;
    is_customer: boolean;
    name: string;
    website: string | null;
    phone: string | null;
    city: string;
    state: string;
    address: string;
    email: string | null;
    company_id: string;
  }>(
    tx,
    sql`SELECT l.*,c.is_customer FROM store_locations l JOIN companies c ON c.workspace_id=l.workspace_id AND c.id=l.company_id WHERE l.workspace_id=${w} AND l.merged_into_id IS NULL
 AND (${!p.discovery_job_id} OR EXISTS(SELECT 1 FROM discovery_job_leads dl WHERE dl.workspace_id=${w} AND dl.location_id=l.id AND dl.job_id=${p.discovery_job_id ?? ''}))
 AND (${!s?.searchId} OR EXISTS(SELECT 1 FROM discovery_job_leads dl WHERE dl.workspace_id=${w} AND dl.location_id=l.id AND dl.job_id=${s?.searchId ?? ''}))
 AND (${!s?.locationIds} OR l.id IN(SELECT jsonb_array_elements_text(${JSON.stringify(s?.locationIds ?? [])}::jsonb)))
 AND (${s?.scope !== 'missing_email'} OR ((l.email IS NULL OR EXISTS(SELECT 1 FROM contacts cx JOIN contact_emails ex ON ex.contact_id=cx.id AND ex.workspace_id=cx.workspace_id WHERE cx.workspace_id=${w} AND cx.location_id=l.id AND ex.email=l.email AND ex.review_status='rejected')) AND NOT EXISTS(SELECT 1 FROM contacts cc JOIN contact_emails e ON e.contact_id=cc.id AND e.workspace_id=cc.workspace_id WHERE cc.workspace_id=${w} AND cc.location_id=l.id AND cc.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability<>'invalid')))
 AND (${s?.scope !== 'missing_owner'} OR NOT EXISTS(SELECT 1 FROM contacts cc WHERE cc.workspace_id=${w} AND cc.location_id=l.id AND cc.name IS NOT NULL AND cc.role='owner' AND cc.review_status<>'rejected'))
 AND (${s?.scope !== 'missing_buyer'} OR NOT EXISTS(SELECT 1 FROM contacts cc WHERE cc.workspace_id=${w} AND cc.location_id=l.id AND cc.name IS NOT NULL AND cc.role='buyer' AND cc.review_status<>'rejected'))
 AND (${s?.scope !== 'verification'} OR EXISTS(SELECT 1 FROM contacts cc JOIN contact_emails e ON e.workspace_id=cc.workspace_id AND e.contact_id=cc.id WHERE cc.workspace_id=${w} AND cc.location_id=l.id AND cc.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability='unknown') OR l.email IS NOT NULL)
 ORDER BY (l.email IS NOT NULL),l.created_at,l.id LIMIT 10001`,
  );
}
async function reconcileOne(db: Database, w: string, id: string) {
  return scoped(db, w, async (tx) => {
    await workspaceLock(tx, w);
    const [p] = await rows<Parent>(
      tx,
      sql`SELECT * FROM lead_research_jobs WHERE workspace_id=${w} AND id=${id} FOR UPDATE`,
    );
    if (!p || !PIPELINE_ACTIVE.includes(p.state as (typeof PIPELINE_ACTIVE)[number])) return;
    try {
      await pipelinePermission(tx, w, p.requested_by);
      let discovery:
        | {
            state: string;
            coverage_partial: boolean;
            warnings: string[];
            records_found: number;
            checkpoint: number;
          }
        | undefined;
      const counts = { ...p.counts };
      if (p.discovery_job_id) {
        [discovery] = await rows<NonNullable<typeof discovery>>(
          tx,
          sql`SELECT state,coverage_partial,warnings,records_found,checkpoint FROM discovery_jobs WHERE workspace_id=${w} AND id=${p.discovery_job_id}`,
        );
        if (!discovery) throw new AppError('CHILD_MISSING', 'Discovery child is missing.', 409);
        counts.discovered = discovery.records_found;
        const [partitions] = await rows<{ total: number; done: number }>(
          tx,
          sql`SELECT count(*)::int AS total,count(*) FILTER(WHERE state IN('completed','failed'))::int AS done FROM discovery_partitions WHERE workspace_id=${w} AND job_id=${p.discovery_job_id}`,
        );
        counts.partitions_total = partitions?.total ?? 0;
        counts.partitions_done = partitions?.done ?? 0;
        if (['queued', 'running', 'paused'].includes(discovery.state)) {
          await setState(
            tx,
            w,
            p,
            discovery.state === 'paused'
              ? 'paused'
              : discovery.checkpoint > 0
                ? 'deduplicating'
                : 'discovering',
            counts,
            {
              discovery: {
                state: discovery.state,
                done: counts.partitions_done,
                total: counts.partitions_total,
              },
            },
            p.warnings,
          );
          return;
        }
        if (discovery.state === 'cancelled') {
          await setState(tx, w, p, 'cancelled', counts, p.stages, p.warnings);
          return;
        }
        const [source] = await rows<{ inserted: number; errors: number }>(
          tx,
          sql`SELECT coalesce(sum(inserted),0)::int AS inserted,coalesce(sum(error_count),0)::int AS errors FROM discovery_source_runs WHERE workspace_id=${w} AND job_id=${p.discovery_job_id}`,
        );
        counts.new_unique = source?.inserted ?? 0;
        counts.discovery_failures = source?.errors ?? 0;
        if (discovery.state === 'failed' && !counts.discovered) {
          await setState(
            tx,
            w,
            p,
            'failed',
            counts,
            p.stages,
            discovery.warnings ?? [],
            'Discovery failed without usable results.',
          );
          return;
        }
      }
      const o = p.config.enrichment;
      if (!p.planned) {
        const locations = await selectLocations(tx, w, p),
          eligible = locations.filter(
            (l) => l.is_example === o.includeExamples && (!o.excludeCustomers || !l.is_customer),
          );
        counts.discovered = p.discovery_job_id
          ? counts.discovered
          : locations.filter((l) => l.is_example === o.includeExamples).length;
        counts.examples_skipped = locations.filter(
          (l) => l.is_example !== o.includeExamples,
        ).length;
        counts.customers_skipped = locations.filter(
          (l) => l.is_example === o.includeExamples && o.excludeCustomers && l.is_customer,
        ).length;
        counts.selection_limited = Math.max(0, eligible.length - o.maxLeads);
        const datasets = await rows(
          tx,
          sql`SELECT provider,content_hash FROM research_datasets WHERE workspace_id=${w} ORDER BY provider,id`,
        );
        for (const l of eligible.slice(0, o.maxLeads)) {
          const websiteCandidates = await rows<{ url: string }>(
            tx,
            sql`SELECT DISTINCT url FROM website_candidates WHERE workspace_id=${w} AND location_id=${l.id} AND state<>'rejected' ORDER BY url LIMIT 50`,
          );
          const inputHash = digest({
            identity: {
              id: l.id,
              name: l.name,
              website: l.website,
              phone: l.phone,
              address: l.address,
              city: l.city,
              state: l.state,
              isExample: l.is_example,
            },
            options: {
              providers: o.providers,
              requestedFields: o.requestedFields,
              maxPages: o.maxPages,
              maxRequests: o.maxRequests,
              website: o.website,
              verifyEmail: o.verifyEmail,
              phoneChecks: o.phoneChecks,
            },
            settings: p.config.settings,
            datasets,
            websiteCandidates,
            ...(p.config.meteredPolicy ? { meteredPolicy: p.config.meteredPolicy } : {}),
            version: 2,
          });
          await tx.execute(
            sql`INSERT INTO lead_research_targets(workspace_id,parent_id,location_id,input_hash) VALUES(${w},${p.id},${l.id},${inputHash}) ON CONFLICT DO NOTHING`,
          );
        }
        counts.eligible = Math.min(eligible.length, o.maxLeads);
        await tx.execute(
          sql`UPDATE lead_research_jobs SET planned=true WHERE workspace_id=${w} AND id=${p.id}`,
        );
      }
      let targets = await loadTargets(tx, w, p.id);
      for (const t of targets.filter((t) => t.state === 'pending')) {
        if (o.retryMissing) continue;
        const [old] = await rows<{ id: string; batch_id: string; state: string }>(
          tx,
          sql`SELECT j.id,j.batch_id,j.state FROM lead_research_targets t JOIN enrichment_jobs j ON j.id=t.enrichment_job_id AND j.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.location_id=${t.location_id} AND t.input_hash=${t.input_hash} AND t.parent_id<>${p.id} AND t.created_at>now()-interval '7 days' AND j.state NOT IN('failed','cancelled') ORDER BY t.created_at DESC LIMIT 1`,
        );
        if (old) {
          await tx.execute(
            sql`UPDATE lead_research_targets SET enrichment_job_id=${old.id},batch_id=${old.batch_id},reused=true,state='linked' WHERE workspace_id=${w} AND parent_id=${p.id} AND location_id=${t.location_id}`,
          );
          if (old.state === 'paused') {
            await tx.execute(
              sql`SELECT id FROM enrichment_batches WHERE workspace_id=${w} AND id=${old.batch_id} FOR UPDATE`,
            );
            await tx.execute(
              sql`UPDATE enrichment_jobs SET state='queued',lease_token=NULL,lease_until=NULL WHERE workspace_id=${w} AND id=${old.id} AND state='paused'`,
            );
            await tx.execute(
              sql`UPDATE enrichment_batches SET state='queued',updated_at=now() WHERE workspace_id=${w} AND id=${old.batch_id} AND state='paused'`,
            );
            await tx.execute(
              sql`INSERT INTO enrichment_outbox(id,workspace_id,batch_id) VALUES(${randomUUID()},${w},${old.batch_id})`,
            );
          }
        }
      }
      targets = await loadTargets(tx, w, p.id);
      const [usage] = await rows<{ requests: number }>(
        tx,
        sql`SELECT coalesce(sum(b.requests),0)::int AS requests FROM enrichment_batches b WHERE b.workspace_id=${w} AND b.id IN(SELECT t.batch_id FROM lead_research_targets t WHERE t.workspace_id=${w} AND t.parent_id=${p.id} AND t.reused=false)`,
      );
      counts.requests = usage?.requests ?? 0;
      const active = targets.some(
        (t) => t.state === 'linked' && !finalChild.includes(t.job_state ?? ''),
      );
      const pending = targets.filter((t) => t.state === 'pending');
      if (!active && pending.length) {
        const remaining = o.maxRequests - counts.requests;
        if (remaining < 2)
          await tx.execute(
            sql`UPDATE lead_research_targets SET state='skipped_budget' WHERE workspace_id=${w} AND parent_id=${p.id} AND state='pending'`,
          );
        else {
          const selected = pending.slice(0, o.batchSize);
          const request = EnrichmentRequest.parse({
            locationIds: selected.map((t) => t.location_id),
            mode: p.config.selection?.scope === 'verification' ? 'verify' : 'all',
            maxLeads: selected.length,
            maxPages: o.maxPages,
            maxRequests: remaining,
            providers: o.providers,
            sourceSelection: o.providers,
            fullResearch: true,
            researchSettings: p.config.settings,
            requestedFields: o.requestedFields,
            phoneChecks: o.phoneChecks,
            retryMissing: o.retryMissing,
          });
          const batch = await createEnrichmentBatch(
            tx,
            p.requested_by,
            w,
            request,
            'pipeline-' + p.id + '-' + selected[0].location_id,
          );
          for (const t of selected) {
            const [j] = await rows<{ id: string }>(
              tx,
              sql`SELECT id FROM enrichment_jobs WHERE workspace_id=${w} AND batch_id=${batch.id} AND location_id=${t.location_id}`,
            );
            if (!j) throw new AppError('CHILD_MISSING', 'Enrichment item was not created.', 500);
            await tx.execute(
              sql`UPDATE lead_research_targets SET batch_id=${batch.id},enrichment_job_id=${j.id},state='linked' WHERE workspace_id=${w} AND parent_id=${p.id} AND location_id=${t.location_id}`,
            );
          }
        }
        targets = await loadTargets(tx, w, p.id);
      }
      Object.assign(counts, await contactMetrics(tx, w, p.id, p.config.settings));
      counts.eligible = targets.length;
      counts.enriched = targets.filter(
        (t) =>
          finalChild.includes(t.job_state ?? '') &&
          !['failed', 'cancelled'].includes(t.job_state ?? ''),
      ).length;
      counts.reused = targets.filter((t) => t.reused).length;
      counts.child_failures = targets.filter((t) => t.job_state === 'failed').length;
      const [failures] = await rows<{ count: number; source_count: number }>(
        tx,
        sql`SELECT count(*) FILTER(WHERE j.state='failed' OR EXISTS(SELECT 1 FROM research_site_attempts s WHERE s.workspace_id=${w} AND s.job_id=j.id AND s.failure_category<>'none') OR EXISTS(SELECT 1 FROM research_provider_runs r WHERE r.workspace_id=${w} AND r.job_id=j.id AND r.state='failed'))::int AS count,(SELECT count(*)::int FROM research_provider_runs r WHERE r.workspace_id=${w} AND r.state='failed' AND r.job_id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})) AS source_count FROM enrichment_jobs j WHERE j.workspace_id=${w} AND j.id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})`,
      );
      counts.research_failures = failures?.count ?? 0;
      counts.source_failures = (counts.discovery_failures ?? 0) + (failures?.source_count ?? 0);
      counts.skipped_budget = targets.filter((t) => t.state === 'skipped_budget').length;
      const skipped = await rows<{ provider: string }>(
        tx,
        sql`SELECT DISTINCT provider FROM research_provider_runs WHERE workspace_id=${w} AND state='unconfigured' AND job_id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})`,
      );
      const unconfigured = [
        ...new Set([...p.config.unconfigured, ...skipped.map((s) => s.provider)]),
      ];
      counts.unconfigured_sources = unconfigured.length;
      const [recovery] = await rows<{ pending: number; corrected: number; recovered: number }>(
        tx,
        sql`SELECT (SELECT count(*)::int FROM lead_review_items r WHERE r.workspace_id=${w} AND r.state='pending' AND r.location_id IN(SELECT location_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})) AS pending,(SELECT count(*)::int FROM lead_corrections c WHERE c.workspace_id=${w} AND c.field='website' AND c.location_id IN(SELECT location_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})) AS corrected,(SELECT coalesce(sum((r.result->>'usableRecovered')::int),0)::int FROM research_provider_runs r WHERE r.workspace_id=${w} AND r.provider='website-resolution' AND r.job_id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})) AS recovered`,
      );
      counts.pending_reviews = recovery?.pending ?? 0;
      counts.websites_corrected = recovery?.corrected ?? 0;
      counts.usable_websites_recovered = recovery?.recovered ?? 0;
      const [meteredUsage] = await rows<{ reserved: number; unreconciled: number }>(
        tx,
        sql`SELECT coalesce(sum(estimate_cents),0)::int AS reserved,count(*) FILTER(WHERE actual_cents IS NULL)::int AS unreconciled FROM metered_requests WHERE workspace_id=${w} AND job_id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id})`,
      );
      counts.metered_reserved_cents = meteredUsage.reserved;
      counts.metered_unreconciled = meteredUsage.unreconciled;
      const unfinished = targets.some(
        (t) =>
          t.state === 'pending' ||
          (t.state === 'linked' && !finalChild.includes(t.job_state ?? '')),
      );
      const stages = {
        discovery: {
          state: p.discovery_job_id
            ? discovery?.coverage_partial
              ? 'partial'
              : 'completed'
            : 'reused',
          done: counts.partitions_done ?? 0,
          total: counts.partitions_total ?? 0,
        },
        deduplication: {
          state: 'completed',
          done: counts.discovered ?? 0,
          total: counts.discovered ?? 0,
        },
        enrichment: {
          state: unfinished ? 'running' : counts.child_failures ? 'partial' : 'completed',
          done: targets.filter((t) => ['verifying', 'scoring', 'finished'].includes(t.stage ?? ''))
            .length,
          total: targets.length,
        },
        verification: {
          state:
            o.verifyEmail && o.providers?.includes('verification')
              ? unfinished
                ? 'running'
                : counts.child_failures
                  ? 'partial'
                  : 'completed'
              : 'not_requested',
          done: targets.filter((t) => ['scoring', 'finished'].includes(t.stage ?? '')).length,
          total: targets.length,
        },
        scoring: {
          state: unfinished ? 'running' : counts.child_failures ? 'partial' : 'completed',
          done: targets.filter((t) => t.stage === 'finished').length,
          total: targets.length,
        },
      };
      const warnings = [
        ...unconfigured.map((id) => id + ': unconfigured; skipped without provider calls.'),
        ...(discovery?.warnings ?? []),
      ];
      if (counts.examples_skipped)
        warnings.push(
          counts.examples_skipped + ' records excluded by the selected real/EXAMPLE origin.',
        );
      if (counts.customers_skipped)
        warnings.push(counts.customers_skipped + ' saved customers excluded from enrichment.');
      if (counts.selection_limited || counts.skipped_budget)
        warnings.push(
          'Research selection or request budget reached; outstanding leads remain visible.',
        );
      const review =
        (!!counts.pending_reviews && !counts.skipped_budget && !counts.selection_limited) ||
        !!counts.category_reviews ||
        targets.some(
          (t) =>
            t.profile_status === 'human_review_required' ||
            Object.values(t.fields ?? {}).some((f) => f.state === 'human_review_required'),
        );
      const partial =
        targets.some((t) =>
          ['partially_completed', 'failed', 'cancelled'].includes(t.job_state ?? ''),
        ) ||
        !!discovery?.coverage_partial ||
        !!counts.selection_limited ||
        !!counts.skipped_budget ||
        !!counts.examples_skipped;
      const stage = targets.some((t) => t.job_state === 'running' && t.stage === 'verifying')
        ? 'verifying'
        : targets.some((t) => t.job_state === 'running' && t.stage === 'scoring')
          ? 'scoring'
          : 'enriching';
      const state = unfinished
        ? stage
        : counts.child_failures === targets.length && targets.length > 0
          ? 'failed'
          : review
            ? 'awaiting_review'
            : partial
              ? 'partially_completed'
              : 'research_completed';
      await setState(tx, w, p, state, counts, stages, warnings);
    } catch (error) {
      if (error instanceof AppError && error.code === 'WORKSPACE_FORBIDDEN') {
        await tx.execute(
          sql`SELECT b.id FROM enrichment_batches b WHERE b.workspace_id=${w} AND b.id IN(SELECT batch_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id}) ORDER BY b.id FOR UPDATE OF b`,
        );
        await tx.execute(
          sql`UPDATE enrichment_jobs j SET state='cancelled',lease_token=NULL,lease_until=NULL WHERE j.workspace_id=${w} AND j.state IN('queued','running','paused') AND j.id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id}) AND NOT EXISTS(SELECT 1 FROM lead_research_targets t JOIN lead_research_jobs other ON other.id=t.parent_id AND other.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.enrichment_job_id=j.id AND t.parent_id<>${p.id} AND other.state IN('created','discovering','deduplicating','enriching','verifying','scoring','paused'))`,
        );
        await tx.execute(
          sql`UPDATE enrichment_batches b SET state='cancelled' WHERE b.workspace_id=${w} AND b.id IN(SELECT batch_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${p.id}) AND b.state IN('queued','running','paused') AND NOT EXISTS(SELECT 1 FROM enrichment_jobs j WHERE j.workspace_id=${w} AND j.batch_id=b.id AND j.state IN('queued','running','paused'))`,
        );
        await setState(tx, w, p, 'failed', p.counts, p.stages, p.warnings, error.message);
        return;
      }
      throw error;
    }
  });
}
async function loadTargets(tx: Executor, w: string, id: string) {
  return rows<Target>(
    tx,
    sql`SELECT t.*,j.state AS job_state,j.stage,p.fields,p.status AS profile_status FROM lead_research_targets t LEFT JOIN enrichment_jobs j ON j.id=t.enrichment_job_id AND j.workspace_id=t.workspace_id LEFT JOIN research_profiles p ON p.location_id=t.location_id AND p.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.parent_id=${id} ORDER BY t.created_at,t.location_id`,
  );
}
async function contactMetrics(tx: Executor, w: string, id: string, settings: ResearchSettings) {
  const [m] = await rows<Record<string, number>>(
    tx,
    sql`SELECT
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.workspace_id=c.workspace_id AND e.contact_id=c.id WHERE c.workspace_id=${w} AND c.location_id=t.location_id AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.association='business' AND e.business_confidence>=${settings.thresholds.business_email} AND e.email_business_confidence>=${settings.thresholds.business_email} AND e.deliverability<>'invalid'))::int AS business_emails,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${w} AND c.location_id=t.location_id AND c.review_status<>'rejected' AND c.role='owner' AND c.name IS NOT NULL AND c.identity_confidence>=${settings.thresholds.owner} AND c.role_confidence>=${settings.thresholds.owner}))::int AS owners,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${w} AND c.location_id=t.location_id AND c.review_status<>'rejected' AND c.role='buyer' AND c.name IS NOT NULL AND c.identity_confidence>=${settings.thresholds.buyer} AND c.role_confidence>=${settings.thresholds.buyer}))::int AS buyers,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.workspace_id=c.workspace_id AND e.contact_id=c.id WHERE c.workspace_id=${w} AND c.location_id=t.location_id AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.association='person' AND e.person_confidence>=85 AND e.contact_confidence>=85 AND e.deliverability='deliverable'))::int AS verified_person_emails,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM source_records sr WHERE sr.workspace_id=${w} AND sr.location_id=t.location_id AND NOT EXISTS(SELECT 1 FROM lead_corrections lc WHERE lc.workspace_id=${w} AND lc.location_id=t.location_id AND lc.field='category') AND (SELECT so.evidence->'categoryMatch'->>'reviewRequired' FROM source_observations so WHERE so.workspace_id=${w} AND so.source_record_id=sr.id ORDER BY so.created_at DESC,so.id DESC LIMIT 1)='true'))::int AS category_reviews,
 count(*) FILTER(WHERE (l.email IS NULL OR EXISTS(SELECT 1 FROM contacts cx JOIN contact_emails ex ON ex.contact_id=cx.id AND ex.workspace_id=cx.workspace_id WHERE cx.workspace_id=${w} AND cx.location_id=l.id AND ex.email=l.email AND ex.review_status='rejected')) AND NOT EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.workspace_id=c.workspace_id AND e.contact_id=c.id WHERE c.workspace_id=${w} AND c.location_id=t.location_id AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability<>'invalid'))::int AS missing_email,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.workspace_id=c.workspace_id AND e.contact_id=c.id WHERE c.workspace_id=${w} AND c.location_id=t.location_id AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability='unknown'))::int AS verification_pending
 FROM lead_research_targets t JOIN store_locations l ON l.id=t.location_id AND l.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.parent_id=${id}`,
  );
  return m ?? {};
}
export async function reconcilePipelines(db: Database) {
  const workspaces = await db.orm.select({ id: schema.workspaces.id }).from(schema.workspaces);
  for (const w of workspaces) {
    const jobs = await scoped(db, w.id, (tx) =>
      rows<{ id: string }>(
        tx,
        sql`SELECT id FROM lead_research_jobs WHERE workspace_id=${w.id} AND state IN('created','discovering','deduplicating','enriching','verifying','scoring') ORDER BY updated_at,id LIMIT 10`,
      ),
    );
    for (const j of jobs) {
      try {
        await reconcileOne(db, w.id, j.id);
      } catch (error) {
        await scoped(db, w.id, async (tx) => {
          await workspaceLock(tx, w.id);
          const [parent] = await rows<Parent>(
            tx,
            sql`SELECT * FROM lead_research_jobs WHERE workspace_id=${w.id} AND id=${j.id} FOR UPDATE`,
          );
          if (
            parent &&
            PIPELINE_ACTIVE.includes(parent.state as (typeof PIPELINE_ACTIVE)[number])
          ) {
            await setState(
              tx,
              w.id,
              parent,
              'failed',
              parent.counts,
              parent.stages,
              parent.warnings,
              error instanceof AppError
                ? error.message
                : 'Research coordination failed; inspect the workspace audit.',
            );
            await researchAudit(tx, w.id, parent.requested_by, 'pipeline.failed', parent.id, {
              message: error instanceof Error ? error.message : 'Coordination failed',
            });
          }
        });
      }
    }
  }
}
export class PipelineService {
  private business: BusinessService;
  constructor(private db: Database) {
    this.business = new BusinessService(db);
  }
  async createBackfill(actor: string, w: string, input: unknown, key: string) {
    await this.business.authorize(actor, w, 'enrichment:manage');
    const config = BackfillRequest.parse(input);
    if (!/^[a-zA-Z0-9-]{8,150}$/.test(key))
      throw new AppError('IDEMPOTENCY_REQUIRED', 'Provide an idempotency key.');
    return scoped(this.db, w, async (tx) => {
      await workspaceLock(tx, w);
      const [workspace] = await rows<{ enabled_modules: string[] }>(
        tx,
        sql`SELECT enabled_modules FROM workspaces WHERE id=${w}`,
      );
      if (!workspace?.enabled_modules.includes('lead-engine'))
        throw new AppError(
          'MODULE_DISABLED',
          'Lead research is unavailable in this workspace.',
          422,
        );
      const [old] = await rows<{ id: string; config: Parent['config']; name: string }>(
        tx,
        sql`SELECT id,config,name FROM lead_research_jobs WHERE workspace_id=${w} AND idempotency_key=${key}`,
      );
      if (old) {
        if (canonicalJson(old.config.request) !== canonicalJson(config))
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'Key was used with another research selection.',
            409,
          );
        return { id: old.id };
      }
      if (config.locationIds) {
        const found = await rows<{ id: string }>(
          tx,
          sql`SELECT id FROM store_locations WHERE workspace_id=${w} AND id IN(SELECT jsonb_array_elements_text(${JSON.stringify(config.locationIds)}::jsonb))`,
        );
        if (found.length !== new Set(config.locationIds).size)
          throw new AppError(
            'LOCATION_UNAVAILABLE',
            'A selected location is outside this workspace.',
            403,
          );
      }
      const id = await insertPipeline(
        tx,
        w,
        actor,
        {
          name: config.name,
          kind: 'backfill',
          enrichment: config.enrichment,
          selection: {
            scope: config.scope,
            locationIds: config.locationIds,
            searchId: config.searchId,
          },
          request: config,
        },
        key,
      );
      return { id };
    });
  }
  async list(actor: string, w: string) {
    await this.business.authorize(actor, w);
    return scoped(this.db, w, (tx) =>
      rows<PipelineJob>(
        tx,
        sql`SELECT id,discovery_job_id,name,kind,state,config,counts,stages,warnings,requests,cost_cents,error,created_at,updated_at FROM lead_research_jobs WHERE workspace_id=${w} ORDER BY created_at DESC LIMIT 200`,
      ),
    );
  }
  async dashboard(actor: string, w: string): Promise<Record<string, number>> {
    await this.business.authorize(actor, w);
    return scoped(this.db, w, async (tx) => {
      const [metrics] = await rows<Record<string, number>>(
        tx,
        sql`SELECT count(*)::int AS businesses,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM research_profiles p WHERE p.workspace_id=${w} AND p.location_id=l.id AND p.last_researched IS NOT NULL))::int AS enriched,
 count(*) FILTER(WHERE (l.email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${w} AND c.location_id=l.id AND e.email=l.email AND e.review_status='rejected')) OR EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${w} AND c.location_id=l.id AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.deliverability<>'invalid'))::int AS business_emails,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${w} AND c.location_id=l.id AND c.name IS NOT NULL AND c.role='owner' AND c.identity_confidence>=85 AND c.role_confidence>=85 AND c.review_status<>'rejected'))::int AS owners,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c WHERE c.workspace_id=${w} AND c.location_id=l.id AND c.name IS NOT NULL AND c.role='buyer' AND c.identity_confidence>=85 AND c.role_confidence>=85 AND c.review_status<>'rejected'))::int AS buyers,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${w} AND c.location_id=l.id AND c.review_status<>'rejected' AND e.review_status<>'rejected' AND e.association='person' AND e.person_confidence>=85 AND e.contact_confidence>=85 AND e.deliverability='deliverable'))::int AS verified_person_emails,
 count(*) FILTER(WHERE EXISTS(SELECT 1 FROM research_site_attempts s WHERE s.workspace_id=${w} AND s.location_id=l.id AND s.failure_category<>'none') OR EXISTS(SELECT 1 FROM enrichment_jobs j WHERE j.workspace_id=${w} AND j.location_id=l.id AND j.state='failed'))::int AS research_failures
 FROM store_locations l WHERE l.workspace_id=${w} AND l.merged_into_id IS NULL AND l.is_example=false`,
      );
      const [latest] = await rows<{ new_unique: number }>(
        tx,
        sql`SELECT coalesce((counts->>'new_unique')::int,0) AS new_unique FROM lead_research_jobs WHERE workspace_id=${w} AND kind='discovery' AND config->'enrichment'->>'includeExamples'='false' AND coalesce(config->>'exampleDiscovery','false')='false' ORDER BY created_at DESC LIMIT 1`,
      );
      const [source] = await rows<{ count: number }>(
        tx,
        sql`SELECT count(*)::int AS count FROM jsonb_array_elements_text(coalesce((SELECT settings->'enabled' FROM research_settings WHERE workspace_id=${w}),'["website","identity","licensing","directory","verification"]'::jsonb)) AS enabled(provider) WHERE enabled.provider NOT IN('website','verification') AND NOT EXISTS(SELECT 1 FROM research_datasets d JOIN research_dataset_records r ON r.dataset_id=d.id AND r.workspace_id=d.workspace_id WHERE d.workspace_id=${w} AND d.provider=enabled.provider AND coalesce(r.record->>'isExample','false')='false')`,
      );
      return {
        ...metrics,
        missing_email: (metrics?.businesses ?? 0) - (metrics?.business_emails ?? 0),
        new_unique: latest?.new_unique ?? 0,
        unconfigured_sources: source?.count ?? 0,
        cost_cents: 0,
      };
    });
  }
  async detail(actor: string, w: string, id: string) {
    await this.business.authorize(actor, w);
    return scoped(this.db, w, async (tx) => {
      const [job] = await rows(
        tx,
        sql`SELECT id,name,state,counts,stages,warnings FROM lead_research_jobs WHERE workspace_id=${w} AND id=${id}`,
      );
      if (!job) throw new AppError('NOT_FOUND', 'Research workflow not found.', 404);
      const leads = await rows(
        tx,
        sql`SELECT t.location_id,t.enrichment_job_id,t.reused,t.state,l.name,l.is_example,l.email,p.status,p.fields,j.state AS job_state,j.stage,(SELECT r.state FROM research_provider_runs r WHERE r.workspace_id=${w} AND r.job_id=j.id AND r.provider='website' ORDER BY r.started_at DESC LIMIT 1) AS website_status FROM lead_research_targets t JOIN store_locations l ON l.id=t.location_id AND l.workspace_id=t.workspace_id LEFT JOIN enrichment_jobs j ON j.id=t.enrichment_job_id AND j.workspace_id=t.workspace_id LEFT JOIN research_profiles p ON p.location_id=t.location_id AND p.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.parent_id=${id} ORDER BY l.name LIMIT 500`,
      );
      return { job, leads };
    });
  }
  async commandByDiscovery(actor: string, w: string, id: string, action: string) {
    await this.business.authorize(actor, w, 'jobs:manage');
    const [parent] = await scoped(this.db, w, (tx) =>
      rows<{ id: string }>(
        tx,
        sql`SELECT id FROM lead_research_jobs WHERE workspace_id=${w} AND discovery_job_id=${id}`,
      ),
    );
    if (!parent) return this.business.command(actor, w, id, action);
    return this.command(actor, w, parent.id, action);
  }
  async command(actor: string, w: string, id: string, action: string) {
    await this.business.authorize(actor, w, 'jobs:manage');
    await this.business.authorize(actor, w, 'enrichment:manage');
    return scoped(this.db, w, async (tx) => {
      await workspaceLock(tx, w);
      const [p] = await rows<Parent>(
        tx,
        sql`SELECT * FROM lead_research_jobs WHERE workspace_id=${w} AND id=${id} FOR UPDATE`,
      );
      if (!p) throw new AppError('NOT_FOUND', 'Research workflow not found.', 404);
      const allowed: Record<string, string[]> = {
        pause: [...PIPELINE_ACTIVE],
        resume: ['paused'],
        cancel: [...PIPELINE_ACTIVE, 'paused'],
        retry: ['failed', 'partially_completed', 'awaiting_review'],
      };
      if (!allowed[action]?.includes(p.state))
        throw new AppError('INVALID_TRANSITION', 'This parent action is unavailable.', 409);
      if (p.discovery_job_id) {
        const [d] = await rows<{ state: string; coverage_partial: boolean }>(
          tx,
          sql`SELECT state,coverage_partial FROM discovery_jobs WHERE workspace_id=${w} AND id=${p.discovery_job_id}`,
        );
        if (
          d &&
          ((action === 'pause' && ['queued', 'running'].includes(d.state)) ||
            (action === 'cancel' && ['queued', 'running', 'paused'].includes(d.state)) ||
            (action === 'resume' && d.state === 'paused') ||
            (action === 'retry' &&
              (d.state === 'failed' || (d.state === 'completed' && d.coverage_partial))))
        )
          await commandDiscoveryJob(tx, actor, w, p.discovery_job_id, action);
      }
      const batches = await rows<{ id: string; state: string }>(
        tx,
        sql`SELECT b.id,b.state FROM enrichment_batches b WHERE b.workspace_id=${w} AND b.id IN(SELECT batch_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${id}) ORDER BY b.id FOR UPDATE OF b`,
      );
      for (const b of batches) {
        if (['pause', 'cancel'].includes(action)) {
          await tx.execute(
            sql`UPDATE enrichment_jobs j SET state=CASE WHEN EXISTS(SELECT 1 FROM lead_research_targets t JOIN lead_research_jobs other ON other.id=t.parent_id AND other.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.enrichment_job_id=j.id AND t.parent_id<>${id} AND other.state='paused') THEN 'paused' ELSE ${action === 'pause' ? 'paused' : 'cancelled'} END,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE j.workspace_id=${w} AND j.batch_id=${b.id} AND j.state IN('queued','running','paused') AND j.id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${id}) AND NOT EXISTS(SELECT 1 FROM lead_research_targets t JOIN lead_research_jobs other ON other.id=t.parent_id AND other.workspace_id=t.workspace_id WHERE t.workspace_id=${w} AND t.enrichment_job_id=j.id AND t.parent_id<>${id} AND other.state IN('created','discovering','deduplicating','enriching','verifying','scoring'))`,
          );
          const jobs = await rows<{ state: string }>(
            tx,
            sql`SELECT state FROM enrichment_jobs WHERE workspace_id=${w} AND batch_id=${b.id}`,
          );
          if (
            !jobs.some((j) => ['queued', 'running'].includes(j.state)) &&
            ['queued', 'running', 'paused'].includes(b.state)
          ) {
            const next = jobs.some((j) => j.state === 'paused')
              ? 'paused'
              : action === 'cancel'
                ? 'cancelled'
                : 'paused';
            await tx.execute(
              sql`UPDATE enrichment_batches SET state=${next},updated_at=now() WHERE workspace_id=${w} AND id=${b.id}`,
            );
          }
        } else if (action === 'resume') {
          await tx.execute(
            sql`UPDATE enrichment_jobs SET state='queued',lease_token=NULL,lease_until=NULL WHERE workspace_id=${w} AND batch_id=${b.id} AND state='paused' AND id IN(SELECT enrichment_job_id FROM lead_research_targets WHERE workspace_id=${w} AND parent_id=${id})`,
          );
          await tx.execute(
            sql`UPDATE enrichment_batches SET state='queued',updated_at=now() WHERE workspace_id=${w} AND id=${b.id} AND state='paused'`,
          );
          await tx.execute(
            sql`INSERT INTO enrichment_outbox(id,workspace_id,batch_id) VALUES(${randomUUID()},${w},${b.id})`,
          );
        } else if (action === 'retry' && ['failed', 'partially_completed'].includes(b.state))
          await commandEnrichmentBatch(tx, actor, w, b.id, action);
      }
      if (action === 'retry' && p.discovery_job_id)
        await tx.execute(
          sql`UPDATE lead_research_jobs SET planned=false WHERE workspace_id=${w} AND id=${id}`,
        );
      await setState(
        tx,
        w,
        p,
        action === 'pause' ? 'paused' : action === 'cancel' ? 'cancelled' : 'created',
        p.counts,
        p.stages,
        p.warnings,
      );
      await researchAudit(tx, w, actor, 'pipeline.' + action, id, {});
      return { ok: true };
    });
  }
}
