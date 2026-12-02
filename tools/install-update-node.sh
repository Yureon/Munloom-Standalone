#!/usr/bin/env bash
# Opt-in host Node bootstrap; do not replace distro packages or unrelated binaries.
set -Eeuo pipefail
umask 022
ROOT=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
fail(){ echo "ERROR: $*" >&2; exit 1; }
[[ $# == 0 ]] || fail 'Usage: bash tools/install-update-node.sh'
[[ -z ${NODE_OPTIONS:-} && -z ${NODE_PATH:-} ]] || fail 'Unset NODE_OPTIONS/NODE_PATH before installing Node.'
if command -v node >/dev/null && command -v npm >/dev/null && node -e 'const [a,b,c]=process.versions.node.split(".").map(Number);if(a!==24||b<22||(b===22&&c<1))process.exit(1);require("node:sqlite")' >/dev/null 2>&1 && timeout 15s npm --version >/dev/null 2>&1; then
 echo 'Compatible host Node/npm already installed; no changes.'; exit 0
fi
[[ $(id -u) == 0 ]] || fail 'Run as root.'
for c in curl tar xz sha256sum awk uname mktemp flock install ln readlink timeout; do command -v "$c" >/dev/null || fail "Missing $c; run check-update-host.sh --install-apt first."; done
[[ $(uname -s) == Linux ]] || fail 'Linux only; install Node manually on other platforms.'
case $(uname -m) in x86_64) arch=x64;; aarch64|arm64) arch=arm64;; *) fail 'Unsupported architecture; install Node manually.';; esac
version=$(awk '$1=="FROM" && $2~/^node:24\.[0-9]+\.[0-9]+-bookworm-slim$/{sub(/^node:/,"",$2);sub(/-bookworm-slim$/,"",$2); print $2; exit}' "$ROOT/Dockerfile")
[[ $version =~ ^24\.[0-9]+\.[0-9]+$ ]] || fail 'Cannot resolve pinned Node version from Dockerfile.'
name="node-v${version}-linux-${arch}"; archive="$name.tar.xz"
base=/usr/local/lib/munloom-node; dest="$base/$name"
# Refuse unrelated local binaries rather than overwriting them.
for c in node npm npx; do
 p=/usr/local/bin/$c
 if [[ -e $p || -L $p ]]; then
  [[ -L $p && $(readlink -- "$p") == "$dest/bin/$c" ]] || fail "Existing $p; manage it manually to avoid overwriting a host installation."
 fi
done
[[ ! -L $base && ! -L $dest ]] || fail 'Unexpected Node installation symlink.'
install -d -m 0755 "$base" /usr/local/bin
exec 9>"$base/.install.lock"; flock -n 9 || fail 'Another host Node installation is running.'
work=$(mktemp -d "$base/.download.XXXXXXXX"); trap 'rm -rf -- "$work"' EXIT
if [[ ! -e $dest ]]; then
 url="https://nodejs.org/dist/v${version}"
 curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location --max-time 300 -o "$work/$archive" "$url/$archive"
 curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location --max-time 60 -o "$work/SHASUMS256.txt" "$url/SHASUMS256.txt"
 hash=$(awk -v f="$archive" '$2==f {print $1;n++} END{if(n!=1)exit 1}' "$work/SHASUMS256.txt") || fail 'No unique official archive checksum.'
 [[ $hash =~ ^[0-9a-fA-F]{64}$ ]] || fail 'Invalid official checksum.'
 (cd "$work"; printf '%s  %s\n' "$hash" "$archive" | sha256sum -c -)
 tar -xJf "$work/$archive" -C "$work" --no-same-owner --no-same-permissions
 [[ -x $work/$name/bin/node && -x $work/$name/bin/npm && -x $work/$name/bin/npx ]] || fail 'Incomplete Node archive.'
 [[ $("$work/$name/bin/node" -p 'process.version') == "v$version" ]] || fail 'Downloaded Node version mismatch.'
 "$work/$name/bin/node" -e 'require("node:sqlite")'
 PATH="$work/$name/bin:$PATH" timeout 15s "$work/$name/bin/npm" --version
 mv -T -- "$work/$name" "$dest"
fi
[[ -d $dest && $("$dest/bin/node" -p 'process.version') == "v$version" && -x $dest/bin/npm && -x $dest/bin/npx ]] || fail 'Existing managed Node directory is invalid.'
for c in node npm npx; do
 p=/usr/local/bin/$c
 if [[ -L $p && $(readlink -- "$p") == "$dest/bin/$c" ]]; then continue; fi
 ln -s -- "$dest/bin/$c" "$p" # no overwrite, including concurrent changes
 done
hash -r
[[ $(node -p 'process.version') == "v$version" ]] || fail 'Installed Node but another PATH entry shadows it; put /usr/local/bin first.'
node -e 'require("node:sqlite")'; timeout 15s npm --version
printf 'HOST_NODE_READY v%s (%s)\n' "$version" "$arch"
