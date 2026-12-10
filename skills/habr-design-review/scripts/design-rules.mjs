// Правила макета: система, выведенная из самого макета, и проверка ею макета и сайта.
// Закрывает места, где прямого кадра макета нет (другая страница, состояние, вариант), и ошибки самого макета.
//
// node design-rules.mjs <run> extract            → <run>/design-rules.json (status: proposed) и design-rules.md — сводка «как понят макет»
// node design-rules.mjs <run> confirm [--drop id,id] [--by "имя"]   → после подтверждения дизайнером: status: confirmed
// node design-rules.mjs <run> check [--apply]    → по каждой странице <dir>/rules-findings.json и <run>/design-rules-check.md;
//                                                    --apply добавляет новые находки в findings.json и findings.auto.json страницы
// node design-rules.mjs <run> learn              → <run>/rule-candidates.md и .json: кандидаты в правила продукта из вердиктов «Баг»
// node design-rules.mjs <run> adopt --profile profiles/<сайт>.json --ids PR-1,PR-2 --by "имя"
//                                                  → только после подтверждения владельца: правила в profile.productRules
//
// Страница — папка с figma/figma-*.json и/или page/page-*.json (корень прогона или подпапки многостраничного ревью).
// Основание находок: basis "mockup-rule" (правило макета) — отдельно от прямого сравнения и от visual-heuristic.
// Правило ещё не подтверждено дизайнером → находки severity "discuss" и ruleStatus "proposed".
// Вердикты «Не баг» никогда не превращаются в исключения автоматически (решение владельца 2026-12-10).
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { isMain } from './cli-main.mjs';
import { cornerInsets, fitRadius, visibleInsets, mode } from './template-sweep.mjs';
import { figmaComponents, mapComponents, componentFindings } from './component-rules.mjs';

