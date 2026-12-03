// Keep the full paint stack even where a safe CSS conversion is unavailable.
export function exportPaints(node,opacity=1){
  return (node.fills||[]).filter(p=>p.visible!==false).map(p=>({type:p.type,opacity:(p.opacity??1)*opacity,blendMode:p.blendMode,
    ...(p.color?{color:p.color}:{}),...(p.type?.startsWith('GRADIENT_')?{stops:p.gradientStops,handles:p.gradientHandlePositions,transform:p.gradientTransform}:{}),...(p.imageHash?{imageHash:p.imageHash,scaleMode:p.scaleMode,imageTransform:p.imageTransform}:{} )}));
}
export function linearGradientCSS(paint,box){
  if(paint.type!=='GRADIENT_LINEAR'||paint.blendMode&&!['NORMAL','PASS_THROUGH'].includes(paint.blendMode))return null;
  const [a,b]=paint.handles||[];if(!a||!b||!box?.width||!box?.height||!paint.stops?.length)return null;
  const dx=(b.x-a.x)*box.width,dy=(b.y-a.y)*box.height,length=Math.hypot(dx,dy);
  if(!length)return null;
  // CSS endpoints are centered in the gradient box. Preserve an offset/short Figma handle in stop positions.
  const ux=dx/length,uy=dy/length,cssLength=Math.abs(ux)*box.width+Math.abs(uy)*box.height;
  const offset=(a.x*box.width-box.width/2)*ux+(a.y*box.height-box.height/2)*uy+cssLength/2;
  const angle=(Math.atan2(dx,-dy)*180/Math.PI+360)%360;
  const num=n=>Math.round(n*10000)/10000;
  const stops=paint.stops.map(s=>{const c=s.color,alpha=(c.a??1)*(paint.opacity??1);return `rgba(${[c.r,c.g,c.b].map(n=>Math.round(n*255)).join(',')},${num(alpha)}) ${num((offset+s.position*length)/cssLength*100)}%`;});
  return `linear-gradient(${num(angle)}deg, ${stops.join(', ')})`;
}
