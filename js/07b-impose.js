/* ================= จัดหน้าพิมพ์ (Imposition): วางหลายหน้าลงแผ่นพิมพ์ใหญ่ + เส้นตัด + ระยะตัดตก ================= */
// หลักการ: ฝังหน้าเดิมเป็น Form XObject (เวกเตอร์/ข้อความ/ภาพคงเดิม ไม่แปลงเป็นภาพ) ขนาดจริง 100%
// หน่วยภายในเป็น pt (1/72 นิ้ว) แปลงจาก มม. ด้วย MM()
const MM = v => v * 72 / 25.4;
const IM = {
  sheet: 'A3+ / 13×19"', cw: 330, ch: 483,   // ขนาดแผ่นพิมพ์ (cw/ch ใช้เมื่อเลือกกำหนดเอง, มม.)
  orient: 'auto',                            // auto | portrait | landscape
  mode: 'seq',                               // seq = เรียงหน้า, repeat = ทำซ้ำหน้าเดียวเต็มแผ่น
  duplex: false, flip: 'lr',                 // พิมพ์หน้า-หลัง: lr = พลิกซ้าย-ขวา (แบบหนังสือ), tb = พลิกบน-ล่าง
  gap: 3, margin: 5,                         // ระยะห่างระหว่างหน้า / ขอบที่เครื่องพิมพ์พิมพ์ไม่ถึง (มม.)
  marks: true, rotate: true, range: '',
  // เพิ่มระยะตัดตกให้หน้าที่ไม่ได้เผื่อมา (เปลี่ยนเนื้อหาที่ขอบ จึงปิดไว้เป็นค่าเริ่มต้น ผู้ใช้ต้องเลือกเอง)
  addBleed: false, bleed: 2, bleedMode: 'mirror'   // mirror = สะท้อนขอบ (ขนาดงานเท่าเดิม), scale = ขยายงาน
};
const MARK_OFF = 3, MARK_LEN = 5, MARK_MIN = 3;   // เส้นตัด: ห่างจากขอบงาน / ความยาว / ความยาวขั้นต่ำ (มม.)

/** ขนาดหน้างานจริงของแต่ละหน้า (ตามที่มองเห็น หลังหมุน /Rotate) และส่วนตัดตกที่มี */
function imposePages(doc) {
  return doc.getPages().map(pg => {
    const leaf = pg.node, mb = pg.getMediaBox();
    const hasTrim = leaf.has(N('TrimBox'));
    const clip = b => {   // ตัดกรอบให้อยู่ใน MediaBox
      const x0 = Math.max(b.x, mb.x), y0 = Math.max(b.y, mb.y), x1 = Math.min(b.x + b.width, mb.x + mb.width), y1 = Math.min(b.y + b.height, mb.y + mb.height);
      return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
    };
    const trim = clip(hasTrim ? pg.getTrimBox() : pg.getCropBox());
    // ส่วนตัดตก: มีเฉพาะไฟล์ที่กำหนด TrimBox (เนื้อหาเลยขอบตัดอยู่ใน BleedBox หรือ MediaBox)
    let bleed = 0;
    if (hasTrim) {
      const bb = clip(leaf.has(N('BleedBox')) ? pg.getBleedBox() : mb);
      bleed = Math.max(0, Math.min(trim.x - bb.x, trim.y - bb.y, bb.x + bb.w - trim.x - trim.w, bb.y + bb.h - trim.y - trim.h));
    }
    const rot = ((pg.getRotation().angle % 360) + 360) % 360;
    const an = dget(leaf, 'Annots');
    return { trim, bleed, rot, vw: rot % 180 ? trim.h : trim.w, vh: rot % 180 ? trim.w : trim.h, annots: an instanceof PDFArray ? an.size() : 0 };
  });
}
function imposeSheetSize() {
  if (IM.sheet === 'custom') return IM.cw > 0 && IM.ch > 0 ? { w: MM(Math.min(IM.cw, IM.ch)), h: MM(Math.max(IM.cw, IM.ch)) } : null;
  const p = PAPERS.find(x => x[0] === IM.sheet); return p ? { w: MM(p[1]), h: MM(p[2]) } : null;
}
/** ระยะที่ใช้จริง (มม.): เมื่อเพิ่มระยะตัดตก ระยะห่างต้อง ≥ 2 เท่า และเส้นตัดต้องพ้นแถบตัดตก */
function imposeGeom() {
  const b = IM.addBleed ? IM.bleed : 0, gap = Math.max(IM.gap, 2 * b);
  // ติ๊กเพิ่มระยะตัดตก: แถบตัดตกถูกเติมจนถึงกลางช่องว่าง เส้นตัดจึงต้องถอยออกไปพ้นอย่างน้อย 0.5 มม.
  return { gap, off: Math.max(MARK_OFF, b + 1, IM.addBleed ? gap / 2 + 0.5 : 0), want: b, gapRaised: IM.gap < 2 * b };
}
/** ระยะตัดตกของหน้า (pt): ไฟล์มีของจริงพอ → ใช้ของจริง, ไม่พอและขอให้เพิ่ม → สร้าง (synth), ไม่ขอ → ของจริงเท่าที่มี */
function bleedFor(I, want, cap) {
  // มีของจริงพอ: ใช้ของจริงให้มากที่สุดเท่าที่ช่องว่างยอม (เนื้อหาจริงดีกว่าสะท้อนเสมอ)
  if (want > 0) return I.bleed >= want - 0.01 ? { e: Math.max(want, Math.min(I.bleed, cap)), synth: null } : { e: want, synth: IM.bleedMode };
  return { e: Math.min(I.bleed, cap), synth: null };
}
/** หาการวางที่ได้จำนวนหน้าต่อแผ่นมากที่สุด: ลองแผ่นแนวตั้ง/นอน × หมุนหน้างาน 0/90°
    o.gap/o.off/o.margin เป็น มม. */
