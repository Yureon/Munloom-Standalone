# Cloudflare Workers Static Assets deployment

Munloom remains a static, local-first application. Cloudflare serves only the compiled application files; it does not receive your novels or proxy cloud storage. GitHub Pages remains supported. Use a dedicated HTTPS origin and the root build (`--base /`). Do not deploy the repository or `public/` directly.

## Before publishing

Choose a Worker name (default `munloom`), and enable your account's `workers.dev` subdomain. The actual URL is assigned by Cloudflare. A dedicated custom domain can be configured later, preferably before public adoption: changing the origin separates browser storage. Export backups at the old origin and restore them at the new origin; reconnect original file handles and remote providers as needed. Keep the old deployment accessible until the restore is verified. Do not clear site data to migrate.

Cloudflare's [static asset billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) applies to the asset-only configuration. The Free limits are 20,000 assets and 25 MiB per asset; the package builder checks these limits. No Worker script, KV, R2, D1, Functions or reverse proxy is provisioned.

## GitHub Actions (recommended)

1. In repository Settings → Secrets and variables → Actions → Variables, optionally set `MUNLOOM_CLOUDFLARE_WORKER` to the intended dedicated Worker name. The package uses `munloom` if unset. Do not reuse an unrelated Worker name.
2. Create the `cloudflare-production` GitHub environment. Restrict deployments to the default branch and configure approval if available. Set **environment secrets** `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Use a Cloudflare API token with Workers Scripts Edit permission limited to the intended account. Do not place the token in repository variables or build configuration. See [Cloudflare GitHub Actions authentication](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/).
3. Keep the existing public `MUNLOOM_*` OAuth variables. Register the new origin/redirects in the provider consoles before the first real connection (see below). If separate OAuth applications are needed, choose and validate their public identifiers before deployment; the current workflow shares the existing public variables between targets.
4. Push to `standalone-preview` and verify all jobs, including **Cloudflare root target qualification**. This job builds the root target, runs the complete release suite, validates the host package, runs Wrangler dry-run and probes the local Wrangler HTTP server. It does not require deployment credentials.
5. Merge into the default branch after all checks pass. Manually run **Standalone PWA** on the default branch with `publish_cloudflare` enabled. Keep `publish` unchecked to publish only to Cloudflare. Leave `base` blank for the existing GitHub Pages build; Cloudflare always uses `/`. Both deploy jobs are manual opt-in.
6. The Cloudflare deployment uses the same qualified artifact from that workflow run, verifying its checksums before publishing. Inspect the deployment URL in Cloudflare and run the post-deployment probe.

The deployment does not create an OAuth application, buy a domain or set DNS. The generated configuration explicitly enables workers.dev and disables preview URLs; if adding a custom domain, maintain the desired domain/routes in the deployment configuration before subsequent publishes. Avoid connecting a second automatic Cloudflare Builds pipeline that could publish unqualified commits.

## Why a separate package?

The existing browser bootstrap and Service Worker reject redirects on static asset fetches. Cloudflare's default HTML canonicalization redirects `file.html` to `file`, which can break the integrity-checked offline install. The generated Wrangler configuration sets `assets.html_handling` and `assets.not_found_handling` to `none`. Only `/` redirects to `/index.html`; named HTML and OAuth callback URLs remain exact. Missing assets return 404, not an SPA fallback. See [HTML handling](https://developers.cloudflare.com/workers/static-assets/routing/advanced/html-handling/) and [redirect rules](https://developers.cloudflare.com/workers/static-assets/redirects/).

The package adds `_headers` (revalidation, nosniff, same-origin framing, referrer policy and no-store OAuth returns) and `_redirects` without changing any integrity-manifested files. Existing per-document CSP remains intact. Do not add blanket COOP/COEP headers, HTML rewrites, injected scripts, forced caching, or asset minification that changes served bytes; they can break OAuth popups or offline verification. Static Assets does not provide partial Range responses for its own files; Munloom's remote Range requests go directly to the user's storage provider, not to Cloudflare.

## OAuth and CORS

For an example origin `https://reader.example.com` (replace with your actual origin):

| Provider | Configuration |
| --- | --- |
| Google | Authorized JavaScript origin `https://reader.example.com` and matching API-key HTTP referrer restriction for that origin. Keep the existing Picker/drive.file configuration. |
| Microsoft | SPA redirect `https://reader.example.com/microsoft-oauth-return.html` |
| Dropbox | redirect `https://reader.example.com/dropbox-oauth-return.html` |
| WebDAV / S3-compatible | Add `https://reader.example.com` to the storage server's CORS allowlist; keep existing methods and exposed headers. |
| Box | Existing read-only access token flow; test CORS with the real origin. |

Keep existing GitHub Pages settings if both origins will remain active. OAuth provider policy and approval requirements still apply; this configuration is not a real-account test. Never put user tokens, backup credentials or client secrets into public build settings.

## Local package and post-deployment check

From the repository root (fresh output paths outside the source tree):

```sh
python3 tools/standalone/build.py --base / --output /tmp/munloom-root
python3 -u tools/standalone/ci-suite.py release /tmp/munloom-root
python3 tools/standalone/cloudflare-target.py /tmp/munloom-root /tmp/munloom-cf --name munloom
```

For manual deployment, use the qualified GitHub artifact instead of a fresh untested build. Extract it, check both ZIP and internal SHA-256 sums, then run Wrangler 4.171.0 with the provided config from the extracted bundle directory. Authenticate only in a trusted environment. The workflow is preferred because it gates publishing on the complete static and browser checks.

After deployment, extract the qualified `munloom-cloudflare.zip` artifact to a local directory and run from the source repository:

```sh
python3 tools/standalone/cloudflare-probe.py https://YOUR-ACTUAL-ORIGIN /path/to/extracted/site
```

The probe issues anonymous requests, refuses redirects for named assets, checks all integrity-manifest, worker and manifest entries against the local build, verifies MIME and cache headers, and checks missing routes. It does not exercise authentication, reading behavior or browser storage. Test first installation, offline startup, update with prior data, reader iframe, and OAuth in real browsers. Check iPadOS and Android separately. A live probe failure blocks public rollout; roll back to the previously verified deployment if necessary. Neither a local HTTP fixture, Wrangler dry-run nor local Wrangler HTTP verification proves Cloudflare's live CDN behavior.
