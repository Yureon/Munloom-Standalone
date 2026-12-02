// Dynamic imports cannot be aborted by browsers; bound the UI wait and offer reload on failure.
export function withMetadataDeadline(promise, label, timeoutMs = 15000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`${label} 응답이 지연되고 있습니다. 다시 시도하거나 페이지를 새로고침해 주세요.`), { code:'METADATA_WAIT_TIMEOUT' })), timeoutMs);
  })]).finally(() => clearTimeout(timer));
}

// Every wait settles on selection change, pagehide, visibility resume or deadline.
export function waitForMetadataPoll({ delay = 0, deadline, signal, document:doc = globalThis.document }) {
  return new Promise(resolve => {
    let timer, settled = false;
    const finish = value => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      signal?.removeEventListener('abort', cancel); doc.removeEventListener('visibilitychange', visible);
      resolve(value);
    };
    const cancel = () => finish(false);
    const visible = () => { if (!doc.hidden) arm(); };
    const arm = () => {
      clearTimeout(timer);
      const remaining = deadline - Date.now();
      if (signal?.aborted || remaining <= 0) return finish(false);
      timer = setTimeout(() => {
        if (Date.now() >= deadline) finish(false);
        else if (!doc.hidden) finish(true);
        else arm();
      }, doc.hidden ? remaining : Math.min(delay, remaining));
    };
    signal?.addEventListener('abort', cancel, { once:true }); doc.addEventListener('visibilitychange', visible);
    arm();
  });
}

const activePollers = new WeakMap();

// Summary and lazy history share one timer and one automatic GET per page.
export function createMetadataActivePoll(page, { document:doc = globalThis.document, window:win = globalThis.window, navigator:nav = globalThis.navigator } = {}) {
  if (activePollers.has(page)) return activePollers.get(page);
  let refresh, hasJobs, running = false, paused = false, disposed = false, owned = null, failures = 0;
  const foreground = () => !disposed && !paused && !doc.hidden && nav?.onLine !== false;
  const clear = () => { win.clearTimeout(page.pollTimer); page.pollTimer = 0; };
  function arm() {
    clear();
    if (foreground() && !running && hasJobs?.()) {
      const delay = Math.min(30000, 3000 * 2 ** Math.min(failures, 4));
      page.pollTimer = win.setTimeout(() => void run(), delay);
    }
  }
  async function run() {
    page.pollTimer = 0;
    if (!foreground() || running || !hasJobs?.()) return;
    // A manual overview uses the same controller as the automatic summary GET.
    // Let it settle instead of aborting/restarting its work on the next tick.
    if (page.jobsRequestKind === 'history' || (page.jobsController && !page.jobsController.signal?.aborted)) {
      arm();
      return;
    }
    running = true;
    try {
      const previous = page.jobsController;
      const pending = refresh({ silent:failures>0 });
      owned = page.jobsController !== previous ? page.jobsController : null;
      const result = await pending;
      if (foreground() && !owned?.signal.aborted) failures = result===false ? failures+1 : 0;
    } catch {
      if (foreground() && !owned?.signal.aborted) failures++;
    } finally { owned = null; running = false; arm(); }
  }
  function changed(event) {
    if (event?.type === 'online') failures = 0;
    clear();
    if (!foreground() && owned && page.jobsController === owned) owned.abort();
    arm();
  }
  const leave = () => { paused = true; changed(); };
  const resume = () => { paused = false; changed(); };
  const listeners = [[doc,'visibilitychange',changed],[win,'online',changed],[win,'offline',changed],[win,'pagehide',leave],[win,'pageshow',resume]];
  for (const [target,type,handler] of listeners) target.addEventListener?.(type,handler);
  const poller = {
    schedule(nextRefresh, nextHasJobs) { refresh = nextRefresh; hasJobs = nextHasJobs; arm(); },
    dispose() {
      if (disposed) return;
      disposed = true; changed();
      for (const [target,type,handler] of listeners) target.removeEventListener?.(type,handler);
      activePollers.delete(page);
    }
  };
  activePollers.set(page,poller);
  return poller;
}
