'use strict';
const crypto = require('crypto');
const SHUFFLE_COOLDOWN_MS = 5 * 60 * 1000;
function createLibraryShuffleService({now = Date.now, maxAccounts = 4096} = {}) {
  const deadlines = new Map();
  const status = (actor, exempt = false) => {
    const current = now(), until = deadlines.get(actor) || 0;
    if (until && until <= current) deadlines.delete(actor);
    return {exempt:!!exempt,cooldownMs:exempt ? 0 : SHUFFLE_COOLDOWN_MS,remainingMs:exempt ? 0 : Math.max(0,until-current)};
  };
  const shuffle = (actor, exempt = false) => {
    const state = status(actor,exempt);
    if (state.remainingMs > 0) return {ok:false,shuffle:state};
    if (!exempt) {
      if (deadlines.size >= maxAccounts) for (const [key,until] of deadlines) if (until <= now()) deadlines.delete(key);
      if (deadlines.size >= maxAccounts) return {ok:false,busy:true,shuffle:state};
      deadlines.set(actor,now()+SHUFFLE_COOLDOWN_MS);
    }
    return {ok:true,seed:crypto.randomBytes(18).toString('base64url'),shuffle:status(actor,exempt)};
  };
  return {status,shuffle};
}
module.exports = {SHUFFLE_COOLDOWN_MS,createLibraryShuffleService};
