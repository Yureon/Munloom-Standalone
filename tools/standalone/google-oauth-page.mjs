import {googlePickerConfig} from './oauth-config.mjs';
import {GOOGLE_PICKER_SDK,selectGoogleFiles,GOOGLE_GIS,parseGoogleRequest,requestGoogleToken,googleResult,googleFailure} from './google-oauth.mjs';
const status=document.getElementById('oauth-status'),button=document.getElementById('oauth-connect'),cancel=document.getElementById('oauth-cancel');
const request=parseGoogleRequest(location.hash),parent=window.opener;
// Only client ID and random state arrive in the fragment; clear it before
// loading any third-party code. Never write token data into document or URL.
history.replaceState(null,'',location.pathname);
let done=false,controller=new AbortController();
function send(value){if(done)return;done=true;controller.abort();button.disabled=cancel.disabled=true;try{parent?.postMessage(value,location.origin);}catch{} }
function fail(reason){status.textContent='Google authorization failed or was cancelled. Return to Munloom.';send(googleFailure(request?.state,reason));}
if(!request||!parent){status.textContent='No active Munloom authorization request. Close this window.';cancel.onclick=()=>window.close();}
else{
 cancel.onclick=()=>{fail();window.close();};
 const ready=()=>{if(done)return;if(typeof window.google?.accounts?.oauth2?.initTokenClient!=='function'){fail();return;}if(request.reopen){status.textContent='Sign in to reopen the previously selected file.';button.disabled=false;return;}status.textContent='Loading Google file selector…';const loaded=()=>{if(done)return;if(!window.gapi?.load){fail();return;}window.gapi.load('picker',{callback:()=>{if(done)return;status.textContent='Ready. Sign in and select up to 16 files.';button.disabled=false;},onerror:()=>fail('sdk'),timeout:20000,ontimeout:()=>fail('sdk')});};if(window.gapi?.load)loaded();else{const script=document.createElement('script');script.src=GOOGLE_PICKER_SDK;script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';script.onload=loaded;script.onerror=()=>fail('sdk');document.head.append(script);}};
 button.onclick=async()=>{if(done)return;button.disabled=true;status.textContent='Waiting for Google authorization…';let phase='config';try{const config=request.reopen?null:googlePickerConfig();phase='oauth';const token=await requestGoogleToken(window.google?.accounts?.oauth2,request.clientId,{signal:controller.signal});if(request.reopen){status.textContent='Authorized. Return to Munloom.';send(googleResult(request.state,token));return;}const start=Date.now();phase='picker';status.textContent='Select the files to add to Munloom.';const ids=await selectGoogleFiles(window.google?.picker,token,config,location.origin,{signal:controller.signal});const expires_in=token.expires_in-Math.ceil((Date.now()-start)/1000);status.textContent='Authorized. Return to Munloom.';send(googleResult(request.state,{...token,expires_in},ids));}catch{if(!done)fail(phase);}};
 // The app never loads this script in its shelf or reader. The separate page
 // still shares the deployment origin, so the Google script must be trusted.
 if(window.google?.accounts?.oauth2)ready();else{const script=document.createElement('script');script.src=GOOGLE_GIS;script.async=true;script.referrerPolicy='strict-origin-when-cross-origin';script.onload=ready;script.onerror=()=>fail('sdk');document.head.append(script);}
}
