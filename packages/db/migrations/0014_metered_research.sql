CREATE TABLE metered_provider_settings (
 workspace_id text NOT NULL REFERENCES workspaces(id), provider text NOT NULL CHECK(provider IN ('search','openmart')),
 enabled boolean NOT NULL DEFAULT false, revision integer NOT NULL DEFAULT 1,
 max_requests integer NOT NULL CHECK(max_requests BETWEEN 1 AND 2000), budget_cents integer NOT NULL CHECK(budget_cents>0),
 quoted_request_cents integer NOT NULL CHECK(quoted_request_cents>0), quota_units_per_request integer NOT NULL DEFAULT 1 CHECK(quota_units_per_request>0),
 min_interval_ms integer NOT NULL DEFAULT 2000 CHECK(min_interval_ms>=1500), next_request_at timestamptz NOT NULL DEFAULT now(),
 quota_remaining integer, quota_checked_at timestamptz, quota_usage integer, credential_fingerprint text, last_error jsonb,
 access_reviewed boolean NOT NULL CHECK(access_reviewed), updated_by text NOT NULL REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,provider)
);
CREATE TABLE metered_authorizations (
 id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),provider text NOT NULL,
 approved_by text NOT NULL REFERENCES users(id), max_requests integer NOT NULL CHECK(max_requests BETWEEN 1 AND 500),
 budget_cents integer NOT NULL CHECK(budget_cents>0), quoted_request_cents integer NOT NULL CHECK(quoted_request_cents>0),
 quota_units_per_request integer NOT NULL CHECK(quota_units_per_request>0), location_ids jsonb NOT NULL DEFAULT '[]',
 expires_at timestamptz NOT NULL,revoked_at timestamptz,note text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,workspace_id),FOREIGN KEY(workspace_id,provider) REFERENCES metered_provider_settings(workspace_id,provider)
);
CREATE TABLE metered_requests (
 id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),provider text NOT NULL,
 authorization_id text NOT NULL,job_id text NOT NULL,location_id text NOT NULL,request_key text NOT NULL,cache_key text NOT NULL,operation text NOT NULL,
 state text NOT NULL CHECK(state IN ('reserved','success','failed','uncertain')), estimate_cents integer NOT NULL CHECK(estimate_cents>0),
 actual_cents integer CHECK(actual_cents>=0),quota_units integer NOT NULL CHECK(quota_units>0),request jsonb NOT NULL,
 result jsonb NOT NULL DEFAULT '{}',external_ref jsonb NOT NULL DEFAULT '{}',error jsonb,
 dispatched_at timestamptz,cache_until timestamptz NOT NULL DEFAULT now()+interval '7 days',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,workspace_id),UNIQUE(workspace_id,provider,request_key),
 FOREIGN KEY(authorization_id,workspace_id) REFERENCES metered_authorizations(id,workspace_id),
 FOREIGN KEY(job_id,workspace_id) REFERENCES enrichment_jobs(id,workspace_id),
 FOREIGN KEY(location_id,workspace_id) REFERENCES store_locations(id,workspace_id)
);
CREATE INDEX metered_authorization_lookup ON metered_authorizations(workspace_id,provider,expires_at);
CREATE INDEX metered_usage_lookup ON metered_requests(workspace_id,provider,created_at);
CREATE INDEX metered_cache_lookup ON metered_requests(workspace_id,provider,cache_key,created_at DESC);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['metered_provider_settings','metered_authorizations','metered_requests'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t); EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id=current_setting(''app.workspace_id'',true)) WITH CHECK (workspace_id=current_setting(''app.workspace_id'',true))',t);
END LOOP; END $$;
-- Existing zero-cost columns remain actual public-provider costs. Metered estimates/receipts
-- are authoritative in the separate reservation ledger and are never fabricated as invoices.
