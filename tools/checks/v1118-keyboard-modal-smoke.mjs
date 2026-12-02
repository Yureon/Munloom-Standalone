import assert from 'node:assert/strict';
import {mappedKeyboardUiAction,dispatchKeyboardUiEvent,installStandaloneKeyboardNavigation,readOfflineKeyboardPrefs} from '../../public/scripts/rebuild/features/keyboard-modal-input.mjs';
import {getScopedStorageKey} from '../../public/scripts/rebuild/core/storage.mjs';

const bindings={uiNext:['ArrowDown','Tab'],uiPrev:['ArrowUp','Shift+Tab'],uiIncrease:['ArrowRight'],uiDecrease:['ArrowLeft'],uiActivate:['Enter'],uiBack:['Escape'],readerNext:['ArrowDown']};
const oldDoc=globalThis.document,oldStyle=globalThis.getComputedStyle,oldKeyboardEvent=globalThis.KeyboardEvent;
const dialog=new EventTarget(),doc=new EventTarget(),win=new EventTarget(),app={state:{prefs:{shortcuts:bindings}}};
const controls=[0,1,2].map(i=>({id:'field-'+i,isConnected:true,parentElement:dialog,tabIndex:0,
 closest:()=>null,getClientRects:()=>[{}],getAttribute:()=>null,matches:()=>false,scrollIntoView:()=>{},dispatchEvent:()=>true,focus(){doc.activeElement=this;},click(){this.clicks=(this.clicks||0)+1;}}));
let modal=true;
dialog.isConnected=true;dialog.parentElement=null;dialog.closest=()=>null;dialog.getClientRects=()=>[{}];dialog.querySelectorAll=()=>controls;dialog.contains=node=>controls.includes(node);dialog.matches=()=>false;
doc.body={classList:{add:()=>{},contains:()=>false},querySelector:()=>null};
doc.documentElement={};doc.querySelectorAll=()=>modal?[dialog]:[];doc.hidden=false;doc.activeElement=null;
class KE extends Event {constructor(type,{key,code,bubbles=false,cancelable=false}={}){super(type,{bubbles,cancelable});this.key=key;this.code=code;}}
const key=(name,target=doc.activeElement,extra={})=>({key:name,code:name,shiftKey:false,ctrlKey:false,metaKey:false,altKey:false,isTrusted:true,defaultPrevented:false,
 target,prevented:0,preventDefault(){this.prevented++;this.defaultPrevented=true;},...extra});
const press=name=>{const event=key(name);assert.equal(dispatchKeyboardUiEvent(app,event,bindings,doc),true,'handled: '+name);assert.equal(event.prevented,1);};
try {
 globalThis.document=doc;globalThis.getComputedStyle=()=>({display:'block',visibility:'visible',zIndex:'200'});globalThis.KeyboardEvent=KE;
 assert.equal(mappedKeyboardUiAction(key('ArrowDown'),bindings,doc),'uiNext');
 press('ArrowDown');assert.equal(doc.activeElement,controls[0]);
 press('ArrowDown');assert.equal(doc.activeElement,controls[1]);
 press('ArrowUp');assert.equal(doc.activeElement,controls[0]);
 press('Enter');assert.equal(controls[0].clicks,1);
 // Synthetic Escape created by the gamepad navigation layer must not re-enter
 // the keyboard dispatcher. Real-world modal close listeners handle it.
 dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.preventDefault();});
 press('Escape');
 const editable={isContentEditable:false,closest:s=>/textarea|select|input/.test(s)?{}:null,matches:()=>false};
 assert.equal(mappedKeyboardUiAction(key('ArrowDown',editable),bindings,doc),'','a text input keeps its caret/edit keys');
 assert.equal(mappedKeyboardUiAction(key('Tab',editable),bindings,doc),'uiNext','Tab can leave editable fields');
 assert.equal(mappedKeyboardUiAction(key('Escape',editable),bindings,doc),'uiBack','Escape can dismiss a modal while editing');
 assert.equal(mappedKeyboardUiAction(key('Enter',editable),bindings,doc),'','Enter stays native for text fields');
 const composing=key('ArrowDown',controls[0],{isComposing:true});assert.equal(mappedKeyboardUiAction(composing,bindings,doc),'');
 assert.equal(mappedKeyboardUiAction(key('ArrowDown',controls[0],{isTrusted:false}),bindings,doc),'','synthetic events cannot re-enter');
 assert.equal(mappedKeyboardUiAction(key('ArrowDown',controls[0],{defaultPrevented:true}),bindings,doc),'');
 modal=false;assert.equal(mappedKeyboardUiAction(key('ArrowDown'),bindings,doc),'','never hijack reader keys with no modal');
 modal=true;doc.hidden=true;assert.equal(mappedKeyboardUiAction(key('ArrowDown'),bindings,doc),'');doc.hidden=false;
 const actions=[];
 const listeners=new Map();const standaloneWin={addEventListener(type,cb){listeners.set(type,cb);},removeEventListener(type){listeners.delete(type);}};
 const dispose=installStandaloneKeyboardNavigation({getShortcuts:()=>bindings,app,onAction:id=>actions.push(id)},{document:doc,window:standaloneWin});
 listeners.get('keydown')(key('ArrowDown',controls[0]));assert.deepEqual(actions,['uiNext']);
 listeners.get('keydown')(key('Enter',controls[0],{repeat:true}));assert.deepEqual(actions,['uiNext'],'hold-to-activate is suppressed');
 dispose();assert.equal(listeners.size,0);
 const storage=new Map([['txt-reader.rebuild.activeThemeScope','sample'],[getScopedStorageKey('prefs','sample'),JSON.stringify({shortcuts:bindings})]]);
 assert.deepEqual(readOfflineKeyboardPrefs({getItem:k=>storage.get(k)}),bindings);
}finally {globalThis.document=oldDoc;globalThis.getComputedStyle=oldStyle;globalThis.KeyboardEvent=oldKeyboardEvent;}
console.log(JSON.stringify({pass:'v1118-keyboard-modal-smoke',remap:true,modalIsolation:true,editableGuard:true,imeGuard:true,nativeKeys:true,offlineScope:true,dispose:true}));
