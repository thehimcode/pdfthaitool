'use strict';
/* ================= พื้นฐาน ================= */
const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream, PDFNumber, PDFString, PDFHexString, PDFBool } = PDFLib;
const PDFJS_VER = '3.11.174';
// ที่อยู่ของไฟล์ที่โหลดภายหลัง: ปกติใช้ CDN (ตรึงเวอร์ชัน)
// รุ่นเว็บไซต์ (PWA) และรุ่นไฟล์เดียวออฟไลน์ ตั้ง window.LOCAL_LIB ไว้ก่อนโหลดสคริปต์ (สร้างโดย tools/build-site.mjs)
const HB_CDN = 'https://cdn.jsdelivr.net/npm/harfbuzzjs@0.4.6/';
const SARABUN_CDN = 'https://cdn.jsdelivr.net/gh/google/fonts@0e4aaa3b703482fef38ee7385c92084070befd99/ofl/sarabun/';
const LIB = Object.assign({
  pdfWorker: `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VER}/pdf.worker.min.js`,
  cmaps: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}/cmaps/`,
  stdFonts: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}/standard_fonts/`,
  hbJs: HB_CDN + 'hb.js', hbjsJs: HB_CDN + 'hbjs.js', hbWasm: HB_CDN + 'hb.wasm',
  sarabun: { regular: SARABUN_CDN + 'Sarabun-Regular.ttf', bold: SARABUN_CDN + 'Sarabun-Bold.ttf' },
  qrcode: 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
  offline: false,    // true = รุ่นไฟล์เดียวที่รวมทุกอย่างไว้ ใช้ได้โดยไม่ต่ออินเทอร์เน็ต
  pwa: false,        // true = รุ่นเว็บไซต์ ติดตั้งเป็นโปรแกรมได้ (service worker + manifest)
  offlineFile: ''    // ลิงก์ดาวน์โหลดรุ่นไฟล์เดียว (เฉพาะรุ่นเว็บไซต์)
}, window.LOCAL_LIB || {});
pdfjsLib.GlobalWorkerOptions.workerSrc = LIB.pdfWorker;

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
/** ไอคอน Font Awesome (solid) ใช้ชื่อไม่ต้องมี fa- เช่น ic('print') */
const ic = name => h('i', { class: `ico fa-solid fa-${name}`, 'aria-hidden': 'true' });
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(9)) { if (k == null || k === false) continue; el.append(k instanceof Node ? k : String(k)); }
  return el;
}
const sleep = (ms = 0) => new Promise(r => setTimeout(r, ms));
const pad = (n, w = 3) => String(n).padStart(w, '0');
function fmtBytes(n) {
  if (n == null) return '-';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1073741824) return (n / 1048576).toFixed(2) + ' MB';
  return (n / 1073741824).toFixed(2) + ' GB';
}
const mm = pt => pt * 25.4 / 72;
const fmtMM = v => (Math.round(v * 10) / 10).toLocaleString('th-TH');
const f4 = v => { const r = Math.round(v * 10000) / 10000; return Object.is(r, -0) ? '0' : String(r); };
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;

// ตอนเต็มจอ (requestFullscreen) เบราว์เซอร์แสดงเฉพาะสิ่งที่อยู่ใน element ที่เต็มจอ
// หน้าต่าง/แถบกำลังทำงาน/แจ้งเตือน/เมนูคลิกขวา จึงต้องอยู่ใน element นั้น ไม่งั้นมองไม่เห็นจนกว่าจะออกจากเต็มจอ
const overlayRoot = () => document.fullscreenElement || document.body;
/** ย้ายของที่ลอยอยู่ไปไว้ใน overlayRoot() (เรียกเมื่อเข้า/ออกเต็มจอ) */
function placeOverlays() {
  const r = overlayRoot();
  for (const el of $$('#busy, .toast, .modal, .ctxmenu')) if (el.parentNode !== r) r.append(el);
}
let toastTimer;
function toast(msg, ms = 3200) {
  let t = $('.toast'); if (!t) t = h('div', { class: 'toast', role: 'status' });
  if (t.parentNode !== overlayRoot()) overlayRoot().append(t);
  t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
const busy = {
  // เก็บ element ไว้เอง: ถ้าแถบนี้อยู่ในหน้าจออ่านที่เต็มจอแล้วหน้าจออ่านถูกสร้างใหม่ ก็ยังใช้ต่อได้
  el: { box: $('#busy'), msg: $('#busyMsg'), sub: $('#busySub'), bar: $('#busyBar') },
  on(msg, sub = '') { const E = this.el; if (E.box.parentNode !== overlayRoot()) overlayRoot().append(E.box); E.box.classList.add('on'); E.msg.textContent = msg; E.sub.textContent = sub; E.bar.style.width = '0%'; },
  set(frac, sub) { const E = this.el; E.bar.style.width = Math.round(clamp01(frac) * 100) + '%'; if (sub != null) E.sub.textContent = sub; },
  off() { this.el.box.classList.remove('on'); }
};
let lastYield = 0;
async function yieldUI() { const t = performance.now(); if (t - lastYield > 40) { lastYield = t; await sleep(0); } }

function modal(title, body, actions) {
  return new Promise(resolve => {
    // ส่งค่ากลับก่อน แล้วค่อยลบหน้าต่าง เพื่อให้ผู้เรียกยังอ่านค่าจากช่องกรอกได้
    const close = v => { resolve(v); setTimeout(() => m.remove(), 0); };
    const m = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'modal-box' }, h('h2', null, title), body,
        h('div', { class: 'row', style: 'justify-content:flex-end' },
          actions.map(a => h('button', { class: 'btn' + (a.primary ? ' primary' : ''), type: 'button', onclick: () => close(a.value) }, a.label)))));
    m.addEventListener('keydown', e => { if (e.key === 'Escape') close(null); });
    overlayRoot().append(m);
    const f = m.querySelector('input,select,button.primary'); if (f) f.focus();
  });
}

