// Browser-only AWS SigV4: explicit object GET/PUT and bounded ListObjectsV2.
const enc=new TextEncoder(),hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
const bytes=v=>typeof v==='string'?enc.encode(v):v;
async function hash(v){return hex(await crypto.subtle.digest('SHA-256',bytes(v)));}
async function hmac(key,value){return new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',bytes(key),{name:'HMAC',hash:'SHA-256'},false,['sign']),bytes(value)));}
const encodeSegment=s=>encodeURIComponent(s).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
export function validateS3Credentials({region,accessKey,secretKey,sessionToken=''}={}){
 if(typeof region!=='string'||!/^[a-z0-9][a-z0-9-]{0,62}$/.test(region)||typeof accessKey!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(accessKey)||typeof secretKey!=='string'||!/^[\x21-\x7e]{1,512}$/.test(secretKey)||typeof sessionToken!=='string'||sessionToken.length>8192||sessionToken&&!/^[\x21-\x7e]+$/.test(sessionToken))throw Error('Invalid S3 credentials or region');
 return {region,accessKey,secretKey,sessionToken};
}
export function s3ObjectUrl(url,origin){
 const target=new URL(url);
 if(target.protocol!=='https:'||target.origin===origin||target.username||target.password||target.search||target.hash||target.pathname==='/'||target.pathname.endsWith('/')||target.href!==url)throw Error('Use a canonical external HTTPS S3 object URL without query or credentials');
 const segments=target.pathname.slice(1).split('/');
 // Deliberately reject ambiguous paths rather than sign a different object.
 if(segments.some(s=>{const d=decodeURIComponent(s);return !s||d==='.'||d==='..'||/[\\/\x00-\x1f\x7f]/.test(d)||encodeSegment(d)!==s;}))throw Error('Use a canonical percent-encoded S3 object path');
 return target;
}
export function s3BucketUrl(url,origin){
 const target=new URL(url);
 if(target.protocol!=='https:'||target.origin===origin||target.username||target.password||target.search||target.hash||!target.pathname.endsWith('/')||target.href!==url)throw Error('Use a canonical HTTPS bucket root URL ending in /');
 if(target.pathname!=='/')s3ObjectUrl(url+'fixture',origin);
 return target;
}
export function s3KeyPath(key){
 if(typeof key!=='string'||!key||enc.encode(key).length>1024)throw Error('Invalid S3 key');
 const segments=key.split('/');if(segments.some(s=>!s||s==='.'||s==='..'||/[\\/\x00-\x1f\x7f]/.test(s)))throw Error('Unsupported S3 key path');
 return segments.map(encodeSegment).join('/');
}
export function s3ListUrl(bucket,prefix='',cursor='',origin){
 const target=s3BucketUrl(bucket,origin);
 if(prefix){if(!prefix.endsWith('/'))throw Error('S3 prefix must end in /');s3KeyPath(prefix.slice(0,-1));}
 if(typeof cursor!=='string'||cursor.length>4096||/[\x00-\x1f\x7f]/.test(cursor))throw Error('Invalid S3 continuation token');
 const values={'delimiter':'/','encoding-type':'url','list-type':'2','max-keys':'200','prefix':prefix};if(cursor)values['continuation-token']=cursor;
 target.search=Object.entries(values).map(([k,v])=>[encodeSegment(k),encodeSegment(v)]).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>k+'='+v).join('&');return target;
}
export async function signS3List({bucket,prefix='',cursor='',credentials,origin,now=new Date(),signal}){
 const target=s3ListUrl(bucket,prefix,cursor,origin);return {url:target.href,headers:await signTarget({target,method:'GET',credentials,now,signal,headers:new Headers()})};
}
export async function signS3({url,method,headers=new Headers(),body,credentials,origin,now=new Date(),signal}){
 return signTarget({target:s3ObjectUrl(url,origin),method,headers,body,credentials,now,signal});
}
async function signTarget({target,method,headers,body,credentials,now,signal}){
 const {region,accessKey,secretKey,sessionToken}=validateS3Credentials(credentials);
 if(!['GET','PUT'].includes(method)||method==='GET'&&body||method==='PUT'&&!(body instanceof Blob))throw Error('Invalid S3 request');
 const out=new Headers(headers);for(const k of out.keys())if(!['content-type','if-match','if-none-match','range'].includes(k))throw Error('Unsupported S3 request header');
 signal?.throwIfAborted();const payload=await hash(body?await body.arrayBuffer():new Uint8Array());signal?.throwIfAborted();
 const date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),scope=`${day}/${region}/s3/aws4_request`;
 out.set('x-amz-date',date);out.set('x-amz-content-sha256',payload);if(sessionToken)out.set('x-amz-security-token',sessionToken);
 const fields=[['host',target.host],...out.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0),names=fields.map(([k])=>k).join(';');
 const canonical=[method,target.pathname,target.search.slice(1),fields.map(([k,v])=>`${k}:${v.trim().replace(/\s+/g,' ')}\n`).join(''),names,payload].join('\n');
 const stringToSign=['AWS4-HMAC-SHA256',date,scope,await hash(canonical)].join('\n');
 const key=await hmac(await hmac(await hmac(await hmac('AWS4'+secretKey,day),region),'s3'),'aws4_request');
 out.set('Authorization',`AWS4-HMAC-SHA256 Credential=${accessKey}/${scope},SignedHeaders=${names},Signature=${hex(await hmac(key,stringToSign))}`);signal?.throwIfAborted();return out;
}
