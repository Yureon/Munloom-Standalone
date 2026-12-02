// Observe an already started server operation without waking hidden/offline pages.
// Pausing cancels only the status GET; it never cancels the server operation.
export async function pollForegroundStatus({
  readStatus, onStatus = () => {}, intervalMs = 1000, initialDelayMs = intervalMs, maxPolls = 180,
  signal, document:doc = globalThis.document, window:win = globalThis.window,
  navigator:nav = globalThis.navigator
} = {}) {
  let timer = 0, wake = null, request = null, pagePaused = false;
  const active = () => !pagePaused && !doc.hidden && nav?.onLine !== false;
  const notify = () => {
    win.clearTimeout(timer); timer = 0;
    const resolve = wake; wake = null; resolve?.();
  };
  const changed = () => { if (!active()) request?.abort(); notify(); };
  const leave = () => { pagePaused = true; changed(); };
  const resume = () => { pagePaused = false; changed(); };
  const abort = () => { request?.abort(); notify(); };
  const listeners = [[doc,'visibilitychange',changed],[win,'online',changed],
    [win,'offline',changed],[win,'pagehide',leave],[win,'pageshow',resume]];
  for (const [target,type,handler] of listeners) target.addEventListener(type,handler);
  signal?.addEventListener('abort',abort,{once:true});
  let result, first = true;
  try {
    for (let polls = 0; polls < maxPolls;) {
      if (signal?.aborted) throw signal.reason || new DOMException('Status monitoring cancelled','AbortError');
      await new Promise(resolve => {
        wake = resolve;
        if (active()) timer = win.setTimeout(notify, Math.max(0,first ? initialDelayMs : intervalMs));
      });
      if (signal?.aborted) throw signal.reason || new DOMException('Status monitoring cancelled','AbortError');
      if (!active()) continue;
      first = false;
      const controller = new AbortController(); request = controller;
      try {
        const incoming = await readStatus({ signal:controller.signal });
        if (controller.signal.aborted || !active()) continue;
        result = incoming; polls += 1;
        onStatus(result);
        if (!result?.pending) return result;
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally { if (request === controller) request = null; }
    }
    return result;
  } finally {
    notify(); request?.abort();
    for (const [target,type,handler] of listeners) target.removeEventListener(type,handler);
    signal?.removeEventListener('abort',abort);
  }
}