const px = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const B = b => [b.x, b.y, b.width, b.height];
const contains = (o, i, t = 1) => i[0] >= o[0] - t && i[1] >= o[1] - t && i[0] + i[2] <= o[0] + o[2] + t && i[1] + i[3] <= o[1] + o[3] + t;
export const hexRGB = h => { const m = String(h || '').match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i); if (!m) return null; const n = parseInt(m[1], 16); return { rgb: [n >> 16 & 255, n >> 8 & 255, n & 255], a: m[2] ? parseInt(m[2], 16) / 255 : 1 }; };
export const cssRGB = s => { const m = String(s || '').match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
export const layoutOf = w => !w ? 'desktop' : w >= 1000 ? 'desktop' : w >= 600 ? 'tablet' : 'mobile';
const SYSTEMISH = /^(sf pro|sf ui|-apple-system|blinkmacsystemfont|system-ui|segoe ui|roboto|helvetica|arial|inter)/i;

// ---------- страницы прогона ----------
export function pagesOf(run) {
  const dirs = [run, ...fs.readdirSync(run).map(d => path.join(run, d)).filter(d => fs.statSync(d).isDirectory())];
  return dirs.map(dir => {
    const list = (sub, re) => { const d = path.join(dir, sub); return fs.existsSync(d) ? fs.readdirSync(d).filter(f => re.test(f)).map(f => path.join(d, f)) : []; };
    return { dir, id: path.relative(run, dir) || '.', figma: list('figma', /^figma-.+\.json$/), site: list('page', /^page-.+\.json$/) };
  }).filter(p => p.figma.length || p.site.length);
}
const shotOf = (file, prefix) => path.basename(file, '.json').slice(prefix.length + 1);

// ---------- извлечение правил из макета ----------
export function roleKey(e) { const s = e.style || {}; return `${px(s['font-size'])}/${px(s['line-height']) ?? 'auto'}/${s['font-weight']}`; }
export function extractFromDocs(docs) {
  const roles = new Map(), comps = new Map(), plates = [], stacks = [], pairs = new Map();
  for (const d of docs) {
    const els = d.data.elements || [], byId = new Map(els.map(e => [e.id, e]));
    const bgOf = e => { for (let p = byId.get(e.parentId), i = 0; p && i < 40; p = byId.get(p.parentId), i++) { const c = hexRGB(p.style?.['background-color']); if (c && c.a > 0.95) return c.rgb; } return hexRGB(d.data.frame?.background)?.rgb || [255, 255, 255]; };
    for (const e of els.filter(e => e.kind === 'text' && e.style?.['font-size'])) {
      const key = roleKey(e), name = e.tokens?.['text-style']?.style || null;
      const r = roles.get(key) || roles.set(key, { key, size: px(e.style['font-size']), lh: px(e.style['line-height']), weight: String(e.style['font-weight']), families: {}, names: {}, count: 0, sample: null }).get(key);
      r.count++; r.families[e.style['font-family']] = (r.families[e.style['font-family']] || 0) + 1; if (name) r.names[name] = (r.names[name] || 0) + 1;
      r.sample ||= { page: d.page, shot: d.shot, id: e.id, name: e.name, text: String(e.text || '').slice(0, 40), box: B(e.box) };
    }
    for (const e of els.filter(e => e.kind === 'box')) {
      const s = e.style || {}, key = e.inst?.compId ? 'c:' + e.inst.compId : null;
      const pad = ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'].map(k => px(s[k]) ?? 0), radius = px(s['border-radius']);
      if (key) {
        const g = comps.get(key) || comps.set(key, { key, name: e.inst.name || e.comp || e.name, items: [] }).get(key);
        g.items.push({ page: d.page, shot: d.shot, id: e.id, box: B(e.box), pad, gap: px(s.gap), radius, overrides: e.inst.overrides || [] });
      }
      const bg = hexRGB(s['background-color']);
      // карточка, а не полоса во всю ширину кадра (шапка, подвал, фон секции)
      const frameW = d.data.frame?.w || d.data.frame?.width || d.w || 0, fullBleed = frameW && e.box.width >= frameW - 2 && !(radius > 0); // полоса без скругления (шапка, подвал); карточка во всю ширину со скруглением — плашка
      const pill = (radius ?? 0) >= Math.min(e.box.width, e.box.height) / 2 - 1; // кнопка-пилюля, не плашка
      if (bg && bg.a > 0.95 && e.box.width >= 200 && e.box.height >= 40 && !fullBleed && !pill && dist(bg.rgb, bgOf(e)) >= 6) {
        const kids = els.filter(k => k !== e && (k.ancestorIds || []).includes(e.id) && (k.kind === 'text' || hexRGB(k.style?.['background-color'])?.a > 0.5) && k.box.width > 0);
        const b = B(e.box); let inset = null;
        if (kids.length) { const x0 = Math.min(...kids.map(k => k.box.x)), y0 = Math.min(...kids.map(k => k.box.y)), x1 = Math.max(...kids.map(k => k.box.x + k.box.width)), y1 = Math.max(...kids.map(k => k.box.y + k.box.height)); inset = { top: Math.round(y0 - b[1]), right: Math.round(b[0] + b[2] - x1), bottom: Math.round(b[1] + b[3] - y1), left: Math.round(x0 - b[0]) }; }
        plates.push({ fw: frameW, page: d.page, shot: d.shot, id: e.id, name: e.name, parentId: e.parentId, box: b, radius: radius ?? 0, pad, inset });
      }
    }
    // стопки плашек: соседние по вертикали плашки одного родителя
    const byParent = new Map(); for (const p of plates.filter(p => p.page === d.page && p.shot === d.shot)) (byParent.get(p.parentId) || byParent.set(p.parentId, []).get(p.parentId)).push(p);
    for (const list of byParent.values()) { list.sort((a, b) => a.box[1] - b.box[1]); for (let i = 1; i < list.length; i++) { const a = list[i - 1], b = list[i]; if (Math.abs(a.box[0] - b.box[0]) < 4 && b.box[1] >= a.box[1] + a.box[3]) stacks.push({ fw: a.fw, page: d.page, shot: d.shot, gap: Math.round(b.box[1] - a.box[1] - a.box[3]), ids: [a.id, b.id] }); } }
    // заголовок → следующий текст в одном родителе
    const texts = els.filter(e => e.kind === 'text').sort((a, b) => a.box.y - b.box.y);
    for (let i = 0; i < texts.length; i++) {
      const a = texts[i], b = texts.slice(i + 1).find(t => t.parentId === a.parentId && t.box.y >= a.box.y + a.box.height - 1);
      if (b && (Math.abs(b.box.x - a.box.x) >= 2 || b.box.y - a.box.y - a.box.height > 24)) continue; // следующий текст того же родителя — и только он
      if (!b || (px(a.style['font-size']) ?? 0) <= (px(b.style['font-size']) ?? 0)) continue;
      const k = `${roleKey(a)} → ${roleKey(b)}`, g = Math.round(b.box.y - a.box.y - a.box.height);
      (pairs.get(k) || pairs.set(k, []).get(k)).push({ gap: g, page: d.page, shot: d.shot, ids: [a.id, b.id] });
    }
  }
  const roleList = [...roles.values()].sort((a, b) => b.count - a.count).map((r, i) => ({ id: `T${i + 1}`, ...r, family: Object.entries(r.families).sort((a, b) => b[1] - a[1])[0]?.[0], name: Object.entries(r.names).sort((a, b) => b[1] - a[1])[0]?.[0] || null }));
  const plateRadii = {}; for (const p of plates) plateRadii[p.radius] = (plateRadii[p.radius] || 0) + 1;
  const insetsX = plates.filter(p => p.inset).map(p => Math.min(p.inset.left, p.inset.right));
  const stackGap = mode(stacks.map(s => s.gap));
  const pairRules = [...pairs].map(([k, list]) => { const m = mode(list.map(x => x.gap)), share = list.filter(x => Math.abs(x.gap - m) <= 1).length / list.length; return { key: k, gap: m, count: list.length, share: +share.toFixed(2), sample: list[0] }; }).filter(r => r.count >= 3 && r.share >= 0.7);
  // макет против самого себя: почти совпадающие значения у одного компонента (24 и 23) — вероятная ошибка
  const mockupIssues = [];
  for (const g of comps.values()) {
    if (g.items.length < 3) continue;
    for (const [prop, get] of [['radius', i => i.radius], ['padding-left', i => i.pad[3]], ['padding-right', i => i.pad[1]], ['padding-top', i => i.pad[0]], ['padding-bottom', i => i.pad[2]], ['gap', i => i.gap]]) {
      const vals = g.items.map(get).filter(v => v != null), m = mode(vals); if (m == null) continue;
      const major = vals.filter(v => v === m).length; if (major / vals.length < 0.6) continue;
      // почти совпадение: эталон ≥ 4 px, отличие 1–3 px и не больше четверти — похоже на промах, а не на вариант
      const miss = g.items.filter(it => { const v = get(it); return v != null && v > 0 && m >= 4 && v !== m && Math.abs(v - m) <= 3 && Math.abs(v - m) / m <= 0.25; });
      if (miss.length && miss.length <= vals.length * 0.25) mockupIssues.push({ type: 'component-near-miss', comp: g.name, compKey: g.key, prop, value: get(miss[0]), expected: m, majority: `${major} из ${vals.length}`, count: miss.length, ...miss[0] });
    }
  }
  const nearRoles = [];
  for (const a of roleList) for (const b of roleList) if (a !== b && a.size === b.size && a.weight === b.weight && a.lh && b.lh && Math.abs(a.lh - b.lh) <= 1 && a.count < b.count / 4) nearRoles.push({ type: 'role-near-miss', role: a.id, key: a.key, expected: b.key, count: a.count, sample: a.sample });
  const radii = Object.entries(plateRadii).filter(([, n]) => n >= 2).map(([r]) => +r);
  // плашки по раскладкам: на телефоне поле часто 16 при 24 на десктопе — одно общее правило давало шум
  const plateRule = (list, st) => { if (!list.length) return null; const rc = {}; for (const p of list) rc[p.radius] = (rc[p.radius] || 0) + 1; // допустимые скругления — частые (≥ 15 % плашек): единичный прямой угол в макете не узаконивает прямые углы на сайте
    const rr = Object.entries(rc).filter(([, n]) => n >= Math.max(2, list.length * 0.15)).map(([r]) => +r), r = mode(list.map(p => p.radius));
    const rare = Object.entries(rc).filter(([v]) => !rr.includes(+v)).map(([v, n]) => `${v}×${n}`);
    return { count: list.length, radii: rr.length ? rr : Object.keys(rc).map(Number), rareRadii: rare, radius: r, insetX: mode(list.filter(p => p.inset).map(p => Math.min(p.inset.left, p.inset.right)).filter(v => v > 4)), insetTop: mode(list.filter(p => p.inset).map(p => p.inset.top).filter(v => v > 4)), stackGap: mode(st.map(s => s.gap)), sample: list.find(p => p.radius === r && p.inset) || list[0] }; };
  const byLayout = {}; for (const b of ['desktop', 'tablet', 'mobile']) { const r = plateRule(plates.filter(p => layoutOf(p.fw) === b), stacks.filter(s => layoutOf(s.fw) === b)); if (r) byLayout[b] = r; }
  // мало примеров на раскладке — скругление с десктопа, поля и стопку не проверять (не угадывать мобильные поля)
  for (const b of ['tablet', 'mobile']) if (!byLayout[b] || byLayout[b].count < 8) byLayout[b] = { count: byLayout[b]?.count || 0, radii: [], radius: null, insetX: null, insetTop: null, stackGap: null, weak: true };
  return {
    roles: roleList, components: [...comps.values()].filter(g => g.items.length >= 2).map(g => ({ key: g.key, name: g.name, count: g.items.length, radius: mode(g.items.map(i => i.radius)), pad: [0, 1, 2, 3].map(k => mode(g.items.map(i => i.pad[k]))), gap: mode(g.items.map(i => i.gap)) })),
    plates: { count: plates.length, radii: radii.length ? radii : Object.keys(plateRadii).map(Number), radius: mode(plates.map(p => p.radius)), insetX: mode(insetsX), insetTop: mode(plates.filter(p => p.inset).map(p => p.inset.top)), stackGap, sample: plates.find(p => p.radius === mode(plates.map(q => q.radius)) && p.inset) || plates[0] || null, byLayout },
    pairs: pairRules, mockupIssues: [...mockupIssues, ...nearRoles]
  };
}
const load = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, ''));
export function extract(run) {
  const docs = pagesOf(run).flatMap(p => p.figma.map(f => ({ page: p.id, shot: shotOf(f, 'figma'), file: f, data: load(f) })));
  if (!docs.length) throw Error('Нет выгрузок макета figma/figma-*.json в ' + run);
  const rules = { schema: 'design-rules/1', status: 'proposed', createdAt: new Date().toISOString(), sources: docs.map(d => path.relative(run, d.file)), ...extractFromDocs(docs) };
  fs.writeFileSync(path.join(run, 'design-rules.json'), JSON.stringify(rules, null, 1));
  fs.writeFileSync(path.join(run, 'design-rules.md'), summary(rules));
  return rules;
}
export function summary(r) {
  const p = r.plates, L = [`# Как понят макет (${r.status === 'confirmed' ? 'подтверждено' : 'на подтверждение дизайнеру'})`, '',
    `Источник: ${r.sources.length} выгрузок макета. Подтвердите или поправьте пункты — по ним будут проверяться места без кадра макета.`, '',
    '## Плашки (блоки со своим фоном)', ...Object.entries(p.byLayout || { все: p }).map(([k, q]) => `- ${({ desktop: 'десктоп', tablet: 'планшет', mobile: 'телефон' })[k] || k}: скругление ${q.radius ?? '—'} px (допустимы ${q.radii.join(', ') || '—'}${q.rareRadii?.length ? '; редко в макете: ' + q.rareRadii.join(', ') : ''}), поле слева/справа ${q.insetX ?? '—'} px, сверху ${q.insetTop ?? '—'} px, между плашками ${q.stackGap ?? '—'} px · ${q.count} плашек${q.weak ? ' (мало примеров в макете — на этой раскладке плашки не проверяются)' : ''}`), '',
    '## Роли текста (кегль/межстрочный/начертание)', ...r.roles.slice(0, 16).map(t => `- ${t.id} ${t.key}${t.name ? ` «${t.name}»` : ''} · ${t.family} · ${t.count} раз, например «${t.sample?.text}»`), '',
    '## Заголовок → текст', ...(r.pairs.length ? r.pairs.map(x => `- ${x.key}: ${x.gap} px (${Math.round(x.share * 100)} % из ${x.count})`) : ['- устойчивых пар нет']), '',
    '## Компоненты', ...r.components.slice(0, 20).map(c => `- ${c.name}: поля ${c.pad.join('/')}, gap ${c.gap ?? '—'}, скругление ${c.radius ?? '—'} (${c.count} экз.)`), '',
    '## Возможные ошибки самого макета', ...(r.mockupIssues.length ? r.mockupIssues.slice(0, 20).map(i => i.type === 'role-near-miss' ? `- роль ${i.key} (${i.count} раз) почти совпадает с ${i.expected}: «${i.sample?.text}»` : `- ${i.comp} (${i.page}, ${i.shot}): ${i.prop} ${i.value} при ${i.expected} у ${i.majority}`) : ['- не найдено'])];
  return L.join('\n') + '\n';
}
export function confirm(run, { drop = [], by = null } = {}) {
  const f = path.join(run, 'design-rules.json'), r = load(f);
  r.status = 'confirmed'; r.confirmedAt = new Date().toISOString(); if (by) r.confirmedBy = by; r.dropped = drop;
  if (drop.length) { r.roles = r.roles.filter(t => !drop.includes(t.id)); for (const k of ['plates', 'pairs', 'stack']) if (drop.includes(k)) r[k === 'stack' ? 'plates' : k] = k === 'pairs' ? [] : k === 'stack' ? { ...r.plates, stackGap: null } : { ...r.plates, radius: null, insetX: null, insetTop: null, radii: [] }; }
  fs.writeFileSync(f, JSON.stringify(r, null, 1)); fs.writeFileSync(path.join(run, 'design-rules.md'), summary(r)); return r;
}

