import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ResearchSettings, PAID_RESEARCH, AppError } from '@businessos/core';
import {
  providerDefinitions,
  publicSourceRegistry,
  parseResearchDataset,
} from '@businessos/providers';
import { rows, scoped, sql, type Database } from '@businessos/db';
import { BusinessService } from '../service';
import { digest, researchAudit } from './store';
import { availableMetered } from './metered-service';
export async function storedResearchSettings(db: Database, workspaceId: string) {
  return scoped(db, workspaceId, async (tx) => {
    const [row] = await rows<{ settings: unknown; revision: number }>(
      tx,
      sql`SELECT settings,revision FROM research_settings WHERE workspace_id=${workspaceId}`,
    );
    return { settings: ResearchSettings.parse(row?.settings ?? {}), revision: row?.revision ?? 0 };
  });
}
export class CoverageService {
  private business: BusinessService;
  constructor(private db: Database) {
    this.business = new BusinessService(db);
  }
  async settings(actor: string, workspaceId: string) {
    await this.business.authorize(actor, workspaceId);
    const stored = await storedResearchSettings(this.db, workspaceId);
    const metered = await scoped(this.db, workspaceId, (tx) => availableMetered(tx, workspaceId));
    const counts = await scoped(this.db, workspaceId, (tx) =>
      rows<{ provider: string; count: number }>(
        tx,
        sql`SELECT d.provider,count(r.id)::int AS count FROM research_datasets d JOIN research_dataset_records r ON r.dataset_id=d.id AND r.workspace_id=d.workspace_id WHERE d.workspace_id=${workspaceId} GROUP BY d.provider`,
      ),
    );
    return {
      ...stored,
      providers: providerDefinitions.map((p) => ({
        ...p,
        enabled: stored.settings.enabled.includes(p.id),
        meteredReady: metered.some((m) => m.provider === p.id),
        configured:
          p.id === 'website' ||
          p.id === 'verification' ||
          counts.some((c) => c.provider === p.id && c.count > 0) ||
          metered.some((m) => m.provider === p.id),
        credentialsConfigured:
          !!process.env[
            (
              {
                search: 'SERPAPI_API_KEY',
                'data-axle': 'DATA_AXLE_API_KEY',
                'people-data-labs': 'PEOPLE_DATA_LABS_API_KEY',
              } as Record<string, string>
            )[p.id] ?? p.id.toUpperCase() + '_API_KEY'
          ],
        records: counts.find((c) => c.provider === p.id)?.count ?? 0,
      })),
      registry: publicSourceRegistry,
    };
  }
  async configure(actor: string, workspaceId: string, input: unknown) {
    await this.business.authorize(actor, workspaceId, 'sources:manage');
    const v = z
      .object({ settings: ResearchSettings, revision: z.number().int().min(0) })
      .parse(input);
    const enabledMetered = await scoped(this.db, workspaceId, (tx) =>
      rows<{ provider: string }>(
        tx,
        sql`SELECT provider FROM metered_provider_settings WHERE workspace_id=${workspaceId} AND enabled=true`,
      ),
    );
    if (
      v.settings.enabled.some(
        (id) => PAID_RESEARCH.has(id) && !enabledMetered.some((m) => m.provider === id),
      )
    )
      throw new AppError(
        'PAID_EXECUTION_DISABLED',
        'Paid search and commercial calls remain disabled in Phase 4. Credentials or settings cannot enable them.',
        422,
      );
    return scoped(this.db, workspaceId, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId + ':research-settings'}))`,
      );
      const [row] = await rows<{ revision: number }>(
        tx,
        sql`SELECT revision FROM research_settings WHERE workspace_id=${workspaceId} FOR UPDATE`,
      );
      if ((row?.revision ?? 0) !== v.revision)
        throw new AppError(
          'SETTINGS_CONFLICT',
          'Research settings changed; reload before saving.',
          409,
        );
      await tx.execute(
        sql`INSERT INTO research_settings(workspace_id,settings,revision,updated_by) VALUES(${workspaceId},${JSON.stringify(v.settings)}::jsonb,1,${actor}) ON CONFLICT(workspace_id) DO UPDATE SET settings=excluded.settings,revision=research_settings.revision+1,updated_by=excluded.updated_by,updated_at=now()`,
      );
      await researchAudit(tx, workspaceId, actor, 'research.settings.updated', workspaceId, v);
      return { ok: true };
    });
  }
  async import(actor: string, workspaceId: string, input: unknown) {
    await this.business.authorize(actor, workspaceId, 'sources:manage');
    const { config, records } = parseResearchDataset(input),
      hash = digest({ sourceUrl: config.sourceUrl, license: config.license, records });
    return scoped(this.db, workspaceId, async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${workspaceId + ':research-import'}))`,
      );
      const [existing] = await rows<{ id: string; record_count: number }>(
        tx,
        sql`SELECT id,record_count FROM research_datasets WHERE workspace_id=${workspaceId} AND provider=${config.provider} AND content_hash=${hash}`,
      );
      if (existing) return { id: existing.id, count: existing.record_count, cached: true };
      const id = randomUUID();
      await tx.execute(
        sql`INSERT INTO research_datasets(id,workspace_id,provider,source_name,source_url,license,content_hash,record_count,imported_by) VALUES(${id},${workspaceId},${config.provider},${config.sourceName},${config.sourceUrl},${config.license},${hash},${records.length},${actor})`,
      );
      for (const record of records)
        await tx.execute(
          sql`INSERT INTO research_dataset_records(id,workspace_id,dataset_id,external_id,state,record) VALUES(${randomUUID()},${workspaceId},${id},${record.id},${record.state},${JSON.stringify(record)}::jsonb)`,
        );
      await researchAudit(tx, workspaceId, actor, 'research.dataset.imported', id, {
        provider: config.provider,
        count: records.length,
        sourceName: config.sourceName,
        sourceUrl: config.sourceUrl,
        license: config.license,
        accessReviewed: true,
      });
      return { id, count: records.length, cached: false };
    });
  }
  async report(actor: string, workspaceId: string, locationId?: string) {
    await this.business.authorize(actor, workspaceId);
    return scoped(this.db, workspaceId, async (tx) => {
      const metrics = await rows<Record<string, number>>(
        tx,
        sql`SELECT count(*)::int AS researched,count(*) FILTER(WHERE p.last_researched IS NOT NULL)::int AS attempted,count(*) FILTER(WHERE p.fields::text LIKE '%awaiting_provider_configuration%')::int AS awaiting_configuration,count(*) FILTER(WHERE p.fields::text LIKE '%human_review_required%')::int AS review_required,(SELECT count(*)::int FROM research_site_attempts s WHERE s.workspace_id=${workspaceId} AND s.failure_category<>'none') AS source_failures,(SELECT count(*)::int FROM research_contact_contributions c WHERE c.workspace_id=${workspaceId} AND c.kind='email' AND EXISTS(SELECT 1 FROM contact_emails em JOIN contacts person ON person.id=em.contact_id AND person.workspace_id=em.workspace_id WHERE em.workspace_id=${workspaceId} AND em.email=c.normalized_value AND em.association IN ('business','person') AND em.review_status<>'rejected' AND person.review_status<>'rejected' AND em.deliverability<>'invalid')) AS unique_emails,(SELECT count(DISTINCT c.location_id)::int FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND c.name IS NOT NULL AND e.association='person' AND c.review_status<>'rejected' AND e.review_status<>'rejected') AS person_email_businesses,(SELECT count(DISTINCT c.location_id)::int FROM contacts c JOIN contact_emails e ON e.contact_id=c.id AND e.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND e.deliverability='unknown' AND e.review_status<>'rejected') AS pending_verification FROM research_profiles p WHERE p.workspace_id=${workspaceId}`,
      );
      const performance = await rows(
        tx,
        sql`SELECT provider,count(*)::int AS attempts,count(*) FILTER(WHERE state IN ('success','cached','completed'))::int AS successes,count(*) FILTER(WHERE state IN ('failed','blocked'))::int AS failures,max(finished_at) AS last_attempt,coalesce(sum(cost_cents),0)::int AS cost_cents,(SELECT count(*)::int FROM research_contact_contributions c WHERE c.workspace_id=${workspaceId} AND c.first_provider=r.provider AND c.kind IN ('email','person') AND (c.kind='person' OR EXISTS(SELECT 1 FROM contact_emails em JOIN contacts person ON person.id=em.contact_id AND person.workspace_id=em.workspace_id WHERE em.workspace_id=${workspaceId} AND em.email=c.normalized_value AND em.association IN ('business','person') AND em.review_status<>'rejected' AND person.review_status<>'rejected' AND em.deliverability<>'invalid'))) AS unique_contacts FROM research_provider_runs r WHERE r.workspace_id=${workspaceId} GROUP BY provider ORDER BY provider`,
      );
      const sites = await rows(
        tx,
        sql`SELECT s.*,l.name,l.state FROM research_site_attempts s JOIN store_locations l ON l.id=s.location_id AND l.workspace_id=s.workspace_id WHERE s.workspace_id=${workspaceId} AND (${!locationId} OR s.location_id=${locationId ?? ''}) ORDER BY s.observed_at DESC LIMIT 200`,
      );
      const entities = await rows(
        tx,
        sql`SELECT e.*,r.record,d.source_name,d.source_url,d.license FROM research_entity_links e JOIN research_dataset_records r ON r.id=e.record_id AND r.workspace_id=e.workspace_id JOIN research_datasets d ON d.id=r.dataset_id AND d.workspace_id=r.workspace_id WHERE e.workspace_id=${workspaceId} AND (${!locationId} OR e.location_id=${locationId ?? ''}) ORDER BY e.created_at DESC LIMIT 200`,
      );
      const fields = await rows(
        tx,
        sql`SELECT p.*,l.name,l.state,l.is_example FROM research_profiles p JOIN store_locations l ON l.id=p.location_id AND l.workspace_id=p.workspace_id WHERE p.workspace_id=${workspaceId} AND (${!locationId} OR p.location_id=${locationId ?? ''}) AND l.merged_into_id IS NULL ORDER BY p.last_researched DESC NULLS LAST LIMIT 500`,
      );
      const contributions = await rows(
        tx,
        sql`SELECT c.*,l.name,l.is_example FROM research_contact_contributions c JOIN store_locations l ON l.id=c.location_id AND l.workspace_id=c.workspace_id WHERE c.workspace_id=${workspaceId} AND (${!locationId} OR c.location_id=${locationId ?? ''}) ORDER BY c.created_at DESC LIMIT 500`,
      );
      return {
        metrics: metrics[0] ?? {},
        performance,
        sites,
        entities,
        fields,
        contributions,
        windows: { sites: 200, entities: 200, fields: 500, contributions: 500 },
      };
    });
  }
  async reviewLink(actor: string, workspaceId: string, input: unknown) {
    await this.business.authorize(actor, workspaceId, 'contacts:review');
    const v = z
      .object({
        id: z.string(),
        decision: z.enum(['matched', 'rejected']),
        note: z.string().min(5).max(1000),
      })
      .parse(input);
    return scoped(this.db, workspaceId, async (tx) => {
      const changed = await rows(
        tx,
        sql`UPDATE research_entity_links SET decision=${v.decision} WHERE workspace_id=${workspaceId} AND id=${v.id} RETURNING location_id`,
      );
      if (!changed.length) throw new AppError('NOT_FOUND', 'Identity review not found.', 404);
      await tx.execute(
        sql`UPDATE research_attempts SET retry_after=now() WHERE workspace_id=${workspaceId} AND location_id=${String(changed[0].location_id)} AND provider IN ('identity','licensing','directory','profile')`,
      );
      await researchAudit(
        tx,
        workspaceId,
        actor,
        'research.identity.reviewed',
        String(changed[0].location_id),
        v,
      );
      return { ok: true };
    });
  }
}