/* ---------- การบันทึกไฟล์ (รองรับทั้งในหน้า Claude และเปิดเป็นไฟล์ในเครื่อง) ---------- */
let dlCapPromise = null;
function downloadsCap() {
  if (!dlCapPromise) {
    dlCapPromise = (window.claude && typeof window.claude.use === 'function')
      ? Promise.race([window.claude.use('downloads').catch(() => null), sleep(10000).then(() => null)])
      : Promise.resolve(null);
  }
  return dlCapPromise;
}
async function saveBlob(name, blob) {
  const dl = await downloadsCap();
  if (dl) {
    try { await dl.save({ filename: name, data: blob }); toast('บันทึกแล้ว: ' + name); return true; }
    catch (e) {
      const code = e && e.code;
      if (code === 'declined') { toast('ยกเลิกการบันทึก'); return false; }
      if (code === 'rate_limited') { toast('มีหน้าต่างยืนยันค้างอยู่ ลองใหม่อีกครั้ง'); return false; }
      if (code !== 'unavailable' && code !== 'not_granted') { toast('บันทึกไม่สำเร็จ: ' + (e.message || code)); return false; }
    }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
const canPickFolder = () => { try { return typeof window.showDirectoryPicker === 'function' && window.self === window.top; } catch { return false; } };
/** files: [{name, data: Uint8Array|Blob}] — ส่งออกเป็นโฟลเดอร์ (ถ้าเบราว์เซอร์อนุญาต) หรือ ZIP */
async function deliverFiles(files, folderName, how) {
  if (!files.length) { toast('ไม่มีไฟล์ให้บันทึก'); return; }
  if (how === 'folder') {
    try {
      const root = await window.showDirectoryPicker({ mode: 'readwrite' });
      const dir = await root.getDirectoryHandle(folderName, { create: true });
      busy.on('กำลังเขียนไฟล์ลงโฟลเดอร์', folderName);
      for (let i = 0; i < files.length; i++) {
        const fh = await dir.getFileHandle(files[i].name, { create: true });
        const w = await fh.createWritable(); await w.write(files[i].data); await w.close();
        busy.set((i + 1) / files.length, files[i].name);
      }
      busy.off(); toast(`บันทึก ${files.length} ไฟล์ลงโฟลเดอร์ “${folderName}” แล้ว`); return;
    } catch (e) {
      busy.off(); if (e && e.name === 'AbortError') return;
      toast('เขียนลงโฟลเดอร์ไม่ได้ในหน้านี้ จะบันทึกเป็น ZIP แทน');
    }
  }
  if (files.length === 1 && how === 'single') {
    const f = files[0]; await saveBlob(f.name, f.data instanceof Blob ? f.data : new Blob([f.data])); return;
  }
  busy.on('กำลังรวมเป็น ZIP', `${files.length} ไฟล์`);
  const entries = {};
  for (const f of files) {
    const u8 = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : f.data;
    entries[folderName + '/' + f.name] = [u8, { level: 0 }];
  }
  await sleep(10);
  const zip = fflate.zipSync(entries);
  busy.off();
  await saveBlob(folderName + '.zip', new Blob([zip], { type: 'application/zip' }));
}

/* ---------- ขนาดกระดาษ ---------- */
const PAPERS = [
  ['A0', 841, 1189], ['A1', 594, 841], ['A2', 420, 594], ['A3', 297, 420], ['A4', 210, 297], ['A5', 148, 210], ['A6', 105, 148],
  // แผ่นพิมพ์ดิจิทัลที่ร้านพิมพ์ในไทยใช้บ่อย (ใหญ่กว่า A3 เพื่อให้มีที่ใส่เส้นตัด)
  ['A3+ / 13×19"', 330.2, 482.6], ['SRA3', 320, 450], ['12×18"', 304.8, 457.2],
  ['B4', 250, 353], ['B5', 176, 250], ['B4 (JIS)', 257, 364], ['B5 (JIS)', 182, 257],
  ['Letter', 215.9, 279.4], ['Legal', 215.9, 355.6], ['Tabloid', 279.4, 431.8], ['F4 / Folio 8.5×13"', 215.9, 330.2], ['F4 210×330', 210, 330]
];
function paperName(wpt, hpt) {
  const w = mm(wpt), hh = mm(hpt);
  for (const [n, a, b] of PAPERS) {
    if (Math.abs(w - a) < 2.2 && Math.abs(hh - b) < 2.2) return n;
    if (Math.abs(w - b) < 2.2 && Math.abs(hh - a) < 2.2) return n;
  }
  return '';
}
const orient = (w, h) => Math.abs(w - h) < 1 ? 'จัตุรัส' : (w > h ? 'แนวนอน' : 'แนวตั้ง');
function sizeLabel(wpt, hpt) {
  const n = paperName(wpt, hpt);
  return `${n ? n + ' · ' : ''}${fmtMM(mm(wpt))} × ${fmtMM(mm(hpt))} มม.`;
}

/* ---------- pdf-lib helpers ---------- */
const S = { name: '', base: '', bytes: null, origBytes: null, savedBytes: null, doc: null, pj: null, history: [], tags: [], analysis: null, libError: null, encrypted: false, tab: 'read', version: 0 };
const ctx = () => S.doc.context;
const N = s => PDFName.of(s);
let CUR = null; // context ของเอกสารที่กำลังแก้ (ถ้าไม่ตั้ง ใช้ของไฟล์ที่เปิดอยู่)
function L(o) { return (o instanceof PDFRef) ? (CUR || S.doc.context).lookup(o) : o; }
function dget(d, k) { if (!d) return undefined; if (d instanceof PDFStream) d = d.dict; if (!(d instanceof PDFDict)) return undefined; return L(d.get(N(k))); }
function draw(d, k) { if (!d) return undefined; if (d instanceof PDFStream) d = d.dict; if (!(d instanceof PDFDict)) return undefined; return d.get(N(k)); }
const nameOf = o => (o = L(o)) instanceof PDFName ? o.decodeText() : null;
const num = o => { o = L(o); return o instanceof PDFNumber ? o.asNumber() : (typeof o === 'number' ? o : undefined); };
const arr = o => { o = L(o); return o instanceof PDFArray ? o.asArray().map(L) : null; };
const nums = o => { const a = arr(o); return a ? a.map(x => num(x) ?? 0) : null; };
const bool = o => { o = L(o); return o instanceof PDFBool ? o.asBoolean() : false; };
const refKey = r => r instanceof PDFRef ? r.tag : null;
function strBytes(o) {
  o = L(o);
  if (o instanceof PDFString || o instanceof PDFHexString) return o.asBytes();
  if (o instanceof PDFRawStream) return decodeGeneric(o).data;
  return null;
}
/** ถอดข้อความ metadata ให้รองรับไทย: UTF-16, UTF-8, TIS-620/Windows-874 */
function textOf(o) {
  o = L(o);
  if (o instanceof PDFName) return o.decodeText();
  if (!(o instanceof PDFString || o instanceof PDFHexString)) return null;
  const b = o.asBytes();
  if (b.length >= 2 && ((b[0] === 0xFE && b[1] === 0xFF) || (b[0] === 0xFF && b[1] === 0xFE))) {
    try { return new TextDecoder(b[0] === 0xFE ? 'utf-16be' : 'utf-16le').decode(b.subarray(2)).replace(/\u0000+$/, ''); } catch { }
  }
  if (b.length >= 3 && b[0] === 0xEF && b[1] === 0xBB && b[2] === 0xBF) return new TextDecoder().decode(b.subarray(3));
  let hi = 0, thai = 0; for (const c of b) { if (c >= 0x80) { hi++; if (c >= 0xA1 && c <= 0xFB) thai++; } }
  if (hi) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { }
    if (thai / hi > 0.8) { try { return new TextDecoder('windows-874').decode(b); } catch { } }
  }
  try { return o.decodeText(); } catch { return new TextDecoder('latin1').decode(b); }
}
function pdfDate(s) {
  if (!s) return null;
  const m = /D?:?(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+\-])?(\d{2})?'?(\d{2})?/.exec(s);
  if (!m) return s;
  const [, Y, Mo = '01', D = '01', H = '00', Mi = '00', Se = '00', z, oh = '00', om = '00'] = m;
  let iso = `${Y}-${Mo}-${D}T${H}:${Mi}:${Se}`;
  if (z === 'Z' || z === 'z') iso += 'Z'; else if (z === '+' || z === '-') iso += `${z}${oh}:${om}`;
  const d = new Date(iso);
  if (isNaN(d)) return s;
  return d.toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short' });
}

