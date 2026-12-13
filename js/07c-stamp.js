/* ================= ลายน้ำ และ เลขหน้า ================= */
// หลักการ: ไม่แก้เนื้อหาเดิม — ห่อ content stream เดิมด้วย q/Q แล้ววาดเพิ่มด้านบน (หรือด้านล่าง) เป็นสตรีมใหม่
// ข้อความวาดเป็นเส้นเวกเตอร์ (glyph outline) จากฟอนต์ Sarabun ผ่าน HarfBuzz จึงจัดสระ/วรรณยุกต์ไทยถูกต้อง
// และไม่มีฟอนต์ที่ต้องฝังเพิ่ม (คัดลอกเป็นข้อความไม่ได้ — เหมาะกับลายน้ำ/เลขหน้า)
// ลายน้ำ: ทั้งข้อความเป็น Form XObject เดียวต่อขนาดหน้า (การหมุนอยู่ในฟอร์ม วางบนหน้าแบบไม่เอียง) ใช้ซ้ำทุกหน้า
//   ห้ามวาง Form XObject ด้วยเมทริกซ์มุมเอียง: pdf.js 3.x คิดกรอบ BBox จากมุมแค่ 2 มุม แล้วตัดเส้นบางส่วนทิ้ง (วรรณยุกต์หาย)
// เลขหน้า: glyph แต่ละตัวเป็น Form XObject ใช้ซ้ำทุกหน้า (วางด้วยการย่อ/เลื่อนเท่านั้น) ไฟล์จึงโตขึ้นน้อยมาก
// พิกัด "visible" = ระบบพิกัดของหน้าตามที่เห็นบนจอ (หลังหมุน /Rotate, จุด 0,0 ที่มุมล่างซ้ายของ CropBox) หน่วย pt

const HB_BASE = 'https://cdn.jsdelivr.net/npm/harfbuzzjs@0.4.6/';
const SARABUN_BASE = 'https://cdn.jsdelivr.net/gh/google/fonts@0e4aaa3b703482fef38ee7385c92084070befd99/ofl/sarabun/';
const STAMP_FONT_FILES = { regular: 'Sarabun-Regular.ttf', bold: 'Sarabun-Bold.ttf' };

// ค่าที่ผู้ใช้เลือก (คงอยู่ระหว่างสลับแท็บ)
const WM = { text: 'สำเนา', weight: 'bold', angle: 'diag', scale: 70, pos: 'center', color: '#808080', opacity: 30, layer: 'over', range: '' };
const PN = { fmt: '{n}', custom: 'หน้า {n} / {total}', digits: 'arabic', pos: 'bc', margin: 10, size: 11, weight: 'regular', color: '#000000', range: '', start: 1 };
const ST = { mode: 'wm', page: 1 };
// ลายน้ำรูปภาพ/โลโก้: img = รายการจาก readImageFile() (ฝัง JPEG เดิม/PNG ใส/TIFF/CMYK ตามตัวนำเข้าภาพ), bmp = ภาพสำหรับตัวอย่าง (ตั้งตรงแล้ว)
const IW = { img: null, bmp: null, pos: 'cc', scale: 40, angle: '0', margin: 10, opacity: 100, layer: 'over', range: '' };
const IW_POS = [['cc', 'กลางหน้า'], ['tl', 'บน ซ้าย'], ['tc', 'บน กลาง'], ['tr', 'บน ขวา'], ['ml', 'กลาง ซ้าย'], ['mr', 'กลาง ขวา'], ['bl', 'ล่าง ซ้าย'], ['bc', 'ล่าง กลาง'], ['br', 'ล่าง ขวา']];

const PN_FORMATS = [['{n}', '1'], ['หน้า {n}', 'หน้า 1'], ['{n} / {total}', '1 / 12'], ['หน้า {n} จาก {total}', 'หน้า 1 จาก 12'], ['- {n} -', '- 1 -'], ['custom', 'กำหนดเอง…']];
const PN_POS = [['bc', 'ล่าง กลาง'], ['br', 'ล่าง ขวา'], ['bl', 'ล่าง ซ้าย'], ['bo', 'ล่าง ด้านนอก (หนังสือ: คี่ขวา คู่ซ้าย)'],
  ['tc', 'บน กลาง'], ['tr', 'บน ขวา'], ['tl', 'บน ซ้าย'], ['to', 'บน ด้านนอก (หนังสือ)']];

/* ---------- โหลด HarfBuzz + ฟอนต์ (ครั้งแรกที่ใช้เท่านั้น) ---------- */
const scriptOnce = new Map();
function loadScriptOnce(src) {
  if (!scriptOnce.has(src)) scriptOnce.set(src, new Promise((ok, bad) => {
    const sc = h('script', { src }); sc.onload = ok;
    sc.onerror = () => { scriptOnce.delete(src); bad(new Error('โหลดไม่ได้: ' + src)); };
    document.head.append(sc);
  }));
  return scriptOnce.get(src);
}
let shaperPromise = null;
function loadShaper() {
  if (!shaperPromise) shaperPromise = (async () => {
    await loadScriptOnce(HB_BASE + 'hb.js'); await loadScriptOnce(HB_BASE + 'hbjs.js');
    // โหลด wasm เอง (instantiateStreaming บางสภาพแวดล้อมล้มแล้วต้อง fallback อยู่ดี)
    const wr = await fetch(HB_BASE + "hb.wasm"); if (!wr.ok) throw new Error("hb.wasm " + wr.status);
    const inst = await createHarfBuzz({ wasmBinary: new Uint8Array(await wr.arrayBuffer()), locateFile: p => HB_BASE + p });
    return { hb: hbjs(inst), fonts: {} };
  })().catch(e => { shaperPromise = null; console.error(e); throw new Error('โหลดตัวจัดวางอักษรไทยไม่ได้ (ต้องต่ออินเทอร์เน็ต)'); });
  return shaperPromise;
}
async function stampFont(weight) {
  const sh = await loadShaper();
  if (!sh.fonts[weight]) sh.fonts[weight] = (async () => {
    const r = await fetch(SARABUN_BASE + STAMP_FONT_FILES[weight]);
    if (!r.ok) throw new Error('โหลดฟอนต์ Sarabun ไม่ได้');
    const face = sh.hb.createFace(sh.hb.createBlob(await r.arrayBuffer()), 0);
    return { key: weight, upem: face.upem, font: sh.hb.createFont(face), hb: sh.hb, glyphs: new Map() };
  })().catch(e => { delete sh.fonts[weight]; throw e; });
  return sh.fonts[weight];
}

