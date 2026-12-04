# Munloom optional SMB / FTP(S) Gateway — experimental Stage 75

This separate Compose service translates an administrator-configured SMB2/3 or FTP/FTPS read-only root into WebDAV. No inbound dynamic target selection, remote-control API or browser access to upstream credentials. It is **not required** for ordinary Munloom or Standalone. Stage 75's experimental remote profile reuses the existing DAV listing/full-download/index/temporary reading paths. Range reading is disabled for the Gateway profile at both API and UI levels. Do not select ordinary WebDAV to bypass that guard.

## Before deployment

- Test with a disposable, read-only copy of a small library. Use an immutable published root (no concurrent upstream modification). Do not assume a quoted ETag is a content hash: rclone falls back to modification time and size when its backend cannot supply hashes, even with `--etag-hash=auto`. SMB/FTP backends and their revision semantics need live qualification. Same-size/same-time replacement must be tested before allowing mutable roots or Range. This candidate is not production-qualified.
- Use Docker Compose v2 and Python 3; administrator access and a trusted HTTPS reverse proxy on the same Docker host are required. Bind is loopback only by default. Do not expose unencrypted Basic auth over LAN or internet. If your proxy is on another host, arrange an authenticated encrypted transport rather than opening the loopback port to all interfaces.
- One gateway instance serves one root. Choose a dedicated low-privilege read-only SMB/FTP account confined to that root, not an administrator account. For SMB use SMB2/3 only. For FTP use explicit or implicit FTPS with certificate verification; unencrypted FTP requires deliberate opt-in and an isolated trusted network.
- Pinned rclone 1.75.2 includes the fix for unauthenticated non-preflight OPTIONS requests (GHSA-gj73-fh6v-92fj). Verify newer security releases separately before deploying; this is a tag, not a digest-qualified image.

## Configure

From this directory (or extracted standalone gateway ZIP):

```sh
cp .env.example .env
mkdir -m 700 secrets
# Install rclone/htpasswd locally by your preferred trusted method.
rclone config --config "$PWD/secrets/rclone.conf"
# Choose SMB or FTP, enter server/account, enable TLS for FTP.
# Set the named remote and share/subfolder in .env.
# Use a separate Gateway credential, never the NAS account password.
htpasswd -B -C 12 -c secrets/htpasswd reader
chmod 600 secrets/rclone.conf secrets/htpasswd .env
# Set GATEWAY_UID/GID to the non-root owner of the secrets, e.g. id -u / id -g.
python3 -B start.py --check
python3 -B start.py
```

`GATEWAY_REMOTE` must be a named configured remote and nonempty root (`library:share/novels` for SMB, `library:novels` for FTP). `MUNLOOM_ORIGIN` is the exact scheme/host/port of the PWA, **not** its Pages path; e.g. `https://your-account.github.io`. `start.py` rejects wildcard origins, root UID/GID, inline remote strings, traversal segments, missing credentials, insecure FTPS verification and non-bcrypt or inconsistent-cost Gateway credentials. For private roots ensure ownership and mounts allow the configured non-root UID/GID to read secrets. Never commit `.env`, `secrets/`, or logs. rclone obscured credentials are reversible. Protect them as secrets.

For an HTTPS reverse proxy on this Docker host, route a separate DNS hostname to `127.0.0.1:18081`. Preserve `Authorization`, `Depth`, `If-Match`, `Range`, and response ETag/Content-Range. Do not rewrite DAV hrefs or redirect, transform/compress file bodies, cache authenticated responses, or duplicate CORS headers. Restrict methods to GET, HEAD, PROPFIND and OPTIONS at the proxy; rclone also runs read-only. Restrict access to your private network/VPN where possible. Do not permit public open proxy forwarding. Reverse proxy and TLS configuration are host-specific and not included.

## Qualification before connecting

Create the fixture in a **disposable test folder** (the command fails if the file exists):

```sh
python3 -B probe.py --write-fixture /path/to/disposable/test-folder
```

Place that fixture in the Gateway's test root via a trusted administrative path. Then run:

```sh
python3 -B probe.py https://gateway.example.net/ --origin https://your-account.github.io --user reader
```