function imposeFit(sheet, cell, o) {
  const gap = MM(o.gap), edge = MM(o.margin) + (o.marks ? MM(o.off + MARK_MIN) : 0);
  const sheets = o.orient === 'portrait' ? [[sheet.w, sheet.h]] : o.orient === 'landscape' ? [[sheet.h, sheet.w]] : [[sheet.w, sheet.h], [sheet.h, sheet.w]];
  let best = null;
  for (const [W, H] of sheets) for (const r of (o.rotate ? [0, 90] : [0])) {
    const cw = r ? cell.h : cell.w, ch = r ? cell.w : cell.h;
    const aw = W - 2 * edge, ah = H - 2 * edge;
    const cols = Math.max(0, Math.floor((aw + gap + 1e-6) / (cw + gap))), rows = Math.max(0, Math.floor((ah + gap + 1e-6) / (ch + gap)));
    const n = cols * rows; if (!n) continue;
    const gw = cols * cw + (cols - 1) * gap, gh = rows * ch + (rows - 1) * gap;
    const cand = { W, H, cols, rows, n, rot: r, cw, ch, gw, gh, x0: (W - gw) / 2, y0: (H - gh) / 2, waste: W * H - n * cw * ch, gap, off: MM(o.off) };
    // เลือก: จำนวนมากสุด → ไม่หมุนหน้างาน → แผ่นตามแนวที่ผู้ใช้คุ้นเคย (แนวตั้ง)
    if (!best || n > best.n || (n === best.n && r < best.rot) || (n === best.n && r === best.rot && W < best.W && best.W > best.H && cand.waste <= best.waste)) best = cand;
  }
  if (best) {
    // ความยาวเส้นตัดจริง: ยาวได้ถึง 5 มม. ถ้าขอบเหลือพอ
    const room = Math.min(best.x0, best.y0) - MM(o.margin) - best.off;
    best.markLen = o.marks ? Math.max(MM(MARK_MIN), Math.min(MM(MARK_LEN), room)) : 0;
  }
  return best;
}
/** ลำดับการวาง: คืน [{face:'front'|'back', cells:[{page, r, c}]}] ต่อด้าน */
function imposeOrder(pages, L) {
  const N_ = L.n, out = [];
  const mirror = (r, c) => IM.flip === 'tb' ? [L.rows - 1 - r, c] : [r, L.cols - 1 - c];
  const cellsOf = fill => { const cells = []; for (let k = 0; k < N_; k++) { const p = fill(k); if (p != null) cells.push({ page: p, r: Math.floor(k / L.cols), c: k % L.cols }); } return cells; };
  if (IM.mode === 'repeat') {
    const step = IM.duplex ? 2 : 1;
    for (let i = 0; i < pages.length; i += step) {
      out.push({ face: 'front', cells: cellsOf(() => pages[i]) });
      if (IM.duplex) out.push({ face: 'back', cells: pages[i + 1] != null ? cellsOf(() => pages[i + 1]).map(x => { const [r, c] = mirror(x.r, x.c); return { ...x, r, c }; }) : [] });
    }
  } else if (!IM.duplex) {
    for (let s = 0; s * N_ < pages.length; s++) out.push({ face: 'front', cells: cellsOf(k => pages[s * N_ + k]) });
  } else {
    // หน้า-หลัง: ชิ้นงานที่ k มีหน้าคี่อยู่ด้านหน้า หน้าคู่ถัดไปอยู่ด้านหลังตรงตำแหน่งกลับด้าน
    for (let s = 0; s * N_ * 2 < pages.length; s++) {
      out.push({ face: 'front', cells: cellsOf(k => pages[(s * N_ + k) * 2]) });
      out.push({ face: 'back', cells: cellsOf(k => pages[(s * N_ + k) * 2 + 1]).map(x => { const [r, c] = mirror(x.r, x.c); return { ...x, r, c }; }) });
    }
  }
  return out;
}
/** มุมหมุนของหน้างานด้านหลัง: แกนพลิกแผ่นขนานกับแกนตั้งของหน้างาน → มุมเดิม, ตั้งฉาก → +180° (หัวงานจะได้ตรงกับด้านหน้า) */
const backRot = (rot) => IM.flip === 'tb' ? (rot % 180 ? rot : rot + 180) % 360 : (rot % 180 ? rot + 180 : rot) % 360;
/** ทิศหัวงานบนแผ่น (ทวนเข็ม): ด้านหน้าตามการวาง ด้านหลังปรับตามวิธีพลิก */
const visRot = (L, side) => side.face === 'back' ? backRot(L.rot) : L.rot;

/** คำนวณแผนทั้งหมด (ใช้ทั้งพรีวิวและสร้างไฟล์) */
function imposePlan() {
  if (!S.doc) return { err: 'ไฟล์นี้แก้ไขไม่ได้' };
  const sheet = imposeSheetSize(); if (!sheet) return { err: 'ขนาดแผ่นพิมพ์ไม่ถูกต้อง' };
  const info = imposePages(S.doc);
  const pages = parseRange(IM.range, info.length).filter(i => i >= 0 && i < info.length);
  if (!pages.length) return { err: 'ไม่มีหน้าในช่วงที่เลือก' };
  const G = imposeGeom();
  const cell = { w: Math.max(...pages.map(i => info[i].vw)), h: Math.max(...pages.map(i => info[i].vh)) };
  const L = imposeFit(sheet, cell, { ...IM, gap: G.gap, off: G.off });
  if (!L) return { err: `หน้างาน (${fmtMM(mm(cell.w))}×${fmtMM(mm(cell.h))} มม.) ใหญ่กว่าพื้นที่พิมพ์ของแผ่นนี้`, cell, info, pages };
  const mixed = pages.some(i => Math.abs(info[i].vw - cell.w) > 1 || Math.abs(info[i].vh - cell.h) > 1);
  const alt = IM.marks || IM.margin > 0 || G.gap > 0 ? imposeFit(sheet, cell, { ...IM, marks: false, margin: 0, gap: 0, off: G.off }) : null;
  const want = MM(G.want), cap = Math.min(L.gap / 2, L.off - MM(0.5));
  const bl = new Map(pages.map(i => [i, bleedFor(info[i], want, cap)]));
  return { sheet, info, pages, cell, L, G, bl, cap, sides: imposeOrder(pages, L), mixed, alt: alt && alt.n > L.n ? alt : null,
    annots: pages.filter(i => info[i].annots).length, synth: pages.filter(i => bl.get(i).synth).length };
}
/** ตำแหน่งช่องบนแผ่น (มุมล่างซ้าย, pt) แถว 0 อยู่บนสุด */
const cellXY = (L, r, c) => ({ x: L.x0 + c * (L.cw + L.gap), y: L.y0 + (L.rows - 1 - r) * (L.ch + L.gap) });
/** เมทริกซ์วางกล่อง w×h (หมุนทวนเข็ม θ) ให้มุมล่างซ้ายของผลลัพธ์อยู่ที่ x,y */
function rotM(theta, w, hh, x, y) {
  switch (theta) {
    case 90: return [0, 1, -1, 0, x + hh, y];
    case 180: return [-1, 0, 0, -1, x + w, y + hh];
    case 270: return [0, -1, 1, 0, x, y + w];
    default: return [1, 0, 0, 1, x, y];
  }
}
/** คำสั่งวาดหน้า 1 ชิ้นในกรอบเฉพาะที่ (w+2e)×(h+2e) โดยเส้นตัดอยู่ที่ [e, e+w]×[e, e+h]
    synth = null: XObject ฝังมาพร้อมส่วนตัดตกจริงแล้ว (จุดเริ่มอยู่ที่มุมกรอบรวม)
    synth = 'mirror' | 'scale': XObject มีแค่ขนาดตัด (จุดเริ่มที่มุมเส้นตัด) แล้วสร้างแถบตัดตกเอง */