/* ---------- รูปร่าง glyph ---------- */
/** outline ของ glyph (หน่วย font unit, แกน y ชี้ขึ้น): { svg, cmds: [[op, ...nums]], box } */
function glyphShape(F, gid) {
  let g = F.glyphs.get(gid);
  if (!g) {
    const svg = F.font.glyphToPath(gid), cmds = [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of svg.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
      const v = (m[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || []).map(Number);
      cmds.push([m[1], ...v]);
      for (let i = 0; i + 1 < v.length; i += 2) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); y0 = Math.min(y0, v[i + 1]); y1 = Math.max(y1, v[i + 1]); }
    }
    g = { svg, cmds, box: cmds.length ? [x0, y0, x1, y1] : null };
    F.glyphs.set(gid, g);
  }
  return g;
}
/** แปลง outline เป็นคำสั่งวาด PDF (quadratic → cubic) */
function glyphOps(g) {
  const o = []; let cx = 0, cy = 0, sx = 0, sy = 0;
  const n = v => String(Math.round(v * 100) / 100);
  for (const [op, ...v] of g.cmds) {
    if (op === 'M') { o.push(`${n(v[0])} ${n(v[1])} m`); cx = sx = v[0]; cy = sy = v[1]; }
    else if (op === 'L') { o.push(`${n(v[0])} ${n(v[1])} l`); cx = v[0]; cy = v[1]; }
    else if (op === 'C') { o.push(`${v.map(n).join(' ')} c`); cx = v[4]; cy = v[5]; }
    else if (op === 'Q') {
      const [qx, qy, x, y] = v;
      o.push(`${n(cx + 2 / 3 * (qx - cx))} ${n(cy + 2 / 3 * (qy - cy))} ${n(x + 2 / 3 * (qx - x))} ${n(y + 2 / 3 * (qy - y))} ${n(x)} ${n(y)} c`);
      cx = x; cy = y;
    } else if (op === 'Z') { o.push('h'); cx = sx; cy = sy; }
  }
  return o.length ? o.join('\n') + '\nf' : '';
}

/** จัดวางข้อความหลายบรรทัด (หน่วย font unit): glyphs [{gid,x,y}], box ink รวม, lines [{adv, box}] */
function layoutText(F, text, align = 'center') {
  const lines = String(text).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const out = { glyphs: [], box: null, lines: [], missing: false };
  const lh = F.upem * 1.35;
  lines.forEach((line, li) => {
    const buf = F.hb.createBuffer(); buf.addText(line); buf.guessSegmentProperties(); F.hb.shape(F.font, buf);
    const res = buf.json(); buf.destroy();
    let adv = 0; for (const r of res) adv += r.ax;
    let x = align === 'center' ? -adv / 2 : 0; const y = -li * lh;
    let lb = null;
    for (const r of res) {
      if (r.g === 0) out.missing = true;
      const gx = x + (r.dx || 0), gy = y + (r.dy || 0), g = glyphShape(F, r.g);
      out.glyphs.push({ gid: r.g, x: gx, y: gy });
      if (g.box) { const b = [g.box[0] + gx, g.box[1] + gy, g.box[2] + gx, g.box[3] + gy]; lb = lb ? [Math.min(lb[0], b[0]), Math.min(lb[1], b[1]), Math.max(lb[2], b[2]), Math.max(lb[3], b[3])] : b; }
      x += r.ax;
    }
    out.lines.push({ adv, box: lb });
    if (lb) out.box = out.box ? [Math.min(out.box[0], lb[0]), Math.min(out.box[1], lb[1]), Math.max(out.box[2], lb[2]), Math.max(out.box[3], lb[3])] : lb;
  });
  return out;
}

/* ---------- เรขาคณิตของหน้า ---------- */
const mInv = ([a, b, c, d, e, f]) => { const t = a * d - b * c; return [d / t, -b / t, -c / t, a / t, (c * f - d * e) / t, (b * e - a * f) / t]; };
const mApply = ([a, b, c, d, e, f], x, y) => [a * x + c * y + e, b * x + d * y + f];
const fx = v => { const r = Math.round(v * 1e6) / 1e6; return Object.is(r, -0) ? '0' : String(r); };

