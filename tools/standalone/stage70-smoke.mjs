import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import fs from 'node:fs';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {managementDialog,managementHeader,managementField}=await load('source-ui.mjs');
const {remoteOptions}=await load('remote-options.mjs');
class Element extends EventTarget{
 constructor(tag){super();this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.classes=new Set();this.classList={add:value=>this.classes.add(value)};this.value='';}
 append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
 setAttribute(k,v){this.attrs[k]=v;}getAttribute(k){return this.attrs[k];}get firstChild(){return null;}
}
globalThis.document={createElement:tag=>new Element(tag),documentElement:{dataset:{siteLanguage:'ko'}}};
const d=new Element('dialog'),title=new Element('h2'),close=new Element('button');
assert.equal(managementDialog(d,title,'test-title'),d);assert(d.classes.has('local-import-dialog'));assert.equal(d.dataset.standaloneManagement,'true');assert.equal(d.attrs['aria-labelledby'],title.id);
const head=managementHeader(title,close);assert.deepEqual(head.children,[title,close]);assert(head.className.includes('local-import-header'));
const form=new Element('form'),control=new Element('input');assert.equal(managementField(form,control,'URL'),control);assert.equal(form.children[0].children[1],control);assert.equal(form.children[0].children[0].textContent,'URL');
const optionsForm=new Element('form'),opts=remoteOptions(optionsForm);const fields=optionsForm.children.map(row=>row.children[1]);assert.equal(fields.length,6);const [mode,user,secret,region,token,phrase]=fields;mode.value='s3';mode.onchange();assert.equal(region.hidden,false);assert.equal(token.hidden,false);mode.value='bearer';mode.onchange();assert(user.hidden&&region.hidden&&token.hidden);secret.value='fixture';assert.deepEqual(opts.read().credentials,{bearer:'fixture'});opts.clear();assert.equal(secret.value,'');opts.disable(true);assert(fields.every(f=>f.disabled));
const read=n=>fs.readFileSync(path.join(root,n),'utf8');const css=read('standalone.css');assert(css.includes('.standalone-management-field:has(>[hidden])'));assert(!css.includes('.standalone-tools button {padding:'));assert(read('standalone-library.mjs').includes("standalone-backup-nav local-import-nav"));assert(read('remote-library-ui.mjs').includes("managementHeader(title,closeButton)"));assert(read('folder-browser.mjs').includes('managementHeader(title,close)'));assert(read('external-metadata-ui.mjs').includes('managementHeader(title)'));assert(read('remote-split.mjs').includes("if(type==='file'||type==='number')"));
console.log(JSON.stringify({pass:'standalone-stage70-native-management-ui',sharedDialog:true,headerIdentity:true,persistentField:true,authModeSwitch:true,credentialClear:true,disabledFields:true,existingFileLabels:true,browser:false}));
