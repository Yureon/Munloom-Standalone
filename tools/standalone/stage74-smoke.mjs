import assert from 'node:assert/strict';
import path from 'node:path';import fs from 'node:fs';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {remoteEntryActions}=await load('remote-library-ui.mjs');const {createUnifiedActionPanel}=await load('unified-actions.mjs');
const noop=()=>{},actions={browse:noop,full:noop,range:noop,copy:noop,remove:noop};
const items=(name,range,readable=true)=>remoteEntryActions({name,readable},range,actions);
assert.deepEqual(items('book.txt',true).map(x=>x.key),['open','range','copy']);assert.equal(items('book.txt',true)[1].label,'분할 본문 읽기');
for(const name of ['book.epub','book.cbz','book.zip','book_TXT+일러스트.zip'])assert.equal(items(name,true)[1].label,'부분 읽기 (압축 파일)');
assert.deepEqual(items('book.txt',false).map(x=>x.key),['open','copy']);assert.deepEqual(items('book.pdf',true).map(x=>x.key),['open','copy']);assert.deepEqual(items('book.txt',true,false),[]);assert.deepEqual(remoteEntryActions({folder:true},true,actions).map(x=>x.key),['open']);assert.deepEqual(remoteEntryActions({name:'book.txt',readable:true},true,{}),[]);
class Element{constructor(){this.dataset={};this.children=[];this.classList={toggle(){}};}append(...children){this.children.push(...children);}setAttribute(){}getAttribute(){return null;}}
globalThis.document={createElement:()=>new Element(),documentElement:{dataset:{siteLanguage:'ko'}}};let calls=[];const panel=createUnifiedActionPanel(items('book.txt',true),{onSelect:item=>calls.push(item.key),onCancel:()=>calls.push('cancel')});panel.children[0].children[1].onclick();panel.children[0].children[1].onclick();panel.children[1].children[0].onclick();assert.deepEqual(calls,['range']);
const source=fs.readFileSync(path.join(root,'remote-library-ui.mjs'),'utf8');assert(source.includes('entryAction===owner&&live(active)&&view===result'));assert(source.includes('if(!live(active)){resource?.close();return;}'));assert(source.includes('if(!live(active))return;markImportOrigin(file,providerOrigin(provider.value));close();await app.standaloneImportFiles'));assert(!source.includes('libraryActionTarget='));assert(source.includes('if(entryAction){event.preventDefault();closeEntryAction();}'));
console.log(JSON.stringify({pass:'standalone-stage74-remote-actions',sourceCapability:true,rangeCapability:true,unreadableExcluded:true,sharedPanel:true,duplicateDispatchRejected:true,closedDialogGuard:true,browser:false}));
