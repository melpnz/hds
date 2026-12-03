import os from 'node:os';
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import http from 'node:http';
import {execFile,execFileSync,spawnSync} from 'node:child_process';import {promisify} from 'node:util';import {fileURLToPath,pathToFileURL} from 'node:url';
import {readScope,scopeSource} from '../scripts/review-scope.mjs';import {runLanguage,languageCoverage} from '../scripts/language-review.mjs';
import {compareCornerShapes} from '../scripts/shape-geometry.mjs';import {inspectComponent,componentCoverage} from '../scripts/component-audit-lib.mjs';
import {interactionQuestions} from '../scripts/interaction-plan.mjs';import {stateEvidence,reviewCoverageComplete} from '../scripts/state-evidence.mjs';
import {refreshStateSummary} from '../scripts/state-summary.mjs';import {reviewReadiness} from '../scripts/review-ready.mjs';import {layerComparisonErrors} from '../scripts/layer-comparison.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(process.env.DR_TEST_ROOT || (fs.existsSync('D:/.agent/backups') ? 'D:/.agent/backups' : os.tmpdir()), 'dr-modal-scope-')),run=path.join(root,'run');fs.mkdirSync(run);
const write=(f,d)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(d,null,2));},read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const cli=(n,...args)=>execFileSync(process.execPath,[path.join(skill,'scripts',n),...args],{encoding:'utf8',windowsHide:true});
cli('review-scope.mjs',run,'init');assert.throws(()=>readScope(run),/ask the user/);
const plan={schema:'design-review-scope/1',status:'confirmed',basis:'user',userStatement:'Inspect only the reason dialog, not the article behind it',mode:'components',sources:{page:{selectors:['#dialog']},figma:{nodeIds:['figma-dialog']}}};
const planFile=path.join(root,'scope.json');write(planFile,plan);cli('review-scope.mjs',run,'set',planFile);assert.equal(readScope(run).mode,'components');
const html=`<!doctype html><meta charset=utf-8><style>body{margin:0}#dialog{width:300px;padding:20px;background:#fff}.dot{box-sizing:border-box;display:inline-block;width:16px;height:16px;border:1px solid;border-radius:50%}#radio{position:absolute;opacity:0;width:1px;height:1px}img{width:20px;height:20px}</style><button id=outside>Другой раздел</button><p>За модалкой прошло 29 минут</p><img id=background-image src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/%3E"><section id=dialog><h2>Причина запрета редактирования</h2><label id=reason><input id=radio type=radio name=reason><span class=dot></span>Другое</label><p>Комментарий к причине</p><textarea id=comment></textarea><img id=icon src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/%3E"></section>`;
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html)});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const assertions={hover:[{selector:'#reason',expected:{hovered:true}}],focus:[{selector:'#reason',expected:{focused:true}}]};
const scenario=path.join(root,'states.json');write(scenario,{states:[{name:'default',fullPage:false},{name:'hover',fullPage:false,steps:[{hover:'#reason'}],assertions:assertions.hover},{name:'focus',fullPage:false,steps:[{focus:'#radio'}],assertions:assertions.focus},{name:'wrongfocus',fullPage:false,steps:[{focus:'#outside'}],assertions:assertions.focus},{name:'checked',fullPage:false,steps:[{click:'#reason'}],assertions:[{selector:'#reason',expected:{checked:true}}]}]});
try{await promisify(execFile)(process.execPath,[path.join(skill,'scripts/capture.mjs'),'--url',`http://127.0.0.1:${server.address().port}`,'--out',path.join(run,'page'),'--widths','400','--height','400','--scenario',scenario,'--no-profile','--no-tokens'],{windowsHide:true,timeout:60000});}finally{await new Promise(r=>server.close(r));}
const P=read(path.join(run,'page/page-400.json')),focused=read(path.join(run,'page/page-400-focus.json')),wrong=read(path.join(run,'page/page-400-wrongfocus.json'));
assert.equal(focused.stateAssertions[0].matches,true);assert.equal(focused.stateAssertions[0].observed.controlTag,'input');assert.equal(focused.stateReached,true);assert.equal(wrong.stateReached,false);assert.equal(wrong.stateAssertions[0].observed.focused,false);
assert(focused.elements.some(e=>e.associatedControl?.focused===true),'Hidden native radio semantics must survive on the visible label');
const scoped=scopeSource(run,'page',P);assert(scoped.elements.some(e=>e.text?.includes('Причина')));assert(!scoped.elements.some(e=>e.text?.includes('29 минут')));assert(!scoped.elements.some(e=>e.sel==='#outside'));
assert.throws(()=>scopeSource(run,'page',{...P,scopeSelectors:['#other']}),/recapture/);
fs.mkdirSync(path.join(run,'figma'));const rootNode={id:'figma-dialog',name:'Dialog',kind:'box',shapeType:'FRAME',box:{x:0,y:0,width:300,height:200},style:{}},circle={id:'figma-radio',ancestorIds:['figma-dialog'],name:'radio',shapeType:'ELLIPSE',kind:'box',box:{x:20,y:60,width:18,height:18},style:{'border-radius':'0px'}},text={id:'figma-title',ancestorIds:['figma-dialog'],kind:'text',name:'Title',text:'Причина запрета редактирования',box:{x:20,y:20,width:200,height:20},style:{}};
write(path.join(run,'figma/figma-400.json'),{frame:{w:400,h:400},elements:[rootNode,circle,text,{id:'outside',kind:'text',text:'Посторонняя статья',box:{x:0,y:0,width:20,height:20},style:{}}]});fs.copyFileSync(path.join(run,'page/page-400.png'),path.join(run,'figma/figma-400.png'));
assert.equal(scopeSource(run,'figma',read(path.join(run,'figma/figma-400.json'))).elements.length,3);
const geometry=inspectComponent(run,{id:'radio',shot:'400',kind:'image',reference:{id:'figma-radio'},actual:{id:P.elements.find(e=>e.cls==='dot').id}});
assert.equal(geometry.checks.find(c=>c.property==='width').candidate,true);assert.equal(geometry.checks.find(c=>c.property==='border-radius').candidate,false);
const shape=(w,h,r)=>({box:{x:0,y:0,width:w,height:h},style:{'border-radius':r}});
assert.equal(compareCornerShapes({...shape(18,18,'0px'),shapeType:'ELLIPSE'},shape(16,16,'50%')).candidate,false);
assert.equal(compareCornerShapes({...shape(100,60,'0px'),shapeType:'ELLIPSE'},shape(100,60,'50%')).candidate,false);
assert.equal(compareCornerShapes({...shape(100,60,'0px'),shapeType:'ELLIPSE'},shape(100,60,'50px')).candidate,true);
cli('image-audit.mjs',run,'init');const images=read(path.join(run,'image-audit.json'));assert.equal(images.images.length,1);assert(images.images[0].selector.includes('icon'));assert(images.excluded.length>=1);
runLanguage(run,'init');const ledgerFile=path.join(run,'language-review.json'),ledger=read(ledgerFile);assert(!ledger.items.some(x=>x.text.includes('29 минут')||x.text.includes('Посторонняя')));
ledger.items.forEach(x=>{x.status='checked'});write(ledgerFile,ledger);assert.equal(runLanguage(run,'verify').pending.length,0);
// Outside text does not reopen the language audit, a genuinely new dialog phrase does.
P.elements.push({id:900,tag:'p',text:'Снаружи прошло 99 минут',box:{x:0,y:0,width:200,height:20},inReviewScope:false});write(path.join(run,'page/page-400.json'),P);assert.equal(runLanguage(run,'verify').pending.length,0);
P.elements.push({id:901,tag:'p',text:'Новый текст внутри модалки',box:{x:20,y:100,width:200,height:20},inReviewScope:true});write(path.join(run,'page/page-400.json'),P);assert(languageCoverage(run).errors.length);
write(path.join(run,'findings.json'),{meta:{title:'Scoped modal',widths:[]},findings:[]});assert(reviewReadiness(run).errors.some(e=>e.includes('Language review')));
const link=path.join(root,'skill-link');fs.symlinkSync(skill,link,process.platform==='win32'?'junction':'dir');
const direct=spawnSync(process.execPath,[path.join(skill,'scripts/language-review.mjs'),run,'verify'],{encoding:'utf8',windowsHide:true}),linked=spawnSync(process.execPath,[path.join(link,'scripts/language-review.mjs'),run,'verify'],{encoding:'utf8',windowsHide:true});assert.equal(direct.status,1);assert.equal(linked.status,1);assert.equal(direct.stdout,linked.stdout);assert(direct.stdout.length>0);
assert.equal(execFileSync(process.execPath,['--input-type=module','-e',`await import(${JSON.stringify(pathToFileURL(path.join(link,'scripts/language-review.mjs')).href)})`],{encoding:'utf8',windowsHide:true}),'');
const item={id:'focus',element:'Radio',state:'focus',disposition:'include',shots:['400-focus'],assertions:assertions.focus},state={id:'400-focus',required:true,visualReview:{status:'checked',result:'matches'}};
const interactionPlan={states:[state],interactions:{status:'reviewed',items:[item]}};write(path.join(run,'state-plan.json'),interactionPlan);assert.deepEqual(interactionQuestions(interactionPlan),[]);state.visualReview.evidenceHash=stateEvidence(run,state).hash;write(path.join(run,'state-plan.json'),interactionPlan);assert.deepEqual(stateEvidence(run,state).reviewErrors,[]);
const invalid={...state,id:'400-wrongfocus'};assert(stateEvidence(run,{...invalid,assertions:assertions.focus}).reviewErrors.length);
assert(interactionQuestions({...interactionPlan,interactions:{status:'reviewed',items:[{...item,state:'hover/focus'}]}}).some(e=>e.includes('independently')));
assert(interactionQuestions({...interactionPlan,interactions:{status:'reviewed',items:[{...item,assertions:undefined}]}}).length);
const layer={id:'layer',kind:'bug',auditType:'layer-stack',layerComparison:{referenceVisible:false,sameScenario:true,comparableContent:false,note:'Eight vs three reasons; background is hidden in the reference'}};
assert(layerComparisonErrors(layer).length);assert.deepEqual(layerComparisonErrors({...layer,layerComparison:{...layer.layerComparison,basis:'owner-confirmed',ownerDecision:'The underlying actions must close',note:'Explicit requirement'}}),[]);
assert.deepEqual(layerComparisonErrors({...layer,kind:'improvement',basis:'visual-heuristic',severity:'discuss'}),[]);
// Resolve language inside scope, retain an explicitly unavailable state as a real coverage limitation.
runLanguage(run,'init');const done=read(ledgerFile);done.items.forEach(x=>x.status='checked');write(ledgerFile,done);
interactionPlan.interactions.items.push({id:'submit',element:'Submit',state:'result',disposition:'exclude',exclusionKind:'unavailable',reason:'No permission to block the test article',ownerDecision:'Do not submit'});write(path.join(run,'state-plan.json'),interactionPlan);
assert.equal(reviewCoverageComplete(run),false);
const limited=path.join(root,'limited');fs.mkdirSync(path.join(limited,'page'),{recursive:true});
for(const ext of ['json','png'])fs.copyFileSync(path.join(run,'page/page-400-focus.'+ext),path.join(limited,'page/page-400-focus.'+ext));
write(path.join(limited,'state-plan.json'),interactionPlan);write(path.join(limited,'findings.json'),{meta:{title:'Unavailable action is not complete coverage',widths:[]},findings:[]});
cli('build-report.mjs',limited);const delivery=reviewReadiness(limited);assert.equal(delivery.ready,true);assert.equal(delivery.coverageComplete,false);assert.equal(delivery.limitations.length,1);
const filteredData={meta:{unresolvedStates:[{id:'400-focus'}]},findings:[]};refreshStateSummary(run,filteredData,interactionPlan);assert.equal(filteredData.meta.unresolvedStates.length,0);
// Scan every self-guarded CLI, so adding another forgotten argv comparison is a regression.
for(const name of fs.readdirSync(path.join(skill,'scripts')).filter(n=>n.endsWith('.mjs'))){const code=fs.readFileSync(path.join(skill,'scripts',name),'utf8');assert(!/if\([^\n]*process\.argv\[1\][^\n]*import\.meta\.url/.test(code),'Legacy CLI guard: '+name);}
const fullPageScope={...plan,mode:'page',priorities:[{id:'dialog',label:'Reason dialog',layouts:[{shot:'400',parts:['radio','title']}]}]};
const scopeFile=path.join(run,'review-scope.json');
write(scopeFile,fullPageScope);
assert.throws(()=>readScope(run),/differs by role/);
fullPageScope.interfaceRoles={statement:'Guest and applicant differ',variesByRole:true,expected:'guest',observed:[
  {source:'page',role:'guest',evidence:'Guest form'},
  {source:'figma',role:'applicant',evidence:'Applicant frame'}
]};
write(scopeFile,fullPageScope);
assert.throws(()=>readScope(run),/matching user roles/);
fullPageScope.interfaceRoles.observed[1]={source:'figma',role:'guest',evidence:'Guest frame'};
fullPageScope.interfaceRoles.figmaFrames={'400':'guest-frame'};
write(scopeFile,fullPageScope);
assert.equal(scopeSource(run,'page',P).elements.length,P.elements.length,'Priority must preserve the full-page scope');
const radioSpec={id:'radio',shot:'400',kind:'image',priority:'dialog',part:'radio',reference:{id:'figma-radio'},actual:{id:P.elements.find(e=>e.cls==='dot').id},pairing:{status:'confirmed',note:'Same guest radio'}};
assert.throws(()=>inspectComponent(run,radioSpec),/does not match the confirmed role/);
const figmaFile=path.join(run,'figma/figma-400.json'),frame=read(figmaFile);
frame.frame.id='guest-frame';
write(figmaFile,frame);
const radioAudit=inspectComponent(run,radioSpec);
write(path.join(run,'component-audit.json'),{inventoryStatus:'reviewed',items:[radioAudit]});
const coverageErrors=componentCoverage(run).errors;
assert(coverageErrors.some(e=>e.includes('Reason dialog / 400')&&e.includes('title')));
assert(!coverageErrors.some(e=>e.includes('Reason dialog / 400')&&e.includes('«radio»')));
console.log('PASS modal scope, role pairing, priority coverage, control states and layer comparison. Artifacts: '+root);