The probe prompts for the Gateway password, never logs it or sends it in a URL. It verifies actual Stage 74-style PROPFIND properties, filename encoding, auth (including invalid/anonymous HEAD and OPTIONS), CORS preflight with authorization/If-Match/Range, no-store, full GET bytes and ETag, stale If-Match, exact 206 and 416. It never sends mutation methods or changes remote files. A pass does not prove immutable revisions, actual browser CORS, upstream permission isolation or mutation rejection. Separately verify read-only upstream permissions and proxy method policy on disposable fixtures, same-size/same-mtime replacement, disconnect/timeout handling, and Chromium/Firefox/WebKit. Failed full GET/auth/listing: do not connect. Failed Range: keep it disabled; do not bypass using ordinary DAV.

## Munloom connection

After administrator qualification of a disposable immutable root, choose **SMB / FTP(S) via Gateway (Experimental)** in the existing Remote library dialog. Input the separate HTTPS Gateway URL ending in `/` and Gateway username/password. Save a connection profile only if desired; credentials stay in session memory. Use a distinct reading-profile label per account for the persistent index. Recent items and search index reuse DAV path containment and reauthentication. Full reading downloads a bounded file with matching ETag and size and hashes the actual bytes for reading identity. No range action appears and `openRange()` rejects it. No remote source data enters the static Service Worker cache.

## Qualification scope

Local mock contract tests: `python3 -B -m unittest discover -s . -p 'test_*.py'`. They do not boot Docker or connect SMB/FTP. The main Standalone workflow runs these tests and the Stage 75 built-target JS smoke. Live Gateway, actual Samba/FTPS, and browser-device qualification are still outstanding. No published support claim is made.

References: https://rclone.org/smb/ ; https://rclone.org/ftp/ ; https://rclone.org/commands/rclone_serve_webdav/ ; https://github.com/rclone/rclone/security/advisories/GHSA-gj73-fh6v-92fj

## Stage 76 — live qualification and cancellation

The `Gateway live qualification (experimental)` GitHub Actions workflow runs three independent disposable backends: Samba (SMB2+), plain FTP (isolated CI network only), and explicit FTPS (certificate verification, encrypted control and data channels). The workflow is independent of Pages deployment; a failure is evidence that the experimental Gateway is not qualified, not a reason to relax the browser's revision checks. It runs on Gateway changes and can be dispatched manually. Each matrix leg uploads `gateway-<backend>-qualification` with JSON results. `core` covers authenticated listing/full reads, HTTP status and ETag, full-read CORS, read-only mutation rejection and restricted-root visibility. `diagnostics` covers Range, same-size/same-mtime replacement, and restart/recovery. Range diagnostics are intentionally not a full-read gate; passing them alone does not authorize Range. No real NAS credentials are used. Only a disposable fixture is modified or sent mutation methods.

To run locally on a non-root Linux account with Docker Compose v2, `openssl`, and `htpasswd` installed (needs Docker image pulls and an unused loopback port):

```sh
python3 -B live.py smb --report /tmp/munloom-smb.json
python3 -B live.py ftp --report /tmp/munloom-ftp.json
python3 -B live.py ftps --report /tmp/munloom-ftps.json
```

The runner derives the actual service command from `compose.yaml`, adds fixture TLS to the edge and a private upstream, and tears down its uniquely named Compose project. Local CA and fixture credentials are temporary. This tests direct TLS on the Gateway; a production reverse proxy and real browser CORS are still separate qualification targets. `probe.py` now checks that the DAV fixture has a non-collection `resourcetype` and separates full-GET and Range preflights. The browser Gateway session aborts outstanding listing/download requests on close or cancellation, with 30 s listing and 120 s download deadlines including response consumption. A failed full download is not silently retried; the user can retry or refresh. Existing direct DAV/S3 behavior and Gateway Range prohibition are unchanged.


## Stage 76 Fix3 — read-only HTTP edge

