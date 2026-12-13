/* ================= โปรแกรมอ่าน PDF ================= */
const RV = { mode: 'width', scale: 1, rot: 0, cur: 1, side: window.innerWidth > 800, sideTab: 'thumbs', sizes: [], ver: -1, tasks: new Map(), rendered: new Set(), texts: [], textVer: -1 };
const SR = { q: '', hits: [], idx: -1, ver: -1, running: false };
// รหัสอักษรไทยแบบเก่า (PUA ของฟอนต์ไทยรุ่นเก่า) → อักษรไทยมาตรฐาน ใช้ตอนค้นหาและคัดลอก
const THAI_PUA = { 0xF700: 0x0E10, 0xF701: 0x0E34, 0xF702: 0x0E35, 0xF703: 0x0E36, 0xF704: 0x0E37, 0xF705: 0x0E48, 0xF706: 0x0E49, 0xF707: 0x0E4A, 0xF708: 0x0E4B, 0xF709: 0x0E4C, 0xF70A: 0x0E48, 0xF70B: 0x0E49, 0xF70C: 0x0E4A, 0xF70D: 0x0E4B, 0xF70E: 0x0E4C, 0xF70F: 0x0E0D, 0xF710: 0x0E31, 0xF711: 0x0E47, 0xF712: 0x0E47, 0xF713: 0x0E48, 0xF714: 0x0E49, 0xF715: 0x0E4A, 0xF716: 0x0E4B, 0xF717: 0x0E4C, 0xF718: 0x0E38, 0xF719: 0x0E39, 0xF71A: 0x0E3A };
const fixThai = s => s.replace(/[-]/g, ch => String.fromCharCode(THAI_PUA[ch.charCodeAt(0)] || ch.charCodeAt(0)));
const normQ = s => fixThai(s).toLowerCase();
const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];

async function readerSizes() {
  if (RV.ver === S.version && RV.sizes.length === S.pj.numPages) return;
  RV.sizes = []; RV.rendered.clear(); RV.texts = [];
  const n = S.pj.numPages;
  if (n > 60) busy.on('กำลังเตรียมหน้า');
  for (let i = 0; i < n; i++) {
    const p = await S.pj.getPage(i + 1);
    RV.sizes.push({ w: p.view[2] - p.view[0], h: p.view[3] - p.view[1], rot: p.rotate });
    if (n > 60 && i % 20 === 0) { busy.set(i / n, `${i + 1}/${n}`); await sleep(0); }
  }
  busy.off();
  RV.ver = S.version; if (RV.cur > n) RV.cur = 1;
}
function visSize(i) { const s = RV.sizes[i]; return ((s.rot + RV.rot) % 180) ? { w: s.h, h: s.w } : { w: s.w, h: s.h }; }
function computeScale() {
  const sc = $('#rscroll'); if (!sc) return 1;
  if (typeof RV.mode === 'number') return RV.mode;
  const cw = Math.max(200, sc.clientWidth - 50), ch = Math.max(200, sc.clientHeight - 28);
  const v = visSize(Math.max(0, RV.cur - 1));
  const fw = cw / v.w;
  return RV.mode === 'page' ? Math.min(fw, ch / v.h) : Math.min(fw, 4);
}
function cancelRenders() { for (const [, t] of RV.tasks) { try { t.cancel(); } catch { } } RV.tasks.clear(); }
let readerIO = null;
function layoutReader(keepPos = true) {
  const sc = $('#rscroll'), wrap = $('#rpages'); if (!sc || !wrap) return;
  let rel = 0; const curEl = wrap.children[RV.cur - 1];
  if (keepPos && curEl) rel = (sc.scrollTop - curEl.offsetTop) / Math.max(1, curEl.offsetHeight);
  cancelRenders();
  RV.scale = computeScale();
  [...wrap.children].forEach((el, i) => {
    const v = visSize(i);
    el.style.width = Math.round(v.w * RV.scale) + 'px'; el.style.height = Math.round(v.h * RV.scale) + 'px';
    // ซูม: คงภาพเดิมไว้ (ยืดตามขนาดใหม่) ระหว่างรอภาพคมชัด แทนที่จะปล่อยหน้าว่าง
    const old = RV.rendered.has(i) && el.querySelector('canvas.final');
    if (old && old._ver === S.version && old._rot === RV.rot) { el.textContent = ''; old.classList.add('stale'); el.append(old); }
    else el.textContent = '';
    el.dataset.r = '';
  });
  RV.rendered.clear();
  const el2 = wrap.children[RV.cur - 1]; if (el2) sc.scrollTop = el2.offsetTop + rel * el2.offsetHeight - (keepPos ? 0 : 12);
  const zs = $('#rZoom'); if (zs) { zs.value = typeof RV.mode === 'number' ? String(RV.mode) : RV.mode; const o = zs.querySelector('option[value="custom"]'); if (o) { o.textContent = Math.round(RV.scale * 100) + '%'; } }
  if (readerIO) { readerIO.disconnect(); [...wrap.children].forEach(c => readerIO.observe(c)); }
}
async function renderReaderPage(i) {
  const wrap = $('#rpages'); const el = wrap && wrap.children[i]; if (!el) return;
  const key = `${S.version}:${RV.scale}:${RV.rot}`; if (el.dataset.r === key) return; el.dataset.r = key;
  // ตัวหมุน “กำลังแสดงผล” (CSS หน่วงเวลาไว้ หน้าที่เร็วจะไม่กะพริบ)
  if (!el.querySelector('.rload')) el.append(h('div', { class: 'rload', role: 'status' }, h('i', { class: 'spin', 'aria-hidden': 'true' }), h('span', null, 'กำลังแสดงผล…')));
  const pg = await S.pj.getPage(i + 1);
  const vp = pg.getViewport({ scale: RV.scale, rotation: (pg.rotate + RV.rot) % 360 });
  if (!el.querySelector('canvas')) previewPage(i, el, key, vp);   // ภาพเบลอระหว่างรอ (ไม่รอผล)
  const dpr = window.devicePixelRatio || 1;
  const os = Math.min(dpr, Math.sqrt(16e6 / Math.max(1, vp.width * vp.height)));
  const cv = document.createElement('canvas'); cv.width = Math.floor(vp.width * os); cv.height = Math.floor(vp.height * os);
  const task = pg.render({ canvasContext: cv.getContext('2d'), viewport: vp, transform: os !== 1 ? [os, 0, 0, os, 0, 0] : null });
  RV.tasks.set(i, task);
  try { await task.promise; }
  catch (e) {
    if (el.dataset.r === key) { el.dataset.r = ''; if (!e || e.name !== 'RenderingCancelledException') { const l = el.querySelector('.rload'); if (l) l.remove(); } }
    return;
  } finally { RV.tasks.delete(i); }
  if (el.dataset.r !== key) return;
  cv.className = 'final'; cv._ver = S.version; cv._rot = RV.rot;
  el.textContent = ''; el.append(cv);
  // ชั้นข้อความ: เลือก/คัดลอก/ค้นหาข้อความได้
  try {
    const tc = await pg.getTextContent();
    if (el.dataset.r !== key) return;
    const tl = h('div', { class: 'textLayer' }); tl.style.setProperty('--scale-factor', vp.scale);
    const textDivs = [], strs = [];
    el.append(tl);
    await pdfjsLib.renderTextLayer({ textContentSource: tc, container: tl, viewport: vp, textDivs, textContentItemsStr: strs }).promise;
    tl._divs = textDivs; tl._strs = strs;
    RV.rendered.add(i);
    if (SR.q) { await pageText(i); highlightPage(i); }
  } catch { }
  RV.rendered.add(i);
  if (RV.rendered.size > 14) {   // คืนหน่วยความจำของหน้าที่อยู่ไกล
    const far = [...RV.rendered].sort((a, b) => Math.abs(b - RV.cur + 1) - Math.abs(a - RV.cur + 1)).slice(0, RV.rendered.size - 14);
    for (const f of far) { const e = wrap.children[f]; if (e) { e.textContent = ''; e.dataset.r = ''; } RV.rendered.delete(f); }
  }
}
/* ---------- ภาพตัวอย่างเบลอระหว่างรอ (หน้าสแกน / ภาพ JPEG เต็มหน้า) ----------
   pdf.js 3.x ถอด JPEG ด้วย JavaScript ซึ่งช้ามากกับภาพใหญ่ ส่วนเบราว์เซอร์ถอด JPEG เองได้เร็ว
   และย่อขณะถอดได้ จึงใช้แสดงภาพหยาบก่อน แล้วแทนด้วยภาพจาก pdf.js เมื่อเสร็จ */
