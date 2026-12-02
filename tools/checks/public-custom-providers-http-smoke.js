'use strict';
const assert=require('node:assert/strict'),{once}=require('node:events');
const {fixture}=require('../test-fixtures/metadata-provider-guide-server');
(async()=>{const f=fixture(),server=f.web.listen(0,'127.0.0.1');await once(server,'listening');try{
 const origin='http://127.0.0.1:'+server.address().port;
 const call=(p,method='GET',body,token='owner')=>fetch(origin+'/api'+p,{method,headers:{cookie:'session_token='+token,origin,'X-CSRF-Token':'fixture-csrf','content-type':'application/json','accept-language':'ko'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const definition={id:'public-fixture',name:'Fixture',searchUrlTemplate:'https://books.example.com/search?q={query}',detailUrlTemplate:'https://books.example.com/book/{id}',selectors:{searchResult:'a.result',searchTitle:'.title',searchLink:':scope',detailTitle:'h1'}};
 let r=await call('/metadata/providers');assert.equal(r.status,200);assert.deepEqual((await r.json()).providers,[]);
 r=await call('/metadata/providers/definition/preview','POST',{definition,searchHtml:'<a class="result" href="/book/123"><span class="title">Fixture</span></a>',detailHtml:'<h1>Fixture</h1>'});assert.equal(r.status,200);assert((await r.json()).preview.valid);
 r=await call('/metadata/providers/custom','POST',{...definition,enabled:false});assert.equal(r.status,201);assert.equal((await r.json()).provider.id,'custom-public-fixture');assert.equal(f.service.getRuntimeProvider('custom-public-fixture').providerKind,'custom');
 r=await call('/metadata/providers/custom-public-fixture/definition','PUT',{...definition,name:'Edited'});assert.equal(r.status,200);assert.equal((await r.json()).provider.name,'Edited');
 r=await call('/metadata/providers/custom-public-fixture/definition','DELETE');assert.equal(r.status,200);assert.equal(f.service.getRuntimeProvider('custom-public-fixture'),null);assert.equal(f.externalRequests,0);
 for(const endpoint of ['pairing','import']){r=await call('/novels/fixture/metadata/browser-capture/'+endpoint,'POST',{});assert.equal(r.status,403);assert.equal((await r.json()).error,'metadata_browser_extension_unavailable');}
 console.log('PUBLIC_CUSTOM_PROVIDER_HTTP_PASS');
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await f.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
