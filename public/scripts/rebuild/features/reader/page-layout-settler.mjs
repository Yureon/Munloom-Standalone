// Wait for measured geometry, not a fixed animation delay. Scope cancellation
// resolves pending work even if the browser stops delivering animation frames.
export function createReaderPageLayoutSettler(win) {
  let frame=0,finish=null;
  function cancel() {
    if(frame)win.cancelAnimationFrame(frame);frame=0;
    const resolve=finish;finish=null;resolve?.(false);
  }
  function wait({valid,prepare,signature,maxFrames=8}) {
    cancel();
    return new Promise((resolve,reject) => {
      let previous=null,stable=0,tries=0;
      finish=resolve;
      const tick=()=>{
        frame=0;
        if(!valid()){cancel();return;}
        try {
          prepare();
          const next=signature();stable=next===previous?stable+1:0;previous=next;
          // Exhaustion is NOT a stable layout. The caller must roll back
          // instead of committing source coordinates sampled mid-reflow.
          tries++;
          if(stable>=2 || tries>=Math.max(1,Math.floor(Number(maxFrames)||8))){
            finish=null;resolve(stable>=2);return;
          }
          frame=win.requestAnimationFrame(tick);
        } catch(error){finish=null;reject(error);}
      };
      tick();
    });
  }
  return {wait,cancel};
}
