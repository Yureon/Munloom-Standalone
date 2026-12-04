import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createSourceRegistrationGate}=await load('source-ui.mjs');
const {attachRegistrationBlock}=await load('standalone-library.mjs');
let nativeBusy=false,events=[];const gate=createSourceRegistrationGate({allowed:()=>!nativeBusy,onChange:v=>events.push(v)});
assert(gate.allowed());nativeBusy=true;assert.equal(gate.begin(),null);nativeBusy=false;
const release=gate.begin();assert(gate.busy&&!gate.allowed());assert.equal(gate.begin(),null);assert.deepEqual(events,[true]);release();release();assert(!gate.busy);assert.deepEqual(events,[true,false]);
const second=gate.begin();release();assert(gate.busy);second();assert.deepEqual(events,[true,false,true,false]);
// Check ownership and identity without relying on browser picker support.
const original={},group={append(el){el.parentElement=this;}},controls={parentElement:original,querySelector:()=>({})},home={after(el){el.parentElement=original;}};
const restore=attachRegistrationBlock(group,controls,home);assert.equal(controls.parentElement,group);assert.equal(group.hidden,false);restore();restore();assert.equal(controls.parentElement,original);
controls.querySelector=()=>null;const restoreUnsupported=attachRegistrationBlock(group,controls,home);assert(group.hidden);restoreUnsupported();assert.equal(controls.parentElement,original);
const read=n=>fs.readFileSync(path.join(root,n),'utf8');const shell=read('standalone-library.mjs'),importer=read('scripts/rebuild/local/import-dialog.mjs'),source=read('source-ui.mjs');assert(shell.includes('attachRegistrationBlock(registration,registrationActions,registrationHome)'));assert(shell.includes('releaseRegistration();quickHome.append(importExtras)'));assert(importer.includes('const blocked=()=>!!(app.standaloneSourceRegistrationBusy?.()||'));assert(importer.includes("app.standaloneImportCanStart=()=>active()&&view==='import'&&!busy()"));assert(importer.includes('delete app.standaloneImportCanStart;delete app.standaloneSyncImportControls'));assert(importer.includes('dismiss.disabled=!!app.standaloneSourceRegistrationBusy?.()'));assert(source.includes('if(file&&allowed())void callback(file)'));assert(source.includes('if(e?.name===\'AbortError\')'));assert(read('folder-browser.mjs').includes('release();}'));
console.log(JSON.stringify({pass:'standalone-stage72-import-registration',singleOwner:true,nativeBusyGuard:true,idempotentRelease:true,sharedControlIdentity:true,unsupportedGroupHidden:true,nativeImportWiring:true,browser:false}));
