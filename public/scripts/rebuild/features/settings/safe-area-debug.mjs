import {
  findSafeProfileById,
  getSafeViewportContext,
  normalizeSafeViewportProfiles
} from './safe-area-profiles.mjs';
import { buildSafeViewportDebugText } from './safe-area-debug-formatters.mjs';
import { showCopyDialog } from '../ui/dialog-prompts.mjs';

export function renderSafeViewportDebug(app) {
  if (!app.els.safeViewportDebug) return;
  const text = formatSafeViewportDebug(app);
  app.els.safeViewportDebug.textContent = text;
}


export async function copySafeViewportDebug(app) {
  const text = formatSafeViewportDebug(app);
  try {
    await navigator.clipboard?.writeText(text);
  } catch {
    await showCopyDialog({ title:'Viewport 디버그 값 복사', message:'클립보드 접근이 차단되었습니다. 아래 내용을 선택해 직접 복사하세요.', text });
  }
}

export function formatSafeViewportDebug(app) {
  const metrics = app.state?.viewportFit || app.viewportFit?.measure?.() || {};
  const context = getSafeViewportContext(app);
  const p = app.state?.prefs || {};
  const selected = findSafeProfileById(p, p.safeViewportProfileId);
  const matchingProfileCount = normalizeSafeViewportProfiles(p.safeViewportProfiles || []).filter(profile => profile.contextKey === context.key).length;
  return buildSafeViewportDebugText({ metrics, context, selected, matchingProfileCount, windowLike: window });
}
