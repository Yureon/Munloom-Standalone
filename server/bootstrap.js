'use strict';

const { createConfiguredMetadataStore, prepareMetadataStore } = require('./services/metadata-startup-handoff');
const GRACEFUL_SHUTDOWN_PASS = 'v592-graceful-shutdown-flush-pass';
const GRACEFUL_SHUTDOWN_DRAIN_PASS = 'v605-graceful-shutdown-drain-pass';
const METADATA_ASYNC_STARTUP_PASS = 'v1061-metadata-async-startup-before-listen-pass';

function boundedMs(value, fallback, minimum, maximum) {
  const parsed = Number(value);
  const resolved = Number.isFinite(parsed) ? parsed : fallback;
  return Math.max(minimum, Math.min(maximum, Math.floor(resolved)));
}

const SHUTDOWN_GRACE_MS = boundedMs(process.env.SHUTDOWN_GRACE_MS, 45000, 5000, 300000);
const SHUTDOWN_HTTP_DRAIN_MS = boundedMs(process.env.SHUTDOWN_HTTP_DRAIN_MS, 10000, 1000, Math.max(1000, SHUTDOWN_GRACE_MS - 1000));
let server = null;
let appRuntime = null;
let startupStore = null;
let stopping = false;

async function boot() {
  // Keep all metadata-dependent routes and queues unconstructed until the
  // committed candidate revision has been loaded. Never listen with a partial
  // metadata store; the synchronous direct-app path remains available for tests.
  startupStore = createConfiguredMetadataStore({deferStartupLoad:true});
  await startupStore.initializeAsync();
  if (stopping) { await startupStore.close(); startupStore = null; return null; }
  prepareMetadataStore(startupStore);
  appRuntime = require('./app');
  // app has consumed the prepared store; its ordinary shutdown owns it now.
  startupStore = null;
  if (stopping) { await appRuntime.stop(); return null; }
  server = appRuntime.start();
  return server;
}
const bootPromise = boot().catch(error => {
  if (!stopping) { console.error('[metadata-async-startup] failed:', error); process.exitCode = 1; }
  throw error;
});
// The boot promise is always observed even if there are no shutdown signals.
bootPromise.catch(() => {});

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  const forceTimer = setTimeout(() => {
    try { server?.closeAllConnections?.(); } catch {}
    process.exit(1);
  }, SHUTDOWN_GRACE_MS);
  forceTimer.unref?.();
  let drainTimer = null;
  try {
    // Wait for the active loader to settle before closing its store. The force
    // timer bounds how long a stuck child can delay shutdown.
    if (startupStore) await startupStore.close();
    try { await bootPromise; } catch {}
    if (server) {
      await new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
        try { server.closeIdleConnections?.(); } catch {}
        drainTimer = setTimeout(() => {
          try { server.closeIdleConnections?.(); } catch {}
          try { server.closeAllConnections?.(); } catch {}
        }, SHUTDOWN_HTTP_DRAIN_MS);
        drainTimer.unref?.();
      });
    }
    if (drainTimer) clearTimeout(drainTimer);
    if (appRuntime) await appRuntime.stop();
    else if (startupStore) await startupStore.close();
    clearTimeout(forceTimer);
    process.exit(0);
  } catch (error) {
    if (drainTimer) clearTimeout(drainTimer);
    clearTimeout(forceTimer);
    console.error(`[shutdown:${signal}]`, error);
    process.exit(1);
  }
}
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
process.once('SIGINT', () => { void shutdown('SIGINT'); });

module.exports = { GRACEFUL_SHUTDOWN_PASS, GRACEFUL_SHUTDOWN_DRAIN_PASS,
  METADATA_ASYNC_STARTUP_PASS, SHUTDOWN_GRACE_MS, SHUTDOWN_HTTP_DRAIN_MS,
  boundedMs, bootPromise, shutdown };
