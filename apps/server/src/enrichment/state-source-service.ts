import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { AppError, DatasetRecord } from '@businessos/core';
import { rows, scoped, sql, type Database } from '@businessos/db';
import {
  StateRecordImport,
  fetchNevadaSnapshot,
  nevadaDatasetRecord,
  parseNorthCarolina,
} from '@businessos/providers';
import { BusinessService } from '../service';
import { CoverageService } from './coverage-service';
import { researchAudit, digest } from './store';
type Snapshot = {
  id: string;
  source_url: string;
  publication_date: string;
  sha256: string;
  records: Record<string, string>[];
  metadata: Record<string, unknown>;
  created_at: string;
};
export class StateSourceService {
  private business: BusinessService;
  constructor(
    private db: Database,
    private nevada = fetchNevadaSnapshot,
    private fixtures = false,
  ) {
    this.business = new BusinessService(db);
  }
  async sources(actor: string, w: string) {
    await this.business.authorize(actor, w);
    return {
      sources: [
        {
          sourceId: 'nv-tobacco',
          state: 'NV',
          mode: 'official_download',
          url: 'https://tax.nv.gov/tax-types/cigarette-other-tobacco-products-tax/',
          available: true,
          coverage:
            'Published licensed tobacco-retailer listing, not a smoke-shop directory or current-status verification.',
        },
        {
          sourceId: 'nc-sos-authorized',
          state: 'NC',
          mode: 'authorized_file',
          url: 'https://www.sosnc.gov/online_services/data_subscriptions/about_the_data',
          available: false,
          reason:
            'No authorized subscription file configured. Restricted interactive/bulk interfaces are not scraped.',
        },
        {
          sourceId: 'nc-dor-authorized',
          state: 'NC',
          mode: 'authorized_file',
          url: 'https://www.ncdor.gov/taxes-forms/tobacco-tax',
          available: false,
          reason: 'No approved public bulk download identified; authorized file required.',
        },
      ],
      snapshots: await scoped(this.db, w, (tx) =>
        rows(
          tx,
          sql`SELECT id,source_id,source_url,publication_date,record_count,sha256,created_at FROM public_record_snapshots WHERE workspace_id=${w} ORDER BY created_at DESC LIMIT 50`,
        ),
      ),
    };
  }
  async import(
    actor: string,
    w: string,
    input: unknown,
  ): Promise<
    Record<string, unknown> & {
      id?: string;
      count: number;
      cached: boolean;
      nextCursor?: string | null;
    }
  > {
    await this.business.authorize(actor, w, 'sources:manage');
    const v = StateRecordImport.parse(input);
    if (v.sourceId !== 'nv-tobacco') {
      const parsed = parseNorthCarolina(v, this.fixtures);
      const [snapshot] = await scoped(this.db, w, (tx) =>
        rows<{ records: unknown[] }>(
          tx,
          sql`INSERT INTO public_record_snapshots(id,workspace_id,source_id,source_url,publication_date,sha256,record_count,records,metadata) VALUES(${randomUUID()},${w},${v.sourceId},${v.sourceUrl},${v.publicationDate}::date,${digest(v)},${parsed.records.length},${JSON.stringify(parsed.records)}::jsonb,${JSON.stringify({ license: v.license, mode: 'authorized-file' })}::jsonb) ON CONFLICT(workspace_id,source_id,sha256) DO UPDATE SET valid_until=now()+interval '1 day' RETURNING records`,
        ),
      );
      return new CoverageService(this.db).import(actor, w, {
        provider: v.sourceId === 'nc-sos-authorized' ? 'identity' : 'licensing',
        sourceName:
          (this.fixtures ? 'EXAMPLE ' : '') +
          (v.sourceId === 'nc-sos-authorized'
            ? 'NC SOS authorized business records'
            : 'NC DOR authorized licensing records'),
        sourceUrl: v.sourceUrl,
        license: v.license,
        accessReviewed: true,
        format: 'json',
        content: JSON.stringify(snapshot.records.map((r) => DatasetRecord.parse(r))),
      });
    }
    const scope = digest({
      city: v.city?.trim().toLowerCase() ?? '',
      names: v.names.map((n) => n.toLowerCase()).sort(),
    });
    let cursor: { snapshotId: string; offset: number; scope: string } | undefined;
    if (v.cursor) {
      try {
        cursor = z
          .object({
            snapshotId: z.string().uuid(),
            offset: z.number().int().nonnegative().max(10000),
            scope: z.string(),
          })
          .parse(JSON.parse(Buffer.from(v.cursor, 'base64url').toString('utf8')));
        if (cursor.scope !== scope) throw Error();
      } catch {
        throw new AppError(
          'CURSOR_INVALID',
          'State-source cursor is invalid or belongs to different filters.',
        );
      }
    }
    let [snapshot] = await scoped(this.db, w, (tx) =>
      rows<Snapshot>(
        tx,
        sql`SELECT * FROM public_record_snapshots WHERE workspace_id=${w} AND source_id='nv-tobacco' AND (${cursor ? true : false} AND id=${cursor?.snapshotId ?? ''} OR ${!cursor} AND valid_until>now()) ORDER BY created_at DESC LIMIT 1`,
      ),
    );
    if (cursor && !snapshot)
      throw new AppError(
        'CURSOR_INVALID',
        'Pinned source snapshot is unavailable in this workspace.',
        404,
      );
    let requests = 0;
    const cached = !!snapshot;
    if (!snapshot) {
      const owner = randomUUID(),
        sourceId = 'public-record:nv-tobacco';
      const acquired = await scoped(this.db, w, (tx) =>
        rows(
          tx,
          sql`INSERT INTO provider_leases(source_id,owner,expires_at) VALUES(${sourceId},${owner},now()+interval '60 seconds') ON CONFLICT(source_id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at WHERE provider_leases.expires_at<now() RETURNING source_id`,
        ),
      );
      if (!acquired.length)
        throw new AppError(
          'SOURCE_BUSY',
          'The official source is already being read; retry later.',
          409,
        );
      try {
        const result = await this.nevada(AbortSignal.timeout(45000));
        requests = result.requests;
        snapshot = await scoped(this.db, w, async (tx) => {
          const fence = await rows(
            tx,
            sql`SELECT source_id FROM provider_leases WHERE source_id=${sourceId} AND owner=${owner} AND expires_at>now() FOR UPDATE`,
          );
          if (!fence.length)
            throw new AppError('LEASE_LOST', 'Source lease expired; no snapshot committed.', 409);
          const [stored] = await rows<Snapshot>(
            tx,
            sql`INSERT INTO public_record_snapshots(id,workspace_id,source_id,source_url,publication_date,sha256,record_count,records,metadata) VALUES(${randomUUID()},${w},'nv-tobacco',${result.sourceUrl},${result.publicationDate}::date,${result.sha256},${result.records.length},${JSON.stringify(result.records)}::jsonb,${JSON.stringify({ pages: result.pages, indexUrl: result.indexUrl, requests: result.requests, license: 'Official publicly downloadable listing; internal source-backed research. No blanket open-data license asserted.' })}::jsonb) ON CONFLICT(workspace_id,source_id,sha256) DO UPDATE SET valid_until=now()+interval '1 day' RETURNING *`,
          );
          await researchAudit(tx, w, actor, 'state-source.snapshot', stored.id, {
            sourceId: 'nv-tobacco',
            count: result.records.length,
            publicationDate: result.publicationDate,
            sha256: result.sha256,
          });
          return stored;
        });
      } finally {
        await scoped(this.db, w, (tx) =>
          tx.execute(
            sql`DELETE FROM provider_leases WHERE source_id=${sourceId} AND owner=${owner}`,
          ),
        );
      }
    }
    const matching = snapshot.records.filter(
      (r) =>
        r.state === 'NV' &&
        (!v.city || r.city.toLowerCase() === v.city.trim().toLowerCase()) &&
        (!v.names.length || v.names.some((name) => name.toLowerCase() === r.name.toLowerCase())),
    );
    const filtered = [
      ...new Map(
        matching.map((r) => [
          JSON.stringify([r.locationId, r.accountId, r.name, r.address, r.city, r.state, r.zip]),
          r,
        ]),
      ).values(),
    ];
    const offset = cursor?.offset ?? 0,
      selected = filtered.slice(offset, offset + v.limit);
    const hasMore = offset + selected.length < filtered.length;
    const nextCursor = hasMore
      ? Buffer.from(
          JSON.stringify({ snapshotId: snapshot.id, offset: offset + selected.length, scope }),
        ).toString('base64url')
      : null;
    let imported: Record<string, unknown> = {};
    if (selected.length) {
      const records = selected.map((raw) =>
        nevadaDatasetRecord(
          raw,
          snapshot.source_url,
          snapshot.publication_date,
          snapshot.sha256,
          this.fixtures,
        ),
      );
      // Snapshot time makes a repeated page import deterministic while retaining retrieval provenance.
      for (const record of records) record.observedAt = new Date(snapshot.created_at).toISOString();
      imported = await new CoverageService(this.db).import(actor, w, {
        provider: 'licensing',
        sourceName:
          (this.fixtures ? 'EXAMPLE ' : '') + 'Nevada published tobacco retailer accounts',
        sourceUrl: snapshot.source_url,
        license: String(snapshot.metadata.license ?? 'Reviewed official public listing'),
        accessReviewed: true,
        format: 'json',
        content: JSON.stringify(records),
      });
    }
    return {
      ...imported,
      count: selected.length,
      matchingRecords: filtered.length,
      snapshotRecords: snapshot.records.length,
      snapshotId: snapshot.id,
      publicationDate: snapshot.publication_date,
      sourceUrl: snapshot.source_url,
      sha256: snapshot.sha256,
      cached,
      requests,
      nextCursor,
      hasMore,
      coverage: hasMore
        ? 'Partial import; more matching records remain.'
        : 'All matching records in this pinned snapshot imported. Statewide current-license coverage is not established.',
    };
  }
}
