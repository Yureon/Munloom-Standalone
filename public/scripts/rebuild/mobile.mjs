import { mountAppShell, boot } from './bundles/reader-library-runtime.mjs';

async function start() {
  document.documentElement.dataset.appReady = 'false';
  document.documentElement.setAttribute('aria-busy', 'true');
  window.__TXT_READER_BOOT_MODE__ = 'rebuild-v1222-mobile';
  window.__TXT_READER_CLIENT_PROFILE__ = 'mobile';
  window.__TXT_READER_REBUILD_BOOT_STARTED__ = false;
  window.__TXT_READER_REBUILD_BOOT_OK__ = false;
  window.__TXT_READER_REBUILD_BOOT_ERROR__ = '';
  try {
    await mountAppShell('mobile');
    await boot({ profile: 'mobile' });
    document.documentElement.dataset.appReady = 'true';
    window.__TXT_READER_ENTRY_READY__?.();
    document.documentElement.removeAttribute('aria-busy');
  } catch (error) {
    window.__TXT_READER_REBUILD_BOOT_ERROR__ = error && (error.stack || error.message) || String(error);
    if (error?.code !== 'CLIENT_AUTH_REDIRECT') {
      document.documentElement.removeAttribute('aria-busy');
      window.__TXT_READER_ENTRY_FAILED__?.(error);
      console.error('[txt-reader] mobile boot failed', error);
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', start, { once: true });
} else {
  start();
}
