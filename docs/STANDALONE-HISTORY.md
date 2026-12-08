# Munloom Standalone

A static PWA target built from the same v1222 sources as the self-hosted server. No Node.js application server, accounts, database daemon or Docker is required at runtime. The existing Server Edition and its checked-in public assets are unchanged. The builder applies adapters only to generated static files.

## Quick reference

| Operation | Current limit / requirement |
|---|---|
| WebDAV folder listing | 20,000 children; 32 MiB XML; large lists virtualized |
| WebDAV range read, original registration, disk copy and OPFS save | TXT up to 64 MiB (writable OPFS + Web Locks for large TXT); supported EPUB/CBZ/ZIP up to 1 GiB (disk save/copy requires writable OPFS) |
| In-memory remote downloads | TXT 32 MiB, supported archives 128 MiB; batch copy 16 files / 128 MiB |
| Large OPFS originals | Use split portable backup (16 MiB source chunks), or export the original separately |
| Retained downloads | One per origin, named WebDAV Basic account, writable OPFS and Web Locks; manually resume the same file |

New OPFS records retain the raw-byte SHA-256 independently of the normalized TXT coordinate hash. Backup export rejects a changed stored original when this proof exists. Older records without a raw proof remain readable and exportable using the previous content-hash checks. Backups do not contain in-progress download chunks.

## File access and storage

- Host the generated directory at its exact configured HTTPS path (localhost works for development). Do not open `index.html` with `file://`.
- Use the ordinary local library to import files. **Import TXT and read** adds a copy to the existing IndexedDB segmented library and opens the common reader. Ordinary import remains the path for larger files and supported document types outside the direct-reader scope.
- **Temporary file (no file saved)** is available directly in the shelf quick actions. **Connected library & storage** manages linked files/folders and optional OPFS storage. Direct formats: TXT (32 MiB raw limit), reflowable EPUB, CBZ, image-only ZIP and the builtin Novelpia illustrated TXT ZIP (128 MiB raw archive limit). Arbitrary ZIP containing multiple TXT files is not supported by this route. DRM/fixed-layout EPUB, unsupported compression or raster formats and oversized members remain rejected by the existing parsers. EPUB uses the existing bounded text and image extraction; comic and illustrated ZIP assets are read on demand. Temporary reading keeps the selected File in the owning shelf/iframe only, without a permanent book payload or catalog entry. It can still leave reading state/preferences; it is not a private mode.
- Where `showOpenFilePicker()` / `showDirectoryPicker()` are exposed, save read-only handles in the separate IndexedDB source catalog. Folder traversal is on demand and bounded. Expired permission requires a user gesture. Linked files have no persistent body copy; TXT identity uses normalized text SHA-256, archives use SHA-256 of the complete original bytes. A different content hash is rejected to avoid stale reading coordinates. Removing a link never deletes the external file. The independent source-name search uses a local snapshot while the panel is open, with NFKC normalization, multiple search terms and 50 entries per page. Refresh list or reopen the panel to reload changes from other tabs; typing and pagination do not requery IndexedDB. The list and its snapshot are released when the panel closes; the new Search all libraries panel searches ordinary, registered linked and OPFS book headers plus recent remote book names, saved profile labels and paths together, with 100 results per page. A remote result opens the reconnect dialog; credentials must still be supplied and a fresh listing must locate the file. It does not scan unregistered folder contents, recursively query remote storage, or search full novel text.
- Where OPFS and `createWritable()` are available, store originals in an origin-private vault. New records use distinct random physical names; prior vault records remain readable. Publish catalog only after the file closes successfully. Failed catalog writes attempt cleanup without deleting existing records. A crash can leave an orphan. On browsers with Web Locks, opening Connected library & storage removes tracked, unregistered interrupted writes when no tracked write is active; legacy unmarked files are preserved. Export an original individually, copy into the ordinary shelf, or use the portable backup below.
- The storage panel shows origin-wide quota estimates and requests persistence when supported. This is neither disk-free space nor a guarantee of retention. All browser data is subject to site-data deletion. A separate origin is recommended: IndexedDB and localStorage are origin-scoped, not path-scoped.

## Backups and synchronization

Open **Backups & device sync** to load the backup controls, grouped into local backups, remote backups and device sync. Reading-state-only sync is listed before full device snapshots. The app loads these tools on first use and mounts them once per shelf document; collapsing the group does not stop active work. The offline manifest still includes all modules, so the tools can be opened offline after app preparation succeeds. If loading fails, finish any active work and reopen the app online.

**Ordinary backup:** Existing multivolume backup/restore remains available. Optional manual WebDAV transfer uses an external HTTPS `.txtreader-backup` file URL, 128 MiB maximum, no credentials in URL, query, redirects or cookies. Username/app password is not persisted. New uploads use `If-None-Match: *`. GET verifies SHA-256 and can explicitly merge missing ordinary data. External and OPFS originals are excluded from the ordinary backup.

**Portable backup:** Export one `.munloom-portable` file containing the ordinary single-volume backup and accessible linked/OPFS originals with stable source IDs. Limit: 256 MiB total, 128 MiB ordinary backup, 512 direct sources, and per-format limits. Original bytes and envelope SHA-256 are verified. Permission handles and unenumerated folder contents are not portable; temporary files are excluded. Restored direct originals go to OPFS with the same source IDs; matching existing originals are skipped, conflicting IDs or bytes are refused. Missing ordinary books and reading records, including missing direct-source progress/bookmarks for restored IDs, are merged without deliberately replacing existing records. Ordinary backup schema validation is performed by the existing restore engine. Separate source and ordinary databases cannot be committed in one transaction; a partial restore can leave completed additions. Retry the same file after resolving errors; the original and existing entries are preserved. OPFS write support is required for new direct originals. An inaccessible linked file causes export to fail rather than silently omit it. The split backup path below supports larger ordinary libraries.

**Split portable backup:** The new `.munloom-set` manifest and numbered `.munloom-part` files combine the staged ordinary multivolume backup with accessible linked/OPFS originals. Save each part individually and keep the manifest emitted last. Restore by selecting every file in the same set, in any order. Maximum 2048 parts, 64 GiB total, 128 MiB per part (ordinary direct TXT originals up to 32 MiB; large registered OPFS TXT up to 64 MiB uses source chunks). These are format guards, not guaranteed device capacity. Registered large OPFS TXT (over 32 MiB and up to 64 MiB) and archives (over 128 MiB and up to 1 GiB) use consecutive 16 MiB source chunks with individual and full-original SHA-256 validation. Older clients reject these new chunk descriptors; restore with a compatible build. The single-file portable backup limit is unchanged. Each part and the manifest are SHA-256 checked; ordinary parts are joined and their complete checksum checked before source additions. Source identity and collisions are validated before writes. Full ordinary schema validation still occurs in the existing restore engine; cross-store restore remains non-atomic, with retryable additions. No persistent full archive is assembled during export; each part is materialized separately, and the existing staged ordinary export owns temporary storage until completion/cancel. Actual browser download behavior, large-library stress and mobile quota need device QA.

**Optional device snapshot sync:** Each of two devices uses a different `.munloom-portable` URL on the same external HTTPS storage origin; configure its own and peer file explicitly. After consent, the visible shelf exchanges snapshots at start, on demand and every 15 minutes. It pauses on hidden/offline state and stops on navigation; credentials are held only in the current page session. Maximum snapshot is 64 MiB. On initial connection it merges the existing own snapshot (if present), then imports missing data from the peer and conditionally publishes its own snapshot. It skips unchanged snapshots/peer transfers using a strong ETag and digest; a changed own remote file or a 409/412 stops the session. CORS must permit GET/PUT, Authorization, Content-Type, If-Match and If-None-Match, and expose ETag on GET and successful PUT. The server must actually enforce preconditions. No background sync during reading. The default remains additive; a deleted book can reappear if present in a peer snapshot. Optional reading-state mode must be enabled on both devices (use fresh remote URLs when upgrading from an old peer without a ledger). It captures bookmark/favorite changes and explicit removals as bounded Lamport-clock operations in a persistent per-origin device ledger, exchanges the ledger in the verified portable header, and applies it in the ordinary restore transaction. Higher logical clock wins, device ID breaks ties deterministically; this is not a guarantee of wall-clock latest edit. Tombstones are retained; at 4096 entries or 512 KiB of ledger JSON the feature fails closed. Existing reading progress is merged with the common freshness algorithm for known identities, not deleted. Book files, source links, tags and book metadata changes/deletions are not synchronized. The optional mode does not restore the device’s own old remote snapshot at startup, so the consent explicitly permits conditional replacement. Existing full snapshots and 64 MiB limit still apply. Real browser and independent-device convergence are not qualified.

**Reading-state-only sync (stage 11):** In Backups & device sync, select **Reading-state sync only**. Use two different `.munloom-reading` HTTPS URLs on the same storage origin (one per device). This format contains only registered-book reading progress and bookmark/favorite operations, including tombstones, with a versioned header and SHA-256 integrity footer. It never reads or sends book payloads, images, source-file handles, connection profiles or explicit authentication fields. Reading titles and device names in the existing progress records remain private metadata. Maximum wire size 2 MiB including optional AES-GCM envelope; ledger limits remain 4096 rows / 512 KiB. Basic, Bearer and S3 SigV4 are supported under the same conditional-write/CORS requirements as full snapshots. The visible shelf syncs at start, on demand, and every 60 seconds; pauses while hidden, offline or a dialog is open, and stops on navigation. Do not use the same file URLs as full snapshots. Only one sync session can be active in a shelf page. Each session restores its own previously published reading state if present, then imports peer state; it skips unchanged uploads using the plaintext digest and conditional GETs with ETag. When the registered identity set changes, the peer is fetched again even if its ETag is unchanged. Only matching known ordinary, linked, OPFS and registered remote IDs are merged. The existing progress freshness algorithm is reused (device clock/timestamp behavior, including equal-time ambiguity, is unchanged); bookmark/favorite removals use the existing logical ledger. Canonical reading state and favorite projection are written in the existing reading transaction. The separate progress DB is read and merged, not rewritten by this feature. No work metadata, source deletion, connection profile synchronization or background/reader-time sync is provided. Actual two-device/browser verification and real storage interoperability remain pending. Use the same reading mode and revision on both devices and import connection metadata separately as needed.

**Transport alternatives:** Manual ordinary backup and automatic two-peer snapshots accept generic HTTPS GET/PUT with Basic, Bearer or S3 SigV4 authentication. S3 uses explicit object URLs, region, access key, secret key and optional temporary session token. No provider secrets are bundled or persisted. SMB/NFS/SFTP still require an OS-mounted folder supported by the browser picker or an HTTPS gateway. Backup transfers do not list or delete files. The separate read-only remote library can list selected WebDAV folders and S3 prefixes.

### S3-compatible storage (AWS S3, R2, MinIO)

Choose `S3 / R2 / MinIO (SigV4)` in the HTTPS backup or device snapshot panel. Use a dedicated, minimally privileged credential; prefer short-lived credentials. Never use a cloud root/admin key. The app signs the body hash, region, host, date and conditional write headers with WebCrypto. It sends HTTPS requests directly from the browser; it does not require a Munloom server. Examples (replace the placeholders):

- AWS: `https://my-bucket.s3.us-east-1.amazonaws.com/munloom/device-a.munloom-portable`, region `us-east-1`.
- R2: `https://ACCOUNT_ID.r2.cloudflarestorage.com/my-bucket/munloom/device-a.munloom-portable`, region `auto`.
- MinIO: `https://s3.example.net/my-bucket/munloom/device-a.munloom-portable`, configured region.

Use `.txtreader-backup` for the ordinary manual transfer and `.munloom-portable` for snapshots. Both snapshot URLs must share an origin and be different. Use canonical percent-encoded object paths (ASCII safe names recommended). No query, URL credentials, redirects, empty path segments or encoded slash. An incorrect region, time skew, unsupported signature or CORS causes failure, not a weaker authentication fallback. A missing S3 object may return 403 instead of 404 if the credential lacks bucket listing permission. The sync engine stops on 403; provision the object safely first or configure minimal necessary bucket permissions. Do not grant broad permissions merely to bypass this check.

Example AWS S3 CORS rule, with your actual PWA origin (not a path):

```json
[{"AllowedOrigins":["https://example.github.io"],"AllowedMethods":["GET","PUT"],"AllowedHeaders":["Authorization","Content-Type","If-Match","If-None-Match","Range","x-amz-date","x-amz-content-sha256","x-amz-security-token"],"ExposeHeaders":["ETag","Content-Range","Content-Encoding"],"MaxAgeSeconds":300}]
```

Configure equivalent CORS on R2/MinIO. Require atomic `If-None-Match: *` for new objects and `If-Match` for snapshot updates, and a strong exposed ETag on successful GET/PUT. Provider setup varies. The AWS published SigV4 example and mock conditional transport are tested; no live AWS, R2 or MinIO account is qualified.

### Read-only remote library (WebDAV / S3-compatible)

Select **Browse remote library** in the Standalone shelf. Choose WebDAV Basic (or anonymous), WebDAV Bearer, or S3 SigV4. Enter the provider-specific external HTTPS collection or bucket root URL. A missing final slash is normalized locally for remote library connections, including an optional S3 starting prefix. Low-level backup object URL validation is unchanged. Explicit consent is required before the first network request. Examples:

- WebDAV: `https://nas.example.net/dav/novels/` (use a dedicated read-only account).
- AWS: `https://my-bucket.s3.us-east-1.amazonaws.com/`, region `us-east-1`, prefix `novels/`.
- R2: `https://ACCOUNT_ID.r2.cloudflarestorage.com/my-bucket/`, region `auto`, prefix `novels/`.
- MinIO: `https://s3.example.net/my-bucket/`, configured region, optional prefix.

WebDAV uses `PROPFIND Depth: 1` and accepts successful `resourcetype`, `getcontentlength` and `getetag` properties. S3 uses signed `ListObjectsV2`, `delimiter=/`, `encoding-type=url`, 200 keys per page, and continuation tokens. Both expose immediate child folders only, without recursive scanning. WebDAV has no standard paging in this implementation; the response is limited to 32 MiB and 20,000 children (plus the collection response). The connected explorer displays at most 160 entries per local page or virtual window; local scrolling and paging do not issue another PROPFIND. S3 responses are limited to 4 MiB. Navigate up, refresh, or fetch the next S3 page. Unsupported file types are hidden; unsupported key paths (empty segments, dot segments, encoded separators) are not accessed. The configured root/prefix is the navigation boundary; response links outside the active folder or origin are excluded.

**Synology behind a reverse proxy (Nginx Proxy Manager / Cloudflare):** a native WebDAV client can work while a browser fails. Test an unauthenticated OPTIONS request with Origin, Access-Control-Request-Method: PROPFIND and Access-Control-Request-Headers: authorization,content-type,depth. It must return a successful CORS response without a Basic challenge. Then test an authenticated PROPFIND Depth: 1; its 207 response must also include the allowed Origin. Configure CORS on the WebDAV proxy, not the Pages host. Allow only your actual Pages origin; keep Synology authorization on GET/HEAD/PROPFIND. Expose ETag and Content-Range, and allow Authorization, Content-Type, Depth, If-Match and Range. Nginx `add_header` inheritance can leave the actual proxied response without CORS headers; in NPM installations with Headers More, `more_set_headers` can be used instead (verify both OPTIONS and actual responses, avoid duplicate headers). Disable caching and content transformation for private ranged resources. Do not allow arbitrary origins or remove file authentication. The range server must return exact 206, Content-Range and strong ETag.

The connected file pane expands to most of the dialog height, with folder-first sorting, filename/size/actions, local filename filtering as you type (the subfolder search button still runs a bounded recursive scan), and local paging without extra network requests. Batch selection remains capped at 16 files / 128 MiB.

**Temporary read (full download)** downloads only the selected file, verifies the listing's strong ETag using `If-Match` plus exact response ETag and size, hashes the original bytes, and opens the common reader with a deterministic local ID. The ID hashes the canonical resource URL, original SHA-256, size, and reading-profile namespace. The same unchanged file opened the same way resumes its existing local reading state; changed bytes receive a different ID even if the server incorrectly reuses the ETag. Full download supports the previous direct formats (TXT 32 MiB, EPUB/CBZ/supported ZIP 128 MiB). The original is not stored persistently. **Copy to local library** remains the path for offline access and ordinary catalog/backup operations. No automatic migration of old random temporary IDs is possible.

**Read archive by range** is an opt-in alternative for CBZ, image-only ZIP the built-in Novelpia illustrated TXT ZIP and reflowable EPUB. For CBZ and image ZIP, the existing ZIP parser reads the tail and central directory through the range adapter, and retrieves image headers and compressed image members on demand. Illustrated TXT ZIP reads the complete text and JSON placement manifest first, then fetches referenced image members only when requested by the existing reader (including measurement). Oversized text-member byte ranges are split into requests of at most 24 MiB; parser CRC checks still apply to the complete entry. ZIP path/size/CRC and raster size guards remain in the existing parser. The revision ID hashes the canonical URL, strong ETag, size, and profile; this is a revision identity, not a full-content hash, and differs from the full-download ID. Continue in the same mode for resume. Changes to the ETag or size create a new revision; server compliance with strong ETags is required. A connection is retained in the owning shelf only during this reader session, and is released on close/pagehide. The reader receives a capability scoped to one selected file, not authentication data. The remote shelf cannot navigate while the capability is active. At most two active range operations and 32 queued operations (cancelled requests leave the queue), 24 MiB per range, 60 seconds per operation including retries and 4 MiB/64 entries in a small in-memory range cache. For WebDAV, range-only archive reading supports up to 1 GiB (CBZ, supported ZIP and EPUB); the original format-specific member, inflated text, image and directory limits still apply. In-memory full downloads and batch copies remain capped at the original limits. A single WebDAV archive may also be saved to OPFS or copied to the ordinary library through the disk transfer described below. TXT in-memory full downloads remain capped at 32 MiB. On browsers with writable OPFS and Web Locks, WebDAV TXT range reading, original registration, OPFS storage and single-file ordinary shelf copy support up to 64 MiB. Other provider listing limits are unchanged. The range-byte cache and connection are not persisted. The optional TXT decoded-text cache described below is separate. No full archive fallback is automatic; if Range is unsupported, reconnect and explicitly use full download when the file is within its full-download limit. Do not enable compression on ranged archive responses.

