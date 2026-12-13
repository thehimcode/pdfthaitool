/* ================= แยกเป็นหลายไฟล์ตามช่วงหน้า ================= */
// เปิดจากแท็บจัดการหน้า ใช้ไฟล์ที่เปิดอยู่ (ไม่รวมการจัดหน้าที่ยังไม่ได้กด “นำไปใช้”)
// แต่ละไฟล์สร้างด้วย copyPages: คัดลอกเฉพาะหน้าและทรัพยากรที่หน้านั้นใช้ เนื้อหาไม่ถูกแปลง ไฟล์ย่อยจึงเล็กตามจริง
// ข้อมูลระดับเอกสารที่คัดลอกตาม: Info (ชื่อเรื่อง/ผู้เขียน/Producer เดิม), XMP, OutputIntents (งานพิมพ์ PDF/X), ViewerPreferences, Lang
// สิ่งที่ไม่ตามไป: บุ๊กมาร์ก, โครงสร้าง Tagged PDF, ฟอร์มกรอกข้อมูล (AcroForm)

const SPL = { mode: 'every', every: 1, count: 2, ranges: '', how: 'zip' };

/** แบ่งหน้า (index เริ่ม 0) ตามโหมด → [{ pages: [...], title? }] หรือ { err } */
async function splitParts(n) {
  if (SPL.mode === 'every') {
    const k = Math.max(1, Math.floor(SPL.every) || 1), out = [];
    for (let i = 0; i < n; i += k) out.push({ pages: Array.from({ length: Math.min(k, n - i) }, (_, j) => i + j) });
    return out;
  }
  if (SPL.mode === 'count') {
    const k = Math.max(1, Math.min(n, Math.floor(SPL.count) || 1)), out = [];
    for (let f = 0; f < k; f++) { const a = Math.round(f * n / k), b = Math.round((f + 1) * n / k); out.push({ pages: Array.from({ length: b - a }, (_, j) => a + j) }); }
    return out;
  }
  if (SPL.mode === 'ranges') {
    const parts = SPL.ranges.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean), out = [];
    if (!parts.length) return { err: 'ใส่ช่วงหน้า เช่น 1-3, 4-10, 11-' };
    for (const p of parts) {
      const m = /^(\d*)\s*[-–]\s*(\d*)$/.exec(p);
      let a, b;
      if (m) { a = m[1] ? +m[1] : 1; b = m[2] ? +m[2] : n; }
      else if (/^\d+$/.test(p)) a = b = +p;
      else return { err: `อ่านช่วง “${p}” ไม่ได้` };
      if (a < 1 || b > n || a > b) return { err: `ช่วง “${p}” เกินจำนวนหน้า (มี ${n} หน้า)` };
      out.push({ pages: Array.from({ length: b - a + 1 }, (_, j) => a - 1 + j) });
    }
    return out;
  }
  // ตามบุ๊กมาร์กระดับบนสุด
  const marks = await topBookmarks();
  if (!marks.length) return { err: 'ไฟล์นี้ไม่มีบุ๊กมาร์ก (สารบัญ)' };
  const starts = [...new Map(marks.filter(m => m.p >= 0 && m.p < n).sort((x, y) => x.p - y.p).map(m => [m.p, m])).values()];
  const out = [];
  if (starts[0].p > 0) out.push({ pages: Array.from({ length: starts[0].p }, (_, j) => j), title: 'ส่วนนำ' });
  starts.forEach((m, i) => { const end = i + 1 < starts.length ? starts[i + 1].p : n; out.push({ pages: Array.from({ length: end - m.p }, (_, j) => m.p + j), title: m.title }); });
  return out;
}
let bookmarkCache = null;
async function topBookmarks() {
  if (bookmarkCache && bookmarkCache.v === S.version) return bookmarkCache.list;
  const list = [];
  try {
    const ol = (S.pj && await S.pj.getOutline()) || [];
    for (const it of ol) {
      try {
        let d = it.dest; if (typeof d === 'string') d = await S.pj.getDestination(d);
        if (!Array.isArray(d)) continue;
        const p = typeof d[0] === 'number' ? d[0] : await S.pj.getPageIndex(d[0]);
        list.push({ title: (it.title || '').trim() || `ส่วน ${list.length + 1}`, p });
      } catch { }
    }
  } catch { }
  bookmarkCache = { v: S.version, list };
  return list;
}

const pageSpan = pages => { const a = pages[0] + 1, b = pages[pages.length - 1] + 1; return a === b ? `หน้า${a}` : `หน้า${a}-${b}`; };
const safeName = s => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'ส่วน';
function partNames(parts) {
  const w = String(parts.length).length < 2 ? 2 : String(parts.length).length;
  return parts.map((p, i) => `${S.base}_${String(i + 1).padStart(w, '0')}_${p.title ? safeName(p.title) : pageSpan(p.pages)}.pdf`);
}

/** สร้างไฟล์ย่อย 1 ไฟล์จากเอกสารต้นทาง (โหลดไว้แล้ว) */
async function buildPart(src, pages) {
  const dst = await PDFDocument.create({ updateMetadata: false });
  const copied = await dst.copyPages(src, pages);
  copied.forEach(p => dst.addPage(p));
  // ข้อมูลระดับเอกสาร (ถ้า pdf-lib รุ่นนี้มีตัวคัดลอกอ็อบเจกต์)
  const Copier = PDFLib.PDFObjectCopier;
  if (Copier) {
    const cp = Copier.for(src.context, dst.context);
    const info = src.context.trailerInfo.Info;
    if (info) { try { dst.context.trailerInfo.Info = dst.context.register(cp.copy(src.context.lookup(info))); } catch { } }
    for (const k of ['Metadata', 'OutputIntents', 'ViewerPreferences', 'Lang']) {
      const v = src.catalog.get(N(k)); if (!v) continue;
      try { dst.catalog.set(N(k), cp.copy(v)); } catch { }
    }
  }
  return dst.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}

