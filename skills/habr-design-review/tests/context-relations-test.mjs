import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {execFileSync,execFile} from 'node:child_process';import {fileURLToPath,pathToFileURL} from 'node:url';import http from 'node:http';
import {createContextMatcher,componentKind} from '../scripts/context-match.mjs';
import {inventoryDesign,unresolvedDesign} from '../scripts/figma-inventory.mjs';
import {auditRelations} from '../scripts/relations-audit.mjs';
import {captureDetails} from '../scripts/capture-details.mjs';
import {chromium} from 'playwright';
const root=fs.mkdtempSync(path.join(fs.existsSync('D:/agent-sync/backups')?'D:/agent-sync/backups':os.tmpdir(),'dr-context-'));
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const cli=(script,...args)=>execFileSync(process.execPath,[path.join(skill,'scripts',script),...args],{encoding:'utf8'});
const write=(name,d)=>{fs.mkdirSync(path.dirname(path.join(root,name)),{recursive:true});fs.writeFileSync(path.join(root,name),JSON.stringify(d))};
const box=(x,y,width,height)=>({x,y,width,height});
const style={'font-size':'16px','font-weight':'400','line-height':'24px',color:'#111111'};
const ftext=(id,text,y,extra={})=>({id,kind:'text',name:text,text,box:box(20,y,200,24),style,...extra});
const ptext=(id,text,y,extra={})=>({id,tag:'div',text,fullText:text,box:box(20,y,200,24),sel:'.t'+id,style,...extra});
const froot={id:'root',kind:'box',name:'card',box:box(10,0,300,200),style:{layout:'column'}};
const a=ftext('a','Подпись',20),b=ftext('b','Пояснение',52),pa=ptext(1,'Подпись',20),pb=ptext(2,'Пояснение',48);
let F={frame:{w:1024,h:400},detailCapabilities:{dividerBands:true},elements:[froot,a,b]},P={width:1024,detailCapabilities:{dividerBands:true},elements:[pa,pb]},pairs=[{f:a,p:pa},{f:b,p:pb}];
let result=auditRelations(F,P,pairs,{sid:'1024',w:1024});
assert(result.findings.some(f=>f.auditType==='internal-gap'&&f.observation.reference===8&&f.observation.actual===4));
assert(result.findings[0].evidence[0].measurement.a.from);assert.equal(result.findings[0].css.length,0);
pb.box.height=20;result=auditRelations(F,P,pairs,{sid:'1024',w:1024});assert(!result.findings.some(f=>f.auditType==='internal-gap'));assert(result.warnings.length);
pb.textLayoutBox=box(20,48,200,24);result=auditRelations(F,P,pairs,{sid:'1024',w:1024});assert(result.findings.some(f=>f.auditType==='internal-gap'));delete pb.textLayoutBox;pb.box.height=24;
pb.box.y=60;P.elements.push(ptext(3,'Другой контент',46,{box:box(20,46,200,10)}));result=auditRelations(F,P,pairs,{sid:'1024',w:1024});assert(!result.findings.some(f=>f.auditType==='internal-gap'));assert(result.warnings.length);P.elements.pop();
// The same rendered band may belong to a CSS border instead of a separate Figma layer.
b.box.y=70;pb.box.y=70;
const band={id:'line',kind:'box',box:box(20,55,200,1),style:{'background-color':'#999999'}};
const owner={id:5,tag:'div',box:box(20,20,200,36),style:{'border-bottom-width':'1px','border-radius':'0px'},sel:'.row'};
F.elements.push(band);P.elements.push(owner);result=auditRelations(F,P,pairs,{sid:'1024',w:1024});assert(!result.findings.some(f=>f.auditType==='divider'));
F.elements.pop();result=auditRelations(F,P,pairs,{sid:'1024',w:1024});assert(result.findings.some(f=>f.auditType==='divider'&&f.observation.actual===1));
delete P.detailCapabilities;result=auditRelations(F,P,pairs,{sid:'1024',w:1024});assert(!result.findings.some(f=>f.auditType==='divider'));assert(result.warnings.length);P.detailCapabilities={dividerBands:true};
assert.equal(auditRelations(F,P,[pairs[0]],{sid:'1024',w:1024}).findings.length,0);
// Explicit kinds and actual parent headings reject wrong pairs even at identical coordinates.
assert.equal(componentKind('Карточка отзыва / Карточка курса / Название'),'course-card');
assert.equal(createContextMatcher(F,P).compatible({...a,semanticContext:{kind:'course-card'}},{...pa,semanticContext:{kind:'school-card'}}).ok,false);
const fh=ftext('h','Брендирование',10,{path:'Page / Branding / Title',style:{...style,'font-size':'20px','font-weight':'600'}});
const fl=ftext('label','Что входит в тариф',50,{path:'Page / Branding / Label',style:{...style,color:'#555555'}});
const ph=ptext(1,'Стандарт',10,{tag:'h2',path:'main>section>h2'}),pl=ptext(2,'Что входит в тариф',50,{path:'main>section>label'});
F={frame:{w:1024,h:400},elements:[{...froot,path:'Page / Branding'},fh,fl]};P={width:1024,elements:[{id:0,tag:'section',path:'main>section',box:froot.box,style:{}},ph,pl]};
assert.equal(createContextMatcher(F,P).compatible(fl,pl).ok,false);
write('figma/figma-1024.json',F);write('page/page-1024.json',P);cli('match-figma.mjs',root);
assert(!JSON.parse(fs.readFileSync(path.join(root,'match-pairs.json')))['1024'].some(p=>p.figId==='label'));
const duplicateF=[ftext('x','Название',20,{semanticContext:{section:'Первый'}}),ftext('y','Название',80,{semanticContext:{section:'Второй'}})];
const duplicateP=[ptext(10,'Название',80,{semanticContext:{section:'Первый'}}),ptext(11,'Название',20,{semanticContext:{section:'Второй'}})];
write('figma/figma-1024.json',{frame:{w:1024,h:400},elements:duplicateF});write('page/page-1024.json',{width:1024,elements:duplicateP});cli('match-figma.mjs',root);
const matched=JSON.parse(fs.readFileSync(path.join(root,'match-pairs.json')))['1024'];assert.equal(matched.length,2);assert.equal(matched.find(p=>p.figId==='x').sel,'.t10');
// Nested sections and component variants are candidates, not fabricated captured screens.
const tree={id:'section',name:'Task',type:'SECTION',children:[{id:'screen',name:'Desktop',type:'FRAME',absoluteBoundingBox:box(0,0,1024,800),children:[]},
  {id:'nested',name:'Заявка',type:'SECTION',children:[{id:'dialog',name:'Форма',type:'FRAME',absoluteBoundingBox:box(0,0,320,400)}]},
  {id:'set',name:'Cards',type:'COMPONENT_SET',children:[{id:'variant',name:'Mobile',type:'COMPONENT',absoluteBoundingBox:box(0,0,256,180)}]},
  {id:'instance',name:'Instance',type:'INSTANCE',children:[{id:'not-a-page',name:'error',type:'FRAME'}]},
  {id:'hidden',name:'Hidden',type:'SECTION',visible:false,children:[{id:'hidden-child',type:'FRAME'}]}]};
