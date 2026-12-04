import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]);
const {createRemoteLibrary}=await import(pathToFileURL(path.join(root,'remote-library.mjs')).href);
const endpoint='https://gateway.invalid/',origin='https://app.invalid',api=endpoint+'.munloom-snapshot/v1/leases',statusUrl=api.replace('/leases','/status'),tag='"sha256-'+'a'.repeat(64)+'"',id='b'.repeat(48),meta='"meta"';
const d=(localName,...kids)=>({localName,namespaceURI:'DAV:',children:kids.filter(k=>typeof k==='object'),textContent:kids.map(k=>typeof k==='object'?k.textContent:k).join('')});
const parseXml=()=>({documentElement:d('multistatus',d('response',d('href',endpoint+'Fixture.txt'),d('propstat',d('status','HTTP/1.1 200 OK'),d('prop',d('resourcetype'),d('getcontentlength','4'),d('getetag',meta))))) });
const realNow=Date.now;let clock=realNow(),newExpiry=clock+60000,renewable=true,mode='',reads=0,creates=0,deletes=0;
const fetcher=async(target,init)=>{
 assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert(init.headers.get('authorization'));assert.equal(init.cache,'no-store');
 if(init.method==='PROPFIND')return new Response('fixture',{status:207});
 if(target===statusUrl)return new Response(JSON.stringify({active:1,bytes:mode==='invalidStatus'?999999999:4,fileLimit:268435456,totalLimit:1073741824,ttlSeconds:900}));
 if(init.method==='POST'){assert.equal(target,api);creates++;return new Response(JSON.stringify({id,size:4,etag:tag,expiresAt:new Date(clock+60000).toISOString(),renewable}),{status:201});}
 assert.equal(target,api+'/'+id);
 if(init.method==='DELETE'){deletes++;return new Response(null,{status:204});}
 assert.equal(init.headers.get('if-match'),tag);assert.equal(init.headers.get('range'),'bytes=0-1');reads++;
 return new Response('ab',{status:206,headers:{etag:tag,'content-range':'bytes 0-1/4','x-munloom-snapshot-expires':new Date(newExpiry).toISOString()}});
};
const make=()=>createRemoteLibrary({provider:'dav-gateway',endpoint,origin,parseXml,credentials:{username:'reader',password:'fixture'},snapshotRange:true},fetcher);
try{
 Date.now=()=>clock;let s=make();assert.equal((await s.snapshotStatus()).bytes,4);mode='invalidStatus';await assert.rejects(s.snapshotStatus(),/Invalid Gateway snapshot status/);mode='';let r=await s.openRange((await s.list()).entries[0]);
 clock+=40000;newExpiry=clock+60000;assert.equal(await (await r.readRange(0,2)).text(),'ab');clock+=30000;newExpiry=clock-1000;assert.equal(await (await r.readRange(0,2)).text(),'ab'); // old expiry elapsed; stale header cannot shorten
 clock+=10000;newExpiry=clock+999999999;assert.equal(await (await r.readRange(0,2)).text(),'ab'); // reject far future
 clock+=25000;let before=reads;await assert.rejects(r.readRange(0,2),/404/);assert.equal(reads,before);assert(r.closed);assert.equal(deletes,1);
 renewable=false;s=make();r=await s.openRange((await s.list()).entries[0]);clock+=40000;newExpiry=clock+60000;await r.readRange(0,2);clock+=30000;await assert.rejects(r.readRange(0,2),/404/);assert.equal(creates,2);assert.equal(deletes,2);
}finally{Date.now=realNow;}
console.log(JSON.stringify({pass:'standalone-stage81-renewal-status',oldServerFixedExpiry:true,renewal:true,staleAndOverlongHeaderRejected:true,statusValidation:true,noHeartbeat:true}));
