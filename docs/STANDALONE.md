# Munloom Standalone

Munloom Standalone is a static, local-first web reader for TXT, reflowable EPUB, CBZ, image-only ZIP and the supported built-in illustrated TXT ZIP format. No Munloom application server, Docker, server account or database daemon is required. Your library, reading history and settings are managed by your browser; remote storage is optional.

## Get started

1. Open the published HTTPS application at its configured path (for example, `https://yureon.github.io/Munloom-Standalone/`).
2. Use the file-add/import dialog to import a book, read a temporary file, register a connected source, or browse a remote library. Available actions depend on browser capabilities and the selected source.
3. Choose the library source in the shelf header. The ordinary library contains imported books; the combined views include connected files, device storage (OPFS), remote originals, recent remote files and saved remote indexes.
4. Choose cards, explorer or folder tree. Use search, favorites, recent reading and detailed filters to narrow the list. The author and tag sections have their own search and selected-only controls; press Apply to change the actual filters.
5. For offline use, wait until the app reports its offline resources are ready. Install it using the browser's install or Add to Home Screen option if available.

Local works can be read offline after app preparation. A registered remote original is not an offline copy. Save or import a local copy before disconnecting if offline reading is required.

## Choose how to keep a book

| Action | What is stored | When to use it |
| --- | --- | --- |
| Ordinary import | Book content in the browser's local segmented library | Regular offline reading; ordinary library management |
| Temporary reading | File or remote reading session, not a persistent book entry | Read without adding a book; reading history/preferences may remain |
| Register linked original | Read-only file handle and catalog metadata | Keep the original outside the app; browser picker support and renewed permission may be needed |
| Register remote original | Remote identity and metadata, not an offline body copy | Reopen a verified remote file without keeping a full local copy |
| Save in device storage (OPFS) | Private browser copy of the original | Keep a local original for later reading or export |

Removing a linked or remote reference does not delete the external original. Deleting a local copy removes app-managed content; read the confirmation before proceeding. If a remote or linked original changes, the reader checks its identity before reopening to protect saved positions. Register a changed original explicitly instead of forcing it to reuse the old identity.

File handles are offered only where the browser exposes the relevant picker APIs. Large disk-backed TXT and resumable downloads require writable OPFS and Web Locks. Temporary reading is not private/incognito reading. Browser storage is origin-scoped, not isolated by URL path: a dedicated origin is recommended for independent installations. Clearing site data, storage eviction or changing origins can remove or make local data inaccessible. Storage estimates and persistence requests are not guarantees; keep independent backups.

### File limits

These are implementation ceilings, not a guarantee of available device storage, successful parsing or throughput. Archive member, encoding, compression and image limits also apply. DRM/fixed-layout EPUB and arbitrary collections of multiple TXT files in a ZIP are not supported by the direct reader.

| Operation | Limit / condition |
| --- | --- |
| Direct in-memory TXT / supported archive | 32 MiB / 128 MiB |
| Supported remote disk/Range TXT | Up to 64 MiB with writable OPFS and Web Locks, where supported by the provider |
| Supported remote archive Range or disk path | Up to 1 GiB where supported; disk copy/save requires writable OPFS |
| Remote batch copy | 16 files / 128 MiB |
| WebDAV folder listing | 20,000 children / 32 MiB XML |
| Saved remote search index | Up to 5,000 rows and 4 MiB per index, with bounded traversal |

Ordinary library import has its own limits. Large local/remote disk-backed originals may need extra temporary disk space for indexing or transfer. Use split backup for large OPFS originals.

## Remote libraries

Open the remote tab in the file-import dialog, select the provider and connect. Use only trusted HTTPS endpoints and accounts with access to the intended files. The app reads source novels; backup write permissions are a separate operation.

