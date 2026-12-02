'use strict';
const ADULT_TAG = '19세';
const key = value => String(value ?? '').normalize('NFKC').replace(/^#+/u,'').replace(/\s+/gu,'').toLowerCase();
const isAdultTag = value => /^(?:19세|19금|성인|청소년이용불가|18세이상|18\+|19\+)$/u.test(key(value));
const hasAdultTag = values => Array.isArray(values) && values.some(isAdultTag);
function withAdultTag(values, adult = false) {
  const tags=Array.isArray(values)?values:[];
  return adult || hasAdultTag(tags) ? [ADULT_TAG,...tags.filter(value=>!isAdultTag(value))] : tags;
}
const novelIsAdult = novel => hasAdultTag(novel?.tags) || hasAdultTag(novel?.genres);
module.exports={ADULT_TAG,isAdultTag,hasAdultTag,withAdultTag,novelIsAdult};
