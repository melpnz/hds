// Формат текста находки без повторов (решение дизайнера 2026-12-23): заголовок без чисел, short — условия,
// таблица «Должно быть (макет) | Сейчас (сайт)» по строке на свойство, «Что исправить» — только без CSS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PNG} from 'pngjs';
import {chromium} from 'playwright';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const run=fs.mkdtempSync(path.join(os.tmpdir(),'dr-text-'));
const widths=[{id:'1024',w:1024,aImg:'figma/figma-1024.png',bImg:'page/page-1024.png'}];
for(const file of ['figma/figma-1024.png','page/page-1024.png']){const png=new PNG({width:1024,height:200});png.data.fill(255);fs.mkdirSync(path.dirname(path.join(run,file)),{recursive:true});fs.writeFileSync(path.join(run,file),PNG.sync.write(png))}
const ev={shot:'1024',w:1024,a:[10,10,200,40],b:[10,10,200,40],figmaNode:{id:'1:2',name:'шапка'}};
const findings=[
  {id:'DR-01',kind:'bug',severity:'major',category:'spacing',widths:[1024],title:'Табы: лишний отступ под заголовком',short:'На всех ширинах. Из-за отступа лента ниже.',why:'padding 14/20/14/20 у шапки.',fix:'Убрать нижнее поле у шапки.',selector:'div.head',values:{b:'Заголовок → табы [[bad:16 px]]',a:'Заголовок → табы [[ok:0 px]]'},css:[{prop:'padding-bottom',b:'14px',a:'0'}],evidence:[ev]},
  {id:'DR-02',kind:'bug',severity:'minor',category:'typography',widths:[1024],title:'Строка фильтра: текст 500 вместо 400',short:'',why:'Кегль совпадает.',selector:'button.f',values:{b:'Начертание [[bad:500]]',a:'Начертание [[ok:400]]'},css:[{prop:'font-weight',b:'500',a:'400'}],evidence:[ev]},
  {id:'DR-03',kind:'bug',severity:'minor',category:'content',widths:[1024],title:'Строка фильтра: не показывает число потоков',short:'Раскрыть фильтр.',why:'Подпись не меняется.',fix:'Уточнить логику подписи.',selector:'button.f',values:{b:'Подпись: [[bad:«Самое свежее»]]',a:'Подпись: [[ok:«В 21 потоке»]]'},evidence:[ev]},
];
fs.writeFileSync(path.join(run,'findings.json'),JSON.stringify({meta:{title:'Тест текста',createdAt:'2026-12-23',testUrl:'https://stand.example.test/',figmaUrl:'https://www.figma.com/design/EXAMPLE/x',labels:{a:'Макет',b:'Сайт'},widths},findings,matches:[]}));
const out=execFileSync(process.execPath,[path.join(skill,'scripts/build-report.mjs'),run],{encoding:'utf8'});
assert.match(out,/число из таблицы повторено в заголовке[^\n]*DR-02/);
assert.doesNotMatch(out,/повторено в заголовке[^\n]*DR-01/);
assert.doesNotMatch(out,/повторено в short/);
const browser=await chromium.launch();
try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(run,'report.html')).href);
  const r=await page.evaluate(()=>Object.fromEntries(['DR-01','DR-02','DR-03'].map(id=>{const f=DATA.findings.find(x=>x.id===id);return [id,{wiki:jiraTextOf(f),html:jiraHTMLOf(f)}]})));
  const w1=r['DR-01'].wiki;
  assert.match(w1,/^h1\. Табы: лишний отступ под заголовком\nНа всех ширинах\. Из-за отступа лента ниже\.\n/);
  assert.match(w1,/\|\| \|\|\[Должно быть\|https:\/\/www\.figma\.com\/[^\]]+\]\|\|\[Сейчас\|https:\/\/stand\.example\.test\/[^\]]*\]\|\|/);
  assert.match(w1,/\|Заголовок → табы\|\{color:#1a7f37\}\*0 px\*\{color\}\|\{color:#d1242f\}\*16 px\*\{color\}\|/);
  assert.doesNotMatch(w1,/Что исправить|Убрать нижнее поле/,'fix не повторяет CSS');
  assert.equal((w1.match(/16 px/g)||[]).length,1,'значение — один раз');
  assert.match(r['DR-02'].wiki,/^h1\. [^\n]+\n\n\|\|/,'пустой short — текста нет');
  assert.match(r['DR-03'].wiki,/\|Подпись\|/);
  assert.match(r['DR-03'].wiki,/\*Что исправить:\* Уточнить логику подписи\./,'без CSS fix остаётся');
  assert.match(r['DR-01'].html,/<a href="https:\/\/www\.figma\.com\/[^"]+"[^>]*>Должно быть<\/a>/);
  await page.click('[data-tab="bugs"]').catch(()=>{});
  const card=page.locator('[data-card="DR-01"]');
  assert.equal(await card.locator('.vals tr').count(),2);
  assert.equal(await card.locator('details.why-more .why').count(),1,'why свёрнут');
  assert.equal(await card.locator('.fix').count(),0);
  assert.equal(await page.locator('[data-card="DR-03"] .fix').count(),1);
  assert.deepEqual(errors,[]);
}finally{await browser.close();fs.rmSync(run,{recursive:true,force:true})}
console.log('finding-text-test: ok');
