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
