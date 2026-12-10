// Карта структуры: как агент понял страницу и макет — поверх снимка.
// Плашки (рамка: зелёная — по правилам макета, красная — нет; подпись — скругление и видимые поля),
// роли текста (метка T1…: синяя — роль макета, оранжевая — роли нет), компоненты макета (фиолетовые, поля слева/справа),
// находки по правилам (красный пунктир с номером RL-…). Дизайнер смотрит карту, чтобы поправить понимание до разбора находок.
//
// node structure-map.mjs <run> [--page <id>] [--shot 1024] [--side site|figma|both] [--max-height 6000]
//   → <page>/structure/site-<shot>.png и figma-<shot>.png
// Нужны: <run>/design-rules.json (extract), для находок — rules-findings.json страницы (check).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import { isMain } from './cli-main.mjs';
import { pagesOf, checkSiteDoc, roleKey } from './design-rules.mjs';
import { figmaComponents } from './component-rules.mjs';

const load = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
const loadPNG = f => { try { return PNG.sync.read(fs.readFileSync(f)); } catch { return null; } };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const B = b => Array.isArray(b) ? b : [b.x, b.y, b.width, b.height];

// слои карты для снимка сайта
export function siteLayers(rules, doc, png, findings = []) {
  const collect = { texts: [], plates: [] };
  checkSiteDoc(rules, doc, png, null, collect);
  const L = [];
  for (const p of collect.plates) {
    const rOk = !p.radii.length || p.radii.some(r => Math.abs(r - p.r) <= 2) || p.rVis == null;
    const v = p.inset, iOk = !v || p.insetX == null || ['left', 'right'].every(s => v[s] >= p.insetX - 2 || v[s] <= 4);
    L.push({ type: 'plate', box: p.box, ok: rOk && iOk, label: `r ${p.r ?? '?'}${v ? ` · поля ${v.top}/${v.right}/${v.bottom}/${v.left}` : ''}` });
  }
  for (const t of collect.texts) L.push({ type: 'text', box: t.box, ok: t.ok, label: t.ok ? t.role : `${t.role || '—'}?` });
  for (const f of findings) for (const e of f.evidence || []) if (e.b && e.w === doc.width && (!e.shot || String(e.shot) === String(doc.shot ?? e.shot))) L.push({ type: 'finding', box: e.b, label: f.id });
  return L;
}

// слои карты для кадра макета
export function figmaLayers(rules, fig, page, shot) {
  const L = [], roleBy = new Map((rules.roles || []).map(r => [r.key, r.id]));
  for (const e of fig.elements || []) {
    if (e.kind === 'text' && String(e.text || '').trim() && e.box?.width > 1) { const k = roleKey(e), id = roleBy.get(k); L.push({ type: 'text', box: B(e.box), ok: !!id, label: id || `${k}?` }); }
  }
  for (const c of figmaComponents([{ page, shot, data: fig }])) L.push({ type: 'comp', box: c.box, ok: true, label: `${String(c.comp).split('/').pop().trim()} · ${c.inset.left}/${c.inset.right}` });
  for (const i of (rules.mockupIssues || []).filter(i => i.page === page && String(i.shot) === String(shot) && i.box)) L.push({ type: 'finding', box: B(i.box), label: 'макет?' });
  return L;
}