/* ---------- การถอดรหัสสตรีม ---------- */
const FILTER_ALIAS = { AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', LZW: 'LZWDecode', Fl: 'FlateDecode', RL: 'RunLengthDecode', DCT: 'DCTDecode', CCF: 'CCITTFaxDecode' };
const GENERIC = new Set(['FlateDecode', 'LZWDecode', 'ASCIIHexDecode', 'ASCII85Decode', 'RunLengthDecode']);
function streamFilters(s) {
  const f = dget(s, 'Filter'); if (!f) return [];
  const list = f instanceof PDFArray ? f.asArray().map(nameOf) : [nameOf(f)];
  return list.map(x => FILTER_ALIAS[x] || x);
}
function streamParms(s) {
  const p = dget(s, 'DecodeParms') ?? dget(s, 'DP'); if (!p) return [];
  return p instanceof PDFArray ? p.asArray().map(L) : [p];
}
function unpredict(data, pred, parms) {
  const colors = num(dget(parms, 'Colors')) || 1, bpc = num(dget(parms, 'BitsPerComponent')) || 8, cols = num(dget(parms, 'Columns')) || 1;
  const bpp = Math.max(1, Math.ceil(colors * bpc / 8)), rowLen = Math.ceil(colors * bpc * cols / 8);
  if (pred === 2) {
    if (bpc !== 8) return data;
    const out = new Uint8Array(data);
    for (let r = 0; r + rowLen <= out.length; r += rowLen) for (let i = bpp; i < rowLen; i++) out[r + i] = (out[r + i] + out[r + i - bpp]) & 255;
    return out;
  }
  if (pred < 10) return data;
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  let prev = new Uint8Array(rowLen);
  for (let r = 0; r < rows; r++) {
    const t = data[r * (rowLen + 1)], src = r * (rowLen + 1) + 1, o = r * rowLen;
    for (let i = 0; i < rowLen; i++) {
      const x = data[src + i], a = i >= bpp ? out[o + i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let v;
      switch (t) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); break; }
        default: v = x;
      }
      out[o + i] = v & 255;
    }
    prev = out.subarray(o, o + rowLen);
  }
  return out;
}
function applyFilter(f, data, parms) {
  const tmp = PDFRawStream.of((CUR || S.doc.context).obj({ Filter: f }), data);
  let out = PDFLib.decodePDFRawStream(tmp).decode();
  const pred = parms && num(dget(parms, 'Predictor'));
  if (pred && pred > 1 && (f === 'FlateDecode' || f === 'LZWDecode')) out = unpredict(out, pred, parms);
  return out;
}
/** ถอดเฉพาะฟิลเตอร์ทั่วไป หยุดเมื่อเจอฟิลเตอร์ภาพ (DCT/JPX/JBIG2/CCITT) */
function decodeGeneric(s) {
  const fs = streamFilters(s), ps = streamParms(s);
  let data = s.getContents ? s.getContents() : s.contents, i = 0;
  for (; i < fs.length; i++) { if (!GENERIC.has(fs[i])) break; data = applyFilter(fs[i], data, ps[i]); }
  return { data, rest: fs.slice(i).map((f, k) => ({ f, p: ps[i + k] })) };
}
function concatBytes(parts, sep) {
  let n = 0; for (const p of parts) n += p.length + (sep ? 1 : 0);
  const out = new Uint8Array(n); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; if (sep) out[o++] = 10; }
  return out;
}
function pageContentBytes(leaf) {
  const c = L(leaf.get(N('Contents')));
  if (!c) return new Uint8Array(0);
  const list = c instanceof PDFArray ? c.asArray().map(L) : [c];
  const parts = [];
  for (const s of list) { if (s instanceof PDFRawStream) { try { parts.push(decodeGeneric(s).data); } catch { } } }
  return concatBytes(parts, true);
}

