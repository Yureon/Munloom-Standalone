import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {effectiveSiteLanguagePreference,fetchServerDefaultLanguage,readCachedServerDefaultLanguage,normalizeServerDefaultLanguage} from '../../public/scripts/rebuild/features/settings/site-language-runtime.mjs';
const require=createRequire(import.meta.url),{isPublicAuthPath}=require('../../server/middleware/auth');
const values=new Map();globalThis.localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
for(const language of ['ko','en','site:ja','site:owner-pack','auto']){
 const app={state:{prefs:{siteLanguage:'auto'},serverDefaultLanguage:language}};
 assert.equal(effectiveSiteLanguagePreference(app),language);assert.equal(app.state.prefs.siteLanguage,'auto');
 app.state.prefs.siteLanguage='en';assert.equal(effectiveSiteLanguagePreference(app),'en');
 app.state.prefs.siteLanguage='custom:own';assert.equal(effectiveSiteLanguagePreference(app),'custom:own');
}
assert.equal(normalizeServerDefaultLanguage('custom:private'),'auto');
let calls=0;globalThis.fetch=async(url,options)=>{calls++;assert.equal(url,'/api/public/site-language-default?dictionary=1');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');return {ok:true,json:async()=>({ok:true,language:'site:ja',pack:{id:'ja',map:{'입장하기':'ログイン'}}})};};
assert.equal((await fetchServerDefaultLanguage({dictionary:true})).pack.id,'ja');assert.equal(calls,1);assert.equal(readCachedServerDefaultLanguage(),'site:ja');
globalThis.fetch=async()=>{throw Error('offline');};assert.equal(await fetchServerDefaultLanguage(),null);assert.equal(readCachedServerDefaultLanguage(),'site:ja');
for(const method of ['GET','HEAD'])assert(isPublicAuthPath('/api/public/site-language-default',{method}));
for(const method of ['PUT','POST','DELETE'])assert(!isPublicAuthPath('/api/public/site-language-default',{method}));
assert(!isPublicAuthPath('/api/admin/site-language-default',{method:'PUT'}));assert(!isPublicAuthPath('/api/site-languages',{method:'GET'}));assert(!isPublicAuthPath('/scripts/admin/site-language-runtime.mjs',{method:'GET'}));assert(!isPublicAuthPath('/scripts/offline-language/private.mjs',{method:'GET'}));
for(const n of ['standalone-language.mjs','rebuild/features/settings/site-language-runtime.mjs','rebuild/features/settings/site-language-en-full.mjs','offline-language/ja.mjs'])assert(isPublicAuthPath('/scripts/'+n,{method:'GET'}));
console.log(JSON.stringify({pass:'v1222-server-default-language',inheritanceCases:5,personalOverride:true,cacheFallback:true,anonymousReadOnly:true}));