// u = ยื่นแถบตัดตกเลยกรอบออกไปอีกเล็กน้อย ให้แถบของชิ้นข้างกันซ้อนกันกลางช่องว่าง
// (ถ้าชนกันพอดี ตัวแสดงผลอย่าง pdf.js จะเห็นเส้นขาวบาง ๆ กลางช่อง ส่วนนี้ถูกตัดทิ้ง และยังห่างเส้นตัด ≥ 1 มม.)
const BLEED_EXT = 0.75;
/** สะท้อนเนื้อหารอบกรอบ ox,oy,bw×bh (XObject วางให้จุดเริ่มอยู่ที่ ox,oy) ออกไปด้านละ ext
    วาดหน้าจริงก่อน แล้ววาดแถบสะท้อน “ทับ” ขอบหน้าจริงเข้าไป h2 = 0.5 pt (≈0.18 มม.) — ตัดสินจากไฟล์จริงแล้ว:
     - งานจาก Canva ฯลฯ มักมีพื้นหลังไม่เต็มขอบหน้า (เหลือแถบขาว ~0.08 มม.) หรือขอบภาพถูกเกลี่ยจาง
       ถ้าหน้าจริงอยู่บน แถบขาวนั้นจะโผล่ตรงเส้นตัดในไฟล์จริง (พิมพ์ออกมาจริง) — แถบสะท้อนที่ทับไว้จะปิดมัน
     - ที่แกนสะท้อน เนื้อหาสองฝั่งเป็นจุดเดียวกัน ไฟล์จริงไม่มีรอยต่อ (Acrobat/ร้านพิมพ์เห็นสะอาด)
     - ข้อจำกัด: pdf.js (ตัวแสดงผลของเรา) อาจเห็นเส้นจางเทียมตรงขอบแถบกับไฟล์ที่มีชั้นโปร่งใสซ้อน
       เป็นเรื่องการแสดงผลบนจอเท่านั้น ไม่มีในไฟล์ ถ้าต้องพิมพ์แบบภาพจากโปรแกรมเราให้ใช้วิธี “ขยายงาน” แทน */
function mirrorOps(name, ox, oy, bw, bh, ext) {
  const f = f4, h2 = 0.5, a = ext + h2, L0 = ox - ext, B0 = oy - ext, R = ox + bw - h2, T = oy + bh - h2;
  // XObject วางที่ ox: จุด ox+u สะท้อนรอบแกน A → 2A − ox − u จึงเลื่อน 2A − ox (A = ขอบ ± h2)
  const mx = [-1, 0, 0, 1, ox + 2 * h2, oy], mxr = [-1, 0, 0, 1, ox + 2 * bw - 2 * h2, oy];
  const my = [1, 0, 0, -1, ox, oy + 2 * h2], myt = [1, 0, 0, -1, ox, oy + 2 * bh - 2 * h2];
  const both = (x, y) => [-1, 0, 0, -1, x, y];
  const tiles = [
    // แถบซ้าย ขวา ล่าง บน
    [L0, oy, a, bh, mx], [R, oy, a, bh, mxr], [ox, B0, bw, a, my], [ox, T, bw, a, myt],
    // มุมทั้งสี่ (วาดหลังแถบ ทับรอยต่อระหว่างแถบ)
    [L0, B0, a, a, both(mx[4], my[5])], [R, B0, a, a, both(mxr[4], my[5])],
    [L0, T, a, a, both(mx[4], myt[5])], [R, T, a, a, both(mxr[4], myt[5])]];
  return `q 1 0 0 1 ${f(ox)} ${f(oy)} cm /${name} Do Q\n`
    + tiles.map(([x, y, tw, th, m]) => `q ${f(x)} ${f(y)} ${f(tw)} ${f(th)} re W n ${m.map(f).join(' ')} cm /${name} Do Q`).join('\n');
}
/** ext = ยื่นต่อเลยระยะตัดตก e ออกไปอีก (เติมช่องว่างระหว่างชิ้น + ซ้อนกัน BLEED_EXT) ส่วนนี้ถูกตัดทิ้งทั้งหมด */
function pieceOps(name, w, hh, e, synth, ext = 0) {
  // ระยะตัดตกจริงจากไฟล์: สะท้อนขอบนอกของส่วนตัดตกต่อออกไปอีก ext
  if (!synth || e <= 0) return ext > 0 && e > 0 ? mirrorOps(name, 0, 0, w + 2 * e, hh + 2 * e, ext) : `/${name} Do`;
  const W = w + 2 * e, H = hh + 2 * e, f = f4, u = ext;
  if (synth === 'scale') {
    // ขยายคงสัดส่วนจากกึ่งกลาง จนล้นเส้นตัดอย่างน้อย e + ext ทุกด้าน แล้วตัดที่ขอบกรอบรวม
    const s = Math.max((W + 2 * u) / w, (H + 2 * u) / hh);
    return `q ${f(-u)} ${f(-u)} ${f(W + 2 * u)} ${f(H + 2 * u)} re W n ${f(s)} 0 0 ${f(s)} ${f((W - s * w) / 2)} ${f((H - s * hh) / 2)} cm /${name} Do Q`;
  }
  // สะท้อนขอบ: เส้นตัดอยู่ที่ (e,e) สะท้อนออกไปด้านละ e + u
  return mirrorOps(name, e, e, w, hh, e + u);
}
/** เส้นตัดรอบกลุ่มงาน ตรงทุกแนวตัด (คำสั่ง content stream)
    cmyk = งานมีสี CMYK/สีพิเศษ → สี Registration (ทุกหมึก) ตามมาตรฐานโรงพิมพ์
    งาน RGB ล้วน → ดำเทา (DeviceGray) เพื่อไม่ให้มีสี CMYK บนแผ่น ซึ่งทำให้ Acrobat/RIP เปลี่ยนไปผสมความโปร่งใสแบบ CMYK */
