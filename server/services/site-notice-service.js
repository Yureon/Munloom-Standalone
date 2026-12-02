'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function createSiteNoticeService(filePath) {
  if (!filePath) throw new Error('site notice path required');
  function read() {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size > 16 * 1024) throw new Error('site notice file invalid');
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return { enabled:data.enabled === true, title:String(data.title || '').slice(0,120), body:String(data.body || '').slice(0,4000), updatedAt:String(data.updatedAt || '') };
    } catch (error) {
      if (error.code === 'ENOENT') return { enabled:false, title:'', body:'', updatedAt:'' };
      throw error;
    }
  }
  function update(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.enabled !== 'boolean'
      || typeof input.title !== 'string' || typeof input.body !== 'string'
      || input.title.length > 120 || input.body.length > 4000
      || (input.enabled && (!input.title.trim() || !input.body.trim()))) {
      const error = new Error('공지 제목(120자)과 내용(4000자)을 확인하세요.');
      error.statusCode = 400;
      throw error;
    }
    const notice = { enabled:input.enabled, title:input.title.trim(), body:input.body.trim(), updatedAt:new Date().toISOString() };
    fs.mkdirSync(path.dirname(filePath), {recursive:true});
    const temp = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(temp, `${JSON.stringify(notice)}\n`, {mode:0o600,flag:'wx'});
      fs.renameSync(temp, filePath);
    } finally { fs.rmSync(temp, {force:true}); }
    return notice;
  }
  return { read, update };
}
module.exports = { createSiteNoticeService };