The published loopback port now belongs to a small Go standard-library reverse proxy. The rclone container has no published host port, retains bcrypt authentication, `--read-only`, restricted root and resource limits. The edge uses a fixed internal upstream, rejects all methods except GET, HEAD, PROPFIND and OPTIONS, and only answers valid preflight requests for the configured exact origin with an explicit header allowlist (including If-Match and Range). Ordinary OPTIONS still requires rclone authentication. The edge strips upstream CORS/cache headers and sets private, no-store, preserves response bytes/ETag/conditional and range headers. The production HTTPS reverse proxy remains required. Build the edge image with Docker Compose (Go builder tag, not digest-pinned); no new dependencies in the final scratch image. Update both services together using `python3 -B start.py`.

Fix2 live evidence: all three backends completed full reads and rejected anonymous/invalid authentication, but GET preflight and PUT status checks failed. Same-size/same-mtime changes were visible without changing the ETag, and upstream restart did not recover within the test window. Therefore immutable published roots remain required and range remains disabled. Fix3 adds strict mutation statuses and independent edge regression tests; the live suite also distinguishes upstream-only recovery from a gateway restart. The latter is a diagnostic, not a successful automatic recovery. Re-run live qualification before use.

## Stage 77 — bounded recovery and independent instances

The HTTP edge performs at most one application-level retry after 350 ms for GET, HEAD and replayable PROPFIND on transport failure or HTTP 500/502/503/504, before any response is delivered. A DAV body is replayable only when it has a known length of at most 64 KiB and that length is verified. Credentials, path, Depth, Range and If-Match are preserved. No retry on authentication failures, revision rejection, unsupported methods, a cancelled request, or an HTTP response with Retry-After. A partially streamed response is never resumed/replayed. This may recover a brief upstream/transport interruption; it does not restart rclone or guarantee recovery from a NAS outage. The live suite still reports restart recovery separately.

Full-read identity already derives from the SHA-256 of received bytes. The Gateway operation now retains its existing 120-second deadline and disconnect signal through hashing and token generation. A same-size/same-ETag replacement produces a different reading token (tested against the generated static target). This does not prove the remote file was immutable during download; an immutable published root remains required. The real-backend fixture reports SHA-256 differentiation independently of upstream ETag. Gateway range stays disabled; no weaker validation or remote content cache has been introduced.

To configure multiple independent roots, extract/copy the Gateway distribution into a separate directory for each instance, create independent `.env` and `secrets/`, use a distinct hostname, loopback port and `GATEWAY_INSTANCE` for each. Example for a second instance (other settings still required):

```dotenv
GATEWAY_INSTANCE=comics
GATEWAY_PORT=18082
GATEWAY_REMOTE=library:share/comics
```

`GATEWAY_INSTANCE` accepts 1–32 lowercase alphanumeric/hyphen characters and must start with an alphanumeric character. Named instances require an explicit port. `start.py` uses the Compose project name `munloom-gateway-comics` for the example; without the optional key it retains the legacy `munloom-gateway` project. Do not reuse a project suffix or port for another instance, and do not change an existing project's suffix in place (it would create a new project rather than migrate the old one). Configure a separate HTTPS virtual host for each instance and create separate remote-library profiles; do not share secrets or roots unless intentionally authorized. This is independent instance configuration, not a dynamic multi-tenant gateway. Live multi-instance Docker isolation is pending qualification.

## Stage 78 — internal snapshot prototype and Compose preflight

`python3 -B start.py --check-compose` validates the administrator configuration and runs the installed Docker Compose `config --quiet` command without creating containers. Normal `start.py` runs this gate before `up -d --build`; it exits on a configuration error. `--check` still works without Docker. This checks Compose parsing, not port availability, mount permissions, image availability, or actual remote connectivity.

The Go edge now has an **internal, test-only** immutable byte snapshot primitive in `edge/snapshot.go`. The Docker builder compiles and tests it, but deliberately still builds the production binary from `main.go` only. No HTTP route, disk mount, browser capability flag, or automatic remote snapshot download is enabled. The current Gateway transfer behavior is unchanged.

