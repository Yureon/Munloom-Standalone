# =========================================
# TXT Reader - production image
# =========================================
FROM --platform=$BUILDPLATFORM rust:1.100.0-slim-bookworm AS rust-build
WORKDIR /build
RUN rustup target add wasm32-unknown-unknown
COPY server/native ./server/native
COPY tools/build-rust-wasm.sh ./tools/build-rust-wasm.sh
RUN sh tools/build-rust-wasm.sh /out

FROM scratch AS rust-artifacts
COPY --from=rust-build /out/ /

# Isolated compiler: reuse only a receipt-verified exact source/output pair.
FROM node:24.22.3-bookworm-slim AS frontend-build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --include=dev --no-audit --no-fund
COPY tools ./tools
COPY server/version-contract.js ./server/version-contract.js
COPY public ./public
COPY frontend-build-receipt.json ./
RUN if ! node tools/frontend-build-proof.js; then npm run build:frontend; fi \
  && node tools/frontend-build-proof.js

FROM node:24.22.3-bookworm-slim

WORKDIR /app

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# Dependency metadata is copied first so application edits reuse the npm layer.
COPY --chown=node:node package.json package-lock.json ./
COPY .npmrc ./
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm ci --omit=dev --no-audit --no-fund \
  && npx playwright install --with-deps chromium \
  && apt-get update \
  && apt-get install -y --no-install-recommends imagemagick \
  && rm -rf /var/lib/apt/lists/* \
  && chmod -R a+rX /ms-playwright \
  && npm cache clean --force

# Optional isolated image engine. Opt-in requires a generated dependency lock.
ARG MUNLOOM_INSTALL_SHARP=0
COPY native-image-deps/ /opt/munloom-image/
RUN if [ "$MUNLOOM_INSTALL_SHARP" = "1" ]; then \
      test -s /opt/munloom-image/package-lock.json \
      && node /opt/munloom-image/check-lock.js \
      && SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci --prefix /opt/munloom-image --omit=dev --include=optional --no-audit --no-fund \
      && node -e "const s=require('/opt/munloom-image/node_modules/sharp');if(s.versions.sharp!==require('/opt/munloom-image/package.json').dependencies.sharp)throw Error('Unexpected Sharp version');console.log(s.versions)" \
      && npm cache clean --force; \
    fi
ENV MUNLOOM_SHARP_MODULE=/opt/munloom-image/node_modules/sharp

# Copy only files required by the production service after Chromium installation.
# Release, migration, and smoke tools stay outside the runtime image.
COPY --chown=node:node LICENSE.md NOTICE.md THIRD-PARTY-NOTICES.md ./
COPY --chown=node:node third-party ./third-party
COPY --chown=node:node server.js ./server.js
COPY --chown=node:node server ./server
COPY --from=rust-artifacts --chown=node:node /server/native/ ./server/native/
COPY --from=frontend-build --chown=node:node /app/public ./public
COPY --from=frontend-build --chown=node:node /app/frontend-build-receipt.json ./frontend-build-receipt.json
COPY --chown=node:node tools/frontend-build-proof.js ./tools/frontend-build-proof.js
# READER_RUNTIME_BUNDLE_OK: the shared verifier retains the v1207 and
# spread-illustration-size-v1208 markers and validates the entire public tree.
RUN node tools/frontend-build-proof.js --outputs-only \
  && node server/resources/bundled-site-language-packs.js --check \
  && node -e '\
    const { equal } = require("node:assert/strict"); \
    equal(require("./server/services/library-shelf-bitmap").kernelStatus(), "rust-wasm", "shelf bitmap WASM missing or invalid"); \
    equal(require("./server/services/content-text-preprocessing").prepareKernelStatus(), "rust-wasm", "fused text preparation WASM missing or invalid"); \
    const fingerprint = require("./server/services/library-fingerprint-sketch"); \
    fingerprint.buildSketch("TXT Reader fingerprint"); \
    equal(fingerprint.getSketchBackend(), "rust-wasm", "library fingerprint WASM missing or invalid");'
COPY --chown=node:node docker-entrypoint.sh /app/docker-entrypoint.sh

ENV NODE_ENV=production \
    SYSTEM_RESTART_ENABLED=1 \
    HOME=/tmp \
    PORT=3000 \
    MUNLOOM_DATA_DIR=/app/data \
    LIBRARY_PATH=/library \
    DEPLOYMENT_MODE=direct \
    REQUIRE_STRICT_ORIGIN=1 \
    ALLOW_CLOUDFLARE_INSIGHTS=0 \
    ALLOW_BLOB_WORKER=0 \
    LIBRARY_DEEP_SIGNATURE_CHECK_TTL_MS=30000 \
    CONTENT_WORKER_POOL_SIZE=0 \
    CONTENT_WORKER_QUEUE_MAX=8 \
    CONTENT_WORKER_IDLE_TTL_MS=30000 \
    CONTENT_MAIN_THREAD_FALLBACK_MAX_BYTES=1048576 \
    CONTENT_DISK_CACHE_MIN_BYTES=1048576 \
    SHUTDOWN_GRACE_MS=45000 \
    SHUTDOWN_HTTP_DRAIN_MS=10000

RUN chmod 0755 /app/docker-entrypoint.sh \
  && mkdir -p \
    /app/data \
    /app/data/user-data \
    /app/data/site-languages \
    /app/data/metadata-browser-profiles \
    /library \
  && chown -R node:node /app /library

# uid 1000 keeps compatibility with existing bind-volume deployments; gid 0
# preserves group-writable volume compatibility used by the compose file.
USER 1000:0
RUN node -e "require('./server/services/release-state-service').assertReleaseDir('./public', require('./server/version-contract').BUILD_ID, 'image package')"

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["node", "server.js"]
