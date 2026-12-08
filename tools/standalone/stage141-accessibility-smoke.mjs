import assert from 'node:assert/strict';
import path from 'node:path';import fs from 'node:fs';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);
const {focusManagementControl,restoreManagementFocus}=await import(pathToFileURL(path.join(root,'source-ui.mjs')).href);
class Element{
 constructor(parent=null){this.parent=parent;this.isConnected=true;this.hidden=false;this.disabled=false;this.visibility='visible';this.inert=false;}
 contains(el){return !!el&&(this===el||this.contains(el.parent));}
 matches(selector){assert.equal(selector,':disabled');return this.disabled;}
 closest(selector){assert.equal(selector,'[hidden],[inert]');return this.hidden||this.inert?this:this.parent?.closest(selector);}
 getClientRects(){return this.hidden||!this.isConnected||this.parent?.hidden?[]:[{}];}
 focus(){document.activeElement=this;}
}
const body=new Element(),html=new Element(),dialog=new Element(body),login=new Element(dialog),generic=new Element(dialog),provider=new Element(dialog),close=new Element(dialog),outer=new Element(body),fallback=new Element(body),other=new Element(body),next=new Element(other);
dialog.open=true;other.open=false;let dialogs=[dialog,other];
globalThis.document={body,documentElement:html,activeElement:body,querySelectorAll:selector=>{assert.equal(selector,'dialog[open]');return dialogs.filter(d=>d.open);}};
globalThis.getComputedStyle=el=>({visibility:el.visibility});
generic.hidden=true;assert(focusManagementControl(dialog,generic,login));assert.equal(document.activeElement,login);
login.disabled=true;assert(focusManagementControl(dialog,login,provider,close));assert.equal(document.activeElement,provider);
provider.inert=true;assert(focusManagementControl(dialog,provider,close));assert.equal(document.activeElement,close);
document.activeElement=next;other.open=true;assert(!focusManagementControl(dialog,close));assert.equal(document.activeElement,next);
dialog.open=false;assert(!restoreManagementFocus(outer));assert.equal(document.activeElement,next);
document.activeElement=body;assert(!restoreManagementFocus(outer));assert(restoreManagementFocus(next));assert.equal(document.activeElement,next);
other.open=false;document.activeElement=body;outer.isConnected=false;assert(restoreManagementFocus(outer,fallback));assert.equal(document.activeElement,fallback);
close.isConnected=false;document.activeElement=body;outer.isConnected=true;assert(restoreManagementFocus(outer));assert.equal(document.activeElement,outer);
assert(!focusManagementControl(dialog,login));assert.equal(document.activeElement,outer);
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const remote=read('remote-library-ui.mjs');assert.match(remote,/function connectionAction\(\)\{return provider.value==='google'\?googleLogin:provider.value==='onedrive'\?microsoftLogin:provider.value==='dropbox'\?dropboxLogin:connect;/);
assert.match(remote,/if\(!controller\)focusManagementControl\(dialog,connectionAction\(\),provider,closeButton\)/);
for(const file of ['folder-browser','external-metadata-ui','standalone-library','unified-filters','remote-library-ui'])assert.match(read(file+'.mjs'),/restoreManagementFocus\(/);
assert.match(read('source-ui.mjs'),/labelAttr\(dialog,'aria-label','임시 리더'/);
console.log(JSON.stringify({pass:'stage141-accessibility',focusFallback:true,hiddenDisabledInert:true,delayedClose:true,modalOwnership:true,providerActions:true,browser:false}));
