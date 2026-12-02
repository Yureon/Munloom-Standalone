'use strict';
// Current build gates are fail-closed. Historical unresolved checks are
// explicitly listed (not deleted or counted as passes). No live data needed.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),suite=require('./v1185-regression-suites.json');
const args=process.argv.slice(2);assert(args.every(a=>['--core','--historical','--source-only'].includes(a)),'Unknown options');
const coreOnly=args.includes('--core'),sourceOnly=args.includes('--source-only'),historical=args.includes('--historical');
if(fs.existsSync(path.join(root,'data')))throw Error('Run in build staging (no live data directory). Use bash update.sh.');
if(process.env.NODE_PATH||process.env.NODE_OPTIONS)throw Error('Unset NODE_PATH/NODE_OPTIONS for qualification.');
const tests=[...suite.core,...(coreOnly?[]:suite.extended),...(historical?suite.historicalUnresolved:[])];
if(process.env.TXT_READER_QA_CONTENT_BASELINE_ROOT&&!coreOnly)tests.push(...suite.requiresPreviousRelease);
const actualOnly=new Set(['v1222-proxy-http-smoke.js','public-custom-providers-http-smoke.js','v1180-rust-bitmap-kernel-smoke.js','server-text-encoding-autodetect-smoke.js','v1063-download-path-security.js','v1065-local-store-smoke.mjs','v1084-recovery-and-presets.js','v1114-fingerprint-path-cache-restart-smoke.js','v1114-fingerprint-unicode-paths-smoke.js','streaming-normalization-equivalence-smoke.js','streaming-normalized-content-worker-smoke.js',...suite.requiresPreviousRelease]);
const {runFixture}=require('./regression-process');
const seconds=process.env.MUNLOOM_REGRESSION_TIMEOUT_SECONDS||'120';
assert(/^[1-9][0-9]{0,3}$/.test(seconds)&&Number(seconds)>=30&&Number(seconds)<=1800,'Invalid regression fixture timeout (30..1800s)');
const results=[];const env={...process.env};
const reportPath=process.env.MUNLOOM_REGRESSION_REPORT;
function checkpoint(current=null,complete=false){if(!reportPath)return;const temp=reportPath+'.tmp-'+process.pid;fs.writeFileSync(temp,JSON.stringify({complete,current,sourceOnly,coreOnly,total:tests.length,passed:results.filter(x=>x.status==='pass').length,results},null,2)+'\n',{mode:0o600});fs.renameSync(temp,reportPath);}
if(!sourceOnly){Object.assign(env,{TXT_READER_REQUIRE_BUNDLE_PARITY:'1',TXT_READER_REQUIRE_RUST_BITMAP:'1',TXT_READER_REQUIRE_RUST_PREPARE:'1',TXT_READER_RUST:'1',CONTENT_TEXT_RUST:'1',CONTENT_BLOCK_RANGES_RUST:'1',CONTENT_PREPARE_RUST:'1',LIBRARY_SHELF_RUST_BITMAP:'1'});}else{delete env.TXT_READER_REQUIRE_BUNDLE_PARITY;delete env.TXT_READER_REQUIRE_RUST_BITMAP;delete env.TXT_READER_REQUIRE_RUST_PREPARE;}
function walk(d){for(const ent of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,ent.name);if(ent.isDirectory())walk(p);else if(ent.name.endsWith('.js')){const r=spawnSync(process.execPath,['--check',p],{encoding:'utf8',timeout:10000,killSignal:'SIGKILL'});if(r.status!==0)throw Error(`Server syntax check failed: ${p}\n${r.stderr}`);}}}
async function main(){
 checkpoint('dependency preflight');
 if(!sourceOnly)for(const dep of ['express','iconv-lite','jschardet','esbuild'])require.resolve(dep,{paths:[root]});
 checkpoint('server syntax');
 console.log('===== server JavaScript syntax =====');walk(path.join(root,'server'));console.log('SERVER_SYNTAX_PASS');
 for(const [index,file] of tests.entries()){
  if(sourceOnly&&actualOnly.has(file)){results.push({file,status:'not-run (real build/dependencies required)'});checkpoint();continue;}
  checkpoint(file);
  console.log(`\n===== [${index+1}/${tests.length}] ${file} =====`);
  const r=await runFixture(process.execPath,['--experimental-vm-modules',path.join(__dirname,file)],{cwd:root,env,timeoutMs:Number(seconds)*1000,onHeartbeat:ms=>console.log(`[running] ${file}: ${Math.round(ms/1000)}s`)});
  results.push({file,...r});checkpoint();console.log(`[${r.status.toUpperCase()}] ${file} (${r.ms}ms, exit=${r.exitCode}, signal=${r.signal||'-'})`);
  if(r.status==='interrupted'){checkpoint(file);process.exitCode=r.signal==='SIGINT'?130:143;return;}
 }
 const failed=results.filter(x=>['fail','timeout'].includes(x.status));const skipped=results.filter(x=>x.status.startsWith('not-run'));
 checkpoint(null,true);
console.log(JSON.stringify({pass:failed.length===0,sourceOnly,coreOnly,passed:results.filter(x=>x.status==='pass').length,failed,skipped,historicalUnresolved:historical?[]:suite.historicalUnresolved,historicalSuperseded:suite.historicalSuperseded,previousReleaseParity:!!env.TXT_READER_QA_CONTENT_BASELINE_ROOT,directV1167:!!env.TXT_READER_QA_BASELINE_ROOT&&!!env.TXT_READER_QA_PWA_BASELINE_ROOT,imageDockerSeparate:true,results},null,2));
if(failed.length)process.exitCode=1;
else console.log(sourceOnly?'SOURCE_FIXTURE_CHECKS_PASS (not a native/production qualification)':'CURRENT_REGRESSION_FIXTURES_PASS (not full browser/device qualification)');

}
main().catch(e=>{console.error(e);process.exitCode=1;});
