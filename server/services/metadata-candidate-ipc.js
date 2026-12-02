'use strict';
const { StringDecoder } = require('node:string_decoder');
const { once } = require('node:events');

// Async boot only: line-delimited records followed by a mandatory terminal
// summary. Keep the old single-JSON protocol for the synchronous loader.
// A single unusually large record is still allowed up to the total IPC budget.
async function writeCandidateFrames(stream, result) {
  let batch = '', count = 0;
  const flush = async () => {
    if (!batch) return;
    const chunk = batch;
    batch = '';
    if (!stream.write(chunk)) await once(stream, 'drain');
  };
  for (const id of Object.keys(result.candidates)) {
    const line = JSON.stringify([id, result.candidates[id]]) + '\n';
    if (batch.length + line.length > 128 * 1024) await flush();
    batch += line;
    if (batch.length >= 128 * 1024) await flush();
    count++;
  }
  await flush();
  const summary = { seen:result.seen, retained:count, removed:result.removed,
    logicalBytes:result.logicalBytes, warnings:result.warnings || [] };
  if (!stream.write(JSON.stringify({summary}) + '\n')) await once(stream, 'drain');
}

function createCandidateFrameReader(maxBytes, maxCandidates) {
  const utf8 = new StringDecoder('utf8');
  const candidates = {};
  let fragments = [], summary = null, count = 0, bytes = 0, parseNs = 0n;
  const invalid = () => Object.assign(new Error('metadata candidate loader returned invalid framed JSON'), {code:'METADATA_CANDIDATE_BOOT_INVALID_JSON'});
  function consume(text) {
    let start = 0;
    for (let end; (end = text.indexOf('\n', start)) !== -1; start = end + 1) {
      if (summary || (end === start && !fragments.length)) throw invalid();
      let line = text.slice(start, end);
      if (fragments.length) {
        fragments.push(line);
        line = fragments.join('');
        fragments = [];
      }
      const before = process.hrtime.bigint();
      let frame;
      try { frame = JSON.parse(line); } catch { throw invalid(); }
      parseNs += process.hrtime.bigint() - before;
      if (Array.isArray(frame)) {
        const [id, record] = frame;
        if (frame.length !== 2 || typeof id !== 'string' || !id || !record || typeof record !== 'object'
          || Array.isArray(record) || String(record.id || '') !== id || Object.hasOwn(candidates, id) || ++count > maxCandidates) throw invalid();
        // JSON.parse previously returned an ordinary object, including own
        // properties with names such as constructor. Do not invoke setters.
        Object.defineProperty(candidates, id, {value:record, enumerable:true, writable:true, configurable:true});
      } else {
        const meta = frame?.summary;
        if (!meta || !Number.isSafeInteger(meta.retained) || meta.retained !== count
          || !Number.isSafeInteger(meta.seen) || meta.seen < count
          || !Number.isSafeInteger(meta.removed) || meta.removed < 0
          || !Number.isSafeInteger(meta.logicalBytes) || meta.logicalBytes < 0
          || !Array.isArray(meta.warnings)) throw invalid();
        summary = meta;
      }
    }
    // Scan only fresh input. Very large individual rows must not trigger
    // repeated flattening/scanning of their complete accumulated prefix.
    if (start < text.length) fragments.push(text.slice(start));
  }
  return {
    push(chunk) {
      bytes += chunk.length;
      if (bytes > maxBytes) throw Object.assign(new Error('metadata candidate loader output exceeds limit'), {code:'METADATA_CANDIDATE_BOOT_TOO_LARGE'});
      consume(utf8.write(chunk));
    },
    finish() {
      consume(utf8.end());
      if (fragments.length || !summary) throw invalid();
      return {result:{...summary,candidates}, bytes, parseMs:Number(parseNs)/1e6};
    }
  };
}
module.exports = { writeCandidateFrames, createCandidateFrameReader };
