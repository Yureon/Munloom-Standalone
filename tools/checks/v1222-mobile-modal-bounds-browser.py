#!/usr/bin/env python3
"""Browser CSS geometry fixture: actual deferred fragments and styles, synthetic
TOC rows and visualViewport/safe-area metrics (no physical device emulation)."""
import json, os, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
public=root/'public'
styles=['app','app-reader-core','app-reader-fullscreen','app-late-overrides','app-overlay-core','library-shell-base','library-core','ux-v749','library-ux-v749','ux-v751','library-ux-v747','library-page','reader-ux-v747','theme-contract','deferred/common','deferred/settings','deferred/bookmarks','deferred/read-data','deferred/devtools','dialog-layout','deferred/reader-chapters']
css='\n'.join((public/'styles'/f'{s}.css').read_text() for s in styles)
# Avoid network access for stylesheet imports, keep their actual rules.
css=re.sub(r"@import\s+url\(['\"]?\./control-layout.css['\"]?\);",lambda _: (public/'styles/control-layout.css').read_text(),css)
css+='\n.rdm-detail-overlay[hidden],.ui-dialog-overlay[hidden]{display:none!important}\n*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}'
fragments=[(public/'fragments'/f'{s}.html').read_text() for s in ['deferred/settings','deferred/read-data','deferred/devtools']]
# Verify selectors against real drawer source, then instantiate a representative layout.
source=(public/'scripts/rebuild/features/reader/chapter-drawer.mjs').read_text()
for cls in ['reader-chapter-overlay','reader-chapter-drawer','reader-chapter-head','reader-chapter-close','reader-chapter-search','reader-chapter-hint','reader-chapter-list','reader-chapter-item','reader-chapter-ep','reader-chapter-name','reader-chapter-pagination','reader-chapter-more','reader-chapter-pattern-form']:
 assert cls in source,cls