function cropMarks(L, cmyk = true) {
  const off = L.off, len = L.markLen, gap = L.gap, ops = [];
  const xs = new Set(), ys = new Set();
  for (let c = 0; c < L.cols; c++) { const x = L.x0 + c * (L.cw + gap); xs.add(+x.toFixed(3)); xs.add(+(x + L.cw).toFixed(3)); }
  for (let r = 0; r < L.rows; r++) { const y = L.y0 + r * (L.ch + gap); ys.add(+y.toFixed(3)); ys.add(+(y + L.ch).toFixed(3)); }
  const top = L.y0 + L.gh, right = L.x0 + L.gw;
  for (const x of xs) ops.push(`${f4(x)} ${f4(top + off)} m ${f4(x)} ${f4(top + off + len)} l`, `${f4(x)} ${f4(L.y0 - off)} m ${f4(x)} ${f4(L.y0 - off - len)} l`);
  for (const y of ys) ops.push(`${f4(L.x0 - off)} ${f4(y)} m ${f4(L.x0 - off - len)} ${f4(y)} l`, `${f4(right + off)} ${f4(y)} m ${f4(right + off + len)} ${f4(y)} l`);
  // เส้นบาง 0.25 pt ตามมาตรฐานงานพิมพ์
  return `q 0.25 w 0 J ${cmyk ? '1 1 1 1 K' : '0 G'}\n${ops.join(' S\n')} S\nQ\n`;
}
/* ---------- ระบบสีที่ใช้ผสมความโปร่งใส (transparency blending space) ----------
   หน้าที่ไม่มี /Group /CS: โปรแกรมพิมพ์ (Acrobat, RIP) เลือกระบบสีผสมเองจากสีที่อยู่บนหน้า
   หน้าต้นฉบับ RGB ล้วน → ผสมแบบ RGB (เหมือนบนจอ) แต่พอวางบนแผ่นที่มีสี CMYK (เช่นเส้นตัด Registration)
   แผ่นทั้งแผ่นอาจถูกผสมแบบ CMYK ภาพไล่สี/เงาจาง/ภาพขอบใส จึงพิมพ์ออกมาหม่นหรือเพี้ยน
   จึงกำหนด /Group ของแผ่นให้ตรงกับที่ต้นฉบับได้: ต้นฉบับมี group เหมือนกันทุกหน้า → ใช้อันนั้น,
   ไม่มี group + มีความโปร่งใส + สี RGB/เทาล้วน → /CS /DeviceRGB, มี CMYK → ไม่กำหนด (เหมือนต้นฉบับ) */
/** หน้านี้มีความโปร่งใสหรือไม่ (ดูจาก resources: SMask, ca/CA < 1, blend mode, ภาพมี SMask, ฟอร์มที่เป็น group) */
function usesTransparency(ctx, res, depth = 0, seen = new Set()) {
  res = ctx.lookup(res); if (!(res instanceof PDFDict) || depth > 12) return false;
  const get = (d, k) => d instanceof PDFDict ? ctx.lookup(d.get(N(k))) : undefined;
  const eg = get(res, 'ExtGState');
  if (eg instanceof PDFDict) for (const [, v] of eg.entries()) {
    const g = ctx.lookup(v); if (!(g instanceof PDFDict)) continue;
    const sm = get(g, 'SMask'); if (sm && !(sm instanceof PDFName && sm.decodeText() === 'None')) return true;
    for (const k of ['ca', 'CA']) { const a = get(g, k); if (a instanceof PDFNumber && a.asNumber() < 1) return true; }
    const bm = get(g, 'BM'), bms = bm instanceof PDFArray ? bm.asArray().map(x => ctx.lookup(x)) : [bm];
    if (bms.some(b => b instanceof PDFName && !['Normal', 'Compatible'].includes(b.decodeText()))) return true;
  }
  const xo = get(res, 'XObject');
  if (xo instanceof PDFDict) for (const [, v] of xo.entries()) {
    const key = v instanceof PDFRef ? v.tag : null; if (key && seen.has(key)) continue; if (key) seen.add(key);
    const X = ctx.lookup(v); if (!X || !X.dict) continue;
    const st = get(X.dict, 'Subtype'), sub = st instanceof PDFName ? st.decodeText() : '';
    if (sub === 'Image' && (X.dict.has(N('SMask')) || X.dict.has(N('SMaskInData')))) return true;
    if (sub === 'Form' && (X.dict.has(N('Group')) || usesTransparency(ctx, X.dict.get(N('Resources')), depth + 1, seen))) return true;
  }
  return false;
}
/** ตัดสินระบบสีของงานชุดนี้: { group: ref ของ /Group ที่จะใส่ให้หน้าผลลัพธ์ หรือ null, cmyk: มีสี CMYK/สีพิเศษไหม } */
/** งานชุดนี้มีสี CMYK หรือสีพิเศษไหม (จากผลวิเคราะห์ไฟล์) */
function workIsCmyk(idxs, A) {
  const fams = new Set(idxs.flatMap(i => [...((A && A.pages[i] && A.pages[i].fams) || [])]));
  return fams.has('CMYK') || fams.has('Spot') || !!(A && A.spots && A.spots.size);
}
function blendFor(src, doc, idxs, groups, A, rgbGroup) {
  const cmyk = workIsCmyk(idxs, A);
  const gs = idxs.map(i => groups.get(i));
  if (gs.length && gs.every(Boolean)) {
    const k = gs.map(g => doc.context.lookup(g).toString());
    if (k.every(x => x === k[0])) return { group: gs[0], cmyk };
  }
  if (cmyk) return { group: null, cmyk };
  const sp = src.getPages();
  const trans = idxs.some(i => { const leaf = sp[i].node; return leaf.has(N('Group')) || usesTransparency(src.context, leaf.getInheritableAttribute(N('Resources'))); });
  return { group: trans ? rgbGroup() : null, cmyk };
}
/** คัดลอก OutputIntents (โปรไฟล์สีงานพิมพ์ เช่น PDF/X) จากต้นฉบับ */
function copyOutputIntents(src, doc) {
  const oi = src.catalog.get(N('OutputIntents'));
  if (oi) { try { doc.catalog.set(N('OutputIntents'), PDFLib.PDFObjectCopier.for(src.context, doc.context).copy(oi)); } catch (e) { console.warn('OutputIntents', e); } }
}
/** ฝังหน้าที่ต้องใช้เป็น Form XObject: กรอบ = เส้นตัด (+ ส่วนตัดตกจริงถ้าใช้) */
async function embedForPieces(doc, src, info, used, blOf) {
  const srcPages = src.getPages();
  const boxes = used.map(i => { const t = info[i].trim, b = blOf(i), e = b.synth ? 0 : b.e; return { left: t.x - e, bottom: t.y - e, right: t.x + t.w + e, top: t.y + t.h + e }; });
  const emb = await doc.embedPages(used.map(i => srcPages[i]), boxes);
  return new Map(used.map((i, k) => [i, { ref: emb[k].ref, name: 'P' + i, src: srcPages[i] }]));
}
/** pdf-lib ไม่คัดลอก /Group (transparency group) ของหน้าเดิมตอนฝัง ภาพไล่จางใส (soft mask) จึงอาจพิมพ์เพี้ยนบางเครื่อง
    คัดลอกกลับไปใส่ในหน้าที่ฝัง คืน Map หน้า → group (ไว้ใส่ให้หน้าผลลัพธ์) — เรียกหลัง doc.flush() */
