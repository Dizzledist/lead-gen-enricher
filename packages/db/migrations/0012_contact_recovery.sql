CREATE TABLE website_candidates (
 id text PRIMARY KEY, workspace_id text NOT NULL REFERENCES workspaces(id), location_id text NOT NULL,
 url text NOT NULL, origin text NOT NULL, source_url text NOT NULL, input_hash text NOT NULL,
 state text NOT NULL DEFAULT 'proposed' CHECK(state IN('proposed','supported','approved','rejected','blocked','failed')),
 confidence integer NOT NULL DEFAULT 0 CHECK(confidence BETWEEN 0 AND 100), signals jsonb NOT NULL DEFAULT '[]',
 evidence jsonb NOT NULL DEFAULT '{}', access_reviewed boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,workspace_id),UNIQUE(workspace_id,location_id,url,input_hash),
 FOREIGN KEY(location_id,workspace_id) REFERENCES store_locations(id,workspace_id)
);
CREATE TABLE lead_review_items (
 id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),location_id text NOT NULL,
 kind text NOT NULL CHECK(kind IN('website','category','duplicate','contact','owner_conflict','email','decision_maker','evidence')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN('pending','approved','rejected','resolved')),
 revision integer NOT NULL DEFAULT 0, proposal text,source_url text,related_id text,evidence jsonb NOT NULL DEFAULT '{}',
 dedupe_key text NOT NULL,note text,decided_by text REFERENCES users(id),created_at timestamptz NOT NULL DEFAULT now(),decided_at timestamptz,
 UNIQUE(id,workspace_id),UNIQUE(workspace_id,location_id,kind,dedupe_key),
 FOREIGN KEY(location_id,workspace_id) REFERENCES store_locations(id,workspace_id)
);
CREATE TABLE lead_corrections (
 workspace_id text NOT NULL REFERENCES workspaces(id),location_id text NOT NULL,field text NOT NULL CHECK(field IN('website','category')),
 original_value text,value text,revision integer NOT NULL DEFAULT 1,authority text NOT NULL CHECK(authority IN('human','supported')),
 review_id text,source_url text NOT NULL,note text NOT NULL,approved_by text REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(workspace_id,location_id,field),
 FOREIGN KEY(location_id,workspace_id) REFERENCES store_locations(id,workspace_id),
 FOREIGN KEY(review_id,workspace_id) REFERENCES lead_review_items(id,workspace_id)
);
CREATE TABLE provider_preparations (
 workspace_id text NOT NULL REFERENCES workspaces(id),provider text NOT NULL,config jsonb NOT NULL,
 updated_by text NOT NULL REFERENCES users(id),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(workspace_id,provider),
 CHECK(config->>'mode'='disabled')
);
CREATE INDEX review_queue_idx ON lead_review_items(workspace_id,state,created_at);
CREATE INDEX website_candidates_location_idx ON website_candidates(workspace_id,location_id,created_at);
ALTER TABLE website_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE website_candidates FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_review_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_review_items FORCE ROW LEVEL SECURITY;
ALTER TABLE lead_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_corrections FORCE ROW LEVEL SECURITY;
ALTER TABLE provider_preparations ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_preparations FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_isolation ON website_candidates USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
CREATE POLICY workspace_isolation ON lead_review_items USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
CREATE POLICY workspace_isolation ON lead_corrections USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
CREATE POLICY workspace_isolation ON provider_preparations USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
