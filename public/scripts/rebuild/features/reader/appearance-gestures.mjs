import { readerControlPrefs, readerControlType, readerAppearancePrefs, patchReaderAppearance } from './control-prefs.mjs';
import { clamp } from '../../core/utils.mjs';
import { observeDevicePreferenceChanges } from '../sync/device-preference-pending.mjs';
import { saveLocal, getStorageScope } from '../../core/storage.mjs';
import { observeSharedPreferenceChanges, flushSharedPreferenceChanges } from '../sync/preference-change-sync.mjs';

export const READER_APPEARANCE_GESTURES_PASS = 'v918-reader-appearance-gestures-pass';
const VALUES = {
  readerFontSize:{ min:10, max:40, step:1, label:'글자 크기', unit:'px' },
  lineHeight:{ min:1.2, max:3.5, step:0.1, label:'행간', unit:'' },
  brightness:{ min:50, max:130, step:1, label:'본문 밝기', unit:'%' }
};
const INTERACTIVE = 'button,input,select,textarea,a,label,[contenteditable],img,.reader-illustration,[role="slider"],[role="dialog"],.reader-jump-panel';
function geometry(touches) {
  const [a,b] = touches;
  return { distance:Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY), x:(a.clientX+b.clientX)/2, y:(a.clientY+b.clientY)/2 };
}
function consume(event) {
  if (event.cancelable !== false) event.preventDefault?.();
  event.stopImmediatePropagation?.();
}
export function canUseReaderAppearanceGesture(app, event = {}) {
  const reader = app?.els?.reader, body = document.body;
  if (!app?.state?.current || app.isLibraryProfile || !reader || reader.hidden || reader.style?.display === 'none' || reader.clientHeight <= 0 || document.hidden) return false;
  if (readerControlPrefs(app).textSelectionMode || event.target?.isContentEditable || event.target?.closest?.(INTERACTIVE)) return false;
  if (body?.classList?.contains('modal-layer-open') || body?.classList?.contains('settings-page-active')) return false;
  if (document.querySelector?.('.reader-jump-overlay.open,.ui-dialog-overlay.open')) return false;
  if (body?.classList?.contains('mobile-library-overlay') && (body.classList.contains('library-open') || app.els.sidebar?.classList?.contains('open'))) return false;
  return !event.defaultPrevented;
}

