#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');

const list = read('public/scripts/rebuild/features/library-list-actions.mjs');
const bridge = read('public/scripts/rebuild/features/library-action-orchestrator-bridge.mjs');
const dialog = read('public/scripts/rebuild/features/library-variant-representative-dialog.mjs');
const tree = read('public/scripts/rebuild/features/library-tree-renderer.mjs');
const api = read('public/scripts/rebuild/core/api.mjs');
const appShell = read('public/fragments/app-shell.html');
const libraryShell = read('public/fragments/library-shell.html');
const css = read('public/styles/app.css') + read('public/styles/library-page.css');

assert(list.includes("app?.state?.libraryViewMode !== 'shelf'"), 'representative action must be card/shelf-only');
assert(list.includes("snapshot.libraryAccess?.mode === 'all'"), 'representative action must be hidden without full access');
// Reader shell deliberately excludes library controls since the shell split.
assert(!appShell.includes('id="list-action-representative"'));
assert(appShell.includes('data-reader-shell-pruned-pass')); 
assert(libraryShell.includes('id="list-action-representative"'));
assert(bridge.includes("import('./library-variant-representative-dialog.mjs')"));
assert(dialog.includes("setNovelVariantRepresentative"));
assert(dialog.includes('자동 선정으로 되돌리기'));
assert(dialog.includes('트리·탐색기형의 실제 파일 구조는 변경하지 않습니다.'));
assert(api.includes('setNovelVariantRepresentative(novelId, representativeId'));
assert(tree.includes('중복 추정 ${Math.max(2, Number(novel.duplicateCount) || 2)}개'));
assert(css.includes('.library-variant-representative-overlay'));
assert(css.includes('.novel-item.duplicate-estimate .novel-meta'));

console.log(JSON.stringify({ pass:'v693-library-variant-ui-pass', cardOnly:true, duplicateHint:true, representativeDialog:true }));