// ---------- проверка сайта правилами ----------
const nearestRole = (roles, e) => {
  const s = px(e.style['font-size']), w = String(e.style['font-weight']), lh = px(e.style['line-height']);
  const same = roles.filter(r => Math.abs(r.size - s) <= 0.5 && r.weight === w);
  const hit = same.find(r => r.lh == null || lh == null || Math.abs(r.lh - lh) <= 0.5); if (hit) return { ok: true, role: hit };
  if (same.length) return { ok: false, type: 'line-height', role: same.sort((a, b) => b.count - a.count)[0] };
  const close = roles.filter(r => Math.abs(r.size - s) <= 2).sort((a, b) => Math.abs(a.size - s) - Math.abs(b.size - s) || b.count - a.count)[0];
  return { ok: false, type: close?.size === s ? 'weight' : 'size', role: close || null };
};
const isChrome = e => /(^|[\s_-])(header|footer|cookie|banner|adfox|advert)/i.test(`${e.cls || ''} ${e.anchor || ''}`) || /(^|>)(header|footer)(>|$|:)/.test(e.path || '');
export function checkSiteDoc(rules, doc, png, figDoc, collect = null) {
  const els = (doc.elements || []).filter(e => e.box && e.style && e.inReviewScope !== false && !isChrome(e)), out = [];
  const conf = rules.status === 'confirmed';
  // 1. типографика вне ролей макета
  const groups = new Map();
  for (const e of els) {
    if (!String(e.text || '').trim() || e.box.width < 2) continue;
    const r = nearestRole(rules.roles, e);
    if (collect) collect.texts.push({ box: B(e.tbox || e.box), role: r.role?.id || null, ok: r.ok, type: r.type || null });
    // роль совпала по размерам, но в макете у неё веб-шрифт, а на сайте его нет в font-family (системный заголовок, mr-7711)
    if (r.ok) { const f = r.role?.family; if (f && !SYSTEMISH.test(f) && !String(e.style['font-family']).toLowerCase().includes(f.toLowerCase())) { const k = `family|${roleKey(e)}|${f}`; const g = groups.get(k) || groups.set(k, { r: { type: 'family', role: r.role }, items: [] }).get(k); g.items.push(e); } continue; }
    // межстрочный у однострочного текста виден, только если что-то сдвигается (решение дизайнера) — не кандидат; дробные отличия < 1.5 px тоже
    if (r.type === 'line-height') { const lh = px(e.style['line-height']), h = (e.tbox || e.box).height; if (!lh || h < lh * 1.6 || Math.abs(lh - r.role.lh) < 1.5) continue; }
    const k = `${r.type}|${roleKey(e)}|${r.role?.key}`; const g = groups.get(k) || groups.set(k, { r, items: [] }).get(k); g.items.push(e);
  }
  for (const { r, items } of groups.values()) {
    const e = items[0], s = e.style, ref = r.role;
    if (r.type === 'family') { out.push({ ruleType: 'family', rule: `роль ${ref.id} ${ref.key} — ${ref.family}`, category: 'typography', items: items.length, sel: e.sel, box: B(e.tbox || e.box), title: `«${String(e.text).slice(0, 30)}»: гарнитура ${String(s['font-family']).split(',')[0]} вместо ${ref.family}`, css: [{ prop: 'font-family', b: s['font-family'], a: ref.family }], ref: ref.sample, severity: 'major' }); continue; }
    out.push({ rule: ref ? `роль ${ref.id} ${ref.key}${ref.name ? ` «${ref.name}»` : ''}` : 'роли макета', category: 'typography', items: items.length, sel: e.sel, box: B(e.tbox || e.box), text: String(e.text).slice(0, 40),
      title: r.type === 'line-height' ? `«${String(e.text).slice(0, 30)}»: межстрочный ${px(s['line-height'])} px вместо ${ref.lh} px` : ref ? `«${String(e.text).slice(0, 30)}»: ${px(s['font-size'])}/${px(s['line-height'])} ${s['font-weight']} — такой роли текста в макете нет, ближайшая ${ref.key}` : `«${String(e.text).slice(0, 30)}»: кегль ${px(s['font-size'])} px — такой роли в макете нет`,
      css: r.type === 'line-height' ? [{ prop: 'line-height', b: s['line-height'], a: `${ref.lh}px` }] : ref ? [{ prop: 'font-size', b: s['font-size'], a: `${ref.size}px` }, { prop: 'line-height', b: s['line-height'], a: `${ref.lh}px` }, { prop: 'font-weight', b: s['font-weight'], a: ref.weight }].filter(c => String(px(c.b) ?? c.b) !== String(px(c.a) ?? c.a)) : [],
      ref: ref?.sample, severity: r.type === 'line-height' && Math.abs(px(s['line-height']) - ref.lh) < 2 ? 'minor' : 'major' });
    // гарнитура: в макете у роли веб-шрифт, а на сайте его нет в стеке
    if (ref?.family && !SYSTEMISH.test(ref.family) && !String(s['font-family']).toLowerCase().includes(ref.family.toLowerCase())) out.push({ rule: `роль ${ref.id} — ${ref.family}`, category: 'typography', items: items.length, sel: e.sel, box: B(e.tbox || e.box), title: `«${String(e.text).slice(0, 30)}»: гарнитура ${String(s['font-family']).split(',')[0]} вместо ${ref.family}`, css: [{ prop: 'font-family', b: s['font-family'], a: ref.family }], ref: ref.sample, severity: 'major' });
  }
  // 2. плашки: скругление и поля по пикселям снимка, стопка
  const p = rules.plates?.byLayout?.[layoutOf(doc.width)] || rules.plates;
  if (p && (p.radius != null || p.insetX != null)) {
    const bgOf = e => { const cands = els.filter(o => o !== e && contains(B(o.box), B(e.box), 0) && (cssRGB(o.style['background-color'])?.a ?? 0) > 0.9).sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height); return cssRGB(cands[0]?.style['background-color'])?.rgb || [240, 240, 240]; };
    const plates = els.filter(e => { const c = cssRGB(e.style['background-color']); return c && c.a > 0.9 && e.box.width >= 200 && e.box.height >= 40 && !/^(img|button|input|textarea|select|video)$/i.test(e.tag || '') && dist(c.rgb, bgOf(e)) >= 6; })
      .filter((e, i, a) => !a.some(o => o !== e && contains(B(o.box), B(e.box), 0) && o.style['background-color'] === e.style['background-color'] && o.box.width * o.box.height > e.box.width * e.box.height));
    const k = png ? png.width / doc.width : 1;
    const measured = plates.map(e => {
      const bx = B(e.box).map(v => Math.round(v * k)), bg = cssRGB(e.style['background-color']).rgb, pbg = bgOf(e), inImg = png && bx[1] + bx[3] <= png.height;
      const rs = inImg ? ['tl', 'tr'].map(c => cornerInsets(png, bx, bg, pbg, c)).map(x => x && fitRadius(x)).filter(x => x != null) : [];
      let rVis = rs.length ? Math.round(Math.max(...rs) / k) : null; const rCss = px(e.style['border-radius']) ?? 0;
      // содержимое у самого угла (картинка, рамка) завышает оценку по пикселям: при допустимом CSS-скруглении верим CSS
      // CSS-скругление допустимо — оценка по пикселям (рамка, картинка у угла) его не отменяет; иначе решает вид (обёртка может скруглять)
      if (p.radii?.some(r => Math.abs(r - rCss) <= 2)) rVis = rCss;
      const vi = inImg ? visibleInsets(png, bx, bg, 2, 30, (Math.max(rVis ?? 0, rCss) + 2) * k) : null;
      return { e, r: rVis ?? rCss, rVis, rCss, inset: vi && Object.fromEntries(Object.entries(vi).map(([a, v]) => [a, Math.round(v / k)])) };
    });
    if (collect) for (const m of measured) collect.plates.push({ box: B(m.e.box), r: m.r, rVis: m.rVis, inset: m.inset, radii: p.radii || [], insetX: p.insetX });
    for (const m of measured) {
      if (p.radii?.length && m.r != null && !p.radii.some(r => Math.abs(r - m.r) <= 2) && m.rVis != null) // без пиксельного подтверждения (ниже снимка, нет контраста) не помечать: скругление может давать обёртка
        out.push({ rule: `плашки макета: скругление ${p.radii.join('/')} px`, category: 'radius', sel: m.e.sel, box: B(m.e.box), text: String(m.e.fullText || '').slice(0, 40), title: `Плашка «${String(m.e.fullText || m.e.sel).slice(0, 30)}»: скругление ${m.r} px вместо ${p.radius} px`, css: [{ prop: 'border-radius', b: `${m.rCss}px`, a: `${p.radius}px` }], ref: p.sample, refKind: 'plate', severity: m.r === 0 ? 'major' : 'minor' });
      const v = m.inset; if (!v || p.insetX == null) continue;
      const side = ['left', 'right'].filter(s => v[s] < p.insetX - 2 && v[s] > 4); // ≤ 4 px — содержимое во всю ширину (обложка, вложенная карточка), не поле
      if (side.length && Math.max(v.left, v.right) < p.insetX * 3) out.push({ rule: `плашки макета: поле ${p.insetX} px`, category: 'spacing', sel: m.e.sel, box: B(m.e.box), title: `Плашка «${String(m.e.fullText || m.e.sel).slice(0, 30)}»: поля ${side.map(s => `${s === 'left' ? 'слева' : 'справа'} ${v[s]}`).join(', ')} px вместо ${p.insetX} px`, css: [{ prop: 'padding', b: [m.e.style['padding-top'], m.e.style['padding-right'], m.e.style['padding-bottom'], m.e.style['padding-left']].join(' '), a: `${p.insetTop ?? p.insetX}px ${p.insetX}px` }], ref: p.sample, refKind: 'plate', severity: p.insetX - Math.min(...side.map(s => v[s])) >= 8 ? 'major' : 'minor' });
      if (v.top > 4 && v.bottom - v.top > 8 && v.top <= (p.insetTop ?? p.insetX) + 4 && v.bottom < 120) out.push({ rule: `плашки макета: поле сверху ${p.insetTop ?? p.insetX} px, снизу так же`, category: 'spacing', sel: m.e.sel, box: B(m.e.box), title: `Плашка «${String(m.e.fullText || m.e.sel).slice(0, 30)}»: снизу ${v.bottom} px при ${v.top} px сверху`, css: [{ prop: 'padding-bottom', b: m.e.style['padding-bottom'], a: '(до видимого поля ' + v.top + ' px)' }], ref: p.sample, refKind: 'plate', severity: 'minor' });
    }
    if (p.stackGap != null) {
      const col = measured.map(m => m.e).sort((a, b) => a.box.y - b.box.y);
      for (let i = 1; i < col.length; i++) { const a = col[i - 1], b = col.slice(i).find(x => Math.abs(x.box.x - a.box.x) < 4 && x.box.y >= a.box.y + a.box.height); if (!b) continue; const g = Math.round(b.box.y - a.box.y - a.box.height); if (g > 0 && g < 120 && Math.abs(g - p.stackGap) > 2)
        out.push({ rule: `плашки макета: между плашками ${p.stackGap} px`, category: 'spacing', sel: b.sel, box: [a.box.x, a.box.y + a.box.height - 20, a.box.width, g + 40], title: `Между плашками ${g} px вместо ${p.stackGap} px`, css: [{ prop: 'margin-top', b: `${g}px`, a: `${p.stackGap}px` }], ref: p.sample, refKind: 'plate', severity: Math.abs(g - p.stackGap) >= 8 ? 'major' : 'minor' }); }
    }
  }
  // 3. заголовок → текст по устойчивым парам макета
  const texts = els.filter(e => String(e.text || '').trim()).sort((a, b) => a.box.y - b.box.y);
  for (const pr of rules.pairs || []) {
    const [ka, kb] = pr.key.split(' → ');
    for (const a of texts.filter(t => roleKey(t) === ka)) {
      const b = texts.find(t => t !== a && roleKey(t) === kb && t.box.y >= a.box.y + a.box.height - 1 && Math.abs(t.box.x - a.box.x) < 2 && t.box.y - a.box.y - a.box.height < 80); if (!b) continue;
      const ta = a.tbox || a.box, tb = b.tbox || b.box, g = Math.round(tb.y - ta.y - ta.height);
      if (Math.abs(g - pr.gap) > 3) out.push({ rule: `пара ${pr.key}: ${pr.gap} px`, category: 'spacing', sel: b.sel, box: [Math.min(ta.x, tb.x), ta.y, Math.max(ta.width, tb.width), tb.y + tb.height - ta.y], title: `«${String(a.text).slice(0, 24)}» → текст: ${g} px вместо ${pr.gap} px`, css: [{ prop: 'margin-top', b: `${g}px`, a: `${pr.gap}px` }], ref: pr.sample, severity: Math.abs(g - pr.gap) >= 8 ? 'major' : 'minor', confirmShot: true });
    }
  }
  return out.map(x => ({ ...x, ruleStatus: conf ? 'confirmed' : 'proposed' }));
}
const loadPNG = f => { try { return PNG.sync.read(fs.readFileSync(f)); } catch { return null; } };
export function check(run, { apply = false } = {}) {
  const rf = path.join(run, 'design-rules.json'); if (!fs.existsSync(rf)) throw Error('Сначала: design-rules.mjs <run> extract и подтверждение дизайнером');
  const rules = load(rf);
  // компоненты макета → классы сайта: сопоставление сразу по всем страницам
  const figDocs = (rules.sources || []).map(s => path.join(run, s)).filter(f => fs.existsSync(f)).map(f => ({ page: path.relative(run, path.dirname(path.dirname(f))) || '.', shot: shotOf(f, 'figma'), data: load(f) }));
  const comps = figmaComponents(figDocs), siteDocs = pagesOf(run).flatMap(pg => pg.site.map(f => ({ page: pg.id, doc: load(f) })));
  const mapping = mapComponents(comps, siteDocs);
  const report = [`# Проверка правилами макета (${rules.status === 'confirmed' ? 'подтверждены' : 'НЕ подтверждены — находки «обсудить»'})`, '', '## Сопоставление компонентов макета и классов сайта (проверить глазами)', ...(mapping.length ? mapping.map(m => `- «${m.comp}» ↔ \`${m.sig}\` — по тексту «${m.example.text}», совпадений ${m.n}`) : ['- не найдено']), ''];
  let total = 0;
  for (const pg of pagesOf(run)) {
    const findings = []; let n = 0;
    const wOf = f => +(shotOf(f, 'page').match(/^\d+/)?.[0] || 0);
    for (const f of [...pg.site].sort((a, b) => wOf(b) - wOf(a))) {
      const shot = shotOf(f, 'page'), doc = load(f), png = loadPNG(f.replace(/\.json$/, '.png'));
      const figFile = path.join(pg.dir, 'figma', `figma-${shot}.json`), fig = fs.existsSync(figFile) ? load(figFile) : null;
      for (const c of [...checkSiteDoc(rules, doc, png, fig), ...componentFindings(comps, mapping, doc).map(x => ({ ...x, ruleStatus: rules.status === 'confirmed' ? 'confirmed' : 'proposed' }))]) {
        const id = `RL-${String(++n).padStart(2, '0')}`;
        const refHere = c.ref && c.ref.page === pg.id && c.ref.shot === shot;
        const ev = { shot, w: doc.width, b: c.box, ...(refHere ? { a: c.ref.box, figmaNode: { id: c.ref.id, name: c.ref.name || '' } } : {}) };
        findings.push({ id, ruleType: c.ruleType, mapping: c.mapping, kind: rules.status === 'confirmed' ? 'bug' : 'improvement', severity: rules.status === 'confirmed' ? c.severity : 'discuss', category: c.category, auto: true, basis: 'mockup-rule', ruleStatus: c.ruleStatus, rule: c.rule,
          referenceStatus: refHere ? 'example' : 'rule-only', title: c.title, short: `По правилу макета (${c.rule}) ${refHere ? 'эталон — слой рядом' : 'эталон — ' + (c.ref ? `${c.ref.page}/${c.ref.shot} «${c.ref.text || c.ref.name || ''}»` : 'сводка правил')}.`,
          why: `Кадра макета для этого места нет или пара не найдена; значение выведено из системы макета (${c.rule}). ${c.items > 1 ? `Таких элементов: ${c.items}. ` : ''}Факт измерен ${c.measure === 'box' ? 'по рамкам элементов (рамка иконки может быть больше рисунка)' : c.category === 'typography' ? 'по стилям' : 'по пикселям снимка'}; CSS — вероятная причина.${c.mapping ? ` Компонент ${c.mapping}.` : ''}${c.confirmShot ? ' Рамки текста сайта и слоя меряются по-разному: проверить по кадру.' : ''}`,
          widths: [doc.width], state: doc.state && doc.state !== 'default' ? doc.state : undefined, selector: c.sel, occurrences: c.items || 1, css: c.css, requiresVisualCheck: true, evidence: [ev] });
      }
    }
    // ошибки самого макета на этой странице
    for (const i of (rules.mockupIssues || []).filter(i => i.page === pg.id && i.type === 'component-near-miss'))
      findings.push({ id: `RL-${String(++n).padStart(2, '0')}`, kind: 'mockup', severity: 'minor', category: i.prop === 'radius' ? 'radius' : 'spacing', auto: true, basis: 'mockup-rule', title: `Макет: ${i.comp} — ${i.prop} ${i.value} px вместо ${i.expected} px`, short: `У ${i.majority} экземпляров «${i.comp}» ${i.prop} ${i.expected} px, у этого ${i.value} px.`, why: 'Почти совпадающее значение у того же компонента — вероятная ошибка макета, а не вариант.', widths: [], evidence: [{ shot: i.shot, a: i.box, figmaNode: { id: i.id, name: i.comp } }] });
    if (!findings.length) continue;
    // повтор одного правила на нескольких ширинах — одна находка
    const merged = [];
    // одна плашка/текст и один тип правила на разных ширинах — одна находка со значениями по ширинам
    const typeOf0 = t => /межстрочный/.test(t) ? 'lh' : /такой роли/.test(t) ? 'role' : /гарнитура/.test(t) ? 'family' : /скругление/.test(t) ? 'radius' : /Между плашками/.test(t) ? 'stack' : /снизу/.test(t) ? 'asym' : /→ текст/.test(t) ? 'pair' : 'inset';
    for (const f of findings) {
      const val = String(f.title).split(': ').slice(1).join(': '), ty = f.ruleType || typeOf0(f.title), key = ty === 'stack' ? `${f.kind}|stack|${f.title}` : `${f.kind}|${f.selector}|${ty}`;
      const same = merged.find(m => m._key === key);
      if (same) { same.widths = [...new Set([...same.widths, ...f.widths])]; same.evidence.push(...f.evidence); same._vals.push(`На ${f.widths[0]} px: ${val}`); }
      else merged.push({ ...f, _key: key, _vals: [`На ${f.widths[0]} px: ${val}`] });
    }
    for (const f of merged) { if (f._vals.length > 1 && f.kind !== 'mockup') f.values = { b: f._vals.join(', '), a: f.rule }; delete f._key; delete f._vals; }
    merged.forEach((f, i) => { f.id = `RL-${String(i + 1).padStart(2, '0')}`; });
    for (const f of merged) if (f.kind === 'mockup') f.widths = [...new Set(f.evidence.map(e => +String(e.shot).split('-')[0]).filter(Number.isFinite))];
    fs.writeFileSync(path.join(pg.dir, 'rules-findings.json'), JSON.stringify({ findings: merged }, null, 1));
    total += merged.length;
    report.push(`## ${pg.id}`, ...merged.map(f => `- ${f.id} [${f.kind}/${f.severity}] ${f.title} · ${f.widths.join('/')} · \`${f.selector || ''}\``), '');
    if (apply) for (const name of ['findings.json', 'findings.auto.json']) {
      const file = path.join(pg.dir, name); if (!fs.existsSync(file)) continue; const d = load(file), have = new Set(d.findings.map(f => f.id));
      // в отчёт — только кадры, которые в нём есть (снимок страницы мог быть снят на ширине без кадра отчёта)
      const shots = new Set((d.meta?.widths || []).map(w => String(w.id)));
      const fit = merged.filter(f => !have.has(f.id)).map(f => { const ev = (f.evidence || []).filter(e => !shots.size || shots.has(String(e.shot))); return ev.length ? { ...f, evidence: ev, widths: [...new Set(ev.map(e => e.w))] } : null; }).filter(Boolean);
      d.findings.push(...fit); fs.writeFileSync(file, JSON.stringify(d, null, 1));
    }
  }
  fs.writeFileSync(path.join(run, 'design-rules-check.md'), report.join('\n') + '\n');
  return { total, rules: rules.status };
}

