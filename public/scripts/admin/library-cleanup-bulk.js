(function(global){
  'use strict';
  var current=null, timer=0, busy=false, requestError='', revision=0, pollController=null, refreshedJob='';
  function target(id){return document.getElementById(id);}
  function setDisabled(id,value){var node=target(id),next=!!value;if(node&&node.disabled!==next)node.disabled=next;}
  function active(){return current&&['verifying','applying'].indexOf(current.status)>=0;}
  function render(){
    var box=target('library-cleanup-bulk-status');if(!box)return;
    var names={idle:'작업 없음',verifying:'전체 내용 검증 중',ready:'검증 완료 · 실행 대기',applying:'휴지통 이동 중',completed:'정리 완료',cancelled:'작업 중지됨',failed:'작업 실패',interrupted:'재시작 복구 · 재검증 필요'};
    if(current?.policy==='grouped'){names.verifying='파일 상태 확인';names.ready='실행 대기';}
    var summary=(current?(names[current.status]||current.status)+' · 확인 '+(current.checked||0)+' / '+(current.total||0)+'개 · 검증 통과 '+(current.readyCount||0)+'개 · 휴지통 '+(current.movedCount||0)+'개 · 건너뜀 '+(current.skippedCount||0)+'개'+(current.displayOnlyGroupCount?' · 검토 전용 묶음 '+current.displayOnlyGroupCount+'개':'')+(current.error?' · '+current.error:'')+(current.currentPath?' · '+current.currentPath:''):'판정 미리보기 후 전체 내용 검증을 실행하세요.')+(requestError?' · '+requestError:'');
    if(box.textContent!==summary)box.textContent=summary;
    setDisabled('library-cleanup-bulk-verify',busy||active());
    var policy=target('library-cleanup-policy')?.value||'verified';
    var selected=[];if(target('library-cleanup-duplicates')?.checked)selected.push('duplicate-copy');if(target('library-cleanup-superseded')?.checked)selected.push('superseded');if(policy==='grouped'&&target('library-cleanup-alternate')?.checked)selected.push('alternate-edition');
    var matches=current&&(current.policy||'verified')===policy&&JSON.stringify((current.relations||[]).slice().sort())===JSON.stringify(selected.sort());
    setDisabled('library-cleanup-bulk-apply',busy||!current||current.status!=='ready'||!current.readyCount||!matches);
    ['library-cleanup-policy','library-cleanup-duplicates','library-cleanup-superseded','library-cleanup-alternate'].forEach(function(id){setDisabled(id,busy||active());});
    setDisabled('library-cleanup-bulk-cancel',busy||!current||(!active()&&current.status!=='ready'&&current.status!=='interrupted'));
    setDisabled('library-cleanup-bulk-report',!current||current.status==='idle');
    var list=target('library-cleanup-bulk-results');
    var rows=(current?.results||[]).slice(-20).map(function(item){
      var label=item.status==='trashed'?'휴지통 이동':item.status==='verified'?(current.policy==='grouped'?'파일 상태 확인':'검증 통과'):'건너뜀';
      return label+' · '+item.path+(item.reason?' · '+item.reason:'');
    });
    if(list.children.length===rows.length && rows.every(function(text,index){return list.children[index].textContent===text;}))return;
    list.replaceChildren(...rows.map(function(text){
      var row=document.createElement('p');row.className='small';row.textContent=text;return row;
    }));
  }
  function bind(ctx,options){
    options=options||{};
    if(!target('library-cleanup-bulk-verify'))return;
    var panel=target('library-cleanup-bulk-verify').closest?.('[data-admin-section]');
    var paused=false, failures=0;
    function stopPoll(){clearTimeout(timer);timer=0;if(pollController)pollController.abort();pollController=null;}
    function canPoll(){return !paused&&!busy&&!panel?.hidden&&document.visibilityState!=='hidden'&&navigator.onLine!==false;}
    function schedule(){
      clearTimeout(timer);
      if(canPoll()&&active())timer=setTimeout(poll,Math.min(15000,1500*2**Math.min(failures,4)));
    }
    function accept(data){
      var restore=!current&&data.policy==='grouped'&&['verifying','applying','ready','interrupted'].indexOf(data.status)>=0;
      current=data;requestError='';
      if(restore){target('library-cleanup-policy').value='grouped';[['library-cleanup-duplicates','duplicate-copy'],['library-cleanup-superseded','superseded'],['library-cleanup-alternate','alternate-edition']].forEach(function(pair){target(pair[0]).checked=(data.relations||[]).indexOf(pair[1])>=0;});}
      render();if(restore)target('library-cleanup-policy').dispatchEvent(new Event('change'));
      var changedFiles=data.movedCount>0||(data.results||[]).some(function(item){return item.status==='recovery-required';});
      if(data.id&&changedFiles&&['completed','cancelled','failed','interrupted'].indexOf(data.status)>=0&&refreshedJob!==data.id){
        refreshedJob=data.id;
        if(options.onComplete)Promise.resolve().then(function(){return options.onComplete(data);}).catch(function(){});
      }
    }
    function poll(){
      if(!canPoll()||pollController)return Promise.resolve();
      clearTimeout(timer);timer=0;
      var controller=new AbortController(),expected=revision,retry=true;pollController=controller;
      return ctx.jf('/api/admin/library-cleanup/bulk/status',{signal:controller.signal,timeoutMs:10000}).then(function(data){
        if(controller.signal.aborted||expected!==revision)return;
        failures=0;accept(data);
      }).catch(function(error){
        if(controller.signal.aborted||expected!==revision)return;
        var status=Number(error?.status)||0;
        retry=!status||status===429||status>=500;
        if(retry)failures++;
        requestError=retry&&active()?'진행 상태를 확인하지 못했습니다. 자동으로 다시 확인합니다.':'진행 상태를 확인하지 못했습니다. 상태 새로고침을 눌러 확인하세요.';
        render();
      })
        .finally(function(){if(pollController===controller){pollController=null;if(retry)schedule();}});
    }
    function action(name,body){
      stopPoll();revision++;busy=true;failures=0;requestError='';render();
      return ctx.jf('/api/admin/library-cleanup/bulk/'+name,{method:'POST',body:JSON.stringify(body)}).then(function(data){accept(data);return data;})
        .catch(function(e){requestError=String(e.message||e.error||e);throw e;}).finally(function(){busy=false;render();schedule();});
    }
    target('library-cleanup-bulk-verify').addEventListener('click',function(){
      if(current&&current.status==='interrupted'){action('resume',{jobId:current.id}).catch(function(){});return;}
      var hashNode=target('library-cleanup-plan-hash'),hash=hashNode.title;
      if(!/^[a-f0-9]{64}$/.test(hash)){target('library-cleanup-bulk-status').textContent='먼저 판정 미리보기를 실행하세요.';return;}
      var relations=[];if(target('library-cleanup-duplicates').checked)relations.push('duplicate-copy');if(target('library-cleanup-superseded').checked)relations.push('superseded');
      if(target('library-cleanup-policy')?.value==='grouped'&&target('library-cleanup-alternate').checked)relations.push('alternate-edition');
      action('preview',{planHash:hash,verificationHash:hashNode.dataset.verificationHash||undefined,groupedHash:hashNode.dataset.groupedHash||undefined,relations:relations,policy:target('library-cleanup-policy')?.value==='grouped'?'grouped':'verified'}).catch(function(){});
    });
    target('library-cleanup-bulk-apply').addEventListener('click',function(){
      if(busy||!current||current.status!=='ready')return;var id=current.id,count=current.readyCount;
      var confirm=global.AdminDialogs&&global.AdminDialogs.confirm;
      if(!confirm)return;
      stopPoll();revision++;busy=true;render();
      Promise.resolve().then(function(){return confirm({title:'검증된 중복·이전본 정리',message:current.policy==='grouped'?count+'개 파일 · '+'내용이 다른 판본도 포함됩니다. 대표 파일은 유지합니다.':count+'개 파일을 서버 휴지통으로 이동합니다. 대표 파일은 유지하며 휴지통에서 복원할 수 있습니다. 다른 판본·내용 미검증 파일은 이동하지 않습니다.',confirmLabel:'휴지통으로 이동',danger:true,returnFocus:target('library-cleanup-bulk-apply')});})
        .then(function(ok){if(ok)return action('apply',{jobId:id,confirmGrouped:current.policy==='grouped'});})
        .catch(function(e){requestError=String(e.message||e.error||e);})
        .finally(function(){busy=false;render();schedule();});
    });
    ['library-cleanup-policy','library-cleanup-duplicates','library-cleanup-superseded','library-cleanup-alternate'].forEach(function(id){target(id)?.addEventListener('change',render);});
    target('library-cleanup-bulk-cancel').addEventListener('click',function(){if(current)action('cancel',{jobId:current.id}).catch(function(){});});
    target('library-cleanup-bulk-refresh').addEventListener('click',poll);
    target('library-cleanup-bulk-report').addEventListener('click',function(){ctx.jf('/api/admin/library-cleanup/bulk/report').then(function(data){var blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='txt-reader-cleanup-report.json';a.click();setTimeout(function(){URL.revokeObjectURL(url);},1000);}).catch(function(e){target('library-cleanup-bulk-status').textContent='결과 다운로드 실패: '+String(e.message||e);});});
    function syncVisibility(){if(canPoll())poll();else stopPoll();}
    panel?.addEventListener('admin-section-visibilitychange',syncVisibility);
    global.addEventListener('pagehide',function(){paused=true;stopPoll();});
    global.addEventListener('pageshow',function(){if(paused){paused=false;poll();}});
    global.addEventListener('offline',stopPoll);
    global.addEventListener('online',poll);
    global.addEventListener('txt-reader:server-reconnected',poll);
    document.addEventListener('visibilitychange',syncVisibility);
    poll();
  }
  global.AdminLibraryCleanupBulk={bind:bind};
})(window);
