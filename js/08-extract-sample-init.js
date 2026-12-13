/* ================= ดึงรูปภาพ ================= */
const X = { format: 'orig', minPx: 0, alpha: true, unplaced: false };
const previewQueue = []; let previewBusy = false;
function queuePreview(fn) { previewQueue.push(fn); if (!previewBusy) pumpPreview(); }
async function pumpPreview() { previewBusy = true; while (previewQueue.length) { const f = previewQueue.shift(); try { await f(); } catch { } await sleep(0); } previewBusy = false; }
function imageList(A) {
  return [...A.images.values()]
    .filter(r => (X.unplaced || r.uses.length) && Math.min(r.meta.w, r.meta.h) >= X.minPx)
    .sort((a, b) => (a.uses[0]?.page ?? 1e9) - (b.uses[0]?.page ?? 1e9));
}
function namesFor(list) {
  const per = new Map();
  return list.map(r => { const p = r.uses.length ? r.uses[0].page + 1 : 0; const k = (per.get(p) || 0) + 1; per.set(p, k); return `${S.base}_หน้า${pad(p)}_${pad(k, 2)}_${r.meta.w}x${r.meta.h}`; });
}
async function imageFile(r) {
  const s = r.s;
  if (X.format === 'orig') {
    const { data, rest } = decodeGeneric(s);
    if (rest.length === 1 && rest[0].f === 'DCTDecode') return { ext: 'jpg', data };
    if (rest.length === 1 && rest[0].f === 'JPXDecode') return { ext: 'jp2', data };
  }
  const img = await decodeImage(s, { withAlpha: X.alpha });
  return { ext: 'png', data: await canvasBlob(rgbaToCanvas(img), 'image/png') };
}
function pjObj(page, id) {
  const objs = id.startsWith('g_') ? page.commonObjs : page.objs;
  return new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('timeout')), 20000); try { objs.get(id, d => { clearTimeout(t); res(d); }); } catch (e) { clearTimeout(t); rej(e); } });
}
function pjImageToCanvas(d) {
  const c = document.createElement('canvas'); c.width = d.width; c.height = d.height; const g = c.getContext('2d');
  if (d.bitmap) { g.drawImage(d.bitmap, 0, 0); return c; }
  const id = g.createImageData(d.width, d.height), o = id.data, src = d.data, n = d.width * d.height;
  if (d.kind === 3) o.set(src.subarray(0, o.length));
  else if (d.kind === 2) for (let i = 0; i < n; i++) { o[i * 4] = src[i * 3]; o[i * 4 + 1] = src[i * 3 + 1]; o[i * 4 + 2] = src[i * 3 + 2]; o[i * 4 + 3] = 255; }
  else { const rb = (d.width + 7) >> 3; for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) { const v = (src[y * rb + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0; const p = (y * d.width + x) * 4; o[p] = o[p + 1] = o[p + 2] = v; o[p + 3] = 255; } }
  g.putImageData(id, 0, 0); return c;
}
/** ภาพที่ถอดเองไม่ได้ (JBIG2, CCITT, JPEG2000 ฯลฯ) ให้ pdf.js ถอดแทน โดยจับคู่จากหน้าและขนาดพิกเซล */
async function pdfjsFallback(fails, onEach) {
  const byPage = new Map();
  for (const f of fails) { const p = f.r.uses[0]?.page; if (p == null) continue; if (!byPage.has(p)) byPage.set(p, []); byPage.get(p).push(f); }
  for (const [p, list] of byPage) {
    try {
      const pg = await S.pj.getPage(p + 1); const ol = await pg.getOperatorList(); const O = pdfjsLib.OPS; const cands = [];
      for (let i = 0; i < ol.fnArray.length; i++) { const fn = ol.fnArray[i]; if (fn === O.paintImageXObject || fn === O.paintImageXObjectRepeat) { const a = ol.argsArray[i]; cands.push({ id: a[0], w: a[1], h: a[2], used: false }); } }
      for (const f of list) {
        const c = cands.find(x => !x.used && x.w === f.r.meta.w && x.h === f.r.meta.h); if (!c) continue; c.used = true;
        try { const d = await pjObj(pg, c.id); const cv = pjImageToCanvas(d); await onEach(f, cv); } catch { }
      }
    } catch { }
  }
}
async function extractRun(how) {
  const A = await analyze(); const list = imageList(A); const names = namesFor(list);
  const files = [], fails = [];
  busy.on('กำลังดึงรูปภาพ');
  for (let i = 0; i < list.length; i++) {
    busy.set(i / list.length, `${i + 1}/${list.length} · ${list[i].meta.w}×${list[i].meta.h}`); await yieldUI();
    try { const f = await imageFile(list[i]); files.push({ name: names[i] + '.' + f.ext, data: f.data, i }); }
    catch { fails.push({ r: list[i], i }); }
  }
  let still = 0;
  if (fails.length && S.pj) {
    busy.set(0.95, `ถอดภาพรูปแบบพิเศษ ${fails.length} ภาพ`);
    const got = new Set();
    await pdfjsFallback(fails, async (f, cv) => { got.add(f.i); files.push({ name: names[f.i] + '.png', data: await canvasBlob(cv, 'image/png'), i: f.i }); });
    still = fails.filter(f => !got.has(f.i)).length;
  }
  busy.off();
  files.sort((a, b) => a.i - b.i);
  if (still) toast(`ดึงไม่ได้ ${still} ภาพ (รูปแบบที่ไม่รองรับ)`, 5000);
  await deliverFiles(files, `${S.base}_รูปภาพ`, how === 'folder' ? 'folder' : (files.length === 1 ? 'single' : 'zip'));
}
async function viewImages() {
  const A = await analyze(); const list = imageList(A); const names = namesFor(list);
  const total = list.reduce((s, r) => s + r.meta.bytes, 0);
  const unplacedN = [...A.images.values()].filter(r => !r.uses.length).length;
  const grid = h('div', { class: 'img-grid' });
  const io = new IntersectionObserver(ents => { for (const en of ents) if (en.isIntersecting) { io.unobserve(en.target); en.target._load && en.target._load(); } }, { rootMargin: '200px' });
  list.forEach((r, i) => {
    const ph = h('div', { class: 'ph' }, h('small', { class: 'muted' }, r.meta.format));
    ph._load = () => queuePreview(async () => {
      const { data, rest } = decodeGeneric(r.s);
      if (rest.length === 1 && rest[0].f === 'DCTDecode' && r.meta.cs.fam !== 'CMYK') { const u = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' })); ph.textContent = ''; ph.append(h('img', { src: u, alt: names[i], loading: 'lazy' })); return; }
      if (r.meta.w * r.meta.h > 40e6) { ph.textContent = 'ภาพใหญ่มาก'; return; }
      try { const img = await decodeImage(r.s, { withAlpha: true }); const c = rgbaToCanvas(img); const t = document.createElement('canvas'); const sc = Math.min(1, 300 / Math.max(img.w, img.h)); t.width = Math.max(1, img.w * sc); t.height = Math.max(1, img.h * sc); const g = t.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(c, 0, 0, t.width, t.height); ph.textContent = ''; ph.append(t); }
      catch { ph.textContent = r.meta.format + ' (แสดงตัวอย่างไม่ได้ แต่ดึงได้)'; }
    });
    io.observe(ph);
    const u = r.uses.length ? r.uses.slice().sort((a, b) => a.dpi - b.dpi)[0] : null;
    grid.append(h('div', { class: 'img-card' }, ph,
      h('b', { class: 'mono', style: 'font-size:12.5px;overflow-wrap:anywhere' }, names[i]),
      h('div', null, `${r.meta.w} × ${r.meta.h} px · ${fmtBytes(r.meta.bytes)}`),
      h('div', null, famChip(r.meta.cs.fam, r.meta.cs.label)),
      h('div', { class: 'row', style: 'gap:4px' }, h('span', { class: 'muted' }, r.meta.format), u ? dpiChip(u.dpi) : h('span', { class: 'muted' }, 'ไม่ได้วาง')),
      h('button', { class: 'btn sm', type: 'button', onclick: async () => {
        try { const f = await imageFile(r); await saveBlob(names[i] + '.' + f.ext, f.data instanceof Blob ? f.data : new Blob([f.data])); }
        catch { await pdfjsFallback([{ r, i }], async (_, cv) => saveBlob(names[i] + '.png', await canvasBlob(cv, 'image/png'))); }
      } }, ic('download'), 'บันทึกภาพนี้')));
  });
  const fmtBtn = (id, title, sub) => h('button', { class: 'choice', type: 'button', 'aria-pressed': String(X.format === id), onclick: () => { X.format = id; renderAll(); } }, h('b', null, title), h('small', null, sub));
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, `ดึงรูปภาพ ${list.length} ภาพ`), h('small', { class: 'muted' }, `รวม ${fmtBytes(total)} · ความละเอียดต้นฉบับทุกภาพ`)),
    h('div', { class: 'choices' },
      fmtBtn('orig', 'รูปแบบต้นฉบับ (แนะนำ)', 'JPEG ได้ไฟล์เดิมทุกไบต์ ไม่บีบซ้ำ · JPEG 2000 เป็น .jp2 · ที่เหลือเป็น PNG ไม่สูญเสีย'),
      fmtBtn('png', 'PNG ทั้งหมด', 'ถอดทุกภาพเป็น PNG ไม่สูญเสีย ใส่ความโปร่งใสได้ ไฟล์ใหญ่กว่า')),
    h('div', { class: 'row', style: 'gap:22px' },
      h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'xAlpha', checked: X.alpha, onchange: e => { X.alpha = e.target.checked; } }), h('span', null, 'ใส่พื้นโปร่งใส (SMask) ให้ภาพ PNG')),
      h('label', { class: 'field' }, h('span', null, 'ข้ามภาพเล็กกว่า (px)'), h('input', { type: 'number', id: 'xMin', min: '0', value: X.minPx, style: 'width:90px', onchange: e => { X.minPx = Math.max(0, +e.target.value || 0); renderAll(); } })),
      unplacedN ? h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'xUn', checked: X.unplaced, onchange: e => { X.unplaced = e.target.checked; renderAll(); } }), h('span', null, `รวมภาพที่ฝังไว้แต่ไม่ได้แสดงบนหน้า (${unplacedN})`)) : null),
    h('div', { class: 'row' },
      canPickFolder() ? h('button', { class: 'btn primary', type: 'button', onclick: () => extractRun('folder'), disabled: !list.length }, ic('folder-open'), 'บันทึกทั้งหมดลงโฟลเดอร์…') : null,
      h('button', { class: canPickFolder() ? 'btn' : 'btn primary', type: 'button', onclick: () => extractRun('zip'), disabled: !list.length }, ic(list.length === 1 ? 'download' : 'file-zipper'), list.length === 1 ? 'บันทึกภาพ' : `บันทึกทั้งหมดเป็น ZIP (${list.length} ไฟล์)`)),
    h('small', { class: 'muted' }, canPickFolder() ? `เลือกโฟลเดอร์ปลายทาง ระบบจะสร้างโฟลเดอร์ย่อย “${S.base}_รูปภาพ” ให้` : `ZIP มีโฟลเดอร์ “${S.base}_รูปภาพ” อยู่ข้างใน ชื่อไฟล์บอกเลขหน้าและขนาดพิกเซล (การเขียนลงโฟลเดอร์โดยตรงใช้ได้เมื่อเปิดหน้านี้เป็นไฟล์ใน Chrome/Edge)`),
    list.length ? grid : h('p', { class: 'muted' }, 'ไม่พบรูปภาพในไฟล์นี้ (ข้อความและเส้นเวกเตอร์ไม่ใช่รูปภาพ ถ้าต้องการทั้งหน้าเป็นภาพ คลิกขวาที่หน้าในโหมดอ่าน หรือกดปุ่ม “ภาพ” บนแถบเครื่องมืออ่าน)'));
}

