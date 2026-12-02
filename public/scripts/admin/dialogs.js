(function(global){
  'use strict';
  var PASS = 'v770-owner-dialog-runtime-module-version-pass';
  var modulePromise = null;
  var scriptNode = document.currentScript;
  var moduleUrl = '/scripts/rebuild/features/ui/dialog-prompts.mjs';
  try {
    var scriptUrl = scriptNode && scriptNode.src ? new URL(scriptNode.src, global.location && global.location.href || undefined) : null;
    var requestedBuild = scriptUrl && scriptUrl.searchParams.get('v');
    if (/^rebuild-v\d+$/.test(String(requestedBuild || ''))) moduleUrl += '?v=' + encodeURIComponent(requestedBuild);
  } catch (_error) {}
  function load(){
    if (!modulePromise) {
      modulePromise = import(moduleUrl).catch(function(error){ modulePromise = null; throw error; });
    }
    return modulePromise;
  }
  function confirm(options){ return load().then(function(mod){ return mod.showConfirmDialog(options || {}); }); }
  function prompt(options){ return load().then(function(mod){ return mod.showPromptDialog(options || {}); }); }
  function copy(options){ return load().then(function(mod){ return mod.showCopyDialog(options || {}); }); }
  function choice(options){ return load().then(function(mod){ return mod.showChoiceDialog(options || {}); }); }
  function copyText(text, options){
    var value = String(text == null ? '' : text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(value).then(function(){ return true; }).catch(function(){ return copy(Object.assign({ title:'텍스트 복사', text:value }, options || {})); });
    }
    return copy(Object.assign({ title:'텍스트 복사', text:value }, options || {}));
  }
  global.AdminDialogs = { PASS:PASS, confirm:confirm, prompt:prompt, choice:choice, copy:copy, copyText:copyText };
})(window);
