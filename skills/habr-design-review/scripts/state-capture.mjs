export async function waitForState(page,condition){
  if(!condition?.selector)throw Error('State condition requires selector');
  const keys=['selector','timeout','visible','text','checked','disabled','focused','hovered','active','invalid','attributes','anchoredTo','maxGap'];
  if(Object.keys(condition).some(k=>!keys.includes(k)))throw Error('Unsupported state condition');
  const timeout=condition.timeout??10000;
  if(!Number.isFinite(timeout)||timeout<1||timeout>30000)throw Error('State condition timeout must be in 1..30000');
  const start=Date.now(),loc=page.locator(condition.selector).first();
  do{
    const visible=await loc.isVisible().catch(()=>false);
    let ok=visible===(condition.visible??true);
    if(ok&&visible&&condition.anchoredTo){
      const anchorLocator=page.locator(condition.anchoredTo).first();
      const anchor=await anchorLocator.isVisible().catch(()=>false)?await anchorLocator.boundingBox().catch(()=>null):null,popup=await loc.boundingBox().catch(()=>null),gap=condition.maxGap??24;
      if(!Number.isFinite(gap)||gap<0)throw Error('maxGap must be non-negative');
      ok=!!anchor&&!!popup&&popup.x<anchor.x+anchor.width&&popup.x+popup.width>anchor.x&&
        Math.min(Math.abs(popup.y-anchor.y-anchor.height),Math.abs(anchor.y-popup.y-popup.height))<=gap;
    }
    const properties=['text','checked','disabled','focused','hovered','active','invalid'];
    if(ok&&(properties.some(k=>condition[k]!==undefined)||condition.attributes)){
      const state=await loc.evaluate(el=>({text:(el.innerText||el.textContent||'').replace(/\s+/g,' ').trim(),checked:!!el.checked||el.getAttribute('aria-checked')==='true',disabled:!!el.disabled||el.getAttribute('aria-disabled')==='true',focused:document.activeElement===el,hovered:el.matches(':hover'),active:el.matches(':active'),invalid:el.getAttribute('aria-invalid')==='true'||el.matches(':user-invalid'),attributes:Object.fromEntries([...el.attributes].map(a=>[a.name,a.value]))})).catch(()=>null);
      ok=!!state&&properties.every(k=>condition[k]===undefined||state[k]===condition[k])&&Object.entries(condition.attributes||{}).every(([k,v])=>state.attributes[k]===v);
    }
    if(ok)return {status:'verified',selector:condition.selector};
    await new Promise(r=>setTimeout(r,60));
  }while(Date.now()-start<timeout);
  throw Error('Required UI condition was not reached: '+condition.selector);
}
export function installDelay(page,config,origin){
  if(!config)return {finish:async()=>{},count:()=>0};
  if(typeof config.pathname!=='string'||!config.pathname.startsWith('/')||!Number.isFinite(config.ms)||config.ms<1||config.ms>30000)throw Error('requestDelay needs an exact pathname and ms in 1..30000');
  const method=String(config.method||'POST').toUpperCase(),jobs=new Set();let count=0,response=null;
  const completed=new Promise(resolve=>{response=resolve});
  const onResponse=res=>{const u=new URL(res.url());if(u.origin===origin&&u.pathname===config.pathname&&res.request().method()===method)response(res.status())};
  const handler=async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==origin||u.pathname!==config.pathname||req.method()!==method)return route.continue();
    count++;const job=new Promise(r=>setTimeout(r,config.ms));jobs.add(job);
    try{await job;await route.continue()}finally{jobs.delete(job)}
  };
  return {setup:async()=>{page.on('response',onResponse);await page.route('**/*',handler)},count:()=>count,finish:async()=>{
    await Promise.allSettled([...jobs]);let timer;
    try{if(count)await Promise.race([completed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Delayed request did not complete')),15000)})]);}
    finally{clearTimeout(timer);page.off('response',onResponse);await page.unroute('**/*',handler)}
  }};
}
export async function observeState(page,inspect){
  if(!inspect)return null;
  const observed=await page.locator(inspect.selector).first().evaluate((el,spinnerSelector)=>{
    const visible=e=>{if(!e)return false;const b=e.getBoundingClientRect();for(let p=e;p;p=p.parentElement){const s=getComputedStyle(p);if(s.visibility==='hidden'||s.display==='none'||Number(s.opacity)===0)return false;}return b.width>0&&b.height>0};
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let node,text='';
    while((node=walker.nextNode()))if(visible(node.parentElement)){const range=document.createRange();range.selectNodeContents(node);if(range.getBoundingClientRect().width)text+=node.textContent;}
    const cs=getComputedStyle(el),r=el.getBoundingClientRect();
    const spinner=spinnerSelector?el.querySelector(spinnerSelector):null;
    const pseudo=Object.fromEntries(['::before','::after'].map(k=>{const s=getComputedStyle(el,k);return [k,{content:s.content,display:s.display,visibility:s.visibility,width:s.width,height:s.height,animationName:s.animationName,border:s.border}]}));
    return {visible:visible(el),text:text.replace(/\s+/g,' ').trim(),disabled:!!el.disabled||el.getAttribute('aria-disabled')==='true',spinnerVisible:spinnerSelector?visible(spinner):null,svgCount:[...el.querySelectorAll('svg')].filter(visible).length,pseudo,box:{width:r.width,height:r.height},className:String(el.className),color:cs.color};
  },inspect.spinnerSelector||null);
  const checks=Object.entries(inspect.expected||{}).map(([property,expected])=>({property,expected,actual:observed[property],matches:observed[property]===expected}));
  return {selector:inspect.selector,observed,checks,note:'Состояние достигнуто отдельно от соответствия ожиданиям; видимый рисунок проверить по PNG.'};
}
export function cropCaptureData(data,clip){
  const shift=b=>b&&({...b,x:b.x-clip.x,y:b.y-clip.y});
  const intersects=b=>b&&b.x+b.width>clip.x&&b.x<clip.x+clip.width&&b.y+b.height>clip.y&&b.y<clip.y+clip.height;
  data.elements=data.elements.filter(e=>intersects(e.rawBox||e.box));
  for(const e of [...data.elements,...(data.measured||[])]){
    for(const key of ['box','rawBox','textLayoutBox','tbox'])if(e[key])e[key]=shift(e[key]);
    for(const run of e.textRuns||[])if(run.rawBox)run.rawBox=shift(run.rawBox);
    for(const ancestor of e.layoutContext||[])ancestor.rawBox=shift(ancestor.rawBox);
  }
  data.viewportHeight=clip.height;
}