async function splitRun(parts, how) {
  const names = partNames(parts), files = [];
  busy.on('กำลังแยกไฟล์');
  try {
    const src = await PDFDocument.load(S.bytes, LOAD_OPTS);
    for (let i = 0; i < parts.length; i++) {
      busy.set(i / parts.length, `${i + 1}/${parts.length} · ${names[i]}`); await yieldUI();
      files.push({ name: names[i], data: await buildPart(src, parts[i].pages) });
    }
  } catch (e) { busy.off(); console.error(e); toast('แยกไฟล์ไม่สำเร็จ: ' + (e.message || e)); return; }
  busy.off();
  const total = files.reduce((s, f) => s + f.data.length, 0);
  await deliverFiles(files, `${S.base}_แยกไฟล์`, how === 'folder' ? 'folder' : files.length === 1 ? 'single' : 'zip');
  toast(`แยกได้ ${files.length} ไฟล์ รวม ${fmtBytes(total)} (ต้นฉบับ ${fmtBytes(S.bytes.length)})`, 5000);
}

async function dlgSplit() {
  const n = S.pj ? S.pj.numPages : S.doc.getPageCount();
  const hasMarks = (await topBookmarks()).length > 0;
  if (SPL.mode === 'bookmarks' && !hasMarks) SPL.mode = 'every';
  const list = h('ol', { class: 'split-list' }), sum = h('div', { class: 'muted' });
  let parts = [];
  const refresh = async () => {
    const r = await splitParts(n);
    list.textContent = '';
    if (r.err) { parts = []; sum.textContent = ''; list.append(h('li', { class: 'split-err' }, r.err)); return; }
    parts = r; const names = partNames(parts);
    sum.textContent = `ได้ ${parts.length} ไฟล์`;
    names.slice(0, 200).forEach((nm, i) => list.append(h('li', null, h('span', { class: 'split-name' }, nm), h('small', { class: 'muted' }, `${parts[i].pages.length} หน้า`))));
    if (names.length > 200) list.append(h('li', { class: 'muted' }, `… และอีก ${names.length - 200} ไฟล์`));
  };
  const numIn = (key, min, max) => h('input', { type: 'number', min, max, step: 1, value: SPL[key], style: 'width:80px', oninput: e => { SPL[key] = parseInt(e.target.value) || min; refresh(); } });
  const opt = (id, label, extra) => h('label', { class: 'split-opt' },
    h('input', { type: 'radio', name: 'splmode', value: id, checked: SPL.mode === id, disabled: id === 'bookmarks' && !hasMarks, onchange: () => { SPL.mode = id; refresh(); } }),
    h('span', null, label), extra || null);
  const body = h('div', { class: 'split-dlg' },
    h('div', { class: 'split-opts' },
      opt('every', 'ทุก ๆ', h('span', { class: 'row', style: 'gap:6px' }, numIn('every', 1, n), h('span', null, 'หน้า ต่อไฟล์'))),
      opt('count', 'แบ่งเท่า ๆ กันเป็น', h('span', { class: 'row', style: 'gap:6px' }, numIn('count', 2, n), h('span', null, 'ไฟล์'))),
      opt('ranges', 'กำหนดช่วงเอง', h('input', { type: 'text', value: SPL.ranges, placeholder: 'เช่น 1-3, 4-10, 11-', style: 'width:220px', oninput: e => { SPL.ranges = e.target.value; SPL.mode = 'ranges'; body.querySelector('input[value="ranges"]').checked = true; refresh(); } })),
      opt('bookmarks', 'ตามบุ๊กมาร์ก (สารบัญ) ระดับบนสุด', hasMarks ? null : h('small', { class: 'muted' }, '— ไฟล์นี้ไม่มีบุ๊กมาร์ก'))),
    h('small', { class: 'muted' }, 'กำหนดช่วงเอง: คั่นแต่ละไฟล์ด้วยจุลภาค ช่วงซ้อนกันได้ “11-” = ถึงหน้าสุดท้าย'),
    sum, list,
    h('small', { class: 'muted' }, `เนื้อหาแต่ละหน้าคงเดิม (คัดลอกทั้งหน้า ไม่แปลง) · ไฟล์ที่เปิดอยู่ไม่เปลี่ยน · บุ๊กมาร์กและฟอร์มกรอกข้อมูลไม่ถูกคัดลอกไปไฟล์ย่อย${planDirty ? ' · ใช้ไฟล์ปัจจุบัน ไม่รวมการจัดหน้าที่ยังไม่ได้กด “นำไปใช้”' : ''}`));
  await refresh();
  const acts = [{ label: 'ยกเลิก', value: null }];
  if (canPickFolder()) acts.push({ label: 'บันทึกลงโฟลเดอร์…', value: 'folder' });
  acts.push({ label: 'บันทึกเป็น ZIP', value: 'zip', primary: true });
  const how = await modal('แยกเป็นหลายไฟล์', body, acts);
  if (!how) return;
  await refresh();
  if (!parts.length) { toast('ช่วงหน้ายังไม่ถูกต้อง'); return; }
  await splitRun(parts, how);
}