Both modes use the common local reading progress and bookmark identity. The close button attempts an immediate progress save and waits up to five seconds for confirmation; if saving cannot be confirmed, the user can keep the reader open or close anyway. Tab destruction, process eviction, storage quota and OS/browser lifecycle can still prevent a last-position save. The profile field is optional; a WebDAV Basic username is the default namespace if omitted. Use different explicit profile labels for separate accounts sharing a URL; keep a chosen label unchanged across reconnects and credential rotation. Raw paths and credentials are not stored by this identity mechanism; the normal reading record can contain the book title and local ID. Remote items are not persistent catalog entries, and cross-device sync/portable backup of their reading records is not qualified. A remote book cannot be reopened without reconnecting; no persistent remote credentials or offline source body are created. No remote file creation, overwrite or deletion occurs in this panel. The existing backup and sync panels remain separate.

**EPUB range reading** uses the existing bounded EPUB extractor over the revision-pinned ZIP byte source. It retrieves the central directory and required mimetype, container, package, spine and navigation members. Text-bearing sections register bounded illustration descriptors and load raster bytes only when the common reader requests an image (including measurement/prefetch). Unreferenced files, fonts and unused cover assets are not fetched. Image-only sections validate their images at initialization because their inclusion changes text/heading coordinates. A corrupt or unavailable image-only member aborts initialization; a failed deferred image read rejects at the point of use. The existing CRC, image type/size limits, DRM and reflowable-only rules remain. Body text is still extracted completely before reading. Valid EPUB text and placement parity is tested; malformed images in text-bearing sections can retain reserved illustration slots rather than being dropped during extraction. Range revision identity is unchanged for existing valid EPUBs. Full-download/import behavior is unchanged. Actual browser rendering, pagination and network timing remain unqualified.

**Saved connections and recent remote books:** explicitly save a named profile in the remote-library dialog. The profile stores provider, root URL, prefix, region and optional reading namespace in a base-path-specific localStorage entry. Usernames, passwords, access keys, session tokens, OAuth tokens and encryption passphrases are not serialized. Save only trusted endpoint paths and non-secret profile labels/namespaces. Up to 64 profiles and 100 recent opens (20 shown) are retained on this browser; recent records include file names, path/IDs, mode and revision token. They are not part of ordinary/portable backups or automatic profile synchronization. Selecting a recent item fills the saved profile; enter credentials and connect again to reopen. A fresh authenticated listing must rediscover every folder/file (maximum 64 listing pages and 32 stored folder levels); no saved URL is fetched directly. Changed revision/account requires confirmation to open with a new ID. A missing/moved file or too many pages requires manual navigation. Editing a profile's connection identity clears its recent paths; renaming preserves them. Delete the profile or individual recent records to remove metadata; reading state is retained. Browser storage loss can erase profiles. Recent records are written when the reader is opened, not proof of successful rendering. Multiple tabs can race on localStorage updates; no multi-tab transaction or automatic cross-device profile sync is provided.

**Connection settings transfer (stage 10):** Open the remote-library dialog → Transfer connection settings. Export a `.munloom-connections` JSON file; optionally include recent remote books (unchecked by default). The export contains only whitelisted connection metadata and selected recent paths/tokens, not explicit credential fields or book content. Names, URLs, paths and namespaces are private metadata and the file is not encrypted. Import only a file you trust; maximum 2 MiB, 64 profiles and 100 recent items. The importer validates the entire file, rejects malformed/oversized inputs and conflicting profile IDs before any write, preserves existing labels and recent revisions, and adds only missing items in one localStorage write. It does not connect to the imported endpoint automatically. Use the same reading namespace/account and file revision/mode on both devices.

**Connection settings sync (stage 12):** In Backups & device sync, select Connection settings sync. Use two distinct HTTPS URLs ending in `.munloom-profile-sync`, one per device, on the same origin. The exchange runs while the shelf is visible at start, manually, and every 60 seconds. It shares whitelisted connection profiles and optionally recent remote paths/IDs (unchecked by default), not book files or authentication fields. AES-GCM encryption is mandatory; use the same independent passphrase on both devices. The 2 MiB wire cap includes encryption overhead. Conditional GET/PUT and strong ETags are required, with the existing Basic/Bearer/SigV4 transports. Imports add missing profiles only; conflicting IDs/connection targets stop the exchange without overwriting existing profiles. Existing names and recent revisions win, and local edits/deletions are not propagated: deleting an entry locally may cause it to reappear from an old snapshot. Clear/replace peer snapshots explicitly when retiring a connection. Profile synchronization does not connect automatically to imported endpoints. Explicit authentication and consent remain required. Only one sync mode is active per shelf page; profile and reading-state exchange run in separate sessions, not concurrently. No cross-tab coordination beyond existing storage behavior; avoid simultaneous profile editing/import on multiple tabs. Live service and multi-device behavior are unqualified.

**Bounded remote filename search (stage 12):** After connecting, enter a filename query and choose Search subfolders. Traversal starts at the configured connection root, follows only authenticated listing entries, and requests metadata only. Matches use NFKC normalization and case-insensitive substring matching of all whitespace-separated terms. Limits: 128 listing requests including route replay, depth 12, 256 queued/discovered folders, 100 result rows. Partial results are labeled when a limit is reached. Search is cancellable and never creates a durable full catalog. Selecting Go to folder revalidates the route in fresh authenticated listings and displays the page containing the match; a missing item fails closed. Connection root returns to the configured root. WebDAV, S3 and existing Google/OneDrive list adapters implement explicit root reset. This is bounded live traversal, not a complete large-NAS index; no full-text search or remote payload download occurs.

**Remote reading-state exchange:** In the existing optional reading-state sync mode, registered remote IDs from the receiving device's recent list are included in the allowlist for bookmark/favorite operations and progress freshness merge. The remote snapshot cannot supply new allowed IDs. Transfer trusted connection settings *with recent books* or open the same remote revision on both devices before starting the exchange. The generated reader API now returns the matching stored progress slice to the common lazy hydration path. This extends the existing snapshot transfer, not a separate real-time protocol: ordinary/portable snapshot limits and encryption settings remain unchanged. The ordinary read-data cleanup preview recognizes registered remote, linked and OPFS identities, with rechecks before applying; separate databases cannot provide an atomic cross-store cleanup transaction. Removing/evicting the last recent reference can make a remote ID ineligible for later sync or cleanup protection. Browser/device integration is pending.

**Shelf layout:** Common file import, folder and remote browsing actions appear together. Connected storage and unified search remain available; backup and synchronization controls are grouped under a separate collapsed section. The UI uses existing translation fallbacks; new strings are not fully translated across all language packs.

**Google Drive and OneDrive read-only browsing (preview):** select the provider in the same remote library dialog and enter a separately issued OAuth access token in the secret field. Optional Microsoft SPA sign-in and Google Identity Services authorization are described below; manually issued tokens remain supported. No token refresh or cloud automatic synchronization. Google uses My Drive root, `files.list` with parent filter and `files.get?alt=media`; OneDrive uses the signed-in user's drive root, Graph child listings and provider-issued download URLs. Page navigation uses the provider cursor, and returned file/folder parents must match the current folder. Shared drives, shortcuts, remote items, native Google Docs, unsupported file types and path/host mismatches are excluded. Full file reads use the same direct format size limits; version/ETag, parent, name and size are checked before and after transfer; Google SHA-256 is checked if supplied. The downloaded bytes are hashed to construct a stable reader ID scoped to provider root/drive and reading namespace. This is a before/after revision check, not a server-enforced If-Match byte stream. OneDrive's preauthenticated URL is used without the OAuth header; foreign hosts and redirects are refused, and tokens are session-only. Range streaming is disabled for these providers; use full download or import to local shelf. Provider API permissions and CORS must permit the operations; actual accounts and host variations have not been qualified. The provider-specific backup panels remain separate.

**Read in text blocks (TXT)** performs a complete sequential scan of the selected remote TXT in 256 KiB byte ranges with the same strict encoding detection (UTF-8, UTF-16 BOM, EUC-KR fallback), BOM and CRLF normalization, and SHA-256 of normalized text as ordinary direct reading. The common 24,000-character chunk policy and UTF-16 block offsets are generated incrementally from 64 Ki UTF-16 code-unit segments. Those decoded segments remain in memory for the reader session; no full joined string or persistent original is required. Chapter scans and subsequent page reads use those segments without new network requests. The canonical manifest is only published after the complete scan validates; this is **not** lazy network seeking or first-page-before-full-scan. A slow network or many range requests may make initial opening slower than full download. UTF-8 decoding failure can require another scan as EUC-KR; non-encoding transport failures are not retried as another encoding. The ordinary in-memory raw TXT limit remains 32 MiB. WebDAV TXT over 32 MiB and up to 64 MiB can be read on browsers with OPFS writable handles and Web Locks. Normalized UTF-16 code units are written to a private, tracked scratch file in at most 512 KiB writes using one bounded staging buffer per scan, with bounded asynchronous reads of at most 65,536 code units. The full scan and manifest are still required before reading; the early preview, decoded cache and raw checkpoints are disabled for this path. The manifest remains in memory and is capped at 500,000 blocks. A storage estimate of twice the raw size is checked when available. The scratch file is not a registered source or an offline copy; the existing staging lock protects it during the reader lease, disposal removes it, and tracked orphan recovery handles interrupted sessions. No increased limit for full download, copy, registration, backup or other providers is implied. Range and full-download IDs remain distinct. Use the same reader mode and profile to resume. For stored large TXT, the original-byte SHA-256 and normalized-text SHA-256 are computed from the same ordered scan; both expected hashes are checked before returning the reader or a registration proof. Encoding fallback starts a new scan and a new private scratch writer.

**Optional remote TXT cache (stage 11):** Disabled by default. Enable the explicit plaintext cache checkbox in Connected library & storage only on a trusted device. Stores normalized UTF-16 text segments and a SHA-256 checksum in a separate origin-wide IndexedDB; not included in ordinary or portable backups. Maximum four entries and 64 MiB estimated UTF-16 payload, with a 48 MiB single-entry cache cap (actual browser overhead can be higher). Cache key uses the revision-specific remote ID, including reading namespace and mode. Cache hits rebuild and verify the canonical chunk index and text checksum, then obtain a fresh revision-pinned Range probe of up to four bytes before allowing reading. An incompatible or changed server response fails closed. Corrupt cached data is discarded and rescanned. Cache errors fall back to normal scanning; cache clearing disables storage and removes entries. LRU eviction applies to successful writes and hits. Disabling clears the persistent cache, but an already open reader can retain its in-memory text until closed. This does not provide offline access, access without authorization, first-page-before-scan on a cold miss, or a persistent raw-byte seek index. It relies on the server's strong ETag contract, and cache integrity checking is not encryption. Site data deletion also removes the cache. The setting and store are origin-scoped, so different paths on the same origin share them.

**Raw TXT resume checkpoint (stage 12):** Enabling the same plaintext TXT cache also permits one additional raw checkpoint of at most 32 MiB, stored in a separate origin-wide IndexedDB. Complete verified 256 KiB range blocks (including a shorter final block) are written individually. If the scan is interrupted, reopening the same remote revision and namespace with the same cache generation first makes a live Range probe, then validates the saved block length and SHA-256 before using each block. Corrupt or missing blocks are fetched again. A different revision/job replaces the previous checkpoint; a completed scan removes its checkpoint, even if the decoded-cache write subsequently fails. Cache disable/clear removes both stores and blocks new writes by older cache generations. The raw bytes are plaintext; maximum estimated payload across both caches is 96 MiB plus storage overhead. This does not resume arbitrary archives, cloud downloads without Range, uploads or background transfers; it does not serialize decoder state or make a cold TXT readable before full index creation. Scanning still rebuilds the canonical UTF-16 index across the complete text. Browser crash recovery and multi-device behavior are not qualified.

CORS must allow the actual PWA origin, not a path. For WebDAV permit `PROPFIND`, `GET`, `Depth`, `Content-Type`, `Authorization`, `If-Match` and `Range`; expose `ETag`, `Content-Range` and `Content-Encoding`. For S3, use the rule above with GET and the signing/conditional/range headers; give only the bucket listing permission scoped to the intended prefix and object read permission. Every range response must be HTTP 206 with the exact requested `Content-Range`, total length, strong ETag and byte length, with no content encoding other than identity. Invalid revision, range or length responses abort the source; subsequent reads require reopening. Transient network TypeError failures (including interrupted response body) or HTTP 408/429/500/502/503/504 are retried up to twice with 250/500 ms backoff, honoring exposed Retry-After up to five seconds. Longer Retry-After stops that operation. Transient failure exhaustion leaves the source open; no partial range is published. Cancellation and the original 60-second total operation deadline remain in force. Writes, listing and full-file downloads are not retried by this path. This is retry of an individual range, not persistent transfer resumption across sessions. HTTP 200 is not accepted as range data, nor is HTTP 412. HTTP, redirects, URL credentials and URL query strings on configured roots are rejected; only internally constructed S3 list query parameters are permitted. Remote authentication headers are not forwarded to other origins. Use trusted origins and least privilege. An incompatible server fails closed; live-provider qualification remains pending. True on-demand TXT byte seeking and resume across different remote revisions are not included in this stage.

### Persistent remote search index (optional)

Save a connection profile with a nonempty, distinct reading namespace for each account, connect, and explicitly choose **Build search index**. The index is metadata only: filenames, paths, opaque file/folder IDs, size and readability. No credential or novel payload is stored. Limits: 256 listing requests, 512 folders, depth 12, 5,000 files, 4 MiB per index; up to eight indexes per origin (32 MiB serialized-data ceiling, excluding database overhead). A limit produces a partial index. Failed/cancelled builds before commit preserve the previous index. Search the saved index only after connecting with the matching saved profile and confirming display; it needs no extra listing request. Results are stale hints, not a live catalog. Clicking a result performs fresh bounded navigation; saved paths never directly grant access. Profile identity changes invalidate the old index; removal attempts cleanup, and **Clear saved search indexes** explicitly clears all indexes for this deployment path. Indexes are plaintext and not included in backup/profile sync. The scope is user-assigned, not cryptographic account verification: do not reuse a reading profile across accounts or on an untrusted shared device. Browser storage can be evicted. Full recursive indexing beyond the stated bounds is not implemented.

### Microsoft OneDrive authorization (optional development preview)

Microsoft's SPA authorization-code flow with PKCE S256 is available in the remote-library dialog for OneDrive only. Register your own Microsoft Entra application supporting the intended accounts and configure the **Single-page application** redirect URI for the deployment (exact deployment path, e.g. `https://example.github.io/Munloom/microsoft-oauth-return.html`). Grant delegated Microsoft Graph `Files.Read`. The publisher configures the public application/client ID (not a client secret); users choose **Connect Microsoft account**, and complete consent in the popup. The code is exchanged against the fixed Microsoft token endpoint with PKCE; callback origin, popup window and state must match. The callback clears its URL query before returning. The access token is held in the current dialog and is passed to the read-only connection automatically on successful consent. No client secret, refresh token request, automatic renewal or token persistence. Use a fresh sign-in on expiry. Popup blocking, opener isolation, enterprise consent policies, or mobile PWA window handling may prevent this flow; manual token entry remains available. The returned token is read-only and cannot be assumed to work for cloud backup uploads. Node tests cover the protocol parameters and a mocked token response; the browser test covers the local return page and real IndexedDB, not live Microsoft login.

Google's browser-only authorization generally uses Google Identity Services. Its external script and provider setup require separate CSP and security review; the dedicated authorization page loads GIS with a scoped CSP. Google manual token entry remains available. The publisher must register the provider applications once.

### Google Drive / OneDrive (manual preview)

Use the separate cloud backup panel and a short-lived OAuth access token obtained separately. No OAuth client registration, interactive sign-in, refresh-token flow, folder picker or automated two-peer sync is supplied. Google requires access to the created/read file (e.g. `drive.file` for files accessible to the issuing application); OneDrive requires delegated file access to the user's drive. The app creates a new randomly named portable backup in the drive root and displays the file ID. Enter the ID and a valid token to download or restore. Google uses a create-only resumable upload; OneDrive creates an upload session with conflict behavior `fail` and sends sequential 10 MiB chunks. The OneDrive data URL is obtained from Graph, restricted to approved HTTPS provider domains and receives no OAuth Authorization header. Google session URLs must stay on the Google API origin. Redirects are rejected. No existing cloud file is replaced or deleted. Limit 64 MiB, including encryption overhead. No automatic retries or upload-session recovery; failure requires a new explicit upload. Real account/CORS/scope compatibility is not yet qualified; provider-specific upload/download host restrictions can cause a fail-closed rejection.

### Optional encrypted remote backups

Enter the same independent passphrase (12–1024 characters; choose a long high-entropy phrase) on upload and restore, and on both devices for snapshot exchange. The versioned `MUNLOOM-ENCRYPTED/1` envelope uses WebCrypto PBKDF2-HMAC-SHA256 (600,000 iterations, fresh 16-byte random salt) and AES-256-GCM (fresh 12-byte random IV, 128-bit authentication tag, authenticated header). Encryption happens before transmission. Wrong passphrases, changed ciphertext and plaintext downgrade are rejected before restore. The passphrase is not persisted; there is no recovery mechanism. All remote limits include envelope overhead, and encryption materializes the bounded payload in memory; mobile capacity can be lower. Use fresh remote filenames when enabling encryption; old plaintext files are not silently upgraded. Downloads are decrypted and checked before being saved/restored. The normal local/split exports remain plaintext. File names, sizes and transfer timing remain visible to storage providers. Encryption does not protect against a compromised app origin, device or weak passphrase. The app does not encrypt the local library or encrypt cloud credentials. Keep independent offline backups.

All backups/snapshots contain personal reading data and original files. HTTPS protects transmission. SHA-256 alone proves integrity, not sender authenticity. Only use a trusted deployment origin and remote storage; never paste unrestricted credentials. Cloud provider tokens, session URLs and passphrases must not appear in logs or screenshots.

## Offline application and language

