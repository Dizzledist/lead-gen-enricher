CREATE TABLE lead_research_jobs (
 id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id),
 execution_id text NOT NULL, discovery_job_id text, requested_by text NOT NULL REFERENCES users(id),
 name text NOT NULL, kind text NOT NULL CHECK(kind IN ('discovery','backfill')),
 state text NOT NULL DEFAULT 'created' CHECK(state IN ('created','discovering','deduplicating','enriching','verifying','scoring','awaiting_review','research_completed','partially_completed','failed','cancelled','paused')),
 config jsonb NOT NULL, idempotency_key text NOT NULL, planned boolean NOT NULL DEFAULT false,
 counts jsonb NOT NULL DEFAULT '{}', stages jsonb NOT NULL DEFAULT '{}', warnings jsonb NOT NULL DEFAULT '[]',
 requests integer NOT NULL DEFAULT 0 CHECK(requests>=0), cost_cents integer NOT NULL DEFAULT 0 CHECK(cost_cents=0), error text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,workspace_id), UNIQUE(workspace_id,idempotency_key), UNIQUE(workspace_id,discovery_job_id),
 FOREIGN KEY(execution_id,workspace_id) REFERENCES workflow_executions(id,workspace_id),
 FOREIGN KEY(discovery_job_id,workspace_id) REFERENCES discovery_jobs(id,workspace_id)
);
CREATE TABLE lead_research_targets (
 workspace_id text NOT NULL REFERENCES workspaces(id), parent_id text NOT NULL, location_id text NOT NULL,
 input_hash text NOT NULL, enrichment_job_id text, batch_id text, reused boolean NOT NULL DEFAULT false,
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','linked','skipped_budget')),
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,parent_id,location_id),
 FOREIGN KEY(parent_id,workspace_id) REFERENCES lead_research_jobs(id,workspace_id),
 FOREIGN KEY(location_id,workspace_id) REFERENCES store_locations(id,workspace_id),
 FOREIGN KEY(enrichment_job_id,workspace_id) REFERENCES enrichment_jobs(id,workspace_id),
 FOREIGN KEY(batch_id,workspace_id) REFERENCES enrichment_batches(id,workspace_id)
);
ALTER TABLE enrichment_jobs ADD COLUMN stage text NOT NULL DEFAULT 'queued';
CREATE INDEX lead_research_work_idx ON lead_research_targets(workspace_id,location_id,input_hash,created_at DESC);
CREATE INDEX lead_research_active_idx ON lead_research_jobs(workspace_id,state,created_at);
CREATE INDEX lead_research_child_idx ON lead_research_targets(workspace_id,enrichment_job_id);
ALTER TABLE lead_research_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_research_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_research_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_research_targets FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_isolation ON lead_research_jobs USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
CREATE POLICY workspace_isolation ON lead_research_targets USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
