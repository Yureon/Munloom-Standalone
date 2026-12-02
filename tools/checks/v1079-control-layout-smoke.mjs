import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const file=(path)=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const runtime=file('public/scripts/rebuild/features/control-layout.mjs');
const settings=file('public/fragments/deferred/settings.html');
const styles=file('public/styles/deferred/settings.css');
const main=file('public/scripts/rebuild/main.mjs');
const features=file('public/scripts/rebuild/core/feature-fragments.mjs');

assert.match(main,/installControlLayout\(app\)/,'layout runtime must be initialized during boot');
assert.match(features,/settings:Object\.freeze\([\s\S]*?styles:Object\.freeze\(\['common','settings'/,'settings must load its CSS');
assert.match(settings,/<div aria-labelledby="settings-tab-display"[^>]*data-settings-contexts="library reader"[^>]*id="display-panel"/,'display entry must be reachable from both reader and library');
assert.match(settings,/<button[^>]*id="open-control-layout-toolbar-btn"[^>]*>/,'settings must contain a launcher');
assert.match(runtime,/document\.addEventListener\('click',onLauncher\)/,'settings fragment is deferred; use delegated click');
assert.match(runtime,/data-layout-editor/,'runtime must handle the settings launcher');
assert.doesNotMatch(runtime,/group\.append\(trigger\)|layout-config-trigger/,'old topbar launcher must not be added');
assert.match(styles,/dialog\.control-layout-dialog\{/,'dialog must use themed settings CSS');
assert.match(styles,/@media\(max-width:600px\)/,'dialog must adapt to mobile');
assert.match(styles,/\.control-layout-body\{[^}]*overflow:auto/,'large button lists must scroll inside the dialog');
assert.match(styles,/\.control-layout-footer\{[^}]*safe-area-inset-bottom/,'footer must remain reachable with system gesture inset');
assert.doesNotMatch(runtime,/\.control-layout-dialog\{position:/,'dialog styles must not be generated at runtime');
console.log(JSON.stringify({pass:'v1079-control-layout-settings-modal',checks:11}));
