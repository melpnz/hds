import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import http from 'node:http';
import {spawn,execFile,execFileSync} from 'node:child_process';import {fileURLToPath,pathToFileURL} from 'node:url';import {chromium} from 'playwright';import {PNG} from 'pngjs';
import {allocateShotIds} from '../scripts/shot-ids.mjs';import {captureAccess} from '../scripts/access-lib.mjs';import {stateEvidence} from '../scripts/state-evidence.mjs';
import {reviewMetrics} from '../scripts/feedback-state.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(fs.existsSync('D:/agent-sync/backups')?'D:/agent-sync/backups':os.tmpdir(),'dr-capture-revisions-'));
const write=(f,data)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(data))};
const cli=(script,...args)=>execFileSync(process.execPath,[path.join(skill,'scripts',script),...args],{encoding:'utf8'});
const asyncCLI=(script,...args)=>new Promise((resolve,reject)=>execFile(process.execPath,[path.join(skill,'scripts',script),...args],{windowsHide:true},(e,stdout,stderr)=>e?reject(e):resolve({stdout,stderr})));
const frames=[{id:'1:1',w:320,state:'post'},{id:'2:2',w:320,state:'post'}];assert.equal(new Set(allocateShotIds(frames).map(f=>f.shotId)).size,2);assert.deepEqual(allocateShotIds([...frames].reverse().map(f=>({...f}))).map(f=>f.shotId).sort(),frames.map(f=>f.shotId).sort());
assert.notEqual(allocateShotIds([{id:'2:2',w:320,state:'post'}],new Map([['320-post','1:1']]))[0].shotId,'320-post');
// Actual exporter with two same-named frames, no external network or real token.
const png=new PNG({width:320,height:200});png.data.fill(255);const pngBytes=PNG.sync.write(png),mock=path.join(root,'figma-fetch.mjs'),exportDir=path.join(root,'export');
const frame=id=>({id,name:'post',type:'FRAME',absoluteBoundingBox:{x:0,y:0,width:320,height:200},children:[]});
fs.writeFileSync(mock,`globalThis.fetch=async url=>({ok:true,json:async()=>String(url).includes('/images/')?{images:{'1:1':'https://test.invalid/one','2:2':'https://test.invalid/two'}}:{nodes:{'1:1':{document:${JSON.stringify(frame('1:1'))}},'2:2':{document:${JSON.stringify(frame('2:2'))}}}},arrayBuffer:async()=>Uint8Array.from(${JSON.stringify([...pngBytes])}).buffer});`);
execFileSync(process.execPath,['--import',pathToFileURL(mock).href,path.join(skill,'scripts/figma-export.mjs'),'--file','example','--frames','1:1=post,2:2=post','--out',exportDir],{env:{...process.env,FIGMA_TOKEN:'dummy-test-token'},stdio:'pipe'});
const exported=JSON.parse(fs.readFileSync(path.join(exportDir,'frames.json'))).frames;assert.equal(new Set(exported.map(f=>f.json)).size,2);for(const f of exported){assert.equal(JSON.parse(fs.readFileSync(path.join(exportDir,f.json))).frame.id,f.id);assert(fs.existsSync(path.join(exportDir,f.png)))}
const username='test-user-private-42',password='test-password-private-84',secret=path.join(root,'separate-access.json'),out=path.join(root,'capture');fs.mkdirSync(out);fs.writeFileSync(secret,'\uFEFF'+JSON.stringify({username,password}));
assert.throws(()=>captureAccess({mode:'basic',credentialsFile:path.join(skill,'package.json'),skillDir:skill,outDir:out,url:'http://localhost'}),/outside/);
assert.throws(()=>captureAccess({mode:'cisco',credentialsFile:secret,skillDir:skill,outDir:out,url:'http://localhost'}),/only valid/);
let sent=0,telemetry=0,publicAuth=0;
const body=`<html><body style="margin:0"><div style="height:900px"></div><section id="notice" style="margin:10px;padding:10px;background:#fee;width:240px"><p>Notice</p><button id="send"><span class="label">Send</span><i class="spinner" style="display:none;width:12px;height:12px;border:2px solid red;border-radius:50%"></i></button></section><script>send.onclick=async()=>{send.disabled=true;send.classList.add('loading');document.querySelector('.label').style.display='none';document.querySelector('.spinner').style.display='inline-block';fetch('/telemetry',{method:'POST'});await fetch('/complaint',{method:'POST'});send.innerHTML='Thanks';send.dataset.success='yes';};</script></body></html>`;
const web=http.createServer((req,res)=>{
  if(req.url==='/complaint'){sent++;res.end('ok');return}if(req.url==='/telemetry'){telemetry++;res.end('ok');return}
  if(req.url==='/cisco'){if(req.headers.authorization)publicAuth++;res.setHeader('Content-Type','text/html');res.end(body);return}
  if(req.headers.authorization!=='Basic '+Buffer.from(username+':'+password).toString('base64')){res.writeHead(401,{'WWW-Authenticate':'Basic realm="fixture"'});res.end('Login');return}
  res.setHeader('Content-Type','text/html');res.end(body);
});await new Promise(r=>web.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${web.address().port}`;
try{
  const scenario=path.join(root,'states.json');write(scenario,{states:[{name:'loading',capture:{mode:'element',selector:'#notice',padding:10},requestDelay:{pathname:'/complaint',method:'POST',ms:1800},steps:[{click:'#send'}],snapshotWhen:'.loading',inspect:{selector:'#send',spinnerSelector:'.spinner',expected:{disabled:true,spinnerVisible:true,text:''}},afterCapture:{waitFor:'[data-success=yes]'}}]});
  const log=await asyncCLI('capture.mjs','--url',base,'--out',out,'--widths','320','--height','400','--access','basic','--http-credentials-file',secret,'--scenario',scenario,'--no-profile','--no-tokens');
  assert(!log.stdout.includes(username)&&!log.stderr.includes(password));const shot=JSON.parse(fs.readFileSync(path.join(out,'page-320-loading.json'))),image=PNG.sync.read(fs.readFileSync(path.join(out,'page-320-loading.png')));
  assert(shot.stateReached&&shot.detailCapabilities.semanticContext);assert.equal(shot.captureRegion.mode,'element');assert(image.width<=320&&image.height<400);assert.equal(shot.stateObservation.observed.spinnerVisible,true);assert(shot.stateObservation.checks.every(c=>c.matches));assert.equal(shot.afterCapture.status,'reached');assert.equal(sent,1);assert.equal(telemetry,1);assert.equal(shot.requestDelay.matched,1);assert(shot.elements.some(e=>e.rawBox&&e.textRuns));
  assert(!JSON.stringify(shot).includes(password));assert(!JSON.stringify(shot).includes(username));
  const cisco=path.join(root,'cisco');await asyncCLI('capture.mjs','--url',base+'/cisco','--out',cisco,'--widths','320','--height','400','--access','cisco','--no-profile','--no-tokens','--max-height','400');assert.equal(publicAuth,0);assert.equal(JSON.parse(fs.readFileSync(path.join(cisco,'page-320.json'))).access.mode,'cisco');
}finally{await new Promise(r=>web.close(r))}
// State review belongs to exact JSON+PNG evidence; changed or missing files invalidate it.
const stateRun=path.join(root,'state-run');fs.mkdirSync(path.join(stateRun,'figma'),{recursive:true});fs.mkdirSync(path.join(stateRun,'page'));
for(const ext of ['json','png'])fs.copyFileSync(path.join(out,'page-320-loading.'+ext),path.join(stateRun,'page/page-320-loading.'+ext));
write(path.join(stateRun,'state-plan.json'),{states:[{id:'320-loading',required:true,expectedState:'loading'}]});cli('review-plan.mjs',stateRun,'--review','320-loading','--result','matches','--note','Spinner and dimensions inspected');
let plan=JSON.parse(fs.readFileSync(path.join(stateRun,'state-plan.json')));assert(!stateEvidence(stateRun,plan.states[0]).stale);
const changed=JSON.parse(fs.readFileSync(path.join(stateRun,'page/page-320-loading.json')));changed.stateObservation.checks[0].matches=false;write(path.join(stateRun,'page/page-320-loading.json'),changed);assert(stateEvidence(stateRun,plan.states[0]).stale);assert.throws(()=>cli('review-plan.mjs',stateRun,'--review','320-loading','--result','matches','--note','Wrong claim'),/contradict/);
assert.equal(stateEvidence(stateRun,{id:'desktop-loading'}).captured,false);
for(const ext of ['json','png'])fs.copyFileSync(path.join(out,'page-320-loading.'+ext),path.join(stateRun,'page/page-320-ошибка.'+ext));
assert.equal(stateEvidence(stateRun,{id:'320-ошибка'}).captured,true);
const mapped=path.join(root,'mapped');
write(path.join(mapped,'figma/figma-320-post--1-1.json'),{frame:{w:320,h:400},elements:[{id:'text',kind:'text',text:'Подпись',box:{x:10,y:10,width:80,height:20},style:{'font-size':'16px',color:'#111111'}}]});
write(path.join(mapped,'page/page-320-post.json'),{width:320,state:'post',elements:[{id:1,tag:'div',text:'Подпись',box:{x:10,y:10,width:80,height:20},style:{'font-size':'16px',color:'rgb(17,17,17)'}}]});
write(path.join(mapped,'state-plan.json'),{states:[{id:'320-post--1-1',kind:'screen',pageShot:'320-post'}]});cli('match-figma.mjs',mapped);assert.equal(JSON.parse(fs.readFileSync(path.join(mapped,'match-pairs.json')))['320-post--1-1'].length,1);
// Real report server: current decisions drive feedback, stale tabs cannot overwrite them.
const run=path.join(root,'report');fs.mkdirSync(run);fs.writeFileSync(path.join(run,'a.png'),pngBytes);fs.writeFileSync(path.join(run,'b.png'),pngBytes);
const data={meta:{title:'Revision test',audience:'designer',widths:[{id:'320',w:320,aImg:'a.png',bImg:'b.png'}]},findings:['A','B'].map(id=>({id,kind:'bug',severity:'minor',category:'size',title:id,why:'Observed',fix:'Review',widths:[320],props:[],css:[],evidence:[{shot:'320',a:[10,10,100,30],b:[10,10,100,30]}]})),matches:[]};write(path.join(run,'findings.json'),data);fs.writeFileSync(path.join(run,'review-config.json'),'\uFEFF'+JSON.stringify({audience:'designer'}));cli('build-report.mjs',run);
const probe=http.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const server=spawn(process.execPath,[path.join(skill,'scripts/serve-report.mjs'),run,'--port',String(port)],{windowsHide:true,stdio:'ignore'}),url=`http://127.0.0.1:${port}/`;const browser=await chromium.launch();
try{
  for(let n=0;;n++){try{if((await fetch(url+'api/ping')).ok)break}catch{}if(n>80)throw Error('Report server did not start');await new Promise(r=>setTimeout(r,50))}
  const one=await browser.newPage(),two=await browser.newPage();await one.goto(url);await two.goto(url);await one.click('[data-tab=report]');assert.equal(await one.locator('[data-review-prompt]').count(),1);assert.equal(await one.evaluate(()=>metrics().recall),null);assert.equal(await one.evaluate(()=>Object.keys(decisions).filter(k=>!k.startsWith('__')).length),0);
  await one.click('[data-review-confirm=yes]');assert.equal(await one.evaluate(()=>metrics().reviewedFully),true);assert.equal(await one.evaluate(()=>metrics().recall),null);
  await one.evaluate(()=>{setDecision('A',{v:'bug'});setDecision('B',{v:'notbug'})});assert(await one.evaluate(()=>doSave(true)));
  let doc=JSON.parse(fs.readFileSync(path.join(run,'decisions.json'))),feedback=JSON.parse(fs.readFileSync(path.join(run,doc.feedbackName)));assert.equal(feedback.revision,doc.revision);assert.equal(feedback.metrics.precision,.5);assert.equal(feedback.metrics.recall,1);assert(fs.readFileSync(path.join(run,'report.html'),'utf8').includes(`name="design-review-revision" content="${doc.revision}"`));
  await two.evaluate(()=>setDecision('A',{v:'notbug'}));assert.equal(await two.evaluate(()=>doSave(true)),false);assert.equal(JSON.parse(fs.readFileSync(path.join(run,'decisions.json'))).decisions.A.v,'bug');
  await one.reload();await one.evaluate(()=>setDecision('A',{note:'Updated without opening report again'}));assert(await one.evaluate(()=>doSave(true)));doc=JSON.parse(fs.readFileSync(path.join(run,'decisions.json')));feedback=JSON.parse(fs.readFileSync(path.join(run,doc.feedbackName)));assert.equal(feedback.findings.find(f=>f.id==='A').note,'Updated without opening report again');assert.equal(feedback.revision,doc.revision);
  data.findings[0].title='New evidence';write(path.join(run,'findings.json'),data);await one.evaluate(()=>setDecision('A',{note:'Stale content'}));assert.equal(await one.evaluate(()=>doSave(true)),false);cli('build-report.mjs',run);await one.reload();assert.equal(await one.evaluate(()=>metrics().reviewedFully),false);await one.click('[data-tab=report]');assert.equal(await one.locator('[data-review-prompt]').count(),1);await one.click('[data-review-confirm=later]');assert.equal(await one.evaluate(()=>metrics().reviewedFully),false);
}finally{await browser.close();server.kill()}
assert.equal(reviewMetrics({meta:{contentRevision:'new'},findings:data.findings},{A:{v:'bug'},B:{v:'bug'},__review:{full:true,contentRevision:'old'}}).recall,null);
console.log('Capture/access/privacy, shot collisions, state evidence and report revision checks passed. '+root);