/* ================= บันทึกเป็นภาพ ================= */
const E = { format: 'png', dpi: 150, q: 90, range: '', transparent: false };
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b, s, e) { let c = 0xFFFFFFFF; for (let i = s; i < e; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function setDPI(bytes, fmt, dpi) {
  if (fmt === 'png' && bytes[12] === 73 && bytes[13] === 72) { // แทรก pHYs หลัง IHDR
    const ppm = Math.round(dpi / 0.0254), ch = new Uint8Array(21), dv = new DataView(ch.buffer);
    dv.setUint32(0, 9); ch.set([112, 72, 89, 115], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); ch[16] = 1; dv.setUint32(17, crc32(ch, 4, 17));
    const out = new Uint8Array(bytes.length + 21); out.set(bytes.subarray(0, 33)); out.set(ch, 33); out.set(bytes.subarray(33), 54); return out;
  }
  if (fmt === 'jpeg' && bytes[2] === 0xFF && bytes[3] === 0xE0 && bytes[6] === 0x4A && bytes[7] === 0x46) {
    const out = new Uint8Array(bytes); out[13] = 1; out[14] = dpi >> 8; out[15] = dpi & 255; out[16] = dpi >> 8; out[17] = dpi & 255; return out;
  }
  return bytes;
}
const MAX_PX = 120e6;
async function exportRun(how) {
  const n = S.pj.numPages; const idx = parseRange(E.range, n); if (!idx.length) { toast('ช่วงหน้าไม่ถูกต้อง'); return; }
  const ext = E.format === 'jpeg' ? 'jpg' : E.format;
  const files = []; let reduced = 0, webpFallback = false;
  busy.on('กำลังสร้างภาพ');
  for (let k = 0; k < idx.length; k++) {
    const i = idx[k]; busy.set(k / idx.length, `หน้า ${i + 1} (${k + 1}/${idx.length})`);
    const pg = await S.pj.getPage(i + 1);
    let scale = E.dpi / 72; const vp1 = pg.getViewport({ scale: 1 });
    if (vp1.width * vp1.height * scale * scale > MAX_PX) { scale = Math.sqrt(MAX_PX / (vp1.width * vp1.height)); reduced++; }
    const vp = pg.getViewport({ scale });
    const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const g = cv.getContext('2d', { alpha: E.format !== 'jpeg' });
    const transparent = E.transparent && E.format !== 'jpeg';
    if (!transparent) { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
    await pg.render({ canvasContext: g, viewport: vp, background: transparent ? 'rgba(0,0,0,0)' : '#ffffff', intent: 'print' }).promise;
    const blob = await canvasBlob(cv, 'image/' + E.format, E.q / 100);
    if (E.format === 'webp' && blob.type !== 'image/webp') webpFallback = true;
    let bytes = new Uint8Array(await blob.arrayBuffer());
    bytes = setDPI(bytes, E.format, Math.round(scale * 72));
    files.push({ name: `${S.base}_หน้า${pad(i + 1)}.${webpFallback ? 'png' : ext}`, data: bytes });
    cv.width = cv.height = 0; pg.cleanup();
    await yieldUI();
  }
  busy.off();
  if (reduced) toast(`${reduced} หน้าใหญ่เกินขีดจำกัดของเบราว์เซอร์ จึงลด dpi ลงอัตโนมัติ`, 5000);
  if (webpFallback) toast('เบราว์เซอร์นี้สร้าง WebP ไม่ได้ จึงบันทึกเป็น PNG แทน', 5000);
  await deliverFiles(files, `${S.base}_ภาพ_${E.dpi}dpi`, how === 'folder' ? 'folder' : (files.length === 1 ? 'single' : 'zip'));
}
async function viewExport() {
  const n = S.pj.numPages;
  const p1 = await S.pj.getPage(1); const vp = p1.getViewport({ scale: E.dpi / 72 });
  const est = h('span', { class: 'num' });
  const updEst = () => { const v = p1.getViewport({ scale: E.dpi / 72 }); est.textContent = `หน้า 1 จะได้ ${Math.round(v.width).toLocaleString('th-TH')} × ${Math.round(v.height).toLocaleString('th-TH')} พิกเซล`; };
  const fmt = (id, title, sub) => h('button', { class: 'choice', type: 'button', 'aria-pressed': String(E.format === id), onclick: () => { E.format = id; renderAll(); } }, h('b', null, title), h('small', null, sub));
  const dpiSel = h('select', { id: 'eDpi', onchange: e => { E.dpi = +e.target.value; updEst(); } },
    [[72, '72 dpi · จอ/เว็บ'], [96, '96 dpi · จอ Windows'], [150, '150 dpi · เอกสารทั่วไป'], [200, '200 dpi · OCR/สแกน'], [300, '300 dpi · งานพิมพ์'], [400, '400 dpi'], [600, '600 dpi · ละเอียดมาก']].map(([v, t]) => h('option', { value: v, selected: E.dpi === v }, t)));
  updEst();
  const qOut = h('span', { class: 'num' }, E.q + '%');
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'บันทึกหน้าเป็นภาพ'), h('small', { class: 'muted' }, `${n} หน้า · แปลงจากหน้าที่แสดงผลจริง ตัวอักษรไทยตามฟอนต์ที่ฝังในไฟล์`)),
    h('div', { class: 'choices' },
      fmt('png', 'PNG', 'คมชัด ไม่สูญเสีย เหมาะกับเอกสาร/ตัวหนังสือ'),
      fmt('jpeg', 'JPG', 'ไฟล์เล็ก เหมาะกับภาพถ่าย ส่งต่อง่าย'),
      fmt('webp', 'WebP', 'เล็กกว่า JPG ที่คุณภาพเท่ากัน สำหรับเว็บ')),
    h('div', { class: 'row', style: 'gap:24px;align-items:flex-end' },
      h('label', { class: 'field' }, h('span', null, 'ความละเอียด'), dpiSel),
      E.format !== 'png' ? h('label', { class: 'field', style: 'min-width:200px' }, h('span', null, 'คุณภาพ ', qOut), h('input', { type: 'range', id: 'eQ', min: '40', max: '100', value: E.q, oninput: e => { E.q = +e.target.value; qOut.textContent = E.q + '%'; } })) : null,
      h('label', { class: 'field' }, h('span', null, 'หน้า (เว้นว่าง = ทุกหน้า)'), h('input', { type: 'text', id: 'eRange', value: E.range, placeholder: `1-${n}`, oninput: e => { E.range = e.target.value; } })),
      E.format !== 'jpeg' ? h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'eTr', checked: E.transparent, onchange: e => { E.transparent = e.target.checked; } }), h('span', null, 'พื้นหลังโปร่งใส')) : null),
    h('p', { class: 'muted' }, est, ' · ค่า dpi ถูกบันทึกลงในไฟล์ PNG/JPG ด้วย เปิดใน Photoshop หรือสั่งพิมพ์จะได้ขนาดจริงตามกระดาษ'),
    h('div', { class: 'row' },
      canPickFolder() ? h('button', { class: 'btn primary', type: 'button', onclick: () => exportRun('folder') }, ic('folder-open'), 'บันทึกลงโฟลเดอร์…') : null,
      h('button', { class: canPickFolder() ? 'btn' : 'btn primary', type: 'button', onclick: () => exportRun('zip') }, ic(n === 1 ? 'download' : 'file-zipper'), n === 1 ? 'บันทึกภาพ' : 'บันทึกเป็นภาพ (หลายหน้าจะรวมเป็น ZIP)')));
}

