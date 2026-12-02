'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setImmediate:yieldIo } = require('node:timers/promises');
const {createLibraryCleanupJournal}=require('./library-cleanup-journal');
const {grouped,cleanupRelations,cleanupSelection}=require('./library-cleanup-selection');
const PASS = 'v965-library-cleanup-bulk-trash-pass';
const ACTIVE = new Set(['verifying','applying']);
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
const TTL = 30 * 60 * 1000;
function fail(message, code = 'LIBRARY_CLEANUP_PLAN_STALE', status = 409) { return Object.assign(new Error(message), { code, status, statusCode:status }); }
function signature(stat) { return ['dev','ino','size','mtimeNs','ctimeNs'].map(key=>String(stat[key])).join(':'); }
function selectionKey(items) {
  return crypto.createHash('sha256').update(JSON.stringify(items.map(x=>[x.canonical.id,x.canonical.relativePath,x.canonical.bytes,x.canonical.mtimeMs,x.candidate.id,x.candidate.relativePath,x.candidate.bytes,x.candidate.mtimeMs]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))))).digest('hex');
}
function createLibraryCleanupBulkService({ libraryService, cleanupService, getFileopsService, preferenceService = null, onComplete = null, journalPath = null } = {}) {
  let job = null;
  let task = null;
  let running = false,stopping=false,loadError=null;
  const journal=createLibraryCleanupJournal(journalPath,path.resolve(libraryService.safeJoinUnderLibrary('')));
  const ready=journal.load().then(async restored=>{
    if(!restored)return;
    job=restored.job;
    // Per-file intent records bridge a crash after rename but before the
    // outcome checkpoint. Trash metadata is authoritative for applied moves.
    const fileops=getFileopsService?.();
    if(restored.pending.length && !fileops)throw new Error('파일 관리 기능이 준비되지 않았습니다.');
    const trash=restored.pending.length ? (await fileops.listTrashEntries()).items : [];
    for(const intent of restored.pending){
      const match=trash.find(item=>item.novelId===intent.id && item.originalRelativePath===intent.path && Number(item.deletedAt)>=job.createdAt);
      if(match){job.movedCount++;job.results.push({id:intent.id,path:intent.path,status:'trashed',trashId:match.id,recovered:true});}
      else {let present=false;try{await inspect(intent.path);present=true;}catch{}job.results.push({id:intent.id,path:intent.path,status:present?'pending':'recovery-required',reason:'작업 결과를 먼저 확인해 주세요.'});if(!present)job.recoveryRequired=true;}
    }
    if(['verifying','ready','applying','interrupted'].includes(job.status)){const cancelled=job.cancelRequested===true;job.status=cancelled?'cancelled':'interrupted';job.verified=[];job.readyCount=0;job.cancelRequested=cancelled;job.currentPath=undefined;}
    await journal.checkpoint(job);
  }).catch(error=>{loadError=error;job={id:'recovery',status:'failed',error:error.message,results:[],items:[],verified:[],recoveryRequired:true};});
  async function available(){await ready;if(loadError)throw fail(loadError.message,'LIBRARY_CLEANUP_RECOVERY_REQUIRED',503);if(stopping)throw fail('서버 재시작 후 재개 대기','LIBRARY_CLEANUP_STOPPING',503);}
  function launch(operation){
    running=true;
    task=operation().catch(async error=>{job.status=stopping?'interrupted':'failed';job.error=error.message;job.recoveryRequired=true;try{await journal.checkpoint(job);}catch{}}).finally(()=>{running=false;});
  }

  async function inspect(relativePath, expected = null) {
    if (!relativePath || /^(?:[\\/]|[a-z]:)/i.test(relativePath) || String(relativePath).split(/[\\/]/).some(p=>!p||p==='.'||p==='..')) throw fail('안전하지 않은 파일 경로입니다.', 'LIBRARY_CLEANUP_UNSAFE_PATH');
    const root = path.resolve(libraryService.safeJoinUnderLibrary(''));
    const abs = path.resolve(libraryService.safeJoinUnderLibrary(relativePath));
    const rel = path.relative(root, abs);
    if (!rel || rel.startsWith('..'+path.sep) || path.isAbsolute(rel)) throw fail('라이브러리 밖의 경로입니다.');
    let current = root;
    const rootStat = await fs.promises.lstat(root);
    if (rootStat.isSymbolicLink()) throw fail('심볼릭 링크 루트는 정리할 수 없습니다.');
    for (const part of rel.split(path.sep)) {
      current = path.join(current,part);
      const stat = await fs.promises.lstat(current);
      if (stat.isSymbolicLink()) throw fail('심볼릭 링크 경로는 정리할 수 없습니다.');
    }
    const stat = await fs.promises.lstat(abs,{bigint:true});
    if (!stat.isFile()) throw fail('일반 파일만 정리할 수 있습니다.');
    const sig = signature(stat);
    if (expected && expected !== sig) throw fail('검증 이후 파일이 변경되었습니다.');
    return {abs,signature:sig,bytes:Number(stat.size)};
  }
  async function hashFile(file) {
    const handle = await fs.promises.open(file.abs, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      if (signature(await handle.stat({bigint:true})) !== file.signature) throw fail('파일이 변경되었습니다.');
      const hash = crypto.createHash('sha256');
      const buffer = Buffer.allocUnsafe(1024*1024);
      for (;;) { if(job.cancelRequested||stopping)throw fail('중지 요청됨','LIBRARY_CLEANUP_CANCELLED');const {bytesRead}=await handle.read(buffer,0,buffer.length,null);if(!bytesRead)break;hash.update(buffer.subarray(0,bytesRead));job.verifiedBytes+=bytesRead; }
      if (signature(await handle.stat({bigint:true})) !== file.signature) throw fail('검증 중 파일이 변경되었습니다.');
      return hash.digest('hex');
    } finally {await handle.close();}
  }
  async function readTextBytes(file) {
    const handle = await fs.promises.open(file.abs,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
    try {
      if(signature(await handle.stat({bigint:true}))!==file.signature)throw fail('파일이 변경되었습니다.');
      const buffer=Buffer.alloc(file.bytes);let offset=0;
      while(offset<buffer.length){if(job.cancelRequested||stopping)throw fail('중지 요청됨','LIBRARY_CLEANUP_CANCELLED');const r=await handle.read(buffer,offset,Math.min(1024*1024,buffer.length-offset),offset);if(!r.bytesRead)throw fail('파일이 변경되었습니다.');offset+=r.bytesRead;job.verifiedBytes+=r.bytesRead;}
      if(signature(await handle.stat({bigint:true}))!==file.signature)throw fail('검증 중 파일이 변경되었습니다.');
      return buffer.length>=3&&buffer.subarray(0,3).equals(Buffer.from([239,187,191]))?buffer.subarray(3):buffer;
    } finally {await handle.close();}
  }
  function status() {
    if(!job)return {pass:PASS,status:'idle'};
    const {items,verified,...publicJob}=job;
    return {...publicJob,pass:PASS,results:job.results.slice(-100),resultsTruncated:job.results.length>100};
  }
  function ensureAvailable() {if(running||(job&&ACTIVE.has(job.status)))throw fail('현재 정리 작업이 진행 중입니다.','LIBRARY_CLEANUP_BUSY');}
  async function preview(input={}) {
    await available();ensureAvailable();
    const relations=cleanupRelations(input),policy=grouped(input)?'grouped':'verified';
    if(!relations.length)throw fail('검증할 중복·이전본 관계를 선택하세요.','LIBRARY_CLEANUP_SELECTION_EMPTY',400);
    // Reserve before awaiting so simultaneous requests cannot start two verifiers.
    job={id:crypto.randomUUID(),status:'verifying',createdAt:Date.now(),relations,policy,total:0,checked:0,readyCount:0,movedCount:0,skippedCount:0,verifiedBytes:0,results:[],items:[],verified:[],cancelRequested:false};
    try {
      const plan=await cleanupService.buildPlan({force:true});
      const matchesPlan = policy==='grouped'&&input.groupedHash ? input.groupedHash===plan.groupedHash : input.verificationHash
        ? input.verificationHash === plan.verificationHash
        : input.planHash && input.planHash === plan.planHash;
      if(!matchesPlan)throw fail('미리보기 이후 계획이 변경되었습니다. 판정 미리보기를 다시 실행하세요.');
      job.preferenceRevision=plan.preferenceRevision ?? (preferenceService?.getRevision?.() || 0);
      if(job.preferenceRevision !== (preferenceService?.getRevision?.() || 0))throw fail('묶음 또는 대표 지정이 변경되었습니다.');
      job.items=cleanupSelection(plan,relations,policy);job.total=job.items.length;
      job.displayOnlyGroupCount=(policy==='grouped'?plan.summary.multiFileDisplayOnlyGroupCount:plan.summary.displayOnlyGroupCount)||0;
      if(job.total>100000)throw fail('한 번에 최대 100,000개를 검증할 수 있습니다.','LIBRARY_CLEANUP_BATCH_LIMIT',400);
      await journal.reset(job);launch(verify);
      return status();
    } catch(error){job.status='failed';job.error=error.message;throw error;}
  }
  async function verify() {
    const canonicalHashes = new Map();
    let canonicalText = null;
    async function canonicalHash(file) {
      const key=file.abs+'\0'+file.signature;
      if(canonicalHashes.has(key))return canonicalHashes.get(key);
      const value=await hashFile(file);canonicalHashes.set(key,value);
      if(canonicalHashes.size>128)canonicalHashes.delete(canonicalHashes.keys().next().value);
      return value;
    }
    for(const item of job.items){
      if(job.cancelRequested||stopping)break;
      job.currentPath=item.candidate.relativePath;
      try {
        const canonical=await inspect(item.canonical.relativePath),candidate=await inspect(item.candidate.relativePath);
        if(canonical.abs===candidate.abs)throw fail('대표 파일과 동일한 경로입니다.');
        let proof=job.policy==='grouped'?'owner-group-selection':'';
        if(!proof && canonical.bytes===candidate.bytes && await canonicalHash(canonical)===await hashFile(candidate))proof='full-sha256';
        else if(!proof&&item.candidate.relation==='superseded'&&/\.txt$/i.test(candidate.abs)&&/\.txt$/i.test(canonical.abs)){
          if(candidate.bytes>MAX_TEXT_BYTES||canonical.bytes>MAX_TEXT_BYTES)throw fail('64 MiB 이상 이전본은 수동 검토가 필요합니다.');
          const old=await readTextBytes(candidate);
          if(!canonicalText||canonicalText.key!==canonical.abs+'\0'+canonical.signature)canonicalText={key:canonical.abs+'\0'+canonical.signature,buffer:await readTextBytes(canonical)};
          const full=canonicalText.buffer;
          if(old.length&&full.includes(old))proof='full-byte-containment';
        }
        if(!proof)throw fail('대표 파일에 전체 내용이 보존되는지 확인되지 않았습니다.');
        await inspect(item.canonical.relativePath,canonical.signature);await inspect(item.candidate.relativePath,candidate.signature);
        job.verified.push({...item,canonicalSignature:canonical.signature,candidateSignature:candidate.signature});job.readyCount++;
        job.results.push({id:item.candidate.id,path:item.candidate.relativePath,status:'verified',proof});
      } catch(error){job.skippedCount++;job.results.push({id:item.candidate.id,path:item.candidate.relativePath,status:'skipped',reason:error.message});}
      job.checked++;if(job.checked%25===0)await journal.checkpoint(job);await yieldIo();
    }
    job.status=stopping?'interrupted':job.cancelRequested?'cancelled':'ready';job.verifiedAt=Date.now();delete job.currentPath;await journal.checkpoint(job);
  }
  async function apply(input={}) {
    await available();
    if(running||!job||input.jobId!==job.id||job.status!=='ready'||Date.now()-job.verifiedAt>TTL)throw fail('내용 검증을 다시 실행하세요.');
    if(job.policy==='grouped'&&input.confirmGrouped!==true)throw fail('내용이 다른 판본도 포함됩니다. 대표 파일은 유지합니다.','LIBRARY_CLEANUP_GROUP_CONFIRM_REQUIRED',400);
    const fileops=getFileopsService?.();if(!fileops)throw fail('파일 관리 기능이 준비되지 않았습니다.','LIBRARY_CLEANUP_UNAVAILABLE',503);
    job.status='applying';
    try {
      const plan=await cleanupService.buildPlan({force:true});
      const verifiedIds = new Set(job.verified.map(item=>item.candidate.id));
      const currentItems = (plan.verificationGroups || plan.groups).flatMap(group=>group.candidates
        .filter(candidate=>verifiedIds.has(candidate.id)).map(candidate=>({canonical:group.canonical,candidate})));
      // Recheck only proven pairs. An unrelated group or a sample-based label
      // changing must not discard a complete hash/containment proof. A changed
      // representative, membership, path, size or mtime still invalidates it.
      if((preferenceService?.getRevision?.() || 0)!==job.preferenceRevision||selectionKey(currentItems)!==selectionKey(job.verified))throw fail('대표 파일 또는 묶음이 변경되었습니다. 다시 검증하세요.');
      await journal.checkpoint(job);launch(()=>execute(fileops));
      return status();
    } catch(error){job.status='failed';job.error=error.message;throw error;}
  }
  async function execute(fileops){
    try {
      for(const item of job.verified){
        if(job.cancelRequested||stopping)break;
        job.currentPath=item.candidate.relativePath;
        try {
          await journal.intent(job,item);
          const result=await fileops.deleteNovel({novelId:item.candidate.id,deferCatalogRefresh:true,
            protectedPaths:[libraryService.safeJoinUnderLibrary(item.canonical.relativePath)],
            validateBeforeTrash:async(_novel,info)=>{
              if(path.resolve(info.absPath)!==path.resolve(libraryService.safeJoinUnderLibrary(item.candidate.relativePath)))throw fail('대상 경로가 변경되었습니다.');
              await inspect(item.canonical.relativePath,item.canonicalSignature);await inspect(item.candidate.relativePath,item.candidateSignature);
              if((preferenceService?.getRevision?.() || 0)!==job.preferenceRevision)throw fail('묶음 또는 대표 지정이 변경되었습니다.');
            }});
          job.movedCount++;job.results.push({id:item.candidate.id,path:item.candidate.relativePath,status:'trashed',trashId:result.trashId});
        } catch(error){job.skippedCount++;job.results.push({id:item.candidate.id,path:item.candidate.relativePath,status:error.operationApplied?'recovery-required':'skipped',reason:error.message});if(error.operationApplied)throw error;}
        await journal.checkpoint(job);await yieldIo();
      }
      job.status=stopping?'interrupted':job.cancelRequested?'cancelled':'completed';
    } finally {
      await fileops.flushDeferredCatalogRefresh?.('owner-library-cleanup');cleanupService.invalidatePlanCache();delete job.currentPath;await journal.checkpoint(job);
      if(onComplete)await onComplete(status());
    }
  }
  async function cancel(input={}){await ready;if(!job||job.id!==input.jobId)throw fail('작업을 찾을 수 없습니다.');job.cancelRequested=true;if(['ready','interrupted'].includes(job.status))job.status='cancelled';await journal.checkpoint(job);return status();}
  async function resume(input={}){
    await available();ensureAvailable();if(!job||job.id!==input.jobId||job.status!=='interrupted')throw fail('내용 검증을 다시 실행하세요.');
    // Reserve before awaiting the plan, just as preview/apply do. A second
    // resume must not launch another verifier against the same result log.
    job.status='verifying';
    let plan;
    try{plan=await cleanupService.buildPlan({force:true});}
    catch(error){job.status=job.cancelRequested?'cancelled':'interrupted';throw error;}
    if(job.cancelRequested||stopping){job.status=job.cancelRequested?'cancelled':'interrupted';await journal.checkpoint(job);return status();}
    const processed=new Set(job.results.filter(result=>['trashed','recovery-required'].includes(result.status)).map(result=>result.id));
    const candidates=(plan.verificationGroups||plan.groups).flatMap(group=>group.candidates.map(candidate=>({canonical:group.canonical,candidate,groupId:group.groupId,title:group.title})));
    const byId=new Map(candidates.map(item=>[item.candidate.id,item]));
    const remaining=[];
    for(const previous of job.items){
      if(processed.has(previous.candidate.id))continue;
      const current=byId.get(previous.candidate.id);
      if(current && current.candidate.relativePath===previous.candidate.relativePath && current.canonical.id===previous.canonical.id && current.canonical.relativePath===previous.canonical.relativePath)remaining.push({...current,candidate:{...current.candidate,relation:previous.candidate.relation}});
      else job.results.push({id:previous.candidate.id,path:previous.candidate.relativePath,status:'skipped',reason:'대표 파일 또는 묶음이 변경되었습니다. 다시 검증하세요.'});
    }
    // A resumed plan gets a fresh snapshot. Earlier successful moves remain in
    // the result log, while proof signatures are always recomputed.
    const retryIds=new Set(remaining.map(item=>item.candidate.id));
    job.skippedCount=new Set(job.results.filter(item=>['skipped','recovery-required'].includes(item.status)&&!retryIds.has(item.id)).map(item=>item.id)).size;
    job.items=remaining;job.verified=[];job.checked=0;job.total=remaining.length;job.readyCount=0;job.cancelRequested=false;job.status=remaining.length?'verifying':'completed';job.error='';
    job.preferenceRevision=plan.preferenceRevision ?? (preferenceService?.getRevision?.()||0);
    const results=job.results;await journal.reset(job);job.results=results;await journal.checkpoint(job);
    if(remaining.length)launch(verify);return status();
  }
  async function stop(){
    stopping=true;await ready;await task;
    if(job&&!loadError){if(['ready','verifying','applying'].includes(job.status))job.status='interrupted';await journal.checkpoint(job);}
  }
  function report(){return job?{...status(),results:job.results.slice(),resultsTruncated:false}:status();}
  return {preview,apply,resume,status,cancel,report,ready,stop,waitForIdle:async()=>{await task;}};
}
module.exports={createLibraryCleanupBulkService,PASS};
