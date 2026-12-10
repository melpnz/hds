import os from 'node:os';
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync,execFile} from 'node:child_process';import {promisify} from 'node:util';import http from 'node:http';import {PNG} from 'pngjs';import {chromium} from 'playwright';
import {alphaBounds,scaleOutput,validateRaster} from '../scripts/visual-geometry.mjs';
import {exportPaints,linearGradientCSS} from '../scripts/gradient-paints.mjs';
import {inspectComponent,componentQuestions} from '../scripts/component-audit-lib.mjs';
import {stateEvidence} from '../scripts/state-evidence.mjs';import {refreshStateSummary} from '../scripts/state-summary.mjs';
import {interactionQuestions} from '../scripts/interaction-plan.mjs';import {waitForState} from '../scripts/state-capture.mjs';
import {reviewReadiness} from '../scripts/review-ready.mjs';
import {imageAuditQuestions,imageShotHash} from '../scripts/image-audit-lib.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(process.env.DR_TEST_ROOT || (fs.existsSync('D:/agent-sync/backups') ? 'D:/agent-sync/backups' : os.tmpdir()), 'dr-courses-fixes-')),run=path.join(root,'run');
const write=(name,d)=>{fs.mkdirSync(path.dirname(name),{recursive:true});fs.writeFileSync(name,JSON.stringify(d));};
const cli=(name,...args)=>execFileSync(process.execPath,[path.join(skill,'scripts',name),...args],{encoding:'utf8',windowsHide:true});
const png=(w,h)=>PNG.sync.write(new PNG({width:w,height:h}));
for(const name of ['page','figma']){fs.mkdirSync(path.join(run,name),{recursive:true});fs.writeFileSync(path.join(run,name,name==='page'?'page-400.png':'figma-400.png'),png(400,200));}
const image={id:'icon',kind:'box',name:'icon',box:{x:10,y:10,width:37,height:37},style:{'border-radius':'0px'}},actual={...structuredClone(image),id:1,sel:'#icon',box:{x:10,y:10,width:30,height:30}};
const F={frame:{w:400,h:200},elements:[image]},P={width:400,elements:[actual]};
write(path.join(run,'figma/figma-400.json'),F);write(path.join(run,'page/page-400.json'),P);write(path.join(run,'findings.json'),{meta:{widths:[]},findings:[]});
const spec={id:'art',kind:'image',imagePolicy:'artwork',shot:'400',reference:{id:'icon'},actual:{id:1},pairing:{status:'confirmed',note:'Same decorative icon variant'}};
const item=inspectComponent(run,spec),ledger={inventoryStatus:'reviewed',items:[item]};
const proof={referenceSize:[30,30],actualSize:[30,30],note:'Compared actual visible ink after transparent padding',evidence:['figma/figma-400.png','page/page-400.png']};
for(const c of item.checks){c.status='matches';c.note='Visual comparison';}
assert(componentQuestions(run,ledger,{requireFindings:false}).length,'Bounds mismatch must not pass without artwork evidence');
for(const c of item.checks)if(['width','height','visible-artwork'].includes(c.property))c.visualProof=proof;
assert.deepEqual(componentQuestions(run,ledger,{requireFindings:false}),[]);
item.checks[0].visualProof={...proof,actualSize:[24,24]};assert(componentQuestions(run,ledger,{requireFindings:false}).length,'Real visible shrink must not be a match');item.checks[0].visualProof=proof;
const avatar=inspectComponent(run,{...spec,id:'avatar',imagePolicy:undefined});for(const c of avatar.checks){c.status='matches';c.note='same content';c.visualProof=proof;}
assert(componentQuestions(run,{inventoryStatus:'reviewed',items:[avatar]},{requireFindings:false}).length,'Dynamic avatar dimensions remain mandatory');
const chip={id:'chip',box:{x:0,y:0,width:100,height:30},style:{'padding-left':'4px','padding-right':'4px'}},text={id:'text',box:{x:8,y:4,width:84,height:22},style:{}};
F.elements.push(chip,text);P.elements.push({...chip,id:2,sel:'#chip',style:{'padding-left':'8px','padding-right':'8px'}},{...text,id:3});write(path.join(run,'figma/figma-400.json'),F);write(path.join(run,'page/page-400.json'),P);
const padding=inspectComponent(run,{id:'padding',shot:'400',kind:'container',reference:{id:'chip'},actual:{id:2},properties:['padding-left','padding-right'],paddingChildren:{reference:{id:'text'},actual:{id:3}}});assert(padding.checks.every(c=>c.candidate===false));
actual.layoutContext=[{rawBox:actual.box,style:{'overflow-x':'visible','border-radius':'0px'}},{rawBox:actual.box,style:{'overflow-x':'hidden','border-radius':'24px'}}];image.style['border-radius']='24px';
write(path.join(run,'figma/figma-400.json'),F);write(path.join(run,'page/page-400.json'),P);
const clipping=inspectComponent(run,{...spec,imagePolicy:undefined,clippingPolicy:'effective'});assert.equal(clipping.checks.find(c=>c.property==='border-radius').candidate,false);
const rejected=inspectComponent(run,{...spec,imagePolicy:undefined});for(const c of rejected.checks){c.status=c.candidate?'issue':'matches';c.note='Measured';if(c.candidate)c.findingId='icon-finding';}
write(path.join(run,'findings.json'),{meta:{widths:[]},findings:[{id:'icon-finding'}]});write(path.join(run,'decisions.json'),{decisions:{'icon-finding':{v:'notbug'}}});
assert(componentQuestions(run,{inventoryStatus:'reviewed',items:[rejected]}).some(e=>e.includes('reconcile')));
for(const c of rejected.checks)if(c.candidate)c.status='accepted';assert.deepEqual(componentQuestions(run,{inventoryStatus:'reviewed',items:[rejected]}),[]);
fs.unlinkSync(path.join(run,'decisions.json'));assert(componentQuestions(run,{inventoryStatus:'reviewed',items:[rejected]}).some(e=>e.includes('accepted requires')));
const imageCheck={shot:'400',actualSize:[30,30],referenceSize:[37,37],result:'matches',note:'Different bounds, same rendered ink',visualProof:proof};
const imageLedger={schema:'design-review-images/2',images:[{id:'art',displaySize:[30,30],shots:['400'],status:'checked',reference:'Same variant',note:'Compared',evidence:proof.evidence,evidenceHashes:{'400':imageShotHash(run,'400')},geometry:{status:'checked',reference:'Same variant',note:'Paired screenshot comparison',evidence:proof.evidence,byShot:[imageCheck]}}]};
assert(imageAuditQuestions(run,imageLedger).length);imageLedger.images[0].geometry.comparison='artwork';assert.deepEqual(imageAuditQuestions(run,imageLedger),[]);
imageCheck.visualProof={...proof,actualSize:[24,24]};assert(imageAuditQuestions(run,imageLedger).length);
const alpha=new PNG({width:60,height:60});for(let y=10;y<50;y++)for(let x=10;x<50;x++)alpha.data[(y*60+x)*4+3]=255;
assert.deepEqual(alphaBounds(PNG.sync.write(alpha)).contentBox,[10,10,40,40]);
assert.equal(scaleOutput('figma',2),path.join('figma','raster-2x'));assert.equal(scaleOutput('figma',1),'figma');
const high=path.join(root,'high.png');fs.writeFileSync(high,png(200,100));assert.throws(()=>validateRaster({frame:{w:100,h:50}},high));assert.equal(validateRaster({frame:{w:100,h:50},pixelRatio:2},high).pixelRatio,2);
write(high.replace('.png','.json'),{pixelRatio:2});const out=path.join(root,'crop.png');cli('crop.mjs',high,out,'10','5','20','10','--css');assert.equal(PNG.sync.read(fs.readFileSync(out)).width,40);
const state={id:'400',required:true,visualReview:{status:'checked'}};state.visualReview.evidenceHash=stateEvidence(run,state).hash;
const data={meta:{unresolvedStates:[{id:'400'}],coverage:[{id:'state-plan:400',status:'not-checked'},{area:'Manual note',status:'checked'}]},findings:[]};refreshStateSummary(run,data,{states:[state]});assert.deepEqual(data.meta.unresolvedStates,[]);assert.equal(data.meta.coverage.length,1);
const plan={states:[state],interactions:{status:'reviewed',items:[],reason:'Static authored fixture'}};write(path.join(run,'state-plan.json'),plan);
assert(interactionQuestions({...plan,interactions:{status:'not-applicable',items:[],reason:'No mockup'}}).length);
assert(interactionQuestions({...plan,interactions:{status:'reviewed',items:[{id:'menu',element:'menu',state:'open',disposition:'exclude',reason:'No mockup'}]}}).length);
assert(reviewReadiness(run).warnings.includes('No report.html yet'));
write(path.join(run,'findings.json'),{meta:{title:'Readiness fixture',createdAt:'2026-12-02',widths:[],unresolvedStates:[{id:'400'}]},findings:[]});
cli('build-report.mjs',run);assert.deepEqual(reviewReadiness(run),{ready:true,errors:[],warnings:[]});
const built=JSON.parse(/^const DATA=(.+);$/m.exec(fs.readFileSync(path.join(run,'report.html'),'utf8'))[1]);assert.deepEqual(built.meta.unresolvedStates,[]);
const junction=path.join(root,'skill-link');fs.symlinkSync(skill,junction,process.platform==='win32'?'junction':'dir');
const prefArgs=['get','--state-dir',path.join(root,'private-preferences')];
const direct=cli('review-preferences.mjs',...prefArgs),linked=execFileSync(process.execPath,[path.join(junction,'scripts/review-preferences.mjs'),...prefArgs],{encoding:'utf8',windowsHide:true});assert.equal(direct,linked);
const imported=execFileSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(pathToFileURL(path.join(junction,'scripts/review-preferences.mjs')).href)})`],{encoding:'utf8',windowsHide:true});assert.equal(imported,'');
const paint={type:'GRADIENT_LINEAR',gradientHandlePositions:[{x:0,y:0},{x:0,y:1}],gradientStops:[{position:0,color:{r:1,g:0,b:0}},{position:.77,color:{r:0,g:0,b:1}}]};
const exported=exportPaints({fills:[paint]},1);assert.equal(exported[0].stops[1].position,.77);const css=linearGradientCSS(exported[0],{width:400,height:110});assert(css.includes('77%'));assert.equal(linearGradientCSS({type:'GRADIENT_RADIAL'},{}),null);
// Exercise the real exporter with a mocked Figma transport, no personal token or external network.
const doc={id:'1:1',name:'Gradient',type:'FRAME',absoluteBoundingBox:{x:0,y:0,width:400,height:200},children:[{id:'1:2',name:'gradient-background',type:'RECTANGLE',fills:[paint],absoluteBoundingBox:{x:0,y:0,width:400,height:110}}]};
const mock=path.join(root,'mock-fetch.mjs');
fs.writeFileSync(mock,`const doc=${JSON.stringify(doc)};let scale=1;globalThis.fetch=async url=>{if(url.includes('images/')){scale=Number(new URL(url).searchParams.get('scale'));return {ok:true,json:async()=>({images:{'1:1':'https://fixture.invalid/png'}})}};if(url.endsWith('/png'))return {ok:true,arrayBuffer:async()=>Buffer.from(scale===2?'${png(800,400).toString('base64')}':'${png(400,200).toString('base64')}','base64')};return {ok:true,json:async()=>({nodes:{'1:1':{document:doc,components:{},styles:{}}}})}};`);
const exportDir=path.join(root,'export');
for(const scale of ['1','2'])execFileSync(process.execPath,['--import',pathToFileURL(mock).href,path.join(skill,'scripts/figma-export.mjs'),'--file','fixture','--frames','1:1','--out',exportDir,'--scale',scale],{env:{...process.env,FIGMA_TOKEN:'fixture-token-not-a-secret'},encoding:'utf8',windowsHide:true});
const read=n=>JSON.parse(fs.readFileSync(n,'utf8'));
const one=read(path.join(exportDir,'figma-400.json')),two=read(path.join(exportDir,'raster-2x/figma-400.json'));
assert.equal(one.pixelRatio,1);assert.equal(two.pixelRatio,2);assert.equal(one.elements.find(e=>e.id==='1:2').backgroundPaints[0].stops[1].position,.77);
assert.equal(one.elements.find(e=>e.id==='1:2').shapeType,'RECTANGLE');assert(one.elements.find(e=>e.id==='1:2').ancestorIds.includes('1:1'));
validateRaster(one,path.join(exportDir,'figma-400.png'));validateRaster(two,path.join(exportDir,'raster-2x/figma-400.png'));
assert.equal(PNG.sync.read(fs.readFileSync(path.join(exportDir,'figma-400.png'))).width,400);
// Real capture CLI: open at desktop width, resize the same page across the breakpoint.
const html=`<style>body{margin:0}#anchor{position:absolute;left:100px;top:50px;width:180px;height:40px}#popup{display:none;position:absolute;left:100px;top:90px;width:180px;height:100px;background:red}@media(max-width:767px){#popup{left:0;top:6px}}</style><button id=anchor onclick="document.querySelector('#popup').style.display='block'">Open</button><div id=popup>Options</div>`;
const web=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(html)});await new Promise(r=>web.listen(0,'127.0.0.1',r));
try{
  const scenario=path.join(root,'resize-scenario.json');write(scenario,{states:[{name:'cross',fullPage:false,steps:[{resize:{width:776,height:300}},{click:'#anchor',expect:{selector:'#popup',anchoredTo:'#anchor'}},{resize:{width:766,height:300},expect:{selector:'#popup',anchoredTo:'#anchor',timeout:150}}]}]});
  const capture=path.join(root,'resize-capture');await promisify(execFile)(process.execPath,[path.join(skill,'scripts/capture.mjs'),'--url',`http://127.0.0.1:${web.address().port}`,'--out',capture,'--widths','766','--height','300','--scenario',scenario,'--no-profile','--no-tokens'],{windowsHide:true,timeout:30000});
  const shot=read(path.join(capture,'page-766-cross.json'));assert.equal(shot.stateReached,false);assert(shot.stepErrors.length);assert.equal(PNG.sync.read(fs.readFileSync(path.join(capture,'page-766-cross.png'))).width,766);
}finally{await new Promise(r=>web.close(r));}
const browser=await chromium.launch({headless:true});try{
  const page=await browser.newPage({viewport:{width:776,height:300}});
  await page.setContent(`<style>#anchor{position:absolute;left:100px;top:50px;width:180px;height:40px}#popup{position:absolute;left:100px;top:90px;width:180px;height:100px}@media(max-width:767px){#popup{left:0;top:6px}}</style><button id=anchor>Open</button><div id=popup>Options</div>`);
  await waitForState(page,{selector:'#popup',anchoredTo:'#anchor',timeout:200});await page.setViewportSize({width:766,height:300});
  await assert.rejects(waitForState(page,{selector:'#popup',anchoredTo:'#anchor',timeout:100}));await page.setViewportSize({width:776,height:300});await waitForState(page,{selector:'#popup',anchoredTo:'#anchor',timeout:200});
  await page.locator('#anchor').evaluate(el=>el.style.visibility='hidden');await assert.rejects(waitForState(page,{selector:'#popup',anchoredTo:'#anchor',timeout:100}));
  await page.setContent(`<style>body{margin:0}.g{width:400px;height:110px}</style><div class=g></div>`);
  const sample=async value=>{await page.locator('.g').evaluate((el,v)=>el.style.backgroundImage=v,value);const p=PNG.sync.read(await page.locator('.g').screenshot());return [...p.data.subarray((90*p.width+200)*4,(90*p.width+200)*4+3)];};
  assert.deepEqual(await sample(css),await sample('linear-gradient(180deg,red 0%,blue 77%)'));assert.notDeepEqual(await sample(css),await sample('linear-gradient(180deg,red 0%,blue 100%)'));
}finally{await browser.close();}
console.log('PASS courses fixes: artwork, padding, clipping, raster scale, summaries, role junction, breakpoint and gradient. Artifacts: '+root);
