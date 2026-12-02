'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process'),{parseEnv}=require('node:util');
const {mergeEnv}=require('../migrate_env');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'v995-env-migrate-')),script=path.resolve(__dirname,'../migrate_env.js');let checks=0;
try{
 const from=path.join(dir,'.env'),template=path.join(dir,'.env.example'),out=path.join(dir,'.env.updated');
 const old="# old notes\r\nLOGINID=real-owner\r\nLOGINPW='dummy # $value `quoted`'\r\nMULTILINE=\"first\nsecond\"\r\nCUSTOM='${KEEP_LITERAL:-sample}'\r\nEMPTY=\r\nDUP=first\r\nDUP=last\r\nSYSTEM_RESTART_ENABLED=0\r\n";
 const next='# 계정과 세션\n# Admin name\nLOGINID=example\n\n# Password\nLOGINPW=example\n\n# New option\nLIBRARY_TRASH_PATH=\n\n# Optional\n# SYSTEM_RESTART_ENABLED=1\n';fs.writeFileSync(from,old);fs.writeFileSync(template,next);
 const merged=mergeEnv(old,next);const values=parseEnv(old),actual=parseEnv(merged.text);for(const [key,value]of Object.entries(values)){assert.equal(actual[key],value,key);checks++;}assert.equal(actual.LIBRARY_TRASH_PATH,'');assert(merged.text.includes('# Password'));assert.deepEqual(merged.summary.duplicateKeys,['DUP']);assert.equal(merged.text.match(/^DUP=/gm).length,1);checks+=4;
 function cli(args){return spawnSync(process.execPath,[script,'--from',from,'--template',template,...args],{encoding:'utf8'});}
 let result=cli(['--check']);assert.equal(result.status,0,result.stderr);assert(!fs.existsSync(out));assert.equal(fs.readFileSync(from,'utf8'),old);checks+=3;
 result=cli(['--out',out]);assert.equal(result.status,0,result.stderr);assert.deepEqual(parseEnv(fs.readFileSync(out,'utf8')),actual);assert.equal(fs.readFileSync(from,'utf8'),old);assert(!result.stdout.includes('dummy'));if(process.platform!=='win32')assert.equal(fs.statSync(out).mode&0o777,0o600);checks+=5;
 result=cli(['--out',out]);assert.equal(result.status,1);assert.deepEqual(parseEnv(fs.readFileSync(out,'utf8')),actual);checks+=2;
 result=cli(['--apply']);assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);assert.equal(fs.readFileSync(report.backup,'utf8'),old);assert.deepEqual(parseEnv(fs.readFileSync(from,'utf8')),actual);assert(!result.stdout.includes('dummy'));assert(report.restartRequired);checks+=5;
 assert.throws(()=>mergeEnv('PASSWORD="unfinished',next),/Unclosed/);assert.throws(()=>mergeEnv('unsupported text',next),/Unsupported/);checks+=2;
 const original=fs.readFileSync(from,'utf8');result=cli(['--out',from]);assert.equal(result.status,1);assert.equal(fs.readFileSync(from,'utf8'),original);checks+=2;
 const sync=fs.fsyncSync;let edited=false;try{fs.fsyncSync=function(fd){if(!edited){edited=true;fs.writeFileSync(from,'LOGINID=user-edited\n');}return sync(fd);};assert.throws(()=>require('../migrate_env').run(['--from',from,'--template',template,'--apply']),/source changed/);assert.equal(fs.readFileSync(from,'utf8'),'LOGINID=user-edited\n');checks+=2;}finally{fs.fsyncSync=sync;}
 const shipped=fs.readFileSync(path.resolve(__dirname,'../../.env.example'),'utf8'),imported=mergeEnv(old,shipped);for(const [key,value]of Object.entries(values))assert.equal(parseEnv(imported.text)[key],value);checks++;
 assert(!fs.readdirSync(dir).some(name=>name.includes('.tmp-')));checks++;
 assert.throws(()=>mergeEnv('BASE=/old\nTARGET=${BASE}/books\n','TARGET=/default\n'),/Interpolation order/);assert.equal(parseEnv(mergeEnv('BASE=/old\nTARGET=${BASE}/books\n','BASE=/default\nTARGET=/default\n').text).TARGET,'${BASE}/books');checks+=2;
 console.log(JSON.stringify({pass:'v995-env-migration-pass',checks,existingValuesPreserved:true,newDefaultsAdded:true,unknownSettingsPreserved:true,lastDuplicateWins:true,multilineAndSpecialCharacters:true,optionalVariablesActivatedWhenConfigured:true,dryRun:true,previewDoesNotModifySource:true,backupMatchesOriginal:true,atomicApply:true,privateFileMode:true,noValuesPrinted:true,malformedInputPreservesSource:true,existingOutputNotOverwritten:true}));
}finally{fs.rmSync(dir,{recursive:true,force:true});}
