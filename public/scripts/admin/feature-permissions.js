(function(global){
 'use strict';
 var groups={library:[['personalTrash','개인 휴지통'],['illustratedEpubDownload','삽화 포함 EPUB 다운로드']],metadata:[['metadataEdit','메타데이터 편집'],['metadataCollect','메타데이터 수집'],['metadataDelete','메타데이터 삭제']],subAdmin:[['fileRename','파일 이름 변경'],['fileMove','파일 이동'],['fileDelete','파일 삭제'],['folderCreate','새 폴더 만들기'],['folderRename','폴더 이름 변경'],['folderMove','폴더 이동'],['folderDelete','폴더 삭제'],['variantEdit','중복·대표 판본 관리'],['trashRestore','휴지통 복원'],['trashPermanentDelete','휴지통 영구 삭제'],['libraryRefresh','라이브러리 갱신'],['systemUpdate','시스템 업데이트'],['systemRestart','서버 재시작'],['shuffleCooldownBypass','랜덤섞기 쿨타임 해제'],['fontCountUnlimited','글꼴 개수 제한 해제'],['fontFileSizeUnlimited','글꼴 파일당 용량 제한 해제'],['fontStorageUnlimited','글꼴 총 저장 용량 제한 해제']]};
 var limitGrants=['shuffleCooldownBypass','fontCountUnlimited','fontFileSizeUnlimited','fontStorageUnlimited'];
 var explicitGrants=limitGrants.concat('illustratedEpubDownload');
 var serverKeys=['libraryRefresh','systemUpdate','systemRestart'].concat(limitGrants);
 var scopes=[['files','파일 조작',['fileRename','fileMove','fileDelete','folderCreate','folderRename','folderMove','folderDelete']],['library','서재관리',['variantEdit','trashRestore','trashPermanentDelete','libraryRefresh']],['server','서버관리',['systemUpdate','systemRestart']],['limits','제한 해제',limitGrants]];
 var keys=['libraryRead','serverAccess'].concat(Object.values(groups).flat().map(function(row){return row[0];}));
 function input(prefix,key){return document.getElementById(prefix+'-feature-'+key);}
 function defaultValue(key,p){return explicitGrants.includes(key)?p?.features?.[key]===true:p?.features?.[key]!==false;}
 function toggle(prefix,key,label){var row=document.createElement('label');row.className='feature-permission-toggle';var control=document.createElement('input');control.type='checkbox';control.id=prefix+'-feature-'+key;control.checked=control.defaultChecked=defaultValue(key);control.setAttribute('role','switch');var text=document.createElement('span');text.textContent=label;row.append(control,text);return row;}
 function fieldset(label){var body=document.createElement('fieldset');body.className='feature-permission-options';var legend=document.createElement('legend');legend.className='sr-only';legend.textContent=label;body.append(legend);return body;}
 function sync(prefix){
  var subAdmin=document.getElementById(prefix+'-sub-admin'),server=input(prefix,'serverAccess');
  var masters={library:input(prefix,'libraryRead'),metadata:document.getElementById(prefix+'-metadata-access'),subAdmin:subAdmin};
  Object.keys(masters).forEach(function(group){var body=document.querySelector('[data-feature-group="'+prefix+':'+group+'"]>fieldset');if(body)body.disabled=!masters[group]?.checked;});
  if(server)server.disabled=!subAdmin?.checked;
  serverKeys.forEach(function(key){var control=input(prefix,key);if(control)control.disabled=!server?.checked;});
  ['server','limits'].forEach(function(scope){var body=document.querySelector('[data-admin-permission-scope="'+prefix+':'+scope+'"]>fieldset');if(body)body.disabled=!server?.checked;});
 }
 function installAdminScopes(prefix,body,mutation){
  var labels=Object.fromEntries(groups.subAdmin);
  scopes.forEach(function(entry){
   var section=document.createElement('section');section.className='feature-permission-scope';section.dataset.adminPermissionScope=prefix+':'+entry[0];var heading=document.createElement('h4');heading.textContent=entry[1];section.append(heading);
   if(entry[0]==='server'){
    var master=toggle(prefix,'serverAccess','서버 권한 및 제한 해제 허용');master.classList.add('feature-permission-master');section.append(master);master.querySelector('input').addEventListener('change',function(){sync(prefix);});
    var note=document.createElement('p');note.className='muted small';note.textContent='서버 상위 권한은 라이브러리 갱신·서버관리·제한 해제에 적용됩니다.';section.append(note);
   }
   if(entry[0]==='limits'){var help=document.createElement('p');help.className='muted small';help.textContent='부관리자에게만 적용됩니다. 체크한 제한만 해제합니다. 기본 제한: 랜덤섞기 5분, 글꼴 48개, 파일당 8MB, 총 64MB. 상위 권한을 끄면 하위 설정은 보존하고 적용만 중지합니다.';section.append(help);}
   var options=fieldset(entry[1]);entry[2].forEach(function(key){options.append(toggle(prefix,key,labels[key]));});if(entry[0]==='files'&&mutation)options.append(mutation);section.append(options);body.append(section);
  });
 }
 function install(prefix){
  var form=document.getElementById(prefix+'-form'),old=form?.querySelector('.app-permission-panel');if(!old)return;
  var root=document.createElement('div');root.className='feature-permission-groups';var accessRow=form.querySelector('.user-form-row-access'),accessPicker=form.querySelector('.access-picker-panel'),mutation=form.querySelector('.user-mutation-row');old.before(root);
  [['library','라이브러리'],['metadata','메타데이터'],['subAdmin','부관리자']].forEach(function(entry){
   var group=entry[0],section=document.createElement('section');section.className='field-panel feature-permission-group';section.dataset.featureGroup=prefix+':'+group;var heading=document.createElement('h3');heading.textContent=entry[1];section.append(heading);
   var master=group==='library'?toggle(prefix,'libraryRead','라이브러리 읽기'):document.getElementById(prefix+(group==='metadata'?'-metadata-access':'-sub-admin'))?.closest('label');
   if(master){master.className='feature-permission-toggle feature-permission-master';var c=master.querySelector('input');c.setAttribute('role','switch');if(group!=='library')Array.from(master.childNodes).forEach(function(n){if(n.nodeType===3)n.textContent=group==='metadata'?' 메타데이터 접근 허용':' 부관리자 권한';});section.append(master);c.addEventListener('change',function(){sync(prefix);});}
   var body=fieldset(entry[1]);
   if(group==='library'){var search=document.getElementById(prefix+'-full-search')?.closest('label');if(search){search.className='feature-permission-toggle';search.querySelector('input').setAttribute('role','switch');body.append(search);}if(accessRow)body.append(accessRow);if(accessPicker)body.append(accessPicker);}
   if(group==='subAdmin')installAdminScopes(prefix,body,mutation);else groups[group].forEach(function(row){body.append(toggle(prefix,row[0],row[1]));});section.append(body);root.append(section);
  });old.remove();form.addEventListener('reset',function(){setTimeout(function(){sync(prefix);},0);});sync(prefix);
 }
 function payload(prefix){var out={};keys.forEach(function(key){var c=input(prefix,key);if(c)out[key]=c.checked;});return out;}
 function fill(prefix,p){keys.forEach(function(key){var c=input(prefix,key);if(c)c.checked=defaultValue(key,p);});sync(prefix);}
 global.AdminFeaturePermissions={keys:keys,fieldIds:function(prefix){return keys.map(function(key){return prefix+'-feature-'+key;});},payload:payload,fill:fill,sync:sync};['create','edit'].forEach(install);
})(window);
