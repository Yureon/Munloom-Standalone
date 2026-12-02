import { readPendingRecord,writePendingRecord,pendingStorageScope } from './pending-storage.mjs';
import { getStorageScopeRevision } from './storage.mjs';
const KEY='bulkJobIntent.v988';
const requestScope=()=>JSON.stringify([pendingStorageScope(),getStorageScopeRevision()]);
function normalized(action,body){return {action,selectionToken:body.selectionToken,targetCategoryPath:body.targetCategoryPath||'',excludeNovelIds:[...new Set(body.excludeNovelIds||[])].sort(),watchNovelId:body.watchNovelId||''};}
export async function recoverBulkJobRequest(api,options,requestId=readPendingRecord(KEY).requestId){
  const scope=requestScope();
  if(!requestId)return null;
  const response=await api.get('/api/novels/bulk-jobs/by-request/'+encodeURIComponent(requestId),options);
  if(requestScope()!==scope)throw Object.assign(new Error('취소됨'),{name:'AbortError'});
  if(!response?.job?.id)throw Object.assign(new Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_JSON_RESPONSE'});
  return response;
}
export async function startBulkJobRequest(api,action,body,options){
  const scope=requestScope();
  body=JSON.parse(JSON.stringify(body));
  const signature=JSON.stringify(normalized(action,body));
  let pending=readPendingRecord(KEY);
  if(pending.requestId && pending.signature!==signature && pending.unconfirmed)throw Object.assign(new Error('작업 결과를 먼저 확인해 주세요.'),{code:'BULK_RESULT_UNKNOWN',monitoringOnly:true});
  if(pending.signature===signature && pending.requestId && !pending.unconfirmed){
    let previous;try{previous=await recoverBulkJobRequest(api,options,pending.requestId);}catch(error){if(error.status!==404)throw error;}
    if(requestScope()!==scope)throw Object.assign(new Error('취소됨'),{name:'AbortError'});
    if(previous?.job && ['queued','running','interrupted','recovering'].includes(previous.job.status))return previous;
    pending={};
  }
  const requestId=pending.signature===signature&&pending.requestId ? pending.requestId : crypto.randomUUID();
  writePendingRecord(KEY,{requestId,signature,unconfirmed:true});
  const remember=value=>{if(requestScope()===scope&&readPendingRecord(KEY).requestId===requestId)writePendingRecord(KEY,value);};
  try{
    const response=await api.post('/api/novels/bulk-jobs/'+action,{...body,requestId},api.withFileopsConfirmation(options,'fileops-'+action));
    if(requestScope()!==scope)throw Object.assign(new Error('취소됨'),{name:'AbortError'});
    if(!response?.job?.id)throw Object.assign(new Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_JSON_RESPONSE'});
    remember({requestId,signature,unconfirmed:false,jobId:response.job.id});return response;
  }catch(error){
    if(requestScope()!==scope)throw error;
    if(error.status>=400&&error.status<500&&error.code!=='REQUEST_TIMEOUT'){
      remember({});throw error;
    }
    try{const response=await recoverBulkJobRequest(api,options,requestId);if(requestScope()!==scope)throw Object.assign(new Error('취소됨'),{name:'AbortError'});if(response?.job){remember({requestId,signature,unconfirmed:false,jobId:response.job.id});return response;}}catch{}
    if(requestScope()!==scope)throw Object.assign(new Error('취소됨'),{name:'AbortError'});
    throw Object.assign(new Error('작업 결과를 먼저 확인해 주세요.'),{code:'BULK_RESULT_UNKNOWN',monitoringOnly:true,requestId,cause:error});
  }
}

export function clearBulkJobRequest(job){const pending=readPendingRecord(KEY);if((job?.requestId&&pending.requestId===job.requestId)||(job?.id&&pending.jobId===job.id))writePendingRecord(KEY,{});}
