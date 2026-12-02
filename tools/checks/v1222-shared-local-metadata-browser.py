#!/usr/bin/env python3
"""Opt-in real Chromium IndexedDB v2→v3 qualification on isolated fixture origin.
Does not access production browser storage. Requires Playwright and Chromium.
Fails (not skipped) if browser policy prevents navigation.
"""
import json, os, shutil, sys
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parents[2]
public=root/'public'
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
        page=browser.new_page()
        def route(r):
            u=urlsplit(r.request.url)
            if u.hostname!='local-metadata.test': r.abort();return
            if u.path=='/': r.fulfill(status=200,content_type='text/html',body='<html><body></body></html>');return
            f=(public/unquote(u.path).lstrip('/')).resolve()
            if public not in f.parents or not f.is_file():r.abort();return
            r.fulfill(status=200,content_type='application/javascript' if f.suffix in ('.js','.mjs') else 'text/plain',body=f.read_bytes())
        page.route('**/*',route)
        page.goto('https://local-metadata.test/')
        out=page.evaluate('''async()=>{
          const name='txt-reader-device-library', check=(v,msg)=>{if(!v)throw Error(msg)}, req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}), open=(version,upgrade)=>{const r=indexedDB.open(name,version);r.onupgradeneeded=()=>upgrade?.(r.result);return req(r)}, txDone=tx=>new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(tx.error)});
          const meta={title:'Shared',author:'Original',description:'Long synopsis '.repeat(400),unknown:{preserve:['a',2]}};
          const old=await open(2,db=>{for(const s of ['books','texts','state','segments','manifests','stages'])db.createObjectStore(s,{keyPath:s==='segments'?'key':'id'})});
          const seed=old.transaction(['books','texts','state'],'readwrite'),seedDone=txDone(seed);
          seed.objectStore('books').put({id:'legacy',title:'Legacy',hasLocalMetadata:true,metadataVersion:5,chars:11});
          seed.objectStore('texts').put({id:'legacy',text:'Legacy text'});
          seed.objectStore('texts').put({id:'metadata:legacy',metadata:meta});
          seed.objectStore('state').put({id:'last-change',marker:'legacy-test'});await seedDone;
          const store=await import('/scripts/rebuild/local/library-store.mjs');
          const blocked=await store.getLocalBook('legacy').then(()=>false,()=>true);check(blocked,'blocked upgrade should reject');old.close();
          const oldAgain=await open(2);check(oldAgain.version===2,'abandoned upgrade changed version');oldAgain.close();
          const original=await store.getLocalBook('legacy');check(original.metadata.author==='Original','legacy metadata unreadable');
          check(await store.getLocalText('legacy')==='Legacy text','legacy content changed');
          const inspect=await open(3),rows=async()=>{const tx=inspect.transaction('texts','readonly');return req(tx.objectStore('texts').getAll())},shared=async()=>(await rows()).filter(r=>r.id.startsWith('metadata-shared:'));
          const batch=await store.compactLocalMetadataBatch({limit:1});check(batch.migrated===1&&batch.visited===1,'bounded compaction');
          check((await store.getLocalBook('legacy')).metadataVersion===5,'logical metadata version changed');
          const state=await req(inspect.transaction('state').objectStore('state').get('last-change'));check(state.marker==='legacy-test','journal changed during compaction');
          const unusual={...meta,unknown:{optional:undefined,date:new Date('2020-01-01'),minusZero:-0}};
          const oddTx=inspect.transaction(['books','texts'],'readwrite'),oddDone=txDone(oddTx);
          oddTx.objectStore('books').put({id:'odd',title:'Odd legacy',hasLocalMetadata:true,metadataVersion:2});oddTx.objectStore('texts').put({id:'metadata:odd',metadata:unusual});await oddDone;
          const skip=await store.compactLocalMetadataBatch({limit:32});check(skip.migrated===0,'non-JSON legacy metadata converted');
          const odd=await req(inspect.transaction('texts').objectStore('texts').get('metadata:odd'));check(!odd.sharedKey&&Object.hasOwn(odd.metadata.unknown,'optional')&&odd.metadata.unknown.date instanceof Date&&Object.is(odd.metadata.unknown.minusZero,-0),'non-JSON legacy metadata lost');
          const canceled=new AbortController();canceled.abort();check(await store.compactLocalMetadataBatch({signal:canceled.signal}).then(()=>false,e=>e.name==='AbortError'),'canceled compaction');
          const a=await store.importLocalFile(new File(['Unique A'],'a.txt'),'utf-8',{metadata:meta});
          const b=await store.importLocalFile(new File(['Unique B'],'b.txt'),'utf-8',{metadata:meta});
          check((await shared()).length===1&&(await shared())[0].refs===3,'sharing/refcount');
          const before=(await store.getLocalBook(a.book.id)).metadataVersion;
          check(before===0&&a.book.metadataVersion===0&&b.book.metadataVersion===0,'fresh import version not initialized');
          check(await store.updateLocalBookMetadata(a.book.id,{author:'Undefined token'},{expectedVersion:undefined}).then(()=>false,e=>e.message.includes('다른 창에서')),'undefined guard accepted');
          await store.updateLocalBookMetadata(a.book.id,{author:'Edited'},{expectedVersion:before});
          check((await shared()).length===2,'COW payload count');check((await store.getLocalBook(b.book.id)).author==='Original','other work mutated');
          check((await store.getLocalBook(a.book.id)).metadata.unknown.preserve[1]===2,'unknown field lost');
          check(await store.updateLocalBookMetadata(a.book.id,{author:'Stale'},{expectedVersion:before}).then(()=>false,e=>e.message.includes('다른 창에서')),'stale edit allowed');
          const edited=await store.getLocalBook(a.book.id);check(edited.author==='Edited'&&edited.metadataVersion===before+1,'stale edit changed metadata');
          check((await shared()).length===2,'stale edit changed shared payloads');
          // True concurrent readwrite transactions must serialize the guard.
          const competing=await Promise.allSettled([store.updateLocalBookMetadata(a.book.id,{author:'Concurrent 1'},{expectedVersion:edited.metadataVersion}),store.updateLocalBookMetadata(a.book.id,{author:'Concurrent 2'},{expectedVersion:edited.metadataVersion})]);
          check(competing.filter(r=>r.status==='fulfilled').length===1&&competing.filter(r=>r.status==='rejected'&&r.reason.message.includes('다른 창에서')).length===1,'concurrent guard failed');
          check((await store.getLocalBook(a.book.id)).metadataVersion===edited.metadataVersion+1,'concurrent version changed twice');
          await store.deleteLocalBook(a.book.id);await store.deleteLocalBook(b.book.id);await store.deleteLocalBook('legacy');check((await shared()).length===0,'orphan payload');
          const legacyTx=inspect.transaction(['books','texts'],'readwrite'),legacyDone=txDone(legacyTx);
          legacyTx.objectStore('books').put({id:'legacy-no-version',title:'Unversioned',hasLocalMetadata:true});legacyTx.objectStore('texts').put({id:'metadata:legacy-no-version',metadata:meta});await legacyDone;
          const unversioned=await store.getLocalBook('legacy-no-version');check(unversioned.metadataVersion===0,'legacy initial version not exposed');
          await store.updateLocalBookMetadata('legacy-no-version',{author:'Legacy edited'},{expectedVersion:unversioned.metadataVersion});
          check(await store.updateLocalBookMetadata('legacy-no-version',{author:'Legacy stale'},{expectedVersion:0}).then(()=>false,e=>e.message.includes('다른 창에서')),'legacy stale edit allowed');
          await store.deleteLocalBook('legacy-no-version');check((await shared()).length===0,'legacy payload not released');
          const corrupt=await store.importLocalFile(new File(['Unique C'],'c.txt'),'utf-8',{metadata:meta});
          const bad=(await shared())[0],tx=inspect.transaction('texts','readwrite'),txWait=txDone(tx);tx.objectStore('texts').delete(bad.id);await txWait;
          check(await store.deleteLocalBook(corrupt.book.id).then(()=>false,()=>true),'corrupt deletion committed');check(!!await req(inspect.transaction('books').objectStore('books').get(corrupt.book.id)),'rollback lost book');
          check(await open(2).then(db=>{db.close();return false},e=>e.name==='VersionError'),'old client opened v3');inspect.close();
          return {blockedUpgrade:true,legacyRead:true,legacyText:true,compaction:true,copyOnWrite:true,lastRefReleased:true,corruptDeleteRollback:true,legacyVersionRejected:true,nonJsonPreserved:true,canceledCompaction:true,freshVersionZero:true,explicitUndefinedRejected:true,concurrentEditGuard:true,legacyVersionZero:true};
        }''')
        print(json.dumps({'fixtureOnly':True,'realIndexedDB':True,'result':out},ensure_ascii=False))
    finally: browser.close()
