ALTER TABLE research_contact_contributions ADD COLUMN dedupe_key text;
UPDATE research_contact_contributions SET dedupe_key=CASE WHEN kind='person' THEN location_id||'|'||normalized_value ELSE normalized_value END;
ALTER TABLE research_contact_contributions ALTER COLUMN dedupe_key SET NOT NULL;
DO $$ DECLARE constraint_name text; BEGIN
 FOR constraint_name IN SELECT conname FROM pg_constraint WHERE conrelid='research_contact_contributions'::regclass AND contype='u' LOOP
 EXECUTE format('ALTER TABLE research_contact_contributions DROP CONSTRAINT %I',constraint_name);
 END LOOP;
END $$;
ALTER TABLE research_contact_contributions ADD CONSTRAINT contribution_identity_key UNIQUE(workspace_id,kind,dedupe_key);