- After offline status reports ready, app assets are served from Service Worker cache. An update installs a separate integrity-checked cache; existing tabs retain the old worker. Close all app tabs and reopen to activate it. Site data and IndexedDB are not deleted by the worker. Failed cache installation does not activate the new worker. If the browser evicts a resource, reconnect to repair it.
- Server account sync, NAS catalog, shared chapters, server metadata providers and custom server illustration registries are not provided. The direct illustrated ZIP path uses the builtin format only. Existing offline language packs are reused; 32 Standalone-specific key controls have dedicated translations in 23 packs. Longer descriptions, errors and other unmatched new strings use English fallback; full translation and in-place language switching for every new element are not qualified. Reload the shelf after changing language if needed.

## Build and test

Run from the clean v1222 GitHub source tree (Python 3 and Node, no npm install required for this source-module target):

```sh
python3 tools/standalone/build.py --base / --output ../munloom-standalone-dist
node --experimental-vm-modules tools/standalone/check.mjs ../munloom-standalone-dist
node tools/standalone/source-smoke.mjs ../munloom-standalone-dist
node --experimental-vm-modules tools/standalone/remote-storage-smoke.mjs ../munloom-standalone-dist
node tools/standalone/remote-library-smoke.mjs ../munloom-standalone-dist
node tools/standalone/remote-text-smoke.mjs ../munloom-standalone-dist
node tools/standalone/stage9-smoke.mjs ../munloom-standalone-dist
node tools/standalone/stage10-smoke.mjs ../munloom-standalone-dist
node tools/standalone/stage11-smoke.mjs ../munloom-standalone-dist
node tools/standalone/stage12-smoke.mjs ../munloom-standalone-dist
node tools/standalone/stage13-smoke.mjs ../munloom-standalone-dist
node tools/standalone/stage14-smoke.mjs ../munloom-standalone-dist
python3 -m http.server 8080 --bind 127.0.0.1 --directory ../munloom-standalone-dist
```

Open `http://localhost:8080/`. Use a new output directory for each build. For `https://example.github.io/Munloom/`, use `--base /Munloom/` (case and trailing slash matter). The builder never overwrites `public`, server bundles or the server build receipt.

Browser QA requires Playwright and the selected browser. `browser-smoke.py` tests a real static-only host, temporary TXT/EPUB/CBZ, OPFS reopen and portable restore where supported, ordinary import, reader rendering and offline reload after the host is stopped. Native external picker authorization still requires real-device/manual QA. Node source tests include the published SigV4 example, encrypted round trips and provider transport mocks (`remote-storage-smoke.mjs`). They also exercise split-set integrity, logical reading-state merge, unified search, actual ZIP fixtures and local reader API, mock IDB/OPFS and remote conditional exchange, and validate labels. They are not browser tests. Real browser QA remains required; Chromium was blocked from localhost by the development environment. The new CI browser fixture also exercises split restore and reading-ledger tombstones with real IDB/OPFS where supported. The remote library fixture tests query signing, Unicode keys, folder boundaries, pagination, conditional GET, size bounds and cancellation with a structured XML adapter. The stage 7 fixture uses a real 16-page ZIP, verifies stable identity and revision separation, exact range validation, cancellation, cached range reuse and the common reader API; no complete archive GET is allowed. Stage 8 adds normalized TXT parity for UTF-8/UTF-16LE/UTF-16BE/CP949/BOM, chapter and content API checks, illustrated ZIP placement and deferred-image reads, large member splitting, and queued cancellation. Stage 9 tests credential-free profile serialization, bounded recent navigation, mock Google/Graph browsing and revision checks, and actual EPUB ZIP extraction via a structured DOM fixture. Stage 10 verifies connection export/import, non-overwrite/conflict policy, recent remote search, progress allowlist and deferred image fetch with a real large PNG fixture. Stage 11 tests reading-only snapshot integrity, conditional exchange, known-ID changes, tombstones, encrypted transfer, decoded TXT cache parity/invalid revision/corruption, and bounded transient range retries. Stage 12 adds encrypted connection exchange, bounded search and interrupted raw TXT checkpoint recovery with a mock storage adapter; a browser fixture exercises the real checkpoint IndexedDB. Its cache adapter is mocked in Node; the browser fixture uses real IndexedDB and canonical reading-state restore. Browser QA adds saved-profile transfer/search/reconnect, real range EPUB rendering and remote progress restore checks. Browser QA also uses real DOMParser, a stable TXT reopen with saved viewport location, and a cross-frame range CBZ render with mocked remote responses; no live provider is contacted. Those browser tests are not a substitute for iPad or live storage qualification. Stage 13 tests metadata index bounds and profile/deployment isolation, and Microsoft PKCE/callback/token exchange with fixtures. Browser CI now uploads per-browser logs and failure evidence; an actual Microsoft account is not used. Stage 14 adds deferred tool mounting and bounded source-list pagination checks; the browser fixture also opens the backup tools from a new offline shelf after the static host stops. Server qualification is a separate workflow.

## GitHub Pages

Use a separate development branch. Actions → **Standalone PWA** checks Chromium, Firefox and WebKit; build artifacts are produced only after all pass. Select **Settings → Pages → Source → GitHub Actions** before publishing. Run with `publish=false` first. After reviewing results, merge the branch and run on the default branch with `publish=true`. A custom-domain root needs `base=/`; otherwise the default derives the repository path. No deployment on push or pull request. The deploy job is opt-in.

This preview carries existing public-source and third-party notices. Static asset hashes are recorded independently in `standalone-assets.json`. Do not redistribute private-edition sources or live data in a Pages artifact.

## Historical development notes

The following sections describe changes at the time they were introduced. Use the quick reference and the current large-file guidance for current limits.

### Stage 15 — shelf access and search snapshots

The shelf has a shortcut to the existing multi-format file/folder import dialog (copy to local library), alongside the existing single TXT import-and-read and temporary reading actions. The new Recent remote books section displays up to ten entries from saved connection profiles; reopening still requires fresh authentication and path/revision checks. Opening history is not evidence that reading or downloading completed.

Unified search now builds a sorted, normalized in-memory metadata snapshot on demand, shares concurrent catalog reads, and reuses it for up to 30 seconds while the search panel is open. Filter by local library, linked file, OPFS or recent remote book. Closing releases the snapshot; focus, committed Standalone source/profile writes, cross-tab library notifications and explicit refresh invalidate it. Ordinary same-tab catalog changes without notifications can remain stale until refresh or expiry on the next query; selecting a result checks current metadata before navigation. No persistent full-text index or remote crawl is added.

`node tools/standalone/stage15-smoke.mjs <dist>` checks the 10,000-book fixture, cache expiry, invalidation races, retry, source filtering and recent ordering. Browser CI also checks the common importer shortcut, recent reconnect and source filtering.

### Stage 16 — recent reading and deferred archive parsers

The previous recent-remote section now shows up to 20 recent registered local, linked, OPFS and remote revision identities. It projects existing reader history and saved position metadata without changing the reader's restore algorithm or writing progress. For ordinary books it resolves at most 200 history candidates in one read-only IndexedDB transaction instead of scanning every catalog record. Deleted/hidden books, unregistered temporary sources, removed profiles and folder records are excluded. Matching remote revision IDs are deduplicated and reconnect uses the latest registered route. A recent open is distinguished from an available position record; the display is not proof of a successful restore. A removed or inaccessible source is revalidated at selection. This is a bounded recent view, not a complete history browser: if many of the 200 newest candidates are unavailable, older ordinary books may not be shown. It uses shared reader-state, shelf recent metadata and the resident common reader state; older position-only rows outside those sources are not enumerated. The panel loads on demand, refreshes on notifications/focus or manually, and releases rendered rows on close.

Direct archive parsers (CBZ, EPUB and illustrated ZIP) now use format-specific dynamic imports; remote TXT decoding is also imported when needed. They remain in the offline asset manifest and preserve the original parsing and hashing logic. The common reader entry is unchanged. `node --experimental-vm-modules tools/standalone/stage16-smoke.mjs <dist>` validates bounded candidate selection, source filtering, revision deduplication and the static eager graph; browser CI adds confirmed remote history and real offline ordinary recent lookup. Stage 15 and 16 are cumulative candidates pending browser qualification; stage 14 is the last user-reported all-green baseline.

### Stage 17 — settings scope and common import flow

Standalone's generated settings fragment describes browser-local storage rather than automatic server/account synchronization. Account synchronization reset controls are disabled, hidden and inert; their handler also rejects local use. Local appearance, control and full resets, reading data, CSS, font, diagnostics and normal reader controls remain available. The generated English catalog covers the new copy; other languages may fall back to English. The server source, CSP and reader coordinate engine are unchanged.

The common file/folder import dialog owns the TXT import-and-read shortcut as well as batch import. It uses the selected encoding and the existing import transaction; quick import and batch/maintenance operations are mutually exclusive, and closing or hiding the document aborts outstanding quick import (a completed commit is not undone). The shelf shortcut returns focus to its actual opener, and the storage meter opens the storage view directly. Existing toolbar import and drag/drop routes are preserved. Temporary reading remains a separate no-copy action; ordinary import-dialog backup functions remain available for legacy backup compatibility.

Stage 17 adds capability and wiring checks plus browser CI coverage of both settings contexts, shared import, storage entry and focus restoration. Stage 14 remains the last user-reported all-green baseline; stages 15–17 are cumulative candidates.

### Stage 18 — bounded metadata projection and reusable search matches

Unified search reads ordinary book headers in primary-key order, up to 128 records per IndexedDB request, inside one read-only transaction. Only the seven search fields are retained; hidden/trashed rows are omitted. Text, illustration, cover and separate metadata stores are not opened. The initial scan still visits every book header; IndexedDB does not provide column projection, so this bounds per-request materialization, not total bytes read from storage. There is no new schema or persistent index. Closing/clearing the panel or invalidating the snapshot cancels an outstanding ordinary catalog scan; no partial result is published. Only catalog notifications (not reading-position/shelf notifications) invalidate the search snapshot. Existing explicit refresh, focus, connection and profile notifications remain supported.

The search index is constructed in one pass with a reused numeric collator. One most-recent normalized query/filter pair per immutable snapshot caches matching row offsets (up to four bytes per indexed row). Paging does not rescan titles; a new query/filter or snapshot rebuild performs a fresh search. The index and match cache are released on invalidation. `node tools/standalone/stage18-smoke.mjs <dist>` uses a 10,000-header deterministic IDB adapter to verify batch limits, projection parity, cancellation/retry and repeated paging. Browser CI additionally checks real offline projected headers and ordinary search. Stage 14 remains the last user-reported all-green baseline; 15–18 await cumulative browser qualification.

### Stage 19 — Standalone locale overlays

The Standalone build inventories its literal Korean/English UI pairs plus explicit ternary/settings labels and merges them into the generated English catalog. The 23 existing offline dictionaries receive the original 32 Standalone labels and 28 newly authored core labels, with exact common-dictionary matches and a small explicit alias table. The stage-19 inventory contains 216 keys, of which 77 per additional locale have a non-English translation and 139 use the English fallback. These counts refer to the inventoried keys, not the entire app; composed status strings, raw technical errors, protocol names and OAuth return copy are not fully localized. The newly authored labels have not undergone native-speaker review. No translations are downloaded from external services and no user-supplied text is used as an inventory source. The server dictionaries and source runtime remain unmodified.

Standalone fixed text, buttons and selected accessible attributes use the common runtime's original-text registry, allowing the existing language switch and delayed dictionary arrival to translate them again. User titles and saved profile names are marked as user content where rendered. Input values and connection credentials are never passed to the label helpers. Some composed status strings are refreshed only on their next ordinary render. Existing offline dictionary assets remain covered by the same integrity manifest; no new language fetch endpoint is needed.

`node tools/standalone/stage19-smoke.mjs <dist>` checks generated English inventory, all 23 real offline packs, preservation of the original map outside overlays, actual translation lookup and fallback coverage. Browser CI adds Japanese/German/English/Korean switching on mounted controls, a user-content fixture, and French dictionary loading after static host shutdown. Stage 14 remains the last user-reported all-green baseline; stages 15–19 have not yet been qualified together in real browser CI.

### Stage 20 — Google Drive interactive authorization (preview)

The remote-library dialog uses the deployment Google Web OAuth client ID and Connect Google account. In Google Cloud enable the Drive API, configure the consent screen and a Web application OAuth client, and add the exact hosting origin (scheme, hostname and port, without repository path) to Authorized JavaScript origins. Use an authorized test account if the consent screen is in testing mode. Do not enter a client secret. Google Drive browsing requests only `https://www.googleapis.com/auth/drive.readonly`, a restricted scope granting read/download access to accessible Drive files. Public distribution may require Google's OAuth verification; no shared project client ID is bundled.

The user confirms the request and opens a dedicated authorization window, which loads Google's hosted GIS SDK. Press Connect Google account there to start Google's popup token model; return to the remote library and automatically list the drive. The token is checked for exact read-only scope, Bearer format and expiry; it stays in dialog/session memory, not the password input, URL, localStorage, IndexedDB, exported connections or backups. A fresh login is needed when the token expires; a manual token can still be entered. Closing or changing the provider/profile clears the pending grant. A disconnected or expired session must reconnect. Google sign-in requires network access and may be blocked by popup/COOP settings or installed-PWA browser behavior. If the static host sets COOP, use `same-origin-allow-popups` for the authorization flow as appropriate, not `same-origin`. The GIS script is an explicit third-party trust dependency and executes on the same origin as local app storage; the dedicated page limits CSP changes to the authorization page, but is not a separate storage/security origin. No GIS script is loaded on ordinary shelf or reader pages. The cloud backup panel continues to require a separately issued write-capable token; no write scope is requested by this feature.

Official reference: https://developers.google.com/identity/oauth2/web/guides/use-token-model ; https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid ; https://developers.google.com/workspace/drive/api/guides/api-specific-auth . The direct legacy implicit endpoint is intentionally not used. The GIS token model itself is not a server-side code exchange/PKCE or refresh-token flow. Source tests and a browser fixture with a fake GIS callback are provided; real Google account consent, CORS and installed iOS PWA are not qualified.

### Stage 21 — ordered remote TXT read-ahead and provisional preview

The remote TXT scanner overlaps at most two 256 KiB revision-pinned Range requests, while decoding and indexing in byte order. It retains the existing 4-byte live authorization/encoding probe, maximum 32 MiB source size, fatal UTF-8 validation and EUC-KR fallback, BOM/newline normalization, UTF-16 offsets, manifest and content hash. A failed or canceled pass aborts and drains outstanding requests before a retry. The opt-in decoded cache and raw checkpoint still require current authorization and revision checks; no new persistent cache or schema is added. A speculative request can fetch one additional block before a later failure is observed. This is not a reduction in complete source bytes or a guarantee of lower wall-clock latency.

The temporary reader displays byte-based indexing progress and offers a provisional preview of the beginning (up to 8,192 UTF-16 code units) after an initial decoded block, while subsequent blocks are fetched. The preview is rendered as plain text, outside the canonical reader and its coordinate persistence. Encoding fallback invalidates the preview; errors/close discard it and cancellation closes the existing remote transport. If the preview is expanded, the user can dismiss it after indexing; the regular reader then shows its ordinary restored position, not the preview's scroll offset. The regular reader still requires the complete verified index and hash before opening. No partial manifest, speculative reading position or early random access is published. A decoded cache hit can bypass progress events and go straight to completion after its existing live revision probe.

`node tools/standalone/stage21-smoke.mjs <dist>` uses gated and out-of-order requests, canonical local parity, late encoding failure and cancellation. Browser CI additionally holds a later range request to assert a real preview before reader initialization, then releases it and checks ordinary reading and cancellation. New UI copy joins the existing locale inventory with English fallback where untranslated. Stage 14 remains the last user-reported all-green baseline; stages 15–21 are cumulative candidates pending actual browser qualification.

### Stage 22 — targeted remote folder index refresh

After creating a saved search index, authenticate using the same saved connection profile, browse to a folder and choose **Refresh current folder index**. The operation revalidates the folder route from the connection root using freshly listed folder objects, then reads every page of the selected folder (at most 256 listing requests including navigation). Only that folder's supported file entries are replaced. The cached subtree of an absent immediate child is removed; remaining children and unrelated folders keep their older rows. Existing row order is retained and new rows appended. Empty folders can be refreshed. Newly encountered children are not traversed and may require their own refresh or a full build; the partial flag is conservative (including children with no cached files). The full-build timestamp is preserved; a separate last-folder-refresh timestamp describes mixed freshness, not freshness of the entire tree. The UI returns to the last page of the refreshed folder. If an error interrupts the navigation, use Connection root to recover the listing.

The index stays metadata-only, plaintext, opt-in and scoped to the same user-assigned account namespace. Limits remain 5,000 rows, 4 MiB per index, 8 indexes, 512 immediate child folders, depth 12 and 256 requests. Incomplete, cancelled, oversized or duplicate-page refreshes do not commit; compare-and-replace in one IndexedDB transaction prevents a stale incremental result from overwriting a concurrent change or resurrecting a removed index. A full build is still an explicit replacement. The existing schema-1 index format accepts an optional `folderRefreshAt` field, requiring no DB migration. Remote listings are not atomic snapshots across pages; concurrent changes or permission changes on the provider may affect the listing. Removed records are search hints, not deleted files or reading records. No automatic change detection, provider delta API, background polling, credential storage or recursive incremental crawl is implemented. Full rebuild remains available. `stage22-smoke.mjs` checks the bounded traversal, all four provider route types, preservation/deletion, cancellation and conditional store writes using mocks. Browser QA adds the real IndexedDB compare-and-replace fixture and disconnected-button state; live provider and connected UI operation remain to be qualified. Stage 14 is the last user-reported all-green baseline; stages 15–22 are cumulative candidates.


### Stage 23 — resumable remote split backup

In Backups & device sync, first use **Split portable backup** to save every numbered `.munloom-part` and the final `.munloom-set`. Then open **Remote split backup**, enter an existing external HTTPS directory or canonical S3 object prefix ending in `/`, select the entire same local set and enter storage credentials. Upload checks the manifest checksum, descriptor bounds and every part's raw SHA-256 before network writes. Parts are transferred one at a time with `If-None-Match: *`; a 404 is the only missing-object response. A successful PUT or a competing 412 must be followed by a GET of matching bytes. A different existing object stops the run; it is never intentionally overwritten. A previously published manifest must match before any new part is uploaded. The manifest is created last, after the parts are verified. Storage must honor conditional creation and support CORS for GET/PUT, Authorization and If-None-Match (plus SigV4 headers for S3). No directory creation or deletion is attempted.

