import { downloadTextFile } from '../../core/utils.mjs';
import { ensureFullProgressHydrated } from '../../core/progress-novel-hydration.mjs';
import { persistProgress } from '../../state/app-state.mjs';
import { toast } from '../ui.mjs';
import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import { persistReadDataState } from './read-data-rollback.mjs';
import { buildReadDataCleanupChecks, cleanupCheckKey, planReadDataCleanup, applyReadDataCleanup } from '../../shared/read-data-cleanup.mjs';

export { planReadDataCleanup, applyReadDataCleanup } from '../../shared/read-data-cleanup.mjs';

async function waitForReadDataWrites(app) {
  await Promise.all([app.localBookDataWrite,app.state.progressSyncRequest, app.state.progressLifecycleSyncRequest, app.state.sharedBookDataSyncRequest, app.state.sharedSyncRequest].filter(Boolean));
}

export async function checkLocalReadData(app, revision, checks = buildReadDataCleanupChecks(app.state)) {
  const missing = new Set();
  for (let offset = 0; offset < checks.length; offset += 200) {
    const batch = checks.slice(offset, offset + 200);
    const response = await app.api.readDataCleanup({ checksOnly:true, checks:batch, catalogRevision:revision });
    if (!response?.success || response.catalogRevision !== revision || !Array.isArray(response.missingChecks)) throw new Error('서재 전체 목록을 확인할 수 없습니다.');
    const sent = new Set(batch.map(cleanupCheckKey));
    for (const check of response.missingChecks) {
      if (!sent.has(cleanupCheckKey(check))) throw new Error('자동 정리 확인 결과가 올바르지 않습니다.');
      missing.add(cleanupCheckKey(check));
    }
  }
  return { checks, missing, plan:planReadDataCleanup(app.state, check => missing.has(cleanupCheckKey(check))) };
}

