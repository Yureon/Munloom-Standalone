#!/usr/bin/env bash
# Compatibility entry point for old scripts. Historical defaults are build-only
# and core checks. The root update.sh is the canonical full deployment command.
set -Eeuo pipefail
ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
for arg in "$@"; do
  case "$arg" in -h|--help) printf '%s\n' 'Legacy tools/update.sh: default build-only / core. Use bash update.sh for full deployment.'; break;; esac
done
exec bash "$ROOT/update.sh" --build-only --core "$@"
