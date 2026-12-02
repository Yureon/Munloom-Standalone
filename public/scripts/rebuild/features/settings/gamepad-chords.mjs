import {normalizeGamepadBinding} from './gamepad-model.mjs';

const plans=new WeakMap();
const included=(id,context)=>context==='ui'?id.startsWith('ui'):!id.startsWith('ui');
function subsetKeys(parts){const keys=[];for(let mask=1;mask<(1<<parts.length)-1;mask++)keys.push(parts.filter((_,i)=>mask&(1<<i)).join('&'));return keys;}
export function gamepadChordPlan(map,context){
 let contexts=plans.get(map);if(!contexts){contexts=new Map();plans.set(map,contexts);}if(contexts.has(context))return contexts.get(context);
 const entries=new Map(),frequency=new Map();
 for(const[id,values]of Object.entries(map))if(included(id,context))for(const key of values){if(entries.has(key))continue;const parts=key.split('&');entries.set(key,{key,parts,prefix:false,subsets:[]});for(const atom of parts)frequency.set(atom,(frequency.get(atom)||0)+1);}
 const byAnchor=new Map();let hasChords=false;
 for(const entry of entries.values()){
  if(entry.parts.length>1){hasChords=true;entry.subsets=subsetKeys(entry.parts).filter(key=>entries.has(key));for(const key of entry.subsets)entries.get(key).prefix=true;}
  const anchor=entry.parts.reduce((best,atom)=>frequency.get(atom)<frequency.get(best)?atom:best);const group=byAnchor.get(anchor)||[];group.push(entry);byAnchor.set(anchor,group);
 }
 const plan={hasChords,entries,byAnchor};contexts.set(context,plan);return plan;
}
const sameContext=(a,b)=>a.root===b.root&&a.current===b.current&&a.session===b.session&&a.scope===b.scope&&a.capture===b.capture;
export function createChordState(previousPhysical=new Set()){return{armed:previousPhysical.size===0,context:null,records:new Map(),pulses:new Set()};}
export function chordStatePending(state){return !!(state&&(state.records.size||state.pulses.size));}
export function acknowledgeChordInput(state,key){state?.pulses.delete(key);}
export function resolveGamepadChords(plan,physical,state,context,previousPhysical=new Set()){
 if(state.context&&!sameContext(state.context,context)){state.records.clear();state.pulses.clear();state.armed=![...physical].some(atom=>previousPhysical.has(atom));}
 state.context=context;
 if(!state.armed){if(!physical.size)state.armed=true;return new Set();}
 if(!plan.hasChords){state.records.clear();state.pulses.clear();return physical;}
 const full=new Map();
 for(const atom of physical)for(const entry of plan.byAnchor.get(atom)||[])if(entry.parts.every(part=>physical.has(part)))full.set(entry.key,entry);
 for(const entry of full.values())if(!state.records.has(entry.key))state.records.set(entry.key,{entry,consumed:false});
 // Suppress component actions for this press, including when a larger binding
 // is itself waiting to distinguish it from an even longer combination.
 for(const entry of full.values())for(const key of entry.subsets){const record=state.records.get(key);if(record)record.consumed=true;}
 const resolved=new Set();
 for(const[key,record]of state.records){
  if(!full.has(key)){if(record.entry.prefix&&!record.consumed)state.pulses.add(key);state.records.delete(key);}
  else if(!record.entry.prefix&&!record.consumed)resolved.add(key);
 }
 for(const key of state.pulses)resolved.add(key);return resolved;
}

export function createChordCapture(){return{ready:new Set(),identity:'',binding:'',size:0,invalid:false};}
// Record the largest simultaneous snapshot, not the union of a sequence of taps.
export function advanceChordCapture(state,identity,physical){
 if(!state.identity){if(!physical.size){state.ready.add(identity);return null;}if(!state.ready.has(identity))return null;state.identity=identity;}
 if(state.identity!==identity)return null;
 if(!physical.size){const result=state.invalid?'':state.binding;state.identity='';state.binding='';state.size=0;state.invalid=false;return result;}
 if(physical.size>8){state.invalid=true;return null;}
 if(physical.size>state.size){const binding=normalizeGamepadBinding([...physical].join('&'));if(binding){state.binding=binding;state.size=physical.size;}}
 return null;
}
