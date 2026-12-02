export const ADULT_CONTENT_TAG='19세';
const adultTag=value=>/^(?:19세|19금|성인|청소년이용불가|18세이상|18\+|19\+)$/u.test(String(value??'').normalize('NFKC').replace(/^#+/u,'').replace(/\s+/gu,'').toLowerCase());
export const novelIsAdult=novel=>novel?.isAdult===true || [novel?.tags,novel?.genres].some(values=>Array.isArray(values)&&values.some(adultTag));