/** ข้อมูลหน้าจาก pdf-lib: V = เมทริกซ์ visible → user space, ขนาดที่เห็น W×H, กรอบตัด (TrimBox) ในพิกัด visible */
function stampGeom(pg) {
  const cb = pg.getCropBox(), r = ((pg.getRotation().angle % 360) + 360) % 360;
  const { x, y, width: w, height: hh } = cb;
  const V = r === 90 ? [0, 1, -1, 0, x + w, y] : r === 180 ? [-1, 0, 0, -1, x + w, y + hh] : r === 270 ? [0, -1, 1, 0, x, y + hh] : [1, 0, 0, 1, x, y];
  const W = r % 180 ? hh : w, H = r % 180 ? w : hh;
  let trim = [0, 0, W, H];
  if (pg.node.has(N('TrimBox'))) {
    const tb = pg.getTrimBox(), I = mInv(V);
    const pts = [[tb.x, tb.y], [tb.x + tb.width, tb.y + tb.height]].map(([px, py]) => mApply(I, px, py));
    trim = [Math.max(0, Math.min(pts[0][0], pts[1][0])), Math.max(0, Math.min(pts[0][1], pts[1][1])), Math.min(W, Math.max(pts[0][0], pts[1][0])), Math.min(H, Math.max(pts[0][1], pts[1][1]))];
  }
  return { V, W, H, trim };
}

/** เมทริกซ์วางลายน้ำ (font unit → visible) */
function wmMatrix(L, G) {
  const [bx0, by0, bx1, by1] = L.box, w0 = bx1 - bx0, h0 = by1 - by0;
  const deg = WM.angle === 'diag' ? Math.atan2(G.H, G.W) * 180 / Math.PI : +WM.angle;
  const t = deg * Math.PI / 180, co = Math.cos(t), si = Math.sin(t);
  const rw = w0 * Math.abs(co) + h0 * Math.abs(si), rh = w0 * Math.abs(si) + h0 * Math.abs(co);
  const s = Math.min(0.9 * G.W / rw, 0.9 * G.H / rh) * WM.scale / 100;
  const pad = MM(15), cx = G.W / 2;
  const cy = WM.pos === 'top' ? G.H - pad - s * rh / 2 : WM.pos === 'bottom' ? pad + s * rh / 2 : G.H / 2;
  const bx = (bx0 + bx1) / 2, by = (by0 + by1) / 2;
  return [s * co, s * si, -s * si, s * co, cx - s * (co * bx - si * by), cy - s * (si * bx + co * by)];
}

const TH_DIGITS = '๐๑๒๓๔๕๖๗๘๙';
function pnText(n, total) {
  const f = PN.fmt === 'custom' ? PN.custom : PN.fmt;
  let s = f.replace(/\{n\}/g, String(n)).replace(/\{total\}/g, String(total));
  if (PN.digits === 'thai') s = s.replace(/[0-9]/g, d => TH_DIGITS[d]);
  return s;
}
/** เมทริกซ์วางเลขหน้า (font unit → visible) หน้าที่ pageNo (เริ่ม 1) */
function pnMatrix(L, G, F, pageNo) {
  const s = PN.size / F.upem, m = MM(PN.margin), [tx0, ty0, tx1, ty1] = G.trim;
  const adv = L.lines[0] ? L.lines[0].adv : 0, top = L.box ? L.box[3] : F.upem * 0.7;
  let side = PN.pos[1];
  if (side === 'o') side = pageNo % 2 ? 'r' : 'l';
  const x = side === 'l' ? tx0 + m : side === 'r' ? tx1 - m - adv * s : (tx0 + tx1) / 2 - adv * s / 2;
  const y = PN.pos[0] === 't' ? ty1 - m - top * s : ty0 + m;
  return [s, 0, 0, s, x, y];
}

const hexRGB = hx => { const v = parseInt(hx.slice(1), 16); return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };

/** รายการที่จะวางบนหน้าที่เลือก: [{ i (index หน้า), L, M, text }] */
function stampPlan(kind, F, geoms) {
  const range = kind === 'wm' ? WM.range : PN.range;
  const idx = parseRange(range, geoms.length);
  if (kind === 'wm') {
    const L = layoutText(F, WM.text);
    if (!L.box) return { items: [], idx, missing: false };
    return { items: idx.map(i => ({ i, L, M: wmMatrix(L, geoms[i]) })), idx, missing: L.missing };
  }
  const total = PN.start + idx.length - 1; let missing = false;
  const items = idx.map((i, k) => {
    const text = pnText(PN.start + k, total), L = layoutText(F, text, 'left'); if (L.missing) missing = true;
    return { i, L, M: pnMatrix(L, geoms[i], F, i + 1), text };
  });
  return { items, idx, missing };
}

