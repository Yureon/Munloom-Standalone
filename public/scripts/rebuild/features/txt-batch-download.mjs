import {createEl} from '../core/utils.mjs';
import {activateModalFocus} from './ui/modal-focus-manager.mjs';
import {captureSyncContext} from './sync/sync-context.mjs';
import {formatDownloadBytes,claimTxtDownloadModal,releaseTxtDownloadModal,ensureTxtDownloadStyles} from './txt-download.mjs';
import {t} from './settings/site-language-runtime.mjs';
import {createStoredBatchReader} from './txt-batch-stream.mjs';

// Read only ZIP headers in JS. Entry contents stay browser-managed Blobs;
// no complete archive ArrayBuffer or full decoded novel is allocated here.
function checkAbort(signal){if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');}
export async function readDownloadZip(blob,{signal}={}){
 checkAbort(signal);
 const tailBuffer=await blob.slice(Math.max(0,blob.size-65557)).arrayBuffer();checkAbort(signal);const tail=new DataView(tailBuffer);let at=-1;
 for(let i=tail.byteLength-22;i>=0;i--)if(tail.getUint32(i,true)===0x06054b50&&i+22+tail.getUint16(i+20,true)===tail.byteLength){at=i;break;}
 if(at<0)throw Error('ZIP 파일이 완전하지 않습니다.');
 const count=tail.getUint16(at+10,true),size=tail.getUint32(at+12,true),offset=tail.getUint32(at+16,true);
 if(count>301||size>1024**2||offset+size>blob.size)throw Error('ZIP 파일 구성을 확인하세요.');
 const directoryBuffer=await blob.slice(offset,offset+size).arrayBuffer();checkAbort(signal);const directory=new DataView(directoryBuffer),decoder=new TextDecoder(),entries=new Map();let cursor=0;
 for(let i=0;i<count;i++){checkAbort(signal);
  if(cursor+46>directory.byteLength||directory.getUint32(cursor,true)!==0x02014b50)throw Error('ZIP 목록이 손상되었습니다.');
  const nameBytes=directory.getUint16(cursor+28,true),extra=directory.getUint16(cursor+30,true),comment=directory.getUint16(cursor+32,true),method=directory.getUint16(cursor+10,true),compressed=directory.getUint32(cursor+20,true),bytes=directory.getUint32(cursor+24,true),local=directory.getUint32(cursor+42,true);
  if(cursor+46+nameBytes+extra+comment>directory.byteLength)throw Error('ZIP 목록이 손상되었습니다.');
  const name=decoder.decode(new Uint8Array(directory.buffer,cursor+46,nameBytes));
  if(entries.has(name)||name.startsWith('/')||name.split('/').includes('..')||!['metadata.json'].includes(name)&&!/^\d{3}-[^/\\]+\.txt$|^covers\/[a-f0-9]{64}\.[a-z0-9]+$/i.test(name))throw Error('지원하지 않는 ZIP 항목입니다.');
  if(![0,8].includes(method)||local+30>offset)throw Error('지원하지 않는 ZIP 형식입니다.');
  const header=new DataView(await blob.slice(local,local+30).arrayBuffer());checkAbort(signal);if(header.getUint32(0,true)!==0x04034b50)throw Error('ZIP 본문이 손상되었습니다.');
  const start=local+30+header.getUint16(26,true)+header.getUint16(28,true);if(start+compressed>offset)throw Error('ZIP 본문 범위가 잘못되었습니다.');
  entries.set(name,{bytes,async blob(signal){if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');const part=blob.slice(start,start+compressed);const value=method===0?part:await new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(new TransformStream({transform(chunk,stream){if(signal?.aborted)throw signal.reason||new DOMException('취소됨','AbortError');stream.enqueue(chunk);}}))).blob();checkAbort(signal);if(value.size!==bytes)throw Error('다운로드 본문 길이가 다릅니다.');return value;}});cursor+=46+nameBytes+extra+comment;
 }
 return entries;
}
export async function receiveBatchZip(response,transfer,{signal,onBlock}={}){
 checkAbort(signal);
 const range=response.headers.get('Content-Range');
 const length=Number(response.headers.get('Content-Length'));
 if(!response.body||!Number.isSafeInteger(length)||length<=0)throw Error('다운로드를 준비하지 못했습니다.');
 const {received,parts}=transfer,total=received+length;
 if(transfer.started){
  if(response.status!==206||range!==`bytes ${received}-${total-1}/${total}`||
     (transfer.total!=null&&transfer.total!==total))throw Error('다운로드 정보가 변경되었습니다. 용량을 다시 확인하세요.');
 }else if(response.status!==200||range)throw Error('다운로드 요청을 확인하세요.');
 transfer.started=true;transfer.total=total;
 const reader=response.body.getReader();let pending=[],pendingBytes=0,complete=false;
 const append=()=>{if(pendingBytes){parts.push(new Blob(pending));pending=[];pendingBytes=0;}};
 try{
  for(;;){
   checkAbort(signal);
   const {value,done}=await reader.read();
   if(done)break;
   if(transfer.received+value.byteLength>total)throw Error('다운로드 본문 길이가 다릅니다.');
   const part=onBlock?new Blob([value]):value;
   pending.push(part);pendingBytes+=value.byteLength;transfer.received+=value.byteLength;
   if(pendingBytes>=4*1024**2)append();
   if(onBlock)await onBlock(value,part);
  }
  if(transfer.received!==total)throw Error('다운로드가 취소되었습니다.');
  complete=true;
 }finally{
  append();
  if(!complete)await reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
 return new Blob(parts,{type:'application/zip'});
}
export async function openTxtBatchDownload(app,items,{single=false,register=false,autostart=false,expectedBytes=null}={}){
 const pendingContext=captureSyncContext(app);await ensureTxtDownloadStyles();if(!pendingContext.isCurrent()||app.api.sessionChanged)return;
 const context=pendingContext,returnFocus=document.activeElement,controller=new AbortController();let closed=false,busy=false,info=null,url='',timer=null,frame=null,transfer=null;
 const overlay=createEl('div',{id:'txt-download-overlay',class:'txt-download-overlay'}),panel=createEl('section',{class:'txt-download-panel',role:'dialog','aria-modal':'true','aria-labelledby':'txt-download-title',tabindex:'-1'});
 const title=createEl('h2',{id:'txt-download-title',text:t(single?'TXT 다운로드':'선택한 작품 다운로드')}),message=createEl('p',{id:'txt-download-message',role:'status','aria-live':'polite'}),summary=createEl('dl',{class:'txt-download-details'}),list=createEl('ul',{class:'txt-download-files'});
 const choice=createEl('fieldset',{class:'txt-download-local-choice'});choice.append(createEl('legend',{text:t('로컬 서재에도 등록할까요?')}));
 const no=createEl('input',{type:'radio',name:'txt-download-local',value:'no',checked:!register}),yes=createEl('input',{type:'radio',name:'txt-download-local',value:'yes',checked:register});
 choice.append(createEl('label',{},[no,document.createTextNode(t('다운로드만'))]),createEl('label',{},[yes,document.createTextNode(t('로컬 서재에도 등록'))]),createEl('p',{text:t('등록하면 메타데이터와 표지도 이 기기에 저장합니다. 같은 본문은 중복 등록하지 않습니다.')}));
 const note=createEl('p',{class:'txt-download-note',text:t('여러 TXT는 ZIP 한 개로 받습니다. 일일 사용량은 TXT 원본 합계로 계산하며, 전송 시작 후 취소해도 차감됩니다. 삽화는 포함하지 않습니다.')}),start=createEl('button',{id:'txt-download-start',type:'button',class:'primary',disabled:true,text:t('내려받기')}),retry=createEl('button',{id:'txt-download-refresh',type:'button',text:t('용량 다시 확인')}),cancel=createEl('button',{id:'txt-download-close',type:'button',text:t('닫기')});
 const readFirst=createEl('a',{id:'txt-download-read-first',target:'_blank',rel:'noopener',hidden:true,text:t('읽기')});
 panel.append(title,message,summary,list,choice,note,createEl('div',{class:'txt-download-actions'},[readFirst,retry,cancel,start]));overlay.append(panel);
 function current(){return !closed&&context.isCurrent()&&!app.api.sessionChanged;}
 function close(){if(closed)return;closed=true;controller.abort();transfer=null;if(frame)frame.onload=null;if(url)URL.revokeObjectURL(url);clearTimeout(timer);deactivate();overlay.remove();releaseTxtDownloadModal(close);}
 claimTxtDownloadModal(close);document.body.append(overlay);const deactivate=activateModalFocus({overlay,dialog:panel,initialFocus:cancel,returnFocus,onRequestClose:close,accessibleName:t('TXT 다운로드')});
 cancel.addEventListener('click',close);overlay.addEventListener('click',e=>{if(e.target===overlay)close();});
 function row(label,value){summary.append(createEl('dt',{text:t(label)}),createEl('dd',{text:value}));}
 async function load(){if(busy||!current())return;busy=true;start.disabled=true;start.textContent=t('내려받기');retry.disabled=true;info=null;transfer=null;choice.disabled=false;readFirst.hidden=true;message.textContent=t('파일 용량을 확인하는 중입니다.');
  try{const data=await app.api.post('/api/novels/download-batch-info',{items,resumeVersion:2},{signal:controller.signal});if(!current())return;info=data;summary.replaceChildren();list.replaceChildren();row('TXT 파일 크기',formatDownloadBytes(data.bytes));row('부가 자료 포함 원본 크기',formatDownloadBytes(data.totalBytes));row('오늘 남은 용량',data.quota.remainingBytes===null?t('무제한'):formatDownloadBytes(data.quota.remainingBytes));
   for(const file of data.files)list.append(createEl('li',{text:file.path+' · '+formatDownloadBytes(file.bytes)}));start.disabled=!data.canDownload;message.textContent=t(data.canDownload?'파일 크기와 등록 방법을 확인한 뒤 내려받으세요.':'다운로드 권한 또는 오늘 남은 용량을 확인하세요.');
  }catch(error){if(current()&&error.name!=='AbortError')message.textContent=error.message;}finally{busy=false;if(current())retry.disabled=false;}
  if(autostart&&info?.canDownload&&expectedBytes===info.bytes){autostart=false;void download();}
 }
 function createImportJob(total){
  let added=0,duplicates=0,processed=0;
  const failures=[];
  const checkpoint=()=>[t('로컬 서재'),t('완료'),`${added+duplicates}/${total}`].join(' · ');
  return {
   checkpoint,
   status:()=>`다운로드 준비 완료 · 로컬 등록 ${added}개 · 중복 ${duplicates}개`+(failures.length?'\n로컬 등록 실패 '+failures.length+'개\n'+failures.slice(0,3).join('\n'):''),
   get processed(){return processed;},
   fail(file,error){processed++;failures.push(file.path+': '+error.message);},
   async register(file,content,coverBlob){
    if(!current())throw new DOMException('취소됨','AbortError');
    processed++;
    message.textContent=t('로컬 서재에 등록 중')+` · ${processed}/${total} · ${file.path}`;
    try{
     const {importLocalFile}=await import('../local/library-store.mjs');
     if(!current())throw new DOMException('취소됨','AbortError');
     const localFile=new File([content],file.path.replace(/^\d{3}-/,''),{type:'text/plain'});
     const result=await importLocalFile(localFile,'auto',{signal:controller.signal,metadata:file.metadata,episodeTitle:file.episodeTitle,coverBlob});
     if(result.duplicate)duplicates++;else added++;
     document.dispatchEvent(new Event('txt-reader:local-catalog-changed'));
     if(current()&&readFirst.hidden&&result.book?.id){
      readFirst.href='/local-reader.html?novelId='+encodeURIComponent(result.book.id);
      readFirst.hidden=false;
     }
     if(current())message.textContent=checkpoint();
    }catch(error){
     if(error.name==='AbortError')throw error;
     failures.push(file.path+': '+error.message);
    }
   }
  };
 }
 async function download(){if(busy||!current()||(!transfer&&!info?.canDownload))return;busy=true;start.disabled=true;retry.disabled=true;choice.disabled=true;const selected=info;info=null;
  try{
   const csrfToken=await app.api.ensureCsrf();if(!current())return;
   const body=transfer?.body||{items:JSON.stringify(items),csrfToken,expectedRevision:selected.revision,expectedDay:selected.quota.day,expectedSequence:selected.quota.sequence,requestId:globalThis.crypto.randomUUID?.()||Array.from(globalThis.crypto.getRandomValues(new Uint8Array(20)),v=>v.toString(16).padStart(2,'0')).join('')};
   if(!yes.checked){
    frame=document.getElementById('txt-download-frame');if(!frame){frame=createEl('iframe',{id:'txt-download-frame',name:'txt-download-frame',hidden:true,title:t('TXT 다운로드')});document.body.append(frame);}
    frame.onload=()=>{if(!current())return;try{const result=JSON.parse(frame.contentDocument.body.textContent);if(result.error)message.textContent=result.message||result.error;}catch{}};
    const form=createEl('form',{method:'POST',action:'/api/novels/download-batch',target:'txt-download-frame'});for(const [name,value]of Object.entries(body))form.append(createEl('input',{type:'hidden',name,value:String(value)}));document.body.append(form);form.submit();form.remove();message.textContent=t('다운로드 요청을 보냈습니다. 추가로 받으려면 용량을 다시 확인하세요.');return;
   }
   message.textContent=t('다운로드 중입니다. 창을 닫으면 취소됩니다.');
   const resuming=!!transfer;
   if(!transfer){
    const job=createImportJob(selected.files.length);
    const revision=selected.streamRevision;
    const stream=revision?createStoredBatchReader({revision,onFile:job.register,signal:controller.signal}):null;
    transfer={body:{...body,resumeVersion:stream?2:1,expectedRevision:revision||body.expectedRevision},received:0,total:null,started:false,parts:[],job,stream};
   }
   const activeTransfer=transfer;
   const headers={'Content-Type':'application/json','X-CSRF-Token':csrfToken,'X-Device-Id':app.api.deviceId};
   if(resuming){headers.Range=`bytes=${transfer.received}-`;transfer.started=true;}
   const response=await fetch('/api/novels/download-batch',{method:'POST',credentials:'same-origin',headers,body:JSON.stringify(transfer.body),signal:controller.signal});
   if(!response.ok){const error=await response.json().catch(()=>({}));if(![429,499,502,503,504].includes(response.status))transfer=null;throw Error(error.message||'다운로드를 준비하지 못했습니다.');}
   if(!/^application\/zip(?:;|$)/i.test(response.headers.get('Content-Type')||'')){transfer=null;throw Error('로그인과 다운로드 권한을 다시 확인하세요.');}
   const archive=await receiveBatchZip(response,activeTransfer,{signal:controller.signal,onBlock:activeTransfer.stream?.push});
   transfer=null;
   if(!current())return;
   if(activeTransfer.stream&&!activeTransfer.stream.finished)throw Error('ZIP 본문이 손상되었습니다.');
   const entries=await readDownloadZip(archive,{signal:controller.signal});if(!current())return;const meta=entries.get('metadata.json');if(!meta||meta.bytes>4*1024**2)throw Error('메타데이터를 찾을 수 없습니다.');
   let metadataBlob=await meta.blob(controller.signal);if(!current())return;let metadataText=await metadataBlob.text();if(!current())return;const catalog=JSON.parse(metadataText);metadataBlob=null;metadataText=null;if(catalog.schemaVersion!==1||!Array.isArray(catalog.files)||catalog.files.length>100)throw Error('다운로드 목록을 확인하세요.');
   let downloadBlob=archive,filename='TXT-library.zip';if(single&&catalog.files.length===1){downloadBlob=await entries.get(catalog.files[0].path).blob(controller.signal);if(!current())return;filename=catalog.files[0].path.replace(/^\d{3}-/,'');}
   if(!current())return;url=URL.createObjectURL(downloadBlob);const link=createEl('a',{href:url,download:filename});document.body.append(link);link.click();link.remove();timer=setTimeout(()=>{if(url){URL.revokeObjectURL(url);url='';}},60000);
   if(!activeTransfer.stream){
    let lastCoverPath='',lastCoverBlob=null;
    for(const file of catalog.files){
     if(!current())break;
     try{
      const item=entries.get(file.path);if(!item)throw Error('본문 파일이 없습니다.');
      const cover=file.coverPath&&entries.get(file.coverPath);
      if(file.coverPath!==lastCoverPath){const raw=cover?await cover.blob(controller.signal):null;lastCoverPath=file.coverPath;lastCoverBlob=raw?new Blob([raw],{type:({'png':'image/png','jpg':'image/jpeg','jpeg':'image/jpeg','webp':'image/webp','avif':'image/avif','gif':'image/gif','bmp':'image/bmp'})[file.coverPath.split('.').pop()]||'application/octet-stream'}):null;}
      const content=single&&catalog.files.length===1?downloadBlob:await item.blob(controller.signal);
      await activeTransfer.job.register(file,content,lastCoverBlob);
     }catch(error){
      if(error.name==='AbortError')throw error;
      activeTransfer.job.fail(file,error);
     }
    }
   }
   if(current())message.textContent=activeTransfer.job.status();
  }catch(error){
   const job=transfer?.job;
   if(error.code==='DOWNLOAD_ZIP_INVALID')transfer=null;
   if(current()&&error.name!=='AbortError'){
    message.textContent=error.message+(job?.processed?'\n'+job.checkpoint():'');
    if(transfer){start.textContent=t('다운로드 이어받기');start.disabled=false;}
   }
  }finally{busy=false;if(current()){retry.disabled=false;choice.disabled=!!transfer;}}
 }
 retry.addEventListener('click',()=>void load());start.addEventListener('click',()=>void download());void load();return close;
}