The prototype accepts a complete, bounded, authenticated-caller-provided HTTP 200 response with known length and exact expected metadata ETag, rejects transformed or partial data, reserves aggregate bytes and file count before copying, and computes SHA-256 during capture. It uses an unlinked private temporary file on Linux; incomplete captures release their reservation and no range is made available until capture completes. The exact local bytes (not the upstream metadata tag) determine the quoted `"sha256-…"` revision. Internal range responses require that revision and one explicit bounded range of at most 24 MiB; they return 206 with exact ETag, Content-Range and Content-Length, or reject the request. Closing the handle releases its file descriptor and reservation. The initial complete transfer is still required: this is a consistency and browser-transfer/memory design, not a claim of lower first-open latency or smaller NAS traffic.

Before wiring a public API, implement a short-lived opaque lease bound to the authenticated principal, Gateway instance and authorized path, authorization on every access (including revocation), a dedicated private quota-limited disk mount, capture deadlines, per-principal concurrency/rate limits, lease expiry and cleanup, and cancellation on disconnect. The caller must bind its upstream HTTP request to the capture context; the primitive alone cannot interrupt a blocked arbitrary reader. The snapshot fixes subsequent byte-range consistency, not consistency of an upstream file that mutates during the initial full transfer. Keep the immutable published-root requirement. The existing Standalone `dav-gateway` range guard remains enabled; do not bypass it via ordinary DAV. Live SMB/FTP/FTPS, Docker and browser qualification are required before enabling the feature.

## Stage 79 — opt-in authenticated snapshot API

The Stage 78 primitive is now linked into the edge executable. **Disabled by default**: the normal DAV edge and existing browser Gateway range guard are unchanged. This experimental API is for qualification and the future Range Reader integration, not a new user-visible reading mode. Deploy both edge and rclone using `start.py`; do not expose the private rclone port. A separate HTTPS virtual host rooted at this Gateway is required. Do not enable on a live mutable published root or expose it before live qualification.

### Storage and limits

Set `GATEWAY_SNAPSHOTS=1` in the instance's `.env` to include `compose.snapshot.yaml`. `start.py` creates `snapshots/` in that instance's directory if running as the configured `GATEWAY_UID`; otherwise prepare it explicitly (e.g. `sudo install -d -m 0700 -o 1000 -g 1000 snapshots` using the actual configured UID/GID). Existing directories must be owned by the configured UID with exactly mode 0700. Symlinks are rejected. `--check-compose` requires this directory to already exist, and does not create it. `--check` validates configuration values only. The overlay binds this private directory to `/snapshots` in the edge only, without automatic host path creation or a writable root filesystem. Do not share it between instances. Use a local Linux filesystem; for hard filesystem-level limits mount a dedicated quota-limited filesystem at `snapshots/` **before** starting. The application's limits are not a filesystem quota and cannot prevent another process consuming host disk space.

| .env key | Default | Bounds |
|---|---:|---:|
| `GATEWAY_SNAPSHOT_FILE_MIB` | 256 | 1–2048 |
| `GATEWAY_SNAPSHOT_TOTAL_MIB` | 1024 | file limit–8192 |
| `GATEWAY_SNAPSHOT_COUNT` | 8 | 1–32 |
| `GATEWAY_SNAPSHOT_TTL_SECONDS` | 900 | 60–3600 |

The edge checks owner/mode and takes an exclusive process-lifetime lock on the directory. Snapshot files are unlinked immediately after opening; the descriptor, not a host filename, owns the bytes. Capacity reservations include in-flight captures and active reads pending cleanup. A conservative free-space check retains 128 MiB of headroom plus outstanding reservations; this may reject a capture before reaching the nominal cap. There is no eviction of a live lease to fit another capture. Restarting the edge invalidates every lease and releases open snapshot descriptors (no persistent recovery). `.edge.lock` is harmless when the process is stopped; do not remove it while any edge may use the directory. Disable by setting `GATEWAY_SNAPSHOTS=0` and rerunning `start.py`; the normal Compose configuration does not mount the snapshot directory.

### API contract (experimental, v1)

