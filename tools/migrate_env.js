#!/usr/bin/env node
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{parseEnv}=require('node:util');
const fail=message=>{throw new Error(message);};
const assignment=/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;
const optional=/^\s*#\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/;
function scan(source,{template=false}={}){
 const lines=source.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n').split('\n'),records=[],seen=new Set(),duplicates=new Set();
 for(let i=0;i<lines.length;i++){
  const start=i,line=lines[i],match=assignment.exec(line)||(template?optional.exec(line):null);
  if(!match){if(!template&&line.trim()&&!line.trim().startsWith('#'))fail('Unsupported .env syntax at line '+(i+1)+'.');records.push({raw:line});continue;}
  const key=match[1],isOptional=!assignment.test(line);let value=match[2],quote=['"',"'",'`'].includes(value[0])?value[0]:'';
  if(quote){
   let cursor=1,closed=false;
   while(!closed){for(;cursor<value.length;cursor++){if(value[cursor]==='\\'&&quote==='"'){cursor++;continue;}if(value[cursor]===quote){closed=true;break;}}
    if(closed)break;if(++i>=lines.length)fail('Unclosed quoted value at line '+(start+1)+'.');value+='\n'+lines[i];
   }
  }
  const raw=lines.slice(start,i+1).join('\n');
  if(!isOptional){if(seen.has(key))duplicates.add(key);seen.add(key);}
  records.push({key,raw,optional:isOptional,line:start+1});
 }
 return {records,duplicates:[...duplicates]};
}
function detectLanguage(source){
 const marker=/^# TXT Reader template language: (ko|en)\s*$/m.exec(source);
 if(marker)return marker[1];
 return /^# (?:TXT Reader Multi|Munloom) environment template \(English\)/m.test(source)?'en':'ko';
}
// Rename only known operational keys, never secrets, paths or arbitrary values.
const namespaceKeys=['BIND_ADDRESS','DATA_DIR','RUST','INSTALL_SHARP','SHARP_MODULE','TEXT_ENCODING','TEXT_ENCODING_CANDIDATES'];
function migrateNamespace(source){
 const {records,duplicates}=scan(source),values=parseEnv(source),renamed=[];
 const names=new Set(namespaceKeys.map(k=>'TXT_READER_'+k));
 for(const key of names){if(!Object.hasOwn(values,key))continue;const next=key.replace('TXT_READER_','MUNLOOM_');
  if(duplicates.includes(key)||Object.hasOwn(values,next))fail('Conflicting legacy environment key: '+key+'; resolve manually.');
  renamed.push(key);
 }
 if(!renamed.length)return source;
 // Refuse references whose semantics could change. Quoted literals are left intact;
 // no replacement ever occurs within a credential or a multiline value.
 for(const r of records){if(!r.key)continue;const raw=assignment.exec(r.raw.split('\n')[0])[2];if(raw.startsWith("'"))continue;
  for(const m of String(values[r.key]).replace(/\$\$/g,'').matchAll(/\$(?:\{([A-Za-z_][A-Za-z0-9_]*)(?=[}:?+\-])|([A-Za-z_][A-Za-z0-9_]*))/g))if(renamed.includes(m[1]||m[2]))fail('Legacy environment interpolation requires manual review: '+r.key+'.');
 }
 const result=records.map(r=>renamed.includes(r.key)?r.raw.replace(/^(\s*(?:export\s+)?)[A-Za-z_][A-Za-z0-9_]*(?=\s*=)/,'$1'+r.key.replace('TXT_READER_','MUNLOOM_')):r.raw).join('\n');
 const after=parseEnv(result);
 for(const [k,v] of Object.entries(values)){const expected=renamed.includes(k)?k.replace('TXT_READER_','MUNLOOM_'):k;if(after[expected]!==v)fail('Namespace value preservation failed: '+k+'.');}
 return result;
}
function mergeEnv(existing,template,{language='ko',pruneDefaults=false}={}){
 if(/^(?:#\s*)?MUNLOOM_DATA_DIR=/m.test(template))existing=migrateNamespace(existing);
 const old=scan(existing),next=scan(template,{template:true}),oldValues=parseEnv(existing),oldByKey=new Map(old.records.filter(r=>r.key).map(r=>[r.key,r])),known=new Set(),seen=new Set();let preserved=0,added=0;
 const removable=new Map();
 for(let i=1;i<next.records.length;i++){
  const r=next.records[i];
  if(r.optional&&next.records[i-1].raw==='# @optional-default')removable.set(r.key,r.raw.replace(/^# /,''));
 }
 // Avoid changing Compose interpolation semantics, including references to external variables.
 // Only exact, unquoted, audited default assignments are eligible; duplicates and custom values survive.
 const hasInterpolation=Object.values(oldValues).some(v=>v.includes('$'));
 const removed=new Set();
 if(pruneDefaults&&!hasInterpolation)for(const [key,raw] of removable){
  if(!old.duplicates.includes(key)&&oldByKey.get(key)?.raw===raw){oldByKey.delete(key);removed.add(key);}
 }
 const activeKeys=new Set(next.records.filter(r=>r.key&&!r.optional).map(r=>r.key));
 if(next.duplicates.length)fail('Template has duplicate variable '+next.duplicates[0]+'.');
 const output=next.records.map(record=>{
  if(!record.key)return record.raw;
  if(record.optional&&(activeKeys.has(record.key)||seen.has(record.key)))return record.raw;
  if(seen.has(record.key))fail('Template has duplicate variable '+record.key+'.');seen.add(record.key);known.add(record.key);
  if(oldByKey.has(record.key)){preserved++;return oldByKey.get(record.key).raw;}
  if(!record.optional)added++;return record.raw;
 });
 const unknown=[...oldByKey].filter(([key])=>!known.has(key));
 let result=output.join('\n').trimEnd();
 if(unknown.length)result+='\n\n\n\n\n# '+(language==='en'?'Additional settings from the existing .env (preserved even if absent from this template)':'기존 .env의 추가 설정 (새 템플릿에 없는 항목도 유지합니다)')+'\n'+unknown.map(([,record])=>record.raw).join('\n\n');
 result+='\n\n';const merged=parseEnv(result);
 for(const [key,value]of Object.entries(oldValues))if(!removed.has(key)&&merged[key]!==value)fail('Value preservation check failed for '+key+'.');
 // Compose expands references in assignment order. Refuse a semantic change
 // instead of silently changing paths or credentials when rearranging a file.
 const positions=new Map(scan(result).records.filter(r=>r.key).map(r=>[r.key,r.line]));
 for(const record of oldByKey.values()){
  if(assignment.exec(record.raw.split("\n")[0])[2].startsWith("'"))continue;const value=oldValues[record.key];
  for(const match of value.replace(/\$\$/g,'').matchAll(/\$(?:\{([A-Za-z_][A-Za-z0-9_]*)(?=[}:?+\-])|([A-Za-z_][A-Za-z0-9_]*))/g)){
   const dependency=match[1]||match[2];if(!positions.has(dependency))continue;
   if(old.duplicates.includes(dependency))fail('Referenced duplicate variable needs review: '+dependency+'.');
   if(dependency===record.key)continue;
   const before=oldByKey.has(dependency)&&oldByKey.get(dependency).line<record.line,after=positions.get(dependency)<positions.get(record.key);
   if(before!==after)fail('Interpolation order would change for '+record.key+' and '+dependency+'. Keep their original order in the template before retrying.');
  }
 }
 return {text:result,summary:{preserved,added,extra:unknown.length,duplicateKeys:old.duplicates,removedDefaults:[...removed]}};
}
function regular(file){const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink())fail('Use a regular file: '+file);return stat;}
function syncDir(dir){let fd;try{fd=fs.openSync(dir,'r');fs.fsyncSync(fd);}catch(error){const unsupported=['EINVAL','ENOTSUP','EOPNOTSUPP','ENOSYS'];if(process.platform==='win32')unsupported.push('EISDIR','EPERM');if(!unsupported.includes(error.code))throw error;}finally{if(fd!==undefined)fs.closeSync(fd);}}
function writePrivate(target,body,{replace=false,owner=null,beforeCommit=()=>{}}={}){
 const temporary=target+'.tmp-'+crypto.randomUUID();let fd;
 try{fd=fs.openSync(temporary,'wx',0o600);fs.writeFileSync(fd,body);if(owner&&process.platform!=='win32'){const current=fs.fstatSync(fd);if(current.uid!==owner.uid||current.gid!==owner.gid)fs.fchownSync(fd,owner.uid,owner.gid);}fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  beforeCommit();if(replace)fs.renameSync(temporary,target);else{fs.linkSync(temporary,target);fs.unlinkSync(temporary);}syncDir(path.dirname(target));
 }finally{if(fd!==undefined)fs.closeSync(fd);fs.rmSync(temporary,{force:true});}
}
function run(argv=process.argv.slice(2)){
 if(argv.includes('--help')){console.log('node tools/migrate_env.js [--from .env] [--template .env.example] [--out .env.updated | --apply] [--check] [--prune-defaults]\nDefault: create .env.updated, keeping the original. --apply: back up and atomically replace --from. Existing outputs are never overwritten. Default template language follows the existing file. --prune-defaults removes exact audited defaults only (standard Compose; review custom overrides). No values are printed.');return;}
 const args={from:'.env',template:null,out:'.env.updated',apply:false,check:false};let explicitOut=false;
 for(let i=0;i<argv.length;i++){const flag=argv[i];if(['--apply','--check','--prune-defaults'].includes(flag)){args[flag.slice(2)]=true;continue;}if(!['--from','--template','--out'].includes(flag)||!argv[i+1]||argv[i+1].startsWith('--'))fail('Unknown or incomplete option. Use --help.');args[flag.slice(2)]=argv[++i];if(flag==='--out')explicitOut=true;}
 if(args.apply&&explicitOut)fail('--apply and --out cannot be combined.');
 const from=path.resolve(args.from),stat=regular(from),original=fs.readFileSync(from),source=original.toString('utf8');
 const template=path.resolve(args.template||path.join(__dirname,detectLanguage(source)==='en'?'../.env.example.en':'../.env.example')),target=args.apply?from:path.resolve(args.out);
 if(target===template||from===template||!args.apply&&target===from)fail('Input, template and preview output must be separate files.');
 regular(template);const body=fs.readFileSync(template,'utf8');const result=mergeEnv(source,body,{language:detectLanguage(body),pruneDefaults:args['prune-defaults']===true});
 const unchanged=()=>{const current=regular(from);if(current.dev!==stat.dev||current.ino!==stat.ino||!fs.readFileSync(from).equals(original))fail('The source changed while migrating. Retry with the current .env.');};
 unchanged();if(args.check){console.log(JSON.stringify({ok:true,dryRun:true,...result.summary}));return;}
 let backup=null;
 if(args.apply){backup=from+'.backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID().slice(0,8);writePrivate(backup,original,{owner:stat});unchanged();}
 writePrivate(target,result.text,{replace:args.apply,owner:args.apply?stat:null,beforeCommit:unchanged});console.log(JSON.stringify({ok:true,output:target,backup,...result.summary,restartRequired:args.apply}));
}
if(require.main===module){try{run();}catch(error){console.error('Environment migration failed: '+(error.code==='EEXIST'?'Output already exists. Choose another --out path.':error.message));process.exitCode=1;}}
module.exports={mergeEnv,scan,run,detectLanguage,migrateNamespace};
