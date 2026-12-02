'use strict';
const crypto=require('crypto');
const PREFIX='@metadata-source:v1001:';
function sourceIdentity(stat,root,kind='file') {
  // Use exact bigint filesystem identifiers. Unsupported/missing creation times
  // cannot prove identity and deliberately fall back to explicit recovery.
  if(typeof stat?.ino!=='bigint'||stat.ino<=0n||typeof stat.dev!=='bigint'||typeof stat.birthtimeNs!=='bigint'||stat.birthtimeNs<=0n)return '';
  return crypto.createHash('sha256').update(`${root}\0${kind}\0${stat.dev}\0${stat.ino}\0${stat.birthtimeNs}`).digest('hex');
}
// Match Node's floating-point Stats timestamp calculation, including rounding
// just below a millisecond boundary. Integer bigint milliseconds truncate it.
function statMtimeMs(stat){return typeof stat?.mtimeNs==='bigint'?Number(stat.mtimeNs/1000000000n)*1000+Number(stat.mtimeNs%1000000000n)/1e6:Number(stat?.mtimeMs)||0;}
function sourceAlias(novel){return /^[a-f0-9]{64}$/.test(String(novel?.sourceIdentity||''))?PREFIX+novel.sourceIdentity:'';}
function isSourceAlias(value){return typeof value==='string'&&value.startsWith(PREFIX)&&/^[a-f0-9]{64}$/.test(value.slice(PREFIX.length));}
function sourceCompatible(record,novel){const key=sourceAlias(novel),keys=(record?.aliases||[]).filter(isSourceAlias);return !key||!keys.length||keys.includes(key);}
module.exports={sourceIdentity,sourceAlias,isSourceAlias,sourceCompatible,statMtimeMs};
