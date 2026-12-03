export const assertionKeys=['focused','hovered','checked','disabled','expanded','filled','readOnly','invalid','visible'];
export function assertionErrors(assertions){
  if(!Array.isArray(assertions)||!assertions.length)return ['Need concrete state assertions'];
  return assertions.flatMap(a=>!a?.selector||!a.expected||!Object.keys(a.expected).length||Object.entries(a.expected).some(([k,v])=>!assertionKeys.includes(k)||typeof v!=='boolean')?['Invalid control assertion; use a selector and supported boolean properties']:[]);
}
export async function observeAssertions(page,assertions){
  const errors=assertionErrors(assertions);if(errors.length)throw Error(errors.join('; '));
  const result=[];
  for(const a of assertions){
    const observed=await page.locator(a.selector).first().evaluate(el=>{
      const label=el.matches('label')?el:el.closest('label');
      const control=el.matches('input,textarea,select,button')?el:label?.control||label?.querySelector('input,textarea,select')||el;
      const r=el.getBoundingClientRect(),s=getComputedStyle(el);
      return {focused:document.activeElement===control,hovered:el.matches(':hover'),checked:!!control.checked||control.getAttribute('aria-checked')==='true',disabled:!!control.disabled||control.getAttribute('aria-disabled')==='true',expanded:control.getAttribute('aria-expanded')==='true',filled:control.matches('textarea,select,input:not([type=radio]):not([type=checkbox])')&&!!control.value,readOnly:!!control.readOnly,invalid:control.getAttribute('aria-invalid')==='true'||control.matches(':user-invalid'),visible:r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden',controlTag:control.tagName.toLowerCase(),controlType:control.getAttribute('type')};
    }).catch(()=>null);
    const checks=Object.entries(a.expected).map(([property,expected])=>({property,expected,actual:observed?.[property]??null,matches:observed?.[property]===expected}));
    result.push({selector:a.selector,expected:a.expected,observed,checks,matches:checks.every(c=>c.matches)});
  }
  return result;
}
export function assertionEvidenceErrors(data,assertions){
  const errors=assertionErrors(assertions);
  for(const a of assertions||[]){
    const result=data.stateAssertions?.find(r=>r.selector===a.selector&&JSON.stringify(r.expected)===JSON.stringify(a.expected));
    if(!result||!Object.entries(a.expected||{}).every(([k,v])=>result.observed?.[k]===v&&result.checks?.some(c=>c.property===k&&c.expected===v&&c.actual===v&&c.matches===true)))errors.push('Unproven control state: '+a.selector);
  }
  return errors;
}
