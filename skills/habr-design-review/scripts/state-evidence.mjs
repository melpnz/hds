import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {readJSON} from './json-io.mjs';
import {validateRaster} from './visual-geometry.mjs';
import {interactionQuestions} from './interaction-plan.mjs';
import {componentCoverage} from './component-audit-lib.mjs';
import {imageAuditCoverage} from './image-audit-lib.mjs';
import {assertionEvidenceErrors} from './control-assertions.mjs';
import {readScope,scopeSource} from './review-scope.mjs';
import {languageCoverage} from './language-review.mjs';
import {layerComparisonErrors} from './layer-comparison.mjs';
export function stateEvidence(run,state){
  const ids=state.shots||[state.pageShot||state.id],shots=[],errors=[],reviewErrors=[];
  if(!Array.isArray(ids)||!ids.length)return {captured:false,hash:null,stale:true,errors:['Нет конкретных снимков состояния'],reviewErrors:[],shots:[],checks:[]};
  for(const id of ids){
    if(typeof id!=='string'||!/^[\p{L}\p{N}_-]+$/u.test(id)){errors.push('Недопустимый shotId');continue;}
    const file=path.join(run,'page',`page-${id}.json`),png=file.replace(/\.json$/,'.png');
    if(!fs.existsSync(file)||!fs.existsSync(png)){errors.push(`Нет пары JSON/PNG для ${id}`);continue;}
    const data=readJSON(file);
    try{scopeSource(run,'page',data)}catch(e){reviewErrors.push(e.message);}
    const planFile=path.join(run,'state-plan.json'),plan=fs.existsSync(planFile)?readJSON(planFile):null;
    const declared=[...(state.assertions||[]),...(plan?.interactions?.items||[]).filter(i=>i.disposition==='include'&&(i.shots||[]).includes(id)).flatMap(i=>i.assertions||[])];
    if(declared.length)reviewErrors.push(...assertionEvidenceErrors(data,declared));
    try{validateRaster(data,png)}catch(e){errors.push(e.message);}
    if(data.stepErrors?.length||data.stateReached===false)errors.push(`Состояние ${id} не достигнуто`);
    if(state.expectedState&&data.state!==state.expectedState)errors.push(`Снимок ${id} снят в другом состоянии`);
    shots.push({id,data,hash:crypto.createHash('sha256').update(fs.readFileSync(file)).update(fs.readFileSync(png)).digest('hex')});
  }
  const hash=crypto.createHash('sha256').update(shots.map(s=>s.id+':'+s.hash).join('|')).digest('hex');
  const checks=shots.flatMap(s=>s.data.stateObservation?.checks||[]);
  if(state.visualReview?.result==='matches'&&checks.some(c=>c.matches===false))reviewErrors.push('Вывод «совпадает» противоречит записанным проверкам состояния');
  const stale=state.visualReview?.status==='checked'&&state.visualReview.evidenceHash!==hash;
  return {captured:shots.length===ids.length&&!errors.length,hash,stale,errors,reviewErrors,shots:shots.map(s=>s.id),checks};
}
export function reviewCoverageComplete(run){
  try{readScope(run)}catch{return false;}
  if(languageCoverage(run).errors.length)return false;
  const findingsFile=path.join(run,'findings.json');
  if(fs.existsSync(findingsFile)&&readJSON(findingsFile).findings?.some(f=>layerComparisonErrors(f).length))return false;
  if(componentCoverage(run).errors.length)return false;
  if(imageAuditCoverage(run).errors.length)return false;
  const file=path.join(run,'state-plan.json');if(!fs.existsSync(file))return true;
  const plan=readJSON(file);
  if(interactionQuestions(plan).length)return false;
  if(plan.interactions?.items?.some(i=>i.disposition==='exclude'&&i.exclusionKind!=='out-of-scope'))return false;
  return (plan.states||[]).every(s=>{if(s.required===false)return true;const v=stateEvidence(run,s);return v.captured&&!v.stale&&!v.reviewErrors.length&&s.visualReview?.status==='checked'});
}
