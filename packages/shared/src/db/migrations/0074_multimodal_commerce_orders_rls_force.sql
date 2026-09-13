-- Ensure FORCE ROW LEVEL SECURITY and WITH CHECK on all Multimodal Commerce tables

ALTER TABLE tenant_bank_accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE commerce_orders FORCE ROW LEVEL SECURITY;
ALTER TABLE conversation_media_attachments FORCE ROW LEVEL SECURITY;
ALTER TABLE bank_slip_verifications FORCE ROW LEVEL SECURITY;
ALTER TABLE media_processing_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_bank_accounts ON tenant_bank_accounts;
CREATE POLICY tenant_isolation_bank_accounts ON tenant_bank_accounts
  FOR ALL USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_orders ON commerce_orders;
CREATE POLICY tenant_isolation_orders ON commerce_orders
  FOR ALL USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_media ON conversation_media_attachments;
CREATE POLICY tenant_isolation_media ON conversation_media_attachments
  FOR ALL USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_slips ON bank_slip_verifications;
CREATE POLICY tenant_isolation_slips ON bank_slip_verifications
  FOR ALL USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DROP POLICY IF EXISTS tenant_isolation_media_jobs ON media_processing_jobs;
CREATE POLICY tenant_isolation_media_jobs ON media_processing_jobs
  FOR ALL USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
