// Запуск проверок на локальной странице (≈10 с, без сети): node tests/run-checks-test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runChecks, CHECKS, expressionOf } from '../scripts/run-checks.mjs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '  ← ' + info}`); if (!ok) failed++; };

check('выражение: скрипт вызывается с параметрами', /\}\)\s*\)\(\{"root":"main"\}\)$/.test(expressionOf(path.join(here, '..', 'scripts', CHECKS.rhythm), { root: 'main' }).trim()));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'polish-run-'));
const page = path.join(tmp, 'index.html');
fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px/24px Arial}main{padding:24px}.chip{display:inline-block;background:#eee;padding:2px 8px;margin:0}h2{margin:0 0 40px;font-size:24px;line-height:32px}p{margin:0 0 4px}</style>
<main><span class="chip">Новость</span><h2>Заголовок впритык к чипсу</h2><p>Текст далеко от заголовка.</p><p>Второй абзац.</p><button>Кнопка</button><label><input type="checkbox"> Согласие</label></main>`);
const out = path.join(tmp, 'out');
const { results } = await runChecks(page, { root: 'main', widths: [1024, 375], out });
check('все проверки выполнены на обеих ширинах без ошибок', results.length === Object.keys(CHECKS).length * 2 && results.every(r => !r.error), JSON.stringify(results.filter(r => r.error)));
check('JSON сохранены в указанную папку, есть summary', results.every(r => fs.existsSync(r.file)) && fs.existsSync(path.join(out, 'summary.json')));
const rh = JSON.parse(fs.readFileSync(path.join(out, 'rhythm-1024.json'), 'utf8'));
check('ритм: проблемы группировки найдены', Array.isArray(rh.problems) && rh.problems.length > 0, JSON.stringify(rh).slice(0, 300));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\nне прошло: ${failed}` : '\nвсе проверки прошли');
process.exit(failed ? 1 : 0);