/* ================= ไฟล์ตัวอย่าง ================= */
async function openSample() {
  busy.on('กำลังสร้างไฟล์ตัวอย่าง');
  const { rgb, cmyk, StandardFonts } = PDFLib;
  const doc = await PDFDocument.create();
  doc.setTitle('เอกสารตัวอย่าง ทดสอบเครื่องมือ PDF ไทย'); doc.setAuthor('ผู้ทดสอบ'); doc.setSubject('ไฟล์ตัวอย่างสำหรับลองทุกเครื่องมือ'); doc.setCreator('เครื่องมือ PDF ไทย');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const cv = document.createElement('canvas'); cv.width = 1800; cv.height = 1100; const g = cv.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 1100); sky.addColorStop(0, '#2b7bb9'); sky.addColorStop(0.6, '#f6c26b'); sky.addColorStop(1, '#e0703a'); g.fillStyle = sky; g.fillRect(0, 0, 1800, 1100);
  g.fillStyle = '#fff3c4'; g.beginPath(); g.arc(1350, 520, 150, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 4; i++) { g.fillStyle = ['#2e5d3a', '#3d7a48', '#26492e', '#1d3a24'][i]; g.beginPath(); g.moveTo(0, 1100); for (let x = 0; x <= 1800; x += 30) g.lineTo(x, 760 + i * 70 + Math.sin(x / (180 + i * 40) + i) * (70 - i * 10) + Math.sin(x / 47) * 8); g.lineTo(1800, 1100); g.fill(); }
  for (let i = 0; i < 40000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * 1800, Math.random() * 1100, 2, 2); }
  g.fillStyle = '#ffffff'; g.font = '600 110px "IBM Plex Sans Thai", "Noto Sans Thai", Tahoma, sans-serif'; g.fillText('ภาพถ่ายตัวอย่าง', 90, 220);
  g.font = '400 54px "IBM Plex Sans Thai", "Noto Sans Thai", Tahoma, sans-serif'; g.fillText('1800 × 1100 พิกเซล · วางกว้าง 18 ซม. ≈ 254 dpi', 94, 310);
  const jpg = await doc.embedJpg(new Uint8Array(await (await canvasBlob(cv, 'image/jpeg', 0.93)).arrayBuffer()));
  const p1 = doc.addPage([595.28, 841.89]);
  p1.drawRectangle({ x: 0, y: 760, width: 595.28, height: 81.89, color: cmyk(1, 0.35, 0.3, 0.1) });
  p1.drawText('Sample report - vector text stays sharp', { x: 40, y: 790, size: 20, font, color: cmyk(0, 0, 0, 0) });
  const iw = 18 / 2.54 * 72; p1.drawImage(jpg, { x: (595.28 - iw) / 2, y: 340, width: iw, height: iw * 1100 / 1800 });
  const sw = [[rgb(0.85, 0.15, 0.2), 'RGB red'], [rgb(0.1, 0.55, 0.3), 'RGB green'], [cmyk(0, 0.8, 1, 0), 'CMYK orange'], [cmyk(1, 0, 0, 0), 'CMYK cyan'], [rgb(0.3, 0.3, 0.3), 'RGB gray']];
  sw.forEach(([c, t], i) => { p1.drawRectangle({ x: 40 + i * 105, y: 230, width: 95, height: 70, color: c }); p1.drawText(t, { x: 40 + i * 105, y: 214, size: 9, font }); });
  p1.drawText('Swatches above mix RGB and CMYK so the color report and grayscale tools have something to show.', { x: 40, y: 170, size: 9.5, font, color: rgb(0.2, 0.2, 0.2) });
  // หน้า 2: A5 แนวนอน ภาพ PNG โปร่งใส
  const c2 = document.createElement('canvas'); c2.width = 900; c2.height = 900; const g2 = c2.getContext('2d');
  const rg = g2.createRadialGradient(450, 450, 60, 450, 450, 430); rg.addColorStop(0, '#ffcf33'); rg.addColorStop(1, 'rgba(230,60,90,0)'); g2.fillStyle = rg; g2.beginPath(); g2.arc(450, 450, 430, 0, Math.PI * 2); g2.fill();
  g2.fillStyle = '#7a1730'; g2.font = '600 120px "IBM Plex Sans Thai", Tahoma, sans-serif'; g2.textAlign = 'center'; g2.fillText('โปร่งใส', 450, 490);
  const png = await doc.embedPng(new Uint8Array(await (await canvasBlob(c2, 'image/png')).arrayBuffer()));
  const p2 = doc.addPage([595.28, 419.53]);
  p2.drawRectangle({ x: 30, y: 30, width: 535, height: 360, color: rgb(0.93, 0.96, 0.97), borderColor: rgb(0, 0.47, 0.54), borderWidth: 2 });
  p2.drawImage(png, { x: 190, y: 60, width: 220, height: 220 });
  p2.drawText('A5 landscape page with a transparent PNG (SMask)', { x: 50, y: 350, size: 14, font, color: rgb(0, 0.3, 0.35) });
  // หน้า 3: Letter ภาพความละเอียดต่ำ
  const c3 = document.createElement('canvas'); c3.width = 400; c3.height = 260; const g3 = c3.getContext('2d');
  const lg = g3.createLinearGradient(0, 0, 400, 260); lg.addColorStop(0, '#4b2c83'); lg.addColorStop(1, '#00a2b8'); g3.fillStyle = lg; g3.fillRect(0, 0, 400, 260);
  g3.fillStyle = '#fff'; g3.font = '600 34px "IBM Plex Sans Thai", Tahoma, sans-serif'; g3.fillText('ภาพละเอียดต่ำ', 24, 140);
  const jpg3 = await doc.embedJpg(new Uint8Array(await (await canvasBlob(c3, 'image/jpeg', 0.9)).arrayBuffer()));
  const p3 = doc.addPage([612, 792]);
  p3.drawImage(jpg3, { x: 56, y: 360, width: 500, height: 325 });
  p3.drawText('US Letter page. The image above is 400 px wide placed at ~7 in (about 57 dpi).', { x: 56, y: 330, size: 11, font });
  const bytes = await doc.save();
  busy.off();
  await loadWorking(bytes, {
    name: 'ตัวอย่าง-เอกสาร.pdf', base: 'ตัวอย่าง-เอกสาร',
    origBytes: bytes, savedBytes: bytes
  });
}

