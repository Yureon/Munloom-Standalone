'use strict';
// Verify the recorded release delta without adding a Python dependency to update.sh.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),read=p=>fs.readFileSync(path.join(root,p),'utf8'),sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const report=JSON.parse(read('docs/validation/v1216-css-dedup.json'));
const version=JSON.parse(read('package.json')).version;
assert.equal(report.schema,1);assert.equal(report.baseline,'rebuild-v1215');assert.equal(report.scannedFiles,56);
assert.equal(report.removedRules,22);assert.equal(report.removedBytes,2102);assert.equal(report.files.length,6);
const normalize=raw=>{assert(raw.endsWith('}')&&!raw.includes('/*'));const split=raw.indexOf('{');assert(split>0);return [raw.slice(0,split).trim(),raw.slice(split+1,-1).trim()];};
let count=0,bytes=0;
for(const file of report.files){
 assert(/^public\/styles\/[\w/-]+\.css$/.test(file.path));let prev=-1;
 for(const r of file.removedRules){assert(r.start>=prev&&r.end>r.start&&r.retainedStart>=r.end&&r.retainedEnd>r.retainedStart);prev=r.end;assert.deepEqual(normalize(r.raw),normalize(r.retainedRaw));assert.equal(r.end-r.start,r.raw.length);count++;bytes+=Buffer.byteLength(r.raw);}
 // The exact release bytes are checked only on v1216. Later releases may edit CSS.
 if(version==='12.16.0'){
  const current=read(file.path);assert.equal(sha(current),file.afterSha256,file.path);let restored=current;
  for(const r of file.removedRules)restored=restored.slice(0,r.start)+r.raw+restored.slice(r.start);
  assert.equal(sha(restored),file.beforeSha256,file.path);
  for(const r of file.removedRules)assert.equal(restored.slice(r.retainedStart,r.retainedEnd),r.retainedRaw);
 }
}
assert.equal(count,report.removedRules);assert.equal(bytes,report.removedBytes);
assert.equal(report.legacyPreserved.reduce((n,x)=>n+x.duplicates,0),16);
if(version==='12.16.0')for(const f of report.legacyPreserved)assert.equal(sha(read(f.path)),f.sha256);
console.log(JSON.stringify({pass:'v1216-css-dedup',files:report.files.length,removedRules:count,removedBytes:bytes,legacyPreserved:16,releaseByteVerification:version==='12.16.0'}));
