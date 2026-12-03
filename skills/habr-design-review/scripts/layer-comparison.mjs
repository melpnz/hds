export function layerComparisonErrors(finding){
  if(finding.auditType!=='layer-stack')return [];
  if(finding.kind==='improvement'&&finding.basis==='visual-heuristic'&&finding.severity==='discuss')return [];
  const c=finding.layerComparison;
  if(c?.basis==='owner-confirmed'&&c.ownerDecision&&c.note)return [];
  if(!c||!c.note||c.referenceVisible!==true||c.sameScenario!==true||c.comparableContent!==true)return ['Layer-stack claim needs the same scenario, comparable content and a visible reference; ask the designer instead of guessing an occluded background'];
  return [];
}