All requests use the existing Gateway Basic authentication over HTTPS. The `.munloom-snapshot` path namespace is reserved **only when enabled**. Normal DAV methods remain read-only; POST and DELETE are permitted exclusively on the following local routes. Neither method is forwarded to remote storage. Browser requests must use the configured exact Origin; preflight is method/path specific and does not contact the backend. Responses are `private, no-store`. Do not record credentials, lease IDs or authenticated response data in logs or service-worker caches.

- `POST /.munloom-snapshot/v1/leases` with `Content-Type: application/json` and `{"path":"folder/book.txt","size":1234,"etag":"\"remote-revision\""}`. Use the decoded relative path from DAV listing, exact positive byte length and strong upstream ETag; no absolute URLs, query strings, dot segments, backslashes, control characters, percent-encoded sequences or reserved namespace. Literal percent not followed by two hex digits is accepted. The upstream URL is fixed and redirects are not followed. A successful 201 returns JSON `{id, size, etag, expiresAt}` with a random 192-bit lease ID and a quoted content SHA-256 ETag. The capture consumes a complete authenticated 200 response with exact expected length/tag; partial/compressed/truncated data is rejected. Capture deadline is 120 seconds (after authentication), not a background task. Initial source mutation during capture is still not prevented by a metadata ETag.
- `GET /.munloom-snapshot/v1/leases/{id}` with the same Basic credentials, exact returned `If-Match` and one explicit `Range: bytes=start-end` (maximum 24 MiB). Returns 206, exact `Content-Range`, `Content-Length`, `ETag`, and snapshot bytes. No fallback to live remote bytes. No full GET or implicit range. Per-read deadline is at most 30 seconds and no later than lease expiry.
- `DELETE /.munloom-snapshot/v1/leases/{id}` with the same Basic credentials returns 204 and retires the local lease. No remote DELETE. Already-admitted reads finish or time out; their descriptors are released when the last active read exits.

Each lease is bound to the creating username **and exact credentials**, path and process/instance by a process-secret HMAC and random ID; no plaintext password is stored in lease state. Creation checks upstream authenticated OPTIONS and GET. Each admitted range or deletion checks authenticated upstream OPTIONS on the original path again (10-second deadline, no redirects). This relies on the existing rclone bcrypt policy as seen by rclone; changing htpasswd may require a rclone restart to take effect. A 401/403 on revalidation retires the lease; other upstream failures deny the operation with 503 and retain the lease until expiry. The snapshot bytes survive a source-file change, but **an unavailable authentication endpoint is not bypassed**. No claim of offline authentication or immediate revocation of an already-in-progress stream. A lease ID alone is not a bearer credential; unknown, expired or credential-mismatched IDs return 404. Stage 79 originally used a fixed TTL starting after capture; Stage 81 adds bounded renewal as described below. Expired leases are rejected on access and a five-second sweep reclaims unused descriptors. Explicit release, failed capture and cancellation return reservations; in-progress reads may defer reclamation up to their read deadline. The edge admits at most eight simultaneous API operations, two captures, two live/in-flight leases per principal and one creation attempt per authenticated principal per two seconds (bounded rate bookkeeping). These are local resource safeguards, not a public internet rate limiter. Use external HTTPS authentication/rate controls as appropriate.

Other error statuses include 400 invalid JSON/path/range, 401 missing or rejected authentication, 405 unsupported method, 412 incorrect revision, 413 file over per-file cap, 415 wrong media type, 416 invalid range bounds, 429 concurrency/rate limit, 502 invalid/upstream failed capture, 503 unavailable authorization, and 507 exhausted snapshot capacity. Do not retry a rejected creation blindly; refresh the metadata or release a lease as appropriate.

The live qualification runner now enables the real opt-in overlay for its disposable test instance, generates two fixture users, and gates successful snapshot creation, authentication, credential isolation, CORS, immutable range after source replacement, revision checks, and explicit local release for SMB/FTP/FTPS. It still reports `rangeEnabled: false` for the actual Standalone client. Local Go/Python tests do not substitute for this Docker/live/browser qualification. The Stage 79 browser assets are unchanged; API integration is a separate next step.

## Stage 80 — experimental Standalone snapshot reading