/* ---------- เขียนลงไฟล์ ---------- */
function resDict(c, parent, key) {
  let d = c.lookup(parent.get(N(key)));
  if (!(d instanceof PDFDict)) { d = c.obj({}); parent.set(N(key), d); }
  return d;
}
function putRes(d, base, ref) {
  let name = base, k = 0;
  while (d.has(N(name)) && d.get(N(name)) !== ref) name = `${base}_${++k}`;
  d.set(N(name), ref); return name;
}
async function applyStamp(kind) {
  const isWM = kind === 'wm';
  if (isWM && !WM.text.trim()) { toast('ใส่ข้อความลายน้ำก่อน'); return; }
  busy.on(isWM ? 'กำลังใส่ลายน้ำ' : 'กำลังใส่เลขหน้า');
  let doc;
  try {
    const F = await stampFont(isWM ? WM.weight : PN.weight);
    doc = await PDFDocument.load(S.bytes, LOAD_OPTS); const c = doc.context; CUR = c;
    materializeInherited(doc);
    const pages = doc.getPages(), geoms = pages.map(stampGeom);
    const plan = stampPlan(kind, F, geoms);
    if (!plan.items.length) { busy.off(); toast(plan.idx.length ? 'ไม่มีข้อความให้วาง' : 'ช่วงหน้าไม่ถูกต้อง'); return; }
    // ลายน้ำ: ฟอร์มเดียวต่อขนาดหน้า เนื้อในหมุน/ย่อครบแล้ว (พิกัด visible) BBox = ทั้งหน้า
    const wmForms = new Map();
    const wmFormRef = (it, G) => {
      const key = fx(G.W) + 'x' + fx(G.H);
      if (!wmForms.has(key)) {
        const body = it.L.glyphs.map(gl => { const ops = glyphOps(glyphShape(F, gl.gid)); return ops ? `q 1 0 0 1 ${fx(gl.x)} ${fx(gl.y)} cm\n${ops}\nQ` : ''; }).filter(Boolean).join('\n');
        wmForms.set(key, c.register(c.flateStream(`${it.M.map(fx).join(' ')} cm\n${body}\n`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, G.W, G.H] })));
      }
      return wmForms.get(key);
    };
    // เลขหน้า: glyph ละฟอร์ม ใช้ซ้ำทุกหน้า
    const forms = new Map();
    const formRef = gid => {
      if (!forms.has(gid)) {
        const ops = glyphOps(glyphShape(F, gid)); const u = F.upem;
        forms.set(gid, ops ? c.register(c.flateStream(ops, { Type: 'XObject', Subtype: 'Form', BBox: [-2 * u, -2 * u, 3 * u, 3 * u] })) : null);
      }
      return forms.get(gid);
    };
    const op = isWM ? Math.max(0.05, Math.min(1, WM.opacity / 100)) : 1;
    const gsRef = op < 1 ? c.register(c.obj({ Type: 'ExtGState', ca: op, CA: op })) : null;
    const [r, g, b] = hexRGB(isWM ? WM.color : PN.color);
    for (let n = 0; n < plan.items.length; n++) {
      const it = plan.items[n], leaf = pages[it.i].node, G = geoms[it.i];
      const res = resDict(c, leaf, 'Resources'), xo = resDict(c, res, 'XObject');
      const draws = [];
      if (isWM) draws.push(`/${putRes(xo, 'TTwm', wmFormRef(it, G))} Do`);
      else {
        draws.push(`${it.M.map(fx).join(' ')} cm`);
        for (const gl of it.L.glyphs) {
          const ref = formRef(gl.gid); if (!ref) continue;
          const name = putRes(xo, `TTg${F.key[0]}${gl.gid}`, ref);
          draws.push(`q 1 0 0 1 ${fx(gl.x)} ${fx(gl.y)} cm /${name} Do Q`);
        }
      }
      const gsOp = gsRef ? `/${putRes(resDict(c, res, 'ExtGState'), 'TTgs', gsRef)} gs\n` : '';
      const sub = isWM ? 'Watermark' : PN.pos[0] === 't' ? 'Header' : 'Footer';
      const ours = `/Artifact <</Type /Pagination /Subtype /${sub}>> BDC\nq\n${gsOp}${fx(r)} ${fx(g)} ${fx(b)} rg\n${G.V.map(fx).join(' ')} cm\n${draws.join('\n')}\nQ\nEMC\n`;
      if (isWM && WM.layer === 'under') wrapContents(c, leaf, ours + 'q\n', '\nQ\n');
      else wrapContents(c, leaf, 'q\n', '\nQ\n' + ours);
      if (n % 20 === 0) { busy.set(n / plan.items.length * 0.9, `หน้า ${it.i + 1}`); await yieldUI(); }
    }
    busy.set(0.95, 'บันทึกไฟล์'); await yieldUI();
    const out = await saveDoc(doc);
    busy.off();
    await commit(out, isWM ? 'ลายน้ำ' : 'เลขหน้า');
    S.tab = 'stamp'; renderAll();
    toast(`${isWM ? 'ใส่ลายน้ำ' : 'ใส่เลขหน้า'} ${plan.items.length} หน้าแล้ว กด “ย้อนกลับ” เพื่อเอาออกได้${plan.missing ? ' · บางตัวอักษรไม่มีในฟอนต์ Sarabun' : ''}`, 5000);
  } catch (e) { busy.off(); console.error(e); toast('ทำไม่สำเร็จ: ' + (e.message || e)); }
  finally { CUR = null; }
}

