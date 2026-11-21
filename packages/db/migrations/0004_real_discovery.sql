ALTER TABLE store_locations ADD COLUMN data_origin text NOT NULL DEFAULT 'mock' CHECK(data_origin IN ('real','mock','imported','manual'));
ALTER TABLE store_locations ADD COLUMN socials jsonb NOT NULL DEFAULT '[]';
ALTER TABLE store_locations ADD COLUMN operating_status text;
ALTER TABLE store_locations ADD COLUMN merged_into_id text;
ALTER TABLE store_locations ADD CONSTRAINT locations_merge_workspace_fk FOREIGN KEY(merged_into_id,workspace_id) REFERENCES store_locations(id,workspace_id);
ALTER TABLE source_records ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX source_real_identity_idx ON source_records(workspace_id,source_id,external_id) WHERE source_id<>'mock';
CREATE TABLE source_observations (id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),source_record_id text NOT NULL REFERENCES source_records(id),observation_hash text NOT NULL,raw jsonb NOT NULL,normalized jsonb NOT NULL,evidence jsonb NOT NULL,observed_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(workspace_id,source_record_id,observation_hash));
ALTER TABLE discovery_jobs ADD COLUMN coverage_partial boolean NOT NULL DEFAULT false;
ALTER TABLE discovery_jobs ADD COLUMN warnings jsonb NOT NULL DEFAULT '[]';
CREATE TABLE workspace_sources (workspace_id text NOT NULL REFERENCES workspaces(id),source_id text NOT NULL REFERENCES data_sources(id),enabled boolean NOT NULL DEFAULT false,max_requests integer NOT NULL DEFAULT 20 CHECK(max_requests BETWEEN 1 AND 1000),page_size integer NOT NULL DEFAULT 200 CHECK(page_size BETWEEN 1 AND 500),pace_ms integer NOT NULL DEFAULT 1500 CHECK(pace_ms BETWEEN 1000 AND 60000),last_success_at timestamptz,last_error text,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,source_id));
CREATE TABLE geography_cache (cache_key text PRIMARY KEY,boundary jsonb NOT NULL,source_url text NOT NULL,retrieved_at timestamptz NOT NULL DEFAULT now(),valid_until timestamptz NOT NULL DEFAULT now()+interval '7 days');
CREATE TABLE job_geographies (workspace_id text NOT NULL REFERENCES workspaces(id),job_id text NOT NULL,boundary_id text NOT NULL,boundary jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(job_id,boundary_id),FOREIGN KEY(job_id,workspace_id) REFERENCES discovery_jobs(id,workspace_id));
CREATE TABLE discovery_source_runs (id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),job_id text NOT NULL,source_id text NOT NULL REFERENCES data_sources(id),state text NOT NULL DEFAULT 'pending',release text,requests integer NOT NULL DEFAULT 0,listings integer NOT NULL DEFAULT 0,inserted integer NOT NULL DEFAULT 0,matched integer NOT NULL DEFAULT 0,review_count integer NOT NULL DEFAULT 0,error_count integer NOT NULL DEFAULT 0,rejected integer NOT NULL DEFAULT 0,elapsed_ms bigint NOT NULL DEFAULT 0,coverage_partial boolean NOT NULL DEFAULT false,last_error text,cost_cents integer NOT NULL DEFAULT 0,started_at timestamptz,finished_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(job_id,source_id),FOREIGN KEY(job_id,workspace_id) REFERENCES discovery_jobs(id,workspace_id));
CREATE TABLE discovery_partitions (id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),job_id text NOT NULL,source_id text NOT NULL REFERENCES data_sources(id),partition_key text NOT NULL,boundary_id text NOT NULL,partition jsonb NOT NULL,state text NOT NULL DEFAULT 'pending',cursor text,requests integer NOT NULL DEFAULT 0,error text,updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(job_id,source_id,partition_key),FOREIGN KEY(job_id,workspace_id) REFERENCES discovery_jobs(id,workspace_id));
CREATE INDEX partitions_pending_idx ON discovery_partitions(workspace_id,job_id,source_id,state);
CREATE TABLE provider_leases (source_id text PRIMARY KEY,owner text,expires_at timestamptz NOT NULL DEFAULT now(),next_request_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE duplicate_candidates ADD COLUMN confidence integer NOT NULL DEFAULT 0;
CREATE TABLE merge_decisions (id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),job_id text,location_id text NOT NULL,other_location_id text,source_record_id text,decision text NOT NULL,reason text NOT NULL,confidence integer NOT NULL,actor_id text NOT NULL,evidence jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(location_id,workspace_id) REFERENCES store_locations(id,workspace_id),FOREIGN KEY(other_location_id,workspace_id) REFERENCES store_locations(id,workspace_id));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['source_observations','workspace_sources','job_geographies','discovery_source_runs','discovery_partitions','merge_decisions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id=current_setting(''app.workspace_id'',true)) WITH CHECK (workspace_id=current_setting(''app.workspace_id'',true))',t);
  END LOOP;
END $$;
UPDATE roles SET permissions=permissions||'["sources:manage","duplicates:review"]'::jsonb WHERE id='admin';
