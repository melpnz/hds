// Правила компонентов макета на сайте: экземпляр компонента находится на сайте по тексту внутри и размеру,
// класс найденного элемента связывается с компонентом, и все элементы этого класса (в том числе на страницах и в состояниях
// без кадра макета) сверяются с эталоном компонента: поля до содержимого, высота, скругление, размер иконки, зазоры
// иконка → текст → стрелка. Повод — mr-7711: чипы и выпадающие кнопки с полями 13/8, 11/7 px дизайнер находил вручную.
import { layoutOf } from './design-rules.mjs';

const norm = t => String(t || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const B = b => [b.x, b.y, b.width, b.height];
const inside = (o, i, t = 1) => i[0] >= o[0] - t && i[1] >= o[1] - t && i[0] + i[2] <= o[0] + o[2] + t && i[1] + i[3] <= o[1] + o[3] + t;
const mode = a => { const c = new Map(); for (const x of a) if (x != null) c.set(x, (c.get(x) || 0) + 1); return [...c].sort((p, q) => q[1] - p[1])[0]?.[0] ?? null; };
const ICON = /icon|avatar|logo|arrow|chevron|close|cross|img|image|favicon/i;
// у компонента-контрола есть собственный вид: фон, рамка, скругление или поля; иначе это просто текст, а не чип/кнопка
const figVisual = st => !!st && ((st['background-color'] && !/^#\w{6}00$/i.test(st['background-color'])) || parseFloat(st['border-radius']) > 0 || Object.keys(st).some(k => /^border-.*width$/.test(k) && parseFloat(st[k]) > 0) || ['padding-left', 'padding-right'].some(k => parseFloat(st[k]) > 0));
const siteVisual = st => { const bg = String(st['background-color'] || ''); return (bg && !/rgba\(.*,\s*0\)$/.test(bg) && bg !== 'transparent') || parseFloat(st['border-radius']) > 0 || ['top', 'right', 'bottom', 'left'].some(k => parseFloat(st[`border-${k}-width`]) > 0) || parseFloat(st['padding-left']) > 0 || parseFloat(st['padding-right']) > 0; };
const INTERACTIVE = e => /^(button|a|label|select)$/i.test(e.tag || '') ? 1 : 0;
const CHROME = e => /(^|[\s_-])(header|footer|sponsor|banner|adfox)/i.test(`${e.cls || ''} ${e.anchor || ''} ${e.sel || ''}`) || /(^|>)(header|footer)(>|$|:)/.test(e.path || '');

// содержимое контейнера: тексты и иконки, разложенные слева направо в одной строке
function layout(boxes, outer) {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map(b => b.box[0])), y0 = Math.min(...boxes.map(b => b.box[1])), x1 = Math.max(...boxes.map(b => b.box[0] + b.box[2])), y1 = Math.max(...boxes.map(b => b.box[1] + b.box[3]));
  const row = [...boxes].sort((a, b) => a.box[0] - b.box[0]), gaps = {};
  for (let i = 1; i < row.length; i++) { const a = row[i - 1], b = row[i]; if (Math.abs((a.box[1] + a.box[3] / 2) - (b.box[1] + b.box[3] / 2)) > 6) continue; const g = Math.round(b.box[0] - a.box[0] - a.box[2]); if (g >= 0 && g < 40) gaps[`${a.kind}→${b.kind}`] ??= g; }
  const icon = row.find(b => b.kind === 'icon');
  // схема содержимого: последовательность «иконка/текст» без повторов подряд (иконка+текст, текст+стрелка, иконка+текст+крестик)
  const pattern = row.map(b => b.kind).filter((k, i, a) => k !== a[i - 1]).join('+');
  return { inset: { top: Math.round(y0 - outer[1]), right: Math.round(outer[0] + outer[2] - x1), bottom: Math.round(outer[1] + outer[3] - y1), left: Math.round(x0 - outer[0]) }, gaps, icon: icon ? Math.round(Math.max(icon.box[2], icon.box[3])) : null, first: row[0].kind, pattern };
}

export function figmaComponents(figDocs) {
  const out = [];
  for (const d of figDocs) {
    const els = d.data.elements || [], fw = d.data.frame?.w;
    for (const e of els) {
      if (e.kind !== 'box' || !e.inst?.compId || e.box.width > 400 || e.box.height > 56 || e.box.height < 12 || !figVisual(e.style)) continue; // компактный контрол: чип, кнопка, тег, вкладка
      const desc = els.filter(k => k !== e && (k.ancestorIds || []).includes(e.id) && k.box.width > 0);
      const content = desc.filter(k => (k.kind === 'text' && String(k.text || '').trim()) || (k.kind === 'box' && k.box.width <= 40 && k.box.height <= 40 && ICON.test(`${k.name} ${k.comp || ''}`) && !desc.some(o => o !== k && (o.ancestorIds || []).includes(k.id) && o.kind === 'box' && ICON.test(`${o.name} ${o.comp || ''}`) && o.box.width >= k.box.width - 1)))
        .map(k => ({ kind: k.kind === 'text' ? 'text' : 'icon', box: B(k.box), text: k.text }));
      // вложенные иконки: оставить внешнюю рамку иконки, а не её векторы
      const top = content.filter(c => c.kind === 'text' || !content.some(o => o !== c && o.kind === 'icon' && inside(o.box, c.box, 0) && o.box[2] * o.box[3] > c.box[2] * c.box[3]));
      const texts = top.filter(c => c.kind === 'text' && norm(c.text).length >= 2 && norm(c.text).length <= 40);
      if (!texts.length) continue;
      const lay = layout(top, B(e.box)); if (!lay) continue;
      out.push({ compKey: e.inst.compId, comp: e.inst.name || e.comp || e.name, page: d.page, shot: d.shot, layout: layoutOf(fw), id: e.id, box: B(e.box), h: Math.round(e.box.height), radius: parseFloat(e.style?.['border-radius']) || 0, texts: texts.map(t => norm(t.text)), ...lay });
    }
  }
  return out;
}

const sigOf = e => { const cls = String(e.cls || '').split(/\s+/).filter(c => c && !/^(is-|has-|active|selected|disabled)/.test(c) && !/\d{3,}/.test(c)); return cls.length ? `${e.tag}.${cls.slice(0, 2).join('.')}` : null; };
const siteContent = (els, outer) => els.filter(o => inside(outer, B(o.box), 0) && o.box.width > 0 && ((String(o.text || '').trim() && !/^(svg|img)$/i.test(o.tag || '')) || (/^(svg|img)$/i.test(o.tag || '') && o.box.width <= 40 && o.box.height <= 40)))
  .map(o => ({ kind: /^(svg|img)$/i.test(o.tag || '') ? 'icon' : 'text', box: B(o.tbox || o.box), sel: o.sel }))
  .filter((c, i, a) => !a.some((o, j) => j !== i && o.kind === c.kind && inside(o.box, c.box, 0) && o.box[2] * o.box[3] > c.box[2] * c.box[3]));

// сопоставить компоненты макета классам сайта по тексту внутри и размеру
export function mapComponents(comps, siteDocs) {
  const votes = new Map();
  for (const { doc } of siteDocs) {
    const els = (doc.elements || []).filter(e => e.box && e.style && !CHROME(e)), byText = new Map();
    for (const e of els) { const t = norm(e.text); if (t.length >= 2 && t.length <= 40) (byText.get(t) || byText.set(t, []).get(t)).push(e); }
    for (const c of comps.filter(c => c.layout === layoutOf(doc.width))) for (const t of c.texts) for (const te of byText.get(t) || []) {
      const cont = els.filter(o => inside(B(o.box), B(te.box), 1) && o.box.width >= c.box[2] * 0.65 && o.box.width <= c.box[2] * 1.5 && o.box.height >= c.box[3] * 0.6 && o.box.height <= c.box[3] * 1.6 && siteVisual(o.style))
        .sort((a, b) => (INTERACTIVE(b) - INTERACTIVE(a)) || (a.box.width * a.box.height - b.box.width * b.box.height))[0]; // кнопка/ссылка важнее внутренней обёртки текста
      const sig = cont && sigOf(cont); if (!sig) continue;
      const k = `${c.compKey}|${sig}`; const v = votes.get(k) || votes.set(k, { compKey: c.compKey, comp: c.comp, sig, n: 0, example: { text: t, sel: cont.sel } }).get(k); v.n++;
    }
  }
  // класс — компонентам, за которые он голосовал; первый — с наибольшим числом совпадений. Варианты одного класса
  // (иконка в начале / стрелка в конце) сверяются потом с эталоном той же схемы содержимого
  const bySig = new Map(); for (const v of votes.values()) (bySig.get(v.sig) || bySig.set(v.sig, []).get(v.sig)).push(v);
  return [...bySig.values()].map(list => { list.sort((a, b) => b.n - a.n); return { ...list[0], compKeys: list.map(v => v.compKey), n: list.reduce((t, v) => t + v.n, 0) }; });
}

const mk = refs => {
  const gapKeys = [...new Set(refs.flatMap(r => Object.keys(r.gaps)))];
  return { left: mode(refs.map(r => r.inset.left)), right: mode(refs.map(r => r.inset.right)), h: mode(refs.map(r => r.h)), radius: mode(refs.map(r => r.radius)), icon: mode(refs.map(r => r.icon)), gaps: Object.fromEntries(gapKeys.map(k => [k, mode(refs.map(r => r.gaps[k]))])), sample: refs[0] };
};

export function componentFindings(comps, mapping, doc) {
  const out = [], els = (doc.elements || []).filter(e => e.box && e.style && !CHROME(e)), lay = layoutOf(doc.width);
  for (const m of mapping) {
    const keys = m.compKeys || [m.compKey], [tag, ...cls] = m.sig.split('.');
    const items = els.filter(e => e.tag === tag && cls.every(c => String(e.cls || '').split(/\s+/).includes(c)) && e.box.width <= 400 && e.box.height <= 64);
    const diffs = new Map(); // свойство|схема → [{e, b, a, sample}]
    const add = (prop, e, b, a, sample, pattern) => { const k = `${prop}|${pattern}`; (diffs.get(k) || diffs.set(k, []).get(k)).push({ e, b, a, sample, prop, pattern }); };
    const wantCache = new Map(), counted = new Map();
    for (const e of items) {
      const content = siteContent(els, B(e.box)), l = layout(content, B(e.box)); if (!l) continue;
      // эталон — экземпляры сопоставленных компонентов с той же схемой содержимого, сначала на той же ширине
      let want = wantCache.get(l.pattern);
      if (want === undefined) {
        for (const key of keys) { const same = comps.filter(c => c.compKey === key && c.pattern === l.pattern); const refs = same.filter(c => c.layout === lay).length ? same.filter(c => c.layout === lay) : same; if (refs.length) { want = mk(refs); break; } }
        wantCache.set(l.pattern, want ??= null);
      }
      const P = l.pattern, kinds = P.split('+');
      if (!want) {
        // схемы целиком в макете нет (иконка + текст + стрелка при эталонах «иконка + текст» и «текст + стрелка»):
        // край с иконкой сверяется с эталоном, который начинается (заканчивается) так же
        const pool = comps.filter(c => keys.includes(c.compKey)), at = c => c.layout === lay;
        const L = pool.filter(c => c.first === kinds[0]), R = pool.filter(c => c.pattern.split('+').at(-1) === kinds.at(-1));
        const pick = a => (a.some(at) ? a.filter(at) : a);
        if (!L.length && !R.length) continue; // сравнивать не с чем
        counted.set(P, (counted.get(P) || 0) + 1);
        if (L.length) { const w = mk(pick(L)); if (w.left != null && Math.abs(l.inset.left - w.left) > 2) add('поле слева', e, l.inset.left, w.left, w.sample, P); }
        if (R.length) { const w = mk(pick(R)); if (w.right != null && Math.abs(l.inset.right - w.right) > 2) add('поле справа', e, l.inset.right, w.right, w.sample, P); }
        continue;
      }
      counted.set(P, (counted.get(P) || 0) + 1);
      const sample = want.sample;
      if (want.left != null && Math.abs(l.inset.left - want.left) > 2) add('поле слева', e, l.inset.left, want.left, sample, P);
      if (want.right != null && Math.abs(l.inset.right - want.right) > 2) add('поле справа', e, l.inset.right, want.right, sample, P);
      if (want.h != null && Math.abs(e.box.height - want.h) > 2) add('высота', e, Math.round(e.box.height), want.h, sample, P);
      const r = parseFloat(e.style['border-radius']) || 0; if (want.radius != null && Math.abs(r - want.radius) > 1 && !(want.radius >= want.h / 2 && r >= e.box.height / 2)) add('скругление', e, r, want.radius, sample, P);
      if (want.icon != null && l.icon != null && Math.abs(l.icon - want.icon) > 2) add('иконка', e, l.icon, want.icon, sample, P);
      for (const [k, g] of Object.entries(want.gaps)) if (g != null && l.gaps[k] != null && Math.abs(l.gaps[k] - g) > 2) add(`зазор ${k.replace(/icon/g, 'иконка').replace(/text/g, 'текст')}`, e, l.gaps[k], g, sample, P);
    }
    for (const list of diffs.values()) {
      const { prop, sample, pattern } = list[0];
      if (list.length < Math.max(1, (counted.get(pattern) || 0) * 0.3)) continue; // единичное отличие при массе верных — скорее данные
      const vals = [...new Set(list.map(x => x.b))].slice(0, 4).join('/'), e = list[0].e;
      const cssProp = { 'поле слева': 'padding-left', 'поле справа': 'padding-right', 'высота': 'height', 'скругление': 'border-radius', 'иконка': 'width' }[prop] || 'gap';
      // поле меряется от рамки до содержимого; в CSS — текущий padding и он же с поправкой на разницу (у иконки бывает своя рамка)
      const cur = parseFloat(e.style[cssProp] ?? e.style.gap), fixTo = Number.isFinite(cur) && /^padding|^gap/.test(cssProp) ? Math.max(0, cur - (list[0].b - list[0].a)) : list[0].a;
      const css = [{ prop: cssProp, b: Number.isFinite(cur) ? `${cur}px` : `${list[0].b}px`, a: `${fixTo}px` }];
      out.push({ ruleType: `comp-${prop}-${pattern}`, rule: `компонент «${sample.comp}»: ${prop} ${list[0].a} px`, category: /поле|зазор/.test(prop) ? 'spacing' : prop === 'скругление' ? 'radius' : 'size', items: list.length, sel: m.sig.replace(/^(\w+)\./, '$1.'), box: B(e.box),
        title: `${sample.comp} (${m.sig}${pattern.includes('+') ? `, ${pattern.replace(/icon/g, 'иконка').replace(/text/g, 'текст')}` : ''}): ${prop} ${vals} px вместо ${list[0].a} px`, css, measure: 'box', ref: { page: sample.page, shot: sample.shot, id: sample.id, name: sample.comp, box: sample.box, text: sample.texts[0] }, severity: Math.abs(list[0].b - list[0].a) >= 4 ? 'major' : 'minor',
        mapping: `сопоставлено по тексту «${m.example.text}» (${m.n} совп.)` });
    }
  }
  return out;
}