/* ================= ติดตั้งเป็นโปรแกรม (PWA) และรุ่นออฟไลน์ ================= */
// ทำงานเฉพาะรุ่นเว็บไซต์ (LIB.pwa จาก tools/build-site.mjs) ที่เปิดผ่าน https เท่านั้น
// ตอนพัฒนา (index.html ตรง ๆ) ไม่ลงทะเบียน service worker จะได้ไม่ติดแคชเก่า
let installPrompt = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function installBox() {
  if (!LIB.pwa || isStandalone()) return null;
  const btn = h('button', { class: 'btn primary', type: 'button', id: 'btnInstall', hidden: !installPrompt, onclick: installApp }, ic('download'), 'ติดตั้งเป็นโปรแกรม');
  const hint = h('small', { class: 'muted', id: 'installHint', hidden: !!installPrompt },
    'ติดตั้ง: ใช้ Chrome หรือ Edge แล้วกดไอคอน “ติดตั้ง” ที่ท้ายช่องที่อยู่เว็บ');
  return h('section', { class: 'install-box' },
    h('div', null, h('b', null, ic('laptop'), 'ใช้งานในเครื่อง'),
      h('small', { class: 'muted' }, 'ติดตั้งแล้วเปิดจากเดสก์ท็อปได้ ใช้แบบออฟไลน์ได้ และอัปเดตให้เอง · หรือดาวน์โหลดไฟล์เดียวไปเปิดด้วย Chrome')),
    h('div', { class: 'row', style: 'gap:8px;align-items:center' }, btn, hint,
      LIB.offlineFile ? h('a', { class: 'btn', href: LIB.offlineFile, download: 'pdf-thai-tool.html', title: 'ไฟล์ HTML ไฟล์เดียว ดับเบิลคลิกเปิดด้วย Chrome หรือ Edge ใช้ได้โดยไม่ต่ออินเทอร์เน็ต' }, ic('file-arrow-down'), 'ดาวน์โหลดไฟล์เดียว (ออฟไลน์)') : null));
}
async function installApp() {
  if (!installPrompt) return;
  installPrompt.prompt();
  const r = await installPrompt.userChoice.catch(() => null);
  installPrompt = null;
  if (r && r.outcome === 'accepted') toast('ติดตั้งแล้ว เปิดได้จากเดสก์ท็อปหรือเมนู Start');
  const b = $('#btnInstall'); if (b) b.hidden = true;
}
function setupPWA() {
  if (!LIB.pwa) return;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); installPrompt = e;
    const b = $('#btnInstall'), t = $('#installHint'); if (b) b.hidden = false; if (t) t.hidden = true;
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; const b = $('.install-box'); if (b) b.remove(); });
  // เปิดไฟล์ที่ผู้ใช้สั่ง “เปิดด้วย” โปรแกรมที่ติดตั้งแล้ว (file_handlers ใน manifest)
  if ('launchQueue' in window) launchQueue.setConsumer(async p => {
    if (!p.files || !p.files.length) return;
    const fs = await Promise.all(p.files.map(f => f.getFile()));
    openFiles(fs);
  });
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || S.bytes) return; reloading = true; location.reload();
  });
  navigator.serviceWorker.register('sw.js').then(reg => {
    const ready = w => {
      if (!navigator.serviceWorker.controller) return;   // ติดตั้งครั้งแรก ไม่ใช่การอัปเดต
      // ไม่มีไฟล์เปิดอยู่: เปลี่ยนเป็นเวอร์ชันใหม่ทันที, มีไฟล์เปิดอยู่: รอให้เปิดโปรแกรมครั้งหน้า (ไม่ทำงานที่ค้างอยู่หาย)
      if (!S.bytes) w.postMessage('skipWaiting');
      else toast('มีเวอร์ชันใหม่ จะใช้เมื่อเปิดโปรแกรมครั้งถัดไป', 5000);
    };
    if (reg.waiting) ready(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed') ready(w); });
    });
  }).catch(e => console.warn('service worker', e));
}

