'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),pub=path.join(root,'public');
const {planPrune,prune,listFiles}=require('../prune-unused-assets');
const read=rel=>fs.readFileSync(path.join(pub,rel),'utf8');
const version=require('../../public/version.json'),metadata=require('../../public/metadata-assets.json'),inventory=require('../../public/local-offline-assets.json');
assert.equal(version.buildId,require('../../server/version-contract').BUILD_ID);
assert.equal(require('../../package-lock.json').version,version.appVersion);
assert.equal(inventory.build,version.buildId);assert.equal(inventory.revision,metadata.assetRevision);
assert(read('sw.js').includes(`const BUILD = '${version.buildId}';`));
assert(read('sw.js').includes(`const STATIC_ASSET_REVISION = '${metadata.assetRevision}';`));
assert(read('metadata.html').includes('/scripts/rebuild/'+metadata.startupEntry+'?v='+version.buildId));
assert(read('metadata.html').includes(`>${version.releaseLabel}</span>`));
assert(read('admin/users.html').includes(`OWNER CONSOLE · ${version.releaseLabel}`));
for(const field of ['entry','metadata-page-move','metadata-page-selection']){
  const bytes=fs.readFileSync(path.join(pub,'scripts/rebuild',metadata[field]));
  assert(metadata[field].includes('.'+crypto.createHash('sha256').update(bytes).digest('hex').slice(0,12)+'.mjs'));
}
for(const file of inventory.files){const relative=file.replace(/^\/local-assets\/[a-f0-9]{12}\//,'/').replace(/^\/service-worker-register\.js$/,'/scripts/service-worker-register.js');assert(fs.existsSync(path.join(pub,relative)),file);}
for(const rel of listFiles(pub).filter(rel=>rel.startsWith('scripts/rebuild/bundles/')&&rel.endsWith('.mjs')))for(const marker of read(rel).match(/rebuild-v\d+/g)||[])assert.equal(marker,version.buildId,rel);
assert.equal(planPrune(root).removed.length,0);
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'v1168-assets-'));
try{
  const base=path.join(temp,'public/scripts/rebuild/bundles');fs.mkdirSync(base,{recursive:true});
  fs.writeFileSync(path.join(base,'entry.mjs'),'import "./chunk-LIVE.mjs"');fs.writeFileSync(path.join(base,'chunk-LIVE.mjs'),'import "./chunk-DEEP.mjs"');fs.writeFileSync(path.join(base,'chunk-DEEP.mjs'),'export const x=1');
  fs.writeFileSync(path.join(base,'chunk-OLD.mjs'),'import "./chunk-MISSING.mjs"');fs.writeFileSync(path.join(base,'chunk-OLD.mjs.br'),'old');
  assert.equal(planPrune(temp).removed.length,2);assert(fs.existsSync(path.join(base,'chunk-OLD.mjs')));prune(temp,true);assert(fs.existsSync(path.join(base,'chunk-DEEP.mjs')));assert(!fs.existsSync(path.join(base,'chunk-OLD.mjs')));
  fs.writeFileSync(path.join(base,'entry.mjs'),'import "./chunk-MISSING.mjs"');assert.throws(()=>planPrune(temp),/Missing generated dependency/);
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log(JSON.stringify({pass:'v1168-bundled-assets',build:version.buildId,revision:metadata.assetRevision,inventory:inventory.files.length,generatedRetained:planPrune(root).retained,missingDependencyFailsClosed:true}));
