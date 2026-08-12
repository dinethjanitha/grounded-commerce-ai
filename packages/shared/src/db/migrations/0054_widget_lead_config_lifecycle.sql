-- Module 6.5 lifecycle correction: preserve the tenant column while clearing
-- the current immutable config pointer during cascaded installation deletion.
ALTER TABLE widget_installations DROP CONSTRAINT widget_installations_lead_config_fk;
ALTER TABLE widget_installations ADD CONSTRAINT widget_installations_lead_config_fk
  FOREIGN KEY (tenant_id,current_lead_config_id)
  REFERENCES widget_lead_config_versions(tenant_id,id)
  ON DELETE SET NULL (current_lead_config_id);
