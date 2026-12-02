'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'../..'),sw=fs.readFileSync(path.join(root,'public/sw.js'),'utf8');
const context={};vm.createContext(context);vm.runInContext(sw.slice(0,sw.indexOf('const localCacheKey'))+';this.core=LOCAL_LIBRARY_CORE;this.revision=STATIC_ASSET_REVISION;',context);
const paths=new Set(context.core.map(p=>p.replace('/local-assets/'+context.revision,''))),visited=new Set();
function inspect(rel){if(visited.has(rel))return;visited.add(rel);assert(paths.has(rel),'Minimum offline cache misses static dependency '+rel);const file=path.join(root,'public',rel);assert(fs.existsSync(file),rel);const source=fs.readFileSync(file,'utf8');for(const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*)['"]([^'"]+)['"]/g)){if(!match[1].startsWith('.'))continue;inspect(path.posix.normalize(path.posix.join(path.posix.dirname(rel),match[1])));}}
inspect('/scripts/rebuild/local/library-page.mjs');
console.log(JSON.stringify({pass:'v1089-minimum-offline-static-import-closure',modules:visited.size,coreFiles:paths.size}));
