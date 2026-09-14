-- Prevent duplicate order creation when an agent/provider retries the same
-- confirmed checkout operation. The key is stored in order metadata to keep
-- the existing API shape backward compatible.
CREATE UNIQUE INDEX IF NOT EXISTS commerce_orders_tenant_idempotency_idx
  ON commerce_orders (tenant_id, (metadata->>'idempotency_key'))
  WHERE metadata->>'idempotency_key' IS NOT NULL;
