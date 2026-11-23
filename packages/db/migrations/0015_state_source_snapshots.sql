CREATE TABLE public_record_snapshots (
 id text PRIMARY KEY,workspace_id text NOT NULL REFERENCES workspaces(id),source_id text NOT NULL,
 source_url text NOT NULL,publication_date date NOT NULL,sha256 text NOT NULL,record_count integer NOT NULL,
 records jsonb NOT NULL,metadata jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),
 valid_until timestamptz NOT NULL DEFAULT now()+interval '1 day',UNIQUE(id,workspace_id),UNIQUE(workspace_id,source_id,sha256)
);
CREATE INDEX public_snapshot_lookup ON public_record_snapshots(workspace_id,source_id,valid_until);
ALTER TABLE public_record_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_record_snapshots FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_isolation ON public_record_snapshots USING(workspace_id=current_setting('app.workspace_id',true)) WITH CHECK(workspace_id=current_setting('app.workspace_id',true));
