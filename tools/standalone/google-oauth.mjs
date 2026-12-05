// Google Identity Services token model: no client secret, token exchange,
// refresh token, storage persistence, or token in a URL. Only the opt-in
// authorization window loads the Google-hosted script.
export const GOOGLE_READ_SCOPE='https://www.googleapis.com/auth/drive.file';
import {validCloudId} from './cloud-request-policy.mjs';
export const GOOGLE_PICKER_SDK='https://apis.google.com/js/api.js';
export const GOOGLE_PICKER_LIMIT=16;
export function validatePickedIds(ids){if(!Array.isArray(ids)||!ids.length||ids.length>GOOGLE_PICKER_LIMIT||!ids.every(validCloudId)||new Set(ids).size!==ids.length||ids.includes('root'))throw Error('Select 1–16 distinct Google Drive files');return [...ids];}
export function selectGoogleFiles(api,grant,{apiKey,projectNumber},origin,{signal}={}){
 if(!/^[A-Za-z0-9_-]{20,128}$/.test(apiKey)||!/^\d{1,24}$/.test(projectNumber)||!api?.PickerBuilder)throw Error('Invalid Google Picker configuration');
 signal?.throwIfAborted();const token=validateGoogleToken(grant).access_token;
 return new Promise((resolve,reject)=>{let picker,done=false;const finish=(err,value)=>{if(done)return;done=true;signal?.removeEventListener('abort',abort);try{picker?.setVisible(false);picker?.dispose?.();}catch{}err?reject(err):resolve(value);};const abort=()=>finish(signal.reason||new DOMException('Aborted','AbortError'));signal?.addEventListener('abort',abort,{once:true});
 try{const view=new api.DocsView(api.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(false);picker=new api.PickerBuilder().addView(view).enableFeature(api.Feature.MULTISELECT_ENABLED).setMaxItems(GOOGLE_PICKER_LIMIT).setOAuthToken(token).setDeveloperKey(apiKey).setAppId(projectNumber).setOrigin(origin).setCallback(data=>{if(data?.action===api.Action.CANCEL)return finish(Error('Google file selection cancelled'));if(data?.action===api.Action.PICKED){try{finish(null,validatePickedIds(data.docs.map(doc=>doc.id)));}catch(e){finish(e);}}else if(data?.action==='error')finish(Error('Google Picker failed'));}).build();picker.setVisible(true);}catch(e){finish(Error('Google Picker could not start'));}
 });
}
export const GOOGLE_GIS='https://accounts.google.com/gsi/client';
const TYPE='munloom-google-oauth-v1';
const validClient=v=>typeof v==='string'&&v.length<=200&&/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(v);
const validState=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
export const googleAuthPage=()=>new URL('./google-oauth.html',import.meta.url).href;
export function createGoogleRequest(clientId,{state=random(),page=googleAuthPage(),reopen=false}={}){
 const url=new URL(page);
 if(!validClient(clientId)||!validState(state)||!(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/google-oauth.html'))throw Error('Invalid Google Web OAuth client ID or authorization page');
 url.hash=new URLSearchParams({client_id:clientId,state,...(reopen===true?{mode:'reopen'}:{})}).toString();return {url:url.href,state,origin:url.origin};
}
export function parseGoogleRequest(hash){
 const q=new URLSearchParams(String(hash).replace(/^#/,''));const reopen=q.get('mode')==='reopen'&&q.getAll('mode').length===1;if([...q.keys()].length!==(reopen?3:2)||q.getAll('client_id').length!==1||q.getAll('state').length!==1||!validClient(q.get('client_id'))||!validState(q.get('state')))return null;
 return {clientId:q.get('client_id'),state:q.get('state'),...(reopen?{reopen:true}:{})};
}
export function validateGoogleToken(value){
 const token=value?.access_token,expires=String(value?.expires_in??''),scopes=String(value?.scope??'').trim().split(/\s+/);
 if(value?.error||typeof token!=='string'||!token||token.length>8192||!/^[A-Za-z0-9._~+/-]+=*$/.test(token)||String(value?.token_type).toLowerCase()!=='bearer'||!/^\d{1,6}$/.test(expires)||Number(expires)<=0||Number(expires)>86400||scopes.length!==1||scopes[0]!==GOOGLE_READ_SCOPE)throw Error('Google did not grant exactly the requested file access');
 return {access_token:token,token_type:'Bearer',scope:GOOGLE_READ_SCOPE,expires_in:Number(expires)};
}
export function requestGoogleToken(api,clientId,{signal}={}){
 if(!validClient(clientId)||typeof api?.initTokenClient!=='function')return Promise.reject(Error('Google authorization unavailable'));
 signal?.throwIfAborted();return new Promise((resolve,reject)=>{
  let finished=false;const end=(error,value)=>{if(finished)return;finished=true;signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};
  const abort=()=>end(signal.reason||new DOMException('Aborted','AbortError'));signal?.addEventListener('abort',abort,{once:true});
  try{const client=api.initTokenClient({client_id:clientId,scope:GOOGLE_READ_SCOPE,include_granted_scopes:false,prompt:'select_account',callback:value=>{try{end(null,validateGoogleToken(value));}catch(e){end(e);}},error_callback:()=>end(Error('Google sign-in popup closed or blocked'))});client.requestAccessToken();}catch{end(Error('Google authorization could not start'));}
 });
}
export function googleResult(state,value,ids){if(!validState(state))throw Error('Invalid Google authorization state');return {type:TYPE,state,grant:validateGoogleToken(value),...(ids===undefined?{}:{pickedIds:validatePickedIds(ids)})};}
const failureMessages=Object.freeze({config:'Google Picker configuration invalid; check deployed API key and project number',sdk:'Google Picker SDK could not load; check browser network and content restrictions',oauth:'Google account authorization failed or was cancelled',picker:'Google Picker failed or was cancelled; check API key, allowed websites and project number'});
const knownFailure=reason=>typeof reason==='string'&&Object.hasOwn(failureMessages,reason);
export function googleFailure(state,reason){return {type:TYPE,state,error:true,...(knownFailure(reason)?{reason}:{})};}
export function matchGoogleResult(event,{origin,popup,state}){
 if(event.origin!==origin||event.source!==popup||event.data?.type!==TYPE||event.data.state!==state)return null;
 if(event.data.error===true)return {error:true,...(knownFailure(event.data.reason)?{reason:event.data.reason}:{})};try{return {grant:validateGoogleToken(event.data.grant),...(event.data.pickedIds===undefined?{}:{pickedIds:validatePickedIds(event.data.pickedIds)})};}catch{return {error:true};}
}
export function googleBearer(grant,now=Date.now()){
 if(!grant||!Number.isFinite(grant.expiresAt)||grant.expiresAt<=now)throw Error('Google authorization expired; connect Google account again');
 return validateGoogleToken(grant).access_token;
}
// Open from a trusted click before any await. Return only one validated,
// memory-only grant, never expose raw provider errors or credentials in logs.
export async function authorizeGoogle(clientId,{signal,host=window,openPopup=()=>host.open('about:blank','_blank','popup,width=850,height=720'),timeout=110000,page=googleAuthPage(),reopen=false}={}){
 const request=createGoogleRequest(clientId,{page,reopen});if(request.origin!==host.location.origin)throw Error('Invalid Google authorization origin');signal?.throwIfAborted();
 const popup=openPopup();if(!popup)throw Error('Google authorization window blocked');let timer,poll,receive,abort;
 try{return await new Promise((resolve,reject)=>{
  receive=event=>{const result=matchGoogleResult(event,{origin:request.origin,popup,state:request.state});if(!result)return;if(reopen&&result.pickedIds){reject(Error('Unexpected Google file selection during reauthorization'));return;}if(result.error){reject(Error(knownFailure(result.reason)?failureMessages[result.reason]:'Google authorization cancelled, denied or invalid'));return;}resolve({...result.grant,...(result.pickedIds?{pickedIds:result.pickedIds}:{}),expiresAt:Date.now()+result.grant.expires_in*1000});};
  abort=()=>reject(signal.reason||new DOMException('Aborted','AbortError'));
  host.addEventListener('message',receive);signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>reject(Error('Google authorization timed out')),timeout);poll=setInterval(()=>{if(popup.closed)reject(Error('Google authorization window closed'));},500);
  try{popup.location.replace(request.url);}catch{reject(Error('Google authorization window unavailable'));}
 });}finally{clearTimeout(timer);clearInterval(poll);if(receive)host.removeEventListener('message',receive);if(abort)signal?.removeEventListener('abort',abort);try{popup.close();}catch{}}
}