function copyGroups(src, doc, xo) {
  const copy = PDFLib.PDFObjectCopier.for(src.context, doc.context).copy, out = new Map();
  for (const [i, X] of xo) {
    const g = src.context.lookup(X.src.node.get(N('Group'))), form = doc.context.lookup(X.ref);
    if (!(g instanceof PDFDict) || !form || !form.dict) continue;
    const cg = copy(g); form.dict.set(N('Group'), cg); out.set(i, cg);
  }
  return out;
}
async function buildImposed(P, A) {
  const src = await PDFDocument.load(S.bytes, LOAD_OPTS);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context, L = P.L;
  const used = [...new Set(P.sides.flatMap(s => s.cells.map(x => x.page)))].sort((a, b) => a - b);
  const xo = await embedForPieces(doc, src, P.info, used, i => P.bl.get(i));
  const cmyk = workIsCmyk(used, A), sheets = [];
  for (const side of P.sides) {
    const page = doc.addPage([L.W, L.H]);
    sheets.push([page, [...new Set(side.cells.map(x => x.page))]]);
    const res = {}, ops = [];
    for (const cl of side.cells) {
      const I = P.info[cl.page], X = xo.get(cl.page), B = P.bl.get(cl.page); res[X.name] = X.ref;
      // มุมหมุนรวม = ยกเลิก /Rotate เดิม (ตามเข็ม) + ทิศหน้างานบนแผ่น
      const theta = ((360 - I.rot) + visRot(L, side)) % 360;
      const { x, y } = cellXY(L, cl.r, cl.c);
      // หน้าขนาดเล็กกว่าช่อง: วางกึ่งกลางช่อง
      const vw = (theta % 180 ? I.trim.h : I.trim.w), vh = (theta % 180 ? I.trim.w : I.trim.h);
      const bx = x + (L.cw - vw) / 2 - B.e, by = y + (L.ch - vh) / 2 - B.e;
      const m = rotM(theta, I.trim.w + 2 * B.e, I.trim.h + 2 * B.e, bx, by);
      // ยื่นต่อจากระยะตัดตก: ติ๊กเพิ่มระยะตัดตก → เติมจนถึงกลางช่องว่าง (ไม่เหลือร่องขาว)
      // ทุกกรณีที่ถึงกลางช่องพอดี → ยื่นซ้อนกับชิ้นข้างกันอีก BLEED_EXT (ไม่งั้น pdf.js เห็นรอยต่อ)
      const fill = IM.addBleed ? Math.max(0, P.cap - B.e) : 0;
      const touch = (B.e > 0 || B.synth) && 2 * (B.e + fill) >= L.gap - 0.01;
      const ext = fill + (touch ? BLEED_EXT : 0);
      ops.push(`q ${m.map(f4).join(' ')} cm\n${pieceOps(X.name, I.trim.w, I.trim.h, B.e, B.synth, ext)}\nQ`);
    }
    if (IM.marks && side.cells.length) ops.push(cropMarks(L, cmyk));
    page.node.set(N('Resources'), c.obj({ XObject: res }));
    page.node.set(N('Contents'), c.register(c.stream(ops.join('\n'))));
  }
  const title = S.doc.getTitle && S.doc.getTitle(); if (title) doc.setTitle(title);
  await doc.flush();
  const groups = copyGroups(src, doc, xo);
  let rgb = null; const rgbGroup = () => rgb || (rgb = c.obj({ Type: 'Group', S: 'Transparency', CS: 'DeviceRGB' }));
  for (const [page, idxs] of sheets) { const B = blendFor(src, doc, idxs.length ? idxs : used, groups, A, rgbGroup); if (B.group) page.node.set(N('Group'), B.group); }
  copyOutputIntents(src, doc);
  return saveDoc(doc);
}
async function applyImpose() {
  const P = imposePlan(); if (P.err) { toast(P.err, 5000); return; }
  let A = null; try { A = await analyze(); } catch { }   // ใช้ดูระบบสีของงาน (ผลถูกแคชไว้)
  busy.on('กำลังจัดหน้าพิมพ์', `${P.sides.length} หน้า (แผ่นพิมพ์)`);
  try {
    const bytes = await buildImposed(P, A);
    busy.off(); S.tab = 'read';
    await commit(bytes, 'จัดหน้าพิมพ์');
    toast(`จัดหน้าพิมพ์แล้ว ${P.sides.length} หน้า${IM.duplex ? ' (หน้า-หลัง)' : ''} · ไม่ถูกใจกด “ย้อนกลับ”`, 5000);
  } catch (e) { busy.off(); console.error(e); toast('จัดหน้าไม่สำเร็จ: ' + (e.message || e), 6000); }
}

