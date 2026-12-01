/* ================= เปิดไฟล์ / ประวัติ / บันทึก ================= */
const LOAD_OPTS = { updateMetadata: false, ignoreEncryption: true, throwOnInvalidObject: false };
const isPDF = b => { const s = latin(b, 0, Math.min(1024, b.length)); return s.includes('%PDF-'); };
async function openFile(file) {
  let buf;
  try { buf = new Uint8Array(await file.arrayBuffer()); }
  catch (e) { toast('อ่านไฟล์ไม่ได้: ' + (e.message || e), 7000); return false; }
  if (!isPDF(buf)) { toast(/\.ai$/i.test(file.name) ? 'ไฟล์ AI นี้ไม่ได้บันทึกแบบ PDF Compatible เปิดใน Illustrator แล้วบันทึกใหม่โดยติ๊ก “Create PDF Compatible File”' : 'ไฟล์นี้ไม่ใช่ PDF หรือภาพที่รองรับ', 7000); return false; }
  try {
    return await loadWorking(buf, {
      name: file.name.replace(/\.ai$/i, '.pdf'),
      base: file.name.replace(/\.(pdf|ai)$/i, '') || 'เอกสาร',
      origBytes: buf,
      savedBytes: buf
    });
  } catch (e) { busy.off(); toast('เปิดไฟล์ไม่ได้: ' + (e.message || e), 7000); return false; }
}
function askPassword(reason) {
  const inp = h('input', { type: 'password', id: 'pw', autocomplete: 'off' });
  const body = h('div', { class: 'field' }, h('span', null, reason === 2 ? 'รหัสผ่านไม่ถูกต้อง ลองอีกครั้ง' : 'ไฟล์นี้ล็อกด้วยรหัสผ่าน (ใช้เพื่อเปิดดูและแปลงเป็นภาพเท่านั้น)'), inp);
  return modal('ใส่รหัสผ่าน', body, [{ label: 'ยกเลิก', value: null }, { label: 'เปิด', value: 'ok', primary: true }]).then(v => v ? inp.value : null);
}
async function openPdfjs(bytes) {
  const task = pdfjsLib.getDocument({
    data: bytes.slice(), isEvalSupported: false, useSystemFonts: true,
    cMapUrl: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}/cmaps/`, cMapPacked: true,
    standardFontDataUrl: `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VER}/standard_fonts/`
  });
  task.onPassword = (cb, reason) => { askPassword(reason).then(pw => { if (pw == null) task.destroy(); else cb(pw); }); };
  return task.promise;
}
async function prepareWorking(bytes) {
  let doc = null, libError = null, encrypted = false;
  try { doc = await PDFDocument.load(bytes, LOAD_OPTS); encrypted = doc.isEncrypted; }
  catch (e) { libError = e.message || String(e); }
  let pj = null;
  try { pj = await openPdfjs(bytes); }
  catch (e) { if (!doc) throw e; }
  if (!doc && !pj) throw new Error(libError || 'อ่านไฟล์ PDF ไม่ได้');
  return { doc, pj, libError, encrypted };
}
async function loadWorking(bytes, replacement) {
  busy.on('กำลังเปิดไฟล์', replacement ? replacement.name : S.name);
  let next;
  try { next = await prepareWorking(bytes); }
  catch (e) { busy.off(); throw e; }
  busy.off();
  if (replacement) {
    let proceed;
    try { proceed = await confirmPendingChanges('เปิดไฟล์อื่น'); }
    catch (e) {
      if (next.pj) { try { await next.pj.destroy(); } catch { } }
      throw e;
    }
    if (!proceed) {
      if (next.pj) { try { await next.pj.destroy(); } catch { } }
      return false;
    }
  }
  busy.on('กำลังเปิดไฟล์', replacement ? replacement.name : S.name);
  const previousPjs = new Set([S.pj, ...SOURCES.map(s => s.pj)].filter(pj => pj && pj !== next.pj));
  for (const pj of previousPjs) { try { await pj.destroy(); } catch { } }
  if (replacement) {
    Object.assign(S, {
      name: replacement.name, base: replacement.base, origBytes: replacement.origBytes,
      savedBytes: replacement.savedBytes, history: [], tags: []
    });
    resetReader();
  }
  Object.assign(S, {
    bytes, doc: next.doc, pj: next.pj, analysis: null,
    libError: next.libError, encrypted: next.encrypted
  });
  S.version++;
  iccCache.clear(); thumbCache.clear();
  busy.off();
  resetPlan();
  renderAll();
  return true;
}
async function commit(bytes, tag) {
  const history = S.history.slice();
  const previous = { bytes: S.bytes, tags: S.tags.slice() };
  S.history.push(previous);
  if (S.history.length > 8) S.history.shift();
  if (tag && !S.tags.includes(tag)) S.tags.push(tag);
  try { await loadWorking(bytes); }
  catch (e) {
    S.history = history;
    S.tags = previous.tags;
    throw e;
  }
}
async function undo() {
  const prev = S.history.pop(); if (!prev) return;
  const tags = S.tags;
  S.tags = prev.tags;
  try { await loadWorking(prev.bytes); toast('ย้อนกลับแล้ว'); }
  catch (e) { S.tags = tags; S.history.push(prev); throw e; }
}
const outName = () => `${S.base}${S.tags.length ? '_' + S.tags.join('_') : ''}.pdf`;
async function savePDF() {
  if (!S.bytes) return false;
  const b = S.bytes, ok = await saveBlob(outName(), new Blob([b], { type: 'application/pdf' }));
  if (ok) S.savedBytes = b;
  return ok;
}
/** มีงานที่ยังไม่ได้บันทึกหรือไม่ (ไฟล์ที่สร้างจากภาพนับว่ายังไม่บันทึกจนกว่าจะกดบันทึก) */
const isDirty = () => !!S.bytes && S.bytes !== S.savedBytes;
async function confirmPendingChanges(nextAction) {
  if (!S.bytes || (!isDirty() && !planDirty)) return true;
  const fileDirty = isDirty(), pendingPlan = planDirty;
  const reasons = [];
  if (fileDirty) reasons.push(S.history.length ? 'ไฟล์นี้มีการแก้ไขที่ยังไม่ได้บันทึก' : 'PDF ที่สร้างจากภาพนี้ยังไม่ได้บันทึก');
  if (pendingPlan) reasons.push('การจัดหน้ายังไม่ได้กด “นำไปใช้”');
  const actions = [
    { label: 'ยกเลิก', value: null },
    fileDirty ? { label: `บันทึก PDF ปัจจุบันแล้ว${nextAction}`, value: 'save', primary: true } : null,
    { label: `ทิ้งงานที่ยังไม่บันทึกแล้ว${nextAction}`, value: 'discard', primary: !fileDirty }
  ].filter(Boolean);
  const choice = await modal(nextAction === 'ปิดไฟล์' ? 'ปิดไฟล์' : 'เปิดไฟล์อื่น',
    h('p', { style: 'margin:0' }, `${reasons.join(' และ ')} หาก${nextAction}ตอนนี้ งานเหล่านี้จะหายไป${fileDirty && pendingPlan ? ' การบันทึก PDF จะไม่รวมแผนจัดหน้าที่ยังไม่ได้นำไปใช้' : ''}`),
    actions);
  if (choice === 'save') return savePDF();
  return choice === 'discard';
}
/** ปิดไฟล์ที่เปิดอยู่ กลับไปหน้าแรก (ถามก่อนถ้ายังไม่ได้บันทึก) */
async function closeFile() {
  if (!S.bytes) return;
  if (!(await confirmPendingChanges('ปิดไฟล์'))) return;
  if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { } }
  if (readerIO) { readerIO.disconnect(); readerIO = null; }
  cancelRenders();
  // คืนหน่วยความจำของ pdf.js ทั้งไฟล์หลักและไฟล์ที่แทรกเข้ามาในแท็บจัดการหน้า
  const pjs = new Set([S.pj, ...SOURCES.map(s => s.pj)].filter(Boolean));
  for (const pj of pjs) { try { await pj.destroy(); } catch { } }
  Object.assign(S, { name: '', base: '', bytes: null, origBytes: null, savedBytes: null, doc: null, pj: null, history: [], tags: [], analysis: null, libError: null, encrypted: false });
  S.version++; iccCache.clear(); thumbCache.clear();
  resetReader(); resetPlan(); SOURCES = [];
  await renderAll();
}
const canEdit = () => !!S.doc && !S.encrypted;
function resetReader() { S.tab = 'read'; RV.cur = 1; RV.rot = 0; RV.mode = 'width'; SR.q = ''; SR.hits = []; SR.idx = -1; }

/** ลบอ็อบเจกต์ที่ไม่มีใครอ้างถึงแล้ว (ทำให้ไฟล์เล็กลงจริงหลังลบหน้า/แทนภาพ) */
function collectGarbage(doc) {
  const c = doc.context, seen = new Set(), stack = [];
  const t = c.trailerInfo; [t.Root, t.Info, t.Encrypt].forEach(x => x && stack.push(x));
  while (stack.length) {
    const o = stack.pop();
    if (o instanceof PDFRef) { if (seen.has(o.tag)) continue; seen.add(o.tag); const v = c.lookup(o); if (v) stack.push(v); }
    else if (o instanceof PDFDict) { for (const [, v] of o.entries()) stack.push(v); }
    else if (o instanceof PDFArray) { for (const v of o.asArray()) stack.push(v); }
    else if (o instanceof PDFStream) stack.push(o.dict);
  }
  let removed = 0;
  for (const [ref] of c.enumerateIndirectObjects()) if (!seen.has(ref.tag)) { c.delete(ref); removed++; }
  return removed;
}
async function saveDoc(doc) {
  if (!doc.isEncrypted) collectGarbage(doc);
  return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
}
function materializeInherited(doc) {
  for (const p of doc.getPages()) {
    const leaf = p.node;
    for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) {
      if (!leaf.has(N(k))) { const v = leaf.getInheritableAttribute(N(k)); if (v) leaf.set(N(k), v); }
    }
  }
}

/* ================= วิเคราะห์ไฟล์ ================= */
const THAI_FONT_RE = /thai|sarabun|angsana|cordia|browallia|leelawadee|kanit|prompt|mitr|niramit|chakra|bai ?jam|taviraj|trirong|pridi|sriracha|krub|kodchasan|charm|maitree|athiti|chonburi|pattaya|itim|norasi|garuda|loma|kinnari|waree|umpush|sawasdee|purisa|tlwg|laksaman|jasmine|eucrosia|freesia|irisupc|lilyupc|dillenia|kodchiang|(^|[^a-z])th ?[a-z]|psl|ds-?[a-z]|db ?[a-z]|upc$/i;
function fixName(s) {
  if (!/[\x80-\xff]/.test(s)) return s;
  const b = Uint8Array.from(s, c => c.charCodeAt(0) & 255);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { try { return new TextDecoder('windows-874').decode(b); } catch { return s; } }
}
const STD14 = /^(Helvetica|Times|Courier|Symbol|ZapfDingbats|Arial|TimesNewRoman)/i;
function fontInfo(f) {
  const sub = nameOf(dget(f, 'Subtype')) || '?';
  const base = fixName(nameOf(dget(f, 'BaseFont')) || nameOf(dget(f, 'Name')) || nameOf(dget(dget(f, 'FontDescriptor'), 'FontName')) || (sub === 'Type3' ? '(Type3 ไม่มีชื่อ)' : '?'));
  let fd = dget(f, 'FontDescriptor'), cid = '';
  const enc = dget(f, 'Encoding');
  const encName = enc instanceof PDFName ? enc.decodeText() : enc instanceof PDFDict ? 'Differences' : enc ? 'CMap ฝัง' : '-';
  if (sub === 'Type0') { const df = (arr(dget(f, 'DescendantFonts')) || [])[0]; if (df) { fd = dget(df, 'FontDescriptor'); cid = nameOf(dget(df, 'Subtype')) || ''; } }
  const ff = fd ? (dget(fd, 'FontFile2') ? 'TrueType' : dget(fd, 'FontFile3') ? (nameOf(dget(dget(fd, 'FontFile3'), 'Subtype')) || 'CFF') : dget(fd, 'FontFile') ? 'Type1' : null) : null;
  const clean = base.replace(/^[A-Z]{6}\+/, '');
  return {
    name: clean, subset: /^[A-Z]{6}\+/.test(base), type: sub + (cid ? ` (${cid})` : ''), file: ff,
    embedded: sub === 'Type3' || !!ff, std14: !ff && sub === 'Type1' && STD14.test(clean), enc: encName, toUnicode: !!f.get(N('ToUnicode')), thai: THAI_FONT_RE.test(clean), pages: new Set()
  };
}
function analyzeStream(bytes, res, ctm0, cx, depth) {
  let ctm = ctm0.slice(); const st = [];
  parseContent(bytes, (op, a) => {
    if (++cx.ops > 4e6) return;
    switch (op) {
      case 'q': st.push(ctm); break;
      case 'Q': if (st.length) ctm = st.pop(); break;
      case 'cm': if (a.length >= 6) ctm = mul(numOps(a).slice(-6), ctm); break;
      case 'Do': {
        const nm = lastName(a); const xd = dget(res, 'XObject'); if (!nm || !(xd instanceof PDFDict)) break;
        const raw = xd.get(N(nm)), xo = L(raw); if (!(xo instanceof PDFRawStream)) break;
        const sub = nameOf(dget(xo, 'Subtype'));
        if (sub === 'Image') cx.onImage(raw, xo, ctm);
        else if (sub === 'Form' && depth < 12) {
          const M = nums(dget(xo, 'Matrix')) || [1, 0, 0, 1, 0, 0];
          const r2 = dget(xo, 'Resources') || res;
          let b; try { b = decodeGeneric(xo).data; } catch { break; }
          const g = dget(xo, 'Group'); if (g) { const gcs = dget(g, 'CS'); if (gcs) cx.colorCS(csInfo(gcs)); }
          analyzeStream(b, r2, mul(M, ctm), cx, depth + 1);
        }
        break;
      }
      case 'BI': {
        cx.inline++;
        const d = a[0] && a[0].D || {}; const csn = d.CS || d.ColorSpace; const im = d.IM || d.ImageMask;
        if (im === true) cx.color('Mask'); else if (csn && csn.N) cx.colorCS(resolveCSName(csn.N, res));
        break;
      }
      case 'rg': case 'RG': cx.color('RGB'); break;
      case 'k': case 'K': cx.color('CMYK'); break;
      case 'g': case 'G': cx.color('Gray'); break;
      case 'cs': case 'CS': { const nm = lastName(a); if (nm) cx.colorCS(resolveCSName(nm, res)); break; }
      case 'sh': { const nm = lastName(a); const sh = nm && dget(dget(res, 'Shading'), nm); if (sh) { cx.shading++; cx.colorCS(csInfo(dget(sh, 'ColorSpace'))); } break; }
      case 'scn': case 'SCN': {
        const nm = lastName(a); if (!nm) break;
        const pat = dget(dget(res, 'Pattern'), nm); if (!pat) break;
        if (num(dget(pat, 'PatternType')) === 2) { cx.shading++; const sh = dget(pat, 'Shading'); if (sh) cx.colorCS(csInfo(dget(sh, 'ColorSpace'))); }
        break;
      }
    }
  });
}
function collectFonts(res, pageIdx, fonts, seen, depth = 0) {
  if (!(res instanceof PDFDict) || depth > 10) return;
  const fd = dget(res, 'Font');
  if (fd instanceof PDFDict) for (const [k, v] of fd.entries()) {
    const key = refKey(v) || `${pageIdx}/${k.decodeText()}`;
    if (!fonts.has(key)) { const f = L(v); if (f instanceof PDFDict) fonts.set(key, fontInfo(f)); }
    fonts.get(key) && fonts.get(key).pages.add(pageIdx);
  }
  const xd = dget(res, 'XObject');
  if (xd instanceof PDFDict) for (const [, v] of xd.entries()) {
    const xo = L(v); if (!(xo instanceof PDFRawStream) || nameOf(dget(xo, 'Subtype')) !== 'Form') continue;
    const key = refKey(v); if (key && seen.has(key + ':' + pageIdx)) continue; if (key) seen.add(key + ':' + pageIdx);
    collectFonts(dget(xo, 'Resources'), pageIdx, fonts, seen, depth + 1);
  }
}
async function analyze() {
  if (S.analysis && S.analysis.v === S.version) return S.analysis;
  const A = { v: S.version, pages: [], images: new Map(), fonts: new Map(), fams: new Set(), spots: new Set(), icc: new Set(), shadings: 0, inline: 0, doc: {}, thai: null };
  const addCS = (P, info) => {
    if (!info) return;
    const fam = info.fam === 'Unknown' ? null : info.fam; if (fam && fam !== 'Pattern') { P.fams.add(fam); A.fams.add(fam); }
    (info.spots || []).forEach(s => A.spots.add(s));
    if (info.icc) A.icc.add(`${info.icc} (${info.fam})`);
    if (info.base && info.base.icc) A.icc.add(`${info.base.icc} (${info.base.fam})`);
  };
  if (S.doc) {
    busy.on('กำลังอ่านรายละเอียดไฟล์');
    const pages = S.doc.getPages();
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i], leaf = pg.node;
      const uu = num(dget(leaf, 'UserUnit')) || 1;
      const P = { i, mb: pg.getMediaBox(), cb: pg.getCropBox(), tb: pg.getTrimBox(), bb: pg.getBleedBox(), rot: ((pg.getRotation().angle % 360) + 360) % 360, uu, imgs: [], fams: new Set(), shadings: 0, inline: 0, hasTrim: leaf.has(N('TrimBox')), hasBleed: leaf.has(N('BleedBox')) };
      const vis = P.rot % 180 ? [P.cb.height, P.cb.width] : [P.cb.width, P.cb.height];
      P.w = vis[0] * uu; P.h = vis[1] * uu;
      const res = L(leaf.getInheritableAttribute(N('Resources')));
      const cx = {
        ops: 0, inline: 0, shading: 0,
        onImage(raw, xo, ctm) {
          const k = refKey(raw) || ('direct' + A.images.size);
          let rec = A.images.get(k);
          if (!rec) { rec = { key: k, ref: raw instanceof PDFRef ? raw : null, s: xo, meta: imageMeta(xo), uses: [] }; A.images.set(k, rec); }
          const wpt = Math.hypot(ctm[0], ctm[1]) * uu, hpt = Math.hypot(ctm[2], ctm[3]) * uu;
          const dx = wpt > 0.01 ? rec.meta.w / (wpt / 72) : 0, dy = hpt > 0.01 ? rec.meta.h / (hpt / 72) : 0;
          rec.uses.push({ page: i, wpt, hpt, dpiX: dx, dpiY: dy, dpi: Math.min(dx || dy, dy || dx) });
          if (!P.imgs.includes(rec)) P.imgs.push(rec);
          addCS(P, rec.meta.cs.fam === 'Mask' ? { fam: 'Mask' } : rec.meta.cs);
        },
        color(f) { P.fams.add(f); A.fams.add(f); },
        colorCS(info) { addCS(P, info); }
      };
      try { analyzeStream(pageContentBytes(leaf), res, [1, 0, 0, 1, 0, 0], cx, 0); } catch (e) { console.warn('page', i, e); }
      P.shadings = cx.shading; P.inline = cx.inline; A.shadings += cx.shading; A.inline += cx.inline;
      try { collectFonts(res, i, A.fonts, new Set()); } catch { }
      A.pages.push(P);
      if (i % 5 === 0) { busy.set(i / pages.length * 0.7, `หน้า ${i + 1}/${pages.length}`); await yieldUI(); }
    }
    // ข้อมูลระดับเอกสาร
    const c = S.doc.context, cat = S.doc.catalog, D = A.doc;
    const hv = /%PDF-(\d\.\d)/.exec(latin(S.bytes, 0, 1024)); D.version = hv ? hv[1] : '?';
    const cv = nameOf(cat.get(N('Version'))); if (cv && cv > D.version) D.version = cv;
    const info = L(c.trailerInfo.Info);
    D.meta = {};
    if (info instanceof PDFDict) for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer', 'CreationDate', 'ModDate', 'Trapped']) { const v = textOf(info.get(N(k))); if (v) D.meta[k] = v; }
    const md = dget(cat, 'Metadata');
    if (md instanceof PDFRawStream) {
      try {
        const x = new TextDecoder().decode(decodeGeneric(md).data); D.xmp = true;
        const g = re => { const m = re.exec(x); return m ? m[1] : null; };
        const part = g(/pdfaid:part(?:="|>)(\d)/), conf = g(/pdfaid:conformance(?:="|>)([A-Za-z])/);
        if (part) D.pdfa = `PDF/A-${part}${(conf || '').toLowerCase()}`;
        const px = g(/GTS_PDFXVersion(?:="|>)([^"<]+)/); if (px) D.pdfx = px;
        if (!D.meta.Title) { const t = g(/<dc:title>[\s\S]*?<rdf:li[^>]*>([^<]*)</); if (t) D.meta.Title = t; }
      } catch { }
    }
    D.intents = (arr(dget(cat, 'OutputIntents')) || []).map(oi => ({ s: nameOf(dget(oi, 'S')), id: textOf(dget(oi, 'OutputConditionIdentifier')) || textOf(dget(oi, 'Info')) || '', icc: iccInfo(dget(oi, 'DestOutputProfile')).name || '' }));
    D.tagged = bool(dget(dget(cat, 'MarkInfo'), 'Marked')) || !!cat.get(N('StructTreeRoot'));
    const af = dget(cat, 'AcroForm'); D.fields = af ? (arr(dget(af, 'Fields')) || []).length : 0; D.xfa = !!(af && af.get && af.get(N('XFA')));
    D.outlines = !!dget(dget(cat, 'Outlines'), 'First');
    const names = dget(cat, 'Names'); D.attachments = !!dget(names, 'EmbeddedFiles') || null; D.js = !!dget(names, 'JavaScript');
    const oc = dget(cat, 'OCProperties'); D.layers = oc ? (arr(dget(oc, 'OCGs')) || []).length : 0;
    D.linearized = latin(S.bytes, 0, Math.min(2048, S.bytes.length)).includes('/Linearized');
    D.pageLabels = !!cat.get(N('PageLabels'));
    D.encrypted = S.encrypted;
    if (S.encrypted) { const enc = L(c.trailerInfo.Encrypt); D.encInfo = enc ? `${nameOf(dget(enc, 'Filter')) || ''} V${num(dget(enc, 'V')) ?? '?'} R${num(dget(enc, 'R')) ?? '?'}` : ''; }
    // ภาพที่ไม่ได้วางในหน้า (แต่อยู่ในไฟล์) + ตัดภาพที่เป็น SMask ออก
    const maskRefs = new Set();
    for (const [, o] of c.enumerateIndirectObjects()) if (o instanceof PDFRawStream && nameOf(dget(o, 'Subtype')) === 'Image') { const sm = draw(o, 'SMask'), mk = draw(o, 'Mask'); if (sm instanceof PDFRef) maskRefs.add(sm.tag); if (mk instanceof PDFRef) maskRefs.add(mk.tag); }
    for (const [ref, o] of c.enumerateIndirectObjects()) {
      if (!(o instanceof PDFRawStream) || nameOf(dget(o, 'Subtype')) !== 'Image' || maskRefs.has(ref.tag) || A.images.has(ref.tag)) continue;
      A.images.set(ref.tag, { key: ref.tag, ref, s: o, meta: imageMeta(o), uses: [], unplaced: true });
    }
    for (const k of maskRefs) { const r = A.images.get(k); if (r && !r.uses.length) A.images.delete(k); }
  } else {
    // pdf-lib อ่านไม่ได้ (เช่นไฟล์เสียบางส่วน) ใช้ pdf.js อ่านขนาดหน้า
    for (let i = 0; i < S.pj.numPages; i++) {
      const p = await S.pj.getPage(i + 1); const vp = p.getViewport({ scale: 1 });
      A.pages.push({ i, w: vp.width, h: vp.height, rot: p.rotate, imgs: [], fams: new Set(), shadings: 0, inline: 0, uu: 1 });
    }
    A.doc.version = (/%PDF-(\d\.\d)/.exec(latin(S.bytes, 0, 1024)) || [])[1] || '?';
    try { const md = await S.pj.getMetadata(); A.doc.meta = {}; for (const k of ['Title', 'Author', 'Subject', 'Keywords', 'Creator', 'Producer']) if (md.info[k]) A.doc.meta[k] = md.info[k]; } catch { }
  }
  // ตรวจข้อความภาษาไทยด้วย pdf.js
  if (S.pj) {
    const T = { thai: 0, pua: 0, chars: 0, pages: Math.min(S.pj.numPages, 40) };
    for (let i = 0; i < T.pages; i++) {
      try {
        const p = await S.pj.getPage(i + 1); const tc = await p.getTextContent();
        for (const it of tc.items) for (const ch of it.str || '') { const cp = ch.codePointAt(0); T.chars++; if (cp >= 0x0E00 && cp <= 0x0E7F) T.thai++; else if (cp >= 0xF700 && cp <= 0xF7FF) T.pua++; }
      } catch { }
      busy.set(0.7 + 0.3 * (i + 1) / T.pages, 'ตรวจข้อความภาษาไทย');
    }
    A.thai = T;
  }
  busy.off();
  S.analysis = A;
  return A;
}
function colorSummary(A) {
  const f = A.fams; const has = x => f.has(x);
  let main;
  if (has('RGB') && has('CMYK')) main = 'ผสม RGB + CMYK';
  else if (has('CMYK')) main = 'CMYK (งานพิมพ์)';
  else if (has('RGB')) main = 'RGB (หน้าจอ)';
  else if (has('Gray') || has('Mask')) main = 'ขาวดำ / เทา';
  else if (has('Lab')) main = 'Lab';
  else main = f.size ? [...f].join(', ') : 'ไม่พบการกำหนดสี';
  if (A.spots.size) main += ` + สีพิเศษ ${A.spots.size}`;
  return main;
}
function dpiChip(d) {
  if (!d) return h('span', { class: 'muted' }, '-');
  const v = Math.round(d); const cls = v < 150 ? 'bad' : v < 250 ? 'warn' : 'ok';
  return h('span', { class: 'chip ' + cls, title: v < 150 ? 'ต่ำ เหมาะกับหน้าจอ' : v < 250 ? 'กลาง พิมพ์เอกสารทั่วไปได้' : 'สูง พิมพ์งานคุณภาพได้' }, v + ' dpi');
}
