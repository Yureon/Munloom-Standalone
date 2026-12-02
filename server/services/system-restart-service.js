'use strict';
const fs=require('fs'),crypto=require('crypto');
const {atomicWriteJsonAsync}=require('../repositories/json-file-store');
function createSystemRestartService(options={}) {
  const instanceId=crypto.randomUUID();
  const supported=()=>options.enabled===true && (options.isReady ? options.isReady() : true);
  const now=options.now || Date.now;
  const signal=options.signal || (()=>process.kill(process.pid,'SIGTERM'));
  let pending=false,acceptedAt=0,scheduled=false;
  try {const raw=JSON.parse(fs.readFileSync(options.statePath,'utf8'));acceptedAt=Number(raw.acceptedAt)||0;}catch(error){if(error.code!=='ENOENT' && options.statePath)acceptedAt=now();}
  const fail=(statusCode,code,message)=>Object.assign(new Error(message),{statusCode,code});
  function status(){return {ok:true,supported:supported(),instanceId,pending,cooldownSeconds:Math.max(0,Math.ceil((acceptedAt+60000-now())/1000)),message:supported()?'':'이 실행 환경은 화면에서 재시작하도록 설정되어 있지 않습니다.'};}
  async function prepare(input,actor) {
    if(!supported())throw fail(409,'RESTART_UNAVAILABLE','Docker 재시작 설정을 확인해 주세요.');
    if(input?.confirm!=='RESTART' || input?.instanceId!==instanceId)throw fail(409,'RESTART_INSTANCE_CHANGED','서버 상태가 바뀌었습니다. 상태를 다시 불러온 뒤 시도하세요.');
    if(pending)throw fail(409,'RESTART_PENDING','이미 재시작을 준비하고 있습니다.');
    if(acceptedAt+60000>now())throw fail(429,'RESTART_COOLDOWN','재시작 후 1분이 지난 뒤 다시 시도하세요.');
    pending=true;
    try {
      await options.audit?.(actor);
      const requestedAt=now();
      await (options.writeState || atomicWriteJsonAsync)(options.statePath,{acceptedAt:requestedAt});
      acceptedAt=requestedAt;
      return {...status(),accepted:true};
    }catch(error){pending=false;throw error;}
  }
  function commit() {
    if(!pending || scheduled)return;
    scheduled=true;
    setTimeout(()=>{try{signal();}catch(error){pending=scheduled=false;options.logger?.error?.('restart signal failed',error?.code);}},250);
  }
  return {status,prepare,commit};
}
module.exports={createSystemRestartService};