/* ---------- เพิ่มระยะตัดตกแล้วบันทึกเป็นไฟล์ (ส่งร้านพิมพ์) ---------- */
/** หน้าละหน้า ขนาด = เส้นตัด + ระยะตัดตกทุกด้าน กำหนด TrimBox/BleedBox ให้ร้านพิมพ์ใช้ได้ทันที */
async function buildBleedFile(pages, A) {
  const src = await PDFDocument.load(S.bytes, LOAD_OPTS);
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context, info = imposePages(S.doc), want = MM(IM.bleed);
  const bl = new Map(pages.map(i => [i, bleedFor(info[i], want, 0)]));
  const used = [...new Set(pages)].sort((a, b) => a - b);
  const xo = await embedForPieces(doc, src, info, used, i => bl.get(i));
  const made = [];
  for (const i of pages) {
    const I = info[i], X = xo.get(i), B = bl.get(i), W = I.trim.w + 2 * B.e, H = I.trim.h + 2 * B.e;
    const page = doc.addPage([W, H]);
    page.node.set(N('Resources'), c.obj({ XObject: { [X.name]: X.ref } }));
    page.node.set(N('Contents'), c.register(c.stream(pieceOps(X.name, I.trim.w, I.trim.h, B.e, B.synth))));
    page.node.set(N('TrimBox'), c.obj([B.e, B.e, B.e + I.trim.w, B.e + I.trim.h]));
    page.node.set(N('BleedBox'), c.obj([0, 0, W, H]));
    if (I.rot) page.setRotation(PDFLib.degrees(I.rot));   // คงทิศหน้าตามต้นฉบับ
    made.push([i, page]);
  }
  const title = S.doc.getTitle && S.doc.getTitle(); if (title) doc.setTitle(title);
  await doc.flush();
  const groups = copyGroups(src, doc, xo);
  let rgb = null; const rgbGroup = () => rgb || (rgb = c.obj({ Type: 'Group', S: 'Transparency', CS: 'DeviceRGB' }));
  for (const [i, page] of made) { const B = blendFor(src, doc, [i], groups, A, rgbGroup); if (B.group) page.node.set(N('Group'), B.group); }
  copyOutputIntents(src, doc);
  return { bytes: await saveDoc(doc), synth: pages.filter(i => bl.get(i).synth).length };
}
async function saveBleedFile() {
  if (!S.doc) { toast('ไฟล์นี้แก้ไขไม่ได้'); return; }
  const pages = parseRange(IM.range, S.doc.getPageCount()).filter(i => i >= 0 && i < S.doc.getPageCount());
  if (!pages.length) { toast('ไม่มีหน้าในช่วงที่เลือก'); return; }
  let A = null; try { A = await analyze(); } catch { }
  busy.on('กำลังเพิ่มระยะตัดตก', `${pages.length} หน้า`);
  try {
    const r = await buildBleedFile(pages, A); busy.off();
    await saveBlob(`${S.base}_ตัดตก${IM.bleed}มม.pdf`, new Blob([r.bytes], { type: 'application/pdf' }));
    toast(`เพิ่มระยะตัดตก ${IM.bleed} มม. แล้ว (${r.synth ? `สร้างเพิ่ม ${r.synth} หน้า แบบ${IM.bleedMode === 'scale' ? 'ขยายงาน' : 'สะท้อนขอบ'}` : 'ทุกหน้ามีระยะตัดตกในไฟล์อยู่แล้ว'}) · ไฟล์ที่เปิดอยู่ไม่เปลี่ยน`, 6000);
  } catch (e) { busy.off(); console.error(e); toast('เพิ่มระยะตัดตกไม่สำเร็จ: ' + (e.message || e), 6000); }
}