To resume after cancellation, timeout, reload or an ambiguous network failure, select the identical original set again with the same destination and encryption passphrase. Existing matching objects are verified by downloading and hashing their bytes, then skipped. This saves repeat uploads, not downloads. Partial sets remain on the remote storage; there is no automatic garbage collection, within-part byte resume, unattended backup, or server-side atomic commit. Other clients may still modify/delete objects; a manifest alone does not guarantee ongoing completeness. Credentials/passphrase exist only in the open form or active operation and are cleared when the panel closes or the page hides; no checkpoint or token is persisted.

For recovery, enter the set ID, download the manifest, then download each numbered part (starting at 1). Each download validates the manifest and selected part before offering a file. Select all recovered files in the existing local **Split portable backup** restore tool, which additionally validates the joined ordinary archive and source content before restore. Transfer validates raw-byte integrity, not the complete semantic structure of the ordinary archive. If encryption is selected, every object including the manifest uses the existing independent PBKDF2/AES-GCM envelope; use the same passphrase for every retry and download. Names and sizes remain visible remotely. Without a passphrase, the objects are plaintext; checksums are not signatures.

Limits remain 2,048 parts, 64 GiB total, 2 MiB manifest and up to 128 MiB per ordinary/archive part (32 MiB direct TXT); encryption adds its bounded envelope overhead. A single operation has a 30-minute deadline and may be retried. File selection does not join all parts into one Blob, but individual large parts and encryption/signing may still require substantial memory. Existing Google Drive/OneDrive single-file cloud backup is unchanged; this new feature supports HTTPS/WebDAV and S3-compatible object targets only. Stage 23 smoke verifies interrupted upload, lost acknowledgement, existing-object checks, manifest-last order, races, encrypted retry and local restore format with mock storage. Real remote provider and device validation remain outstanding. Stage 14 is still the last user-reported all-green baseline.

### Stage 24 — locale coverage and safety-critical labels

The Standalone-only overlay adds 1,265 translations of previously English-fallback strings. Japanese, Simplified Chinese and Traditional Chinese cover all 253 currently inventoried bilingual UI source keys. Each of the other 20 additional locales gains 37 translations, including OAuth consent, reading-position confirmation, encryption and plaintext storage warnings, remote split-backup controls and selected folder refresh. Each has 115 native entries and 138 English fallbacks. Korean and English retain the original strings. The inventory covers the literal bilingual pairs and explicit generated UI sources in `language_catalog.py`; it is not an exhaustive audit of dynamic messages, raw exceptions, provider responses or all DOM text. The translations are authored drafts (Traditional Chinese adapted from Simplified Chinese), not professionally reviewed.

`stage24-labels.json` uses exact Korean keys and records the corresponding English source wording. The build rejects stale source wording, unknown keys, empty translations and replacements of existing native translations. Existing server dictionaries are unchanged. `stage24-smoke.mjs` verifies the actual generated language maps, technical identifiers and English fallbacks; the browser fixture also switches the new split-backup summary between five languages from offline assets. Stage 14 remains the last user-reported all-green browser baseline.

### Stage 25 — create and upload a split backup directly

The remote split panel also offers **Create and upload split backup**. It uses the ordinary staged exporter and registered linked/OPFS sources, retains one generated part at a time, and waits for remote byte verification before generating the next. The final manifest is checked against the transmitted names, sizes and SHA-256 hashes before create-only publication. No local download or file re-selection is needed. The existing IndexedDB export stage is still used; temporary storage and per-part memory are required. A transport TypeError or HTTP 408/500/502/503/504 during a part or manifest send permits one retry of that same immutable file, including rechecking existing remote bytes after a lost response. Authentication, integrity and conflict failures are not retried. Cancel, failure and success all attempt to clean up the staged exporter; existing remote files are never automatically deleted. The set ID is displayed during the operation. A direct set cannot be resumed after interruption/reload because the generated files are not retained: for durable resume, save the local split set and use the existing upload/resume action. A failed direct attempt can leave orphan parts, or a completed manifest if its final response was lost; check the set ID before deleting anything. No new remote provider or cryptographic format is introduced.

`stage25-smoke.mjs` checks sequential production, ambiguous response recovery, encrypted compatibility, manifest mismatch rejection, cancellation, retry limits and cleanup with mock transport. Browser CI also uses the production staged exporter with real browser storage and a mock remote endpoint.

### Stage 26 — Google Drive / OneDrive split backup (preview)

The remote backup tools now include a separate Google Drive / OneDrive split panel. Use the actual ID of an existing private destination folder (not a URL or the literal `root`), and an explicitly obtained OAuth access token that can list, read and create files in that folder. For Google, `drive.file` can be used where the app already has access to the folder and its files; broader `drive` access is not automatically requested. For OneDrive, an appropriate delegated write scope, e.g. `Files.ReadWrite`, is required to upload. The reader's read-only OAuth buttons are unchanged. Tokens and optional passphrases stay in the operation/form memory and are cleared on completion, provider change, section close and pagehide. Uploads are plaintext unless encrypted. Use a dedicated backup folder; shared drives, cross-drive paths and shared-folder variants are not qualified.

Both adapters reuse existing split manifest/part checksums, optional encryption, saved-set retry and direct generation. Cloud downloads use the same existing local split restore format. OneDrive uses createUploadSession with conflictBehavior=fail and 10 MiB chunks (except the last chunk), and does not attach the OAuth token to preauthenticated upload/download hosts. Google uses files.generateIds, resumable create sessions and a reserved ID per name for the current operation. Name lookup is constrained to the selected folder; duplicates, incomplete pagination and unexpected metadata fail closed. The synthetic object URL is only an internal adapter convention and is never sent over the network. Neither adapter updates or deletes existing files. Google does not enforce unique names: parallel independent writers or search visibility delays across operations can still create duplicates. Do not concurrently upload the same set in multiple tabs/devices. Reserved IDs are not persisted. If duplicates occur, resolve them manually before retry. This is not a provider-wide transaction or conditional-create guarantee. OneDrive retries an interrupted object from the beginning when necessary; Google uploads one complete bounded object per create session. Neither supports persisted byte-offset resume. Cancellation or permanent failure can leave remote partial sets; the manifest is only published after part verification. Existing saved sets can be retried by selecting the identical files. Direct generation cannot be resumed after the operation ends. Folder ID and set ID are needed to retrieve the manifest and parts. Actual OAuth permission, CORS, account-type and provider endpoint compatibility remain subject to live qualification.

`stage26-smoke.mjs` tests both mocked cloud APIs including real split encryption/restore, generated-ID reuse after lost response, duplicate refusal, chunk boundaries, and credential/endpoint restrictions. Browser CI checks the independent cloud split panel and token clearing. No cloud account is contacted by these tests.

### Stage 27 — optional durable split-backup checkpoint

The two remote split panels share one optional local resumable snapshot per browser origin. **Prepare resumable backup** stages the existing ordinary export and linked/OPFS sources, writes each generated file and its progress record in one IndexedDB transaction, and seals the snapshot only when the manifest agrees with every generated part. No network is contacted during preparation. The snapshot is limited to 2 GiB including the manifest; the existing non-persistent direct transfer and saved-file workflows retain their previous limits. Browser quota may be smaller, and the ordinary exporter also needs temporary staging space. This is a full local copy, not a low-storage streaming checkpoint. The snapshot stores plaintext novels and reading data even if remote encryption is selected; explicit consent is required. It is not a replacement for an exported backup, and browser storage eviction/clearing can remove it.

After preparation completes, use **Upload or resume saved backup** with the chosen remote folder and freshly entered credentials/passphrase. The initial attempt binds the snapshot to a SHA-256 digest of the canonical destination (or cloud provider and folder ID) and whether remote encryption is enabled. The password, token, endpoint text, upload URLs and passphrase are not persisted. Use the same destination and encryption passphrase on retries. A mistaken initial destination binding requires deleting the local checkpoint and preparing a new one. Each attempt validates all local parts one by one before network transfer, verifies existing remote objects by downloading and hashing/decrypting them, and creates missing objects only. The manifest is published last. There is no persisted byte-offset or provider session resume, and the Google duplicate-name limitations remain. Interrupted uploads leave the sealed local snapshot intact; an interruption *during preparation* leaves an incomplete snapshot that cannot be uploaded or resumed and must be deleted. The original direct upload remains non-resumable after termination. The status refresh and explicit local delete controls are available without remote credentials. Delete the local checkpoint after confirmed completion; no remote object is deleted by this action. Web Locks support is required for checkpoint mutations and transfer to prevent competing tabs on the same origin; a busy lock fails rather than queuing. The lock does not coordinate other devices. The 30-minute per-action limit remains.

`stage27-smoke.mjs` exercises the production checkpoint transaction interface through a transactional mock, including lost response recovery, new instance resume, incomplete snapshot rejection, quota rollback, target binding, corruption, lock conflicts and local-only deletion. Browser CI adds a real IndexedDB/Web Locks fixture with mock remote transport. Actual device reload and remote account behavior require live qualification; no cloud account is contacted by these tests.

### Stage 28 — foreground remote index change detection

The remote library offers **Check remote index changes** and an optional **Check saved index changes on connect** checkbox, initially off on each dialog opening. The check requires a saved connection with a distinct account scope and an existing index. Automatic checks skip missing indexes and recent-book reopen flows. This is a bounded metadata sweep across the authenticated connection, not a provider change feed or background poll. It discovers new and formerly empty folders, compares the entire successfully enumerated set with the existing rows, preserves existing row order, and reports added, changed and removed entries. A complete check updates the index timestamp and can clear the prior partial flag. The UI returns to a fresh root listing. No novel content is downloaded, and no remote file or reading history is modified. The 256 listing, 12-depth, 512-folder, 5,000-row and 4 MiB limits remain. A limit, cancellation, repeated entry, invalid route, root drift, reported incomplete listing or profile/index conflict leaves the previous index untouched. Google requests the `incompleteSearch` field and WebDAV reports missing resource type for in-scope entries; index operations refuse flagged incomplete listings. A provider can still omit items because permissions or the account changed. The distinct reading profile is not proof of account identity. Listings are not atomic, and changes during traversal may go undetected; compare uses stored filename, path, size and readability only, not content or revision tags. Whole-tree checks may be more costly than the explicit single-folder refresh; the latter remains available. No provider-specific delta API, durable cursor, periodic polling or automatic authentication is implemented.

`stage28-smoke.mjs` exercises change discovery, empty/new/deleted folders, root drift, limits, duplicate/cycle rejection, incomplete provider listings, cancellation and provider routes with mock sessions. Browser CI adds an actual IndexedDB conditional update fixture and UI control checks.

### Stage 29 — earlier, growing remote TXT preview

For the uncached, revision-pinned remote TXT reader, the first request is now up to 16 KiB rather than a separate 4-byte probe followed by a 256 KiB first body block. The prefix is reused for BOM detection and ordered decoding, including encoding fallback; the remainder of the first aligned block and following blocks use the existing two-request read-ahead. A cold scan without an encoding retry downloads exactly the file's bytes (the opening transport's own revision probe, if any, is separate). Opt-in raw checkpoints deliberately retain their original live 4-byte authorization probe and 256 KiB aligned blocks, and decoded cache hits retain their 4-byte authorization check. All canonical content, hash, UTF-16 ranges and manifests continue to be computed from the complete ordered stream. A late invalid UTF-8 sequence still invalidates the provisional text and retries EUC-KR. The parent preview grows up to 65,536 UTF-16 code units without replacing the text node, preserves its scroll position on append, and has a larger expanded reading area. It remains separate from the canonical reader and does not save positions or permit canonical page/TOC navigation. The parser now reports an indexed state, and only the owning iframe's reader-entry completion reports canonical readiness; boot failure removes the provisional preview. The temporary reader source bridge and generated reader entry remain Standalone-only. Actual browser responsiveness and full progressive canonical reading are not qualified by these changes.

`stage29-smoke.mjs` tests an early blocked-tail preview at 16 KiB, growth to 65,536 code units, exact final hash/manifest and normalized text, UTF-8/UTF-16/EUC-KR boundaries and retries, small files, cache/checkpoint alignment, cancellation and the source bridge's indexed notification. Browser CI exercises the growing preview, scroll retention, invalid caller rejection, canonical boot and close during scan. These are mock transport tests; no live provider is contacted.

### Stage 30 — explicit preview position handoff

The remote TXT preview keeps the default **Continue to reader** action, preserving the canonical reader's ordinary resume path. Once the reader is ready, **Continue from preview position** explicitly requests a navigation from the first visible preview glyph. The browser caret hit test must resolve inside the preview's text node. The normalized preview prefix is compared to the already indexed canonical text, and its UTF-16 position is translated using the real chunk/block manifest; paragraph gaps advance only to a readable block within the prefix. The action checks identity, content hash, session, user-input version and the dialog owner before navigation. For remembered remote reading, the user confirms replacing the current resume position. There is no separate progress write from the preview; normal reader saves apply after explicit navigation. A missing caret, changed source or failed validation leaves the default reader action available. The visible glyph may land within the same block or a nearby page boundary according to the canonical reader's layout. This is not an early canonical reader before complete indexing.

`stage30-smoke.mjs` covers real manifest mapping across chunks, surrogate pairs, paragraph gaps, prefix/identity mismatches, stale session/input/cancel guards and mocked caret hit tests. Browser CI exercises the visible preview handoff with the canonical navigation path. No live provider is used.

### Backup concurrency and resume identity

Standalone backup/restore entry points and active sync ticks use a shared
maintenance lock. With Web Locks, the lock covers tabs on the same origin;
without it the fallback only coordinates operations in the same page. Save
pending shelf reading edits before starting a backup. This is not a lock on
all ordinary reading or file import activity. Temporary remembered readers
attempt a progress checkpoint on visibility loss; browser termination can
still interrupt persistence.

Resumable split backups now bind to the destination and account identity:
Google Drive permission ID, OneDrive drive ID, Basic username, S3 access-key
identifier and region, or an explicit account label for Bearer HTTPS. Only
the destination digest is stored. The Bearer label is not server-verified;
S3 key rotation can require a new checkpoint. Previously bound checkpoints
cannot silently switch to the stronger identity. To recover such a checkpoint,
use **Download local checkpoint part** (0 for manifest, 1 onward for parts),
then select all the exported files for the existing manual split upload flow.
These downloaded files are plaintext. Keep them safe and do not discard the
checkpoint until the backup is verified. Close older app tabs before updating.

Remote catalog traversal reuses folder objects issued by one authenticated
scan, including across listing pages. Saved route strings remain hints:
opening a search result still re-resolves its ancestors from a fresh root.
Change discovery checks the root first page again before publishing; listings
are not atomic snapshots and intermediate moves may not be detected. The
existing request, depth, result and size limits remain in place. Saved index
search results are paginated in groups of 100 without another network request.
Index eviction now uses compact timestamp metadata in the same IndexedDB
transaction; older records are read individually on the first mutation to
rebuild the metadata. Close older app tabs before updating.


Backup and device sync tools are grouped by purpose (Backup, Restore, Device
sync, Job management). The existing nine tools retain their underlying formats
and transport boundaries; Backup and Restore share settings and show relevant
actions. Ordinary-library backup opens the existing import dialog's backup view.
A shelf-level monitor shows the active operation and available progress, offers
cancel and a shortcut to its controls, and retains a neutral ended state until
reviewed or dismissed. Closing the outer backup menu no longer cancels a prepared
local split set; explicitly close that tool or cancel the job to clean up. A
scheduled sync remains visible between ticks. The monitor is per page, not a
cross-tab dashboard, and does not report byte percentages for operations without
progress callbacks. Do not close the browser expecting a direct job to continue.
Remote browsing separates credential entry from the authenticated file listing;
profile and index administration remain accessible in collapsible sections.

Unified search includes saved remote metadata indexes as a separate filter,
with freshness and partial-index indicators. Search never fetches file contents
or opens a remote session. An indexed result opens the saved connection's
credential form, then locates the file through fresh authenticated listings.
The user chooses how to read from the verified folder. Recent revision entries
remain a separate search type. Index changes in the current page invalidate the
search snapshot; other tabs refresh on focus, manual refresh or the next search
following the snapshot TTL. A removed or changed route is rejected on reconnect.

For split backup transfer, all selected parts are checked before network transfer
and again at transfer time. A third redundant local hash is no longer computed.
The exporter records a digest for the exact newly created owned File; direct
transfer and checkpoint preparation can reuse that digest without hashing the
same bytes again. Picker files, new File objects and checkpoint reloads do not
inherit the proof. Remote byte verification and manifest-last publication remain
unchanged. No new persistent digest cache or data migration is required.

### Stage 36 — additional locale coverage

The standalone locale inventory contains 312 bilingual source keys. The new
keyed overlay adds 988 authored translations: Japanese, Simplified Chinese
and Traditional Chinese gain 56 each and cover the full tracked inventory;
other 20 offline packs gain 41 each (including current job controls, backup
account labels, unencrypted local backup warnings and resume limitations).
A total of 3,062 English fallbacks remain in those 20 packs. The translations
are drafts, not native-speaker reviewed. The inventory does not cover all
composed errors, provider messages, or all shared reader text. The generator
rejects changed English source, existing native translation replacement,
changed technical identifiers, numeric limits and placeholders. Stage 36
smoke checks the emitted packs and previous overlays; browser CI additionally
checks offline job label switching. Server language packs are unchanged.

### Stage 36 continuation — additional complete tracked locales

The second Standalone-only locale overlay adds 1,226 translations across German,
French, Spanish, Italian, Dutch, Polish, Brazilian Portuguese and Russian.
These eight packs now cover all 312 inventoried source keys, alongside Japanese,
Simplified Chinese and Traditional Chinese. The other 12 packs retain 153
English fallbacks each (1,836 in total). Existing native translations are
preserved. The new overlay is checked against the exact source wording and
technical identifiers, numeric limits and placeholders; `stage36b-smoke.mjs`
checks the generated dictionaries, actual lookup and integrity manifest. The
translations are authored drafts without native-speaker review; dynamic text
and shared UI outside the inventory are not included in these counts.

### Stage 36c — additional tracked locales

