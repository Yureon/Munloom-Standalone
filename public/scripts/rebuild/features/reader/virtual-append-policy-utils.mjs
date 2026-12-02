export const READER_VIRTUAL_APPEND_POLICY_UTILS_PASS = 'v838-reader-virtual-append-policy-utils-pass';

export function isForwardScrollBufferAppendSourceCore(source = '', scrollBufferPass = '', chunkWindowBufferPass = '') {
  const label = String(source || '');
  return label === scrollBufferPass || label === chunkWindowBufferPass;
}

export function resolveRecentForwardScrollBufferAppendCore(v, now = Date.now(), options = {}) {
  const gate = v?.lastAppendAnchorGate || null;
  const source = String(gate?.source || '');
  const direction = String(gate?.direction || '');
  const explicit = String(gate?.reason || '') === 'explicit preserveAnchor';
  const ageMs = gate?.at ? Math.max(0, now - Number(gate.at)) : Infinity;
  const sourceMatchesForwardBuffer = isForwardScrollBufferAppendSourceCore(source, options.scrollBufferPass, options.chunkWindowBufferPass);
  const recent = sourceMatchesForwardBuffer
    && direction !== 'backward'
    && !explicit
    && ageMs <= Math.max(0, Number(options.correctionGraceMs) || 0);
  return { gate, source, direction, explicit, ageMs, recent, sourceMatchesForwardBuffer, chunkWindowSourcePass:options.chunkWindowSourcePass || '' };
}

export function isAppendCorrectionGuardWindowActiveCore(v, now = Date.now(), options = {}) {
  const activeUntil = Number(v?.userScrollActiveUntil) || 0;
  const append = resolveRecentForwardScrollBufferAppendCore(v, now, options);
  const appendAt = Number(append?.gate?.at) || 0;
  const settleUntil = Math.max(
    activeUntil + Math.max(0, Number(options.correctionSettleMs) || 0),
    appendAt + Math.max(0, Number(options.correctionGraceMs) || 0)
  );
  return append.recent && now <= settleUntil;
}

export function isVirtualScrollActiveCore(v, now = Date.now()) {
  return now < (Number(v?.userScrollActiveUntil) || 0);
}

export function isUserScrollSourceCore(source = '') {
  const label = String(source || '');
  return label === 'scroll' || label === 'drag-pan' || label === 'touch-scroll' || label === 'touch-coast';
}

export function resolveRecentBackwardScrollBufferPrependCore(v = null, now = Date.now(), options = {}) {
  const gate = v?.lastPrependAnchorGate || null;
  const source = String(gate?.source || '');
  const direction = String(gate?.direction || '');
  const ageMs = gate?.at ? Math.max(0, now - Number(gate.at)) : Infinity;
  const recent = source === String(options.scrollBufferPass || '')
    && direction === 'backward'
    && ageMs <= Math.max(0, Number(options.measureAnchorGraceMs) || 0);
  return { gate, source, direction, ageMs, recent };
}
