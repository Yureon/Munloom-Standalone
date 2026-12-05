// A separately encrypted, additive connection metadata exchange. Never includes
// credentials, OAuth state or book payloads. Preserve existing local identities.
import {createProfileStore,profileTransfer} from './remote-profiles.mjs';
import {hashBlob} from './source-store.mjs';
export const PROFILE_MAX_BYTES=2*1024**2;
const MAGIC='MUNLOOM-PROFILE-SYNC/1\n',FORMAT='munloom-remote-connections/1';
export async function packProfileState(store,{signal,origin=location.origin,includeRecent=false}={}){
 signal?.throwIfAborted();const {profiles,recent}=store.load();const state=profileTransfer({format:FORMAT,profiles,recent:includeRecent?recent:recent.filter(r=>r.registered===true).map(r=>({...r,at:0}))},origin);
 // Canonical ordering avoids uploading merely because a profile was selected.
 state.profiles.sort((a,b)=>a.id.localeCompare(b.id));state.recent.sort((a,b)=>JSON.stringify([a.profileId,a.key,a.mode]).localeCompare(JSON.stringify([b.profileId,b.key,b.mode])));
 const body=new Blob([MAGIC,JSON.stringify({format:FORMAT,...state})]);if(body.size+64>PROFILE_MAX_BYTES)throw Error('Connection snapshot exceeds 2 MiB');return new Blob([body,await hashBlob(body,signal)]);
}
export async function unpackProfileState(blob,{signal,origin=location.origin}={}){
 if(!(blob instanceof Blob)||blob.size>PROFILE_MAX_BYTES||blob.size<=MAGIC.length+64||await blob.slice(0,MAGIC.length).text()!==MAGIC)throw Error('Invalid connection snapshot');const body=blob.slice(0,-64),sum=await blob.slice(-64).text();if(!/^[a-f0-9]{64}$/.test(sum)||await hashBlob(body,signal)!==sum)throw Error('Connection snapshot checksum mismatch');signal?.throwIfAborted();const data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await body.slice(MAGIC.length).arrayBuffer()));return {format:FORMAT,...profileTransfer(data,origin)};
}
export async function makeProfileState({signal,includeRecent=false,store=createProfileStore(),origin=location.origin}={}){return packProfileState(store,{signal,origin,includeRecent});}
export async function restoreProfileState(blob,{signal,includeRecent=false,store=createProfileStore(),origin=location.origin}={}){const data=await unpackProfileState(blob,{signal,origin});signal?.throwIfAborted();const r=store.mergeTransfer({...data,recent:includeRecent?data.recent:data.recent.filter(r=>r.registered===true).map(r=>({...r,at:0}))});return {added:r.added+r.addedRecent};}
