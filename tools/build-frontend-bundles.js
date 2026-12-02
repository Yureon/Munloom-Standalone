#!/usr/bin/env node
'use strict';
// Full compilation from source. Run only in a disposable release staging tree.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),source=path.join(root,'public/scripts/rebuild'),dest=path.join(source,'bundles');
const proof=require('./frontend-build-proof');
const {digestTree}=require('./bundle-directory-swap');
// OverlayFS lower/merged directories can reject rename with EXDEV even
// when both paths are under /app. Only fall back for that specific error.
// This operates on a disposable staging tree, not live deployed assets.
function moveDirectory(from,to,io=fs){
 if(io.existsSync(to))throw Error('Bundle move target already exists: '+to);
 try{io.renameSync(from,to);return;}catch(error){if(error.code!=='EXDEV')throw error;}
 const temp=io.mkdtempSync(path.join(path.dirname(to),'.bundle-move-'));
 const copy=path.join(temp,'tree');
 try{
  const original=digestTree(from,io);
  io.cpSync(from,copy,{recursive:true,force:false,errorOnExist:true,verbatimSymlinks:true});
  if(digestTree(copy,io)!==original)throw Error('Bundle copy verification failed');
  // Publish the completed copy on the destination filesystem first.
  io.renameSync(copy,to);
  // If removal fails, retain the completed backup and fail closed.
  io.rmSync(from,{recursive:true,force:false});
 }finally{io.rmSync(temp,{recursive:true,force:true});}
}
function swapBundles(stage,dest,old,io=fs){
 if(io.existsSync(old))throw Error('Previous bundle backup already exists: '+old);
 if(io.existsSync(dest))moveDirectory(dest,old,io);
 try{moveDirectory(stage,dest,io);}catch(error){
  if(io.existsSync(old)&&!io.existsSync(dest))moveDirectory(old,dest,io);
  throw error;
 }
}
async function main(){
 const esbuild=require('esbuild');
 const expected=require('../package.json').devDependencies.esbuild;
 if(esbuild.version!==expected)throw Error('Unexpected esbuild version: '+esbuild.version);
 fs.rmSync(path.join(root,proof.RECEIPT),{force:true});
 const sourceId=proof.sourceDigest(root),buildId=JSON.parse(fs.readFileSync(path.join(root,'public/version.json'),'utf8')).buildId;
 const identity=entry=>`globalThis.__TXT_READER_RUNTIME_BUILD__=Object.freeze(${JSON.stringify({build:buildId,sourceId,compiler:esbuild.version,entry})});`;
 if(!vm.SourceTextModule)throw Error('Run with --experimental-vm-modules');
 const stage=fs.mkdtempSync(path.join(source,'.bundle-stage-')),old=path.join(root,`.bundles-backup-${process.pid}`);
 let swapped=false;
 try{
  const result=await esbuild.build({absWorkingDir:root,entryPoints:{'reader-library-runtime':'txt-reader:reader-runtime','metadata-page':path.join(source,'metadata-page.mjs')},outdir:stage,bundle:true,splitting:true,format:'esm',platform:'browser',target:'es2020',outExtension:{'.js':'.mjs'},entryNames:'[name]',chunkNames:'chunk-[hash]',minifySyntax:true,minifyWhitespace:true,minifyIdentifiers:false,charset:'ascii',metafile:true,plugins:[{name:'reader-source-relative-url',setup(build){
    build.onResolve({filter:/^txt-reader:reader-runtime$/},()=>({path:'reader-runtime',namespace:'txt-reader'}));
    build.onLoad({filter:/.*/,namespace:'txt-reader'},()=>({contents:identity('reader-library-runtime')+"\nexport {mountAppShell} from './core/app-shell.mjs'; export {boot} from './main.mjs';",resolveDir:source,loader:'js'}));
    build.onLoad({filter:/\.mjs$/},args=>{
      let text=fs.readFileSync(args.path,'utf8');const isMetadata=args.path===path.join(source,'metadata-page.mjs');if(isMetadata)text=identity('metadata-page')+'\n'+text;if(!text.includes('import.meta.url')&&!isMetadata)return;
      if(!args.path.startsWith(source+path.sep))throw Error('Unexpected import.meta.url outside source root: '+args.path);
      // Emitted chunks share bundles/; preserve original source URL for CSS,
      // fragments and worker URLs under the versioned asset prefix.
      const relative='./'+path.relative(dest,args.path).split(path.sep).join('/');
      return {contents:text.replace(/\bimport\.meta\.url\b/g,`new URL(${JSON.stringify(relative)}, import.meta.url).href`),loader:'js',resolveDir:path.dirname(args.path)};
    });
  }}]});
  const bundledLanguages = Object.keys(result.metafile.inputs).filter(file =>
    file.startsWith('public/scripts/offline-language/'));
  if (bundledLanguages.length) {
    throw new Error('Offline language files must load separately: ' + bundledLanguages.join(', '));
  }
  const modules=new Map(),context=vm.createContext({});
  function get(file){if(!file.startsWith(stage+path.sep))throw Error('Bundle dependency escaped output: '+file);if(!modules.has(file))modules.set(file,new vm.SourceTextModule(fs.readFileSync(file,'utf8'),{context,identifier:file}));return modules.get(file);}
  for(const name of fs.readdirSync(stage)){if(!name.endsWith('.mjs'))throw Error('Unexpected generated asset: '+name);const m=get(path.join(stage,name));if(m.status==='unlinked')await m.link((s,from)=>get(path.resolve(path.dirname(from.identifier),s)));}
  for(const k of ['boot','mountAppShell'])if(!Object.getOwnPropertyNames(get(path.join(stage,'reader-library-runtime.mjs')).namespace).includes(k))throw Error('Reader entry missing export: '+k);
  swapBundles(stage,dest,old);swapped=true;
  const build=JSON.parse(fs.readFileSync(path.join(root,'public/version.json'),'utf8')).buildId;
  execFileSync(process.execPath,['tools/sync-bundled-release-assets.js',build],{cwd:root,stdio:'inherit'});
  execFileSync(process.execPath,['--experimental-vm-modules','tools/checks/v1176-reader-bundle-link-smoke.js'],{cwd:root,stdio:'inherit'});
  execFileSync(process.execPath,['--experimental-vm-modules','tools/checks/v1182-offline-entry-graph-smoke.js'],{cwd:root,stdio:'inherit'});
  for(const args of [['tools/checks/v1168-bundled-assets-smoke.js'],['tools/generate-pwa-content-hashes.js','--check'],['tools/build-local-offline-packs.mjs','--check'],['tools/checks/precompressed-hash-smoke.js']])execFileSync(process.execPath,args,{cwd:root,stdio:'inherit'});
  proof.createReceipt(root,sourceId,esbuild.version);
  fs.rmSync(old,{recursive:true,force:true});
  console.log(JSON.stringify({compiled:true,modules:modules.size,inputs:Object.keys(result.metafile.inputs).length,esbuild:esbuild.version}));
 }catch(error){if(swapped)console.error('Staging asset generation failed. Discard staging tree; previous bundles retained at '+old);throw error;}
 finally{fs.rmSync(stage,{recursive:true,force:true});}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={moveDirectory,swapBundles};
