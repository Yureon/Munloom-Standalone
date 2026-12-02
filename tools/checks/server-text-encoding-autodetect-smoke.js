#!/usr/bin/env node
const assert = require('assert');
const iconv = require('iconv-lite');
const { decodeTextBuffer, TEXT_DECODER_EXPANDED_ENCODING_PASS } = require('../../server/services/text-decoder-service');

const PASS = 'v557-expanded-text-decoder-smoke-pass';
// Test the actual decoder with real iconv bytes, independent of the detector's
// release-specific confidence. The default run below still requires original
// end-to-end round trips; this fixture does not replace them.
function decoderWithDetector(detect) {
  const Module = require('node:module');
  const name = require.resolve('../../server/services/text-decoder-service');
  const cached = require.cache[name];
  const load = Module._load;
  delete require.cache[name];
  try {
    Module._load = function(request, ...args) {
      if (request === 'jschardet') return { detect };
      return load.call(this, request, ...args);
    };
    return require(name).decodeTextBuffer;
  } finally {
    Module._load = load;
    delete require.cache[name];
    if (cached) require.cache[name] = cached;
  }
}
function checkThaiAmbiguity() {
  const misdetect = decoderWithDetector(() => ({encoding:'GB18030',confidence:0.99}));
  const lowConfidence = decoderWithDetector(() => ({encoding:'GB2312',confidence:0.1}));
  const thaiTexts = ['นี่คือข้อความภาษาไทย','สวัสดีครับ วันนี้อากาศดีมาก','ฉันกำลังอ่านหนังสืออยู่ที่บ้าน'];
  for (const decoder of [misdetect, lowConfidence]) {
    for (const text of thaiTexts) {
      const decoded = decoder(iconv.encode(text, 'tis-620'));
      assert.strictEqual(decoded.text, text);
      assert.strictEqual(decoded.encoding, 'tis-620');
      assert.strictEqual(decoded.heuristic, 'thai-lexical-correction');
    }
  }
  for (const text of ['这是中文文本。','这是一个普通的中文句子，包含一些常用词语。','今天天气很好，我们一起去图书馆看书。','我喜欢阅读小说，学习语言和了解不同的文化。','他走进房间，打开窗户，看见远处的山。','请检查编码检测功能是否正常。','中华人民共和国','简体中文和繁體中文混合测试','你好','中国']) {
    const raw = iconv.encode(text,'gb18030');
    assert.strictEqual(misdetect(raw).text,text,'GB18030 false positive: '+text);
    assert.notStrictEqual(lowConfidence(raw).heuristic,'thai-lexical-correction','New fallback correction false positive: '+text);
  }
  const big5 = decoderWithDetector(() => ({encoding:'Big5',confidence:0.99}));
  for (const text of ['這是中文繁體文本。','今天天氣很好，我們一起去圖書館看書。','請檢查文字編碼是否正確。']) {
    assert.strictEqual(big5(iconv.encode(text,'big5')).text,text);
  }
  const raw = iconv.encode(thaiTexts[0], 'tis-620');
  assert.strictEqual(misdetect(raw,{forceEncoding:'gb18030'}).encoding,'gb18030');
  assert.strictEqual(misdetect(raw,{candidateEncodings:['gb18030']}).encoding,'gb18030');
  assert.strictEqual(lowConfidence(raw,{candidateEncodings:['gb18030']}).encoding,'gb18030');
  assert.strictEqual(misdetect(Buffer.from(thaiTexts[0])).text,thaiTexts[0]);
  assert.strictEqual(misdetect(iconv.encode(thaiTexts[0],'utf16-le',{addBOM:true})).text,thaiTexts[0]);
  // A valid prefix is not enough to override if the full Thai decode is lossy.
  const tail = Buffer.concat([Buffer.concat(Array(400).fill(raw)),Buffer.from([0xff])]);
  assert.notStrictEqual(misdetect(tail,{sampleSize:4096}).heuristic,'thai-lexical-correction');
  console.log('THAI_AMBIGUITY_FIXTURE_PASS (real iconv bytes; simulated detector responses)');
}
checkThaiAmbiguity();
if (process.argv.includes('--mock-detector-only')) process.exit(0);

const cases = [
  ['utf8', '한국어 日本語 中文 Русский العربية'],
  ['cp949', '한국어 테스트입니다.'],
  ['shift_jis', 'これは日本語のテキストです。'],
  ['gb18030', '这是中文文本。'],
  ['big5', '這是中文繁體文本。'],
  ['windows-1251', 'Это русский текст.'],
  ['windows-1252', 'Café naïve façade résumé — text.'],
  ['tis-620', 'นี่คือข้อความภาษาไทย']
];

for (const [encoding, text] of cases) {
  const decoded = decodeTextBuffer(iconv.encode(text, encoding));
  assert.strictEqual(decoded.pass, TEXT_DECODER_EXPANDED_ENCODING_PASS, encoding + ' pass marker');
  assert.strictEqual(decoded.text, text, encoding + ' should round-trip via auto detection; detected=' + decoded.encoding);
}

const utf16 = decodeTextBuffer(iconv.encode('UTF16 한국어 日本語', 'utf16-le'));
assert.strictEqual(utf16.text, 'UTF16 한국어 日本語', 'utf16-le without BOM should decode by null-pattern heuristic');
assert.match(utf16.encoding, /^utf16-/, 'utf16 heuristic should report utf16 encoding');

process.env.TEXT_FILE_ENCODING = 'cp949';
const forced = decodeTextBuffer(iconv.encode('강제 인코딩 테스트', 'cp949'));
assert.strictEqual(forced.forced, true, 'forced encoding should be marked');
assert.strictEqual(forced.text, '강제 인코딩 테스트', 'forced cp949 should decode');
delete process.env.TEXT_FILE_ENCODING;

console.log(JSON.stringify({ pass: PASS }));
