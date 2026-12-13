/* ================= ตรวจไฟล์ก่อนส่งโรงพิมพ์ (Preflight) ================= */
// อ่านอย่างเดียว ใช้ผลจาก analyze() + imposePages() ไม่แก้ไขไฟล์เลย
// ผลแต่ละข้อ: { st: 'ok' | 'warn' | 'bad' | 'info', title, detail, pages: [เลขหน้าเริ่ม 1], go: { tab, label } }

const PF_PROFILES = {
  offset: { label: 'โรงพิมพ์ออฟเซ็ต (CMYK)', okDpi: 250, badDpi: 150, cmyk: true, bleed: true },
  digital: { label: 'ร้านพิมพ์ดิจิทัล / ถ่ายเอกสาร', okDpi: 200, badDpi: 120, cmyk: false, bleed: false }
};
const PF = (() => {
  // จำค่าที่เลือกไว้ในเครื่อง (ถ้าเบราว์เซอร์อนุญาต)
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('pdfthai.preflight') || '{}'); } catch { }
  return { profile: PF_PROFILES[saved.profile] ? saved.profile : 'offset', bleedMM: [2, 3, 5].includes(saved.bleedMM) ? saved.bleedMM : 3 };
})();
function pfSave() { try { localStorage.setItem('pdfthai.preflight', JSON.stringify(PF)); } catch { } }

/** แบ่งเลขหน้า (เริ่ม 1) เป็นช่วงต่อเนื่อง [[1,3],[7,7]] */
function pageRangeList(list) {
  const a = [...new Set(list)].sort((x, y) => x - y), out = [];
  for (let i = 0; i < a.length; i++) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push([a[i], a[j]]); i = j; }
  return out;
}
/** ข้อความช่วงหน้า เช่น "1–3, 7" หรือ "ทุกหน้า" */
function pageRanges(list) {
  const r = pageRangeList(list);
  if (S.pj && r.length === 1 && r[0][0] === 1 && r[0][1] === S.pj.numPages && S.pj.numPages > 1) return 'ทุกหน้า';
  return r.map(([a, b]) => a === b ? String(a) : `${a}–${b}`).join(', ');
}

