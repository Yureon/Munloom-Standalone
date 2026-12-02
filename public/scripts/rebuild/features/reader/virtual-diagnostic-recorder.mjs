export const READER_VIRTUAL_DIAGNOSTIC_RECORDER_PASS = 'v840-reader-virtual-diagnostic-recorder-pass';

export function createVirtualDiagnosticRecorder({ pass, passField, lastField, missing = 'payload' } = {}) {
  return function recordVirtualDiagnostic(v, payload = {}) {
    if (!v) return missing === 'null' ? null : payload;
    v[passField] = pass;
    v[lastField] = { pass, ...(payload || {}), at: Date.now() };
    return v[lastField];
  };
}