// ---------- кандидаты в правила продукта ----------
// обобщения находок в правила продукта, которые можно проверять автоматически (template-sweep, check)
const GENERAL = [
  { check: 'plates', test: f => ['radius', 'spacing'].includes(f.category) && /плашк|блок|карточ|шапк|скруглен/i.test(f.title), rule: p => `Плашки контента на всех страницах: скругление ${p.radius ?? '…'} px, поля ${p.inset ?? '…'} px, как у карточек ленты` },
  { check: 'hover-only-actions', test: f => /наведени|hover/i.test(f.title) && /виден|видн|появля|только/i.test(f.title), rule: () => 'Действия (крестик, удалить, меню) видны всегда, а не только при наведении: на касании наведения нет' },
  { check: 'min-target', test: f => /мелк|меньше 24|цель нажатия|слишком мал/i.test(f.title), rule: p => `Цель нажатия не меньше ${p.min ?? 24}×${p.min ?? 24} px` },
  { check: 'no-duplicate-labels', test: f => /дважды|повтор|дублир/i.test(f.title), rule: () => 'Одна и та же метка не выводится дважды в одном ряду' },
  { check: null, test: f => f.category === 'state' && /нет состояния наведени|без наведени|hover-состоян/i.test(f.title), rule: () => 'У кнопок есть состояние наведения (проверка вручную)' },
];
export function learn(run, { plates = null } = {}) {
  const fj = path.join(run, 'findings.json'), dj = path.join(run, 'decisions.json');
  const fs_ = fs.existsSync(fj) ? load(fj).findings : [], dec = fs.existsSync(dj) ? (load(dj).decisions || {}) : {};
  // только вердикт «Баг»: «Не баг» может значить что угодно (данные стенда, отложено, другой спор) — правилом или исключением не становится
  const cand = fs_.filter(f => dec[f.id]?.v === 'bug' && (f.foundBy === 'designer' || ['visual-heuristic', 'mockup-rule'].includes(f.basis) || f.referenceStatus === 'missing'));
  const rf = path.join(run, 'design-rules.json'), pl = plates || (fs.existsSync(rf) ? load(rf).plates : null);
  const params = { radius: pl?.radius ?? null, inset: pl?.insetX ?? null, min: 24 };
  const proposals = [], rest = [];
  for (const f of cand) {
    const gs = GENERAL.filter(g => g.test(f));
    if (!gs.length) { rest.push(f); continue; }
    for (const g of gs) {
    let pr = proposals.find(p => p.check === g.check && p.rule === g.rule(params));
    if (!pr) proposals.push(pr = { id: `PR-${proposals.length + 1}`, rule: g.rule(params), check: g.check, params: g.check === 'plates' ? { radius: params.radius, inset: params.inset } : g.check === 'min-target' ? { min: params.min } : {}, sources: [] });
    pr.sources.push({ run: path.basename(run), finding: f.id, title: f.title, note: dec[f.id]?.note || undefined });
    }
  }
  const json = { schema: 'habr-design-review/rule-candidates@1', createdAt: new Date().toISOString(), status: 'candidate', note: 'В профиль сайта — только после подтверждения владельца: design-rules.mjs <run> adopt --profile <файл> --ids PR-1,PR-2 --by "<имя>"', proposals, unmatched: rest.map(f => ({ finding: f.id, category: f.category, title: f.title })) };
  fs.writeFileSync(path.join(run, 'rule-candidates.json'), JSON.stringify(json, null, 2) + '\n');
  const L = ['# Кандидаты в правила продукта', '', 'Из находок с вердиктом «Баг», у которых нет прямого кадра макета или которые нашёл дизайнер. В профиль сайта (`productRules`) вносятся только после подтверждения владельца навыка: `design-rules.mjs <run> adopt --profile <файл> --ids PR-1,… --by "<имя>"`.', 'Вердикты «Не баг» и «так задумано» сюда не попадают и исключениями не становятся.', '',
    '## Обобщения (можно проверять автоматически)', '', ...proposals.map(p => `- [ ] **${p.id}** ${p.rule}${p.check ? ` · проверка \`${p.check}\`` : ' · вручную'} — из ${p.sources.map(s => s.finding).join(', ')}`), '',
    '## Остальные находки (сформулировать правило вручную или оставить частным случаем)', '', ...rest.map(f => `- [ ] ${f.id} · ${f.category} · ${f.title}${dec[f.id]?.note ? ` — комментарий: ${dec[f.id].note}` : ''}`)];
  fs.writeFileSync(path.join(run, 'rule-candidates.md'), L.join('\n') + '\n');
  return { candidates: cand.length, proposals: proposals.length };
}

// внести подтверждённые владельцем обобщения в профиль сайта (productRules); без --ids ничего не вносится
export function adopt(run, { profile, ids = [], by = null } = {}) {
  if (!profile || !ids.length) throw Error('adopt: нужны --profile <profiles/сайт.json> и --ids PR-1,PR-2 (после подтверждения владельца)');
  const c = load(path.join(run, 'rule-candidates.json')), prof = load(profile);
  const list = prof.productRules ||= [];
  let added = 0;
  for (const id of ids) {
    const p = c.proposals.find(x => x.id === id); if (!p) throw Error(`Нет кандидата ${id}`);
    const same = list.find(r => r.check && r.check === p.check);
    const src = p.sources.map(s => ({ run: s.run, finding: s.finding }));
    if (same) { same.sources = [...(same.sources || []), ...src.filter(s => !(same.sources || []).some(o => o.run === s.run && o.finding === s.finding))]; continue; }
    list.push({ id: `R${list.length + 1}`, rule: p.rule, check: p.check, ...(Object.keys(p.params || {}).length ? { params: p.params } : {}), sources: src, confirmedBy: by || undefined, confirmedAt: new Date().toISOString().slice(0, 10) }); added++;
  }
  fs.writeFileSync(profile, JSON.stringify(prof, null, 2) + '\n');
  return added;
}

if (isMain(import.meta.url)) {
  const [run, cmd] = process.argv.slice(2), opt = k => { const a = process.argv, i = a.indexOf('--' + k); return i < 0 ? undefined : a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true; };
  try {
    if (!run || !cmd) throw Error('usage: design-rules.mjs <run> extract|confirm|check|learn|adopt [--apply] [--drop T3,pairs] [--by имя]');
    if (cmd === 'extract') { const r = extract(run); console.log(`правила: ${r.roles.length} ролей текста, плашки r=${r.plates.radius} поле=${r.plates.insetX} стопка=${r.plates.stackGap}, пар ${r.pairs.length}, возможных ошибок макета ${r.mockupIssues.length} → ${path.join(run, 'design-rules.md')}`); }
    else if (cmd === 'confirm') { const r = confirm(run, { drop: typeof opt('drop') === 'string' ? opt('drop').split(',') : [], by: typeof opt('by') === 'string' ? opt('by') : null }); console.log('status:', r.status); }
    else if (cmd === 'check') { const r = check(run, { apply: !!opt('apply') }); console.log(`находок по правилам: ${r.total} (правила ${r.rules}) → ${path.join(run, 'design-rules-check.md')}`); }
    else if (cmd === 'learn') { const r = learn(run); console.log(`кандидатов: ${r.candidates}, обобщений: ${r.proposals} → ${path.join(run, 'rule-candidates.md')}`); }
    else if (cmd === 'adopt') console.log(`внесено правил продукта: ${adopt(run, { profile: opt('profile'), ids: typeof opt('ids') === 'string' ? opt('ids').split(',') : [], by: typeof opt('by') === 'string' ? opt('by') : null })}`);
    else throw Error('Неизвестная команда ' + cmd);
  } catch (e) { console.error(e.message); process.exit(1); }
}