The third Standalone-only locale overlay adds 1,836 translations across ar, cs, el, hi, id, ms, ro, sv, th, tr, uk, vi. Each now covers all 312 inventoried source keys. 0 English fallbacks remain across the other 0 incomplete packs. Existing native translations are preserved. The overlay and emitted dictionaries are checked by the generator and `stage36c-smoke.mjs`; historical smoke checks still validate the earlier overlays. Translations are authored drafts without native-speaker review. Counts exclude dynamic text and shared UI outside the tracked inventory.

### Stage 37 — P2 incremental reading and cloud transfer improvements

The provisional remote TXT reader now permits navigation through all text
already decoded during the scan, in windows of at most 65,536 UTF-16 code
units. It reuses the existing in-memory parser segments; only the displayed
window is rendered. A surrogate pair is never intentionally split across
windows. Encoding retry revokes the previous pass's range reader; error and
close discard provisional state. A selected window is compared against the
canonical content before translating its absolute position to a normal reader
address. No provisional reading position is persisted. Canonical page/TOC
navigation still requires the complete hash and manifest; this is not a
fully progressive canonical reader.

When an explicitly saved cloud search index is built or completely refreshed,
Munloom attempts to record a read-only Google Drive Changes or Microsoft Graph
Delta checkpoint, bound to the authenticated account/root and deployment's
profile. Only a complete, empty change response and matching fresh root
listing allow reuse. The checkpoint is discarded on selective folder refresh,
partial index, invalid response or account mismatch. Expired/unavailable
checkpoints and any observed changes require the existing complete bounded
listing comparison; a full sweep is also required at least every 24 hours
when change checking is requested. The local cursor is metadata, not an OAuth
token or access capability. Provider requests for the checkpoint are in
addition to the listing-request limit. Changed-item delta merging, shared-drive
traversal and a snapshot guarantee are not implemented. The existing fresh
authenticated file-opening validation remains mandatory.

Single-file and split cloud backups share an in-memory upload session engine.
Google uses 10 MiB fragments (a multiple of 256 KiB) and checks the Range
header; OneDrive uses 10 MiB fragments (a multiple of 320 KiB) and validates
nextExpectedRanges. When a nonfinal request fails transiently, a status query
can resume at the provider-confirmed, aligned offset, with at most three
recovery attempts. Large transfers can also query a failed final fragment.
Ambiguous small final responses retain the prior error/remote-object lookup
behavior. Unknown, missing, backwards or unaligned offsets stop rather than
blindly replay. No OAuth token is sent to OneDrive data hosts. Session URLs
remain memory-only; after a page reload the existing split checkpoint resumes
at the verified part boundary, not inside a cloud session. All split object
and manifest integrity checks remain in force.

The shared upload engine and shared provider traversal lifecycle remove
parallel implementations without changing the provider's capability checks.
`stage37-smoke.mjs` exercises interrupted uploads, offset and abort checks,
empty/changed/expired cloud feeds, account/endpoint binding, periodic full
sweeps, provisional windows and final canonical coordinate parity. Browser
CI also exercises provisional page switching and handoff in the existing
blocked-tail fixture. These tests do not establish live cloud CORS behavior
or actual mobile compatibility.

### Stage 38 — bounded changed-file refresh and upload probe recovery

A complete Google Changes or Graph Drive Delta feed containing only classifiable
file changes can now select the old and new parent folders for authenticated
re-listing. No index row is created from feed metadata alone. The existing
folder refresh validates every ancestor and fully enumerates its entries.
Renamed, added, moved and deleted files under known parent routes can be merged
without scanning unrelated folders. An incomplete response, duplicate ID,
unsupported cursor shape, unknown parent, folder mutation, ambiguous alias,
partial folder enumeration or root mismatch falls back to the bounded full
sweep. If that sweep fails, no updated index is returned. Only completed
refreshes advance the saved cursor through the existing conditional-write
path. The previous full-sweep timestamp is retained (24-hour reconciliation
on the next requested change check). Up to eight feed pages, 32 distinct
changes, 16 affected folders and 64 targeted listing attempts are allowed;
failed targeted listing attempts count toward the 256-listing full-sweep
budget. Feed and account requests are separate. This is not a general
subtree delta algorithm; empty or unseen parent folders still require a full
scan. No new durable credentials or access capabilities are stored.

The shared cloud upload engine now retries transient status-query failures
within the existing three-recovery budget, without starting a replacement
session or retransmitting an unconfirmed fragment. Invalid offsets, expired
sessions, nontransient errors and cancellation still stop. After reload the
existing part-boundary checkpoint remains the supported recovery mechanism;
preauthenticated session URLs and ciphertext are not persisted for byte-level
resume. The provisional TXT reader is unchanged in this stage; early canonical
reader activation remains unimplemented. `stage38-smoke.mjs` verifies targeted
refresh parity with a full scan on a mock 12-folder tree for both providers,
multi-page feeds, fallback and failure isolation, and bounded upload status
probe recovery. Live account/CORS and browser validation remain outstanding.

### Stage 39 — committed-chunk provisional reader

The range parser exposes a bounded, read-only capability for chunks whose
canonical boundaries and block counts have already been committed. The
existing 64 KiB preview remains available; its “Read in text blocks” action
opens an expanded reading viewport for committed chunks with previous/next
controls and arrow-key navigation. As more chunks commit, the available count
increases without replacing the displayed text or moving its scroll position.
No additional remote requests are needed to navigate those chunks. Each
published capability is restricted to its published chunk count and is
revoked on encoding retry, scan failure, abort or source closure. Only one
chunk's text is retained by the navigation controller. The final partial
chunk becomes available after the parser finishes. Explicit handoff to the
canonical reader additionally validates the chunk's boundaries, block
counts and exact text against the finished manifest and the existing
content-hash/session checks; it still requires confirmation before replacing
a remembered reading position. No provisional book, hash or progress record
is created. This is a separate provisional reading surface, not early
activation of the full canonical reader; bookmarks, illustrations, reader
preferences and normal pagination are not available there. Stage39 tests
compare provisional chunk coordinates with the canonical manifest and test
revocation, bounds, navigation and explicit handoff. CI exercises chunk-mode
navigation while the mock tail download is blocked. Live browser validation
remains outstanding.

### Stage 40 — opt-in encrypted cloud session recovery after reload

For a sealed local split checkpoint uploaded to Google Drive or OneDrive with
an encryption passphrase, a separate confirmation enables byte-level recovery
across browser restarts. The existing local snapshot is still plaintext and
subject to its 2 GiB limit. The optional upload record retains at most one
additional encrypted part (128 MiB plus envelope overhead), and at most 32 KiB
of encrypted metadata in the same IndexedDB transaction domain. It is written
before sending any fragment. The metadata uses the existing PBKDF2-SHA256
600,000-iteration / AES-256-GCM envelope, authenticated against the set,
destination hash, provider, object name and raw/wire SHA-256. No OAuth token,
plaintext session URL or passphrase is stored. A strong passphrase is necessary;
this does not protect against hostile same-origin code while unlocked.

On reopening the same checkpoint, the user must reenter the same encryption
passphrase and a currently valid access token for the same verified account
and folder, and confirm session persistence again. The saved session endpoint
is validated against the same provider allowlist; the exact original encrypted
wire body is reused, not re-encrypted with new randomness. The engine queries
the server's actual aligned offset before sending any bytes. The existing
remote object is read and verified first (including reserved Google file ID);
only after remote plaintext/hash verification is the upload record cleared.
The final manifest is still published last. Quota failure stops before sending
fragments; the empty provider session may remain until its normal expiration.
An expired/unavailable session or missing/ambiguous Google Range header fails
closed: no automatic replacement session or replay is attempted. The existing
local snapshot may be exported, then deleted explicitly to abandon the journal;
remote objects are not removed. Plaintext, selected-file, direct, and single
file backups still use the earlier in-memory/part-boundary behavior.

The extra confirmation is translated into all 25 supported languages, bringing
the tracked inventory to 313 keys. `stage40-smoke.mjs` uses mock providers and
a transactional IndexedDB model to verify partial receipt, a fresh checkpoint
and adapter, exact ciphertext, server-confirmed offset, invalid bindings,
wrong passphrase, altered bytes, expired session, quota failure and clearing
only after the remote bytes match. Browser CI also exercises actual IndexedDB,
Web Locks and encryption with a mock OneDrive session. Live account and CORS
compatibility remain unqualified. No change to canonical reader activation or
folder-level delta coverage is made here.

### Stage 41: bounded cloud folder delta reconciliation

Complete folder-only change batches from Google Drive or OneDrive can now
refresh the affected subtree instead of re-listing the whole library. The
previous index identifies known parent routes; a fresh authenticated listing
must issue each folder capability. Rename, move, creation and deletion are
reconciled without synthesizing file rows from the change feed. For a move or
deletion the old parent is fully enumerated to confirm the former folder is
absent. Newly scanned rows use the actual current folder names and paths.
The previous full-sweep timestamp is preserved. Index publication retains
conditional revision checks and the existing 4 MiB/5,000 row limit.

Mixed file/folder batches, overlapping subtree changes, ambiguous identities,
unknown parent routes, missing targets, and exhausted scan limits fall back to
complete reconciliation. Targeted attempts are bounded by 64 listing requests
and share the existing overall 256-request budget; no partial targeted result
is returned. A failed full reconciliation retains the previous index. The
periodic full sweep remains enabled. Stage 41 tests both provider adapters
with nested folder rename/move/create/delete, full result parity and fallback.
Live provider API and browser compatibility remain unqualified. This stage
does not activate the canonical reader with an unfinished text index.

### Measured provisional TXT reading (stage 42)

Committed-chunk reading now offers vertical scroll, a measured single leaf,
and a measured two-leaf spread. The provisional display uses the shared
reader typography function and browser layout measurements, with a bounded
single-chunk text window. Forward and reverse navigation retain exact UTF-16
slices; resize and font loading remeasure from the current first-leaf anchor.
If the available viewport cannot fit even one character, scrolling remains
available. The explicit canonical handoff verifies the complete chunk and
restricts the resulting address to the displayed leaf range. These controls do
not write preferences, bookmarks or reading progress. The common canonical
reader still waits for the verified complete manifest; provisional leaf
boundaries and canonical page boundaries are not asserted to be identical.
`stage42-smoke.mjs` verifies contiguous coverage, Unicode boundaries, reverse
navigation and the handoff range; the browser suite also measures real leaves.

### Provisional input ownership (stage 43)

The committed-chunk display uses the shared tap-zone and swipe-direction rules
and configured reader keyboard page shortcuts. Paged leaves accept left/right
edge taps and horizontal swipes; the center remains available for selection.
Selection mode, disabled gestures, vertical motion, cancellation and long
presses cannot accidentally turn a page. In scroll mode the page shortcuts
move one configured screen distance before crossing a chunk boundary.

The existing Standalone gamepad poller routes the four reader page actions to
the focused provisional surface using the saved per-device mappings and chord
resolver. Ordinary modal controls retain their UI mappings. No second polling
loop is created; the underlying iframe is inert while the preview is expanded,
and canonical automatic progress writes are deferred until it is revealed.
Closing the provisional view without accepting a canonical position does not
flush an unviewed canonical position. The handoff still validates the final
manifest and visible range, and subsequent reading uses normal reader saves.
The provisional layout is still separate from the canonical page engine.

Cloud ID/token syntax and isolated CORS request options are shared across
cloud reading, single/split backup, change tracking and upload journal modules.
Change cursors remain distinct from credentials, and provider-specific
endpoint restrictions remain unchanged. `stage43-smoke.mjs` exercises input
cancellation, configurable keyboard and per-device gamepad page routing, modal
isolation, visibility, disposal and validation. The real browser suite checks
the actual preview DOM and canonical ownership handoff.

### Shared line-edge measurement (stage 44)

The provisional forward leaf measures the intact committed chunk suffix and
uses the canonical `resolveReaderPageBoundary` line-edge calculation. It
resolves the resulting edge to UTF-16 code-point boundaries using DOM Ranges
and checks the painted leaf for overflow. Trailing newlines or line-box
rounding may require backing off by a full line; if no safe leaf can be
measured the existing scroll view remains available. Reverse navigation
keeps the existing measured history/fallback. This shares the geometry rule,
not the entire canonical virtual-row engine, and does not publish a temporary
book ID or progress record. `stage44-smoke.mjs` checks the geometry and adapter
edge contract; the isolated layout browser test exercises measured leaves.

### Existing reader engine on a fixed prefix (stage 45, experimental)

While a remote TXT is scanning, the optional “Read downloaded text in reader”
control opens the common local-reader engine in a second iframe on a bounded,
immutable view of the committed chunks. The original download continues once
in the canonical iframe. A distinct ephemeral ID and digest identify the
prefix, not the full book. Refreshing downloaded text explicitly reopens the
reader with a larger verified prefix and the last validated viewport address;
this is not an automatically growing live index. The final handoff checks the
canonical manifest and text using the existing preview address resolver.
The snapshot is revoked on close, scan error, encoding retry, or replacement.

The provisional reader suppresses application progress, recent-reading,
bookmark and preference writes and uses an iframe-local Storage overlay and
IndexedDB transaction guard as defense in depth (not a separate origin or
security sandbox). Existing database reads are available; an initial empty
schema may be created. Mutation API requests are rejected. Some actions are
hidden or restricted in this mode. Closing the snapshot does not accept its
position as canonical. Opening a second reader may temporarily increase memory
and initialization cost. The existing lightweight preview is still available.
The Node fixture checks the actual local reader API on an incomplete prefix,
manual refresh validation, canonical address handoff and mocked storage guards;
the browser suite separately exercises common reader startup and write isolation.

### Transactional prefix refresh (stage 46)

A manual refresh is ignored when no additional committed chunks exist. A
replacement prefix is verified against the current reader's actual viewport
and the old text. Frozen block metadata from a verified prefix is reused;
its full new content digest is still calculated. The previous iframe and
lease remain valid until the replacement reports successful initialization.
On boot failure, invalid prefix or timeout, the candidate is removed and
input returns to the previous reader. The Back button also cancels a pending
replacement. Only one staging iframe can exist; after commit the old iframe
and capability are released. The original canonical iframe still owns the
single download; there can briefly be three frames during a refresh. The
underlying lightweight preview skips rendering and layout work while the
common prefix reader is visible. The user still initiates refresh explicitly;
this is not a continuously expanding in-place index.
`stage46-smoke.mjs` covers the parent lifecycle and verified metadata reuse;
the browser smoke also checks a larger prefix boot and old-frame disposal.

### Append-only prefix digest reuse (stage 47)

The stage 46 Fix 3 baseline includes the Web Locks release barrier, trusted
keyboard test input and the indexed preview viewport height fix. Stage 47
keeps the existing explicit transactional refresh. Within one successful
remote TXT decode pass, the scanner publishes fixed chunk capabilities from
an append-only index and immutable string segments. A private per-pass
registry checks whether a newer capability extends the old one. A copied
capability or one from a new scan/encoding pass cannot establish continuity.
For a verified extension the parent reuses frozen block metadata and forks
its unfinalized SHA-256 state, encoding and hashing only newly committed
chunks. The digest of the complete prefix is still identical to a fresh
SHA-256 calculation. Generic or unrelated readers are fully checked; the
old prefix digest is independently compared to the previously recorded hash,
including when the old and new generic readers share mutable backing data.
The SHA-256 fork is additive in the generated Standalone build only. No
persistent checkpoint, network request, identity change or live in-place
reader extension is introduced. The scanner capability contract is an
internal application invariant, not a security boundary against injected JS.

### Incremental provisional chapter parsing (stage 48)

A provisional snapshot retains at most two normalized chapter-pattern parser
checkpoints in memory. On a verified same-scan extension, the next snapshot
inherits the checkpoints and reads/parses only the newly committed text. The
parser fork preserves the unfinished line, line position, candidate headings,
and truncation state. Only a separate fork is finalized, because stronger
future chapter markers can change earlier heading selection. The full heading
selection still runs for each new prefix. Explicit rebuilds, evicted patterns,
and unrelated readers use a complete scan. No parser state is persisted, and
cancelled work cannot publish a checkpoint. The generated Standalone chapter
parser adds a fork operation; the Server Edition source is unchanged. This
reduces chapter text processing, not necessarily peak memory: heading candidates
are retained and cloned. Reader replacement is still transactional, not an
in-place expansion of the virtual page engine. Node fixtures compare against
the original parser and exercise the common LocalReaderApi; the browser smoke
also checks refreshed chapter parity against a full rebuild.

### Reuse the provisional reader document (stage 49)

A manual refresh of a verified append-only prefix can now reuse the loaded
reader iframe and LocalReaderApi instance. The old and candidate snapshot IDs
remain distinct during the existing transactional reader open. A successful
open commits the candidate source and URL and revokes the old capability.
The application shell, storage guard and input initialization are retained;
the common reader still resets its document coordinates, page measurements,
search state and request scope as required for the new content hash. This is
not live in-place pagination or automatic index growth. Unsupported or
successfully recovered refresh attempts use the previous two-phase iframe
replacement path. An unrecoverable same-frame open, cancellation or timeout
revokes its capabilities and returns to the lightweight preview at the
captured original address rather than exposing a partially opened reader.
No permanent progress is recorded in either temporary path. The stage 49
Node fixture uses the real LocalReaderApi and a modeled reader open and
parent DOM; the browser smoke requires the original iframe and app identity
to survive a successful refresh. Actual browser and device performance
must be measured separately.

### Stage 50 — confirmed recovery of an unavailable encrypted upload session

This extends stage 40, whose default behavior of stopping on an unavailable
session is retained when no recovery confirmation is supplied. In the saved
split backup UI, a fresh explicit resume with encrypted session persistence
can offer to restart just the current encrypted object. Only an actual 404
or 410 response to the initial saved-session status probe qualifies; auth
failures, transport failures, invalid offsets and missing Range headers do not.
Check the immutable remote name (and the reserved Google ID) after the probe
and again after user confirmation. A visible object is downloaded, decrypted
and checked by the existing content verification path, never overwritten.
Google reuses the previously allocated ID; OneDrive keeps conflictBehavior=fail.
The new session endpoint is sealed in one IndexedDB replacement transaction
under the existing checkpoint Web Lock, reusing exactly the old encrypted
wire bytes. No upload fragment may be sent until replacement commits. A quota
failure, refusal or cancellation leaves the prior checkpoint available; an
empty new provider session may remain. At most one replacement is attempted
per saved object in one explicit operation; a subsequent failure stops and
retains the last committed journal. Existing remote parts and the manifest-last
policy are unchanged. Independent devices and Google search visibility are not
globally locked, and this is not a provider-wide duplicate prevention guarantee.