// Touch ownership lasts until every owned finger is lifted, even after a pinch loses
// one finger. That last finger must not turn into a tap or an episode pull.
export function createReaderAppearanceGestureController(app, {
  apply, persist, feedback = () => {}, begin = () => {}, tap = () => {}, swipe = () => {},
  setTimer = (fn,ms) => setTimeout(fn,ms), clearTimer = id => clearTimeout(id)
}) {
  let gesture = null, timer = null, pending = null;
  function valid() {
    return gesture && app.state.prefs === gesture.prefs && getStorageScope() === gesture.scope
      && (!gesture.applied || readerAppearancePrefs(app,gesture.type)[gesture.mode] === gesture.lastValue)
      && app.state.current === gesture.current && app.state.readerSessionId === gesture.session
      && app.els.reader.clientHeight === gesture.height && app.els.reader.clientWidth === gesture.width
      && (gesture.kind === 'brightness' ? readerControlPrefs(app).readerBrightnessGesture !== false : readerControlPrefs(app).readerAppearanceGestures !== false)
      && canUseReaderAppearanceGesture(app);
  }
  function claim(event) {
    app.state.readerAppearanceGestureActive = true;
    app.state.readerSuppressNextClickUntil = Date.now()+500;
    consume(event);
  }
  function flush() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!pending || !gesture) return;
    if (!valid()) { cancel(); return; }
    const patch = pending; pending = null;
    const changed = Object.keys(patch).some(key => patch[key] !== readerAppearancePrefs(app,gesture.type)[key]);
    if (!changed) return;
    patchReaderAppearance(app,patch,gesture.type);
    apply(patch, gesture.anchor);
    gesture.applied = true;
    gesture.lastValue = patch[gesture.mode];
    const [key,value] = Object.entries(patch)[0], spec = VALUES[key];
    feedback(`${spec.label} ${key === 'lineHeight' ? value.toFixed(1) : value}${spec.unit}`);
  }
  function queue(key, value) {
    const spec = VALUES[key];
    pending = { [key]:Number((Math.round(clamp(value,spec.min,spec.max)/spec.step)*spec.step).toFixed(1)) };
    if (timer === null) timer = setTimer(flush,80);
  }
  function finish(cancelled = false, allowTap = false) {
    const g = gesture;
    if (!g) return;
    if (!cancelled && !valid()) cancelled = true;
    if (cancelled) {
      if (timer !== null) clearTimer(timer);
      timer = null; pending = null;
      if (g.applied && app.state.prefs === g.prefs && getStorageScope() === g.scope && readerAppearancePrefs(app,g.type)[g.mode] === g.lastValue) {
        const key = g.mode;
        const rollback = { [key]:g.original[key] };
        patchReaderAppearance(app,rollback,g.type);
        apply(rollback, app.state.current === g.current && app.state.readerSessionId === g.session ? g.anchor : null);
      }
    } else {
      flush();
      if (gesture !== g) return;
      if (g.applied && readerAppearancePrefs(app,g.type)[g.mode] !== g.original[g.mode]) persist();
      if (allowTap && g.kind === 'brightness' && !g.moved && g.travelled) swipe?.(g.lastX-g.startX,g.lastY-g.startY,Date.now()-g.startedAt);
      if (allowTap && g.kind === 'brightness' && !g.moved && !g.travelled && Date.now()-g.startedAt < 700) tap(g.startX,g.startY);
    }
    gesture = null;
    app.state.readerAppearanceGestureActive = false;
    app.state.readerAppearanceGestureSuppressUntil = Date.now()+400;
    feedback(null);
  }
  function cancel() { finish(true); }
  function start(event) {
    if (gesture?.kind === 'brightness' && !gesture.moved && event.touches.length === 2 && readerControlPrefs(app).readerAppearanceGestures !== false) cancel();
    if (gesture) {
      claim(event);
      if (event.touches.length !== gesture.ids.length) { gesture.locked = true; pending = null; }
      return true;
    }
    if (event.cancelable === false || !canUseReaderAppearanceGesture(app,event)) return false;
    const touches = Array.from(event.touches || []), p = app.state.prefs, type=readerControlType(app), appearance=readerAppearancePrefs(app,type);
    if (!touches.length || touches.length > 2) return false;
    const rect = app.els.reader.getBoundingClientRect();
    if (!touches.every(t => t.clientX >= rect.left && t.clientX <= rect.right && t.clientY >= rect.top && t.clientY <= rect.bottom && (!t.target || t.target === app.els.reader || app.els.reader.contains?.(t.target)) && !t.target?.closest?.(INTERACTIVE))) return false;
    const two = touches.length === 2;
    const t = touches[0], fromRight = rect.right-t.clientX;
    const edge = !two && fromRight >= 12 && fromRight <= 52 && t.clientY > rect.top+24 && t.clientY < rect.bottom-24;
    const controls = readerControlPrefs(app);
    if ((two && controls.readerAppearanceGestures === false) || (!two && (!edge || controls.readerBrightnessGesture === false))) return false;
    if (two && geometry(touches).distance < 32) return false;
    const anchor = begin();
    gesture = {
      kind:two ? 'two' : 'brightness', mode:two ? '' : 'brightness', ids:touches.map(t => t.identifier),
      current:app.state.current, session:app.state.readerSessionId, height:app.els.reader.clientHeight, width:app.els.reader.clientWidth,
      prefs:p, type, scope:getStorageScope(), lastValue:null,
      original:{ readerFontSize:p.readerFontSize,lineHeight:p.lineHeight,brightness:appearance.brightness },
      anchor, startX:t.clientX,startY:t.clientY, start:two ? geometry(touches) : null, moved:false,travelled:false,startedAt:Date.now(),applied:false,locked:false
    };
    claim(event);
    return true;
  }
  function move(event) {
    if (!gesture) return false;
    if (event.cancelable === false) { cancel(); return true; }
    claim(event);
    if (!valid()) { cancel(); return true; }
    if (gesture.locked) return true;
    const touches = gesture.ids.map(id => Array.from(event.touches || []).find(t => t.identifier === id));
    if (event.touches.length !== gesture.ids.length || touches.some(t => !t)) { gesture.locked = true; pending = null; return true; }
    const g = gesture;
    if (g.kind === 'brightness') {
      g.lastX = touches[0].clientX; g.lastY = touches[0].clientY;
      const dx = g.lastX-g.startX, dy = g.startY-g.lastY;
      if (Math.hypot(dx,dy) >= 10) g.travelled = true;
      if (!g.moved && Math.abs(dy) >= 10 && Math.abs(dy) > Math.abs(dx)*1.3) g.moved = true;
      if (g.moved) queue('brightness',g.original.brightness+dy/Math.max(3,g.height/80));
      return true;
    }
    const next = geometry(touches), delta = next.distance-g.start.distance;
    const dy = next.y-g.start.y, dx = next.x-g.start.x;
    if (!g.mode) {
      if (Math.abs(delta) >= 12 && Math.abs(delta) > Math.abs(dy)*0.8) g.mode = 'readerFontSize';
      else if (Math.abs(dy) >= 16 && Math.abs(dy) > Math.abs(dx)*1.3 && Math.abs(delta) < Math.max(12,Math.abs(dy)*0.5)) g.mode = 'lineHeight';
    }
    if (!g.mode) return true;
    g.moved = true;
    if (g.mode === 'readerFontSize') queue(g.mode,g.original.readerFontSize*Math.max(0.1,next.distance/g.start.distance));
    else queue(g.mode,g.original.lineHeight-dy/120);
    return true;
  }
  function end(event) {
    if (!gesture) return false;
    claim(event);
    if (Array.from(event.touches || []).some(touch => gesture.ids.includes(touch.identifier))) { flush(); if (gesture) gesture.locked = true; return true; }
    if (!valid()) cancel(); else finish(false,true);
    return true;
  }
  function touchCancel(event) { if (!gesture) return false; claim(event); cancel(); return true; }
  return { start,move,end,touchCancel,cancel,commit:() => finish(false),active:() => !!gesture,pass:READER_APPEARANCE_GESTURES_PASS };
}

