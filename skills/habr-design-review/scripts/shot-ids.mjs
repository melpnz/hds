// Allocate all names before any export is written. Frame identity, not order, breaks collisions.
export function allocateShotIds(frames,existing=new Map()){
  const count=new Map(),ids=new Set();
  for(const f of frames){const base=`${f.w}${f.state==='default'?'':'-'+f.state}`;f.shotId=base;count.set(base,(count.get(base)||0)+1);}
  for(const f of frames){
    const owner=existing.get(f.shotId);
    if(count.get(f.shotId)>1||owner&&owner!==f.id)f.shotId+='--'+String(f.id).replace(/[^a-zA-Z0-9_-]/g,'-');
    if(ids.has(f.shotId)||existing.has(f.shotId)&&existing.get(f.shotId)!==f.id)throw Error('Shot identity collision; provide distinct frame IDs/states');
    ids.add(f.shotId);
  }
  return frames;
}
