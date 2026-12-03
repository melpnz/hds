// Compare matching layout boundaries and anchored divider slots, never glyph/row mixtures.
const rect=e=>e.rawBox||e.box;
const arr=b=>[b.x,b.y,b.width,b.height];
const number=v=>parseFloat(v)||0;
const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))/Math.max(1,Math.min(a.width,b.width));
const inside=(a,b)=>b.x>=a.x-1&&b.y>=a.y-1&&b.x+b.width<=a.x+a.width+1&&b.y+b.height<=a.y+a.height+1;
const area=b=>b.width*b.height;
const round=v=>+v.toFixed(3);
const union=(a,b)=>({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.max(a.x+a.width,b.x+b.width)-Math.min(a.x,b.x),height:Math.max(a.y+a.height,b.y+b.height)-Math.min(a.y,b.y)});
function bands(elements){
  const out=[];
  for(const e of elements){
    const b=rect(e),s=e.style||{};if(!b||b.width<20)continue;
    const bg=s['background-color'];
    if(b.height<=2&&bg&&!/transparent|rgba\([^)]*,\s*0\)/.test(bg))out.push({e,b});
    if(number(s['border-radius'])>1)continue;
    for(const side of ['top','bottom']){
      const width=number(s[`border-${side}-width`]);
      if(width>0&&width<=2)out.push({e,b:{x:b.x,y:side==='top'?b.y:b.y+b.height-width,width:b.width,height:width}});
    }
  }
  return [...new Map(out.map(x=>[arr(x.b).map(round).join(','),x])).values()];
}
export function auditRelations(F,P,pairs,{sid,w,state='default'}={}){
  const findings=[],warnings=[],done=new Set();
  const make=(type,title,why,a,b,from,to,values)=>({id:`REL-${sid}-${findings.length+1}`,kind:'bug',severity:'minor',category:type==='divider'?'content':'spacing',auto:true,
    auditType:type,requiresVisualCheck:true,title,why,fix:'Проверить парный кадр; причину подтвердить перед назначением CSS.',css:[],widths:[w],state,
    observation:values,cause:{status:'unverified',note:'Сравнено наблюдение, не механизм CSS.'},props:[],
    evidence:[{shot:sid,w,a:arr(a),b:arr(b),figmaNode:{id:to.f.id,name:to.f.text,link:to.f.link,frame:to.f.frame},dev:{b:{sel:to.p.sel,selN:to.p.selN}},
      ...(type==='internal-gap'?{measurement:{axis:'y',label:'Интервал между строками',fromLabel:from.f.text,toLabel:to.f.text,a:{from:arr(rect(from.f)),to:arr(rect(to.f))},b:{from:arr(from.p.textLayoutBox||rect(from.p)),to:arr(to.p.textLayoutBox||rect(to.p))}}}:{})}]});
  for(const from of pairs){
    const a=rect(from.f);
    const next=pairs.filter(q=>q!==from&&rect(q.f).y>=a.y+a.height-.1&&rect(q.f).y-(a.y+a.height)<=32&&overlap(a,rect(q.f))>.6).sort((x,y)=>rect(x.f).y-rect(y.f).y)[0];
    if(!next)continue;
    const b=rect(next.f),pa=from.p.textLayoutBox||rect(from.p),pb=next.p.textLayoutBox||rect(next.p);
    const container=F.elements.filter(e=>e.kind==='box'&&inside(rect(e),a)&&inside(rect(e),b)).sort((x,y)=>area(rect(x))-area(rect(y)))[0];
    if(!container||rect(container).width>=w*.95)continue;
    if(F.elements.some(e=>e.kind==='text'&&e!==from.f&&e!==next.f&&rect(e).y>=a.y+a.height&&rect(e).y+rect(e).height<=b.y&&overlap(a,rect(e))>.5))continue;
    const afrom=number(from.f.style?.['font-size']),pfrom=number(from.p.style?.['font-size']),ato=number(next.f.style?.['font-size']),pto=number(next.p.style?.['font-size']);
    if(Math.abs(a.height-pa.height)>.75||Math.abs(b.height-pb.height)>.75||afrom&&pfrom&&Math.abs(afrom-pfrom)>.1||ato&&pto&&Math.abs(ato-pto)>.1){warnings.push({shot:sid,figmaNode:from.f.id,reason:'Интервал не сравнивался: разные метрики/типы рамок текста. Нужны layout-границы обоих концов.'});continue;}
    const fa=b.y-a.y-a.height,pp=pb.y-pa.y-pa.height;
    if(pp<-.1||pp>48||overlap(pa,pb)<.6)continue;
    if(P.elements.some(e=>e.text&&e!==from.p&&e!==next.p&&rect(e).y>=pa.y+pa.height+.1&&rect(e).y+rect(e).height<=pb.y-.1&&overlap(pa,rect(e))>.5)){warnings.push({shot:sid,reason:'Между опорами другое содержимое; не объявлять его отступом.'});continue;}
    const key=`${from.f.id}|${next.f.id}`;if(done.has(key)||Math.abs(fa-pp)<=1)continue;done.add(key);
    findings.push(make('internal-gap',`Интервал «${from.f.text} → ${next.f.text}»: ${round(pp)} вместо ${round(fa)} px`,
      'Сравнены одинаковые layout-границы внутри одного блока. Не подменять интервал между целыми пунктами зазором подписи и пояснения.',union(a,b),union(pa,pb),from,next,{property:'vertical-gap',reference:round(fa),actual:round(pp)}));
  }
  const slot=(band,side)=>{
    const before=pairs.filter(q=>{const b=side==='f'?rect(q.f):q.p.textLayoutBox||rect(q.p);return b.y+b.height<=band.b.y+1&&overlap(b,band.b)>.5}).sort((a,b)=>{const x=side==='f'?rect(a.f):rect(a.p),y=side==='f'?rect(b.f):rect(b.p);return y.y+y.height-x.y-x.height})[0];
    const after=pairs.filter(q=>{const b=side==='f'?rect(q.f):q.p.textLayoutBox||rect(q.p);return b.y>=band.b.y+band.b.height-1&&overlap(b,band.b)>.5}).sort((a,b)=>(side==='f'?rect(a.f).y-rect(b.f).y:rect(a.p).y-rect(b.p).y))[0];
    if(!before||!after||before===after)return null;
    const from=side==='f'?rect(before.f):rect(before.p),to=side==='f'?rect(after.f):rect(after.p);
    if(to.y-from.y-from.height>100)return null;
    return {key:before.f.id+'|'+after.f.id,before,after};
  };
  const fslots=new Map(),pslots=new Map();
  for(const [elements,side,map] of [[F.elements,'f',fslots],[P.elements,'p',pslots]])for(const band of bands(elements)){
    const s=slot(band,side);if(!s)continue;const value=map.get(s.key)||{...s,bands:[]};value.bands.push(band);map.set(s.key,value);
  }
  for(const key of new Set([...fslots.keys(),...pslots.keys()])){
    const f=fslots.get(key),p=pslots.get(key),fc=f?.bands.length||0,pc=p?.bands.length||0;if(fc===pc)continue;
    const s=f||p,from=s.before,to=s.after;
    // A missing parent section is a structural issue, not a fabricated divider comparison.
    if(!from||!to)continue;
    if(!F.detailCapabilities?.dividerBands||!P.detailCapabilities?.dividerBands){warnings.push({shot:sid,reason:'Количество разделителей не подтверждено: старый/неполный сбор мог пропустить border-only элементы. Нужна свежая съёмка/выгрузка или просмотр PNG.'});continue;}
    findings.push(make('divider',`Разделитель между «${from.f.text}» и «${to.f.text}»: ${pc>fc?'лишний на сайте':'не найден на сайте'}`,
      'Количество видимых горизонтальных разделителей между одними и теми же опорами отличается. CSS-border учитывается по реальной полосе владельца; подтвердить по кадру.',
      union(rect(from.f),rect(to.f)),union(rect(from.p),rect(to.p)),from,to,{property:'divider-count',reference:fc,actual:pc}));
  }
  return {findings,warnings};
}