/* ---------- ระบบสี ---------- */
const iccCache = new Map();
function iccInfo(st) {
  if (!(st instanceof PDFRawStream)) return {};
  if (iccCache.has(st)) return iccCache.get(st);
  let info = {};
  try {
    const b = decodeGeneric(st).data, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const tag4 = o => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
    info.space = tag4(16).trim(); info.cls = tag4(12);
    const count = dv.getUint32(128);
    for (let i = 0; i < count && i < 200; i++) {
      const o = 132 + i * 12;
      if (tag4(o) !== 'desc') continue;
      const off = dv.getUint32(o + 4), type = tag4(off);
      if (type === 'desc') { const len = dv.getUint32(off + 8); info.name = new TextDecoder('latin1').decode(b.subarray(off + 12, off + 12 + len)).replace(/\u0000+$/, ''); }
      else if (type === 'mluc') { const rl = dv.getUint32(off + 20), ro = dv.getUint32(off + 24); info.name = new TextDecoder('utf-16be').decode(b.subarray(off + ro, off + ro + rl)).replace(/\u0000+$/, ''); }
    }
  } catch { }
  iccCache.set(st, info);
  return info;
}
const PROCESS = new Set(['Cyan', 'Magenta', 'Yellow', 'Black']);
/** คืน {fam, n, label, ...} fam ∈ Gray|RGB|CMYK|Lab|Spot|Pattern|Unknown */
function csInfo(o, depth = 0) {
  o = L(o);
  if (o instanceof PDFName) {
    switch (o.decodeText()) {
      case 'DeviceGray': case 'G': case 'CalGray': return { fam: 'Gray', n: 1, label: 'Gray' };
      case 'DeviceRGB': case 'RGB': case 'CalRGB': return { fam: 'RGB', n: 3, label: 'RGB' };
      case 'DeviceCMYK': case 'CMYK': return { fam: 'CMYK', n: 4, label: 'CMYK' };
      case 'Pattern': return { fam: 'Pattern', n: 0, label: 'Pattern' };
      default: return { fam: 'Unknown', n: 1, label: o.decodeText() };
    }
  }
  if (o instanceof PDFArray && depth < 5) {
    const a = o.asArray(); const t = nameOf(a[0]);
    switch (t) {
      case 'ICCBased': {
        const st = L(a[1]); const n = num(dget(st, 'N')) || 3; const icc = iccInfo(st);
        const fam = n === 1 ? 'Gray' : n === 4 ? 'CMYK' : n === 3 ? (icc.space === 'Lab' ? 'Lab' : 'RGB') : 'Unknown';
        return { fam, n, icc: icc.name || '', label: `ICC ${fam}${icc.name ? ' · ' + icc.name : ''}` };
      }
      case 'CalRGB': return { fam: 'RGB', n: 3, label: 'CalRGB' };
      case 'CalGray': return { fam: 'Gray', n: 1, label: 'CalGray' };
      case 'Lab': return { fam: 'Lab', n: 3, label: 'Lab', range: nums(dget(a[1], 'Range')) || [-100, 100, -100, 100] };
      case 'Indexed': case 'I': {
        const base = csInfo(a[1], depth + 1); const hival = num(a[2]) ?? 255;
        return { ...base, indexed: true, n: 1, base, hival, lookupObj: a[3], label: `Indexed ${hival + 1} สี (${base.label})` };
      }
      case 'Separation': {
        const nm = nameOf(a[1]) || '?'; const alt = csInfo(a[2], depth + 1);
        if (nm === 'All') return { fam: 'Spot', n: 1, sep: true, spots: [], label: 'Separation All (registration)', alt };
        if (nm === 'None') return { fam: 'Spot', n: 1, sep: true, spots: [], label: 'Separation None', alt };
        if (PROCESS.has(nm)) return { fam: 'CMYK', n: 1, sep: true, spots: [], label: `CMYK เพลต ${nm}`, alt };
        return { fam: 'Spot', n: 1, sep: true, spots: [nm], label: `สีพิเศษ ${nm}`, alt };
      }
      case 'DeviceN': {
        const names = (arr(a[1]) || []).map(nameOf).filter(Boolean); const spots = names.filter(x => !PROCESS.has(x) && x !== 'None');
        const alt = csInfo(a[2], depth + 1);
        return { fam: spots.length ? 'Spot' : 'CMYK', n: names.length || 1, devn: true, spots, label: `DeviceN (${names.join(', ')})`, alt };
      }
      case 'Pattern': return { fam: 'Pattern', n: 0, label: 'Pattern' };
      default: return { fam: 'Unknown', n: 1, label: t || '?' };
    }
  }
  return { fam: 'Unknown', n: 1, label: '-' };
}
function resolveCSName(name, res) {
  if (['DeviceGray', 'DeviceRGB', 'DeviceCMYK', 'Pattern', 'G', 'RGB', 'CMYK', 'CalRGB', 'CalGray'].includes(name)) return csInfo(N(name));
  const v = dget(dget(res, 'ColorSpace'), name);
  return v ? csInfo(v) : { fam: 'Unknown', n: 1, label: name };
}
const FAM_COLOR = { RGB: 'linear-gradient(90deg,#e53935,#43a047,#1e88e5)', CMYK: 'conic-gradient(#00aeef 0 25%,#ec008c 0 50%,#fff200 0 75%,#231f20 0)', Gray: '#8a8a8a', Spot: '#d4a017', Lab: '#7e57c2', Pattern: '#999', Unknown: '#bbb', Mask: '#333' };
const FAM_TH = { RGB: 'RGB', CMYK: 'CMYK', Gray: 'Gray (เทา)', Spot: 'สีพิเศษ (Spot)', Lab: 'Lab', Pattern: 'Pattern', Unknown: 'ไม่ทราบ', Mask: 'มาสก์ 1 บิต' };
const famChip = (fam, extra) => h('span', { class: 'chip' }, h('i', { style: `background:${FAM_COLOR[fam] || '#bbb'}` }), extra || FAM_TH[fam] || fam);

