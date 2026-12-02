# Dependency refresh

Run only from the clean development checkout, not a live installation. Requires Node >=24.22.1 <25, npm, Python 3.11+, network access to registry.npmjs.org, Docker and Buildx for native qualification.

```bash
env -u NODE_PATH -u NODE_OPTIONS bash tools/stage-dependency-refresh.sh /tmp/munloom-dependency-candidate --build-fixes --docker
```

The new directory must not exist. The tool queries all direct npm stable latest tags before copying; refuses prereleases and downgrades; pins exact versions; regenerates the npm and optional Sharp locks; checks registry URLs, integrity metadata and exact pins; installs without lifecycle scripts; audits; exercises actual Express, encoding and package APIs; compiles frontend assets; regenerates the license inventory; and with `--docker` builds Rust/WASM, runs full current regression, and qualifies a Sharp-enabled image. It never deploys. A pending marker blocks packaging until independently reviewed and qualified. Without Docker, source-only checks are not production qualification.

Explicitly reviewed stable Node 24 and Rust image tags can be specified with `--node-image-version` and `--rust-image-version` together with `--docker`. The registry must confirm the corresponding image tags. Vendored parse5/entities/marked and OS libraries require separate provenance, build and redistribution review. Do not use forced audit fixes or change transitive versions outside parent constraints.

Use the currently committed manifests and lockfiles as the baseline. Review changes and verify actual install/update, browser, encoding and native image checks before integrating a candidate.

## Isolated CI qualification

Use a **private GitHub repository** with the clean source tree as its initial source, not production files. Actions → **Dependency refresh candidate (private QA)** → Run workflow on the default branch. Blank Node/Rust inputs preserve base image tags; explicit reviewed tags are verified with the registry before use. The workflow requires an isolated hosted runner with Node 24 and Docker; it has read-only repository permissions, does not push commits, create releases or log in to GHCR.

1. Stage the latest stable npm versions and locks, compile Rust and frontend, run the current full regression suite, and qualify a Sharp image. The pending marker is retained and `dependency-regression-report.json` records actual test statuses.
2. Install the original deployment ZIP into a disposable temporary project. Create synthetic accounts, read a synthetic novel and save its reading position. On the public edition also create a disabled synthetic custom provider without contacting a real site.
3. Overlay the candidate's deployment allowlist (preserving `.env` and data), then perform the actual updater with Sharp enabled. Check account credentials, reading position, work identity and public custom provider persistence. Check the deployed image's exact lock hashes and installed direct npm/Sharp versions. The upgraded image is not tagged for publication.
4. After these checks, produce an explicitly `_UNQUALIFIED_review.zip` containing the pending marker, exact version plan, regression record and integration evidence. Collect npm tarball-integrity-verified notices and runtime image evidence separately; tarballs themselves are excluded from the workflow artifact. Artifacts are retained for seven days in the private repository. Missing notice evidence is not clearance and still fails the workflow; a completed review archive remains available for investigation if evidence collection fails.

The ordinary packager, installer and updater refuse a marked candidate outside the controlled disposable fixture. Do not remove the marker to work around a failed test. The review archive is NOT a production release; independent review of API/encoding changes, browser/device behavior, redistribution rights and actual CI evidence remains required. All reports are local run evidence, not signed attestations. The integration bridge compares the baseline and candidate edition/version, direct dependency plan, full regression registry/results and source-file hashes before overlaying. It cannot attest to an external platform's runtime without running the real CI.

Local alternative on a disposable VM only: run the staged refresh command above with `--docker`, then from the original clean source use `sudo env "PATH=$PATH" MUNLOOM_DISPOSABLE_CI=1 bash tools/checks/ci-install-update.sh --candidate /tmp/munloom-dependency-candidate --proof /tmp/munloom-dependency-integration.json`. Generate the review archive with `python3 tools/qa-dependency-refresh.py /tmp/munloom-dependency-candidate --integration-proof /tmp/munloom-dependency-integration.json --review-archive /tmp/txt_reader_v1222_UNQUALIFIED_review.zip`. Never execute these integration tests against the existing server or its Docker daemon. The source-only tests do not produce these artifacts.

## Verified-lock runtime QA

Verify dependency snapshots against the current source and runtime. Future dependency candidates retain the pending marker until separately reviewed; ordinary CI tests the current source directly. See the release maintenance guide for distribution obligations.

### Exact notice bytes in Git (V5)

The original npm notice evidence includes CRLF text. Git must preserve its exact bytes: `.gitattributes` disables text conversion for the verified snapshot and copied notice evidence. Restore the supplied original snapshot files, then stage `.gitattributes` and run `git add --renormalize tools/verified-npm-locks` before committing. Do not regenerate the hashes or normalize the notices. Runtime QA validates the notice bytes before npm installation, and reports the affected path and both digests on failure. Check the current Dockerfile for the pinned Rust image.
