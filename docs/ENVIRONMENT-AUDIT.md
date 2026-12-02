# Environment audit — v1222

All previously active settings have a runtime, deployment or installer reference. References are not a proof that every possible value is useful. Preserve supported overrides; comment out audited defaults for fresh installation. Existing values remain unless explicit cleanup is requested.

Previously active: 176; new active: 75; advanced optional defaults: 101.

| Key | Default | Decision / evidence | References |
|---|---|---|---|
| `LOGINID` | `owner_admin` | Retain explicit setting | `docker-compose.example.yml`, `install.sh`, `server/config/env.js` |
| `LOGINPW` | `change_this_to_14_chars_or_more` | Retain explicit setting | `docker-compose.example.yml`, `install.sh`, `server/config/env.js`, `server/services/admin-diagnostics-service.js` |
| `OWNER_PASSWORD_MIN_LENGTH` | `14` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/config/env.js`, `server/routes/auth-routes.js`, `server/services/admin-diagnostics-service.js` |
| `USER_PASSWORD_MIN_LENGTH` | `8` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/config/env.js`, `server/services/account-service.js`, `server/services/admin-diagnostics-service.js` |
| `SESSION_STORE_SECRET` | `change_this_to_a_long_random_secret_32_chars_or_more` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/services/session-store.js` |
| `NODE_ENV` | `` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.yml`, `install.sh`, `server/config/env.js`, `server/config/origins.js`, `server/middleware/security.js`, `server/routes/auth-routes.js`, `server/services/admin-diagnostics-service.js`, `server/services/session-store.js` |
| `PORT` | `3000` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/app.js`, `server/config/env.js`, `server/node-launcher.js`, `server/services/admin-diagnostics-service.js` |
| `HOST` | `` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/node-launcher.js`, `server/services/admin-diagnostics-service.js`, `server/services/metadata-provider-runtime-utils.js` |
| `MUNLOOM_BIND_ADDRESS` | `0.0.0.0` | Retain explicit setting | `docker-compose.example.yml`, `docker-compose.yml`, `install.sh` |
| `MUNLOOM_DATA_DIR` | `/app/data` | Retain explicit setting | `Dockerfile`, `docker-compose.yml`, `docker-entrypoint.sh`, `server/config/paths.js`, `server/node-launcher.js`, `update.sh` |
| `SHUTDOWN_HTTP_DRAIN_MS` | `10000` | Compose defaults (all three examples) | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/bootstrap.js` |
| `SHUTDOWN_GRACE_MS` | `45000` | Compose defaults (all three examples) | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/bootstrap.js` |
| `DEPLOYMENT_MODE` | `direct` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/app.js`, `server/config/env.js`, `server/node-launcher.js`, `server/routes/auth-routes.js`, `server/services/admin-diagnostics-service.js`, `server/services/request-proxy-policy.js` |
| `URL` | `http://localhost:3000` | Retain explicit setting | `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/config/env.js`, `server/config/origins.js`, `server/middleware/cache-policy.js`, `server/routes/metadata-routes.js`, `server/routes/novels-image-route-handlers.js`, `server/routes/opds-routes.js`, `server/services/admin-diagnostics-service.js`, `server/services/illustrated-bundle-service.js`, `server/services/metadata-adult-classification.js`, `server/services/metadata-browser-capture-service.js`, `server/services/metadata-configurable-provider.js`, `server/services/metadata-cover-service.js`, `server/services/metadata-definition-preview.js`, `server/services/metadata-page-scope-manager.js`, `server/services/metadata-playwright-service.js`, `server/services/metadata-provider-runtime-utils.js`, `server/services/metadata-service.js`, `server/services/metadata-site-adapter-core.js`, `server/services/metadata-store-service.js`, `server/services/metadata-transport-service.js`, `server/services/opds-token-service.js`, `server/services/release-state-service.js` |
| `APP_ORIGIN` | `http://localhost:3000` | Retain explicit setting | `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/config/env.js`, `server/config/origins.js`, `server/services/admin-diagnostics-service.js` |
| `REQUIRE_STRICT_ORIGIN` | `1` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/config/origins.js`, `server/services/admin-diagnostics-service.js` |
| `TRUST_PROXY` | `` | Retain explicit setting | `server/services/request-proxy-policy.js` |
| `CLIENT_IP_HEADER` | `` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/config/env.js`, `server/services/admin-diagnostics-service.js`, `server/services/request-proxy-policy.js` |
| `TRUSTED_PROXY_CIDRS` | `127.0.0.0/8,::1/128,172.16.0.0/12` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/config/env.js`, `server/services/request-proxy-policy.js` |
| `ALLOW_CLOUDFLARE_INSIGHTS` | `0` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/config/env.js`, `server/middleware/security.js` |
| `ALLOW_BLOB_WORKER` | `0` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/config/env.js`, `server/middleware/security.js` |
| `LIBRARY_PATH` | `/absolute/path/to/novels` | Retain explicit setting | `Dockerfile`, `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `install.sh`, `server/app.js`, `server/config/env.js`, `server/node-launcher.js`, `server/services/admin-diagnostics-service.js`, `server/services/fileops-service.js`, `server/services/library-service.js` |
| `LIBRARY_MOUNT_MODE` | `ro` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `install.sh` |
| `LIBRARY_TRASH_PATH` | `` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-trash-path.js` |
| `LIBRARY_DEEP_SIGNATURE_CHECK_TTL_MS` | `30000` | server/config/env.js runtime default | `Dockerfile`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `LIBRARY_DEEP_SIGNATURE_CHECK_MAX_TTL_MS` | `300000` | server/config/env.js runtime default | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `LIBRARY_SIGNATURE_CHECK_CONCURRENCY` | `8` | server/config/env.js runtime default | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/library-service.js` |
| `LIBRARY_BUILD_SCAN_CONCURRENCY` | `4` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js`, `server/services/library-service.js` |
| `LIBRARY_FULL_SCAN_INTERVAL_MS` | `3600000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/services/library-service.js` |
| `LIBRARY_SIGNATURE_CHECK_SHARD_SIZE` | `256` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js`, `server/services/library-service.js` |
| `LIBRARY_SIGNATURE_CHECK_SHARD_MIN_INTERVAL_MS` | `100` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js`, `server/services/library-service.js` |
| `STATE_LIBRARY_ACCESS_CACHE_MAX_ENTRIES` | `8` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `STATE_LIBRARY_ACCESS_CACHE_MAX_REFS` | `240000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `STATE_LIBRARY_ACCESS_CACHE_MAX_APPROX_BYTES` | `8388608` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `PROGRESS_JOURNAL_BATCH_DELAY_MS` | `12` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/state-write-service.js` |
| `PROGRESS_JOURNAL_BATCH_MAX` | `16` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/state-write-service.js` |
| `LIBRARY_REQUEST_COLD_WAIT_MS` | `4000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/services/library-service.js` |
| `LIBRARY_CATALOG_STORAGE` | `sqlite` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/repositories/library-catalog-persistence.js` |
| `LIBRARY_CATALOG_CACHE_COMPRESSION_LEVEL` | `6` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/services/library-service.js` |
| `LIBRARY_CATALOG_CACHE_WRITE_DELAY_MS` | `5000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/services/library-service.js` |
| `LIBRARY_COLD_FAILURE_BACKOFF_BASE_MS` | `5000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/services/library-service.js` |
| `LIBRARY_COLD_FAILURE_BACKOFF_MAX_MS` | `120000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/services/library-service.js` |
| `LIBRARY_SHELF_BUILD_CONCURRENCY` | `2` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_SHELF_BUILD_MAX_PENDING` | `12` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_SHELF_SELECTION_SNAPSHOT_CACHE_MAX_REFS` | `480000` | Retain explicit setting | `server/app.js` |
| `LIBRARY_SHELF_FACET_DATASET_CACHE_MAX_REFS` | `240000` | Retain explicit setting | `server/app.js` |
| `LIBRARY_FOLDER_FACET_DATASET_CACHE_MAX_REFS` | `160000` | Retain explicit setting | `server/app.js` |
| `LIBRARY_BULK_JOURNAL_COALESCE_MS` | `1000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/library-bulk-selection-token-service.js` |
| `LIBRARY_BULK_SELECTION_MAX_BYTES` | `33554432` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/library-bulk-selection-token-service.js` |
| `LIBRARY_BULK_JOB_MAX_BYTES` | `67108864` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/library-bulk-selection-token-service.js` |
| `LIBRARY_BULK_JOURNAL_MAX_BYTES` | `268435456` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/library-bulk-selection-token-service.js` |
| `FILEOPS_MUTATION_QUEUE_MAX` | `64` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `FILEOPS_MUTATION_WAIT_TIMEOUT_MS` | `30000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `FILEOPS_MUTATION_WATCHDOG_MS` | `120000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `LIBRARY_FINGERPRINT_CONCURRENCY` | `1` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_RUST` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-fingerprint-sketch.js` |
| `LIBRARY_FINGERPRINT_QUEUE_MAX` | `512` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_BACKGROUND_BATCH` | `64` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_BACKGROUND_WALKER_ENABLED` | `1` | Retain explicit setting | `server/app.js` |
| `LIBRARY_FINGERPRINT_BACKGROUND_WALKER_START_DELAY_MS` | `20000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/app.js` |
| `LIBRARY_FINGERPRINT_BACKGROUND_WALKER_INTERVAL_MS` | `5000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/app.js` |
| `LIBRARY_FINGERPRINT_BACKGROUND_WALKER_QUEUE_TARGET` | `8` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/app.js` |
| `LIBRARY_FINGERPRINT_SLOW_IO_THRESHOLD_MS` | `250` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_VARIANT_WORKER_COUNT` | `2` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_VARIANT_WORKER_MAX_PENDING` | `8` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_VARIANT_WORKER_IDLE_TTL_MS` | `60000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_VARIANT_PACKED_TRANSFER` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-variant-presentation-async-builder.js` |
| `LIBRARY_SHELF_BITMAP_INDEX` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-shelf-facet-index.js` |
| `LIBRARY_SHELF_INVERTED_INDEX` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-shelf-search-index.js` |
| `LIBRARY_SHELF_SORT_INDEX` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-shelf-facet-index.js` |
| `LIBRARY_SHELF_RUST_BITMAP` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-shelf-bitmap.js` |
| `LIBRARY_VARIANT_SNAPSHOT_CACHE_ENABLED` | `1` | Retain explicit setting | `server/app.js` |
| `LIBRARY_VARIANT_SNAPSHOT_COMPRESSION_LEVEL` | `6` | Retain explicit setting | `server/app.js` |
| `LIBRARY_VARIANT_SNAPSHOT_WRITE_DELAY_MS` | `5000` | Retain explicit setting | `server/app.js` |
| `LIBRARY_FINGERPRINT_ENTRY_DELAY_MS` | `15000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/routes/novels-routes.js`, `server/services/library-variant-fingerprint-scheduler.js`, `server/services/library-variant-presentation-manager.js` |
| `LIBRARY_FINGERPRINT_SAMPLE_BYTES` | `131072` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_SAMPLE_CHARS` | `16000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_MAX_ENTRIES` | `100000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_FRESHNESS_MS` | `600000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_STALE_WHILE_REVALIDATE_MS` | `86400000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_REVISION_MAX_DELAY_MS` | `2000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_SHARD_COUNT` | `32` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `LIBRARY_FINGERPRINT_SQLITE` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/library-content-fingerprint-service.js` |
| `METADATA_SQLITE_SHARDS` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/metadata-store-service.js` |
| `LIBRARY_FINGERPRINT_COMPRESSION_LEVEL` | `6` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `MAX_TEXT_FILE_BYTES` | `104857600` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/routes/block-manifest-routes.js`, `server/routes/novels-routes.js`, `server/services/content-service.js`, `server/services/streaming-normalized-content-builder.js`, `server/workers/content-entry-worker.js` |
| `CONTENT_FILE_CACHE_MAX_BYTES` | `134217728` | Retain explicit setting | `server/app.js`, `server/config/env.js` |
| `CONTENT_FILE_CACHE_MAX_ENTRIES` | `16` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `CONTENT_DISK_CACHE_MIN_BYTES` | `1048576` | server/config/env.js runtime default | `Dockerfile`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/content-service.js` |
| `CONTENT_FIRST_CHUNK_WARMUP_ENABLED` | `1` | Retain explicit setting | `docker-compose.yml`, `server/app.js` |
| `CONTENT_BLOCK_RANGES_RUST` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/content-block-segmentation.js` |
| `MUNLOOM_RUST` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/content-block-segmentation.js`, `server/services/content-text-preprocessing.js`, `server/services/library-fingerprint-sketch.js` |
| `CONTENT_TEXT_RUST` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/content-text-preprocessing.js` |
| `CONTENT_PREPARE_RUST` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/content-text-preprocessing.js` |
| `CONTENT_WORKER_THREADS_ENABLED` | `1` | Retain explicit setting | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/content-service.js`, `server/services/search-performance-service.js` |
| `CONTENT_WORKER_POOL_SIZE` | `0` | server/config/env.js runtime default | `Dockerfile`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/content-service.js`, `server/services/search-performance-service.js` |
| `CONTENT_WORKER_QUEUE_MAX` | `8` | server/config/env.js runtime default | `Dockerfile`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/content-service.js` |
| `CONTENT_WORKER_IDLE_TTL_MS` | `30000` | server/config/env.js runtime default | `Dockerfile`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/content-service.js` |
| `CONTENT_MAIN_THREAD_FALLBACK_MAX_BYTES` | `1048576` | server/config/env.js runtime default | `Dockerfile`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/content-service.js` |
| `FOLDER_BLOCK_MANIFEST_RADIUS` | `5` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `TEXT_FILE_ENCODING` | `auto` | Retain explicit setting | `server/services/text-decoder-service.js` |
| `TEXT_FILE_ENCODING_CANDIDATES` | `` | Retain explicit setting | `server/services/text-decoder-service.js` |
| `TEXT_FILE_CHARDET_MIN_CONFIDENCE` | `0.6` | Retain explicit setting | `server/services/text-decoder-service.js` |
| `SEARCH_PERFORMANCE_PROFILE` | `auto` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_STORAGE_PROFILE` | `auto` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_SERVER_CORES` | `0` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_FULL_CONCURRENCY_MAX` | `0` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_LIVE_CONCURRENCY_MAX` | `0` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_MULTI_EPISODE_CONCURRENCY_MAX` | `0` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_CACHE_ONLY_CONCURRENCY` | `0` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `SEARCH_WORKER_BATCH_MAX` | `0` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/search-performance-service.js` |
| `RUNTIME_HEALTH_SAMPLE_INTERVAL_MS` | `30000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `RUNTIME_HEALTH_MAX_SAMPLES` | `240` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_AUTO_PRUNE_ENABLED` | `1` | Retain explicit setting | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_USAGE_PCT` | `85` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_TARGET_USAGE_PCT` | `80` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_MIN_FREE_MB` | `2048` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_TARGET_FREE_MB` | `4096` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_INTERVAL_MS` | `300000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_MIN_FILE_AGE_MS` | `60000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `DISK_CACHE_PRUNE_MAX_DELETE_PER_RUN` | `5000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `METADATA_FETCH_ENABLED` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js`, `server/services/metadata-service.js` |
| `METADATA_MAX_CANDIDATES` | `20000` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/metadata-startup-handoff.js` |
| `METADATA_MAX_CANDIDATES_PER_WORK` | `30` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/metadata-startup-handoff.js` |
| `METADATA_MAX_CANDIDATE_RESIDENT_BYTES` | `50331648` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/metadata-startup-handoff.js` |
| `METADATA_MAX_APPLIED_SYNOPSIS_RESIDENT_BYTES` | `25165824` | service fallback (state-write, bulk-selection, fingerprint or metadata store) | `server/services/metadata-startup-handoff.js` |
| `METADATA_CLEANUP_PLAN_CACHE_TTL_MS` | `300000` | Retain explicit setting | `server/services/metadata-startup-handoff.js` |
| `METADATA_CLEANUP_PLAN_CACHE_MAX_ENTRIES` | `4` | Retain explicit setting | `server/services/metadata-startup-handoff.js` |
| `METADATA_CLEANUP_PLAN_CACHE_MAX_REMOVAL_REFS` | `40000` | Retain explicit setting | `server/services/metadata-startup-handoff.js` |
| `METADATA_STORE_COMPRESSION_LEVEL` | `6` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/services/metadata-startup-handoff.js` |
| `METADATA_QUEUE_CONCURRENCY` | `2` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_QUEUE_MAX` | `2000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_AUTO_APPLY_THRESHOLD` | `0.95` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_REQUEST_INTERVAL_MS` | `3000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_REQUEST_TIMEOUT_MS` | `10000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_RESPONSE_MAX_BYTES` | `2097152` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_ENABLED` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_HEADLESS` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_NO_SANDBOX` | `0` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_EXECUTABLE_PATH` | `` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_TIMEOUT_MS` | `30000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_SETTLE_MS` | `900` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_PLAYWRIGHT_COLLECTOR_IDLE_TTL_MS` | `90000` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_MAX_BYTES` | `5242880` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_CACHE_MAX_BYTES` | `2147483648` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_ORPHAN_MIN_AGE_MS` | `604800000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_PRUNE_INTERVAL_MS` | `21600000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_PRUNE_MAX_DELETE_PER_RUN` | `200` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_ENABLED` | `1` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_WIDTH` | `448` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_QUALITY` | `72` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_CONCURRENCY` | `4` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_BACKGROUND_CONCURRENCY` | `2` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_MAX_PENDING` | `64` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_TIMEOUT_MS` | `10000` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_CACHE_MAX_BYTES` | `536870912` | Compose defaults (all three examples) | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_EXECUTABLE` | `convert` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml`, `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_MEMORY_LIMIT_MIB` | `128` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_MAP_LIMIT_MIB` | `256` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_DISK_LIMIT_MIB` | `512` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `METADATA_COVER_SHELF_THUMB_THREAD_LIMIT` | `1` | server/config/env.js runtime default | `server/app.js`, `server/config/env.js` |
| `CLOUDFLARE_TUNNEL_TOKEN` | `` | Retain explicit setting | `docker-compose.cloudflare-tunnel.example.yml` |
| `CONTENT_WORKER_TASK_TIMEOUT_MS` | `120000` | Retain explicit setting | `server/services/content-entry-worker-pool.js` |
| `LIBRARY_VARIANT_TASK_TIMEOUT_MS` | `120000` | Retain explicit setting | `server/services/library-variant-presentation-worker-pool.js` |
| `LIBRARY_SHELF_TASK_TIMEOUT_MS` | `180000` | Retain explicit setting | `server/routes/novels-shelf-runtime.js` |
| `RUNTIME_DATA_CLEANUP_ENABLED` | `1` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_CLEANUP_INTERVAL_MS` | `900000` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_CACHE_MAX_AGE_MS` | `2592000000` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_TEMP_MAX_AGE_MS` | `86400000` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_ORPHAN_MIN_AGE_MS` | `86400000` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_BATCH_MAX_AGE_MS` | `604800000` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_CLEANUP_MAX_ENTRIES` | `2000` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_CLEANUP_MAX_DELETE` | `100` | Retain explicit setting | `server/app.js` |
| `RUNTIME_DATA_CLEANUP_BUDGET_MS` | `2000` | Retain explicit setting | `server/app.js` |
| `RESOURCE_SCHEDULER_ENABLED` | `1` | Retain explicit setting | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
| `RESOURCE_SCHEDULER_BACKGROUND_MAX` | `0` | Retain explicit setting | `docker-compose.example.yml`, `docker-compose.yml`, `server/app.js` |
