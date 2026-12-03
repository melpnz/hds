import fs from 'node:fs';
import path from 'node:path';
import {readJSON} from './json-io.mjs';
import {syncFeedback} from './feedback-state.mjs';
export const validFeedbackName=name=>typeof name==='string'&&/^feedback-[\w.-]+\.json$/.test(name);
export const stampRevision=(html,revision)=>{const tag=`<meta name="design-review-revision" content="${revision}">`;return /<meta name="design-review-revision"[^>]*>/.test(html)?html.replace(/<meta name="design-review-revision"[^>]*>/,tag):html.replace('</head>',tag+'</head>')};
export function embedDecisions(html,decisions){
  const tag='<script type="application/json" id="decisions">',i=html.indexOf(tag),j=html.indexOf('</script>',i);
  if(i<0||j<0)throw Error('Report decision slot is missing');
  return html.slice(0,i+tag.length)+JSON.stringify(decisions).replace(/</g,'\\u003c')+html.slice(j);
}
export async function acquireReportLock(run){
  const file=path.join(run,'.report-write.lock'),start=Date.now();
  for(;;){try{const fd=fs.openSync(file,'wx');fs.writeFileSync(fd,JSON.stringify({pid:process.pid,at:new Date().toISOString()}));return ()=>{fs.closeSync(fd);fs.unlinkSync(file)}}catch(e){if(e.code!=='EEXIST')throw e;if(Date.now()-start>10000)throw Error('Report is locked by another writer: '+file);await new Promise(r=>setTimeout(r,40))}}
}
export async function withReportLock(run,fn){const release=await acquireReportLock(run);try{return await fn()}finally{release()}}
export function writeAtomicSync(file,text){
  const tmp=file+'.'+process.pid+'.tmp';fs.writeFileSync(tmp,text);fs.renameSync(tmp,file);
}
// Called with the run lock held; decisions.json is the final commit marker.
export function commitBuiltReport(run,html,data){
  const decFile=path.join(run,'decisions.json'),doc=fs.existsSync(decFile)?readJSON(decFile):{},decisions=doc.decisions||{};
  const available=fs.readdirSync(run).filter(validFeedbackName);
  if(doc.feedbackName&&!validFeedbackName(doc.feedbackName))throw Error('Invalid feedback filename');
  if(!doc.feedbackName&&available.length>1)throw Error('Multiple feedback files: choose feedbackName in decisions.json before rebuilding');
  const feedbackName=doc.feedbackName||available[0]||null,revision=(doc.revision||0)+1,savedAt=new Date().toISOString(),contentRevision=data.meta.contentRevision;
  const next=stampRevision(embedDecisions(html,decisions),revision);
  if(feedbackName){const target=path.join(run,feedbackName),seed=fs.existsSync(target)?readJSON(target):{};writeAtomicSync(target,JSON.stringify(syncFeedback(seed,data,decisions,{revision,contentRevision,savedAt}),null,1))}
  writeAtomicSync(path.join(run,'report.html'),next);
  writeAtomicSync(decFile,JSON.stringify({...doc,savedAt,revision,contentRevision,feedbackName,decisions},null,1));
  return decisions;
}
