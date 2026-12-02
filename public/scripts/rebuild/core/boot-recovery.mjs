export const BOOT_RECOVERY_CLEANUP_PASS = 'v610-boot-recovery-cleanup-pass';

export function cleanupFailedBoot(app) {
  if (!app || typeof app !== 'object') return;
  app.readerFirstChunkPrefetch?.controller?.abort();
  app.readerFirstChunkPrefetch = null;
  try { app.controlLayout?.dispose?.(); } catch {}
  try { app.localFontCleanup?.(); } catch {}
  try { app.localInputCleanup?.(); } catch {}
  try { app.localLibraryToolsCleanup?.(); } catch {}
  try { app.settingsWarmupCleanup?.(); } catch {}
  try { app.deviceSync?.stop?.(); } catch {}
  ['devtoolsCleanup','themeSettingsCleanup','readDataCleanup','bookmarksCleanup','searchCleanup','readerCleanup','libraryCleanup','lazyFeatureCleanup','uiCleanup'].forEach((key) => {
    try { app[key]?.(); } catch {}
  });
  try { if(app.isLocalLibrary)app.api?.dispose?.(); } catch {}
}
