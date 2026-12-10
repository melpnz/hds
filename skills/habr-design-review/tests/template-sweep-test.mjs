// Обход шаблонов на локальной странице с известными дефектами (≈15 с, без сети):
// node tests/template-sweep-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fitRadius, surfaceFlags, parseExpect, slugOf, isSystemFamily } from '../scripts/template-sweep.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), skill = path.join(here, '..');
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '  ← ' + info}`); if (!ok) failed++; };

// чистые функции
const circle = r => Array.from({ length: 12 }, (_, i) => { const dy = r - (i + 0.5); return dy <= 0 ? 0 : Math.round(r - Math.sqrt(r * r - dy * dy)); });
check('fitRadius: 24 по отступам круга', Math.abs(fitRadius(circle(24)) - 24) <= 2, fitRadius(circle(24)));
check('fitRadius: 8 по отступам круга', Math.abs(fitRadius(circle(8)) - 8) <= 1, fitRadius(circle(8)));
check('fitRadius: прямой угол = 0', fitRadius([0, 0, 0, 0, 0]) === 0);
check('parseExpect', JSON.stringify(parseExpect('radius=24,inset=24')) === '{"radius":24,"inset":24}');
check('slugOf', slugOf('/ru/users/kaput/') === 'ru_users_kaput');
check('системные гарнитуры не считаются заменой', isSystemFamily('-apple-system') && isSystemFamily('"Segoe UI"') && !isSystemFamily('Fira Sans'));
const fl = surfaceFlags({ radius: { visible: 0, effective: 0 }, insets: { visible: { top: 16, right: 20, bottom: 47, left: 20 } } }, { radius: 24, inset: 24 });
check('surfaceFlags: скругление, поля, асимметрия по вертикали', ['radius', 'inset', 'asym-y'].every(t => fl.some(f => f.type === t)), JSON.stringify(fl));

// страница с дефектами
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dr-sweep-'));
const site = path.join(tmp, 'site'); fs.mkdirSync(site);
fs.writeFileSync(path.join(site, 'index.html'), `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#f0f0f0;font:16px/20px Arial}
.wrap{width:600px;margin:24px}
.card{background:#fff;border-radius:24px;padding:24px;margin-bottom:16px}
.flat{background:#fff;border-radius:0;padding:24px;margin-bottom:16px}
.clip{border-radius:24px;overflow:hidden;margin-bottom:16px}.clip>.inner{background:#fff;padding:24px}
.narrow{background:#fff;border-radius:24px;padding:12px 12px 40px;margin-bottom:16px}
h1{font:700 24px/30px "NoSuchWebFont",Arial;margin:0}
.chips{display:flex;gap:4px}.chip{border:1px solid #ccc;border-radius:6px;padding:2px 6px}
.tag{display:inline-flex;gap:4px;border:1px solid #ccc;padding:2px 6px}.tag .x{opacity:0;cursor:pointer;width:10px;height:10px}.tag:hover .x{opacity:1}
</style><div class="wrap">
<div class="card"><h1>Заголовок публикации</h1><p>Обычная карточка с полями 24.</p></div>
<div class="flat"><p>Плашка без скругления.</p></div>
<div class="clip"><div class="inner"><p>Скруглена обёрткой с overflow hidden.</p></div></div>
<div class="narrow"><p>Узкие поля и лишний низ.</p></div>
<div class="card"><div class="chips"><span class="chip">Пост</span><span class="chip">Бэкенд</span><span class="chip">Пост</span></div>
<span class="tag">javascript<button class="x" aria-label="удалить"></button></span><button class="mini" aria-label="ещё" style="width:16px;height:16px;padding:0"></button></div>
</div>`);
const run = path.join(tmp, 'run'); fs.mkdirSync(run);
const base = pathToFileURL(site + path.sep).href;
const outText = execFileSync(process.execPath, [path.join(skill, 'scripts', 'template-sweep.mjs'), run, '--base', base, '--paths', 'index.html', '--widths', '700,375', '--expect', 'radius=24,inset=24', '--expect-source', 'тестовый макет', '--pause', '0'], { encoding: 'utf8' });
const sw = JSON.parse(fs.readFileSync(path.join(run, 'sweep', 'sweep.json'), 'utf8'));
const r = sw.results.find(x => x.w === 700);
check('обход: страница снята без ошибок', r && !r.error && fs.existsSync(path.join(run, 'sweep', r.img)), r?.error || outText);
const s = q => r.surfaces.find(x => x.text.includes(q));
check('плашка со скруглением 24 меряется по пикселям', Math.abs((s('Обычная')?.radius.visible ?? -9) - 24) <= 3, JSON.stringify(s('Обычная')?.radius));
check('плашка без скругления: видимый радиус 0 и флаг', s('без скругления')?.radius.visible === 0 && s('без скругления').flags.some(f => f.type === 'radius'), JSON.stringify(s('без скругления')));
check('скругление обёрткой не считается отсутствием', Math.abs((s('обёрткой')?.radius.visible ?? -9) - 24) <= 3 && !s('обёрткой').flags.some(f => f.type === 'radius'), JSON.stringify(s('обёрткой')));
const nv = s('Узкие')?.insets.visible;
check('видимые поля: узкие бока и лишний низ', nv && nv.left <= 14 && nv.bottom > nv.top + 6 && s('Узкие').flags.some(f => f.type === 'inset') && s('Узкие').flags.some(f => f.type === 'asym-y'), JSON.stringify(nv));
const font = r.fonts.find(f => f.family === 'NoSuchWebFont');
check('шрифт: замена объявленной гарнитуры обнаружена', font?.fallback === true && !!font.rendered, JSON.stringify(font));
check('шрифт: системные Arial не помечены', !r.fonts.some(f => f.family === 'Arial' && f.fallback));
check('элемент только по наведению найден', r.hoverOnly.some(h => /x/.test(h.sel) && h.interactive && h.small), JSON.stringify(r.hoverOnly));
check('повтор подписи «Пост» в ряду найден', r.dups.some(d => d.repeated.includes('пост')), JSON.stringify(r.dups));
const r375 = sw.results.find(x => x.w === 375);
check('мелкая цель нажатия на 375', r375.targets.some(t => /mini/.test(t.sel)), JSON.stringify(r375.targets));
const draft = JSON.parse(fs.readFileSync(path.join(run, 'sweep', 'findings.json'), 'utf8'));
check('черновик: находки скругления, полей и шрифта', ['radius', 'spacing', 'typography'].every(c => draft.findings.some(f => f.category === c)), draft.findings.map(f => f.title).join(' | '));
check('черновик: кадры только сайта, у находок есть widths', draft.meta.widths.every(w => w.bImg && !w.aImg) && draft.findings.every(f => Array.isArray(f.widths) && f.widths.length), JSON.stringify(draft.meta.widths));
// черновик собирается в отчёт как страница без макета
execFileSync(process.execPath, [path.join(skill, 'scripts', 'merge-pages.mjs'), run, 'sweep', '--title', 'Обход'], { encoding: 'utf8' });
const built = execFileSync(process.execPath, [path.join(skill, 'scripts', 'build-report.mjs'), run], { encoding: 'utf8' });
const st = JSON.parse(execFileSync(process.execPath, [path.join(skill, 'scripts', 'selftest.mjs'), path.join(run, 'report.html')], { encoding: 'utf8' }).trim().split('\n').pop());
check('отчёт из черновика собирается без ошибок JS', st.cards > 0 && !st.errors.length, JSON.stringify(st) + built);
const html = fs.readFileSync(path.join(run, 'report.html'), 'utf8');
check('в отчёте сторона макета не подставляется', html.includes('siteOnly('));
// правила продукта из профиля и неподтверждённые правила макета
const run2 = path.join(tmp, 'run2'); fs.mkdirSync(run2);
const prof = path.join(tmp, 'profile.json');
fs.writeFileSync(prof, JSON.stringify({ productRules: [{ id: 'R1', rule: 'Действия видны всегда', check: 'hover-only-actions', sources: [{ run: 'test', finding: 'X-1' }] }, { id: 'R2', rule: 'Цель нажатия не меньше 24×24 px', check: 'min-target', params: { min: 24 } }] }));
fs.writeFileSync(path.join(run2, 'design-rules.json'), JSON.stringify({ status: 'proposed', plates: { radius: 24, insetX: 24, byLayout: { desktop: { radius: 24, insetX: 24 } } } }));
execFileSync(process.execPath, [path.join(skill, 'scripts', 'template-sweep.mjs'), run2, '--base', base, '--paths', 'index.html', '--widths', '700,375', '--profile', prof, '--rules', path.join(run2, 'design-rules.json'), '--pause', '0'], { encoding: 'utf8' });
const d2 = JSON.parse(fs.readFileSync(path.join(run2, 'sweep', 'findings.json'), 'utf8')).findings;
const hov = d2.find(f => f.category === 'state'), tgt = d2.find(f => /цели нажатия/.test(f.title)), rad = d2.find(f => f.category === 'radius');
check('правило продукта: «только по наведению» становится багом со ссылкой', hov?.kind === 'bug' && hov.basis === 'product-rule' && hov.productRule === 'R1' && /R1/.test(hov.why), JSON.stringify(hov));
check('правило продукта: мелкие цели нажатия — находка', tgt?.kind === 'bug' && tgt.productRule === 'R2', d2.map(f => f.title).join(' | '));
check('неподтверждённые правила макета: плашки — «обсудить», основание mockup-rule', rad?.kind === 'improvement' && rad.severity === 'discuss' && rad.basis === 'mockup-rule', JSON.stringify(rad));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} проверок не прошло` : '\nвсе проверки прошли');
process.exit(failed ? 1 : 0);
