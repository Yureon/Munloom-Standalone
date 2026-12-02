const SHUTDOWN_ALL_SETTLED_PASS = 'v610-shutdown-all-settled-pass';

function settleShutdownOperations(operations) {
  const list = Array.isArray(operations) ? operations : [];
  return Promise.allSettled(list.map(operation => Promise.resolve().then(() => operation())));
}

async function settleNamedShutdownOperations(entries) {
  const results = await settleShutdownOperations(entries.map(([,run])=>run));
  return results.map((result,index)=>({ ...result,name:entries[index][0] }));
}

module.exports = {
  SHUTDOWN_ALL_SETTLED_PASS,
  settleShutdownOperations,
  settleNamedShutdownOperations
};
