export const METADATA_WORK_SUMMARY_CACHE_PASS = 'v788-metadata-work-summary-cache-pass';

function text(value, max = 240) {
  return String(value == null ? '' : value).slice(0, Math.max(0, Number(max) || 0));
}

export function compactMetadataWorkSummary(work = {}) {
  const metadata = work && work.metadata && typeof work.metadata === 'object'
    ? { providerId:text(work.metadata.providerId,120) }
    : null;
  // Keep catalog identities intact even when display fields are compacted.
  const aliases = (Array.isArray(work && work.progressAliases) ? work.progressAliases : [])
    .map(value => String(value == null ? '' : value))
    .filter(Boolean)
    .slice(0,128);
  return {
    id:String(work && work.id || ''),
    title:text(work && work.title,240),
    fileName:text(work && work.fileName,240),
    categoryPath:text(work && work.categoryPath,480),
    isMultiFile:!!(work && work.isMultiFile),
    episodeCount:Math.max(0,Number(work && work.episodeCount) || 0),
    coverUrl:text(work && work.coverUrl,1024),
    author:text(work && work.author,160),
    metadata:metadata && metadata.providerId ? metadata : (work && work.metadata ? {} : null),
    progressAliases:aliases
  };
}

export function compactMetadataWorkList(items) {
  return (Array.isArray(items) ? items : []).map(compactMetadataWorkSummary);
}
