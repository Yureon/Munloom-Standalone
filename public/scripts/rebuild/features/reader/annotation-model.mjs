const cachedRanges = new WeakMap();
export const MAX_HIGHLIGHT_LENGTH = 2000;

export function annotationRowStart(app, row) {
  if (Number.isSafeInteger(row?.chapterFileCharStart)) return row.chapterFileCharStart;
  const chunkStart = app?.state?.loadedChunks?.get(row?.chunk)?.fileCharStart;
  return Number.isSafeInteger(chunkStart) && Number.isSafeInteger(row?.start) ? chunkStart + row.start : null;
}

export function readerAnnotationRanges(app, row) {
  const current = app?.state?.current;
  const bookmarks = app?.state?.bookmarks;
  if (!current?.contentHash || !bookmarks?.length) return [];
  const start = annotationRowStart(app,row);
  if (start === null) return [];
  const novelId = current.novel.id, episodeId = current.episode?.id || null, hash = current.contentHash;
  let cached = cachedRanges.get(app);
  if (!cached || cached.bookmarks !== bookmarks || cached.novelId !== novelId || cached.episodeId !== episodeId || cached.hash !== hash) {
    const ranges = bookmarks.filter(item => item.novelId === novelId && (item.episodeId || null) === episodeId
      && item.highlight?.hash === hash && Number.isSafeInteger(item.highlight.start)
      && Number.isSafeInteger(item.highlight.end) && item.highlight.end > item.highlight.start)
      .map(item => [item.highlight.start, item.highlight.end]).sort((a,b) => a[0]-b[0]);
    const merged = [];
    for (const range of ranges) {
      const last = merged.at(-1);
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range);
    }
    cached = { bookmarks, novelId, episodeId, hash, merged };
    cachedRanges.set(app, cached);
  }
  const end = start + String(row.text || '').length;
  const { merged } = cached;
  let lo = 0, hi = merged.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (merged[mid][1] <= start) lo = mid + 1;
    else hi = mid;
  }
  const matches = [];
  for (let i = lo; i < merged.length && merged[i][0] < end; i++) {
    matches.push([Math.max(start, merged[i][0]) - start, Math.min(end, merged[i][1]) - start]);
  }
  return matches;
}