/* ---------- ภาพตัวอย่าง (วาด glyph ชุดเดียวกับที่จะใส่ไฟล์ทับภาพหน้าที่ pdf.js แสดง) ---------- */
let stampBase = null;   // { key, cv, k } ภาพหน้าที่ render แล้ว
let stampTimer = 0;
async function stampBaseFor(n, maxW) {
  const key = `${S.version}:${n}:${maxW}`;
  if (stampBase && stampBase.key === key) return stampBase;
  const pg = await S.pj.getPage(n); const vp0 = pg.getViewport({ scale: 1 });
  const scale = Math.min(2.5, maxW / vp0.width) * Math.min(2, window.devicePixelRatio || 1);
  const vp = pg.getViewport({ scale });
  const cv = document.createElement('canvas'); cv.width = Math.ceil(vp.width); cv.height = Math.ceil(vp.height);
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  await pg.render({ canvasContext: g, viewport: vp }).promise;
  stampBase = { key, cv, k: scale, cssW: vp.width / Math.min(2, window.devicePixelRatio || 1) };
  return stampBase;
}
function stampPreviewSoon() { clearTimeout(stampTimer); stampTimer = setTimeout(stampPreview, 120); }
async function stampPreview() {
  const box = $('#stPrev'); if (!box || !S.pj) return;
  const kind = ST.mode, n = Math.max(1, Math.min(S.pj.numPages, ST.page | 0)); ST.page = n;
  const info = $('#stInfo'), ver = S.version;
  try {
    if (kind === 'img') return await iwPreview(box, info, n);
    const F = await stampFont(kind === 'wm' ? WM.weight : PN.weight);
    const base = await stampBaseFor(n, Math.min(560, Math.max(260, box.clientWidth || 460)));
    if (ver !== S.version || kind !== ST.mode || !$('#stPrev')) return;
    const pages = S.doc.getPages(), geoms = pages.map(stampGeom), plan = stampPlan(kind, F, geoms);
    const cv = h('canvas', { width: base.cv.width, height: base.cv.height, style: `width:${Math.round(base.cssW)}px;max-width:100%` });
    const g = cv.getContext('2d'); g.drawImage(base.cv, 0, 0);
    const it = plan.items.find(x => x.i === n - 1), G = geoms[n - 1];
    if (it) {
      g.save();
      g.setTransform(base.k, 0, 0, -base.k, 0, G.H * base.k);   // visible (pt, y ขึ้น) → พิกเซล
      g.transform(...it.M);
      g.fillStyle = isWMColor(kind);
      for (const gl of it.L.glyphs) { const sh = glyphShape(F, gl.gid); if (!sh.cmds.length) continue; g.save(); g.translate(gl.x, gl.y); g.fill(new Path2D(sh.svg)); g.restore(); }
      g.restore();
    }
    box.textContent = ''; box.append(cv);
    if (info) info.textContent = !plan.idx.length ? 'ช่วงหน้าไม่ถูกต้อง'
      : !it ? `หน้า ${n} ไม่อยู่ในช่วงที่เลือก (ใส่ ${plan.items.length} หน้า)`
      : `${kind === 'pn' ? `หน้า ${n} จะได้ “${it.text}” · ` : ''}ใส่ทั้งหมด ${plan.items.length} หน้า${plan.missing ? ' · บางตัวอักษรไม่มีในฟอนต์ Sarabun (จะเป็นกล่องสี่เหลี่ยม)' : ''}${kind === 'wm' && WM.layer === 'under' ? ' · ภาพตัวอย่างแสดงทับ ในไฟล์จริงจะอยู่ใต้เนื้อหา (หน้าที่มีพื้นหลังทึบจะบังลายน้ำ)' : ''}`;
  } catch (e) {
    console.error(e);
    box.textContent = ''; box.append(h('div', { class: 'note bad' }, e.message || String(e)));
  }
}
function isWMColor(kind) {
  if (kind !== 'wm') return PN.color;
  const [r, g, b] = hexRGB(WM.color); return `rgba(${r * 255},${g * 255},${b * 255},${WM.opacity / 100})`;
}

