export const METADATA_WORK_WINDOW_PASS = 'v785-metadata-work-window-pass';
export const METADATA_WORK_WINDOW_HYSTERESIS_PASS = 'v810-metadata-work-window-hysteresis-pass';
export const METADATA_WORK_DOM_LIMIT_DESKTOP = 240;
export const METADATA_WORK_DOM_LIMIT_MOBILE = 140;
export const METADATA_WORK_WINDOW_OVERSCAN = 24;
export const METADATA_WORK_ITEM_HEIGHT_FALLBACK = 81;

export function metadataWorkDomLimit({ mobile = false } = {}) {
  return mobile ? METADATA_WORK_DOM_LIMIT_MOBILE : METADATA_WORK_DOM_LIMIT_DESKTOP;
}

export function computeMetadataWorkWindow({
  count = 0,
  scrollTop = 0,
  viewportHeight = 0,
  itemHeight = METADATA_WORK_ITEM_HEIGHT_FALLBACK,
  limit = METADATA_WORK_DOM_LIMIT_DESKTOP,
  overscan = METADATA_WORK_WINDOW_OVERSCAN,
  anchorIndex = -1,
  previousStart = -1
} = {}) {
  const total = Math.max(0, Math.trunc(Number(count) || 0));
  const safeLimit = Math.max(1, Math.min(total || 1, Math.trunc(Number(limit) || METADATA_WORK_DOM_LIMIT_DESKTOP)));
  const safeHeight = Math.max(24, Number(itemHeight) || METADATA_WORK_ITEM_HEIGHT_FALLBACK);
  const safeOverscan = Math.max(0, Math.trunc(Number(overscan) || 0));
  if (total <= safeLimit) return { start:0, end:total, topSpacer:0, bottomSpacer:0, itemHeight:safeHeight, total };

  const maxStart = Math.max(0, total - safeLimit);
  const safeScrollTop = Math.max(0, Number(scrollTop) || 0);
  const viewportRows = Math.max(1, Math.ceil(Math.max(safeHeight, Number(viewportHeight) || safeHeight) / safeHeight));
  let start = Math.max(0, Math.min(maxStart, Math.floor(safeScrollTop / safeHeight) - safeOverscan));
  const anchor = Math.trunc(Number(anchorIndex));
  if (anchor >= 0 && anchor < total && (anchor < start || anchor >= start + safeLimit)) {
    start = Math.max(0, Math.min(maxStart, anchor - safeOverscan));
  }

  const prior = Math.trunc(Number(previousStart));
  if (prior >= 0 && prior <= maxStart) {
    const priorEnd = Math.min(total, prior + safeLimit);
    const viewportStart = Math.max(0, Math.floor(safeScrollTop / safeHeight));
    const viewportEnd = Math.min(total, viewportStart + viewportRows);
    const guard = Math.max(4, Math.min(safeOverscan, Math.floor(Math.max(0, safeLimit - viewportRows) / 4)));
    const anchorWithinPrior = anchor < 0 || (anchor >= prior && anchor < priorEnd);
    const viewportWithinPriorGuard = viewportStart >= prior + guard && viewportEnd <= priorEnd - guard;
    const atLeadingBoundary = prior === 0 && viewportStart <= prior + guard;
    const atTrailingBoundary = prior === maxStart && viewportEnd >= priorEnd - guard;
    if (anchorWithinPrior && (viewportWithinPriorGuard || atLeadingBoundary || atTrailingBoundary)) start = prior;
  }
  const end = Math.min(total, start + safeLimit);
  return {
    start,
    end,
    topSpacer:Math.max(0, Math.round(start * safeHeight)),
    bottomSpacer:Math.max(0, Math.round((total - end) * safeHeight)),
    itemHeight:safeHeight,
    total
  };
}
