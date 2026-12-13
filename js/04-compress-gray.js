/* ================= บีบอัด ================= */
const CPRESETS = [
  { id: 'small', name: 'เล็กที่สุด', dpi: 100, q: 55, sub: 'อ่านบนจอ ส่งไลน์/อีเมล' },
  { id: 'balanced', name: 'สมดุล (แนะนำ)', dpi: 150, q: 72, sub: 'ดูบนจอและพิมพ์เอกสารทั่วไป' },
  { id: 'high', name: 'คุณภาพสูง', dpi: 220, q: 85, sub: 'พิมพ์ภาพให้คมชัด' },
  { id: 'lossless', name: 'ไม่ลดคุณภาพภาพ', dpi: 0, q: 0, sub: 'จัดโครงสร้างไฟล์ ลบข้อมูลซ้ำเท่านั้น' }
];
const C = { preset: 'balanced', dpi: 150, q: 72, skipCMYK: true, flateToJpeg: true, dropThumbs: true, dedupe: true, rasterize: false };
let lastCompress = null;

function fnv(b) { let h1 = 0x811c9dc5; const step = b.length > 4e6 ? 7 : 1; for (let i = 0; i < b.length; i += step) { h1 ^= b[i]; h1 = Math.imul(h1, 16777619); } return (h1 >>> 0).toString(36); }
function sameBytes(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }
/** รวมสตรีมที่ซ้ำกันทุกไบต์ (เช่น โปรไฟล์ ICC หรือภาพเดียวกันที่ฝังซ้ำ) */
function dedupeStreams(doc) {
  const c = doc.context, groups = new Map(), remap = new Map();
  for (const [ref, o] of c.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream)) continue;
    const t = nameOf(o.dict.get(N('Type'))); if (t === 'XRef' || t === 'ObjStm' || t === 'Metadata') continue;
    const key = o.contents.length + ':' + fnv(o.contents) + ':' + o.dict.toString();
    const g = groups.get(key);
    if (!g) groups.set(key, [ref]);
    else { const first = c.lookup(g[0]); if (sameBytes(first.contents, o.contents)) remap.set(ref.tag, g[0]); else g.push(ref); }
  }
  if (!remap.size) return 0;
  const fix = (o, seen) => {
    if (o instanceof PDFDict) { if (seen.has(o)) return; seen.add(o); for (const [k, v] of o.entries()) { if (v instanceof PDFRef && remap.has(v.tag)) o.set(k, remap.get(v.tag)); else fix(v, seen); } }
    else if (o instanceof PDFArray) { if (seen.has(o)) return; seen.add(o); const a = o.asArray(); for (let i = 0; i < a.length; i++) { const v = a[i]; if (v instanceof PDFRef && remap.has(v.tag)) o.set(i, remap.get(v.tag)); else fix(v, seen); } }
    else if (o instanceof PDFStream) fix(o.dict, seen);
  };
  const seen = new Set();
  for (const [, o] of c.enumerateIndirectObjects()) fix(o, seen);
  for (const k of ['Root', 'Info']) { const v = c.trailerInfo[k]; if (v instanceof PDFRef && remap.has(v.tag)) c.trailerInfo[k] = remap.get(v.tag); }
  return remap.size;
}
async function scaleCanvas(src, w2, h2) {
  let cur = src, cw = src.width, ch = src.height;
  while (cw / 2 >= w2 * 1.0 && ch / 2 >= h2 * 1.0 && cw > 2 && ch > 2) {   // ย่อทีละครึ่งเพื่อคุณภาพ
    const nw = Math.max(w2, Math.floor(cw / 2)), nh = Math.max(h2, Math.floor(ch / 2));
    const t = makeCanvas(nw, nh); const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, nw, nh); cur = t; cw = nw; ch = nh;
  }
  const out = makeCanvas(w2, h2); const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, w2, h2);
  return out;
}
const lumOf = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
async function encodeJPEGFrom(img, w2, h2, q, gray) {
  const src = rgbaToCanvas(img);
  const cv = (w2 === img.w && h2 === img.h) ? src : await scaleCanvas(src, w2, h2);
  if (gray) {
    const d = cv.getContext('2d').getImageData(0, 0, w2, h2).data; const gr = new Uint8Array(w2 * h2);
    for (let i = 0; i < gr.length; i++) gr[i] = lumOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    return encodeGrayJPEG(gr, w2, h2, q);
  }
  const b = await canvasBlob(cv, 'image/jpeg', q / 100); return new Uint8Array(await b.arrayBuffer());
}
function looksFlat(img) { // ภาพกราฟิก/ตัวอักษรสีน้อย ไม่ควรแปลงเป็น JPEG
  const { rgba } = img, n = rgba.length / 4, step = Math.max(1, Math.floor(n / 6000)), set = new Set();
  for (let i = 0; i < n; i += step) { set.add((rgba[i * 4] >> 2) << 12 | (rgba[i * 4 + 1] >> 2) << 6 | (rgba[i * 4 + 2] >> 2)); if (set.size > 96) return false; }
  return true;
}
const KEEP_IMG_KEYS = ['Intent', 'Interpolate', 'OC', 'Metadata', 'StructParent', 'ID', 'Name', 'SMask', 'Mask', 'Alternates', 'Matte'];
function newImageStream(c, old, data, filter, { w, h: H, cs, bpc = 8, smask, dropMask }) {
  const ns = filter === 'FlateDecode' ? c.flateStream(data, {}) : c.stream(data, { Filter: filter });
  const d = ns.dict;
  d.set(N('Type'), N('XObject')); d.set(N('Subtype'), N('Image'));
  d.set(N('Width'), PDFNumber.of(w)); d.set(N('Height'), PDFNumber.of(H)); d.set(N('BitsPerComponent'), PDFNumber.of(bpc));
  d.set(N('ColorSpace'), cs);
  for (const k of KEEP_IMG_KEYS) { const v = old.dict.get(N(k)); if (v !== undefined) d.set(N(k), v); }
  if (smask) d.set(N('SMask'), smask);
  if (dropMask) d.delete(N('Mask'));
  return ns;
}
async function compressRun() {
  const A = await analyze();
  busy.on('กำลังบีบอัด', 'เตรียมไฟล์');
  const before = S.bytes.length;
  const st = { resampled: 0, recompressed: 0, skippedCMYK: 0, unsupported: 0, kept: 0, dupes: 0, thumbs: 0 };
  const doc = await PDFDocument.load(S.bytes, LOAD_OPTS); const c = doc.context; CUR = c;
  try {
    if (C.dropThumbs) for (const p of doc.getPages()) if (p.node.has(N('Thumb'))) { p.node.delete(N('Thumb')); st.thumbs++; }
    if (C.preset !== 'lossless') {
      const recs = [...A.images.values()].filter(r => r.ref && r.uses.length);
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i]; busy.set(i / recs.length, `ภาพ ${i + 1}/${recs.length} · ${r.meta.w}×${r.meta.h}`); await yieldUI();
        const s = c.lookup(r.ref); if (!(s instanceof PDFRawStream)) continue;
        const m = imageMeta(s);
        if (m.imageMask || m.bpc < 8 || m.w * m.h < 4096 || m.cs.indexed || m.matte || m.mask instanceof PDFArray) { st.kept++; continue; }
        if (!['RGB', 'Gray', 'CMYK'].includes(m.cs.fam) || (m.cs.fam === 'CMYK' && m.cs.n !== 4)) { st.kept++; continue; }
        if (m.cs.fam === 'CMYK' && C.skipCMYK) { st.skippedCMYK++; continue; }
        const isJpeg = m.imgFilter === 'DCTDecode';
        if (!isJpeg && !GENERIC.has(m.imgFilter) && m.imgFilter !== 'ไม่บีบอัด') { st.unsupported++; continue; }
        const eff = Math.min(...r.uses.map(u => u.dpi || 1e9));
        let scale = eff > 0 && eff < 1e9 ? C.dpi / eff : 1; if (scale > 0.85) scale = 1;
        if (scale === 1 && !isJpeg && !C.flateToJpeg) { st.kept++; continue; }
        let img; try { img = await decodeImage(s, { withAlpha: false }); } catch { st.unsupported++; continue; }
        if (!isJpeg && scale === 1 && (img.w * img.h < 40000 || looksFlat(img))) { st.kept++; continue; }
        if (!isJpeg && looksFlat(img)) { st.kept++; continue; }
        const w2 = Math.max(1, Math.round(img.w * scale)), h2 = Math.max(1, Math.round(img.h * scale));
        const gray = m.cs.fam === 'Gray';
        const jpg = await encodeJPEGFrom(img, w2, h2, C.q, gray);
        let oldSize = m.bytes, newSize = jpg.length, smaskRef = null;
        if (m.smask && (w2 !== img.w || h2 !== img.h)) {
          try {
            const ms = c.lookup(m.smask); const a = await decodeImage(ms, { withAlpha: false });
            const sc = await scaleCanvas(rgbaToCanvas(a), w2, h2); const d = sc.getContext('2d').getImageData(0, 0, w2, h2).data;
            const g = new Uint8Array(w2 * h2); for (let k = 0; k < g.length; k++) g[k] = d[k * 4];
            const sm = c.flateStream(g, { Type: 'XObject', Subtype: 'Image', Width: w2, Height: h2, ColorSpace: 'DeviceGray', BitsPerComponent: 8 });
            oldSize += imageMeta(ms).bytes; newSize += sm.contents.length; smaskRef = c.register(sm);
          } catch { st.kept++; continue; }
        }
        if (newSize > oldSize * 0.9) { if (smaskRef) c.delete(smaskRef); st.kept++; continue; }
        const csObj = m.cs.fam === 'CMYK' ? N('DeviceRGB') : (s.dict.get(N('ColorSpace')) || N(gray ? 'DeviceGray' : 'DeviceRGB'));
        c.assign(r.ref, newImageStream(c, s, jpg, 'DCTDecode', { w: w2, h: h2, cs: csObj, smask: smaskRef }));
        scale < 1 ? st.resampled++ : st.recompressed++;
      }
    }
    if (C.dedupe) { busy.set(0.95, 'ลบข้อมูลที่ซ้ำกัน'); await sleep(0); st.dupes = dedupeStreams(doc); }
    busy.set(0.98, 'บันทึกไฟล์'); await sleep(0);
    const out = await saveDoc(doc);
    busy.off();
    lastCompress = { before, after: out.length, st };
    if (out.length < before) { await commit(out, 'บีบอัด'); lastCompress.v = S.version; renderAll(); toast(`ลดลง ${Math.round((1 - out.length / before) * 100)}% เหลือ ${fmtBytes(out.length)}`); }
    else { lastCompress.v = S.version; lastCompress.noGain = true; renderAll(); toast('ไฟล์นี้ถูกบีบอัดไว้ดีแล้ว ลดขนาดเพิ่มไม่ได้ด้วยค่านี้'); }
  } catch (e) { busy.off(); console.error(e); toast('บีบอัดไม่สำเร็จ: ' + (e.message || e)); }
  finally { CUR = null; }
}
async function viewCompress() {
  const A = await analyze();
  const imgs = [...A.images.values()].filter(r => r.uses.length);
  const cmyk = imgs.filter(r => r.meta.cs.fam === 'CMYK').length;
  const imgBytes = imgs.reduce((s, r) => s + r.meta.bytes, 0);
  const presetBtns = CPRESETS.map(p => h('button', { class: 'choice', type: 'button', 'aria-pressed': String(C.preset === p.id), onclick: () => { C.preset = p.id; if (p.dpi) { C.dpi = p.dpi; C.q = p.q; } renderAll(); } },
    h('b', null, p.name), h('small', null, p.dpi ? `ภาพ ≤ ${p.dpi} dpi · JPEG ${p.q}%` : 'ภาพไม่เปลี่ยน'), h('small', null, p.sub)));
  const dpiIn = h('input', { type: 'number', id: 'cDpi', min: '50', max: '600', value: C.dpi, oninput: e => { C.dpi = Math.max(50, +e.target.value || 150); } });
  const qOut = h('span', { class: 'num' }, C.q + '%');
  const qIn = h('input', { type: 'range', id: 'cQ', min: '30', max: '95', value: C.q, oninput: e => { C.q = +e.target.value; qOut.textContent = C.q + '%'; } });
  const rast = C.preset === 'small' && C.rasterize;
  const cb = (id, key, label, sub) => h('label', { class: 'opt', style: rast ? 'opacity:.5' : null }, h('input', { type: 'checkbox', id, checked: C[key], disabled: rast, onchange: e => { C[key] = e.target.checked; } }), h('span', null, label, sub ? h('br') : null, sub ? h('small', { class: 'muted' }, sub) : null));
  const res = lastCompress && lastCompress.v === S.version ? lastCompress : null;
  return h('div', { style: 'display:grid;gap:16px' },
    res ? h('section', { class: 'panel' }, h('h2', null, res.noGain ? 'ลดขนาดเพิ่มไม่ได้' : 'ผลการบีบอัด'),
      h('div', { class: 'tiles' },
        h('div', { class: 'tile' }, h('span', { class: 'lbl' }, 'ก่อน'), h('span', { class: 'val' }, fmtBytes(res.before))),
        h('div', { class: 'tile' }, h('span', { class: 'lbl' }, 'หลัง'), h('span', { class: 'val' }, fmtBytes(res.after)), h('span', { class: 'sub' }, res.noGain ? 'ไม่ได้นำไปใช้' : `ลดลง ${Math.round((1 - res.after / res.before) * 100)}%`)),
        res.st.raster ? h('div', { class: 'tile' }, h('span', { class: 'lbl' }, 'แปลงเป็นภาพ'), h('span', { class: 'val' }, res.st.raster + ' หน้า'), h('span', { class: 'sub' }, res.st.rasterDpi)) : h('div', { class: 'tile' }, h('span', { class: 'lbl' }, 'ภาพที่ลดความละเอียด'), h('span', { class: 'val' }, res.st.resampled)),
        h('div', { class: 'tile' }, h('span', { class: 'lbl' }, 'ภาพที่บีบใหม่'), h('span', { class: 'val' }, res.st.recompressed)),
        h('div', { class: 'tile' }, h('span', { class: 'lbl' }, 'ข้อมูลซ้ำที่รวม'), h('span', { class: 'val' }, res.st.dupes))),
      h('p', { class: 'muted' }, [res.st.skippedCMYK ? `ข้ามภาพ CMYK ${res.st.skippedCMYK} ภาพ` : '', res.st.kept ? `คงภาพเดิม ${res.st.kept} ภาพ (เล็ก กราฟิกสีน้อย หรือบีบแล้วไม่เล็กลง)` : '', res.st.unsupported ? `ภาพรูปแบบพิเศษที่ไม่แตะ ${res.st.unsupported} ภาพ` : ''].filter(Boolean).join(' · ')),
      res.noGain ? null : h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: savePDF }, ic('floppy-disk'), 'บันทึก PDF ที่บีบอัดแล้ว'), h('button', { class: 'btn', type: 'button', onclick: undo }, ic('rotate-left'), 'ย้อนกลับไปไฟล์ก่อนบีบ'))) : null,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', null, 'บีบอัด PDF'), h('small', { class: 'muted' }, `ภาพ ${imgs.length} ภาพ รวม ${fmtBytes(imgBytes)} (${S.bytes.length ? Math.round(imgBytes / S.bytes.length * 100) : 0}% ของไฟล์)`)),
      h('div', { class: 'choices' }, presetBtns),
      !rast && S.bytes.length > 300 * 1024 && imgBytes / S.bytes.length < 0.35 ? h('div', { class: 'note warn' }, `ภาพคิดเป็นแค่ ${Math.round(imgBytes / S.bytes.length * 100)}% ของไฟล์ ขนาดส่วนใหญ่มาจากเวกเตอร์ ฟอนต์ หรือข้อมูลอื่น การลดความละเอียดภาพจึงช่วยได้น้อย ถ้าต้องการไฟล์เล็กมาก ให้เลือก “เล็กที่สุด” แล้วติ๊ก “แปลงทุกหน้าเป็นภาพ”`) : null,
      C.preset !== 'lossless' ? h('div', { class: 'row', style: 'gap:24px' },
        h('label', { class: 'field' }, h('span', null, 'ความละเอียดภาพสูงสุด (dpi)'), dpiIn),
        h('label', { class: 'field', style: 'min-width:220px' }, h('span', null, 'คุณภาพ JPEG ', qOut), qIn)) : null,
      h('div', { style: 'display:grid;gap:6px' },
        C.preset !== 'lossless' ? cb('cCmyk', 'skipCMYK', 'ไม่แตะภาพ CMYK', cmyk ? `ไฟล์นี้มีภาพ CMYK ${cmyk} ภาพ ถ้าจะส่งโรงพิมพ์ควรติ๊กไว้ ระบบสีจะคงเดิม` : 'คงระบบสีงานพิมพ์ไว้') : null,
        C.preset !== 'lossless' ? cb('cFlate', 'flateToJpeg', 'แปลงภาพถ่ายที่เก็บแบบ lossless เป็น JPEG', 'ภาพกราฟิกสีน้อยและภาพตัวอักษรจะถูกข้ามอัตโนมัติ') : null,
        cb('cDedupe', 'dedupe', 'รวมข้อมูลที่ฝังซ้ำ', 'เช่น โปรไฟล์สีหรือภาพเดียวกันที่ถูกฝังหลายครั้ง (ไม่สูญเสียอะไร)'),
        cb('cThumb', 'dropThumbs', 'ลบภาพย่อหน้าที่ฝังไว้ (Thumbnail)', 'โปรแกรมอ่าน PDF สร้างภาพย่อเองได้'),
        C.preset === 'small' ? h('label', { class: 'opt', style: 'margin-top:8px;padding-top:10px;border-top:1px dashed var(--line)' },
          h('input', { type: 'checkbox', id: 'cRaster', checked: C.rasterize, onchange: e => { C.rasterize = e.target.checked; renderAll(); } }),
          h('span', null, h('b', null, 'แปลงทุกหน้าเป็นภาพ'), ` (ที่ ${C.dpi} dpi, JPEG ${C.q}%)`, h('br'),
            h('small', { class: 'muted' }, 'ไฟล์เล็กลงมากกับเอกสารที่มีเวกเตอร์/ฟอนต์หนัก แต่ข้อความจะคัดลอกและค้นหาไม่ได้ ฟอร์มถูกฝังเป็นภาพ บุ๊กมาร์กและลิงก์ในหน้ายังใช้ได้'))) : null),
      rast ? h('div', { class: 'note warn' }, 'โหมดนี้เปลี่ยนเนื้อหาเป็นภาพ: ตัวอักษรไม่เป็นเส้นแล้ว เลือก/คัดลอก/ค้นหาข้อความไม่ได้ ระบบจะใช้ผลลัพธ์เมื่อไฟล์เล็กลงจริงเท่านั้น และกด “ย้อนกลับ” ได้เสมอ')
        : h('div', { class: 'note' }, 'ตัวอักษร เส้นเวกเตอร์ ฟอร์ม ลิงก์ บุ๊กมาร์ก และ metadata ไม่ถูกแตะ ระบบจะเปลี่ยนเฉพาะภาพที่ละเอียดเกินค่าที่ตั้ง และใช้ผลลัพธ์เมื่อไฟล์เล็กลงจริงเท่านั้น'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: () => rast ? rasterizeRun() : compressRun() }, ic('file-zipper'), rast ? 'แปลงเป็นภาพและบีบอัด' : 'เริ่มบีบอัด')))
  );
}

