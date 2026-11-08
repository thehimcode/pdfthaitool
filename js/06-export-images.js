/* ================= ความละเอียดตามต้นฉบับ + บันทึกหน้าเป็นภาพ ================= */
async function ensureAnalysis() { if (S.doc) { try { return await analyze(); } catch { } } return null; }
/** dpi ของภาพหลักบนหน้า (ภาพที่กินพื้นที่มากที่สุด) — 0 ถ้าหน้านั้นไม่มีภาพ */
function pageImgDpi(A, i) {
  const P = A && A.pages[i]; if (!P) return 0;
  let best = 0, area = 0;
  for (const r of P.imgs) for (const u of r.uses) {
    if (u.page !== i) continue; const a = u.wpt * u.hpt;
    if (a > area) { area = a; best = Math.max(u.dpiX || 0, u.dpiY || 0); }
  }
  return best;
}
/** ส่งออกภาพ: หน้าที่มีภาพใช้ dpi ของภาพนั้น (ได้พิกเซลเท่าต้นฉบับ) หน้าที่เป็นข้อความ/เวกเตอร์ใช้ 300 dpi */
function pageImgCover(A, i) {
  const P = A && A.pages[i]; if (!P) return 0; let area = 0;
  for (const r of P.imgs) for (const u of r.uses) if (u.page === i) area = Math.max(area, u.wpt * u.hpt);
  return P.w && P.h ? area / (P.w * P.h) : 0;
}
const exportDpiOrig = (A, i) => {
  const d = pageImgDpi(A, i);
  if (d && pageImgCover(A, i) >= 0.85) return Math.max(72, Math.min(600, Math.round(d)));   // หน้าสแกน/ภาพเต็มหน้า: พิกเซลเท่าต้นฉบับ
  return Math.max(300, Math.min(600, Math.round(d)));                                        // หน้ามีข้อความ: อย่างน้อย 300 ให้ตัวอักษรคม
};
/** พิมพ์: อย่างน้อย 300 dpi ให้ตัวอักษรคม และไม่ต่ำกว่าความละเอียดภาพบนหน้านั้น (สูงสุด 600) */
const printDpiOrig = (A, i) => Math.max(300, Math.min(600, Math.round(pageImgDpi(A, i))));
const EX = { format: 'png', dpi: 'orig', q: 90, transparent: false, folder: false };

