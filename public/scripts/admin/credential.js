(function(global){
  'use strict';
  var PASS = 'v741-admin-one-time-credential-component-pass';
  function byId(id){ return typeof id === 'string' ? document.getElementById(id) : id; }
  function show(options){
    options = options || {};
    var output = byId(options.output), copy = byId(options.copyButton), value = String(options.value || '');
    if (!output) return false;
    var label = String(options.label || '일회성 값');
    var detail = String(options.detail || '서버는 원문을 다시 표시하지 않습니다. 지금 복사해 안전하게 전달하세요.');
    output.textContent = label + ': ' + value + '\n' + detail + (options.pass ? '\npass: ' + options.pass : '');
    output.dataset.secretValue = value;
    output.dataset.credentialState = value ? 'revealed' : 'empty';
    output.dataset.credentialPass = PASS;
    if (copy) { copy.hidden = !value; copy.dataset.credentialPass = PASS; }
    return !!value;
  }
  function clear(options){
    options = options || {};
    var output = byId(options.output), copy = byId(options.copyButton);
    if (output) {
      output.textContent = String(options.message || '일회성 값은 발급 응답에서 한 번만 표시됩니다.');
      delete output.dataset.secretValue;
      output.dataset.credentialState = 'empty';
      output.dataset.credentialPass = PASS;
    }
    if (copy) { copy.hidden = true; copy.dataset.credentialPass = PASS; }
  }
  function getValue(output){ var node = byId(output); return node && String(node.dataset.secretValue || ''); }
  function copy(options){
    options = options || {};
    var value = options.value != null ? String(options.value) : getValue(options.output);
    if (!value) return Promise.resolve(false);
    var dialogs = global.AdminDialogs || {};
    var fallback = function(){ return dialogs.copy ? dialogs.copy({ title:options.title || '일회성 값 복사', message:options.message || '자동 복사가 차단된 경우 아래 값을 직접 복사하세요.', text:value, returnFocus:options.returnFocus || document.activeElement }) : Promise.resolve(false); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(value).then(function(){ return true; }).catch(fallback);
    return fallback();
  }
  global.AdminOneTimeCredential = { PASS:PASS, show:show, clear:clear, getValue:getValue, copy:copy };
})(window);
