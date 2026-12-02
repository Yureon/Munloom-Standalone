(function(global){
  'use strict';
  var PASS = 'v417-admin-users-core-split-pass';
  function $(id){ return document.getElementById(id); }
  function esc(v){ return String(v == null ? '' : v).replace(/[&<>"']/g, function(c){ return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]; }); }
  function lines(v){ return String(v || '').split(/\r?\n/).map(function(x){ return x.trim(); }).filter(Boolean); }
  function uniq(a){ var seen = {}, out = []; (a || []).forEach(function(v){ v = String(v || '').trim(); if (v && !seen[v]) { seen[v] = 1; out.push(v); } }); return out.sort(); }
  function uiLocale(){ var code=String(document.documentElement.lang || 'ko').replace(/_/g,'-'); try { return Intl.getCanonicalLocales(code)[0] || 'en-US'; } catch(_error){return 'en-US';} }
  function createJsonApi(){
    var csrfToken = '';
    async function performJson(url,opt){
      var init=Object.assign({},opt,{credentials:'same-origin'});
      init.headers=Object.assign({'Content-Type':'application/json','Accept':'application/json'},opt.headers||{});
      var language='ko';try{language=document.documentElement.dataset.siteLanguage||localStorage.getItem('txtReaderSiteLanguageResolved')||navigator.language||'ko';}catch(_error){}
      init.headers['X-Txt-Reader-Site-Language']=String(language).slice(0,48);
      if(csrfToken&&!/^(GET|HEAD)$/i.test(opt.method||'GET'))init.headers['X-CSRF-Token']=csrfToken;
      var response=await fetch(url,init),data;
      try{data=await response.json();}catch(_error){if(response.status===204&&response.ok)return {};throw Object.assign(new Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_JSON_RESPONSE',status:response.status});}
      if(!data||typeof data!=='object'||Array.isArray(data))throw Object.assign(new Error('서버 응답 형식이 올바르지 않습니다.'),{code:'INVALID_JSON_RESPONSE',status:response.status});
      if(!response.ok&&response.status===403&&data.error==='csrf blocked'&&!/^(GET|HEAD)$/i.test(opt.method||'GET')&&!opt._csrfRetried){
        csrfToken='';await refreshCsrf({signal:opt.signal});return performJson(url,Object.assign({},opt,{_csrfRetried:true}));
      }
      if(!response.ok){var error=new Error(data.message||data.error||String(response.status));Object.assign(error,data,{data:data,status:response.status,code:data.error||'HTTP_ERROR'});var retry=response.headers&&response.headers.get('Retry-After');error.retryAfterSeconds=Math.max(0,Number(retry)||(Date.parse(retry)-Date.now())/1000||0);throw error;}
      if(data.csrfToken)csrfToken=data.csrfToken;return data;
    }
    function fetchJson(url,opt){
      opt=Object.assign({},opt||{});var parent=opt.signal,controller=new AbortController(),timer,abort;
      var limit=Math.max(20,Math.min(180000,Number(opt.timeoutMs)||30000));
      return new Promise(function(resolve,reject){
        abort=function(){var error=parent.reason||Object.assign(new Error('취소됨'),{name:'AbortError'});controller.abort(error);reject(error);};
        if(parent&&parent.aborted){abort();return;}
        if(parent)parent.addEventListener('abort',abort,{once:true});
        timer=setTimeout(function(){var error=Object.assign(new Error('서버 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.'),{name:'TimeoutError',code:'REQUEST_TIMEOUT'});controller.abort(error);reject(error);},limit);
        performJson(url,Object.assign({},opt,{signal:controller.signal})).then(resolve,reject);
      }).finally(function(){clearTimeout(timer);if(parent)parent.removeEventListener('abort',abort);});
    }
    function refreshCsrf(opt){return fetchJson('/api/csrf',opt).then(function(data){csrfToken=data.csrfToken||csrfToken;return data;});}
    return { fetchJson:fetchJson, refreshCsrf:refreshCsrf };
  }
  global.AdminUsersCore = { PASS:PASS, $:$, esc:esc, lines:lines, uniq:uniq, uiLocale:uiLocale, createJsonApi:createJsonApi };
})(window);
