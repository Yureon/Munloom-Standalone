import { showConfirmDialog } from '../ui/dialog-prompts.mjs';
import { captureSyncContext } from '../sync/sync-context.mjs';

// An editor owns at most one confirmation and releases it with its capture.
export function createEditorConfirmations(app) {
  let pending=null;
  return {
    get pending(){return !!pending;},
    cancel(){const old=pending;pending=null;old?.abort();},
    async show(options){
      if(pending)return false;
      const controller=new AbortController(),context=captureSyncContext(app);
      pending=controller;
      try{return await showConfirmDialog({...options,signal:controller.signal}) && !controller.signal.aborted && context.isCurrent();}
      finally{if(pending===controller)pending=null;}
    }
  };
}
