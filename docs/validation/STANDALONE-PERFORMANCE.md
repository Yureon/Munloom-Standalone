# Standalone performance regression checks

Run from the repository root with the same Node version and comparable CPU/memory limits for both builds. Build into fresh directories outside the checkout. For example:

```sh
python3 -B tools/standalone/build.py --base /munloom-qa/ --output /tmp/munloom-current
node tools/standalone/performance-regression.mjs /tmp/munloom-current
```

The short check is also part of both static qualification inventories. It exercises the actual generated modules, checks result counts and deterministic output across repetitions, checks Range response bytes and limits transport concurrency to two, and requires exactly one transport call per distinct simultaneously requested span. Cached TXT restore must match the scan manifest, hash and sampled text and perform one verification request. Reading-state reconciliation must retain the expected non-deleted bookmarks. No timing threshold is imposed on shared CI runners.

For a comparative run, build a known baseline from its own unchanged checkout using the same base path, then run:

```sh
node --expose-gc tools/standalone/performance-regression.mjs /tmp/munloom-current /tmp/munloom-baseline > performance.jsonl
```

The optional comparison alternates execution order with two warmups and six recorded samples per target and checks output parity across builds. It measures 1k/5k/10k shelf entries, identical/paired/distinct 256 KiB Range requests with simulated 5 ms transport delay, 1/8/32 MiB cached TXT, and 250/1000/1500 bookmarks with every fifth entry deleted remotely. The short check uses 1k/10k, the three Range patterns, 1 MiB TXT and 250 bookmarks with one warmup and two samples. JSONL includes environment, build revisions, sample values, medians and result digests. Timing is diagnostic; investigate regressions with an isolated repeat rather than treating a noisy sample as a release failure. An incompatible intended change in output needs a reviewed fixture update, not a skipped assertion.

For the heavier I/O-specific tests already in the repository:

```sh
node tools/standalone/stage139-disk-smoke.mjs /tmp/munloom-current --bench
node tools/standalone/stage140-backup-smoke.mjs /tmp/munloom-current --bench
```

These benchmark modes exercise a filesystem-backed OPFS model and backup Blob reads/hash bytes respectively. Their normal regression modes remain in CI. They are not browser storage or device memory measurements. Do not run them concurrently with comparative timing runs. Actual browser rendering, IndexedDB/OPFS latency, real provider network behavior, mobile memory pressure and PWA update state preservation require separate browser/device qualification. Never remove validation, limits or cancellation checks to reach a target time.
