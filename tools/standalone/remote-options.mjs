import {tr,labelAttr,managementField} from './source-ui.mjs';
import {validateS3Credentials} from './s3-storage.mjs';
// Credentials exist only in form/session memory; do not persist them.
export function remoteOptions(form){
 function field(type,ko,en){const el=document.createElement('input');el.type=type;labelAttr(el,'placeholder',ko,en);labelAttr(el,'aria-label',ko,en);el.autocomplete=type==='password'?'new-password':'off';return managementField(form,el,ko,en);}
 const mode=document.createElement('select');labelAttr(mode,'aria-label','저장소 인증 방식','Storage authentication');for(const [value,label] of [['basic','HTTPS / WebDAV (Basic)'],['bearer','HTTPS (Bearer)'],['s3','S3 / R2 / MinIO (SigV4)']]){const option=document.createElement('option');option.value=value;option.textContent=label;mode.append(option);}managementField(form,mode,'저장소 인증 방식','Storage authentication');
 const user=field('text','사용자 이름 또는 S3 액세스 키','Username or S3 access key'),secret=field('password','비밀번호 / 토큰 / S3 비밀 키','Password / token / S3 secret key'),region=field('text','S3 리전 (R2: auto)','S3 region (R2: auto)'),token=field('password','S3 세션 토큰 (선택)','S3 session token (optional)'),phrase=field('password','백업 암호화 암호 (선택, 12자 이상)','Backup encryption passphrase (optional, 12+ characters)');region.value='us-east-1';
 const fields=[mode,user,secret,region,token,phrase];const update=()=>{user.hidden=mode.value==='bearer';region.hidden=token.hidden=mode.value!=='s3';};mode.onchange=()=>{clear();update();};update();
 function clear(){secret.value=token.value=phrase.value='';}
 function read(){let credentials;if(mode.value==='s3')credentials={s3:validateS3Credentials({region:region.value.trim(),accessKey:user.value.trim(),secretKey:secret.value,sessionToken:token.value})};else if(mode.value==='bearer'){if(!secret.value.trim())throw Error('Bearer token required');credentials={bearer:secret.value};}else credentials={username:user.value,password:secret.value};const passphrase=phrase.value;if(passphrase&&(passphrase.length<12||passphrase.length>1024))throw Error('Use an encryption passphrase of 12–1024 characters');return {credentials,passphrase};}
 return {read,clear,disable(value){for(const f of fields)f.disabled=value;}};
}
