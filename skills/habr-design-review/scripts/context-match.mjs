// Conservative identity guard: a matching label alone cannot override a different section/card.
const norm=s=>String(s||'').toLowerCase().replace(/ё/g,'е').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const inside=(a,b)=>a&&b&&b.x>=a.x-1&&b.y>=a.y-1&&b.x+b.width<=a.x+a.width+1&&b.y+b.height<=a.y+a.height+1;
const size=e=>(e.box?.width||0)*(e.box?.height||0);
export function componentKind(value=''){
  for(const s of String(value).toLowerCase().split(' / ').reverse()){
  if(/(?:review|отзыв|comment|комментар).*(?:card|карточ)|(?:card|карточ).*(?:review|отзыв|comment|комментар)/.test(s))return 'review-card';
  if(/(?:school|школ|education.center).*(?:card|карточ)|(?:card|карточ).*(?:school|школ|education.center)/.test(s))return 'school-card';
  if(/(?:course|курс).*(?:card|карточ)|(?:card|карточ).*(?:course|курс)/.test(s))return 'course-card';
  }
  return null;
}
export function sectionKind(value=''){
  const s=norm(value);
  if(/(?:последние|новые|все|похожие) отзывы|(?:latest|recent|all) reviews/.test(s))return 'review-card';
  if(/(?:популярные|рекомендуемые|лучшие|другие) (?:онлайн )?школы|(?:popular|recommended|top) schools/.test(s))return 'school-card';
  if(/(?:популярные|рекомендуемые|похожие|другие) курсы|(?:popular|recommended|related) courses/.test(s))return 'course-card';
  return null;
}
export function createContextMatcher(F,P){
  const cache={figma:new Map(),page:new Map()};
  const unresolved=new Map();
  const describe=(el,source)=>{
    if(cache[source].has(el))return cache[source].get(el);
    const data=source==='figma'?F:P,els=data.elements||[];
    const own=norm(el.text||el.rawText),explicit=el.semanticContext||{};
    const ancestor=e=>e!==el&&(source==='figma'?e.kind==='box':!e.text||e.tag==='section'||e.tag==='article')
      &&(el.path&&e.path?el.path.startsWith(e.path+(source==='figma'?' / ':'>')):inside(e.box,el.box)&&size(e)>size(el));
    const scopes=els.filter(ancestor).sort((a,b)=>size(a)-size(b));
    let headings=[];
    for(const scope of scopes){
      const hs=els.filter(e=>e!==el&&e.text&&norm(e.text)!==own&&inside(scope.box,e.box)&&
        (source==='page'?/^h[1-6]$/.test(e.tag)||e.role==='heading':e.role==='heading'||parseFloat(e.style?.['font-size'])>=18&&parseFloat(e.style?.['font-weight'])>=500));
      if(hs.length){headings=[...new Set(hs.map(h=>norm(h.text)))];break;}
    }
    const kind=explicit.kind||componentKind(el.comp)||componentKind(el.path)||componentKind(el.cls)||sectionKind(explicit.section);
    const role=explicit.role||(/(?:tag.course|тег курса)/i.test(el.path||'')?'course-tag':null);
    const result={section:norm(explicit.section),card:norm(explicit.card),kind,role,headings};cache[source].set(el,result);return result;
  };
  const compatible=(f,p)=>{
    const a=describe(f,'figma'),b=describe(p,'page');
    if(a.kind&&b.kind&&a.kind!==b.kind)return {ok:false,reason:'different-component-kind',a,b};
    if(a.role&&b.role&&a.role!==b.role)return {ok:false,reason:'different-element-role',a,b};
    if(!!a.kind!==!!b.kind){
      if(norm(f.text)&&norm(f.text)===norm(p.text))unresolved.set(`${f.id}|${p.id}`,{figmaNode:f.id,selector:p.sel,reason:'Тип компонента известен только с одной стороны: подтвердить окружение перед сравнением.',uncertain:true});
      return {ok:false,reason:'unresolved-component-kind',uncertain:true,a,b};
    }
    for(const key of ['section','card'])if(a[key]&&b[key]&&a[key]!==b[key])return {ok:false,reason:'different-'+key,a,b};
    if(a.headings.length&&b.headings.length&&!a.headings.some(h=>b.headings.includes(h)))return {ok:false,reason:'different-parent-headings',a,b};
    return {ok:true,a,b};
  };
  return {compatible,describe,get uncertainties(){return [...unresolved.values()]}};
}
