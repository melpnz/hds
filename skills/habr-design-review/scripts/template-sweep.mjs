// Обход типовых страниц сайта (шаблонов) после изменения общих стилей: плашки, шрифты, элементы «только по наведению»,
// мелкие цели нажатия и повторы подписей. Нужен, когда задача меняет общие контейнеры/токены/компоненты, а ревью
// получило только часть страниц: в mr-7711 дизайнер нашёл без скругления и с узкими полями профиль, статью компании,
// списки хабов/авторов/компаний, трекер и «Ежедневный Хабр» — их в задаче не было.
//
// node template-sweep.mjs <run> --base <https://стенд> [--paths "/ru/a/,/ru/b/" | --paths-file file] [--widths 1024,768,320]
//        [--auth auth.json | --cdp [url]] [--cookie "k=v; k2=v2"] [--expect radius=24,inset=24] [--expect-source "макет 34547:318110"]
//        [--max-height 6000] [--pause 1500] [--out <run>/sweep] [--no-profile] [--only surfaces,fonts,hover,targets,dups]
//        [--profile file.json]  профиль сайта явно (иначе — profiles/<домен>.json)
//        [--rules <run>/design-rules.json]   ожидания плашек из правил макета (неподтверждённые — находки «обсудить»)
//
// Правила продукта из профиля ("productRules": [{"id": "R1", "rule": "…", "check": "plates|hover-only-actions|min-target|
// no-duplicate-labels", "params": {...}, "sources": [...]}]) превращают эвристику в баг со ссылкой на правило.
// Вносятся только после подтверждения владельца: design-rules.mjs <run> learn → adopt.
//
// Без --paths берёт список из профиля сайта: "sweep": {"templates": ["/ru/articles/", {"name": "хаб", "from": "/ru/hubs/",
// "pattern": "^/ru/hubs/[^/]+/$"}], "hide": [".fc-consent-root"], "exclude": ["header", "footer"], "expect": {...}}.
// Запись {from, pattern} открывает страницу from и берёт первую ссылку, путь которой подходит под pattern
// (пользователь, компания, хаб на стенде — свои).
//
// Результат: <out>/sweep.json (все замеры), <out>/sweep.md (таблица для агента), <out>/<slug>-<w>.png (снимки),
// <out>/findings.json — черновик страницы без макета для merge-pages (находки auto:true, кадры только сайта).
// Ожидание (--expect или профиль) задаёт дизайнер/макет: тогда отклонения — kind:"bug"; без него — выбросы
// относительно самого частого значения, kind:"improvement", basis:"visual-heuristic", severity:"discuss".
// Скругление и поля меряются по пикселям снимка (обёртка с overflow:hidden скругляет блок без своего border-radius;
// видимое поле снизу включает нижний отступ последней строки). CSS-значения — только причина, не факт.
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './cli-main.mjs';
import { parseJSON } from './json-io.mjs';

const skillDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- чистые функции (покрыты тестом) ----------
export const colorDist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
export const parseRGB = s => { const m = String(s || '').match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
// Отступ края круга радиуса r от угла на строке i (центр пикселя i+0.5)
const circleInset = (r, i) => { const dy = r - (i + 0.5); return dy <= 0 ? 0 : r - Math.sqrt(Math.max(0, r * r - dy * dy)); };
// По отступам первых строк (сколько пикселей от угла до цвета плашки) подобрать радиус. null — не меряется.
export function fitRadius(insets) {
  const rows = insets.map((x, i) => [i, x]).filter(([, x]) => Number.isFinite(x));
  if (rows.length < 3) return null;
  if (rows[0][1] <= 0.5 && rows[1][1] <= 0.5) return 0;
  let best = null;
  for (let r = 0.5; r <= 80; r += 0.5) {
    const err = rows.reduce((s, [i, x]) => s + (circleInset(r, i) - x) ** 2, 0);
    if (!best || err < best.err) best = { r, err };
  }
  return best ? Math.round(best.r) : null;
}
// Отступы от угла плашки на первых n строках: пиксели до первого «цвета плашки».
export function cornerInsets(img, box, bg, parentBg, corner = 'tl', n = 12) {
  const [x0, y0, w, h] = box, contrast = colorDist(bg, parentBg);
  if (contrast < 18) return null; // плашка не отличается от фона — угол по пикселям не виден
  const px = (x, y) => { if (x < 0 || y < 0 || x >= img.width || y >= img.height) return null; const i = (img.width * y + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
  const right = corner.endsWith('r'), bottom = corner.startsWith('b'), out = [];
  for (let i = 0; i < Math.min(n, Math.floor(h / 2)); i++) {
    const y = bottom ? y0 + h - 1 - i : y0 + i; let k = 0, found = false;
    for (; k < Math.min(64, Math.floor(w / 2)); k++) {
      const c = px(right ? x0 + w - 1 - k : x0 + k, y); if (!c) break;
      if (colorDist(c, bg) <= colorDist(c, parentBg)) { found = true; break; }
    }
    out.push(found ? k : NaN);
  }
  return out;
}
// Видимые поля: от края плашки до ближайшего пикселя, отличного от её фона.
export function visibleInsets(img, box, bg, edge = 2, tol = 30, corner = 0) {
  const [x0, y0, w, h] = box.map(Math.round), R = Math.ceil(corner);
  // в углах скруглённой плашки виден фон страницы — это не содержимое
  const inCorner = (x, y) => R > 0 && (x - x0 < R || x0 + w - 1 - x < R) && (y - y0 < R || y0 + h - 1 - y < R);
  const X0 = Math.max(0, x0 + edge), X1 = Math.min(img.width, x0 + w - edge), Y0 = Math.max(0, y0 + edge), Y1 = Math.min(img.height, y0 + h - edge);
  const ink = (x, y) => { if (inCorner(x, y)) return false; const i = (img.width * y + x) * 4; return Math.abs(img.data[i] - bg[0]) + Math.abs(img.data[i + 1] - bg[1]) + Math.abs(img.data[i + 2] - bg[2]) > tol; };
  // Линии во всю ширину/высоту (разделитель, рамка, подчёркивание вкладок) — не содержимое: иначе поле выходит 2 px.
  const lineRow = new Set(), lineCol = new Set();
  for (let y = Y0; y < Y1; y++) { let n = 0; for (let x = X0; x < X1; x++) if (ink(x, y)) n++; if (n >= 0.9 * (X1 - X0)) lineRow.add(y); }
  for (let x = X0; x < X1; x++) { let n = 0; for (let y = Y0; y < Y1; y++) if (ink(x, y)) n++; if (n >= 0.9 * (Y1 - Y0)) lineCol.add(x); }
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = Y0; y < Y1; y++) { if (lineRow.has(y)) continue; for (let x = X0; x < X1; x++) {
    if (lineCol.has(x) || !ink(x, y)) continue; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  } }
  if (maxX < 0) return null;
  return { top: minY - y0, right: x0 + w - 1 - maxX, bottom: y0 + h - 1 - maxY, left: minX - x0 };
}
export function parseExpect(s) {
  if (!s) return null; if (typeof s === 'object') return s;
  return Object.fromEntries(String(s).split(',').map(p => p.split('=').map(t => t.trim())).filter(([k, v]) => k && v).map(([k, v]) => [k, Number(v)]));
}
// Флаги одной плашки по ожиданию (или по моде, если ожидания нет).
export function surfaceFlags(s, expect, tol = { radius: 3, inset: 2, sym: 6 }) {
  const flags = [], r = s.radius.visible ?? s.radius.effective;
  if (expect?.radius != null && r != null && Math.abs(r - expect.radius) > tol.radius) flags.push({ type: 'radius', b: r, a: expect.radius });
  const v = s.insets.visible;
  if (v && expect?.inset != null) {
    for (const side of ['left', 'right']) if (v[side] < expect.inset - tol.inset) flags.push({ type: 'inset', side, b: v[side], a: expect.inset });
    if (v.top < expect.inset - tol.inset - 4) flags.push({ type: 'inset', side: 'top', b: v.top, a: expect.inset });
  }
  // текст по левому краю оставляет справа пустоту — асимметрию полей считаем, только если содержимое занимает почти всю ширину
  if (v && Math.abs(v.left - v.right) > 4 && Math.max(v.left, v.right) < 40) flags.push({ type: 'asym-x', b: `${v.left}/${v.right}` });
  if (v && Math.abs(v.top - v.bottom) > tol.sym && Math.max(v.top, v.bottom) < 80) flags.push({ type: 'asym-y', b: `${v.top}/${v.bottom}` });
  return flags;
}
export const mode = arr => { const c = new Map(); for (const x of arr) if (x != null) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null; };
export const slugOf = u => (String(u).replace(/^https?:\/\/[^/]+/, '').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'root').slice(0, 60);
const SYSTEM_FONTS = /^(-apple-system|blinkmacsystemfont|system-ui|ui-sans-serif|ui-serif|ui-monospace|segoe ui|roboto|helvetica( neue)?|arial|sans-serif|serif|monospace|cursive|fantasy|emoji|apple color emoji|segoe ui emoji|noto color emoji)$/i;
export const isSystemFamily = f => SYSTEM_FONTS.test(String(f || '').replace(/['"]/g, '').trim());

// ---------- сбор на странице ----------
function collectInPage({ exclude, only }) {
  const vis = el => { const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const rgb = s => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { c: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
  const selOf = el => { const parts = []; let e = el; for (let i = 0; e && e.nodeType === 1 && i < 3; i++, e = e.parentElement) { const cls = typeof e.className === 'string' ? e.className.trim().split(/\s+/).filter(c => c && !/^(is-|has-)|\d{3,}/.test(c)).slice(0, 2) : []; parts.unshift(e.tagName.toLowerCase() + (e.id && !/\d{3,}/.test(e.id) ? '#' + e.id : '') + (cls.length ? '.' + cls.join('.') : '')); if (e.id) break; } return parts.join(' > '); };
  const box = el => { const r = el.getBoundingClientRect(); return [Math.round(r.left + scrollX), Math.round(r.top + scrollY), Math.round(r.width), Math.round(r.height)]; };
  const excluded = el => exclude.some(s => { try { return el.closest(s); } catch { return false; } });
  const fixedUp = el => { for (let e = el; e; e = e.parentElement) { if (getComputedStyle(e).position === 'fixed') return true; } return false; };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const b = rgb(getComputedStyle(e).backgroundColor); if (b && b.a > 0.9) return b.c; } return [255, 255, 255]; };
  const out = { surfaces: [], fonts: [], hoverOnly: [], targets: [], dups: [] };
  const all = [...document.querySelectorAll('body *')];
  if (only.includes('surfaces')) for (const el of all) {
    const cs = getComputedStyle(el), b = rgb(cs.backgroundColor); if (!b || b.a < 0.9) continue;
    const r = el.getBoundingClientRect(); if (r.width < 200 || r.height < 40 || !vis(el) || excluded(el) || fixedUp(el)) continue;
    if (/^(IMG|VIDEO|CANVAS|SVG|INPUT|TEXTAREA|SELECT|BUTTON|IFRAME)$/i.test(el.tagName)) continue;
    const parentBg = bgOf(el.parentElement); if (Math.abs(parentBg[0] - b.c[0]) + Math.abs(parentBg[1] - b.c[1]) + Math.abs(parentBg[2] - b.c[2]) < 6) continue;
    // скругление от обрезающей обёртки: предок с overflow ≠ visible, чей угол совпадает с углом блока
    let clip = 0; for (let e = el.parentElement, i = 0; e && i < 4; e = e.parentElement, i++) { const ecs = getComputedStyle(e), er = e.getBoundingClientRect(); if (ecs.overflow !== 'visible' && Math.abs(er.left - r.left) < 2 && Math.abs(er.top - r.top) < 2) { clip = Math.max(clip, parseFloat(ecs.borderTopLeftRadius) || 0); } }
    // содержимое по DOM: тексты, картинки, поля, вложенные блоки со своим фоном/рамкой
    let cb = null; const add = rr => { if (rr.width < 1 || rr.height < 1) return; cb = cb ? [Math.min(cb[0], rr.left), Math.min(cb[1], rr.top), Math.max(cb[2], rr.right), Math.max(cb[3], rr.bottom)] : [rr.left, rr.top, rr.right, rr.bottom]; };
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let tn, n = 0;
    while ((tn = tw.nextNode()) && n < 400) { if (!tn.textContent.trim() || !vis(tn.parentElement)) continue; const rg = document.createRange(); rg.selectNodeContents(tn); for (const rr of rg.getClientRects()) add(rr); n++; }
    for (const c of el.querySelectorAll('img,svg,video,canvas,input,textarea,select,button,[role=button]')) if (vis(c)) add(c.getBoundingClientRect());
    const pad = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(v => Math.round(parseFloat(v) || 0));
    out.surfaces.push({ sel: selOf(el), box: box(el), bg: b.c, parentBg, radius: { css: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(v => Math.round(parseFloat(v) || 0)), clip: Math.round(clip) }, padding: pad,
      domInsets: cb ? { top: Math.round(cb[1] - r.top), right: Math.round(r.right - cb[2]), bottom: Math.round(r.bottom - cb[3]), left: Math.round(cb[0] - r.left) } : null, text: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 60) });
  }
  // вложенные плашки того же вида (карточка внутри карточки ленты) не нужны дважды: оставляем внешние
  out.surfaces = out.surfaces.filter((s, i, a) => !a.some((p, j) => j !== i && p.box[0] <= s.box[0] && p.box[1] <= s.box[1] && p.box[0] + p.box[2] >= s.box[0] + s.box[2] && p.box[1] + p.box[3] >= s.box[1] + s.box[3] && String(p.bg) === String(s.bg) && (p.box[2] * p.box[3] > s.box[2] * s.box[3])));
  if (only.includes('fonts')) {
    const seen = new Map();
    for (const el of all) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue; if (!vis(el) || excluded(el)) continue;
      const cs = getComputedStyle(el), fam = cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim(), key = `${fam}|${cs.fontWeight}|${cs.fontStyle}`;
      if (seen.has(key)) { seen.get(key).count++; continue; }
      const id = String(seen.size); el.setAttribute('data-dr-font', id);
      seen.set(key, { id, family: fam, stack: cs.fontFamily, weight: cs.fontWeight, style: cs.fontStyle, size: cs.fontSize, sel: selOf(el), box: box(el), text: [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').trim().slice(0, 40), count: 1 });
    }
    out.fonts = [...seen.values()];
  }
  if (only.includes('hover')) {
    const rules = []; const walk = list => { for (const r of list) { if (r.cssRules && !r.selectorText) { try { walk(r.cssRules); } catch {} continue; } if (r.selectorText && /:hover/.test(r.selectorText)) { const st = r.style; if (st.opacity || st.visibility || st.display) rules.push({ sel: r.selectorText, opacity: st.opacity, visibility: st.visibility, display: st.display }); } } };
    for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch {} }
    const seen = new Set();
    for (const r of rules) for (const one of r.sel.split(',')) {
      if (!/:hover/.test(one)) continue; const base = one.replace(/:hover/g, '').trim(); let els = []; try { els = [...document.querySelectorAll(base)]; } catch { continue; }
      for (const el of els.slice(0, 20)) {
        const cs = getComputedStyle(el), hidden = +cs.opacity < 0.05 || cs.visibility === 'hidden' || cs.display === 'none';
        const shows = (r.opacity && +r.opacity > 0.05) || r.visibility === 'visible' || (r.display && r.display !== 'none');
        if (!hidden || !shows || excluded(el)) continue;
        const host = el.parentElement?.closest('a,button,[role=button],label,li,[class*=chip],[class*=tag]') || el.parentElement; if (!host || !vis(host)) continue;
        const k = selOf(el); if (seen.has(k)) continue; seen.add(k);
        const interactive = el.matches('a,button,[role=button],[tabindex]') || !!el.querySelector('a,button,[role=button]') || /close|remove|delete|cross|clear|del/i.test(el.className?.baseVal ?? el.className ?? '');
        const er = el.getBoundingClientRect();
        out.hoverOnly.push({ sel: k, rule: one.trim().slice(0, 140), host: selOf(host), box: box(host), interactive, size: `${Math.round(er.width)}×${Math.round(er.height)}`, small: er.width < 24 || er.height < 24 });
      }
    }
  }
  if (only.includes('targets')) for (const el of document.querySelectorAll('button,[role=button],input[type=checkbox],input[type=radio],a[class]')) {
    if (!vis(el) || excluded(el)) continue; const cs = getComputedStyle(el); if (el.tagName === 'A' && cs.display === 'inline') continue;
    const r = el.getBoundingClientRect(); if (r.width >= 24 && r.height >= 24) continue;
    out.targets.push({ sel: selOf(el), box: box(el), size: `${Math.round(r.width)}×${Math.round(r.height)}`, label: (el.getAttribute('aria-label') || el.innerText || el.title || '').trim().slice(0, 30) });
  }
  if (only.includes('dups')) for (const el of all) {
    const kids = [...el.children].filter(vis); if (kids.length < 2 || kids.length > 20 || excluded(el)) continue;
    const texts = kids.map(k => (k.innerText || '').trim()).filter(t => t && t.length <= 30 && /\p{L}/u.test(t) && !/\n/.test(t)), seen = new Map();
    for (const t of texts) seen.set(t.toLowerCase(), (seen.get(t.toLowerCase()) || 0) + 1);
    const rep = [...seen].filter(([, n]) => n > 1).map(([t]) => t); if (!rep.length || texts.length < 2) continue;
    out.dups.push({ sel: selOf(el), box: box(el), repeated: rep, children: texts.slice(0, 12) });
  }
  return out;
}

// ---------- CLI ----------
async function main() {
  const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf('--' + k); return i < 0 ? undefined : argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true; };
  const run = argv[0] && !argv[0].startsWith('--') ? argv[0] : null;
  const base = opt('base');
  if (!run || typeof base !== 'string') { console.error('usage: template-sweep.mjs <run> --base <https://site> [--paths "/a/,/b/"] [--widths 1024,768,320] [--auth f|--cdp] [--expect radius=24,inset=24] [--rules <run>/design-rules.json]'); process.exit(1); }
  const host = new URL(base).hostname.replace(/^www\./, '');
  let profile = {};
  if (typeof opt('profile') === 'string') { profile = parseJSON(fs.readFileSync(opt('profile'), 'utf8')); console.log('профиль:', path.basename(opt('profile'))); }
  else if (!argv.includes('--no-profile')) { const parts = host.split('.'); for (let i = 0; i < parts.length - 1; i++) { const f = path.join(skillDir, 'profiles', parts.slice(i).join('.') + '.json'); if (fs.existsSync(f)) { profile = parseJSON(fs.readFileSync(f, 'utf8')); console.log('профиль:', path.basename(f)); break; } } }
  const sw = profile.sweep || {};
  const out = path.resolve(typeof opt('out') === 'string' ? opt('out') : path.join(run, 'sweep')); fs.mkdirSync(out, { recursive: true });
  const widths = String(opt('widths') || sw.widths || '1024,768,320').split(',').map(Number);
  const only = String(opt('only') || 'surfaces,fonts,hover,targets,dups').split(',');
  // ожидания: --expect, затем подтверждённые правила макета прогона (--rules <run>/design-rules.json), затем правило продукта «plates», затем профиль
  const productRules = (profile.productRules || []).filter(r => r.check);
  const prRule = c => productRules.find(r => r.check === c);
  let rulesExpect = null, rulesSource = null, rulesConfirmed = false;
  if (typeof opt('rules') === 'string') {
    const rj = parseJSON(fs.readFileSync(opt('rules'), 'utf8')), pl = rj.plates?.byLayout?.desktop || rj.plates;
    if (pl?.radius != null || pl?.insetX != null) { rulesExpect = { ...(pl.radius != null ? { radius: pl.radius } : {}), ...(pl.insetX != null ? { inset: pl.insetX } : {}) }; rulesConfirmed = rj.status === 'confirmed'; rulesSource = `правила макета (${path.basename(opt('rules'))}, ${rulesConfirmed ? 'подтверждены дизайнером' : 'НЕ подтверждены'})`; }
  }
  const platesRule = prRule('plates');
  const expect = parseExpect(opt('expect')) || rulesExpect || (platesRule?.params ? { radius: platesRule.params.radius, inset: platesRule.params.inset } : null) || sw.expect || null;
  const expectSource = typeof opt('expect-source') === 'string' ? opt('expect-source') : opt('expect') ? 'ожидание задано при запуске' : rulesExpect ? rulesSource : platesRule?.params ? `правило продукта ${platesRule.id}: ${platesRule.rule}` : sw.expectSource || (expect ? 'ожидание из профиля' : null);
  const expectFirm = !!expect && !(rulesExpect && !rulesConfirmed && !opt('expect')); // неподтверждённые правила макета — только «обсудить»
  const exclude = [...(sw.exclude || ['header', 'footer', '[role=dialog]', '[class*=modal]', '[class*=popup]', '[class*=dropdown]', '[class*=banner]'])];
  const hide = [...(sw.hide || []), ...(profile.scenario?.hide || [])];
  const maxH = Number(opt('max-height') || sw.maxHeight || 6000), pause = Number(opt('pause') || profile.args?.pause || 1500);
  let list = typeof opt('paths') === 'string' ? opt('paths').split(',').map(s => s.trim()).filter(Boolean) : typeof opt('paths-file') === 'string' ? fs.readFileSync(opt('paths-file'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')) : sw.templates || [];
  if (!list.length) { console.error('Нет списка страниц: --paths, --paths-file или "sweep.templates" в профиле сайта'); process.exit(1); }

  const cdp = opt('cdp'), auth = opt('auth'), cookie = opt('cookie');
  const browser = cdp ? await chromium.connectOverCDP(typeof cdp === 'string' ? cdp : 'http://127.0.0.1:9222') : await chromium.launch();
  const context = cdp ? browser.contexts()[0] : await browser.newContext({ deviceScaleFactor: 1, ...(typeof auth === 'string' ? { storageState: auth } : {}) });
  if (typeof cookie === 'string') await context.addCookies(cookie.split(';').map(s => s.trim()).filter(Boolean).map(s => { const i = s.indexOf('='); return { name: s.slice(0, i), value: s.slice(i + 1), domain: new URL(base).hostname, path: '/' }; }));
  const page = await context.newPage();
  if (profile.args?.['block-analytics']) await page.route(/(google-analytics|googletagmanager|mc\.yandex|yandex\.ru\/(metrika|ads)|top-fwz1|doubleclick|adfox|facebook\.net|vk\.com\/rtrg|hotjar|sentry)/, r => r.abort());
  const cdpSession = only.includes('fonts') ? await context.newCDPSession(page) : null;
  if (cdpSession) { await cdpSession.send('DOM.enable'); await cdpSession.send('CSS.enable'); }

  // раскрыть записи {from, pattern}
  const paths = [];
  for (const t of list) {
    if (typeof t === 'string') { paths.push({ name: t, path: t }); continue; }
    try { await page.goto(new URL(t.from, base).href, { waitUntil: 'domcontentloaded', timeout: 30000 }); await page.waitForTimeout(2000);
      const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => new URL(a.href, location.href)).filter(u => u.origin === location.origin).map(u => u.pathname));
      const re = new RegExp(t.pattern), hit = hrefs.find(h => re.test(h));
      if (hit) paths.push({ name: t.name || hit, path: hit }); else console.warn(`⚠ ${t.name || t.from}: на ${t.from} нет ссылки под ${t.pattern}`);
    } catch (e) { console.warn(`⚠ ${t.name || t.from}: ${e.message.split('\n')[0]}`); }
  }

  const results = [];
  for (const w of widths) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const p of paths) {
      const url = new URL(p.path, base).href, slug = slugOf(p.path), file = `${slug}-${w}.png`;
      const r = { name: p.name, path: p.path, url, w, img: file };
      try {
        const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); r.status = resp?.status(); r.final = page.url();
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
        if (hide.length) await page.addStyleTag({ content: hide.map(s => `${s}{visibility:hidden!important}`).join('\n') }).catch(() => {});
        await page.evaluate(async lim => { for (let y = 0; y < Math.min(document.body.scrollHeight, lim); y += 700) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } scrollTo(0, 0); }, maxH);
        await page.waitForTimeout(800);
        const data = await page.evaluate(collectInPage, { exclude, only });
        const docH = await page.evaluate(() => document.documentElement.scrollHeight);
        const buf = await page.screenshot({ fullPage: true, clip: { x: 0, y: 0, width: w, height: Math.min(docH, maxH) } });
        fs.writeFileSync(path.join(out, file), buf);
        const png = PNG.sync.read(buf), k = png.width / w;
        for (const s of data.surfaces) {
          const bx = s.box.map(v => Math.round(v * k));
          s.inImage = s.box[1] + s.box[3] <= Math.min(docH, maxH);
          const tl = s.inImage ? cornerInsets(png, bx, s.bg, s.parentBg, 'tl') : null, tr = s.inImage ? cornerInsets(png, bx, s.bg, s.parentBg, 'tr') : null;
          const rs = [tl, tr].map(x => x && fitRadius(x)).filter(x => x != null);
          s.radius.visible = rs.length ? Math.round(Math.max(...rs) / k) : null;
          s.radius.effective = Math.max(s.radius.css[0], s.radius.clip);
          const vi = s.inImage ? visibleInsets(png, bx, s.bg, 2, 30, (Math.max(s.radius.visible ?? 0, s.radius.effective) + 2) * k) : null;
          s.insets = { visible: vi && Object.fromEntries(Object.entries(vi).map(([a, v]) => [a, Math.round(v / k)])), dom: s.domInsets };
          delete s.domInsets;
        }
        if (cdpSession) {
          const { root } = await cdpSession.send('DOM.getDocument', { depth: 0 });
          for (const f of data.fonts) {
            try { const { nodeId } = await cdpSession.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-dr-font="${f.id}"]` }); if (!nodeId) continue;
              const { fonts } = await cdpSession.send('CSS.getPlatformFontsForNode', { nodeId }); const main = [...(fonts || [])].sort((a, b) => b.glyphCount - a.glyphCount)[0];
              f.rendered = main?.familyName || null; f.custom = !!main?.isCustomFont; f.all = (fonts || []).map(x => `${x.familyName}${x.isCustomFont ? ' (веб)' : ''}:${x.glyphCount}`).join(', ');
              const norm = s => String(s || '').toLowerCase().replace(/['"]/g, '').replace(/\s+(regular|medium|bold|semibold|light|italic)$/i, '').trim();
              f.fallback = !isSystemFamily(f.family) && !!f.rendered && !norm(f.rendered).startsWith(norm(f.family));
            } catch {}
          }
        }
        Object.assign(r, data);
        console.log(`${w} ${r.status} ${p.path}: плашек ${data.surfaces.length}, шрифтов-замен ${data.fonts.filter(f => f.fallback).length}, только по наведению ${data.hoverOnly.length}, мелких целей ${data.targets.length}, повторов ${data.dups.length}`);
      } catch (e) { r.error = e.message.split('\n')[0]; console.warn(`⚠ ${w} ${p.path}: ${r.error}`); }
      results.push(r);
      await page.waitForTimeout(pause);
    }
  }
  if (cdp) await page.close(); else await browser.close();

  // ожидание: заданное или мода по всем плашкам ширины
  const flagsFor = (r) => {
    const all = results.filter(x => x.w === r.w).flatMap(x => x.surfaces || []);
    const exp = expect || { radius: mode(all.map(s => s.radius.visible ?? s.radius.effective)), inset: mode(all.map(s => s.insets.visible && Math.min(s.insets.visible.left, s.insets.visible.right))) };
    for (const s of r.surfaces || []) s.flags = surfaceFlags(s, exp);
    return exp;
  };
  for (const r of results) r.expectUsed = flagsFor(r);
  fs.writeFileSync(path.join(out, 'sweep.json'), JSON.stringify({ base, widths, expect, expectSource, createdAt: new Date().toISOString(), results }, null, 1));

  // таблица для агента
  const md = [`# Обход шаблонов ${base}`, '', expect ? `Ожидание: ${JSON.stringify(expect)} (${expectSource})` : 'Ожидание не задано: флаги — отклонения от самого частого значения на ширине (предположения).', '',
    'Скругление «вид» — по пикселям угла снимка (учитывает обрезающую обёртку); «css/clip» — свойство блока и обёртки. Поля «вид» — от края до ближайшего содержимого по пикселям; «dom» — по рамкам текста и элементов.', ''];
  for (const r of results) {
    md.push(`## ${r.name} · ${r.w} px${r.error ? ' — ошибка: ' + r.error : ''}`, `${r.url}${r.final && r.final !== r.url ? ' → ' + r.final : ''} · снимок ${r.img}`, '');
    if (r.surfaces?.length) { md.push('| плашка | рамка | скругл. вид / css / clip | поля вид T/R/B/L | поля dom | padding | флаги |', '|---|---|---|---|---|---|---|');
      for (const s of r.surfaces) { const v = s.insets.visible, d = s.insets.dom; md.push(`| \`${s.sel}\` «${s.text.slice(0, 30)}» | ${s.box.join(',')} | ${s.radius.visible ?? '—'} / ${s.radius.css[0]} / ${s.radius.clip} | ${v ? [v.top, v.right, v.bottom, v.left].join('/') : '—'} | ${d ? [d.top, d.right, d.bottom, d.left].join('/') : '—'} | ${s.padding.join('/')} | ${(s.flags || []).map(f => f.type + (f.side ? ':' + f.side : '') + ' ' + f.b + (f.a != null ? '→' + f.a : '')).join('; ')} |`); }
      md.push(''); }
    const fb = (r.fonts || []).filter(f => f.fallback); if (fb.length) md.push('**Шрифт не загрузился (рисуется заменой):**', ...fb.map(f => `- \`${f.sel}\` «${f.text}»: объявлен ${f.family} ${f.weight}, рисуется ${f.rendered} (${f.all}); таких элементов ${f.count}`), '');
    if (r.hoverOnly?.length) md.push('**Видны только при наведении (на касании недоступны):**', ...r.hoverOnly.map(h => `- \`${h.sel}\` ${h.size}${h.small ? ' (меньше 24×24)' : ''} в \`${h.host}\`${h.interactive ? ' — действие' : ''} · правило \`${h.rule}\``), '');
    if (r.targets?.length && r.w <= 768) md.push('**Цели нажатия меньше 24×24:**', ...r.targets.slice(0, 15).map(t => `- \`${t.sel}\` ${t.size} «${t.label}»`), '');
    if (r.dups?.length) md.push('**Повтор подписи в одном ряду:**', ...r.dups.map(d => `- \`${d.sel}\`: ${d.repeated.map(t => '«' + t + '»').join(', ')} среди ${d.children.map(t => '«' + t + '»').join(' ')}`), '');
  }
  fs.writeFileSync(path.join(out, 'sweep.md'), md.join('\n'));

  // черновик находок: страница без макета для merge-pages
  const shots = results.filter(r => !r.error).map(r => ({ id: `${slugOf(r.path)}-${r.w}`, w: r.w, state: slugOf(r.path), bImg: r.img }));
  const findings = []; let n = 0;
  const kindOf = () => expectFirm ? { kind: 'bug', severity: 'major', ...(rulesExpect && !opt('expect') ? { basis: 'mockup-rule', ruleStatus: 'confirmed' } : platesRule && !opt('expect') ? { basis: 'product-rule', productRule: platesRule.id } : {}) }
    : expect ? { kind: 'improvement', severity: 'discuss', basis: 'mockup-rule', ruleStatus: 'proposed', referenceStatus: 'rule-only' } : { kind: 'improvement', severity: 'discuss', basis: 'visual-heuristic', referenceStatus: 'missing' };
  const byRule = c => { const r = prRule(c); return r ? { kind: 'bug', severity: 'major', basis: 'product-rule', productRule: r.id, rule: r.rule } : null; };
  const byPage = new Map(); for (const r of results) if (!r.error) (byPage.get(r.path) || byPage.set(r.path, []).get(r.path)).push(r);
  for (const [p, rs] of byPage) {
    const name = rs[0].name;
    for (const type of ['radius', 'inset']) {
      const hits = rs.flatMap(r => (r.surfaces || []).flatMap(s => (s.flags || []).filter(f => f.type === type).map(f => ({ r, s, f }))));
      if (!hits.length) continue; const h0 = hits[0];
      const vals = [...new Set(hits.map(h => `${h.f.side ? h.f.side + ' ' : ''}${h.f.b} px`))].slice(0, 6).join(', ');
      findings.push({ id: `SW-${String(++n).padStart(2, '0')}`, ...kindOf(), auto: true, category: type === 'radius' ? 'radius' : 'spacing', area: name, element: 'Плашки',
        title: type === 'radius' ? `${name}: у плашек скругление ${vals} вместо ${h0.f.a} px` : `${name}: поля плашек ${vals} вместо ${h0.f.a} px`,
        short: type === 'radius' ? `Видимое скругление по снимку ${vals}; ожидается ${h0.f.a} px.` : `Видимое поле от края до содержимого ${vals}; ожидается ${h0.f.a} px.`,
        why: `Обход шаблонов: ${hits.length} плашек на ширинах ${[...new Set(hits.map(h => h.r.w))].join(', ')}. ${expect ? 'Ожидание: ' + expectSource + '.' : 'Ожидание не задано — отклонение от самого частого значения.'} Факт меряется по пикселям снимка; CSS указан как вероятная причина и требует проверки.`,
        widths: [...new Set(hits.map(h => h.r.w))], selector: h0.s.sel, occurrences: hits.length,
        css: type === 'radius' ? [{ prop: 'border-radius', b: `${h0.s.radius.effective}px`, a: `${h0.f.a}px` }] : [{ prop: 'padding', b: h0.s.padding.map(v => v + 'px').join(' '), a: `${h0.f.a}px` }],
        evidence: hits.filter((h, i, a) => a.findIndex(x => x.r.w === h.r.w && x.s.sel === h.s.sel) === i).slice(0, 6).map(h => ({ shot: `${slugOf(h.r.path)}-${h.r.w}`, w: h.r.w, b: h.s.box })) });
    }
    const fb = rs.flatMap(r => (r.fonts || []).filter(f => f.fallback).map(f => ({ r, f })));
    if (fb.length) findings.push({ id: `SW-${String(++n).padStart(2, '0')}`, kind: 'bug', severity: 'major', auto: true, category: 'typography', area: name, element: fb[0].f.sel,
      title: `${name}: «${fb[0].f.text}» рисуется шрифтом ${fb[0].f.rendered} вместо ${fb[0].f.family}`, short: `Объявлен ${fb[0].f.family} ${fb[0].f.weight}, браузер рисует ${fb[0].f.rendered}: веб-шрифт этого начертания не загружен или не подключён.`,
      why: `CSS.getPlatformFontsForNode: ${fb[0].f.all}. Проверить @font-face для начертания ${fb[0].f.weight} и font-family элемента.`, widths: [...new Set(fb.map(x => x.r.w))], selector: fb[0].f.sel,
      css: [{ prop: 'font-family', b: fb[0].f.stack, a: `${fb[0].f.family} (загруженный веб-шрифт)` }], evidence: [{ shot: `${slugOf(fb[0].r.path)}-${fb[0].r.w}`, w: fb[0].r.w, b: fb[0].f.box }] });
    const ho = rs.filter(r => r.w <= 768).flatMap(r => (r.hoverOnly || []).filter(h => h.interactive).map(h => ({ r, h })));
    if (ho.length) { const pr = byRule('hover-only-actions'); findings.push({ id: `SW-${String(++n).padStart(2, '0')}`, kind: 'improvement', severity: 'discuss', basis: 'visual-heuristic', ...(pr || {}), auto: true, category: 'state', area: name, element: ho[0].h.host,
      title: `${name}: действие видно только при наведении — на телефоне и планшете недоступно`, short: `Элемент ${ho[0].h.sel} появляется по :hover; на касании наведения нет.`, why: `${pr ? `Правило продукта ${pr.productRule}: ${pr.rule}. ` : ''}CSS: ${ho[0].h.rule}`, widths: [...new Set(ho.map(x => x.r.w))], selector: ho[0].h.sel,
      evidence: [{ shot: `${slugOf(ho[0].r.path)}-${ho[0].r.w}`, w: ho[0].r.w, b: ho[0].h.box }] }); }
    // мелкие цели нажатия — находкой только при правиле продукта (иначе их слишком много и это не всегда ошибка)
    const minRule = prRule('min-target'), min = minRule?.params?.min || 24;
    const tg = minRule ? rs.filter(r => r.w <= 768).flatMap(r => (r.targets || []).filter(t => { const [w, h] = t.size.split('×').map(Number); return w < min || h < min; }).map(t => ({ r, t }))) : [];
    if (tg.length) { const pr = byRule('min-target'); findings.push({ id: `SW-${String(++n).padStart(2, '0')}`, ...pr, auto: true, category: 'size', area: name, element: tg[0].t.sel,
      title: `${name}: цели нажатия меньше ${min}×${min} px (${tg.length})`, short: `Например ${tg[0].t.sel} ${tg[0].t.size}${tg[0].t.label ? ` «${tg[0].t.label}»` : ''}.`, why: `Правило продукта ${pr.productRule}: ${pr.rule}. Размер — по рамке элемента; невидимое расширение области нажатия (::before, padding) проверить вручную.`,
      widths: [...new Set(tg.map(x => x.r.w))], selector: tg[0].t.sel, occurrences: tg.length, evidence: tg.slice(0, 4).map(x => ({ shot: `${slugOf(x.r.path)}-${x.r.w}`, w: x.r.w, b: x.t.box })) }); }
    const du = rs.flatMap(r => (r.dups || []).map(d => ({ r, d })));
    if (du.length) findings.push({ id: `SW-${String(++n).padStart(2, '0')}`, kind: 'improvement', severity: 'discuss', basis: 'visual-heuristic', ...(byRule('no-duplicate-labels') || {}), auto: true, category: 'structure', area: name, element: du[0].d.sel,
      title: `${name}: «${du[0].d.repeated[0]}» выводится дважды в одном ряду`, short: `В одном контейнере подпись «${du[0].d.repeated[0]}» повторяется: ${du[0].d.children.join(' · ')}.`, why: 'Проверить, не дублируется ли тип/метка; повтор может быть и данными.', widths: [...new Set(du.map(x => x.r.w))], selector: du[0].d.sel,
      evidence: [{ shot: `${slugOf(du[0].r.path)}-${du[0].r.w}`, w: du[0].r.w, b: du[0].d.box }] });
  }
  const draft = { meta: { title: `Обход шаблонов · ${host}`, createdAt: new Date().toISOString(), testUrl: base, labels: { a: 'Макет', b: 'Сайт' }, widths: shots,
    method: `template-sweep: ${paths.length} страниц × ${widths.join('/')} px. Скругление и поля — по пикселям снимка, шрифт — по CSS.getPlatformFontsForNode. Черновик: каждую находку проверить глазами на кадре.`,
    coverage: results.map(r => ({ area: r.name, widths: [r.w], status: r.error ? 'not-checked' : 'checked', note: r.error || `${(r.surfaces || []).length} плашек` })) }, findings };
  fs.writeFileSync(path.join(out, 'findings.json'), JSON.stringify(draft, null, 1));
  console.log(`→ ${path.join(out, 'sweep.md')} · черновик находок: ${findings.length} (${path.join(out, 'findings.json')})`);
}
if (isMain(import.meta.url)) main().catch(e => { console.error(e.message); process.exit(1); });
