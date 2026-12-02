#!/usr/bin/env node
'use strict';
// Maintenance of an already-built bundle graph, NOT a JavaScript bundler.
// Use only for release/version/asset maintenance when frontend logic has not
// changed. Frontend logic changes require a real esbuild rebuild first.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const {execFileSync} = require('node:child_process');
const {listFiles, prune, planPrune} = require('./prune-unused-assets');
const root = path.resolve(__dirname, '..');
const pub = path.join(root, 'public');
const read = rel => fs.readFileSync(path.join(pub, rel), 'utf8');
const write = (rel, body) => {const file=path.join(pub,rel);if(!fs.existsSync(file)||fs.readFileSync(file,'utf8')!==body)fs.writeFileSync(file,body);};
const shortHash = body => crypto.createHash('sha256').update(body).digest('hex').slice(0,12);
const version = JSON.parse(read('version.json'));
const meta = JSON.parse(read('metadata-assets.json'));
const oldRevision = meta.assetRevision;
const oldBuild = process.argv.find(arg => /^rebuild-v\d+$/.test(arg)) || version.buildId;
if (!/^[a-f0-9]{12}$/.test(oldRevision) || !/^rebuild-v\d+$/.test(version.buildId) || !meta.startupEntry || !read('metadata.html').includes('/scripts/rebuild/'+meta.startupEntry+'?v='+version.buildId)) throw Error('Unexpected bundled release layout; sync source version first');
execFileSync(process.execPath,['--experimental-vm-modules','tools/repair-offline-core.js'],{cwd:root,stdio:'inherit'});
const before = prune(root, true);
// The global asset revision is the cache identity for these generated chunks.
// Do not modify executable logic or pretend to rebuild source modules.
for (const rel of listFiles(pub).filter(rel => rel.startsWith('scripts/rebuild/bundles/') && rel.endsWith('.mjs'))) {
  const body = read(rel);
  const builds = new Set(body.match(/rebuild-v\d+/g)||[]);
  for(const build of builds)if(build!==oldBuild&&build!==version.buildId)throw Error('Unexpected live bundle build: '+build+' in '+rel);
  write(rel,body.replaceAll(oldBuild,version.buildId));
}
for(const rel of ['local-library.html','local-reader.html','local-offline-assets.json'])write(rel,read(rel).replaceAll(oldBuild,version.buildId));
// Regenerate the standalone metadata entry from its actual source and the
// current hashed lazy actions. The startup HTML continues using its bundle.
const base='scripts/rebuild/';
let entry=read(base+'metadata-page.mjs');
const oldEntries={};
for(const feature of ['metadata-page-move','metadata-page-selection']){
  const body=read(base+'features/'+feature+'.mjs');
  const next='features/'+feature+'.'+shortHash(body)+'.mjs';
  oldEntries[meta[feature]]=next;meta[feature]=next;
  write(base+next,body);
  entry=entry.replaceAll('./features/'+feature+'.mjs','./'+next);
}
const newEntry='metadata-page.'+shortHash(entry)+'.mjs';
oldEntries[meta.entry]=newEntry;meta.entry=newEntry;write(base+newEntry,entry);
for (const rel of ['sw.js','local-offline-assets.json','metadata.html']) {
  let body=read(rel);for(const [previous,next] of Object.entries(oldEntries))body=body.replaceAll(base+previous,base+next);write(rel,body);
}
meta.revision=shortHash(JSON.stringify({entry:meta.entry,move:meta['metadata-page-move'],selection:meta['metadata-page-selection'],startupEntry:meta.startupEntry}));
write('metadata-assets.json',JSON.stringify(meta,null,2)+'\n');
const after = prune(root,true);
// Hash canonical deployment inputs without self-referential revision or pack
// metadata. Old unreachable assets cannot affect the new cache namespace.
const hash=crypto.createHash('sha256');
for(const rel of listFiles(pub)){
  if(/\.(?:br|gz)$/.test(rel)||rel.startsWith('scripts/offline-packs/'))continue;
  let body=fs.readFileSync(path.join(pub,rel));
  if(/\.(?:mjs|js|html|css|json|svg|xml)$/.test(rel)){
    let text=body.toString('utf8').replaceAll(oldRevision,'000000000000');
    if(rel==='sw.js')text=text.replace(/\/\/ PWA_CONTENT_HASHES_START[\s\S]*?\/\/ PWA_CONTENT_HASHES_END/,'// PWA_CONTENT_HASHES_START\n// PWA_CONTENT_HASHES_END').replace(/\/\/ LOCAL_OFFLINE_PACKS_START[\s\S]*?\/\/ LOCAL_OFFLINE_PACKS_END/,'// LOCAL_OFFLINE_PACKS_START\n// LOCAL_OFFLINE_PACKS_END');
    body=Buffer.from(text);
  }
  hash.update(rel+'\0'+body.length+'\0');hash.update(body);
}
const revision=hash.digest('hex').slice(0,12);
for(const rel of listFiles(pub)){
  if(rel.startsWith('scripts/offline-packs/')||!/\.(?:mjs|js|html|css|json)$/.test(rel))continue;
  const body=read(rel);if(body.includes(oldRevision))write(rel,body.replaceAll(oldRevision,revision));
}
// Preserve exact curated offline inventory; do not include unrelated bundles
// and historic metadata variants by walking the entire rebuild directory.
require('./generate-pwa-content-hashes').generatePwaContentHashes(root);
execFileSync(process.execPath,['tools/build-local-offline-packs.mjs'],{cwd:root,stdio:'inherit'});
// Validate existing compressed bytes, reuse exact matches, regenerate only
// missing or stale sidecars. No runtime compression or extra dependencies.
let reused=0,regenerated=0,orphaned=0;
const files=listFiles(pub),compressible=/\.(?:mjs|js|html|css|json|xml|svg)$/;
const all=new Set(files);
for(const rel of files){
  if(!/\.(?:br|gz)$/.test(rel))continue;
  const original=rel.replace(/\.(?:br|gz)$/,'');
  if(!all.has(original)||!compressible.test(original)){fs.unlinkSync(path.join(pub,rel));orphaned++;}
}
for(const rel of files.filter(rel=>compressible.test(rel))){
  const raw=fs.readFileSync(path.join(pub,rel));
  for(const [ext,decode,encode] of [
    ['.br',zlib.brotliDecompressSync,b=>zlib.brotliCompressSync(b,{params:{[zlib.constants.BROTLI_PARAM_QUALITY]:8}})],
    ['.gz',zlib.gunzipSync,b=>zlib.gzipSync(b,{level:9})]
  ]){
    const file=path.join(pub,rel+ext);let valid=false;
    try{valid=decode(fs.readFileSync(file)).equals(raw);}catch{}
    if(valid){reused++;continue;}
    fs.writeFileSync(file,encode(raw));regenerated++;
  }
}
if(planPrune(root).removed.length)throw Error('Generated asset graph still contains unused files');
console.log(JSON.stringify({build:version.buildId,revision,removed:before.removed.length+after.removed.length,removedBytes:before.bytes+after.bytes,reusedSidecars:reused,regeneratedSidecars:regenerated,orphaned},null,2));
