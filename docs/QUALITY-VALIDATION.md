# Quality validation

Run checks on a disposable development or CI host, not a production installation. The release workflow tests actual Docker installation and updates; browser fixtures exercise Chromium, Firefox and WebKit. Use synthetic libraries and credentials.

```bash
npm run build:frontend
npm run check:release-regression
node tools/checks/v1222-env-english-smoke.js
node tools/checks/v1222-anchor-geometry-smoke.mjs
```

Browser-specific checks and performance observations are described in the browser workflow. Physical-device behavior and sustained production workloads require separate measurement. Preserve regression assertions and existing storage contracts. A fixture result does not imply a production performance guarantee.
