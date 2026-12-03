import assert from 'node:assert/strict';
import path from 'node:path';import {pathToFileURL} from 'node:url';
const root=path.resolve(process.argv[2]),load=n=>import(pathToFileURL(path.join(root,n)).href);
const {syncDialogAllowsRun}=await load('portable-sync.mjs');
const {acquireBackupJob,backupJobState,dismissBackupJob}=await load('backup-jobs.mjs');
const workspace={},other={},outside={};let dialogs=[],hidden=false,own=workspace;
const document={querySelectorAll(selector){assert.equal(selector,'dialog[open]');return dialogs;}};
const owner={closest(selector){if(selector==='dialog[data-standalone-workspace]')return own;if(selector==='[hidden],[inert]')return hidden?{}:null;if(selector==='.standalone-backup-group')return {dataset:{backupPurpose:'backup'}};throw Error(selector);}};
const allowed=manual=>syncDialogAllowsRun(owner,{manual,root:document});
assert(allowed(false));assert(allowed(true));
dialogs=[workspace];assert(!allowed(false));assert(allowed(true));hidden=true;assert(!allowed(true));hidden=false;
dialogs=[workspace,other];assert(!allowed(false));assert(!allowed(true));dialogs=[other];assert(!allowed(true));
dialogs=[workspace];own=outside;assert(!allowed(true));own=null;assert(!allowed(true));own=workspace;
// The job's action, not a changing tab, controls navigation back to its owner.
const release=await acquireBackupJob(undefined,{}, {owner,purpose:'restore'});assert.equal(backupJobState().job.purpose,'restore');await release();assert.equal(backupJobState().last.purpose,'restore');dismissBackupJob();
const sync=await acquireBackupJob(undefined,{}, {owner,purpose:'sync'});assert.equal(backupJobState().job.purpose,'sync');await sync();dismissBackupJob();
console.log(JSON.stringify({pass:'standalone-stage58-backup-workspace',manualOwnDialog:true,automaticDialogBlocked:true,foreignDialogBlocked:true,hiddenToolBlocked:true,explicitJobPurpose:true,browser:false}));
