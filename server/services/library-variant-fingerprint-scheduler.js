'use strict';
// Weak source ownership and explicit cancellation for delayed fingerprint work.
function createVariantFingerprintScheduler(libraryContentFingerprintService, LIBRARY_FINGERPRINT_ENTRY_DELAY_MS){
  let variantFingerprintSchedule=new WeakMap(),closed=false,fingerprintSerial=0;
  const fingerprintTimers=new Map();
  function runScheduledFingerprint(sourceRef, serial) {
    const scheduled = fingerprintTimers.get(serial);
    fingerprintTimers.delete(serial);
    if (closed || !scheduled) return;
    const source = sourceRef.deref();
    if (!source) return;
    const state = variantFingerprintSchedule.get(source);
    if (!state || state.serial !== serial) return;
    state.timer = null; state.lastRunAt = Date.now();
    const enriched = state.enriched; state.enriched = null;
    try { libraryContentFingerprintService.requestLibrary(enriched); } catch {}
  }
  function scheduleVariantFingerprintWork(filtered, enriched) {
    if (closed || !Array.isArray(filtered) || !libraryContentFingerprintService || typeof libraryContentFingerprintService.requestLibrary !== 'function') return;
    const now = Date.now(), current = variantFingerprintSchedule.get(filtered);
    if (current?.timer) { current.enriched = enriched; return; }
    if (now - Math.max(0, Number(current?.lastRunAt) || 0) < Math.max(60000, LIBRARY_FINGERPRINT_ENTRY_DELAY_MS * 4)) return;
    const serial = ++fingerprintSerial, sourceRef = new WeakRef(filtered);
    const state = { timer:null, serial, enriched, scheduledAt:now, lastRunAt:Math.max(0, Number(current?.lastRunAt) || 0) };
    // Timer arguments hold only a weak source reference and an identity token.
    // The enriched rows are owned by the source-keyed WeakMap, not the timer.
    state.timer = setTimeout(runScheduledFingerprint, LIBRARY_FINGERPRINT_ENTRY_DELAY_MS, sourceRef, serial);
    state.timer.unref?.();
    fingerprintTimers.set(serial, { timer:state.timer, sourceRef });
    variantFingerprintSchedule.set(filtered, state);
  }

  function close(){
    closed=true;
    for (const { timer, sourceRef } of fingerprintTimers.values()) {
      clearTimeout(timer);
      const source = sourceRef.deref(), state = source && variantFingerprintSchedule.get(source);
      if (state?.timer === timer) { state.timer = null; state.enriched = null; }
    }
    fingerprintTimers.clear();
    variantFingerprintSchedule = new WeakMap();
  }
  return {schedule:scheduleVariantFingerprintWork,close};
}
module.exports={createVariantFingerprintScheduler};
