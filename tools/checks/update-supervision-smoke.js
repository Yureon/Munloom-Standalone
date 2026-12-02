'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {runFixture}=require('./regression-process');
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'update-supervision-'));
 try{
  const opts={timeoutMs:1000,graceMs:200,heartbeatMs:100,stdio:'ignore'};
  let r=await runFixture(process.execPath,['-e','process.exit(0)'],opts);assert.equal(r.status,'pass');
  r=await runFixture(process.execPath,['-e','process.exit(42)'],opts);assert.equal(r.status,'fail');assert.equal(r.exitCode,42);
  let ticks=0;const marker=path.join(tmp,'pid');
  const childCode=`process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`;
  const code=`const {spawn}=require('node:child_process');const child=spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:'ignore'});require('node:fs').writeFileSync(${JSON.stringify(marker)},String(child.pid));process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`;
  r=await runFixture(process.execPath,['-e',code],{...opts,onHeartbeat:()=>ticks++});assert.equal(r.status,'timeout');assert.equal(r.signal,'SIGKILL');assert(r.ms<4000);assert(ticks>0);
  const pid=Number(fs.readFileSync(marker,'utf8'));if(process.platform==='linux'){const stat=`/proc/${pid}/stat`;try{assert.match(fs.readFileSync(stat,'utf8'),/\) [ZXx] /,'descendant still running');}catch(error){if(error.code!=='ENOENT')throw error;}}
  // Even a successful leader must not leave a running descendant behind.
  const early=`const {spawn}=require('node:child_process');const c=spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{stdio:'ignore'});require('node:fs').writeFileSync(${JSON.stringify(marker)},String(c.pid));c.unref();`;
  r=await runFixture(process.execPath,['-e',early],opts);assert.equal(r.status,'pass');
  if(process.platform==='linux'){const stat=`/proc/${Number(fs.readFileSync(marker,'utf8'))}/stat`;try{assert.match(fs.readFileSync(stat,'utf8'),/\) [ZXx] /);}catch(error){if(error.code!=='ENOENT')throw error;}}
  const bin=path.join(tmp,'bin');fs.mkdirSync(bin);const log=path.join(tmp,'docker.log');
  fs.writeFileSync(path.join(bin,'docker'),'#!/bin/bash\necho "$*" >> "$MOCK_DOCKER_LOG"\nif [[ $1 == run ]]; then case "$MOCK_MODE" in pass) exit 0;; fail) exit 42;; hang) trap "" TERM; sleep 100;; esac; fi\n',{mode:0o755});
  const env={...process.env,PATH:bin+path.delimiter+process.env.PATH,MOCK_DOCKER_LOG:log,MUNLOOM_IMAGE_FIXTURE_TIMEOUT_SECONDS:'1',MUNLOOM_IMAGE_FIXTURE_APPARMOR:'default',MUNLOOM_IMAGE_FIXTURE_REPORT:''};
  const script=path.join(__dirname,'../run-image-fixture.sh');
  for(const [mode,expected] of [['pass',0],['fail',42],['hang',137]]){
   fs.writeFileSync(log,'');const res=spawnSync('bash',[script,'--rm','fixture-image'],{env:{...env,MOCK_MODE:mode},encoding:'utf8',timeout:12000});assert.equal(res.status,expected,res.stderr);const lines=fs.readFileSync(log,'utf8').trim().split('\n');const name=lines[0].match(/^run --name (munloom-qa-[\d-]+) --rm fixture-image$/)[1];assert.equal(lines.length,mode==='pass'?1:2);if(mode!=='pass')assert.equal(lines[1],`rm -f ${name}`);
  }
  // Explicit nested-Docker compatibility only; no fallback or silent bypass.
  for(const [mode,setting,expected] of [['pass','unconfined',0],['fail','unconfined',42],['pass','invalid',2]]){
   fs.writeFileSync(log,'');const res=spawnSync('bash',[script,'--rm','--network','none','fixture-image'],{env:{...env,MOCK_MODE:mode,MUNLOOM_IMAGE_FIXTURE_APPARMOR:setting},encoding:'utf8',timeout:12000});assert.equal(res.status,expected,res.stderr);
   const calls=fs.readFileSync(log,'utf8').trim();if(setting==='invalid'){assert.equal(calls,'');assert.match(res.stderr,/Invalid MUNLOOM_IMAGE_FIXTURE_APPARMOR/);continue;}
   assert.match(res.stderr,/AppArmor unconfined explicitly selected/);
   const lines=calls.split('\n'),name=lines[0].match(/^run --name (munloom-qa-[\d-]+) --security-opt apparmor=unconfined --rm --network none fixture-image$/)[1];assert.equal(lines.length,expected===0?1:2);if(expected!==0)assert.equal(lines[1],`rm -f ${name}`);
  }
  const update=fs.readFileSync(path.join(__dirname,'../../update.sh'),'utf8');const step=update.slice(update.indexOf('step(){'),update.indexOf('\ncp -a -- .env'));const test=spawnSync('bash',['-c',`set -Eeuo pipefail; state(){ :; }; phase=regression; LOG=${JSON.stringify(path.join(tmp,'step.log'))}; ${step}\nstep bash -c 'echo test-failure; exit 42'; echo MUST_NOT_RUN`],{encoding:'utf8'});assert.equal(test.status,42);assert(!test.stdout.includes('MUST_NOT_RUN'));assert.match(fs.readFileSync(path.join(tmp,'step.log'),'utf8'),/test-failure[\s\S]*command exit=42/);
  // Pretty output must count actual completed fixtures, retain failures, and
  // never send ANSI or carriage returns into redirected logs.
  const consoleFile=path.join(__dirname,'../update-console.js');
  const lines=['===== [1/2] first.js =====','Error: expected fixture rejection','[PASS] first.js (1ms, exit=0, signal=-)','===== [2/2] second.js =====','\x1b[31mAssertionError: actual failure\x1b[0m','[FAIL] second.js (1ms, exit=1, signal=-)','{\"pass\":false}'].join('\n')+'\n';
  const rendered=spawnSync(process.execPath,[consoleFile,'regression'],{input:lines,encoding:'utf8',env:{...process.env,TERM:'xterm-256color',LANG:'C.UTF-8'},timeout:5000});
  assert.equal(rendered.status,0,rendered.stderr);assert.match(rendered.stdout,/2\/2 checks \| 1 failed/);assert.match(rendered.stdout,/\[FAIL\] second\.js/);assert.match(rendered.stdout,/AssertionError: actual failure/);assert.doesNotMatch(rendered.stdout,/expected fixture rejection|\x1b|\r/);
  const prettyLog=path.join(tmp,'pretty-step.log');
  const pretty=spawnSync('bash',['-c',`set -Eeuo pipefail; state(){ :; }; phase=regression; UPDATE_UI=pretty; UPDATE_CONSOLE=${JSON.stringify(consoleFile)}; LOG=${JSON.stringify(prettyLog)}; ${step}\nstep bash -c 'echo raw-fixture-output; exit 42'; echo MUST_NOT_RUN`],{encoding:'utf8',timeout:5000});
  assert.equal(pretty.status,42,pretty.stderr);assert(!pretty.stdout.includes('MUST_NOT_RUN'));assert.match(fs.readFileSync(prettyLog,'utf8'),/raw-fixture-output[\s\S]*command exit=42, log exit=0, console exit=0/);
  console.log(JSON.stringify({pass:'update-supervision',exitCode:true,timeout:true,descendantsStopped:true,heartbeat:true,dockerMock:true,explicitFixtureAppArmor:true,noAutomaticSecurityDowngrade:true,persistentStepLog:true,failClosed:true,prettyProgress:true,prettyFailurePreserved:true,redirectNoAnsi:true}));
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