async function renderItemImage(it, dpi, fmt, q, transparent) {
  let cv, realDpi = dpi;
  if (it.blank) {
    let s = dpi / 72; if (it.blank.w * it.blank.h * s * s > MAX_PX) { s = Math.sqrt(MAX_PX / (it.blank.w * it.blank.h)); realDpi = Math.round(s * 72); }
    cv = document.createElement('canvas'); cv.width = Math.round(it.blank.w * s); cv.height = Math.round(it.blank.h * s);
    if (!transparent || fmt === 'jpeg') { const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
  } else {
    const pj = (SOURCES[it.src] && SOURCES[it.src].pj) || S.pj;
    const pg = await pj.getPage(it.p + 1); const rotation = (pg.rotate + (it.rot || 0)) % 360;
    const v1 = pg.getViewport({ scale: 1, rotation }); let s = dpi / 72;
    if (v1.width * v1.height * s * s > MAX_PX) { s = Math.sqrt(MAX_PX / (v1.width * v1.height)); realDpi = Math.round(s * 72); }
    const vp = pg.getViewport({ scale: s, rotation });
    cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    const tr = transparent && fmt !== 'jpeg';
    const g = cv.getContext('2d', { alpha: fmt !== 'jpeg' });
    if (!tr) { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); }
    await pg.render({ canvasContext: g, viewport: vp, background: tr ? 'rgba(0,0,0,0)' : '#ffffff', intent: 'print' }).promise;
    pg.cleanup();
  }
  const blob = await canvasBlob(cv, 'image/' + fmt, q / 100);
  const gotFmt = blob.type === 'image/' + fmt ? fmt : 'png';
  let bytes = new Uint8Array(await blob.arrayBuffer());
  bytes = setDPI(bytes, gotFmt, realDpi);
  cv.width = cv.height = 0;
  return { bytes, fmt: gotFmt, dpi: realDpi, reduced: realDpi < dpi };
}
function itemLabel(it, k) { return it.blank ? `หน้าว่าง${pad(k + 1)}` : (it.src === 0 ? `หน้า${pad(it.p + 1)}` : `ไฟล์${it.src + 1}-หน้า${pad(it.p + 1)}`); }
async function exportItems(items, o) {
  const A = o.dpi === 'orig' ? await ensureAnalysis() : null;
  const files = []; let reduced = 0, fallback = false;
  busy.on('กำลังบันทึกเป็นภาพ');
  try {
    for (let k = 0; k < items.length; k++) {
      const it = items[k];
      const dpi = o.dpi === 'orig' ? (it.src === 0 && !it.blank ? exportDpiOrig(A, it.p) : 300) : o.dpi;
      busy.set(k / items.length, `${itemLabel(it, k)} · ${dpi} dpi (${k + 1}/${items.length})`);
      const r = await renderItemImage(it, dpi, o.format, o.q, o.transparent);
      if (r.reduced) reduced++; if (r.fmt !== o.format) fallback = true;
      const ext = r.fmt === 'jpeg' ? 'jpg' : r.fmt;
      files.push({ name: `${S.base}_${itemLabel(it, k)}_${r.dpi}dpi.${ext}`, data: r.bytes });
      await yieldUI();
    }
  } catch (e) { busy.off(); toast('บันทึกภาพไม่สำเร็จ: ' + (e.message || e)); return; }
  busy.off();
  if (reduced) toast(`${reduced} หน้าใหญ่เกินขีดจำกัดของเบราว์เซอร์ จึงลด dpi ลงอัตโนมัติ`, 5000);
  if (fallback) toast('เบราว์เซอร์นี้สร้าง WebP ไม่ได้ จึงบันทึกเป็น PNG แทน', 5000);
  await deliverFiles(files, `${S.base}_ภาพ`, o.folder ? 'folder' : (files.length === 1 ? 'single' : 'zip'));
}
/** items = รายการหน้า (จากจัดการหน้า) หรือ null = เลือกจากหน้าจออ่าน */
async function exportDialog(items, startPage) {
  if (!S.pj) return;
  const n = S.pj.numPages, cur = startPage || RV.cur;
  const A = await ensureAnalysis();
  const hint = h('small', { class: 'muted' });
  const updHint = () => {
    const d = $('#exDpi') && $('#exDpi').value;
    const first = items ? items.find(x => x.src === 0 && !x.blank) : { p: cur - 1 };
    if (d !== 'orig') { hint.textContent = 'ทุกหน้าใช้ ' + d + ' dpi'; return; }
    if (!first) { hint.textContent = 'หน้าจากไฟล์อื่นและหน้าว่างใช้ 300 dpi'; return; }
    const img = pageImgDpi(A, first.p), use = exportDpiOrig(A, first.p);
    const pg = RV.sizes[first.p]; const px = pg ? `${Math.round((pg.rot % 180 ? pg.h : pg.w) * use / 72).toLocaleString('th-TH')} × ${Math.round((pg.rot % 180 ? pg.w : pg.h) * use / 72).toLocaleString('th-TH')} พิกเซล` : '';
    const cover = pageImgCover(A, first.p);
    hint.textContent = img && cover >= 0.85 ? `หน้า ${first.p + 1}: เป็นภาพเต็มหน้า ${Math.round(img)} dpi → บันทึกที่ ${use} dpi (${px}) พิกเซลเท่าต้นฉบับ`
      : img ? `หน้า ${first.p + 1}: มีข้อความและภาพ ${Math.round(img)} dpi → บันทึกที่ ${use} dpi (${px}) ตัวอักษรคมและภาพไม่ถูกลดรายละเอียด`
      : `หน้า ${first.p + 1}: ข้อความ/เวกเตอร์ล้วน ไม่มีความละเอียดตายตัว → ใช้ ${use} dpi (${px})`;
  };
  const pageChoice = items ? h('p', null, `บันทึก ${items.length} หน้าที่เลือก`) : h('div', { class: 'field' }, h('span', null, 'หน้า'),
    h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'exWhich', value: 'cur', checked: true }), h('span', null, `หน้านี้ (หน้า ${cur})`)),
    h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'exWhich', value: 'all' }), h('span', null, `ทุกหน้า (${n} หน้า)`)),
    h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'exWhich', value: 'range' }), h('span', null, 'กำหนดหน้า'),
      h('input', { type: 'text', id: 'exRange', placeholder: 'เช่น 1-3, 5', style: 'width:140px;margin-left:8px', onfocus: () => { $('input[name="exWhich"][value="range"]').checked = true; } })));
  const qRow = h('label', { class: 'field', hidden: EX.format === 'png' }, h('span', null, 'คุณภาพ (JPG/WebP)'), h('input', { type: 'range', id: 'exQ', min: '40', max: '100', value: EX.q }));
  const body = h('div', { style: 'display:grid;gap:12px' }, pageChoice,
    h('div', { class: 'row', style: 'gap:16px' },
      h('label', { class: 'field' }, h('span', null, 'รูปแบบ'), h('select', { id: 'exFmt', onchange: e => { qRow.hidden = e.target.value === 'png'; } },
        [['png', 'PNG · คมชัด ไม่สูญเสีย'], ['jpeg', 'JPG · ไฟล์เล็ก'], ['webp', 'WebP · เล็กที่สุด สำหรับเว็บ']].map(([v, t]) => h('option', { value: v, selected: EX.format === v }, t)))),
      h('label', { class: 'field' }, h('span', null, 'ความละเอียด'), h('select', { id: 'exDpi', onchange: updHint },
        h('option', { value: 'orig', selected: EX.dpi === 'orig' }, 'ตามต้นฉบับ (แนะนำ)'),
        [72, 96, 150, 200, 300, 600].map(v => h('option', { value: v, selected: EX.dpi === v }, v + ' dpi'))))),
    hint, qRow,
    h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'exTr', checked: EX.transparent }), h('span', null, 'พื้นหลังโปร่งใส (PNG/WebP)')),
    canPickFolder() ? h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'exFolder', checked: EX.folder }), h('span', null, 'บันทึกลงโฟลเดอร์ที่เลือก (แทน ZIP เมื่อมีหลายหน้า)')) : null,
    h('small', { class: 'muted' }, 'ค่า dpi ถูกฝังในไฟล์ PNG/JPG เปิดใน Photoshop หรือสั่งพิมพ์จะได้ขนาดตรงกับกระดาษจริง'));
  setTimeout(updHint, 0);
  const ok = await modal('บันทึกเป็นภาพ', body, [{ label: 'ยกเลิก', value: null }, { label: 'บันทึก', value: 1, primary: true }]);
  if (!ok) return;
  EX.format = $('#exFmt').value; const dv = $('#exDpi').value; EX.dpi = dv === 'orig' ? 'orig' : +dv; EX.q = +$('#exQ').value;
  EX.transparent = $('#exTr').checked; EX.folder = !!($('#exFolder') && $('#exFolder').checked);
  let list = items;
  if (!list) {
    const w = $('input[name="exWhich"]:checked').value;
    const idx = w === 'cur' ? [cur - 1] : w === 'all' ? parseRange('', n) : parseRange($('#exRange').value, n);
    if (!idx.length) { toast('ช่วงหน้าไม่ถูกต้อง'); return; }
    list = idx.map(p => ({ src: 0, p, rot: 0, blank: null }));
  }
  await exportItems(list, { ...EX });
}
/* ---------- เมนูคลิกขวาในหน้าจออ่าน ---------- */
function closeCtx() { const m = $('.ctxmenu'); if (m) m.remove(); }
function openReaderMenu(e, pageNo) {
  closeCtx();
  const sel = String(window.getSelection() || '').trim();
  const item = (label, fn) => h('button', { type: 'button', role: 'menuitem', onclick: () => { closeCtx(); fn(); } }, label);
  const one = [{ src: 0, p: pageNo - 1, rot: 0, blank: null }];
  const m = h('div', { class: 'ctxmenu', role: 'menu' },
    h('small', null, `หน้า ${pageNo}`),
    item('บันทึกหน้านี้เป็น PNG', () => exportItems(one, { ...EX, format: 'png', dpi: 'orig', folder: false })),
    item('บันทึกหน้านี้เป็น JPG', () => exportItems(one, { ...EX, format: 'jpeg', dpi: 'orig', folder: false })),
    item('บันทึกเป็นภาพ (ตั้งค่าเอง)…', () => exportDialog(null, pageNo)),
    h('hr'),
    sel ? item('คัดลอกข้อความที่เลือก', async () => { try { await navigator.clipboard.writeText(fixThai(sel)); toast('คัดลอกแล้ว'); } catch { toast('คัดลอกไม่ได้ ใช้ Ctrl+C แทน'); } }) : null,
    item('พิมพ์หน้านี้…', () => printDialog(pageNo)),
    h('small', null, 'Shift + คลิกขวา = เมนูของเบราว์เซอร์'));
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(e.clientX, window.innerWidth - r.width - 8) + 'px';
  m.style.top = Math.min(e.clientY, window.innerHeight - r.height - 8) + 'px';
  m.querySelector('button').focus();
  m.addEventListener('keydown', ev => {
    const bs = $$('button', m); const i = bs.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') { ev.preventDefault(); bs[(i + 1) % bs.length].focus(); }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
  });
}
document.addEventListener('mousedown', e => { const m = $('.ctxmenu'); if (m && !m.contains(e.target)) closeCtx(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeCtx(); });
window.addEventListener('blur', closeCtx);
