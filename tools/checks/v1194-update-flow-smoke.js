'use strict';
// Real updater, real stage rsync/env migration/backup. Fake Docker and npm;
// never use the production daemon or claim actual image/build qualification.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'v1194-update-flow-')),bin=path.join(tmp,'bin');fs.mkdirSync(bin);
const make=(p,s='',mode=0o600)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s,{mode});};
const executable=(n,s)=>make(path.join(bin,n),'#!/usr/bin/env bash\nset -eu\n'+s+'\n',0o755);
executable('sleep','if [[ $MOCK_FAIL == health-* && "$*" == 3 ]]; then exit 0; fi; exec /bin/sleep "$@"');
executable('node',`if [[ $1 == -e && $2 == *'Node >=24.22.1'* ]]; then exit 0; fi; exec ${JSON.stringify(process.execPath)} "$@"`);
executable('npm',`echo "npm $*" >> "$MOCK_EVENTS"
if [[ $* == *check:release-regression* ]]; then
 printf '{"complete":true,"fixture":"mock"}\\n' > "$MUNLOOM_REGRESSION_REPORT"
 echo '===== [1/1] mock-fixture.js ====='
 if [[ $MOCK_FAIL == regression ]]; then echo 'fixture regression failed'; echo '[FAIL] mock-fixture.js (1ms, exit=42, signal=-)'; exit 42; fi
 echo '[PASS] mock-fixture.js (1ms, exit=0, signal=-)'
fi
if [[ $* == *build:frontend* ]]; then printf '{"schema":1,"build":"%s","sourceId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","publicDigest":"dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"}\\n' "$MOCK_BUILD" > frontend-build-receipt.json; fi`);
const qualifiedImage = 'sha256:' + '1'.repeat(64);
const oldImage = 'sha256:' + '2'.repeat(64);
executable('docker',`echo "docker $*" >> "$MOCK_EVENTS"
case $1 in
 info) exit 0;;
 buildx)
  if [[ $2 == version ]]; then exit 0; fi
  [[ $* == "buildx build --target rust-artifacts --output type=local,dest=. ." ]] || exit 93
  [[ $MOCK_FAIL != rust-build ]] || exit 48
  for crate in shelf-bitmap content-block-ranges library-fingerprint; do
   artifact="server/native/$crate/$crate.wasm"
   [[ ! -e $artifact ]] || exit 94
   if [[ $MOCK_FAIL == missing-wasm && $crate == library-fingerprint ]]; then continue; fi
   echo "generated-$crate" > "$artifact"
  done;;
 inspect) case $3 in
  '{{.Id}}') if [[ -f "$MOCK_EVENTS.started" ]]; then printf '%064d\n' 4; else printf '%064d\n' 5; fi;;
  '{{.Image}}') if [[ -f "$MOCK_EVENTS.started" && $MOCK_FAIL != stale-image ]]; then cat "$MOCK_EVENTS.image"; else echo ${oldImage}; fi;;
  '{{json .Mounts}}') node -e 'console.log(JSON.stringify([{Destination:"/app/data",Type:"bind",Source:process.env.MUNLOOM_ROOT+"/data"}]))';;
  '{{.State.Running}}') if [[ -f "$MOCK_EVENTS.stopped" || -f "$MOCK_EVENTS.created" ]]; then echo false; else echo true; fi;;
  '{{json .State}}') if [[ -f "$MOCK_EVENTS.created" && $MOCK_FAIL != started-then-failed ]]; then echo '{"Status":"created","Running":false,"StartedAt":"0001-01-01T00:00:00Z","Restarting":false}'; else echo '{"Status":"exited","Running":false,"StartedAt":"2026-01-01T00:00:00Z","Restarting":false}'; fi;;
  '{{.RestartCount}}') echo 0;;
  *config-hash*) printf '%064d\n' 3;;
 esac;;
 image) if [[ $2 == inspect ]]; then if [[ $* == *munloom-qualified:* && $MOCK_FAIL == bad-tag ]]; then echo ${oldImage}; elif [[ $* == *fixture-munloom && -f "$MOCK_EVENTS.tag" ]]; then cat "$MOCK_EVENTS.tag"; else echo ${qualifiedImage}; fi; elif [[ $2 == tag && $4 == fixture-munloom ]]; then printf '%s\n' "$3" > "$MOCK_EVENTS.tag"; fi; exit 0;;
 start) rm -f "$MOCK_EVENTS.stopped"; exit 0;;
 rm) exit 0;;
 run) [[ $* == *${qualifiedImage}* ]] || exit 92; if [[ $* == *DEPLOYMENT_PREFLIGHT_OK* ]]; then [[ $* == *"--network none"* && $* == *"--read-only"* && $* != *"/app/data"* && $* == *"--security-opt no-new-privileges:true"* ]] || exit 96; if [[ -f "$MUNLOOM_ROOT/docker-compose.override.yml" ]]; then [[ $* == *"--security-opt apparmor=unconfined"* ]] || exit 97; fi; [[ $MOCK_FAIL != preflight ]] || exit 49; fi; if [[ $* == *v1222-shared-local-metadata-browser.js* ]]; then [[ $* == *"--network none"* && $* == *readonly* && $* != *"/app/data"* ]] || exit 91; if [[ $MOCK_FAIL == local-storage-smoke ]]; then exit 47; fi; fi; if [[ $MOCK_FAIL == image-modules && $* == *IMAGE_MODULES_OK* ]]; then exit 46; fi; if [[ $MOCK_FAIL == image-smoke && $* == *v1192-comic-native-smoke.js* ]]; then echo 'native fixture failed'; exit 43; fi; echo MOCK_IMAGE_PASS;;
 compose) shift; if [[ $1 == --env-file ]]; then shift 2; fi
 if [[ $1 == --project-directory ]]; then stage="$2"; shift 2; [[ $1 == -f ]]; spec="$2"; shift 2; node -e 'const a=require(process.argv[1]);if(a.name!=="fixture"||a.services.munloom.image!=="fixture-munloom"||a.services.munloom.build.context!==process.argv[2])throw Error("wrong staged image/context");' "$spec" "$stage"; fi
 case $1 in
  version) exit 0;;
  stop) touch "$MOCK_EVENTS.stopped"; exit 0;;
  up) if [[ $MOCK_FAIL == recreate-before-remove && ! -f "$MOCK_EVENTS.failed-start" ]]; then touch "$MOCK_EVENTS.failed-start"; exit 51; fi
   touch "$MOCK_EVENTS.started"; if [[ -f "$MOCK_EVENTS.tag" ]]; then cp "$MOCK_EVENTS.tag" "$MOCK_EVENTS.image"; else echo ${qualifiedImage} > "$MOCK_EVENTS.image"; fi
   if [[ $MOCK_FAIL == start-fail || $MOCK_FAIL == started-then-failed ]] && [[ ! -f "$MOCK_EVENTS.failed-start" ]]; then touch "$MOCK_EVENTS.failed-start" "$MOCK_EVENTS.created"; exit 51; fi
   rm -f "$MOCK_EVENTS.stopped" "$MOCK_EVENTS.created"; exit 0;;
  build) if [[ $MOCK_FAIL == docker-build ]]; then exit 45; fi; exit 0;;
  config) if [[ $2 == --hash ]]; then printf 'munloom %064d\n' 3; elif [[ $2 == --format || $2 == --no-env-resolution ]]; then node -e 'const r=process.env.MUNLOOM_ROOT;console.log(JSON.stringify({name:"fixture",services:{munloom:{container_name:"munloom",build:{context:r,args:{MUNLOOM_INSTALL_SHARP:"1"}},environment:{IMAGE_NATIVE_ENGINE:"sharp"},security_opt:["no-new-privileges:true",...(require("fs").existsSync(r+"/docker-compose.override.yml")?["apparmor=unconfined",...(require("fs").readFileSync(r+"/docker-compose.override.yml","utf8").includes("seccomp=unconfined")?["seccomp=unconfined"]:[])]:[])],volumes:[{target:"/app/data",type:"bind",source:r+"/data"}]}}}))'; else if [[ $MOCK_FAIL == config ]]; then exit 44; fi; fi;;
  exec) if [[ $MOCK_FAIL == health-identity ]]; then echo '{"code":42,"reason":"package-identity-mismatch"}'; exit 42; fi; if [[ $MOCK_FAIL == health-empty ]]; then exit 0; fi; if [[ $MOCK_FAIL == health-delay && ! -f "$MOCK_EVENTS.health-delay" ]]; then touch "$MOCK_EVENTS.health-delay"; echo 'fixture startup' >&2; exit 1; fi; if [[ $MOCK_FAIL == health-check ]]; then echo 'fixture transport failure' >&2; exit 1; fi; printf '{"code":0,"reason":"ready","packageBuild":"%s","activeBuild":"%s","packageAssetRevision":"cccccccccccc","activeAssetRevision":"cccccccccccc"}\n' "$MOCK_BUILD" "$MOCK_BUILD";;
 esac;;
 *) exit 90;;
esac`);
const version=require(path.join(root,'package.json')).version,build=require(path.join(root,'server/version-contract')).BUILD_ID;
const envText="# TXT Reader template language: en\nLOGINID=fixture\nLOGINPW='private-fixture-value'\nCUSTOM_ONLY=preserve\n";
function run(label,fail,expected,args,rebuildFrontend=false,entry="update.sh",tty=false){
 const dir=path.join(tmp,label,'munloom'),back=path.join(tmp,label,'backups'),events=path.join(tmp,label,'events');
 for(const d of ['public','tools','native-image-deps','docs','extensions','site-language-packs','third-party','data'])fs.mkdirSync(path.join(dir,d),{recursive:true});
 const crates=['shelf-bitmap','content-block-ranges','library-fingerprint'];
 const wasmFile=crate=>path.join(dir,'server/native',crate,`${crate}.wasm`);
 for(const crate of crates)make(wasmFile(crate),'original\n');
 for(const f of ['package.json','package-lock.json','.npmrc','.env.example','.env.example.en','Dockerfile','docker-compose.yml','docker-compose.example.yml','docker-compose.cloudflare-tunnel.example.yml','docker-entrypoint.sh','server.js','.dockerignore','README.md','AGENTS.md','LICENSE.md','NOTICE.md','THIRD-PARTY-NOTICES.md','third-party/inventory.json','third-party/book-markup-embedded-notice.txt','third-party/review-status.json','frontend-build-receipt.json','update.sh','migrate.sh','tools/update.sh','tools/update-console.js','tools/update-health-probe.js','tools/update-deployment-proof.js','tools/run-image-fixture.sh','tools/qualify-image-docker.sh','tools/migrate_env.js','native-image-deps/package.json'])fs.copyFileSync(path.join(root,f),path.join(dir,f));
 make(path.join(dir,'tools/checks/v1222-shared-local-metadata-browser.js'),'// synthetic fixture input');
 for(const name of ['v1192-comic-native-smoke','v1178-native-image-smoke','v1181-native-image-budget-smoke','v1181-native-image-large-smoke','v846-library-cover-thumbnail-rendition-smoke','v854-cover-thumbnail-resource-limits-smoke','v854-cover-cache-index-prune-smoke','v1061-lossless-transfer-smoke'])make(path.join(dir,'tools/checks',name+'.js'),'// synthetic fixture input');
 make(path.join(dir,'tools/test-fixtures/illustrated-zip.mjs'),'// synthetic fixture input');
 make(path.join(dir,'tools/frontend-build-proof.js'),'exports.sourceDigest=()=>"source";exports.outputDigest=()=>"outputs";if(require.main===module&&process.env.MOCK_REBUILD_FRONTEND==="1"&&require("../frontend-build-receipt.json").publicDigest!=="dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd")process.exit(1);');
 make(path.join(dir,'server/version-contract.js'),`exports.BUILD_ID=${JSON.stringify(build)};`);make(path.join(dir,'server/services/release-state-service.js'),'exports.assertReleaseDir=()=>{};');
 make(path.join(dir,'frontend-build-receipt.json'),JSON.stringify({schema:1,build,sourceId:'a'.repeat(64),publicDigest:'b'.repeat(64)}));make(path.join(dir,'public/metadata-assets.json'),JSON.stringify({assetRevision:'c'.repeat(12)}));
 make(path.join(dir,'public/version.json'),JSON.stringify({buildId:build,releaseNumber:Number(build.split('v').at(-1))}));
 make(path.join(dir,'tools/prepare-native-image-deps.sh'),'echo MOCK_AUDIT_PASS\nprintf "{}\\n" > native-image-deps/package-lock.json\n');
 make(path.join(dir,'server/services/metadata-site-adapter-providers/old.js'),'retired fixture');
 make(path.join(dir,'.env'),envText);make(path.join(dir,'data/fixture'),'must survive');make(events);
 if(fail==='pending-candidate')make(path.join(dir,'DEPENDENCY_REFRESH_PENDING'),'UNQUALIFIED');
 const r=spawnSync(tty?'script':'bash',tty?['-q','-e','-c','bash '+entry+' '+args.join(' '),'/dev/null']:[entry,...args],{cwd:dir,env:{...process.env,TERM:tty?'xterm-256color':process.env.TERM,PATH:bin+':'+process.env.PATH,MUNLOOM_ROOT:dir,MUNLOOM_BACKUP_DIR:back,MOCK_EVENTS:events,MOCK_FAIL:fail,MOCK_REBUILD_FRONTEND:rebuildFrontend?"1":"0",MOCK_BUILD:build,MUNLOOM_IMAGE_FIXTURE_TIMEOUT_SECONDS:'10',MUNLOOM_HEALTH_ATTEMPTS:'3'},encoding:'utf8',timeout:60000,killSignal:'SIGKILL'});
 if(fail==='pending-candidate'){assert.equal(r.status,1);assert.match(r.stderr,/Unqualified dependency candidate/);assert.equal(fs.readFileSync(events,'utf8'),'');assert.equal(fs.readFileSync(path.join(dir,'.env'),'utf8'),envText);assert.equal(fs.readFileSync(path.join(dir,'data/fixture'),'utf8'),'must survive');assert(!fs.existsSync(back));console.log(JSON.stringify({scenario:label,exit:r.status,mock:true}));return;}
 if(tty){assert(r.stdout.split('\x1b[H\x1b[2J').length>15,'full screen refresh');assert(!r.stdout.includes('\x1b[2K'),'old single-line redraw');assert.match(r.stdout,/Munloom  \|  UPDATE/);assert.match(r.stdout,/1\/1 checks \| 0 failed/);assert.match(r.stdout,/100%/);assert.match(r.stdout,/DEPLOY_OK/);assert(!r.stdout.includes('private-fixture-value'));}
 else if(!args.includes('--pretty'))assert(!r.stdout.includes('\x1b'),'redirected output must not use ANSI');
 if(args.includes('--pretty')&&!tty){assert.match(r.stdout,/Munloom  \|  UPDATE/);assert.match(r.stdout,/stages complete/);assert(!r.stdout.includes('\x1b'));assert(!r.stdout.includes('===== phase='));if(expected===0){assert.match(r.stdout,/100%/);assert.match(r.stdout,/1\/1 checks \| 0 failed/);}else {assert.match(r.stderr,/\[FAILED\]/);assert.match(r.stdout,/1\/1 checks \| 1 failed/);}}
 assert.equal(r.status,expected,`${label}: ${r.error||''}\n${r.stdout}\n${r.stderr}`);
 const backup=path.join(back,fs.readdirSync(back).find(n=>/^\d/.test(n))),log=fs.readFileSync(path.join(backup,'update.log'),'utf8'),state=fs.readFileSync(path.join(backup,'status.tsv'),'utf8'),calls=fs.readFileSync(events,'utf8');
 assert.equal(calls.includes('npm run build:frontend'),rebuildFrontend,'rebuild only when receipt is stale');
 const rustFailure=fail==='rust-build'||fail==='missing-wasm';
 if(!rustFailure){const full=entry==='update.sh'?!args.includes('--core'):args.includes('--regression');assert.equal(calls.includes('npm run check:release-regression -- --core'),!full,'regression default / legacy mode');}
 assert.equal(fs.readFileSync(path.join(backup,'.env'),'utf8'),envText);assert(!log.includes('private-fixture-value'));assert.equal(fs.readFileSync(path.join(dir,'data/fixture'),'utf8'),'must survive');assert.equal(fs.existsSync(path.join(backup,'regression-progress.json')),!rustFailure);assert.equal(fs.readFileSync(path.join(dir,'server/services/metadata-site-adapter-providers/old.js'),'utf8'),'retired fixture');
 assert.match(calls,/docker buildx build --target rust-artifacts/);
 assert.doesNotMatch(calls,/npm run build:rust/);
 if(rustFailure||expected===0)for(const crate of crates)assert.equal(fs.readFileSync(wasmFile(crate),'utf8'),expected===0?`generated-${crate}\n`:'original\n');
 if(fail==='health-delay'){assert.match(log,/attempt=1.*exit=1/);assert.match(log,/attempt=2.*exit=0/);}
 if(expected===0){assert.match(state,/done\tsuccess/);if(entry==='update.sh'?!args.includes('--build-only'):args.includes('--deploy')){assert.match(log,/DEPLOY_OK/);assert.match(calls,/compose stop munloom[\s\S]*compose up/);assert.equal(fs.readFileSync(path.join(backup,'data/fixture'),'utf8'),'must survive');}else{assert.match(log,/BUILD_OK/);assert.doesNotMatch(calls,/compose (?:stop|up)/);assert(!fs.existsSync(path.join(backup,'data')));assert.match(r.stdout,/15\/15 stages complete/);}assert.match(fs.readFileSync(path.join(dir,'.env'),'utf8'),/CUSTOM_ONLY=preserve/);assert.match(fs.readFileSync(path.join(dir,'.env'),'utf8'),/^# TXT Reader template language: en$/m);}
 else if(['start-fail','started-then-failed','recreate-before-remove'].includes(fail)){
  assert.match(state,/replacing\tfailed:51/);assert(fs.existsSync(path.join(backup,'data/fixture')));
  assert.equal(fs.existsSync(path.join(backup,'recovered-before-start')),fail!=='started-then-failed');
  assert.equal(calls.split('compose up').length-1,fail==='start-fail'?2:1);
  assert.equal(fs.readFileSync(path.join(dir,'.env'),'utf8')===envText,fail!=='started-then-failed');
 }
 else if(fail==='stale-image'){
  assert.match(state,/replacing\tfailed:1/);
  assert.match(r.stderr,/Running container does not use the qualified image/);
  assert.doesNotMatch(log,/DEPLOY_OK/);
  assert.match(calls,/compose up/);
  assert.doesNotMatch(calls,/compose exec/);
  assert.equal(fs.readFileSync(path.join(backup,'data/fixture'),'utf8'),'must survive');
 }
 else if(fail==='missing-wasm'){
  assert.match(r.stderr,/Missing Docker WASM artifact: library-fingerprint/);
  assert.equal(fs.readFileSync(path.join(dir,'.env'),'utf8'),envText);
  assert.doesNotMatch(calls,/compose (?:stop|up)/);
 }
 else if(['health-check','health-identity','health-empty'].includes(fail)){
  assert.match(state,/health-check\tfailed:1/);
  assert.match(calls,/compose up/);
  assert.match(calls,/compose exec/);
  assert.doesNotMatch(log,/DEPLOY_OK/);if(fail==='health-check'){assert.match(log,/attempt=3.*exit=1/);assert.match(log,/stderr: fixture transport failure/);}else if(fail==='health-identity'){assert.match(log,/attempt=1.*exit=42.*package-identity-mismatch/);assert.doesNotMatch(log,/attempt=2/);}else assert.match(log,/invalid success proof/);
  assert.doesNotMatch(calls,/docker start /);
  assert.match(fs.readFileSync(path.join(backup,'image-tag'),'utf8'),/^munloom-rollback:/);
  assert.equal(fs.readFileSync(path.join(backup,'data/fixture'),'utf8'),'must survive');
  assert.match(r.stderr,/restore the pre-update data and env together/);
 }
 else{assert.equal(fs.readFileSync(path.join(dir,'.env'),'utf8'),envText);assert.match(log,new RegExp('command exit='+expected));assert.match(state,new RegExp('failed:'+expected));assert(!calls.includes('compose up'));if(fail==='config'){assert.match(calls,/docker start [0-9a-f]{64}/);assert(fs.existsSync(path.join(backup,'data/fixture')));}else{assert(!calls.includes('compose stop'));assert(!fs.existsSync(path.join(backup,'data')));}}
 if(fail==='preflight'||fail==='start-fail'){
  const candidate=JSON.parse(fs.readFileSync(path.join(backup,'qualified.json')));assert.equal(candidate.image,qualifiedImage);
  if(fail==='preflight')assert.match(state,/deployment-preflight\tfailed:49/);
  make(path.join(dir,'docker-compose.override.yml'),'services:\n  munloom:\n    security_opt:\n      - apparmor=unconfined\n');
  const override=fs.readFileSync(path.join(dir,'docker-compose.override.yml'));
  const resumeEnv={...process.env,PATH:bin+':'+process.env.PATH,MUNLOOM_ROOT:dir,MUNLOOM_BACKUP_DIR:back,MOCK_EVENTS:events,MOCK_FAIL:'',MOCK_REBUILD_FRONTEND:'0',MOCK_BUILD:build,MUNLOOM_IMAGE_FIXTURE_TIMEOUT_SECONDS:'10'};
  const resume=()=>spawnSync('bash',['update.sh','--resume='+path.basename(backup),'--plain'],{cwd:dir,env:resumeEnv,encoding:'utf8',timeout:60000});
  const change=path.join(dir,'server/version-contract.js'),original=fs.readFileSync(change);fs.appendFileSync(change,'// changed');let rr=resume();assert.notEqual(rr.status,0);assert.match(rr.stderr,/Qualified source or Compose configuration changed/);fs.writeFileSync(change,original);
  const envOriginal=fs.readFileSync(path.join(dir,'.env'));fs.appendFileSync(path.join(dir,'.env'),'\nCUSTOM_CHANGED=1\n');rr=resume();assert.notEqual(rr.status,0);assert.match(rr.stderr,/Qualified environment changed/);fs.writeFileSync(path.join(dir,'.env'),envOriginal);
  fs.appendFileSync(path.join(dir,'docker-compose.override.yml'),'      - seccomp=unconfined\n');rr=resume();assert.notEqual(rr.status,0);assert.match(rr.stderr,/Qualified source or Compose configuration changed/);fs.writeFileSync(path.join(dir,'docker-compose.override.yml'),override);
  resumeEnv.MOCK_FAIL='bad-tag';rr=resume();assert.notEqual(rr.status,0);assert.match(rr.stderr,/Qualified image is missing or tag changed/);resumeEnv.MOCK_FAIL='';
  const before=fs.readFileSync(events,'utf8');rr=resume();assert.equal(rr.status,0,rr.stdout+'\n'+rr.stderr);const extra=fs.readFileSync(events,'utf8').slice(before.length);assert(!/npm |docker buildx build|compose .* build munloom/.test(extra));assert.match(extra,/DEPLOYMENT_PREFLIGHT_OK/);assert.match(rr.stdout,/DEPLOY_OK/);assert.deepEqual(fs.readFileSync(path.join(dir,'docker-compose.override.yml')),override);
  console.log(JSON.stringify({scenario:label+'-resume',sourceMutationRejected:true,envMutationRejected:true,imageTagMutationRejected:true,otherSecurityChangeRejected:true,overridePreserved:true,noRebuild:true}));
 }
 if(fail==='regression'){assert.match(state,/regression\tfailed:42/);assert(!/compose .* build munloom/.test(calls));const retained=fs.readFileSync(path.join(backup,'failed-stage-path'),'utf8').trim();assert(fs.existsSync(retained));assert(!fs.readdirSync(retained).some(x=>x==='.env'||x.startsWith('.env.backup-')));assert(!fs.existsSync(path.join(retained,'server/services/metadata-site-adapter-providers')));}
 if(rustFailure){assert.match(state,new RegExp('rust-build\tfailed:'+expected));assert.doesNotMatch(calls,/compose .* build munloom/);}
 if(['regression','docker-build','image-modules','local-storage-smoke','image-smoke'].includes(fail))assert.deepEqual(fs.readFileSync(path.join(dir,'frontend-build-receipt.json')),Buffer.from(JSON.stringify({schema:1,build,sourceId:'a'.repeat(64),publicDigest:'b'.repeat(64)})),'failed qualification must not publish frontend receipt');
 if(fail==='local-storage-smoke'){assert.match(state,/local-storage-smoke\tfailed:47/);assert.match(calls,/docker rm -f munloom-qa-/);}
 if(fail==='image-smoke'){assert.match(state,/image-smoke\tfailed:43/);assert.match(calls,/docker rm -f munloom-qa-/);assert.match(fs.readFileSync(path.join(backup,'image-fixture-progress.tsv'),'utf8'),/exit=43/);}
 console.log(JSON.stringify({scenario:label,exit:r.status,state:state.trim().split('\t').slice(1),mock:true}));
}
try{run('pending-candidate','pending-candidate',1,['--deploy']);run('rust-build-fail','rust-build',48,['--deploy']);run('rust-export-incomplete','missing-wasm',1,['--deploy']);run('regression-fail','regression',42,['--deploy','--regression','--keep-failed-stage','--pretty']);run('docker-fail','docker-build',45,['--deploy']);run('image-modules-fail','image-modules',46,['--deploy']);run('storage-fail','local-storage-smoke',47,['--deploy']);run('image-fail','image-smoke',43,['--deploy']);run('config-fail','config',44,['--deploy']);run('preflight-fail','preflight',49,['--deploy']);run('start-fail','start-fail',51,['--deploy']);run('started-then-failed','started-then-failed',51,['--deploy']);run('recreate-before-remove','recreate-before-remove',51,['--deploy']);run('same-build-stale-image-rejected','stale-image',1,['--deploy']);run('post-replacement-health-fail','health-check',1,['--deploy']);run('health-identity-rejected','health-identity',1,['--deploy']);run('health-empty-rejected','health-empty',1,['--deploy']);run('delayed-health-pass','health-delay',0,['--deploy']);run('deploy-pass','',0,['--deploy','--regression','--pretty']);run('stale-frontend-rebuild','',0,['--deploy','--plain'],true);run('build-only-pretty','',0,['--build-only','--pretty']);run('default-deploy','',0,[]);run('legacy-build-only','',0,['--pretty'],false,'tools/update.sh');if(spawnSync('script',['--version'],{stdio:'ignore'}).status===0)run('tty-deploy','',0,[],false,'update.sh',true);else console.log('TTY fixture skipped: util-linux script unavailable');console.log(JSON.stringify({pass:'v1194-update-flow',mockBuildAndDocker:true,rustBuildFailClosed:true,missingWasmRejected:true,regressionFailClosed:true,imageFailClosed:true,localStorageFailClosed:true,qualifiedImageEnforced:true,preReplaceRestart:true,postReplaceBackupPreserved:true,backupAndDeploy:true,privateLogs:true}));}finally{fs.rmSync(tmp,{recursive:true,force:true});}
