export function getUiLocale(){
  const language=globalThis.document?.documentElement?.dataset?.siteLanguage||globalThis.document?.documentElement?.lang||'';
  if(language==='en'||language.startsWith('en-'))return 'en-US';
  if(!language||language==='ko'||language.startsWith('ko-'))return 'ko-KR';
  const code=String(language).replace(/^site:/,'').toLowerCase();
  if(code==='ja'||code.startsWith('ja-'))return 'ja-JP';
  if(code==='zh-cn'||code==='zh-hans')return 'zh-CN';
  if(code==='zh-tw'||code==='zh-hant')return 'zh-TW';
  const locales={ar:'ar',cs:'cs-CZ',de:'de-DE',el:'el-GR',es:'es-ES',fr:'fr-FR',hi:'hi-IN',id:'id-ID',it:'it-IT',ms:'ms-MY',nl:'nl-NL',pl:'pl-PL','pt-br':'pt-BR',ro:'ro-RO',ru:'ru-RU',sv:'sv-SE',th:'th-TH',tr:'tr-TR',uk:'uk-UA',vi:'vi-VN'};
  if(locales[code])return locales[code];
  return undefined;
}