/* ---------- ลายน้ำรูปภาพ/โลโก้ ---------- */
// ภาพฝังครั้งเดียว (Image XObject เดียว ใช้ซ้ำทุกหน้า) วางด้วย cm ตรง ๆ ไม่ผ่าน Form จึงเอียงได้โดยไม่โดน BBox ของ pdf.js
const mMul = (a, b) => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
/** ขนาดภาพตามที่ตั้งตรงแล้ว (EXIF orientation 5–8 สลับกว้าง/สูง) */
const iwPx = im => im.orient >= 5 && im.orient <= 8 ? [im.h, im.w] : [im.w, im.h];
/** เมทริกซ์วางภาพ (unit square → visible) และขนาดที่วางจริง; oriented = ใส่การหมุนตาม EXIF (ใช้ตอนเขียนไฟล์) */
function iwMatrix(G, im, oriented) {
  const [pw, ph] = iwPx(im), ar = ph / pw, m = MM(IW.margin);
  const [tx0, ty0, tx1, ty1] = G.trim, bx0 = tx0 + m, by0 = ty0 + m, bx1 = Math.max(bx0 + 1, tx1 - m), by1 = Math.max(by0 + 1, ty1 - m);
  const deg = IW.angle === 'diag' ? Math.atan2(G.H, G.W) * 180 / Math.PI : +IW.angle, t = deg * Math.PI / 180;
  const co = Math.cos(t), si = Math.sin(t), rw = Math.abs(co) + ar * Math.abs(si), rh = Math.abs(si) + ar * Math.abs(co);
  const s = Math.min((bx1 - bx0) / rw, (by1 - by0) / rh) * IW.scale / 100, dw = s, dh = s * ar;
  const v = IW.pos[0], hz = IW.pos[1];
  const cx = hz === 'l' ? bx0 + s * rw / 2 : hz === 'r' ? bx1 - s * rw / 2 : (bx0 + bx1) / 2;
  const cy = v === 't' ? by1 - s * rh / 2 : v === 'b' ? by0 + s * rh / 2 : (by0 + by1) / 2;
  const base = oriented ? orientMatrix(im.orient, dw, dh, -dw / 2, -dh / 2) : [dw, 0, 0, dh, -dw / 2, -dh / 2];
  return { M: mMul(base, [co, si, -si, co, cx, cy]), dw, dpi: pw / (dw / 72) };
}
/** อ่านไฟล์ภาพที่ผู้ใช้เลือก → IW.img + ภาพตัวอย่าง */
async function iwLoad(file) {
  if (!file) return;
  if (!isImageFile(file)) { toast('เลือกไฟล์ภาพ JPG, PNG, TIFF, WebP, GIF หรือ BMP'); return; }
  try {
    const list = await readImageFile(file), im = list[0];
    let bmp;
    if (/^TIFF/.test(im.kind)) {   // เบราว์เซอร์ถอด TIFF ไม่ได้ ใช้ UTIF ทำภาพตัวอย่าง
      const buf = await file.arrayBuffer(), ifds = UTIF.decode(buf).filter(f => f.t256 && f.t257);
      UTIF.decodeImage(buf, ifds[0], ifds);
      bmp = await createImageBitmap(new ImageData(new Uint8ClampedArray(UTIF.toRGBA8(ifds[0])), ifds[0].width, ifds[0].height));
    } else bmp = await createImageBitmap(file);   // เบราว์เซอร์หมุนตาม EXIF ให้แล้ว
    IW.img = im; IW.bmp = bmp;
    renderAll();
  } catch (e) { console.error(e); toast('อ่านภาพไม่ได้: ' + (e.message || e)); }
}
async function applyImageStamp() {
  if (!IW.img) { toast('เลือกรูปภาพก่อน'); return; }
  busy.on('กำลังใส่ลายน้ำรูปภาพ');
  let doc;
  try {
    doc = await PDFDocument.load(S.bytes, LOAD_OPTS); const c = doc.context; CUR = c;
    materializeInherited(doc);
    const pages = doc.getPages(), idx = parseRange(IW.range, pages.length);
    if (!idx.length) { busy.off(); toast('ช่วงหน้าไม่ถูกต้อง'); return; }
    const ref = await IW.img.embed(doc);
    const op = Math.max(0.05, Math.min(1, IW.opacity / 100));
    const gsRef = op < 1 ? c.register(c.obj({ Type: 'ExtGState', ca: op, CA: op })) : null;
    for (let n = 0; n < idx.length; n++) {
      const i = idx[n], leaf = pages[i].node, G = stampGeom(pages[i]);
      const res = resDict(c, leaf, 'Resources'), name = putRes(resDict(c, res, 'XObject'), 'TTim', ref);
      const gsOp = gsRef ? `/${putRes(resDict(c, res, 'ExtGState'), 'TTgs', gsRef)} gs\n` : '';
      const ours = `/Artifact <</Type /Pagination /Subtype /Watermark>> BDC\nq\n${gsOp}${G.V.map(fx).join(' ')} cm\n${iwMatrix(G, IW.img, true).M.map(fx).join(' ')} cm\n/${name} Do\nQ\nEMC\n`;
      if (IW.layer === 'under') wrapContents(c, leaf, ours + 'q\n', '\nQ\n');
      else wrapContents(c, leaf, 'q\n', '\nQ\n' + ours);
      if (n % 20 === 0) { busy.set(n / idx.length * 0.9, `หน้า ${i + 1}`); await yieldUI(); }
    }
    busy.set(0.95, 'บันทึกไฟล์'); await yieldUI();
    const out = await saveDoc(doc);
    busy.off();
    await commit(out, 'ลายน้ำรูปภาพ');
    S.tab = 'stamp'; renderAll();
    toast(`ใส่รูปภาพ ${idx.length} หน้าแล้ว กด “ย้อนกลับ” เพื่อเอาออกได้`, 5000);
  } catch (e) { busy.off(); console.error(e); toast('ทำไม่สำเร็จ: ' + (e.message || e)); }
  finally { CUR = null; }
}
/** ภาพตัวอย่างโหมดรูปภาพ */
async function iwPreview(box, info, n) {
  const ver = S.version;
  const base = await stampBaseFor(n, Math.min(560, Math.max(260, box.clientWidth || 460)));
  if (ver !== S.version || ST.mode !== 'img' || !$('#stPrev')) return;
  const cv = h('canvas', { width: base.cv.width, height: base.cv.height, style: `width:${Math.round(base.cssW)}px;max-width:100%` });
  const g = cv.getContext('2d'); g.drawImage(base.cv, 0, 0);
  const np = S.doc.getPageCount(), idx = parseRange(IW.range, np), on = idx.includes(n - 1);
  let msg;
  if (!IW.img) msg = 'เลือกรูปภาพหรือโลโก้ก่อน (PNG พื้นใสเหมาะกับโลโก้)';
  else if (!idx.length) msg = 'ช่วงหน้าไม่ถูกต้อง';
  else {
    const G = stampGeom(S.doc.getPage(n - 1)), P = iwMatrix(G, IW.img, false);
    if (on) {
      g.save();
      g.setTransform(base.k, 0, 0, -base.k, 0, G.H * base.k);
      g.transform(...P.M); g.transform(1, 0, 0, -1, 0, 1);   // unit square ของ PDF (y ขึ้น) → ภาพ (y ลง)
      g.globalAlpha = IW.opacity / 100; g.imageSmoothingQuality = 'high';
      g.drawImage(IW.bmp, 0, 0, 1, 1);
      g.restore();
    }
    const dpi = Math.round(P.dpi), low = dpi < 150;
    msg = `${on ? '' : `หน้า ${n} ไม่อยู่ในช่วงที่เลือก · `}ใส่ทั้งหมด ${idx.length} หน้า · กว้าง ${(P.dw / 72 * 25.4).toFixed(1)} มม. ความละเอียดบนหน้า ≈ ${dpi} dpi${low ? ' (ต่ำ พิมพ์อาจไม่คม ใช้ภาพใหญ่ขึ้นหรือลดขนาด)' : ''}${IW.layer === 'under' ? ' · ภาพตัวอย่างแสดงทับ ในไฟล์จริงจะอยู่ใต้เนื้อหา' : ''}`;
  }
  box.textContent = ''; box.append(cv);
  if (info) info.textContent = msg;
}

