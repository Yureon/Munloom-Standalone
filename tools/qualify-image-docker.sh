#!/usr/bin/env bash
# No live volume, no network, temporary test files only. This is not a full app gate.
set -Eeuo pipefail
ROOT=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
VERSION=$(node -p 'require(process.argv[1]+"/package.json").version' "$ROOT")
RELEASE=$(node -p 'require(process.argv[1]+"/public/version.json").releaseNumber' "$ROOT")
IMAGE=${1:-munloom:local}
PIN=$(node -p 'require(process.argv[1]+"/native-image-deps/package.json").dependencies.sharp' "$ROOT")
# A root updater uses umask 077. A bind-mounted source tools directory can
# therefore be unreadable to the image's UID 1000 even though Docker can mount it.
# Stage only these trusted synthetic test inputs, never the entire tools tree.
tests=(v1192-comic-native-smoke v1178-native-image-smoke v1181-native-image-budget-smoke v1181-native-image-large-smoke v846-library-cover-thumbnail-rendition-smoke v854-cover-thumbnail-resource-limits-smoke v854-cover-cache-index-prune-smoke v1061-lossless-transfer-smoke)
fixture=$(mktemp -d /tmp/munloom-image-inputs.XXXXXXXX)
trap 'rm -rf -- "$fixture"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
install -d -m 0755 "$fixture/tools" "$fixture/tools/checks" "$fixture/tools/test-fixtures"
copy_input(){
  local rel=$1
  [[ -f $ROOT/$rel && ! -L $ROOT/$rel ]] || { echo "Missing or nonregular image fixture: $rel" >&2; exit 1; }
  install -m 0444 -- "$ROOT/$rel" "$fixture/$rel"
  cmp -s -- "$ROOT/$rel" "$fixture/$rel" || { echo "Image fixture copy mismatch: $rel" >&2; exit 1; }
}
for test in "${tests[@]}"; do copy_input "tools/checks/$test.js"; done
copy_input tools/test-fixtures/illustrated-zip.mjs
copy_input Dockerfile
chmod 0755 "$fixture"
args=(--rm --network none --read-only --tmpfs /tmp:rw,exec,nosuid,nodev,size=256m --mount "type=bind,src=$fixture/tools,dst=/app/tools,readonly" --mount "type=bind,src=$fixture/Dockerfile,dst=/app/Dockerfile,readonly" --entrypoint node)
echo 'IMAGE_FIXTURE_READABLE_INPUTS_V3' 
if [[ ${TXT_READER_QA_DOCKER_MEMORY:-} != '' ]]; then args+=(--memory "$TXT_READER_QA_DOCKER_MEMORY" --memory-swap "$TXT_READER_QA_DOCKER_MEMORY"); fi
bash "$ROOT/tools/run-image-fixture.sh" "${args[@]}" "$IMAGE" -e 'const a=require("node:assert/strict");a.equal(require("./package.json").version,process.argv[1]);const s=require(process.env.MUNLOOM_SHARP_MODULE);a.equal(s.versions.sharp,process.argv[2]);a.equal(s.versions.sharp,require("/opt/munloom-image/package.json").dependencies.sharp);console.log(s.versions);a.equal(require("./server/services/library-shelf-bitmap").kernelStatus(),"rust-wasm");a.equal(require("./server/services/content-text-preprocessing").prepareKernelStatus(),"rust-wasm");' "$VERSION" "$PIN"
for test in "${tests[@]}"; do
  echo "===== $test ====="
  bash "$ROOT/tools/run-image-fixture.sh" "${args[@]}" "$IMAGE" "tools/checks/$test.js"
done
echo 'P1_IMAGE_FIXTURE_CHECKS_PASS (review timings and measured RSS; not a whole-service qualification)'
