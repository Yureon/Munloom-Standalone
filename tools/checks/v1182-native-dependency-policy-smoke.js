'use strict';
// npm is mocked ONLY in this test of lock transaction and audit gating. Never
// publish these fixture locks or treat this as actual package/security audit.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'v1182-lock-'));
const dir=path.join(tmp,'native-image-deps'),bin=path.join(tmp,'bin'),log=path.join(tmp,'commands');fs.mkdirSync(dir);fs.mkdirSync(bin);fs.mkdirSync(path.join(tmp,'tools'));
for(const f of ['package.json','check-lock.js'])fs.copyFileSync(path.join(root,'native-image-deps',f),path.join(dir,f));fs.copyFileSync(path.join(root,'tools/prepare-native-image-deps.sh'),path.join(tmp,'tools/prepare-native-image-deps.sh'));
const manifest=require(path.join(dir,'package.json')),pin=manifest.dependencies.sharp;assert.match(pin,/^\d+\.\d+\.\d+$/);
const makeLock=(version)=>{const make=(v)=>({version:v,resolved:'https://registry.npmjs.org/fixture/-/fixture.tgz',integrity:'sha512-Zml4dHVyZQ=='});return {lockfileVersion:3,packages:{'':{dependencies:{sharp:version}},'node_modules/sharp':make(version),...Object.fromEntries(['x64','arm64'].flatMap(a=>['sharp-linux-','sharp-libvips-linux-'].map(n=>['node_modules/@img/'+n+a,make('1.0.0')])) )}};};
fs.writeFileSync(path.join(tmp,'new-lock.json'),JSON.stringify(makeLock(pin)));
fs.writeFileSync(path.join(bin,'npm'),`#!/usr/bin/env bash\nset -e\nprintf '%s\\n' "$*" >> "$MOCK_LOG"\nif [[ $1 == install ]]; then cp "$MOCK_LOCK" package-lock.json; elif [[ $1 == audit && \${AUDIT_FAIL:-0} == 1 ]]; then exit 42; fi\n`,{mode:0o755});
const lock=path.join(dir,'package-lock.json'),env={...process.env,PATH:bin+path.delimiter+process.env.PATH,MOCK_LOG:log,MOCK_LOCK:path.join(tmp,'new-lock.json')};
function run(fail=false){fs.writeFileSync(log,'');const result=spawnSync('bash',[path.join(tmp,'tools/prepare-native-image-deps.sh')],{env:{...env,AUDIT_FAIL:fail?'1':'0'},encoding:'utf8'});return {...result,commands:fs.readFileSync(log,'utf8')};}
try{
 let r=run(true);assert.equal(r.status,42,r.stderr);assert(!fs.existsSync(lock),'audit failure must not publish fresh lock');assert.match(r.commands,/install.*\naudit/s);
 r=run();assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(fs.readFileSync(lock)).packages[''].dependencies.sharp,pin);assert.match(r.stdout,/LOCK_STRUCTURE_OK/);
 r=run();assert.equal(r.status,0,r.stderr);assert(!r.commands.includes('install'),'same-version lock must be reused');assert.match(r.commands,/audit/);
 const old=JSON.stringify(makeLock('0.34.1'));fs.writeFileSync(lock,old);r=run(true);assert.equal(r.status,42,r.stderr);assert.equal(fs.readFileSync(lock,'utf8'),old,'failed upgrade must preserve previous lock');
 r=run();assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(fs.readFileSync(lock)).packages[''].dependencies.sharp,pin);
 const invalid=makeLock(pin);delete invalid.packages['node_modules/sharp'].integrity;fs.writeFileSync(lock,JSON.stringify(invalid));r=run();assert.notEqual(r.status,0);assert.equal(r.commands,'','corrupt same-version lock must not be silently rebuilt or audited');
 assert(!fs.readdirSync(dir).some(s=>s.startsWith('.lock-stage.')),'temporary locks removed');
 const update=fs.readFileSync(path.join(root,'update.sh'),'utf8'),docker=fs.readFileSync(path.join(root,'Dockerfile'),'utf8'),qualifier=fs.readFileSync(path.join(root,'tools/qualify-image-docker.sh'),'utf8');assert(update.indexOf('step bash tools/prepare-native-image-deps.sh')<update.indexOf('step nice -n 10 npm ci'));assert(update.includes('tools/qualify-image-docker.sh'));assert(!docker.includes('0.34.1')&&!docker.includes('0.35.5'));assert(!qualifier.includes('0.34.1')&&!qualifier.includes('0.35.5'));assert(docker.includes("require('/opt/munloom-image/package.json').dependencies.sharp"));
 console.log(JSON.stringify({pass:'v1182-native-dependency-policy',mockNpm:true,missingLock:true,exactPinReuse:true,staleLockUpgrade:true,auditFailPreservesOld:true,malformedRejected:true,auditBeforeBuild:true,dynamicVersion:true}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
