// Pure traversal: discover design candidates, never turn every nested frame into a page.
export function inventoryDesign(root,{fileKey='',previous=[],exportedIds=[]}={}){
  const old=new Map(previous.map(e=>[e.id,e])),entries=[];
  function walk(node,parents=[],insideInstance=false){
    if(node.visible===false)return;
    const parent=parents.at(-1),type=node.type,name=node.name||'',path=[...parents.map(p=>p.name),name].join(' / ');
    const container=['SECTION','COMPONENT_SET'].includes(type);
    const direct=node===root||parent===root;
    const candidate=container||['COMPONENT'].includes(type)||type==='FRAME'&&
      (direct||['SECTION','COMPONENT_SET'].includes(parent?.type)||/state|error|success|loading|заявк|состояни|ошиб|успех/i.test(name));
    if(candidate&&!insideInstance){
      const b=node.absoluteBoundingBox||{},kind=type==='SECTION'?'section':type==='COMPONENT_SET'?'component-set':parent?.type==='COMPONENT_SET'?'variant':type==='COMPONENT'?'component':direct?'screen-candidate':'state-or-fragment';
      const prior=old.get(node.id)||{};
      entries.push({id:node.id,name,type,kind,path,parentId:parent?.id||null,width:b.width??node.width??null,height:b.height??node.height??null,
        url:fileKey?`https://www.figma.com/design/${fileKey}?node-id=${node.id.replace(':','-')}`:null,
        disposition:exportedIds.includes(node.id)?'exported':container?'container':'pending',...prior,
        // Fresh source identity/geometry wins; preserve only the classification, not stale sizes.
        name,type,path,width:b.width??node.width??null,height:b.height??node.height??null,
        ...(exportedIds.includes(node.id)?{disposition:'exported'}:{})});
    }
    if(type==='INSTANCE')return;
    for(const child of node.children||[])walk(child,[...parents,node],insideInstance);
  }
  walk(root);return entries;
}

export function unresolvedDesign(entries,hasShot=()=>true){
  return entries.filter(e=>!['container','exported','include','exclude'].includes(e.disposition)
    ||e.disposition==='exclude'&&!e.reason
    ||e.disposition==='exported'&&!['screen-candidate','section','component-set'].includes(e.kind)&&!['screen','state','fragment','variant'].includes(e.reviewKind)
    ||e.disposition==='exported'&&(!e.shotId||!hasShot(e.shotId))
    ||e.disposition==='include'&&(!['screen','state','fragment','variant'].includes(e.reviewKind)||!e.shotId||!hasShot(e.shotId)));
}
