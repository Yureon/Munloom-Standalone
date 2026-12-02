'use strict';
const a=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{parseEnv}=require('node:util');
const {scan,mergeEnv,detectLanguage}=require('../migrate_env');
const root=path.resolve(__dirname,'../..');
const ko=fs.readFileSync(path.join(root,'.env.example'),'utf8'),en=fs.readFileSync(path.join(root,'.env.example.en'),'utf8');
const assignments=s=>scan(s,{template:true}).records.filter(x=>x.key).map(x=>[x.key,x.raw,x.optional]);
a.deepEqual(assignments(ko),assignments(en));a.deepEqual(parseEnv(ko),parseEnv(en));a(!/[\uac00-\ud7a3]/.test(en));
const old="LOGINID=custom\nLOGINPW='private fixture'\nCLIENT_IP_HEADER=CF-Connecting-IP\nSYSTEM_RESTART_ENABLED=0\nEXTRA=keep\n";
const migrated=mergeEnv(old,en,{language:'en'}).text;a(!/[\uac00-\ud7a3]/.test(migrated));for(const [k,v]of Object.entries(parseEnv(old)))a.equal(parseEnv(migrated)[k],v);
a.equal(mergeEnv(migrated,en,{language:'en'}).text,migrated);
for(const name of ['docker-compose.yml','docker-compose.example.yml','docker-compose.cloudflare-tunnel.example.yml']){const s=fs.readFileSync(path.join(root,name),'utf8');a(s.includes('TRUSTED_PROXY_CIDRS=${TRUSTED_PROXY_CIDRS-127.0.0.0/8,::1/128}'),name+' must preserve explicit CIDRs');}
const defaults=scan(en,{template:true}).records.filter((r,i,all)=>r.optional&&all[i-1]?.raw==='# @optional-default');
a(defaults.length>0);for(const r of defaults)a(!Object.hasOwn(parseEnv(en),r.key));
const fullDefaults=defaults.map(r=>r.raw.slice(2)).join('\n')+'\n';
const oldWithDefaults='# TXT Reader template language: en\n'+fullDefaults+'CUSTOM_ONLY=keep\n';
const noPrune=mergeEnv(oldWithDefaults,en,{language:'en'});for(const r of defaults)a(Object.hasOwn(parseEnv(noPrune.text),r.key));
const compact=mergeEnv(oldWithDefaults,en,{language:'en',pruneDefaults:true});a.equal(compact.summary.removedDefaults.length,defaults.length);a.equal(parseEnv(compact.text).CUSTOM_ONLY,'keep');for(const r of defaults)a(!Object.hasOwn(parseEnv(compact.text),r.key));
a.equal(mergeEnv(compact.text,en,{language:'en',pruneDefaults:true}).text,compact.text);
const custom=defaults[0].key+'=999\nCUSTOM_ONLY=keep\n';a.equal(parseEnv(mergeEnv(custom,en,{pruneDefaults:true}).text)[defaults[0].key],'999');
a.equal(mergeEnv(fullDefaults+'CUSTOM_ONLY=${'+defaults[0].key+'}\n',en,{pruneDefaults:true}).summary.removedDefaults.length,0);
a(!mergeEnv(fullDefaults+defaults[0].raw.slice(2)+'\n',en,{pruneDefaults:true}).summary.removedDefaults.includes(defaults[0].key));
a.equal(detectLanguage(en),'en');a.equal(detectLanguage(ko),'ko');a.equal(detectLanguage('# TXT Reader Multi environment template (English)\n'),'en');
const os=require('node:os'),{execFileSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'txt-env-language-'));
try {
 const source=path.join(temp,'.env');fs.writeFileSync(source,oldWithDefaults,{mode:0o600});
 const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[path.join(root,'tools/migrate_env.js'),'--from',source,...args],{encoding:'utf8'}));
 const preview=cli('--prune-defaults','--check');a.equal(preview.removedDefaults.length,defaults.length);a.equal(fs.readFileSync(source,'utf8'),oldWithDefaults);
 const applied=cli('--prune-defaults','--apply');a.equal(fs.readFileSync(applied.backup,'utf8'),oldWithDefaults);a.equal(detectLanguage(fs.readFileSync(source,'utf8')),'en');a.equal(parseEnv(fs.readFileSync(source,'utf8')).CUSTOM_ONLY,'keep');
 if(process.platform!=='win32')a.equal(fs.statSync(applied.backup).mode&0o777,0o600);
} finally {fs.rmSync(temp,{recursive:true,force:true});}
console.log(JSON.stringify({pass:'v1222-env-english',assignments:assignments(en).length,active:Object.keys(parseEnv(en)).length,exactParity:true,existingValuesPreserved:true,optionalDefaults:defaults.length,explicitPrune:true,interpolationProtected:true}));
