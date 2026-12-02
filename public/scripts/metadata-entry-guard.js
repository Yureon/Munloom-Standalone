(function () {
  'use strict';
  var timer = setTimeout(function () { show(true); }, 45000);
  function show(pending) {
    clearTimeout(timer);
    var previous = document.getElementById('metadata-entry-recovery');
    if (previous) {
      if (pending || previous.dataset.pending !== 'true') return;
      previous.remove();
    }
    var panel = document.createElement('section'); panel.id = 'metadata-entry-recovery'; panel.className = 'metadata-page-empty';
    panel.setAttribute('role', pending ? 'status' : 'alert');
    if (pending) panel.dataset.pending = 'true';
    var text = document.createElement('p');
    var translate = window.__TXT_READER_TRANSLATE_ENTRY__ || (source => source);
    text.textContent = translate(pending ? '연결이 느립니다. 메타데이터 화면을 계속 불러오는 중입니다.' : '메타데이터 화면을 불러오지 못했습니다. 서버 연결을 확인한 뒤 다시 시도해 주세요.');
    var retry = document.createElement('button'); retry.type = 'button'; retry.className = 'metadata-page-button'; retry.textContent = translate('다시 시도'); retry.onclick = function () { location.reload(); };
    var back = document.createElement('a'); back.href = '/library.html'; back.className = 'metadata-page-button'; back.textContent = translate('서재로 돌아가기');
    panel.append(text, retry, back); document.querySelector('.metadata-page-main').prepend(panel);
  }
  window.__TXT_READER_METADATA_ENTRY_READY__ = function () { clearTimeout(timer); document.getElementById('metadata-entry-recovery')?.remove(); };
  window.__TXT_READER_METADATA_ENTRY_FAILED__ = function () { show(false); };
  window.addEventListener('error', function (event) {
    var script = event.target;
    if (script?.tagName === 'SCRIPT' && /\/rebuild\/bundles\/metadata-page\.mjs(?:\?|$)/.test(script.src || '')) show(false);
  }, true);
  window.addEventListener('pagehide', function () { clearTimeout(timer); });
})();
