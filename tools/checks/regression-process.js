'use strict';
// Build-only fixture supervision. Each test has a private process group on Linux,
// so timing out a fixture also stops its forked workers. No live server process.
const {spawn}=require('node:child_process');
const fs=require('node:fs');
// SIGKILL delivery is asynchronous. Ignore zombies (already stopped), but do
// not report completion until all live members of the fixture group are gone.
function liveLinuxGroup(pid){
 for(const entry of fs.readdirSync('/proc')){
  if(!/^\d+$/.test(entry))continue;
  let stat;try{stat=fs.readFileSync(`/proc/${entry}/stat`,'utf8');}catch(error){if(['ENOENT','ESRCH'].includes(error.code))continue;throw error;}
  const fields=stat.slice(stat.lastIndexOf(')')+2).split(' ');
  if(Number(fields[2])===pid&&!['Z','X','x'].includes(fields[0]))return true;
 }
 return false;
}
async function awaitGroupExit(pid){
 if(process.platform!=='linux')return;
 // /proc is needed only when the group still exists after its leader exits.
 try{process.kill(-pid,0);}catch(error){if(error.code==='ESRCH')return;throw error;}
 const end=Date.now()+2000;
 while(liveLinuxGroup(pid)){
  if(Date.now()>=end)throw Error('Fixture process group did not stop after SIGKILL');
  await new Promise(resolve=>setTimeout(resolve,20));
 }
}
function runFixture(command,args,{cwd,env,timeoutMs=120000,graceMs=2000,heartbeatMs=15000,onHeartbeat=()=>{},stdio='inherit'}={}){
 return new Promise(resolve=>{
  const started=Date.now(),group=process.platform!=='win32';
  let child,deadline,escalate,heartbeat,finished=false,timedOut=false,interrupted=null;
  const signal=(name)=>{if(!child?.pid)return;try{if(group)process.kill(-child.pid,name);else child.kill(name);}catch(e){if(e.code!=='ESRCH')console.error('Fixture signal:',e.message);}};
  const terminate=(reason)=>{if(finished||timedOut||interrupted)return;if(reason==='timeout')timedOut=true;else interrupted=reason;signal('SIGTERM');escalate=setTimeout(()=>signal('SIGKILL'),graceMs);};
  const onInt=()=>terminate('SIGINT'),onTerm=()=>terminate('SIGTERM');
  async function done(code,exitSignal,error){if(finished)return;finished=true;clearTimeout(deadline);clearTimeout(escalate);clearInterval(heartbeat);process.off('SIGINT',onInt);process.off('SIGTERM',onTerm);
   // A fixture may have exited before its workers; do not leave them running.
   if(group&&child?.pid){signal('SIGKILL');try{await awaitGroupExit(child.pid);}catch(e){error=e;}}
   resolve({status:interrupted?'interrupted':timedOut?'timeout':code===0&&!error?'pass':'fail',exitCode:code,signal:interrupted||exitSignal||null,ms:Date.now()-started,...(error?{error:error.message}:{})});
  }
  try{child=spawn(command,args,{cwd,env,stdio,detached:group});}catch(e){done(null,null,e);return;}
  child.once('error',e=>done(null,null,e));child.once('close',(code,sig)=>done(code,sig));
  process.on('SIGINT',onInt);process.on('SIGTERM',onTerm);
  deadline=setTimeout(()=>{console.error(`Fixture deadline exceeded (${timeoutMs}ms); terminating process group`);terminate('timeout');},timeoutMs);
  if(heartbeatMs>0)heartbeat=setInterval(()=>onHeartbeat(Date.now()-started),heartbeatMs);
 });
}
module.exports={runFixture};
