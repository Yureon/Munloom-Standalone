#!/usr/bin/env python3
"""Browser DOM fixture using actual login and owner language modules with mock API transport."""
import base64,json,os,re,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[2];public=root/'public'; prefix='https://fixture.invalid/'; modules={}
def load(path):
    path=path.resolve();name=prefix+path.relative_to(public).as_posix()
    if name in modules:return name
    modules[name]='';text=path.read_text()
    def rewrite(m):
        dest=(path.parent/m[3]).resolve()
        return m[1]+m[2]+load(dest)+m[2] if dest.is_file() else m[0]
    text=re.sub(r'(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)([\'\"])(\.{1,2}/[^\'\"\s]+\.m?js)\2',rewrite,text)
    modules[name]='data:text/javascript;base64,'+base64.b64encode(text.encode()).decode();return name
login=load(public/'scripts/standalone-language.mjs');owner=load(public/'scripts/admin/site-language-runtime.mjs')
html=(public/'login.html').read_text();html=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S|re.I);html=re.sub(r'<link\b[^>]*>','',html,flags=re.I);html=html.replace('<head>','<head><script type="importmap">'+json.dumps({'imports':modules})+'</script>',1)
pack=json.loads((root/'site-language-packs/ja.json').read_text());pack={k:pack[k] for k in ('id','name','enabled','map','updatedAt')}
# The shared dictionary in this fixture is deliberately the actual shipped Japanese dictionary.
setup='''({language,pack,cached,last,fail})=>{const data=new Map([['txtReaderLastAccountLanguage',last],['txtReaderOfflineLanguage','ko'],['txtReaderServerDefaultLanguage',cached]]);Object.defineProperty(window,'localStorage',{value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}});window.calls=[];window.fetch=async(url,opts)=>{calls.push([url,opts?.credentials]);if(fail)throw Error('offline fixture');return {ok:true,json:async()=>({ok:true,language,pack})};};}'''
with sync_playwright() as p:
    engine=os.environ.get('TXT_READER_QA_BROWSER','chromium');assert engine in ('chromium','firefox','webkit');kwargs={}
    if engine=='chromium':
        kwargs={'args':['--no-sandbox','--disable-dev-shm-usage']}
        if os.environ.get('CHROMIUM_PATH'):kwargs['executable_path']=os.environ['CHROMIUM_PATH']
    b=getattr(p,engine).launch(**kwargs);results=[]
    for language,cached,last,fail,expected in [('en','ko','ko',False,'en'),('ko','en','en',False,'ko'),('site:ja','en','en',False,'ja'),('en','en','ko',True,'en')]:
        page=b.new_page(viewport={'width':390,'height':844},locale='ko-KR');page.route('**/*',lambda r:r.abort());page.set_content(html)
        page.evaluate(setup,{'language':language,'pack':pack if language=='site:ja' else None,'cached':cached,'last':last,'fail':fail})
        result=page.evaluate('''async module=>{await import(module);return {brand:document.querySelector('.logo-title').textContent,title:document.title,footer:document.querySelector('.footer').textContent,lang:document.documentElement.lang,button:document.querySelector('#login-btn').textContent,placeholder:document.querySelector('#login-id').placeholder,calls:window.calls}}''',login)
        assert result['lang']==expected,result
        assert result['brand']=='Munloom' and result['title']=='Munloom' and 'Munloom' in result['footer'] and 'TXT Reader' not in result['footer'],result
        assert result['button']==('입장하기' if expected=='ko' else pack['map']['입장하기'] if expected=='ja' else 'Sign in'),result
        assert result['calls']==[['/api/public/site-language-default?dictionary=1','omit']],result
        print(json.dumps(result,ensure_ascii=False),flush=True);results.append(result);page.close()
    # Exercise the actual Owner runtime and selector; no credentials or real writes.
    page=b.new_page();page.set_content('<script type="importmap">'+json.dumps({'imports':modules})+'</script><label>서버 기본 언어<select id="owner-site-language-select"></select></label><span id="owner-default-language-status"></span>')
    page.evaluate('''pack=>{const m=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}});window.saved='en';window.writes=[];window.fetch=async(url)=>({ok:true,json:async()=>url.startsWith('/api/site-languages')?{languages:[pack]}:{ok:true,language:saved}});window.AdminUsersCore={createJsonApi:()=>({refreshCsrf:async()=>{},fetchJson:async(url,opts)=>{writes.push([url,opts.method]);const requested=JSON.parse(opts.body).language;if(requested==='ko')throw Error('fixture denied');saved=requested;return {ok:true,language:saved};}})};}''',pack)
    page.evaluate('async module=>{await import(module)}',owner);assert page.locator('#owner-site-language-select').input_value()=='en'
    page.select_option('#owner-site-language-select','site:ja');page.wait_for_function("document.documentElement.lang==='ja'&&!document.querySelector('#owner-site-language-select').disabled")
    page.select_option('#owner-site-language-select','ko');page.wait_for_function("!document.querySelector('#owner-site-language-select').disabled")
    assert page.locator('#owner-site-language-select').input_value()=='site:ja';assert page.evaluate('saved')=='site:ja';assert page.evaluate('writes')==[['/api/admin/site-language-default','PUT'],['/api/admin/site-language-default','PUT']]
    page.close();b.close();print(json.dumps({'pass':'v1222-server-default-language-browser','browser':engine,'loginCases':len(results),'ownerSave':True,'ownerFailedSaveRestored':True,'mockApi':True},ensure_ascii=False))
