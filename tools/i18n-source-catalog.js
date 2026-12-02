'use strict';
// QA uses the parser bundled with the supported Node 24 runtime, never evals app code.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const parser={exports:{}};
vm.runInThisContext('(function(exports,module){'+process.binding('natives')['internal/deps/acorn/acorn/dist/acorn']+'\n})')(parser.exports,parser);
const {parseHtml}=require('../server/services/metadata-configurable-provider');
const {legacyBrandSource}=require('../public/scripts/rebuild/features/settings/brand-labels.mjs');
const compact=s=>String(s??'').replace(/&(gt|lt|quot|amp|nbsp|#39);/g,(_,key)=>({gt:'>',lt:'<',quot:'"',amp:'&',nbsp:' ', '#39':"'"})[key]).trim().replace(/\s+/g,' '),hasKorean=s=>/[가-힣]/u.test(s);
function htmlStrings(source){const result=[];let document;try{document=parseHtml(source.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu,''));}catch{return result;}
 const visit=n=>{if(n.type==='text')result.push(n.text||n.value||'');if(n.attrs)for(const key of ['title','placeholder','aria-label','aria-valuetext','alt','label'])if(n.attrs[key])result.push(n.attrs[key]);(n.children||[]).forEach(visit);};visit(document);return result;}
// Audit authored sources, not esbuild bundles: generated concatenations can change
// expression boundaries and produce keys that are not real source messages.
function collectSources(root){const result=[],uiSlots={};
 const add=(text,file,kind)=>{if(!hasKorean(text))return;const chunks=/<[a-zA-Z][\w-]*(?:\s|>)/u.test(text)?htmlStrings(text):[text];for(const chunk of chunks){const key=legacyBrandSource(compact(chunk));if(hasKorean(key))result.push({key,file,kind});}};
 const walkFiles=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,entry.name),rel=path.relative(root,full).replace(/\\/g,'/');if(entry.isDirectory()){if(!/^public\/scripts\/(?:offline-language|language-bootstrap|rebuild\/(?:bundles|\.bundle-stage-[^/]+))$/u.test(rel))walkFiles(full);continue;}if(/site-language-en(?:-|\.)/u.test(entry.name)||/^public\/scripts\/standalone-language-(?:ja|zh)\.mjs$/u.test(rel))continue;if(entry.name.endsWith('.html')){for(const text of htmlStrings(fs.readFileSync(full,'utf8')))add(text,rel,'html');continue;}if(!/\.(mjs|js)$/u.test(entry.name))continue;
 const code=fs.readFileSync(full,'utf8'),ast=parser.exports.parse(code,{ecmaVersion:'latest',sourceType:'module'});
 const isUI=e=>e?.type==='Literal'&&typeof e.value==='string'||e?.type==='TemplateLiteral'||e?.type==='ConditionalExpression'&&isUI(e.consequent)&&isUI(e.alternate);
 const parts=e=>{if(e.type==='Literal'&&typeof e.value==='string')return [{text:e.value}];if(e.type==='TemplateLiteral')return e.quasis.flatMap((q,i)=>[{text:q.value.cooked||''},...(i<e.expressions.length?[{expr:e.expressions[i]}]:[])]);if(e.type==='BinaryExpression'&&e.operator==='+'&&(stringLike(e.left)||stringLike(e.right)))return [...parts(e.left),...parts(e.right)];return [{expr:e}];};
 const stringLike=e=>e?.type==='Literal'&&typeof e.value==='string'||e?.type==='TemplateLiteral'||e?.type==='BinaryExpression'&&e.operator==='+'&&(stringLike(e.left)||stringLike(e.right));
 const pattern=e=>{let num=0;const slots={};const choices=n=>n.type==='ConditionalExpression'?[...choices(n.consequent),...choices(n.alternate)]:[parts(n).map(p=>p.text!==undefined?p.text:'{value}').join('')];const key=compact(parts(e).map(p=>{if(p.text!==undefined)return p.text;const token='v'+num++;if(p.expr.type==='ConditionalExpression'&&isUI(p.expr))slots[token]=choices(p.expr);else if(/\b(?:error|err|cause)\b|\.(?:message|reason|error)\b/u.test(code.slice(p.expr.start,p.expr.end)))slots[token]=null;return '{'+token+'}';}).join(''));if(Object.keys(slots).length)uiSlots[key]=slots;return key;};
 const visit=(n,parent)=>{if(!n||typeof n!=='object')return;if(n.type==='Literal'&&typeof n.value==='string')add(n.value,rel,'literal');if(n.type==='TemplateLiteral')add(pattern(n),rel,'template');if(n.type==='BinaryExpression'&&n.operator==='+'&&stringLike(n)&&!(parent?.type==='BinaryExpression'&&parent.operator==='+'))add(pattern(n),rel,'concat');for(const v of Object.values(n))if(Array.isArray(v))v.forEach(x=>visit(x,n));else if(v&&typeof v==='object')visit(v,n);};visit(ast);
 }};walkFiles(path.join(root,'public'));walkFiles(path.join(root,'server'));return {entries:result,uiSlots};}
module.exports={collectSources,compact};
if(require.main===module)console.log(JSON.stringify(collectSources(path.resolve(__dirname,'..')),null,2));
