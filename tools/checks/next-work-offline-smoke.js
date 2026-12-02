'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {repair}=require('../repair-offline-core'),{swapBundles:swap}=require('../build-frontend-bundles');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'next-work-'));
try{
 const pub=path.join(tmp,'public'),rev='123456abcdef',prefix='/local-assets/'+rev+'/';fs.mkdirSync(path.join(pub,'scripts'),{recursive:true});
 const put=(p,t)=>fs.writeFileSync(path.join(pub,p),t);
 put('local-library.html',`<script type="module" src="${prefix}scripts/entry.mjs"></script>`);put('local-reader.html',`<script type="module" src="${prefix}scripts/reader.mjs"></script>`);
 put('scripts/entry.mjs',"import './illustrated-preset-rules.mjs';");put('scripts/reader.mjs',"import './entry.mjs';");put('scripts/illustrated-preset-rules.mjs','export const x=1;');
 put('sw.js',`const LOCAL_READER_CORE = Object.freeze([\n  '${prefix}scripts/reader.mjs'\n]);\n// LOCAL_COMMON_LIBRARY_CORE_START\nconst LOCAL_LIBRARY_CORE = Object.freeze(${JSON.stringify([prefix+'scripts/entry.mjs'])});\n// LOCAL_COMMON_LIBRARY_CORE_END\n`);
 put('local-offline-assets.json',JSON.stringify({revision:rev,files:[prefix+'scripts/entry.mjs',prefix+'scripts/reader.mjs']}));
 a.throws(()=>repair(tmp,{check:true,lazyRoots:[]}),/Offline core incomplete/);let r=repair(tmp,{lazyRoots:[]});a.deepEqual(r.addedCore,[prefix+'scripts/illustrated-preset-rules.mjs']);a.deepEqual(r.addedInventory,r.addedCore);a.equal(repair(tmp,{check:true,lazyRoots:[]}).addedCore.length,0);
 const old=fs.readFileSync(path.join(pub,'sw.js'));put('scripts/entry.mjs',"import './missing.mjs';");a.throws(()=>repair(tmp,{lazyRoots:[]}));a.deepEqual(fs.readFileSync(path.join(pub,'sw.js')),old,'failed graph must not change worker');
 const mk=(name,contents)=>{const p=path.join(tmp,name);fs.mkdirSync(p);fs.writeFileSync(path.join(p,'main.mjs'),contents);return p;};
 const exdev=()=>{throw Object.assign(new Error('synthetic EXDEV'),{code:'EXDEV'});};
 let stage=mk('stage','new'),dest=mk('dest','old'),backup=path.join(tmp,'backup');swap(stage,dest,backup,{...fs,renameSync(src,dst){if(src===stage||src===dest)exdev();return fs.renameSync(src,dst);}});a.equal(fs.readFileSync(path.join(dest,'main.mjs'),'utf8'),'new');a.equal(fs.readFileSync(path.join(backup,'main.mjs'),'utf8'),'old');
 stage=mk('stage2','new2');dest=mk('dest2','old2');backup=path.join(tmp,'backup2');const io={...fs,renameSync(src,dst){if(src===stage)throw Object.assign(new Error('synthetic denied'),{code:'EACCES'});return fs.renameSync(src,dst);}};a.throws(()=>swap(stage,dest,backup,io),/synthetic denied/);a.equal(fs.readFileSync(path.join(dest,'main.mjs'),'utf8'),'old2');a.equal(fs.readFileSync(path.join(stage,'main.mjs'),'utf8'),'new2');
 stage=mk('stage3','new3');dest=mk('dest3','old3');backup=path.join(tmp,'backup3');a.throws(()=>swap(stage,dest,backup,{...fs,renameSync(src,dst){if(src===stage||src===dest)exdev();return fs.renameSync(src,dst);},cpSync(){throw new Error('synthetic copy failure');}}),/synthetic copy failure/);a.equal(fs.readFileSync(path.join(dest,'main.mjs'),'utf8'),'old3');
 console.log('NEXT_WORK_SMOKE_PASS: missing static dependency, idempotency, missing file fail-closed, EXDEV fallback, rollback, failed-copy preservation');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
