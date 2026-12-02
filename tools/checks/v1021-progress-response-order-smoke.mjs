import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {writeFileSync} from 'node:fs';
import {getStorageScope,setStorageScope} from '../../public/scripts/rebuild/core/storage.mjs';
const {syncProgressState}=await import(process.env.QA_BASELINE_FILE?pathToFileURL(process.env.QA_BASELINE_FILE):new URL('../../public/scripts/rebuild/features/reader/progress.mjs',import.meta.url));
const require=createRequire(import.meta.url),normalizer=require('../../server/services/state-normalizer'),{createStateWriteService}=require('../../server/services/state-write-service');
const baseline=process.env.QA_BASELINE==='1',initialScope=getStorageScope(),micro=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const snapshot={novelId:'n1',episodeId:null,chunk:1,totalChunks:3,ratio:.1,ts:100};
const make=api=>({state:{sharedVersion:1,progress:{},shared:{marker:'initial'},progressSyncRequest:null},api});
const reports={};
try {
 setStorageScope('response-order');
 let server=normalizer.createEmptyUserState();normalizer.markSharedSyncVersion(server,1);
 const service=createStateWriteService({syncStateService:{get:()=>server,set:v=>(server=v),saveSoon:()=>true},normalizer});
 let release;const gate=new Promise(r=>{release=r;}),calls=[];
 const app=make({async patchProgressNovel(id,payload,options){calls.push({version:payload.syncVersion,keepalive:!!options.keepalive});const response=service.saveProgressDelta(payload,id);if(calls.length===1)await gate;return response;}});
 const first=syncProgressState(app,{snapshot,signature:'older'});await micro();
 // Model a separate state refresh learning the committed version while its
 // original progress response remains delayed in transit.
 app.state.sharedVersion=normalizer.getSharedSyncVersion(server);
 const newer=syncProgressState(app,{snapshot:{...snapshot,ratio:.2,ts:200},signature:'newer',lifecycle:true});assert((await newer).synced);
 const versionBefore=app.state.sharedVersion;release();assert((await first).synced);
 const afterLate={version:app.state.sharedVersion,signature:app.state.lastProgressSyncedFingerprint.signature};
 const count=calls.length;const next=await syncProgressState(app,{snapshot:{...snapshot,ratio:.3,ts:300},signature:'next'});
 reports.versionOrder={versionBefore,afterLate,nextAttempts:next.attempts,nextCalls:calls.length-count,serverRatio:server.shared.progress.byNovel.n1.ratio};
 if(!baseline){assert.equal(afterLate.version,3);assert.equal(afterLate.signature,'newer');assert.equal(next.attempts,1);assert.equal(calls.length-count,1);}assert.equal(reports.versionOrder.serverRatio,.3);

 for(const kind of ['equal','unversioned','legacy']){
  const releases=[];const fixture=make({async patchProgressNovel(_id,_payload){return new Promise(r=>releases.push(r));},async putProgress(){return new Promise(r=>releases.push(r));}});
  if(kind==='legacy')delete fixture.api.patchProgressNovel;
  const a=syncProgressState(fixture,{snapshot,signature:'older'});await micro();const b=syncProgressState(fixture,{snapshot:{...snapshot,ratio:.2},signature:'newer',lifecycle:true});await micro();
  releases[1]({...(kind==='unversioned'?{}:{sharedVersion:3}),shared:{marker:'newer'},syncPolicySummary:{marker:'newer'}});await b;
  releases[0]({...(kind==='unversioned'?{}:{sharedVersion:kind==='equal'?3:2}),shared:{marker:'older'},syncPolicySummary:{marker:'older'}});await a;
  reports[kind]={version:fixture.state.sharedVersion,shared:fixture.state.shared.marker,policy:fixture.state.syncPolicySummary.marker,signature:fixture.state.lastProgressSyncedFingerprint.signature};
  if(!baseline){assert.equal(reports[kind].shared,'newer');assert.equal(reports[kind].policy,'newer');assert.equal(reports[kind].signature,'newer');}
 }

 setStorageScope('account-a');let resolveOld;let requests=0;
 const queued=make({async patchProgressNovel(){requests++;if(requests===1)return new Promise(r=>{resolveOld=r;});return{sharedVersion:20};}});
 const old=syncProgressState(queued,{snapshot,signature:'old-account'});await micro();const waiting=syncProgressState(queued,{snapshot:{...snapshot,ratio:.2},signature:'queued-account'});
 setStorageScope('account-b');queued.state.sharedVersion=50;queued.state.shared={marker:'account-b'};queued.state.syncPolicySummary={marker:'account-b'};
 resolveOld({sharedVersion:10,shared:{marker:'account-a'},syncPolicySummary:{marker:'account-a'}});const oldResult=await old,waitingResult=await waiting;
 reports.accountSwitch={requests,version:queued.state.sharedVersion,shared:queued.state.shared.marker,policy:queued.state.syncPolicySummary.marker,oldReason:oldResult.reason,queuedReason:waitingResult.reason};
 if(!baseline){assert.equal(requests,1);assert.equal(reports.accountSwitch.version,50);assert.equal(reports.accountSwitch.shared,'account-b');assert.equal(reports.accountSwitch.policy,'account-b');assert.equal(oldResult.reason,'aborted');assert.equal(waitingResult.reason,'aborted');}

 setStorageScope('state-replacement');let finish;const replaced=make({async patchProgressNovel(){return new Promise(r=>{finish=r;});}});const pending=syncProgressState(replaced,{snapshot});await micro();const held=replaced.state;replaced.state={sharedVersion:70,shared:{marker:'replacement'}};finish({sharedVersion:5,shared:{marker:'old'}});const replacementResult=await pending;
 reports.stateReplacement={version:replaced.state.sharedVersion,shared:replaced.state.shared.marker,reason:replacementResult.reason,oldRequestCleared:held.progressSyncRequest===null};
 if(!baseline){assert.equal(reports.stateReplacement.version,70);assert.equal(reports.stateReplacement.shared,'replacement');assert.equal(replacementResult.reason,'aborted');assert(reports.stateReplacement.oldRequestCleared);}

 setStorageScope('queue-a');let unblock;const sent=[];const scopeQueue=make({async patchProgressNovel(_id,payload){sent.push(payload.syncVersion);if(sent.length===1)return new Promise(r=>{unblock=r;});return{sharedVersion:payload.syncVersion};}});
 const prior=syncProgressState(scopeQueue,{snapshot,signature:'queue-a'});await micro();setStorageScope('queue-b');scopeQueue.state.sharedVersion=50;const fresh=syncProgressState(scopeQueue,{snapshot,signature:'queue-b'});await micro();const beforeOldReply=sent.length;unblock({sharedVersion:8});await Promise.all([prior,fresh]);
 reports.scopeQueue={beforeOldReply,versions:sent,finalVersion:scopeQueue.state.sharedVersion,signature:scopeQueue.state.lastProgressSyncedFingerprint.signature,scope:scopeQueue.state.lastProgressSyncedFingerprint.scope};
 if(!baseline){assert.equal(beforeOldReply,2);assert.deepEqual(sent,[2,51]);assert.equal(reports.scopeQueue.finalVersion,51);assert.equal(reports.scopeQueue.signature,'queue-b');assert.equal(reports.scopeQueue.scope,getStorageScope());}

 setStorageScope('error-a');let reject;let errorCalls=0;const failure=make({async patchProgressNovel(){errorCalls++;if(errorCalls>1)throw Object.assign(new Error('second old-account request'),{status:403});return new Promise((_r,j)=>{reject=j;});}});const failing=syncProgressState(failure,{snapshot});await micro();setStorageScope('error-b');reject(Object.assign(new Error('late old-account failure'),{status:503}));const failed=await failing;
 reports.oldAccountFailure={calls:errorCalls,reason:failed.reason};if(!baseline){assert.equal(failed.reason,'aborted');assert.equal(errorCalls,1);}
 const report={pass:baseline?'v1021-progress-response-order-baseline':'v1021-progress-response-order-pass',realStateWriteService:true,reports};if(process.env.QA_RESULT_PATH)writeFileSync(process.env.QA_RESULT_PATH,JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
} finally {setStorageScope(initialScope);}
