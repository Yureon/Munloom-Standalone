(function(global){
  'use strict';
  var PASS = 'v740-admin-state-themed-dialog-pass';
  function dlg(){ return global.AdminDialogs || {}; }
  function userLabel(ctx, id){ var users = ctx.getUsers ? ctx.getUsers() : []; var u = (users || []).find(function(x){ return x.id === id; }); return (u && u.username) || id; }
  function notify(ctx, msg, type){ if (ctx.notify) ctx.notify(msg,type); else ctx.log(msg); }
  function downloadJson(name, payload){ var blob = new Blob([JSON.stringify(payload, null, 2)], { type:'application/json' }); var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 800); }
  function renderUserStateSnapshots(ctx, d){ var box = ctx.$('user-state-snapshot-list'); if (!box) return; var stateMod = global.AdminUserState || {}; if (stateMod.renderSnapshotList) { box.innerHTML = stateMod.renderSnapshotList(d, { esc:ctx.esc }); return; } box.textContent = 'snapshot이 없습니다.'; }
  function downloadUserState(ctx, id){ if (!id) { notify(ctx,'사용자를 먼저 선택하세요.','error'); return Promise.resolve(); } return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/state/export').then(function(d){ var name = 'txt-reader-user-state-' + ((d.user && d.user.username) || id) + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'; downloadJson(name, d); notify(ctx,'독서 데이터를 내보냈습니다.','success'); ctx.log('사용자 ' + ((d.user && d.user.username) || id) + ' 독서 데이터 내보내기 완료\npass: ' + (d.pass || '')); return d; }); }
  function resetUserState(ctx, id){
    var label = userLabel(ctx, id); if (!id) { notify(ctx,'사용자를 먼저 선택하세요.','error'); return Promise.resolve(); }
    if (!dlg().confirm) return Promise.resolve(null);
    return dlg().confirm({ title:'독서 데이터 초기화', message:label + ' 사용자의 서버 저장 독서 데이터를 초기화할까요?\n이 작업은 현재 진행도와 북마크 등 서버 상태에 영향을 줍니다.', confirmLabel:'독서 데이터 초기화', danger:true, returnFocus:document.activeElement }).then(function(ok){ if (!ok) return null; return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/state/reset', { method:'POST', body:JSON.stringify({ confirmText:'RESET' }) }).then(function(d){ notify(ctx,label + ' 사용자의 독서 데이터를 초기화했습니다.','success'); ctx.log('사용자 ' + label + ' 독서 데이터 초기화 완료\npass: ' + (d.pass || '')); return d; }); });
  }
  function loadUserStateSnapshots(ctx, id){ if (!id) { notify(ctx,'사용자를 먼저 선택하세요.','error'); return Promise.resolve(null); } return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/state/snapshots').then(function(d){ renderUserStateSnapshots(ctx, d); ctx.log('snapshot 목록 로드 완료: ' + ((d.snapshots || []).length) + '개\npass: ' + (d.routePass || d.pass || '')); return d; }); }
  function createUserStateSnapshot(ctx, id){
    if (!id) { notify(ctx,'사용자를 먼저 선택하세요.','error'); return Promise.resolve(null); }
    if (!dlg().prompt) return Promise.resolve(null);
    return dlg().prompt({ title:'독서 데이터 snapshot 생성', message:'snapshot 사유를 입력하세요.', value:'manual', confirmLabel:'snapshot 생성', allowEmpty:true, returnFocus:document.activeElement }).then(function(reason){ if (reason === null) return null; return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/state/snapshots', { method:'POST', body:JSON.stringify({ reason:reason || 'manual' }) }).then(function(d){ notify(ctx,'snapshot을 생성했습니다.','success'); ctx.log('snapshot 생성 완료: ' + ((d.snapshot && d.snapshot.id) || '') + '\npass: ' + (d.routePass || d.pass || '')); return loadUserStateSnapshots(ctx, id).then(function(){ return d; }); }); });
  }
  function downloadUserStateSnapshot(ctx, id, snapshotId){ if (!id || !snapshotId) return Promise.resolve(null); return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/state/snapshots/' + encodeURIComponent(snapshotId)).then(function(d){ downloadJson(((d.user && d.user.username) || id) + '-' + snapshotId, d); notify(ctx,'snapshot을 다운로드했습니다.','success'); ctx.log('snapshot 다운로드 완료: ' + snapshotId + '\npass: ' + (d.routePass || d.pass || '')); return d; }); }
  function restoreUserStateSnapshot(ctx, id, snapshotId){
    if (!id || !snapshotId || !dlg().confirm) return Promise.resolve(null);
    return dlg().confirm({ title:'독서 데이터 snapshot 복원', message:'snapshot ' + snapshotId + ' 으로 독서 데이터를 복원할까요?\n현재 상태는 복원 전 snapshot으로 자동 보존됩니다.', confirmLabel:'snapshot 복원', danger:true, returnFocus:document.activeElement }).then(function(ok){ if (!ok) return null; return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/state/snapshots/' + encodeURIComponent(snapshotId) + '/restore', { method:'POST', body:JSON.stringify({ confirmText:'RESTORE' }) }).then(function(d){ notify(ctx,'snapshot을 복원했습니다.','success'); ctx.log('snapshot 복원 완료: ' + snapshotId + '\npass: ' + (d.routePass || d.pass || '')); return loadUserStateSnapshots(ctx, id).then(function(){ return d; }); }); });
  }
  function bindStateActions(ctx){
    var $ = ctx.$;
    if ($('export-user-state-btn')) $('export-user-state-btn').onclick = function(){ downloadUserState(ctx, $('edit-user-id').value).catch(ctx.log); };
    if ($('reset-user-state-btn')) $('reset-user-state-btn').onclick = function(){ resetUserState(ctx, $('edit-user-id').value).then(function(result){ return result ? ctx.refresh({ preserveEdit:true }) : result; }).catch(ctx.log); };
    if ($('create-user-snapshot-btn')) $('create-user-snapshot-btn').onclick = function(){ createUserStateSnapshot(ctx, $('edit-user-id').value).catch(ctx.log); };
    if ($('list-user-snapshots-btn')) $('list-user-snapshots-btn').onclick = function(){ loadUserStateSnapshots(ctx, $('edit-user-id').value).catch(ctx.log); };
    if ($('user-state-snapshot-list')) $('user-state-snapshot-list').onclick = function(e){ var dl = e.target.closest('button[data-snapshot-download]'); var rs = e.target.closest('button[data-snapshot-restore]'); var id = $('edit-user-id').value; if (dl) downloadUserStateSnapshot(ctx, id, dl.getAttribute('data-snapshot-download')).catch(ctx.log); if (rs) restoreUserStateSnapshot(ctx, id, rs.getAttribute('data-snapshot-restore')).catch(ctx.log); };
  }
  global.AdminStateActions = { PASS:PASS, bindStateActions:bindStateActions, renderUserStateSnapshots:renderUserStateSnapshots, downloadUserState:downloadUserState, resetUserState:resetUserState, loadUserStateSnapshots:loadUserStateSnapshots, createUserStateSnapshot:createUserStateSnapshot, downloadUserStateSnapshot:downloadUserStateSnapshot, restoreUserStateSnapshot:restoreUserStateSnapshot };
})(window);
