'use strict';
// Real Express HTTP integration with disposable in-memory auth dependencies.
const a=require('node:assert/strict');
Object.assign(process.env,{NODE_ENV:'production',LOGINID:'fixture-owner',LOGINPW:'fixture-test-password-123',DEPLOYMENT_MODE:'trusted-proxy',TRUST_PROXY:'',TRUSTED_PROXY_CIDRS:'192.0.2.1/32',CLIENT_IP_HEADER:'X-Real-IP',APP_ORIGIN:'https://reader.example.test',URL:'https://reader.example.test',REQUIRE_STRICT_ORIGIN:'1'});
const express=require('express');const {resolveTrustProxyValue}=require('../../server/config/env');
const {createAuthRouter}=require('../../server/routes/auth-routes');const {createSameOriginMiddleware}=require('../../server/middleware/auth');const {getAllowedOrigins}=require('../../server/config/origins');
const {createLoginLimiter,getClientIp}=require('../../server/services/rate-limit');const {requestProxyContext}=require('../../server/services/request-proxy-policy');
(async()=>{
 let sessions=0; const app=express();app.use(express.json());app.get('/probe',(req,res)=>res.json({secure:requestProxyContext(req).secure,ip:getClientIp(req),expressIp:req.ip}));
 app.use('/api',createAuthRouter({sessionStore:{createSession(){sessions++;return 'fixture-session';},issueCsrfToken(){return 'fixture-csrf';}},loginLimiter:createLoginLimiter(),loginIpLimiter:createLoginLimiter(),requireSameOrigin:createSameOriginMiddleware({getAllowedOrigins,requireStrictOrigin:true}),requireCsrf:(r,s,n)=>n(),setNoStore:()=>{},accountService:{}}));
 const server=app.listen(0,'127.0.0.1');await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});const base='http://127.0.0.1:'+server.address().port;
 let cases=0;
 async function scenario(mode,cidrs,trust,headers,secure,ip){Object.assign(process.env,{DEPLOYMENT_MODE:mode,TRUSTED_PROXY_CIDRS:cidrs,TRUST_PROXY:trust});app.set('trust proxy',resolveTrustProxyValue(mode));
 const probe=await (await fetch(base+'/probe',{headers})).json();a.equal(probe.secure,secure);a.equal(probe.ip,ip);
 const before=sessions;const result=await fetch(base+'/api/login',{method:'POST',headers:{...headers,'Content-Type':'application/json',Origin:'https://reader.example.test'},body:JSON.stringify({id:process.env.LOGINID,pw:process.env.LOGINPW})});const body=await result.json();a.equal(result.status,secure?200:503);a.equal(sessions,before+(secure?1:0));if(secure){a.match(result.headers.get('set-cookie'),/__Host-session_token=.*; Secure/);a.equal(body.success,true);}else{a.equal(body.error,'production_https_required');a.equal(result.headers.get('set-cookie'),null);}cases++;}
 const spoof={'x-forwarded-proto':'https','x-real-ip':'203.0.113.1','cf-visitor':'{"scheme":"https"}','cf-connecting-ip':'203.0.113.2','x-forwarded-for':'203.0.113.3'};
 try{await scenario('trusted-proxy','192.0.2.1/32','',spoof,false,'127.0.0.1');await scenario('cloudflare-tunnel','192.0.2.1/32','',spoof,false,'127.0.0.1');await scenario('direct','127.0.0.1/32','',spoof,false,'127.0.0.1');await scenario('trusted-proxy','127.0.0.1/32','0',spoof,false,'127.0.0.1');await scenario('trusted-proxy','127.0.0.1/32','',spoof,true,'203.0.113.1');await scenario('trusted-proxy','127.0.0.1/32','',{...spoof,'x-forwarded-proto':'https, http'},false,'203.0.113.1');await scenario('cloudflare-tunnel','127.0.0.1/32','',{...spoof,'x-forwarded-proto':'http'},true,'203.0.113.2');await scenario('trusted-proxy','127.0.0.1/32','',{...spoof,'x-real-ip':'bad,203.0.113.1'},true,'203.0.113.3');}
 finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 console.log(JSON.stringify({pass:'v1222-proxy-http',cases,realExpress:true,realSocket:true,inMemoryAuthDependencies:true}));
})().catch(e=>{console.error(e);process.exitCode=1;});
