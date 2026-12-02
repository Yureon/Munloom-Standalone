import { captureSyncContext } from '../sync/sync-context.mjs';

const requests = new WeakMap();
const cancelled = () => Object.assign(new Error('취소됨'), { name:'AbortError' });

// Share overlapping reads across the reader and UI pickers. A post-mutation
// refresh supersedes reads which may have started before the upload/deletion.
export function requestFontList(app, { refresh = false, ...options } = {}) {
  const previous = requests.get(app);
  if (!refresh && previous?.context.isCurrent() && !previous.completed) return previous.promise;
  const context = captureSyncContext(app), entry = { context, completed:false, promise:null };
  entry.promise = Promise.resolve().then(() => {
    if (!context.isCurrent()) throw cancelled();
    return context.api.fonts(options);
  }).then(data => {
    if (!context.isCurrent()) throw cancelled();
    const latest = requests.get(app);
    if (latest !== entry) return latest.promise;
    entry.data = data;
    return data;
  }, error => {
    if (!context.isCurrent()) throw cancelled();
    const latest = requests.get(app);
    if (latest !== entry) return latest.promise;
    throw error;
  }).finally(() => { entry.completed = true; });
  requests.set(app, entry);
  return entry.promise;
}

export function isCurrentFontList(app, data) {
  const latest = requests.get(app);
  return !!data && latest?.context.isCurrent() === true && latest.data === data;
}
