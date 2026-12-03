// Inventory image contents separately from their container geometry; visual verdicts are supplied by the reviewer.
import fs from 'node:fs';
import path from 'node:path';
import {readJSON} from './json-io.mjs';
import {scopeSource,readScope,scopeFingerprint} from './review-scope.mjs';
import {imageAuditQuestions,imageShotHash} from './image-audit-lib.mjs';
const [run, action = 'init'] = process.argv.slice(2);
if (!run || !['init', 'verify'].includes(action)) throw new Error('usage: image-audit.mjs <run> [init|verify]');
const file = path.join(run, 'image-audit.json');
const prev = fs.existsSync(file) ? readJSON(file) : { schema: 'design-review-images/2', images: [] };
if (action === 'init') {
  const groups = new Map(),hashes=new Map(),excludedImages=[];
  for (const name of fs.readdirSync(path.join(run, 'page')).filter(n => /^page-.*\.json$/.test(n))) {
    const original=readJSON(path.join(run,'page',name));
    const data = scopeSource(run,'page',original),shot=name.slice(5,-5);
    const excluded=(original.elements||[]).filter(e=>e.tag==='img'&&!data.elements.includes(e));
    for(const e of excluded)excludedImages.push({selector:e.sel,shot,reason:'Outside the explicitly confirmed user scope'});
    hashes.set(shot,imageShotHash(run,shot));
    for (const e of data.elements || []) {
      if (e.tag !== 'img') continue;
      const id = JSON.stringify([e.src, e.sel, e.box?.width, e.box?.height, e.image?.objectFit, e.image?.objectPosition]);
      const item = groups.get(id) || { id, src: e.src, selector: e.sel, displaySize: [e.box?.width, e.box?.height], image: e.image || null, shots: [], ...(prev.images.find(p => p.id === id) || { status: 'pending', reference: null, evidence: [], note: '' }) };
      item.shots.push(shot); groups.set(id, item);
    }
  }
  prev.schema='design-review-images/2';prev.scopeSignature=scopeFingerprint(readScope(run));prev.excluded=excludedImages;
  prev.images = [...groups.values()].map(item=>{
    const shots=[...new Set(item.shots)],evidenceHashes=Object.fromEntries(shots.map(shot=>[shot,hashes.get(shot)]));
    const current=JSON.stringify(item.evidenceHashes)===JSON.stringify(evidenceHashes);
    return {...item,shots,evidenceHashes,geometry:current&&item.geometry?item.geometry:{status:'pending',reference:null,evidence:[],note:'',byShot:[]}};
  });
  fs.writeFileSync(file, JSON.stringify(prev, null, 2));
}
const unresolved=imageAuditQuestions(run,prev);
console.log(JSON.stringify({ images: prev.images.length, unresolved }, null, 2));
if (action === 'verify' && unresolved.length) process.exitCode = 1;
