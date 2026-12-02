#!/usr/bin/env bash
# Collect exact runtime evidence, not a release approval. No production mounts.
set -Eeuo pipefail
umask 077
[[ $# == 2 ]] || { echo 'Usage: collect-image-license-evidence.sh IMAGE OUTPUT_NEW_DIRECTORY' >&2; exit 2; }
image=$(docker image inspect --format '{{.Id}}' "$1")
[[ $image =~ ^sha256:[a-f0-9]{64}$ ]] || { echo 'Expected exact local image ID' >&2; exit 2; }
mkdir -- "$2"
out=$(cd -- "$2" && pwd -P)
printf '%s\n' "$image" > "$out/image-id.txt"
docker image inspect --format '{{json .RepoDigests}}' "$image" > "$out/repo-digests.json"
run=(docker run --rm --network none --read-only --entrypoint bash "$image")
"${run[@]}" -o pipefail -c 'dpkg-query -W -f="${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n"' > "$out/debian-packages.tsv"
"${run[@]}" -o pipefail -c 'node --version; npm --version; convert -version; find /ms-playwright -maxdepth 3 -type f \( -iname "*license*" -o -iname "*notice*" \)' > "$out/runtime-versions.txt"
"${run[@]}" -o pipefail -c 'set -e; cd /; find usr/share/doc app/node_modules opt/munloom-image ms-playwright usr/local \( -type f -o -type l \) \( -iname "license*" -o -iname "copying*" -o -iname "copyright*" -o -iname "notice*" -o -iname "third*party*notice*" -o -iname "authors*" -o -iname "credits*" -o -name package.json \) -print0 | tar --null -T - -cf -' > "$out/notices.tar"
# Evidence only. The full Chromium credits, corresponding sources and static-linked licenses can require further collection.
(cd "$out" && sha256sum image-id.txt repo-digests.json debian-packages.tsv runtime-versions.txt notices.tar > SHA256SUMS)
echo 'IMAGE_LICENSE_EVIDENCE_COLLECTED (manual review still required)'
