// Pure functions; the same metrics code is used by the browser and server.
import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {readJSON} from './json-io.mjs';
import {prepareRecommendations} from './recommendations.mjs';
export function reportContentRevision(run){
  const file=path.join(run,'findings.json'),data=readJSON(file),hash=crypto.createHash('sha256').update(fs.readFileSync(file));
  for(const name of ['state-plan.json','component-audit.json','image-audit.json','review-scope.json','language-review.json']){const file=path.join(run,name);if(fs.existsSync(file))hash.update(fs.readFileSync(file));}
  for(const page of data.meta.pages||[])if(/^[\p{L}\p{N}_-]+$/u.test(page.id))for(const name of ['component-audit.json','image-audit.json']){const file=path.join(run,page.id,name);if(fs.existsSync(file))hash.update(page.id+'/'+name).update(fs.readFileSync(file));}
  const seen=new Set();for(const w of data.meta.widths||[])for(const key of ['aImg','bImg','cImg','figmaImg','pageImg','diffImg'])if(w[key]&&!seen.has(w[key])){
    seen.add(w[key]);const f=path.resolve(run,w[key]);hash.update(w[key]);if(fs.existsSync(f))hash.update(fs.readFileSync(f));
  }
  return hash.digest('hex');
}
export function reviewMetrics(data,decisions){
  const bugs=data.findings.filter(f=>f.kind==='bug'),outside=['mockup','scope'],v=f=>decisions[f.id]?.v;
  const ai=bugs.filter(f=>f.foundBy!=='designer'),tp=ai.filter(f=>['bug','ok'].includes(v(f))),fp=ai.filter(f=>v(f)==='notbug');
  const missed=[...(decisions.__missed?.items||data.missed||[]),...bugs.filter(f=>f.foundBy==='designer'&&!['notbug',...outside].includes(v(f)))];
  const pending=bugs.filter(f=>!v(f)).length,discuss=bugs.filter(f=>v(f)==='discuss').length;
  const reviewedFully=!!decisions.__review?.full&&(!data.meta.contentRevision||decisions.__review?.contentRevision===data.meta.contentRevision);
  const p=tp.length+fp.length?tp.length/(tp.length+fp.length):null;
  const r=reviewedFully&&data.meta.reviewCoverageComplete!==false&&!pending&&!discuss&&tp.length+missed.length?tp.length/(tp.length+missed.length):null;
  const source=src=>{const t=tp.filter(f=>(f.auto?'auto':'agent')===src).length,n=fp.filter(f=>(f.auto?'auto':'agent')===src).length;return {tp:t,fp:n,precision:t+n?+(t/(t+n)).toFixed(3):null}};
  return {tp:tp.length,fp:fp.length,missed:missed.length,pending,discuss,precision:p===null?null:+p.toFixed(3),recall:r===null?null:+r.toFixed(3),f1:p!==null&&r!==null?(p+r?+(2*p*r/(p+r)).toFixed(3):0):null,reviewedFully,bySource:{auto:source('auto'),agent:source('agent')}};
}
export function syncFeedback(seed,data,decisions,{revision,contentRevision,savedAt}){
  data={...data,findings:data.findings.map(f=>({...f,css:[...(f.css||[])],measuredCss:[...(f.measuredCss||[])]}))};
  prepareRecommendations(data);
  const current={...data,meta:{...data.meta,contentRevision}};
  const previous=new Map((seed.findings||[]).map(f=>[f.id,f]));
  const m=data.meta,run={...(seed.run||{})};
  for(const [key,value] of Object.entries({title:m.title,audience:m.audience,dir:m.runDir,skillVersion:m.skillVersion,skillRelease:m.skillRelease,testUrl:m.testUrl,figmaUrl:m.figmaUrl,createdAt:m.createdAt,state:m.state,widths:m.widths?.map(w=>w.w),pages:m.pages}))if(value!==undefined)run[key]=value;
  return {...seed,schema:'design-review-feedback/1',run,exportedAt:savedAt,revision,contentRevision,decisions,metrics:reviewMetrics(current,decisions),
    reviewScope:m.reviewScope??null,tokenUsage:m.tokenUsage??null,statePlan:m.statePlan??null,interactionPlan:m.interactions??null,imageAudit:m.imageAudit??null,componentAudit:m.componentAudit??null,componentCoverage:m.componentCoverage??null,languageReview:m.languageReview??null,designInventory:m.designInventory??null,
    findings:data.findings.map(f=>{const d=decisions[f.id]||{},old=previous.get(f.id);return {...old,...f,source:f.auto?'auto':'agent',verdict:d.v||null,reason:d.reason||null,reasonLabel:old?.reason===d.reason?old?.reasonLabel:undefined,note:d.note||undefined,noteScope:d.scope||undefined}}),
    missed:decisions.__missed?.items||data.missed||[],skillNotes:Object.entries(decisions).filter(([k,d])=>!k.startsWith('__')&&d.scope==='skill'&&d.note).map(([id,d])=>({id,note:d.note}))};
}