const COLORS = { plate: ['#1a9e55', '#e0262b'], text: ['#2563eb', '#ea7a0c'], comp: ['#8b3fd9', '#8b3fd9'], finding: ['#e0262b', '#e0262b'] };
function html(imgFile, w, h, layers, offset = [0, 0], scale = 1) {
  const div = l => {
    const [x, y, bw, bh] = l.box.map((v, i) => (v - (i < 2 ? offset[i] : 0)) * (i < 2 ? 1 : 1));
    if (y > h || x > w || bw <= 0 || bh <= 0) return '';
    const c = COLORS[l.type][l.ok === false ? 1 : 0];
    const border = l.type === 'finding' ? `2px dashed ${c}` : l.type === 'text' ? `1px solid ${c}55` : `2px solid ${c}`;
    const tag = l.type === 'text' ? `<i style="background:${c}">${esc(l.label)}</i>` : `<b style="background:${c}">${esc(l.label)}</b>`;
    return `<div class="l ${l.type}" style="left:${x}px;top:${y}px;width:${bw}px;height:${bh}px;border:${border}">${tag}</div>`;
  };
  return `<!DOCTYPE html><meta charset="utf-8"><style>
body{margin:0;position:relative;width:${w}px;height:${h}px;overflow:hidden;font:600 10px/1.2 system-ui,sans-serif}
img{position:absolute;left:0;top:0;width:${w / scale * scale}px;opacity:.55;filter:grayscale(.4)}
.l{position:absolute;box-sizing:border-box}
.l b,.l i{position:absolute;left:-2px;top:-14px;color:#fff;padding:1px 4px;border-radius:3px;white-space:nowrap;font-style:normal}
.l i{top:-1px;left:auto;right:-1px;font-size:8px;padding:0 2px;border-radius:2px;opacity:.85}
.finding b{top:auto;left:auto;right:-2px;bottom:-14px}
.legend{position:fixed;right:8px;top:8px;background:#fff;border:1px solid #ccc;padding:6px 8px;font-weight:500}
.legend span{display:inline-block;width:10px;height:10px;margin:0 4px 0 8px;vertical-align:-1px}
</style><img src="${pathToFileURL(imgFile).href}">
${layers.map(div).join('\n')}
<div class="legend"><span style="background:${COLORS.plate[0]}"></span>плашка по правилам<span style="background:${COLORS.plate[1]}"></span>плашка не по правилам<span style="background:${COLORS.text[0]}"></span>роль текста<span style="background:${COLORS.text[1]}"></span>роли нет<span style="background:${COLORS.comp[0]}"></span>компонент<span style="border:2px dashed ${COLORS.finding[0]};box-sizing:border-box"></span>находка</div>`;
}

export async function renderMap(outFile, imgFile, docWidth, layers, { maxHeight = 6000, offset = [0, 0] } = {}) {
  const png = loadPNG(imgFile); if (!png) throw Error(`Нет снимка ${imgFile}`);
  const k = png.width / docWidth, h = Math.min(Math.round(png.height / k), maxHeight);
  const { chromium } = await import('playwright');
  const b = await chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width: docWidth, height: Math.min(h, 2000) } });
    const tmp = outFile.replace(/\.png$/, '.html');
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(tmp, html(imgFile, docWidth, h, layers, offset));
    await p.goto(pathToFileURL(tmp).href); await p.waitForLoadState('load');
    await p.screenshot({ path: outFile, clip: { x: 0, y: 0, width: docWidth, height: h }, fullPage: true });
    fs.rmSync(tmp);
  } finally { await b.close(); }
  return outFile;
}

export async function structureMap(run, { page = null, shot = null, side = 'both', maxHeight = 6000 } = {}) {
  const rf = path.join(run, 'design-rules.json'); if (!fs.existsSync(rf)) throw Error('Сначала: design-rules.mjs <run> extract');
  const rules = load(rf), out = [];
  for (const pg of pagesOf(run).filter(p => !page || p.id === page)) {
    const rlf = path.join(pg.dir, 'rules-findings.json'), findings = fs.existsSync(rlf) ? load(rlf).findings || [] : [];
    if (side !== 'figma') for (const f of pg.site) {
      const s = path.basename(f, '.json').slice('page-'.length); if (shot && s !== String(shot)) continue;
      const img = f.replace(/\.json$/, '.png'); if (!fs.existsSync(img)) continue;
      const doc = { ...load(f), shot: s };
      out.push(await renderMap(path.join(pg.dir, 'structure', `site-${s}.png`), img, doc.width, siteLayers(rules, doc, loadPNG(img), findings.filter(x => (x.evidence || []).some(e => String(e.shot) === s))), { maxHeight }));
    }
    if (side !== 'site') for (const f of pg.figma || []) {
      const s = path.basename(f, '.json').slice('figma-'.length); if (shot && s !== String(shot)) continue;
      const img = f.replace(/\.json$/, '.png'); if (!fs.existsSync(img)) continue;
      const fig = load(f), fw = fig.frame?.w; if (!fw) continue;
      const fx = fig.frame?.x ?? 0, fy = fig.frame?.y ?? 0;
      out.push(await renderMap(path.join(pg.dir, 'structure', `figma-${s}.png`), img, fw, figmaLayers(rules, fig, pg.id, s), { maxHeight, offset: [fx, fy] }));
    }
  }
  return out;
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), run = a[0], opt = n => { const i = a.indexOf(n); return i > 0 ? a[i + 1] : null; };
  if (!run) { console.error('node structure-map.mjs <run> [--page id] [--shot 1024] [--side site|figma|both] [--max-height 6000]'); process.exit(2); }
  const files = await structureMap(path.resolve(run), { page: opt('--page'), shot: opt('--shot'), side: opt('--side') || 'both', maxHeight: +(opt('--max-height') || 6000) });
  console.log(files.length ? files.map(f => `карта: ${f}`).join('\n') : 'нет снимков для карты');
}
