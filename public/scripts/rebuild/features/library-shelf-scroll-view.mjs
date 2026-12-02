export const LIBRARY_SHELF_SCROLL_VIEW_PASS = 'v810-library-shelf-scroll-view-pass';

export function captureShelfScrollView(box, excludeNovelIds = []) {
  const excluded = new Set((Array.isArray(excludeNovelIds) ? excludeNovelIds : []).map(value => String(value || '')).filter(Boolean));
  if (!box) return null;
  let boxTop = 0;
  try { boxTop = Number(box.getBoundingClientRect?.().top) || 0; } catch {}
  let anchorId = '';
  let anchorOffset = 0;
  let fallbackAnchorId = '';
  let fallbackAnchorOffset = 0;
  for (const card of Array.from(box.querySelectorAll?.('.library-shelf-card[data-novel-id]') || [])) {
    let rect = null;
    try { rect = card.getBoundingClientRect?.(); } catch {}
    if (!rect || Number(rect.bottom) < boxTop + 1) continue;
    const cardId = String(card.dataset.novelId || '');
    if (!cardId || excluded.has(cardId)) continue;
    const cardOffset = Math.round((Number.isFinite(Number(rect.top)) ? Number(rect.top) : boxTop) - boxTop);
    if (!anchorId) {
      anchorId = cardId;
      anchorOffset = cardOffset;
      continue;
    }
    fallbackAnchorId = cardId;
    fallbackAnchorOffset = cardOffset;
    break;
  }
  const maxTop = Math.max(0,(Number(box.scrollHeight)||0) - (Number(box.clientHeight)||0));
  const scrollTop = Math.max(0,Number(box.scrollTop)||0);
  return {
    anchorId,
    anchorOffset,
    fallbackAnchorId,
    fallbackAnchorOffset,
    scrollTop,
    bottomDistance:Math.max(0,Math.round(maxTop - Math.min(maxTop,scrollTop))),
    nearBottom:maxTop - scrollTop <= Math.max(96,Math.min(240,Math.round((Number(box.clientHeight)||0)*0.35)||160))
  };
}



export function restoreShelfScrollView(box, snapshot, options = {}) {
  if (!box || !snapshot) return false;
  const preferAnchor = options.preferAnchor === true;
  const cards = Array.from(box.querySelectorAll?.('.library-shelf-card[data-novel-id]') || []);
  const primary = snapshot.anchorId ? cards.find(card => String(card.dataset.novelId || '') === snapshot.anchorId) : null;
  const anchor = primary || (snapshot.fallbackAnchorId ? cards.find(card => String(card.dataset.novelId || '') === snapshot.fallbackAnchorId) : null);
  const anchorOffset = primary ? snapshot.anchorOffset : snapshot.fallbackAnchorOffset;
  const restoreAnchor = () => {
    if (!anchor) return false;
    let boxTop = 0;
    let anchorTop = 0;
    try {
      boxTop = Number(box.getBoundingClientRect?.().top) || 0;
      const top = Number(anchor.getBoundingClientRect?.().top);
      if (!Number.isFinite(top)) return false;
      anchorTop = top;
    } catch { return false; }
    const delta = Math.round(anchorTop - boxTop - (Number(anchorOffset)||0));
    if (Math.abs(delta) > 1) box.scrollTop = Math.max(0,(Number(box.scrollTop)||0) + delta);
    return true;
  };
  // Prepend and DOM-prune operations must keep the actually visible card stable.
  // A window can be near the bottom and still be loading previous rows; using the
  // bottom-distance branch first would jump past freshly prepended content.
  if ((preferAnchor || options.stickToBottom !== true) && restoreAnchor()) return true;
  if (options.stickToBottom === true && snapshot.nearBottom) {
    const maxTop = Math.max(0,(Number(box.scrollHeight)||0) - (Number(box.clientHeight)||0));
    box.scrollTop = Math.max(0,maxTop - Math.max(0,Number(snapshot.bottomDistance)||0));
    return true;
  }
  if (restoreAnchor()) return true;
  const maxTop = Math.max(0,(Number(box.scrollHeight)||0) - (Number(box.clientHeight)||0));
  box.scrollTop = Math.min(maxTop,Math.max(0,Number(snapshot.scrollTop)||0));
  return false;
}

