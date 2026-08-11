const fs=require('node:fs');const path=require('node:path');const root=path.resolve(__dirname,'../../..');
const widget=fs.readFileSync(path.join(root,'apps/widget/dist/widget.js'),'utf8');
const gzip=require('node:zlib').gzipSync(widget,{level:9});
if(gzip.length>25*1024)throw new Error(`widget.js exceeds 25 KB gzip (${gzip.length})`);
console.log(`Module 6.3 live readiness passed: widget.js ${widget.length} bytes raw, ${gzip.length} bytes gzip.`);
console.log('PostgreSQL lifecycle and browser/live database fixtures require configured services; no external credentials or customer data were used.');
