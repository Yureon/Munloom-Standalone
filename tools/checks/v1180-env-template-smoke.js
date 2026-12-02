'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process'),{parseEnv}=require('node:util');
const {mergeEnv,scan}=require('../migrate_env');
const key='METADATA_COVER_SHELF_THUMB_EXECUTABLE';
const example=fs.readFileSync(path.resolve(__dirname,'../../.env.example'),'utf8');
const old=`${key}=custom-convert\nLOGINID=fixture\nLOGINPW='fixture # $literal'\nCUSTOM_ONLY=keep\n`;
for(const template of [`# ${key}=magick\n${key}=convert\n`,` ${key}=convert\n# ${key}=magick\n`,`# ${key}=magick\n# ${key}=convert\n${key}=convert\n# ${key}=other\n`,example]){
 const merged=mergeEnv(old,template);assert.equal(parseEnv(merged.text)[key],'custom-convert');assert.deepEqual(scan(merged.text).duplicates,[]);assert(merged.text.includes(`# ${key}=magick`));assert.equal(parseEnv(merged.text).CUSTOM_ONLY,'keep');assert.equal(mergeEnv(merged.text,template).text,merged.text);
}
const optional='# ONLY=one\n# ONLY=two\n';assert.equal(parseEnv(mergeEnv('ONLY=old\n',optional).text).ONLY,'old');assert(!Object.hasOwn(parseEnv(mergeEnv('',optional).text),'ONLY'));assert(mergeEnv('',optional).text.includes('# ONLY=two'));
for(const template of ['DUP=one\nDUP=two\n','# DUP=zero\nDUP=one\n# DUP=example\nDUP=two\n'])assert.throws(()=>mergeEnv('',template),/duplicate variable DUP/);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v1180-env-'));
try{
 const file=path.join(dir,'.env');fs.writeFileSync(file,old,{mode:0o600});const script=path.resolve(__dirname,'../migrate_env.js');
 const check=spawnSync(process.execPath,[script,'--from',file,'--check'],{encoding:'utf8'});assert.equal(check.status,0,check.stderr);assert.equal(fs.readFileSync(file,'utf8'),old);
 const apply=spawnSync(process.execPath,[script,'--from',file,'--apply'],{encoding:'utf8'});assert.equal(apply.status,0,apply.stderr);const result=JSON.parse(apply.stdout);assert.equal(fs.readFileSync(result.backup,'utf8'),old);assert.equal(fs.statSync(file).mode&0o777,0o600);assert.equal(parseEnv(fs.readFileSync(file,'utf8'))[key],'custom-convert');assert(!apply.stdout.includes('fixture #'));
 console.log(JSON.stringify({pass:'v1180-env-template-smoke',actualTemplate:true,optionalBeforeAfter:true,duplicateActiveRejected:true,idempotent:true,checkAndApply:true,backup:true}));
}finally{fs.rmSync(dir,{recursive:true,force:true});}
