(function(global){
  'use strict';
  var PASS = 'v740-admin-site-language-dirty-guard-pass';
  var cleanSnapshot = '';
  var savedReference;
  var savePending = false;
  var editFields = ['name', 'description', 'enabled'];
  var hydrating = false;
  var editRequestVersion = 0;
  var listRequestVersion = 0;
  function dialogs(){ return global.AdminDialogs || {}; }
  function normalizeId(value){ return String(value || '').trim().toLowerCase().replace(/^site:/, '').replace(/^custom:/, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32); }
  function parseMap(raw){ var text = String(raw || '').trim(); if (!text) return {}; if (text[0] === '{') return JSON.parse(text); var out = Object.create(null); text.split(/\r?\n/).forEach(function(line){ var trimmed = line.trim(); if (!trimmed || trimmed[0] === '#') return; var sep = trimmed.indexOf('=>') >= 0 ? '=>' : trimmed.indexOf('\t') >= 0 ? '\t' : '='; var idx = trimmed.indexOf(sep); if (idx <= 0) return; var key = trimmed.slice(0, idx).trim().replace(/\s+/g, ' '); var value = trimmed.slice(idx + sep.length).trim(); if (key && value) out[key] = value; }); return out; }
  function serializeMap(map){ var ordered=Object.create(null); Object.keys(map || {}).sort().forEach(function(key){ordered[key]=map[key];}); return JSON.stringify(ordered,null,2); }
  function setStatus(ctx, msg){ var el = ctx.$('language-pack-status'); if (el) el.textContent = msg || ''; }
  function snapshot(ctx){ var $=ctx.$; return JSON.stringify({ id:$('language-pack-id')?.value || '', name:$('language-pack-name')?.value || '', description:$('language-pack-description')?.value || '', enabled:$('language-pack-enabled')?.checked !== false, map:$('language-pack-map')?.value || '' }); }
  function markClean(ctx){ cleanSnapshot = snapshot(ctx); updateDirty(ctx); }
  function isDirty(ctx){ return !hydrating && !!cleanSnapshot && snapshot(ctx) !== cleanSnapshot; }
  function updateDirty(ctx){ var form=ctx.$('language-pack-form'); if(form) form.dataset.dirty=isDirty(ctx)?'true':'false'; }
  function confirmDiscard(ctx, message, returnFocus){ if(!isDirty(ctx)) return Promise.resolve(true); if(!dialogs().confirm) return Promise.resolve(false); return dialogs().confirm({ title:'언어팩 미저장 변경', message:message || '저장하지 않은 언어팩 편집 내용이 있습니다. 변경을 버리고 계속할까요?', confirmLabel:'변경 버리기', danger:true, returnFocus:returnFocus || document.activeElement }); }
  function formPayload(values){
    var clean = cleanSnapshot && JSON.parse(cleanSnapshot);
    var id = normalizeId(values.id);
    var payload = { id:id };
    if (!savedReference || !clean || normalizeId(clean.id) !== id || !id) {
      payload.name = values.name.trim();
      payload.description = values.description.trim();
      payload.enabled = values.enabled;
      payload.map = parseMap(values.map);
      return payload;
    }
    var expected = {};
    if (savedReference.editIdentity) expected.editIdentity = savedReference.editIdentity;
    editFields.forEach(function(field){
      if (values[field] === clean[field]) return;
      payload[field] = field === 'enabled' ? values[field] : values[field].trim();
      expected[field] = savedReference[field];
    });
    if (values.map !== clean.map) {
      var before = parseMap(clean.map);
      var after = parseMap(values.map);
      var patch = Object.create(null);
      Object.keys(before).forEach(function(key){ if (!Object.hasOwn(after, key)) patch[key] = null; });
      Object.keys(after).forEach(function(key){ if (!Object.hasOwn(before,key) || before[key] !== after[key]) patch[key] = after[key]; });
      if (Object.keys(patch).length) {
        payload.mapPatch = patch;
        expected.map = Object.fromEntries(Object.keys(patch).map(function(key){
          return [key, Object.hasOwn(savedReference.map,key) ? savedReference.map[key] : null];
        }));
      }
    }
    payload.expected = expected;
    return payload;
  }

  function setSavedReference(language, editIdentity){
    savedReference = { name:language.name, description:language.description, enabled:language.enabled,
      map:Object.assign(Object.create(null), language.map), editIdentity:editIdentity || language.editIdentity };
  }

  function acknowledgeSave(ctx, payload, result, submitted){
    var baseline = JSON.parse(submitted);
    var current = JSON.parse(snapshot(ctx));
    if (!payload.expected) setSavedReference(result.language, result.editIdentity);
    else {
      if (result.editIdentity) savedReference.editIdentity = result.editIdentity;
      editFields.forEach(function(field){
        if (Object.hasOwn(payload, field)) savedReference[field] = result.language[field];
      });
      Object.entries(result.appliedMap || {}).forEach(function(entry){
        var key = entry[0], value = entry[1];
        if (value === null) delete savedReference.map[key];
        else savedReference.map[key] = value;
      });
    }
    editFields.forEach(function(field){
      if (current[field] !== baseline[field]) return;
      var fieldElement = ctx.$('language-pack-' + field);
      var persisted = result.language[field];
      if (field === 'enabled') fieldElement.checked = persisted;
      else fieldElement.value = persisted;
      baseline[field] = persisted;
      savedReference[field] = persisted;
    });
    cleanSnapshot = JSON.stringify(baseline);
    updateDirty(ctx);
    setStatus(ctx, isDirty(ctx) ? '미저장 변경 있음' : '저장됨: ' + (result.language.name || payload.id));
  }
  function renderList(ctx, languages){ var box = ctx.$('language-pack-list'); if (!box) return; var esc = ctx.esc; languages = languages || []; if (!languages.length) { box.innerHTML = '<p class="muted small">공통 언어팩이 없습니다.</p>'; return; } box.innerHTML = languages.map(function(lang){ var count = Number.isInteger(lang.entryCount) ? lang.entryCount : lang.map ? Object.keys(lang.map).length : 0; var source = lang.bundled ? '기본 제공' : '관리자'; var deleteAttrs = lang.bundled ? ' disabled title="기본 제공 언어팩은 삭제할 수 없습니다."' : ''; return '<article class="user-row language-pack-row"><div><div class="user-title">' + esc(lang.name || lang.id) + '</div><div class="user-meta"><span class="pill">site:' + esc(lang.id) + '</span><span class="pill">' + source + '</span><span class="pill ' + (lang.enabled === false ? 'off' : 'ok') + '">' + (lang.enabled === false ? '비활성' : '활성') + '</span><span class="pill">문구 ' + count + '개</span><span class="pill">' + esc((lang.updatedAt || '').slice(0, 10) || '-') + '</span></div><p class="muted small">' + esc(lang.description || '') + '</p></div><div class="actions"><button type="button" data-lang-edit="' + esc(lang.id) + '">편집</button><button class="danger" type="button" data-lang-delete="' + esc(lang.id) + '" data-delete-revision="' + esc(lang.deleteRevision || '') + '"' + deleteAttrs + '>삭제</button></div></article>'; }).join(''); }
  function loadSiteLanguages(ctx){
    if (!ctx.$('language-pack-list')) return Promise.resolve({ languages:[] });
    var version = ++listRequestVersion;
    return ctx.jf('/api/admin/site-languages?selected=&edit=1').then(function(data){
      if (version === listRequestVersion) renderList(ctx, data.languages || []);
      return data;
    });
  }
  function resetForm(ctx){ editRequestVersion++; savedReference=undefined; hydrating=true; ['language-pack-id','language-pack-name','language-pack-description','language-pack-map'].forEach(function(id){ var el = ctx.$(id); if (el) el.value = ''; }); var enabled = ctx.$('language-pack-enabled'); if (enabled) enabled.checked = true; hydrating=false; setStatus(ctx, '입력 대기'); markClean(ctx); }
  function saveSiteLanguage(ctx){
    if (savePending) return Promise.resolve(null);
    var submitted = snapshot(ctx);
    var values = JSON.parse(submitted);
    var payload;
    try { payload = formPayload(values); }
    catch (err) { setStatus(ctx, '문구 형식 오류: ' + (err && err.message || err)); return Promise.resolve(null); }
    if (!payload.id) { setStatus(ctx, '언어 코드가 필요합니다. 예: ja, zh-cn'); return Promise.resolve(null); }
    if (!values.name.trim()) { setStatus(ctx, '언어 이름이 필요합니다.'); return Promise.resolve(null); }
    if (payload.map && !Object.keys(payload.map).length) { setStatus(ctx, '표시 문구를 1개 이상 입력하세요.'); return Promise.resolve(null); }
    var version = editRequestVersion;
    savePending = true;
    return ctx.jf('/api/admin/site-languages', { method:'POST', body:JSON.stringify(payload) }).then(function(d){
      if (version === editRequestVersion) acknowledgeSave(ctx, payload, d, submitted);
      if (ctx.notify) ctx.notify('언어팩을 저장했습니다.', 'success');
      loadSiteLanguages(ctx).catch(ctx.log);
      return d;
    }, function(error){
      if (version === editRequestVersion) setStatus(ctx, '저장 실패: ' + error.message);
      throw error;
    }).finally(function(){ savePending = false; });
  }
  function fillTemplate(ctx){ var map = ctx.$('language-pack-map'); if (!map) return; map.value = ['설정=Settings','검색=Search','소설 목록=Novel list','전체검색=Full search','북마크=Bookmarks','닫기=Close','저장=Save','삭제=Delete'].join('\n'); if (!ctx.$('language-pack-name').value) ctx.$('language-pack-name').value = 'Custom shared language'; setStatus(ctx, '기본 템플릿을 채웠습니다. 오른쪽 표시 문구를 원하는 언어로 바꿔 저장하세요.'); updateDirty(ctx); }
  function fillLanguage(ctx, lang){ setSavedReference(lang); hydrating=true; ctx.$('language-pack-id').value = lang.id || ''; ctx.$('language-pack-name').value = lang.name || ''; ctx.$('language-pack-description').value = lang.description || ''; ctx.$('language-pack-enabled').checked = lang.enabled !== false; ctx.$('language-pack-map').value = serializeMap(lang.map || {}); hydrating=false; setStatus(ctx, '편집 중: ' + (lang.name || lang.id)); markClean(ctx); }
  function deleteSiteLanguage(ctx, button){
    if (!dialogs().confirm) return;
    var id = button.getAttribute('data-lang-delete');
    var revision = button.getAttribute('data-delete-revision');
    if (!revision) {
      setStatus(ctx, '다른 창에서 설정이 변경되었습니다. 다시 불러온 뒤 저장하세요.');
      loadSiteLanguages(ctx).catch(ctx.log);
      return;
    }
    var shown = snapshot(ctx);
    var editVersion = editRequestVersion;
    var clearEditor = !isDirty(ctx) && normalizeId(JSON.parse(shown).id) === id;
    dialogs().confirm({ title:'공통 언어팩 삭제', message:'공통 언어팩 site:' + id + ' 을 삭제할까요?',
      confirmLabel:'언어팩 삭제', danger:true, returnFocus:button }).then(function(ok){
      if (!ok) return;
      var url = '/api/admin/site-languages/' + encodeURIComponent(id) + '?expectedRevision=' + encodeURIComponent(revision);
      return ctx.jf(url, { method:'DELETE' }).then(function(){
        if (clearEditor && editVersion === editRequestVersion && snapshot(ctx) === shown) resetForm(ctx);
        setStatus(ctx, '삭제됨: ' + id);
        if (ctx.notify) ctx.notify('언어팩을 삭제했습니다.','success');
        return loadSiteLanguages(ctx);
      }, function(error){
        setStatus(ctx, '삭제 실패: ' + error.message);
        return loadSiteLanguages(ctx);
      });
    }).catch(ctx.log);
  }
  function bindSiteLanguageActions(ctx){
    var form=ctx.$('language-pack-form'); if (form) { form.onsubmit = function(e){ e.preventDefault(); saveSiteLanguage(ctx).catch(ctx.log); }; form.addEventListener('input',function(){ updateDirty(ctx); }); form.addEventListener('change',function(){ updateDirty(ctx); }); }
    if (ctx.$('language-pack-refresh-btn')) ctx.$('language-pack-refresh-btn').onclick = function(){ var btn=this; confirmDiscard(ctx,'저장하지 않은 언어팩 변경이 있습니다. 변경을 버리고 목록을 새로고침할까요?',btn).then(function(ok){ if(ok){ resetForm(ctx); return loadSiteLanguages(ctx); } }).catch(ctx.log); };
    if (ctx.$('language-pack-reset-btn')) ctx.$('language-pack-reset-btn').onclick = function(){ var btn=this; confirmDiscard(ctx,'현재 언어팩 입력을 지울까요?',btn).then(function(ok){ if(ok) resetForm(ctx); }); };
    if (ctx.$('language-pack-template-btn')) ctx.$('language-pack-template-btn').onclick = function(){ fillTemplate(ctx); };
    if (ctx.$('language-pack-list')) ctx.$('language-pack-list').onclick = function(e){
      var edit = e.target.closest('button[data-lang-edit]'), del = e.target.closest('button[data-lang-delete]');
      if (edit) { var id = edit.getAttribute('data-lang-edit'), trigger=edit; confirmDiscard(ctx,'저장하지 않은 언어팩 변경이 있습니다. 변경을 버리고 다른 언어팩을 편집할까요?',trigger).then(function(ok){ if(!ok) return; var requestVersion=++editRequestVersion, startedSnapshot=snapshot(ctx); ctx.jf('/api/admin/site-languages?selected='+encodeURIComponent(id)+'&edit=1').then(function(data){ if(requestVersion!==editRequestVersion || snapshot(ctx)!==startedSnapshot)return; var lang = (data.languages || []).find(function(x){ return x.id === id; }); if (lang) fillLanguage(ctx,lang); }).catch(ctx.log); }); }
      if (del) deleteSiteLanguage(ctx, del);
    };
    resetForm(ctx);
    global.AdminSiteLanguageGuard = { isDirty:function(){ return isDirty(ctx); }, confirmLeave:function(message,trigger){ return confirmDiscard(ctx,message,trigger); }, markClean:function(){ markClean(ctx); } };
  }
  global.AdminSiteLanguages = { PASS:PASS, bindSiteLanguageActions:bindSiteLanguageActions, loadSiteLanguages:loadSiteLanguages, parseMap:parseMap, serializeMap:serializeMap };
})(window);
