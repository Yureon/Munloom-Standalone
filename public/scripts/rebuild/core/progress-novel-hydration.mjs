import {
  loadProgressNovelFromIndexedDb,
  loadProgressStateFromIndexedDb,
  persistProgressNovelSliceToIndexedDb
} from './progress-storage.mjs';
import { getProgressAliasesForNovel } from '../features/library-model.mjs';
import { mergeProgress } from '../features/sync/server-state-hydration.mjs';

export const PROGRESS_NOVEL_LAZY_HYDRATION_PASS = 'v852-progress-novel-lazy-hydration-pass';
export const PROGRESS_FULL_ON_DEMAND_HYDRATION_PASS = 'v852-progress-full-on-demand-hydration-pass';

function ensureRuntime(app) {
  if (app.state.progressNovelHydrationRuntime) return app.state.progressNovelHydrationRuntime;
  const runtime = {
    localHydratedKeys:new Set(),
    serverHydratedKeys:new Set(),
    inFlight:new Map(),
    fullInFlight:null,
    fullLocalHydrated:false,
    fullServerHydrated:false
  };
  app.state.progressNovelHydrationRuntime = runtime;
  return runtime;
}

function progressFromResponse(response) {
  return response?.shared?.progress && typeof response.shared.progress === 'object'
    ? response.shared.progress
    : null;
}

function updateServerVersion(app, response) {
  const version = Number(response?.sharedVersion) || 0;
  if (version > Number(app.state.sharedVersion || 0)) app.state.sharedVersion = version;
}

async function loadLocalNovelSlices(app, ids, runtime, options = {}) {
  const episodeId = String(options.episodeId || '');
  for (const novelId of ids) {
    const localKey = `${novelId}\u001f${episodeId}`;
    if (runtime.localHydratedKeys.has(localKey)) continue;
    const local = await loadProgressNovelFromIndexedDb(novelId, { episodeId,workKey:options.workKey });
    if (local) app.state.progress = mergeProgress(app.state.progress, local);
    runtime.localHydratedKeys.add(localKey);
  }
}

async function loadServerNovelSlices(app, ids, runtime, options = {}) {
  if (typeof app.api?.userStateProgressNovel !== 'function') return { ok:false, unavailable:true };
  let failed = false;
  const deadline = Date.now() + 8000;
  for (const novelId of ids) {
    const serverKey = `${novelId}\u001f${String(options.episodeId || '')}`;
    if (runtime.serverHydratedKeys.has(serverKey)) continue;
    const remaining = deadline - Date.now();
    if (remaining < 20) return { ok:false, failed:true };
    try {
      const response = await app.api.userStateProgressNovel(novelId, { episodeId:options.episodeId || '',workKey:options.workKey || '',timeoutMs:remaining });
      const remote = progressFromResponse(response);
      if (remote) {
        app.state.progress = mergeProgress(app.state.progress, remote);
        // The local slice may contain an offline edit not acknowledged by the
        // server. Keep the exact winner of the merge in storage as well.
        const merged=app.state.progress;
        const forStorage={lastRead:merged.lastRead?.novelId===novelId?merged.lastRead:null};
        for(const key of ['byNovel','readMeta','positions','workAnchors']){
          forStorage[key]=Object.fromEntries(Object.keys(remote[key]||{}).filter(id=>Object.hasOwn(merged[key]||{},id)).map(id=>[id,merged[key][id]]));
        }
        void persistProgressNovelSliceToIndexedDb(forStorage).catch(() => {});
      }
      updateServerVersion(app, response);
      runtime.serverHydratedKeys.add(serverKey);
    } catch (error) {
      failed = true;
      app.state.progressNovelHydrationLastError = {
        novelId,
        message:String(error?.message || error || 'progress novel hydration failed').slice(0, 500),
        at:Date.now(),
        pass:PROGRESS_NOVEL_LAZY_HYDRATION_PASS
      };
    }
  }
  return { ok:!failed, failed };
}

export async function hydrateProgressForNovel(app, novel, options = {}) {
  if (!app?.state || !novel) return { ok:false, skipped:true, reason:'missing-app-or-novel' };
  const ids = getProgressAliasesForNovel(novel);
  if (!ids.length) return { ok:false, skipped:true, reason:'missing-novel-id' };
  const runtime = ensureRuntime(app);
  const requestedEpisodeId = String(options.episodeId || '');
  const pendingIds = ids.filter(id => !runtime.localHydratedKeys.has(`${id}\u001f${requestedEpisodeId}`) || !runtime.serverHydratedKeys.has(`${id}\u001f${requestedEpisodeId}`));
  if (!pendingIds.length && options.force !== true) {
    return { ok:true, cached:true, ids, pass:PROGRESS_NOVEL_LAZY_HYDRATION_PASS };
  }
  const key = [...ids].sort().join('\u001f');
  if (runtime.inFlight.has(key)) return runtime.inFlight.get(key);
  const operation = (async () => {
    await loadLocalNovelSlices(app, ids, runtime, { episodeId:requestedEpisodeId,workKey:novel.workKey });
    const server = await loadServerNovelSlices(app, ids, runtime, { episodeId:requestedEpisodeId,workKey:novel.workKey });
    const result = {
      ok:true,
      ids,
      serverOk:server.ok,
      serverFailed:server.failed === true,
      pass:PROGRESS_NOVEL_LAZY_HYDRATION_PASS,
      at:Date.now()
    };
    app.state.progressNovelHydration = result;
    return result;
  })().finally(() => runtime.inFlight.delete(key));
  runtime.inFlight.set(key, operation);
  return operation;
}

export async function ensureFullProgressHydrated(app) {
  if (!app?.state) return { ok:false, skipped:true, reason:'missing-app' };
  const runtime = ensureRuntime(app);
  if (runtime.fullLocalHydrated && runtime.fullServerHydrated) {
    return { ok:true, cached:true, pass:PROGRESS_FULL_ON_DEMAND_HYDRATION_PASS };
  }
  if (runtime.fullInFlight) return runtime.fullInFlight;
  runtime.fullInFlight = (async () => {
    let localOk = runtime.fullLocalHydrated;
    let serverOk = runtime.fullServerHydrated;
    if (!localOk) {
      try {
        const local = await loadProgressStateFromIndexedDb();
        if (local) app.state.progress = mergeProgress(app.state.progress, local);
        runtime.fullLocalHydrated = true;
        localOk = true;
      } catch (error) {
        app.state.progressFullHydrationLocalError = String(error?.message || error || '').slice(0, 500);
      }
    }
    if (!serverOk && typeof app.api?.userState === 'function') {
      try {
        const response = await app.api.userState();
        const remote = progressFromResponse(response);
        if (remote) app.state.progress = mergeProgress(app.state.progress, remote);
        updateServerVersion(app, response);
        runtime.fullServerHydrated = true;
        serverOk = true;
      } catch (error) {
        app.state.progressFullHydrationServerError = String(error?.message || error || '').slice(0, 500);
      }
    }
    const result = {
      ok:localOk || serverOk,
      localOk,
      serverOk,
      pass:PROGRESS_FULL_ON_DEMAND_HYDRATION_PASS,
      at:Date.now()
    };
    app.state.progressFullHydration = result;
    return result;
  })().finally(() => { runtime.fullInFlight = null; });
  return runtime.fullInFlight;
}
