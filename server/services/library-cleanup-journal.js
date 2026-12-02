'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {atomicWriteJsonAsync,fsyncDirectoryAsync}=require('../repositories/json-file-store');
const LIMIT=128*1024*1024;
function createLibraryCleanupJournal(statePath,libraryRoot){
  let cursor=0,generation=null,tail=Promise.resolve();
  function serial(operation){const next=tail.catch(()=>{}).then(operation);tail=next;return next;}
  const events=statePath&&statePath+'.events';
  async function append(record){
    if(!statePath)return;
    const text=JSON.stringify({...record,generation})+'\n';
    const size=await fs.promises.stat(events).then(s=>s.size,error=>{if(error.code==='ENOENT')return 0;throw error;});
    if(size+Buffer.byteLength(text)>LIMIT)throw Object.assign(new Error('정리 기록 저장 한도를 초과했습니다.'),{code:'LIBRARY_CLEANUP_JOURNAL_LIMIT'});
    const handle=await fs.promises.open(events,'a',0o600);
    try{await handle.writeFile(text);await handle.sync();}finally{await handle.close();}
  }
  async function resetNow(job){
    if(!statePath)return;
    const {verified,...snapshot}=job;
    if(Buffer.byteLength(JSON.stringify(snapshot))>LIMIT)throw new Error('정리 계획 저장 한도를 초과했습니다.');
    const nextGeneration=randomUUID();
    await atomicWriteJsonAsync(statePath,{schema:1,libraryRoot,generation:nextGeneration,job:snapshot});
    generation=nextGeneration;
    await fs.promises.writeFile(events,'',{mode:0o600});
    const handle=await fs.promises.open(events,'r+');try{await handle.sync();}finally{await handle.close();}
    await fsyncDirectoryAsync(path.dirname(statePath));cursor=snapshot.results.length;
  }
  function reset(job){const {verified,...snapshot}=job;const results=job.results.slice();return serial(()=>resetNow({...snapshot,results}));}
  function checkpoint(job){
    const {items,verified,results,...state}=job;
    const end=results.length;
    return serial(async()=>{await append({jobId:state.id,type:'checkpoint',state,results:results.slice(cursor,end)});cursor=end;});
  }
  function intent(job,item){const record={jobId:job.id,type:'intent',id:item.candidate.id,path:item.candidate.relativePath};return serial(()=>append(record));}
  async function load(){
    if(!statePath)return null;
    let snapshot;
    try{const stat=await fs.promises.stat(statePath);if(stat.size>LIMIT)throw new Error('정리 기록 크기가 올바르지 않습니다.');snapshot=JSON.parse(await fs.promises.readFile(statePath,'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}
    if(snapshot.schema!==1||snapshot.libraryRoot!==libraryRoot||!Array.isArray(snapshot.job?.items))throw new Error('정리 기록을 확인할 수 없습니다.');
    if(snapshot.job.results!==undefined&&!Array.isArray(snapshot.job.results))throw new Error('정리 기록을 확인할 수 없습니다.');
    generation=snapshot.generation||null;
    const job={...snapshot.job,verified:[],results:snapshot.job.results||[]},pending=new Map();
    let text='';try{if((await fs.promises.stat(events)).size>LIMIT)throw new Error('정리 기록 크기가 올바르지 않습니다.');text=await fs.promises.readFile(events,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
    const end=text.lastIndexOf('\n')+1;
    for(const line of text.slice(0,end).split('\n').filter(Boolean)){
      const entry=JSON.parse(line);if(entry.jobId!==job.id||(entry.generation||null)!==generation)continue;
      if(entry.type==='intent')pending.set(entry.id,entry);
      else if(entry.type==='checkpoint'){
        if(!entry.state||entry.state.id!==job.id||!Array.isArray(entry.results))throw new Error('정리 기록을 확인할 수 없습니다.');
        Object.assign(job,entry.state);job.results.push(...entry.results);
        for(const result of entry.results)if(['trashed','skipped','recovery-required','pending'].includes(result.status))pending.delete(result.id);
      }else throw new Error('정리 기록을 확인할 수 없습니다.');
    }
    if(end!==text.length){const h=await fs.promises.open(events,'r+');try{await h.truncate(end);await h.sync();}finally{await h.close();}}
    cursor=job.results.length;return {job,pending:[...pending.values()]};
  }
  return {load,reset,checkpoint,intent};
}
module.exports={createLibraryCleanupJournal};
