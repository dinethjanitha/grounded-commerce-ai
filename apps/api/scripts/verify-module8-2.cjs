const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const migration = fs.readFileSync(path.join(__dirname, '../../../packages/shared/src/db/migrations/0062_platform_plan_catalog.sql'), 'utf8');
const service = fs.readFileSync(path.join(__dirname, '../src/modules/platform/platform.service.ts'), 'utf8');
const controller = fs.readFileSync(path.join(__dirname, '../src/modules/platform/platform.controller.ts'), 'utf8');
const nav = fs.readFileSync(path.join(__dirname, '../../dashboard/src/components/platform/platform-navigation.tsx'), 'utf8');
assert.match(migration, /platform_plan_catalog/); assert.match(migration, /platform_plan_prices/); assert.match(migration, /FORCE ROW LEVEL SECURITY/); assert.match(migration, /effective_to IS NULL/);
assert.match(service, /static async listPlans/); assert.match(service, /static async createPlan/); assert.match(service, /Plan tier already exists/);
assert.match(controller, /platformRouter\.get\('\/plans'/); assert.match(controller, /platformRouter\.post\('\/plans', requirePlatformRole\('superadmin'\)/);
assert.match(nav, /Plans & pricing/); console.log('Module 8.2 plan catalog contract passed.');