/** แปลงทุกหน้าเป็นภาพ JPEG แทนที่เนื้อหาเดิมในหน้าเดิม (บุ๊กมาร์กและ metadata จึงยังอยู่) */
async function rasterizeRun() {
  const A = await analyze();
  const before = S.bytes.length, n = S.pj.numPages;
  const grayDoc = [...A.fams].every(f => f === 'Gray' || f === 'Mask' || f === 'Pattern');
  busy.on('กำลังแปลงหน้าเป็นภาพ');
  const doc = await PDFDocument.load(S.bytes, LOAD_OPTS); const c = doc.context; CUR = c;
  const dpis = [];
  try {
    const pages = doc.getPages();
    for (let i = 0; i < n; i++) {
      // หน้าสแกนที่ละเอียดต่ำกว่าค่าที่ตั้ง ไม่ขยายเกินต้นฉบับ
      const nat = pageImgDpi(A, i), cover = pageImgCover(A, i);
      const dpi = nat && cover >= 0.85 ? Math.min(C.dpi, Math.max(72, Math.round(nat))) : C.dpi;
      dpis.push(dpi);
      busy.set(i / n, `หน้า ${i + 1}/${n} · ${dpi} dpi`);
      const pg = await S.pj.getPage(i + 1);
      const v1 = pg.getViewport({ scale: 1 }); let sc = dpi / 72;
      if (v1.width * v1.height * sc * sc > MAX_PX) sc = Math.sqrt(MAX_PX / (v1.width * v1.height));
      const vp = pg.getViewport({ scale: sc });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const g = cv.getContext('2d', { alpha: false }); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: g, viewport: vp, intent: 'print' }).promise; pg.cleanup();
      let jpg;
      if (grayDoc) { const d = g.getImageData(0, 0, cv.width, cv.height).data; const gr = new Uint8Array(cv.width * cv.height); for (let k = 0; k < gr.length; k++) gr[k] = d[k * 4]; jpg = encodeGrayJPEG(gr, cv.width, cv.height, C.q); }
      else jpg = new Uint8Array(await (await canvasBlob(cv, 'image/jpeg', C.q / 100)).arrayBuffer());
      const img = c.register(c.stream(jpg, { Type: 'XObject', Subtype: 'Image', Width: cv.width, Height: cv.height, ColorSpace: grayDoc ? 'DeviceGray' : 'DeviceRGB', BitsPerComponent: 8, Filter: 'DCTDecode' }));
      cv.width = cv.height = 0;
      const leaf = pages[i].node, W = v1.width, H = v1.height;
      // ลิงก์: เก็บไว้เมื่อหน้าไม่ได้หมุน (เลื่อนพิกัดตาม CropBox)
      const rot = pages[i].getRotation().angle % 360, cb = pages[i].getCropBox();
      const an = c.lookup(leaf.get(N('Annots'))); const keep = [];
      if (an instanceof PDFArray && rot === 0) for (const a of an.asArray()) {
        const ad = c.lookup(a); if (!(ad instanceof PDFDict) || nameOf(ad.get(N('Subtype'))) !== 'Link') continue;
        const r = nums(c.lookup(ad.get(N('Rect')))); if (!r) continue;
        ad.set(N('Rect'), c.obj([r[0] - cb.x, r[1] - cb.y, r[2] - cb.x, r[3] - cb.y])); ad.delete(N('P')); keep.push(a);
      }
      for (const k of ['Annots', 'CropBox', 'BleedBox', 'TrimBox', 'ArtBox', 'Rotate', 'Group', 'StructParents', 'Thumb', 'PieceInfo', 'UserUnit']) leaf.delete(N(k));
      if (keep.length) leaf.set(N('Annots'), c.obj(keep));
      leaf.set(N('MediaBox'), c.obj([0, 0, W, H]));
      leaf.set(N('Resources'), c.obj({ XObject: { Im0: img } }));
      leaf.set(N('Contents'), c.register(c.stream(`q ${f4(W)} 0 0 ${f4(H)} 0 0 cm /Im0 Do Q`)));
      await yieldUI();
    }
    // ฟอร์มและโครงสร้างแท็กไม่ตรงกับเนื้อหาแล้ว
    for (const k of ['AcroForm', 'StructTreeRoot', 'MarkInfo', 'OCProperties']) doc.catalog.delete(N(k));
    busy.set(0.98, 'บันทึกไฟล์'); await sleep(0);
    const out = await saveDoc(doc);
    busy.off();
    const lo = Math.min(...dpis), hi = Math.max(...dpis);
    lastCompress = { before, after: out.length, st: { raster: n, rasterDpi: `${lo === hi ? lo : lo + '–' + hi} dpi${grayDoc ? ' · เทา' : ''}`, resampled: 0, recompressed: 0, dupes: 0, kept: 0, skippedCMYK: 0, unsupported: 0 } };
    if (out.length < before) { await commit(out, 'แปลงเป็นภาพ'); lastCompress.v = S.version; renderAll(); toast(`ลดลง ${Math.round((1 - out.length / before) * 100)}% เหลือ ${fmtBytes(out.length)}`); }
    else { lastCompress.v = S.version; lastCompress.noGain = true; renderAll(); toast(`แปลงเป็นภาพแล้วได้ ${fmtBytes(out.length)} ใหญ่กว่าเดิม จึงไม่ใช้ผลนี้ ลองลด dpi หรือคุณภาพ`, 6000); }
  } catch (e) { busy.off(); console.error(e); toast('แปลงไม่สำเร็จ: ' + (e.message || e)); }
  finally { CUR = null; }
}

