import assert from 'node:assert/strict';
import {classifyPageIllustrationBox} from '../../public/scripts/rebuild/features/reader/paged-illustration-visibility.mjs';
const examples=[
  [730,1330,0,744,'partial'],
  [0,700,0,744,'complete'],
  [744,1400,0,744,'outside'],
  [0,130,0,744,'complete'],
  [-20,700,0,744,'partial'],
  [0,745,0,744,'partial'],
  [10,700,0,744,'complete'],
  [0,0,0,744,'outside'],
];
for(const [top,bottom,start,end,expected] of examples)
  assert.equal(classifyPageIllustrationBox(top,bottom,start,end),expected,`${top}..${bottom}`);
console.log(JSON.stringify({pass:'v1051-atomic-page-visibility',cases:examples.length}));
