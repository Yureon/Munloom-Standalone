// Only the static target loads this adapter. No server API or telemetry transport.
(() => {
  const base = __BASE_JSON__;
  const allowed = new Set(__FILES_JSON__.map(file => base + file));
  const nativeFetch = window.fetch.bind(window);
  window.__MUNLOOM_STANDALONE__ = true;
  window.fetch = (input, init) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : input, location.href);
    const method = String(init?.method || request?.method || 'GET').toUpperCase();
    if (url.protocol === 'blob:' && url.origin === location.origin && method === 'GET') return nativeFetch(input, init);
    if (url.origin !== location.origin || !allowed.has(url.pathname) || !['GET','HEAD'].includes(method)) {
      return Promise.reject(new TypeError('Standalone: remote or server API request unavailable'));
    }
    return nativeFetch(input, {...init, credentials:'omit', redirect:'error'});
  };
  const validBearer=(bearer,username,password)=>typeof bearer==='string'&&bearer.length<=4096&&(!bearer||(!username&&!password&&/^[A-Za-z0-9._~+\/-]+=*$/.test(bearer)));
  const setAuth=(headers,username,password,bearer)=>{if(bearer){headers.set('Authorization','Bearer '+bearer);return;}if(username||password){const bytes=new TextEncoder().encode(username+':'+password);headers.set('Authorization','Basic '+btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')));}};
  // Explicit optional backup transport only. Ordinary app requests still use
  // the local allowlist; no cookies, redirects, URL credentials or telemetry.
  Object.defineProperty(window,'__munloomBackupTransfer',{value:async ({url,method,s3=null,username='',password='',bearer='',body,signal})=>{
    const target=new URL(url);
    if(target.protocol!=='https:'||target.origin===location.origin||target.username||target.password||target.search||target.hash||!target.pathname.endsWith('.txtreader-backup')||!['GET','PUT'].includes(method)||method==='GET'&&body||method==='PUT'&&(!(body instanceof Blob)||body.size>128*1024**2)||typeof username!=='string'||typeof password!=='string'||username.length>1024||password.length>4096||username.includes(':')||!validBearer(bearer,username,password))return Promise.reject(new TypeError('Invalid backup transfer'));
    let headers=new Headers();if(s3&&(username||password||bearer))throw new TypeError('Mixed storage credentials');if(!s3)setAuth(headers,username,password,bearer);
    if(method==='PUT'){headers.set('Content-Type','application/octet-stream');headers.set('If-None-Match','*');}
    if(s3)headers=await (await import(base+'s3-storage.mjs')).signS3({url,method,headers,body,credentials:s3,origin:location.origin,signal});
    return nativeFetch(target.href,{method,headers,body,signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  },writable:false,configurable:false});
  // Split backup objects are immutable, with a distinct explicit transport.
  Object.defineProperty(window,'__munloomSplitTransfer',{value:async ({url,method,s3=null,username='',password='',bearer='',body,signal})=>{
    const target=new URL(url),name=target.pathname.split('/').at(-1),isManifest=/^[a-f0-9]{64}\.munloom-set$/.test(name),isPart=/^[a-f0-9]{64}\.[0-9]{4}\.munloom-part$/.test(name),maxBytes=(isManifest?2:128)*1024**2+128;
    if(target.protocol!=='https:'||target.origin===location.origin||target.href!==url||target.username||target.password||target.search||target.hash||target.pathname.split('/').slice(1).some(s=>!s||/[\\/\x00-\x1f\x7f]/.test(decodeURIComponent(s)))||!isManifest&&!isPart||!['GET','PUT'].includes(method)||method==='GET'&&body||method==='PUT'&&(!(body instanceof Blob)||body.size<=0||body.size>maxBytes)||typeof username!=='string'||typeof password!=='string'||username.length>1024||password.length>4096||username.includes(':')||!validBearer(bearer,username,password))throw new TypeError('Invalid split backup transfer');
    let headers=new Headers();if(s3&&(username||password||bearer))throw new TypeError('Mixed storage credentials');if(!s3)setAuth(headers,username,password,bearer);
    if(method==='PUT'){headers.set('Content-Type','application/octet-stream');headers.set('If-None-Match','*');}
    if(s3)headers=await (await import(base+'s3-storage.mjs')).signS3({url,method,headers,body,credentials:s3,origin:location.origin,signal});
    return nativeFetch(target.href,{method,headers,body,signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  },writable:false,configurable:false});
  // Separate opt-in portable transport: only explicit peer snapshot URLs.
  Object.defineProperty(window,'__munloomPortableTransfer',{value:async ({url,method,s3=null,username='',password='',bearer='',etag=null,body,signal})=>{
    const target=new URL(url),validTag=etag===null||typeof etag==='string'&&/^"[\x21\x23-\x7e]{1,256}"$/.test(etag);
    if(target.protocol!=='https:'||target.origin===location.origin||target.username||target.password||target.search||target.hash||!target.pathname.endsWith('.munloom-portable')||!['GET','PUT'].includes(method)||!validTag||method==='GET'&&body||method==='PUT'&&(!(body instanceof Blob)||body.size>64*1024**2)||typeof username!=='string'||typeof password!=='string'||username.length>1024||password.length>4096||username.includes(':')||!validBearer(bearer,username,password))return Promise.reject(new TypeError('Invalid portable snapshot transfer'));
    let headers=new Headers();if(s3&&(username||password||bearer))throw new TypeError('Mixed storage credentials');if(!s3)setAuth(headers,username,password,bearer);
    if(method==='GET'&&etag)headers.set('If-None-Match',etag);
    if(method==='PUT'){headers.set('Content-Type','application/octet-stream');headers.set(etag?'If-Match':'If-None-Match',etag||'*');}
    if(s3)headers=await (await import(base+'s3-storage.mjs')).signS3({url,method,headers,body,credentials:s3,origin:location.origin,signal});
    return nativeFetch(target.href,{method,headers,body,signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  },writable:false,configurable:false});
  Object.defineProperty(window,'__munloomReadingTransfer',{value:async ({url,method,s3=null,username='',password='',bearer='',etag=null,body,signal})=>{
    const target=new URL(url),validTag=etag===null||typeof etag==='string'&&/^"[\x21\x23-\x7e]{1,256}"$/.test(etag);
    if(target.protocol!=='https:'||target.origin===location.origin||target.username||target.password||target.search||target.hash||!target.pathname.endsWith('.munloom-reading')||!['GET','PUT'].includes(method)||!validTag||method==='GET'&&body||method==='PUT'&&(!(body instanceof Blob)||body.size>2*1024**2)||typeof username!=='string'||typeof password!=='string'||username.length>1024||password.length>4096||username.includes(':')||!validBearer(bearer,username,password))return Promise.reject(new TypeError('Invalid reading state transfer'));
    let headers=new Headers();if(s3&&(username||password||bearer))throw new TypeError('Mixed storage credentials');if(!s3)setAuth(headers,username,password,bearer);
    if(method==='GET'&&etag)headers.set('If-None-Match',etag);
    if(method==='PUT'){headers.set('Content-Type','application/octet-stream');headers.set(etag?'If-Match':'If-None-Match',etag||'*');}
    if(s3)headers=await (await import(base+'s3-storage.mjs')).signS3({url,method,headers,body,credentials:s3,origin:location.origin,signal});
    return nativeFetch(target.href,{method,headers,body,signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  },writable:false,configurable:false});
  Object.defineProperty(window,'__munloomProfileTransfer',{value:async ({url,method,s3=null,username='',password='',bearer='',etag=null,body,signal})=>{
    const target=new URL(url),validTag=etag===null||typeof etag==='string'&&/^"[\x21\x23-\x7e]{1,256}"$/.test(etag);
    if(target.protocol!=='https:'||target.origin===location.origin||target.username||target.password||target.search||target.hash||!target.pathname.endsWith('.munloom-profile-sync')||!['GET','PUT'].includes(method)||!validTag||method==='GET'&&body||method==='PUT'&&(!(body instanceof Blob)||body.size>2*1024**2)||typeof username!=='string'||typeof password!=='string'||username.length>1024||password.length>4096||username.includes(':')||!validBearer(bearer,username,password))return Promise.reject(new TypeError('Invalid profile state transfer'));
    if(method==='PUT'&&(body.size<=64||await body.slice(0,20).text()!=='MUNLOOM-ENCRYPTED/1\n'))throw new TypeError('Encrypted connection snapshot required');
    let headers=new Headers();if(s3&&(username||password||bearer))throw new TypeError('Mixed storage credentials');if(!s3)setAuth(headers,username,password,bearer);
    if(method==='GET'&&etag)headers.set('If-None-Match',etag);
    if(method==='PUT'){headers.set('Content-Type','application/octet-stream');headers.set(etag?'If-Match':'If-None-Match',etag||'*');}
    if(s3)headers=await (await import(base+'s3-storage.mjs')).signS3({url,method,headers,body,credentials:s3,origin:location.origin,signal});
    return nativeFetch(target.href,{method,headers,body,signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  },writable:false,configurable:false});
  Object.defineProperty(window,'__munloomMetadataTransfer',{value:async ({url,method,s3=null,username='',password='',bearer='',etag=null,body,signal})=>{
    const target=new URL(url),validTag=etag===null||typeof etag==='string'&&/^"[\x21\x23-\x7e]{1,256}"$/.test(etag);
    if(target.protocol!=='https:'||target.origin===location.origin||target.username||target.password||target.search||target.hash||!target.pathname.endsWith('.munloom-metadata')||!['GET','PUT'].includes(method)||!validTag||method==='GET'&&body||method==='PUT'&&(!(body instanceof Blob)||body.size>32*1024**2)||typeof username!=='string'||typeof password!=='string'||username.length>1024||password.length>4096||username.includes(':')||!validBearer(bearer,username,password))return Promise.reject(new TypeError('Invalid metadata transfer'));
    if(method==='PUT'&&(body.size<=64||await body.slice(0,20).text()!=='MUNLOOM-ENCRYPTED/1\n'))throw new TypeError('Encrypted metadata snapshot required');
    let headers=new Headers();if(s3&&(username||password||bearer))throw new TypeError('Mixed storage credentials');if(!s3)setAuth(headers,username,password,bearer);
    if(method==='GET'&&etag)headers.set('If-None-Match',etag);
    if(method==='PUT'){headers.set('Content-Type','application/octet-stream');headers.set(etag?'If-Match':'If-None-Match',etag||'*');}
    if(s3)headers=await (await import(base+'s3-storage.mjs')).signS3({url,method,headers,body,credentials:s3,origin:location.origin,signal});
    return nativeFetch(target.href,{method,headers,body,signal,mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'});
  },writable:false,configurable:false});
  Object.defineProperty(window,'__munloomBoxSync',{value:async config=>(await import(base+'box-snapshot.mjs')).createBoxSnapshotAdapter(config,nativeFetch),writable:false,configurable:false});
  Object.defineProperty(window,'__munloomDropboxSync',{value:async config=>(await import(base+'dropbox-snapshot.mjs')).createDropboxSnapshotAdapter(config,nativeFetch),writable:false,configurable:false});
  Object.defineProperty(window,'__munloomCloudSplit',{value:async config=>(await import(base+'cloud-split.mjs')).createCloudSplitAdapter(config,nativeFetch),writable:false,configurable:false});
  Object.defineProperty(window,'__munloomCloudTransfer',{value:async args=>(await import(base+'cloud-storage.mjs')).cloudTransfer(args,nativeFetch),writable:false,configurable:false});
  Object.defineProperty(window,'__munloomRemoteLibrary',{value:async config=>{
    const {createRemoteLibrary}=await import(base+'remote-library.mjs');
    const {provider,endpoint,prefix,credentials,identityScope}=config;
    if(provider==='box')return (await import(base+'box-library.mjs')).createBoxLibrary({credentials,identityScope},nativeFetch);
    if(provider==='dropbox')return (await import(base+'dropbox-library.mjs')).createDropboxLibrary({credentials,identityScope},nativeFetch);
    if(['google','onedrive'].includes(provider)){if(provider==='google'&&!Array.isArray(credentials?.pickedIds))throw Error('Select Google Drive files in Google Picker');return (await import(base+'cloud-library.mjs')).createCloudLibrary({provider,credentials,identityScope},nativeFetch);}
    return createRemoteLibrary({provider,endpoint,prefix,credentials,identityScope,origin:location.origin},nativeFetch);
  },writable:false,configurable:false});
  Object.defineProperty(window,'__munloomDropboxToken',{value:async args=>{const {exchangeDropboxCode}=await import(base+'dropbox-oauth.mjs');return exchangeDropboxCode(args,nativeFetch);},writable:false,configurable:false});
  Object.defineProperty(window,'__munloomMicrosoftToken',{value:async args=>{
    const {exchangeMicrosoftCode}=await import(base+'microsoft-oauth.mjs');
    return exchangeMicrosoftCode(args,nativeFetch,{returnGrant:args.returnGrant===true});
  },writable:false,configurable:false});
  if ('serviceWorker' in navigator && isSecureContext) {
    const dataset=document.documentElement.dataset;
    dataset.standaloneWorkerState='registering';
    navigator.serviceWorker.addEventListener('message',event=>{
      const value=event.data;if(value?.type!=='MUNLOOM_STATIC_INSTALL')return;
      if(event.source?.scriptURL!==new URL(base+'sw.js',location.origin).href)return;
      dataset.standaloneInstallPhase=String(value.phase||'').slice(0,40);
      dataset.standaloneInstallReason=String(value.reason||'').slice(0,200);
      dataset.standaloneInstallPath=String(value.path||'').slice(0,200);
    });
    navigator.serviceWorker.register(base+'sw.js',{scope:base,updateViaCache:'none'}).then(reg => {
      const notify = () => dataset.standaloneUpdate = 'ready';
      const observe=worker=>{
        if(!worker)return;
        const update=()=>{
          dataset.standaloneWorkerState=worker.state;
          if(worker.state==='redundant'&&!navigator.serviceWorker.controller&&!reg.active)dataset.standaloneCacheError='true';
          if(worker.state==='installed'&&navigator.serviceWorker.controller)notify();
          if(worker.state==='activated')delete dataset.standaloneCacheError;
        };
        worker.addEventListener('statechange',update);update();
      };
      dataset.standaloneWorkerState='registered';
      observe(reg.installing||reg.waiting||reg.active);
      if(reg.waiting && navigator.serviceWorker.controller) notify();
      reg.addEventListener('updatefound',()=>observe(reg.installing));
    }).catch(error=>{dataset.standaloneWorkerState='registration-failed';dataset.standaloneCacheError='true';console.warn('Offline preparation failed',error);});
  }else if(typeof document!=='undefined')document.documentElement.dataset.standaloneWorkerState='unavailable';
})();