let entries=inventoryDesign(tree,{fileKey:'example',exportedIds:['screen']});assert(entries.some(e=>e.id==='dialog'&&e.disposition==='pending'));assert(entries.some(e=>e.id==='variant'&&e.kind==='variant'));assert(!entries.some(e=>e.id==='not-a-page'||e.id==='hidden-child'));
entries.find(e=>e.id==='variant').disposition='exclude';assert(unresolvedDesign(entries).some(e=>e.id==='variant'));entries.find(e=>e.id==='variant').reason='Other feature';entries.find(e=>e.id==='dialog').disposition='include';assert(unresolvedDesign(entries).some(e=>e.id==='dialog'));
Object.assign(entries.find(e=>e.id==='dialog'),{reviewKind:'fragment',shotId:'320-form'});assert(unresolvedDesign(entries,()=>false).some(e=>e.id==='dialog'));assert(!unresolvedDesign(entries,()=>true).some(e=>e.id==='dialog'));
entries=inventoryDesign(tree,{fileKey:'example',previous:entries,exportedIds:['screen']});assert.equal(entries.find(e=>e.id==='variant').reason,'Other feature');
write('figma/design-inventory.json',{entries});cli('review-plan.mjs',root);const plan=JSON.parse(fs.readFileSync(path.join(root,'state-plan.json')));assert(plan.candidateQuestions.some(e=>e.id==='dialog'));assert(!plan.states.some(s=>s.id==='dialog'||s.id==='variant'));
// Read-only Plugin export discovery paths are also exercised through the real CLI with mocked REST.
const mock=path.join(root,'mock-rest.mjs');fs.writeFileSync(mock,`globalThis.fetch=async()=>({ok:true,json:async()=>({nodes:{'1:1':{document:${JSON.stringify(tree)}}}})});`);
execFileSync(process.execPath,['--import',pathToFileURL(mock).href,path.join(skill,'scripts/figma-export.mjs'),'--file','example','--url','https://www.figma.com/design/example/task?node-id=1-1','--out',path.join(root,'discovered'),'--inventory-only'],{env:{...process.env,FIGMA_TOKEN:'test-not-a-secret'},encoding:'utf8',stdio:'pipe'});
assert(JSON.parse(fs.readFileSync(path.join(root,'discovered/design-inventory.json'))).entries.some(e=>e.id==='dialog'));
// Browser extraction keeps semantic context and line boxes separate from inline glyph boxes.
const browser=await chromium.launch();try{
  const page=await browser.newPage();await page.setContent('<section><h2>Отзывы</h2><article class="review-card"><h3>Автор</h3><p style="margin:0;line-height:24px"><span data-dr="1">Подпись</span></p></article></section>');
  const capture=await page.evaluate(captureDetails);assert.equal(capture.elements[1].semanticContext.kind,'review-card');assert.equal(capture.elements[1].semanticContext.section,'Отзывы');assert.equal(capture.elements[1].textLayoutBox.height,24);
}finally{await browser.close()}
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<html><body><div id="rule" style="width:200px;height:20px;border-bottom:1px solid #999"></div></body></html>')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
  const out=path.join(root,'fresh-capture');await new Promise((resolve,reject)=>execFile(process.execPath,[path.join(skill,'scripts/capture.mjs'),'--url',`http://127.0.0.1:${server.address().port}/`,'--out',out,'--widths','320','--no-profile','--no-tokens'],{windowsHide:true},(err)=>err?reject(err):resolve()));
  const data=JSON.parse(fs.readFileSync(path.join(out,'page-320.json')));assert(data.detailCapabilities.dividerBands);assert(data.elements.some(e=>e.tag==='div'&&e.style['border-bottom-width']==='1px'&&e.style['border-top-width']==='0px'));
}finally{await new Promise(r=>server.close(r))}
console.log('Context matching, nested inventory, line boundaries and divider checks passed. '+root);
