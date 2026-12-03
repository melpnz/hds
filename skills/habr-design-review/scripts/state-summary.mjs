import {stateEvidence} from './state-evidence.mjs';
export function refreshStateSummary(run,data,plan){
  if(!plan)return data;
  data.meta.statePlan=plan.states||[];
  data.meta.coverage=(data.meta.coverage||[]).filter(c=>!c.id?.startsWith('state-plan:'));
  data.meta.unresolvedStates=[];
  for(const s of plan.states||[]){
    if(s.required===false)continue;
    const v=stateEvidence(run,s);
    if(v.captured&&!v.stale&&!v.reviewErrors.length&&s.visualReview?.status==='checked')continue;
    const note=[...v.errors,...v.reviewErrors].join('; ')||s.ownerDecision||'Visual review must be tied to the current screenshot; ask the user about missing states.';
    data.meta.unresolvedStates.push({id:s.id,status:v.captured?'needs-review':'needs-clarification',question:note,ownerDecision:s.ownerDecision??null});
    data.meta.coverage.push({id:'state-plan:'+s.id,area:'State '+s.id,status:'not-checked',note});
  }
  return data;
}
