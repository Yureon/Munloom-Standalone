'use strict';
// Link (but do not evaluate) every emitted bundle module: catches missing
// imports/exports even in a dynamically imported chunk. Browser boot is a
// separate mandatory gate; no DOM or browser APIs are simulated here.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
assert(vm.SourceTextModule,'Run with --experimental-vm-modules');
const base=path.resolve(__dirname,'../../public/scripts/rebuild/bundles');
const mods=new Map(),context=vm.createContext({});
function get(file){if(!mods.has(file))mods.set(file,new vm.SourceTextModule(fs.readFileSync(file,'utf8'),{context,identifier:file}));return mods.get(file);}
(async()=>{for(const name of fs.readdirSync(base).filter(n=>n.endsWith('.mjs'))){const module=get(path.join(base,name));if(module.status==='unlinked')await module.link((specifier,from)=>get(path.resolve(path.dirname(from.identifier),specifier)));}console.log(JSON.stringify({pass:'v1176-bundle-static-link',linked:mods.size,browserEvaluation:false}));})().catch(e=>{console.error(e);process.exitCode=1;});