function preflight(A) {
  const P = PF_PROFILES[PF.profile], R = [];
  const add = (st, title, detail, pages, go) => R.push({ st, title, detail, pages: pages || [], go });
  const pagesOf = pred => A.pages.filter(pred).map(p => p.i + 1);

  // 1) ฟอนต์
  const fonts = [...A.fonts.values()];
  const notEmb = fonts.filter(f => !f.embedded && !f.std14), std = fonts.filter(f => f.std14);
  const fpages = list => list.flatMap(f => [...f.pages].map(x => x + 1));
  if (notEmb.length) add('bad', `ฟอนต์ไม่ได้ฝัง ${notEmb.length} ตัว`,
    `${notEmb.slice(0, 5).map(f => f.name).join(', ')}${notEmb.length > 5 ? '…' : ''} — เครื่องที่โรงพิมพ์จะใช้ฟอนต์อื่นแทน${notEmb.some(f => f.thai) ? ' ฟอนต์ไทยจะเพี้ยนชัดเจน สระ/วรรณยุกต์ลอยหรือซ้อน' : ' ระยะและหน้าตาตัวอักษรเปลี่ยน'} แก้โดย export PDF ใหม่จากโปรแกรมต้นทางและเลือกฝังฟอนต์ (Embed fonts)`, fpages(notEmb));
  if (std.length) add('warn', `ใช้ฟอนต์มาตรฐาน PDF ที่ไม่ได้ฝัง ${std.length} ตัว`,
    `${std.map(f => f.name).join(', ')} — โปรแกรมทั่วไปแสดงได้ แต่โรงพิมพ์บางแห่งกำหนดให้ฝังทุกฟอนต์`, fpages(std));
  if (!notEmb.length && !std.length) add('ok', fonts.length ? `ฝังฟอนต์ครบทั้ง ${fonts.length} ตัว` : 'ไม่มีฟอนต์ในไฟล์ (ข้อความเป็นภาพหรือเส้น)', '');

  // 2) ความละเอียดภาพ (ข้ามภาพ 1 บิต เช่นลายเส้น/มาสก์ ซึ่งใช้เกณฑ์ต่างกัน)
  const used = [...A.images.values()].filter(r => r.uses.length && r.meta.bpc > 1 && !r.meta.imageMask);
  const minDpi = r => Math.min(...r.uses.map(u => u.dpi).filter(Boolean));
  const low = used.filter(r => minDpi(r) < P.badDpi), mid = used.filter(r => { const d = minDpi(r); return d >= P.badDpi && d < P.okDpi; });
  const imgPages = list => list.flatMap(r => r.uses.map(u => u.page + 1));
  const dpiTxt = list => [...new Set(list.map(r => Math.round(minDpi(r))))].sort((a, b) => a - b).slice(0, 4).map(d => d + ' dpi').join(', ');
  if (low.length) add('bad', `ภาพความละเอียดต่ำมาก ${low.length} ภาพ (ต่ำกว่า ${P.badDpi} dpi)`,
    `ต่ำสุด ${dpiTxt(low)} — พิมพ์ออกมาจะแตกเป็นเม็ดหรือเบลอ ควรเปลี่ยนเป็นภาพต้นฉบับที่ใหญ่ขึ้น หรือย่อขนาดภาพบนหน้าลง`, imgPages(low));
  if (mid.length) add('warn', `ภาพความละเอียดปานกลาง ${mid.length} ภาพ (${P.badDpi}–${P.okDpi - 1} dpi)`,
    `${dpiTxt(mid)} — พิมพ์ได้แต่ไม่คมเต็มที่ งานพิมพ์คุณภาพควรได้ ${P.okDpi}–300 dpi ขึ้นไป`, imgPages(mid));
  if (!low.length && !mid.length) add('ok', used.length ? `ภาพทั้ง ${used.length} ภาพละเอียดพอ (≥ ${P.okDpi} dpi)` : 'ไม่มีภาพถ่าย/ภาพสีในไฟล์', '');

  // 3) ระบบสี
  const rgbPages = pagesOf(p => p.fams.has('RGB'));
  const rgbImgs = used.filter(r => r.meta.cs.fam === 'RGB');
  if (rgbPages.length) {
    if (P.cmyk) add('warn', `ใช้สี RGB ${rgbPages.length} หน้า${rgbImgs.length ? ` (ภาพ RGB ${rgbImgs.length} ภาพ)` : ''}`,
      `โรงพิมพ์ต้องแปลงเป็น CMYK สีสด เช่น เขียว/ฟ้า/ส้มสะท้อนแสง จะหม่นลงจากที่เห็นบนจอ ถ้าต้องการคุมสีเอง ให้ export เป็น CMYK หรือ PDF/X จากโปรแกรมต้นทาง หรือสอบถามโรงพิมพ์ว่ารับไฟล์ RGB ไหม`, rgbPages);
    else add('ok', 'ระบบสี RGB ใช้ได้กับเครื่องพิมพ์ดิจิทัล', 'เครื่องพิมพ์จะแปลงสีให้เอง สีอาจต่างจากจอเล็กน้อย');
  } else if (A.fams.size) add('ok', `ระบบสี: ${colorSummary(A)}`, '');
  if (A.spots.size) add('info', `มีสีพิเศษ (Spot) ${A.spots.size} สี`,
    `${[...A.spots].join(', ')} — ถ้าไม่ได้ตั้งใจพิมพ์สีพิเศษ ให้แจ้งโรงพิมพ์แปลงเป็น CMYK ไม่งั้นอาจถูกคิดเป็นเพลตเพิ่ม`);
  if (A.doc.pdfx) add('ok', `เป็นไฟล์มาตรฐาน ${A.doc.pdfx}`, 'มาตรฐานสำหรับส่งงานพิมพ์');

  // 4) ระยะตัดตก
  if (S.doc) {
    const want = PF.bleedMM, info = imposePages(S.doc);
    const noTrim = [], short = [];
    info.forEach((x, i) => { if (!A.pages[i].hasTrim) noTrim.push(i + 1); else if (mm(x.bleed) < want - 0.1) short.push({ p: i + 1, b: mm(x.bleed) }); });
    const st = P.bleed ? 'warn' : 'info';
    const how = 'ถ้างานมีพื้นสีหรือภาพชนขอบกระดาษ ต้องเผื่อเนื้องานเลยเส้นตัดออกไป ไม่งั้นตัดแล้วอาจเห็นขอบขาว ถ้าขอบงานเป็นสีขาวอยู่แล้ว ข้ามข้อนี้ได้';
    const go = { tab: 'impose', label: 'เพิ่มระยะตัดตกในแท็บจัดหน้าพิมพ์' };
    if (noTrim.length === A.pages.length) add(st, 'ไม่ได้กำหนดเส้นตัดและระยะตัดตก', `${how} (ควรเผื่อ ${want} มม.)`, [], go);
    else {
      if (noTrim.length) add(st, `${noTrim.length} หน้าไม่ได้กำหนดเส้นตัด`, how, noTrim, go);
      if (short.length) add(st, `ระยะตัดตกไม่ถึง ${want} มม. ${short.length} หน้า`, (short.every(s => s.b < 0.05) ? 'มีเส้นตัด (TrimBox) แต่เนื้องานไม่ได้เลยเส้นตัดออกไป' : `มีเพียง ${[...new Set(short.map(s => fmtMM(s.b)))].slice(0, 3).join(', ')} มม.`) + ` — ${how}`, short.map(s => s.p), go);
      if (!noTrim.length && !short.length) add('ok', `มีระยะตัดตกครบ ${want} มม. ทุกหน้า`, 'กำหนด TrimBox และเนื้องานเลยเส้นตัดไว้แล้ว');
    }
  }

  // 5) ขนาดหน้า
  const sizes = new Map();
  for (const p of A.pages) { const k = `${Math.round(mm(Math.min(p.w, p.h)))}×${Math.round(mm(Math.max(p.w, p.h)))}`; if (!sizes.has(k)) sizes.set(k, []); sizes.get(k).push(p.i + 1); }
  if (sizes.size > 1) {
    const list = [...sizes.entries()].sort((a, b) => b[1].length - a[1].length);
    add('warn', `ขนาดหน้าไม่เท่ากัน ${sizes.size} แบบ`, list.slice(0, 4).map(([k, pg]) => `${k} มม. (${pg.length} หน้า)`).join(' · ') + ' — ตรวจว่าตั้งใจหรือไม่ หน้าที่ขนาดต่างอาจถูกย่อ/ขยายตอนพิมพ์',
      list.slice(1).flatMap(([, pg]) => pg));
  } else if (A.pages.length) {
    const p = A.pages[0]; add('ok', `ทุกหน้าขนาดเดียวกัน ${paperName(p.w, p.h) || ''} ${fmtMM(mm(p.w))} × ${fmtMM(mm(p.h))} มม.`.replace('  ', ' '), '');
  }

  // 6) อื่น ๆ ที่โรงพิมพ์มักถาม
  if (S.doc && P.cmyk) {
    const tp = S.doc.getPages().map((pg, i) => nameOf(dget(dget(pg.node, 'Group'), 'S')) === 'Transparency' ? i + 1 : 0).filter(Boolean);
    if (tp.length) add('info', `มีความโปร่งใส (transparency) ${tp.length} หน้า`, 'เครื่อง RIP รุ่นเก่าบางรุ่นอาจพิมพ์เงา/ภาพจางเพี้ยน ถ้าโรงพิมพ์ขอไฟล์แบบ flatten ให้ export เป็น PDF/X-1a จากโปรแกรมต้นทาง', tp);
  }
  if (S.doc) {
    const an = imposePages(S.doc).map((x, i) => x.annots ? i + 1 : 0).filter(Boolean);
    if (an.length) add('info', `มีคอมเมนต์ / ลิงก์ / annotation ใน ${an.length} หน้า`, 'คอมเมนต์และไฮไลต์อาจถูกพิมพ์ติดไปด้วยหรือหายไป ขึ้นกับโปรแกรมของโรงพิมพ์ ควรลบที่ไม่ต้องการออกก่อนส่ง', an);
  }
  if (A.doc.fields) add('info', `มีช่องฟอร์ม ${A.doc.fields} ช่อง`, 'ข้อความที่กรอกในฟอร์มอาจไม่ถูกพิมพ์ในเครื่องของโรงพิมพ์ ถ้ากรอกแล้วควรพิมพ์เป็น PDF ใหม่ (flatten) ก่อนส่ง');
  if (A.doc.layers) add('info', `มีเลเยอร์ ${A.doc.layers} ชั้น`, 'เลเยอร์ที่ซ่อนไว้อาจถูกพิมพ์ออกมาในบางโปรแกรม ตรวจให้แน่ใจว่าเปิด/ปิดเลเยอร์ถูกต้อง');
  if (A.doc.encrypted) add('warn', 'ไฟล์ถูกล็อก/เข้ารหัส', 'โรงพิมพ์อาจเปิดหรือจัดหน้าไม่ได้ ควรส่งไฟล์ที่ไม่ล็อก');
  return R;
}

