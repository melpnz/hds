// Правила макета и компонентов на синтетическом прогоне (без сети, ≈10 с):
// node tests/design-rules-test.mjs
// Макет: 8 плашек со скруглением 24 и полями 24, текст 16/24 Fira Sans, чипы «chips / tag» (текст + стрелка, поля 12/4).
// Сайт: плашка без скругления с полями 16, текст 15 px, текст Arial вместо Fira Sans, чипы с полем справа 8.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.join(here, '..');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '  ← ' + info}`); if (!ok) failed++; };
const node = (...a) => execFileSync(process.execPath, a, { encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-rules-'));
const run = path.join(tmp, 'run'); fs.mkdirSync(path.join(run, 'figma'), { recursive: true }); fs.mkdirSync(path.join(run, 'page'));

// ---------- макет ----------
const fe = [{ id: 'root', kind: 'box', name: 'фон', box: { x: 0, y: 0, width: 1024, height: 2400 }, style: { 'background-color': '#f0f0f0' }, ancestorIds: [] }];
const ftext = (id, parent, anc, x, y, w, text, extra = {}) => ({ id, kind: 'text', name: text, text, parentId: parent, ancestorIds: anc, box: { x, y, width: w, height: 24 }, style: { 'font-size': '16px', 'line-height': '24px', 'font-weight': '400', 'font-family': 'Fira Sans', ...extra }, tokens: { 'text-style': { style: 'text/body' } } });
for (let i = 0; i < 8; i++) {
  const y = 24 + i * 236, id = `card${i}`;
  fe.push({ id, kind: 'box', name: 'карточка', parentId: 'root', ancestorIds: ['root'], box: { x: 24, y, width: 600, height: 224 }, style: { 'background-color': '#ffffff', 'border-radius': '24px', 'padding-top': '24px', 'padding-right': '24px', 'padding-bottom': '24px', 'padding-left': '24px' } });
  fe.push(ftext(`t${i}`, id, ['root', id], 48, y + 24, 552, `Текст карточки ${i}`), ftext(`u${i}`, id, ['root', id], 48, y + 176, 552, `Подпись ${i}`));
}
// чипы: текст + стрелка; поле слева 12, справа 4, стрелка 24
['javascript', 'python', 'golang'].forEach((t, i) => {
  const id = `chip${i}`, x = 660, y = 40 + i * 40;
  fe.push({ id, kind: 'box', name: 'chips / tag', inst: { compId: 'C1', name: 'chips / tag' }, parentId: 'root', ancestorIds: ['root'], box: { x, y, width: 110, height: 30 }, style: { 'background-color': '#e8eef2', 'border-radius': '15px', 'padding-left': '12px', 'padding-right': '4px' } });
  fe.push({ ...ftext(`ct${i}`, id, ['root', id], x + 12, y + 7, 70, t, { 'font-size': '13px', 'line-height': '16px' }), box: { x: x + 12, y: y + 7, width: 70, height: 16 } });
  fe.push({ id: `ci${i}`, kind: 'box', name: 'icon / arrow', parentId: id, ancestorIds: ['root', id], box: { x: x + 82, y: y + 3, width: 24, height: 24 }, style: {} });
});
fs.writeFileSync(path.join(run, 'figma', 'figma-1024.json'), JSON.stringify({ frame: { id: '1:1', name: 'лента', w: 1024, h: 2400 }, elements: fe }));

// ---------- сайт ----------
const W = 1024, H = 700, png = new PNG({ width: W, height: H });
const px = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; png.data[i] = c[0]; png.data[i + 1] = c[1]; png.data[i + 2] = c[2]; png.data[i + 3] = 255; };
const rect = (x, y, w, h, c, r = 0) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
  const cx = xx < x + r ? x + r : xx >= x + w - r ? x + w - r - 1 : null, cy = yy < y + r ? y + r : yy >= y + h - r ? y + h - r - 1 : null;
  if (r && cx != null && cy != null && Math.hypot(xx - cx, yy - cy) > r) continue; px(xx, yy, c); } };
