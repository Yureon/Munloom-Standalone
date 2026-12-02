export function installLibraryHeaderActions(app) {
  if(app.controlLayout)return ()=>{};
  const button=app.els.libraryHeaderMoreBtn,extra=app.els.libraryHeaderExtra;
  if (!button || !extra) return ()=>{};
  const home=extra.parentElement,row=home.closest('.sb-header-row'),doc=button.ownerDocument,win=doc.defaultView;
  const disposers=[];
  let narrow=false,open=false;
  const on=(target,type,fn,options)=>{target.addEventListener(type,fn,options);disposers.push(()=>target.removeEventListener(type,fn,options));};
  function close(focus=false) {
    if (!open) return;
    open=false;extra.classList.remove('is-open');button.setAttribute('aria-expanded','false');
    home.insertBefore(extra,button.nextSibling);for(const key of ['left','top','width','max-height'])extra.style.removeProperty(key);
    extra.setAttribute('aria-hidden',narrow ? 'true' : 'false');
    if (focus) button.focus();
  }
  function position() {
    const viewport=win.visualViewport,viewWidth=viewport?.width || win.innerWidth,viewHeight=viewport?.height || win.innerHeight;
    const leftEdge=viewport?.offsetLeft || 0,topEdge=viewport?.offsetTop || 0,rect=button.getBoundingClientRect();
    const width=Math.min(248,Math.max(1,viewWidth-24));
    extra.style.width=`${width}px`;
    extra.style.maxHeight=`${Math.max(1,viewHeight-24)}px`;
    const height=Math.min(extra.scrollHeight,viewHeight-24);
    const top=Math.min(Math.max(topEdge+12,rect.bottom+8),Math.max(topEdge+12,topEdge+viewHeight-height-12));
    const left=Math.max(leftEdge+12,Math.min(rect.right-width,leftEdge+viewWidth-width-12));
    extra.style.left=`${left}px`;extra.style.top=`${top}px`;
  }
  function sync() {
    if(home.dataset.slotLayout==='true'){close();narrow=false;row?.classList.remove('library-header-narrow');button.hidden=true;extra.setAttribute('aria-hidden','true');return;}
    const next=(row?.clientWidth || win.innerWidth)<740;
    if (next!==narrow) close();
    narrow=next;row?.classList.toggle('library-header-narrow',narrow);
    button.hidden=!narrow;extra.setAttribute('aria-hidden',narrow && !open ? 'true' : 'false');
    if (open) position();
  }
  on(button,'click',()=>{
    if (open) {close(true);return;}
    if (!narrow) return;
    open=true;doc.body.appendChild(extra);extra.classList.add('is-open');extra.setAttribute('aria-hidden','false');button.setAttribute('aria-expanded','true');position();
    Array.from(extra.querySelectorAll('a,button')).find(item=>!item.hidden && !item.disabled)?.focus();
  });
  on(doc,'pointerdown',event=>{if(open && !extra.contains(event.target) && !button.contains(event.target))close();},true);
  on(doc,'keydown',event=>{if(open && event.key==='Escape'){event.preventDefault();close(true);}});
  on(extra,'click',event=>{if(event.target.closest('a,button'))close(extra.contains(doc.activeElement));});
  on(extra,'focusout',event=>{if(open && event.relatedTarget && !extra.contains(event.relatedTarget) && !button.contains(event.relatedTarget))close();});
  on(win,'resize',sync);
  const resize=win.ResizeObserver ? new win.ResizeObserver(sync) : null;
  if(row)resize?.observe(row);
  const bodyObserver=win.MutationObserver ? new win.MutationObserver(()=>{
    if(open && (doc.body.classList.contains('library-header-compact') || doc.body.classList.contains('settings-page-active')))close();
  }) : null;
  bodyObserver?.observe(doc.body,{attributes:true,attributeFilter:['class']});
  if(win.visualViewport){on(win.visualViewport,'resize',()=>{if(open)position();});on(win.visualViewport,'scroll',()=>{if(open)position();});}
  sync();
  return ()=>{close();resize?.disconnect();bodyObserver?.disconnect();disposers.forEach(dispose=>dispose());row?.classList.remove('library-header-narrow');button.hidden=true;extra.removeAttribute('aria-hidden');};
}