/* ---------- ตัวอ่าน content stream (เก็บตำแหน่งไบต์เพื่อแก้เฉพาะจุด) ---------- */
const WS = new Uint8Array(256); [0, 9, 10, 12, 13, 32].forEach(c => WS[c] = 1);
const DL = new Uint8Array(256); '()<>[]{}/%'.split('').forEach(c => DL[c.charCodeAt(0)] = 1);
const latin = (b, s, e) => { let r = ''; for (let i = s; i < e; i++) r += String.fromCharCode(b[i]); return r; };
function parseContent(b, onOp) {
  const n = b.length; let i = 0, opStart = -1; const stack = []; const cont = [];
  const push = v => { if (cont.length) cont[cont.length - 1].push(v); else stack.push(v); };
  while (i < n) {
    const c = b[i];
    if (WS[c]) { i++; continue; }
    if (c === 37) { while (i < n && b[i] !== 10 && b[i] !== 13) i++; continue; }
    if (opStart < 0) opStart = i;
    if (c === 47) {
      let j = i + 1; while (j < n && !WS[b[j]] && !DL[b[j]]) j++;
      push({ N: latin(b, i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16))) }); i = j; continue;
    }
    if (c === 40) {
      let d = 1, j = i + 1; while (j < n && d > 0) { const x = b[j]; if (x === 92) { j += 2; continue; } if (x === 40) d++; else if (x === 41) d--; j++; }
      push({ S: 1 }); i = j; continue;
    }
    if (c === 60) {
      if (b[i + 1] === 60) { cont.push([]); i += 2; continue; }
      let j = i + 1; while (j < n && b[j] !== 62) j++; push({ H: 1 }); i = j + 1; continue;
    }
    if (c === 62 && b[i + 1] === 62) { const a = cont.pop() || []; const d = {}; for (let k = 0; k + 1 < a.length; k += 2) if (a[k] && a[k].N != null) d[a[k].N] = a[k + 1]; push({ D: d }); i += 2; continue; }
    if (c === 91) { cont.push([]); i++; continue; }
    if (c === 93) { const a = cont.pop() || []; push(a); i++; continue; }
    if (DL[c]) { i++; continue; }
    let j = i; while (j < n && !WS[b[j]] && !DL[b[j]]) j++;
    const tok = latin(b, i, j); const f = tok.charCodeAt(0);
    if ((f >= 48 && f <= 57) || f === 43 || f === 45 || f === 46) { const v = parseFloat(tok); push(isNaN(v) ? 0 : v); i = j; continue; }
    if (tok === 'true' || tok === 'false') { push(tok === 'true'); i = j; continue; }
    if (tok === 'null') { push(null); i = j; continue; }
    if (cont.length) { push({ K: tok }); i = j; continue; }
    if (tok === 'BI') {
      // อ่าน dict ของ inline image จนถึง ID แล้วข้ามข้อมูลไบนารีไปหา EI
      const items = []; let k = j;
      while (k < n) {
        while (k < n && WS[b[k]]) k++;
        if (k >= n) break;
        let e = k; while (e < n && !WS[b[e]] && !(DL[b[e]] && e > k)) e++;
        if (e === k) e = k + 1;
        if (b[k] === 47) { let e2 = k + 1; while (e2 < n && !WS[b[e2]] && !DL[b[e2]]) e2++; items.push({ N: latin(b, k + 1, e2) }); k = e2; continue; }
        if (b[k] === 91) { let e2 = k; while (e2 < n && b[e2] !== 93) e2++; items.push({ A: 1 }); k = e2 + 1; continue; }
        if (b[k] === 60 || b[k] === 40) { const cl = b[k] === 60 ? 62 : 41; let e2 = k; while (e2 < n && b[e2] !== cl) e2++; items.push({ S: 1 }); k = e2 + 1; continue; }
        const t = latin(b, k, e);
        if (t === 'ID') { k = e + 1; break; }
        const v = parseFloat(t); items.push(isNaN(v) ? { K: t } : v); k = e;
      }
      const dict = {}; for (let q = 0; q + 1 < items.length; q += 2) if (items[q] && items[q].N != null) dict[items[q].N] = items[q + 1];
      let e = k;
      while (e < n - 1) {
        if (b[e] === 69 && b[e + 1] === 73 && (e === 0 || WS[b[e - 1]]) && (e + 2 >= n || WS[b[e + 2]])) {
          let ok = true; for (let q = e + 2; q < Math.min(n, e + 12); q++) { if (b[q] > 126 || (b[q] < 32 && !WS[b[q]])) { ok = false; break; } }
          if (ok) break;
        }
        e++;
      }
      const end = Math.min(n, e + 2);
      onOp('BI', [{ D: dict }], opStart, end); stack.length = 0; opStart = -1; i = end; continue;
    }
    onOp(tok, stack, opStart, j); stack.length = 0; opStart = -1; i = j;
  }
}
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const lastName = a => { for (let i = a.length - 1; i >= 0; i--) if (a[i] && a[i].N != null) return a[i].N; return null; };
const numOps = a => a.filter(x => typeof x === 'number');