rect(0, 0, W, H, [240, 240, 240]);
// содержимое — строки разной длины (сплошная заливка во всю ширину считалась бы разделителем)
rect(24, 24, 600, 200, [255, 255, 255], 24); rect(48, 48, 400, 60, [40, 40, 40]); rect(200, 140, 400, 60, [40, 40, 40]);   // по правилам
rect(24, 260, 600, 200, [255, 255, 255], 0); rect(40, 276, 400, 60, [40, 40, 40]); rect(208, 384, 400, 60, [40, 40, 40]);  // без скругления, поля 16
fs.writeFileSync(path.join(run, 'page', 'page-1024.png'), PNG.sync.write(png));
const st = (o = {}) => ({ 'font-size': '16px', 'line-height': '24px', 'font-weight': '400', 'font-family': '"Fira Sans", sans-serif', 'background-color': 'rgba(0, 0, 0, 0)', 'border-radius': '0px', 'padding-left': '0px', 'padding-right': '0px', 'padding-top': '0px', 'padding-bottom': '0px', ...o });
const el = (tag, cls, b, style, text = '') => ({ tag, cls, sel: `${tag}.${cls.split(' ')[0]}`, box: { x: b[0], y: b[1], width: b[2], height: b[3] }, tbox: text ? { x: b[0], y: b[1], width: b[2], height: b[3] } : undefined, style: st(style), text, fullText: text });
const se = [
  el('main', 'page', [0, 0, 1024, 700], { 'background-color': 'rgb(240, 240, 240)' }),
  el('div', 'card ok', [24, 24, 600, 200], { 'background-color': 'rgb(255, 255, 255)', 'border-radius': '24px', 'padding-left': '24px' }),
  el('p', 'text', [48, 48, 552, 24], {}, 'Текст по правилам'),
  el('div', 'card flat', [24, 260, 600, 200], { 'background-color': 'rgb(255, 255, 255)', 'padding-left': '16px' }),
  el('p', 'small', [40, 276, 552, 24], { 'font-size': '15px' }, 'Текст пятнадцать'),
  el('p', 'arial', [40, 320, 552, 24], { 'font-family': 'Arial, sans-serif' }, 'Текст другой гарнитурой'),
];
['javascript', 'python', 'golang'].forEach((t, i) => {
  const x = 660, y = 40 + i * 40;
  se.push(el('button', 'chip tag', [x, y, 114, 30], { 'background-color': 'rgb(232, 238, 242)', 'border-radius': '15px', 'padding-left': '12px', 'padding-right': '8px' }));
  se.push(el('span', 'chip-text', [x + 12, y + 7, 70, 16], { 'font-size': '13px', 'line-height': '16px' }, t));
  se.push({ ...el('svg', 'arrow', [x + 82, y + 3, 24, 24], {}), text: '' });
});
fs.writeFileSync(path.join(run, 'page', 'page-1024.json'), JSON.stringify({ width: 1024, state: 'default', elements: se }));

// ---------- извлечение, проверка ----------
const dr = path.join(skill, 'scripts', 'design-rules.mjs');
node(dr, run, 'extract');
const rules = JSON.parse(fs.readFileSync(path.join(run, 'design-rules.json'), 'utf8'));
const desk = rules.plates.byLayout.desktop;
check('правила: плашки десктопа r=24, поле 24', desk.radius === 24 && desk.insetX === 24 && !desk.weak, JSON.stringify(desk));
check('правила: роль текста 16/24/400 Fira Sans', rules.roles.some(r => r.key === '16/24/400' && r.family === 'Fira Sans'), JSON.stringify(rules.roles.map(r => r.key)));
check('правила: статус «на подтверждение», сводка для дизайнера', rules.status === 'proposed' && fs.readFileSync(path.join(run, 'design-rules.md'), 'utf8').includes('Как понят макет'));
node(dr, run, 'check');
const rl = JSON.parse(fs.readFileSync(path.join(run, 'rules-findings.json'), 'utf8')).findings;
const has = re => rl.find(f => re.test(f.title));
check('проверка: плашка без скругления (по пикселям)', !!has(/скругление 0 px вместо 24/), rl.map(f => f.title).join(' | '));
check('проверка: поля плашки 16 вместо 24', !!has(/поля слева 16.*вместо 24/), rl.map(f => f.title).join(' | '));
check('проверка: плашка по правилам не помечена', !rl.some(f => f.selector === 'div.card' && /Текст по правилам/.test(f.title)));
check('проверка: текст вне ролей макета', !!has(/«Текст пятнадцать».*такой роли/), rl.map(f => f.title).join(' | '));
check('проверка: гарнитура не из макета', !!has(/гарнитура Arial вместо Fira Sans/), rl.map(f => f.title).join(' | '));
const chip = has(/chips \/ tag.*поле справа 8 px вместо 4/);
check('компоненты: чип найден по тексту, поле справа 8 вместо 4', !!chip, rl.map(f => f.title).join(' | '));
check('компоненты: CSS от текущего padding (8 → 4)', chip?.css?.[0]?.prop === 'padding-right' && chip.css[0].b === '8px' && chip.css[0].a === '4px', JSON.stringify(chip?.css));
check('правила не подтверждены → «обсудить», основание mockup-rule', rl.every(f => f.basis === 'mockup-rule' && f.severity === 'discuss' && f.ruleStatus === 'proposed'));
node(dr, run, 'confirm', '--by', 'тест');
node(dr, run, 'check');
const rl2 = JSON.parse(fs.readFileSync(path.join(run, 'rules-findings.json'), 'utf8')).findings;
check('после подтверждения находки — баги', rl2.length && rl2.every(f => f.kind === 'bug' && f.ruleStatus === 'confirmed'), JSON.stringify(rl2.map(f => [f.kind, f.ruleStatus])));

