import {createEl} from '../core/utils.mjs';

export function createLibraryExtentBadge(novel) {
  const extent=novel?.extent;
  if (!extent || !['episode','volume'].includes(extent.unit)) return null;
  const valid=value => Number.isSafeInteger(value) && value >= 0 && value <= 10_000_000;
  let value;
  if (valid(extent.count) && extent.count > 0) value=String(extent.count);
  else if (valid(extent.start) && valid(extent.end) && extent.end >= extent.start && extent.end > 0) {
    value=extent.start <= 1 || extent.start === extent.end ? String(extent.end) : `${extent.start}–${extent.end}`;
  } else return null;
  const text=value.includes('–')
    ? (extent.unit === 'volume' ? `${extent.start}–${extent.end}권` : `${extent.start}–${extent.end}화`)
    : (extent.unit === 'volume' ? `${value}권` : `${value}화`);
  return createEl('span',{class:'library-extent-badge',text});
}
