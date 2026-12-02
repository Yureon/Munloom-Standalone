import { actionToast, toast } from '../ui.mjs';
import { getSyncShare } from './device-management.mjs';
import { openOptionsFromSnapshot } from '../library-paths.mjs';
import { formatRelativeTime } from './sync-formatters.mjs';

export const REMOTE_RESUME_REFACTOR_PASS = 'v177-remote-resume-pass';
export const REMOTE_RESUME_DOCK_REMOVED_PASS = 'v695-remote-resume-dock-removed-pass';

export function installRemoteResumeActions(app) {
  app.resumeRemotePosition = () => resumeRemotePosition(app);
  app.syncRemoteResume = {
    resume: () => resumeRemotePosition(app),
    offer: (summary, options = {}) => handleRemoteResumeOffer(app, summary, options)
  };
  return app.syncRemoteResume;
}

export function handleRemoteResumeOffer(app, summary, options = {}) {
  const share = getSyncShare(app);
  if (share.otherDeviceAlert === false) return;
  const authority = summary?.progressAuthority || null;
  const lastRead = authority?.lastRead || null;
  if (!authority?.shouldOfferRemoteResume || !lastRead || !authority.sourceDeviceId || authority.sourceDeviceId===app.state.deviceId) return;
  const key = remoteResumeKey(authority);
  if (!key) return;
  if (options.notify && app.state.remoteResumeNotifiedKey !== key) {
    app.state.remoteResumeNotifiedKey = key;
    const savedAt = Number(authority.sourceSavedAt || lastRead.ts || 0);
    const when = savedAt > 0 ? ` · ${formatRelativeTime(savedAt)}` : '';
    actionToast(app, authority.isFromPreferredDevice ? 'success' : 'info', '다른 기기 위치 감지', `${authority.sourceDeviceName || '다른 기기'}에서 저장된 읽기 위치가 있습니다${when}.`, { variant:'progress-sync', dismissible:true, label:'그 위치로 이동', timeout:9000, onAction:() => resumeRemotePosition(app) });
  }
}

export function remoteResumeKey(authority) {
  const lastRead = authority?.lastRead || null;
  if (!lastRead) return '';
  return [authority.sourceDeviceId || '', lastRead.novelId || '', lastRead.episodeId || 'single', authority.sourceSavedAt || lastRead.ts || 0].join('|');
}

export async function resumeRemotePosition(app) {
  const authority = app.state.syncPolicySummary?.progressAuthority || null;
  const lastRead = authority?.lastRead || null;
  if (!lastRead?.novelId) {
    toast(app, 'info', '이동할 위치 없음', '다른 기기에서 저장한 위치를 찾지 못했습니다.');
    return;
  }
  const novel = app.state.novelById.get(lastRead.novelId);
  if (!novel) {
    toast(app, 'error', '작품을 찾을 수 없음', '현재 목록에서 해당 작품을 찾지 못했습니다.');
    return;
  }
  try {
    await app.reader.openNovel(novel, openOptionsFromSnapshot({
      episodeId: lastRead.episodeId || null,
      totalChunks: lastRead.totalChunks || 1
    }, lastRead));
    app.state.remoteResumeNotifiedKey = remoteResumeKey(authority);
    app.closeLayer?.('settingsOverlay', 'settingsPanel');
    toast(app, 'success', '위치 이동 완료', `${authority.sourceDeviceName || '다른 기기'}에서 저장한 위치로 이동했습니다.`);
  } catch (e) {
    toast(app, 'error', '위치 이동 실패', e.message || String(e));
  }
}
