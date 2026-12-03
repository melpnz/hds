// Self-contained browser function: keep raw CSS-pixel geometry and inline styles.
export function captureDetails({ fullPage = true, scopeSelectors = [] } = {}) {
  const result = {}, offX = fullPage ? scrollX : 0, offY = fullPage ? scrollY : 0;
  const rect = r => ({ x: r.x + offX, y: r.y + offY, width: r.width, height: r.height });
  const props = ['color', 'font-weight', 'font-size', 'font-family', 'line-height', 'letter-spacing', 'text-decoration-line', 'opacity'];
  const styleOf = (cs, owner) => {
    const style=Object.fromEntries(props.map(p => [p, cs.getPropertyValue(p)]));
    let opacity=1;for(let p=owner;p;p=p.parentElement)opacity*=parseFloat(getComputedStyle(p).opacity)||0;
    style.opacity=String(opacity);return style;
  };
  for (const el of document.querySelectorAll('[data-dr]')) {
    const cs = getComputedStyle(el), rawBox = rect(el.getBoundingClientRect()), textRuns = [], generated = [];
    const associatedControl=el.matches('label')?el.control:el.closest('label')?.control;
    const inReviewScope=scopeSelectors.length?scopeSelectors.some(sel=>!!el.closest(sel)):undefined;
    const control=el.matches('input,textarea,select,button,a[href],[role=button],[role=combobox],[role=checkbox],[role=radio],[role=switch],[aria-expanded]');
    const controlState=control?{disabled:!!el.disabled||el.getAttribute('aria-disabled')==='true',checked:'checked' in el?!!el.checked:el.getAttribute('aria-checked'),expanded:el.getAttribute('aria-expanded'),focused:document.activeElement===el,hovered:el.matches(':hover'),active:el.matches(':active'),readOnly:!!el.readOnly,invalid:el.getAttribute('aria-invalid')==='true'||el.matches(':user-invalid')}:undefined;
    let placeholder;
    if(el.matches('input[placeholder],textarea[placeholder]')){
      const s=getComputedStyle(el,'::placeholder');
      placeholder={text:el.getAttribute('placeholder'),visible:el.matches(':placeholder-shown')&&s.display!=='none'&&s.visibility!=='hidden'&&Number(s.opacity)!==0,style:styleOf(s,el)};
    }
    let layoutContext;
    if(el.matches('img,svg')||control&&(el.tagName!=='A'||el.getAttribute('role')==='button'||['flex','inline-flex','inline-block','grid','block'].includes(cs.display))){
      const layoutProps=['display','position','box-sizing','width','height','min-width','max-width','min-height','max-height','padding-left','padding-right','padding-top','padding-bottom','border-left-width','border-right-width','border-top-width','border-bottom-width','margin-left','margin-right','margin-top','margin-bottom','flex-grow','flex-shrink','flex-basis','flex-direction','flex-wrap','align-items','align-self','justify-content','gap','grid-template-columns','grid-column','overflow-x','overflow-y','border-radius','transform'];
      layoutContext=[];
      for(let parent=el,depth=0;parent&&depth<6;parent=parent.parentElement,depth++){
        const s=getComputedStyle(parent),b=rect(parent.getBoundingClientRect()),n=k=>parseFloat(s.getPropertyValue(k))||0;
        layoutContext.push({selector:parent.id?'#'+CSS.escape(parent.id):undefined,tag:parent.tagName.toLowerCase(),id:parent.id||undefined,cls:String(parent.className?.baseVal??parent.className??'').slice(0,300),rawBox:b,contentWidth:Math.max(0,b.width-n('padding-left')-n('padding-right')-n('border-left-width')-n('border-right-width')),style:Object.fromEntries(layoutProps.map(k=>[k,s.getPropertyValue(k)]))});
      }
    }
    const text = el.textContent || '';
    if (text.trim() && text.length <= 500 && !el.querySelector('div,p,li,ul,ol,table,h1,h2,h3,button,input,textarea')) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node, offset = 0;
      while ((node = walker.nextNode())) {
        const value = node.textContent, start = offset; offset += value.length;
        const s = getComputedStyle(node.parentElement);
        if (!value || s.visibility === 'hidden' || s.display === 'none') continue;
        const range = document.createRange(); range.selectNodeContents(node);
        const b = range.getBoundingClientRect(); if (!b.width || !b.height) continue;
        textRuns.push({ start, end: offset, text: value, style: styleOf(s,node.parentElement), rawBox: rect(b) });
      }
    }
    for (const pseudo of ['::before', '::after']) {
      const s = getComputedStyle(el, pseudo), content = s.content;
      if (content && !['none','normal','""','\'\''].includes(content) && s.display !== 'none' && s.visibility !== 'hidden')
        generated.push({ pseudo, content, style: styleOf(s,el) });
    }
    let section='',card='',kind=null,role=null;
    let textLayoutBox;
    const normalized=value=>String(value||'').replace(/\s+/g,' ').trim();
    if(normalized(text))for(let parent=el,depth=0;parent&&depth<3;parent=parent.parentElement,depth++){
      const s=getComputedStyle(parent),b=parent.getBoundingClientRect();
      if(normalized(parent.textContent)!==normalized(text))break;
      const line=parseFloat(s.lineHeight);
      if(!s.display.startsWith('inline')&&line&&Math.abs(b.height/line-Math.round(b.height/line))<.03&&
        !parseFloat(s.paddingTop)&&!parseFloat(s.paddingBottom)&&!parseFloat(s.borderTopWidth)&&!parseFloat(s.borderBottomWidth)){textLayoutBox=rect(b);break;}
    }
    for(let parent=el;parent&&parent!==document.body;parent=parent.parentElement){
      const cls=String(parent.className?.baseVal??parent.className??'').toLowerCase();
      if(!kind&&/review.?card|card.?review|comment.?card/.test(cls))kind='review-card';
      if(!kind&&/school.?card|card.?school|education.center.?card/.test(cls))kind='school-card';
      if(!kind&&/course.?card|card.?course/.test(cls))kind='course-card';
      if(!card&&(parent.tagName==='ARTICLE'||/card/.test(cls))){const heading=parent.querySelector('h2,h3,h4,[role=heading]');if(heading&&heading!==el)card=heading.textContent.trim();}
      if(!section&&parent.matches('section,[role=region]')){const heading=parent.querySelector('h1,h2,[role=heading]');if(heading&&heading!==el)section=heading.textContent.trim();}
      // Tailwind-only review cards often have no semantic class or heading.
      // Require a bounded block with review-specific labels and a single author link.
      if(!kind&&(!section||parent.matches('section,[role=region]'))&&parent!==el&&parent.querySelectorAll('a[href*="/users/"],a[href*="/user/"]').length<=1&&
        parent.querySelector('img')&&parent.textContent.length<12000&&
        /Достоинства\s*:/.test(parent.textContent)&&/Недостатки\s*:/.test(parent.textContent))kind='review-card';
    }
    if(kind==='review-card'&&el.closest('a[href*="/courses/"]'))role='course-tag';
    result[el.getAttribute('data-dr')] = { rawBox, textLayoutBox, controlState, inReviewScope, associatedControl:associatedControl?{tag:associatedControl.tagName.toLowerCase(),type:associatedControl.getAttribute('type'),focused:document.activeElement===associatedControl,checked:!!associatedControl.checked,disabled:!!associatedControl.disabled}:undefined, placeholderDetails:placeholder, layoutContext, semanticContext:{section,card,kind,role}, ...(textRuns.length ? { rawText: text, textRuns } : {}),
      ...(generated.length ? { generated } : {}), role: el.getAttribute('role') || undefined,
      geometry: { boxSizing: cs.boxSizing, transform: cs.transform, zoom: cs.zoom, outline: cs.outline, boxShadow: cs.boxShadow } };
  }
  return { elements: result, environment: { devicePixelRatio, visualViewportScale: visualViewport?.scale ?? null,
    innerWidth, innerHeight, rootZoom: getComputedStyle(document.documentElement).zoom } };
}
