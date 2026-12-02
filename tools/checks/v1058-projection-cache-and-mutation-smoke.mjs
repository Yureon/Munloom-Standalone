import assert from 'node:assert/strict';
import {isIgnorableReaderSourceMutation} from '../../public/scripts/rebuild/features/reader/paged-mutation-filter.mjs';
const image={tagName:'IMG'};
const sameBox=()=>true;
for(const attributeName of ['src','srcset','sizes','style','width','height','class','fetchpriority']){
  assert.equal(isIgnorableReaderSourceMutation({type:'attributes',target:image,attributeName},sameBox),false,`${attributeName} must refresh artwork`);
}
for(const attributeName of ['loading','decoding','alt','title','role','tabindex','aria-label']){
  assert.equal(isIgnorableReaderSourceMutation({type:'attributes',target:image,attributeName},sameBox),true,`${attributeName} cannot trigger geometry work`);
  assert.equal(isIgnorableReaderSourceMutation({type:'attributes',target:image,attributeName},()=>false),false,'changed box must refresh');
}
const figure={getAttribute:()=> 'reader-illustration reader-page-illustration-deferred'};
assert.equal(isIgnorableReaderSourceMutation({type:'attributes',attributeName:'class',oldValue:'reader-illustration',target:figure},sameBox),true);
assert.equal(isIgnorableReaderSourceMutation({type:'attributes',attributeName:'class',oldValue:'reader-illustration modified',target:figure},sameBox),false);
console.log(JSON.stringify({pass:'v1058-projection-cache-and-mutation',mutationCases:25}));
