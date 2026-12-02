#!/bin/sh
set -eu

output=${1:?Output directory required}
target=$(mktemp -d)
trap 'rm -rf "$target"' EXIT
trap 'exit 1' HUP INT TERM

for crate in shelf-bitmap content-block-ranges library-fingerprint; do
  cargo build --frozen --jobs 1 --release --target wasm32-unknown-unknown \
    --manifest-path "server/native/$crate/Cargo.toml" --target-dir "$target"
  artifact=$(printf '%s' "$crate" | tr '-' '_')
  install -D -m 0644 "$target/wasm32-unknown-unknown/release/$artifact.wasm" \
    "$output/server/native/$crate/$crate.wasm"
done
