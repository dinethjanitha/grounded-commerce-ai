const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const service = fs.readFileSync(path.join(__dirname, '../src/modules/platform/platform.service.ts'), 'utf8');
const controller = fs.readFileSync(path.join(__dirname, '../src/modules/platform/platform.controller.ts'), 'utf8');
const page = fs.readFileSync(path.join(__dirname, '../../dashboard/src/app/(platform-console)/platform/page.tsx'), 'utf8');
const bff = fs.readFileSync(path.join(__dirname, '../../dashboard/src/app/api/bff/platform/overview/route.ts'), 'utf8');
assert.match(service, /static async overview\(adminId: string\)/);
assert.match(service, /platform-overview-v1/);
assert.match(service, /COUNT\(\*\).*status = 'active'/s);
assert.match(service, /RetrievalService\.health\(\)/);
assert.match(service, /RealtimeHub\.health\(\)/);
assert.match(controller, /platformRouter\.get\('\/overview', requirePlatformRole\('superadmin', 'admin', 'support'\)/);
assert.match(page, /PlatformOverviewWorkspace/);
assert.match(bff, /authorizedPlatformRequest\('\/api\/v1\/platform\/overview'/);
assert.doesNotMatch(page, /tenantId|conversation.*content|OPENROUTER_API_KEY/);
console.log('Module 8.1 platform overview contract passed.');
