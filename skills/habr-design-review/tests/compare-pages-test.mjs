// Стенд ↔ прод (1.25.0): допуск размеров ±1 px, иконки сравниваются пикселями по своей рамке,
// элементы без текста сопоставляются по DOM-пути, --purpose changes убирает совет «вернуть как на проде».
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {execFileSync,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
const skill=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),S=f=>path.join(skill,'scripts',f);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dr-cmp-'));
const page=(stroke,h)=>`<!doctype html><html><head><meta charset="utf-8"></head><body style="font:16px sans-serif;margin:20px">
<header style="display:flex;gap:12px;align-items:center"><span>Хабр</span><button aria-label="Все сервисы" style="border:0;background:none;padding:0;width:24px;height:24px"><svg width="24" height="24" viewBox="0 0 24 24"><path d="M5 9l7 7 7-7" fill="none" stroke="#333" stroke-width="${stroke}"/></svg></button></header>
<p>Текст абзаца одинаковый</p><input placeholder="Введите навык" style="height:${h}px;width:300px;box-sizing:border-box">
<div style="display:flex;gap:10px;margin-top:20px"><svg width="24" height="24"><circle cx="12" cy="12" r="10" fill="#4a7"/></svg><svg width="24" height="24"><rect width="24" height="24" fill="#47a"/></svg></div></body></html>`;
const pages={'/prod.html':page(2.5,40),'/stand.html':page(1,42)};
const server=http.createServer((q,r)=>{const b=pages[q.url];r.writeHead(b?200:404,{'Content-Type':'text/html; charset=utf-8'});r.end(b||'')});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
try{
  // съёмка — асинхронно: тестовый сервер работает в этом же процессе
  for(const v of ['prod','stand'])await promisify(execFile)(process.execPath,[S('capture.mjs'),'--url',`${base}/${v}.html`,'--out',path.join(dir,v),'--widths','480']);
  const cmp=(a,b,out,...extra)=>{execFileSync(process.execPath,[S('compare-pages.mjs'),'--a',path.join(dir,a),'--b',path.join(dir,b),'--out',path.join(dir,out),...extra],{stdio:'ignore'});return JSON.parse(fs.readFileSync(path.join(dir,out,'findings.json'),'utf8'))};
  const r=cmp('prod','stand','run');
  const size=r.findings.find(f=>f.category==='size');
  assert.ok(size&&/40 px → 42 px/.test(size.title),'разница 2 px по высоте поля — находка');console.log('✓ допуск размеров ±1 px: поле 40 → 42 px найдено');
  const icons=r.findings.filter(f=>f.category==='icon');
  assert.equal(icons.length,1,'одна находка по иконке (кнопка и svg в ней не дублируются)');
  assert.match(icons[0].title,/Все сервисы/);assert.deepEqual(icons[0].evidence[0].b.slice(2),[24,24],"кадр — по рамке иконки");
  assert.ok(!r.findings.some(f=>/Визуальное отличие/.test(f.title)),'пиксельное пятно иконки не дублируется общей находкой');
  console.log('✓ иконка с другим штрихом найдена пикселями, одинаковые иконки — нет');
  assert.ok(r.findings.every(f=>f.fix));assert.equal(r.meta.purpose,'regressions');
  const c=cmp('prod','stand','run-changes','--purpose','changes');
  assert.equal(c.meta.purpose,'changes');assert.ok(c.findings.every(f=>!('fix' in f)));assert.match(c.meta.method,/список изменений/);
  console.log('✓ --purpose changes: без совета «вернуть как на проде», цель в «Как сравнивали»');
  assert.equal(cmp('prod','prod','run-same').findings.length,0);console.log('✓ одинаковые страницы — без находок');
}finally{server.close()}
