import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
const file = new URL('../dist/widget.js', import.meta.url);
const bytes = await readFile(file);
const gzip = gzipSync(bytes, { level: 9 });
console.log(`widget.js: ${bytes.length} bytes raw, ${gzip.length} bytes gzip`);
if (gzip.length > 25 * 1024) throw new Error('widget.js exceeds the 25 KB gzip budget.');
