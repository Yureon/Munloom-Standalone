'use strict';
const {ensurePlainObject,sanitizeTextValue,clampNumber}=require('./state-normalizer-core');
function normalizeChapterAnchor(value) {
  if(!ensurePlainObject(value) || value.version!==1 || !Number.isSafeInteger(value.number) || value.number<0 || value.number>9999999) return null;
  if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(String(value.contentHash || '')))return null;
  const illustration=value.illustration;
  const imageId=ensurePlainObject(illustration)?sanitizeTextValue(illustration.id,160,''):'';
  return {version:1,number:value.number,title:sanitizeTextValue(value.title,240,''),
    offset:Math.floor(clampNumber(value.offset,0,1000000000,0)),
    contentHash:value.contentHash,preprocessSignature:sanitizeTextValue(value.preprocessSignature,200,''),
    quote:typeof value.quote==='string'?value.quote.slice(0,192).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/gu,''):'',quoteOffset:Math.floor(clampNumber(value.quoteOffset,0,192,0)),
    ...(Number.isFinite(value.viewportY)?{viewportY:clampNumber(value.viewportY,-4096,4096,36)}:{}),
    ...(imageId && Number.isFinite(illustration.ratio)?{illustration:{id:imageId,ratio:clampNumber(illustration.ratio,0,1,0)}}:{})};
}
module.exports={normalizeChapterAnchor};
