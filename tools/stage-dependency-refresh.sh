#!/usr/bin/env bash
set -Eeuo pipefail
ROOT=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
exec python3 "$ROOT/tools/stage-dependency-refresh.py" "$ROOT" "$@"
