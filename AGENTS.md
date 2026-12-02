# Munloom — development and release contract

Current: v1222 / 12.22.0 / rebuild-v1222. See README and docs/README.md. Consult the relevant subsystem and run the applicable tests.

## Non-negotiable invariants

- Preserve `.env`, data, user/novel IDs, bookmarks, progress, settings, source paths and direct v1167 migration. Keep `.pre-sqlite`, journal/tombstone guards, backup and rollback policies. Never replace a newer SQLite snapshot with stale gzip or require intermediate installs. Test migrations against an actual original baseline; a synthetic fixture is not equivalent.
- Preserve server/local access control, account/device isolation, CSRF/origin validation, authentication, read-only source defaults and archive path/size/CRC guards. Do not automatically weaken host security or delete data.
- Keep reader UTF-16/fileChar coordinates and exact page-boundary ownership, cancellation/revision fences, illustration placement and single/dual page behavior. Avoid unbounded work, repeated background timers and needless I/O. Report measurements and limitations, not assumed gains.
- Preserve offline cache manifests, static/dynamic dependency closure, IndexedDB compatibility, backup formats, and active preset schema validation. Keep local toolbar independent from server shelf settings; reader sharing unchanged.
- Frontend changes require real esbuild compilation, asset inventory, PWA hash/pack/sidecar regeneration and receipt verification. Never fabricate a receipt. Preserve build ID/version contract across assets. Never change version without request.
- Use install.sh for new installs only; root update.sh for existing deployments. tools/update.sh is a compatibility wrapper with historical build-only/core defaults. Maintain locks, timeouts, exit codes, backup and fail-closed gates. Keep detailed logs private and do not expose secrets. No arbitrary deletion of existing files or containers.

## Qualification and packaging

- Run targeted tests, `npm run build:frontend` in staging, `npm run check:release-regression` in staging with real Node 24/dependencies/WASM, plus Docker image/storage and browser/device tests as applicable. Record exactly what ran, skipped, or failed. Do not relax assertions to claim a pass.
- Catalog changes: run v1169 SQLite fixture and v1170 scan fixture with `TXT_READER_QA_BASELINE_ROOT` pointing to the actual v1167 source; do not label a run without that path a direct migration test.
- Keep current user-facing instructions in README and docs/INSTALL.md, UPDATE.md, USER-GUIDE.md. Retain development history outside user guides.
- Exclude live .env, data, node_modules, target, secrets and personal logs from releases.

## Public repository preparation

- Use `tools/package-distributions.py --github-candidate` for a curated release tree; review binary/third-party assets and Git history. Never claim a heuristic scan approves publication. Do not select a license, publish a registry image, enable donations or invent maintainer contact information without the owner’s decision.
- Release workflows must use a disposable runner. A mocked installer or source-only suite is not real integration qualification. Publish only the exact image qualified by the manual workflow, identified by digest, after license and privacy review.

Never overlay incompatible deployments. Preserve 0BSD for project-authored material and upstream notices. Do not promote dependency refresh candidates without real CI qualification.
