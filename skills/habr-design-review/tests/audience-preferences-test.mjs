import os from 'node:os';
import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';import {chromium} from 'playwright';import {PNG} from 'pngjs';
import {getPreferences,setPreferences,applyPreferences,preferencesFile} from '../scripts/review-preferences.mjs';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=fs.mkdtempSync(path.join(process.env.DR_TEST_ROOT || (fs.existsSync('D:/agent-sync/backups') ? 'D:/agent-sync/backups' : os.tmpdir()), 'dr-preferences-')),state=path.join(root,'state'),run=path.join(root,'run');
const write=(f,d)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(d))};const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
assert.equal(getPreferences(state).status,'needs-role');assert.equal(applyPreferences(run,{stateDir:state}).status,'needs-role');assert(!fs.existsSync(path.join(run,'review-config.json')));
setPreferences('developer',state);assert.equal(getPreferences(state).audience,'developer');assert.equal(applyPreferences(run,{stateDir:state}).audience,'developer');
setPreferences('designer',state);assert.equal(applyPreferences(run,{stateDir:state}).audience,'developer');assert.equal(applyPreferences(path.join(root,'new-run'),{stateDir:state}).audience,'designer');
assert.equal(applyPreferences(run,{stateDir:state,audience:'other'}).audience,'other');assert.equal(getPreferences(state).audience,'designer');
assert.throws(()=>setPreferences('admin',state),/Audience/);assert.throws(()=>setPreferences('designer',skill),/outside/);assert.throws(()=>applyPreferences(skill,{stateDir:state,audience:'other'}),/outside/);
fs.writeFileSync(preferencesFile(state),'broken');assert.equal(getPreferences(state).status,'unavailable');setPreferences(null,state);assert.equal(getPreferences(state).status,'needs-role');
// A junction back into the skill must not bypass external settings storage.
const link=path.join(root,'skill-link');fs.symlinkSync(skill,link,process.platform==='win32'?'junction':'dir');assert.throws(()=>setPreferences('designer',link),/outside/);
setPreferences('designer',state);const profile=read(preferencesFile(state));assert.deepEqual(Object.keys(profile).sort(),['audience','schema','updatedAt']);
assert.equal(JSON.parse(execFileSync(process.execPath,[path.join(skill,'scripts/review-preferences.mjs'),'get','--state-dir',state],{encoding:'utf8',windowsHide:true})).audience,'designer');
const png=new PNG({width:320,height:200});png.data.fill(255);for(const n of ['a.png','b.png'])fs.writeFileSync(path.join(run,n),PNG.sync.write(png));
const data={meta:{title:'Audience test',widths:[{id:'320',w:320,aImg:'a.png',bImg:'b.png'}]},findings:[],matches:[]};write(path.join(run,'findings.json'),data);
const browser=await chromium.launch();
try{
  for(const role of ['designer','developer','other']){
    applyPreferences(run,{stateDir:state,audience:role});execFileSync(process.execPath,[path.join(skill,'scripts/build-report.mjs'),run],{encoding:'utf8',windowsHide:true});
    const page=await browser.newPage();await page.goto('file:///'+path.join(run,'report.html').replaceAll('\\','/'));await page.click('[data-tab=report]');
    assert.equal(await page.locator('[data-review-handoff]').count(),role==='designer'?0:1);
    if(role!=='designer')assert((await page.locator('[data-review-handoff]').innerText()).includes('Степану Воеводину'));
    assert.equal(await page.locator('.report-warning[role=note]').count(),role==='developer'?1:0);await page.close();
  }
}finally{await browser.close()}
assert.equal(getPreferences(state).audience,'designer');console.log('Persistent role, per-run override, malformed settings, path/junction guard and handoff reminder passed. '+root);