const PF_ICON = { ok: 'circle-check', warn: 'triangle-exclamation', bad: 'circle-xmark', info: 'circle-info' };
const PF_ORDER = { bad: 0, warn: 1, info: 2, ok: 3 };

/** ลิงก์เลขหน้าเป็นช่วง (คลิกแล้วเปิดหน้าแรกของช่วงในหน้าจออ่าน) */
function pfPageLinks(pages) {
  if (!pages.length) return null;
  const all = pageRanges(pages) === 'ทุกหน้า', r = pageRangeList(pages), MAX = 10;
  const link = ([a, b]) => h('button', { class: 'linkbtn pf-pg', type: 'button', title: `เปิดหน้า ${a} ในหน้าจออ่าน`, onclick: () => pfGoPage(a) }, a === b ? String(a) : `${a}–${b}`);
  return [h('span', { class: 'muted' }, all ? 'ทุกหน้า' : `${new Set(pages).size > 1 ? new Set(pages).size + ' หน้า' : 'หน้า'}:`),
    all ? null : r.slice(0, MAX).map(link), r.length > MAX ? h('span', { class: 'muted' }, `… และอีก ${r.length - MAX} ช่วง`) : null];
}
/** ไปหน้าที่ระบุในหน้าจออ่าน */
function pfGoPage(n) { RV.cur = n; S.tab = 'read'; renderAll(); }