rows=''.join(f'<div role="listitem"><button class="reader-chapter-item"><span class="reader-chapter-ep">EP.{i}</span><span class="reader-chapter-name">회차 제목 {i} – 긴 제목으로 줄바꿈 확인</span></button></div>' for i in range(1,101))
toc=f'''<div class="reader-chapter-overlay" hidden><section class="reader-chapter-drawer" role="dialog"><header class="reader-chapter-head"><div><h2>목차</h2><span class="reader-chapter-count">298화</span></div><button class="reader-chapter-close">×</button></header><input class="reader-chapter-search" placeholder="EP 번호 또는 화 제목 검색"><p class="reader-chapter-hint">EP 번호와 제목을 선택해 해당 화의 시작으로 이동합니다.</p><div class="reader-chapter-list">{rows}</div><div class="reader-chapter-pagination"><button class="reader-chapter-more">이전 회차 100개 보기</button><button class="reader-chapter-more">다음 회차 100개 보기</button></div><button class="reader-chapter-more reader-chapter-position">진행률·블럭으로 이동</button><button class="reader-chapter-more pattern-toggle">회차 구분 문구</button><form class="reader-chapter-pattern-form" hidden><label>회차 구분 문구</label><textarea class="reader-chapter-search"></textarea><p class="reader-chapter-hint">본문에서 회차 제목으로 쓰인 한 줄을 지정하세요.</p><div class="reader-chapter-pagination"><button class="reader-chapter-more">문구 적용</button><button class="reader-chapter-more">자동 감지로 복원</button><button class="reader-chapter-more">취소</button></div></form></section></div>'''
detail='<div class="rdm-detail-overlay" hidden><div class="rdm-detail-modal" role="dialog"><div class="rdm-detail-header"><div><h4>북마크 가져오기 상세</h4><p>신규 0 · 충돌 30 · 목록 없음 0</p></div><button class="rdm-detail-close">✕</button></div><div class="rdm-detail-section">'+''.join(f'<div class="rdm-detail-row"><div class="rdm-detail-info">작품 {i}</div><select class="rdm-detail-choice"><option>현재 기록 유지</option><option>가져온 기록 사용</option></select></div>' for i in range(30))+'</div><div class="rdm-detail-footer"><button>닫기</button></div></div></div>'
prompt='<div class="ui-dialog-overlay" data-ui-dialog-prompts-pass="fixture" hidden><div class="ui-dialog-panel" role="dialog"><h2 class="ui-dialog-title">설정 백업 가져오기</h2><div class="ui-dialog-content"><p class="ui-dialog-message">'+('변경 내용을 확인하세요. '*30)+'</p></div><div class="ui-dialog-actions"><button class="ui-dialog-btn secondary">취소</button><button class="ui-dialog-btn primary">적용</button></div></div></div>'
html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>'+css+'</style><body data-client-profile="mobile" class="reader-mobile">'+toc+detail+prompt+'</body>'
# Layout width/height, simulated visible offset+size, safe top/bottom, UI size.
scenarios=[(320,640,0,0,320,640,0,0,15),(390,844,0,0,390,844,44,34,15),(390,844,0,70,390,510,44,34,15),(390,844,0,110,390,280,36,26,20),(844,390,12,22,800,338,18,18,15),(768,1024,0,100,768,500,40,30,18),(1440,900,0,0,1440,900,0,0,15)]
modal_specs=[('toc','.reader-chapter-drawer','.reader-chapter-overlay',['.reader-chapter-close','.reader-chapter-search','.reader-chapter-position','.pattern-toggle','.reader-chapter-list button:last-child']),('read-data','#read-data-modal','#read-data-overlay',['#rdm-close-btn','#rdm-import-btn','#rdm-cleanup-btn','#rdm-del-all-btn']),('device','#device-management-modal','#device-management-overlay',['#device-management-close','#sync-device-name-input','#sync-device-name-save']),('css','#custom-css-panel','#custom-css-overlay',['#close-custom-css-btn','#apply-custom-css-btn','#custom-css-editor']),('password','#account-password-modal','#account-password-overlay',['#account-password-modal-close','#account-new-password-confirm','#account-password-change-btn']),('tags','#settings-adult-tags-panel','#settings-adult-tags-overlay',['#settings-adult-tags-close','#settings-adult-tags-input','#settings-adult-tags-refresh']),('import-detail','.rdm-detail-modal','.rdm-detail-overlay',['.rdm-detail-close','.rdm-detail-choice:last-child','.rdm-detail-footer button']),('prompt','.ui-dialog-overlay[data-ui-dialog-prompts-pass] .ui-dialog-panel','.ui-dialog-overlay[data-ui-dialog-prompts-pass]',['.ui-dialog-btn.secondary','.ui-dialog-btn.primary'])]
results=[];failures=[]
with sync_playwright() as p:
 engine=os.environ.get('TXT_READER_QA_BROWSER','chromium'); assert engine in ('chromium','firefox','webkit')
 kwargs={}
 if engine=='chromium':
  kwargs={'args':['--no-sandbox','--disable-dev-shm-usage']}
  if os.environ.get('CHROMIUM_PATH'):kwargs['executable_path']=os.environ['CHROMIUM_PATH']
 browser=getattr(p,engine).launch(**kwargs)
 try:
  for w,h,x,y,vw,vh,st,sb,font in scenarios:
   page=browser.new_page(viewport={'width':w,'height':h},has_touch=w<1000,device_scale_factor=1)
   page.set_content(html)
   # Match feature-fragments.mjs: each deferred fragment is independently parsed,
   # appended to body, then child modal layers are moved outside settings.
   page.evaluate("""fragments=>{for(const source of fragments){const t=document.createElement('template');t.innerHTML=source;document.body.append(...t.content.children);}for(const id of ['custom-css-panel','custom-css-overlay','account-password-modal','account-password-overlay','settings-adult-tags-overlay']){const node=document.getElementById(id);if(node)document.body.append(node);}}""",fragments)
   page.evaluate('''([w,h,x,y,vw,vh,st,sb,font])=>{let s=document.documentElement.style;for(const [k,v] of Object.entries({'--app-vw':vw,'--app-vh':vh,'--viewport-offset-left':x,'--viewport-offset-top':y,'--reader-top-safe-inset':st,'--reader-bottom-safe-extra':sb,'--ui-fs':font}))s.setProperty(k,v+'px');document.body.style.fontSize=font+'px';if(w>=1000){document.body.dataset.clientProfile='library';document.body.classList.remove('reader-mobile');}document.querySelector('#rdm-body').innerHTML=Array.from({length:40},(_,i)=>`<div class="rdm-item"><span class="rdm-name">작품 ${i}</span><button class="rdm-del">삭제</button></div>`).join('');document.querySelector('#rdm-tabs').innerHTML='<button class="rdm-tab">독서 위치</button><button class="rdm-tab">북마크</button>';document.querySelector('#rdm-summary').textContent='40개 작품 · 읽기 위치';}''',[w,h,x,y,vw,vh,st,sb,font])
   for name,panel,overlay,controls in modal_specs:
    page.evaluate('''([panel,overlay])=>{const a=document.querySelector(panel),b=document.querySelector(overlay);b.hidden=false;b.removeAttribute('inert');b.setAttribute('aria-hidden','false');b.classList.add('open');a.removeAttribute('inert');a.setAttribute('aria-hidden','false');a.dataset.layerVisible='true';a.classList.add('open');document.body.classList.add('modal-layer-open','settings-submodal-open');}''',[panel,overlay])
    try:
     res=page.evaluate('''([panel,controls,x,y,vw,vh,st,sb])=>{const p=document.querySelector(panel),r=p.getBoundingClientRect(),issues=[];if(r.width<=0||r.height<=0||r.left<x+7||r.right>x+vw-7||r.top<y+st+7||r.bottom>y+vh-sb-7)issues.push('panel-outside-safe-viewport');if(panel.includes('chapter')&&(r.width>340.1||r.width>(vw-16)*.79))issues.push('toc-too-wide');if(panel==='#read-data-modal'&&r.width<Math.min(760,vw-16)-2)issues.push('read-data-too-narrow');if(p.scrollWidth>p.clientWidth+3)issues.push('horizontal-overflow');for(const selector of controls){const el=p.querySelector(selector);if(!el||!el.getClientRects().length){issues.push('missing:'+selector);continue;}el.scrollIntoView({block:'center',inline:'nearest'});const b=el.getBoundingClientRect(),q=p.getBoundingClientRect(),cx=(b.left+b.right)/2,cy=(b.top+b.bottom)/2,hit=document.elementFromPoint(cx,cy);if(cx<q.left||cx>q.right||cy<q.top||cy>q.bottom||!hit||!el.contains(hit))issues.push('unreachable:'+selector);}return {rect:[r.x,r.y,r.width,r.height],issues};}''',[panel,controls,x,y,vw,vh,st,sb])
     result={'modal':name,'viewport':[w,h],'visible':[x,y,vw,vh],'safe':[st,sb],'font':font,**res};results.append(result)
     if res['issues']:failures.append(result)
     if name=='read-data':
      page.evaluate("""()=>{let q=document.querySelector('#rdm-import-preview');q.hidden=false;q.innerHTML='<div class="rdm-preview-head">가져오기 미리보기</div>'+Array.from({length:12},(_,i)=>'<p>충돌 항목 '+i+'</p>').join('');}""")
      reachable=page.evaluate("""()=>{const b=document.querySelector('#rdm-del-all-btn');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}""")
      if not reachable:failures.append({'modal':'read-data-preview','viewport':[w,h],'visible':[x,y,vw,vh],'issues':['footer-unreachable']})
      page.evaluate("document.querySelector('#rdm-import-preview').hidden=true")
     if name=='toc':
      page.evaluate("document.querySelector('.reader-chapter-pattern-form').hidden=false")
      reachable=page.evaluate("""()=>{const b=document.querySelector('.reader-chapter-pattern-form button:last-child');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}""")
      if not reachable:failures.append({'modal':'toc-pattern','viewport':[w,h],'visible':[x,y,vw,vh],'issues':['pattern-cancel-unreachable']})
      page.evaluate("document.querySelector('.reader-chapter-pattern-form').hidden=true")
    finally:page.evaluate('''([panel,overlay])=>{const a=document.querySelector(panel),b=document.querySelector(overlay);a.classList.remove('open');delete a.dataset.layerVisible;b.classList.remove('open');b.hidden=true;}''',[panel,overlay])
   page.close()
 finally:browser.close()
print(json.dumps({'browser':engine,'scenarios':len(results),'failures':failures,'results':results},ensure_ascii=False))
assert not failures,failures
