import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {createDeviceCredentials,supportsDeviceCredential,localEndpoint,localPermission,initialListing}=await load('remote-device.mjs');
const {createProfileStore,exportConnections,normalizeRemoteEndpoint}=await load('remote-profiles.mjs');
const origin='https://app.invalid',base='/app/',id='85858585-8585-4585-8585-858585858585';
const p={id,label:'fixture',provider:'dav-basic',endpoint:'https://192.168.0.100:5006/books/',scope:'reader',prefix:'',region:''},c={username:'reader',password:'test-only-secret'};
const rows=new Map(),backend={get:async k=>rows.get(k),put:async(k,v)=>rows.set(k,structuredClone(v)),remove:async k=>rows.delete(k)};
const make=(opts={})=>createDeviceCredentials({origin,base,backend,...opts});let d=make();assert.equal(await d.peek(),null);assert.equal(await d.load(p),null);
for(const [provider,credentials] of [['dav-basic',c],['dav-bearer',{bearer:'test-only-token'}],['dav-gateway',c],['s3',{region:'us-east-1',accessKey:'reader',secretKey:'test-only-secret',sessionToken:''}]]){
 const profile={...p,provider,region:provider==='s3'?'us-east-1':''};assert(supportsDeviceCredential(provider));await d.save(profile,credentials);assert.equal(await d.peek(),id);assert.deepEqual(await make().load(profile),credentials);
 const record=[...rows.values()][0];assert.equal(record.key.extractable,false);assert(!JSON.stringify(record).includes('test-only'));await assert.rejects(crypto.subtle.exportKey('raw',record.key));
 assert.equal(await d.load({...profile,endpoint:'https://elsewhere.invalid/books/'}),null);assert.equal(await d.load({...profile,scope:'other'}),null);assert.equal(await d.load({...profile,id:'85858585-8585-4585-8585-858585858586'}),null);
 assert.equal(await make({base:'/other/'}).load(profile),null);assert.equal(await make({origin:'https://other-app.invalid'}).load(profile),null);
 const old=record.cipher;record.cipher=old.slice(0);new Uint8Array(record.cipher)[0]^=1;await assert.rejects(d.load(profile));record.cipher=old;
}
for(const provider of ['google','onedrive']){assert(!supportsDeviceCredential(provider));await assert.rejects(d.save({...p,provider},{bearer:'test-only-token'}));}
await assert.rejects(d.save({...p,provider:'s3',region:'us-east-1'},{region:'us-east-1',accessKey:'reader',secretKey:'test-only-secret',sessionToken:'temporary'}),/Temporary/);
await d.save(p,c);const abort=new AbortController();abort.abort();await assert.rejects(d.load(p,{signal:abort.signal}));await assert.rejects(d.save(p,c,{signal:abort.signal}));
const storage=new Map(),store=createProfileStore({origin,base,storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});store.save({...p,credentials:c});assert(!JSON.stringify([...storage]).includes(c.password));assert(!(await exportConnections(store).text()).includes(c.password));await d.forget(id+'x');assert.equal(await d.peek(),id);await d.forget(id);assert.equal(await d.peek(),null);
for(const h of ['192.168.0.100','10.0.0.1','172.16.1.2','127.0.0.1','localhost','nas.local','[fd00::1]','[::1]','100.64.0.1']){assert(localEndpoint('https://'+h+'/'));assert.equal(normalizeRemoteEndpoint('dav-basic','https://'+h+'/books',origin).href,'https://'+h+'/books/');}
for(const h of ['8.8.8.8','172.32.1.2','100.128.0.1','nas.example.com'])assert(!localEndpoint('https://'+h+'/'));assert.throws(()=>normalizeRemoteEndpoint('dav-basic','http://192.168.0.100/books',origin));
const permission={query:async({name})=>{assert.equal(name,'local-network');return {state:'denied'};}};assert.equal(await localPermission(permission,p.endpoint),'denied');assert.equal(await localPermission({query:async()=>{throw Error('unsupported');}},p.endpoint),'unknown');assert.equal(await localPermission({query:async({name})=>{assert.equal(name,'loopback-network');return {state:'granted'};}},'https://127.0.0.1/'),'granted');
let calls=0;assert.equal(await initialListing(async()=>{if(++calls===1)throw Error('Remote library HTTP 503');return 'ok';},undefined,{delay:1}),'ok');assert.equal(calls,2);
for(const err of [Error('HTTP 401'),Error('HTTP 403'),Error('HTTP 429'),new TypeError('Failed to fetch'),new DOMException('Timeout','TimeoutError')]){calls=0;await assert.rejects(initialListing(async()=>{calls++;throw err;},undefined,{delay:1}),e=>e===err);assert.equal(calls,1);}
calls=0;const ac=new AbortController();await assert.rejects(initialListing(async()=>{calls++;queueMicrotask(()=>ac.abort());throw Error('HTTP 502');},ac.signal,{delay:10}));assert.equal(calls,1);
const ui=fs.readFileSync(path.join(root,'remote-library-ui.mjs'),'utf8');assert(ui.includes('if(autoStart)'));assert(ui.includes('await device.save(selected,credentials,{signal})'));assert(ui.includes('await device.forget(selected.id)'));assert(ui.includes('connectSaved(signal)'));assert(ui.includes('if(rememberDevice&&!confirm(deviceNote.textContent))return'));
console.log(JSON.stringify({pass:'stage85-device-vault',providers:4,nonExtractableKey:true,encryptedRecord:true,tamperRejected:true,profileBinding:true,exportExclusion:true,cloudTokenExcluded:true,privateEndpoints:true,permissionDiagnostic:true,retryBounded:true,actualBrowser:false}));