/* ================= ขาวดำ ================= */
const G = { mode: 'overlay', overlayAfter: true, q: 90, range: '' };
let lastGray = null;
function grayRewrite(bytes, res, stats) {
  const edits = []; let fill = { k: 'gray' }, stroke = { k: 'gray' }; const st = [];
  const kindOf = info => info.indexed ? 'other' : info.fam === 'Gray' ? 'gray' : info.fam === 'RGB' && info.n === 3 ? 'rgb' : info.fam === 'CMYK' && info.n === 4 && !info.devn && !info.sep ? 'cmyk' : info.fam === 'Lab' ? 'lab' : 'other';
  const toGray = (k, v) => k === 'rgb' ? lumOf(v[0], v[1], v[2]) : k === 'cmyk' ? (0.3 * (1 - v[0]) + 0.59 * (1 - v[1]) + 0.11 * (1 - v[2])) * (1 - v[3]) : k === 'lab' ? clamp01(v[0] / 100) : v[0];
  parseContent(bytes, (op, a, s, e) => {
    switch (op) {
      case 'q': st.push([fill, stroke]); break;
      case 'Q': if (st.length) [fill, stroke] = st.pop(); break;
      case 'rg': case 'RG': { const v = numOps(a); if (v.length >= 3) { edits.push([s, e, `${f4(clamp01(toGray('rgb', v.slice(-3))))} ${op === 'rg' ? 'g' : 'G'}`]); stats.ops++; if (op === 'rg') fill = { k: 'gray' }; else stroke = { k: 'gray' }; } break; }
      case 'k': case 'K': { const v = numOps(a); if (v.length >= 4) { edits.push([s, e, `${f4(clamp01(toGray('cmyk', v.slice(-4))))} ${op === 'k' ? 'g' : 'G'}`]); stats.ops++; if (op === 'k') fill = { k: 'gray' }; else stroke = { k: 'gray' }; } break; }
      case 'g': fill = { k: 'gray' }; break;
      case 'G': stroke = { k: 'gray' }; break;
      case 'cs': case 'CS': {
        const nm = lastName(a); if (!nm) break; const info = resolveCSName(nm, res); const k = kindOf(info);
        if (k === 'rgb' || k === 'cmyk' || k === 'lab') { edits.push([s, e, `/DeviceGray ${op}`]); stats.ops++; }
        const stt = { k, n: info.n }; if (op === 'cs') fill = stt; else stroke = stt;
        break;
      }
      case 'sc': case 'scn': case 'SC': case 'SCN': {
        const cur = (op === 'sc' || op === 'scn') ? fill : stroke;
        if (cur.k === 'rgb' || cur.k === 'cmyk' || cur.k === 'lab') { const v = numOps(a); if (v.length === cur.n && !lastName(a)) { edits.push([s, e, `${f4(clamp01(toGray(cur.k, v)))} ${op}`]); stats.ops++; } }
        else if (cur.k === 'other') stats.leftover++;
        break;
      }
      case 'sh': stats.leftover++; break;
      case 'BI': stats.leftover++; break;
    }
  });
  if (!edits.length) return null;
  const enc = new TextEncoder(), parts = []; let pos = 0;
  for (const [s, e, t] of edits) { parts.push(bytes.subarray(pos, s), enc.encode(t)); pos = e; }
  parts.push(bytes.subarray(pos));
  return concatBytes(parts, false);
}
function replaceStreamData(c, ref, newBytes) {
  const old = c.lookup(ref); const ns = c.flateStream(newBytes, {});
  for (const [k, v] of old.dict.entries()) { const kn = k.decodeText(); if (!['Filter', 'DecodeParms', 'Length', 'DL', 'DP'].includes(kn)) ns.dict.set(k, v); }
  c.assign(ref, ns);
}
function wrapContents(c, leaf, preText, postText) {
  const pre = c.register(c.stream(preText)); const post = c.register(c.stream(postText));
  const cont = leaf.get(N('Contents')); const cl = c.lookup(cont); let refs = [];
  if (cl instanceof PDFArray) refs = cl.asArray(); else if (cont instanceof PDFRef) refs = [cont]; else if (cl instanceof PDFStream) refs = [c.register(cl)];
  leaf.set(N('Contents'), c.obj([pre, ...refs, post]));
}
function addOverlay(c, leaf, gsRef) {
  let res = c.lookup(leaf.get(N('Resources'))); if (!(res instanceof PDFDict)) { res = c.obj({}); leaf.set(N('Resources'), res); }
  let eg = c.lookup(res.get(N('ExtGState'))); if (!(eg instanceof PDFDict)) { eg = c.obj({}); res.set(N('ExtGState'), eg); }
  let name = 'GSgray', k = 0;
  while (eg.has(N(name)) && eg.get(N(name)) !== gsRef) name = 'GSgray' + (++k);
  eg.set(N(name), gsRef);
  const mb = nums(c.lookup(leaf.get(N('MediaBox')))) || [0, 0, 612, 792];
  const x = Math.min(mb[0], mb[2]), y = Math.min(mb[1], mb[3]), w = Math.abs(mb[2] - mb[0]), hh = Math.abs(mb[3] - mb[1]);
  const box = `${f4(x)} ${f4(y)} ${f4(w)} ${f4(hh)} re f`;
  // พื้นขาวทึบใต้เนื้อหา เพื่อให้โหมดผสมสีมีฉากหลังจริง (กระดาษก็ขาวอยู่แล้ว)
  wrapContents(c, leaf, `q 1 g ${box} Q\nq\n`, `\nQ\nq /${name} gs 0.5 g ${box} Q\n`);
}
function parseRange(txt, n) {
  const t = (txt || '').trim(); if (!t) return Array.from({ length: n }, (_, i) => i);
  const out = new Set();
  for (const part of t.split(/[,\s]+/)) {
    if (!part) continue; const m = /^(\d*)\s*-\s*(\d*)$/.exec(part);
    if (m) { const a = m[1] ? +m[1] : 1, b = m[2] ? +m[2] : n; for (let i = Math.max(1, a); i <= Math.min(n, b); i++) out.add(i - 1); }
    else if (/^\d+$/.test(part)) { const v = +part; if (v >= 1 && v <= n) out.add(v - 1); }
  }
  return [...out].sort((a, b) => a - b);
}
async function grayImage(c, ref, stats) {
  const s = c.lookup(ref); if (!(s instanceof PDFRawStream)) return;
  const m = imageMeta(s);
  if (m.imageMask || (m.cs.fam === 'Gray' && !m.cs.indexed)) return;
  if (m.cs.indexed) {
    const base = m.cs.base; const lut = strBytes(m.cs.lookupObj); if (!lut) { stats.imgLeft++; return; }
    const conv = compToRGB(base), comps = new Float32Array(base.n), o = [0, 0, 0]; let hex = '';
    for (let i = 0; i <= m.cs.hival; i++) { for (let k = 0; k < base.n; k++) comps[k] = (lut[i * base.n + k] ?? 0) / 255; conv(comps, o, 0); hex += Math.round(clamp01(lumOf(o[0], o[1], o[2]) / 255) * 255).toString(16).padStart(2, '0'); }
    s.dict.set(N('ColorSpace'), c.obj([N('Indexed'), N('DeviceGray'), PDFNumber.of(m.cs.hival), PDFHexString.of(hex)]));
    stats.imgs++; return;
  }
  if (m.mask instanceof PDFArray) { stats.imgLeft++; return; }
  let img; try { img = await decodeImage(s, { withAlpha: false }); } catch { stats.imgLeft++; return; }
  const gr = new Uint8Array(img.w * img.h); const d = img.rgba;
  for (let i = 0; i < gr.length; i++) gr[i] = lumOf(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  const isJpeg = m.imgFilter === 'DCTDecode';
  const data = isJpeg ? encodeGrayJPEG(gr, img.w, img.h, G.q) : gr;
  c.assign(ref, newImageStream(c, s, data, isJpeg ? 'DCTDecode' : 'FlateDecode', { w: img.w, h: img.h, cs: N('DeviceGray') }));
  stats.imgs++;
}
async function grayRun() {
  busy.on('กำลังแปลงเป็นขาวดำ');
  const before = S.bytes;
  const doc = await PDFDocument.load(S.bytes, LOAD_OPTS); const c = doc.context; CUR = c;
  const stats = { ops: 0, leftover: 0, imgs: 0, imgLeft: 0, forms: 0 };
  try {
    materializeInherited(doc);
    const pages = doc.getPages(); const idx = parseRange(G.range, pages.length);
    if (!idx.length) { busy.off(); toast('ช่วงหน้าไม่ถูกต้อง'); return; }
    if (G.mode === 'convert') {
      const doneForms = new Set(), images = new Set();
      const walkRes = (res, depth) => {
        if (!(res instanceof PDFDict) || depth > 12) return;
        const xd = dget(res, 'XObject');
        if (xd instanceof PDFDict) for (const [, v] of xd.entries()) {
          if (!(v instanceof PDFRef)) continue; const xo = c.lookup(v); if (!(xo instanceof PDFRawStream)) continue;
          const sub = nameOf(dget(xo, 'Subtype'));
          if (sub === 'Image') images.add(v);
          else if (sub === 'Form') processForm(v, res, depth);
        }
        const pd = dget(res, 'Pattern');
        if (pd instanceof PDFDict) for (const [, v] of pd.entries()) { if (v instanceof PDFRef && c.lookup(v) instanceof PDFRawStream && num(dget(c.lookup(v), 'PatternType')) === 1) processForm(v, res, depth); else stats.leftover++; }
      };
      const processForm = (ref, parentRes, depth) => {
        if (doneForms.has(ref.tag)) return; doneForms.add(ref.tag);
        const s = c.lookup(ref); let dec; try { dec = decodeGeneric(s); } catch { return; } if (dec.rest.length) return;
        const res = dget(s, 'Resources') || parentRes;
        const nb = grayRewrite(dec.data, res, stats); if (nb) { replaceStreamData(c, ref, nb); stats.forms++; }
        walkRes(res, depth + 1);
      };
      for (let n = 0; n < idx.length; n++) {
        const leaf = pages[idx[n]].node; const res = c.lookup(leaf.get(N('Resources')));
        const nb = grayRewrite(pageContentBytes(leaf), res, stats);
        if (nb) leaf.set(N('Contents'), c.register(c.flateStream(nb, {})));
        walkRes(res, 0);
        const an = c.lookup(leaf.get(N('Annots')));
        if (an instanceof PDFArray) for (const a of an.asArray()) {
          const ad = c.lookup(a); const ap = dget(ad, 'AP'); const nn = ap && ap.get(N('N'));
          if (nn instanceof PDFRef && c.lookup(nn) instanceof PDFRawStream) processForm(nn, res, 0);
          else if (c.lookup(nn) instanceof PDFDict) for (const [, v] of c.lookup(nn).entries()) if (v instanceof PDFRef) processForm(v, res, 0);
        }
        busy.set(n / idx.length * 0.4, `หน้า ${idx[n] + 1}`); await yieldUI();
      }
      const list = [...images];
      for (let i = 0; i < list.length; i++) { busy.set(0.4 + 0.55 * i / list.length, `ภาพ ${i + 1}/${list.length}`); await yieldUI(); await grayImage(c, list[i], stats); }
    }
    if (G.mode === 'overlay' || G.overlayAfter) {
      const gs = c.register(c.obj({ Type: 'ExtGState', BM: 'Saturation', ca: 1, CA: 1 }));
      for (const i of idx) addOverlay(c, pages[i].node, gs);
    }
    busy.set(0.97, 'บันทึกไฟล์'); await sleep(0);
    const out = await saveDoc(doc);
    busy.off();
    await commit(out, 'ขาวดำ');
    lastGray = { v: S.version, before, stats, mode: G.mode, pages: idx.length };
    renderAll();
  } catch (e) { busy.off(); console.error(e); toast('แปลงไม่สำเร็จ: ' + (e.message || e)); }
  finally { CUR = null; }
}
async function renderPreview(pjDoc, pageNo, maxW = 420) {
  const pg = await pjDoc.getPage(pageNo); const vp0 = pg.getViewport({ scale: 1 }); const vp = pg.getViewport({ scale: Math.min(2, maxW / vp0.width) * (window.devicePixelRatio > 1 ? 1.5 : 1) });
  const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height); cv.style.width = Math.min(maxW, vp0.width * Math.min(2, maxW / vp0.width)) + 'px';
  await pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise; return cv;
}
async function viewGray() {
  const A = await analyze();
  const modeBtn = (id, title, sub) => h('button', { class: 'choice', type: 'button', 'aria-pressed': String(G.mode === id), onclick: () => { G.mode = id; renderAll(); } }, h('b', null, title), h('small', null, sub));
  const panel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'แปลงเป็นขาวดำ (Grayscale)'), h('small', { class: 'muted' }, `ระบบสีตอนนี้: ${colorSummary(A)}`)),
    h('div', { class: 'choices' },
      modeBtn('overlay', 'ซ้อนชั้นเทา (เร็ว ไม่แตะเนื้อหา)', 'วางชั้นโปร่งใสโหมด Saturation ทับทุกหน้า สีเดิมยังอยู่ในไฟล์ ย้อนกลับได้ ข้อความยังค้นหาได้'),
      modeBtn('convert', 'แปลงข้อมูลสีจริง', 'เปลี่ยนคำสั่งสี RGB/CMYK เป็น DeviceGray และแปลงภาพเป็นภาพเทา เหมาะส่งโรงพิมพ์ ขนาดไฟล์มักเล็กลง')),
    h('div', { class: 'row', style: 'gap:24px' },
      h('label', { class: 'field' }, h('span', null, 'หน้า (เว้นว่าง = ทุกหน้า) เช่น 1-3,5'), h('input', { type: 'text', id: 'gRange', value: G.range, placeholder: 'ทุกหน้า', oninput: e => { G.range = e.target.value; } })),
      G.mode === 'convert' ? h('label', { class: 'field' }, h('span', null, 'คุณภาพภาพ JPEG เทา'), h('input', { type: 'number', id: 'gQ', min: '50', max: '100', value: G.q, oninput: e => { G.q = Math.max(50, Math.min(100, +e.target.value || 90)); } })) : null),
    G.mode === 'convert' ? h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'gOv', checked: G.overlayAfter, onchange: e => { G.overlayAfter = e.target.checked; } }), h('span', null, 'ซ้อนชั้นเทาทับอีกชั้นเพื่อกันส่วนที่แปลงตรงๆ ไม่ได้', h('br'), h('small', { class: 'muted' }, 'เช่น ไล่เฉดสี สีพิเศษ (Spot) ภาพ JPEG 2000 และลายเติม (pattern)'))) : null,
    h('div', { class: 'note' }, G.mode === 'overlay' ? 'แสดงผลเป็นเทาใน Acrobat, Chrome, Edge, Preview และโปรแกรมที่รองรับ transparency เครื่องพิมพ์/โปรแกรมรุ่นเก่ามากอาจยังเห็นสี ถ้าต้องการข้อมูลเทาจริงให้เลือก “แปลงข้อมูลสีจริง”' : 'ตำแหน่ง ตัวอักษร และเวกเตอร์ไม่เปลี่ยน เปลี่ยนเฉพาะค่าสี ภาพสีจะถูกแปลงเป็นภาพเทาที่ความละเอียดเดิม'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: grayRun }, ic('circle-half-stroke'), 'แปลงเป็นขาวดำ')));
  const out = h('div', { style: 'display:grid;gap:16px' });
  if (lastGray && lastGray.v === S.version) {
    const st = lastGray.stats;
    const res = h('section', { class: 'panel' }, h('h2', null, 'ผลลัพธ์'),
      h('p', null, lastGray.mode === 'overlay' ? `ซ้อนชั้นเทาแล้ว ${lastGray.pages} หน้า` : `แปลงคำสั่งสี ${st.ops.toLocaleString('th-TH')} จุด · ภาพ ${st.imgs} ภาพ · ฟอร์มย่อย ${st.forms}${st.imgLeft ? ` · ภาพที่แปลงตรงไม่ได้ ${st.imgLeft}` : ''}${st.leftover ? ` · ส่วนที่ใช้ชั้นซ้อนช่วย ${st.leftover}` : ''}`),
      h('p', { class: 'muted' }, `ขนาดไฟล์ ${fmtBytes(lastGray.before.length)} → ${fmtBytes(S.bytes.length)}`));
    const cmp = h('div', { class: 'compare' }); res.append(cmp);
    res.append(h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onclick: savePDF }, ic('floppy-disk'), 'บันทึก PDF ขาวดำ'), h('button', { class: 'btn', type: 'button', onclick: undo }, ic('rotate-left'), 'ย้อนกลับเป็นสี')));
    out.append(res);
    (async () => {
      try {
        const bd = await openPdfjs(lastGray.before); const pn = Math.min(1, S.pj.numPages);
        const first = parseRange(G.range, S.pj.numPages)[0] + 1 || pn;
        cmp.append(h('figure', null, await renderPreview(bd, first, 360), h('figcaption', { class: 'muted' }, `ก่อน · หน้า ${first}`)));
        cmp.append(h('figure', null, await renderPreview(S.pj, first, 360), h('figcaption', { class: 'muted' }, `หลัง · หน้า ${first}`)));
        bd.destroy();
      } catch (e) { console.warn(e); }
    })();
  }
  out.append(panel);
  return out;
}