| Provider | Connection and important restrictions |
| --- | --- |
| WebDAV | HTTPS, Basic/Bearer or anonymous where enabled. Server must permit browser CORS, including `PROPFIND` and any required request/response headers. Strong ETag and exact Range responses are required for the relevant verified reads. |
| S3 / R2 / MinIO | HTTPS endpoint, region, optional starting prefix and SigV4 credentials; use narrowly scoped credentials. Requires compatible CORS and signed request handling. |
| Google Drive | Publisher-configured OAuth and Google Picker. Choose individual files, not whole folders. The `drive.file` scope itself is not read-only, but the reader performs only selected-file GET operations. Whole-drive search/indexing and recursive folder scanning are unavailable for this connection. |
| OneDrive | Publisher-configured Microsoft SPA client, delegated `Files.Read`, PKCE and exact return URL. |
| Dropbox | Publisher-configured OAuth app key and short-lived read grant (`account_info.read`, `files.metadata.read`, `files.content.read`). Reauthorize when expired. |
| Box (Beta) | Separately issued short-lived read-only access token. No in-browser client-secret OAuth exchange or automatic refresh. Requires compatible CORS, redirect and Range responses. |

Read-only browsing, copying, registering and Range reading are available only as offered for each provider and file. Partial Range reads validate the response and revision, not the checksum of bytes that have not been read. Complete downloads verify the applicable original identity and content before registration. Some transfers can be explicitly resumed (such as supported WebDAV Basic, Dropbox and Box disk downloads); an unfinished checkpoint is not a complete book and is not part of a backup.

The app does not provide a proxy or SMB/FTP/FTPS gateway. If a native WebDAV client works but the browser fails, inspect the HTTPS certificate, unauthenticated `OPTIONS` preflight and actual CORS responses. Allow the **app origin** (scheme, hostname and port, not the app path), relevant methods and headers, and expose `ETag`/`Content-Range` where required. Configure the storage server rather than disabling browser security. A compatible origin and provider are required; not every storage service or account configuration will work.

## Backup and device sync

Open **Backups & device sync** in the library. Prefer separate backup credentials/folders rather than a reader token or an administrator key. Never put passwords, access tokens, client secrets or encryption passphrases in public deployment configuration.

| Format / action | Contents and limits |
| --- | --- |
| Ordinary backup | Imported library and related ordinary data; excludes linked and OPFS originals. |
| Portable backup (`.munloom-portable`) | Ordinary backup plus supported accessible linked/OPFS originals; up to 256 MiB total, 512 direct sources and per-format limits. |
| Split portable backup (`.munloom-set` / `.munloom-part`) | Larger libraries and supported large stored originals; up to 64 GiB, 2,048 parts, 128 MiB per part. Large originals use 16 MiB source chunks. Keep the manifest and every part. |
| Reading-state snapshot (`.munloom-reading`) | Positions, favorites and bookmarks for known works, including removal records; up to 2 MiB plaintext. No novel bodies or original-file deletion propagation. |

Remote transfer controls offer provider-specific operations, including HTTPS/SigV4, cloud backups and reading-state exchange. Manual Dropbox and Box single portable backup transfer uses a 64 MiB wire limit; use split backup for larger supported sets. Remote split restore can stage files directly on browsers with writable OPFS and Web Locks, requiring substantial extra disk space. Backups may contain plaintext unless encryption is selected; encrypted remote backups can still use local plaintext scratch for direct restore. Keep the passphrase independently. File-picker handles, temporary files and unfinished downloads are not portable. Remote references are not substitutes for a backup of original files.

For automatic reading-state exchange, use two distinct device files on the same storage and configure the own/peer mapping in reverse on the other device. Dropbox and Box use a dedicated existing folder, separate short-lived write-enabled credentials and the same encryption passphrase on both devices. Automatic exchange runs only while the shelf is active in the foreground; it is not an unattended background service. It stops or pauses when the session is no longer usable. Do not share an own-file identity across devices. An external modification or revision conflict requires review, not unconditional overwrite.

### Recover from an interrupted operation

- Authentication expired: reconnect to the same account and confirm the original file identity. For Google, use Picker to select the file again.
- Original changed or remote snapshot conflict: inspect the original/remote snapshot before proceeding. Do not force an overwrite or silently register a replacement under the old identity.
- Storage full: check the storage panel, export required backups, and explicitly remove unwanted local copies. Do not clear all site data as a first response.
- Partial restore: already committed works may remain. Resolve the error and retry with the same verified set; restore is incremental, not an all-or-nothing cross-store transaction.
- Retained download: explicitly resume the matching original or discard the incomplete checkpoint. An abandoned or corrupt checkpoint is not a readable original.

