#!/usr/bin/env bash
# Independent candidate reproduction. Never overwrites the vendored file.
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo 'Usage: v1222-vendor-provenance.sh NEW_OUTPUT_DIRECTORY' >&2; exit 2; }
ROOT=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
mkdir -- "$1"; out=$(cd -- "$1" && pwd -P)
work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT
cd "$work"
cat > package.json <<'JSON'
{"name":"txt-reader-vendor-evidence","version":"1.0.0","private":true,"type":"module","dependencies":{"parse5":"8.1.1","entities":"9.0.0","marked":"18.1.3","esbuild":"0.28.2"}}
JSON
npm install --package-lock-only --ignore-scripts --no-audit --no-fund
cp package.json package-lock.json "$out/"
npm ci --ignore-scripts --no-audit --no-fund
mkdir "$out/upstream"
for package in parse5 entities marked esbuild; do
 mkdir "$out/upstream/$package"
 cp "node_modules/$package/package.json" "$out/upstream/$package/"
 find "node_modules/$package" -maxdepth 1 -type f \( -iname 'license*' -o -iname 'copyright*' -o -iname 'notice*' \) -exec cp {} "$out/upstream/$package/" \;
 npm pack "$package@$(node -p "require('./node_modules/$package/package.json').version")" --ignore-scripts --pack-destination "$out/upstream/$package" >/dev/null
done
printf '%s\n' "export {parse as parseHtml} from 'parse5'; export {marked} from 'marked';" > entry.mjs
node --input-type=module -e "import {buildSync} from 'esbuild'; buildSync({entryPoints:['entry.mjs'],bundle:true,minify:true,format:'esm',platform:'browser',legalComments:'none',outfile:'candidate.mjs'});"
cp "$ROOT/public/scripts/rebuild/vendor/book-markup.mjs" "$work/original.mjs"
node --input-type=module - "$work" "$out" <<'JS'
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const [work,out]=process.argv.slice(2), read=n=>fs.readFileSync(path.join(work,n),'utf8'),sha=s=>createHash('sha256').update(s).digest('hex');
const orig=read('original.mjs'), candidate=read('candidate.mjs'), end=orig.indexOf('*/');assert(end>=0);const header=orig.slice(0,end+2),body=orig.slice(end+2).trim();
const a=await import(pathToFileURL(path.join(work,'original.mjs'))), b=await import(pathToFileURL(path.join(work,'candidate.mjs')));
for(const s of ['<!doctype html><title>Test</title><p>&amp; &copy;','<table><tr><td>x','<svg><title>한글</title></svg>'])assert.deepEqual(a.parseHtml(s),b.parseHtml(s));
for(const s of ['# 제목\n\n**text**','> quote\n\n- item','[link](https://example.org)'])assert.equal(a.marked(s),b.marked(s));
const report={originalSha256:sha(orig),originalBodySha256:sha(body),candidateBodySha256:sha(candidate.trim()),exactBodyMatch:body===candidate.trim(),sampleParity:true,scope:'sample parity is not proof of exact original build provenance'};
fs.writeFileSync(path.join(out,'comparison.json'),JSON.stringify(report,null,2)+'\n');fs.writeFileSync(path.join(out,'original-embedded-notices.txt'),header+'\n');console.log(report);
JS
(cd "$out" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS)