/* ---------- หน้าจอ ---------- */
/** คำแนะนำการตั้งเครื่องพิมพ์สำหรับหน้า-หลัง */
function duplexHint(L) {
  const land = L.W > L.H;
  const lr = IM.flip === 'lr';
  // พลิกซ้าย-ขวา = หมุนรอบแกนตั้ง: แผ่นนอนคือขอบสั้น แผ่นตั้งคือขอบยาว (บน-ล่าง กลับกัน)
  const edge = lr === land ? 'พลิกด้านสั้น (Flip on short edge)' : 'พลิกด้านยาว (Flip on long edge)';
  return `ตั้งเครื่องพิมพ์: พิมพ์ 2 หน้า · ${edge} · ควรพิมพ์ทดลอง 1 แผ่นแล้วส่องไฟดูว่าหน้า-หลังตรงกัน`;
}
function sheetSVG(P, side, idx) {
  const L = P.L, gap = L.gap, sc = 150 / Math.max(L.W, L.H);
  const W = L.W * sc, H = L.H * sc;
  const g = [];
  g.push(`<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" class="im-sheet"/>`);
  const mg = MM(IM.margin) * sc; if (mg > 0.5) g.push(`<rect x="${mg}" y="${mg}" width="${W - 2 * mg}" height="${H - 2 * mg}" class="im-margin"/>`);
  for (const cl of side.cells) {
    const { x, y } = cellXY(L, cl.r, cl.c);
    const X = x * sc, Y = H - (y + L.ch) * sc, w = L.cw * sc, hh = L.ch * sc;
    const theta = visRot(L, side), e = P.bl.get(cl.page).e * sc;
    // ลูกศรชี้หัวงาน (ทวนเข็ม θ → บนจอหมุนตามเข็ม -θ)
    const cx = X + w / 2, cy = Y + hh / 2, a = Math.min(w, hh) * 0.28;
    if (e > 0.05) g.push(`<rect x="${X - e}" y="${Y - e}" width="${w + 2 * e}" height="${hh + 2 * e}" class="im-bleed${P.bl.get(cl.page).synth ? ' synth' : ''}"/>`);
    g.push(`<rect x="${X}" y="${Y}" width="${w}" height="${hh}" class="im-cell${side.face === 'back' ? ' back' : ''}"/>`,
      `<g transform="rotate(${-theta} ${cx} ${cy})"><path d="M${cx} ${cy - a} l${a * 0.45} ${a * 0.55} h${-a * 0.9} z" class="im-arrow"/></g>`,
      `<text x="${cx}" y="${cy + a * 0.95}" class="im-num" font-size="${Math.max(7, Math.min(13, Math.min(w, hh) * 0.3))}">${cl.page + 1}</text>`);
  }
  if (IM.marks && side.cells.length) {
    const off = L.off * sc, len = L.markLen * sc, x0 = L.x0 * sc, x1 = (L.x0 + L.gw) * sc, yt = H - (L.y0 + L.gh) * sc, yb = H - L.y0 * sc;
    const lines = [];
    for (let c = 0; c < L.cols; c++) for (const x of [L.x0 + c * (L.cw + gap), L.x0 + c * (L.cw + gap) + L.cw].map(v => v * sc)) lines.push(`M${x} ${yt - off}v${-len}M${x} ${yb + off}v${len}`);
    for (let r = 0; r < L.rows; r++) for (const y of [L.y0 + r * (L.ch + gap), L.y0 + r * (L.ch + gap) + L.ch].map(v => H - v * sc)) lines.push(`M${x0 - off} ${y}h${-len}M${x1 + off} ${y}h${len}`);
    g.push(`<path d="${lines.join('')}" class="im-mark"/>`);
  }
  const label = `แผ่น ${Math.floor(idx / (IM.duplex ? 2 : 1)) + 1}${IM.duplex ? (side.face === 'back' ? ' · หลัง' : ' · หน้า') : ''}`;
  return h('figure', { class: 'im-fig' }, h('div', { html: `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${label}">${g.join('')}</svg>` }), h('figcaption', null, label));
}
/** ข้อความอธิบายวิธีเพิ่มระยะตัดตก (แสดง % ที่ต้องขยายเมื่อเลือกขยายงาน) */
function bleedNote(P) {
  const b = IM.bleed;
  if (IM.bleedMode !== 'scale') return `ขนาดและเนื้อหาในเส้นตัดเท่าต้นฉบับ นำขอบงานด้านละ ${b} มม. มาสะท้อนกลับด้านเป็นแถบตัดตก (ส่วนนี้ถูกตัดทิ้ง) · งานที่มีความโปร่งใสซ้อน หน้าจอโปรแกรมนี้อาจเห็นเส้นจางใกล้เส้นตัด ซึ่งไม่มีในไฟล์จริง (เปิดใน Acrobat ได้ปกติ) ถ้าจะ “พิมพ์แบบภาพ” จากโปรแกรมนี้ให้เลือก “ขยายงาน”`;
  const c = P && P.cell ? P.cell : { w: MM(210), h: MM(297) }, w = mm(c.w), hh = mm(c.h);
  const s = Math.max((w + 2 * b) / w, (hh + 2 * b) / hh), lost = Math.max((w * s - w) / 2, (hh * s - hh) / 2);
  return `ขยายงาน ${fmtMM((s - 1) * 100)}% · ขอบงานจะถูกตัดหายด้านละประมาณ ${fmtMM(lost)} มม. ระวังข้อความหรือโลโก้ที่ชิดขอบ`;
}
function imposePreview(box) {
  box.textContent = '';
  const P = imposePlan();
  const bn = $('#imBleedNote'); if (bn) bn.textContent = bleedNote(P);
  if (P.err) { box.append(h('div', { class: 'note bad' }, P.err)); const b = $('#imApply'); if (b) b.disabled = true; return; }
  const L = P.L, b = $('#imApply'); if (b) b.disabled = false;
  const nSheets = IM.duplex ? Math.ceil(P.sides.length / 2) : P.sides.length;
  box.append(h('div', { class: 'im-sum' },
    h('div', null, h('b', null, `${L.n} ชิ้น/แผ่น`), h('small', { class: 'muted' }, ` (${L.cols}×${L.rows})`)),
    h('div', null, h('b', null, `${nSheets} แผ่น`), h('small', { class: 'muted' }, IM.duplex ? ` (${P.sides.length} หน้าพิมพ์ หน้า-หลัง)` : '')),
    h('div', null, h('small', { class: 'muted' }, `หน้างาน ${fmtMM(mm(P.cell.w))}×${fmtMM(mm(P.cell.h))} มม. · แผ่น ${fmtMM(mm(L.W))}×${fmtMM(mm(L.H))} มม. ${L.W > L.H ? 'แนวนอน' : 'แนวตั้ง'}${L.rot ? ' · หมุนหน้างาน 90°' : ''}`))));
  const notes = [];
  if (P.alt) notes.push(h('div', { class: 'note' }, `ถ้าปิดเส้นตัด ตั้งระยะห่างและขอบเป็น 0 จะวางได้ ${P.alt.n} ชิ้น/แผ่น แต่เครื่องพิมพ์ส่วนใหญ่พิมพ์ไม่ถึงขอบกระดาษ งานจะโดนตัดขอบ แนะนำใช้แผ่นใหญ่ขึ้น เช่น A3+ หรือ SRA3`));
  if (IM.addBleed && P.G.gapRaised) notes.push(h('div', { class: 'note' }, `ระยะห่างระหว่างหน้าถูกปรับเป็น ${fmtMM(P.G.gap)} มม. (2 เท่าของระยะตัดตก) เพื่อไม่ให้แถบตัดตกของชิ้นข้างกันทับกัน`));
  if (IM.addBleed) notes.push(h('div', { class: 'note' }, P.synth ? `เพิ่มระยะตัดตก ${IM.bleed} มม. ให้ ${P.synth} หน้า (${IM.bleedMode === 'scale' ? 'ขยายงาน' : 'สะท้อนขอบ'})${P.synth < P.pages.length ? ` · อีก ${P.pages.length - P.synth} หน้ามีระยะตัดตกในไฟล์อยู่แล้ว ใช้ของเดิม` : ''}` : 'ทุกหน้ามีระยะตัดตกในไฟล์อยู่แล้ว ใช้ของเดิม'));
  if (P.mixed) notes.push(h('div', { class: 'note warn' }, 'หน้ามีหลายขนาด ระบบใช้ขนาดใหญ่สุดเป็นช่อง หน้าที่เล็กกว่าวางกึ่งกลางช่อง เส้นตัดอิงขนาดช่อง'));
  if (P.annots) notes.push(h('div', { class: 'note warn' }, `มี ${P.annots} หน้าที่มีช่องฟอร์ม/ลิงก์/คอมเมนต์ ส่วนเหล่านี้จะไม่ติดไปในไฟล์จัดหน้าพิมพ์ (เนื้อหาที่พิมพ์ปกติยังอยู่ครบ)`));
  if (IM.mode === 'seq' && P.pages.length % (IM.duplex ? 2 * L.n : L.n)) notes.push(h('div', { class: 'note' }, 'แผ่นสุดท้ายวางไม่เต็ม ช่องที่เหลือเว้นว่าง'));
  if (IM.duplex) notes.push(h('div', { class: 'note' }, duplexHint(L)));
  box.append(...notes);
  const figs = h('div', { class: 'im-figs' });
  const show = P.sides.slice(0, IM.duplex ? 8 : 6);
  show.forEach((s, i) => figs.append(sheetSVG(P, s, i)));
  if (P.sides.length > show.length) figs.append(h('p', { class: 'muted' }, `และอีก ${P.sides.length - show.length} หน้าพิมพ์`));
  box.append(figs, h('small', { class: 'muted' }, 'ลูกศรชี้หัวงาน · ตัวเลขคือหน้าในไฟล์เดิม · เส้นประคือขอบที่เครื่องพิมพ์พิมพ์ไม่ถึง · กรอบส้มรอบชิ้นคือระยะตัดตก'));
}
async function viewImpose() {
  const prev = h('div', { class: 'im-prev', id: 'imPrev' });
  const upd = () => imposePreview(prev);
  const num = (key, label, min, max, step = 0.5) => h('label', { class: 'field' }, h('span', null, label),
    h('input', { type: 'number', min, max, step, value: IM[key], style: 'width:90px', oninput: e => { const v = parseFloat(e.target.value); if (v >= min && v <= max) { IM[key] = v; upd(); } } }));
  const chk = (key, label, sub) => h('label', { class: 'opt' }, h('input', { type: 'checkbox', checked: IM[key], onchange: e => { IM[key] = e.target.checked; renderAll(); } }), h('span', null, label, sub ? h('br') : null, sub ? h('small', { class: 'muted' }, sub) : null));
  const modeBtn = (id, title, sub) => h('button', { class: 'choice', type: 'button', 'aria-pressed': String(IM.mode === id), onclick: () => { IM.mode = id; renderAll(); } }, h('b', null, title), h('small', null, sub));
  const custom = h('div', { class: 'row', hidden: IM.sheet !== 'custom' },
    num('cw', 'กว้าง มม.', 50, 2000, 1), num('ch', 'สูง มม.', 50, 2000, 1));
  const sheetSel = h('select', { onchange: e => { IM.sheet = e.target.value; custom.hidden = IM.sheet !== 'custom'; upd(); } },
    PAPERS.map(([n, w, hh]) => h('option', { value: n, selected: IM.sheet === n }, `${n} (${fmtMM(w)}×${fmtMM(hh)} มม.)`)),
    h('option', { value: 'custom', selected: IM.sheet === 'custom' }, 'กำหนดเอง (มม.)'));
  // ส่วนระยะตัดตก: ใช้ทั้งตอนจัดหน้า (ติ๊กเพิ่ม) และปุ่มบันทึกไฟล์แยก
  const bleedBox = h('div', { class: 'im-bleedbox' },
    h('div', { class: 'row', style: 'justify-content:space-between;align-items:baseline' }, h('b', null, 'ระยะตัดตก (bleed)'),
      h('small', { class: 'muted' }, 'สำหรับงานที่ผู้ออกแบบไม่ได้เผื่อตัดตกมา')),
    chk('addBleed', 'เพิ่มระยะตัดตกตอนจัดหน้าพิมพ์', 'เฉพาะหน้าที่ไม่ได้เผื่อมา หน้าที่มีระยะตัดตกในไฟล์อยู่แล้วใช้ของเดิม'),
    h('div', { class: 'row', style: 'gap:16px;align-items:flex-end' },
      num('bleed', 'ระยะตัดตกด้านละ (มม.)', 0.5, 10),
      h('label', { class: 'field' }, h('span', null, 'วิธีเพิ่ม'), h('select', { onchange: e => { IM.bleedMode = e.target.value; upd(); } },
        h('option', { value: 'mirror', selected: IM.bleedMode === 'mirror' }, 'สะท้อนขอบ (ขนาดงานเท่าเดิม) — แนะนำ'),
        h('option', { value: 'scale', selected: IM.bleedMode === 'scale' }, 'ขยายงานเล็กน้อย'))),
      h('button', { class: 'btn', type: 'button', onclick: saveBleedFile, title: 'บันทึกเป็นไฟล์ใหม่ หน้าละหน้า มี TrimBox/BleedBox ไฟล์ที่เปิดอยู่ไม่เปลี่ยน' }, ic('crop-simple'), 'เพิ่มระยะตัดตกแล้วบันทึกเป็นไฟล์')),
    h('small', { class: 'muted', id: 'imBleedNote' }, bleedNote(null)),
    h('small', { class: 'muted' }, 'ปุ่ม “บันทึกเป็นไฟล์” ใช้ส่งร้านพิมพ์: ได้ PDF หน้าละหน้า ขนาด = งาน + ระยะตัดตกทุกด้าน (ไม่จัดหน้า ไม่มีเส้นตัด) ใช้ช่วงหน้าด้านบน'));
  const panel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'จัดหน้าพิมพ์'), h('small', { class: 'muted' }, 'วางหลายหน้าลงแผ่นพิมพ์ใหญ่ ขนาดจริง 100% พร้อมเส้นตัด · เนื้อหาเป็นเวกเตอร์เหมือนเดิม')),
    h('div', { class: 'choices' },
      modeBtn('seq', 'เรียงหน้า', 'หน้า 1, 2, 3… ต่อกันไป เช่น งาน A4 10 หน้า บน A3+ ได้ 5 แผ่น'),
      modeBtn('repeat', 'ทำซ้ำเต็มแผ่น', 'หน้าเดียวซ้ำทุกช่อง เช่น นามบัตร ฉลาก บัตรคำ (หลายหน้า = หน้าละแผ่น)')),
    h('div', { class: 'row', style: 'gap:16px;align-items:flex-end' },
      h('label', { class: 'field' }, h('span', null, 'แผ่นพิมพ์'), sheetSel),
      h('label', { class: 'field' }, h('span', null, 'แนวแผ่น'), h('select', { onchange: e => { IM.orient = e.target.value; upd(); } },
        [['auto', 'อัตโนมัติ (วางได้มากสุด)'], ['portrait', 'แนวตั้ง'], ['landscape', 'แนวนอน']].map(([v, t]) => h('option', { value: v, selected: IM.orient === v }, t)))),
      h('label', { class: 'field' }, h('span', null, 'หน้า (เว้นว่าง = ทุกหน้า)'), h('input', { type: 'text', value: IM.range, placeholder: 'เช่น 1-10', style: 'width:120px', oninput: e => { IM.range = e.target.value; upd(); } }))),
    custom,
    h('div', { class: 'row', style: 'gap:16px' },
      num('gap', 'ระยะห่างระหว่างหน้า (มม.)', 0, 50), num('margin', 'ขอบที่พิมพ์ไม่ถึง (มม.)', 0, 50)),
    h('small', { class: 'muted' }, 'ระยะห่าง 0 = ตัดเส้นเดียว ประหยัดกระดาษ · ถ้างานมีสีพื้นเต็มขอบ ควรเว้น 3 มม. ขึ้นไป (ไฟล์ที่มีระยะตัดตกจะยื่นเข้าไปในช่องนี้ให้เอง)'),
    h('div', { class: 'row', style: 'gap:24px;align-items:flex-start' },
      chk('marks', 'แสดงเส้นตัด (crop marks)', 'เส้นบางที่ขอบแผ่น ตรงทุกแนวที่ต้องตัด'),
      chk('rotate', 'หมุนหน้างานได้ ถ้าวางได้มากกว่า'),
      chk('duplex', 'พิมพ์หน้า-หลัง', IM.mode === 'seq' ? 'หน้าคี่อยู่ด้านหน้า หน้าคู่ถัดไปอยู่ด้านหลังของชิ้นเดียวกัน' : 'หน้า 1 ด้านหน้า หน้า 2 ด้านหลัง (หน้า 3-4 แผ่นถัดไป)')),
    IM.duplex ? h('label', { class: 'field' }, h('span', null, 'วิธีพลิกกระดาษ'), h('select', { onchange: e => { IM.flip = e.target.value; upd(); } },
      h('option', { value: 'lr', selected: IM.flip === 'lr' }, 'พลิกซ้าย-ขวา (แบบเปิดหนังสือ)'),
      h('option', { value: 'tb', selected: IM.flip === 'tb' }, 'พลิกบน-ล่าง (แบบปฏิทิน)'))) : null,
    bleedBox,
    prev,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', id: 'imApply', type: 'button', onclick: applyImpose }, ic('table-cells-large'), 'สร้างไฟล์จัดหน้าพิมพ์'),
      h('small', { class: 'muted' }, 'ผลลัพธ์แทนไฟล์ที่เปิดอยู่ กด “ย้อนกลับ” เพื่อกลับไปไฟล์เดิมได้ทุกเมื่อ · สั่งพิมพ์ที่ขนาดจริง 100% (ปิด “ปรับให้พอดีหน้า”)')));
  setTimeout(upd);
  return panel;
}