export function installReaderAppearanceGestures(app, { onBegin, apply, tap, swipe } = {}) {
  const reader = app.els.reader, removers = [];
  let hud = null, hideTimer = 0;
  function feedback(value) {
    clearTimeout(hideTimer); hideTimer = 0;
    if (value === null) {
      if (!hud || hud.hidden) return;
      if (document.hidden) hud.hidden = true;
      else hideTimer = setTimeout(() => { hideTimer = 0; hud.hidden = true; },700);
      return;
    }
    if (!hud) {
      hud = document.createElement('output');
      hud.className = 'reader-gesture-feedback';
      hud.setAttribute('role','status'); hud.setAttribute('aria-live','polite');
      hud.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:40;max-width:calc(100vw - 40px);padding:12px 18px;border-radius:12px;background:var(--surface);color:var(--text);border:1px solid var(--border);box-shadow:0 4px 18px #0003;font:600 15px/1.5 var(--font-ui);pointer-events:none;white-space:nowrap;';
      document.body.appendChild(hud);
    }
    hud.textContent = value; hud.hidden = false;
  }
  const controller = createReaderAppearanceGestureController(app, {
    begin:() => { observeSharedPreferenceChanges(app); return onBegin?.(); }, apply, tap, swipe, feedback,
    persist:() => { saveLocal('prefs',app.state.prefs); observeSharedPreferenceChanges(app); observeDevicePreferenceChanges(app); void flushSharedPreferenceChanges(app); }
  });
  const on = (target,type,fn,options) => { target.addEventListener(type,fn,options); removers.push(() => target.removeEventListener(type,fn,options)); };
  for (const [type,fn] of [['touchstart',controller.start],['touchmove',controller.move],['touchend',controller.end],['touchcancel',controller.touchCancel]]) on(reader,type,fn,{ capture:true,passive:false });
  // Pointer events precede their touch equivalents on some engines. Consume
  // the release too, including the trailing finger after a two-finger gesture.
  for (const type of ['pointermove','pointerup']) on(reader,type,event => {
    if (event.pointerType === 'touch' && (controller.active() || Date.now() < (app.state.readerAppearanceGestureSuppressUntil || 0))) consume(event);
  },{ capture:true,passive:false });
  const pause = () => { clearTimeout(hideTimer); hideTimer = 0; if (hud) hud.hidden = true; controller.cancel(); };
  on(document,'visibilitychange',() => { if (document.hidden) pause(); });
  on(window,'pagehide',pause);
  on(window,'blur',controller.cancel);
  on(window,'resize',controller.cancel);
  reader.dataset.readerAppearanceGesturesPass = READER_APPEARANCE_GESTURES_PASS;
  return { controller,dispose:() => { pause(); removers.splice(0).forEach(fn => fn()); hud?.remove(); app.state.readerAppearanceGestureSuppressUntil = 0; } };
}
