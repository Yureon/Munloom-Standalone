'use strict';
// Maintain the curated inventory, adding only actual static entry dependencies.
// Run before asset revision / pack generation. No dynamic imports are guessed.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function repair(root,{check=false,lazyRoots=['scripts/rebuild/local/illustrated-preset-sync.mjs','scripts/rebuild/local/illustrated-import.mjs']}={}){
 const pub=path.join(root,'public'), manifestFile=path.join(pub,'local-offline-assets.json'),workerFile=path.join(pub,'sw.js');
 const m=JSON.parse(fs.readFileSync(manifestFile,'utf8')),worker=fs.readFileSync(workerFile,'utf8');
 if(!/^[a-f0-9]{12}$/.test(m.revision)||!Array.isArray(m.files)||new Set(m.files).size!==m.files.length)throw Error('Invalid offline inventory');
 const prefix='/local-assets/'+m.revision+'/',region=/(\/\/ LOCAL_COMMON_LIBRARY_CORE_START\s*const LOCAL_LIBRARY_CORE = Object\.freeze\()(\[[\s\S]*?\])(\);\s*\/\/ LOCAL_COMMON_LIBRARY_CORE_END)/;
 const match=region.exec(worker);if(!match)throw Error('Missing curated common core');
 const core=JSON.parse(match[2]);if(!Array.isArray(core)||new Set(core).size!==core.length)throw Error('Invalid common core');
 const readerRegion=/const LOCAL_READER_CORE = Object\.freeze\(\[([\s\S]*?)\]\);/.exec(worker);if(!readerRegion)throw Error('Missing reader core');
 const reader=new Set([...readerRegion[1].matchAll(/['"`]([^'"`]+)['"`]/g)].map(x=>x[1].replaceAll('${STATIC_ASSET_REVISION}',m.revision)));
 const library=new Set(core),inventory=new Set(m.files),addedCore=new Set(),addedInventory=new Set(),seenAll=new Set();
 if(!vm.SourceTextModule)throw Error('Run with --experimental-vm-modules');
 const context=vm.createContext({});
 function safe(rel){if(!/^(?:scripts|styles|fragments)\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/.test(rel)||rel.split('/').some(s=>s==='..'||s==='.'))throw Error('Invalid local path: '+rel);const f=path.join(pub,rel);if(!fs.statSync(f).isFile()||!fs.realpathSync(f).startsWith(fs.realpathSync(pub)+path.sep))throw Error('Missing/unsafe local asset: '+rel);return f;}
 for(const html of ['local-library.html','local-reader.html']){
  const seen=new Set(),isReader=html==='local-reader.html';
  function add(rel){safe(rel);const url=prefix+rel;if(!inventory.has(url)){inventory.add(url);addedInventory.add(url);}if(!library.has(url)&&!(isReader&&reader.has(url))){library.add(url);addedCore.add(url);}}
  function walk(rel){if(seen.has(rel))return;seen.add(rel);seenAll.add(rel);add(rel);const f=safe(rel);const mod=new vm.SourceTextModule(fs.readFileSync(f,'utf8'),{context,identifier:rel});for(const spec of mod.dependencySpecifiers){if(!spec.startsWith('.'))throw Error('Unexpected external import: '+spec);const next=path.posix.normalize(path.posix.join(path.posix.dirname(rel),spec));if(!next.endsWith('.mjs'))throw Error('Unsupported static module: '+next);walk(next);}}
  const text=fs.readFileSync(path.join(pub,html),'utf8');let entries=0;
  for(const [,url] of text.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)){
   const pathname=new URL(url,'https://reader.invalid').pathname;if(!pathname.startsWith('/local-assets/'))continue;if(!pathname.startsWith(prefix))throw Error('Wrong entry revision: '+pathname);const rel=pathname.slice(prefix.length);add(rel);if(rel.endsWith('.mjs')){walk(rel);entries++;}
  }
  if(!entries)throw Error('No standalone entry modules: '+html);
  for(const rel of lazyRoots)walk(rel);
 }
 const result={addedCore:[...addedCore].sort(),addedInventory:[...addedInventory].sort(),staticModules:seenAll.size};
 if(check&&(addedCore.size||addedInventory.size))throw Error('Offline core incomplete: '+JSON.stringify(result));
 // Preserve existing ordering, append deterministic additions. Caller must rebuild generated assets/receipt.
 if(!check&&addedCore.size)fs.writeFileSync(workerFile,worker.replace(region,(_,a,b,c)=>a+JSON.stringify([...core,...result.addedCore],null,2)+c));
 if(!check&&addedInventory.size){m.files=[...m.files,...result.addedInventory];fs.writeFileSync(manifestFile,JSON.stringify(m,null,2)+'\n');}
 return result;
}
if(require.main===module){try{console.log(JSON.stringify(repair(path.resolve(__dirname,'..'),{check:process.argv.includes('--check')})));}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={repair};