/* ---------- หน้าจอแท็บ ---------- */
async function viewStamp() {
  const isWM = ST.mode === 'wm', isImg = ST.mode === 'img', O = isWM ? WM : isImg ? IW : PN;
  const set = (key, v, redraw) => { O[key] = v; if (redraw) renderAll(); else stampPreviewSoon(); };
  const field = (label, el) => h('label', { class: 'field' }, h('span', null, label), el);
  const select = (key, opts, redraw) => h('select', { onchange: e => set(key, e.target.value, redraw) }, opts.map(([v, t]) => h('option', { value: v, selected: String(O[key]) === String(v) }, t)));
  const number = (key, min, max, step, w = 80) => h('input', { type: 'number', min, max, step, value: O[key], style: `width:${w}px`, oninput: e => { const v = parseFloat(e.target.value); if (v >= min && v <= max) set(key, v); } });
  const color = key => h('input', { type: 'color', value: O[key], oninput: e => set(key, e.target.value), style: 'width:56px;height:34px;padding:2px' });
  const range = key => h('input', { type: 'text', value: O[key], placeholder: 'ทุกหน้า', style: 'width:130px', oninput: e => set(key, e.target.value) });
  const weight = select('weight', [['regular', 'ปกติ'], ['bold', 'ตัวหนา']]);

  const modeBtn = (id, icon, title, sub) => h('button', { class: 'choice', type: 'button', 'aria-pressed': String(ST.mode === id), onclick: () => { ST.mode = id; renderAll(); } }, h('b', null, ic(icon), ' ', title), h('small', null, sub));

  let form;
  if (isImg) {
    const pct = h('span', { class: 'muted num' }, IW.opacity + '%'), sc = h('span', { class: 'muted num' }, IW.scale + '%');
    const fileIn = h('input', { type: 'file', accept: 'image/*,.tif,.tiff', hidden: true, onchange: e => iwLoad(e.target.files[0]) });
    const im = IW.img;
    form = [
      h('div', { class: 'row', style: 'gap:10px;align-items:center' },
        h('button', { class: 'btn', type: 'button', onclick: () => fileIn.click() }, ic('image'), im ? 'เปลี่ยนรูป…' : 'เลือกรูปภาพ…'), fileIn,
        im ? h('small', { class: 'muted' }, `${im.name} · ${im.kind} · ${iwPx(im).join('×')} px`) : h('small', { class: 'muted' }, 'JPG, PNG (พื้นใส), TIFF, WebP, GIF, BMP')),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('ตำแหน่ง', select('pos', IW_POS)), field('ห่างขอบ (มม.)', number('margin', 0, 100, 1))),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('ขนาด', h('span', { class: 'row', style: 'gap:6px' }, h('input', { type: 'range', min: 5, max: 100, step: 1, value: IW.scale, oninput: e => { sc.textContent = e.target.value + '%'; set('scale', +e.target.value); } }), sc)),
        field('มุม', select('angle', [['0', 'ตรง'], ['diag', 'ทแยงตามหน้า'], ['45', '45°'], ['90', '90°'], ['-45', '-45°']]))),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('ความทึบ', h('span', { class: 'row', style: 'gap:6px' }, h('input', { type: 'range', min: 5, max: 100, step: 5, value: IW.opacity, oninput: e => { pct.textContent = e.target.value + '%'; set('opacity', +e.target.value); } }), pct)),
        field('วาง', select('layer', [['over', 'ทับเนื้อหา'], ['under', 'ใต้เนื้อหา']])),
        field('หน้า (เว้นว่าง = ทุกหน้า)', range('range'))),
      h('small', { class: 'muted' }, 'ขนาด 100% = ใหญ่สุดที่พอดีกับหน้า (หักระยะห่างขอบ) · ภาพฝังครั้งเดียวใช้ซ้ำทุกหน้า ไฟล์จึงโตขึ้นเท่าขนาดภาพครั้งเดียว · JPEG ฝังไฟล์เดิมไม่บีบอัดซ้ำ')
    ];
  } else if (isWM) {
    const pct = h('span', { class: 'muted num' }, WM.opacity + '%'), sc = h('span', { class: 'muted num' }, WM.scale + '%');
    form = [
      field('ข้อความลายน้ำ (ขึ้นบรรทัดใหม่ได้)', h('textarea', { rows: 2, style: 'width:100%;font:inherit;padding:6px 8px;border:1px solid var(--line);border-radius:7px;background:var(--sheet);color:inherit', oninput: e => set('text', e.target.value) }, WM.text)),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('น้ำหนักตัวอักษร', weight), field('สี', color('color')),
        field('ความทึบ', h('span', { class: 'row', style: 'gap:6px' }, h('input', { type: 'range', min: 5, max: 100, step: 5, value: WM.opacity, oninput: e => { pct.textContent = e.target.value + '%'; set('opacity', +e.target.value); } }), pct))),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('มุม', select('angle', [['diag', 'ทแยงตามหน้า'], ['45', '45°'], ['0', 'แนวนอน'], ['90', 'แนวตั้ง'], ['-45', '-45°']])),
        field('ตำแหน่ง', select('pos', [['center', 'กลางหน้า'], ['top', 'บน'], ['bottom', 'ล่าง']])),
        field('ขนาด', h('span', { class: 'row', style: 'gap:6px' }, h('input', { type: 'range', min: 10, max: 100, step: 5, value: WM.scale, oninput: e => { sc.textContent = e.target.value + '%'; set('scale', +e.target.value); } }), sc))),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('วาง', select('layer', [['over', 'ทับเนื้อหา'], ['under', 'ใต้เนื้อหา']])),
        field('หน้า (เว้นว่าง = ทุกหน้า)', range('range'))),
      h('small', { class: 'muted' }, 'ถ้าจะส่งโรงพิมพ์ ใช้ความทึบ 100% กับสีอ่อนแทน จะไม่มีความโปร่งใส (transparency) ในไฟล์')
    ];
  } else {
    const custom = h('input', { type: 'text', value: PN.custom, style: 'width:200px', hidden: PN.fmt !== 'custom', oninput: e => set('custom', e.target.value) });
    form = [
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('รูปแบบ', h('select', { onchange: e => { PN.fmt = e.target.value; custom.hidden = PN.fmt !== 'custom'; stampPreviewSoon(); } }, PN_FORMATS.map(([v, t]) => h('option', { value: v, selected: PN.fmt === v }, t)))),
        custom,
        field('ตัวเลข', select('digits', [['arabic', '1 2 3'], ['thai', '๑ ๒ ๓']]))),
      h('small', { class: 'muted' }, 'กำหนดเองใช้ {n} = เลขหน้า, {total} = เลขหน้าสุดท้าย'),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('ตำแหน่ง', select('pos', PN_POS)), field('ห่างขอบ (มม.)', number('margin', 0, 100, 1))),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('ขนาด (pt)', number('size', 4, 72, 0.5)), field('น้ำหนักตัวอักษร', weight), field('สี', color('color'))),
      h('div', { class: 'row', style: 'gap:14px;align-items:flex-end' },
        field('หน้า (เว้นว่าง = ทุกหน้า)', range('range')), field('เริ่มนับที่เลข', number('start', 0, 99999, 1))),
      h('small', { class: 'muted' }, 'เช่น ไม่ใส่เลขที่ปก: หน้า “2-” และเริ่มนับที่ 2 · หน้าที่มีเส้นตัด (TrimBox) จะวัดระยะห่างขอบจากเส้นตัด')
    ];
  }

  const np = S.pj ? S.pj.numPages : S.doc.getPageCount();
  const pageIn = h('input', { type: 'number', min: 1, max: np, value: ST.page, style: 'width:70px', 'aria-label': 'หน้าที่ดูตัวอย่าง', oninput: e => { ST.page = parseInt(e.target.value) || 1; stampPreviewSoon(); } });
  const step = d => { ST.page = Math.max(1, Math.min(np, ST.page + d)); pageIn.value = ST.page; stampPreview(); };
  const panel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, ic('stamp'), 'ลายน้ำ / เลขหน้า'),
      h('small', { class: 'muted' }, isImg ? 'เนื้อหาเดิมไม่ถูกแก้ วางภาพเพิ่มเป็นชั้นใหม่ ภาพฝังตามต้นฉบับ (ไม่แปลง/ไม่ลดความละเอียด)' : 'เนื้อหาเดิมไม่ถูกแก้ ข้อความวาดเพิ่มเป็นเวกเตอร์ด้วยฟอนต์ Sarabun (ไม่ต้องฝังฟอนต์ คัดลอกเป็นข้อความไม่ได้)')),
    h('div', { class: 'choices', style: 'margin:10px 0 14px' },
      modeBtn('wm', 'droplet', 'ลายน้ำข้อความ', 'ข้อความจาง ๆ กลางหน้า เช่น สำเนา, ลับ, ห้ามเผยแพร่'),
      modeBtn('img', 'image', 'รูปภาพ/โลโก้', 'วางโลโก้ ตราประทับ หรือภาพจาง ๆ ลงทุกหน้า'),
      modeBtn('pn', 'list-ol', 'เลขหน้า', 'ใส่เลขหน้าทุกหน้า หรือเฉพาะช่วง รองรับเลขไทย')),
    h('div', { class: 'st-grid' },
      h('div', { class: 'st-form' }, ...form,
        h('div', { class: 'row', style: 'margin-top:6px' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => isImg ? applyImageStamp() : applyStamp(ST.mode) }, ic(isImg ? 'image' : isWM ? 'droplet' : 'list-ol'), isImg ? 'ใส่รูปภาพ' : isWM ? 'ใส่ลายน้ำ' : 'ใส่เลขหน้า'),
          h('small', { class: 'muted' }, 'กด “ย้อนกลับ” เพื่อเอาออกได้'))),
      h('div', { class: 'st-side' },
        h('div', { class: 'row', style: 'gap:6px' }, h('small', { class: 'muted' }, 'ตัวอย่างหน้า'),
          h('button', { class: 'ib', type: 'button', title: 'หน้าก่อน', 'aria-label': 'หน้าก่อน', onclick: () => step(-1) }, ic('chevron-left')), pageIn,
          h('button', { class: 'ib', type: 'button', title: 'หน้าถัดไป', 'aria-label': 'หน้าถัดไป', onclick: () => step(1) }, ic('chevron-right')),
          h('small', { class: 'muted' }, '/ ' + np)),
        h('div', { class: 'st-prev', id: 'stPrev' }, h('div', { class: 'muted' }, isImg ? 'กำลังแสดงตัวอย่าง…' : 'กำลังโหลดฟอนต์และตัวจัดวางอักษรไทย…')),
        h('small', { class: 'muted', id: 'stInfo' }))));
  setTimeout(stampPreview);
  return panel;
}
