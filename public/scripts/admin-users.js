(function(){
  'use strict';
  var users = [];
  var folderTree = [];
  var selectedUser = null;
  var output = document.getElementById('status-output');
  var actionStatus = document.getElementById('admin-action-status');
  var wrap = document.getElementById('users-wrap');
  var core = window.AdminUsersCore || {};
  var sections = window.AdminUsersSections || {};
  var ops = window.AdminUsersOps || {};
  var userList = window.AdminUsersList || {};
  var actions = window.AdminUserActions || {};
  var permissions = window.AdminPermissions || {};
  var stateActions = window.AdminStateActions || {};
  var auditActions = window.AdminAuditActions || {};
  var signupActions = window.AdminSignupActions || {};
  var siteLanguageActions = window.AdminSiteLanguages || {};
  var libraryCleanup = window.AdminLibraryCleanup || {};
  var libraryOrganization = window.AdminLibraryOrganization || {};
  var MAIN_PASS = 'v741-owner-console-draft-and-status-pass';
  var $ = core.$ || function(id){ return document.getElementById(id); };
  var esc = core.esc || function(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]; }); };
  var lines = core.lines || function(v){ return String(v || '').split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean); };
  var uniq = core.uniq || function(a){ var s = {}, o = []; (a || []).forEach(function(v){ v = String(v || '').trim(); if (v && !s[v]) { s[v] = 1; o.push(v); } }); return o.sort(); };
  var api = core.createJsonApi ? core.createJsonApi() : null;
  void import('/scripts/server-restart-client.mjs').then(function(module){module.bindServerRestartButton({button:document.getElementById('owner-server-restart-btn'),status:document.getElementById('owner-server-restart-status'),get:function(url,opt){return api.fetchJson(url,opt);},post:function(url,body,opt){return api.fetchJson(url,Object.assign({},opt,{method:'POST',body:JSON.stringify(body)}));}});}).catch(function(){});
  var editSnapshot = Object.create(null);
  var editHydrating = false;
  var createSnapshot = Object.create(null);
  var createHydrating = false;
  var createDraftTimer = 0;
  var CREATE_DRAFT_KEY = 'txt_reader_admin_create_user_draft_v741';
  var EDIT_FIELDS = ['edit-enabled','edit-access-mode','edit-folders','edit-move-folders','edit-delete-folders','edit-full-search','edit-metadata-access','edit-sub-admin'];
  var CREATE_FIELDS = ['create-username','create-password','create-access-mode','create-folders','create-move-folders','create-delete-folders','create-full-search','create-metadata-access','create-sub-admin'];
  var CREATE_PERSIST_FIELDS = ['create-username','create-access-mode','create-folders','create-move-folders','create-delete-folders','create-full-search','create-metadata-access','create-sub-admin'];
  EDIT_FIELDS=EDIT_FIELDS.concat(window.AdminFeaturePermissions.fieldIds('edit'));
  CREATE_FIELDS=CREATE_FIELDS.concat(window.AdminFeaturePermissions.fieldIds('create'));
  CREATE_PERSIST_FIELDS=CREATE_PERSIST_FIELDS.concat(window.AdminFeaturePermissions.fieldIds('create'));
  var USER_LIST_UX_PASS = 'v746-owner-user-list-filter-pass';

  function log(v){ if (output) output.textContent = typeof v === 'string' ? v : JSON.stringify(v, null, 2); if (v instanceof Error || (v && typeof v === 'object' && (v.error || (v.status && Number(v.status) >= 400)))) notify((v && (v.message || v.error)) || String(v), 'error'); }
  function notify(message, type){
    if (!actionStatus) { log(message); return; }
    var isError = type === 'error';
    actionStatus.hidden = false;
    actionStatus.textContent = String(message || '');
    actionStatus.classList.toggle('is-error', isError);
    actionStatus.classList.toggle('is-success', type === 'success');
    actionStatus.setAttribute('role', isError ? 'alert' : 'status');
    actionStatus.setAttribute('aria-live', isError ? 'assertive' : 'polite');
    actionStatus.setAttribute('aria-atomic', 'true');
    actionStatus.dataset.statusKind = isError ? 'error' : (type === 'success' ? 'success' : 'info');
  }
  function jf(url, opt){
    if (api && api.fetchJson) return api.fetchJson(url, opt);
    opt = opt || {}; opt.credentials = 'same-origin'; opt.headers = Object.assign({ 'Content-Type':'application/json' }, opt.headers || {});
    return fetch(url, opt).then(function(r){ return r.json().then(function(d){ if (!r.ok) throw d; return d; }); });
  }
  function csrf(){ return api && api.refreshCsrf ? api.refreshCsrf() : jf('/api/csrf'); }
  function fieldValue(id){ var el = $(id); if (!el) return null; return (el.type === 'checkbox') ? !!el.checked : String(el.value || ''); }
  function takeEditSnapshot(){ var next = Object.create(null); EDIT_FIELDS.forEach(function(id){ next[id] = fieldValue(id); }); editSnapshot = next; updateEditDirtyUi(); return next; }
  function takeCreateSnapshot(){ window.AdminFeaturePermissions.sync('create'); var next = Object.create(null); CREATE_FIELDS.forEach(function(id){ next[id] = fieldValue(id); }); createSnapshot = next; updateCreateDirtyUi(); return next; }
  function isCreateDirty(){ if (createHydrating || !$('create-form')) return false; return CREATE_FIELDS.some(function(id){ return fieldValue(id) !== createSnapshot[id]; }); }
  function updateCreateDirtyUi(){ var dirty = isCreateDirty(); var form = $('create-form'), indicator = $('create-dirty-indicator'); if (form) form.dataset.dirty = dirty ? 'true' : 'false'; if (indicator) indicator.hidden = !dirty; return dirty; }
  function createDraftPayload(){ var draft = { version:1, savedAt:Date.now(), fields:{} }; CREATE_PERSIST_FIELDS.forEach(function(id){ draft.fields[id] = fieldValue(id); }); return draft; }
  function persistCreateDraft(){ if (createHydrating) return; if (createDraftTimer) window.clearTimeout(createDraftTimer); createDraftTimer = window.setTimeout(function(){ try { if (isCreateDirty()) sessionStorage.setItem(CREATE_DRAFT_KEY, JSON.stringify(createDraftPayload())); else sessionStorage.removeItem(CREATE_DRAFT_KEY); } catch(_e) {} }, 120); }
  function clearCreateDraft(){ if (createDraftTimer) { window.clearTimeout(createDraftTimer); createDraftTimer = 0; } try { sessionStorage.removeItem(CREATE_DRAFT_KEY); } catch(_e) {} }
  function restoreCreateDraft(){ var raw = ''; try { raw = sessionStorage.getItem(CREATE_DRAFT_KEY) || ''; } catch(_e) {} if (!raw) return false; var draft = null; try { draft = JSON.parse(raw); } catch(_e) { clearCreateDraft(); return false; } if (!draft || !draft.fields) return false; createHydrating = true; CREATE_PERSIST_FIELDS.forEach(function(id){ var el=$(id); if (!el || !(id in draft.fields)) return; if (el.type === 'checkbox') el.checked = !!draft.fields[id]; else el.value = String(draft.fields[id] == null ? '' : draft.fields[id]); }); createHydrating = false; renderPickers(); updateCreateDirtyUi(); if (window.AdminUserFormWorkflow && window.AdminUserFormWorkflow.refresh) window.AdminUserFormWorkflow.refresh('create'); if (isCreateDirty()) notify('저장되지 않은 사용자 생성 초안을 복원했습니다. 비밀번호는 보안을 위해 복원하지 않습니다.', 'info'); return true; }
  function resetCreateForm(){ var form=$('create-form'); if (!form) return; createHydrating=true; form.reset(); ['create-folders','create-move-folders','create-delete-folders'].forEach(function(id){ if($(id)) $(id).value=''; }); createHydrating=false; clearCreateDraft(); renderPickers(); takeCreateSnapshot(); if (window.AdminUserFormWorkflow && window.AdminUserFormWorkflow.refresh) window.AdminUserFormWorkflow.refresh('create'); }
  function commitEditField(id){ if (EDIT_FIELDS.indexOf(id) >= 0) editSnapshot[id] = fieldValue(id); updateEditDirtyUi(); }
  function isEditDirty(){ if (editHydrating || !$('edit-form') || $('edit-form').hidden || !selectedUser) return false; return EDIT_FIELDS.some(function(id){ return fieldValue(id) !== editSnapshot[id]; }); }
  function updateEditDirtyUi(){ var dirty = isEditDirty(); var form = $('edit-form'), indicator = $('edit-dirty-indicator'); if (form) form.dataset.dirty = dirty ? 'true' : 'false'; if (indicator) indicator.hidden = !dirty; }
  function markEditClean(){ takeEditSnapshot(); }
  function markCreateClean(){ takeCreateSnapshot(); clearCreateDraft(); }
  function confirmDiscardEdit(message, returnFocus){
    if (!isEditDirty()) return Promise.resolve(true);
    var dlg = window.AdminDialogs;
    if (!dlg || !dlg.confirm) return Promise.resolve(false);
    return dlg.confirm({ title:'미저장 변경', message:message || '저장하지 않은 사용자 권한 변경이 있습니다. 변경을 버리고 계속할까요?', confirmLabel:'변경 버리기', danger:true, returnFocus:returnFocus || document.activeElement });
  }
  function confirmDiscardCreate(message, returnFocus){
    if (!isCreateDirty()) return Promise.resolve(true);
    var dlg = window.AdminDialogs;
    if (!dlg || !dlg.confirm) return Promise.resolve(false);
    return dlg.confirm({ title:'사용자 생성 초안', message:message || '저장하지 않은 사용자 생성 초안이 있습니다. 초안을 버리고 계속할까요? 비밀번호는 초안 복원에 저장되지 않습니다.', confirmLabel:'초안 버리기', danger:true, returnFocus:returnFocus || document.activeElement });
  }
  function confirmDiscardUserWorkspace(message, returnFocus){
    if (isEditDirty()) return confirmDiscardEdit(message || '저장하지 않은 사용자 편집 내용이 있습니다. 변경을 버리고 계속할까요?', returnFocus);
    if (isCreateDirty()) return confirmDiscardCreate(message || '저장하지 않은 사용자 생성 초안이 있습니다. 초안을 버리고 계속할까요?', returnFocus);
    return Promise.resolve(true);
  }
  function showAdminSection(name, opts){ return sections.showAdminSection ? sections.showAdminSection(name, opts) : undefined; }
  function bindAdminSections(){ return sections.bindAdminSections ? sections.bindAdminSections() : undefined; }
  function showUserPanel(name){
    name = name || 'create';
    document.querySelectorAll('[data-user-panel]').forEach(function(panel){ var active = panel.getAttribute('data-user-panel') === name; panel.hidden = !active; panel.classList.toggle('is-active', active); });
    document.querySelectorAll('[data-user-panel-tab]').forEach(function(button){ var active = button.getAttribute('data-user-panel-tab') === name; button.classList.toggle('active', active); button.setAttribute('aria-selected', active ? 'true' : 'false'); button.tabIndex = active ? 0 : -1; });
  }
  function requestUserPanel(name, trigger){
    if (name !== 'edit' && isEditDirty()) return confirmDiscardEdit('저장하지 않은 사용자 편집 내용이 있습니다. 변경을 버리고 다른 작업으로 이동할까요?', trigger).then(function(ok){ if (ok) { markEditClean(); showUserPanel(name); } return ok; });
    if (name !== 'create' && isCreateDirty()) return confirmDiscardCreate('저장하지 않은 사용자 생성 초안이 있습니다. 초안을 버리고 다른 작업으로 이동할까요?', trigger).then(function(ok){ if (ok) { resetCreateForm(); showUserPanel(name); } return ok; });
    showUserPanel(name); return Promise.resolve(true);
  }
  function bindUserPanelTabs(){
    var tabs = Array.from(document.querySelectorAll('[data-user-panel-tab]'));
    tabs.forEach(function(button){
      var name = button.getAttribute('data-user-panel-tab'); var panel = document.querySelector('[data-user-panel="' + String(name || '').replace(/"/g, '') + '"]'); var tabId = button.id || ('admin-user-tab-' + name); var panelId = panel && (panel.id || ('admin-user-panel-' + name));
      button.id = tabId; button.setAttribute('role', 'tab'); if (panelId) button.setAttribute('aria-controls', panelId); if (panel) { panel.id = panelId; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tabId); }
      button.addEventListener('click', function(){ requestUserPanel(name, button); });
      button.addEventListener('keydown', function(event){
        if (['ArrowLeft','ArrowRight','Home','End'].indexOf(event.key) < 0) return; event.preventDefault(); var current = Math.max(0, tabs.indexOf(button)); var nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : event.key === 'ArrowLeft' ? (current - 1 + tabs.length) % tabs.length : (current + 1) % tabs.length; var next = tabs[nextIndex]; if (!next) return;
        requestUserPanel(next.getAttribute('data-user-panel-tab'), button).then(function(ok){ if (ok) next.focus(); });
      });
    });
  }
  function getUsers(){ return users; }
  function getFolderTree(){ return folderTree; }
  function getSelectedUser(){ return selectedUser; }
  function setSelectedUser(next){ selectedUser = next; }
  function baseContext(){ return { PASS:MAIN_PASS, $:$, wrap:wrap, jf:jf, log:log, notify:notify, refresh:refresh, requestRefresh:requestRefresh, getUsers:getUsers, getFolderTree:getFolderTree, getSelectedUser:getSelectedUser, setSelectedUser:setSelectedUser, showAdminSection:showAdminSection, showUserPanel:showUserPanel, requestUserPanel:requestUserPanel, requestFillEdit:requestFillEdit, isEditDirty:isEditDirty, markEditClean:markEditClean, commitEditField:commitEditField, confirmDiscardEdit:confirmDiscardEdit, isCreateDirty:isCreateDirty, markCreateClean:markCreateClean, confirmDiscardCreate:confirmDiscardCreate, resetCreateForm:resetCreateForm, clearCreateDraft:clearCreateDraft, esc:esc, lines:lines, uniq:uniq }; }
  function permissionContext(){ return Object.assign(baseContext(), { accessPayload:accessPayload }); }
  function stateContext(){ return baseContext(); }
  function signupContext(){ return Object.assign(baseContext(), { mutationAccessPayload:mutationAccessPayload }); }
  function auditContext(){ return baseContext(); }
  function siteLanguageContext(){ return baseContext(); }
  function accessLabel(a){ return permissions.accessLabel ? permissions.accessLabel(a) : (a && a.mode === 'all' ? '전체 허용' : a && a.mode === 'folders' ? '폴더 ' + ((a.folders || []).length) + '개' : '접근 없음'); }
  function mutationAccessLabel(a){ return permissions.mutationAccessLabel ? permissions.mutationAccessLabel(a) : '이동 ' + (((a && a.moveFolders) || []).length) + ' · 삭제 ' + (((a && a.deleteFolders) || []).length); }
  function renderPickers(){ if (permissions.renderPickers) permissions.renderPickers(permissionContext()); }
  function syncEditPermission(){ if (permissions.syncChecks) permissions.syncChecks(permissionContext(), 'edit-folder-picker', 'edit-folders', 'edit-selection'); }
  function accessPayload(){ return permissions.accessPayload ? permissions.accessPayload(permissionContext()) : { mode:$('edit-access-mode').value, folders:uniq(lines($('edit-folders').value)) }; }
  function mutationAccessPayload(prefix){ return permissions.mutationAccessPayload ? permissions.mutationAccessPayload(baseContext(), prefix) : { moveFolders:uniq(lines($(prefix + '-move-folders').value)), deleteFolders:uniq(lines($(prefix + '-delete-folders').value)) }; }
  function compactFolderRules(values){ return permissions.compactSelectionRules ? permissions.compactSelectionRules(values) : uniq(values); }
  function previewUser(id){ return permissions.previewUser ? permissions.previewUser(permissionContext(), id) : Promise.resolve(null); }
  function loadUserStateSnapshots(id){ return stateActions.loadUserStateSnapshots ? stateActions.loadUserStateSnapshots(stateContext(), id) : Promise.resolve(null); }
  function loadSignupCodes(){ return signupActions.loadSignupCodes ? signupActions.loadSignupCodes(signupContext()) : Promise.resolve(null); }
  function loadSiteLanguages(){ return siteLanguageActions.loadSiteLanguages ? siteLanguageActions.loadSiteLanguages(siteLanguageContext()) : Promise.resolve(null); }
  function filteredAdminUsers(){
    var query = String(($('user-list-query') && $('user-list-query').value) || '').trim().toLocaleLowerCase();
    var enabled = String(($('user-list-enabled-filter') && $('user-list-enabled-filter').value) || 'all');
    var access = String(($('user-list-access-filter') && $('user-list-access-filter').value) || 'all');
    var sort = String(($('user-list-sort') && $('user-list-sort').value) || 'username');
    var filtered = users.filter(function(u){
      var a = u.libraryAccess || { mode:'none', folders:[] };
      var p = u.appPermissions || {};
      if (query && (String(u.username || '') + ' ' + String(u.id || '')).toLocaleLowerCase().indexOf(query) < 0) return false;
      if (enabled === 'enabled' && u.enabled === false) return false;
      if (enabled === 'disabled' && u.enabled !== false) return false;
      if (access === 'access-all' && a.mode !== 'all') return false;
      if (access === 'folders' && a.mode !== 'folders') return false;
      if (access === 'none' && a.mode !== 'none') return false;
      if (access === 'metadata' && p.metadataAccess !== true) return false;
      if (access === 'subadmin' && p.subAdmin !== true) return false;
      return true;
    });
    filtered.sort(function(left, right){
      if (sort === 'last-login') return String(right.lastLoginAt || '').localeCompare(String(left.lastLoginAt || '')) || String(left.username || '').localeCompare(String(right.username || ''), 'ko');
      if (sort === 'access') { var rank={ all:0, folders:1, none:2 }; var diff=(rank[(left.libraryAccess||{}).mode] == null ? 3 : rank[(left.libraryAccess||{}).mode])-(rank[(right.libraryAccess||{}).mode] == null ? 3 : rank[(right.libraryAccess||{}).mode]); if (diff) return diff; }
      return String(left.username || '').localeCompare(String(right.username || ''), 'ko', { sensitivity:'base', numeric:true });
    });
    return filtered;
  }
  function renderUsers(){
    var filtered = filteredAdminUsers();
    var resultCount = $('user-list-result-count');
    if (resultCount) resultCount.textContent = users.length ? ('전체 ' + users.length + '명 · 표시 ' + filtered.length + '명') : '등록된 일반 사용자가 없습니다.';
    if (userList && userList.renderUsers) { wrap.innerHTML = userList.renderUsers(filtered, { esc:esc, accessLabel:accessLabel, mutationAccessLabel:mutationAccessLabel, emptyMessage:users.length ? '조건에 맞는 사용자가 없습니다.' : '아직 생성된 일반 사용자가 없습니다.' }); return; }
    if (!filtered.length) wrap.innerHTML = '<p class="muted">' + (users.length ? '조건에 맞는 사용자가 없습니다.' : '아직 생성된 일반 사용자가 없습니다.') + '</p>';
  }
  function bindUserListFilters(){
    ['user-list-query','user-list-enabled-filter','user-list-access-filter','user-list-sort'].forEach(function(id){ var el=$(id); if (!el) return; el.addEventListener(id === 'user-list-query' ? 'input' : 'change', renderUsers); });
    var panel=document.querySelector('[data-user-list-ux-pass]'); if (panel) panel.dataset.userListUxPass=USER_LIST_UX_PASS;
  }
  function renderAdminDiagnostics(d, extra){ if (ops && ops.renderAdminDiagnostics) { ops.renderAdminDiagnostics(d, extra); return; } log('운영 진단 ' + ((d && d.summary && d.summary.grade) || 'ok')); }
  function loadAdminDiagnostics(){ return jf('/api/admin/diagnostics').then(function(d){ renderAdminDiagnostics(d); log('운영 진단\npass: ' + (d.pass || '') + '\ngrade: ' + ((d.summary && d.summary.grade) || 'ok') + '\nmessage: ' + ((d.summary && d.summary.message) || '')); return d; }); }
  function runDeploymentPreflight(){ return ops && ops.runDeploymentPreflight ? ops.runDeploymentPreflight(jf) : Promise.resolve(null); }
  function fillEdit(u, opts){
    opts = opts || {}; selectedUser = u; showUserPanel('edit'); $('edit-empty').hidden = true; $('edit-form').hidden = false; editHydrating = true;
    $('edit-title').textContent = u.username + ' 편집'; $('edit-user-id').value = u.id; $('edit-enabled').checked = u.enabled !== false;
    var a = u.libraryAccess || { mode:'none', folders:[] }; $('edit-access-mode').value = a.mode || 'none'; $('edit-folders').value = (a.folders || []).join('\n');
    var m = u.folderMutationAccess || { moveFolders:[], deleteFolders:[] }; $('edit-move-folders').value = (m.moveFolders || []).join('\n'); $('edit-delete-folders').value = (m.deleteFolders || []).join('\n');
    window.AdminFeaturePermissions.fill('edit',u.appPermissions);
    if ($('edit-full-search')) $('edit-full-search').checked = !u.appPermissions || u.appPermissions.fullSearch !== false; if ($('edit-metadata-access')) $('edit-metadata-access').checked = !!(u.appPermissions && u.appPermissions.metadataAccess === true); if ($('edit-sub-admin')) $('edit-sub-admin').checked = !!(u.appPermissions && u.appPermissions.subAdmin === true); window.AdminFeaturePermissions.sync('edit');
    $('reset-password').value = '';
    if (!opts.preserveCredential) { if ($('temporary-password-output')) { $('temporary-password-output').textContent = '임시 비밀번호는 발급 응답에 한 번만 표시됩니다.'; delete $('temporary-password-output').dataset.secretValue; } if ($('copy-temporary-password-btn')) $('copy-temporary-password-btn').hidden = true; }
    syncEditPermission(); renderPickers(); editHydrating = false; takeEditSnapshot(); if (window.AdminUserFormWorkflow && window.AdminUserFormWorkflow.refresh) window.AdminUserFormWorkflow.refresh('edit'); loadUserStateSnapshots(u.id).catch(log);
  }
  function requestFillEdit(u, trigger){
    if (!u) return Promise.resolve(false);
    if (selectedUser && selectedUser.id === u.id) { showUserPanel('edit'); return Promise.resolve(true); }
    var guard = isEditDirty() ? confirmDiscardEdit('저장하지 않은 사용자 편집 내용이 있습니다. 변경을 버리고 ' + (u.username || '다른 사용자') + ' 계정으로 전환할까요?', trigger) : isCreateDirty() ? confirmDiscardCreate('저장하지 않은 사용자 생성 초안이 있습니다. 초안을 버리고 ' + (u.username || '사용자') + ' 편집으로 이동할까요?', trigger) : Promise.resolve(true);
    return guard.then(function(ok){ if (!ok) return false; if (isCreateDirty()) resetCreateForm(); markEditClean(); fillEdit(u); return true; });
  }
  function refresh(opts){
    opts = opts || {};
    var requestOptions = { timeoutMs:90000 };
    return jf('/api/admin/users/status',requestOptions).then(function(s){ log(s); return Promise.all([jf('/api/admin/users',requestOptions), jf('/api/admin/library-tree',requestOptions).catch(function(e){ log(e); return { libraryTree:{ flattened:[] } }; })]); }).then(function(all){
      users = all[0].users || []; folderTree = (all[1].libraryTree && all[1].libraryTree.flattened) || []; renderUsers(); renderPickers(); loadSignupCodes().catch(log); loadSiteLanguages().catch(log);
      if (selectedUser) { var u = users.find(function(x){ return x.id === selectedUser.id; }); if (u) { selectedUser = u; if (!opts.preserveEdit) fillEdit(u, { preserveCredential:!!opts.preserveCredential }); } }
      return all;
    });
  }
  function requestRefresh(trigger){ return confirmDiscardUserWorkspace('저장하지 않은 사용자 작업이 있습니다. 변경을 버리고 서버 상태를 새로고침할까요?', trigger).then(function(ok){ if (!ok) return null; markEditClean(); if (isCreateDirty()) resetCreateForm(); return refresh(); }); }

  window.AdminUserEditGuard = { isDirty:isEditDirty, confirmLeave:function(message, trigger){ return confirmDiscardEdit(message, trigger); }, markClean:markEditClean };
  window.AdminCreateUserGuard = { isDirty:isCreateDirty, confirmLeave:function(message, trigger){ return confirmDiscardCreate(message, trigger); }, markClean:markCreateClean, reset:resetCreateForm };
  window.AdminUserWorkspaceGuard = { isDirty:function(){ return isEditDirty() || isCreateDirty(); }, confirmLeave:function(message, trigger){ return confirmDiscardUserWorkspace(message, trigger); }, markClean:function(){ markEditClean(); if (isCreateDirty()) resetCreateForm(); } };
  var actionContext = Object.assign(baseContext(), { accessPayload:accessPayload, mutationAccessPayload:mutationAccessPayload, compactFolderRules:compactFolderRules, fillEdit:fillEdit, previewUser:previewUser });
  if (actions && actions.bindUserListActions) actions.bindUserListActions(actionContext);
  if (actions && actions.bindAccountActionControls) actions.bindAccountActionControls(actionContext);
  if (permissions && permissions.bindPermissionActions) permissions.bindPermissionActions(permissionContext());
  if (stateActions && stateActions.bindStateActions) stateActions.bindStateActions(stateContext());
  if (auditActions && auditActions.bindAuditActions) auditActions.bindAuditActions(auditContext());
  if (signupActions && signupActions.bindSignupActions) signupActions.bindSignupActions(signupContext());
  if (siteLanguageActions && siteLanguageActions.bindSiteLanguageActions) siteLanguageActions.bindSiteLanguageActions(siteLanguageContext());
  if (libraryCleanup && libraryCleanup.bind) libraryCleanup.bind(baseContext());
  if (libraryOrganization && libraryOrganization.bind) libraryOrganization.bind(baseContext());
  if ($('edit-form')) { $('edit-form').addEventListener('input', updateEditDirtyUi); $('edit-form').addEventListener('change', updateEditDirtyUi); }
  if ($('create-form')) { $('create-form').addEventListener('input', function(){ updateCreateDirtyUi(); persistCreateDraft(); }); $('create-form').addEventListener('change', function(){ updateCreateDirtyUi(); persistCreateDraft(); }); takeCreateSnapshot(); restoreCreateDraft(); }
  window.addEventListener('beforeunload', function(event){ if (!isEditDirty() && !isCreateDirty()) return; event.preventDefault(); event.returnValue = ''; });
  if ($('refresh-btn')) $('refresh-btn').onclick = function(){ requestRefresh(this).catch(function(err){ log(err); notify(err && (err.message || err.error) || String(err), 'error'); }); };
  if ($('owner-library-refresh-btn')) $('owner-library-refresh-btn').onclick = async function(){
    var button = this; button.disabled = true; notify('라이브러리 전체 스캔을 시작합니다.', 'info');
    try {
      await jf('/api/library/refresh', { method:'POST', body:'{}' });
      var pollRuntime = await import('/scripts/rebuild/core/foreground-poll.mjs');
      var lastPhase = 'scanning';
      var result = await pollRuntime.pollForegroundStatus({
        readStatus: function(options){ return jf('/api/library/refresh/status', options); },
        onStatus: function(result){
        if (result.pending && result.phase !== lastPhase) {
          lastPhase = result.phase;
          if (lastPhase === 'preparing') notify('파일 검사 완료 · 서재 카드 목록을 준비하고 저장하는 중입니다.', 'info');
        }
        }
      });
      if (result && result.pending) { notify('서버에서 갱신을 계속 진행하고 있습니다. 갱신 버튼으로 진행 상태를 다시 확인할 수 있습니다.', 'info'); return; }
      if (result && result.error) throw Error(result.error);
      notify('라이브러리 갱신 완료 · 작품 ' + Number(result && result.count || 0).toLocaleString() + '개', 'success');
    } catch (error) { notify('라이브러리 갱신 실패: ' + (error.message || error.error || error), 'error'); }
    finally { button.disabled = false; }
  };
  if ($('owner-logout-btn')) $('owner-logout-btn').onclick = function(){ var button=this; confirmDiscardUserWorkspace('저장하지 않은 사용자 작업이 있습니다. 변경을 버리고 로그아웃할까요?', button).then(function(ok){ if (!ok) return; button.disabled = true; jf('/api/logout', { method:'POST', body:'{}' }).catch(function(){ return null; }).finally(function(){ try { localStorage.removeItem('csrf_token'); } catch(_e) {} location.replace('/login.html'); }); }); };
  if ($('admin-diagnostics-btn')) $('admin-diagnostics-btn').onclick = function(){ showAdminSection('ops'); loadAdminDiagnostics().catch(log); };
  if ($('admin-preflight-btn')) $('admin-preflight-btn').onclick = function(){ showAdminSection('ops'); runDeploymentPreflight().catch(log); };
  bindUserListFilters(); bindUserPanelTabs(); showUserPanel('create'); bindAdminSections(); if (ops && ops.bindDiagnosticsFilter) ops.bindDiagnosticsFilter(); if (ops && ops.renderHistory) ops.renderHistory(); csrf().then(function(){ return refresh({ preserveEdit:true }); }).catch(function(err){ log(err); notify(err && (err.message || err.error) || String(err), 'error'); });
})();