/* ================= เริ่มต้น ================= */
function selectTab(t) {
  if (!t || t.disabled) return;
  if (S.tab === 'pages' && planDirty && t.dataset.tab !== 'pages') toast('การจัดหน้ายังไม่ได้กด “นำไปใช้” กลับมาที่แท็บจัดการหน้าได้');
  S.tab = t.dataset.tab;
  renderAll();
}
function init() {
  $('#btnOpen').addEventListener('click', () => $('#fileInput').click());
  $('#btnDonate').addEventListener('click', showDonate);
  $('#fileInput').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) openFiles(fs); });
  $('#fileInsert').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) insertFromFiles(fs); });
  $('#btnUndo').addEventListener('click', undo);
  $('#btnSave').addEventListener('click', savePDF);
  $('#btnClose').addEventListener('click', closeFile);
  $('#tabs').addEventListener('click', e => selectTab(e.target.closest('.tab')));
  $('#tabs').addEventListener('keydown', e => {
    const current = e.target.closest('.tab');
    if (!current || current.disabled) return;
    const tabs = $$('.tab:not(:disabled)', $('#tabs'));
    const i = tabs.indexOf(current);
    let next;
    if (e.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
    else if (e.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
    else if (e.key === 'Home') next = tabs[0];
    else if (e.key === 'End') next = tabs[tabs.length - 1];
    if (next) { e.preventDefault(); next.focus(); selectTab(next); }
  });
  let depth = 0;
  window.addEventListener('dragenter', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { depth++; const d = $('#drop'); d && d.classList.add('over'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) { const d = $('#drop'); d && d.classList.remove('over'); } });
  window.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', e => {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); depth = 0;
    const fs = [...e.dataTransfer.files].filter(f => isPdfLike(f) || isImageFile(f));
    if (!fs.length) { toast('รองรับ PDF, AI, JPG, PNG, TIFF, WebP, GIF และ BMP'); return; }
    if (S.bytes && S.tab === 'pages' && canEdit()) insertFromFiles(fs); else openFiles(fs);
  });
  window.addEventListener('beforeunload', e => { if (isDirty() || planDirty) { e.preventDefault(); e.returnValue = ''; } });
  // ความสูงแถบบน สำหรับให้หน้าอ่านเต็มพื้นที่ที่เหลือ
  const setHdr = () => document.documentElement.style.setProperty('--hdr', $('.top').offsetHeight + 'px');
  setHdr();
  let rz = 0;
  window.addEventListener('resize', () => { setHdr(); clearTimeout(rz); rz = setTimeout(() => { if (S.tab === 'read' && $('#reader')) layoutReader(true); }, 150); });
  document.addEventListener('fullscreenchange', placeOverlays);
  document.addEventListener('fullscreenchange', () => setTimeout(() => { if ($('#reader')) layoutReader(true); }, 100));
  // คัดลอกข้อความไทยจากฟอนต์รุ่นเก่า (PUA) ให้เป็นอักษรไทยมาตรฐาน
  document.addEventListener('copy', e => {
    const t = String(window.getSelection() || '');
    if (/[\uF700-\uF71A]/.test(t)) { e.clipboardData.setData('text/plain', fixThai(t)); e.preventDefault(); }
  });
  document.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'p' && S.pj) { e.preventDefault(); printDialog(); }
    else if (mod && e.key.toLowerCase() === 'f' && S.tab === 'read' && $('#rSearch')) { e.preventDefault(); $('#rSearch').focus(); }
    else if (e.key === 'Escape') { const r = $('#reader.pseudo-fs'); if (r) { r.classList.remove('pseudo-fs'); setTimeout(() => layoutReader(true), 50); } }
  });
  downloadsCap();
  setupPWA();
  renderAll();
}
init();
