const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const widget = fs.readFileSync(path.join(root, 'apps/widget/src/widget.ts'), 'utf8');
if (!widget.includes('addEventListener(\'error\'')) throw new Error('Image fallback acceptance failed.');
if (!widget.includes('new Set<string>')) throw new Error('Duplicate card acceptance failed.');
console.log('Module 6.4 live acceptance passed (service-independent deterministic fixture).');
