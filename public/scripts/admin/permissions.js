(function(global){
  'use strict';
  // v641-admin-folder-explorer-picker-pass — legacy explorer contract retained.
  // v643-admin-folder-explorer-segmented-pass — legacy current-regression marker retained.
  // v491-admin-folder-mutation-picker-pass — retained for the established folder permission contract.
  var PASS = 'v711-admin-folder-permission-tree-pass';
  var PERFORMANCE_PASS = 'v786-admin-folder-permission-performance-pass';
  var SEARCH_DEBOUNCE_MS = 180;
  var pickerStateById = Object.create(null);
  function core(){ return global.AdminUsersCore || {}; }
  function esc(v){ var c = core(); return c.esc ? c.esc(v) : String(v == null ? '' : v); }
  function linesFrom(ctx, value){ return ctx && ctx.lines ? ctx.lines(value) : String(value || '').split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean); }
  function normalizePath(value){ return String(value || '').replace(/\\/g,'/').replace(/^\/+|\/+$/g,'').replace(/\/{2,}/g,'/'); }
  function pathDepth(value){ var path = normalizePath(value); return path ? path.split('/').filter(Boolean).length - 1 : 0; }
  function parentPath(value){ var parts = normalizePath(value).split('/').filter(Boolean); parts.pop(); return parts.join('/'); }
  function isDescendantOf(path, ancestor){ path=normalizePath(path); ancestor=normalizePath(ancestor); return !!(path && ancestor && path !== ancestor && path.indexOf(ancestor + '/') === 0); }
  function hasSelectedAncestor(values, path){ path=normalizePath(path); return (values || []).some(function(value){ return isDescendantOf(path, value); }); }
  function compactSelectionRules(values){
    var normalized = Array.from(new Set((values || []).map(normalizePath).filter(Boolean)));
    normalized.sort(function(a,b){ var da=pathDepth(a), db=pathDepth(b); return da-db || a.localeCompare(b,'ko',{numeric:true,sensitivity:'base'}); });
    var out=[];
    normalized.forEach(function(path){ if (!hasSelectedAncestor(out,path)) out.push(path); });
    return out.sort(function(a,b){ return a.localeCompare(b,'ko',{numeric:true,sensitivity:'base'}); });
  }
  function selectPathRule(values, path, checked){
    path=normalizePath(path);
    var current=compactSelectionRules(values);
    if (!path) return current;
    if (checked) {
      if (hasSelectedAncestor(current,path)) return current;
      current=current.filter(function(value){ return value !== path && !isDescendantOf(value,path); });
      current.push(path);
    } else {
      current=current.filter(function(value){ return value !== path; });
    }
    return compactSelectionRules(current);
  }
  function createSelectionMatcher(values){
    var rules=compactSelectionRules(values), explicit=Object.create(null), partialParents=Object.create(null);
    rules.forEach(function(rule){
      explicit[rule]=1;
      var cursor=parentPath(rule);
      while(cursor){ partialParents[cursor]=1; cursor=parentPath(cursor); }
    });
    return {
      rules:rules,
      state:function(path){
        var clean=normalizePath(path), isExplicit=!!explicit[clean], inherited=false, cursor;
        if (!isExplicit) {
          cursor=parentPath(clean);
          while(cursor){ if (explicit[cursor]) { inherited=true; break; } cursor=parentPath(cursor); }
        }
        var partial=!isExplicit && !inherited && !!partialParents[clean];
        return { explicit:isExplicit, inherited:inherited, partial:partial, checked:isExplicit||inherited };
      }
    };
  }
  function selectionState(values, path){ return createSelectionMatcher(values).state(path); }

  var ACCESS_MODE_OPTIONS = [
    { value:'none', label:'접근 없음', hint:'라이브러리를 표시하지 않음' },
    { value:'all', label:'전체 허용', hint:'모든 폴더와 작품 허용' },
    { value:'folders', label:'선택 폴더', hint:'선택한 폴더와 하위 폴더' }
  ];
  function syncAccessModeControl(ctx, selectId) {
    var $ = ctx.$, select = $(selectId);
    if (!select) return;
    var wrapper = select.parentElement && select.parentElement.querySelector('[data-access-mode-segmented="' + selectId + '"]');
    if (wrapper) wrapper.querySelectorAll('button[data-access-mode-value]').forEach(function(button){
      var active = button.dataset.accessModeValue === select.value;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.setAttribute('aria-checked', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
    });
    var prefix = selectId.replace(/-access-mode$/, '');
    var form = select.closest('form');
    var panel = form && form.querySelector('.access-picker-panel');
    if (panel && (prefix === 'create' || prefix === 'edit')) {
      panel.hidden = select.value !== 'folders';
      panel.dataset.accessMode = select.value;
    }
  }
  function enhanceAccessModeControl(ctx, selectId) {
    var $ = ctx.$, select = $(selectId);
    if (!select || select.dataset.segmentedEnhanced === 'true') { syncAccessModeControl(ctx, selectId); return; }
    select.dataset.segmentedEnhanced = 'true';
    select.classList.add('access-mode-native-select');
    var wrapper = document.createElement('div');
    wrapper.className = 'access-mode-segmented';
    wrapper.dataset.accessModeSegmented = selectId;
    wrapper.setAttribute('role', 'radiogroup');
    wrapper.setAttribute('aria-label', '라이브러리 권한 방식');
    ACCESS_MODE_OPTIONS.forEach(function(option){
      var button = document.createElement('button');
      button.type = 'button';
      button.dataset.accessModeValue = option.value;
      button.setAttribute('role','radio');
      button.innerHTML = '<strong>' + esc(option.label) + '</strong><small>' + esc(option.hint) + '</small>';
      button.addEventListener('click', function(){
        select.value = option.value;
        select.dispatchEvent(new Event('change', { bubbles:true }));
        syncAccessModeControl(ctx, selectId);
      });
      button.addEventListener('keydown', function(event){
        if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].indexOf(event.key) < 0) return;
        event.preventDefault();
        var buttons = Array.from(wrapper.querySelectorAll('button[data-access-mode-value]'));
        var current = Math.max(0, buttons.indexOf(button));
        var delta = (event.key === 'ArrowRight' || event.key === 'ArrowDown') ? 1 : (event.key === 'ArrowLeft' || event.key === 'ArrowUp') ? -1 : 0;
        var nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + delta + buttons.length) % buttons.length;
        var next = buttons[nextIndex]; if (!next) return; next.click(); next.focus();
      });
      wrapper.appendChild(button);
    });
    select.insertAdjacentElement('afterend', wrapper);
    select.addEventListener('change', function(){ syncAccessModeControl(ctx, selectId); });
    syncAccessModeControl(ctx, selectId);
  }
  function enhanceAccessModeControls(ctx) {
    ['create-access-mode','edit-access-mode','signup-code-access-mode'].forEach(function(id){ enhanceAccessModeControl(ctx,id); });
  }

  function accessLabel(a){ a = a || { mode:'none', folders:[] }; if (a.mode === 'all') return '전체 허용'; if (a.mode === 'folders') return '폴더 ' + compactSelectionRules(a.folders || []).length + '개 규칙'; return '접근 없음'; }
  function mutationAccessLabel(a){ a = a || {}; return '이동 ' + compactSelectionRules(a.moveFolders || []).length + ' · 삭제 ' + compactSelectionRules(a.deleteFolders || []).length; }
  function getFolderTree(ctx){ return ctx && ctx.getFolderTree ? ctx.getFolderTree() : []; }
  function renderSelection(ctx, tid, sid){
    var $ = ctx.$, textarea = $(tid), target = $(sid);
    if (!textarea || !target) return;
    var vals = compactSelectionRules(linesFrom(ctx, textarea.value));
    target.innerHTML = vals.length
      ? '<span class="folder-selection-count">' + vals.length + '개 규칙 · 하위 폴더 자동 포함</span>' + vals.map(function(v){ return '<span class="chip">' + esc(v) + '</span>'; }).join('')
      : '<span class="chip">선택 없음</span>';
  }
  function visibleFolders(ctx, searchValue){ var q = String(searchValue || '').trim().toLowerCase(); var tree = getFolderTree(ctx); if (!q) return tree; return tree.filter(function(n){ return String(n.path || '').toLowerCase().indexOf(q) >= 0 || String(n.name || '').toLowerCase().indexOf(q) >= 0; }); }
  function buildFolderHierarchy(flat){
    var source=Array.isArray(flat)?flat:[], byPath=Object.create(null), roots=[];
    source.forEach(function(item){ var path=normalizePath(item && item.path); if (!path) return; byPath[path]={ path:path, name:String(item.name||path.split('/').pop()||path), depth:Math.max(0,Number(item.depth)||pathDepth(path)), novelCount:Math.max(0,Number(item.novelCount)||0), childCount:Math.max(0,Number(item.childCount)||0), children:[] }; });
    source.forEach(function(item){ var path=normalizePath(item && item.path), node=byPath[path]; if (!node) return; var parent=byPath[parentPath(path)]; if (parent) parent.children.push(node); else roots.push(node); });
    return { roots:roots, byPath:byPath };
  }
  function matchingPathSet(flat, query){
    var q=String(query||'').trim().toLowerCase(), include=Object.create(null), matches=[];
    if (!q) return { include:null, matches:matches };
    (flat||[]).forEach(function(item){ var path=normalizePath(item.path), name=String(item.name||'').toLowerCase(); if (path.toLowerCase().indexOf(q)<0 && name.indexOf(q)<0) return; matches.push(path); var cursor=path; while(cursor){ include[cursor]=1; cursor=parentPath(cursor); } });
    return { include:include, matches:matches };
  }
  function pickerState(pid, flat){
    var signature=(flat||[]).length + ':' + ((flat&&flat[0]&&flat[0].path)||'') + ':' + ((flat&&flat[flat.length-1]&&flat[flat.length-1].path)||'');
    var state=pickerStateById[pid];
    if (!state || state.signature!==signature) {
      state={ signature:signature, collapsed:Object.create(null), initialized:false, flatRef:null, hierarchy:null, searchIndex:null, searchTimer:0 };
      (flat||[]).forEach(function(item){ if ((Number(item.depth)||0)>=1 && Number(item.childCount||0)>0) state.collapsed[normalizePath(item.path)]=1; });
      state.initialized=true;
      pickerStateById[pid]=state;
    }
    return state;
  }
  function hierarchyForState(flat,state){
    if (!state || state.flatRef!==flat || !state.hierarchy) {
      state.flatRef=flat;
      state.hierarchy=buildFolderHierarchy(flat);
      state.searchIndex=(flat||[]).map(function(item){ return { item:item, path:normalizePath(item&&item.path), haystack:(String(item&&item.path||'')+'\n'+String(item&&item.name||'')).toLowerCase() }; });
    }
    return state.hierarchy;
  }
  function matchingPathSetCached(flat,state,query){
    var q=String(query||'').trim().toLowerCase(), include=Object.create(null), matches=[];
    if (!q) return { include:null, matches:matches };
    hierarchyForState(flat,state);
    (state.searchIndex||[]).forEach(function(entry){
      if (entry.haystack.indexOf(q)<0) return;
      matches.push(entry.path);
      var cursor=entry.path; while(cursor){ include[cursor]=1; cursor=parentPath(cursor); }
    });
    return { include:include, matches:matches };
  }
  function treeRows(flat, state, searchValue){
    var hierarchy=hierarchyForState(flat,state), filter=matchingPathSetCached(flat,state,searchValue), rows=[];
    function visit(node){
      if (filter.include && !filter.include[node.path]) return;
      rows.push(node);
      var collapsed=!filter.include && !!state.collapsed[node.path];
      if (!collapsed) node.children.forEach(visit);
    }
    hierarchy.roots.forEach(visit);
    return { rows:rows, roots:hierarchy.roots, matches:filter.matches, searching:!!filter.include };
  }
  function depthClass(depth){ return 'folder-tree-depth-' + Math.max(0,Math.min(10,Number(depth)||0)); }
  function writeRules(ctx, tid, rules){ var textarea=ctx.$(tid); if (!textarea) return; textarea.value=compactSelectionRules(rules).join('\n'); textarea.dispatchEvent(new Event('input',{bubbles:true})); }
  function syncChecks(ctx, pid, tid, sid){
    var $ = ctx.$, picker = $(pid), textarea = $(tid);
    if (!picker || !textarea) return;
    var vals = compactSelectionRules(linesFrom(ctx, textarea.value)), matcher=createSelectionMatcher(vals);
    picker.querySelectorAll('input[data-path]').forEach(function(b){
      var path=b.getAttribute('data-path'), info=matcher.state(path), row=b.closest('[data-folder-permission-row]'), state=row&&row.querySelector('.folder-explorer-state');
      b.checked=info.checked; b.indeterminate=info.partial; b.disabled=info.inherited;
      if (row) row.dataset.selectionState=info.explicit?'selected':info.inherited?'inherited':info.partial?'partial':'unselected';
      if (state) state.textContent=info.explicit?'선택':info.inherited?'상위에서 포함':info.partial?'하위 일부':'미선택';
      if (info.inherited) b.title='상위 폴더 권한에 의해 자동 포함됩니다.'; else b.removeAttribute('title');
    });
    renderSelection(ctx, tid, sid);
  }
  function renderTreePicker(ctx,pid,tid,sid,searchId){
    var $=ctx.$, picker=$(pid), search=searchId?$(searchId):null, flat=getFolderTree(ctx), state=pickerState(pid,flat), q=search&&search.value||'', view=treeRows(flat,state,q);
    if (!flat.length) { picker.innerHTML='<p class="muted small">선택 가능한 하위 폴더가 없습니다. root 파일만 있는 경우 전체 접근 모드를 사용하세요.</p>'; renderSelection(ctx,tid,sid); return; }
    if (!view.rows.length) { picker.innerHTML='<div class="folder-permission-toolbar"><span class="folder-permission-guide">검색 결과가 없습니다.</span></div>'; renderSelection(ctx,tid,sid); return; }
    var toolbar='<div class="folder-permission-toolbar" role="toolbar" aria-label="폴더 권한 빠른 작업">'
      +'<span class="folder-permission-guide">상위 폴더 하나를 선택하면 하위 폴더가 모두 포함됩니다.</span>'
      +'<span class="folder-permission-toolbar-actions">'
      +'<button type="button" data-folder-tree-action="expand">모두 펼치기</button>'
      +'<button type="button" data-folder-tree-action="collapse">모두 접기</button>'
      +(view.searching?'<button type="button" data-folder-tree-action="select-matches">검색 결과 선택</button>':'<button type="button" data-folder-tree-action="select-roots">최상위 전체 선택</button>')
      +'<button type="button" data-folder-tree-action="clear">선택 해제</button></span></div>';
    var rows=view.rows.map(function(n){
      var hasChildren=Number(n.childCount||0)>0, expanded=view.searching||!state.collapsed[n.path], depth=Math.max(0,Number(n.depth)||pathDepth(n.path));
      return '<div class="folder-explorer-row folder-permission-tree-row '+depthClass(depth)+'" data-folder-permission-row="true" data-folder-path="'+esc(n.path)+'" role="treeitem" aria-level="'+(depth+1)+'"'+(hasChildren?' aria-expanded="'+(expanded?'true':'false')+'"':'')+'>'
        +'<button class="folder-tree-toggle" type="button" data-folder-tree-toggle="'+esc(n.path)+'" '+(hasChildren?'':'disabled aria-hidden="true"')+' aria-label="'+esc(n.name)+' 하위 폴더 '+(expanded?'접기':'펼치기')+'">'+(hasChildren?(expanded?'▾':'▸'):'')+'</button>'
        +'<span class="folder-explorer-check"><input type="checkbox" data-path="'+esc(n.path)+'" aria-label="'+esc(n.name)+' 폴더와 하위 폴더 선택"><span class="folder-explorer-state" aria-hidden="true">미선택</span></span>'
        +'<span class="folder-explorer-name"><span class="folder-explorer-icon" aria-hidden="true">📁</span><strong>'+esc(n.name)+'</strong><small>'+esc(n.path)+'</small></span>'
        +'<span class="folder-line-meta">작품 '+Number(n.novelCount||0)+' · 하위 '+Number(n.childCount||0)+'</span>'
        +'</div>';
    }).join('');
    picker.innerHTML=toolbar+'<div class="folder-permission-tree" role="tree">'+rows+'</div>';
    syncChecks(ctx,pid,tid,sid);
  }
  function attachPicker(ctx, pid, tid, sid, searchId){
    var $ = ctx.$, picker = $(pid), search = searchId ? $(searchId) : null;
    if (!picker) return;
    picker.classList.add('folder-picker-explorer','folder-picker-tree');
    var workflowForm = picker.closest('form[data-v596-workflow="true"]');
    var hiddenWorkflow = !!(workflowForm && workflowForm.hidden);
    var hiddenUserPanel = !!picker.closest('[data-user-panel][hidden]');
    var step = picker.closest('details[data-user-form-step]');
    renderSelection(ctx, tid, sid);
    if (hiddenWorkflow || hiddenUserPanel || (step && !step.open)) {
      picker.dataset.lazyPickerPending = 'true';
      if (step && step.dataset.lazyPickerBound !== 'true') {
        step.dataset.lazyPickerBound = 'true';
        step.addEventListener('toggle', function(){ if (step.open) attachPicker(ctx, pid, tid, sid, searchId); });
      }
      return;
    }
    delete picker.dataset.lazyPickerPending;
    renderTreePicker(ctx,pid,tid,sid,searchId);
    picker.onclick=function(e){
      var toggle=e.target&&e.target.closest&&e.target.closest('[data-folder-tree-toggle]');
      if (toggle) { var path=toggle.getAttribute('data-folder-tree-toggle'), state=pickerState(pid,getFolderTree(ctx)); if (state.collapsed[path]) delete state.collapsed[path]; else state.collapsed[path]=1; renderTreePicker(ctx,pid,tid,sid,searchId); return; }
      var action=e.target&&e.target.closest&&e.target.closest('[data-folder-tree-action]');
      if (!action) return;
      var kind=action.getAttribute('data-folder-tree-action'), flat=getFolderTree(ctx), state=pickerState(pid,flat), current=linesFrom(ctx,$(tid)&&$(tid).value), hierarchy=hierarchyForState(flat,state);
      if (kind==='expand') state.collapsed=Object.create(null);
      else if (kind==='collapse') { state.collapsed=Object.create(null); flat.forEach(function(n){ if(Number(n.childCount||0)>0) state.collapsed[normalizePath(n.path)]=1; }); }
      else if (kind==='clear') writeRules(ctx,tid,[]);
      else if (kind==='select-roots') writeRules(ctx,tid,current.concat(hierarchy.roots.map(function(n){return n.path;})));
      else if (kind==='select-matches') writeRules(ctx,tid,current.concat(matchingPathSetCached(flat,state,search&&search.value).matches));
      if (kind==='expand'||kind==='collapse') renderTreePicker(ctx,pid,tid,sid,searchId); else syncChecks(ctx,pid,tid,sid);
    };
    picker.onchange = function(e){
      if (!e.target || !e.target.matches('input[data-path]')) return;
      var textarea=$(tid); if(!textarea)return;
      var rules=selectPathRule(linesFrom(ctx,textarea.value),e.target.getAttribute('data-path'),e.target.checked);
      textarea.value=rules.join('\n');
      renderSelection(ctx,tid,sid);
      syncChecks(ctx,pid,tid,sid);
    };
    var textarea = $(tid);
    if (textarea) textarea.oninput = function(){ syncChecks(ctx, pid, tid, sid); };
    if (search) search.oninput = function(){
      var state=pickerState(pid,getFolderTree(ctx));
      if (state.searchTimer) window.clearTimeout(state.searchTimer);
      state.searchTimer=window.setTimeout(function(){ state.searchTimer=0; renderTreePicker(ctx,pid,tid,sid,searchId); },SEARCH_DEBOUNCE_MS);
    };
  }
  function renderPickers(ctx){ enhanceAccessModeControls(ctx); attachPicker(ctx, 'create-folder-picker', 'create-folders', 'create-selection', 'create-folder-search'); attachPicker(ctx, 'create-move-folder-picker', 'create-move-folders', 'create-move-selection', 'create-move-folder-search'); attachPicker(ctx, 'create-delete-folder-picker', 'create-delete-folders', 'create-delete-selection', 'create-delete-folder-search'); attachPicker(ctx, 'edit-folder-picker', 'edit-folders', 'edit-selection', 'edit-folder-search'); attachPicker(ctx, 'edit-move-folder-picker', 'edit-move-folders', 'edit-move-selection', 'edit-move-folder-search'); attachPicker(ctx, 'edit-delete-folder-picker', 'edit-delete-folders', 'edit-delete-selection', 'edit-delete-folder-search'); attachPicker(ctx, 'signup-code-move-folder-picker', 'signup-code-move-folders', 'signup-code-move-selection', 'signup-code-move-folder-search'); attachPicker(ctx, 'signup-code-delete-folder-picker', 'signup-code-delete-folders', 'signup-code-delete-selection', 'signup-code-delete-folder-search'); }
  function fmtNovel(n){ return '- ' + (n.title || n.id) + ' [' + (n.categoryPath || 'root') + ']' + (n.isMultiFile ? ' · ' + n.episodeCount + ' episodes' : ''); }
  function accessPayload(ctx){ var $ = ctx.$; return { mode:$('edit-access-mode').value, folders:compactSelectionRules(linesFrom(ctx, $('edit-folders').value)) }; }
  function mutationAccessPayload(ctx, prefix){ var $ = ctx.$; prefix = prefix || 'edit'; return { moveFolders:compactSelectionRules(linesFrom(ctx, $(prefix + '-move-folders') && $(prefix + '-move-folders').value)), deleteFolders:compactSelectionRules(linesFrom(ctx, $(prefix + '-delete-folders') && $(prefix + '-delete-folders').value)) }; }
  function previewUser(ctx, id){ if (!id) { ctx.log('미리보기할 사용자를 선택하세요.'); return Promise.resolve(); } return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/library-preview').then(function(d){ var sample = (d.sample || []).map(function(n){ return '- ' + n.title + ' [' + (n.categoryPath || 'root') + ']' + (n.isMultiFile ? ' · ' + n.episodeCount + ' episodes' : ''); }).join('\n'); ctx.log('사용자 ' + ((d.user && d.user.username) || id) + ' 목록 미리보기\n접근 가능: ' + d.accessibleNovelCount + ' / ' + d.totalNovelCount + '\naccessVersion: ' + ((d.user && d.user.accessVersion) || 1) + '\n\n' + (sample || '접근 가능한 작품이 없습니다.')); return d; }); }
  function compareSelectedAccess(ctx){ var selected = ctx.getSelectedUser ? ctx.getSelectedUser() : null; if (!selected) { ctx.log('사용자를 먼저 선택하세요.'); return Promise.resolve(); } var $ = ctx.$; var id = $('edit-user-id').value; return ctx.jf('/api/admin/users/' + encodeURIComponent(id) + '/library-preview/compare', { method:'POST', body:JSON.stringify({ libraryAccess:accessPayload(ctx) }) }).then(function(d){ var added = (d.diff && d.diff.addedSample || []).map(fmtNovel).join('\n'); var revoked = (d.diff && d.diff.revokedSample || []).map(fmtNovel).join('\n'); var warnings = (d.warnings || []).join('\n'); ctx.log('권한 변경 영향 미리보기\npass: ' + (d.pass || '') + '\n전체 작품: ' + d.totalNovelCount + '\n현재 접근 가능: ' + d.current.accessibleNovelCount + '\n변경 후 접근 가능: ' + d.proposed.accessibleNovelCount + '\n추가: ' + d.diff.addedCount + ' · 회수: ' + d.diff.revokedCount + ' · 유지: ' + d.diff.retainedCount + '\n\n[추가될 작품]\n' + (added || '없음') + '\n\n[회수될 작품]\n' + (revoked || '없음') + (warnings ? '\n\n[주의]\n' + warnings : '')); return d; }); }
  function bindPermissionActions(ctx){ var $ = ctx.$; enhanceAccessModeControls(ctx); if ($('preview-user-btn')) $('preview-user-btn').onclick = function(){ previewUser(ctx, $('edit-user-id').value).catch(ctx.log); }; if ($('compare-access-btn')) $('compare-access-btn').onclick = function(){ compareSelectedAccess(ctx).catch(ctx.log); }; }
  global.AdminPermissions = { PASS:PASS, PERFORMANCE_PASS:PERFORMANCE_PASS, SEARCH_DEBOUNCE_MS:SEARCH_DEBOUNCE_MS, accessLabel:accessLabel, mutationAccessLabel:mutationAccessLabel, renderSelection:renderSelection, visibleFolders:visibleFolders, buildFolderHierarchy:buildFolderHierarchy, createSelectionMatcher:createSelectionMatcher, compactSelectionRules:compactSelectionRules, selectPathRule:selectPathRule, selectionState:selectionState, matchingPathSet:matchingPathSet, syncChecks:syncChecks, attachPicker:attachPicker, renderPickers:renderPickers, accessPayload:accessPayload, mutationAccessPayload:mutationAccessPayload, previewUser:previewUser, compareSelectedAccess:compareSelectedAccess, bindPermissionActions:bindPermissionActions, enhanceAccessModeControls:enhanceAccessModeControls, syncAccessModeControl:syncAccessModeControl };
})(window);
