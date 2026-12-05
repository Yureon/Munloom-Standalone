'use strict';
// No CacheStorage, IndexedDB, OPFS, or localStorage deletion. Only the exact
// deployment scope is unregistered, after an explicit user action.
const repairBase=__BASE_JSON__;
const repairButton=document.getElementById('repair-static'),repairStatus=document.getElementById('repair-status');
repairButton.addEventListener('click',async()=>{
  repairButton.disabled=true;
  try{
    if(!navigator.serviceWorker)throw Error('Service worker unavailable');
    const scope=new URL(repairBase,location.origin).href;
    const workerURL=new URL(repairBase+'sw.js',location.origin).href;
    const registrations=await navigator.serviceWorker.getRegistrations();
    for(const reg of registrations){
      if(reg.scope!==scope)continue;
      const workers=[reg.active,reg.waiting,reg.installing].filter(Boolean);
      if(!workers.length||workers.some(w=>w.scriptURL!==workerURL))throw Error('Unexpected worker; no changes made');
      if(!await reg.unregister())throw Error('Registration could not be removed');
    }
    repairStatus.textContent='Registration removed. Close all Munloom tabs and reopen online. / 등록 해제 완료. 모든 Munloom 탭을 닫고 다시 접속하세요.';
  }catch{
    repairStatus.textContent='Repair unavailable. Use the browser Service Workers panel. / 복구 실패. 브라우저의 Service Workers 메뉴를 이용하세요.';
    repairButton.disabled=false;
  }
});