function preflightPanel(A) {
  const panel = h('section', { class: 'panel pf', id: 'pfPanel' });
  const draw = () => {
    const R = preflight(A).sort((a, b) => PF_ORDER[a.st] - PF_ORDER[b.st]);
    const nBad = R.filter(r => r.st === 'bad').length, nWarn = R.filter(r => r.st === 'warn').length;
    const verdict = nBad ? { st: 'bad', t: `ต้องแก้ก่อนส่ง ${nBad} ข้อ${nWarn ? ` · ควรตรวจ ${nWarn} ข้อ` : ''}` }
      : nWarn ? { st: 'warn', t: `ส่งได้ แต่ควรตรวจ ${nWarn} ข้อ` } : { st: 'ok', t: 'พร้อมส่งโรงพิมพ์' };
    const sel = (id, label, opts, val, on) => h('label', { class: 'field' }, h('span', null, label),
      h('select', { id, onchange: e => { on(e.target.value); pfSave(); draw(); } }, opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(val) }, t))));
    panel.textContent = '';
    panel.append(
      h('div', { class: 'panel-head' }, h('h2', null, ic('clipboard-check'), 'ตรวจไฟล์ก่อนส่งโรงพิมพ์'),
        h('small', { class: 'muted' }, 'ตรวจอย่างเดียว ไม่แก้ไขไฟล์')),
      h('div', { class: 'row pf-opts' },
        sel('pfProfile', 'ส่งพิมพ์ที่', Object.entries(PF_PROFILES).map(([k, p]) => [k, p.label]), PF.profile, v => PF.profile = v),
        sel('pfBleed', 'ระยะตัดตกที่ต้องการ', [[2, '2 มม.'], [3, '3 มม. (ทั่วไป)'], [5, '5 มม.']], PF.bleedMM, v => PF.bleedMM = +v)),
      h('div', { class: 'pf-verdict ' + verdict.st }, ic(PF_ICON[verdict.st]), h('b', null, verdict.t),
        S.libError ? h('small', null, ' (อ่านโครงสร้างไฟล์ได้ไม่ครบ ผลตรวจอาจไม่ครบ)') : null),
      h('ul', { class: 'pf-list' }, R.map(r => h('li', { class: 'pf-item ' + r.st },
        h('span', { class: 'pf-ic' }, ic(PF_ICON[r.st])),
        h('div', null,
          h('b', null, r.title),
          r.detail ? h('div', { class: 'muted' }, r.detail) : null,
          r.pages.length || r.go ? h('div', { class: 'pf-acts' }, pfPageLinks(r.pages),
            r.go ? h('button', { class: 'btn sm', type: 'button', onclick: () => { S.tab = r.go.tab; renderAll(); } }, ic('arrow-right'), r.go.label) : null) : null)))),
      h('div', { class: 'row' }, h('button', { class: 'btn sm', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(preflightText(A, R, verdict)); toast('คัดลอกผลตรวจแล้ว ส่งให้โรงพิมพ์หรือเก็บไว้ได้'); } catch { toast('คัดลอกไม่ได้ในหน้านี้'); } } }, ic('copy'), 'คัดลอกผลตรวจ')));
  };
  draw();
  return panel;
}

function preflightText(A, R, verdict) {
  const mark = { ok: '✓', warn: '!', bad: '✗', info: 'i' };
  return [`ผลตรวจก่อนส่งพิมพ์: ${S.name}`, `เกณฑ์: ${PF_PROFILES[PF.profile].label} · ระยะตัดตก ${PF.bleedMM} มม.`, `สรุป: ${verdict.t}`, '',
    ...R.map(r => `[${mark[r.st]}] ${r.title}${r.pages.length ? ` (หน้า ${pageRanges(r.pages)})` : ''}${r.detail ? '\n    ' + r.detail : ''}`)].join('\n');
}
