import fs from 'node:fs';
import path from 'node:path';
import {PNG} from 'pngjs';
import {readJSON} from './json-io.mjs';
import {isMain} from './cli-main.mjs';
import {validateRaster} from './visual-geometry.mjs';

const rect = element => element.rawBox || element.box;
const round = value => Math.round(value * 1000) / 1000;

export function explainTextPairs(figma, pairs, sameText, identity, used, positionCost, warnings) {
  const recorded = new Map(pairs.map(pair => [pair.f,pair]));
  return figma.map(element => {
    const pair = recorded.get(element);
    const exact = sameText(element);
    const candidates = [...new Set([...(pair ? [pair.p] : []), ...exact])].slice(0,8);
    return {
      figmaId:element.id, label:element.text, path:element.path,
      method:pair?.how ?? null,
      reason:pair ? null : warnings.get(element.id) ?? (exact.length ? 'no-eligible-pair-chosen' : 'no-identical-label-and-no-pair-chosen'),
      identicalLabelCount:exact.length,
      candidates:candidates.map(candidate => {
        const context=identity.compatible(element,candidate);
        return {
          selector:candidate.sel, path:candidate.path, label:candidate.text,
          selected:pair?.p===candidate, contextRejection:context.reason ?? null,
          assignedToAnotherPair:used.has(candidate)&&pair?.p!==candidate,
          positionCost:round(positionCost(element,candidate)),
          referenceContext:context.a, actualContext:context.b
        };
      })
    };
  });
}

export function visibleGap(from,to,axis='y') {
  if(!['x','y'].includes(axis))throw Error('Gap axis must be x or y');
  const size=axis==='x'?'width':'height';
  const parts={
    boxGap:to.box[axis]-from.box[axis]-from.box[size],
    fromInset:from.box[axis]+from.box[size]-from.visible[axis]-from.visible[size],
    toInset:to.visible[axis]-to.box[axis]
  };
  return { ...Object.fromEntries(Object.entries(parts).map(([k,v])=>[k,round(v)])), gap:round(parts.boxGap+parts.fromInset+parts.toInset) };
}

export function availableSize(parent,child,axis='x'){
  if(!['x','y'].includes(axis))throw Error('Size axis must be x or y');
  const horizontal=axis==='x';
  const dimension=horizontal?'width':'height';
  const sides=horizontal?['left','right']:['top','bottom'];
  const parentSize=rect(parent)[dimension],childSize=rect(child)[dimension];
  const lengths=sides.flatMap(side=>[`border-${side}-width`,`padding-${side}`]);
  const terms=Object.fromEntries(lengths.map(key=>{
    const raw=parent.style?.[key];
    if(typeof raw!=='string'||!/^\d+(?:\.\d+)?px$/.test(raw))throw Error('Missing computed pixel value: '+key);
    return [key,parseFloat(raw)];
  }));
  const available=parentSize-Object.values(terms).reduce((sum,length)=>sum+length,0);
  return {parentSize,childSize,terms,available:round(available),residual:round(available-childSize)};
}

// Look for raster detail outside captured leaf boxes. A candidate can be decoration or an overlay.
export function captureGaps(png,elements,{tile=32,minEdges=7,region}={}) {
  const boxes=elements.filter(e=>e.text||e.src||e.controlState||/^(img|svg|canvas|video|iframe)$/.test(e.tag||'')||e.kind==='text').map(rect).filter(Boolean);
  const covered=new Uint8Array(png.width*png.height);
  for(const b of boxes){
    const x0=Math.max(0,Math.floor(b.x)-2), x1=Math.min(png.width,Math.ceil(b.x+b.width)+2);
    const y0=Math.max(0,Math.floor(b.y)-2), y1=Math.min(png.height,Math.ceil(b.y+b.height)+2);
    if(x1<=x0||y1<=y0)continue;
    for(let y=y0;y<y1;y++)covered.fill(1,y*png.width+x0,y*png.width+x1);
  }
  const {x=0,y=0,width=png.width,height=png.height}=region||{};
  const xEnd=Math.min(png.width,x+width),yEnd=Math.min(png.height,y+height);
  const candidates=[];
  for(let top=Math.max(0,y);top<yEnd;top+=tile)for(let left=Math.max(0,x);left<xEnd;left+=tile){
    let edges=0;
    const right=Math.min(left+tile,xEnd),bottom=Math.min(top+tile,yEnd);
    for(let py=top;py<bottom-2;py+=2)for(let px=left;px<right-2;px+=2){
      const i=py*png.width+px;
      if(covered[i]||covered[i+2]||covered[i+2*png.width])continue;
      const a=i*4;
      if(png.data[a+3]<128)continue;
      for(const b of [(i+2)*4,(i+2*png.width)*4]){
        if(png.data[b+3]<128)continue;
        if([0,1,2].some(c=>Math.abs(png.data[a+c]-png.data[b+c])>=48)){edges++;break;}
      }
    }
    if(edges>=minEdges)candidates.push({box:[left,top,right-left,bottom-top],edges});
  }
  return {candidateCount:candidates.length,candidates:candidates.sort((a,b)=>b.edges-a.edges).slice(0,30)};
}

function measuredElement(data,id){
  const element=[...(data.elements||[]),...(data.measured||[])].find(e=>String(e.id)===String(id));
  if(!element||!rect(element))throw Error('Measured element not found: '+id);
  return element;
}

if(isMain(import.meta.url)){
  const [action,file,arg]=process.argv.slice(2);
  if(action==='coverage'&&file){
    const data=readJSON(file),pngFile=file.replace(/\.json$/i,'.png');
    const raster=validateRaster(data,pngFile);
    if(raster.pixelRatio!==1)throw Error('Coverage expects a 1× screenshot');
    const region=arg ? JSON.parse(arg) : undefined;
    if(region&&['x','y','width','height'].some(k=>!Number.isInteger(region[k])||region[k]<0))throw Error('Use integer pixel coordinates in region');
    const result=captureGaps(PNG.sync.read(fs.readFileSync(pngFile)),data.elements||[],{region});
    console.log(JSON.stringify({shot:path.basename(file),...result,note:'Inspect candidates in the screenshot. Decorations and overlays can also be detected.'},null,2));
  }else if(action==='gap'&&file&&arg){
    const data=readJSON(file),spec=JSON.parse(arg);
    const endpoint=entry=>({box:rect(measuredElement(data,entry.box)),visible:rect(measuredElement(data,entry.visible))});
    console.log(JSON.stringify({ ...visibleGap(endpoint(spec.from),endpoint(spec.to),spec.axis),note:'Insets are measured positions. Attribute them to CSS only after checking the relevant rules.'},null,2));
  }else if(action==='size'&&file&&arg){
    const data=readJSON(file),spec=JSON.parse(arg);
    console.log(JSON.stringify({...availableSize(measuredElement(data,spec.parent),measuredElement(data,spec.child),spec.axis),note:'Verify the parent, layout mode and transforms before attributing the difference to these CSS rules.'},null,2));
  }else{
    throw Error('Usage: review-diagnostics.mjs coverage <shot.json> [region JSON] | gap|size <shot.json> <measurement JSON>');
  }
}