// ---------- карта структуры ----------
const maps = node(path.join(skill, 'scripts', 'structure-map.mjs'), run, '--side', 'site');
const mapFile = path.join(run, 'structure', 'site-1024.png');
check('карта структуры: снимок с разметкой', fs.existsSync(mapFile) && PNG.sync.read(fs.readFileSync(mapFile)).width === 1024, maps);

// ---------- кандидаты в правила продукта ----------
fs.writeFileSync(path.join(run, 'findings.json'), JSON.stringify({ meta: {}, findings: [
  { id: 'D-1', foundBy: 'designer', category: 'state', title: 'Крестик у тегов: виден только при наведении и слишком мелкий' },
  { id: 'D-2', foundBy: 'designer', category: 'radius', title: 'Профиль: у блоков нет скруглений' },
  { id: 'D-3', foundBy: 'designer', category: 'state', title: 'Подсказка видна только при наведении' },
] }));
fs.writeFileSync(path.join(run, 'decisions.json'), JSON.stringify({ decisions: { 'D-1': { v: 'bug' }, 'D-2': { v: 'bug' }, 'D-3': { v: 'notbug', note: 'так задумано' } } }));
node(dr, run, 'learn');
const cand = JSON.parse(fs.readFileSync(path.join(run, 'rule-candidates.json'), 'utf8'));
const checks = cand.proposals.map(p => p.check);
check('learn: обобщения из «Баг» (наведение, цель нажатия, плашки)', ['hover-only-actions', 'min-target', 'plates'].every(c => checks.includes(c)), JSON.stringify(checks));
check('learn: «Не баг» не попадает ни в правила, ни в исключения', !JSON.stringify(cand).includes('D-3') && !JSON.stringify(cand).includes('exception'), JSON.stringify(cand));
const prof = path.join(tmp, 'profile.json'); fs.writeFileSync(prof, JSON.stringify({ notes: 'тест' }));
let refused = false; try { execFileSync(process.execPath, [dr, run, 'adopt', '--profile', prof], { stdio: 'pipe' }); } catch { refused = true; }
check('adopt без --ids ничего не вносит', refused && !JSON.parse(fs.readFileSync(prof, 'utf8')).productRules);
const hoverId = cand.proposals.find(p => p.check === 'hover-only-actions').id;
node(dr, run, 'adopt', '--profile', prof, '--ids', hoverId, '--by', 'тест');
const pr = JSON.parse(fs.readFileSync(prof, 'utf8')).productRules;
check('adopt: в профиль — только подтверждённое, с источником', pr?.length === 1 && pr[0].check === 'hover-only-actions' && pr[0].sources[0].finding === 'D-1' && pr[0].confirmedBy === 'тест', JSON.stringify(pr));

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\nне прошло: ${failed}` : '\nвсе проверки прошли');
process.exit(failed ? 1 : 0);
