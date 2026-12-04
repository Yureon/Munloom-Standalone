"""Stage 80 UI/transport contract in a real browser (mock Gateway HTTP)."""
import re
from browser_wait import enter_text, wait_condition

def snapshot_fixture(page, base):
    page.evaluate('''async base=>{
      const {installRemoteLibrary}=await import(base+'remote-library-ui.mjs'),{createRemoteLibrary}=await import(base+'remote-library.mjs'),{createProfileStore}=await import(base+'remote-profiles.mjs');
      const store=createProfileStore(),ids=['80808080-8080-4080-8080-808080808080','80808080-8080-4080-8080-808080808081'];
      for(let i=0;i<2;i++)store.save({id:ids[i],label:'Stage80 Gateway '+i,provider:'dav-gateway',endpoint:'https://fixture.invalid/gateway'+i+'/',scope:'stage80',prefix:'',region:''});
      const host=document.createElement('div');host.id='stage80-gateway-fixture';document.body.append(host);window.__stage80={calls:[],ids};
      const api='https://fixture.invalid/.munloom-snapshot/v1/leases',id='a'.repeat(48),tag='"sha256-'+'b'.repeat(64)+'"';
      const app={standaloneOpenTemporary(resource,{release}){window.__stage80.resource=resource;window.__stage80.release=release;}};
      installRemoteLibrary(host,app,{createSession:async config=>{
        if(config.provider!=='dav-gateway'||config.endpoint!=='https://fixture.invalid/gateway1/'||config.snapshotRange!==true||config.credentials?.username!=='reader'||config.credentials?.password!=='fixture-pass')throw Error('wrong gateway connection input');
        return createRemoteLibrary({...config,origin:location.origin},async (url,init)=>{
          if(!init.headers.has('authorization')||init.credentials!=='omit'||init.redirect!=='error')throw Error('bad request security');window.__stage80.calls.push(init.method);
          if(init.method==='PROPFIND'&&url===config.endpoint)return new Response('<D:multistatus xmlns:D="DAV:"><D:response><D:href>/gateway1/Fixture.txt</D:href><D:propstat><D:prop><D:resourcetype/><D:getcontentlength>20</D:getcontentlength><D:getetag>"fixture"</D:getetag></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>',{status:207});
          if(init.method==='GET'&&url===api.replace('/leases','/status'))return new Response(JSON.stringify({active:0,bytes:0,fileLimit:268435456,totalLimit:1073741824,ttlSeconds:900}),{status:200});
          if(init.method==='POST'&&url===api){const b=JSON.parse(init.body);if(b.path!=='gateway1/Fixture.txt'||b.size!==20||b.etag!=='"fixture"')throw Error('bad capture');return new Response(JSON.stringify({id,size:20,etag:tag,expiresAt:new Date(Date.now()+60000).toISOString(),renewable:true}),{status:201});}
          if(init.method==='GET'&&url===api+'/'+id&&init.headers.get('range')==='bytes=0-4'&&init.headers.get('if-match')===tag)return new Response('hello',{status:206,headers:{etag:tag,'content-range':'bytes 0-4/20','x-munloom-snapshot-expires':new Date(Date.now()+60000).toISOString()}});
          if(init.method==='DELETE'&&url===api+'/'+id&&init.keepalive===true)return new Response(null,{status:204});throw Error('unexpected snapshot request');
        });
      }});
    }''',base)
    page.locator('#stage80-gateway-fixture button').click()
    fixture=page.locator('.standalone-remote-library[open]')
    try:
        fixture.get_by_text(re.compile(r'^(연결 프로필 관리|Manage connection profiles)$')).click()
        rows=fixture.locator('[data-remote-connection-list] [data-remote-profile-select]')
        assert rows.count()>=2
        fixture.locator('[data-remote-profile-select="80808080-8080-4080-8080-808080808081"]').click()
        assert fixture.locator('[data-remote-endpoint]').input_value()=='https://fixture.invalid/gateway1/'
        fixture.locator('[data-remote-advanced]>summary').click()
        checkbox=fixture.locator('[data-remote-snapshot-range]')
        assert checkbox.is_visible() and not checkbox.is_checked()
        checkbox.check()
        enter_text(fixture.locator('[data-remote-user]'),'reader')
        enter_text(fixture.locator('[data-remote-secret]'),'fixture-pass')
        page.once('dialog',lambda d:d.accept())
        fixture.get_by_role('button',name=re.compile(r'^(연결|Connect)$')).click()
        wait_condition(page,'document.querySelector(".standalone-remote-library")?.dataset.remoteState === "browse"',timeout=15000)
        assert 'Stage80 Gateway 1' in fixture.locator('.standalone-remote-connection-info').text_content()
        assert fixture.locator('[data-remote-secret]').input_value()==''
        fixture.locator('[data-remote-entry-menu]').wait_for(timeout=15000)
        fixture.locator('[data-remote-snapshot-status]').click()
        wait_condition(page,'document.querySelector(".standalone-remote-library [role=status]")?.textContent.includes("TTL 900s")',timeout=15000)
        fixture.locator('[data-remote-entry-menu]').click()
        fixture.locator('[data-unified-action=range]').click()
        fixture.wait_for(state='detached',timeout=15000)
        assert page.evaluate('async()=>await (await window.__stage80.resource.readRange(0,5)).text()')=='hello'
        page.evaluate('()=>{window.__stage80.release();window.__stage80.release();}')
        wait_condition(page,'window.__stage80.calls.includes("DELETE")',timeout=10000)
        result=page.evaluate('()=>({calls:window.__stage80.calls,closed:window.__stage80.resource.closed})')
        assert result=={'calls':['PROPFIND','GET','POST','GET','DELETE'],'closed':True},result
        # The recent item contains a content token, not the lease ID or credentials.
        assert page.evaluate('''async base=>{const {createProfileStore}=await import(base+'remote-profiles.mjs'),r=createProfileStore().load().recent.find(x=>x.profileId===window.__stage80.ids[1]);return !!r&&r.mode==='range'&&/^[a-f0-9]{64}$/.test(r.token)&&!JSON.stringify(r).includes('fixture-pass')&&!JSON.stringify(r).includes('a'.repeat(48));}''',base)
        return {'fixtureOnly':True,'profileSwitch':True,'optIn':True,'leaseRelease':True,'recentToken':True}
    finally:
        page.evaluate('''async base=>{const s=window.__stage80;if(!s)return;s.release?.();const {createProfileStore}=await import(base+'remote-profiles.mjs');for(const id of s.ids)createProfileStore().remove(id);document.querySelector('#stage80-gateway-fixture')?.remove();delete window.__stage80;}''',base)
