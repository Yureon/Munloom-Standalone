// Common traversal lifecycle; folder capabilities remain provider-owned.
export function createTraversal({check,generation,list}){
 check();let expected=generation(),active=true,busy=false,started=false;const caps=new WeakMap();
 return Object.freeze({async list(args={}){if(!active||busy||generation()!==expected)throw Error('Remote traversal superseded');if(args.up||!started&&!args.root||started&&args.root)throw Error('Invalid traversal navigation');started=true;busy=true;try{const pending=list(args,caps),own=generation();const result=await pending;if(!active||generation()!==own)throw Error('Remote traversal superseded');expected=own;return result;}catch(e){active=false;throw e;}finally{busy=false;}},close(){active=false;}});
}
