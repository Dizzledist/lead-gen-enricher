-- Surface existing real evidence without refetching providers or changing contacts.
DO $$
DECLARE tenant record;
BEGIN
 FOR tenant IN SELECT id FROM workspaces LOOP
  PERFORM set_config('app.workspace_id',tenant.id,true);
  INSERT INTO lead_review_items(id,workspace_id,location_id,kind,proposal,source_url,evidence,dedupe_key)
  SELECT 'existing-website-'||l.id,tenant.id,l.id,'website',l.website,l.website,
   jsonb_build_object('currentState','existing_source_failure','reason','An existing website diagnostic needs review. No new request was made.','originalWebsite',l.website),
   'existing-website-'||md5(l.website)
  FROM store_locations l WHERE l.workspace_id=tenant.id AND l.is_example=false AND l.merged_into_id IS NULL AND l.website IS NOT NULL
   AND EXISTS(SELECT 1 FROM research_site_attempts a WHERE a.workspace_id=tenant.id AND a.location_id=l.id AND a.failure_category<>'none')
   AND NOT EXISTS(SELECT 1 FROM lead_review_items r WHERE r.workspace_id=tenant.id AND r.location_id=l.id AND r.kind='website' AND r.proposal=l.website)
  ON CONFLICT DO NOTHING;
  INSERT INTO lead_review_items(id,workspace_id,location_id,kind,proposal,source_url,evidence,dedupe_key)
  SELECT 'existing-category-'||l.id,tenant.id,l.id,'category',l.category,l.source_url,
   jsonb_build_object('reason','Saved source category evidence requires review; inventory was not independently verified.'),'existing-category'
  FROM store_locations l WHERE l.workspace_id=tenant.id AND l.is_example=false AND l.merged_into_id IS NULL
   AND EXISTS(SELECT 1 FROM source_records s JOIN source_observations o ON o.source_record_id=s.id AND o.workspace_id=s.workspace_id WHERE s.workspace_id=tenant.id AND s.location_id=l.id AND o.evidence->'categoryMatch'->>'reviewRequired'='true')
   AND NOT EXISTS(SELECT 1 FROM lead_corrections c WHERE c.workspace_id=tenant.id AND c.location_id=l.id AND c.field='category')
   AND NOT EXISTS(SELECT 1 FROM lead_review_items r WHERE r.workspace_id=tenant.id AND r.location_id=l.id AND r.kind='category')
  ON CONFLICT DO NOTHING;
  INSERT INTO lead_review_items(id,workspace_id,location_id,kind,proposal,source_url,related_id,evidence,dedupe_key)
  SELECT 'existing-email-'||e.id,tenant.id,c.location_id,'email',e.email,e.source_url,e.id,
   jsonb_build_object('reason','Review published association independently of mailbox deliverability.','deliverability',e.deliverability),'existing-email-'||e.id
  FROM contact_emails e JOIN contacts c ON c.id=e.contact_id AND c.workspace_id=e.workspace_id JOIN store_locations l ON l.id=c.location_id AND l.workspace_id=c.workspace_id
  WHERE e.workspace_id=tenant.id AND l.is_example=false AND l.merged_into_id IS NULL AND c.review_status<>'rejected' AND e.review_status='unreviewed' AND e.deliverability='unknown'
   AND NOT EXISTS(SELECT 1 FROM lead_review_items r WHERE r.workspace_id=tenant.id AND r.location_id=l.id AND r.kind='email' AND r.related_id=e.id)
  ON CONFLICT DO NOTHING;
 END LOOP;
 PERFORM set_config('app.workspace_id','',true);
END $$;
