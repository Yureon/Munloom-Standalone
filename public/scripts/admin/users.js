(function(global){
  'use strict';
  // v502-admin-users-horizontal-row-list-pass retained for owner-layout smoke.
  var PASS = 'v588-admin-users-metadata-access-permission-list-pass';
  function renderUsers(users, helpers){
    helpers = helpers || {};
    var esc = helpers.esc || function(v){ return String(v == null ? '' : v); };
    var accessLabel = helpers.accessLabel || function(a){ return a && a.mode || 'none'; };
    var mutationAccessLabel = helpers.mutationAccessLabel || function(a){ a = a || {}; return '이동 ' + ((a.moveFolders || []).length) + ' · 삭제 ' + ((a.deleteFolders || []).length); };
    var emptyMessage = helpers.emptyMessage || '아직 생성된 일반 사용자가 없습니다.';
    if (!users || !users.length) return '<p class="muted">' + esc(emptyMessage) + '</p>';
    return users.map(function(u){
      var a = u.libraryAccess || { mode:'none', folders:[] };
      var m = u.folderMutationAccess || { moveFolders:[], deleteFolders:[] };
      var p = u.appPermissions || { fullSearch:true, metadataAccess:false, subAdmin:false };
      var detailId = 'user-access-detail-' + String(u.id || '').replace(/[^a-zA-Z0-9_-]/g, '-');
      return '<article class="user-row admin-user-list-row" data-user-id="' + esc(u.id) + '">'
        + '<div class="user-identity"><div class="user-title">' + esc(u.username) + '</div><div class="muted small">' + esc(u.id) + '</div></div>'
        + '<div class="user-access-summary"><div class="user-access-pills user-access-pills-primary"><span class="pill ' + (u.enabled ? 'ok' : 'off') + '">' + (u.enabled ? 'enabled' : 'disabled') + '</span><span class="pill">' + esc(a.mode) + '</span><span class="pill ' + (a.mode === 'none' ? 'warn' : '') + '">' + esc(accessLabel(a)) + '</span><span class="pill ' + (p.metadataAccess === true ? 'ok' : 'off') + '">메타데이터 ' + (p.metadataAccess === true ? '허용' : '차단') + '</span><span class="pill ' + (p.subAdmin === true ? 'ok' : 'off') + '">부관리자 ' + (p.subAdmin === true ? '허용' : '차단') + '</span></div>'
        + '<details class="user-access-details"><summary aria-controls="' + esc(detailId) + '">권한 상세</summary><div id="' + esc(detailId) + '" class="user-access-pills user-access-pills-detail"><span class="pill">' + esc(mutationAccessLabel(m)) + '</span><span class="pill ' + (p.fullSearch === false ? 'off' : 'ok') + '">전체검색 ' + (p.fullSearch === false ? '차단' : '허용') + '</span><span class="pill">session v' + esc(u.sessionVersion || 1) + '</span><span class="pill">login ' + esc(u.lastLoginAt ? u.lastLoginAt.slice(0, 10) : '-') + '</span></div></details></div>'
        + '<div class="actions user-row-actions"><button type="button" data-action="edit" data-id="' + esc(u.id) + '">편집</button><button type="button" data-action="preview" data-id="' + esc(u.id) + '">미리보기</button><details class="user-row-more"><summary>작업</summary><div class="user-row-more-menu"><button type="button" data-action="toggle" data-id="' + esc(u.id) + '">' + (u.enabled ? '비활성' : '활성') + '</button><button class="danger" type="button" data-action="delete" data-id="' + esc(u.id) + '">삭제</button></div></details></div>'
        + '</article>';
    }).join('');
  }
  global.AdminUsersList = { PASS:PASS, renderUsers:renderUsers };
})(window);