The new confirmation is translated in the 25 supported languages (317
tracked labels). The stage 40 test now has a separate `--expired-session`
mode, run by CI for both deployment paths, exercising 404/410, refusal,
auth rejection, cancellation, atomic quota failure, a second interruption,
exact ciphertext reuse, reserved ID reuse, late completion and conflicting
object detection. The tests model provider responses and IndexedDB transaction
semantics; real account/session expiration behavior still requires live QA.
The browser fixture additionally exercises the replacement transaction using
real browser IndexedDB and Web Locks with a mock OneDrive endpoint. This
fixture is scheduled in CI; local completion is not assumed from Node tests.

### Mixed and nested cloud change reconciliation (stage 51)

The folder-targeted path now resolves a final folder graph from the complete
saved index and a bounded, classified change batch. It supports independent
file/folder changes, nested creates, parent/child renames or moves, and a file
moving out of a deleted subtree. A single fresh traversal enumerates the
required ancestors, directly affected parents and changed subtrees. Folders
not represented in the metadata-only index (including empty folders) are
also enumerated within the existing targeted budget. The final graph is
only a planning hint: every folder is opened using an authenticated fresh
listing capability. Missing expected folders, cycles, duplicate IDs, stale
ancestor names and incomplete listings cause full reconciliation rather
than publishing a partial index. No schema or credentials change; the last
full-sweep timestamp is preserved and the existing 24-hour reconciliation
and listing limits remain. Repeated/ambiguous change-feed IDs and unknown
deletions still fall back. The stage 41 fixture now exercises mixed/nested
changes, cancellation, incomplete listings and parity with a full sweep.
The feed and listings are not a server-side transactional snapshot.

### Integrated shelf actions (stages 52–53)

Stage 52 removed the inline management panel from the shelf status row.
Stage 53 removes the separate Standalone header drawer entirely. The common
library menu provides contextual routes to temporary reading, supported folder
browsing, remote libraries, connected storage, all-library search, recent remote
reading, backup/sync and job management. The existing file importer temporarily
owns the same extra source controls, then returns them to their hidden home on
close. A search shortcut and a settings data-action shortcut open the existing
management forms in a bounded native dialog. Closing the dialog does not cancel
backup/sync; active jobs and pending updates remain discoverable through the
library menu. Local search semantics, the storage schema, and provider transport
contracts are unchanged. The shared Server Edition sources are unchanged; the
Standalone builder installs the contextual hooks in its own generated modules.
Browser qualification covers menu routing, import control ownership, viewport
geometry, language switching, focus return and background job continuity.

### Source-aware shelf browsing and linked-file sessions (stage 54)

Ordinary file/folder imports commit to the common local catalog. A duplicate-only
batch also requests a catalog refresh. The separate temporary picker remains
volatile; the import dialog explains durable import next to its native controls,
not beside the temporary and remote browsing actions.

The integrated all-library search opens with the current native search text;
without a query it is a paged, source-aware catalog. It displays ordinary books,
linked files, OPFS copies, recent remote routes, and saved remote indexes. Ordinary
headers are filtered using the common local adult-tag policy before projection;
remote/linked items have no local classification. The source selector is retained.
Linked/OPFS entries can be copied through the normal import dialog. This is a
read-only projection, not fabricated records in the ordinary catalog. Remote
index entries still require current connection authentication and path verification.

A linked file is opened in an owner-bound reader iframe rather than navigating
the shelf away after requesting permission. The selected File and the recorded
content hash are passed to the owning frame; the parser must still match the
hash, and the same source token is retained for reading state. A denied OS grant
or changed file fails closed. OPFS continues to use the durable direct reader
route. On pagehide (including BFCache), the volatile reader closes and its lease
is revoked once. Copied reader URLs remain invalid outside the owning frame.
No storage schema, permission escalation, server source, or migration of existing
records is introduced. Existing linked and OPFS records are not automatically
copied into ordinary local books.

### Main source-aware shelf (stage 55)

The contextual search-all control now switches the main shelf content to the
existing unified catalog instead of opening a second floating search panel.
The unified search control is moved into the native search row; the ordinary
query, view mode and catalog remain mounted and are restored on return. The
combined catalog uses compact title cards and explicit source filters, including
both recent remote records and saved remote indexes. The menu's existing
search workspace remains a secondary entry point. Ordinary books retain their
normal reader route; linked and OPFS sources retain their explicit open/copy
routes; an indexed remote entry navigates to its verified remote folder, not to
an invented local novel ID. Bulk mutations and native metadata filters are not
exposed in the combined view. No persistent storage schema is modified.

The unified catalog and recent-reading projection now honor the ordinary adult
display preference. Since registered external sources and remote index entries
have no reliable adult classification, they are conservatively omitted when
adult content is hidden; this is a display policy, not parental access control.
A policy change invalidates the current projection and cancels stale snapshot
publication. The ordinary local tag predicate is also checked on opening a row.
The explicit source-management and remote-browsing tools remain separate and
are not a security boundary. The new policy note is included in all 23 authored
foreign-language overlays. No automatic classification, remote favorite
mutation or remote deletion is introduced.

### Integrated reading scopes and card presentation (stage 56)

The main unified shelf offers All / Favorites / Recent alongside its existing
source filter. Reading identity is the registered book ID, direct source token,
or previously opened remote revision token; index-only results have no verified
reading identity and cannot be favorited. Favorites use the existing local book
edit journal and delta merge (no new persistence schema). Scope filtering uses
committed favorites, latest reading evidence, and the newest remote route for a
repeated revision. Source/visibility validation is repeated before edits.
Ordinary catalog headers carry only the existing author and optional cover
reference. The common lazy cover renderer is reused, with no remote cover
requests, and object URLs are released on result replacement or close. Ordinary
book info opens the existing local metadata editor; external records have a
placeholder and do not inherit metadata from unrelated local books.


### Contextual first-use and data settings (stage 57)

The ordinary empty shelf provides the existing file/folder importer and remote
library browser as direct entry points. Search/filter/scope recovery remains
separate in the card view; a focused folder or search in the file view retains
its existing recovery actions. No automatic import, network login or storage
permission request is performed on startup. The settings Data tab exposes
local capacity management, connected sources, backup/device sync and current
offline preparation status. It uses the same dialogs as the shelf and does not
create a separate storage or backup implementation. Server restart and catalog
refresh controls stay hidden without hiding the locally supported adult-tag
editor. Existing reader preferences, settings import/export and reset behavior
are preserved. No data migration or change to the server source is introduced.


### Backup workspace destination and sync controls

Backup and Restore offer a local/remote destination choice; only that group of
existing tools is displayed. Device sync displays the three existing sync scopes.
Settings provides direct Backup, Restore and Device sync entry points. Changing
purpose or destination hides other tools without closing them or cancelling
their running jobs. Job controls return to the original purpose and destination.
Explicitly closing a split tool retains its existing cleanup policy. Starting
sync or selecting Sync now can run immediately within its own visible management
workspace; scheduled ticks remain blocked by open dialogs and other modals block
manual ticks as well. Existing network, encryption, transfer, confirmation,
format and storage limits are unchanged. No new stored preferences are added.

### External book annotations (stage 59)

In the unified shelf, use **Book information** on a linked file, an OPFS item or a previously opened remote revision. Edit the display title, author, comma-separated tags, classification (unclassified, general or adult), and optionally select a local raster cover of at most 5 MiB. Reset clears the annotation when saved. The original filename stays searchable. Unopened remote index entries cannot be annotated until a stable reading revision exists. Neither source bytes, file permissions, connection paths nor reading IDs are changed. A remote revision change does not inherit annotations.

The separate IndexedDB stores hold up to 2,000 annotation records, including reset records; cover bytes are fetched separately from list headers. A metadata revision check prevents stale editors from replacing newer changes. Annotations are local to the browser origin, are not yet included in backup/restore or device synchronization, and may remain after a source is forgotten. Clearing site data removes them. They are a shelf presentation layer, not reader title overrides or provider-side metadata. When adult content is hidden, the unified shelf and recent reading show external items only when explicitly classified general and not matching an adult tag (including custom adult tags); this is a display filter, not an authorization or age-verification boundary.

### External metadata transfer and common shelf cards (stage 60)

The unified shelf uses the ordinary shelf's card renderer with a presentation
projection. Source badges, reading position, favorites, local/external cover
loading and the existing book-info action share the card layout; external
IDs never enter the ordinary catalog or bulk mutation handlers. The unified
catalog, filters and paging remain separate from the native shelf pipeline.

Portable unified backups and split unified backups (including their existing
remote transports) now carry an optional external metadata block with titles,
authors, tags, classification, cover blobs and revision timestamps. Old
backups remain readable; older clients cannot read backups containing the new
block. The ordinary-only backup format does not include external annotations.
There is also a standalone `.munloom-metadata` export/import in the local
backup and restore workspace. It is a checksummed, **unencrypted** local file;
handle it as private data. The metadata payload is bounded at 32 MiB, including
headers and cover bytes. Individual covers remain limited to 5 MiB. Oversized
exports fail explicitly rather than omit metadata. Existing records are preserved
on manual restore. A linked source restored as OPFS maps the annotation only
when the verified token matches. Other unavailable-source annotations remain
stored for future registration. The metadata transaction is atomic; the entire
multi-store library restore is not globally atomic.

The metadata-only sync scope requires encryption, uses separate HTTPS snapshot
URLs ending in `.munloom-metadata`, and exchanges only annotations and covers
for registered revisions, without source files, paths or credentials. Both
endpoints must support the existing conditional snapshot protocol. Newer
annotation timestamps win, with revision ordering as a tie break; clocks should
be synchronized. The full snapshot scope also transfers metadata using the
existing full-sync encryption policy. Reading-only and connection-only sync
retain their original scopes. Local cleanup is not synchronized as deletion.
Metadata-only transfer's encrypted wire payload must also fit the 32 MiB cap.

Cleanup is manual: preview records absent from registered sources and recent
remote history, then confirm deletion. Remote history eviction can make an
annotation a cleanup candidate; review the preview before deleting. The current
registration set and stored revision are checked again before deleting metadata
and its cover. No source file, reading position, permission, or remote object is
deleted by this action. Clearing an annotation through its editor remains the
way to synchronize a reset. No automatic cross-device garbage collection occurs.

### Shared catalog selection and reader chrome (stage 61)

The mixed shelf now obtains ordinary visible books through the same local API
selection and resident catalog snapshot as the ordinary shelf. The generated
Standalone catalog predicate also handles the mixed projection's tokenized
search and reading scopes; the ordinary URL query remains unchanged. The
mixed projection does not enroll external routes in the ordinary catalog or
mutation handlers. Remote indexes and external source validation remain
separate, as do native file-tree, facet and virtual-scroll behaviors. The
previous bounded search-header reader remains a compatibility fallback if
the host lacks the shared selection API.

User tags and genres are searchable in the mixed view. Explicit page navigation
uses a separate control row and restores focus to the result status. Cover
resources are released on hidden/pagehide and mounted on return. The temporary
reader gains a compact title and close toolbar with common theme tokens; the
preview offset follows the same reserved chrome height. No reader coordinates,
permission handoff, backup format or persistence schema changes.


### Native reader back and volatile session cleanup (stage 62)

A ready temporary/linked/remote reader uses its existing Back to library action
(including the existing toolbar menu and reader shortcut). The action asks the
owning shelf to close the current iframe, rather than navigating the iframe
to another library. A remembered reader awaits its existing progress flush;
if saving fails, the existing confirmation permits staying or closing anyway.
The owning window and source token must match. Repeated exits are coalesced,
and close revokes the lease and releases the source. A recovery-only close
button remains while booting, on a boot error, or while the parent preview owns
the screen. Its layout space is removed when the canonical reader is ready.
For a ready provisional reader, native Back returns to the parent preview
without persisting its read-only position; the preview's close action can
then cancel the whole session. Top-level ordinary/OPFS reader navigation and
Server Edition sources are unchanged.

### Source-qualified folder filters and bounded card rendering (stage 63)

The unified shelf now offers a collapsible filter area using the existing
filter trigger, count badge and commit controls. Ordinary folder paths use the
same normalization as the local catalog. Remote folders are grouped by the
registered profile ID and saved folder trail, not by display names. Only known
saved-index folder labels are presented; absent intermediate labels are not
invented. No remote scan, permission request or source mutation is triggered
by browsing this projection. Each folder level mounts at most 100 children.
Folder counts are counts of the current adult-policy-eligible source rows,
not counts after text or detailed filters. Linked and OPFS items are grouped
by storage kind because their records do not contain durable folder ancestry.

Tag inclusion/exclusion, author and publication status use the common catalog
predicate. Values are comma-separated exact matches, and exclusion takes
precedence. New entries reset the projection filters without changing native
shelf settings. The folder index is built lazily and discarded immediately
on catalog or visibility-policy invalidation. Empty filtered results offer
reset instead of suggesting a new import. Remote scope explanations are moved
into the filter area to reduce the always-visible header content.

The existing 100-card page remains bounded, but cards now mount in batches of
20 separated by animation frames. A superseding query, close or pagehide
prevents old batches from publishing. Shared cover rendering is incremental.
This is cooperative rendering, not the ordinary shelf's virtual-scroll engine;
full virtual-scroll and native folder-tree UI reuse remain future work. No
storage schema, reader session, server or shared source file is changed.


### Stage 63 Fix 2: direct reader exit persistence

The remembered temporary reader sets an exit fence before capturing its final
position. Only the explicit exit save may sample while the fence is active;
background, lifecycle and checkpoint saves are blocked through iframe teardown.
Earlier direct writes are serialized ahead of the final captured snapshot and
the canonical committed position must match before closing. Choosing to stay
after a failed save removes the fence. Pagehide checkpoints remain best effort;
the frame is sealed before hiding or removal. The browser smoke records the
position before exit, the explicit saved snapshot and the persisted position,
without relaxing the existing block tolerance.


### Stage 63 Fix 3: explicit direct-text position intent and browser exit

Fix 2 evidence showed a position change before the explicit exit save, not an
acknowledged final save being overwritten by teardown. A new direct scroll-mode
text block jump cancels outstanding viewport/anchor corrections both before
and after manifest resolution, unless superseded by another input or reader
session. Exact start-of-block jumps without an explicit character use the
existing measured slider positioning path; other navigation is unchanged.
The exit write fence and existing position tolerance remain in place. The
browser fixture observes stable geometry at the requested block without retrying
navigation, before and after saving and after reopen. Back-button dispatch in
embedded readers now runs from the parent automation context, since returning
from the actual provisional back button can synchronously detach the child.
The test still checks the expected removal and preview restoration.

### Stage 63 fix 4

The temporary-reader loading/preview exit action is an overlay: removing it does not change the canonical iframe viewport. Exact same-revision scroll-mode text resume uses the existing measured anchor path and observes geometry before accepting an initial position; an explicit same-chunk seek may reapply the target once after stable drift, with session/chapter/input-version guards and a bounded observation window. Ordinary readers, paged readers, and comics retain their existing navigation. The existing two-block browser test tolerance is unchanged. Resume of an encrypted upload journal materializes and verifies owned ciphertext before replacing or clearing the IndexedDB record; this costs up to one additional bounded wire object (128 MiB plus envelope). The browser mock consumes uploaded bytes instead of retaining storage-backed Blob references.

### Shared view settings and bounded card scrolling (stage 64)

The main unified shelf uses the existing View menu, including automatic/detailed/compact/horizontal card layout, width presets, title/recent/random order and the existing shuffle seed. Settings remain device-scoped in the ordinary shelf's storage; no second preference store is created. The ordinary-only smart shelves and title-jump switches remain hidden in the unified view. The modal search uses the same card settings and ordering but keeps its 100-result page controls. Recent ordering uses the reading timestamp where available, otherwise the local registration timestamp; index-only items have no fabricated reading timestamp.

For large main-shelf results, the initial page is 48 cards. Scroll toward either edge to load the next/previous page; the existing Previous/Next controls remain available. The window retains at most three pages (144 cards), releases covers belonging to evicted cards, and reuses the ordinary shelf's actual measured DOM scroll anchor with a source-qualified identity. Incoming pages are built in batches of 20 off-DOM and committed only while the original query is current. The page grids keep their row membership when other pages are pruned; an incomplete last grid row can occur at a page boundary. The scrollbar represents the mounted window, not the estimated height of all results. This is the bounded bidirectional card-window approach, not the fixed-height virtual file-tree renderer. A catalog refresh attempts to locate the same visible source-qualified card or its fallback within the new sorted result and restores an adjacent page window. New queries, filters, sort changes and new search entries reset the window. External IDs are not installed in ordinary catalog mutation or selection handlers.

### Shared shelf navigation (stage 65)

The native view tabs switch the combined shelf between cards, folder-list and explorer views. Source-qualified folder routes are never passed to the native file move/delete handlers. Folder-list and explorer views use existing novel rows and folder controls, with breadcrumbs, at most 100 child folders at a time, and the bounded 48-row/144-row window. With an empty query, all scope and no detail filters, the current folder shows its direct items; searches and detailed scopes include descendants. A remote item with no named indexed ancestor belongs to its nearest known folder. Folder counts describe the policy-visible source catalog before query and detail filtering. This is drill-down navigation, not the full native multi-branch expandable tree. No additional provider requests are issued for browsing saved folders. The native folder action menu and drag/drop remain unavailable for external works.

The existing title drawer jumps into the current filtered title-sorted card result, using the same initial classification as the ordinary shelf. Other sorting modes and list views do not use title jump. The existing smart-shelf manager saves and reopens combined source, folder, query, scope, filters, sort and view conditions in a separate per-device storage namespace. It does not change the ordinary smart-shelf collection; pinned tabs remain ordinary-only. A missing saved folder is rejected rather than silently broadened. Combined view mode is retained during the current page session and may be saved in a smart shelf. Presets are not included in portable backups or sync.


### Single source entry (stage 66)

