const make=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text)node.textContent=text;return node;};
const bytes=n=>n>=1024**3?(n/1024**3).toFixed(2)+' GiB':(n/1024**2).toFixed(1)+' MiB';
export function installLocalLibraryLayout(root,{embedded=false}={}){
 const library=root.querySelector('#local-library'),toolbar=root.querySelector('.shelf-toolbar');
 if(!library||!toolbar)return{update(){}};
 library.classList.add('local-library-unified');
 const copy=library.querySelector('.local-import-copy p');if(copy)copy.textContent='TXT를 끌어 놓거나 파일·폴더를 추가하세요. 이 브라우저에만 보관합니다.';
 const importTitle=library.querySelector('.local-import-copy h2');if(importTitle)importTitle.textContent='파일 가져오기';
 const search=root.querySelector('.local-search'),query=root.querySelector('#local-query'),settings=root.querySelector('#local-settings-trigger'),controls=root.querySelector('.local-shelf-controls');
 if(query)query.placeholder='제목·작가 검색';
 if(settings&&controls){controls.append(settings);root.querySelector('.local-card-settings-row')?.remove();settings.textContent='보기 설정';}
 if(!embedded){root.querySelector('.local-header')?.append(search);root.querySelector('.local-header')?.classList.add('local-header-with-search');const appearance=root.querySelector('.local-appearance-panel'),dialog=root.querySelector('#local-settings-dialog form');if(appearance&&dialog)dialog.insertBefore(appearance,dialog.querySelector('.dialog-actions'));}
 const meter=make('section','local-storage-meter'),heading=make('div','local-storage-heading'),caption=make('span','','사이트 저장 공간'),value=make('span','local-storage-percent','확인 중');heading.append(caption,value);
 const track=make('div','local-storage-track'),txt=make('span','local-storage-fill local-storage-fill--txt'),other=make('span','local-storage-fill local-storage-fill--other');track.append(txt,other);track.setAttribute('role','meter');track.setAttribute('aria-label','브라우저 저장 공간 사용률');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax','100');
 const detail=make('details','local-storage-detail'),summary=make('summary','','사용량 상세'),content=make('div','local-storage-detail-copy');detail.append(summary,content);
 for(const id of ['local-storage','local-quota','local-persist']){const node=root.querySelector('#'+id);if(node)content.append(node);}
 meter.append(heading,track,detail);toolbar.append(meter);
 return{update(capacity,localBytes){
  const valid=Number.isFinite(capacity?.quota)&&capacity.quota>0&&Number.isFinite(capacity?.usage);
  meter.classList.toggle('is-unknown',!valid);
  if(!valid){value.textContent='정보 없음';txt.style.width='0%';other.style.width='0%';track.removeAttribute('aria-valuenow');track.setAttribute('aria-valuetext','브라우저가 저장 공간 정보를 제공하지 않습니다.');return;}
  const ratio=Math.max(0,Math.min(1,capacity.usage/capacity.quota)),local=Math.min(ratio,Math.max(0,localBytes/capacity.quota));
  value.textContent=(ratio*100).toFixed(1)+'% 사용';txt.style.width=(local*100)+'%';other.style.width=((ratio-local)*100)+'%';meter.classList.toggle('is-near-full',ratio>=.9);
  const description='이 사이트 사용량 '+bytes(capacity.usage)+' / 할당량 '+bytes(capacity.quota)+' · 로컬 TXT 약 '+bytes(localBytes);track.setAttribute('aria-valuenow',String(Math.round(ratio*1000)/10));track.setAttribute('aria-valuetext',description);track.title=description;
 }};
}