## Offline updates and languages

The PWA installs a separate integrity-checked cache for an update. Existing tabs retain their old worker until it can be replaced. Close all app tabs and reopen after the update is ready. The worker does not delete IndexedDB/OPFS user data; browser site-data clearing is a separate action. If preparation or a resource repair fails, reconnect and use the app's repair/update controls before considering any destructive browser action.

Korean and English are the default language sources. The Standalone-specific translation catalog covers 409 keys in 23 additional language packs, including the recovery messages. Shared translations are reused; this does not imply every app string or in-place language switch has been reviewed in every language. Reload the shelf after changing language if needed.

## Hosting your own static copy

Use a clean source checkout containing `tools/standalone/`. Python 3 and Node.js are required for build/qualification, but not for hosting the generated files. This target uses the source modules; no npm install, server bundle generation or Docker build is needed for the Standalone builder itself.

```sh
python3 tools/standalone/build.py --base / --output ../munloom-standalone-dist
node --experimental-vm-modules tools/standalone/check.mjs ../munloom-standalone-dist
python3 -m http.server 8080 --bind 127.0.0.1 --directory ../munloom-standalone-dist
```

Open `http://localhost:8080/` for this root-path development build. Do not open `index.html` via `file://`. Use a fresh output directory outside the repository. For a deployment at `https://example.github.io/Munloom/`, build with `--base /Munloom/` and host at that exact path, including case and trailing slash. Publish the entire generated directory, not the raw repository or `public/`. The builder does not modify the self-hosted application or its build receipt.

### Public OAuth configuration

Configure the provider applications for the actual deployment origin/path. Supply only public identifiers via environment variables (or GitHub Actions repository variables):

| Variable | Purpose |
| --- | --- |
| `MUNLOOM_GOOGLE_CLIENT_ID` | Google Web OAuth client with the actual JavaScript origin; enable Drive and Picker APIs and `drive.file`. |
| `MUNLOOM_GOOGLE_API_KEY` | Restricted browser key for Google Picker. |
| `MUNLOOM_GOOGLE_PROJECT_NUMBER` | Numeric Google Cloud project number, in the same project as the client and key. |
| `MUNLOOM_MICROSOFT_CLIENT_ID` | Microsoft SPA client; register exact `<app URL>microsoft-oauth-return.html`. |
| `MUNLOOM_DROPBOX_APP_KEY` | Dropbox app key; enable the reader scopes above and register exact `<app URL>dropbox-oauth-return.html`. |

Credentials for backup operations are entered by the user separately. Interactive grants are short-lived. Existing optional, explicitly enabled encrypted session recovery is separate from ordinary connection profiles; never add secrets to the static assets.

For GitHub Pages, configure Pages to use GitHub Actions. Run **Standalone PWA** on the default branch with `publish` enabled. Leave `base` blank for the repository-derived path (or set the intended path explicitly). The workflow publishes only after its static, browser and deployment-path checks pass. Actual provider authorization, CORS, mobile browser behavior and device storage availability must still be checked for the intended deployment.

For a dedicated Cloudflare Workers Static Assets deployment, see [Cloudflare deployment](STANDALONE-CLOUDFLARE.md). It uses the same static app with a root build and does not require a Worker runtime or a backend.

## Development and qualification

- Build adapter checks: `python3 -B tools/standalone/build-contract-smoke.py`.
- Run the complete source suite: `python3 -u tools/standalone/ci-suite.py qa /path/to/qa-build` (build with `--base /munloom-qa/`), and `release /path/to/deployment-build` for the release path.
- See [performance validation](validation/STANDALONE-PERFORMANCE.md) for reproducible comparisons and [historical development notes](STANDALONE-HISTORY.md) for earlier implementation details. Historical instructions are not the current user guide.
