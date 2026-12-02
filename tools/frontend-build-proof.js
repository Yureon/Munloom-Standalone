'use strict';
// Build receipt is outside public: no self-referential asset revision or cache entry.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const ROOT=path.resolve(__dirname,'..'),RECEIPT='frontend-build-receipt.json';
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const read=(root,p)=>fs.readFileSync(path.join(root,p));
function files(root,dir){const out=[];for(const e of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){const p=dir+'/'+e.name;if(e.isDirectory())out.push(...files(root,p));else if(e.isFile())out.push(p);else throw Error('Non-regular build input: '+p);}return out.sort();}
function buildId(root){return JSON.parse(read(root,'public/version.json')).buildId;}
function sourceDigest(root=ROOT){
 const revision=JSON.parse(read(root,'public/metadata-assets.json')).assetRevision;
 if(!/^[a-f0-9]{12}$/.test(revision))throw Error('Invalid asset revision');
 const source=files(root,'public/scripts/rebuild').filter(p=>p.endsWith('.mjs')&&!p.includes('/bundles/')&&!p.includes('/.bundle-stage-')&&!/\.[a-f0-9]{12}\.mjs$/.test(p));
 const inputs=[...source,'package.json','package-lock.json','tools/build-frontend-bundles.js','tools/bundle-directory-swap.js','tools/repair-offline-core.js','tools/frontend-build-proof.js','tools/sync-bundled-release-assets.js','tools/prune-unused-assets.js','tools/generate-pwa-content-hashes.js','tools/build-local-offline-packs.mjs','server/version-contract.js','tools/checks/v1176-reader-bundle-link-smoke.js','tools/checks/v1182-offline-entry-graph-smoke.js','tools/checks/v1168-bundled-assets-smoke.js','tools/checks/precompressed-hash-smoke.js'].sort();
 const records=inputs.map(p=>[p,sha(p.startsWith('public/')?read(root,p).toString('utf8').replaceAll(revision,'000000000000'):read(root,p))]);
 return sha(JSON.stringify(records));
}
function outputDigest(root=ROOT){return sha(JSON.stringify(files(root,'public').map(p=>[p,sha(read(root,p))])));}
// Shared with v1200's strict bundle check. esbuild emits ASCII by design.
const COMIC_MARKERS=Object.freeze(['comicDimensions','comicZoomOriginalSrc','논리 페이지 번호','bookmark-add-secondary']);
function verifyComicMarkers(texts){
 const decoded=texts.map(text=>text.replace(/\\u([0-9a-fA-F]{4})/g,(_,hex)=>String.fromCharCode(Number.parseInt(hex,16))));
 for(const marker of COMIC_MARKERS)if(!decoded.some(text=>text.includes(marker)))throw Error('Reader bundle is stale (missing compiled '+marker+')');
}
function verifyMarkers(root,sourceId){
 const dir='public/scripts/rebuild/bundles';
 const texts=files(root,dir).filter(p=>p.endsWith('.mjs')).map(p=>read(root,p).toString('utf8'));
 for(const marker of ['paged-scroll-ownership-v1207','spread-controller-v1207','spread-report-v1207','spread-illustration-size-v1208','v1210-illustration-layout-dimensions-2','reader-idle-work-v1212','local-illustration-parity-v1213','reader-diagnostics-consistency-v1214','chapter-multi-chunk-index-v1219','chapter-gap-recovery-v1220','page-boundary-recovery-v1221','chapter-streaming-index-v1222','chapter-checkpoints-v1222-same-version','chapter-independent-scan-v1222-same-version','chapter-single-streaming-v1222-same-version','local-illustration-measurement-v1222-same-version'])if(!texts.some(s=>s.includes(marker)))throw Error('Reader bundle is stale (missing '+marker+')');
 verifyComicMarkers(texts);
 for(const entry of ['reader-library-runtime','metadata-page']){const text=read(root,dir+'/'+entry+'.mjs').toString('utf8');if(!text.includes(sourceId)||!text.includes('__TXT_READER_RUNTIME_BUILD__'))throw Error('Missing compiled runtime identity: '+entry);}
}
function createReceipt(root,sourceId,compiler){
 if(sourceDigest(root)!==sourceId)throw Error('Source changed during frontend compilation');
 verifyMarkers(root,sourceId);
 const value={schema:1,build:buildId(root),sourceId,compiler,publicDigest:outputDigest(root)};
 const target=path.join(root,RECEIPT),tmp=target+'.tmp-'+process.pid;fs.writeFileSync(tmp,JSON.stringify(value,null,2)+'\n');fs.renameSync(tmp,target);return value;
}
function verify(root=ROOT,{outputsOnly=false}={}){
 const r=JSON.parse(read(root,RECEIPT)),pkg=JSON.parse(read(root,'package.json'));
 if(r.schema!==1||r.build!==buildId(root)||r.compiler!==pkg.devDependencies.esbuild||!/^[a-f0-9]{64}$/.test(r.sourceId)||!/^[a-f0-9]{64}$/.test(r.publicDigest))throw Error('Invalid frontend build receipt');
 if(!outputsOnly&&sourceDigest(root)!==r.sourceId)throw Error('Frontend source digest mismatch');
 if(outputDigest(root)!==r.publicDigest)throw Error('Frontend emitted asset digest mismatch');
 verifyMarkers(root,r.sourceId);return r;
}
if(require.main===module){try{const args=process.argv.slice(2);if(args.some(x=>x!=='--outputs-only'))throw Error('Unknown argument');console.log(JSON.stringify({pass:'frontend-build-proof-v1209',...verify(ROOT,{outputsOnly:args.includes('--outputs-only')})}));}catch(e){console.error('Frontend build proof: '+e.message);process.exitCode=1;}}
module.exports={sourceDigest,outputDigest,createReceipt,verify,verifyComicMarkers,RECEIPT};
