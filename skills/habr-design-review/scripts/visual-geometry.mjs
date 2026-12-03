import fs from 'node:fs';
import path from 'node:path';
import {PNG} from 'pngjs';
// Asset alpha bounds are a diagnostic, not the visible result after clipping/transforms.
export function alphaBounds(bytes,threshold=8){
  const png=PNG.sync.read(bytes);let left=png.width,top=png.height,right=-1,bottom=-1;
  for(let y=0;y<png.height;y++)for(let x=0;x<png.width;x++)if(png.data[(y*png.width+x)*4+3]>threshold){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
  return {naturalSize:[png.width,png.height],contentBox:right<0?null:[left,top,right-left+1,bottom-top+1]};
}
export function validVisualProof(run,proof,{matches=false}={}){
  const size=v=>Array.isArray(v)&&v.length===2&&v.every(n=>Number.isFinite(n)&&n>0);
  if(!proof?.note||!size(proof.referenceSize)||!size(proof.actualSize)||!Array.isArray(proof.evidence)||proof.evidence.length<2)return false;
  if(matches&&proof.referenceSize.some((n,i)=>Math.abs(n-proof.actualSize[i])>.75))return false;
  const root=fs.realpathSync(run);
  return proof.evidence.every(name=>{
    if(typeof name!=='string')return false;
    const file=path.resolve(root,name);
    try{const real=fs.realpathSync(file);return real.startsWith(root+path.sep)&&/\.png$/i.test(real)&&fs.statSync(real).isFile();}catch{return false;}
  });
}
export function validateRaster(data,pngFile){
  const raw=fs.readFileSync(pngFile);
  if(raw.length<24||raw.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid PNG');
  const width=raw.readUInt32BE(16),height=raw.readUInt32BE(20),ratio=data.pixelRatio??1;
  if(!Number.isFinite(ratio)||ratio<=0)throw Error('Invalid pixelRatio');
  const cssWidth=data.captureRegion?.clip?.width??data.frame?.w??data.width??data.environment?.innerWidth;
  const cssHeight=data.captureRegion?.clip?.height??data.frame?.h;
  if(cssWidth&&Math.abs(width-cssWidth*ratio)>1)throw Error('PNG width does not match JSON / pixelRatio');
  if(cssHeight&&Math.abs(height-cssHeight*ratio)>1)throw Error('PNG height does not match JSON / pixelRatio');
  return {width,height,pixelRatio:ratio};
}
export function scaleOutput(base,scale){
  if(!Number.isFinite(scale)||scale<.1||scale>4)throw Error('scale must be in 0.1..4');
  return scale===1?base:path.join(base,'raster-'+scale+'x');
}
