export const METADATA_JOB_RENDER_SIGNATURE_LIMIT = 320;
export const METADATA_JOB_SIGNATURE_CAP_PASS = 'v786-metadata-job-signature-cap-pass';

export function pruneMetadataJobRenderSignatures(signatureMap, jobs = [], limit = METADATA_JOB_RENDER_SIGNATURE_LIMIT) {
  if (!(signatureMap instanceof Map)) return 0;
  const safeLimit = Math.max(16, Math.round(Number(limit) || METADATA_JOB_RENDER_SIGNATURE_LIMIT));
  const keepIds = new Set((Array.isArray(jobs) ? jobs : [])
    .slice(0, safeLimit)
    .map(job => String(job?.id || ''))
    .filter(Boolean));
  for (const id of Array.from(signatureMap.keys())) {
    if (!keepIds.has(String(id))) signatureMap.delete(id);
  }
  while (signatureMap.size > safeLimit) {
    const oldest = signatureMap.keys().next().value;
    if (oldest == null) break;
    signatureMap.delete(oldest);
  }
  return signatureMap.size;
}
