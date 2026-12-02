import {currentSiteLanguage} from '../settings/site-language-runtime.mjs';
import { removeLocal } from '../../core/storage.mjs';
import { clearReaderCache } from '../reader/cache-store.mjs';
import { abortReaderPrefetch } from '../reader/prefetch-queue.mjs';
import { persistBookData, persistLibraryUi, persistPrefs, persistProgress } from '../../state/app-state.mjs';
import { toast } from '../ui.mjs';
import { showConfirmDialog, showPromptDialog } from '../ui/dialog-prompts.mjs';
import { copyRecoveryTextWithFallback } from './export-utils.mjs';
import { RECOVERY_CHECKLIST } from './policy-checklist-panel.mjs';
import { putSharedPatch } from '../sync/shared-state-write.mjs';
import { syncProgressState } from '../reader/progress.mjs';

export const RECOVERY_LOCAL_MAINTENANCE_REFACTOR_PASS = 'v176-recovery-local-maintenance-actions-pass';

async function refreshRecoverySafely(app, options = {}) {
  const refreshRecovery = options.refreshRecovery;
  if (typeof refreshRecovery !== 'function') return null;
  try {
    return await refreshRecovery(app);
  } catch {
    return null;
  }
}

export async function retryRecoverySaves(app, options = {}) {
  try {
    persistBookData(app.state);
    persistProgress(app.state);
    persistPrefs(app.state);
    persistLibraryUi(app.state);
    if (app.api?.putShared) {
      const sharedResult = await putSharedPatch(app, {
        bookmarks: app.state.bookmarks || [],
        recents: app.state.recents || [],
        favorites: Array.from(app.state.favorites || []),
        viewerPrefs: app.state.prefs || {}
      });
      if (sharedResult?.synced === false) throw new Error(sharedResult.reason || 'shared 저장 재시도 실패');
    }
    if (app.api?.putProgress) {
      const progressResult = await syncProgressState(app);
      if (progressResult?.synced === false) throw new Error(progressResult.reason || '진행률 저장 재시도 실패');
    }
    if (app.deviceSync?.push) await app.deviceSync.push();
    if (typeof options.renderSyncDevicePanel === 'function') options.renderSyncDevicePanel(app);
    await refreshRecoverySafely(app, options);
    toast(app, 'success', '저장 재시도 완료', '로컬 상태와 서버 동기화 요청을 다시 처리했습니다.');
  } catch (error) {
    toast(app, 'error', '저장 재시도 실패', error.message || String(error));
  }
}

export async function clearRecoveryPrefetch(app, options = {}) {
  abortReaderPrefetch(app);
  await refreshRecoverySafely(app, options);
  toast(app, 'success', '프리패치 정리 완료', '대기 중인 백그라운드 본문 요청을 취소했습니다.');
}

export async function clearRecoveryReaderCache(app, options = {}) {
  if (!await showConfirmDialog({ title:'리더 cache 전체 정리', message:'IndexedDB 리더 캐시를 모두 정리합니다. 서버 데이터와 읽기 위치는 삭제하지 않습니다.', confirmLabel:'정리', danger:true })) return;
  const ok = await clearReaderCache(app);
  await refreshRecoverySafely(app, options);
  toast(app, ok ? 'success' : 'error', ok ? '캐시 정리 완료' : '캐시 정리 실패', ok ? '리더 본문 캐시를 비웠습니다.' : 'IndexedDB 캐시를 정리하지 못했습니다.');
}

export async function clearRecoveryLocalUserData(app) {
  const english=currentSiteLanguage()==='en';
  const answer = await showPromptDialog({ title:'로컬 사용자 데이터 초기화', message:english?'Reset only local user data. Server data stays unchanged. Enter RESET to continue.':'로컬 사용자 데이터만 초기화합니다. 서버 데이터는 삭제하지 않습니다. 계속하려면 초기화 를 입력하세요.', placeholder:english?'RESET':'초기화', confirmLabel:'확인', danger:true });
  if (String(answer || '').trim() !== (english?'RESET':'초기화')) return;
  ['prefs','progress','progressRecentSnapshot','bookmarks','favorites','recents','expandedEpisodeNovels','collapsedFolders'].forEach(removeLocal);
  toast(app, 'success', '로컬 데이터 초기화 완료', '새로고침하면 기본 로컬 상태로 다시 시작합니다.');
}

export async function copyRecoveryChecklist(app) {
  const text = RECOVERY_CHECKLIST.join('\n');
  try {
    await copyRecoveryTextWithFallback(app, text, { label:'debug-text', mime:'text/plain' });
    toast(app, 'success', '체크리스트 복사 완료', '회귀 확인 항목을 클립보드에 복사했습니다.');
  } catch (error) {
    toast(app, 'error', '복사 실패', error.message || String(error));
  }
}
