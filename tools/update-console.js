'use strict';
// Display only: the shell owns the exit status, deadlines and raw log.
const readline = require('node:readline');
const phase=process.argv[2]||'step';
const tty=!!process.stdout.isTTY&&process.env.TERM!=='dumb';
const color=tty&&!Object.hasOwn(process.env,'NO_COLOR');
const utf8=/utf-?8/i.test(process.env.LC_ALL||process.env.LC_CTYPE||process.env.LANG||'');
const start=Date.now();
const header=process.env.MUNLOOM_CONSOLE_HEADER||'TXT READER  |  UPDATE';
const log=process.env.MUNLOOM_CONSOLE_LOG||'';
let diagnostic='',last='',current='',index=0,total=0,completed=0,failed=0,lastDraw=0,lastReport=start,lastReported=-1,closed=false;
const safe=s=>s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\|$)/g,'').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ').trim();
function clear(){if(tty)process.stdout.write('\x1b[H\x1b[2J');}
function emit(line){clear();process.stdout.write(line+'\n');}
function elapsed(){const s=Math.floor((Date.now()-start)/1000);return `${Math.floor(s/60)}m ${String(s%60).padStart(2,'0')}s`;}
function bar(n,d){const k=Math.max(0,Math.min(16,Math.floor(16*n/d)));return `[${(utf8?'█':'#').repeat(k)}${(utf8?'░':'-').repeat(16-k)}]`;}
function summary(){return total?`${bar(completed,total)} ${completed}/${total} checks | ${failed} failed | ${elapsed()} | ${current||'regression'}`:`${phase} | ${elapsed()}${last?` | ${last}`:' | working...'}`;}
function fit(s){return [...s].slice(0,Math.max(12,Math.min(160,(process.stdout.columns||120)-5))).join('');}
function draw(force=false){
 if(closed)return;const now=Date.now();
 if(tty){if(!force&&now-lastDraw<120)return;lastDraw=now;const spin='|/-\\'[Math.floor((now-start)/1000)%4];const info=total?summary():`${phase} | ${elapsed()} | working...`;process.stdout.write(`\x1b[H\x1b[2J${header}\n\n  ${color?'\x1b[36m':''}${spin}${color?'\x1b[0m':''} ${fit(info)}\n\n${log?'  Detailed log: '+fit(log)+'\n':''}`);}
 else if(force||now-lastReport>=15000||(total&&completed>0&&completed%10===0&&completed!==lastReported)){lastReport=now;lastReported=completed;emit(`  > ${fit(summary())}`);}
}
const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false});
input.on('line',raw=>{
 const line=safe(raw);if(!line)return;
 const header=line.match(/^===== \[(\d+)\/(\d+)\] (.+?) =====$/),result=line.match(/^\[(PASS|FAIL|TIMEOUT|INTERRUPTED)\] (.+?) \(/);
 if(phase==='regression'&&header){const n=Number(header[1]),d=Number(header[2]);if(Number.isSafeInteger(n)&&Number.isSafeInteger(d)&&n>=1&&n<=d&&d<=100000){index=n;total=d;current=header[3];diagnostic='';if(index===1)draw(true);}}
 else if(phase==='regression'&&result&&total&&result[2]===current&&completed<index){completed=index;if(result[1]!=='PASS'){failed++;if(!tty){emit(`  ! ${fit(line)}`);if(diagnostic)emit(`    ${fit(diagnostic)}`);}}}
 else if(/\b(?:AssertionError|ERROR:|Error:|fatal:)/i.test(line)){if(phase==='regression')diagnostic=line;else last=line;}
 else if(line.length<512&&!/^[{[\]}]/.test(line))last=line;
 draw();
});
draw(true);const timer=setInterval(()=>draw(),1000);
input.on('close',()=>{clearInterval(timer);if(closed)return;if(tty){draw(true);closed=true;}else{closed=true;if(total)emit(`  > ${bar(completed,total)} ${completed}/${total} checks | ${failed} failed | ${elapsed()}`);}});
process.stdin.on('error',err=>{clearInterval(timer);console.error('Update console input failed:',err.message);process.exitCode=1;input.close();});
