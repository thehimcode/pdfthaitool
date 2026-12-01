/* ================= ภาพ (JPG/PNG/TIFF/WebP/GIF/BMP) → PDF ================= */
const IMG_EXT = /\.(jpe?g|jfif|png|webp|gif|bmp|tiff?)$/i;
const isImageFile = f => /^image\/(jpeg|png|webp|gif|bmp|tiff)$/i.test(f.type || '') || IMG_EXT.test(f.name || '');
const isPdfLike = f => /pdf$/i.test(f.type || '') || /\.(pdf|ai)$/i.test(f.name || '');
function sniffImage(b) {
  if (b[0] === 0xFF && b[1] === 0xD8) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4D && b[1] === 0x4D && b[3] === 42)) return 'tiff';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'gif';
  if (b[0] === 0x42 && b[1] === 0x4D) return 'bmp';
  if (latin(b, 0, 4) === 'RIFF' && latin(b, 8, 12) === 'WEBP') return 'webp';
  return null;
}
function parseExif(b, base, info) {
  const le = b[base] === 0x49;
  const u16 = o => le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1];
  const u32 = o => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3])) >>> 0;
  const ifd = base + u32(base + 4), n = u16(ifd); let xr, yr, unit = 2;
  for (let k = 0; k < n && k < 200; k++) {
    const e = ifd + 2 + k * 12; if (e + 12 > b.length) break;
    const tag = u16(e);
    if (tag === 0x0112) info.orient = u16(e + 8);
    else if (tag === 0x011A || tag === 0x011B) { const o = base + u32(e + 8); const v = u32(o) / (u32(o + 4) || 1); if (tag === 0x011A) xr = v; else yr = v; }
    else if (tag === 0x0128) unit = u16(e + 8);
  }
  if (xr && !info.dpiX) { const f = unit === 3 ? 2.54 : 1; info.dpiX = xr * f; info.dpiY = (yr || xr) * f; }
}
function jpegInfo(b) {
  const info = { orient: 1, icc: [], adobe: false, comps: 3, bpc: 8 };
  let i = 2;
  while (i + 4 < b.length) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xFF) { i++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    if (m === 0xD9 || m === 0xDA) break;
    const len = (b[i + 2] << 8) | b[i + 3], s = i + 4, e = i + 2 + len;
    try {
      if (m === 0xE0 && latin(b, s, s + 5) === 'JFIF\0') {
        const u = b[s + 7], x = (b[s + 8] << 8) | b[s + 9], y = (b[s + 10] << 8) | b[s + 11];
        if (u === 1 && x > 1) { info.dpiX = x; info.dpiY = y; } else if (u === 2 && x > 1) { info.dpiX = x * 2.54; info.dpiY = y * 2.54; }
      } else if (m === 0xE1 && latin(b, s, s + 6) === 'Exif\0\0') parseExif(b, s + 6, info);
      else if (m === 0xE2 && latin(b, s, s + 12) === 'ICC_PROFILE\0') info.icc.push({ seq: b[s + 12], data: b.subarray(s + 14, e) });
      else if (m === 0xED && latin(b, s, s + 14) === 'Photoshop 3.0\0') psdRes(b, s + 14, e, info);
      else if (m === 0xEE && latin(b, s, s + 5) === 'Adobe') info.adobe = true;
      else if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) { info.bpc = b[s]; info.h = (b[s + 1] << 8) | b[s + 2]; info.w = (b[s + 3] << 8) | b[s + 4]; info.comps = b[s + 5]; }
    } catch { }
    i = e;
  }
  // JPEG จาก Photoshop (โดยเฉพาะ CMYK) มักไม่มี JFIF และอาจเก็บ dpi ไว้ใน APP13 อย่างเดียว
  if (!info.dpiX && info.psDpiX) { info.dpiX = info.psDpiX; info.dpiY = info.psDpiY; }
  return info;
}
/** อ่าน ResolutionInfo (8BIM 0x03ED) จาก APP13 ของ Photoshop: ค่า fixed 16.16, หน่วย 1 = ppi, 2 = ppcm */
function psdRes(b, o, end, info) {
  const u16 = p => (b[p] << 8) | b[p + 1], u32 = p => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0;
  while (o + 12 <= end && latin(b, o, o + 4) === '8BIM') {
    const id = u16(o + 4); let p = o + 6;
    p += (b[p] + 2) & ~1;                       // ชื่อแบบ Pascal string เติมให้เป็นเลขคู่
    const size = u32(p); p += 4;
    if (id === 0x03ED && size >= 16 && p + 16 <= end) {
      const f = u => u === 2 ? 2.54 : 1;
      const x = u32(p) / 65536 * f(u16(p + 4)), y = u32(p + 8) / 65536 * f(u16(p + 12));
      if (x > 1) { info.psDpiX = x; info.psDpiY = y > 1 ? y : x; }
      return;
    }
    o = p + size + (size & 1);
  }
}
function pngInfo(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const info = { w: dv.getUint32(16), h: dv.getUint32(20), orient: 1 };
  let o = 8;
  while (o + 8 < b.length) {
    const len = dv.getUint32(o), type = latin(b, o + 4, o + 8);
    if (type === 'pHYs' && b[o + 16] === 1) { info.dpiX = dv.getUint32(o + 8) * 0.0254; info.dpiY = dv.getUint32(o + 12) * 0.0254; }
    if (type === 'IDAT' || type === 'IEND') break;
    o += 12 + len;
  }
  return info;
}
const iccSpace = d => d && d.length > 20 ? latin(d, 16, 20).trim() : '';
function iccColorSpace(c, prof, n, alt) {
  const want = n === 1 ? 'GRAY' : n === 4 ? 'CMYK' : 'RGB';
  if (!prof || iccSpace(prof) !== want) return N(alt);
  const st = c.flateStream(prof, { N: n, Alternate: alt });
  return c.obj([N('ICCBased'), c.register(st)]);
}
function imageStream(c, data, w, hgt, cs, bpc, extra = {}) {
  const st = extra.filter === 'DCTDecode' || extra.filter === 'CCITTFaxDecode' ? c.stream(data, { Filter: extra.filter }) : c.flateStream(data, {});
  const d = st.dict;
  d.set(N('Type'), N('XObject')); d.set(N('Subtype'), N('Image'));
  d.set(N('Width'), PDFNumber.of(w)); d.set(N('Height'), PDFNumber.of(hgt)); d.set(N('BitsPerComponent'), PDFNumber.of(bpc));
  d.set(N('ColorSpace'), cs instanceof PDFName || cs instanceof PDFArray ? cs : N(cs));
  if (extra.decode) d.set(N('Decode'), c.obj(extra.decode));
  if (extra.smask) d.set(N('SMask'), extra.smask);
  if (extra.parms) d.set(N('DecodeParms'), c.obj(extra.parms));
  return c.register(st);
}
function splitAlpha(c, rgba, w, hgt, nc) { // nc = 1 (gray+a) หรือ 3 (rgb+a) จากข้อมูลที่มีช่อง alpha ต่อท้าย
  const px = w * hgt, col = new Uint8Array(px * nc), a = new Uint8Array(px); let opaque = true;
  for (let i = 0; i < px; i++) { for (let k = 0; k < nc; k++) col[i * nc + k] = rgba[i * (nc + 1) + k]; const v = rgba[i * (nc + 1) + nc]; a[i] = v; if (v !== 255) opaque = false; }
  return { col, smask: opaque ? null : imageStream(c, a, w, hgt, 'DeviceGray', 8) };
}
/** อ่านไฟล์ภาพ → รายการหน้า [{name, w, h, dpiX, dpiY, orient, kind, embed(doc) → ref}] */
async function readImageFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes); const name = file.name;
  if (kind === 'jpeg') {
    const inf = jpegInfo(bytes);
    if (!inf.w) throw new Error('อ่านขนาดภาพ JPEG ไม่ได้');
    return [{ name, kind: inf.comps === 4 ? 'JPEG CMYK' : inf.comps === 1 ? 'JPEG เทา' : 'JPEG', w: inf.w, h: inf.h, dpiX: inf.dpiX, dpiY: inf.dpiY, orient: inf.orient || 1, size: bytes.length,
      embed: async doc => {
        const c = doc.context, n = inf.comps, alt = n === 1 ? 'DeviceGray' : n === 4 ? 'DeviceCMYK' : 'DeviceRGB';
        const prof = inf.icc.length ? concatBytes(inf.icc.sort((a, b) => a.seq - b.seq).map(x => x.data), false) : null;
        return imageStream(c, bytes, inf.w, inf.h, iccColorSpace(c, prof, n, alt), inf.bpc || 8, { filter: 'DCTDecode', decode: n === 4 && inf.adobe ? [1, 0, 1, 0, 1, 0, 1, 0] : null });
      } }];
  }
  if (kind === 'png') {
    const inf = pngInfo(bytes);
    return [{ name, kind: 'PNG', w: inf.w, h: inf.h, dpiX: inf.dpiX, dpiY: inf.dpiY, orient: 1, size: bytes.length, embed: async doc => (await doc.embedPng(bytes)).ref }];
  }
  if (kind === 'tiff') {
    if (typeof UTIF === 'undefined') throw new Error('ตัวอ่าน TIFF ยังโหลดไม่เสร็จ');
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    const ifds = UTIF.decode(buf).filter(f => f.t256 && f.t257 && !((f.t254 ? f.t254[0] : 0) & 1));
    if (!ifds.length) throw new Error('ไม่พบภาพในไฟล์ TIFF');
    return ifds.map((ifd, k) => {
      const unit = ifd.t296 ? ifd.t296[0] : 2, f = unit === 3 ? 2.54 : unit === 1 ? 0 : 1;
      const rx = ifd.t282 ? +ifd.t282[0] : 0, ry = ifd.t283 ? +ifd.t283[0] : rx;
      const bps = (ifd.t258 || [1])[0], spp = (ifd.t277 || [1])[0], ph = (ifd.t262 || [2])[0];
      const kindT = ph === 5 ? 'TIFF CMYK' : bps === 1 ? 'TIFF ขาวดำ' : (ph === 0 || ph === 1) ? 'TIFF เทา' : 'TIFF';
      return { name: ifds.length > 1 ? `${name} (${k + 1}/${ifds.length})` : name, kind: kindT, w: ifd.t256[0], h: ifd.t257[0], dpiX: f ? rx * f : 0, dpiY: f ? ry * f : 0, orient: ifd.t274 ? ifd.t274[0] : 1, size: k === 0 ? bytes.length : 0,
        embed: async doc => tiffEmbed(doc, buf, ifd, ifds) };
    });
  }
  // WebP / GIF / BMP: ถอดด้วยเบราว์เซอร์ แล้วเก็บแบบไม่สูญเสีย (PNG)
  if (kind === 'webp' || kind === 'gif' || kind === 'bmp') {
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/' + kind }));
    const w = bmp.width, hh = bmp.height;
    return [{ name, kind: kind.toUpperCase(), w, h: hh, orient: 1, size: bytes.length,
      embed: async doc => { const cv = makeCanvas(w, hh); cv.getContext('2d').drawImage(bmp, 0, 0); const png = new Uint8Array(await (await canvasBlob(cv, 'image/png')).arrayBuffer()); return (await doc.embedPng(png)).ref; } }];
  }
  throw new Error('ไม่รู้จักรูปแบบไฟล์ภาพนี้');
}
function tiffEmbed(doc, buf, ifd, ifds) {
  const c = doc.context;
  const w = ifd.t256[0], hh = ifd.t257[0];
  const bps = (ifd.t258 || [1])[0], spp = (ifd.t277 || [1])[0], ph = (ifd.t262 || [2])[0], cmpr = (ifd.t259 || [1])[0], planar = (ifd.t284 || [1])[0];
  const prof = ifd.t34675 ? Uint8Array.from(ifd.t34675) : null;
  // CCITT G4 แถบเดียว: ฝังข้อมูลเดิมได้เลย (เล็กมาก ไม่สูญเสีย)
  if (cmpr === 4 && bps === 1 && spp === 1 && (ifd.t273 || []).length === 1 && (ifd.t266 || [1])[0] !== 2) {
    const raw = new Uint8Array(buf, ifd.t273[0], ifd.t279[0]);
    return imageStream(c, raw, w, hh, 'DeviceGray', 1, { filter: 'CCITTFaxDecode', parms: { K: -1, Columns: w, Rows: hh, BlackIs1: ph === 0 } });
  }
  UTIF.decodeImage(buf, ifd, ifds);
  const d = ifd.data;
  if (planar === 1 && d) {
    if (bps === 1 && spp === 1 && (ph === 0 || ph === 1)) return imageStream(c, d, w, hh, 'DeviceGray', 1, { decode: ph === 0 ? [1, 0] : null });
    if (bps === 8) {
      if (ph === 5 && spp === 4) return imageStream(c, d, w, hh, iccColorSpace(c, prof, 4, 'DeviceCMYK'), 8);
      if (ph === 5 && spp === 5) { const { col, smask } = splitAlphaN(c, d, w, hh, 4); return imageStream(c, col, w, hh, iccColorSpace(c, prof, 4, 'DeviceCMYK'), 8, { smask }); }
      if (ph === 2 && spp === 3) return imageStream(c, d, w, hh, iccColorSpace(c, prof, 3, 'DeviceRGB'), 8);
      if (ph === 2 && spp === 4) { const { col, smask } = splitAlpha(c, d, w, hh, 3); return imageStream(c, col, w, hh, iccColorSpace(c, prof, 3, 'DeviceRGB'), 8, { smask }); }
      if ((ph === 0 || ph === 1) && spp === 1) return imageStream(c, d, w, hh, iccColorSpace(c, prof, 1, 'DeviceGray'), 8, { decode: ph === 0 ? [1, 0] : null });
      if ((ph === 0 || ph === 1) && spp === 2) { const { col, smask } = splitAlpha(c, d, w, hh, 1); return imageStream(c, col, w, hh, 'DeviceGray', 8, { smask, decode: ph === 0 ? [1, 0] : null }); }
    }
  }
  // รูปแบบอื่น (16 บิต, palette, YCbCr, Lab ฯลฯ) แปลงเป็น RGB 8 บิต
  const rgba = UTIF.toRGBA8(ifd);
  const { col, smask } = splitAlpha(c, rgba, w, hh, 3);
  return imageStream(c, col, w, hh, 'DeviceRGB', 8, { smask });
}
function splitAlphaN(c, data, w, hgt, nc) {
  const px = w * hgt, col = new Uint8Array(px * nc), a = new Uint8Array(px); let opaque = true;
  for (let i = 0; i < px; i++) { for (let k = 0; k < nc; k++) col[i * nc + k] = data[i * (nc + 1) + k]; a[i] = data[i * (nc + 1) + nc]; if (a[i] !== 255) opaque = false; }
  return { col, smask: opaque ? null : imageStream(c, a, w, hgt, 'DeviceGray', 8) };
}
/** วางภาพลงหน้า: เมทริกซ์ตาม EXIF orientation (1–8) ภาพจึงตั้งตรงโดยไม่ต้องบีบอัดใหม่ */
function orientMatrix(o, dw, dh, x, y) {
  switch (o) {
    case 2: return [-dw, 0, 0, dh, x + dw, y];
    case 3: return [-dw, 0, 0, -dh, x + dw, y + dh];
    case 4: return [dw, 0, 0, -dh, x, y + dh];
    case 5: return [0, -dh, -dw, 0, x + dw, y + dh];
    case 6: return [0, -dh, dw, 0, x, y + dh];
    case 7: return [0, dh, dw, 0, x, y];
    case 8: return [0, dh, -dw, 0, x + dw, y];
    default: return [dw, 0, 0, dh, x, y];
  }
}
function pageGeom(pg, o) {
  const rot = pg.orient >= 5 && pg.orient <= 8;
  const pw = rot ? pg.h : pg.w, ph = rot ? pg.w : pg.h;
  // ใช้ dpi ที่ภาพระบุไว้จริงเสมอ ใช้ค่าสำรองเฉพาะเมื่อภาพไม่ระบุ dpi
  // หรือผู้ใช้ติ๊กเองให้แทนค่า dpi ที่ต่ำกว่า minDpi (เช่นรูปมือถือที่ติด 72 dpi มาโดยไม่มีความหมาย)
  const okDpi = v => v > 0 && !(o.lowDpiFix && v < o.minDpi);
  let dX = rot ? pg.dpiY : pg.dpiX, dY = rot ? pg.dpiX : pg.dpiY;
  if (!okDpi(dX) || !okDpi(dY)) { dX = dY = o.fallbackDpi; }
  const natW = pw * 72 / dX, natH = ph * 72 / dY;
  if (o.size === 'auto') return { W: natW, H: natH, x: 0, y: 0, dw: natW, dh: natH, dpi: dX };
  const P = PAPERS.find(p => p[0] === o.size); let W = P[1] * 72 / 25.4, H = P[2] * 72 / 25.4;
  const land = o.orient === 'auto' ? pw > ph : o.orient === 'landscape';
  if (land) [W, H] = [H, W];
  const m = Math.max(0, o.margin) * 72 / 25.4, aw = Math.max(10, W - 2 * m), ah = Math.max(10, H - 2 * m);
  let s = Math.min(aw / natW, ah / natH); if (o.noUpscale && s > 1) s = 1;
  const dw = natW * s, dh = natH * s;
  return { W, H, x: (W - dw) / 2, y: (H - dh) / 2, dw, dh, dpi: dX / s };
}
async function imagesToPDF(pages, o) {
  const doc = await PDFDocument.create(); const c = doc.context;
  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i]; busy.set(i / pages.length, `${pg.name} (${i + 1}/${pages.length})`); await yieldUI();
    const ref = await pg.embed(doc);
    const g = pageGeom(pg, o);
    const page = doc.addPage([g.W, g.H]);
    page.node.set(N('Resources'), c.obj({ XObject: { Im0: ref } }));
    page.node.set(N('Contents'), c.register(c.stream(`q ${orientMatrix(pg.orient, g.dw, g.dh, g.x, g.y).map(f4).join(' ')} cm /Im0 Do Q`)));
  }
  doc.setTitle(o.title); doc.setCreator('เครื่องมือ PDF ไทย'); doc.setProducer('เครื่องมือ PDF ไทย (pdf-lib)');
  busy.set(0.98, 'บันทึกไฟล์'); await sleep(0);
  return doc.save({ useObjectStreams: true });
}
const IMGOPT = { size: null, fallbackDpi: 300, minDpi: 100, lowDpiFix: false, orient: 'auto', margin: 10, noUpscale: true, sortName: true };
/** อ่านไฟล์ภาพ แสดงหน้าต่างตั้งค่า แล้วคืน PDF (bytes) หรือ null ถ้ายกเลิก */
async function imagesDialog(files, purpose) {
  busy.on('กำลังอ่านไฟล์ภาพ');
  let pages = [], errs = [];
  for (let i = 0; i < files.length; i++) {
    busy.set(i / files.length, files[i].name);
    try { pages.push(...await readImageFile(files[i])); } catch (e) { errs.push(`${files[i].name}: ${e.message || e}`); }
    await yieldUI();
  }
  busy.off();
  if (!pages.length) { toast('เปิดภาพไม่ได้: ' + errs.join(' · '), 6000); return null; }
  const orig = pages.slice(); const coll = new Intl.Collator('th', { numeric: true });
  const sorted = pages.slice().sort((a, b) => coll.compare(a.name, b.name));
  if (files.length > 1 && IMGOPT.sortName) pages = sorted;
  const allDpi = pages.every(p => p.dpiX > 0);
  const size0 = IMGOPT.size || (allDpi ? 'auto' : 'A4');
  const paperOnly = h('div', { style: 'display:grid;gap:10px', hidden: size0 === 'auto' },
    h('div', { class: 'row', style: 'gap:16px' },
      h('label', { class: 'field' }, h('span', null, 'แนว'), h('select', { id: 'imOr' }, [['auto', 'ตามภาพ'], ['portrait', 'แนวตั้ง'], ['landscape', 'แนวนอน']].map(([v, t]) => h('option', { value: v, selected: IMGOPT.orient === v }, t)))),
      h('label', { class: 'field' }, h('span', null, 'ขอบกระดาษ (มม.)'), h('input', { type: 'number', id: 'imMargin', min: '0', max: '50', value: IMGOPT.margin, style: 'width:90px' }))),
    h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'imNoUp', checked: IMGOPT.noUpscale }), h('span', null, 'ไม่ขยายภาพเล็กเกินขนาดจริง (ภาพไม่แตก)')));
  const sizeSel = h('select', { id: 'imSize', onchange: e => { paperOnly.hidden = e.target.value === 'auto'; } },
    h('option', { value: 'auto', selected: size0 === 'auto' }, 'ขนาดจริงตาม dpi ของภาพ (1 ภาพ = 1 หน้า พอดีภาพ)'),
    PAPERS.map(([n, w, hh]) => h('option', { value: n, selected: size0 === n }, `${n} (${fmtMM(w)}×${fmtMM(hh)} มม.) จัดภาพลงกลางหน้า`)));
  const rows = pages.slice(0, 8).map(p => h('tr', null, h('td', null, p.name), h('td', null, p.kind), h('td', { class: 'num' }, `${p.w}×${p.h}`), h('td', { class: 'num' }, p.dpiX ? Math.round(p.dpiX) + ' dpi' : h('span', { class: 'muted' }, 'ไม่ระบุ')), h('td', null, p.orient > 1 ? 'หมุนตาม EXIF' : '')));
  const body = h('div', { style: 'display:grid;gap:12px' },
    h('p', null, `${files.length} ไฟล์ → ${pages.length} หน้า`, errs.length ? h('span', { class: 'muted' }, ` (เปิดไม่ได้ ${errs.length} ไฟล์)`) : null),
    h('div', { class: 'tbl-wrap', style: 'max-height:200px' }, h('table', null, h('thead', null, h('tr', null, ['ไฟล์', 'ชนิด', 'พิกเซล', 'dpi', ''].map(t => h('th', null, t)))), h('tbody', null, rows,
      pages.length > 8 ? h('tr', null, h('td', { colspan: '5', class: 'muted' }, `และอีก ${pages.length - 8} หน้า`)) : null))),
    h('label', { class: 'field' }, h('span', null, 'ขนาดหน้า'), sizeSel),
    paperOnly,
    h('label', { class: 'field' }, h('span', null, 'ถ้าภาพไม่ระบุ dpi ให้ถือว่าเป็น'), h('select', { id: 'imDpi' }, [150, 200, 300, 400, 600].map(v => h('option', { value: v, selected: IMGOPT.fallbackDpi === v }, v + ' dpi')))),
    h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'imLowFix', checked: IMGOPT.lowDpiFix }), h('span', null, `ใช้ค่านี้แทนด้วย เมื่อภาพระบุ dpi ต่ำกว่า ${IMGOPT.minDpi} (เช่นรูปมือถือที่ติด 72 dpi มา) — ปกติใช้ dpi ตามที่ภาพระบุไว้จริง`)),
    files.length > 1 ? h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'imSort', checked: IMGOPT.sortName }), h('span', null, 'เรียงตามชื่อไฟล์ (ภาพ1, ภาพ2, … ภาพ10)')) : null,
    h('small', { class: 'muted' }, 'JPEG ถูกฝังเป็นไฟล์เดิมทุกไบต์ (ไม่บีบซ้ำ) รวมถึง CMYK และโปรไฟล์สี ICC · PNG/TIFF เก็บแบบไม่สูญเสีย · TIFF CMYK คงเป็น CMYK'));
  const ok = await modal(purpose === 'insert' ? 'แทรกภาพเป็นหน้า PDF' : 'สร้าง PDF จากภาพ', body, [{ label: 'ยกเลิก', value: null }, { label: purpose === 'insert' ? 'แทรก' : 'สร้าง PDF', value: 1, primary: true }]);
  if (!ok) return null;
  IMGOPT.size = $('#imSize').value; IMGOPT.fallbackDpi = +$('#imDpi').value; IMGOPT.lowDpiFix = $('#imLowFix').checked;
  IMGOPT.orient = $('#imOr').value; IMGOPT.margin = Math.max(0, +$('#imMargin').value || 0); IMGOPT.noUpscale = $('#imNoUp').checked;
  if ($('#imSort')) IMGOPT.sortName = $('#imSort').checked;
  if (files.length > 1) pages = IMGOPT.sortName ? sorted : orig;
  const base = files[0].name.replace(/\.[^.]+$/, '');
  busy.on('กำลังสร้าง PDF จากภาพ');
  try {
    const bytes = await imagesToPDF(pages, { ...IMGOPT, title: base });
    busy.off();
    return { bytes, name: (files.length > 1 ? `${base}_รวม${files.length}ภาพ` : base) + '.pdf', pages: pages.length };
  } catch (e) { busy.off(); console.error(e); toast('สร้าง PDF ไม่สำเร็จ: ' + (e.message || e), 6000); return null; }
}
/** เปิดไฟล์ที่ผู้ใช้เลือก/ลากมา: PDF, ภาพ หรือผสม */
async function openFiles(list) {
  const files = [...list];
  const pdfs = files.filter(f => !isImageFile(f)), imgs = files.filter(isImageFile);
  if (!pdfs.length && imgs.length) {
    const r = await imagesDialog(imgs, 'open'); if (!r) return;
    const opened = await loadWorking(r.bytes, {
      name: r.name, base: r.name.replace(/\.pdf$/i, ''),
      origBytes: r.bytes, savedBytes: null
    });
    if (opened) toast(`สร้าง PDF ${r.pages} หน้าแล้ว กด “บันทึก PDF” เพื่อเก็บไฟล์`, 5000);
    return;
  }
  if (!pdfs.length) return;
  const opened = await openFile(pdfs[0]);
  if (!opened) return;
  const rest = [...pdfs.slice(1), ...imgs];
  if (rest.length && canEdit()) { S.tab = 'pages'; await renderAll(); await insertFromFiles(rest); }
}
