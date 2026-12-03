import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {readJSON} from './json-io.mjs';
import {readScope,scopeFingerprint} from './review-scope.mjs';
import {validVisualProof} from './visual-geometry.mjs';
export function imageShotHash(run,shot){
  if(!/^[\p{L}\p{N}_-]+$/u.test(shot))throw Error('Invalid image shotId');
  const file=path.join(run,'page',`page-${shot}.json`),png=file.replace(/\.json$/,'.png');
  return crypto.createHash('sha256').update(fs.readFileSync(file)).update(fs.readFileSync(png)).digest('hex');
}
export function imageAuditQuestions(run,ledger){
  const errors=[],hashes=new Map();
  const signature=scopeFingerprint(readScope(run));
  if(signature!==ledger.scopeSignature&&(signature||ledger.scopeSignature))errors.push('Image scope changed or missing; re-init the image inventory');
  for(const item of ledger.images||[]){
    const id=item.selector||item.id;
    if(item.status==='not-applicable'?!item.note:item.status!=='checked'||!item.reference||!item.evidence?.length)errors.push(`${id}: не проверено содержимое изображения.`);
    if(ledger.schema!=='design-review-images/2')continue; // Old ledgers require an explicit re-init to migrate.
    const g=item.geometry;
    if(!['checked','visual-only'].includes(g?.status)||!g?.note||!g.evidence?.length){errors.push(`${id}: содержимое и геометрию проверять отдельно.`);continue;}
    for(const shot of new Set(item.shots||[])){
      try{if(!hashes.has(shot))hashes.set(shot,imageShotHash(run,shot));if(item.evidenceHashes?.[shot]!==hashes.get(shot))errors.push(`${id}/${shot}: снимок изменился, повторить проверку геометрии.`)}catch{errors.push(`${id}/${shot}: нет реальных JSON/PNG.`)}
      const check=g.byShot?.find(c=>c.shot===shot);
      if(!check||!['matches','issue','hypothesis'].includes(check.result)||!check.note){errors.push(`${id}/${shot}: нет результата проверки контейнера.`);continue;}
      const artwork=g.comparison==='artwork';
      const visualMatch=artwork&&validVisualProof(run,check.visualProof,{matches:true});
      if(artwork&&['matches','issue'].includes(check.result)&&!validVisualProof(run,check.visualProof,{matches:check.result==='matches'}))errors.push(`${id}/${shot}: compare visible artwork with paired visualProof, not only its layer bounds.`);
      if(!Array.isArray(check.actualSize)||check.actualSize.length!==2||check.actualSize.some((v,i)=>v!==item.displaySize[i]))errors.push(`${id}/${shot}: фактический размер не соответствует снимку.`);
      if(g.status==='checked'){
        if(!g.reference||!Array.isArray(check.referenceSize)||check.referenceSize.length!==2||check.referenceSize.some(v=>!Number.isFinite(v)||v<=0))errors.push(`${id}/${shot}: нет размера эталона.`);
        else if(check.result==='matches'&&check.referenceSize.some((v,i)=>Math.abs(v-item.displaySize[i])>.75)&&!visualMatch)errors.push(`${id}/${shot}: вывод о совпадении противоречит размерам.`);
      }else if(check.result!=='hypothesis')errors.push(`${id}/${shot}: без эталона допустима только визуальная оценка.`);
    }
  }
  return errors;
}
export function imageAuditCoverage(run,seen=new Set()){
  run=fs.realpathSync(run);if(seen.has(run))return {present:false,errors:[],images:0};seen.add(run);
  const file=path.join(run,'image-audit.json'),result={present:fs.existsSync(file),errors:[],images:0};
  if(result.present){const ledger=readJSON(file);result.images=ledger.images?.length||0;result.errors.push(...imageAuditQuestions(run,ledger))}
  const findings=path.join(run,'findings.json');if(fs.existsSync(findings))for(const page of readJSON(findings).meta?.pages||[]){
    if(!/^[\p{L}\p{N}_-]+$/u.test(page.id)||!fs.existsSync(path.join(run,page.id)))continue;
    const child=imageAuditCoverage(path.join(run,page.id),seen);result.present||=child.present;result.images+=child.images;result.errors.push(...child.errors.map(e=>`${page.id}: ${e}`));
  }
  return result;
}
