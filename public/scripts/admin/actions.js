(function(global){
  'use strict';
  // v491-admin-user-actions-folder-mutation-picker-pass retained for split smoke.
  var PASS = 'v741-admin-user-draft-credential-pass';
  function callLog(ctx, value){ if (ctx && ctx.log) ctx.log(value); }
  function notify(ctx, message, type){ if (ctx && ctx.notify) ctx.notify(message, type); else callLog(ctx, message); }
  function dialogs(){ return global.AdminDialogs || {}; }
  function credentials(){ return global.AdminOneTimeCredential || {}; }
  function findUser(ctx, id){ var list = ctx && ctx.getUsers ? ctx.getUsers() : []; return (list || []).find(function(u){ return u.id === id; }); }
  function labelFor(ctx, id){ var u = findUser(ctx, id); return (u && u.username) || id || ''; }
  function appPermissionsPayload(ctx, prefix){ var $ = ctx.$; var fullSearch = $(prefix + '-full-search'); var metadataAccess = $(prefix + '-metadata-access'); var subAdmin = $(prefix + '-sub-admin'); return { fullSearch: !fullSearch || fullSearch.checked !== false, metadataAccess: !!(metadataAccess && metadataAccess.checked === true), subAdmin: !!(subAdmin && subAdmin.checked === true), features:global.AdminFeaturePermissions.payload(prefix) }; }
  function updateUser(ctx, id, payload){ return ctx.jf('/api/admin/users/' + encodeURIComponent(id), { method:'PATCH', body:JSON.stringify(payload) }); }
  function createUserFromForm(ctx){
    var $ = ctx.$;
    var payload = { username:$('create-username').value.trim(), password:$('create-password').value, libraryAccess:{ mode:$('create-access-mode').value, folders:ctx.compactFolderRules ? ctx.compactFolderRules(ctx.lines($('create-folders').value)) : ctx.uniq(ctx.lines($('create-folders').value)) }, folderMutationAccess:ctx.mutationAccessPayload ? ctx.mutationAccessPayload('create') : { moveFolders:ctx.uniq(ctx.lines($('create-move-folders').value)), deleteFolders:ctx.uniq(ctx.lines($('create-delete-folders').value)) }, appPermissions:appPermissionsPayload(ctx, 'create') };
    return ctx.jf('/api/admin/users', { method:'POST', body:JSON.stringify(payload) }).then(function(d){ callLog(ctx, d); notify(ctx, '사용자 계정을 생성했습니다.', 'success'); if (ctx.resetCreateForm) ctx.resetCreateForm(); else { $('create-password').value = ''; $('create-username').value = ''; } if (ctx.showUserPanel) ctx.showUserPanel('list'); return ctx.refresh({ preserveEdit:true }); });
  }
  function updateSelectedUserFromForm(ctx){
    var $ = ctx.$; var id = $('edit-user-id').value; if (!id) return Promise.resolve(null);
    var payload = { enabled:$('edit-enabled').checked, libraryAccess:ctx.accessPayload(), folderMutationAccess:ctx.mutationAccessPayload ? ctx.mutationAccessPayload('edit') : { moveFolders:ctx.uniq(ctx.lines($('edit-move-folders').value)), deleteFolders:ctx.uniq(ctx.lines($('edit-delete-folders').value)) }, appPermissions:appPermissionsPayload(ctx, 'edit') };
    return updateUser(ctx, id, payload).then(function(d){ callLog(ctx, d); notify(ctx, '사용자 권한 변경을 저장했습니다.', 'success'); if (ctx.markEditClean) ctx.markEditClean(); return ctx.refresh({ preserveEdit:true }).then(function(){ return d; }); });
  }
  function toggleSelectedEnabled(ctx){
    var $ = ctx.$; var id = $('edit-user-id').value; if (!id || !ctx.getSelectedUser()) return Promise.resolve(null);
    var next = !$('edit-enabled').checked;
    return updateUser(ctx, id, { enabled:next }).then(function(d){ $('edit-enabled').checked = next; if (ctx.commitEditField) ctx.commitEditField('edit-enabled'); notify(ctx, '계정 상태를 ' + (next ? '활성' : '비활성') + '으로 변경했습니다.', 'success'); callLog(ctx, d); return ctx.refresh({ preserveEdit:true }).then(function(){ return d; }); });
  }
  function toggleUserEnabled(ctx, id){
    var u = findUser(ctx, id); if (!u) return Promise.resolve(null);
    return updateUser(ctx, id, { enabled:!u.enabled }).then(function(d){ notify(ctx, labelFor(ctx,id) + ' 계정을 ' + (!u.enabled ? '활성' : '비활성') + '으로 변경했습니다.', 'success'); callLog(ctx,d); return ctx.refresh({ preserveEdit:true }); });
  }
  function revokeUserSessions(ctx, id){
    var label = labelFor(ctx, id); if (!id) { notify(ctx, '사용자를 먼저 선택하세요.', 'error'); return Promise.resolve(null); }
    var dlg = dialogs();
    return (dlg.confirm ? dlg.confirm({ title:'기존 로그인 세션 만료', message:label + ' 사용자의 모든 기존 로그인 세션을 만료할까요?', confirmLabel:'세션 만료', danger:true, returnFocus:document.activeElement }) : Promise.resolve(false)).then(function(ok){
      if (!ok) return null;
      return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/sessions/revoke', { method:'POST', body:JSON.stringify({ confirmText:'REVOKE' }) }).then(function(d){ callLog(ctx, '사용자 ' + label + ' 세션 강제 만료 완료\nsessionVersion: ' + ((d.user && d.user.sessionVersion) || '') + '\npass: ' + (d.pass || '')); notify(ctx, label + ' 사용자의 기존 세션을 만료했습니다.', 'success'); return ctx.refresh({ preserveEdit:true }).then(function(){ return d; }); });
    });
  }
  function deleteUserAccount(ctx, id){
    var $ = ctx.$, label = labelFor(ctx, id); if (!id) { notify(ctx, '사용자를 먼저 선택하세요.', 'error'); return Promise.resolve(null); }
    var dlg = dialogs(), expected = 'DELETE:' + label, returnFocus = document.activeElement;
    if (!dlg.prompt || !dlg.choice) return Promise.resolve(null);
    return dlg.prompt({ title:'계정 삭제 확인', message:label + ' 계정을 삭제하려면 아래 확인 문구를 정확히 입력하세요.\n' + expected, placeholder:expected, confirmLabel:'다음', allowEmpty:false, returnFocus:returnFocus, validate:function(value){ return value === expected ? true : '확인 문구가 일치하지 않습니다.'; } }).then(function(typed){
      if (typed == null) return null;
      return dlg.choice({ title:'독서 데이터 처리', message:'계정 삭제 시 서버에 저장된 독서 데이터를 어떻게 처리할지 선택하세요.\n취소를 누르면 계정 삭제 자체가 취소됩니다.', cancelLabel:'삭제 취소', returnFocus:returnFocus, choices:[{ value:'preserve', label:'독서 데이터 보존', primary:true }, { value:'reset', label:'독서 데이터 초기화', danger:true }] }).then(function(stateAction){
        if (!stateAction) return null;
        return ctx.jf('/api/admin/users/' + encodeURIComponent(id), { method:'DELETE', body:JSON.stringify({ confirmText:typed, stateAction:stateAction }) }).then(function(d){ ctx.setSelectedUser(null); $('edit-form').hidden = true; $('edit-empty').hidden = false; if (ctx.markEditClean) ctx.markEditClean(); callLog(ctx, '사용자 ' + label + ' 계정 삭제 완료\nstateAction: ' + stateAction + '\npass: ' + (d.pass || '')); notify(ctx, label + ' 계정을 삭제했습니다. 독서 데이터: ' + (stateAction === 'reset' ? '초기화' : '보존'), 'success'); return ctx.refresh({ preserveEdit:true }).then(function(){ return d; }); });
      });
    });
  }
  function resetUserPassword(ctx, generateTemporary){
    var $ = ctx.$, id = $('edit-user-id').value, pw = $('reset-password').value; if (!id) { notify(ctx, '사용자를 먼저 선택하세요.', 'error'); return Promise.resolve(null); } if (!generateTemporary && !pw) { notify(ctx, '새 비밀번호를 입력하세요.', 'error'); return Promise.resolve(null); }
    var body = generateTemporary ? { generateTemporary:true } : { password:pw };
    return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/password', { method:'POST', body:JSON.stringify(body) }).then(function(d){
      $('reset-password').value = '';
      var cred = credentials();
      if (d.temporaryPassword) {
        if (cred.show) cred.show({ output:'temporary-password-output', copyButton:'copy-temporary-password-btn', label:'임시 비밀번호', value:d.temporaryPassword, detail:'서버는 원문을 다시 표시하지 않습니다. 복사 후 안전하게 전달하세요.' });
        notify(ctx, '임시 비밀번호를 발급했습니다. 아래 값은 이 화면에서만 확인할 수 있습니다.', 'success');
      } else {
        if (cred.clear) cred.clear({ output:'temporary-password-output', copyButton:'copy-temporary-password-btn', message:'비밀번호 초기화 완료. 기존 세션은 만료됩니다.' });
        notify(ctx, '비밀번호를 초기화했습니다.', 'success');
      }
      callLog(ctx, d);
      return ctx.refresh({ preserveEdit:true }).then(function(){ return d; });
    });
  }
  function bindUserListActions(ctx){
    if (!ctx.wrap) return;
    ctx.wrap.onclick = function(e){
      var b = e.target.closest('button[data-action]'); if (!b) return; var id = b.getAttribute('data-id'), u = findUser(ctx, id); if (!u) return; var action = b.getAttribute('data-action');
      if (action === 'edit') { if (ctx.requestFillEdit) ctx.requestFillEdit(u, b); else ctx.fillEdit(u); }
      if (action === 'preview') ctx.previewUser(id).catch(ctx.log);
      if (action === 'toggle') toggleUserEnabled(ctx, id).catch(ctx.log);
      if (action === 'delete') deleteUserAccount(ctx, id).catch(ctx.log);
    };
  }
  function bindAccountActionControls(ctx){
    var $ = ctx.$;
    $('create-form').onsubmit = function(e){ e.preventDefault(); createUserFromForm(ctx).catch(ctx.log); };
    $('edit-form').onsubmit = function(e){ e.preventDefault(); updateSelectedUserFromForm(ctx).catch(ctx.log); };
    $('edit-disable-toggle').onclick = function(){ toggleSelectedEnabled(ctx).catch(ctx.log); };
    $('revoke-user-sessions-btn').onclick = function(){ revokeUserSessions(ctx, $('edit-user-id').value).catch(ctx.log); };
    $('delete-user-btn').onclick = function(){ deleteUserAccount(ctx, $('edit-user-id').value).catch(ctx.log); };
    $('reset-password-btn').onclick = function(){ resetUserPassword(ctx, false).catch(ctx.log); };
    $('generate-temp-password-btn').onclick = function(){ resetUserPassword(ctx, true).catch(ctx.log); };
    if ($('copy-temporary-password-btn')) $('copy-temporary-password-btn').onclick = function(){ var button=this, cred=credentials(); var task = cred.copy ? cred.copy({ output:'temporary-password-output', title:'임시 비밀번호 복사', message:'자동 복사가 차단된 경우 아래 값을 직접 복사하세요.', returnFocus:button }) : dialogs().copyText($('temporary-password-output') && $('temporary-password-output').dataset.secretValue || '', { title:'임시 비밀번호 복사', returnFocus:button }); task.then(function(ok){ if (ok !== false) notify(ctx, '임시 비밀번호를 클립보드에 복사했습니다.', 'success'); }); };
  }
  global.AdminUserActions = { PASS:PASS, bindUserListActions:bindUserListActions, bindAccountActionControls:bindAccountActionControls, createUserFromForm:createUserFromForm, updateSelectedUserFromForm:updateSelectedUserFromForm, toggleSelectedEnabled:toggleSelectedEnabled, toggleUserEnabled:toggleUserEnabled, revokeUserSessions:revokeUserSessions, deleteUserAccount:deleteUserAccount, resetUserPassword:resetUserPassword };
})(window);
