import fs from 'node:fs';
import path from 'node:path';
import {readJSON} from './json-io.mjs';
import {readScope} from './review-scope.mjs';
import {languageCoverage} from './language-review.mjs';
import {refreshStateSummary} from './state-summary.mjs';
import {summarizeUsage} from './usage-lib.mjs';
import {reviewCoverageComplete} from './state-evidence.mjs';
import {componentCoverage} from './component-audit-lib.mjs';
// Read live ledgers, never trust a browser payload's earlier token snapshot.
export function feedbackData(run){
  const data=readJSON(path.join(run,'findings.json'));data.meta.reviewScope=readScope(run);
  const htmlFile=path.join(run,'report.html');
  if(fs.existsSync(htmlFile)){
    const match=/^const DATA=(.+);\r?$/m.exec(fs.readFileSync(htmlFile,'utf8'));
    if(match){const built=JSON.parse(match[1]);for(const k of ['audience','runDir','skillRelease','skillVersion'])if(built.meta[k]!==undefined)data.meta[k]=built.meta[k]}
  }
  const read=name=>fs.existsSync(path.join(run,name))?readJSON(path.join(run,name)):null;
  const usage=read('token-usage.json'),plan=read('state-plan.json'),language=read('language-review.json');
  data.meta.tokenUsage=usage?summarizeUsage(usage):data.meta.tokenUsage??null;
  refreshStateSummary(run,data,plan);data.meta.statePlan=plan?.states??null;data.meta.interactions=plan?.interactions??null;
  data.meta.imageAudit=read('image-audit.json');data.meta.designInventory=read('figma/design-inventory.json');
  data.meta.componentAudit=read('component-audit.json');data.meta.componentCoverage=componentCoverage(run);
  if(language||data.meta.reviewScope){const result=languageCoverage(run),total=result.total??language?.items.length??0;data.meta.languageReview={total,reviewed:Math.max(0,total-(result.pending??0)),complete:!result.errors.length,errors:result.errors}}
  data.meta.reviewCoverageComplete=reviewCoverageComplete(run);
  return data;
}
