#!/bin/sh
set -eu

SRC_DIR="${SITE_LANGUAGE_PACK_SOURCE_DIR:-}"
DEST_DIR="${SITE_LANGUAGE_PACK_DEST_DIR:-./data/site-languages}"
APP_UID="${APP_UID:-1000}"
APP_RUNTIME_GID="${APP_RUNTIME_GID:-0}"

log() { printf '%s\n' "[munloom language-packs] $*" >&2; }

if [ -z "$SRC_DIR" ]; then
  node "$(dirname "$0")/../server/resources/bundled-site-language-packs.js" --export "$DEST_DIR" "$@"
else
  node "$(dirname "$0")/../server/resources/bundled-site-language-packs.js" --import "$DEST_DIR" "$SRC_DIR" "$@"
fi

# Best-effort permission normalization for the runtime model used by the Docker image.
# The app runs as uid=1000, gid=0 by default. If chown is blocked by LXC/SMB/NFS, keep going.
chown -R "$APP_UID:$APP_RUNTIME_GID" "$DEST_DIR" 2>/dev/null || true
find "$DEST_DIR" -type d -exec chmod 0775 {} \; 2>/dev/null || true
find "$DEST_DIR" -type f -name '*.json' -exec chmod 0664 {} \; 2>/dev/null || true

log "installed language packs to $DEST_DIR"
