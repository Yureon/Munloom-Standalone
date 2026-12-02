export const RUNTIME_ERROR_HISTORY_LIMIT = 80;
export const RUNTIME_ERROR_HISTORY_PASS = 'v784-runtime-error-history-bound-pass';

export function recordRuntimeError(app, entry = {}, options = {}) {
  if (!app?.state) return null;
  const limit = Math.max(1, Math.min(1000, Number(options.limit) || RUNTIME_ERROR_HISTORY_LIMIT));
  const normalized = entry && typeof entry === 'object' && !Array.isArray(entry)
    ? { ...entry }
    : { message:String(entry || 'runtime error') };
  if (!Number.isFinite(Number(normalized.ts)) && !Number.isFinite(Number(normalized.at))) normalized.at = Date.now();
  normalized.runtimeErrorHistoryPass = RUNTIME_ERROR_HISTORY_PASS;
  const list = Array.isArray(app.state.errors) ? app.state.errors : [];
  list.push(normalized);
  if (list.length > limit) list.splice(0, list.length - limit);
  app.state.errors = list;
  return normalized;
}
