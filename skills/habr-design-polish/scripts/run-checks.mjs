// Запуск проверок навыка на странице без ручной обёртки: открывает страницу в Playwright на нужных ширинах,
// выполняет скрипты check-*.js / collect-styles.js в контексте страницы и сохраняет JSON.
// Результаты — во временной папке вне проекта (до подтверждения плана проект не меняется).
//
// node run-checks.mjs <url | файл.html> [--checks rhythm,principles,controls,states,styles] [--root main]
//        [--widths 1440,768,375] [--out <папка>] [--storage auth.json | --cdp http://127.0.0.1:9222]
//        [--opts '{"minGap":8}'] [--wait 800]
//
// Печатает по каждой ширине число проблем (`problems`) и путь к JSON. Код выхода 0 и при найденных проблемах:
// это отчёт, а не тест. Playwright: из навыка, иначе из соседнего habr-design-review, иначе подсказка установить.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMain } from './cli-main.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const CHECKS = { rhythm: 'check-rhythm.js', principles: 'check-principles.js', controls: 'check-controls.js', states: 'check-states.js', styles: 'collect-styles.js' };

export async function loadPlaywright() {
  try { return await import('playwright'); } catch {}
  for (const base of [path.join(here, '..'), path.join(here, '..', '..', 'habr-design-review')]) {
    try { const req = createRequire(path.join(base, 'package.json')); return await import(pathToFileURL(req.resolve('playwright')).href); } catch {}
  }
  throw Error('Нет Playwright: выполнить `npm install playwright` в папке навыка (или запустить скрипты через инструмент выполнения JS в браузере: page.evaluate(`(${src})({root})`)).');
}

// выражение для page.evaluate: файл скрипта — это `(function …)`, ему передаются параметры
export const expressionOf = (file, opts) => `(${fs.readFileSync(file, 'utf8')})(${JSON.stringify(opts || {})})`;

export async function runChecks(target, { checks = Object.keys(CHECKS), root = null, widths = [1440, 768, 375], out = null, storage = null, cdp = null, opts = {}, wait = 800 } = {}) {
  const url = /^[a-z]+:\/\//i.test(target) ? target : pathToFileURL(path.resolve(target)).href;
  const dir = out || fs.mkdtempSync(path.join(os.tmpdir(), 'habr-design-polish-'));
  fs.mkdirSync(dir, { recursive: true });
  const pw = await loadPlaywright(), chromium = pw.chromium || pw.default?.chromium;
  const browser = cdp ? await chromium.connectOverCDP(cdp) : await chromium.launch();
  const context = cdp ? browser.contexts()[0] : await browser.newContext({ deviceScaleFactor: 1, ...(storage ? { storageState: storage } : {}) });
  const page = await context.newPage();
  const results = [];
  try {
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto(url, { waitUntil: 'load' }); await page.waitForTimeout(wait);
      for (const c of checks) {
        const file = path.join(here, CHECKS[c] || ''); if (!CHECKS[c]) throw Error(`Неизвестная проверка ${c}; есть: ${Object.keys(CHECKS).join(', ')}`);
        let data; try { data = await page.evaluate(expressionOf(file, { ...opts, ...(root ? { root } : {}) })); } catch (e) { data = { error: e.message }; }
        const f = path.join(dir, `${c}-${w}.json`); fs.writeFileSync(f, JSON.stringify(data, null, 1));
        results.push({ check: c, width: w, file: f, error: data?.error || null, problems: Array.isArray(data?.problems) ? data.problems.length : null });
      }
    }
  } finally { if (cdp) await page.close(); else await browser.close(); }
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ url, root, widths, results }, null, 1));
  return { dir, results };
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), opt = n => { const i = a.indexOf('--' + n); return i < 0 ? undefined : a[i + 1]; };
  const target = a[0] && !a[0].startsWith('--') ? a[0] : null;
  if (!target) { console.error('node run-checks.mjs <url|файл.html> [--checks rhythm,principles,controls,states,styles] [--root main] [--widths 1440,768,375] [--out папка] [--storage auth.json|--cdp url] [--opts JSON]'); process.exit(2); }
  try {
    const { dir, results } = await runChecks(target, {
      checks: opt('checks') ? opt('checks').split(',') : undefined, root: opt('root') || null,
      widths: opt('widths') ? opt('widths').split(',').map(Number) : undefined, out: opt('out') ? path.resolve(opt('out')) : null,
      storage: opt('storage') || null, cdp: opt('cdp') || null, opts: opt('opts') ? JSON.parse(opt('opts')) : {}, wait: opt('wait') ? +opt('wait') : 800,
    });
    for (const r of results) console.log(`${r.width} ${r.check}: ${r.error ? 'ошибка ' + r.error : r.problems == null ? 'снято' : `проблем ${r.problems}`} → ${r.file}`);
    console.log(`результаты: ${dir}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
