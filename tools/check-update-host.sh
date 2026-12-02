#!/usr/bin/env bash
# Non-destructive by default. Explicit --install-apt installs only OS helper tools.
set -Eeuo pipefail
ROOT=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
local_only=0; install_apt=0; install_node=0
for arg in "$@"; do
 case "$arg" in
  --local-only) local_only=1;;
  --install-apt) install_apt=1;;
  --install-node) install_node=1;;
  --help|-h) echo 'Usage: bash tools/check-update-host.sh [--local-only] [--install-apt] [--install-node]'; exit 0;;
  *) echo "Unknown option: $arg" >&2; exit 2;;
 esac
done
if ((install_apt)); then
 [[ $(id -u) == 0 ]] || { echo 'Run --install-apt as root.' >&2; exit 1; }
 distro=$(awk -F= '$1=="ID"{gsub(/"/,"",$2);print $2}' /etc/os-release)
 [[ $distro == ubuntu || $distro == debian ]] || { echo 'Only Ubuntu/Debian APT is supported.' >&2; exit 1; }
 apt-get update
 DEBIAN_FRONTEND=noninteractive apt-get install -y rsync curl ca-certificates util-linux coreutils xz-utils python3
fi
if ((install_node)); then
 bash "$ROOT/tools/install-update-node.sh"
 hash -r
fi
missing=0
for cmd in node npm docker rsync flock mktemp df du tee timeout; do
 if command -v "$cmd" >/dev/null; then printf '[OK] %s\n' "$cmd"; else printf '[MISSING] %s\n' "$cmd"; missing=1; fi
done
if [[ -n ${NODE_OPTIONS:-} || -n ${NODE_PATH:-} ]]; then echo '[FAIL] Unset NODE_OPTIONS/NODE_PATH'; missing=1; fi
if command -v node >/dev/null; then
 if node -e 'const [a,b,c]=process.versions.node.split(".").map(Number);if(a!==24||b<22||(b===22&&c<1))process.exit(1);require("node:sqlite")' >/dev/null 2>&1; then echo '[OK] Node 24 / SQLite'; else echo '[FAIL] Node >=24.22.1 <25 with node:sqlite required'; missing=1; fi
fi
if command -v npm >/dev/null; then if timeout 15s npm --version >/dev/null 2>&1; then echo '[OK] npm executable'; else echo '[FAIL] npm not runnable'; missing=1; fi; fi
if ((!local_only)) && command -v docker >/dev/null; then
 for sub in 'compose version' 'buildx version' 'info'; do
  read -ra args <<< "$sub"
  if timeout 30s docker "${args[@]}" >/dev/null 2>&1; then echo "[OK] docker $sub"; else echo "[FAIL] docker $sub"; missing=1; fi
 done
fi
if ((missing)); then
 echo 'Update not ready. Install Node 24 from a trusted distribution (https://nodejs.org/en/download), then ensure node/npm are on the update PATH.' >&2
 echo 'Ubuntu/Debian bootstrap: sudo bash tools/check-update-host.sh --install-apt --install-node' >&2
 exit 1
fi
echo 'UPDATE_HOST_READY (prerequisites only; no release qualification performed)'
