// Image geometry is an atomic page unit. A leaf may reserve its space but
// must not paint the first few pixels of an image that belongs to the next leaf.
// Layout and source coordinates are unchanged by visibility decisions.
export function classifyPageIllustration(rect, start, end, tolerance = 0.75) {
  if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom) ||
      !Number.isFinite(start) || !Number.isFinite(end) || rect.bottom <= rect.top || end <= start) return 'absent';
  if (rect.bottom <= start + tolerance || rect.top >= end - tolerance) return 'absent';
  return rect.top >= start - tolerance && rect.bottom <= end + tolerance ? 'full' : 'partial';
}

// A deferred image is still present in the flow and its source cursor is
// unchanged; only its partial raster is suppressed until a full leaf owns it.
export function createCanonicalIllustrationGate(reader, content) {
  const originals = new Map();
  return {
    update({clip = 0, insetTop = 0, insetBottom = 0} = {}) {
      const top = reader.getBoundingClientRect().top + insetTop;
      const bottom = reader.getBoundingClientRect().top + reader.clientHeight - insetBottom - clip;
      const hidden = new Set();
      for (const image of content.querySelectorAll?.('.reader-illustration img') || []) {
        const state = classifyPageIllustration(image.getBoundingClientRect(), top, bottom);
        if (state === 'partial') hidden.add(image);
      }
      for (const [image, original] of originals) {
        if (hidden.has(image)) continue;
        if (image.style?.visibility === 'hidden') image.style.visibility = original;
        originals.delete(image);
      }
      for (const image of hidden) {
        if (originals.has(image)) continue;
        originals.set(image, image.style?.visibility || '');
        if (image.style) image.style.visibility = 'hidden';
      }
      return hidden.size;
    },
    dispose() {
      for (const [image, original] of originals) {
        if (image.style?.visibility === 'hidden') image.style.visibility = original;
      }
      originals.clear();
    }
  };
}

// Numeric-rectangle adapter shared with the page projection pipeline.
export function classifyPageIllustrationBox(top,bottom,leafStart,leafEnd,tolerance=0.5) {
  const state=classifyPageIllustration({top,bottom},leafStart,leafEnd,tolerance);
  return state==='full' ? 'complete' : state==='absent' ? 'outside' : state;
}

