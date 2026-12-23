// A reviewed inventory is independent of the list of already captured images.
import {assertionErrors} from './control-assertions.mjs';
export function interactionQuestions(plan) {
  const inv=plan.interactions;
  if(!inv)return []; // Legacy reports retain their original evidence contract.
  const errors=[];
  if(inv.status!=='reviewed')errors.push('Перечень взаимодействий и состояний элементов ещё не разобран.');
  if(!Array.isArray(inv.items))return [...errors,'Нет списка взаимодействий.'];
  if(!inv.items.length&&!inv.reason)errors.push('Пустой перечень требует объяснения области проверки.');
  const seen=new Set();
  for(const item of inv.items){
    const label=`${item.element||item.id||'?'} / ${item.state||'?'}`;
    if(!item.id||seen.has(item.id))errors.push(`${label}: нужен уникальный id.`);seen.add(item.id);
    if(!item.element||!item.state)errors.push(`${label}: указать элемент и состояние.`);
    if(item.disposition==='exclude'){
      if(!item.reason)errors.push(`${label}: исключение без причины.`);
      if(/макет|mockup|figma/i.test(item.reason||'')&&!item.ownerDecision)errors.push(`${label}: missing reference is not permission to skip; ask the user and record ownerDecision.`);
      if(!['out-of-scope','unavailable'].includes(item.exclusionKind))errors.push(`${label}: distinguish out-of-scope from an unavailable required state; ask the user.`);
      if(item.exclusionKind==='out-of-scope'&&!item.ownerDecision)errors.push(`${label}: cite the explicit user scope or ask before excluding it.`);
    }else if(item.disposition==='include'){
      const focus=/\bfocus(?:ed)?\b|фокус/i.test(item.state),hover=/\bhover\b|навед/i.test(item.state);
      if(focus&&hover)errors.push(`${label}: record hover and focus independently.`);
      if(focus||hover||item.assertions){
        errors.push(...assertionErrors(item.assertions).map(e=>`${label}: ${e}`));
        for(const key of [focus?'focused':null,hover?'hovered':null].filter(Boolean))if(!item.assertions?.some(a=>typeof a.expected?.[key]==='boolean'))errors.push(`${label}: no concrete ${key} assertion.`);
      }
      if(!Array.isArray(item.shots)||!item.shots.length)errors.push(`${label}: нет конкретных shotId.`);
      for(const id of item.shots||[])if(!plan.states?.some(s=>(s.shots||[s.pageShot||s.id]).includes(id)&&s.required!==false))errors.push(`${label}: снимок ${id} отсутствует в обязательном плане.`);
    }else errors.push(`${label}: определить include/exclude; если неизвестно — уточнить у пользователя.`);
  }
  return errors;
}

// Обязательные классы проверок (с 1.25.0): то, что видно только при действии, прокрутке или замере, а на снимке по умолчанию
// пропускается. Разбор — в interactions.checks; без него build-report и review-plan напоминают, но не блокируют старые прогоны.
export const CHECK_CLASSES=[
  ['header-menus','Открытые меню шапки и подвала (сервисы, профиль, мобильное меню) на десктопной и мобильной ширине'],
  ['empty-results','Пустые результаты: поиск/фильтр без совпадений, пустой список'],
  ['floating-overlap','Плавающие элементы (чат, sticky-панели, баннеры) не перекрывают кнопки и поля при прокрутке на мобильной ширине'],
  ['hit-area','Область нажатия ссылок и кнопок: границы кликабельной зоны против эталона и минимум 24×24 px'],
];
export function checkClassQuestions(plan){
  const inv=plan?.interactions;if(!inv)return [];
  const checks=inv.checks||{},out=[];
  for(const [id,label] of CHECK_CLASSES){const c=checks[id];
    if(!c)out.push(`${label}: не разобрано (interactions.checks.${id}).`);
    else if(!['checked','not-applicable','unavailable'].includes(c.status))out.push(`${label}: status — checked | not-applicable | unavailable.`);
    else if(!c.note)out.push(`${label}: добавить note — что проверено или почему неприменимо.`);
    else if(c.status==='checked'&&!(c.shots?.length||c.findings?.length||c.measure))out.push(`${label}: указать shots, findings или measure — чем подтверждено.`);}
  return out;
}