export async function cleanupOrphanReadData(app, render) {
  const button = app.els.rdmCleanupBtn;
  if (button?.disabled || app.state.readDataCleanupBusy) return;
  app.state.readDataCleanupBusy = true;
  if (button) { button.disabled = true; button.textContent = '확인 중…'; }
  let serverApplied = false;
  try {
    await ensureFullProgressHydrated(app);
    if (!app.state.progressNovelHydrationRuntime?.fullLocalHydrated) throw new Error('기기의 전체 독서 데이터를 확인하지 못했습니다. 다시 시도해 주세요.');
    await waitForReadDataWrites(app);
    const preview = await app.api.readDataCleanup({});
    if (!preview?.success || !preview.catalogRevision || !preview.previewToken) throw new Error('자동 정리 대상을 확인할 수 없습니다.');
    const local = await checkLocalReadData(app, preview.catalogRevision);
    if (!preview.total && !local.plan.total) { toast(app, 'info', '자동 정리 완료', '정리할 독서 데이터가 없습니다.'); return; }
    const message = app.isLocalLibrary?'없는 로컬 작품의 독서 기록을 정리합니다. 적용 전 JSON 백업을 다운로드하며, 현재 보관된 작품의 기록은 유지합니다.':`없는 파일·회차의 독서 기록을 정리합니다. 서버에 저장된 기록 ${preview.total}건, 이 기기에 저장된 기록 ${local.plan.total}건이 대상입니다. 적용 전 JSON 백업을 다운로드하며, 현재 존재하는 작품과 회차의 기록은 보존합니다.`;
    if (!await showConfirmDialog({ title:'독서 데이터 자동 정리', message, confirmLabel:'백업 후 자동 정리', danger:true })) return;
    if (button) button.textContent = '정리 중…';
    await waitForReadDataWrites(app);
    // Recheck before the durable server mutation; a stale preview never deletes data.
    const currentChecks = buildReadDataCleanupChecks(app.state);
    if (JSON.stringify(currentChecks) !== JSON.stringify(local.checks)) throw new Error('독서 데이터가 변경되었습니다. 자동 정리를 다시 실행해 주세요.');
    const current = await app.api.readDataCleanup({ catalogRevision:preview.catalogRevision });
    if (!current?.success || current.previewToken !== preview.previewToken) throw new Error('독서 데이터가 변경되었습니다. 자동 정리를 다시 실행해 주세요.');
    const snapshot = { schema:'txt-reader-read-data-v1', exportedAt:new Date().toISOString(), progress:app.state.progress, bookmarks:app.state.bookmarks, recents:app.state.recents, favorites:Array.from(app.state.favorites || []), userTags:app.state.userTags, novelUserTags:app.state.novelUserTags, serverCleanupBackup:current.backup };
    if(app.isLocalLibrary&&current.shared){
      for(const field of ['bookmarks','recents','favorites','userTags','novelUserTags'])if(current.shared[field]!==undefined)snapshot[field]=current.shared[field];
    }
    const server = current.backup || {}, remoteProgress = server.progress || {};
    snapshot.progress = { ...remoteProgress, ...snapshot.progress, byNovel:{ ...remoteProgress.byNovel, ...snapshot.progress?.byNovel }, readMeta:{ ...remoteProgress.readMeta, ...snapshot.progress?.readMeta }, positions:{ ...remoteProgress.positions, ...snapshot.progress?.positions }, workAnchors:{ ...remoteProgress.workAnchors, ...snapshot.progress?.workAnchors }, lastRead:snapshot.progress?.lastRead || remoteProgress.lastRead || null };
    snapshot.bookmarks = [...new Map([...(server.bookmarks || []), ...(snapshot.bookmarks || [])].map(item => [item.id, item])).values()];
    snapshot.recents = [...new Map([...(server.recents || []), ...(snapshot.recents || [])].map(item => [`${item.novelId}:${item.episodeId || ''}`, item])).values()];
    snapshot.favorites = [...new Set([...(server.favorites || []), ...snapshot.favorites])];
    snapshot.userTags = [...new Set([...(server.userTags || []), ...(snapshot.userTags || [])])];
    snapshot.novelUserTags = { ...server.novelUserTags, ...snapshot.novelUserTags };
    downloadTextFile(`txt-reader-read-data-before-cleanup-${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(snapshot, null, 2));
    const result = await app.api.readDataCleanup({ apply:true, previewToken:preview.previewToken, catalogRevision:preview.catalogRevision });
    if (!result?.success || result.persisted !== true) throw new Error(app.isLocalLibrary?'기기에 정리 결과를 저장하지 못했습니다.':'서버에 정리 결과를 저장하지 못했습니다.');
    serverApplied = true;
    if(app.isLocalLibrary&&result.shared){
      for(const field of ['bookmarks','recents','favorites','userTags','novelUserTags'])if(result.shared[field]!==undefined)app.state[field]=field==='favorites'?new Set(result.shared[field]):result.shared[field];
      app.state.shared={...app.state.shared,...result.shared};
    }
    for (const check of buildReadDataCleanupChecks(current.backup || {})) local.missing.add(cleanupCheckKey(check));
    const missing = check => local.missing.has(cleanupCheckKey(check));
    applyReadDataCleanup(app.state, planReadDataCleanup(app.state, missing));
    for (const shared of [app.state.shared, app.state.sharedConfirmed]) if (shared) applyReadDataCleanup(shared, planReadDataCleanup(shared, missing));
    app.state.sharedVersion = Math.max(Number(app.state.sharedVersion) || 0, Number(result.sharedVersion) || 0);
    if(app.isLocalLibrary)app.state.localBookDataBaseline=(await import('../../local/book-data.mjs')).localBookSnapshot(app.state);
    const persistence = persistProgress(app.state, { immediate:true });
    persistReadDataState(app, { readerProgress:false, bookDataSync:false });
    render(app);
    const saved = await persistence.persistencePromise;
    if (!saved?.localSaved || saved.idbError) throw new Error(app.isLocalLibrary?'정리 결과의 기기 저장을 확인하지 못했습니다. JSON 백업을 보관하고 다시 시도해 주세요.':'서버 정리는 완료했지만 이 기기의 저장에 실패했습니다. JSON 백업을 보관하고 다시 시도해 주세요.');
    toast(app, 'success', '자동 정리 완료', '없는 파일·회차의 독서 기록을 정리했습니다. JSON 백업을 보관해 주세요.');
  } catch (error) {
    toast(app, 'error', serverApplied ? '기기 저장 확인 필요' : '자동 정리 실패', error?.message || String(error));
  } finally {
    app.state.readDataCleanupBusy = false;
    if (button) { button.disabled = false; button.textContent = '자동 정리'; }
  }
}
