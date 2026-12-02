// Google Identity Services token model: no client secret, token exchange,
// refresh token, storage persistence, or token in a URL. Only the opt-in
// authorization window loads the Google-hosted script.
export const GOOGLE_READ_SCOPE='https://www.googleapis.com/auth/drive.readonly';
export const GOOGLE_GIS='https://accounts.google.com/gsi/client';
const TYPE='munloom-google-oauth-v1';
const validClient=v=>typeof v==='string'&&v.length<=200&&/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(v);
const validState=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
export const googleAuthPage=()=>new URL('./google-oauth.html',import.meta.url).href;
export function createGoogleRequest(clientId,{state=random(),page=googleAuthPage()}={}){
 const url=new URL(page);
 if(!validClient(clientId)||!validState(state)||!(url.protocol==='https:'||(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))||url.username||url.password||url.search||url.hash||!url.pathname.endsWith('/google-oauth.html'))throw Error('Invalid Google Web OAuth client ID or authorization page');
 url.hash=new URLSearchParams({client_id:clientId,state}).toString();return {url:url.href,state,origin:url.origin};
}
export function parseGoogleRequest(hash){
 const q=new URLSearchParams(String(hash).replace(/^#/,''));if([...q.keys()].length!==2||q.getAll('client_id').length!==1||q.getAll('state').length!==1||!validClient(q.get('client_id'))||!validState(q.get('state')))return null;
 return {clientId:q.get('client_id'),state:q.get('state')};
}
export function validateGoogleToken(value){
 const token=value?.access_token,expires=String(value?.expires_in??''),scopes=String(value?.scope??'').trim().split(/\s+/);
 if(value?.error||typeof token!=='string'||!token||token.length>8192||!/^[A-Za-z0-9._~+/-]+=*$/.test(token)||String(value?.token_type).toLowerCase()!=='bearer'||!/^\d{1,6}$/.test(expires)||Number(expires)<=0||Number(expires)>86400||scopes.length!==1||scopes[0]!==GOOGLE_READ_SCOPE)throw Error('Google did not grant the requested read-only access');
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
export function googleResult(state,value){if(!validState(state))throw Error('Invalid Google authorization state');return {type:TYPE,state,grant:validateGoogleToken(value)};}
export function googleFailure(state){return {type:TYPE,state,error:true};}
export function matchGoogleResult(event,{origin,popup,state}){
 if(event.origin!==origin||event.source!==popup||event.data?.type!==TYPE||event.data.state!==state)return null;
 if(event.data.error===true)return {error:true};try{return {grant:validateGoogleToken(event.data.grant)};}catch{return {error:true};}
}
export function googleBearer(grant,now=Date.now()){
 if(!grant||!Number.isFinite(grant.expiresAt)||grant.expiresAt<=now)throw Error('Google authorization expired; connect Google account again');
 return validateGoogleToken(grant).access_token;
}
// Open from a trusted click before any await. Return only one validated,
// memory-only grant, never expose raw provider errors or credentials in logs.
export async function authorizeGoogle(clientId,{signal,host=window,openPopup=()=>host.open('about:blank','_blank','popup,width=520,height=680'),timeout=110000,page=googleAuthPage()}={}){
 const request=createGoogleRequest(clientId,{page});if(request.origin!==host.location.origin)throw Error('Invalid Google authorization origin');signal?.throwIfAborted();
 const popup=openPopup();if(!popup)throw Error('Google authorization window blocked');let timer,poll,receive,abort;
 try{return await new Promise((resolve,reject)=>{
  receive=event=>{const result=matchGoogleResult(event,{origin:request.origin,popup,state:request.state});if(!result)return;if(result.error){reject(Error('Google authorization cancelled, denied or invalid'));return;}resolve({...result.grant,expiresAt:Date.now()+result.grant.expires_in*1000});};
  abort=()=>reject(signal.reason||new DOMException('Aborted','AbortError'));
  host.addEventListener('message',receive);signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>reject(Error('Google authorization timed out')),timeout);poll=setInterval(()=>{if(popup.closed)reject(Error('Google authorization window closed'));},500);
  try{popup.location.replace(request.url);}catch{reject(Error('Google authorization window unavailable'));}
 });}finally{clearTimeout(timer);clearInterval(poll);if(receive)host.removeEventListener('message',receive);if(abort)signal?.removeEventListener('abort',abort);try{popup.close();}catch{}}
}
