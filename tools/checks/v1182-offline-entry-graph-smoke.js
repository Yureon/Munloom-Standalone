'use strict';
// Validate the actual standalone entry graph, not unrelated online wrappers
// retained in the offline inventory. Link only; real device boot is separate.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const pub=path.resolve(__dirname,'../../public'),manifest=require('../../public/local-offline-assets.json'),prefix='/local-assets/'+manifest.revision+'/';
assert(vm.SourceTextModule,'Run with --experimental-vm-modules');
const sandbox=vm.createContext({self:{location:{origin:'https://reader.test'},addEventListener(){}},URL,Request,Response,Headers,AbortController,DOMException,setTimeout,clearTimeout});
vm.runInContext(fs.readFileSync(path.join(pub,'sw.js'),'utf8')+'\nthis.library=LOCAL_LIBRARY_CORE;this.reader=LOCAL_READER_CORE;',sandbox);
const full=new Set(manifest.files),library=new Set(sandbox.library),reader=new Set([...sandbox.library,...sandbox.reader]);
const context=vm.createContext({}),mods=new Map();
function get(rel){assert(full.has(prefix+rel),'Missing inventory module: '+rel);if(!mods.has(rel))mods.set(rel,new vm.SourceTextModule(fs.readFileSync(path.join(pub,rel),'utf8'),{context,identifier:rel}));return mods.get(rel);}
function resolve(spec,rel){assert(spec.startsWith('.'),'Unexpected external import: '+spec);const next=path.posix.normalize(path.posix.join(path.posix.dirname(rel),spec));assert(!next.startsWith('../'));return next;}
(async()=>{
 const results=[];
 for(const [html,core] of [['local-library.html',library],['local-reader.html',reader]]){
  const body=fs.readFileSync(path.join(pub,html),'utf8'),seen=new Set();let htmlAssets=0,entryCount=0;
  function walk(rel){if(seen.has(rel))return;seen.add(rel);assert(core.has(prefix+rel),'Missing core dependency: '+rel);const mod=get(rel);for(const spec of mod.dependencySpecifiers)walk(resolve(spec,rel));}
  for(const [,url] of body.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)){
   const asset=new URL(url,'https://reader.test').pathname;if(!asset.startsWith('/local-assets/'))continue;
   assert(asset.startsWith(prefix),'Wrong revision: '+asset);assert(full.has(asset),'Missing HTML asset: '+asset);assert(core.has(asset),'Missing core HTML asset: '+asset);assert(fs.existsSync(path.join(pub,asset.slice(prefix.length))));htmlAssets++;
   if(!asset.endsWith('.mjs'))continue;const rel=asset.slice(prefix.length);walk(rel);const m=get(rel);if(m.status==='unlinked')await m.link((spec,from)=>get(resolve(spec,from.identifier)));entryCount++;
  }
  assert(entryCount>0);assert(![...seen].some(s=>s.includes('/bundles/reader-library-runtime')),'Offline entry must not depend on online wrapper');
  const staticModules=seen.size;
  // The local import dialog loads these modules lazily; checking only entry imports
  // would not detect their absence until an offline user tries to import a ZIP.
  const lazyRoots=['scripts/rebuild/local/illustrated-preset-sync.mjs','scripts/rebuild/local/illustrated-import.mjs'];
  for(const rel of lazyRoots){walk(rel);const m=get(rel);if(m.status==='unlinked')await m.link((spec,from)=>get(resolve(spec,from.identifier)));}
  results.push({html,htmlAssets,staticModules,entryCount,lazyPresetRoots:lazyRoots.length,modulesWithLazyPresets:seen.size});
 }
 console.log(JSON.stringify({pass:'v1182-offline-entry-graph',results,browserBoot:false}));
})().catch(e=>{console.error(e);process.exitCode=1;});
