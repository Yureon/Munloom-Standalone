// Share the same content-addressed rendition across shelf and metadata previews.
// A changed cover has a new hash; no timestamps or page-specific cache keys.
export function coverThumbnailUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/^\/api\/metadata\/covers\/([a-f0-9]{64})(?:\?.*)?$/i);
  if (!match) return raw;
  return `/api/metadata/covers/${match[1].toLowerCase()}?variant=shelf-v1`;
}
