const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const migration = fs.readFileSync(path.join(root, 'packages/shared/src/db/migrations/0028_agent_operational_profiles.sql'), 'utf8');
const service = fs.readFileSync(path.join(root, 'apps/api/src/modules/tenant/agent.service.ts'), 'utf8');
for (const required of ['agent_operational_profiles', 'FORCE ROW LEVEL SECURITY', 'agent_operational_profiles_tenant_isolation', 'max_concurrent_conversations', 'heartbeat_at']) {
  if (!migration.includes(required) && !service.includes(required)) throw new Error(`Module 5.1 contract missing: ${required}`);
}
for (const required of ['/agents/me', '/agents/:agentId/profile', 'agentProfileUpdateSchema']) {
  if (!service.includes(required) && !fs.readFileSync(path.join(root, 'apps/api/src/modules/tenant/tenant.controller.ts'), 'utf8').includes(required)) throw new Error(`Module 5.1 API missing: ${required}`);
}
if (!service.includes('active_conversations<max_concurrent_conversations')) throw new Error('Module 5.1 workload increments are not capacity bounded.');
if ((service.match(/return this\.getOrCreate\(tenantId, agentId\)/g)||[]).length > 1) throw new Error('Module 5.1 mutations must not re-enter tenant transactions while holding row locks.');
console.log('Module 5.1 contract verification passed.');
