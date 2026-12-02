(function(){
  'use strict';
  var failed=false,timer,localLibrary=location.pathname==='/local-library.html';
  function backHref(){
    if(location.pathname!=='/local-reader.html')return '/library.html';
    if(window.navigator?.onLine===false)return '/local-library.html';
    try{
      var here=new URL(location.href),from=here.searchParams.get('from');
      var params=here.searchParams,view=params.get('returnView'),local=params.get('returnLocal')==='1';
      if(from!=='server-library'){
        if(from&&from!=='library')return '/local-library.html';
        var previous=new URL(document.referrer);
        if(previous.origin!==here.origin||previous.pathname!=='/library.html')return '/local-library.html';
        view=previous.searchParams.get('view');local=previous.searchParams.get('local')==='1';
      }
      view=['files','explorer'].includes(view)?view:'shelf';
      return '/library.html?from=local-reader&view='+view+(view==='shelf'&&local?'&local=1':'');
    }catch(_){return '/local-library.html';}
  }
  function retryModuleLoad(){
    if(!['/site.html','/mobile.html'].includes(location.pathname)||window.navigator?.onLine===false
      ||document.visibilityState==='hidden')return false;
    var url=new URL(location.href);
    if(url.searchParams.has('reader_boot_retry'))return false;
    url.searchParams.set('reader_boot_retry','1');
    if(!url.searchParams.has('entry_reload'))url.searchParams.set('entry_reload','reader');
    location.replace(url.href);return true;
  }
  function clear(){clearTimeout(timer);var node=document.getElementById('reader-entry-recovery');if(node)node.remove();}
  function show(error,pending){
    if(failed&&pending)return;
    failed=!pending;clearTimeout(timer);
    if(!pending){
      var skeleton=document.getElementById('boot-skeleton');if(skeleton)skeleton.style.display='none';
      window.__TXT_READER_ENTRY_ERROR__=String(error&&error.message||error||'reader entry failed').slice(0,500);
    }
    var node=document.getElementById('reader-entry-recovery');
    if(node){if(pending||node.dataset.pending!=='true')return;node.remove();}
    node=document.createElement('section');node.id='reader-entry-recovery';node.setAttribute('role',pending?'status':'alert');
    if(pending)node.dataset.pending='true';
    var translate=window.__TXT_READER_TRANSLATE_ENTRY__ || (source=>source);
    var title=document.createElement('h2');title.textContent=translate(localLibrary?'로컬 서재':pending?'본문을 불러오는 중입니다.':'본문을 열지 못했습니다');
    var versionChanged=error?.code==='LOCAL_DB_VERSION_CHANGED'||error?.name==='VersionError';
    var message=document.createElement('p');message.textContent=translate(versionChanged?'페이지 버전이 변경되었습니다. 새로 열고 다시 준비해 주세요.':pending?'연결이 느립니다. 이 화면에서 계속 기다릴 수 있습니다.':localLibrary?'온라인에서 다시 열어 오프라인 앱 준비를 완료해 주세요.':'연결이 지연되었거나 불러오기에 실패했습니다. 다시 시도하거나 서재로 돌아갈 수 있습니다.');
    var retry=document.createElement('button');retry.type='button';retry.textContent=translate('다시 시도');retry.onclick=function(){location.reload();};
    var back=document.createElement('a');back.href=backHref();back.textContent=translate('서재로 돌아가기');
    back.onclick=function(){back.href=backHref();};
    var details=document.createElement('details'),summary=document.createElement('summary'),diagnostic=document.createElement('p');
    node.append(title,message);
    if(!pending){
      summary.textContent=translate('자세히 보기');diagnostic.textContent=translate(window.__TXT_READER_ENTRY_ERROR__);details.append(summary,diagnostic);
      node.append(details);
    }
    node.append(retry);if(!localLibrary)node.append(back);document.body.append(node);
    if(!pending)document.documentElement.removeAttribute('aria-busy');
  }
  window.__TXT_READER_ENTRY_FAILED__=show;
  window.addEventListener('error',function(event){
    var target=event.target;
    if(!window.__TXT_READER_REBUILD_BOOT_OK__&&target?.tagName==='SCRIPT'&&/\/rebuild\/(?:site|mobile|local\/(?:reader-entry|library-shell-entry))\.mjs(?:\?|$)/.test(target.src||'')){
      if(!retryModuleLoad())show('reader entry module unavailable');
    }
  },true);
  window.__TXT_READER_ENTRY_READY__=function(){if(!failed || localLibrary&&window.__TXT_READER_REBUILD_BOOT_OK__ || window.TxtReaderRebuild?.state?.loadedChunks?.size){failed=false;clear();}};
  timer=setTimeout(function(){if(!window.__TXT_READER_REBUILD_BOOT_OK__)show(null,true);},45000);
})();
