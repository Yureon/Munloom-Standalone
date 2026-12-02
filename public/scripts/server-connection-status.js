(function () {
  'use strict';
  if (window.__TXT_READER_CONNECTION_MONITOR__) return;
  window.__TXT_READER_CONNECTION_MONITOR__ = true;
  var timer, hideTimer, controller, inFlight = false, stopped = false;
  var instanceId = '', failures = 0, successes = 0, unavailable = false, restarting = false;
  var restartSeen = false, noticeDismissed = false, lastRecoveredAt = -Infinity;
  var suspendedRequest = false, resumePending = false, lastCheckAt = 0;
  var panel, message, retry, lastHealthyAt = -Infinity;
  var HEALTHY_PROBE_MS = 120000, VISIBLE_PROBE_GRACE_MS = 15000;

  function show(text, recovered) {
    if (noticeDismissed) return;
    if (panel && !panel.hidden && message.textContent === text && panel.dataset.state === (recovered ? 'recovered' : 'unavailable')) return;
    clearTimeout(hideTimer);
    if (!panel) {
      panel = document.createElement('aside'); panel.id = 'server-connection-status';
      panel.setAttribute('aria-label', '서버 연결 상태');
      message = document.createElement('p'); message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
      retry = document.createElement('button'); retry.type = 'button'; retry.textContent = '다시 확인'; retry.onclick = function () { void check(); };
      var close = document.createElement('button'); close.type = 'button'; close.textContent = '닫기';
      close.onclick = function () { noticeDismissed = true; panel.hidden = true; };
      var actions = document.createElement('div'); actions.className = 'server-connection-actions'; actions.append(retry, close);
      panel.append(message, actions); document.body.append(panel);
    }
    if (message.textContent !== text) message.textContent = text;
    panel.hidden = false; retry.hidden = !!recovered;
    panel.dataset.state = recovered ? 'recovered' : 'unavailable';
    if (recovered) hideTimer = setTimeout(function () { panel.hidden = true; }, 5000);
  }
  function schedule(delay) {
    clearTimeout(timer);
    if (!stopped && !document.hidden && navigator.onLine !== false) timer = setTimeout(check, delay);
  }
  async function check() {
    if (stopped || document.hidden || navigator.onLine === false) return;
    if (inFlight) {
      // Several foreground/error events can refer to the same healthy probe.
      // Only an interrupted probe needs an immediate follow-up on resume.
      if (suspendedRequest || controller?.signal.aborted) resumePending = true;
      return;
    }
    clearTimeout(timer); inFlight = true; if (retry) retry.disabled = true;
    lastCheckAt = Date.now(); suspendedRequest = false;
    controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 5000);
    try {
      var response = await fetch('/healthz?connection=' + Date.now(), { credentials:'same-origin', cache:'no-store', signal:controller.signal });
      if (!response.ok) throw new Error('health unavailable');
      var status = await response.json();
      if (stopped || document.hidden || suspendedRequest || navigator.onLine === false) return;
      if (controller.signal.aborted) throw controller.signal.reason;
      if (status.ok !== true || status.status !== 'ok') throw new Error('invalid health');
      var changed = !!(instanceId && status.instanceId && instanceId !== status.instanceId);
      if (changed) { restartSeen = true; if (!unavailable) noticeDismissed = false; }
      if (status.instanceId) instanceId = status.instanceId;
      failures = 0;
      if (status.restarting === true) {
        if (!unavailable) noticeDismissed = false;
        successes = 0;
        restarting = unavailable = true;
        show('서버가 재시작 중입니다. 불러온 본문은 계속 읽을 수 있으며 연결을 자동으로 확인합니다.');
      } else {
        window.dispatchEvent(new CustomEvent('txt-reader:server-probe-healthy'));
        if (unavailable || restartSeen) {
          successes += 1;
          // One fast health response amid a busy collection is not recovery.
          if (successes >= 2) {
            var wasRestart = restartSeen || restarting;
            unavailable = restarting = restartSeen = false; successes = 0;
            lastHealthyAt = Date.now();
            if (wasRestart || Date.now() - lastRecoveredAt >= 60000) {
              show(wasRestart ? '서버가 재시작되어 연결이 복구됐습니다. 이어서 읽을 수 있습니다.' : '서버 연결이 복구됐습니다. 실패한 요청은 다시 시도해 주세요.', true);
              lastRecoveredAt = Date.now();
            } else if (panel) {
              // Suppressing a repeated recovery toast must still remove the
              // outage warning; never leave a stale disconnected banner.
              clearTimeout(hideTimer); panel.hidden = true;
            }
            window.dispatchEvent(new CustomEvent('txt-reader:server-reconnected', { detail:{ restarted:wasRestart } }));
          }
        } else {
          lastHealthyAt = Date.now();
          successes = 0;
        }
      }
    } catch (_) {
      if (stopped || document.hidden || suspendedRequest || navigator.onLine === false) return;
      lastHealthyAt = -Infinity;
      failures += 1; successes = 0;
      // A single slow/failed health probe is only suspicion. Confirm it before
      // notifying or triggering the reconnect/sync cycle.
      if (failures >= 2 || restarting) {
        if (!unavailable) noticeDismissed = false;
        unavailable = true;
        show(navigator.onLine === false ? '네트워크가 오프라인입니다. 불러온 본문은 계속 읽을 수 있습니다.'
        : restarting ? '서버가 재시작 중입니다. 연결을 자동으로 확인하고 있습니다.'
        : '서버에 연결할 수 없습니다. 재시작 중이거나 연결이 일시적으로 끊겼을 수 있습니다. 자동으로 다시 확인합니다.');
      }
    } finally {
      clearTimeout(timeout); inFlight = false; controller = null;
      if (retry) retry.disabled = false;
      var delay = resumePending ? 0 : successes > 0 ? 2000 : failures === 1 ? 3000 : unavailable ? Math.min(20000, 3000 * Math.pow(2, Math.min(failures, 3))) : HEALTHY_PROBE_MS;
      resumePending = false;
      schedule(delay);
    }
  }
  function refreshOnVisible() {
    var elapsed = Date.now() - lastHealthyAt;
    if (!inFlight && !unavailable && !restartSeen && !failures && !successes && elapsed < VISIBLE_PROBE_GRACE_MS) {
      schedule(HEALTHY_PROBE_MS - elapsed);
      return;
    }
    void check();
  }
  window.addEventListener('txt-reader:connection-suspect', function (event) {
    var minElapsed = event.detail?.readerWait ? 1000 : 10000;
    if (unavailable || failures || successes || inFlight) return;
    var remaining = minElapsed - (Date.now() - lastCheckAt);
    if (remaining <= 0) void check();
    else if (event.detail?.readerWait) schedule(remaining);
  });
  window.addEventListener('online', function () { void check(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { failures = successes = 0; clearTimeout(timer); suspendedRequest = true; if (controller) controller.abort(); }
    else refreshOnVisible();
  });
  window.addEventListener('offline', function () { lastHealthyAt = -Infinity; failures = successes = 0; clearTimeout(timer); suspendedRequest = true; if (controller) controller.abort(); });
  window.addEventListener('pagehide', function () { failures = successes = 0; stopped = true; suspendedRequest = true; clearTimeout(timer); clearTimeout(hideTimer); if (panel?.dataset.state === 'recovered') panel.hidden = true; if (controller) controller.abort(); });
  window.addEventListener('pageshow', function (event) { var wasStopped = stopped; stopped = false; if (wasStopped || event.persisted) refreshOnVisible(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check, { once:true });
  else void check();
})();
