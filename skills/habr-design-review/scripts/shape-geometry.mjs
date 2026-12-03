const rect=e=>e.rawBox||e.box;
export function cornerGeometry(e){
  const b=rect(e);if(!b?.width||!b?.height)return null;
  if(e.shapeType==='ELLIPSE')return {ellipse:true,corners:Array(4).fill([b.width/2,b.height/2])};
  const raw=String(e.style?.['border-radius']??'0px');
  let x,y;
  if(e.cornerRadii){x=y=e.cornerRadii.map(Number);}
  else{
    const sides=raw.split('/');if(sides.length>2)return null;
    const parse=(part,axis)=>{
      const values=part.trim().split(/\s+/);if(values.some(s=>!/^\d+(?:\.\d+)?(?:px|%)?$/.test(s)))return null;
      const a=values.map(s=>parseFloat(s)*(s.endsWith('%')?axis/100:1));return a.length===1?[a[0],a[0],a[0],a[0]]:a.length===2?[a[0],a[1],a[0],a[1]]:a.length===3?[a[0],a[1],a[2],a[1]]:a.length===4?a:null;
    };
    x=parse(sides[0],b.width);y=parse(sides[1]||sides[0],b.height);
  }
  if(!x||!y||x.length!==4||x.some(n=>!Number.isFinite(n)||n<0)||y.some(n=>!Number.isFinite(n)||n<0))return null;
  const factor=Math.min(1,...[[b.width,x[0]+x[1]],[b.width,x[3]+x[2]],[b.height,y[0]+y[3]],[b.height,y[1]+y[2]]].map(([length,sum])=>sum?length/sum:1));
  const corners=x.map((n,i)=>[n*factor,y[i]*factor]);
  return {ellipse:corners.every(([rx,ry])=>Math.abs(rx-b.width/2)<.01&&Math.abs(ry-b.height/2)<.01),corners};
}
export function compareCornerShapes(a,b){
  const A=cornerGeometry(a),B=cornerGeometry(b);if(!A||!B)return null;
  // Size remains an independent check; two circles do not get a second radius bug.
  if(A.ellipse&&B.ellipse)return {candidate:false,reference:'ellipse',actual:'ellipse',note:'Equivalent ellipse contour; compare width/height independently'};
  return {candidate:A.corners.some((pair,i)=>pair.some((n,j)=>Math.abs(n-B.corners[i][j])>.75)),reference:A.corners,actual:B.corners};
}
