import {createEl} from '../core/utils.mjs';
import {activateModalFocus} from './ui/modal-focus-manager.mjs';
import {captureSyncContext} from './sync/sync-context.mjs';
import {t} from './settings/site-language-runtime.mjs';

export function formatDownloadBytes(bytes){const n=Math.max(0,Number(bytes)||0),unit=n>=1073741824?'GiB':n>=1048576?'MiB':n>=1024?'KiB':'B',scale={GiB:1073741824,MiB:1048576,KiB:1024,B:1}[unit];return`${new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(n/scale)} ${unit} (${new Intl.NumberFormat().format(n)} ${t('바이트')})`;}
let openModal=null,styleRequest=null;
export function ensureTxtDownloadStyles(){
 if(document.body.dataset.clientProfile==='library')return Promise.resolve();
 if(styleRequest)return styleRequest;
 styleRequest=new Promise((resolve,reject)=>{const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../../../styles/deferred/txt-download.css',import.meta.url).href;const timer=setTimeout(()=>{style.remove();reject(new Error('다운로드 화면을 불러오지 못했습니다.'));},15000);style.onload=()=>{clearTimeout(timer);resolve();};style.onerror=()=>{clearTimeout(timer);style.remove();reject(new Error('다운로드 화면을 불러오지 못했습니다.'));};document.head.append(style);}).catch(error=>{styleRequest=null;throw error;});return styleRequest;
}
export function claimTxtDownloadModal(close){openModal?.();openModal=close;}
export function releaseTxtDownloadModal(close){if(openModal===close)openModal=null;}
export async function openTxtDownload(app,target){
  const pendingContext=captureSyncContext(app);await ensureTxtDownloadStyles();if(!pendingContext.isCurrent()||app.api.sessionChanged)return;
  openModal?.();const context=pendingContext,returnFocus=document.activeElement;
  let closed=false,controller=null,sequence=0,info=null,csrf='',nextOffset=null;
  const overlay=createEl('div',{class:'txt-download-overlay',id:'txt-download-overlay'}),panel=createEl('section',{class:'txt-download-panel',role:'dialog','aria-modal':'true','aria-labelledby':'txt-download-title',tabindex:'-1'});
  const comic=target.novel.isComic===true;
  const comicFormat=target.novel.comicExtension==='zip'?'zip':'cbz';
  const documentFormat=target.novel.sourceExtension;
  const downloadTitle=comic?comicFormat.toUpperCase()+' '+t('다운로드'):documentFormat?t('다운로드'):t('TXT 다운로드');
  const title=createEl('h2',{id:'txt-download-title',text:downloadTitle}),name=createEl('p',{class:'txt-download-name',text:target.title||target.novel.title});
  const message=createEl('p',{id:'txt-download-message',role:'status','aria-live':'polite'}),quota=createEl('dl',{class:'txt-download-details'}),file=createEl('dl',{class:'txt-download-details'});
  const select=createEl('select',{'aria-label':t('다운로드할 화수'),id:'txt-download-episode',hidden:true}),more=createEl('button',{type:'button',text:t('다음 화수 불러오기'),hidden:true});
  const illustratedFormat='epub-illustrated';
  const illustratedOption=createEl('option',{value:illustratedFormat,text:t('EPUB (삽화 포함)'),hidden:true,disabled:true});
  const format=createEl('select',{id:'txt-download-format','aria-label':t('파일 형식')},comic?[createEl('option',{value:comicFormat,text:comicFormat.toUpperCase()})]:[
    createEl('option',{value:'txt',text:'TXT'}),createEl('option',{value:'epub',text:'EPUB'}),illustratedOption,
    ...(documentFormat?[createEl('option',{value:'source',text:t('원본')+' (.'+documentFormat+')'})]:[])
  ]);
  if (/\.epub$/i.test(target.novel.fileName || '')) format.value='epub';
  if(documentFormat)format.value='source';
  const epubNote=createEl('p',{class:'txt-download-note',hidden:true,text:t('EPUB에는 본문·목차·지원되는 표지를 담습니다. 작품 안의 삽화는 포함하지 않습니다.')});
  const note=createEl('p',{class:'txt-download-note',text:t('한국시간 매일 00:00에 일일 사용량이 초기화됩니다. 다운로드가 시작되면 TXT 전체 용량이 차감되며, 중단 후 다시 받으면 다시 차감됩니다.')});
  const action=createEl('button',{type:'button',class:'primary',id:'txt-download-start',text:t('TXT 내려받기'),disabled:true}),refresh=createEl('button',{type:'button',id:'txt-download-refresh',text:t('용량 다시 확인')}),cancel=createEl('button',{type:'button',text:t('닫기'),id:'txt-download-close'});
  const localChoice=createEl('input',{type:'checkbox',id:'txt-download-register-local'}),localLabel=createEl('label',{class:'txt-download-local-single'},[localChoice,document.createTextNode(t('로컬 서재에도 등록할까요? (메타데이터·표지 포함)'))]);
  panel.append(title,name,createEl('label',{class:'txt-download-format'},[t('파일 형식'),format]),message,select,more,file,quota,localLabel,epubNote,note,createEl('div',{class:'txt-download-actions'},[refresh,cancel,action]));overlay.append(panel);document.body.append(overlay);
  const deactivate=activateModalFocus({overlay,dialog:panel,initialFocus:cancel,returnFocus,onRequestClose:close,accessibleName:downloadTitle});
  function close(){if(closed)return;closed=true;sequence++;controller?.abort();const frame=document.getElementById('txt-download-frame');if(frame)frame.onload=null;deactivate();overlay.remove();if(openModal===close)openModal=null;}
  openModal=close;
  overlay.addEventListener('click',event=>{if(event.target===overlay)close();});cancel.addEventListener('click',close);
  const current=()=>!closed&&context.isCurrent()&&!app.api.sessionChanged;
  function details(node,rows){node.replaceChildren(...rows.flatMap(([label,value])=>[createEl('dt',{text:t(label)}),createEl('dd',{text:value})]));}
  function renderQuota(value){details(quota,[['하루 다운로드 한도',!value.enabled?t('다운로드 불가'):value.dailyLimitBytes===null?t('무제한'):formatDownloadBytes(value.dailyLimitBytes)],['오늘 사용량',formatDownloadBytes(value.usedBytes)],['오늘 남은 용량',value.remainingBytes===null?t('무제한'):formatDownloadBytes(value.remainingBytes)]]);}
  function url(episodeId='',offset=null){const qs=new URLSearchParams();if(format.value!=='txt')qs.set('format',format.value);if(episodeId)qs.set('episodeId',episodeId);if(offset!==null)qs.set('offset',String(offset));return`/api/novels/${encodeURIComponent(target.novel.id)}/download-info`+(qs.size?'?'+qs:'');}
  async function load(episodeId='',offset=null){
    controller?.abort();controller=new AbortController();const token=++sequence;info=null;action.disabled=true;refresh.disabled=true;more.disabled=true;file.replaceChildren();message.textContent=t('파일 용량을 확인하는 중입니다.');
    try{const [data,tokenValue]=await Promise.all([app.api.get(url(episodeId,offset),{signal:controller.signal}),app.api.ensureCsrf()]);if(!current()||token!==sequence)return;csrf=tokenValue;renderQuota(data.quota);
      if(data.blocked){illustratedOption.disabled=illustratedOption.hidden=true;message.textContent=t(comic?'다운로드 불가':'이 계정은 TXT 다운로드가 허용되지 않습니다.');return;}
      if(data.selectionRequired){if(offset===null){select.replaceChildren(createEl('option',{value:'',text:t('다운로드할 화수를 선택하세요.')}));}file.replaceChildren();select.value='';
        for(const episode of data.episodes)select.append(createEl('option',{value:episode.id,text:episode.title}));select.hidden=false;nextOffset=data.nextOffset;more.hidden=nextOffset===null;message.textContent=t('다운로드할 화수를 선택하세요.');return;}
      illustratedOption.disabled=illustratedOption.hidden=!data.canExportIllustratedEpub;
      const illustrated=data.format===illustratedFormat;
      const sizeLabel=illustrated?'차감 기준 (본문과 삽화)':comic||data.nativeSource?'파일 크기':data.nativeEpub?'EPUB 파일 크기':data.format==='epub'?'차감 기준 (TXT 원본)':'TXT 파일 크기';
      epubNote.textContent=t(illustrated?'EPUB에 본문·목차·표지와 본문 삽화를 담습니다.':data.nativeEpub?'EPUB 원본 파일을 내려받습니다.':'EPUB에는 본문·목차·지원되는 표지를 담습니다. 작품 안의 삽화는 포함하지 않습니다.');
      note.textContent=t(illustrated?'일일 한도는 본문과 삽화의 합계로 차감되며, 내려받는 EPUB의 크기는 다를 수 있습니다.':data.sourceEpub||comic||data.sourceExtension
        ? '일일 사용량은 화면에 표시된 파일 크기로 계산합니다.'
        : '한국시간 매일 00:00에 일일 사용량이 초기화됩니다. 다운로드가 시작되면 TXT 전체 용량이 차감되며, 중단 후 다시 받으면 다시 차감됩니다.');
      info=data;details(file,[['파일명',data.filename],[sizeLabel,formatDownloadBytes(data.bytes)]]);message.textContent=t(data.formatError||(data.canDownload?'파일 크기와 남은 용량을 확인한 뒤 내려받으세요.':'오늘 남은 다운로드 용량이 부족합니다.'));
      if(data.illustrationsExcluded&&data.format!=='epub'&&!illustrated)file.append(createEl('dt',{text:t('파일 형식')}),createEl('dd',{text:t(data.sourceEpub?'EPUB에서 변환한 TXT 본문':data.sourceExtension?'TXT':'삽화를 제외한 원본 TXT 본문')}));
      action.disabled=!data.canDownload;
    }catch(error){if(current()&&token===sequence&&error.name!=='AbortError')message.textContent=t(error.message||'다운로드를 준비하지 못했습니다.');}
    finally{if(current()&&token===sequence){refresh.disabled=false;more.disabled=false;}}
  }
  select.addEventListener('change',()=>{if(select.value)void load(select.value);else{info=null;action.disabled=true;file.replaceChildren();message.textContent=t('다운로드할 화수를 선택하세요.');}});
  function syncFormat(){
    const epub=format.value==='epub'||format.value===illustratedFormat,native=epub||comic||format.value==='source';
    epubNote.hidden=!epub;localLabel.hidden=native;
    action.textContent=comic||format.value==='source'?t('내려받기'):t(epub?'EPUB 내려받기':'TXT 내려받기');
  }
  syncFormat();
  format.addEventListener('change',()=>{
    syncFormat();
    void load(target.episode?.id||select.value||'');
  });
  more.addEventListener('click',()=>void load('',nextOffset));refresh.addEventListener('click',()=>void load(target.episode?.id||select.value||''));
  action.addEventListener('click',()=>{
    if(!current()||!info?.canDownload||!csrf||action.disabled)return;
    if(!info.format&&localChoice.checked){const selected=info;action.disabled=true;void import('./txt-batch-download.mjs').then(module=>{if(current())return module.openTxtBatchDownload(app,[{novelId:target.novel.id,episodeId:selected.episodeId||''}],{single:true,register:true,autostart:true,expectedBytes:selected.bytes});}).catch(error=>{if(current()){message.textContent=error.message;action.disabled=false;}});return;}
    action.disabled=true;const selected=info;info=null;const attempt=++sequence;
    // Native form/attachment download avoids buffering the entire file in
    // JavaScript memory on mobile. Only the small metadata request uses fetch.
    let frame=document.getElementById('txt-download-frame');
    if(!frame){frame=createEl('iframe',{id:'txt-download-frame',name:'txt-download-frame',title:t('TXT 다운로드'),hidden:true,tabindex:'-1','aria-hidden':'true'});document.body.append(frame);}
    frame.onload=()=>{if(!current()||sequence!==attempt)return;try{if(frame.contentWindow.location.href==='about:blank')return;const text=frame.contentDocument?.body?.textContent;if(!text)return;const result=JSON.parse(text);if(result.ok===false||result.error){message.textContent=t(result.message||result.error);action.disabled=true;}}catch{message.textContent=t('다운로드를 진행하지 못했습니다. 로그인과 권한을 다시 확인하세요.');}};
    const form=createEl('form',{method:'POST',action:`/api/novels/${encodeURIComponent(target.novel.id)}/download`,target:'txt-download-frame'});
    const requestId=globalThis.crypto.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(20)),v=>v.toString(16).padStart(2,'0')).join('');
    for(const [key,value] of Object.entries({csrfToken:csrf,episodeId:selected.episodeId||'',expectedRevision:selected.revision,requestId,expectedDay:selected.quota.day,expectedSequence:selected.quota.sequence}))form.append(createEl('input',{type:'hidden',name:key,value}));
    if(selected.format)form.append(createEl('input',{type:'hidden',name:'format',value:selected.format}));
    document.body.append(form);form.submit();form.remove();message.textContent=t('다운로드 요청을 보냈습니다. 추가로 받으려면 용량을 다시 확인하세요.');
  });
  void load(target.episode?.id||'');return close;
}
