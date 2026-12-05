import assert from 'node:assert/strict';
import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import fs from 'node:fs';
const root=resolve(process.argv[2]),load=n=>import(pathToFileURL(resolve(root,n)).href);
const {GOOGLE_READ_SCOPE,validateGoogleToken,validatePickedIds,selectGoogleFiles,googleResult,googleFailure,matchGoogleResult}=await load('google-oauth.mjs');
const {createCloudLibrary}=await load('cloud-library.mjs');
const {readRemoteBatch}=await load('remote-library-ui.mjs');
const {importOrigin}=await load('shelf-origin.mjs');
assert.equal(GOOGLE_READ_SCOPE,'https://www.googleapis.com/auth/drive.file');
const grant={access_token:'fixture-token',token_type:'Bearer',scope:GOOGLE_READ_SCOPE,expires_in:3600};
for(const scope of ['https://www.googleapis.com/auth/drive.readonly',GOOGLE_READ_SCOPE+' https://www.googleapis.com/auth/drive.readonly'])assert.throws(()=>validateGoogleToken({...grant,scope}));
for(const bad of [[],['root'],['book','book'],['../book'],Array.from({length:17},(_,i)=>'book'+i)])assert.throws(()=>validatePickedIds(bad));
let action='picked',docs=[{id:'book'},{id:'book2'}],callback,closed=0,configuration={};
class View{constructor(v){assert.equal(v,'docs');}setIncludeFolders(v){assert(v);return this;}setSelectFolderEnabled(v){assert(!v);return this;}}
class Builder{addView(){return this;}enableFeature(v){assert.equal(v,'multi');return this;}setMaxItems(v){assert.equal(v,16);return this;}setOAuthToken(v){configuration.token=v;return this;}setDeveloperKey(v){configuration.key=v;return this;}setAppId(v){configuration.project=v;return this;}setOrigin(v){configuration.origin=v;return this;}setCallback(v){callback=v;return this;}build(){return {setVisible(v){if(v&&action!=='pending')callback({action,docs});},dispose(){closed++;}};}}
const api={DocsView:View,PickerBuilder:Builder,ViewId:{DOCS:'docs'},Feature:{MULTISELECT_ENABLED:'multi'},Action:{PICKED:'picked',CANCEL:'cancel'}};
const config={apiKey:'fixture-picker-key-1234567890',projectNumber:'123456'},origin='https://app.invalid';
assert.deepEqual(await selectGoogleFiles(api,grant,config,origin),['book','book2']);assert.deepEqual(configuration,{token:'fixture-token',key:config.apiKey,project:config.projectNumber,origin});assert.equal(closed,1);
action='cancel';await assert.rejects(selectGoogleFiles(api,grant,config,origin),/cancelled/);action='picked';docs=[{id:'root'}];await assert.rejects(selectGoogleFiles(api,grant,config,origin));action='pending';const ac=new AbortController();const pending=selectGoogleFiles(api,grant,config,origin,{signal:ac.signal});ac.abort();await assert.rejects(pending,{name:'AbortError'});
const state='a'.repeat(64),popup={};assert.deepEqual(matchGoogleResult({origin,source:popup,data:googleResult(state,grant,['book'])},{origin,popup,state}),{grant,pickedIds:['book']});
let requests=[],account='account-1',version='1',denied=false;
const fetcher=async(url,opts)=>{const u=new URL(url);requests.push(u.pathname);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(new Headers(opts.headers).get('Authorization'),'Bearer fixture-token');if(denied)return new Response(null,{status:401});if(u.pathname==='/drive/v3/about')return Response.json({user:{permissionId:account}});const id=u.pathname.split('/').at(-1);assert(['book','book2','folder','native'].includes(id),'only selected file IDs');if(u.searchParams.get('alt')==='media')return new Response('test');return Response.json({id,name:id+'.txt',mimeType:id==='folder'?'application/vnd.google-apps.folder':id==='native'?'application/vnd.google-apps.document':'text/plain',size:'4',version,capabilities:{canDownload:true}});};
const create=(ids=['book','book2','folder','native'])=>createCloudLibrary({provider:'google',credentials:{bearer:grant.access_token,pickedIds:ids,expiresAt:Date.now()+60000}},fetcher);
let session=create(),view=await session.list();assert.equal(view.entries.length,2);assert.equal(view.skipped,2);assert.deepEqual(view.trail,[]);assert.equal(view.hasNext,false);assert.equal(view.canUp,false);assert.deepEqual(requests,['/drive/v3/about','/drive/v3/files/book','/drive/v3/files/book2','/drive/v3/files/folder','/drive/v3/files/native']);
await assert.rejects(session.read({...view.entries[0],key:'outside'}));await assert.rejects(session.list({up:true}),/Picker/);await assert.rejects(session.captureChangeMarker(),/Picker/);
const file=await session.readStable(view.entries[0]);assert.equal(await file.file.text(),'test');const copied=await readRemoteBatch(session,view.entries,{origin:'google'});assert(copied.every(f=>importOrigin(f)==='google'));const identity=session.accountIdentity();session.close();
session=create(['book']);view=await session.list();assert.equal(session.accountIdentity(),identity);assert.equal((await session.readStable(view.entries[0])).token,file.token);version='2';await assert.rejects(session.read(view.entries[0]),/changed/);version='1';denied=true;await assert.rejects(session.list(),/401/);const count=requests.length;denied=false;await assert.rejects(session.list(),/401/);assert.equal(requests.length,count);session.close();
account='other-account';session=create(['book']);view=await session.list();assert.notEqual(session.accountIdentity(),identity);assert.notEqual((await session.readStable(view.entries[0])).token,file.token);session.close();
const html=n=>fs.readFileSync(resolve(root,n),'utf8');for(const n of ['local-library.html','local-reader.html','index.html'])assert(!html(n).includes('https://apis.google.com'));assert(html('google-oauth.html').includes('https://docs.google.com'));assert(!html('google-oauth.html').includes('unsafe-eval'));assert(html('remote-library-ui.mjs').includes('validatePickedIds(autoCredentials?.pickedIds)'));
console.log('Stage 98 Picker scope, selection, GET-only, copy, stable identity, expiry, CSP PASS');

// Only the Google popup sends an origin referrer. No raw provider errors or
// credentials may cross the popup result boundary.
assert(html('google-oauth.html').includes('name="referrer" content="strict-origin-when-cross-origin"'));
assert(html('microsoft-oauth-return.html').includes('name="referrer" content="no-referrer"'));
assert.equal((html('google-oauth-page.mjs').match(/script\.referrerPolicy='strict-origin-when-cross-origin'/g)||[]).length,2);
assert(!html('google-oauth-page.mjs').includes("script.referrerPolicy='no-referrer'"));
assert.deepEqual(matchGoogleResult({origin,source:popup,data:googleFailure(state,'picker')},{origin,popup,state}),{error:true,reason:'picker'});
assert.deepEqual(matchGoogleResult({origin,source:popup,data:googleFailure(state,'private token')},{origin,popup,state}),{error:true});
assert.deepEqual(matchGoogleResult({origin,source:popup,data:{...googleFailure(state),reason:'__proto__'}},{origin,popup,state}),{error:true});
console.log('Stage 98 Fix2 popup referrer and bounded error diagnostics PASS');
