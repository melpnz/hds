import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
import {readJSON} from './json-io.mjs';
import {inspectComponent,componentQuestions} from './component-audit-lib.mjs';
const [run,action='init']=process.argv.slice(2),at=process.argv.indexOf('--plan');
if(!run||!['init','verify','apply'].includes(action))throw Error('Usage: component-audit.mjs <run> init|verify|apply [--plan map.json]');
const file=path.join(run,'component-audit.json'),ledger=fs.existsSync(file)?readJSON(file):{schema:'design-review-components/1',inventoryStatus:'pending',items:[]};
if(action==='init'){
  const plan=at>=0?readJSON(process.argv[at+1]):{inventoryStatus:ledger.inventoryStatus,reason:ledger.reason,components:ledger.items.map(i=>i.spec)};
  const old=new Map(ledger.items.map(i=>[i.id,i]));ledger.inventoryStatus=plan.inventoryStatus||'pending';ledger.reason=plan.reason;
  const cache=new Map();ledger.items=(plan.components||[]).map(spec=>{const fresh=inspectComponent(run,spec,cache),previous=old.get(spec.id);return previous?.evidenceHash===fresh.evidenceHash?{...fresh,checks:previous.checks}:fresh});
  fs.writeFileSync(file,JSON.stringify(ledger,null,2));
}
if(action==='apply'){
  const errors=componentQuestions(run,ledger,{requireFindings:false});if(errors.length)throw Error(errors.join('\n'));
  const target=path.join(run,'findings.json'),data=readJSON(target);
  const cache=new Map();for(const item of ledger.items){const fresh=inspectComponent(run,item.spec,cache);
    for(const status of ['issue','hypothesis']){
      const selected=item.checks.filter(c=>c.status===status);if(!selected.length)continue;
      const key=item.id+'/'+status,keys=selected.map(c=>item.id+'/'+c.key);if(data.findings.some(f=>f.componentAuditKey===key)||selected.every(c=>c.findingId&&data.findings.some(f=>f.id===c.findingId)))continue;
      const observed=selected.map(c=>fresh.checks.find(x=>x.key===c.key)),hypothesis=status==='hypothesis'||observed.some(c=>c.candidate===null);
      const id='CMP-'+crypto.createHash('sha1').update(key).digest('hex').slice(0,10);
      data.findings.push({id,componentAuditKey:key,componentAuditKeys:keys,kind:hypothesis?'improvement':'bug',auto:true,severity:'minor',category:observed.every(c=>c.property.startsWith('font'))?'typography':observed.every(c=>c.property.startsWith('edge'))?'spacing':'size',
        title:`${item.spec.label||item.id}: ${observed.map(c=>`${c.property} ${c.actual??'визуальная проверка'}${c.reference!==null?' вместо '+c.reference:''}`).join('; ')}`,
        why:selected.map(c=>c.note).join(' '),fix:'Подтвердить причину по исходным границам и действующим правилам, затем сформулировать исправление.',css:[],widths:[fresh.width],state:item.spec.state||'default',
        basis:fresh.boxes.a?'component-comparison':'visual-heuristic',referenceStatus:fresh.boxes.a?'available':'missing',requiresVisualCheck:true,
        cause:{status:'unverified'},observation:observed,props:observed.map(c=>({name:c.property,a:String(c.reference??'Нет эталона'),b:String(c.actual??'См. наблюдение')})),
        evidence:(observed.some(c=>c.measurement)?observed.filter(c=>c.measurement):[{}]).map(c=>({shot:item.spec.pageShot||item.spec.shot,w:fresh.width,...(fresh.boxes.a?{a:fresh.boxes.a}:{}),b:fresh.boxes.b,figmaNode:fresh.node,dev:{b:{sel:fresh.selector}},...(c.measurement?{measurement:c.measurement}:{})}))});
    }
  }
  fs.writeFileSync(target,JSON.stringify(data,null,2));
}
const questions=componentQuestions(run,ledger);
console.log(JSON.stringify({components:ledger.items.length,questions,candidates:ledger.items.flatMap(i=>i.checks.filter(c=>c.candidate).map(c=>({component:i.id,property:c.property,reference:c.reference,actual:c.actual,status:c.status})))},null,2));
if(action==='verify'&&questions.length)process.exitCode=1;
