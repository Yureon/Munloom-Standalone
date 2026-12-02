(function () {
  'use strict';
  var form = document.getElementById('site-notice-form');
  if (!form) return;
  var title = document.getElementById('site-notice-title');
  var body = document.getElementById('site-notice-body');
  var enabled = document.getElementById('site-notice-enabled');
  var status = document.getElementById('site-notice-status');
  var api = window.AdminUsersCore.createJsonApi();
  var saved = '';
  var loadedAt = '', phase = '';
  function renderLoadedStatus(){status.textContent=loadedAt ? '저장됨 · ' + new Date(loadedAt).toLocaleString(window.AdminUsersCore.uiLocale()) : '저장된 공지가 없습니다.';}
  function snapshot() { return JSON.stringify({title:title.value,body:body.value,enabled:enabled.checked}); }
  function load() {
    status.textContent = '공지 불러오는 중…';
    phase='loading';
    return api.fetchJson('/api/admin/site-notice', {cache:'no-store'}).then(function (data) {
      var notice = data.notice || {};
      title.value = notice.title || ''; body.value = notice.body || ''; enabled.checked = notice.enabled === true;
      saved = snapshot(); loadedAt=notice.updatedAt || ''; phase='loaded'; renderLoadedStatus();
    }).catch(function () { status.textContent = '공지를 불러오지 못했습니다.'; });
  }
  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var button = form.querySelector('[type="submit"]');
    button.disabled = true; status.textContent = '저장 중…';
    phase='saving';
    api.refreshCsrf().then(function () {
      return api.fetchJson('/api/admin/site-notice', {method:'PUT',body:JSON.stringify({title:title.value,body:body.value,enabled:enabled.checked})});
    }).then(function (data) {
      saved = snapshot(); status.textContent = data.notice.enabled ? '전체 공지가 공개되었습니다.' : '공지가 비공개로 저장되었습니다.';
      phase='saved';
    }).catch(function (error) { status.textContent = error.message || '저장하지 못했습니다.'; })
      .finally(function () { button.disabled = false; });
  });
  document.getElementById('site-notice-refresh').addEventListener('click', async function (event) {
    if (snapshot() !== saved) {
      var accepted=await window.AdminDialogs?.confirm?.({title:'저장하지 않은 변경사항',message:'저장하지 않은 공지를 버리고 다시 불러올까요?',confirmLabel:'변경 버리기',danger:true,returnFocus:event.currentTarget});
      if(!accepted)return;
    }
    await load();
  });
  window.addEventListener('txt-reader:site-language-changed',function(){if(phase==='loaded')renderLoadedStatus();});
  load();
})();

(function(){
  'use strict';
  const form=document.getElementById('login-background-form');if(!form)return;
  const file=document.getElementById('login-background-file'), preview=document.getElementById('login-background-preview'), reset=document.getElementById('login-background-reset'), refresh=document.getElementById('login-background-refresh'), status=document.getElementById('login-background-status'), submit=form.querySelector('[type="submit"]');
  const api=window.AdminUsersCore.createJsonApi(), url='/api/admin/login-background';
  let busy=false, enabled=false, loaded=false, draft=null, objectUrl=null;
  function revoke(){if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}}
  function buttons(){file.disabled=busy||!loaded;submit.disabled=busy||!loaded||!draft;reset.disabled=busy||!loaded||!enabled;refresh.disabled=busy;}
  function current(){revoke();preview.hidden=!enabled;if(enabled)preview.src='/api/login-background?preview='+Date.now();else preview.removeAttribute('src');}
  async function load(){const data=await api.fetchJson(url,{cache:'no-store'});enabled=data.enabled===true;loaded=true;draft=null;file.value='';current();status.textContent=enabled?'저장됨':'기본 배경';}
  async function run(task){if(busy)return;busy=true;buttons();try{await task();}catch(error){status.textContent='저장 실패';console.warn('Login background:',error.code||error.name);}finally{busy=false;buttons();}}
  file.addEventListener('change',()=>{const selected=file.files?.[0];draft=null;revoke();if(!selected){current();buttons();return;}
    if(selected.size===0||selected.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(selected.type)){file.value='';current();status.textContent='JPEG / PNG / WebP · 8 MiB';buttons();return;}
    draft=selected;objectUrl=URL.createObjectURL(selected);preview.src=objectUrl;preview.hidden=false;status.textContent='미리보기';buttons();});
  form.addEventListener('submit',event=>{event.preventDefault();if(!draft||busy)return;const selected=draft;void run(async()=>{status.textContent='저장 중…';await api.refreshCsrf();const data=await api.fetchJson(url,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:selected,timeoutMs:30000});enabled=data.enabled===true;draft=null;file.value='';current();status.textContent='저장됨';});});
  reset.addEventListener('click',()=>void run(async()=>{await api.refreshCsrf();const data=await api.fetchJson(url,{method:'DELETE'});enabled=data.enabled===true;draft=null;file.value='';current();status.textContent='기본 배경';}));
  refresh.addEventListener('click',()=>void run(load));
  preview.addEventListener('error',()=>{preview.hidden=true;if(draft){draft=null;file.value='';revoke();current();buttons();status.textContent='저장 실패';}});
  window.addEventListener('pagehide',revoke);
  buttons();void run(load);
})();
