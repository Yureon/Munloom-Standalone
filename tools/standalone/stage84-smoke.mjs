import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {normalizeRemoteEndpoint,normalizeS3Prefix,normalizeProfile}=await load('remote-profiles.mjs');
const {createRemoteLibrary}=await load('remote-library.mjs'),{createCloudLibrary}=await load('cloud-library.mjs');
const origin='https://app.invalid',endpoint='https://storage.invalid/books/',id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const kinds=['dav-basic','dav-bearer','s3','google','onedrive'];
for(const kind of kinds.slice(0,3)){
 assert.equal(normalizeRemoteEndpoint(kind,endpoint.slice(0,-1),origin).href,endpoint);
 for(const value of ['http://storage.invalid/books','https://app.invalid/books','https://u:p@storage.invalid/books','https://storage.invalid/books?q=secret','https://storage.invalid/books#secret','https://storage.invalid/a%2Fb','https://storage.invalid/a//b'])assert.throws(()=>normalizeRemoteEndpoint(kind,value,origin));
 const p=normalizeProfile({id,provider:kind,label:'fixture',scope:'reader',endpoint:endpoint.slice(0,-1),prefix:'novels',region:'us-east-1',secret:'must not persist'},origin);assert.equal(p.endpoint,endpoint);assert.equal(p.prefix,kind==='s3'?'novels/':'');assert(!JSON.stringify(p).includes('must not persist'));
}
assert.equal(normalizeS3Prefix('한 글'), '한 글/');for(const bad of ['/','a//b','../x','a\\b'])assert.throws(()=>normalizeS3Prefix(bad));
const d=(ns,name,...kids)=>({localName:name,namespaceURI:ns,children:kids.filter(x=>typeof x==='object'),textContent:kids.map(x=>typeof x==='object'?x.textContent:x).join('')});
const dav=(n,...k)=>d('DAV:',n,...k),s3=(n,...k)=>d('http://s3.amazonaws.com/doc/2006-03-01/',n,...k);
const davTree=dav('multistatus',dav('response',dav('href','/books/'),dav('propstat',dav('status','HTTP/1.1 200 OK'),dav('prop',dav('resourcetype',dav('collection'))))),dav('response',dav('href','/books/story.txt'),dav('propstat',dav('status','HTTP/1.1 200 OK'),dav('prop',dav('resourcetype'),dav('getcontentlength','4'),dav('getetag','"v1"')))));
const s3Tree=s3('ListBucketResult',s3('EncodingType',' url '),s3('Prefix','novels%2F'),s3('IsTruncated',' false '),s3('Contents',s3('Key','novels%2Fstory.txt'),s3('Size',' 4 '),s3('ETag',' "v1" ')));
const auths={'dav-basic':{username:'reader',password:'secret'},'dav-bearer':{bearer:'fixture-token'},s3:{region:'us-east-1',accessKey:'reader',secretKey:'secret'},google:{bearer:'fixture-token'},onedrive:{bearer:'fixture-token'}};
for(const kind of kinds){
 const cloud=['google','onedrive'].includes(kind),aws=kind==='s3',google=kind==='google';let pendingSignal,mode='ok',started;
 const meta=google?{id:'book',name:'story.txt',mimeType:'text/plain',parents:['root-id'],size:'4',version:'1'}:{id:'book',name:'story.txt',size:4,eTag:'"v1"',file:{},parentReference:{id:'root-id',driveId:'drive-id'},'@microsoft.graph.downloadUrl':'https://fixture.1drv.com/download?token=ephemeral'};
 const fetcher=async(url,init)=>{
  const u=new URL(url),h=new Headers(init.headers);assert.equal(init.redirect,'error');assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');assert(init.signal instanceof AbortSignal);
  if(cloud){if(u.hostname==='fixture.1drv.com')assert(!h.has('authorization'));else assert.equal(h.get('authorization'),'Bearer fixture-token');}
  else{assert.equal(u.origin,'https://storage.invalid');assert(h.has('authorization'));if(aws)assert(h.get('authorization').startsWith('AWS4-HMAC-SHA256 '));if(kind==='dav-bearer')assert.equal(h.get('authorization'),'Bearer fixture-token');}
  if(mode==='hang'){pendingSignal=init.signal;started?.();return new Promise((_,reject)=>{if(init.signal.aborted)reject(init.signal.reason);else init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true});});}
  if(mode==='401')return new Response(null,{status:401});
  if(cloud){if(u.pathname.endsWith('/root'))return Response.json(google?{id:'root-id',mimeType:'application/vnd.google-apps.folder'}:{id:'root-id',folder:{},parentReference:{driveId:'drive-id'}});if(u.searchParams.has('q')||u.pathname.endsWith('/children'))return Response.json(google?{files:[meta]}:{value:[meta]});if(u.searchParams.get('alt')==='media'||u.hostname==='fixture.1drv.com')return new Response('test');return Response.json(meta);}
  if(aws&&u.searchParams.has('list-type')){assert.equal(u.searchParams.get('prefix'),'novels/');return new Response('fixture');}
  if(!aws&&init.method==='PROPFIND'){assert.equal(u.href,endpoint);assert.equal(h.get('depth'),'1');return new Response('fixture',{status:207});}
  assert.equal(h.get('if-match'),'"v1"');return new Response('test',{headers:{etag:'"v1"'}});
 };
 const make=()=>cloud?createCloudLibrary({provider:kind,credentials:auths[kind]},fetcher):createRemoteLibrary({provider:aws?'s3':'dav',endpoint:endpoint.slice(0,-1),prefix:aws?'novels':'',credentials:auths[kind],origin,parseXml:()=>({documentElement:aws?s3Tree:davTree})},fetcher);
 let session=make(),view=await session.list();assert.equal(view.entries.length,1,kind);assert.equal(view.entries[0].name,'story.txt');assert.equal(await (await session.readStable(view.entries[0])).file.text(),'test');
 mode='401';await assert.rejects(session.list(),/HTTP 401/);mode='ok';if(cloud){assert(session.authorizationExpired());await assert.rejects(session.list(),/HTTP 401/);session.close();session=make();}view=await session.list();
 mode='hang';let ready=new Promise(r=>started=r),request=session.readStable(view.entries[0]);await ready;session.close();await assert.rejects(request);assert(pendingSignal.aborted,kind+' read close');
 session=make();ready=new Promise(r=>started=r);request=session.list();await ready;session.close();await assert.rejects(request);assert(pendingSignal.aborted,kind+' list close');
 session=make();ready=new Promise(r=>started=r);const user=new AbortController();request=session.list({signal:user.signal});await ready;user.abort();await assert.rejects(request);assert(pendingSignal.aborted,kind+' caller abort');session.close();
 const timer=globalThis.setTimeout;try{globalThis.setTimeout=(fn,ms,...a)=>timer(fn,ms===30000?5:ms,...a);session=make();await assert.rejects(session.list(),e=>e.name==='TimeoutError');assert(pendingSignal.aborted,kind+' timeout');}finally{globalThis.setTimeout=timer;session.close();}
 console.log(JSON.stringify({provider:kind,listing:true,fullRead:true,http401:true,disconnectList:true,disconnectRead:true,userCancel:true,timeout:true,liveProvider:false}));
}
const ui=fs.readFileSync(path.join(root,'remote-library-ui.mjs'),'utf8');assert(!ui.includes("field('url','HTTPS 폴더 또는 버킷"));assert(ui.includes('control.dataset.remoteProviderField=kind+\':\'+name'));assert(ui.includes("advanced.append(forms.google.secret.closest"));
console.log('STANDALONE_STAGE84_ALL_PROVIDER_CONNECTIONS_PASS');