/* ---------- ภาพ: ข้อมูลเมตา + ถอดเป็นพิกเซล ---------- */
function imageMeta(s) {
  const imageMask = bool(dget(s, 'ImageMask'));
  const filters = streamFilters(s);
  const csObj = dget(s, 'ColorSpace');
  let cs = imageMask ? { fam: 'Mask', n: 1, label: 'ImageMask 1 บิต' } : csObj ? csInfo(csObj) : { fam: filters.includes('JPXDecode') ? 'Unknown' : 'Unknown', n: 3, label: filters.includes('JPXDecode') ? 'ระบุในไฟล์ JPEG2000' : '-' };
  const imgFilter = filters.find(f => !GENERIC.has(f)) || (filters.length ? 'FlateDecode' : 'ไม่บีบอัด');
  const FMT = { DCTDecode: 'JPEG', JPXDecode: 'JPEG 2000', JBIG2Decode: 'JBIG2', CCITTFaxDecode: 'CCITT G3/G4', FlateDecode: 'Flate (lossless)', LZWDecode: 'LZW', RunLengthDecode: 'RunLength', 'ไม่บีบอัด': 'ไม่บีบอัด' };
  return {
    w: num(dget(s, 'Width')) || 0, h: num(dget(s, 'Height')) || 0,
    bpc: num(dget(s, 'BitsPerComponent')) || (imageMask ? 1 : 8), imageMask, cs, filters, imgFilter, format: FMT[imgFilter] || imgFilter,
    smask: draw(s, 'SMask') instanceof PDFRef ? draw(s, 'SMask') : null, mask: draw(s, 'Mask'), decode: nums(dget(s, 'Decode')),
    matte: !!dget(L(draw(s, 'SMask')), 'Matte'), bytes: (s.getContents ? s.getContents() : s.contents).length
  };
}
class Unsupported extends Error { }
function makeCanvas(w, hgt) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, hgt);
  const c = document.createElement('canvas'); c.width = w; c.height = hgt; return c;
}
async function canvasBlob(c, type, q) {
  if (c.convertToBlob) return c.convertToBlob({ type, quality: q });
  return new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), type, q));
}
async function jpegToRGBA(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const c = makeCanvas(bmp.width, bmp.height); const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, bmp.width, bmp.height); bmp.close && bmp.close();
  return { w: d.width, h: d.height, rgba: d.data };
}
function compToRGB(cs) {
  const fam = cs.fam;
  if (fam === 'Gray' || fam === 'Mask') return (c, o, k) => { const v = c[k] * 255; o[0] = o[1] = o[2] = v; };
  if (fam === 'RGB') return (c, o, k) => { o[0] = c[k] * 255; o[1] = c[k + 1] * 255; o[2] = c[k + 2] * 255; };
  if (fam === 'CMYK' && cs.n === 4) return (c, o, k) => { const K = 1 - c[k + 3]; o[0] = 255 * (1 - c[k]) * K; o[1] = 255 * (1 - c[k + 1]) * K; o[2] = 255 * (1 - c[k + 2]) * K; };
  if (fam === 'Lab') {
    const R = cs.range || [-100, 100, -100, 100];
    return (c, o, k) => {
      const Lv = c[k] * 100, a = R[0] + c[k + 1] * (R[1] - R[0]), bb = R[2] + c[k + 2] * (R[3] - R[2]);
      let y = (Lv + 16) / 116, x = a / 500 + y, z = y - bb / 200; const f = t => t > 0.206893 ? t * t * t : (t - 16 / 116) / 7.787;
      x = 0.9505 * f(x); y = f(y); z = 1.089 * f(z);
      const lin = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z];
      for (let i = 0; i < 3; i++) { const v = clamp01(lin[i]); o[i] = 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); }
    };
  }
  // Spot/DeviceN/อื่นๆ: ประมาณจากปริมาณหมึก
  return (c, o, k) => { let s = 0; for (let i = 0; i < cs.n; i++) s += c[k + i]; const v = 255 * (1 - clamp01(s)); o[0] = o[1] = o[2] = v; };
}
function rawToRGBA(data, m) {
  const { w, h: H, bpc, cs } = m;
  const nc = cs.indexed ? 1 : (m.imageMask ? 1 : cs.n);
  if (!w || !H || !nc) throw new Unsupported('size');
  const rowBytes = Math.ceil(w * nc * bpc / 8);
  if (data.length < rowBytes * H) { const d2 = new Uint8Array(rowBytes * H); d2.set(data.subarray(0, Math.min(data.length, d2.length))); data = d2; }
  const out = new Uint8ClampedArray(w * H * 4);
  const maxv = (1 << Math.min(bpc, 16)) - 1;
  // ทางลัด 8 บิตทั่วไป
  if (bpc === 8 && !m.decode && !cs.indexed && !m.imageMask && (cs.fam === 'Gray' || cs.fam === 'RGB' || (cs.fam === 'CMYK' && nc === 4))) {
    for (let y = 0, p = 0; y < H; y++) {
      let s = y * rowBytes;
      for (let x = 0; x < w; x++, p += 4) {
        if (nc === 1) { const v = data[s++]; out[p] = out[p + 1] = out[p + 2] = v; }
        else if (nc === 3) { out[p] = data[s]; out[p + 1] = data[s + 1]; out[p + 2] = data[s + 2]; s += 3; }
        else { const K = 255 - data[s + 3]; out[p] = (255 - data[s]) * K / 255; out[p + 1] = (255 - data[s + 1]) * K / 255; out[p + 2] = (255 - data[s + 2]) * K / 255; s += 4; }
        out[p + 3] = 255;
      }
    }
    return { w, h: H, rgba: out };
  }
  const sample = (row, idx) => {
    if (bpc === 8) return data[row + idx];
    if (bpc === 16) return (data[row + idx * 2] << 8) | data[row + idx * 2 + 1];
    const bit = idx * bpc, byte = data[row + (bit >> 3)], sh = 8 - bpc - (bit & 7);
    return (byte >> sh) & maxv;
  };
  if (m.imageMask) {
    const inv = m.decode && m.decode[0] === 1;
    for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < w; x++, p += 4) { const v = sample(y * rowBytes, x); const paint = inv ? v === 1 : v === 0; out[p] = out[p + 1] = out[p + 2] = 0; out[p + 3] = paint ? 255 : 0; }
    return { w, h: H, rgba: out };
  }
  if (cs.indexed) {
    const base = cs.base, bn = base.n, lut = strBytes(cs.lookupObj) || new Uint8Array(0);
    const conv = compToRGB(base), comps = new Float32Array(bn), o = [0, 0, 0];
    const pal = new Uint8ClampedArray((cs.hival + 1) * 3);
    for (let i = 0; i <= cs.hival; i++) { for (let k = 0; k < bn; k++) comps[k] = (lut[i * bn + k] ?? 0) / 255; conv(comps, o, 0); pal[i * 3] = o[0]; pal[i * 3 + 1] = o[1]; pal[i * 3 + 2] = o[2]; }
    for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < w; x++, p += 4) { let v = sample(y * rowBytes, x); if (v > cs.hival) v = cs.hival; out[p] = pal[v * 3]; out[p + 1] = pal[v * 3 + 1]; out[p + 2] = pal[v * 3 + 2]; out[p + 3] = 255; }
    return { w, h: H, rgba: out };
  }
  const D = m.decode && m.decode.length >= nc * 2 ? m.decode : null;
  const conv = compToRGB(cs), comps = new Float32Array(nc), o = [0, 0, 0];
  for (let y = 0, p = 0; y < H; y++) {
    const row = y * rowBytes;
    for (let x = 0; x < w; x++, p += 4) {
      for (let k = 0; k < nc; k++) { let v = sample(row, x * nc + k) / maxv; if (D) v = D[2 * k] + v * (D[2 * k + 1] - D[2 * k]); comps[k] = v; }
      conv(comps, o, 0); out[p] = o[0]; out[p + 1] = o[1]; out[p + 2] = o[2]; out[p + 3] = 255;
    }
  }
  return { w, h: H, rgba: out };
}
/** ถอดภาพเป็น RGBA ที่ความละเอียดต้นฉบับ (คืน jpegBytes ด้วยถ้าเป็น JPEG) */
async function decodeImage(s, { withAlpha = true } = {}) {
  const m = imageMeta(s);
  const { data, rest } = decodeGeneric(s);
  let img, jpegBytes = null;
  if (!rest.length) img = rawToRGBA(data, m);
  else if (rest.length === 1 && rest[0].f === 'DCTDecode') { jpegBytes = data; img = await jpegToRGBA(data); }
  else throw new Unsupported(rest[0].f);
  if (withAlpha && m.smask && !m.imageMask) {
    try {
      const ms = L(m.smask); const a = await decodeImage(ms, { withAlpha: false });
      const { w, h: H, rgba } = img;
      for (let y = 0; y < H; y++) { const sy = Math.min(a.h - 1, Math.floor(y * a.h / H)); for (let x = 0; x < w; x++) { const sx = Math.min(a.w - 1, Math.floor(x * a.w / w)); rgba[(y * w + x) * 4 + 3] = a.rgba[(sy * a.w + sx) * 4]; } }
    } catch { }
  }
  return { ...img, jpegBytes, meta: m };
}
function rgbaToCanvas({ w, h: H, rgba }) {
  const c = makeCanvas(w, H); c.getContext('2d').putImageData(new ImageData(rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba.buffer), w, H), 0, 0); return c;
}
