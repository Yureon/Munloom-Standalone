'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {atomicWriteJsonAsync}=require('../repositories/json-file-store');
const MiB=1024*1024,MAX_LIMIT=1024*1024*MiB;
const BATCH_RESUME_MS=15*60*1000,MAX_BATCH_RESUMES=6;
const fail=(statusCode,code,message)=>Object.assign(new Error(message),{statusCode,code});
function rule(value,{inherit=false}={}){
  if(!value||typeof value!=='object'||Array.isArray(value)||!['limited','unlimited','disabled',...(inherit?['inherit']:[])].includes(value.mode))throw fail(400,'DOWNLOAD_POLICY_INVALID','다운로드 정책을 확인하세요.');
  if(value.mode!=='limited')return{mode:value.mode};
  if(!Number.isSafeInteger(value.dailyLimitBytes)||value.dailyLimitBytes<1||value.dailyLimitBytes>MAX_LIMIT)throw fail(400,'DOWNLOAD_LIMIT_INVALID','일일 한도는 1바이트부터 1TiB까지 지정할 수 있습니다.');
  return{mode:'limited',dailyLimitBytes:value.dailyLimitBytes};
}
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'});
function period(now){const parts=Object.fromEntries(formatter.formatToParts(now).map(p=>[p.type,p.value]));return{day:`${parts.year}-${parts.month}-${parts.day}`,resetAt:new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)+1)-9*3600000).toISOString(),timeZone:'Asia/Seoul'};}
async function readJson(file,maxBytes,fallback){
  let stat;try{stat=await fs.promises.lstat(file);}catch(error){if(error.code!=='ENOENT')throw error;if(await fs.promises.lstat(file+'.bak').then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;}))throw fail(503,'DOWNLOAD_STORAGE_UNAVAILABLE','다운로드 기록을 확인할 수 없습니다. 관리자에게 문의하세요.');return fallback;}
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>maxBytes)throw fail(503,'DOWNLOAD_STORAGE_UNAVAILABLE','다운로드 저장소를 확인할 수 없습니다.');
  try{return JSON.parse(await fs.promises.readFile(file,'utf8'));}catch{throw fail(503,'DOWNLOAD_STORAGE_UNAVAILABLE','다운로드 기록을 확인할 수 없습니다. 관리자에게 문의하세요.');}
}
function createTxtDownloadQuotaService({dataDir,userDataDir,accountService,now=()=>new Date()}){
  const policyFile=path.join(dataDir,'txt-download-policy.json'),queues=new Map();
  function enqueue(key,task){const previous=queues.get(key);if(previous?.count>=16)return Promise.reject(fail(429,'DOWNLOAD_BUSY','다운로드 요청이 많습니다. 잠시 후 다시 시도하세요.'));
    const record={count:(previous?.count||0)+1};const pending=(previous?.tail||Promise.resolve()).catch(()=>{}).then(task);record.tail=pending.catch(()=>{});queues.set(key,record);pending.finally(()=>{if(queues.get(key)===record)queues.delete(key);}).catch(()=>{});return pending;}
  function account(id,allowDisabled=false){if(!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(String(id)))throw fail(403,'DOWNLOAD_USER_REQUIRED','일반 사용자 계정이 필요합니다.');const user=accountService.getUserAccessSnapshot(id);if(!user||(!allowDisabled&&user.enabled===false))throw fail(403,'DOWNLOAD_USER_UNAVAILABLE','사용자 계정을 사용할 수 없습니다.');return{...user,accountCreatedAt:accountService.findUserById?.(id)?.createdAt||user.createdAt||'legacy'};}
  async function policy(){const data=await readJson(policyFile,2*MiB,null);if(!data)return{schemaVersion:1,revision:'default',roles:{user:{mode:'limited',dailyLimitBytes:100*MiB},subAdmin:{mode:'limited',dailyLimitBytes:1024*MiB}},users:{}};
    try{if(data.schemaVersion!==1||typeof data.revision!=='string'||!data.users||typeof data.users!=='object'||Array.isArray(data.users))throw Error();const users=Object.fromEntries(Object.entries(data.users).map(([id,value])=>[id,{...rule(value,{inherit:true}),accountCreatedAt:typeof value.accountCreatedAt==='string'?value.accountCreatedAt:'legacy'}]));return{schemaVersion:1,revision:data.revision,roles:{user:rule(data.roles?.user),subAdmin:rule(data.roles?.subAdmin)},users};}catch{throw fail(503,'DOWNLOAD_POLICY_UNAVAILABLE','다운로드 정책을 확인할 수 없습니다.');}}
  const usageFile=id=>path.join(userDataDir,id,'txt-download-usage.json');
  async function usage(id,day,accountCreatedAt){const empty={schemaVersion:1,day,accountCreatedAt,usedBytes:0,sequence:0,requests:[]},stored=await readJson(usageFile(id),128*1024,null);if(!stored)return empty;
    if(stored.schemaVersion!==1||!/^\d{4}-\d{2}-\d{2}$/.test(stored.day)||!Number.isSafeInteger(stored.usedBytes)||stored.usedBytes<0||!Array.isArray(stored.requests)||stored.requests.length>512||stored.requests.some(id=>!/^[a-f0-9-]{32,64}$/.test(id)))throw fail(503,'DOWNLOAD_USAGE_UNAVAILABLE','다운로드 사용량을 확인할 수 없습니다.');
    // Reusing a deleted username must not inherit its former account's quota.
    if((stored.accountCreatedAt||'legacy')!==accountCreatedAt)return empty;
    // Never reset a ledger from the future after the server clock moves back.
    if(stored.day>day)throw fail(503,'DOWNLOAD_CLOCK_INVALID','서버 날짜를 확인할 수 없습니다. 관리자에게 문의하세요.');
    const sequence=stored.sequence??stored.requests.length;if(!Number.isSafeInteger(sequence)||sequence<0)throw fail(503,'DOWNLOAD_USAGE_UNAVAILABLE','다운로드 사용량을 확인할 수 없습니다.');
    return stored.day===day?{...stored,accountCreatedAt,sequence}:empty;}
  function quota(user,pol,ledger,clock){const role=user.appPermissions?.subAdmin===true?'subAdmin':'user',stored=Object.hasOwn(pol.users,user.userId)?pol.users[user.userId]:null,override=stored?.accountCreatedAt===user.accountCreatedAt?stored:{mode:'inherit'},effective=override.mode==='inherit'?pol.roles[role]:override;
    const enabled=user.enabled!==false&&effective.mode!=='disabled'&&user.appPermissions?.features?.libraryRead!==false&&user.libraryAccess?.mode!=='none';
    const limit=effective.mode==='limited'?effective.dailyLimitBytes:null;
    return{...clock,sequence:ledger.sequence,enabled,role,source:override.mode==='inherit'?'role':'user',rule:effective,dailyLimitBytes:limit,usedBytes:ledger.usedBytes,remainingBytes:!enabled?0:limit===null?null:Math.max(0,limit-ledger.usedBytes),policyRevision:pol.revision};}
  function readQuota(id,{allowDisabled=false}={}){return enqueue('user:'+id,async()=>{const clock=period(now()),user=account(id,allowDisabled),pol=await policy(),ledger=await usage(id,clock.day,user.accountCreatedAt);return quota(user,pol,ledger,clock);});}
  function chargeDownload(id,bytes,requestId,authorize,expected,requiresPreview,batch){return enqueue('user:'+id,async()=>{
    if(!Number.isSafeInteger(bytes)||bytes<0||!/^[a-f0-9-]{32,64}$/.test(String(requestId)))throw fail(400,'DOWNLOAD_REQUEST_INVALID','다운로드 요청을 확인하세요.');
    const time=now(),clock=period(time),pol=await policy(),user=account(id),ledger=await usage(id,clock.day,user.accountCreatedAt);await authorize?.();const latest=account(id);if(latest.accountCreatedAt!==user.accountCreatedAt)throw fail(409,'DOWNLOAD_PREVIEW_EXPIRED','다운로드 정보가 변경되었습니다. 용량을 다시 확인하세요.');const current=quota(latest,pol,ledger,clock);
    if(!current.enabled)throw fail(403,'DOWNLOAD_DISABLED','이 계정은 TXT 다운로드가 허용되지 않습니다.');
    const active=ensureBatchRecords(ledger,Number(time));
    if(ledger.requests.includes(requestId)){
      const paid=active[requestId];
      if(!batch?.resume||!paid||paid.revision!==batch.revision||paid.bytes!==bytes||
        paid.policyRevision!==pol.revision||expected?.day!==clock.day||batch.offset<paid.offset||paid.attempts>=MAX_BATCH_RESUMES){
        throw fail(409,'DOWNLOAD_ALREADY_STARTED','이미 처리된 다운로드 요청입니다. 용량을 다시 확인하세요.');
      }
      const next={...ledger,batchTransfers:{...active,[requestId]:{...paid,offset:batch.offset,attempts:paid.attempts+1}}};
      await atomicWriteJsonAsync(usageFile(id),next);
      return current;
    }
    if(batch?.offset>0)throw fail(409,'DOWNLOAD_RESUME_EXPIRED','다운로드 정보가 변경되었습니다. 용량을 다시 확인하세요.');
    if(current.remainingBytes!==null&&bytes>current.remainingBytes)throw fail(429,'DOWNLOAD_DAILY_LIMIT','오늘 남은 다운로드 용량이 부족합니다.');
    // A preview sequence prevents replay of an old form even after its UUID
    // leaves the bounded recent-request list, including zero-byte files.
    if(requiresPreview&&(expected?.day!==clock.day||expected?.sequence!==ledger.sequence))throw fail(409,'DOWNLOAD_PREVIEW_EXPIRED','다운로드 정보가 변경되었습니다. 용량을 다시 확인하세요.');
    if(!Number.isSafeInteger(ledger.usedBytes+bytes))throw fail(429,'DOWNLOAD_DAILY_LIMIT','오늘 다운로드 한도를 초과했습니다.');
    const next={...ledger,usedBytes:ledger.usedBytes+bytes,sequence:ledger.sequence+1,requests:[...ledger.requests,requestId].slice(-512)};
    if(batch)active[requestId]={revision:batch.revision,bytes,expires:Number(time)+BATCH_RESUME_MS,policyRevision:pol.revision,offset:0,attempts:0};
    if(batch||ledger.batchTransfers)next.batchTransfers=Object.fromEntries(Object.entries(active).filter(([key])=>next.requests.includes(key)).slice(-128));
    await atomicWriteJsonAsync(usageFile(id),next);return quota(user,pol,next,clock);
  });}
  function update(input){return enqueue('policy',async()=>{const current=await policy();if(input?.expectedRevision!==current.revision)throw fail(409,'DOWNLOAD_POLICY_CONFLICT','다른 창에서 정책이 바뀌었습니다. 다시 불러오세요.');let next;
    if(input.roles){next={...current,roles:{user:rule(input.roles.user),subAdmin:rule(input.roles.subAdmin)}};}
    else{const user=account(input.userId,true),users={...current.users},value=rule(input.rule,{inherit:true});if(value.mode==='inherit')delete users[user.userId];else users[user.userId]={...value,accountCreatedAt:user.accountCreatedAt};next={...current,users};}
    next.revision=randomUUID();await atomicWriteJsonAsync(policyFile,next);return next;
  });}
  const charge=(id,bytes,requestId,authorize,expected)=>chargeDownload(id,bytes,requestId,authorize,expected,true);
  const chargeBatch=(id,bytes,requestId,authorize,expected,batch)=>chargeDownload(id,bytes,requestId,authorize,expected,true,batch);
  const chargeOpds=(id,bytes,requestId,authorize)=>chargeDownload(id,bytes,requestId,authorize,null,false);
  return{policy,readQuota,charge,chargeBatch,chargeOpds,update,period:()=>period(now())};
}
function ensureBatchRecords(ledger,now){
  return Object.fromEntries(Object.entries(ledger.batchTransfers||{}).filter(([key,value])=>
    ledger.requests.includes(key)&&value&&Number.isSafeInteger(value.attempts)&&Number.isSafeInteger(value.offset)&&
    Number.isSafeInteger(value.expires)&&value.expires>now).slice(-128));
}
module.exports={createTxtDownloadQuotaService,period,rule,MAX_LIMIT,fail};
