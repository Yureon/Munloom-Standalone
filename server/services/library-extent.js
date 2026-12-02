'use strict';

const { extractWorkRanges } = require('./library-variant-service');

// Use catalog names only. Listing a shelf must never open or parse book bodies.
function nameRanges(value) {
  const name = String(value || '').normalize('NFKC').replaceAll('\\', '/').split('/').pop().split('@')[0];
  if (!name || /\b(?:19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}\b/u.test(name)) return [];
  const ranges = extractWorkRanges(name).filter(range => {
    if (range.unit !== 'unknown') return true;
    if (range.start >= 1900 && range.end <= 2099) return false;
    return ['explicit-range', 'space-range'].includes(range.source)
      || (range.source === 'implicit-end' && /(?:완결|完|완외|완)/u.test(name));
  });
  return ranges.map(range => ({ ...range, unit:range.unit === 'volume' ? 'volume' : 'episode' }));
}

function mergeRanges(ranges) {
  if (!ranges.length || ranges.some(range => range.unit !== ranges[0].unit)) return null;
  const sorted = ranges.slice().sort((a,b) => a.start-b.start || a.end-b.end), merged=[];
  for (const range of sorted) {
    const previous=merged.at(-1);
    if (previous && range.start <= previous.end+1) previous.end=Math.max(previous.end,range.end);
    else merged.push({start:range.start,end:range.end});
  }
  return {unit:ranges[0].unit,merged};
}

function libraryExtent(novel) {
  if (!novel) return null;
  if (!novel.isMultiFile) {
    const result=mergeRanges(nameRanges(novel.singlePath || novel.fileName || novel.title));
    if (!result || result.merged.length !== 1) return null;
    return {unit:result.unit,...result.merged[0]};
  }
  const episodes=Array.isArray(novel.episodes) ? novel.episodes : [];
  if (!episodes.length) return null;
  const ranges=[];
  for (const episode of episodes) {
    const name=episode.path || episode.fileName || episode.title || '';
    const found=nameRanges(name);
    if (!found.length) {
      // Numeric episode files are reliable inside an already identified series.
      const base=String(name).replaceAll('\\','/').split('/').pop().normalize('NFKC');
      const number=base.match(/^(\d{1,7})(?=[\s._-]|$)/u)
        || (novel.episodeGroupingKind === 'numeric-suffix' ? base.match(/(?:^|[\s_-])(\d{1,7})(?:\.txt)?$/iu) : null);
      if (!number || Number(number[1]) < 1) return null;
      const n=Number(number[1]);
      if (n >= 1900 && n <= 2099) return null;
      ranges.push({start:n,end:n,unit:novel.episodeGroupingKind === 'volume-series' ? 'volume' : 'episode'});
    } else {
      for (const range of found) ranges.push({...range,start:range.source === 'implicit-end' ? range.end : range.start});
    }
  }
  const result=mergeRanges(ranges);
  if (!result) return null;
  // Count unique numbered contents, rather than files or the highest number.
  const count=result.merged.reduce((total,range) => total+range.end-range.start+1,0);
  return count > 0 ? {unit:result.unit,count} : null;
}

module.exports={libraryExtent};
