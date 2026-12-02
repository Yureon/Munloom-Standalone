#!/usr/bin/env bash
set -Eeuo pipefail
ROOT=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
cd "$ROOT/native-image-deps"
export npm_config_registry=https://registry.npmjs.org/
# An old lock can remain after an overlay update. Refresh only when absent
# or the declared exact pin has changed; reject malformed locks.
if [[ -e package-lock.json ]]; then
  state=$(node -e 'const p=require("./package.json"),l=require("./package-lock.json");if(!l.packages||!l.packages[""]||typeof l.packages[""].dependencies?.sharp!=="string")throw Error("Malformed native lock");console.log(l.packages[""].dependencies.sharp===p.dependencies.sharp?"same":"changed")')
else
  state=missing
fi
if [[ $state == same ]]; then
  node check-lock.js
  npm audit --omit=dev --audit-level=high
else
  [[ ! -e node_modules ]] || { echo 'Remove isolated native-image-deps/node_modules before regenerating lock' >&2; exit 2; }
  tmp=$(mktemp -d "$PWD/.lock-stage.XXXXXX")
  trap 'rm -rf -- "$tmp"' EXIT
  cp package.json check-lock.js "$tmp/"
  (
    cd "$tmp"
    npm install --package-lock-only --include=optional --ignore-scripts --no-audit --no-fund
    node check-lock.js
    npm audit --omit=dev --audit-level=high
  )
  # Publish only after a successful audit; retain the prior lock on failure.
  mv -f -- "$tmp/package-lock.json" package-lock.json
fi
sha256sum package-lock.json
