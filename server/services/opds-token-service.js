'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {createHash,randomBytes} = require('node:crypto');
const {atomicWriteJsonAsync} = require('../repositories/json-file-store');

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const digest = token => createHash('sha256').update(token).digest('hex');
const unavailable = () => Object.assign(new Error('OPDS 연결 정보를 저장하거나 읽을 수 없습니다.'),{statusCode:503});

function createOpdsTokenService({dataDir,accountService}) {
  const file = path.join(dataDir,'opds-tokens.json');
  let loaded = null;
  let writes = Promise.resolve();

  function currentAccount(record) {
    const account = accountService.findUserById(record.userId);
    return account && account.enabled !== false && account.createdAt === record.accountCreatedAt
      && (account.sessionVersion || 1) === record.sessionVersion ? account : null;
  }

  function state() {
    if (!loaded) loaded = (async () => {
      let info;
      try { info = await fs.lstat(file); }
      catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
      if (!info.isFile() || info.size > 4*1024**2) throw unavailable();
      // Only the current file is authoritative. An old backup can contain a revoked token.
      const document = JSON.parse(await fs.readFile(file,'utf8'));
      if (document?.version !== 1 || !Array.isArray(document.tokens)) throw unavailable();
      const records = new Map();
      const users = new Set();
      for (const record of document.tokens) {
        if (!/^[a-f0-9]{64}$/.test(record?.hash || '') || !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(record.userId)
          || typeof record.accountCreatedAt !== 'string' || !Number.isSafeInteger(record.sessionVersion)
          || !Number.isSafeInteger(record.issuedAt) || users.has(record.userId) || records.has(record.hash)) throw unavailable();
        users.add(record.userId);
        records.set(record.hash,record);
      }
      return records;
    })().catch(() => { loaded=null; throw unavailable(); });
    return loaded;
  }

  async function authenticate(token) {
    if (!TOKEN.test(token || '')) return null;
    const record = (await state()).get(digest(token));
    const account = record && currentAccount(record);
    return account ? {kind:'user',userId:account.id,sessionVersion:record.sessionVersion} : null;
  }

  async function status(userId) {
    const record = [...(await state()).values()].find(item => item.userId === userId && currentAccount(item));
    return {active:!!record,issuedAt:record?.issuedAt || null};
  }

  function update(session, issue, expectedIssuedAt) {
    const write = writes.then(async () => {
      const account = accountService.findUserById(session.userId);
      if (!accountService.isUserSessionCurrent(session) || !account) throw Object.assign(new Error('다시 로그인해 주세요.'),{statusCode:403});
      const current = await state();
      const existing = [...current.values()].find(record => record.userId === session.userId && currentAccount(record));
      if (expectedIssuedAt !== undefined && expectedIssuedAt !== (existing?.issuedAt || null))
        throw Object.assign(new Error('OPDS URL 상태가 바뀌었습니다. 다시 확인해 주세요.'),{statusCode:409});
      const next = new Map([...current].filter(([,record]) => record.userId !== session.userId && currentAccount(record)));
      const issuedAt = issue ? Math.max(Date.now(),(existing?.issuedAt || 0)+1) : null;
      const token = issue ? randomBytes(32).toString('base64url') : '';
      if (token) {
        const hash = digest(token);
        next.set(hash,{hash,userId:account.id,accountCreatedAt:account.createdAt,sessionVersion:account.sessionVersion || 1,issuedAt});
      }
      if (issue || next.size !== current.size) {
        try { await atomicWriteJsonAsync(file,{version:1,tokens:[...next.values()]}); }
        catch { loaded=null; throw unavailable(); }
        loaded=Promise.resolve(next);
      }
      return {active:issue,issuedAt,...(issue ? {token} : {})};
    });
    writes=write.catch(()=>{});
    return write;
  }

  return {authenticate,status,issue:(session,expected)=>update(session,true,expected),revoke:(session,expected)=>update(session,false,expected)};
}

module.exports = {createOpdsTokenService};
