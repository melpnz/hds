import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {availableSize,captureGaps,explainTextPairs,visibleGap} from '../scripts/review-diagnostics.mjs';
import {createContextMatcher} from '../scripts/context-match.mjs';

const shape=(x,y,width,height)=>({x,y,width,height});
const first={box:shape(0,0,20,20),visible:shape(0,2,20,14)};
const second={box:shape(0,24,20,20),visible:shape(0,28,20,14)};
assert.deepEqual(visibleGap(first,second),{gap:12,boxGap:4,fromInset:4,toInset:4});
assert.equal(visibleGap({box:first.visible,visible:first.visible},{box:second.visible,visible:second.visible}).gap,12);
const parent={box:shape(0,0,240,40),style:{'border-left-width':'1px','border-right-width':'1px','padding-left':'0px','padding-right':'0px'}};
assert.equal(availableSize(parent,{box:shape(1,0,238,40)}).residual,0);
assert.equal(availableSize(parent,{box:shape(1,0,235,40)}).residual,3);
assert.throws(()=>availableSize({...parent,style:{}},{box:shape(1,0,238,40)}),/Missing computed/);

const png=new PNG({width:96,height:32});
png.data.fill(255);
const stripes=(left,right)=>{
  for(let y=4;y<28;y++)for(let x=left;x<right;x++)if(x%4<2)png.data.fill(0,(y*png.width+x)*4,(y*png.width+x)*4+3);
};
stripes(4,28);
stripes(68,92);
assert.deepEqual(captureGaps(png,[{tag:'img',box:shape(0,0,32,32)}]).candidates.map(x=>x.box),[[64,0,32,32]]);
assert.equal(captureGaps(png,[{tag:'img',box:shape(0,0,32,32)}],{region:shape(0,0,64,32)}).candidateCount,0);

const f={id:'f',text:'Learn more',box:shape(0,0,30,10),semanticContext:{kind:'course-card'}};
const wrong={id:'p',text:'Learn more',sel:'.review',box:f.box,semanticContext:{kind:'review-card'}};
const identity=createContextMatcher({elements:[f]},{elements:[wrong]});
const [trace]=explainTextPairs([f],[],()=>[wrong],identity,new Set(),()=>0,new Map());
assert.equal(trace.method,null);
assert.equal(trace.candidates[0].contextRejection,'different-component-kind');
console.log('Review diagnostics: equivalent gaps, left/right box contributions, uncovered detail and rejected pairs passed.');
