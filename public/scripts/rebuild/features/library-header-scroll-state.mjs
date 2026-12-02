export const LIBRARY_HEADER_SCROLL_REVEAL_PASS = 'v912-library-header-scroll-stability-pass';

function finiteTop(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, number) : 0;
}

export function createLibraryHeaderScrollState(options = {}) {
  const revealDelta = Math.max(1, Number(options.revealDelta) || 18);
  const compactDelta = Math.max(1, Number(options.compactDelta) || 32);
  let compactTop = Math.max(24, Number(options.compactTop) || 72);
  const topReveal = Math.max(0, Math.min(compactTop, Number(options.topReveal) || 28));
  const revealHoldMs = Math.max(0, Number(options.revealHoldMs) || 550);
  const getLockedCompact = options.getLockedCompact || (() => null);
  let lastTop = finiteTop(options.initialTop);
  let compact = options.initialCompact === true;
  let revealHoldUntil = 0;
  let direction = 0;
  let directionTop = lastTop;

  const setCompactTop = value => {
    compactTop = Math.max(24, finiteTop(value));
    return compactTop;
  };

  const sync = (topValue = lastTop) => {
    compact = getLockedCompact() ?? compact;
    lastTop = finiteTop(topValue);
    directionTop = lastTop;
    direction = 0;
    return { compact, changed:false, top:lastTop, delta:0, revealHoldUntil, pass:LIBRARY_HEADER_SCROLL_REVEAL_PASS };
  };

  const reset = (top = 0, nextCompact = false) => {
    lastTop = finiteTop(top);
    compact = getLockedCompact() ?? (nextCompact === true && lastTop > topReveal);
    revealHoldUntil = 0;
    direction = 0;
    directionTop = lastTop;
    return { compact, changed:false, top:lastTop, delta:0, pass:LIBRARY_HEADER_SCROLL_REVEAL_PASS };
  };

  const reveal = (topValue = lastTop, nowValue = Date.now()) => {
    if (getLockedCompact() != null) return sync(topValue);
    const top = finiteTop(topValue);
    const now = Number.isFinite(Number(nowValue)) ? Number(nowValue) : Date.now();
    const previous = compact;
    compact = false;
    lastTop = top;
    directionTop = top;
    direction = 0;
    revealHoldUntil = now + revealHoldMs;
    return { compact, changed:compact !== previous, top, delta:0, revealHoldUntil, pass:LIBRARY_HEADER_SCROLL_REVEAL_PASS };
  };

  const update = (topValue, nowValue = Date.now()) => {
    if (getLockedCompact() != null) return sync(topValue);
    const top = finiteTop(topValue);
    const now = Number.isFinite(Number(nowValue)) ? Number(nowValue) : Date.now();
    const delta = top - lastTop;
    const previous = compact;

    if (top <= topReveal) {
      compact = false;
      revealHoldUntil = Math.max(revealHoldUntil, now + revealHoldMs);
      direction = 0;
      directionTop = top;
    } else {
      const nextDirection = Math.sign(delta);
      if (nextDirection && nextDirection !== direction) {
        direction = nextDirection;
        directionTop = lastTop;
      }
      const distance = top - directionTop;
      if (compact && distance <= -revealDelta) {
        compact = false;
        revealHoldUntil = now + revealHoldMs;
        direction = 0;
        directionTop = top;
      } else if (!compact && distance >= compactDelta && top >= compactTop && now >= revealHoldUntil) {
        compact = true;
        direction = 0;
        directionTop = top;
      }
    }

    lastTop = top;
    return {
      compact,
      changed:compact !== previous,
      top,
      delta,
      revealHoldUntil,
      pass:LIBRARY_HEADER_SCROLL_REVEAL_PASS
    };
  };

  return { update, reset, reveal, sync, setCompactTop, get compact(){ return compact; }, get lastTop(){ return lastTop; } };
}

export function syncLibraryHeaderLock(app) {
  const button = document.getElementById?.('library-header-lock');
  if (!button) return;
  const { libraryViewMode, libraryHeaderLockedCompact } = app.state;
  const available = libraryViewMode === 'shelf' || libraryViewMode === 'explorer';
  const locked = libraryHeaderLockedCompact != null;
  if (button.hidden === available) button.hidden = !available;
  const pressed = String(locked);
  if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  if (locked) applyLibraryHeaderCompactState(document.body, { compact:available && libraryHeaderLockedCompact, changed:false });
}

export function applyLibraryHeaderCompactState(body, result) {
  if (!body?.classList || !result) return false;
  if (result.changed === false && body.classList.contains('library-header-compact') === result.compact) return false;
  body.classList.toggle('library-header-compact', result.compact === true);
  body.dataset.libraryHeaderScrollPass = LIBRARY_HEADER_SCROLL_REVEAL_PASS;
  return true;
}
