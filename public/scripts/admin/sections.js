(function(global){
  'use strict';
  var PASS = 'v417-admin-users-sections-split-pass';
  function validAdminSection(name){ return !!document.querySelector('[data-admin-section="' + String(name || '').replace(/"/g, '') + '"]'); }
  function showAdminSection(name, opts){
    opts = opts || {};
    name = validAdminSection(name) ? name : 'users';
    var changed = [];
    document.querySelectorAll('[data-admin-section]').forEach(function(section){
      var hidden = section.getAttribute('data-admin-section') !== name;
      if (section.hidden === hidden) return;
      section.hidden = hidden;
      changed.push(section);
    });
    document.querySelectorAll('[data-admin-tab]').forEach(function(button){
      var active = button.getAttribute('data-admin-tab') === name;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
    });
    try { sessionStorage.setItem('admin_active_section', name); } catch(_e) {}
    if (!opts.skipHash && location.hash !== '#' + name) {
      try { history.replaceState(null, '', '#' + name); } catch(_e) { location.hash = name; }
    }
    changed.forEach(function(section){ section.dispatchEvent(new Event('admin-section-visibilitychange')); });
  }
  function requestAdminSection(name, trigger){
    var current = document.querySelector('[data-admin-tab].active');
    var currentName = current && current.getAttribute('data-admin-tab');
    var workspaceGuard = global.AdminUserWorkspaceGuard;
    if (currentName === 'users' && name !== 'users' && workspaceGuard && workspaceGuard.isDirty && workspaceGuard.isDirty() && workspaceGuard.confirmLeave) {
      return workspaceGuard.confirmLeave('저장하지 않은 사용자 작업이 있습니다. 변경을 버리고 다른 관리 화면으로 이동할까요?', trigger).then(function(ok){ if (!ok) return false; if (workspaceGuard.markClean) workspaceGuard.markClean(); showAdminSection(name); return true; });
    }
    var guard = global.AdminUserEditGuard;
    if (currentName === 'users' && name !== 'users' && guard && guard.isDirty && guard.isDirty() && guard.confirmLeave) {
      return guard.confirmLeave('저장하지 않은 사용자 편집 내용이 있습니다. 변경을 버리고 다른 관리 화면으로 이동할까요?', trigger).then(function(ok){ if (!ok) return false; if (guard.markClean) guard.markClean(); showAdminSection(name); return true; });
    }
    var languageGuard = global.AdminSiteLanguageGuard;
    if (currentName === 'languages' && name !== 'languages' && languageGuard && languageGuard.isDirty && languageGuard.isDirty() && languageGuard.confirmLeave) {
      return languageGuard.confirmLeave('저장하지 않은 언어팩 편집 내용이 있습니다. 변경을 버리고 다른 관리 화면으로 이동할까요?', trigger).then(function(ok){ if (!ok) return false; if (languageGuard.markClean) languageGuard.markClean(); showAdminSection(name); return true; });
    }
    showAdminSection(name); return Promise.resolve(true);
  }
  function bindAdminSections(){
    var initial = (location.hash || '').replace(/^#/, '') || 'users';
    try { initial = (location.hash || '').replace(/^#/, '') || sessionStorage.getItem('admin_active_section') || initial; } catch(_e) {}
    var tabs = Array.from(document.querySelectorAll('[data-admin-tab]'));
    var tablist = tabs[0] && tabs[0].closest('.admin-nav');
    if (tablist) tablist.setAttribute('role', 'tablist');
    tabs.forEach(function(button, index){
      var name = button.getAttribute('data-admin-tab');
      var panel = document.querySelector('[data-admin-section="' + String(name || '').replace(/"/g, '') + '"]');
      var tabId = button.id || ('admin-section-tab-' + name);
      var panelId = panel && (panel.id || ('admin-section-panel-' + name));
      button.id = tabId;
      button.setAttribute('role', 'tab');
      if (panelId) button.setAttribute('aria-controls', panelId);
      if (panel) {
        panel.id = panelId;
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tabId);
      }
      button.addEventListener('click', function(){ requestAdminSection(name, button); });
      button.addEventListener('keydown', function(event){
        if (['ArrowLeft','ArrowRight','Home','End'].indexOf(event.key) < 0) return;
        event.preventDefault();
        var current = Math.max(0, tabs.indexOf(button));
        var nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : event.key === 'ArrowLeft' ? (current - 1 + tabs.length) % tabs.length : (current + 1) % tabs.length;
        var next = tabs[nextIndex];
        if (!next) return;
        requestAdminSection(next.getAttribute('data-admin-tab'), button).then(function(ok){ if (ok) next.focus(); });
      });
    });
    window.addEventListener('hashchange', function(){ var name=(location.hash || '').replace(/^#/, ''); requestAdminSection(name, null); });
    showAdminSection(initial, { skipHash:true });
  }
  global.AdminUsersSections = { PASS:PASS, showAdminSection:showAdminSection, requestAdminSection:requestAdminSection, bindAdminSections:bindAdminSections };
})(window);
