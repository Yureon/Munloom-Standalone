#!/usr/bin/env python3
"""Actual browser DOM translation with actual offline modules and runtime.
Isolated data-URL imports: no login, SW, network or real offline app boot.
"""
import base64,json,os,re,shutil,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
public=root/'public'; prefix='https://fixture.invalid/'; modules={}
def load(path):
    path=path.resolve();name=prefix+path.relative_to(public).as_posix()
    if name in modules:return name
    modules[name]='';text=path.read_text()
    def rewrite(m):
        dest=(path.parent/m[3]).resolve()
        return m[1]+m[2]+load(dest)+m[2] if dest.is_file() else m[0]
    text=re.sub(r'(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)([\'\"])(\.{1,2}/[^\'\"\s]+\.m?js)\2',rewrite,text)
    modules[name]='data:text/javascript;base64,'+base64.b64encode(text.encode()).decode();return name
runtime=load(public/'scripts/rebuild/features/settings/site-language-runtime.mjs')
additions=json.loads((root/'docs/validation/v1222-language-completion-additions.json').read_text())
selected=os.environ.get('QA_LANGUAGE_IDS','').split(',') if os.environ.get('QA_LANGUAGE_IDS') else list(additions)
assert selected and len(set(selected))==len(selected) and all(k in additions for k in selected)
additions={k:additions[k] for k in selected}
with sync_playwright() as p:
    engine=os.environ.get('TXT_READER_QA_BROWSER','chromium');assert engine in ('chromium','firefox','webkit')
    kwargs={}
    if engine=='chromium':
        kwargs={'args':['--no-sandbox','--disable-dev-shm-usage']}
        if os.environ.get('CHROMIUM_PATH'):kwargs['executable_path']=os.environ['CHROMIUM_PATH']
    b=getattr(p,engine).launch(**kwargs)
    errors=[];results=[]
    for lang,entries in additions.items():
        # A fresh document prevents full dictionary/module caches from growing across languages.
        page=b.new_page(viewport={'width':390,'height':844});page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<script type="importmap">'+json.dumps({'imports':modules})+'</script><main id="fixture"></main>')
        page.route('**/*',lambda r:r.abort())
        page.evaluate('async runtime=>{window.qa=await import(runtime);await qa.ensureEnglishMap();}',runtime)
        module='data:text/javascript;base64,'+base64.b64encode((public/'scripts/offline-language'/f'{lang}.mjs').read_bytes()).decode()
        result=page.evaluate(r'''async ({lang,module,entries})=>{
            const {default:pack}=await import(module),fixture=document.querySelector('#fixture');fixture.replaceChildren();
            const labels=Object.entries(entries).filter(([key])=>!key.includes('{'));
            const nodes=labels.map(([key])=>{const node=document.createElement('button');node.textContent=key;node.title=key;fixture.append(node);return node;});
            const user=document.createElement('p');user.dataset.userContent='true';user.textContent='이미지 밝기';fixture.append(user);
            const status=document.createElement('p');status.textContent='페이지 경계를 계산하는 중 · 13/47 (81%)';fixture.append(status);
            const detail=document.createElement('p'),detailSource='표시 이미지 800×400px · 화면 표시 320×160 CSS px · DPR 2 · 현재 표시 크기를 채울 만큼의 원본 픽셀이 있습니다.';detail.textContent=detailSource;fixture.append(detail);
            const app={isLocalLibrary:true,state:{siteLanguages:[pack],siteLanguagesLoaded:true,prefs:{siteLanguage:'site:'+lang}},els:{}};
            qa.applySiteLanguage(app);
            const expected=pack.map['페이지 경계를 계산하는 중 · {v0}/{v1} ({v2}%)'].replace('{v0}','13').replace('{v1}','47').replace('{v2}','81');
            const ok=nodes.every((node,i)=>node.textContent===labels[i][1]&&node.title===labels[i][1]);
            const expectedDetail=pack.map['{v0} {v1}×{v2}px · 화면 표시 {v3}×{v4} CSS px · DPR {v5} · {v6}'].replace(/\{v([0-6])\}/g,(_,i)=>[pack.map['표시 이미지'],'800','400','320','160','2',pack.map['현재 표시 크기를 채울 만큼의 원본 픽셀이 있습니다.']][i]);
            const result={nestedDimensions:detail.textContent===expectedDetail,id:lang,labels:labels.length,attributes:labels.length,translated:ok,dynamic:status.textContent===expected,userContent:user.textContent==='이미지 밝기',language:document.documentElement.lang===lang};
            app.state.prefs.siteLanguage='ko';qa.applySiteLanguage(app);result.restored=detail.textContent===detailSource&&nodes.every((node,i)=>node.textContent===labels[i][0]&&node.title===labels[i][0]);return result;
        }''',{'lang':lang,'module':module,'entries':entries})
        assert all(result[k] for k in ['translated','dynamic','nestedDimensions','userContent','language','restored']),result
        results.append(result)
        page.close()
        print(json.dumps(result,ensure_ascii=False),flush=True)
    b.close();assert not errors,errors
    print(json.dumps({'pass':'v1222-language-completion-browser','browser':engine,'fixtureOnly':True,'languages':len(results),'textLabels':sum(r['labels'] for r in results),'titleAttributes':sum(r['attributes'] for r in results),'dynamic':len(results),'userContentPreserved':True,'koreanRestore':True,'results':results},ensure_ascii=False))
