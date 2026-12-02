(function(){
  'use strict';
  const panel=document.querySelector('[data-admin-section="downloads"]');if(!panel)return;
  const api=window.AdminUsersCore.createJsonApi(),$=id=>document.getElementById(id),MiB=1048576;
  let policy=null,accounts=[],busy=false,loadId=0,usageId=0;
  const status=$('download-policy-status'),user=$('download-policy-user');
  function show(text,error=false){status.textContent=text;status.classList.toggle('error',error);}
  function lock(value){busy=value;panel.querySelectorAll('button,select').forEach(control=>control.disabled=value);for(const prefix of ['download-role-user','download-role-subadmin','download-user-rule'])sync(prefix);}
  function displayRule(prefix,value){$(prefix+'-mode').value=value.mode;$(prefix+'-bytes').value=value.dailyLimitBytes===undefined?'100':String(value.dailyLimitBytes/MiB);sync(prefix);}
  function sync(prefix){$(prefix+'-bytes').disabled=busy||$(prefix+'-mode').value!=='limited';}
  function readRule(prefix){const mode=$(prefix+'-mode').value;if(mode!=='limited')return{mode};const n=Number($(prefix+'-bytes').value),bytes=Math.round(n*MiB);if(!Number.isFinite(n)||bytes<1||bytes>1099511627776)throw Error('일일 한도를 확인하세요.');return{mode,dailyLimitBytes:bytes};}
  function render(){displayRule('download-role-user',policy.roles.user);displayRule('download-role-subadmin',policy.roles.subAdmin);displayUser();}
  function displayUser(){const stored=policy&&Object.hasOwn(policy.users,user.value)?policy.users[user.value]:null,account=accounts.find(item=>item.id===user.value);displayRule('download-user-rule',stored&&stored.accountCreatedAt===(account?.createdAt||'legacy')?stored:{mode:'inherit'});$('download-user-save').disabled=!user.value||busy;void usage();}
  async function usage(){const id=++usageId,selected=user.value,out=$('download-user-usage');if(!selected){out.textContent='사용자를 선택하세요.';return;}out.textContent='오늘 사용량을 확인하는 중입니다.';
    try{const data=await api.fetchJson('/api/admin/download-policy/users/'+encodeURIComponent(selected));if(id!==usageId||selected!==user.value)return;const q=data.quota;out.textContent='오늘 사용량: '+q.usedBytes.toLocaleString()+' 바이트 · 남은 용량: '+(q.remainingBytes===null?'무제한':q.remainingBytes.toLocaleString()+' 바이트');}catch(error){if(id===usageId)out.textContent=error.message;}}
  async function load(){if(busy)return;lock(true);const id=++loadId,selected=user.value;show('다운로드 정책을 불러오는 중입니다.');
    try{const data=await api.fetchJson('/api/admin/download-policy');if(id!==loadId)return;policy=data.policy;accounts=data.users;user.replaceChildren(new Option('사용자를 선택하세요.',''));for(const item of data.users)user.append(new Option(item.username+(item.subAdmin?' · 부관리자':'')+(item.enabled===false?' · 비활성':''),item.id));if(data.users.some(item=>item.id===selected))user.value=selected;render();show('한국시간 매일 00:00에 일일 사용량이 초기화됩니다. 1 MiB = 1,048,576 바이트.');}catch(error){show(error.message,true);}finally{lock(false);$('download-user-save').disabled=!user.value;}}
  async function save(patch){if(busy||!policy)return;lock(true);show('저장 중…');try{await api.refreshCsrf();const result=await api.fetchJson('/api/admin/download-policy',{method:'PUT',body:JSON.stringify({...patch,expectedRevision:policy.revision})});policy=result.policy;render();show('다운로드 정책을 저장했습니다. 오늘 사용량은 유지됩니다.');}catch(error){show(error.message,true);}finally{lock(false);$('download-user-save').disabled=!user.value;}}
  for(const prefix of ['download-role-user','download-role-subadmin','download-user-rule'])$(prefix+'-mode').addEventListener('change',()=>sync(prefix));
  $('download-policy-refresh').addEventListener('click',load);user.addEventListener('change',displayUser);
  $('download-roles-save').addEventListener('click',()=>{try{void save({roles:{user:readRule('download-role-user'),subAdmin:readRule('download-role-subadmin')}});}catch(error){show(error.message,true);}});
  $('download-user-save').addEventListener('click',()=>{try{void save({userId:user.value,rule:readRule('download-user-rule')});}catch(error){show(error.message,true);}});
  const observer=new MutationObserver(()=>{if(!panel.hidden&&!policy&&!busy)void load();});observer.observe(panel,{attributes:true,attributeFilter:['hidden']});if(!panel.hidden)void load();
})();