The Standalone connection dialog now offers an unchecked **Snapshot range reading (experimental)** option for Gateway profiles. After the live qualification succeeds, enable `GATEWAY_SNAPSHOTS=1` on the corresponding dedicated HTTPS Gateway host and opt in again when connecting. The API must be at the origin root (`/.munloom-snapshot/v1/leases`); a reverse proxy mounted under an arbitrary URL prefix is not supported. A selected DAV subfolder within the root is supported. The option only permits the snapshot API, never the live backend Range path. Ordinary full download remains available without opt-in. A successful snapshot creates a new range-reading identity derived from the content ETag, file path, size and reading account; no lease ID or credentials are persisted in recent entries. Range responses are not cached by the shared transport for Gateway snapshots, so each new transport request reaches the server for authentication. The reader can still retain data it has already read. Closing the reader, disconnecting or abandoning a validated capture starts a bounded, best-effort authenticated DELETE of the local lease; if release fails or the POST response is lost, the server TTL is the fallback. Stage 80 originally used fixed expiry; Stage 81 adds bounded renewal. Reopen the file (or use full download) after expiry. A snapshot may take the full source transfer time before the first range is available. The initial source must not be mutable during capture. Do not enable on unqualified backends. The profile list and active connection summary support choosing among separate Gateway instances, but only one connection is active in this dialog at once. Stage 80 UI qualification is separate from real backend qualification; neither a mock response nor a successful build qualifies a deployed Gateway.


## Stage 81 — bounded renewal, status and guided setup

The snapshot TTL is now an idle lease window. An authenticated GET with exact content ETag and valid range renews the lease when half its TTL remains or less. It can never exceed eight hours from capture, revive an expired lease, or extend via status, invalid range or unauthorized requests. No heartbeat, extra upstream authorization request, or remote-file recapture is sent. The API advertises `renewable: true` on creation and exposes `X-Munloom-Snapshot-Expires` on valid 206 responses. The Stage 81 reader updates its deadline monotonically with a bounded timestamp; older Stage 80 clients still use the initial fixed expiry and new clients retain fixed expiry with older gateways. Inactive sessions still expire; reading only already-buffered bytes does not keep a session alive. Clocks must be reasonably synchronized. The immutable source requirement during initial capture remains.

`GET /.munloom-snapshot/v1/status` authenticates at the existing rclone root and reports only the caller's published, unexpired lease count and bytes, plus configured file/total capacity and idle TTL. No paths, IDs or other users' reservations are disclosed. The Standalone connection dialog exposes a manual snapshot status refresh after explicit opt-in. This is not a global disk usage meter or a live reservation count; it excludes in-flight captures and retired active reads. The administrator can see the underlying filesystem free/total space, configured limits and Compose container state with:

```sh
python3 -B start.py --status
```

For a fresh directory, use the optional guided setup (requires an existing non-root dedicated account, Python, rclone, htpasswd; Docker Compose is required later to start):

```sh
python3 -B setup.py --origin https://your-account.github.io --remote library:share/novels --user reader
python3 -B start.py --check
python3 -B start.py
```

Use `--instance NAME --port PORT` for separate instances and `--snapshots` only for qualification. `--allow-plain-ftp` is a deliberate insecure-protocol opt-in for trusted isolated networks. Setup runs the interactive rclone configuration and bcrypt password tool, validates and publishes private files without replacing existing `.env` or `secrets/`. It does not install Docker/rclone, configure HTTPS, open ports, modify existing credentials or start services automatically. Do not use it to upgrade an existing instance; preserve its configuration and re-run `start.py`. Keep setup and rclone terminal output private. Test the reverse proxy separately; allow GET/OPTIONS for status and preserve/expose the expiry header via the edge's CORS policy.

The capture copy buffer now grows up to 256 KiB instead of the former default 32 KiB loop. This preserves the length, SHA-256, cancellation and capacity checks; two simultaneous captures add at most 512 KiB of copy buffers. The connection dialog displays source size and elapsed capture time (not percentage, estimated completion or measured throughput). No early partial bytes are published. First capture still waits for all source bytes and existing 120-second deadline; no performance claim for a real NAS, network or mobile device. Stage 81 requires fresh live and browser qualification before production snapshot opt-in.
