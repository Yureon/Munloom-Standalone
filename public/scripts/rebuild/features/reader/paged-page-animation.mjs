export function resolveReaderPageAnimationStyle(prefs = {}, count = Number(prefs.readerPageCount) === 2 ? 2 : 1) {
  const spread=count===2,key=spread?'readerSpreadPageAnimation':'readerSinglePageAnimation';
  const fallback=spread?'paper-sweep':'slide',allowed=spread?['paper-sweep','book-flip','slide','fade','none']:['slide','fade','lift','zoom','none'];
  return allowed.includes(prefs[key])?prefs[key]:fallback;
}

export function resolveReaderPageAnimationDuration(prefs, count) {
  // Older callers passed a Window object; continue to infer the page count.
  const activeCount = count === 1 || count === 2 ? count : (Number(prefs?.readerPageCount) === 2 ? 2 : 1);
  // Page timing is an explicit reading preference, independent of UI transitions.
  // The active spread mode has its own style and may be disabled independently.
  if(resolveReaderPageAnimationStyle(prefs,activeCount)==='none')return 0;
  const value=Number(prefs.readerPageAnimationMs ?? 300);
  return Number.isFinite(value) ? Math.min(800,Math.max(0,value)) : 300;
}

// Animate bounded projections; never transform canonical rows used by the
// virtual reader, progress, search or selection coordinates.
export function animateReaderPageTurn(outgoing, incoming, { direction, width, duration, count = 1, style = count===2?'paper-sweep':'slide', onFinish } = {}) {
  const oldPlanes=Array.from(outgoing.children),newPlanes=Array.from(incoming.children),animations=[];
  const track=animation=>{animation.id='reader-page-turn';animations.push(animation);};
  let stopped=false;
  const finish=() => {
    if (stopped) return;
    stopped=true;for (const animation of animations) animation.cancel();
    outgoing.remove();incoming.remove();onFinish?.();
  };
  if (!duration || style==='none' || !oldPlanes.length || !newPlanes.length || !newPlanes.every(plane=>plane.animate) || !oldPlanes.every(plane=>plane.animate)) {
    finish();return {cancel:finish};
  }
  if(outgoing.dataset)outgoing.dataset.pageAnimationStyle=style;
  if (count===2 && ['paper-sweep','book-flip'].includes(style) && outgoing.ownerDocument?.createElement && oldPlanes.length===2 && newPlanes.length===2) {
    const doc=outgoing.ownerDocument, forward=direction>0, sign=forward?-1:1;
    // A short paper sweep replaces the rigid 180-degree flip. Reuse the same
    // four bounded page projections; only two compositor layers are animated.
    const travel=style==='book-flip'?0:Math.min(88,Math.max(20,width*.085));
    const angle=style==='book-flip'?82:6;
    const turn=doc.createElement('div'),reveal=doc.createElement('div');
    turn.className='reader-book-turn reader-book-face reader-book-face-front';
    reveal.className='reader-book-reveal reader-book-face reader-book-face-back';
    outgoing.dataset.pageAnimation='book-turn';
    outgoing.dataset.pageAnimationStyle=style;
    outgoing.dataset.pageDirection=forward?'next':'previous';
    for(const plane of oldPlanes)turn.appendChild(plane);
    for(const plane of newPlanes)reveal.appendChild(plane);
    outgoing.appendChild(reveal);outgoing.appendChild(turn);incoming.remove();
    const timing={duration,easing:'cubic-bezier(.22,.72,.18,1)',fill:'both'};
    try {
      track(turn.animate([
        {transform:'translate3d(0px,0px,0px) rotateY(0deg)',opacity:1},
        {transform:`translate3d(${sign*travel*.55}px,0px,0px) rotateY(${sign*angle*.5}deg)`,opacity:.18,offset:.62},
        {transform:`translate3d(${sign*travel}px,0px,0px) rotateY(${sign*angle}deg)`,opacity:0}
      ],timing));
      track(reveal.animate([
        {transform:`translate3d(${-sign*travel}px,0px,0px) rotateY(${-sign*angle}deg)`,opacity:0},
        {opacity:.5,offset:.24},
        {transform:'translate3d(0px,0px,0px) rotateY(0deg)',opacity:1}
      ],timing));
      Promise.allSettled(animations.map(animation=>animation.finished)).then(finish);
    } catch {finish();}
    return {cancel:finish};
  }
  const sign=direction>0 ? -1 : 1;
  const timing={duration,easing:'cubic-bezier(0.22, 0.61, 0.36, 1)',fill:'both'};
  const outgoingFrames=style==='fade'?[{opacity:1},{opacity:0}]:style==='lift'?[{transform:'translateY(0px)',opacity:1},{transform:`translateY(${sign*12}%)`,opacity:0}]:style==='zoom'?[{transform:'scale(1)',opacity:1},{transform:'scale(.94)',opacity:0}]:[{transform:'translateX(0px)',opacity:1},{transform:`translateX(${sign*width*.18}px)`,opacity:.15}];
  const incomingFrames=style==='fade'?[{opacity:0},{opacity:1}]:style==='lift'?[{transform:`translateY(${-sign*100}%)`,opacity:1},{transform:'translateY(0px)',opacity:1}]:style==='zoom'?[{transform:'scale(1.06)',opacity:0},{transform:'scale(1)',opacity:1}]:[{transform:`translateX(${-sign*width}px)`,opacity:1},{transform:'translateX(0px)',opacity:1}];
  try {
    for (const plane of oldPlanes) track(plane.animate(outgoingFrames,timing));
    for (const plane of newPlanes) {
      plane.style.zIndex='2';plane.style.background='var(--reader-bg)';
      plane.style.boxShadow=`${sign* -10}px 0 28px rgba(0,0,0,.12)`;
      outgoing.appendChild(plane);
      track(plane.animate(incomingFrames,timing));
    }
    incoming.remove();
    Promise.allSettled(animations.map(animation=>animation.finished)).then(finish);
  } catch { finish(); }
  return {cancel:finish};
}
