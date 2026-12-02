#!/usr/bin/env bash
# Evidence only, not redistribution clearance. Run on an isolated build host.
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo 'Usage: collect-rust-license-evidence.sh NEW_OUTPUT_DIRECTORY' >&2; exit 2; }
ROOT=$(cd -- "$(dirname -- "$0")/.." && pwd -P)
mkdir -- "$1"; out=$(cd -- "$1" && pwd -P)
cd "$ROOT"
python3 - "$out" <<'PYTHON'
import hashlib,re,json,sys
from pathlib import Path
out=Path(sys.argv[1]); items=[]
for p in sorted(Path('server/native').rglob('*.wasm')):
 b=p.read_bytes(); items.append({'path':str(p),'sha256':hashlib.sha256(b).hexdigest(),'embeddedRevisions':sorted({m.decode() for m in re.findall(rb'/rustc/([a-f0-9]{40})/',b)})})
(out/'checked-in-wasm.json').write_text(json.dumps(items,indent=2)+'\n')
PYTHON
docker buildx build --load --target rust-build -t munloom-rust-license:local .
image=$(docker image inspect --format '{{.Id}}' munloom-rust-license:local)
printf '%s\n' "$image" > "$out/toolchain-image-id.txt"
docker run --rm --network none --entrypoint rustc "$image" -Vv > "$out/rustc-version.txt"
docker run --rm --network none --entrypoint bash "$image" -o pipefail -c 'set -e; cd "$(rustc --print sysroot)"; find . -type f \( -iname "COPYRIGHT*" -o -iname "LICENSE*" -o -iname "NOTICE*" \) -print0 | tar --null -T - -cf -' > "$out/sysroot-notices.tar"
python3 - "$out" <<'PYTHON'
import json,re,sys
from pathlib import Path
out=Path(sys.argv[1]); revisions={r for item in json.loads((out/'checked-in-wasm.json').read_text()) for r in item['embeddedRevisions']}
m=re.search(r'^commit-hash: ([0-9a-f]{40})$',(out/'rustc-version.txt').read_text(),re.M)
if not m: raise SystemExit('Unable to identify compiler revision')
revisions.add(m[1]); (out/'revisions.txt').write_text('\n'.join(sorted(revisions))+'\n')
PYTHON
failed=0
while IFS= read -r rev; do
 [[ $rev =~ ^[a-f0-9]{40}$ ]] || exit 2
 mkdir "$out/$rev"
 for file in LICENSE-MIT LICENSE-APACHE COPYRIGHT; do
  url="https://raw.githubusercontent.com/rust-lang/rust/$rev/$file"
  if curl --fail --silent --show-error --location --max-time 60 --retry 2 "$url" -o "$out/$rev/$file.part" && test -s "$out/$rev/$file.part"; then
   mv "$out/$rev/$file.part" "$out/$rev/$file"
   printf '%s\t%s\n' "$rev/$file" "$url" >> "$out/origins.tsv"
  else
   rm -f "$out/$rev/$file.part"; printf '%s\n' "$url" >> "$out/missing.txt"; failed=1
  fi
 done
done < "$out/revisions.txt"
(cd "$out" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
echo 'Rust evidence collected; component notices and release scope still require manual review.'
exit "$failed"
