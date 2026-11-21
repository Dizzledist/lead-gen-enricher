ALTER TABLE source_records ADD CONSTRAINT source_records_identity_workspace_unique UNIQUE(id,workspace_id);
ALTER TABLE source_observations ADD CONSTRAINT observation_source_workspace_fk FOREIGN KEY(source_record_id,workspace_id) REFERENCES source_records(id,workspace_id);
ALTER TABLE merge_decisions ADD CONSTRAINT decision_source_workspace_fk FOREIGN KEY(source_record_id,workspace_id) REFERENCES source_records(id,workspace_id);
