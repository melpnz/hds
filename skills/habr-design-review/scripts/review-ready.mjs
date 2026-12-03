import fs from 'node:fs';import path from 'node:path';
import {readJSON} from './json-io.mjs';
import {stateEvidence} from './state-evidence.mjs';
import {interactionQuestions} from './interaction-plan.mjs';
import {componentCoverage} from './component-audit-lib.mjs';
import {imageAuditCoverage} from './image-audit-lib.mjs';
import {isMain} from './cli-main.mjs';
import {reportContentRevision} from './feedback-state.mjs';
import {readScope} from './review-scope.mjs';
import {languageCoverage} from './language-review.mjs';
import {layerComparisonErrors} from './layer-comparison.mjs';
export function reviewReadiness(run){
  const errors=[],warnings=[],planFile=path.join(run,'state-plan.json'),findingsFile=path.join(run,'findings.json');
  if(!fs.existsSync(findingsFile))return {ready:false,errors:['Missing findings.json'],warnings};
  try{readScope(run)}catch(e){return {ready:false,errors:[e.message],warnings};}
  const data=readJSON(findingsFile);
  errors.push(...languageCoverage(run).errors);
  for(const finding of data.findings||[])errors.push(...layerComparisonErrors(finding).map(e=>finding.id+': '+e));
  if(fs.existsSync(planFile)){
    const plan=readJSON(planFile);errors.push(...interactionQuestions(plan));
    for(const s of plan.states||[])if(s.required!==false){const v=stateEvidence(run,s);if(!v.captured||v.stale||v.reviewErrors.length||s.visualReview?.status!=='checked')errors.push(s.id+': '+([...v.errors,...v.reviewErrors].join('; ')||'Needs current visual review'));}
  }else warnings.push('Legacy run has no state-plan; coverage is not established by this check');
  errors.push(...componentCoverage(run).errors,...imageAuditCoverage(run).errors);
  const usageFile=path.join(run,'token-usage.json');
  if(fs.existsSync(usageFile)&&readJSON(usageFile).stages?.some(s=>s.status==='running'))errors.push('A token stage is still running; finish it and rebuild the report');
  const report=path.join(run,'report.html');
  if(fs.existsSync(report)){
    const match=/^const DATA=(.+);\r?$/m.exec(fs.readFileSync(report,'utf8'));
    if(match){const built=JSON.parse(match[1]);
      if(built.meta?.contentRevision!==reportContentRevision(run))warnings.push('HTML contentRevision is stale; rebuild report');
      const p=fs.existsSync(planFile)?readJSON(planFile):null;
      for(const s of p?.states||[])if(built.meta?.unresolvedStates?.some(x=>x.id===s.id)){
        const v=stateEvidence(run,s);if(v.captured&&!v.stale&&!v.reviewErrors.length&&s.visualReview?.status==='checked')warnings.push('Stale HTML state warning: '+s.id+'; rebuild report');
      }
    }else warnings.push('Cannot inspect embedded report data');
  }else warnings.push('No report.html yet');
  const plan=fs.existsSync(planFile)?readJSON(planFile):null;
  const limitations=(plan?.interactions?.items||[]).filter(i=>i.disposition==='exclude'&&i.exclusionKind!=='out-of-scope').map(i=>({element:i.element,state:i.state,reason:i.reason}));
  return {ready:!errors.length&&!warnings.length,errors,warnings,...(limitations.length?{coverageComplete:false,limitations}:{} )};
}
if(isMain(import.meta.url)){
  if(!process.argv[2])throw Error('Usage: review-ready.mjs <run> (read-only)');
  const result=reviewReadiness(path.resolve(process.argv[2]));console.log(JSON.stringify(result,null,2));if(!result.ready)process.exitCode=1;
}
