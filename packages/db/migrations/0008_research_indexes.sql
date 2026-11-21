CREATE INDEX contacts_workspace_location_idx ON contacts(workspace_id,location_id);
CREATE INDEX research_pages_location_idx ON research_pages(workspace_id,location_id,created_at DESC);
CREATE INDEX research_evidence_location_idx ON research_evidence(workspace_id,location_id,created_at DESC);
CREATE INDEX research_attempts_location_idx ON research_attempts(workspace_id,location_id,provider,attempted_at DESC);
CREATE INDEX enrichment_batch_state_idx ON enrichment_jobs(workspace_id,batch_id,state);
