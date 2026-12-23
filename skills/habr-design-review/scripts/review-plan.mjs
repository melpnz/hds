// Inventory every design state before capture, preserving owner decisions and explicit fragment mappings.
import fs from 'node:fs';
import path from 'node:path';
import {unresolvedDesign} from './figma-inventory.mjs';
import {stateEvidence} from './state-evidence.mjs';
import {readJSON} from './json-io.mjs';
import {interactionQuestions,checkClassQuestions} from './interaction-plan.mjs';
const [run] = process.argv.slice(2); if (!run) throw new Error('usage: review-plan.mjs <run>');
const file = path.join(run, 'state-plan.json');
const componentFile=path.join(run,'component-audit.json');
if(!fs.existsSync(componentFile))fs.writeFileSync(componentFile,JSON.stringify({schema:'design-review-components/1',inventoryStatus:'pending',items:[]},null,2));
const prev = fs.existsSync(file) ? readJSON(file) : { schema: 'design-review-states/2', states: [] };
const interactionsAt=process.argv.indexOf('--interactions');
if(interactionsAt>=0)prev.interactions=readJSON(process.argv[interactionsAt+1]);
prev.interactions||={status:'pending',items:[]};
// Planned interactions must not disappear just because their image has not been taken.
for(const item of prev.interactions.items||[])if(item.disposition==='include')for(const id of item.shots||[]){
  if(typeof id!=='string'||! /^[\p{L}\p{N}_-]+$/u.test(id))throw Error('Invalid interaction shotId');
  if(!prev.states.some(s=>(s.shots||[s.pageShot||s.id]).includes(id)))prev.states.push({id,kind:'screen',required:true,origin:'interaction-plan'});
}
const inventoryFile=path.join(run,'figma','design-inventory.json');
const inventory=fs.existsSync(inventoryFile)?JSON.parse(fs.readFileSync(inventoryFile,'utf8')).entries||[]:null;
const manifestFile = path.join(run, 'figma', 'frames.json');
const exported = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')).frames : null;
const found = fs.readdirSync(path.join(run, 'figma')).filter(x => /^figma-\d+.*\.json$/.test(x));
const names = exported?.length ? found.filter(f => exported.some(e => e.json === f) || fs.existsSync(path.join(run, 'page', f.replace(/^figma-/, 'page-')))) : found;
for (const name of names) {
  const id = name.slice(6, -5), existing = prev.states.find(s => s.id === id);
  if (!existing) {
    const candidate=inventory?.find(e=>e.shotId===id),kind=['fragment','variant'].includes(candidate?.reviewKind)?'fragment':'screen';
    prev.states.push({ id, kind, ...(candidate?.pageShot?{pageShot:candidate.pageShot}:{}), required: candidate?.disposition!=='exclude'&&candidate?.required!==false, origin: 'export-plan' });
  }
}
// A captured error/empty/loading state can be absent from the design. It still needs a visual review.
if (fs.existsSync(path.join(run, 'page'))) for (const name of fs.readdirSync(path.join(run, 'page')).filter(n => /^page-\d+.*\.json$/.test(n))) {
  const id = name.slice(5, -5);
  if (!prev.states.some(s => s.id === id)) prev.states.push({ id, kind: 'screen', required: true, origin: 'captured-state' });
}
const questions = [];
// Discovery is a prompt for the reviewer, not an assertion that all states exist.
const controls=new Map();
if(fs.existsSync(path.join(run,'page')))for(const name of fs.readdirSync(path.join(run,'page')).filter(n=>/^page-\d+.*\.json$/.test(n))){
  const shot=readJSON(path.join(run,'page',name));
  for(const e of shot.elements||[])if(e.controlState){
    const key=[e.sel,e.tag,e.aria||e.placeholder||e.text||''].join('|');
    const item=controls.get(key)||{key,selector:e.sel,element:e.aria||e.placeholder||e.text||e.tag,shots:[],statesToConsider:['default','hover','focus','active','disabled']};
    if(['input','textarea'].includes(e.tag))item.statesToConsider.push('filled','invalid');
    if(e.controlState.expanded!==null)item.statesToConsider.push('expanded');
    item.statesToConsider=[...new Set(item.statesToConsider)];item.shots.push(name.slice(5,-5));controls.set(key,item);
  }
}
prev.interactionCandidates=[...controls.values()];
if(inventory){
  prev.designCandidates=inventory;
  prev.candidateQuestions=unresolvedDesign(prev.designCandidates,id=>fs.existsSync(path.join(run,'figma',`figma-${id}.json`))).map(e=>({id:e.id,name:e.name,kind:e.kind,url:e.url,question:'Определить применимость: экран, состояние, фрагмент, вариант либо исключение с причиной. Для включения нужны reviewKind, shotId и реальная выгрузка. Не добавлять все компоненты как страницы.'}));
}
for (const s of prev.states) {
  const validation=stateEvidence(run,s);
  const id = s.kind === 'fragment' ? s.pageShot : s.id;
  const p = id && path.join(run, 'page', `page-${id}.json`);
  let shot = null; try { shot = JSON.parse(fs.readFileSync(p, 'utf8')); } catch { }
  s.status = validation.captured ? 'captured' : 'needs-clarification';
  s.validation={errors:[...validation.errors,...validation.reviewErrors],shots:validation.shots,hash:validation.hash};
  if(validation.stale||validation.reviewErrors.length){s.visualReview={...(s.visualReview||{}),status:'pending',note:'Снимок изменился, вывод противоречит проверкам либо не привязан к снимку: пересмотреть.',previousNote:s.visualReview?.note};}
  const reviewAt=process.argv.indexOf('--review'),noteAt=process.argv.indexOf('--note'),resultAt=process.argv.indexOf('--result');
  if(reviewAt>=0&&s.id===process.argv[reviewAt+1]){
    if(!validation.captured)throw Error('Cannot mark an uncaptured state reviewed');
    const result=resultAt>=0?process.argv[resultAt+1]:null,note=noteAt>=0?process.argv[noteAt+1]:null;
    if(!['matches','issue','hypothesis'].includes(result)||!note)throw Error('--review requires --result matches|issue|hypothesis and --note');
    if(result==='matches'&&validation.checks.some(c=>c.matches===false))throw Error('Recorded state checks contradict matches; review the issue');
    s.visualReview={status:'checked',result,note,evidenceHash:validation.hash,at:new Date().toISOString()};
  }
  s.referenceStatus = fs.existsSync(path.join(run, 'figma', `figma-${s.id}.json`)) ? 'available' : 'missing';
  s.reviewMode = s.referenceStatus === 'missing' ? 'visual-hypothesis' : 'comparison';
  if (s.reviewMode === 'visual-hypothesis') s.visualReview ||= { status: 'pending', note: '' };
  if (s.required !== false && s.status !== 'captured') questions.push({ id: s.id, question: s.question || `Как открыть состояние «${s.id}»? Нужны действия, данные или доступ; без этого проверка не завершена.`, ownerDecision: s.ownerDecision || null });
}
fs.writeFileSync(file, JSON.stringify(prev, null, 2));
console.log(JSON.stringify({ states: prev.states, questions, interactionQuestions:interactionQuestions(prev), checkClassQuestions:checkClassQuestions(prev), candidateQuestions:prev.candidateQuestions||[], visualChecks: prev.states.filter(s => s.reviewMode === 'visual-hypothesis') }, null, 2));
