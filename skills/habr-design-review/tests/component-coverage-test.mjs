import os from 'node:os';
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import http from 'node:http';
import {execFile,execFileSync} from 'node:child_process';import {promisify} from 'node:util';import {fileURLToPath} from 'node:url';
import {inspectComponent,componentQuestions,componentCoverage,edgeGap} from '../scripts/component-audit-lib.mjs';
import {reviewCoverageComplete} from '../scripts/state-evidence.mjs';import {reportContentRevision} from '../scripts/feedback-state.mjs';
import {chromium} from 'playwright';import {feedbackData} from '../scripts/feedback-data.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(process.env.DR_TEST_ROOT || (fs.existsSync('D:/agent-sync/backups') ? 'D:/agent-sync/backups' : os.tmpdir()), 'dr-component-coverage-')),run=path.join(root,'run');fs.mkdirSync(run);
const write=(f,d)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(d,null,2))};const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const cli=(name,...args)=>execFileSync(process.execPath,[path.join(skill,'scripts',name),...args],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']});
const source=`<!doctype html><style>*{box-sizing:border-box}body{font-family:Arial;margin:20px}.box{width:280px;border:0}#filters{padding-bottom:27px}button{height:30px}#card{padding-bottom:40px}#card p{height:120px}#social{padding-top:16px;padding-bottom:16px}#social a{display:block;height:20px}#avatar{width:32px;height:32px;border-radius:3px}.chip{font-size:12px;line-height:14px;padding:12px 8px;border:1px solid;border-radius:2px;display:inline-block}#banner{font-family:Arial;font-size:18px;line-height:26px;font-weight:500}a.readmore{display:inline-block;height:30px}</style><section id=filters class=box><h2>Feed</h2><button id=filter>Different label</button></section><div id=card class=box><img id=avatar src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32'/%3E"><p>Different long body text</p><a id=read class=readmore href=#>Read more</a></div><h2 id=banner>Another promotion title</h2><div id=chip class=chip>Different industry name</div><section id=social class=box><a id=first>One</a><a>Two</a><a>Three</a><a>Four</a><a id=last>Five</a></section><div id=variant>Company without description</div>`;
const web=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(source)});await new Promise(r=>web.listen(0,'127.0.0.1',r));
const measure=path.join(root,'measure.json');write(measure,['#filters','#card','#social'].map(sel=>({sel,props:[]})));
try{await promisify(execFile)(process.execPath,[path.join(skill,'scripts/capture.mjs'),'--url',`http://127.0.0.1:${web.address().port}`,'--out',path.join(run,'page'),'--widths','768,320','--height','1400','--measure',measure,'--no-profile','--no-tokens','--native-fullpage'],{windowsHide:true,timeout:60000});}finally{await new Promise(r=>web.close(r))}
const plans=[],pairing={status:'confirmed',note:'Authored fixture maps the same semantic component; labels and image content differ'};
for(const w of [768,320]){
  const P=read(path.join(run,`page/page-${w}.json`)),all=[...P.elements,...P.measured],p=id=>all.find(e=>e.sel==='#'+id||e.sel?.endsWith(' #'+id)||e.tag&&e.cls===id)||all.find(e=>e.layoutContext?.[0]?.id===id);
  // Use captured DOM ids through layoutContext or the exact selector computed by capture.
  const find=id=>all.find(e=>e.sel==='#'+id)||all.find(e=>e.layoutContext?.[0]?.id===id);
  const resolve=id=>{const e=find(id);assert(e,'Missing fixture element '+id);return e};
  const elements=[];const ref=(id,changes={})=>{const e=resolve(id),r={...structuredClone(e),id:'f-'+id,kind:e.tag==='img'?'box':e.tag==='h2'?'text':'box',name:id,...changes};r.box=r.rawBox||r.box;delete r.rawBox;elements.push(r);return r};
  const av=ref('avatar');av.box.width=av.box.height=w===768?24:32;
  const banner=ref('banner');banner.style['font-family']='Fira Sans';banner.text='Original design title';
  const chip=ref('chip');chip.box.height=30;Object.assign(chip.style,{'padding-top':'8px','padding-bottom':'8px','padding-left':'12px','padding-right':'12px'});
  const filter=ref('filter'),filters=ref('filters');filters.box.height=filter.box.y+filter.box.height+12-filters.box.y;
  const button=ref('read'),card=ref('card');card.box.height=button.box.y+button.box.height+20-card.box.y;
  const last=ref('last'),social=ref('social');social.box.height=last.box.y+last.box.height+20-social.box.y;
  fs.mkdirSync(path.join(run,'figma'),{recursive:true});write(path.join(run,`figma/figma-${w}.json`),{frame:{w,h:1400},elements});fs.copyFileSync(path.join(run,`page/page-${w}.png`),path.join(run,`figma/figma-${w}.png`));
  const actual=id=>{const e=resolve(id);return e.id!==undefined?{id:e.id}:{selector:e.sel,nth:0}};
  const spec=(id,kind,extra={})=>({id:w+'-'+id,shot:String(w),kind,label:id,reference:{id:'f-'+id},actual:extra.actual||actual(id),pairing,...extra});
  plans.push(spec('avatar','image'),spec('banner','text'),spec('chip','chip'));
  const edge=(id,container,child)=>spec(id,'container',{reference:{id:'f-'+container},actual:actual(container),edges:[{id:'bottom',side:'bottom',reference:{container:{id:'f-'+container},child:{id:'f-'+child}},actual:{container:actual(container),child:actual(child)}}]});
  plans.push(edge('filter-bottom','filters','filter'),edge('card-bottom','card','read'),edge('social-bottom','social','last'));
  assert(resolve('avatar').layoutContext.length>1);assert(resolve('read').layoutContext.length>1);
}
const P320=read(path.join(run,'page/page-320.json'));plans.push({id:'no-description',shot:'320',kind:'container',label:'Company without description',variant:'without-description',actual:{id:P320.elements.find(e=>e.sel==='#variant').id},pairing});
const plan=path.join(root,'map.json');write(plan,{inventoryStatus:'reviewed',components:plans});
const data={meta:{title:'Components',widths:[768,320].map(w=>({id:String(w),w,aImg:`figma/figma-${w}.png`,bImg:`page/page-${w}.png`}))},findings:[],matches:[]};write(path.join(run,'findings.json'),data);
cli('component-audit.mjs',run,'init','--plan',plan);let ledger=read(path.join(run,'component-audit.json'));assert.throws(()=>cli('component-audit.mjs',run,'verify'));
const get=(id,key)=>ledger.items.find(i=>i.id===id).checks.find(c=>c.key===key);
assert.equal(get('768-avatar','width').candidate,true);assert.equal(get('320-avatar','width').candidate,false);
assert.equal(get('768-banner','font-family').candidate,true);assert.equal(get('768-filter-bottom','edge:bottom').actual,27);assert.equal(get('768-filter-bottom','edge:bottom').reference,12);
assert.equal(get('768-card-bottom','edge:bottom').actual,40);assert.equal(get('768-social-bottom','edge:bottom').actual,16);assert.equal(get('768-chip','height').actual,40);
for(const item of ledger.items)for(const c of item.checks){c.status=c.candidate===true?'issue':c.candidate===false?'matches':c.property==='appearance'?'hypothesis':'not-applicable';c.note='Known authored fixture measurement, property and component inspected'}
write(path.join(run,'component-audit.json'),ledger);cli('component-audit.mjs',run,'apply');cli('component-audit.mjs',run,'verify');
const findings=read(path.join(run,'findings.json'));assert.equal(findings.findings.filter(f=>f.kind==='bug').length,11);assert.equal(findings.findings.filter(f=>f.kind==='improvement'&&f.referenceStatus==='missing').length,1);assert(findings.findings.every(f=>f.cause.status==='unverified'&&f.css.length===0));assert(!fs.existsSync(path.join(run,'decisions.json')));const count=findings.findings.length;cli('component-audit.mjs',run,'apply');assert.equal(read(path.join(run,'findings.json')).findings.length,count);
assert.equal(reviewCoverageComplete(run),true);assert.equal(componentCoverage(run).items,13);
// Reject "matches" against a measured difference, even with an optimistic note.
get('768-avatar','width').status='matches';assert(componentQuestions(run,ledger).some(e=>e.includes('противоречит')));get('768-avatar','width').status='issue';
// Different copy / list length does not force overall height equality or hug width equality.
assert(!ledger.items.some(i=>i.spec.kind==='container'&&i.checks.some(c=>c.property==='height')));assert(!ledger.items.find(i=>i.id==='768-chip').checks.some(c=>c.property==='width'));
const sf=structuredClone(plans.find(p=>p.id==='768-banner'));sf.id='sf';sf.fontPolicy='sf-pro-system';const F=read(path.join(run,'figma/figma-768.json'));F.elements.find(e=>e.id==='f-banner').style['font-family']='SF Pro Text';write(path.join(run,'figma/figma-768.json'),F);assert.equal(inspectComponent(run,sf).checks.find(c=>c.property==='font-family').candidate,false);F.elements.find(e=>e.id==='f-banner').style['font-family']='Fira Sans';write(path.join(run,'figma/figma-768.json'),F);assert.equal(inspectComponent(run,sf).checks.find(c=>c.property==='font-family').candidate,true);
// An unmodelled content variant yields a visual hypothesis rather than a mockup violation.
const variant={...plans[0],id:'without-description',kind:'container',reference:undefined,actual:plans[0].actual,edges:[]};assert.equal(inspectComponent(run,variant).checks[0].candidate,null);
// If a transparent wrapper was not captured, request measurement instead of inventing a zero inset.
const missing={...plans.find(p=>p.id==='768-card-bottom'),id:'missing',actual:{selector:'#not-captured'}};assert.throws(()=>inspectComponent(run,missing),/measure/);
const heightSpec={...plans.find(p=>p.id==='768-card-bottom'),id:'content-height',properties:['height'],dataDependentProperties:['height'],dataDependencyNote:'Overall block height depends on body copy; edge distance remains independently checked'};
const heightItem=inspectComponent(run,heightSpec);for(const c of heightItem.checks){c.status=c.property==='height'?'not-applicable':c.candidate?'issue':'matches';c.note='Scoped content height exclusion; boundary separately measured'}
assert.deepEqual(componentQuestions(run,{inventoryStatus:'reviewed',items:[heightItem]},{requireFindings:false}),[]);
const imageProperties={...plans[0],properties:['border-radius']};assert(inspectComponent(run,imageProperties).checks.some(c=>c.property==='width'));
assert.throws(()=>edgeGap({box:{x:0,y:0,width:10,height:10}},{box:{x:0,y:0,width:20,height:20}},'bottom'),/outside/);
// Content exclusion cannot close a size mismatch. Each real shot needs its own geometry result.
cli('image-audit.mjs',run,'init');const images=read(path.join(run,'image-audit.json'));for(const i of images.images){i.status='not-applicable';i.note='Different avatar asset';}write(path.join(run,'image-audit.json'),images);assert.throws(()=>cli('image-audit.mjs',run,'verify'));
for(const i of images.images)i.geometry={status:'checked',reference:'Design avatar masks',evidence:['page/page-768.png','figma/figma-768.png'],note:'Size, mask and crop inspected per width',byShot:i.shots.map(shot=>({shot,actualSize:i.displaySize,referenceSize:shot==='768'?[24,24]:[32,32],result:shot==='768'?'issue':'matches',note:'Known responsive avatar fixture'}))};
write(path.join(run,'image-audit.json'),images);cli('image-audit.mjs',run,'verify');const before=reportContentRevision(run);images.images[0].geometry.byShot.find(c=>c.shot==='768').result='matches';write(path.join(run,'image-audit.json'),images);assert.throws(()=>cli('image-audit.mjs',run,'verify'));assert.notEqual(reportContentRevision(run),before);
images.images[0].geometry.byShot.find(c=>c.shot==='768').result='issue';write(path.join(run,'image-audit.json'),images);
cli('build-report.mjs',run);assert(read(path.join(run,'decisions.json')).contentRevision===reportContentRevision(run));
assert.equal(feedbackData(run).meta.componentCoverage.items,13);
const browser=await chromium.launch();try{
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('file:///'+path.join(run,'report.html').replaceAll('\\','/'));await page.click('[data-tab=extra]');
  const matrix=page.locator('details').filter({has:page.locator('summary',{hasText:'Проверка компонентов по раскладкам'})});await matrix.locator('summary').click();assert(await matrix.locator('tbody tr').count()>13);assert.equal(await page.evaluate(()=>feedbackPayload().componentCoverage.items),13);assert.equal(await page.evaluate(()=>metrics().reviewedFully),false);assert.deepEqual(errors,[]);
  await matrix.scrollIntoViewIfNeeded();await page.screenshot({path:path.join(root,'component-matrix.png')});
  await page.setViewportSize({width:390,height:844});assert(await matrix.evaluate(el=>el.getBoundingClientRect().width<=390));assert(await matrix.evaluate(el=>el.scrollWidth>el.clientWidth&&getComputedStyle(el).overflowX==='auto'));
}finally{await browser.close()}
fs.appendFileSync(path.join(run,'page/page-768.png'),Buffer.from([0]));assert.equal(reviewCoverageComplete(run),false);cli('component-audit.mjs',run,'init');assert(read(path.join(run,'component-audit.json')).items.some(i=>i.spec.shot==='768'&&i.checks.every(c=>c.status==='pending')));
console.log('Six miss classes, dynamic data negatives, independent image geometry, missing wrappers and stale evidence checks passed. '+root);
