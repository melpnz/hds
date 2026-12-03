import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {readJSON} from './json-io.mjs';import {isMain} from './cli-main.mjs';
export function readScope(run){
  const file=path.join(run,'review-scope.json');if(!fs.existsSync(file))return null;
  const scope=readJSON(file);
  if(scope.schema!=='design-review-scope/1'||scope.status!=='confirmed'||scope.basis!=='user'||typeof scope.userStatement!=='string'||!scope.userStatement.trim()||!['page','components'].includes(scope.mode))throw Error('Review scope is unclear: ask the user what to inspect and record their answer');
  if(scope.mode==='components'&&!scope.sources)throw Error('Component scope needs per-source roots');
  if(scope.interfaceRoles||scope.priorities?.length){
    const roles=scope.interfaceRoles;
    if(typeof roles?.statement!=='string'||!roles.statement.trim()||typeof roles.variesByRole!=='boolean')throw Error('Ask whether the interface differs by role and record the answer before comparing priority blocks');
    if(roles.variesByRole){
      const {expected,observed}=roles;
      if(typeof expected!=='string'||!expected.trim()||!Array.isArray(observed)||observed.length<2||new Set(observed.map(entry=>entry?.source)).size!==observed.length||observed.some(entry=>!entry?.source||entry.role!==expected||typeof entry.evidence!=='string'||!entry.evidence.trim()))throw Error('Map matching user roles and record the observed evidence on both sides before comparing');
    }
  }
  if(scope.priorities!==undefined){
    if(!Array.isArray(scope.priorities))throw Error('Priorities must be a list of blocks');
    const ids=new Set();
    for(const block of scope.priorities){
      if(!block?.id||ids.has(block.id)||!block.label||!Array.isArray(block.layouts)||!block.layouts.length)throw Error('Each priority block needs a unique ID, label and layouts');
      ids.add(block.id);
      for(const layout of block.layouts){
        if(!layout?.shot||!Array.isArray(layout.parts)||!layout.parts.length||layout.parts.some(part=>typeof part!=='string'||!part.trim()))throw Error('Each priority layout needs a shot ID and applicable component roles');
      }
    }
  }
  return scope;
}

export function inheritPriorityScope(origin,run){
  const file=path.join(run,'review-scope.json');
  if(fs.existsSync(file))return;
  const previous=path.join(origin,'review-scope.json');
  if(!fs.existsSync(previous)||!readJSON(previous).priorities?.length)return;
  const scope=readScope(origin);
  fs.mkdirSync(run,{recursive:true});
  fs.writeFileSync(file,JSON.stringify(scope,null,2),{flag:'wx'});
}

export function priorityQuestions(scope,items,run){
  const missing=[];
  if(!scope?.priorities?.length)return missing;
  const report=path.join(run,'findings.json'),page=path.join(run,'page');
  const shots=new Map();
  if(fs.existsSync(report)){
    for(const entry of readJSON(report).meta?.widths||[]){
      if(!entry.page&&Number(entry.w)>0)shots.set(String(entry.id),Number(entry.w));
    }
  }
  if(fs.existsSync(page))for(const file of fs.readdirSync(page)){
    const match=/^page-((\d+)(?:-[\w-]+)?)\.json$/.exec(file);
    if(match&&!shots.has(match[1]))shots.set(match[1],Number(match[2]));
  }
  for(const block of scope?.priorities||[]){
    const covered=new Set(block.layouts.map(layout=>shots.get(layout.shot)));
    for(const width of new Set(shots.values())){
      if(!covered.has(width))missing.push(`${block.label} / ${width} px: выбрать кадр и проверить части целевого блока.`);
    }
    for(const {shot,parts} of block.layouts){
      for(const part of parts){
        const found=items.some(({spec,checks})=>spec?.priority===block.id&&spec?.part===part&&(spec.pageShot||spec.shot)===shot&&checks?.length);
        if(!found)missing.push(`${block.label} / ${shot}: «${part}» — нет проверки в карте компонентов.`);
      }
    }
  }
  return missing;
}

export function checkReferenceFrame(scope,shot,frameId){
  const expected=scope?.interfaceRoles?.figmaFrames?.[shot];
  if(expected&&expected!==frameId)throw Error(`Figma frame ${frameId} does not match the confirmed role for ${shot} (expected ${expected})`);
}
export const scopeFingerprint=scope=>scope?crypto.createHash('sha256').update(JSON.stringify(scope)).digest('hex'):null;
export function sourceScope(scope,source){
  if(!scope||scope.mode==='page')return null;
  const entry=scope.sources[source];
  if(!entry)throw Error('No confirmed scope roots for '+source+'; ask the user or map the explicitly named component');
  const roots=source==='figma'?entry.nodeIds:entry.selectors;
  if(!Array.isArray(roots)||!roots.length||roots.some(x=>typeof x!=='string'||!x.trim()))throw Error('Scope requires explicit roots for '+source);
  return roots;
}
export function scopeSource(run,source,data){
  const scope=readScope(run),roots=sourceScope(scope,source);if(!roots)return data;
  let include;
  if(source==='figma'){
    include=e=>roots.includes(e.id)||(e.ancestorIds||[]).some(id=>roots.includes(id));
    if(!(data.elements||[]).some(include))throw Error('No Figma elements in the declared scope; export the requested nodes with ancestry');
  }else{
    if(JSON.stringify(data.scopeSelectors)!==JSON.stringify(roots))throw Error('Scope selectors changed or were not captured; recapture the same state with the confirmed scope');
    if(!(data.elements||[]).some(e=>e.inReviewScope===true))throw Error('Scope root not visible in this shot; confirm the state or declare roots for each responsive variant');
    include=e=>e.inReviewScope===true;
  }
  return {...data,elements:(data.elements||[]).filter(include),measured:(data.measured||[]).filter(include)};
}
if(isMain(import.meta.url)){
  const [run,action='get',plan]=process.argv.slice(2);if(!run)throw Error('Usage: review-scope.mjs <run> get|init|set <plan.json>');
  const file=path.join(run,'review-scope.json');
  if(action==='init'){if(fs.existsSync(file))throw Error('Scope already exists');fs.mkdirSync(run,{recursive:true});fs.writeFileSync(file,JSON.stringify({schema:'design-review-scope/1',status:'pending'},null,2));console.log(JSON.stringify({status:'ask-user',question:'What changed, and should the rest of the page be inspected?'}));}
  else if(action==='set'){if(!plan)throw Error('Pass a plan with the explicit user statement');const value=readJSON(plan);const old=fs.existsSync(file)?fs.readFileSync(file):null;fs.writeFileSync(file,JSON.stringify(value,null,2));try{readScope(run)}catch(e){if(old)fs.writeFileSync(file,old);else fs.unlinkSync(file);throw e;}console.log(JSON.stringify({status:'confirmed',mode:value.mode}));}
  else if(action==='inherit'){
    if(!plan||!fs.statSync(plan).isDirectory())throw Error('Pass the previous run directory');
    inheritPriorityScope(plan,run);
    console.log(JSON.stringify(readScope(run)||{status:'no-prior-priorities',question:'Recover the target block from the original user task'}));
  }
  else if(action==='get')console.log(JSON.stringify(readScope(run)||{status:'legacy-unset',question:'Ask the user if the task does not already specify scope'}));
  else throw Error('Unknown scope action');
}
