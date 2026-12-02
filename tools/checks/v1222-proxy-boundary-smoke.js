'use strict';
const a=require('node:assert/strict'), http=require('node:http');
const {requestProxyContext:ctx,resolveProxyTrust,clientIp}=require('../../server/services/request-proxy-policy');
const {getClientIp,createLoginLimiter}=require('../../server/services/rate-limit');
const {createTrustedProxyPredicate}=require('../../server/services/trusted-proxy-policy');
let count=0;
const eq=(actual,expected)=>{a.equal(actual,expected);count++;};
const cf={'x-forwarded-proto':'http','cf-visitor':'{"scheme":"https"}','cf-connecting-ip':'203.0.113.40','x-real-ip':'203.0.113.50'};
const req=(remoteAddress,headers=cf,ip='198.51.100.9',encrypted=false)=>({socket:{remoteAddress,encrypted},headers,ip,secure:true,protocol:'https',get(n){return this.headers[n];}});
const options=(mode,more={})=>({deploymentMode:mode,trustProxy:'',trustedProxyCidrs:'10.20.0.5/32,2001:db8::1/128',clientIpHeader:'',...more});
for(const mode of ['direct','trusted-proxy','cloudflare-tunnel','invalid']){
 for(const peer of ['198.51.100.100','unknown','10.20.0.6']){
  const r=req(peer,{...cf,'x-forwarded-proto':'https'});
  eq(ctx(r,options(mode)).secure,false);eq(clientIp(r,options(mode)),peer==='unknown'?'unknown':peer);
 }
 eq(ctx(req('198.51.100.100',{},'',true),options(mode)).secure,true);
}
for(const mode of ['trusted-proxy','cloudflare-tunnel']){
 for(const disabled of ['0','false','off','no',false]){
  const r=req('10.20.0.5',{...cf,'x-forwarded-proto':'https'});
  eq(ctx(r,options(mode,{trustProxy:disabled})).secure,false);eq(clientIp(r,options(mode,{trustProxy:disabled,clientIpHeader:'x-real-ip'})),'10.20.0.5');
  eq(resolveProxyTrust(mode,disabled,'10.20.0.5/32'),false);
 }
 for(const cidrs of ['0.0.0.0/0','::/0','10.20.0.5/32,bad','10.20.0.5/32/extra','10.20.0.5/','garbage',',;']){
  const r=req('10.20.0.5',{...cf,'x-forwarded-proto':'https'});
  eq(ctx(r,options(mode,{trustedProxyCidrs:cidrs})).secure,false);eq(clientIp(r,options(mode,{trustedProxyCidrs:cidrs})),'10.20.0.5');
 }
 for(const malformed of ['https,http','https, https','invalid','https:',''])eq(ctx(req('10.20.0.5',{'x-forwarded-proto':malformed}),options(mode)).secure,false);
 eq(ctx(req('10.20.0.5',{'x-forwarded-proto':'https'}),options(mode)).secure,true);
 eq(ctx(req('::ffff:10.20.0.5',{'x-forwarded-proto':'https'}),options(mode)).secure,true);
 eq(ctx(req('2001:db8::1',{'x-forwarded-proto':'https'}),options(mode)).secure,true);
}
eq(ctx(req('10.20.0.5'),options('cloudflare-tunnel')).secure,true);
eq(ctx(req('10.20.0.5'),options('trusted-proxy')).secure,false);
eq(clientIp(req('10.20.0.5'),options('cloudflare-tunnel')),'203.0.113.40');
eq(clientIp(req('10.20.0.5'),options('trusted-proxy',{clientIpHeader:'X-Real-IP'})),'203.0.113.50');
for(const value of ['bad,203.0.113.1','203.0.113.1,203.0.113.2','[203.0.113.1]','203.0.113.1%bad','bad',''])eq(clientIp(req('10.20.0.5',{'x-real-ip':value}),options('trusted-proxy',{clientIpHeader:'x-real-ip'})),'198.51.100.9');
eq(clientIp(req('10.20.0.5',{'x-forwarded-for':'203.0.113.1,198.51.100.9'}),options('trusted-proxy',{clientIpHeader:'X-Forwarded-For'})),'198.51.100.9');
eq(createTrustedProxyPredicate('bad')('127.0.0.1'),false);eq(createTrustedProxyPredicate('')('127.0.0.1'),true);
for(const value of ['{"scheme":"https"},{"scheme":"https"}','{"scheme":["https"]}','{"scheme":"https "}','bad'])eq(ctx(req('10.20.0.5',{'cf-visitor':value}),options('cloudflare-tunnel')).secure,false);
// Independent adversarial HTTP probe against the same policy using actual TCP peer addresses.
(async()=>{
 const limiter=createLoginLimiter({max:2});
 const srv=http.createServer((r,res)=>{const o=options('trusted-proxy',{clientIpHeader:'x-real-ip'});const ip=getClientIp(r,o);res.end(JSON.stringify({ip,secure:ctx(r,o).secure,allowed:limiter.check(ip,'fixture')}));});
 await new Promise((resolve,reject)=>{srv.once('error',reject);srv.listen(0,'127.0.0.1',resolve);});
 try{for(let n=0;n<3;n++){const r=await fetch('http://127.0.0.1:'+srv.address().port,{headers:{'x-forwarded-proto':'https','x-real-ip':'203.0.113.'+(n+1),'cf-visitor':'{"scheme":"https"}'}});const b=await r.json();eq(b.ip,'127.0.0.1');eq(b.secure,false);eq(b.allowed,n<2);}}
 finally{srv.closeAllConnections();await new Promise(resolve=>srv.close(resolve));}
 console.log(JSON.stringify({pass:'v1222-proxy-boundary',assertions:count,realSocketProbe:true,fullApp:false}));
})().catch(e=>{console.error(e);process.exitCode=1;});