The shelf header now contains one source selector (ordinary, all, linked, OPFS,
remote, recent remote, saved remote indexes). The standalone search toggle and
separate workspace search panel/menu entry are removed. Only the active search
field and shelf surface are visible. Ordinary remains the initial source on a
new shelf document and uses the existing native file-management surface; all
other selections use the combined renderer, without exposing external source
identities to ordinary bulk/move/delete handlers. The source picker is disabled
while native bulk selection is active; its transition guard also checks live
busy state. The ordinary search and native view are retained when returning to
ordinary. Entering the combined view starts from the ordinary query and view,
with all reading scopes and detail filters reset; changing between combined
sources keeps query, reading scope and non-folder detail filters, while resetting
the source-qualified folder. Combined source selection is page-local; no new
persistent preference or navigation history is introduced.

Combined smart-shelf records from earlier versions with an ordinary-only source
are restored as the all-source view restricted to their original ordinary folder
(or the ordinary root). Incompatible folder roots are rejected. If the selected
folder disappears during a catalog refresh, the filter remains restrictive until
the user explicitly clears or changes it; it does not expand to the full catalog.
Existing stored smart-shelf records are not rewritten, and ordinary smart-shelf
storage and original file-management behavior are unchanged. No reader, backup,
provider transport or server source change is required. The full native and
combined renderers remain internally distinct.

### Stage 66 Fix 2 — bounded shelf layout stability

The unified card window (at most 144 mounted cards) uses exact card layout rather than the native unbounded shelf's `content-visibility: auto` intrinsic height estimates. Cover lazy loading remains enabled. The browser fixture follows the measured current bottom when layout changes, without invoking the next-page operation directly or relaxing the edge threshold. Ordinary shelf CSS and server sources remain unchanged.

### Stage 67 — combined smart shelves and remembered navigation

Combined smart shelves can now pin up to three of the existing twenty saved conditions in the shared shelf header. Their controls use the existing manager, stay separate from ordinary file-management scope tabs, and apply the saved source, qualified folder, filters, view and sort.

The **Reopen search results** checkbox is opt-in and stored only on this device. It restores the last combined source, query, scope, folder, filters, view, random seed and (when still present in the current policy-filtered result) source-qualified visible-card anchor on a new library document, including return from the reader. Switching explicitly to the ordinary shelf clears the combined checkpoint. Turning the checkbox off removes it. A missing folder remains restrictive. No reading record, adult-display preference or permission is changed. The checkpoint is not included in backups or sync.

Combined smart shelves are an optional checksummed header field in portable backups and the split set manifest, including encrypted remote portable snapshots and split transfers. Older backups without the field remain valid; older software may ignore it. Restore/portable sync add missing records only: local ID or case-insensitive name wins, at most twenty records and three pins, 512 KiB collection bound. Incoming pins above the local limit become unpinned. Existing native smart shelves are not transferred. Deletion, renaming, pin changes and conflicting edits of an existing ID do not propagate; a deleted preset can reappear from another snapshot. This is additive exchange rather than authoritative bidirectional editing. Saved query and folder conditions are included in the selected backup; they are not credentials. Local unencrypted backups should be handled accordingly. No new provider, OAuth or permission access is required.

### Stage 68 — source shelf layout and expandable folders

All source-aware shelves share the native fluid desktop width and mobile safe-area gutters. The generated library page loads the Standalone stylesheet after the shared stylesheet chain; the reader's stylesheet order is unchanged. The source selector still routes ordinary file management through the existing native surface. The combined shelf uses the common scope-button treatment for All, Favorites and Recent, with the same canonical scope value used by saved smart shelves. Filters, count and refresh controls align to the same content width as the cards; the old fixed 1180px content cap is removed. Existing card size/layout preferences and the 144-card scrolling window are unchanged.

Folder-list mode supports simultaneous expanded branches with independent expand/collapse controls, selected-folder highlighting, breadcrumb navigation, and at most 100 visible folder rows per page. Expansion does not change the selected folder or fetch remote content. The tree uses the policy-visible indexed folder model; it does not invent missing provider paths. The explorer mode retains direct-folder navigation. No external source identity is introduced into native file mutation handlers. Expansion state is session-local; smart shelf navigation and saved folder conditions retain their existing format.

Smart-shelf backup and synchronization retain the additive merge policy from stage 67. Propagating remote edits and tombstones is intentionally not included in this layout/navigation change; it requires an explicitly enabled, versioned operation ledger and safe cross-tab writes so a legacy backup cannot silently resurrect or delete a shelf.

### Stage 69 — revisioned combined smart shelves

The existing combined smart-shelf manager supports renaming an existing shelf
and updating its saved conditions to the current view, without changing its
ID. The ordinary smart-shelf manager and storage are unchanged. The new
manager actions wrap below the title on narrow screens and use the common
modal, confirmation and language systems.

The full portable device snapshot exchange now synchronizes combined shelf
creation, name/condition/pin changes and deletion. Both devices should run
Stage 69 or later. Reading-only, connection-only and metadata-only sync do not
transfer smart shelves. The existing foreground schedule, optional encryption,
ETag protection and original-file additive policy are unchanged. The portable
consent explicitly identifies smart-shelf modifications and deletions; no book
file is deleted by smart-shelf sync.

The versioned local ledger (`librarySmartShelvesStandalone.v2`, schema 1) is
stored as a single scoped localStorage value. The old array is migrated on the
first mutation; the old key is left intact but is no longer authoritative once
the ledger is present. A corrupt ledger fails closed instead of falling back
to the old array. Revisions are increasing logical counters (no clock sync
required). A higher revision wins for an immutable ID; equal revisions use a
deterministic canonical-record comparison. This is whole-record conflict
resolution, not per-field merging. A tombstone always wins against any live
record of that ID; re-creating a shelf requires a new ID. A legacy unversioned
snapshot only adds previously unknown IDs. The existing UI limits of 20 saved
shelves and 3 pinned shelves remain: concurrent excess records are retained
in the ledger, with deterministic ordering, visible-name disambiguation and an
overflow notice. Excess active records become visible as earlier records are
removed; excess pin intentions remain in the ledger. The ledger has a 512 KiB
and 2,048-record bound (including tombstones); no automatic tombstone expiry.
Exceeding a bound fails without discarding records. The portable header's
existing 1 MiB limit and split manifest's 2 MiB limit also still apply.

Portable/split backups carry the new ledger and the legacy visible projection;
a mismatched projection is rejected. A last-shelf deletion is exported even
when there are no visible shelves. Manual restore remains additive: it imports
visible missing rows and unknown tombstones but neither deletes nor overwrites
existing local shelves. It does not restore overflow live records as new rows.
For the full device snapshot exchange only, versioned peer and previous own
shelf ledgers are merged. Even when the reading sync option deliberately skips
restoring the previous own book/reading snapshot, the shelf ledger is recovered
separately. Legacy clients cannot propagate deletion; do not alternate between
old and new releases when using smart-shelf sync. Removing all site data also
removes local deletion history. Simultaneous writers in separate same-origin
tabs are not a transactional cross-tab store; use one active editing/sync tab
per device. Existing credential, handle, navigation and ordinary-shelf storage
exclusions remain.

### Stage 70 — native management presentation

Standalone management dialogs now use the common `local-import-dialog` visual
class rather than a separately styled dialog shell. Their own management marker
and existing selectors identify the different functional controllers. Folder and
remote browsers use the native dialog header, with the existing close action in
that header; external metadata uses the same surface and retains its original
save/cancel footer. The workspace preserves its bounded scrolling body and
backup disclosure lifecycle. Backup purpose/destination buttons use the native
import tab styles, and connected-source actions and cache settings use common
section/action styling. Persistent labels on remote connection, authentication,
cloud backup and synchronization fields stay visible during entry; hidden
provider-specific fields hide their label containers as well. Existing file and
part-number labels in the split tool remain in place. No credential persistence,
provider, backup, reader or catalog policy changes are intended. Native import
dialog locators explicitly exclude management dialogs, including nested backup
operations. This is visual primitive reuse, not replacement of the separate
management workflows. The full app still requires real cross-browser QA.

Only the selected workspace section is visible; the job monitor can reopen its original tool without rebuilding the mounted backup controllers. The remote cancellation action is visible only during a live operation.

### Stage 71 — shared item action sheet and source facets

The combined shelf's card and file-row ellipsis buttons use the actual native list action sheet and modal focus manager. A temporary projection-only action list exposes read/folder navigation, favorite, book information and copy-to-local only when the row supports them. It never writes an external identity to the native action target. Native mutation/export controls are hidden while the projection is open; cleanup restores the original sheet on cancel, Escape, refresh and native open. Copy is no longer a separate card/row footer button. Existing ordinary file management remains unchanged.

Combined filters use the native option and active-chip styles. Available tag/author/status counts are drawn lazily from the policy-visible source catalog, before query/folder/detail filters, and cached per catalog and source. Each option group displays at most 100 candidates per page. Tags/status cycle include → exclude → clear; authors toggle include/clear. Filter draft changes commit on Apply, while folder selection and active-chip removal remain immediate. Existing typed conditions can be entered in the collapsed manual section. Status exclusion survives reopening and saved preset restore. The empty linked/OPFS shelf offers the existing source management dialog. The full native filter popover and source management's record-level destructive controls remain separate; no file permissions, storage schema or sync policy changed.

### Stage 72 — file addition and source registration

The existing native file-import dialog now groups copied-file imports (including
TXT import-and-read), original-file links and OPFS storage, temporary reading,
and local/remote browsing. The actual registration controls and OPFS file input
move from source management into the import view on open and return to their
original location on close. There are no duplicate pickers or alternate storage
implementations. Unsupported registration groups are hidden. The source manager
continues to own its registered entries, removal, export, cache and capacity tools.
The native drop zone still copies into the ordinary library, never implicitly
registers an external link or saves an OPFS copy.

A page-local admission gate protects original-file registration, OPFS writes and
local folder selection against native import/maintenance overlap and repeated
registration. The import dialog disables conflicting controls, view switches and
its close action while that gate is held; an OS picker cancellation or completed
operation releases the gate. File-input handlers check admission again on selection.
Status is shown in the import surface as well as source management. Existing data
formats, direct-size limits, reader behavior, permission requests and sync policies
remain unchanged. This is a single-page UI guard, not a cross-tab transactional lock;
registration is not newly made abortable after file selection. The folder and
remote browsers retain their separate modal navigation and existing ownership.

### Stage 73 — connected-source item actions

Connected-library management rows expose a single item-action button. The
same action-list renderer used by combined-shelf projections is hosted inside
the existing native management dialog; it does not stack a body-level action
overlay over the native dialog. Linked and OPFS items retain read, original
export, copy-to-ordinary and removal; folder connections retain browse and
forget only. Removal stays a confirmed management-only operation: linked
originals and folder contents are never deleted, while OPFS removes the
app-owned stored copy. Cancel/Escape returns to the selected row; refresh,
source change and closing the manager invalidate the action view. The manager
closes before a successful read, copy or folder-browse handoff, after the
file/permission has resolved; a closed or superseded management visit must
not launch a late surface. Source actions still use existing storage and
permission handlers. No native mutation identity or new storage format is
introduced. A real cross-tab transaction/permission lease is not added.

### Stage 74 — remote item actions and preview chrome

Remote listing files now use the shared action panel inside the current remote
browser, with full-download temporary reading, range reading only when the
session and file type support it, and copy to the ordinary shelf. Unreadable
entries have an explanation rather than disabled action buttons. Folders and
search-result folder links still navigate directly. Escape/Cancel restores the
list and focused button; action selection checks the active session and listing.
A late read/copy result after dialog closure cannot launch another view. The
existing revision and range checks, reader position policy, and session transfer
are unchanged. Preview controls use common theme tokens and 44px touch targets;
the canonical reader iframe dimensions and provisional leaf geometry are not
changed by the new CSS. Full cross-browser application validation remains needed.

### Stage 83 — direct WebDAV connection troubleshooting

A native client (such as RaiDrive) and a browser are not equivalent: the browser must pass CORS preflight. Direct Basic/Bearer DAV collection URLs now receive a missing final slash locally, including saved profiles. Redirects remain prohibited. HTTP, credentials in URLs, queries, fragments, encoded separators and unrelated-origin response links remain rejected. A 207 response whose paths are all outside the selected collection now reports a reverse-proxy/path mismatch rather than an empty shelf. Whitespace around XML status, size and ETag values is tolerated. The root resource, when present, must identify an accessible collection. Direct DAV listing and full download now share cancellation/deadline handling (30s listing, 120s full download).

Check the exact PWA origin (scheme, host, port, no repository path) and final HTTPS collection URL. The following unauthenticated preflight does not send a password or modify storage:

```sh
curl -sS -D - -o /dev/null -X OPTIONS \
  -H 'Origin: https://your-account.github.io' \
  -H 'Access-Control-Request-Method: PROPFIND' \
  -H 'Access-Control-Request-Headers: authorization,content-type,depth' \
  'https://nas.example.net/dav/novels/'
```

Expect a 2xx response with the configured `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods` including `PROPFIND`, and `Access-Control-Allow-Headers` explicitly including `Authorization`, `Content-Type`, `Depth`. OPTIONS must not redirect or demand credentials. Actual responses (including errors) also need the matching origin header. Reading requires GET and `If-Match`; range reads additionally require `Range` and exposed `ETag`, `Content-Range`, `Content-Encoding` when present, and `Retry-After` when used. A readable file still requires a strong ETag, bounded size and enforced conditional reads. Do not globally disable CORS, TLS validation, or authentication. Digest/NTLM/cookie-only authentication is not implemented by this direct adapter. Browser errors may conflate network, TLS, CORS, and redirect failures. Check DevTools Network/Console; never share Authorization headers or passwords. If the DAV endpoint cannot support browser CORS, configure a dedicated read-only reverse proxy with the appropriate exact-origin policy, or use a browser-compatible storage provider.

### Remote library connection checks (Stage 84)

Each of the five connection choices owns dedicated form controls. Only the current provider is submitted; credentials are cleared on provider/profile change. Google Drive and OneDrive use a publisher-configured OAuth client ID and sign-in button, with a manually issued access token under Advanced settings. S3 prefix, temporary session token remain advanced options. Saved connection profile schema and reading identity remain unchanged.

| Connection | Verify before connecting |
|---|---|
| WebDAV Basic / anonymous | Final HTTPS collection URL, valid TLS, Basic credentials if needed, PROPFIND Depth 1 and OPTIONS CORS |
| WebDAV Bearer | Same collection and CORS requirements; token must be valid for the target resource |
| S3 / R2 / MinIO | Bucket URL rather than a console URL, correct region (R2: auto), bucket list and object read permissions, required SigV4 headers and CORS |
| Google Drive | Drive API, Web OAuth client, exact authorized JS origin and read-only consent; manual tokens need read scope |
| OneDrive | SPA registration, exact redirect URI, delegated Files.Read permission, account drive availability, allowed preauthenticated download host |

The browser cannot distinguish all TLS, CORS, redirect and network failures from an opaque fetch error. No insecure TLS override, automatic cross-origin redirect or credential-forwarding fallback is provided. Strong exposed ETag and valid size are still required for DAV/S3 file reads. Cloud connections remain full-download only. Directory and metadata requests have a 30-second connection-owned deadline; full reads have a 120-second deadline. Closing a connection or cancelling a request aborts pending list/download operations, including S3 and both cloud adapters. Existing range-reader timeout policy is unchanged. Actual provider credentials, NAS, cloud service interoperability and browser CI are required to qualify a deployment.

### Stage 86 — static-only cloud sign-in

SMB/FTP/FTPS and the Gateway runtime are retired. Existing Gateway profiles and their recent paths are excluded from the active profile list (not converted to DAV). Reading records are retained. Historical translation keys are retained for compatibility. Direct WebDAV requires browser-compatible CORS; no central relay is provided.

Publisher setup (once per deployment): enable Google Drive API, configure consent and a Web OAuth client with authorized JavaScript origin `https://yureon.github.io`; configure an Entra SPA application with personal Microsoft accounts enabled, delegated `Files.Read`, and exact redirect `https://yureon.github.io/Munloom-Standalone/microsoft-oauth-return.html`. Set repository Actions variables `MUNLOOM_GOOGLE_CLIENT_ID` and `MUNLOOM_MICROSOFT_CLIENT_ID` to the public client IDs. No client secret. For other static builds use environment variables of the same names. Empty IDs disable usable interactive sign-in and produce a publisher-configuration error; manual token entry remains advanced. Google restricted Drive scope may require verification for public distribution. Users sign in and grant read-only access; the listing opens automatically. No cloud token persistence or automatic refresh.


### Stage 98 — Google Picker / per-file access

For the published reader, Google interactive sign-in now requests only `https://www.googleapis.com/auth/drive.file`. This is not a read-only OAuth scope: Google allows modification of authorized files, but the reader's selected-file transport makes GET requests only. The independent, advanced manual-token backup tools are not connected to the Picker grant.

In the existing Google Cloud project, enable Google Drive API and Google Picker API. Set the OAuth consent scope to `drive.file`, keep the Web application client and exact JavaScript origin `https://yureon.github.io`, create a browser API key limited to the Google Picker API and appropriate website referrers (`https://yureon.github.io/*` and `https://docs.google.com/*`; see the official Picker documentation), and locate the numeric Cloud project number (not the project ID). All three identifiers must belong to the same project. Set repository Actions variables `MUNLOOM_GOOGLE_CLIENT_ID`, `MUNLOOM_GOOGLE_API_KEY`, `MUNLOOM_GOOGLE_PROJECT_NUMBER`. No client secret. The existing Microsoft variable is unchanged.

In the library, choose Google Drive, connect, sign in, select up to 16 individual files in Google's Picker (folders are navigable but not selectable), then choose temporary reading, copy, register the original, or batch copy (128 MiB total). Whole-drive listing, folder recursion, indexing and automatic change checks are not available for this Google connection. The library requests metadata/content only for the returned IDs; unsupported files are skipped. The OAuth grant stays in memory. On reconnect select the original file again; a new snapshot identity is derived using the Drive account permission ID. Old pre-Picker reference tokens are retained but may not match the new identity; open as a new book only with explicit consent. Existing registered references are not overwritten by this operation; remove the old reference and register the newly selected original when ready. Copies already stored locally are unaffected.

