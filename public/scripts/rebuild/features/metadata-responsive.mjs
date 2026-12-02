export const METADATA_MOBILE_BREAKPOINT_PX = 760;
export const METADATA_MOBILE_MEDIA_QUERY = `(max-width: ${METADATA_MOBILE_BREAKPOINT_PX}px)`;
export const METADATA_RESPONSIVE_CONTRACT_PASS = 'v841-metadata-responsive-contract-pass';

function resolveMatchMedia(matchMediaFn = null) {
  if (typeof matchMediaFn === 'function') return matchMediaFn;
  if (typeof globalThis.matchMedia === 'function') return globalThis.matchMedia.bind(globalThis);
  return null;
}

export function metadataViewportIsMobile(matchMediaFn = null) {
  const match = resolveMatchMedia(matchMediaFn);
  return !!(match && match(METADATA_MOBILE_MEDIA_QUERY)?.matches);
}

export function createMetadataMobileQuery(matchMediaFn = null) {
  const match = resolveMatchMedia(matchMediaFn);
  if (match) return match(METADATA_MOBILE_MEDIA_QUERY);
  return {
    matches:false,
    media:METADATA_MOBILE_MEDIA_QUERY,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {}
  };
}
