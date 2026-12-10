import os from 'node:os';
import assert from 'node:assert/strict';
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {PNG} from 'pngjs';import {chromium} from 'playwright';
import {createContextMatcher} from '../scripts/context-match.mjs';
import {captureDetails} from '../scripts/capture-details.mjs';
import {reportContentRevision} from '../scripts/feedback-state.mjs';
import {acquireReportLock} from '../scripts/report-commit.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(process.env.DR_TEST_ROOT || (fs.existsSync('D:/agent-sync/backups') ? 'D:/agent-sync/backups' : os.tmpdir()), 'dr-context-finalize-'));
const write=(f,d)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(d,null,2))};const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const build=run=>execFileSync(process.execPath,[path.join(skill,'scripts/build-report.mjs'),run],{encoding:'utf8',windowsHide:true});
const asyncBuild=run=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,[path.join(skill,'scripts/build-report.mjs'),run],{windowsHide:true});let out='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>out+=b);p.on('close',c=>c?reject(Error(out)):resolve())});
const f={id:'f',text:'School name',path:'Section / Карточка курса / School name',kind:'text',box:{x:0,y:0,width:100,height:20}},p={id:1,text:'School name',tag:'div',sel:'.school',box:{x:0,y:0,width:100,height:20},semanticContext:{section:'Популярные онлайн-школы',kind:null}};
let matcher=createContextMatcher({elements:[f]},{elements:[p]});assert.equal(matcher.compatible(f,p).ok,false);
p.semanticContext={};matcher=createContextMatcher({elements:[f]},{elements:[p]});assert.equal(matcher.compatible(f,p).uncertain,true);assert.equal(matcher.uncertainties.length,1);
p.semanticContext={kind:'course-card'};assert(createContextMatcher({elements:[f]},{elements:[p]}).compatible(f,p).ok);
const plain={...f,path:'Header / Label'};assert(createContextMatcher({elements:[plain]},{elements:[{...p,semanticContext:{}}]}).compatible(plain,{...p,semanticContext:{}}).ok);
const browser=await chromium.launch();
try{
  const page=await browser.newPage();await page.setContent('<section><h2>Latest reviews</h2><article><img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="><a href="/users/demo">Author</a><p>Достоинства: Good</p><p>Недостатки: None</p><a href="/courses/123" data-dr="1">Course name</a></article></section>');
  const details=await page.evaluate(captureDetails);assert.equal(details.elements['1'].semanticContext.kind,'review-card');assert.equal(details.elements['1'].semanticContext.role,'course-tag');
  const run=path.join(root,'run');fs.mkdirSync(run);const png=new PNG({width:320,height:200});png.data.fill(255);for(const n of ['a.png','b.png'])fs.writeFileSync(path.join(run,n),PNG.sync.write(png));
  const data={meta:{title:'Rebuild fixture',audience:'designer',widths:[{id:'320',w:320,aImg:'a.png',bImg:'b.png'}]},findings:[{id:'D',kind:'bug',title:'Finding',why:'Observed',fix:'Check',severity:'minor',category:'state',widths:[320],props:[],css:[],evidence:[{shot:'320',a:[0,0,100,30],b:[0,0,100,30]}]}],matches:[]};write(path.join(run,'findings.json'),data);
  const usage=running=>({schema:'design-review-usage/1',stages:[{stage:'report',status:running?'running':'reported',startedAt:'2026-11-16T10:00:00Z',endedAt:running?null:'2026-11-16T10:01:00Z',provider:'codex',tokens:running?null:{input:100,output:10,cachedInput:90,total:110}}]});
  write(path.join(run,'token-usage.json'),usage(true));build(run);assert.equal(fs.readdirSync(run).filter(n=>n.startsWith('feedback-')).length,0);
  const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
  const server=spawn(process.execPath,[path.join(skill,'scripts/serve-report.mjs'),run,'--port',String(port)],{stdio:'ignore',windowsHide:true});
  try{
    const url=`http://127.0.0.1:${port}/`;for(let n=0;;n++){try{if((await fetch(url+'api/ping')).ok)break}catch{}if(n>100)throw Error('Server did not start');await new Promise(r=>setTimeout(r,40))}
    await page.goto(url);await page.click('[data-tab=report]');assert(await page.evaluate(()=>doSave(true)));
    await page.evaluate(()=>setDecision('D',{v:'bug',note:'Designer note'}));assert(await page.evaluate(()=>doSave(true)));
    let doc=read(path.join(run,'decisions.json'));let feedback=read(path.join(run,doc.feedbackName));assert.equal(feedback.tokenUsage.stages.find(s=>s.stage==='report').status,'running');
    // Finish the ledger, then rebuild without clicking Report again.
    write(path.join(run,'token-usage.json'),usage(false));data.findings[0].title='Final finding';write(path.join(run,'findings.json'),data);build(run);
    let next=read(path.join(run,'decisions.json'));feedback=read(path.join(run,next.feedbackName));
    assert(next.revision>doc.revision);assert.equal(next.contentRevision,reportContentRevision(run));assert.equal(feedback.contentRevision,next.contentRevision);assert.equal(feedback.revision,next.revision);assert.equal(feedback.findings[0].title,'Final finding');assert.equal(feedback.findings[0].note,'Designer note');assert.equal(feedback.findings[0].verdict,'bug');assert.equal(feedback.tokenUsage.totals.total,110);assert.equal(feedback.tokenUsage.stages.find(s=>s.stage==='report').status,'reported');
    const html=fs.readFileSync(path.join(run,'report.html'),'utf8');assert(html.includes(`name="design-review-revision" content="${next.revision}"`));assert(html.includes('Designer note'));
    await page.evaluate(()=>setDecision('D',{note:'Stale overwrite'}));assert.equal(await page.evaluate(()=>doSave(true)),false);assert.equal(read(path.join(run,'decisions.json')).decisions.D.note,'Designer note');
    await page.reload();await page.evaluate(()=>setDecision('D',{note:'After rebuild'}));assert(await page.evaluate(()=>doSave(true)));next=read(path.join(run,'decisions.json'));feedback=read(path.join(run,next.feedbackName));assert.equal(feedback.tokenUsage.totals.total,110);assert.equal(feedback.findings[0].note,'After rebuild');
    // The builder waits for the shared writer lock, then reads the latest decisions.
    const release=await acquireReportLock(run);let finished=false;const pending=asyncBuild(run).then(()=>{finished=true});await new Promise(r=>setTimeout(r,200));assert(!finished);release();await pending;
    next=read(path.join(run,'decisions.json'));feedback=read(path.join(run,next.feedbackName));assert.equal(feedback.revision,next.revision);assert.equal(feedback.findings[0].note,'After rebuild');assert(!fs.existsSync(path.join(run,'.report-write.lock')));
  }finally{server.kill()}
}finally{await browser.close()}
console.log('Component identity, uncertain matches, live ledger finalization, preserved decisions and writer locking passed. '+root);
