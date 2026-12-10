import os from 'node:os';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {PNG} from 'pngjs';
import {captureDetails} from '../scripts/capture-details.mjs';
import {waitForState} from '../scripts/state-capture.mjs';
import {withPlaceholders} from '../scripts/placeholder-elements.mjs';
import {prepareRecommendations} from '../scripts/recommendations.mjs';
import {interactionQuestions} from '../scripts/interaction-plan.mjs';
import {reviewCoverageComplete,stateEvidence} from '../scripts/state-evidence.mjs';
import {syncFeedback} from '../scripts/feedback-state.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=fs.mkdtempSync(path.join(process.env.DR_TEST_ROOT || (fs.existsSync('D:/agent-sync/backups') ? 'D:/agent-sync/backups' : os.tmpdir()), 'dr-interaction-layout-'));
const write=(f,d)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(d,null,2))};
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const cli=(name,...args)=>execFileSync(process.execPath,[path.join(skill,'scripts',name),...args],{encoding:'utf8',windowsHide:true});
const asyncCLI=(name,...args)=>new Promise((resolve,reject)=>{const proc=spawn(process.execPath,[path.join(skill,'scripts',name),...args],{windowsHide:true});let out='';proc.stdout.on('data',b=>out+=b);proc.stderr.on('data',b=>out+=b);proc.on('error',reject);proc.on('close',c=>c?reject(Error(out)):resolve(out));});
const html=`<!doctype html><style>*{box-sizing:border-box}.wrap{width:240px;border:1px solid;padding:0}button{width:100%;height:40px}input{font-size:16px}input::placeholder{font-size:14px;color:rgb(100,100,100)}#menu{display:none}#field:focus{outline:2px solid blue}</style><div class=wrap id=wrap data-dr=0><button id=open data-dr=1>Open</button></div><input id=field data-dr=2 placeholder="Search courses"><input id=check type=checkbox data-dr=3><button id=disabled disabled data-dr=4>Disabled</button><div id=menu>Course options</div><script>setTimeout(()=>{openButton=document.querySelector('#open');openButton.dataset.ready='yes';openButton.onclick=()=>{document.querySelector('#menu').style.display='block';openButton.setAttribute('aria-expanded','true')}},1500)</script>`;
const web=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html)});await new Promise(r=>web.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${web.address().port}`,browser=await chromium.launch();
try{
  const page=await browser.newPage();await page.goto(base);
  await page.click('#open');await assert.rejects(waitForState(page,{selector:'#menu',timeout:100}),/not reached/);
  await waitForState(page,{selector:'#open',attributes:{'data-ready':'yes'}});await page.click('#open');await waitForState(page,{selector:'#menu',text:'Course options'});
  await page.focus('#field');await waitForState(page,{selector:'#field',focused:true});
  await page.check('#check');await waitForState(page,{selector:'#check',checked:true});
  await waitForState(page,{selector:'#disabled',disabled:true});
  const details=await page.evaluate(captureDetails);
  assert.equal(details.elements['2'].controlState.focused,false); // checkbox click changed focus
  assert.equal(details.elements['3'].controlState.checked,true);
  assert.equal(details.elements['2'].placeholderDetails.style['font-size'],'14px');
  assert.equal(details.elements['2'].placeholderDetails.visible,true);
  const chain=details.elements['1'].layoutContext;assert.equal(chain[0].rawBox.width,238);assert.equal(chain[1].rawBox.width,240);assert.equal(chain[1].contentWidth,238);assert.equal(chain[1].style['border-left-width'],'1px');
  await page.fill('#field','Filled');assert.equal((await page.evaluate(captureDetails)).elements['2'].placeholderDetails.visible,false);
  await assert.rejects(waitForState(page,{selector:'#open',typo:true}),/Unsupported/);
  // The capture CLI uses postconditions after goto; a successful no-op click is not reached.
  const scenario=path.join(root,'scenario.json'),out=path.join(root,'page');
  write(scenario,{states:[
    {name:'closed',fullPage:false,steps:[{goto:base},{click:'#open',expect:{selector:'#menu',timeout:100}}]},
    {name:'open',fullPage:false,steps:[{goto:base,expect:{selector:'#open',attributes:{'data-ready':'yes'}}},{click:'#open',expect:{selector:'#menu',text:'Course options'}}],reachedWhen:{selector:'#open',attributes:{'aria-expanded':'true'}}},
    {name:'focus',fullPage:false,steps:[{focus:'#field',expect:{selector:'#field',focused:true}}]}
  ]});
  await asyncCLI('capture.mjs','--url',base,'--out',out,'--widths','320','--scenario',scenario,'--no-profile','--no-tokens');
  assert.equal(read(path.join(out,'page-320-closed.json')).stateReached,false);
  const shot=read(path.join(out,'page-320-open.json'));assert.equal(shot.stateReached,true);
  const field=shot.elements.find(e=>e.placeholder==='Search courses');assert(field?.placeholderDetails);assert.equal(field.style['font-size'],'16px');
  assert(read(path.join(out,'page-320-focus.json')).elements.find(e=>e.placeholder==='Search courses').controlState.focused);
  // Check the actual matcher sees placeholder typography, without contaminating the input style.
  const run=path.join(root,'run');fs.mkdirSync(path.join(run,'figma'),{recursive:true});fs.mkdirSync(path.join(run,'page'));
  for(const ext of ['png','json'])fs.copyFileSync(path.join(out,`page-320-open.${ext}`),path.join(run,`page/page-320.${ext}`));
  const hint=withPlaceholders([field])[0];assert.equal(hint.style['font-size'],'14px');assert.equal(field.style['font-size'],'16px');
  const b=hint.rawBox;write(path.join(run,'figma/figma-320.json'),{frame:{w:320,h:900},elements:[{id:'hint',kind:'text',text:'Search courses',box:b,style:{'font-size':'16px',color:'#646464'}}]});
  fs.copyFileSync(path.join(out,'page-320-open.png'),path.join(run,'figma/figma-320.png'));
  cli('match-figma.mjs',run);
  const matched=read(path.join(run,'findings.json'));assert(matched.findings.some(f=>(f.css||[]).some(c=>c.prop==='font-size'&&c.b==='14px')));
  // Missing planned states cannot disappear; new plans remain incomplete until inventory review.
  cli('review-plan.mjs',run);assert(interactionQuestions(read(path.join(run,'state-plan.json'))).length);
  const inventory=path.join(root,'interactions.json');write(inventory,{status:'reviewed',items:[{id:'filter',element:'Course filter',state:'expanded',disposition:'include',shots:['320-open','320-missing']}]});
  cli('review-plan.mjs',run,'--interactions',inventory);let plan=read(path.join(run,'state-plan.json'));assert(plan.states.some(s=>s.id==='320-missing'));assert.equal(reviewCoverageComplete(run),false);
  assert(interactionQuestions({interactions:{status:'reviewed',items:[{id:'x',element:'X',state:'disabled',disposition:'exclude'}]}}).length);
  // Report output retains measurements but never copies a fixed width from an unverified cause.
  const dimension={prop:'width',a:'240px',b:'238px'};
  const data={meta:{title:'Layout mechanism',widths:[{id:'320',w:320,aImg:'figma/figma-320.png',bImg:'page/page-320.png'}]},findings:[{id:'D',kind:'bug',title:'Button width',why:'Parent border reduces available space',fix:'Inspect parent border',widths:[320],severity:'minor',category:'size',css:[dimension],props:[],selector:'#open',evidence:[{shot:'320',a:[0,0,240,40],b:[0,0,238,40]}]}],matches:[]};
  const copy=structuredClone(data);prepareRecommendations(copy);assert.equal(copy.findings[0].css.length,0);assert.equal(copy.findings[0].measuredCss[0].a,'240px');
  const feedback=syncFeedback({},data,{}, {revision:1,contentRevision:'fixture',savedAt:new Date().toISOString()});assert.equal(feedback.findings[0].css.length,0);assert.equal(feedback.findings[0].measuredCss[0].a,'240px');assert.equal(data.findings[0].css.length,1);
  const verified=structuredClone(data);verified.findings[0].cause={status:'verified',note:'Explicit fixed width rule verified in fixture'};prepareRecommendations(verified);assert.equal(verified.findings[0].css.length,1);
  verified.findings[0].css[0].purpose='measurement';prepareRecommendations(verified);assert.equal(verified.findings[0].css.length,0);
  write(path.join(run,'findings.json'),data);cli('build-report.mjs',run);const report=fs.readFileSync(path.join(run,'report.html'),'utf8'),start=report.indexOf('const DATA=')+11,parsed=JSON.parse(report.slice(start,report.indexOf(';\n',start)));
  assert.equal(parsed.findings[0].css.length,0);assert(parsed.findings[0].measuredCss.length);assert.equal(parsed.meta.reviewCoverageComplete,false);assert(parsed.meta.coverage.some(c=>c.area.includes('320-missing')));
  const preview=await browser.newPage();await preview.goto('file:///'+path.join(run,'report.html').replaceAll('\\','/'));assert.equal(await preview.locator('[data-copy]').filter({hasText:'CSS'}).count(),0);await preview.screenshot({path:path.join(root,'report.png')});
  console.log('Interaction inventory, SPA postconditions, control states, placeholder matcher and layout recommendation checks passed. '+root);
}finally{await browser.close();await new Promise(r=>web.close(r))}