The old Stage 20/84/86 Google library instructions above describe historical versions, not the current deployment. OneDrive, S3 and WebDAV keep their existing connection flows. Test actual Google authentication, Picker SDK CSP, API key restrictions, download, account switching and mobile popup behavior before public release. Official guide: https://developers.google.com/workspace/drive/picker/guides/web-picker-sample

### Large WebDAV archives: disk transfers

For a supported archive up to 1 GiB, **Register remote original** uses a one-byte, revision-pinned Range probe for files over 128 MiB. This stores a range reference, not a content digest or an offline copy. The same strong ETag, size and connection scope must match on reopen. **Save file in OPFS** requires browser OPFS writable file support; it streams a GET with If-Match into a private file, checks exact length and ETag, verifies the received bytes against the SHA-256 of the written file, validates the archive and only then commits the source record. The source can be opened offline or exported from the connected library/storage menu. **Copy to local library** for large archives uses the same disk staging and existing native import engine, then deletes staging on completion or ordinary failure/cancellation. Existing native ZIP member, inflated text, image, metadata and quota safeguards are unchanged. The original remote resource is never modified.

A transfer has a 30-minute deadline and displays byte progress. Cancelling stops subsequent reads/writes; already committed ordinary imports are retained. The ordinary save and copy actions do not retain partial transfers; the separate resumable download action is described below. A browser/process crash or storage cleanup failure can leave a private unregistered file. Disk capacity estimates are advisory; copies may temporarily require twice the archive size. Large OPFS originals exceed the single-file portable backup limit; use split portable backup or export them separately. Range references do not receive full-content offline-resume aliases. Other providers, bulk copy and in-memory direct TXT limits are unchanged. Large WebDAV TXT support is described below.

### OPFS interrupted-write recovery

New OPFS writes (local originals and WebDAV disk staging) record a private marker before writing when Web Locks is supported. Opening Connected library & storage attempts a nonblocking exclusive maintenance lock; it skips while another tab owns a tracked write. It checks up to 128 tracked markers against the source catalog and removes only unregistered marked private files. Committed sources, external originals and unmarked files from earlier versions are never deleted by recovery. Explicit deletion of a stored copy also records a marker under the shared staging lock before removing its catalog entry. If unlinking fails, the next maintenance pass can retry the private file removal. A failed marker creation leaves the catalog entry intact; stale selections cannot mark a replacement source. This does not extend recovery to unmarked legacy files. Browsers without Web Locks retain controlled failure cleanup but do not perform automatic recovery. The OPFS usage line totals registered source sizes (unknown sizes are flagged), not all storage consumed by the origin. The existing origin-wide quota estimate remains separate. Local OPFS registration also checks estimated available space before reading and writing; an unavailable estimate is not a guarantee of success.

### Interrupted WebDAV disk transfers
During an active disk transfer, a transient network TypeError can be retried at most twice, resuming from the last successfully written byte via `Range` and `If-Match`. Exact ETag, range, content encoding and byte counts are verified; unsupported ranges or changed files fail safely. Cancellation, write errors and incomplete clean EOF are not retried. The ordinary transfer action does not resume after closing the browser or cancelling a job.

### Large WebDAV TXT originals
For supported browsers with writable OPFS and Web Locks, WebDAV TXT files over 32 MiB and up to 64 MiB can be registered by range identity, stored as OPFS originals, or copied through a validated disk staging file to the segmented ordinary library. Raw bytes and normalized text hashes are distinct. Stored originals reopen via the disk text index and require up to twice the original size in temporary storage; initial storage and copy may require three times the original size. Split portable backup preserves both hashes; single-file portable backup still rejects large originals. The raw original remains read-only on the remote server.

Folders with over 1,000 matching entries use a continuous virtualized list, with bounded live rows and previous/next controls that jump by 160 entries. Smaller folders retain ordinary local paging. Search and folder navigation reset the window. The large-list layout clamps long names (full name available via title or the work action panel).

### Resumable OPFS downloads

For named WebDAV Basic accounts on browsers with writable OPFS and Web Locks, choose **Resumable OPFS download** from the remote file action menu. This is opt-in: it retains the filename and unencrypted 4 MiB chunks on this device. Only one retained download is allowed per app origin. Pause, disconnect or close the page to retain completed chunks; cancel with confirmation or use **Discard download checkpoint** in the remote explorer to delete them. An uncommitted final chunk may be downloaded again. Reconnect with the same username, scope and URL, navigate to the same file, and choose the resumable action again. The server must support a strong ETag and exact byte-range responses. Fresh authentication and a one-byte probe are required; changed size, ETag or account cannot append to an existing checkpoint. Local chunks are SHA-256 verified before resumption and during final assembly. The assembled file is checked against the original byte digest and published to the OPFS catalog only after the normal format validation; successful publication removes the checkpoint.

The retained download directory is separate from disposable staging and backup/sync data. It is not a completed source and is not included in portable backups or reading synchronization. Other tabs cannot modify or discard an active checkpoint through the app. A damaged or incompatible checkpoint must be explicitly discarded. Retention depends on browser storage persistence; eviction or clearing site data can remove it. Resume is not automatic, does not store passwords or bearer tokens, and is not supported for WebDAV bearer/anonymous sessions, providers without checkpoint support, or the ordinary-library copy action. Dropbox supports explicit resumable downloads as described below. The existing 64 MiB TXT / 1 GiB archive limits remain; assembling the final source can temporarily require twice the archive size or four times the large TXT size. Capacity checks are advisory.

## Dropbox (read-only remote library)

Dropbox is available from the file-import provider list. Connect using the publisher-configured OAuth app key; no manual token or secret is required. The app requests `account_info.read`, `files.metadata.read` and `files.content.read` only. The short-lived grant stays in memory; reconnect when it expires.

Publisher setup: create a scoped Dropbox API app in the [App Console](https://www.dropbox.com/developers/apps). Select Full Dropbox for existing personal files (App Folder limits access to the app's own folder); enable only the three scopes above. Register the exact deployment redirect URI, for example `https://yureon.github.io/Munloom-Standalone/dropbox-oauth-return.html`. In GitHub repository Actions variables, set `MUNLOOM_DROPBOX_APP_KEY` to the public App key. Never set or embed an App secret. The static build injects the key, and the return page checks the popup origin/state and removes the one-use code from the address bar.

The explorer supports folder navigation, pagination, bounded search/indexing, temporary reading, copying to the local shelf and registered originals. It verifies the account, file ID, revision, size and Dropbox content hash; changed originals or accounts cannot reopen an existing registered snapshot. Registered connections contain metadata only. Existing in-memory limits apply: TXT 32 MiB, supported archives 128 MiB; batch import is bounded to 16 files / 128 MiB. Files with absent or invalid content hashes are not readable. The reader grant does not modify remote files; a separate manual backup and reading-state exchange is described below. Direct revision-pinned Range reading and large remote-only registration are supported as described below. No refresh token is stored.

Dropbox disk transfers: browsers with writable OPFS support disk-streamed single-file copy and OPFS storage of supported archives up to 1 GiB; TXT up to 64 MiB requires writable OPFS and Web Locks. In-memory reads, registered full originals and batch copy retain their previous limits. Resumable OPFS download additionally requires Web Locks and a successful one-byte Range probe with exposed Dropbox-API-Result and Content-Range headers. Resuming requires explicit reauthorization to the same account, profile scope, file ID, revision, size and content hash. The exact remaining range is requested; an ignored Range (HTTP 200) or wrong/missing Content-Range is rejected. The complete assembled file must pass the Dropbox content hash before publication, in addition to local raw-byte verification. An integrity failure retains the resumable checkpoint for explicit discard; no credential is retained in it. Direct range reads and bounded transient retries are described below. Real browser CORS and live-account transfer must be qualified on deployment.

### Dropbox Range reading and reconnect

Dropbox supports revision-pinned TXT (32 MiB, or 64 MiB with writable OPFS and Web Locks), EPUB, CBZ and supported ZIP range reads (up to 1 GiB). Large originals can be registered as range references without downloading their full contents; reopening reauthenticates or reuses a valid in-memory grant for the exact saved profile and verifies the original account/revision token. A one-byte Range probe is required before opening or registering. Each response must expose matching Dropbox file metadata and the exact Content-Range; requests remain bounded by the common reader. The token is a revision identity, not a hash of individual ranges: the provider content hash cannot independently authenticate arbitrary partial bytes. TXT indexing still scans the full text, while archive pages/assets are read lazily by the common ZIP parser. Complete downloads and disk imports still verify the full Dropbox content hash. No full-file checksum claim is made for lazy reads.

An active disk transfer retries transient network errors or HTTP 408/429/500/502/503/504 at most twice, from the last successfully written offset after checking metadata again. Retry-After delays over five seconds, cancellation, write errors, short clean EOF, authorization or integrity failures stop the job. A previously retained checkpoint remains subject to the existing explicit resume/discard policy.

Registered and recent originals can reopen with a short-lived read-only access grant held only in the current document (up to 16 saved profiles, no scope-only or cross-profile reuse). Profile changes, explicit disconnect, authorization failure and pagehide invalidate cached grants; expiry requires explicit sign-in. Each reconnect still verifies the saved account and original revision before opening; no credential or refresh token is written to browser storage, backups or sync. Live account and CORS testing remain required.


### Dropbox navigation and bounded retries

Returning to a parent folder may use a complete first-page listing cached in the current session for up to 15 seconds, with at most eight folders and 2,000 normalized rows per folder. Explicit refresh, root restore, pagination and recursive indexing always query Dropbox. Cached rows are fresh capabilities for the current view only; file reads still validate metadata and revision with the server. Disconnect, expired credentials and HTTP 401 invalidate the cache. Read-only metadata/list RPCs retry at most twice for transient network failures or HTTP 408/429/500/502/503/504, respecting Retry-After up to five seconds; longer waits require manual retry. No persistent list cache or retry of writes is introduced. The operation lifetime helper is shared with Google Drive and OneDrive.

### Dropbox manual backup and reading-state exchange

Use Backups & device sync → Remote backups → the cloud backup section and choose Dropbox. This is separate from the reader OAuth integration: supply a short-lived token obtained explicitly for backup, with `files.content.write` for upload and `files.content.read` for download. A separate App Folder scoped app is recommended for least privilege. Never embed a secret or token in GitHub variables or the static build. The reader continues to request only its existing read scopes.

Each upload creates a new randomly named `.munloom-portable` file at the root of the authorized Dropbox namespace (maximum 64 MiB including any encryption envelope). Record its returned `id:...` and use that ID with a fresh authorized token for download/merge. No overwrite, delete, or automatic upload retry is allowed. The upload sends the expected Dropbox content hash and uses add mode, strict conflict and no autorename. Download verifies the expected ID, extension, byte count and content hash, then the existing backup format and optional authenticated encryption envelope. An ambiguous upload failure can leave a successfully created remote file; inspect Dropbox before repeating the upload.

For reading-only transfer, use Device sync → Dropbox · Reading-state sync only. Upload a new `.munloom-reading` snapshot (maximum 2 MiB including any encryption envelope), then enter its returned ID on the other device and merge. Exchange the resulting snapshot in the reverse direction if desired. This uses the existing known-book-ID filter, freshness merge and bookmark/favorite ledger, including tombstones; it does not copy or delete novels. This is manual snapshot exchange, not a scheduled two-peer Dropbox sync session. The existing WebDAV/S3 sync and cloud split-backup behavior is unchanged. The reader OAuth grant remains read-only. The separate split backup and foreground automatic reading exchange are described below. Encryption is optional with the existing passphrase-based authenticated envelope; unencrypted backups are plaintext. Live Dropbox OAuth, CORS and actual multi-device behavior require deployment validation.

### Box integration assessment

Box documents OAuth authorization-code exchange using a client secret ([token reference](https://developer.box.com/reference/post-oauth2-token)); its developer guidance warns against placing secrets in client-side code ([credential guidance](https://github.com/box/developer.box.com/blob/main/content/guides/authentication/client-credentials/index.md)). No supported secret-free Box OAuth flow suitable for this static deployment was established in this review. A future integration could use a separately obtained short-lived restricted token or an explicitly deployed trusted token broker; browser CORS allowlisting and download redirect/Range behavior must be qualified first. Do not expose an inactive Box button or store an app secret in the PWA.


### Dropbox split backup and restore

Select Dropbox under Remote backups → Google Drive / OneDrive split backup · Dropbox. Use a dedicated backup app/folder and a short-lived token with `account_info.read`, `files.metadata.read`, `files.content.read` and (for uploads) `files.content.write`. Supply the existing folder's `id:...` (retrieve it with Dropbox API Explorer `files/get_metadata` for the folder path). The token must refer to that folder in its authorized namespace. Do not use the reader token or put secrets into repository variables. No team namespace impersonation or root-folder creation is attempted.

The standard split set supports up to 64 GiB / 2,048 parts, subject to quota and manifest limits; individual parts are at most 128 MiB before the small optional encryption envelope. Large OPFS archives already use 16 MiB source chunks. The Dropbox upload API permits requests up to 150 MiB. Every immutable part is created under the validated folder ID (ID-relative path), with add-only mode, strict conflict, no autorename, exact byte size and Dropbox content hash. Existing remote parts are downloaded, decrypted if applicable, and checked against the manifest before skipping. An absent part is recognized only by a typed Dropbox not_found error; permission errors are not absence. The manifest is created last. The standard direct export can recover a lost response via a fresh named-object check, and selected files / the local 2 GiB sealed checkpoint allow part-level resume. Dropbox does not persist individual upload sessions or resume inside a part; unfinished direct export sets may remain remotely. No remote file deletion or overwrite of split sets.

In Remote restore, choose Dropbox and enter the set ID and same passphrase. Download the verified manifest and individual parts for local restore on any supported browser, or choose **Restore split backup** for direct staged restore when writable OPFS and Web Locks are available. The latter downloads one part at a time, verifies it, writes private plaintext scratch with a marker, verifies the stored bytes, and invokes the existing split restore only after all parts have been staged. It preserves existing works and uses incremental (not cross-store atomic) restore. Temporary staging can require considerable disk space; an advisory 3x total-part-size capacity check applies, plus the normal restore checks. Cancellation or ordinary failure removes scratch; existing staging maintenance can recover tracked crash leftovers when no staging job is active. The optional encrypted remote backup does not encrypt the local scratch. No browser-specific RAM or throughput guarantee.

### Dropbox automatic reading-state exchange

In Backups & device sync → Device sync → Dropbox · Automatic reading-state sync, set the same existing Dropbox folder ID, a separate short-lived write-enabled token (the four scopes above), and the same encryption passphrase (12–1024 characters) on both devices. Give each device its own unique lowercase ASCII filename of the form `munloom-device-<name>.munloom-reading` and enter the other device's filename as the peer. For example device A owns `munloom-device-a.munloom-reading` and reads `munloom-device-b.munloom-reading`; device B reverses them. Each foreground session reads both verified snapshots, merges known works' positions, favorites and bookmarks including removal tombstones, and writes only its own file when changed. No novel bodies or credentials are sent in reading snapshots. The snapshot plaintext limit is 2 MiB; encrypted wire format adds the fixed envelope. All automatic exchange snapshots require authenticated encryption. Writes use add-only creation or strict revision-conditional update, never unconditional overwrite; the peer file is read-only. External changes, conflict, damaged data, wrong passphrase, or authorization failure stop the session for review rather than blindly retrying writes. Conditional metadata checks avoid downloading unchanged snapshots.

Start explicitly on both devices. Runs every minute while the shelf is visible and no modal blocks the background tick; Sync now works in the active workspace. Offline/hidden transitions pause, and page closure or token expiry ends the session. Tokens and passphrases are memory-only; no refresh token, Service Worker background upload or automatic restart after reload. Manual snapshot exchange remains available separately. Live Dropbox CORS/OAuth, quota and device sync require actual deployment verification.

### Box (Beta)

Box remote browsing accepts a separately issued, short-lived access token with read-only access to the user's files. It does not perform an OAuth code exchange in the browser, store credentials, refresh tokens, or require a client secret. Developer tokens are intended only for testing and expire after 60 minutes; configure the application's CORS allow-list for the actual deployment origin. Metadata requests are restricted to `api.box.com`; only version-pinned file content requests follow Box's download redirects, and the final HTTPS destination must be `api.box.com` or a `boxcloud.com` host. Cross-origin browser access must be permitted by Box. No CORS bypass is provided. The adapter verifies the file size, version and Box SHA-1 checksum, then uses the existing SHA-256-based local snapshot identity. Full downloads use the existing 32 MiB TXT / 128 MiB archive limits; Version-pinned Range reads and disk-backed copy / OPFS storage support up to 1 GiB for supported archives; TXT up to 64 MiB requires writable OPFS and Web Locks. Resumable downloads require writable OPFS and Web Locks, and verify the final SHA-1 against fresh Box metadata before registration. Partial reads validate each range and version, not the checksum of unread bytes. Box must expose exact 206 Content-Range after redirects; unsupported responses fail closed. Box folder listings reuse a bounded session cache on Up navigation only (15 seconds; explicit refresh, traversal and pagination still fetch remotely). Manual portable backup (64 MiB wire limit in UI) and reading-state exchange (2 MiB) accept a separate short-lived read/write token. Split backup and direct restore use the existing immutable named set format: up to 128 MiB per part, 64 GiB per set subject to account quota. Files larger than 47 MiB use Box chunked upload sessions; verified completed backup objects are skipped on retry, but the unfinished Box upload session itself is not persisted. Direct restoration requires writable OPFS and Web Locks. Automatic reading-state sync is foreground-only, requires encryption and two distinct device filenames in an existing dedicated folder, and updates only the own snapshot using If-Match. It stops on authentication or conflict errors; no refresh token is stored. A new access token is needed when the old one expires. Actual account/CORS testing is required before relying on Box in production.

Official API references: https://developer.box.com/reference/get-folders-id-items, https://developer.box.com/reference/get-files-id-content, https://developer.box.com/reference/post-oauth2-token, https://developer.box.com/guides/authentication/tokens/developer-tokens.

Box backup APIs: https://developer.box.com/reference/post-files-content, https://developer.box.com/reference/post-files-id-content, https://developer.box.com/reference/post-files-upload-sessions, https://developer.box.com/reference/put-files-upload-sessions-id, https://developer.box.com/reference/post-files-upload-sessions-id-commit.
