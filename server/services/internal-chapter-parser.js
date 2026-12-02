'use strict';
const { createLocalChapterParser, normalizeChapterPattern, MAX_CHAPTERS, CHAPTER_PARSER_REVISION } = require('../../public/scripts/rebuild/local/chapter-parser.mjs');
module.exports = { createInternalChapterParser:createLocalChapterParser, normalizeChapterPattern, MAX_CHAPTERS, CHAPTER_PARSER_REVISION };
