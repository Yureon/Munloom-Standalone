"""Stage 85: real browser IndexedDB and UI with controlled read-only DAV."""
import re
from browser_wait import enter_text, wait_condition


def device_fixture(page, base):
    page.evaluate('''async base=>{
      const {createProfileStore}=await import(base+'remote-profiles.mjs'),{createDeviceCredentials}=await import(base+'remote-device.mjs'),{installRemoteLibrary}=await import(base+'remote-library-ui.mjs');
      const store=createProfileStore(),device=createDeviceCredentials(),id='85858585-8585-4585-8585-858585858585',profile=store.save({id,provider:'dav-basic',label:'Stage85 device fixture',endpoint:'https://192.168.0.100:5006/books/',scope:'stage85',prefix:'',region:''});
      await device.forget();const host=document.createElement('div');host.id='stage85-device-fixture';document.body.append(host);
      const state=window.__stage85={host,id,profile,calls:0,fail:false,device,store};
      state.start=autoStart=>installRemoteLibrary(host,{}, {device:createDeviceCredentials(),autoStart,createSession:async config=>{
        if(config.endpoint!==profile.endpoint||config.credentials.username!=='reader'||config.credentials.password!=='device-fixture-secret')throw Error('Wrong saved connection');
        state.calls++;return {supportsRange:false,async list(){if(state.fail)throw Error('Remote library HTTP 401');return {path:'/books/',entries:[{name:'Stage85.txt',key:profile.endpoint+'Stage85.txt',folder:false,size:20,readable:true}],trail:[],hasNext:false,canUp:false};},close(){}};
      }});state.start(false);
    }''',base)
    close_name=re.compile(r'^(닫기|Close)$')
    dialog=page.locator('.standalone-remote-library[open]')
    try:
        page.locator('#stage85-device-fixture button').click()
        dialog.locator('[data-remote-profiles]').select_option('85858585-8585-4585-8585-858585858585')
        enter_text(dialog.locator('[data-remote-user]'),'reader')
        enter_text(dialog.locator('[data-remote-secret]'),'device-fixture-secret')
        dialog.locator('[data-remote-device-remember]').check()
        accept=lambda d:d.accept()
        page.on('dialog',accept)
        try:
            dialog.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
            wait_condition(page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "browse"',timeout=15000)
        finally:
            page.remove_listener('dialog',accept)
        assert page.evaluate('async()=>await window.__stage85.device.peek()')=='85858585-8585-4585-8585-858585858585'
        assert dialog.locator('[data-remote-secret]').input_value()==''
        dialog.get_by_role('button',name=close_name).click();dialog.wait_for(state='detached')
        page.evaluate('()=>{const s=window.__stage85;s.host.replaceChildren();s.start(true);}')
        wait_condition(page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "browse"',timeout=15000)
        assert 'Stage85.txt' in dialog.locator('.standalone-folder-list').inner_text()
        assert page.evaluate('window.__stage85.calls')==2
        page.evaluate('window.__stage85.fail=true')
        dialog.get_by_role('button',name=re.compile(r'^(새로고침|Refresh)$')).click()
        wait_condition(page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "connection"',timeout=15000)
        assert page.evaluate('async()=>await window.__stage85.device.peek()') is None
        assert '401' in dialog.locator('[role=status]').inner_text()
        return {'realIndexedDB':True,'fixtureTransport':True,'startupAutoConnect':True,'credentialRevokedOn401':True,'actualNAS':False}
    finally:
        page.evaluate('''async()=>{const s=window.__stage85;if(!s)return;document.querySelector('.standalone-remote-library[open]')?.close();await s.device.forget();s.store.remove(s.id);s.host.remove();delete window.__stage85;}''')