const PREV = { ver: -1, map: new Map() };
function previewInfo(i) {
  if (PREV.ver !== S.version) { PREV.ver = S.version; PREV.map.clear(); }
  if (PREV.map.has(i)) return PREV.map.get(i);
  let out = null;
  try {
    if (S.doc && !S.encrypted && typeof createImageBitmap === 'function') {
      const leaf = S.doc.getPage(i).node, res = L(leaf.getInheritableAttribute(N('Resources')));
      // ตรวจเร็วก่อน: หน้าต้องมีภาพ JPEG อยู่ใน XObject ถึงจะอ่านคำสั่งวาดทั้งหน้า
      const xd = dget(res, 'XObject');
      const hasJpeg = xd instanceof PDFDict && xd.entries().some(([, v]) => { const xo = L(v); return xo instanceof PDFRawStream && nameOf(dget(xo, 'Subtype')) === 'Image' && streamFilters(xo).includes('DCTDecode'); });
      if (hasJpeg) {
        let best = null;
        const cx = { ops: 0, inline: 0, shading: 0, color() { }, colorCS() { },
          onImage(raw, xo, ctm) { const area = Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2]); if (!best || area > best.area) best = { xo, ctm: ctm.slice(), area }; } };
        analyzeStream(pageContentBytes(leaf), res, [1, 0, 0, 1, 0, 0], cx, 0);
        const s = RV.sizes[i], m = best && imageMeta(best.xo);
        // ใช้เฉพาะภาพที่กินพื้นที่อย่างน้อยครึ่งหน้า เป็น JPEG ล้วน ไม่มีหน้ากาก/โปร่งใส
        // Decode กลับค่าสียอมเฉพาะแบบ CMYK [1 0 1 0 1 0 1 0] (JPEG CMYK จาก Photoshop) ซึ่งไปตรวจซ้ำตอนถอดว่ามี Adobe marker
        const invCMYK = m && Array.isArray(m.decode) && m.decode.length === 8 && m.decode.every((v, k) => v === (k % 2 ? 0 : 1));
        if (m && s && best.area >= 0.5 * s.w * s.h && m.imgFilter === 'DCTDecode' && streamFilters(best.xo).slice(-1)[0] === 'DCTDecode'
          && !m.imageMask && !m.smask && !m.mask && (!m.decode || invCMYK) && m.w > 0 && m.h > 0) out = { xo: best.xo, ctm: best.ctm, meta: m, invCMYK };
      }
    }
  } catch { out = null; }
  PREV.map.set(i, out);
  return out;
}
async function previewPage(i, el, key, vp) {
  const P = previewInfo(i); if (!P) return;
  try {
    const { data } = decodeGeneric(P.xo);
    // PDF ไม่สนใจ EXIF orientation แต่เบราว์เซอร์รุ่นเก่าอาจหมุนตาม จึงข้ามภาพที่มีค่าหมุนเพื่อไม่ให้ตัวอย่างผิดทิศ
    const ji = jpegInfo(data);
    if ((ji.orient || 1) > 1) return;
    // JPEG CMYK ที่มี Adobe marker เก็บค่าแบบกลับด้าน เบราว์เซอร์รู้และกลับให้เองอยู่แล้ว
    // จึงได้สีถูกต้อง (โดยประมาณ ไม่ผ่าน ICC) ถ้าไม่มี marker ให้รอภาพจาก pdf.js แทน
    if (P.invCMYK && !(ji.comps === 4 && ji.adobe)) return;
    // ขนาดที่ถอด: ครึ่งหนึ่งของขนาดที่แสดงบนจอ (ตัวถอด JPEG ย่อขณะถอดได้ จึงเร็วมาก)
    const disp = Math.hypot(P.ctm[0], P.ctm[1]) * RV.scale;
    const rw = Math.max(32, Math.min(P.meta.w, Math.ceil(disp / 2))), rh = Math.max(32, Math.round(P.meta.h * rw / P.meta.w));
    const bmp = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }), { resizeWidth: rw, resizeHeight: rh, resizeQuality: 'low', imageOrientation: 'none' });
    if (el.dataset.r !== key || el.querySelector('canvas')) { bmp.close(); return; }
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(vp.width)); cv.height = Math.max(1, Math.round(vp.height));
    const g = cv.getContext('2d');
    g.setTransform(...vp.transform); g.transform(...P.ctm);
    g.transform(1, 0, 0, -1, 0, 1);              // พื้นที่ภาพของ PDF: แถวแรกอยู่ด้านบน (y = 1)
    g.drawImage(bmp, 0, 0, 1, 1); bmp.close();
    cv.className = 'rpreview';
    el.prepend(cv);
  } catch { /* ถอดไม่ได้ก็รอภาพจาก pdf.js ตามปกติ */ }
}
function updateCur() {
  const sc = $('#rscroll'), wrap = $('#rpages'); if (!sc || !wrap) return;
  const y = sc.scrollTop + sc.clientHeight * 0.35; let cur = 1;
  const kids = wrap.children; let lo = 0, hi = kids.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (kids[mid].offsetTop <= y) { cur = mid + 1; lo = mid + 1; } else hi = mid - 1; }
  if (cur !== RV.cur) { RV.cur = cur; const pi = $('#rPage'); if (pi && document.activeElement !== pi) pi.value = cur; markThumb(); }
}
function gotoPage(n, smooth) {
  n = Math.max(1, Math.min(S.pj.numPages, n | 0));
  const sc = $('#rscroll'), el = $('#rpages') && $('#rpages').children[n - 1]; if (!sc || !el) return;
  RV.cur = n; sc.scrollTo({ top: el.offsetTop - 12, behavior: smooth ? 'smooth' : 'auto' });
  const pi = $('#rPage'); if (pi) pi.value = n; markThumb();
}
function markThumb() {
  const list = $('#rThumbs'); if (!list) return;
  for (const t of list.children) t.classList.toggle('cur', +t.dataset.p === RV.cur);
  const c = list.children[RV.cur - 1]; if (c && RV.side) { const r = c.getBoundingClientRect(), lr = list.getBoundingClientRect(); if (r.top < lr.top || r.bottom > lr.bottom) c.scrollIntoView({ block: 'nearest' }); }
}
function setZoom(mode) { RV.mode = mode; layoutReader(true); }
function zoomStep(dir) {
  const cur = RV.scale; let next;
  if (dir > 0) next = ZOOMS.find(z => z > cur + 0.01) || ZOOMS[ZOOMS.length - 1];
  else next = [...ZOOMS].reverse().find(z => z < cur - 0.01) || ZOOMS[0];
  setZoom(next);
}
async function toggleFullscreen() {
  const r = $('#reader'); if (!r) return;
  if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { } return; }
  if (r.classList.contains('pseudo-fs')) { r.classList.remove('pseudo-fs'); setTimeout(() => layoutReader(true), 50); return; }
  try { await r.requestFullscreen(); }
  catch { r.classList.add('pseudo-fs'); toast('เปิดเต็มหน้าต่างแทน (กด Esc เพื่อออก)'); }
  setTimeout(() => layoutReader(true), 120);
}
/* ---------- สารบัญ / ภาพย่อ ---------- */
function buildThumbs(list) {
  list.textContent = '';
  const io = new IntersectionObserver(ents => { for (const en of ents) if (en.isIntersecting) { io.unobserve(en.target); en.target._load(); } }, { root: list, rootMargin: '300px' });
  for (let i = 0; i < S.pj.numPages; i++) {
    const v = visSize(i); const box = h('div', { class: 'rt-box', style: `aspect-ratio:${v.w}/${v.h}` });
    const t = h('button', { class: 'rthumb' + (i + 1 === RV.cur ? ' cur' : ''), type: 'button', 'data-p': i + 1, onclick: () => gotoPage(i + 1, true), 'aria-label': `ไปหน้า ${i + 1}` }, box, h('small', null, i + 1));
    t._load = () => renderThumb(0, i).then(c => { if (c) { const cc = cloneCanvas(c); cc.style.transform = RV.rot ? `rotate(${RV.rot}deg)` : ''; box.append(cc); } });
    list.append(t); io.observe(t);
  }
}
async function buildOutline(list) {
  list.textContent = '';
  let ol = null; try { ol = await S.pj.getOutline(); } catch { }
  if (!ol || !ol.length) { list.append(h('p', { class: 'muted', style: 'padding:8px' }, 'ไฟล์นี้ไม่มีสารบัญ (บุ๊กมาร์ก)')); return; }
  const go = async it => {
    try {
      let d = it.dest; if (typeof d === 'string') d = await S.pj.getDestination(d);
      if (Array.isArray(d)) { const idx = typeof d[0] === 'number' ? d[0] : await S.pj.getPageIndex(d[0]); gotoPage(idx + 1, true); }
      else if (it.url) toast('ลิงก์ภายนอก: ' + it.url);
    } catch { }
  };
  const mk = (items, depth) => h('ul', { class: 'outline' }, items.map(it => h('li', null,
    h('button', { type: 'button', class: 'ol-item', style: `padding-left:${6 + depth * 12}px;${it.bold ? 'font-weight:600;' : ''}`, onclick: () => go(it) }, fixThai(it.title || '')),
    it.items && it.items.length && depth < 6 ? mk(it.items, depth + 1) : null)));
  list.append(mk(ol, 0));
}
/* ---------- ค้นหา (ต่อข้อความทั้งหน้า เพราะ PDF มักตัดคำไทยเป็นหลายชิ้น) ---------- */
async function pageText(i) {
  if (RV.textVer !== S.version) { RV.texts = []; RV.textVer = S.version; }
  if (!RV.texts[i]) {
    let items = [];
    try { items = (await (await S.pj.getPage(i + 1)).getTextContent()).items; } catch { }
    let text = ''; const starts = [];
    for (const it of items) { starts.push(text.length); text += normQ(it.str || ''); if (it.hasEOL) text += '\n'; }
    RV.texts[i] = { text, starts };
  }
  return RV.texts[i];
}
async function runSearch(q, dir = 1) {
  const label = $('#rFound');
  q = normQ(q.trim());
  if (!q) { SR.q = ''; SR.hits = []; SR.idx = -1; if (label) label.textContent = ''; rehighlight(); return; }
  if (q !== SR.q || SR.ver !== S.version) {
    if (SR.running) return; SR.running = true;
    SR.q = q; SR.ver = S.version; SR.hits = []; SR.idx = -1;
    const n = S.pj.numPages;
    for (let i = 0; i < n; i++) {
      const { text } = await pageText(i);
      let k = text.indexOf(q); while (k >= 0) { SR.hits.push({ p: i, s: k, e: k + q.length }); k = text.indexOf(q, k + q.length); }
      if (i % 10 === 0) { if (label) label.textContent = `ค้นหา… ${i + 1}/${n}`; await sleep(0); }
    }
    SR.running = false;
    const first = SR.hits.findIndex(x => x.p >= RV.cur - 1);
    SR.idx = (first < 0 ? 0 : first) - (dir > 0 ? 1 : 0);
  }
  if (!SR.hits.length) { if (label) label.textContent = 'ไม่พบ'; rehighlight(); return; }
  SR.idx = (SR.idx + dir + SR.hits.length) % SR.hits.length;
  const hit = SR.hits[SR.idx];
  if (label) label.textContent = `${SR.idx + 1}/${SR.hits.length}`;
  if (hit.p + 1 !== RV.cur) gotoPage(hit.p + 1);
  rehighlight();
  setTimeout(() => { const m = $('#rpages mark.sel'); if (m) m.scrollIntoView({ block: 'center', inline: 'nearest' }); }, 400);
}
function rehighlight() { const wrap = $('#rpages'); if (!wrap) return; for (const i of RV.rendered) highlightPage(i); }
function highlightPage(i) {
  const wrap = $('#rpages'); const el = wrap && wrap.children[i]; const tl = el && el.querySelector('.textLayer'); if (!tl || !tl._divs) return;
  const divs = tl._divs, strs = tl._strs;
  for (const d of divs) if (d._hl) { d.textContent = d._orig; d._hl = false; }
  if (!SR.q || !RV.texts[i]) return;
  const hits = SR.hits.filter(x => x.p === i); if (!hits.length) return;
  const cur = SR.hits[SR.idx], starts = RV.texts[i].starts;
  divs.forEach((d, j) => {
    const s = strs[j] || '', a = starts[j]; if (a == null || !s) return;
    const b = a + s.length;
    const parts = hits.filter(x => x.s < b && x.e > a).map(x => ({ s: Math.max(x.s, a) - a, e: Math.min(x.e, b) - a, sel: x === cur }));
    if (!parts.length) return;
    d._orig = s; d._hl = true; d.textContent = ''; let pos = 0;
    for (const pt of parts) { d.append(s.slice(pos, pt.s), h('mark', { class: pt.sel ? 'sel' : null }, s.slice(pt.s, pt.e))); pos = pt.e; }
    d.append(s.slice(pos));
  });
}
/* ---------- พิมพ์ ---------- */
async function printDialog(startPage) {
  if (!S.pj) return;
  const n = S.pj.numPages, cur = typeof startPage === 'number' ? startPage : RV.cur;
  const A = await ensureAnalysis();
  const top = (() => { try { return window.self === window.top; } catch { return false; } })();
  const hint = h('small', { class: 'muted' });
  const pickIdx = () => {
    const w = $('input[name="prWhich"]:checked'); const v = w ? w.value : 'all';
    if (v === 'all') return parseRange('', n);
    if (v === 'cur') return [cur - 1];
    const range = ($('#prRange') || {}).value || '';
    return range.trim() ? parseRange(range, n) : [];
  };
  const updHint = () => {
    const q = $('#prDpi') && $('#prDpi').value; const idx = pickIdx();
    if (!idx.length) { hint.textContent = 'กรุณาระบุช่วงหน้าที่ต้องการพิมพ์'; return; }
    if (q === 'vector') {
      hint.textContent = allPagesSelected(idx)
        ? 'ส่ง PDF ต้นฉบับให้ระบบพิมพ์ของเบราว์เซอร์โดยตรง ตัวอักษรและเส้นคมตามความละเอียดเครื่องพิมพ์ ภาพเท่าต้นฉบับ'
        : canEdit()
          ? 'สร้าง PDF ที่มีเฉพาะหน้าที่เลือกก่อนส่งให้ระบบพิมพ์ของเบราว์เซอร์'
          : 'ไฟล์นี้แยกหน้าเวกเตอร์ไม่ได้ จะพิมพ์เฉพาะหน้าที่เลือกเป็นภาพตามความละเอียดต้นฉบับ';
      return;
    }
    if (q !== 'orig') { hint.textContent = `หน้าที่เลือกพิมพ์ที่ ${q} dpi`; return; }
    const imgs = idx.map(i => pageImgDpi(A, i)).filter(Boolean), d = idx.map(i => printDpiOrig(A, i));
    const lo = Math.min(...d), hi = Math.max(...d);
    hint.textContent = (imgs.length ? `ภาพในหน้าที่เลือกมีความละเอียดจริง ${Math.round(Math.min(...imgs))}–${Math.round(Math.max(...imgs))} dpi · ` : 'หน้าที่เลือกไม่มีภาพ (ข้อความ/เวกเตอร์) · ') +
      `จะพิมพ์ที่ ${lo === hi ? lo : lo + '–' + hi} dpi ตัวอักษรไม่ต่ำกว่า 300 dpi และภาพไม่ถูกลดความละเอียด`;
  };
  const body = h('div', { style: 'display:grid;gap:10px' },
    h('div', { class: 'field', onchange: updHint }, h('span', null, 'หน้าที่จะพิมพ์'),
      h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'prWhich', value: 'all', checked: typeof startPage !== 'number' }), h('span', null, `ทุกหน้า (${n} หน้า)`)),
      h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'prWhich', value: 'cur', checked: typeof startPage === 'number' }), h('span', null, `หน้านี้ (หน้า ${cur})`)),
      h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'prWhich', value: 'range' }), h('span', null, 'กำหนดหน้า'),
        h('input', { type: 'text', id: 'prRange', placeholder: 'เช่น 1-3, 5, 8-', style: 'width:150px;margin-left:8px', oninput: updHint, onfocus: () => { $('input[name="prWhich"][value="range"]').checked = true; } }))),
    h('label', { class: 'field' }, h('span', null, 'ความคมชัด'), h('select', { id: 'prDpi', onchange: updHint },
      top ? h('option', { value: 'vector', selected: true }, 'เวกเตอร์ (คมที่สุด ตัวอักษรเป็นเส้น)') : null,
      h('option', { value: 'orig', selected: !top }, top ? 'แปลงเป็นภาพ ตามความละเอียดต้นฉบับ' : 'ตามต้นฉบับ (แนะนำ)'), h('option', { value: '150' }, 'ภาพ 150 dpi (ร่าง เร็ว)'), h('option', { value: '300' }, 'ภาพ 300 dpi'), h('option', { value: '600' }, 'ภาพ 600 dpi'))),
    hint,
    h('small', { class: 'muted' }, 'แต่ละหน้าพิมพ์ตามขนาดกระดาษของหน้านั้นจริง ตั้งค่าเครื่องพิมพ์ ขนาดกระดาษ และจำนวนชุดได้ในหน้าต่างพิมพ์ถัดไป'),
    top ? null : h('div', { class: 'note' }, 'หน้านี้เปิดอยู่ภายใน Claude ซึ่งไม่อนุญาตให้ส่ง PDF ให้ระบบพิมพ์โดยตรง จึงพิมพ์โดยแปลงหน้าเป็นภาพความละเอียดสูง ถ้าต้องการพิมพ์แบบเวกเตอร์ ให้เปิดโปรแกรมนี้เป็นไฟล์ .html ในเครื่อง'));
  setTimeout(updHint, 0);
  const acts = [{ label: 'ยกเลิก', value: null }, { label: 'บันทึกหน้าที่เลือกเป็น PDF', value: 'pdf' }];

  acts.push({ label: 'พิมพ์', value: 'print', primary: true });
  const act = await modal('พิมพ์', body, acts);
  if (!act) return;
  const idx = pickIdx();
  if (!idx.length) { toast('กรุณาระบุช่วงหน้าที่ถูกต้อง'); return; }
  const q = $('#prDpi').value;
  if (act === 'pdf') return savePagesPDF(idx);
  if (q === 'vector') return printVector(idx);
  await printPages(idx, q === 'orig' ? (i => printDpiOrig(A, i)) : (() => +q));
}
const allPagesSelected = idx => idx.length === S.pj.numPages && idx.every((p, i) => p === i);
async function selectedPagesPdf(idx) {
  if (allPagesSelected(idx)) return S.bytes;
  if (!canEdit()) throw new Error('ไฟล์นี้ล็อกไว้ จึงแยกหน้าที่เลือกเป็น PDF ไม่ได้');
  const bytes = await buildFromPlan(idx.map(p => ({ src: 0, p, rot: 0, resize: null, blank: null })));
  const doc = await PDFDocument.load(bytes, LOAD_OPTS);
  if (doc.getPageCount() !== idx.length) throw new Error('จำนวนหน้าใน PDF ที่สร้างไม่ตรงกับช่วงที่เลือก');
  return bytes;
}
/** พิมพ์แบบเวกเตอร์: โหลด PDF (เฉพาะหน้าที่เลือก) ลง iframe ที่ซ่อนไว้ แล้วสั่งพิมพ์ด้วยตัวอ่าน PDF ของเบราว์เซอร์ */
async function printVector(idx) {
  let bytes = S.bytes;
  if (!allPagesSelected(idx)) {
    if (!canEdit()) {
      toast('ไฟล์นี้แยกหน้าเวกเตอร์ไม่ได้ จะพิมพ์เฉพาะหน้าที่เลือกเป็นภาพตามความละเอียดต้นฉบับ', 6000);
      const A = await ensureAnalysis();
      return printPages(idx, i => printDpiOrig(A, i));
    }
    busy.on('กำลังเตรียมแยกหน้าสำหรับพิมพ์');
    try { bytes = await selectedPagesPdf(idx); }
    catch (e) {
      busy.off();
      toast('แยกหน้าที่เลือกเป็น PDF ไม่สำเร็จ จะพิมพ์เฉพาะหน้าที่เลือกเป็นภาพแทน', 6000);
      const A = await ensureAnalysis();
      return printPages(idx, i => printDpiOrig(A, i));
    }
    busy.off();
  }
  busy.on('กำลังเตรียมพิมพ์แบบเวกเตอร์');
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const old = $('#vecFrame'); if (old) old.remove();
  const f = h('iframe', { id: 'vecFrame', title: 'พิมพ์', src: url, style: 'position:fixed;left:0;bottom:0;width:10px;height:10px;border:0;visibility:hidden' });
  const loaded = new Promise(r => { f.onload = () => r(true); setTimeout(() => r(false), 10000); });
  document.body.append(f);
  const ok = await loaded; await sleep(700); busy.off();
  try {
    if (!ok) throw new Error('load');
    const w = f.contentWindow; w.focus(); w.print();
  } catch {
    // บางเบราว์เซอร์ (หรือเปิดจาก file://) สั่งพิมพ์ใน iframe ไม่ได้ ให้เปิดแท็บใหม่แทน
    const w = window.open(url, '_blank');
    if (w) toast('เปิด PDF ในแท็บใหม่แล้ว กดพิมพ์ (Ctrl+P) จากแท็บนั้นได้เลย', 6000);
    else {
      const act = await modal('พิมพ์แบบเวกเตอร์ไม่ได้ในเบราว์เซอร์นี้', h('p', null, 'จะพิมพ์โดยแปลงหน้าเป็นภาพตามความละเอียดต้นฉบับแทน'), [{ label: 'ยกเลิก', value: null }, { label: 'พิมพ์แบบภาพ', value: 1, primary: true }]);
      if (act) { const A = await ensureAnalysis(); await printPages(idx, i => printDpiOrig(A, i)); }
    }
  }
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}
async function openNative(idx) {
  let bytes;
  try { bytes = await selectedPagesPdf(idx); }
  catch (e) { toast('เปิด PDF เฉพาะหน้าที่เลือกไม่ได้: ' + (e.message || e)); return; }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  const w = window.open(url, '_blank');
  if (!w) toast('เบราว์เซอร์บล็อกการเปิดแท็บใหม่ อนุญาตป๊อปอัปแล้วลองอีกครั้ง', 5000);
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}
async function savePagesPDF(idx) {
  if (allPagesSelected(idx)) return savePDF();
  if (!canEdit()) { toast('ไฟล์นี้ล็อกไว้ จึงบันทึกเฉพาะหน้าที่เลือกเป็น PDF ไม่ได้'); return; }
  busy.on('กำลังสร้าง PDF หน้าที่เลือก');
  try {
    const bytes = await selectedPagesPdf(idx);
    busy.off();
    const label = idx.length <= 6 ? idx.map(x => x + 1).join('-') : idx.length + 'หน้า';
    await saveBlob(`${S.base}_หน้า${label}.pdf`, new Blob([bytes], { type: 'application/pdf' }));
  } catch (e) { busy.off(); toast('ทำไม่สำเร็จ: ' + (e.message || e)); }
}
async function printPages(idx, dpiFor) {
  let area = $('#printArea'); if (!area) { area = h('div', { id: 'printArea' }); document.body.append(area); }
  let st = $('#printStyle'); if (!st) { st = h('style', { id: 'printStyle' }); document.head.append(st); }
  for (const im of $$('img', area)) URL.revokeObjectURL(im.src);
  area.textContent = '';
  const named = new Map(); let css = '';
  busy.on('กำลังเตรียมหน้าสำหรับพิมพ์');
  try {
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k]; busy.set(k / idx.length, `หน้า ${i + 1} (${k + 1}/${idx.length})`);
      const pg = await S.pj.getPage(i + 1); const v1 = pg.getViewport({ scale: 1 });
      const wmm = Math.round(v1.width * 25.4 / 72 * 10) / 10, hmm = Math.round(v1.height * 25.4 / 72 * 10) / 10;
      const sk = `${wmm}x${hmm}`;
      if (!named.has(sk)) { const nm = 'pp' + named.size; named.set(sk, nm); css += `@page ${nm} { size: ${wmm}mm ${hmm}mm; margin: 0; }\n`; }
      let scale = dpiFor(i) / 72; if (v1.width * v1.height * scale * scale > 36e6) scale = Math.sqrt(36e6 / (v1.width * v1.height));
      const vp = pg.getViewport({ scale });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise;
      const blob = await canvasBlob(cv, 'image/jpeg', 0.92); cv.width = cv.height = 0;
      const img = h('img', { src: URL.createObjectURL(blob), alt: '', style: `width:${wmm}mm;height:${hmm}mm` });
      area.append(h('div', { class: 'pp', style: `page:${named.get(sk)}` }, img));
      await img.decode().catch(() => { });
      await yieldUI();
    }
  } catch (e) { busy.off(); toast('เตรียมพิมพ์ไม่สำเร็จ: ' + (e.message || e)); return; }
  busy.off();
  st.textContent = css + `@media print {
  html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
  body > *:not(#printArea) { display: none !important; }
  #printArea { display: block !important; }
  #printArea .pp { break-after: page; overflow: hidden; }
  #printArea .pp:last-child { break-after: auto; }
  #printArea img { display: block; }
}`;
  let opened = false; const onB = () => { opened = true; };
  window.addEventListener('beforeprint', onB, { once: true });
  try { window.print(); } catch { }
  await sleep(700);
  window.removeEventListener('beforeprint', onB);
  if (!opened) {
    const act = await modal('หน้านี้สั่งพิมพ์โดยตรงไม่ได้',
      h('div', { style: 'display:grid;gap:8px' },
        h('p', null, 'หน้าต่างที่เปิดโปรแกรมนี้อยู่ไม่อนุญาตให้เปิดหน้าต่างพิมพ์ของเบราว์เซอร์'),
        h('p', { class: 'muted' }, 'ทางเลือก: บันทึกหน้าที่เลือกเป็น PDF แล้วพิมพ์จากโปรแกรมอ่าน PDF ในเครื่อง หรือเปิดโปรแกรมนี้เป็นไฟล์ในเครื่อง (ดาวน์โหลดไฟล์ .html) ซึ่งสั่งพิมพ์ได้ทันที')),
      [{ label: 'ปิด', value: null }, { label: 'บันทึกหน้าที่เลือกเป็น PDF', value: 'pdf', primary: true }]);
    if (act === 'pdf') await savePagesPDF(idx);
  }
}
/* ---------- มุมมองอ่าน ---------- */
async function viewRead() {
  await readerSizes();
  const n = S.pj.numPages;
  const IB = (label, title, fn, extra = {}) => h('button', { class: 'ib', type: 'button', title, 'aria-label': title, onclick: fn, ...extra }, label);
  const zoomSel = h('select', { id: 'rZoom', 'aria-label': 'ขนาดการแสดงผล', onchange: e => { const v = e.target.value; if (v === 'custom') return; setZoom(v === 'width' || v === 'page' ? v : +v); } },
    h('option', { value: 'custom', hidden: true }, '100%'),
    h('option', { value: 'width' }, 'พอดีความกว้าง'), h('option', { value: 'page' }, 'พอดีทั้งหน้า'),
    ZOOMS.map(z => h('option', { value: String(z) }, Math.round(z * 100) + '%')));
  const pageIn = h('input', { type: 'text', id: 'rPage', inputmode: 'numeric', value: RV.cur, 'aria-label': 'หน้าที่', class: 'pagein',
    onkeydown: e => { if (e.key === 'Enter') { gotoPage(parseInt(e.target.value) || 1); e.target.blur(); } }, onfocus: e => e.target.select() });
  const searchIn = h('input', { type: 'search', id: 'rSearch', placeholder: 'ค้นหาในเอกสาร', 'aria-label': 'ค้นหาในเอกสาร', value: SR.q ? SR.q : '',
    onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); runSearch(e.target.value, e.shiftKey ? -1 : 1); } if (e.key === 'Escape') { e.target.value = ''; runSearch(''); } } });
  const sideList = h('div', { class: 'rside-list', id: 'rThumbs' });
  const sideTabs = h('div', { class: 'rside-tabs', role: 'tablist' },
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(RV.sideTab === 'thumbs'), onclick: () => { RV.sideTab = 'thumbs'; renderAll(); } }, ic('table-cells'), 'ภาพย่อ'),
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(RV.sideTab === 'outline'), onclick: () => { RV.sideTab = 'outline'; renderAll(); } }, ic('list'), 'สารบัญ'));
  const pages = h('div', { class: 'rpages', id: 'rpages' });
  for (let i = 0; i < n; i++) pages.append(h('div', { class: 'rpage', 'data-i': i, 'aria-label': `หน้า ${i + 1}` }));
  const scroll = h('div', { class: 'rscroll', id: 'rscroll', tabindex: '0' }, pages);
  const reader = h('div', { class: 'reader' + (RV.side ? '' : ' noside'), id: 'reader' },
    h('div', { class: 'rbar' },
      IB(ic('bars'), 'แสดง/ซ่อนแถบข้าง', () => { RV.side = !RV.side; $('#reader').classList.toggle('noside', !RV.side); setTimeout(() => layoutReader(true), 30); }),
      h('span', { class: 'sep' }),
      IB(ic('chevron-left'), 'หน้าก่อน', () => gotoPage(RV.cur - 1)), pageIn, h('span', { class: 'muted num' }, '/ ' + n), IB(ic('chevron-right'), 'หน้าถัดไป', () => gotoPage(RV.cur + 1)),
      h('span', { class: 'sep' }),
      IB(ic('magnifying-glass-minus'), 'ย่อ', () => zoomStep(-1)), zoomSel, IB(ic('magnifying-glass-plus'), 'ขยาย', () => zoomStep(1)),
      IB(ic('rotate-right'), 'หมุนมุมมอง (ไม่แก้ไฟล์)', () => { RV.rot = (RV.rot + 90) % 360; layoutReader(false); const l = $('#rThumbs'); if (l && RV.sideTab === 'thumbs') buildThumbs(l); }),
      h('span', { class: 'grow' }),
      h('div', { class: 'searchbox' }, searchIn,
        IB(ic('chevron-up'), 'ผลก่อนหน้า', () => runSearch($('#rSearch').value, -1)), IB(ic('chevron-down'), 'ผลถัดไป', () => runSearch($('#rSearch').value, 1)),
        h('span', { class: 'muted num', id: 'rFound' }, SR.hits.length ? `${SR.idx + 1}/${SR.hits.length}` : '')),
      h('span', { class: 'sep' }),
      h('button', { class: 'btn sm', type: 'button', onclick: toggleFullscreen, title: 'อ่านเต็มจอ (F11 ของเบราว์เซอร์ไม่จำเป็น)' }, ic('expand'), 'เต็มจอ'),
      h('button', { class: 'btn sm', type: 'button', onclick: printDialog, title: 'พิมพ์ (Ctrl+P)' }, ic('print'), 'พิมพ์'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => exportDialog(null), title: 'บันทึกหน้าเป็นภาพ PNG/JPG/WebP (หรือคลิกขวาที่หน้า)' }, ic('image'), 'บันทึกเป็นภาพ')),
    h('div', { class: 'rbody' }, h('aside', { class: 'rside' }, sideTabs, sideList), scroll));
  let raf = 0;
  scroll.addEventListener('contextmenu', e => {
    const pgEl = e.target.closest('.rpage'); if (!pgEl || e.shiftKey) return;
    e.preventDefault(); openReaderMenu(e, +pgEl.dataset.i + 1);
  });
  scroll.addEventListener('scroll', closeCtx, { passive: true });
  scroll.addEventListener('scroll', () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; updateCur(); }); }, { passive: true });
  scroll.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomStep(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
  scroll.addEventListener('keydown', e => {
    if (e.target !== scroll) return;
    if (e.key === 'ArrowRight' || (e.key === 'PageDown' && document.fullscreenElement)) { e.preventDefault(); gotoPage(RV.cur + 1); }
    else if (e.key === 'ArrowLeft' || (e.key === 'PageUp' && document.fullscreenElement)) { e.preventDefault(); gotoPage(RV.cur - 1); }
    else if (e.key === 'Home') { e.preventDefault(); gotoPage(1); }
    else if (e.key === 'End') { e.preventDefault(); gotoPage(n); }
  });
  if (readerIO) readerIO.disconnect();
  readerIO = new IntersectionObserver(ents => { for (const en of ents) if (en.isIntersecting) renderReaderPage(+en.target.dataset.i); }, { root: scroll, rootMargin: '600px 0px' });
  setTimeout(() => {
    layoutReader(false); gotoPage(RV.cur);
    if (RV.sideTab === 'thumbs') buildThumbs(sideList); else buildOutline(sideList);
    scroll.focus({ preventScroll: true });
  }, 0);
  return reader;
}
