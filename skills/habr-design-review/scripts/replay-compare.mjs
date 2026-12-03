import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {readJSON} from './json-io.mjs';

const current=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const [baseline,...runs]=process.argv.slice(2);
if(!baseline||!runs.length)throw Error('Usage: replay-compare.mjs <baseline skill directory> <saved run> [...]');
const root=fs.mkdtempSync(path.join(process.env.DR_REPLAY_DIR||os.tmpdir(),'dr-replay-'));
const reports=[];
for(const [index,source] of runs.entries()){
  const run=path.join(root,String(index+1));
  fs.mkdirSync(run);
  for(const name of ['page','figma']){
    const dir=path.join(run,name);
    fs.mkdirSync(dir);
    for(const entry of fs.readdirSync(path.join(source,name),{withFileTypes:true})){
      if(entry.isFile()&&entry.name.endsWith('.json'))fs.copyFileSync(path.join(source,name,entry.name),path.join(dir,entry.name));
    }
  }
  for(const name of ['findings.json','state-plan.json','review-scope.json']){
    if(fs.existsSync(path.join(source,name)))fs.copyFileSync(path.join(source,name),path.join(run,name));
  }
  const execute=(skill,out,flags=[])=>{
    execFileSync(process.execPath,[path.join(skill,'scripts','match-figma.mjs'),run,'--out',out,...flags],{stdio:['ignore','pipe','pipe'],windowsHide:true});
    return {report:readJSON(path.join(run,out)),pairs:readJSON(path.join(run,'match-pairs.json'))};
  };
  const before=execute(baseline,'before.json');
  const after=execute(current,'after.json',['--diagnostics']);
  const {meta:{createdAt:beforeDate,...beforeMeta},...beforeBody}=before.report;
  const {meta:{createdAt:afterDate,...afterMeta},...afterBody}=after.report;
  const equal=isDeepStrictEqual([beforeMeta,beforeBody,before.pairs],[afterMeta,afterBody,after.pairs]);
  reports.push({source,findingsBefore:before.report.findings.length,findingsAfter:after.report.findings.length,equal,diagnostics:path.join(run,'match-diagnostics.json')});
}
console.log(JSON.stringify({root,reports},null,2));
if(reports.some(report=>!report.equal))process.exitCode=1;
