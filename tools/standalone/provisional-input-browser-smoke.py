# Isolated actual DOM and pointer/keyboard event test, not full PWA qualification.
from pathlib import Path
from base64 import b64encode
import argparse, json, re
from functools import lru_cache
from playwright.sync_api import sync_playwright
p=argparse.ArgumentParser();p.add_argument('site',type=Path);p.add_argument('--browser',choices=['chromium','firefox','webkit'],default='chromium');p.add_argument('--executable');args=p.parse_args();root=args.site.resolve()
@lru_cache(None)
def module_url(path):
    text=path.read_text();text=re.sub(r"(\bfrom\s*['\"])(\.[^'\"]+)(['\"])",lambda m:m[1]+module_url((path.parent/m[2]).resolve())+m[3],text)
    return 'data:text/javascript;base64,'+b64encode(text.encode()).decode()
with sync_playwright() as pw:
    options={'headless':True}
    if args.executable:options['executable_path']=args.executable
    b=getattr(pw,args.browser).launch(**options);page=b.new_page(viewport={'width':820,'height':1180});page.set_content('''<div id="leaf" tabindex="0" style="width:640px;height:400px;touch-action:pan-y pinch-zoom">Reading surface</div><button id="other">Other control</button><iframe title="child" srcdoc="&lt;button id='child'&gt;Child&lt;/button&gt;"></iframe>''')
    page.evaluate('''async url=>{const {installProvisionalInput}=await import(url);const surface=document.querySelector('#leaf');let prefs={},active=true,paged=true;const turns=[];const dispose=installProvisionalInput(surface,{active:()=>active,prefs:()=>prefs,turn:d=>turns.push(d),paged:()=>paged});window.fixture={turns,dispose,setPrefs:p=>prefs=p,setActive:v=>active=v,setPaged:v=>paged=v};surface.focus();}''',module_url(root/'provisional-input.mjs'))
    leaf=page.locator('#leaf');turns=lambda:page.evaluate('window.fixture.turns')
    page.keyboard.press('ArrowRight');page.keyboard.press('ArrowLeft');assert turns()==[1,-1]
    leaf.click(position={'x':580,'y':180});leaf.click(position={'x':40,'y':180});assert turns()==[1,-1,1,-1]
    leaf.click(position={'x':320,'y':180});assert len(turns())==4
    page.evaluate('''()=>{const el=document.querySelector('#leaf'),send=(type,x,y)=>el.dispatchEvent(new PointerEvent(type,{pointerId:3,pointerType:'touch',isPrimary:true,button:0,clientX:x,clientY:y,bubbles:true,cancelable:true}));send('pointerdown',500,150);send('pointerup',350,152);send('pointerdown',100,150);send('pointercancel',100,150);send('pointerup',250,150);}''');assert turns()==[1,-1,1,-1,1]
    page.evaluate('window.fixture.setPrefs({tapNavEnabled:false,swipeNav:false,shortcuts:{readerNext:["K"],readerPrev:["J"],readerPageNext:[],readerPagePrev:[]}})');leaf.click(position={'x':580,'y':180});page.keyboard.press('ArrowRight');page.keyboard.press('J');assert turns()==[1,-1,1,-1,1,-1]
    assert leaf.evaluate('el=>!el.dispatchEvent(new CustomEvent("munloom:preview-page-action",{cancelable:true,detail:{action:"readerNext"}}))');assert turns()[-1]==1
    page.locator('#other').focus();assert leaf.evaluate('el=>el.dispatchEvent(new CustomEvent("munloom:preview-page-action",{cancelable:true,detail:{action:"readerPrev"}}))');assert len(turns())==7
    page.evaluate('''()=>{const el=document.querySelector('iframe');el.inert=true;window.fixture.setActive(false);}''');leaf.focus();page.keyboard.press('J');assert len(turns())==7
    page.evaluate('window.fixture.dispose()');assert leaf.get_attribute('data-provisional-input') is None;page.keyboard.press('J');assert len(turns())==7
    print(json.dumps({'pass':'standalone-stage43-isolated-dom-input','browser':args.browser,'turns':turns(),'keyboard':True,'actualMouseTap':True,'syntheticTouchSwipe':True,'mappedActionEvent':True,'disposed':True,'fullPwa':False}));b.close()
