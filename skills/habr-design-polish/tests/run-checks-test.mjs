// Запуск проверок на локальной странице (≈10 с, без сети): node tests/run-checks-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runChecks, CHECKS, expressionOf, imagesVerdict } from '../scripts/run-checks.mjs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '  ← ' + info}`); if (!ok) failed++; };

check('выражение: скрипт вызывается с параметрами', /\}\)\s*\)\(\{"root":"main"\}\)$/.test(expressionOf(path.join(here, '..', 'scripts', CHECKS.rhythm), { root: 'main' }).trim()));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'polish-run-'));
const page = path.join(tmp, 'index.html');
// PNG 1×1, показан шириной 100px: не WebP и меньше ×2
fs.writeFileSync(path.join(tmp, 'pic.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'));
fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px/24px Arial}main{padding:24px}.chip{display:inline-block;background:#eee;padding:2px 8px;margin:0}h2{margin:0 0 40px;font-size:24px;line-height:32px}p{margin:0 0 4px}</style>
<main><span class="chip">Новость</span><h2>Заголовок впритык к чипсу</h2><p>Текст далеко от заголовка.</p><p>Второй абзац.</p><img src="pic.png" width="100" height="100" alt=""><button>Кнопка</button><label><input type="checkbox"> Согласие</label></main>`);
const out = path.join(tmp, 'out');
const { results } = await runChecks(page, { root: 'main', widths: [1024, 375], out });
check('все проверки выполнены на обеих ширинах без ошибок', results.filter(r => r.width).length === Object.keys(CHECKS).length * 2 && results.every(r => !r.error), JSON.stringify(results.filter(r => r.error)));
check('JSON сохранены в указанную папку, есть summary', results.every(r => fs.existsSync(r.file)) && fs.existsSync(path.join(out, 'summary.json')));
const rh = JSON.parse(fs.readFileSync(path.join(out, 'rhythm-1024.json'), 'utf8'));
check('ритм: проблемы группировки найдены', Array.isArray(rh.problems) && rh.problems.length > 0, JSON.stringify(rh).slice(0, 300));
const im = JSON.parse(fs.readFileSync(path.join(out, 'images.json'), 'utf8'));
const pic = im.images.find(x => /pic\.png/.test(x.src));
check('картинки: сводка по ширинам, PNG помечен как не WebP и меньше ×2', pic && pic.format === 'png' && pic.target === 200 && pic.issues.length === 2 && im.problems.length === 1, JSON.stringify(im).slice(0, 400));
const v = imagesVerdict([
  { sel: 'a', src: 'https://x/a.webp', shownWidth: 400, naturalWidth: 800, format: 'webp' },
  { sel: 'b', src: 'https://x/b', shownWidth: 400, naturalWidth: 1600, format: null },
  { sel: 'c', src: 'https://x/c.webp', shownWidth: 400, naturalWidth: 400, format: 'webp', srcset: true },
  { sel: 'd', src: 'https://x/d.svg', shownWidth: 400, naturalWidth: 10, format: 'svg' },
], new Map([['https://x/b', 'image/jpeg']]));
check('картинки: WebP ×2 — без замечаний, SVG пропущен', v.images[0].issues.length === 0 && v.images[3].issues.length === 0);
check('картинки: формат по content-type, крупнее ×2 — лишний вес', v.images[1].format === 'jpeg' && v.images[1].issues.length === 2 && /лишний вес/.test(v.images[1].issues[1]));
check('картинки: srcset — размер сверить вручную', /вручную/.test(v.images[2].issues[0]) && v.problems.length === 2);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\nне прошло: ${failed}` : '\nвсе проверки прошли');
process.exit(failed ? 1 : 0);
