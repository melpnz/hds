import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {readJSON} from './json-io.mjs';
import {scopeSource,readScope,scopeFingerprint,priorityQuestions,checkReferenceFrame} from './review-scope.mjs';
import {compareCornerShapes} from './shape-geometry.mjs';
import {validVisualProof,validateRaster} from './visual-geometry.mjs';
const rect=e=>e.rawBox||e.box;
const arr=b=>[b.x,b.y,b.width,b.height];
const number=v=>{const n=parseFloat(v);return Number.isFinite(n)?n:null};
const round=v=>Math.round(v*1000)/1000;
const norm=v=>String(v??'').replace(/\s+/g,' ').trim();
const font=v=>norm(v).split(',')[0].replace(/["']/g,'').toLowerCase();
const defaults={image:['width','height','border-radius'],text:['font-family','font-size','font-weight','line-height'],chip:['height','padding-top','padding-right','padding-bottom','padding-left'],container:[]};
const safeShot=id=>{if(typeof id!=='string'||! /^[\p{L}\p{N}_-]+$/u.test(id))throw Error('Invalid component shotId');return id};
function select(data,descriptor){
  if(!descriptor)throw Error('Missing component/edge descriptor');
  const els=[...(data.elements||[]),...(data.measured||[])];
  const found=els.filter(e=>descriptor.id!==undefined?String(e.id)===String(descriptor.id):descriptor.selector?e.sel===descriptor.selector:descriptor.name?e.name===descriptor.name:false);
  const unique=[...new Map(found.map(e=>[JSON.stringify([e.id,e.sel,e.rawBox||e.box]),e])).values()];
  if(!unique.length)throw Error('Element missing; use --measure to capture the actual wrapper');
  if(unique.length>1&&!Number.isInteger(descriptor.nth))throw Error('Ambiguous component descriptor; specify nth or a unique id');
  const e=unique[descriptor.nth??0];if(!e||!rect(e))throw Error('Component has no usable box');return e;
}
export function edgeGap(container,child,side){
  const c=rect(container),b=rect(child);
  if(!c||!b||!['top','bottom','left','right'].includes(side))throw Error('Invalid edge measurement');
  if(b.x<c.x-.75||b.y<c.y-.75||b.x+b.width>c.x+c.width+.75||b.y+b.height>c.y+c.height+.75)throw Error('Edge child is outside its container');
  const borders=container.style||{},border=k=>number(borders[`border-${k}-width`])||0;
  const value=side==='bottom'?c.y+c.height-border('bottom')-b.y-b.height:side==='top'?b.y-c.y-border('top'):side==='right'?c.x+c.width-border('right')-b.x-b.width:b.x-c.x-border('left');
  const from=side==='bottom'?[b.x,b.y,b.width,b.height]:side==='top'?[c.x,c.y+border('top')-1,c.width,1]:side==='right'?arr(b):[c.x+border('left')-1,c.y,1,c.height];
  const to=side==='bottom'?[c.x,c.y+c.height-border('bottom'),c.width,1]:side==='top'?arr(b):side==='right'?[c.x+c.width-border('right'),c.y,1,c.height]:arr(b);
  return {value:round(value),from,to,axis:['top','bottom'].includes(side)?'y':'x'};
}
export function inspectComponent(run,spec,cache=new Map()){
  if(!spec.id||!Object.hasOwn(defaults,spec.kind))throw Error('Component needs id and kind image|text|chip|container');
  const shot=safeShot(spec.shot),pageShot=safeShot(spec.pageShot||shot),figmaShot=safeShot(spec.referenceShot||shot);
  const pageFile=path.join(run,'page',`page-${pageShot}.json`),figmaFile=path.join(run,'figma',`figma-${figmaShot}.json`);
  const source=file=>{if(!cache.has(file)){const bytes=fs.readFileSync(file);cache.set(file,{digest:crypto.createHash('sha256').update(bytes).digest('hex'),...(file.endsWith('.json')?{data:JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/,''))}:{})})}return cache.get(file)};
  const P=scopeSource(run,'page',source(pageFile).data),F=spec.reference?scopeSource(run,'figma',source(figmaFile).data):null;
  if(F)checkReferenceFrame(readScope(run),figmaShot,F.frame?.id);
  for(const [data,file] of [[P,pageFile],...(F?[[F,figmaFile]]:[])]){
    validateRaster(data,file.replace(/\.json$/,'.png'));
    if((data.pixelRatio??1)!==1)throw Error('Use the canonical 1x capture for component coordinates; 2x is supplementary evidence');
  }
  const p=select(P,spec.actual),f=F?select(F,spec.reference):null,hash=crypto.createHash('sha256').update(JSON.stringify(spec)).update(scopeFingerprint(readScope(run))||'');
  for(const file of [pageFile,pageFile.replace(/\.json$/,'.png'),...(F?[figmaFile,figmaFile.replace(/\.json$/,'.png')]:[])])hash.update(source(file).digest);
  const checks=[];
  const add=(key,property,a,b,tolerance=.75,extra={})=>{
    const comparable=a!==undefined&&a!==null&&b!==undefined&&b!==null;
    const candidate=comparable?(property==='font-family'?font(a)!==font(b):typeof a==='number'&&typeof b==='number'?Math.abs(a-b)>tolerance:norm(a)!==norm(b)):null;
    checks.push({key,property,reference:a??null,actual:b??null,candidate,status:'pending',...extra});
  };
  const properties=[...new Set([...(spec.kind==='image'?['width','height']:[]),...(spec.properties||defaults[spec.kind])])];
  for(const property of properties){
    if(!/^(width|height|font-family|font-size|font-weight|line-height|border-radius|background-image|padding-(top|right|bottom|left))$/.test(property))throw Error('Unsupported component property');
    const value=e=>{
      if(!e)return null;
      if(property.startsWith('padding-')&&spec.paddingChildren){
        const reference=e===f,data=reference?F:P,child=spec.paddingChildren[reference?'reference':'actual'];
        return edgeGap(e,select(data,child),property.slice(8)).value;
      }
      if(property==='border-radius'&&spec.clippingPolicy==='effective'){
        if(e===f&&spec.referenceClipping)return number(select(F,spec.referenceClipping).style?.[property]);
        const clip=(e.layoutContext||[]).find(a=>/^(hidden|clip)$/.test(a.style?.['overflow-x'])||/^(hidden|clip)$/.test(a.style?.['overflow-y']));
        if(clip)return number(clip.style?.[property]);
      }
      return ['width','height'].includes(property)?rect(e)[property]:['font-family','background-image'].includes(property)?e.style?.[property]:number(e.style?.[property]);
    };
    add(property,property,value(f),value(p),property==='font-weight'?99:property==='font-family'?0:.75);
    if(property==='border-radius'&&f&&!spec.clippingPolicy&&(f.shapeType==='ELLIPSE'||p.shapeType==='ELLIPSE'||String(f.style?.[property]).includes('%')||String(p.style?.[property]).includes('%'))){
      const shape=compareCornerShapes(f,p);if(shape)Object.assign(checks.at(-1),shape);else Object.assign(checks.at(-1),{candidate:null,requiresVisualCheck:true});
    }
    if(property==='background-image'){
      // Gradient strings and stop positions alone do not prove a rendered difference.
      checks.at(-1).requiresVisualCheck=true;
      if(/needs-visual-review/.test(value(f)||''))checks.at(-1).candidate=null;
    }
    if(property==='font-family'&&spec.fontPolicy==='sf-pro-system'&&/^sf pro (text|display)$/i.test(font(value(f)))&&/^(?:-apple-system|blinkmacsystemfont|system-ui|arial|segoe ui)$/i.test(font(value(p))))checks.at(-1).candidate=false;
  }
  if(spec.imagePolicy==='artwork'){
    if(spec.kind!=='image')throw Error('artwork policy requires image kind');
    add('artwork','visible-artwork',null,null,0,{requiresVisualCheck:true});
  }
  for(const edge of spec.edges||[]){
    const a=F?edgeGap(select(F,edge.reference?.container),select(F,edge.reference?.child),edge.side):null;
    const b=edgeGap(select(P,edge.actual?.container),select(P,edge.actual?.child),edge.side);
    add('edge:'+edge.id,'edge-'+edge.side,a?.value,b.value,1,{measurement:a?{axis:b.axis,label:edge.label||edge.side,fromLabel:edge.fromLabel,toLabel:edge.toLabel,a:{from:a.from,to:a.to},b:{from:b.from,to:b.to}}:null});
  }
  if(!checks.length||!f)add('appearance','appearance',null,null,0);
  return {id:spec.id,spec,evidenceHash:hash.digest('hex'),width:P.width||F?.frame?.w,checks,boxes:{a:f?arr(rect(f)):null,b:arr(rect(p))},node:f?{id:f.id,name:f.name||f.text,link:f.link,frame:f.frame}:null,selector:p.sel||spec.actual.selector};
}
export function componentQuestions(run,ledger,{requireFindings=true,cache=new Map()}={}){
  const errors=[];if(ledger.inventoryStatus!=='reviewed')errors.push('Карта компонентов и вариантов не разобрана.');
  if(!Array.isArray(ledger.items))return [...errors,'Нет списка компонентов.'];
  errors.push(...priorityQuestions(readScope(run),ledger.items,run));
  if(!ledger.items.length&&!ledger.reason)errors.push('Пустая карта требует объяснения области проверки.');
  const ids=new Set(),findingsFile=path.join(run,'findings.json'),findings=fs.existsSync(findingsFile)?readJSON(findingsFile).findings||[]:[];
  const decisionsFile=path.join(run,'decisions.json'),decisions=fs.existsSync(decisionsFile)?readJSON(decisionsFile).decisions||{}:{};
  for(const item of ledger.items){
    if(!item.id||ids.has(item.id))errors.push('Нужен уникальный id компонента.');ids.add(item.id);
    const prefix=item.id||'?';
    try{
      const fresh=inspectComponent(run,item.spec,cache);
      if(item.spec.pairing?.status!=='confirmed'||!item.spec.pairing.note)errors.push(`${prefix}: подтвердить роль и соответствие компонентов.`);
      if(fresh.evidenceHash!==item.evidenceHash)errors.push(`${prefix}: доказательства/план изменились; повторить init и просмотр.`);
      if(item.checks?.length!==fresh.checks.length)errors.push(`${prefix}: неполный набор свойств.`);
      for(const c of fresh.checks){
        const result=item.checks?.find(x=>x.key===c.key),status=result?.status;
        const artwork=item.spec.imagePolicy==='artwork'&&['width','height','visible-artwork'].includes(c.property);
        const visualMatch=(artwork||c.property==='background-image')&&!!fresh.boxes.a&&validVisualProof(run,result?.visualProof,{matches:true});
        if(!['matches','issue','hypothesis','not-applicable','accepted'].includes(status)||!result?.note)errors.push(`${prefix}/${c.key}: проверить свойство и указать результат.`);
        else if(status==='matches'&&c.candidate!==false&&!visualMatch)errors.push(`${prefix}/${c.key}: совпадение противоречит измерению или эталон отсутствует.`);
        else if(status==='issue'&&c.candidate===false)errors.push(`${prefix}/${c.key}: измерения совпадают; отдельное визуальное наблюдение оформлять предположением.`);
        else if(status==='not-applicable'){
          const dimension=['width','height'].includes(c.property),scopedDataException=item.spec.kind!=='image'&&dimension&&item.spec.dataDependentProperties?.includes(c.property)&&item.spec.dataDependencyNote;
          if((c.candidate===true||dimension)&&!scopedDataException)errors.push(`${prefix}/${c.key}: различие данных не исключает проверку геометрии.`);
        }
        if(artwork&&['matches','issue'].includes(status)&&!validVisualProof(run,result?.visualProof,{matches:status==='matches'}))errors.push(`${prefix}/${c.key}: pair the rendered artwork, not just layer bounds; attach visualProof.`);
        if(c.requiresVisualCheck&&c.property==='background-image'&&['matches','issue'].includes(status)&&!validVisualProof(run,result?.visualProof))errors.push(`${prefix}/${c.key}: compare the rendered gradient with paired PNG evidence.`);
        const linked=findings.find(f=>f.id===result?.findingId||f.componentAuditKey===prefix+'/'+c.key||f.componentAuditKeys?.includes(prefix+'/'+c.key));
        if(status==='hypothesis'&&c.property==='border-radius'&&c.reference==='ellipse'&&c.actual==='ellipse')errors.push(`${prefix}/${c.key}: equivalent ellipse contours are not a radius hypothesis; keep size separate.`);
        if(status==='hypothesis'&&c.property==='border-radius'&&linked?.css?.length&&!linked.css.some(x=>x.prop?.includes('radius'))&&!linked.observation?.some?.(x=>x.property==='border-radius'))errors.push(`${prefix}/${c.key}: radius hypothesis is linked to a different property; do not attach it to a size bug to close coverage.`);
        if(status==='accepted'&&(!linked||!['notbug','ok','scope','mockup'].includes(decisions[linked.id]?.v)))errors.push(`${prefix}/${c.key}: accepted requires a linked explicit designer decision.`);
        if(['issue','hypothesis'].includes(status)&&linked&&['notbug','mockup'].includes(decisions[linked.id]?.v))errors.push(`${prefix}/${c.key}: reconcile the linked designer decision (${decisions[linked.id].v}); do not overwrite it.`);
        if(requireFindings&&['issue','hypothesis'].includes(status)&&!findings.some(f=>f.componentAuditKey===prefix+'/'+c.key||f.componentAuditKeys?.includes(prefix+'/'+c.key)||f.id===result.findingId))errors.push(`${prefix}/${c.key}: наблюдение не перенесено в findings.`);
      }
    }catch(e){errors.push(`${prefix}: ${e.message}`)}
  }
  return errors;
}
export function componentCoverage(run,seen=new Set()){
  run=fs.realpathSync(run);if(seen.has(run))return {present:false,errors:[],items:0,rows:[]};seen.add(run);
  const file=path.join(run,'component-audit.json');let present=false,errors=[],items=0,rows=[];
  if(fs.existsSync(file)){
    present=true;const ledger=readJSON(file),cache=new Map();errors.push(...componentQuestions(run,ledger,{cache}));items=ledger.items?.length||0;
    rows=(ledger.items||[]).map(item=>{let current=false;try{current=inspectComponent(run,item.spec,cache).evidenceHash===item.evidenceHash}catch{}return {id:item.id,label:item.spec?.label||item.id,shot:item.spec?.shot,width:item.width,variant:item.spec?.variant||item.spec?.state||'default',current,valid:!errors.some(e=>e.startsWith(item.id+':')||e.startsWith(item.id+'/')),checks:item.checks||[]}});
  }
  else errors.push(...priorityQuestions(readScope(run),[],run));
  const findings=path.join(run,'findings.json');
  if(fs.existsSync(findings))for(const page of readJSON(findings).meta?.pages||[]){
    if(!/^[\p{L}\p{N}_-]+$/u.test(page.id))continue;
    const child=path.join(run,page.id);if(!fs.existsSync(child))continue;
    const result=componentCoverage(child,seen);present||=result.present;items+=result.items;errors.push(...result.errors.map(e=>`${page.id}: ${e}`));rows.push(...result.rows.map(r=>({...r,id:page.id+'/'+r.id,shot:page.id+'/'+r.shot})));
  }
  return {present,items,errors,rows};
}
