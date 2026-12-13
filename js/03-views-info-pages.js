/* ================= มุมมอง ================= */
const TABS = ['read', 'info', 'pages', 'compress', 'gray', 'images', 'impose'];
const EDIT_TABS = new Set(['pages', 'compress', 'gray', 'impose', 'stamp']);
function renderTop() {
  const fc = $('#filechip'); fc.textContent = '';
  document.body.classList.toggle('nofile', !S.bytes);
  if (!S.bytes) { fc.append(h('span', { class: 'muted' }, 'ทุกอย่างทำงานในเบราว์เซอร์ ไฟล์ไม่ถูกส่งออกไปไหน')); }
  else {
    const n = S.pj ? S.pj.numPages : (S.doc ? S.doc.getPageCount() : 0);
    fc.append(h('span', { class: 'fname', title: S.name }, S.name), h('span', { class: 'tag num' }, fmtBytes(S.bytes.length)), h('span', { class: 'tag' }, n + ' หน้า'));
    if (S.bytes !== S.origBytes) {
      const d = S.bytes.length - S.origBytes.length;
      fc.append(h('span', { class: 'tag', title: `แก้ไขแล้ว: ${S.tags.join(', ') || '-'} · เทียบกับต้นฉบับ ${d <= 0 ? '−' : '+'}${fmtBytes(Math.abs(d))}` }, 'แก้ไขแล้ว'));
    }
  }
  $('#btnUndo').disabled = !S.history.length;
  $('#btnSave').disabled = !S.bytes;
  requestAnimationFrame(() => document.documentElement.style.setProperty('--hdr', $('.top').offsetHeight + 'px'));
  for (const t of $$('.tab')) {
    const selected = t.dataset.tab === S.tab;
    t.setAttribute('aria-selected', String(selected));
    t.tabIndex = selected ? 0 : -1;
    t.disabled = !S.bytes || (EDIT_TABS.has(t.dataset.tab) && !canEdit()) || (t.dataset.tab === 'images' && !S.doc) || ((t.dataset.tab === 'export' || t.dataset.tab === 'read') && !S.pj);
  }
  $('#main').setAttribute('aria-labelledby', `tab-${S.tab}`);
}
/* ================= บริจาคทุนการศึกษา (ปุ่มมุมขวาบน) ================= */
// ตั้งค่าช่องทางบริจาคตรงนี้ ช่องที่เว้นว่างจะไม่แสดง
const DONATE = {
  purpose: 'บริจาคโดยตรงเข้าบัญชีมูลนิธิสร้างสุขมุสลิมไทย เพื่อเป็นทุนการศึกษา',
  promptpay: '',  // เบอร์มือถือ 10 หลัก หรือเลขประจำตัวประชาชน/ผู้เสียภาษี 13 หลัก → สร้าง QR พร้อมเพย์ให้อัตโนมัติ
  name: 'มูลนิธิสร้างสุขมุสลิมไทย (ทุนการศึกษา)',  // ชื่อบัญชี
  bank: 'ธนาคารอิสลามแห่งประเทศไทย',
  account: '5871249477',  // เลขบัญชี
  link: '',       // ลิงก์หน้าบริจาคภายนอก (ถ้ามี)
  note: 'ต้องการใบเสร็จ ติดต่อมูลนิธิ โทร 02-136-1499',  // หมายเหตุท้ายหน้าต่าง
};
/** สร้างข้อความ QR พร้อมเพย์แบบไม่ระบุจำนวนเงิน (มาตรฐาน EMVCo ของ ธปท.) */
function promptPayPayload(id) {
  const t = (k, v) => k + String(v.length).padStart(2, '0') + v;
  const d = String(id).replace(/\D/g, '');
  let acc;
  if (d.length === 10 && d[0] === '0') acc = t('01', '0066' + d.slice(1));   // เบอร์มือถือ
  else if (d.length === 13) acc = t('02', d);                                  // เลขบัตรประชาชน/ผู้เสียภาษี
  else if (d.length === 15) acc = t('03', d);                                  // e-Wallet
  else return null;
  const s = t('00', '01') + t('01', '11') + t('29', t('00', 'A000000677010111') + acc) + t('53', '764') + t('58', 'TH') + '6304';
  let crc = 0xFFFF;                                                            // CRC16-CCITT (0x1021)
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let k = 0; k < 8; k++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xFFFF;
  }
  return s + crc.toString(16).toUpperCase().padStart(4, '0');
}
let qrLibPromise = null;
/** โหลดไลบรารีสร้าง QR เฉพาะตอนเปิดหน้าต่างบริจาค (ไม่กระทบการโหลดโปรแกรม) */
function loadQrLib() {
  if (window.qrcode) return Promise.resolve(window.qrcode);
  if (!qrLibPromise) qrLibPromise = new Promise((ok, bad) => {
    const sc = h('script', { src: LIB.qrcode });
    sc.onload = () => ok(window.qrcode); sc.onerror = () => { qrLibPromise = null; bad(new Error('โหลดตัวสร้าง QR ไม่ได้')); };
    document.head.append(sc);
  });
  return qrLibPromise;
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('คัดลอกแล้ว: ' + text); }
  catch { toast('คัดลอกไม่ได้ กรุณาจดด้วยตนเอง: ' + text, 6000); }
}
async function showDonate() {
  const D = DONATE, pp = D.promptpay && promptPayPayload(D.promptpay);
  const items = [
    D.promptpay && ['พร้อมเพย์', D.promptpay],
    D.account && [[D.bank, 'เลขบัญชี'].filter(Boolean).join(' · '), D.account],
  ].filter(Boolean);
  const qrBox = pp ? h('div', { class: 'donate-qr', 'aria-label': 'QR พร้อมเพย์' }, h('small', { class: 'muted' }, 'กำลังสร้าง QR…')) : null;
  const configured = items.length || D.link;
  const body = h('div', { style: 'display:grid;gap:12px' },
    h('p', { style: 'margin:0' }, 'โปรแกรมนี้เปิดให้ใช้ฟรี ทำงานในเครื่องของคุณทั้งหมดจึงไม่มีค่าเซิร์ฟเวอร์ หากเป็นประโยชน์และอยากร่วมสนับสนุน สามารถบริจาคได้ตามความสมัครใจ'),
    D.purpose ? h('div', { class: 'note' }, D.purpose) : null,
    qrBox,
    pp ? h('small', { class: 'muted', style: 'text-align:center' }, 'สแกนด้วยแอปธนาคารใดก็ได้ แล้วใส่จำนวนเงินเอง') : null,
    items.length ? h('dl', { class: 'donate-list' }, items.map(([k, v]) => h('div', null,
      h('div', null, h('dt', null, k), h('dd', null, v)),
      h('button', { class: 'btn sm', type: 'button', onclick: () => copyText(v.replace(/[\s-]/g, '')) }, 'คัดลอก')))) : null,
    D.name ? h('p', { style: 'margin:0' }, h('span', { class: 'muted' }, 'ชื่อบัญชี: '), h('b', null, D.name)) : null,
    D.link ? h('a', { class: 'btn', href: D.link, target: '_blank', rel: 'noopener' }, 'ไปหน้าบริจาค', ic('arrow-up-right-from-square')) : null,
    D.note ? h('p', { class: 'muted', style: 'margin:0;font-size:14px' }, D.note) : null,
    configured ? null : h('div', { class: 'note' }, 'ยังไม่ได้ตั้งค่าช่องทางบริจาค'),
    h('small', { class: 'muted' }, 'การบริจาคไม่มีผลต่อการใช้งาน ทุกฟีเจอร์ใช้ได้ฟรีเหมือนเดิม ขอบคุณที่ใช้งานครับ'));
  const shown = modal('บริจาคทุนการศึกษา', body, [{ label: 'ปิด', value: null, primary: true }]);
  if (qrBox) {
    try {
      const qrcode = await loadQrLib(); const qr = qrcode(0, 'M'); qr.addData(pp); qr.make();
      qrBox.textContent = ''; qrBox.append(h('img', { src: qr.createDataURL(8, 0), alt: 'QR พร้อมเพย์ ' + D.promptpay }));
    } catch (e) { qrBox.textContent = ''; qrBox.append(h('small', { class: 'muted' }, 'แสดง QR ไม่ได้ (ไม่มีอินเทอร์เน็ต) ใช้หมายเลขพร้อมเพย์ด้านล่างแทน')); }
  }
  await shown;
}
async function renderAll() {
  renderTop();
  const main = $('#main'); main.textContent = '';
  if (!S.bytes) { main.classList.remove('wide'); main.append(viewEmpty()); return; }
  if ($(`.tab[data-tab="${S.tab}"]`).disabled) S.tab = S.pj ? 'read' : 'info', renderTop();
  main.classList.toggle('wide', S.tab === 'read');
  if (S.tab !== 'read' && readerIO) { readerIO.disconnect(); cancelRenders(); }
  const v = S.version, tab = S.tab;
  try {
    const el = await ({ read: viewRead, info: viewInfo, pages: viewPages, compress: viewCompress, gray: viewGray, images: viewImages, impose: viewImpose, stamp: viewStamp })[tab]();
    if (v === S.version && tab === S.tab) { main.textContent = ''; main.append(el); }
  } catch (e) { console.error(e); busy.off(); main.textContent = ''; main.append(h('div', { class: 'note bad' }, 'เกิดข้อผิดพลาด: ' + (e.message || e))); }
}
function viewEmpty() {
  // ใช้ src เดียวกับโลโก้บนแถบบน (ในไฟล์เดียวจะเป็น data URI ที่ฝังไว้แล้ว)
  const logo = $('.brand-mark')?.getAttribute('src');
  const drop = h('div', { class: 'drop', id: 'drop' },
    logo ? h('img', { class: 'home-logo', src: logo, alt: '', 'aria-hidden': 'true' }) : null,
    h('h2', null, 'ลากไฟล์ PDF หรือรูปภาพมาวางตรงนี้'),
    h('p', { class: 'muted' }, 'PDF · JPG · PNG · TIFF (หลายหน้าได้) · WebP · GIF · BMP · AI — ลากหลายภาพพร้อมกันเพื่อรวมเป็น PDF เล่มเดียว'),
    h('p', { class: 'muted' }, 'ไฟล์ถูกประมวลผลในเครื่องของคุณทั้งหมด ไม่มีการอัปโหลด ต้นฉบับไม่ถูกแก้ไข',
      h('br'), LIB.offline ? 'ไฟล์โปรแกรมนี้มีทุกอย่างในตัว ใช้งานได้โดยไม่ต้องต่ออินเทอร์เน็ต'
        : LIB.pwa ? 'เปิดครั้งแรกแล้วใช้งานต่อได้แม้ไม่มีอินเทอร์เน็ต ไฟล์ของคุณไม่ถูกส่งออกไปไหน'
        : 'ต้องต่ออินเทอร์เน็ตเพื่อโหลดตัวโปรแกรม แต่ไฟล์ของคุณไม่ถูกส่งออกไปไหน'),
    h('div', { class: 'row', style: 'justify-content:center' },
      h('button', { class: 'btn primary', type: 'button', onclick: () => $('#fileInput').click() }, ic('folder-open'), 'เลือกไฟล์ PDF หรือภาพ'),
      h('button', { class: 'btn', type: 'button', onclick: openSample }, ic('file-lines'), 'ลองด้วยไฟล์ตัวอย่าง')));
  const F = [
    ['file-image', 'ภาพเป็น PDF', 'รวม JPG/PNG/TIFF เป็น PDF ขนาดจริงตาม dpi หรือจัดลง A4 · JPEG ไม่ถูกบีบซ้ำ คง CMYK และโปรไฟล์สี'],
    ['book-open', 'อ่าน', 'เปิดอ่านแบบเลื่อนต่อเนื่อง ซูม ค้นหาคำภาษาไทย อ่านเต็มจอ สารบัญ และสั่งพิมพ์เฉพาะหน้าที่ต้องการ'],
    ['file-zipper', 'บีบอัด', 'ลดขนาดภาพตามความละเอียดที่เลือก ตัวอักษรและเวกเตอร์คงเดิม ข้ามภาพ CMYK ได้'],
    ['circle-info', 'ข้อมูลไฟล์', 'ขนาดหน้า มม./ชื่อกระดาษ ระบบสี โปรไฟล์ ICC ความละเอียดภาพจริง (dpi) ฟอนต์ไทยฝังครบไหม'],
    ['images', 'ดึงรูปภาพ', 'บันทึกทุกภาพที่ความละเอียดต้นฉบับ JPEG ได้ไฟล์เดิมทุกไบต์ ลงโฟลเดอร์หรือ ZIP'],
    ['layer-group', 'จัดการหน้า', 'ลบ แทรก หมุน สลับ ทำสำเนา รวมไฟล์ แยกเป็นหลายไฟล์ตามช่วงหน้า/บุ๊กมาร์ก และปรับขนาดหน้า'],
    ['circle-half-stroke', 'ขาวดำ', 'แปลงเป็นเทาแบบซ้อนชั้น (ไม่แตะเนื้อหาเลย) หรือแปลงข้อมูลสีจริงเป็น DeviceGray'],
    ['image', 'บันทึกหน้าเป็นภาพ', 'PNG / JPG / WebP ที่ความละเอียดตามต้นฉบับ คลิกขวาที่หน้าในโหมดอ่าน หรือเลือกหลายหน้าในจัดการหน้า']
  ];
  const fb = feedbackHref();
  return h('div', { style: 'display:grid;gap:16px' }, drop, installBox(),
    h('div', { class: 'features' }, F.map(([i, k, d]) => h('div', { class: 'feature' }, h('span', { class: 'k' }, ic(i), k), h('span', null, d)))),
    h('footer', { class: 'home-foot' },
      fb ? h('a', { href: fb, target: '_blank', rel: 'noopener' }, ic('comment-dots'), 'แจ้งปัญหา / ข้อเสนอแนะ') : null,
      h('button', { class: 'linkbtn', type: 'button', onclick: showCredits }, ic('scale-balanced'), 'เครดิตและสัญญาอนุญาต'),
      h('button', { class: 'linkbtn', type: 'button', onclick: showDonate }, ic('heart'), 'บริจาคทุนการศึกษา')));
}

/* ---------- ช่องทางแจ้งปัญหา และเครดิต ---------- */
// ตั้งค่าช่องทางแจ้งปัญหา: ใส่ url (เช่น Google Form) หรือ email อย่างใดอย่างหนึ่ง เว้นว่างทั้งคู่ = ไม่แสดงลิงก์
const FEEDBACK = { url: '', email: 'p.dolroheem@gmail.com' };
function feedbackHref() {
  if (FEEDBACK.url) return FEEDBACK.url;
  if (FEEDBACK.email) return `mailto:${FEEDBACK.email}?subject=${encodeURIComponent('แจ้งปัญหา เครื่องมือ PDF ไทย')}`;
  return '';
}
const CREDITS = [
  ['pdf.js', 'Mozilla Foundation', 'Apache License 2.0', 'แสดงผล PDF ค้นหาข้อความ แปลงหน้าเป็นภาพ', 'https://github.com/mozilla/pdf.js'],
  ['pdf-lib', 'Andrew Dillon', 'MIT', 'อ่านและแก้ไขโครงสร้าง PDF', 'https://github.com/Hopding/pdf-lib'],
  ['fflate', 'Arjun Barrett', 'MIT', 'สร้าง ZIP และถอดข้อมูลบีบอัด', 'https://github.com/101arrowz/fflate'],
  ['UTIF.js', 'Photopea (Ivan Kuckir)', 'MIT', 'อ่านไฟล์ TIFF', 'https://github.com/photopea/UTIF.js'],
  ['ตัวเข้ารหัส JPEG จาก jpeg-js (ดัดแปลง)', '© 2008 Adobe Systems Incorporated; พอร์ตเป็น JavaScript โดย Andreas Ritter', 'BSD-3-Clause', 'เข้ารหัส JPEG เทา ใช้ในการแปลงขาวดำ', 'https://github.com/jpeg-js/jpeg-js'],
  ['qrcode-generator', 'Kazuhiko Arase', 'MIT', 'สร้าง QR พร้อมเพย์ในหน้าต่างบริจาค', 'https://github.com/kazuhikoarase/qrcode-generator'],
  ['IBM Plex Sans Thai, IBM Plex Mono, Chakra Petch', 'IBM; Cadson Demak', 'SIL Open Font License 1.1', 'ฟอนต์ของหน้าโปรแกรม (Google Fonts)', 'https://fonts.google.com'],
  ['HarfBuzz (harfbuzzjs 0.4.6)', 'HarfBuzz project', 'MIT (harfbuzzjs) · Old MIT (HarfBuzz)', 'จัดวางสระ/วรรณยุกต์ไทยของลายน้ำและเลขหน้า', 'https://github.com/harfbuzz/harfbuzzjs'],
  ['Sarabun', 'Cadson Demak', 'SIL Open Font License 1.1', 'ฟอนต์ของลายน้ำและเลขหน้า (วาดเป็นเส้นในไฟล์)', 'https://fonts.google.com/specimen/Sarabun'],
  ['Font Awesome Free 6.7.2', 'Fonticons, Inc.', 'ไอคอน CC BY 4.0 · ฟอนต์ SIL OFL 1.1 · โค้ด MIT', 'ไอคอนบนปุ่มและแท็บ', 'https://fontawesome.com/license/free'],
];
function showCredits() {
  const body = h('div', { style: 'display:grid;gap:10px' },
    h('p', { style: 'margin:0' }, 'โปรแกรมนี้สร้างขึ้นด้วยซอฟต์แวร์โอเพนซอร์สต่อไปนี้ ขอขอบคุณผู้พัฒนาทุกท่าน'),
    h('div', { class: 'tbl-wrap' }, h('table', null,
      h('thead', null, h('tr', null, ['ซอฟต์แวร์', 'ผู้พัฒนา', 'สัญญาอนุญาต', 'ใช้ทำ'].map(t => h('th', null, t)))),
      h('tbody', null, CREDITS.map(([n, by, lic, use, url]) => h('tr', null,
        h('td', null, h('a', { href: url, target: '_blank', rel: 'noopener' }, n)), h('td', null, by), h('td', null, lic), h('td', null, use)))))),
    h('small', { class: 'muted' }, 'ข้อความสัญญาอนุญาตฉบับเต็มอยู่ในหน้าโครงการของแต่ละซอฟต์แวร์ และในส่วนหัวของไฟล์ js/vendor/gray-jpeg-encoder.js'));
  return modal('เครดิตและสัญญาอนุญาต', body, [{ label: 'ปิด', value: null, primary: true }]);
}

/* ---------- แท็บ: ข้อมูลไฟล์ ---------- */
async function viewInfo() {
  const A = await analyze();
  const D = A.doc, pages = A.pages, imgs = [...A.images.values()];
  const wrap = h('div', { style: 'display:grid;gap:16px' });
  // คำเตือน
  const notes = [];
  if (S.libError) notes.push(h('div', { class: 'note bad' }, 'อ่านโครงสร้างไฟล์ได้ไม่ครบ (' + S.libError + ') จึงแสดงได้เฉพาะข้อมูลพื้นฐานและบันทึกเป็นภาพได้เท่านั้น'));
  if (S.encrypted) notes.push(h('div', { class: 'note warn' }, 'ไฟล์นี้เข้ารหัส/ล็อกสิทธิ์ไว้ (' + (D.encInfo || '') + ') เปิดดู ดูข้อมูล และบันทึกเป็นภาพได้ แต่แก้ไขหน้า บีบอัด หรือแปลงขาวดำไม่ได้'));
  const fonts = [...A.fonts.values()];
  const notEmb = fonts.filter(f => !f.embedded && !f.std14);
  const thaiNoUni = fonts.filter(f => f.thai && !f.toUnicode);
  if (A.thai && A.thai.pua > 0) notes.push(h('div', { class: 'note warn' }, `พบรหัสอักษรไทยแบบเก่า (Private Use Area) ${A.thai.pua.toLocaleString('th-TH')} ตัว ไฟล์จะแสดงผลถูกต้อง แต่เมื่อคัดลอกข้อความ สระบน/วรรณยุกต์อาจเพี้ยน และค้นหาคำไม่เจอ`));
  if (thaiNoUni.length && A.thai && A.thai.thai === 0) notes.push(h('div', { class: 'note warn' }, `ฟอนต์ไทย ${thaiNoUni.map(f => f.name).join(', ')} ไม่มีตาราง ToUnicode ข้อความไทยในไฟล์นี้จึงคัดลอกหรือค้นหาไม่ได้`));
  if (notEmb.length) notes.push(h('div', { class: 'note warn' }, `มีฟอนต์ที่ไม่ได้ฝังในไฟล์ ${notEmb.length} ตัว (${notEmb.slice(0, 4).map(f => f.name).join(', ')}${notEmb.length > 4 ? '…' : ''}) เครื่องอื่นหรือโรงพิมพ์อาจแสดงเป็นฟอนต์อื่น${notEmb.some(f => f.thai) ? ' โดยเฉพาะฟอนต์ไทย สระและวรรณยุกต์อาจลอยหรือซ้อน' : ''}`));
  const lowImgs = imgs.filter(r => r.uses.length && Math.min(...r.uses.map(u => u.dpi)) < 150);
  if (lowImgs.length) notes.push(h('div', { class: 'note' }, `ภาพความละเอียดต่ำกว่า 150 dpi ${lowImgs.length} ภาพ เหมาะกับดูบนจอ ถ้าจะพิมพ์ควรใช้ภาพ 250–300 dpi`));
  if (notes.length) wrap.append(...notes);
  // ตรวจก่อนส่งโรงพิมพ์ (js/03b-preflight.js)
  wrap.append(preflightPanel(A));

  // สรุป
  const sizes = new Map(); for (const p of pages) { const k = sizeLabel(p.w, p.h) + '|' + orient(p.w, p.h); sizes.set(k, (sizes.get(k) || 0) + 1); }
  const topSize = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0];
  const dpis = imgs.flatMap(r => r.uses.map(u => u.dpi)).filter(Boolean);
  const imgBytes = imgs.reduce((s, r) => s + r.meta.bytes, 0);
  const tile = (lbl, val, sub) => h('div', { class: 'tile' }, h('span', { class: 'lbl' }, lbl), h('span', { class: 'val' }, val), sub ? h('span', { class: 'sub' }, sub) : null);
  wrap.append(h('div', { class: 'tiles' },
    tile('ขนาดไฟล์', fmtBytes(S.bytes.length), S.bytes !== S.origBytes ? 'ต้นฉบับ ' + fmtBytes(S.origBytes.length) : `PDF ${D.version || '?'}`),
    tile('จำนวนหน้า', pages.length.toLocaleString('th-TH'), sizes.size > 1 ? `มี ${sizes.size} ขนาดหน้า` : 'ทุกหน้าขนาดเดียวกัน'),
    tile('ขนาดหน้า', topSize ? topSize[0].split('|')[0].split(' · ')[0] : '-', topSize ? (topSize[0].includes(' · ') ? topSize[0].split('|')[0].split(' · ')[1] + ' · ' : '') + topSize[0].split('|')[1] : ''),
    tile('ระบบสี', colorSummary(A), A.icc.size ? 'มีโปรไฟล์ ICC' : 'ไม่มีโปรไฟล์ ICC'),
    tile('รูปภาพ', imgs.length.toLocaleString('th-TH') + ' ภาพ', dpis.length ? `${Math.round(Math.min(...dpis))}–${Math.round(Math.max(...dpis))} dpi · ${Math.round(imgBytes / S.bytes.length * 100)}% ของไฟล์` : 'ไม่มีภาพ'),
    tile('ฟอนต์', fonts.length + ' ตัว', fonts.length ? (notEmb.length ? `ไม่ฝัง ${notEmb.length} ตัว` : 'ฝังครบ (หรือเป็นฟอนต์มาตรฐาน)') : (A.thai && A.thai.chars ? '' : 'ไม่มีข้อความ (อาจเป็นไฟล์สแกน)'))
  ));

  // เอกสาร + ระบบสี
  const M = D.meta || {};
  const kv = (rows) => h('dl', { class: 'kv' }, rows.filter(r => r[1] != null && r[1] !== '').flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
  const yes = b => b ? 'มี' : 'ไม่มี';
  const docPanel = h('section', { class: 'panel' }, h('h2', null, 'เอกสาร'), kv([
    ['ชื่อไฟล์', S.name], ['ขนาดไฟล์', `${fmtBytes(S.bytes.length)} (${S.bytes.length.toLocaleString('th-TH')} ไบต์)`], ['เวอร์ชัน PDF', D.version],
    ['ชื่อเรื่อง', M.Title], ['ผู้เขียน', M.Author], ['หัวเรื่อง', M.Subject], ['คำสำคัญ', M.Keywords],
    ['สร้างด้วย', M.Creator], ['แปลงเป็น PDF ด้วย', M.Producer], ['วันที่สร้าง', pdfDate(M.CreationDate)], ['แก้ไขล่าสุด', pdfDate(M.ModDate)],
    ['มาตรฐาน', [D.pdfa, D.pdfx].filter(Boolean).join(' · ') || null], ['Fast Web View', D.linearized != null ? (D.linearized ? 'ใช่' : 'ไม่ใช่') : null],
    ['Tagged (เข้าถึงได้)', D.tagged != null ? (D.tagged ? 'ใช่' : 'ไม่ใช่') : null], ['บุ๊กมาร์ก', D.outlines != null ? yes(D.outlines) : null],
    ['ฟอร์มกรอกข้อมูล', D.fields ? `${D.fields} ช่อง${D.xfa ? ' (มี XFA)' : ''}` : (D.fields === 0 ? 'ไม่มี' : null)], ['เลเยอร์', D.layers ? D.layers + ' ชั้น' : null],
    ['ไฟล์แนบ', D.attachments ? 'มี' : null], ['JavaScript', D.js ? 'มี' : null], ['การเข้ารหัส', D.encrypted ? 'มี ' + (D.encInfo || '') : (D.encrypted === false ? 'ไม่มี' : null)],
    ['ข้อความภาษาไทย', A.thai ? (A.thai.thai ? `พบ ${A.thai.thai.toLocaleString('th-TH')} ตัวอักษร (ตรวจ ${A.thai.pages} หน้าแรก)` : (A.thai.chars ? 'ไม่พบอักษรไทย' : 'ไม่พบข้อความที่เลือกได้')) : null]
  ]));
  const famList = [...A.fams].filter(f => f !== 'Pattern');
  const colorPanel = h('section', { class: 'panel' }, h('h2', null, 'ระบบสี'),
    h('div', null, famList.length ? famList.map(f => famChip(f)) : h('span', { class: 'muted' }, 'ไม่พบ')),
    A.spots.size ? h('div', null, h('h3', null, 'สีพิเศษ (Spot)'), h('div', null, [...A.spots].map(s => famChip('Spot', s)))) : null,
    A.icc.size ? h('div', null, h('h3', null, 'โปรไฟล์ ICC ที่ใช้กับวัตถุ'), h('ul', { style: 'margin:4px 0 0;padding-left:20px' }, [...A.icc].map(x => h('li', null, x)))) : null,
    D.intents && D.intents.length ? h('div', null, h('h3', null, 'Output Intent'), h('ul', { style: 'margin:4px 0 0;padding-left:20px' }, D.intents.map(o => h('li', null, `${o.s || ''} ${o.id}${o.icc ? ' · ' + o.icc : ''}`)))) : null,
    A.shadings ? h('p', { class: 'muted' }, `ไล่เฉดสี (shading) ${A.shadings} จุด`) : null,
    h('p', { class: 'muted' }, 'นับจากคำสั่งสีในหน้า ภาพ ไล่เฉด และ transparency group')
  );
  wrap.append(h('div', { class: 'grid2' }, docPanel, colorPanel));

  // ตารางหน้า
  const pageRows = pages.map(p => {
    const dp = p.imgs.flatMap(r => r.uses.filter(u => u.page === p.i).map(u => u.dpi)).filter(Boolean);
    const extra = [];
    if (p.cb && p.mb && (Math.abs(p.cb.width - p.mb.width) > 0.5 || Math.abs(p.cb.height - p.mb.height) > 0.5)) extra.push(`MediaBox ${fmtMM(mm(p.mb.width))}×${fmtMM(mm(p.mb.height))}`);
    if (p.hasTrim) extra.push(`ตัดตก (Trim) ${fmtMM(mm(p.tb.width))}×${fmtMM(mm(p.tb.height))}`);
    if (p.hasBleed) extra.push(`Bleed ${fmtMM(mm(p.bb.width))}×${fmtMM(mm(p.bb.height))}`);
    if (p.uu !== 1) extra.push(`UserUnit ${p.uu}`);
    return h('tr', null,
      h('td', { class: 'num' }, p.i + 1),
      h('td', { class: 'num' }, `${fmtMM(mm(p.w))} × ${fmtMM(mm(p.h))}`),
      h('td', null, paperName(p.w, p.h) || '-'),
      h('td', null, orient(p.w, p.h) + (p.rot ? ` · หมุน ${p.rot}°` : '')),
      h('td', { class: 'num' }, `${Math.round(p.w)} × ${Math.round(p.h)}`),
      h('td', null, [...p.fams].filter(f => f !== 'Pattern').map(f => famChip(f))),
      h('td', { class: 'num' }, p.imgs.length || '-'),
      h('td', null, dp.length ? h('span', null, dpiChip(Math.min(...dp)), dp.length > 1 && Math.round(Math.max(...dp)) !== Math.round(Math.min(...dp)) ? dpiChip(Math.max(...dp)) : null) : '-'),
      h('td', null, h('small', { class: 'muted' }, extra.join(' · ')))
    );
  });
  wrap.append(h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, 'รายหน้า'), h('small', { class: 'muted' }, 'ขนาดตามที่เห็นบนจอ (CropBox) หน่วย มม. และ pt (1 pt = 1/72 นิ้ว)')),
    h('div', { class: 'tbl-wrap', style: 'max-height:440px' }, h('table', null,
      h('thead', null, h('tr', null, ['หน้า', 'มม.', 'กระดาษ', 'แนว', 'pt', 'สีที่ใช้', 'ภาพ', 'ความละเอียดภาพ', 'กรอบอื่นๆ'].map((t, i) => h('th', { class: [0, 1, 4, 6].includes(i) ? 'num' : '' }, t)))),
      h('tbody', null, pageRows)))));

  // ตารางภาพ
  if (imgs.length) {
    const sorted = imgs.slice().sort((a, b) => (a.uses[0]?.page ?? 1e9) - (b.uses[0]?.page ?? 1e9));
    wrap.append(h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, `รูปภาพ ${imgs.length} ภาพ`), h('small', { class: 'muted' }, 'dpi คำนวณจากพิกเซลจริงเทียบกับขนาดที่วางบนหน้า')),
      h('div', { class: 'tbl-wrap', style: 'max-height:440px' }, h('table', null,
        h('thead', null, h('tr', null, ['หน้า', 'พิกเซล', 'ขนาดที่วาง (มม.)', 'dpi', 'ระบบสี', 'บิต', 'รูปแบบ', 'ขนาดข้อมูล', 'โปร่งใส'].map((t, i) => h('th', { class: [1, 7].includes(i) ? 'num' : '' }, t)))),
        h('tbody', null, sorted.map(r => {
          const u = r.uses.slice().sort((a, b) => a.dpi - b.dpi)[0];
          const pg = [...new Set(r.uses.map(x => x.page + 1))];
          return h('tr', null,
            h('td', null, pg.length ? (pg.length > 3 ? `${pg.slice(0, 3).join(', ')} +${pg.length - 3}` : pg.join(', ')) : h('span', { class: 'muted' }, 'ไม่ได้วาง')),
            h('td', { class: 'num' }, `${r.meta.w} × ${r.meta.h}`),
            h('td', { class: 'num' }, u ? `${fmtMM(mm(u.wpt))} × ${fmtMM(mm(u.hpt))}` : '-'),
            h('td', null, u ? dpiChip(u.dpi) : '-'),
            h('td', null, famChip(r.meta.cs.fam, r.meta.cs.label)),
            h('td', { class: 'num' }, r.meta.bpc),
            h('td', null, r.meta.format),
            h('td', { class: 'num' }, fmtBytes(r.meta.bytes)),
            h('td', null, r.meta.smask ? 'SMask' : r.meta.mask ? 'Mask' : '-'));
        }))))));
  }
  // ตารางฟอนต์
  if (fonts.length) {
    wrap.append(h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', null, `ฟอนต์ ${fonts.length} ตัว`), h('small', { class: 'muted' }, 'ToUnicode = คัดลอก/ค้นหาข้อความได้ถูกต้อง')),
      h('div', { class: 'tbl-wrap', style: 'max-height:380px' }, h('table', null,
        h('thead', null, h('tr', null, ['ชื่อฟอนต์', 'ชนิด', 'การฝัง', 'Encoding', 'ToUnicode', 'หน้า'].map(t => h('th', null, t)))),
        h('tbody', null, fonts.sort((a, b) => a.name.localeCompare(b.name)).map(f => h('tr', null,
          h('td', null, f.name, f.thai ? h('span', { class: 'chip', style: 'margin-left:6px' }, 'ไทย') : null),
          h('td', null, f.type + (f.file ? ' · ' + f.file : '')),
          h('td', null, f.embedded ? h('span', { class: 'chip ok' }, f.subset ? 'ฝังบางส่วน (subset)' : 'ฝังทั้งชุด') : f.std14 ? h('span', { class: 'chip', title: 'ฟอนต์มาตรฐาน 14 ตัวที่โปรแกรมอ่าน PDF มีให้อยู่แล้ว (ไม่มีอักษรไทย)' }, 'ฟอนต์มาตรฐาน PDF') : h('span', { class: 'chip bad' }, 'ไม่ฝัง')),
          h('td', null, f.enc),
          h('td', null, f.toUnicode ? h('span', { class: 'chip ok' }, 'มี') : f.std14 ? h('span', { class: 'muted' }, 'ไม่จำเป็น') : h('span', { class: 'chip ' + (f.thai ? 'bad' : 'warn') }, 'ไม่มี')),
          h('td', null, (() => { const p = [...f.pages].map(x => x + 1); return p.length > 6 ? `${p.slice(0, 5).join(', ')} … (${p.length} หน้า)` : p.join(', '); })())
        )))))));
  }
  wrap.append(h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => copyReport(A) }, 'คัดลอกรายงานเป็นข้อความ')));
  return wrap;
}
async function copyReport(A) {
  const D = A.doc, M = D.meta || {}, L2 = [];
  L2.push(`ไฟล์: ${S.name}`, `ขนาดไฟล์: ${fmtBytes(S.bytes.length)}`, `PDF ${D.version}`, `จำนวนหน้า: ${A.pages.length}`);
  for (const k of ['Title', 'Author', 'Creator', 'Producer']) if (M[k]) L2.push(`${k}: ${M[k]}`);
  L2.push(`ระบบสี: ${colorSummary(A)}${A.spots.size ? ' (' + [...A.spots].join(', ') + ')' : ''}`);
  if (A.icc.size) L2.push(`ICC: ${[...A.icc].join(', ')}`);
  L2.push('', 'หน้า:');
  for (const p of A.pages) L2.push(`  ${p.i + 1}: ${fmtMM(mm(p.w))}×${fmtMM(mm(p.h))} มม. ${paperName(p.w, p.h)} ${orient(p.w, p.h)}${p.rot ? ' หมุน ' + p.rot : ''} · ภาพ ${p.imgs.length}`);
  const imgs = [...A.images.values()];
  if (imgs.length) { L2.push('', 'ภาพ:'); for (const r of imgs) { const u = r.uses[0]; L2.push(`  หน้า ${u ? u.page + 1 : '-'}: ${r.meta.w}×${r.meta.h} px · ${u ? Math.round(Math.min(...r.uses.map(x => x.dpi))) + ' dpi · ' : ''}${r.meta.cs.label} · ${r.meta.format} · ${fmtBytes(r.meta.bytes)}`); } }
  const fonts = [...A.fonts.values()];
  if (fonts.length) { L2.push('', 'ฟอนต์:'); for (const f of fonts) L2.push(`  ${f.name} · ${f.type} · ${f.embedded ? 'ฝัง' : 'ไม่ฝัง'} · ToUnicode ${f.toUnicode ? 'มี' : 'ไม่มี'}`); }
  try { await navigator.clipboard.writeText(L2.join('\n')); toast('คัดลอกรายงานแล้ว'); } catch { toast('คัดลอกไม่ได้ในหน้านี้'); }
}

/* ---------- แท็บ: จัดการหน้า ---------- */
const thumbCache = new Map();
let SOURCES = [];   // [{name, bytes, pj}] — 0 = ไฟล์ปัจจุบัน
let PLAN = [], SEL = new Set(), planDirty = false, nextId = 1, lastClicked = null;
const pageSizeCache = new Map();
function resetPlan() {
  SOURCES = [{ name: S.name, bytes: S.bytes, pj: S.pj }];
  const n = S.pj ? S.pj.numPages : (S.doc ? S.doc.getPageCount() : 0);
  PLAN = Array.from({ length: n }, (_, p) => ({ id: nextId++, src: 0, p, rot: 0, resize: null, blank: null }));
  SEL = new Set(); planDirty = false; pageSizeCache.clear();
}
async function srcPageSize(src, p) {
  const k = `${S.version}:${src}:${p}`; if (pageSizeCache.has(k)) return pageSizeCache.get(k);
  const pg = await SOURCES[src].pj.getPage(p + 1); const vp = pg.getViewport({ scale: 1 });
  const v = { w: vp.width, h: vp.height }; pageSizeCache.set(k, v); return v;
}
async function itemSize(it) {
  let w, hh;
  if (it.blank) { w = it.blank.w; hh = it.blank.h; }
  else { const s = await srcPageSize(it.src, it.p); w = s.w; hh = s.h; if (it.rot % 180) [w, hh] = [hh, w]; }
  if (it.resize) { const R = it.resize; let tw = R.w, th = R.h; const land = R.orient === 'auto' ? w > hh : R.orient === 'landscape'; if (land !== (tw > th)) [tw, th] = [th, tw]; w = tw; hh = th; }
  return { w, h: hh };
}
const thumbQueue = []; let thumbBusy = 0;
function renderThumb(src, p) {
  const key = `${S.version}:${src}:${p}`;
  if (thumbCache.has(key)) return thumbCache.get(key);
  const pr = new Promise((resolve) => { thumbQueue.push({ src, p, resolve }); pumpThumbs(); });
  thumbCache.set(key, pr); return pr;
}
async function pumpThumbs() {
  while (thumbBusy < 2 && thumbQueue.length) {
    const job = thumbQueue.shift(); thumbBusy++;
    (async () => {
      try {
        const pg = await SOURCES[job.src].pj.getPage(job.p + 1);
        const vp0 = pg.getViewport({ scale: 1 }); const sc = Math.min(2, 260 / Math.max(vp0.width, vp0.height));
        const vp = pg.getViewport({ scale: sc }); const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
        await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        job.resolve(c);
      } catch (e) { job.resolve(null); }
      thumbBusy--; pumpThumbs();
    })();
  }
}
function cloneCanvas(c) { const d = document.createElement('canvas'); d.width = c.width; d.height = c.height; d.getContext('2d').drawImage(c, 0, 0); return d; }

function pageCard(it, idx) {
  const thumb = h('div', { class: 'thumb' });
  const card = h('div', { class: 'pg' + (SEL.has(it.id) ? ' sel' : ''), draggable: 'true', 'data-id': it.id, tabindex: '0', role: 'button', 'aria-pressed': String(SEL.has(it.id)), 'aria-label': `หน้า ${idx + 1}` }, thumb);
  if (it.blank) { const r = it.blank.w / it.blank.h; thumb.append(h('div', { class: 'blank', style: `width:${r >= 1 ? 140 : 140 * r}px;height:${r >= 1 ? 140 / r : 140}px` })); }
  else renderThumb(it.src, it.p).then(c => { if (c) { const cc = cloneCanvas(c); cc.style.transform = `rotate(${it.rot}deg)` + (it.rot % 180 ? ` scale(${Math.min(1, 150 / Math.max(c.width, c.height))})` : ''); thumb.append(cc); } });
  if (it.resize) card.append(h('span', { class: 'badge' }, 'ปรับขนาด'));
  else if (it.blank) card.append(h('span', { class: 'badge' }, 'หน้าว่าง'));
  if (it.src > 0) card.append(h('span', { class: 'src', title: SOURCES[it.src].name }, 'ไฟล์ ' + (it.src + 1)));
  const sizeEl = h('small', { class: 'muted' }, '…');
  itemSize(it).then(s => { sizeEl.textContent = (paperName(s.w, s.h) || `${Math.round(mm(s.w))}×${Math.round(mm(s.h))}`) + ' ' + (s.w > s.h ? '▭' : '▯'); });
  card.append(h('div', { class: 'meta' }, h('b', null, idx + 1), sizeEl, it.src === 0 && !it.blank && it.p !== idx ? h('small', { class: 'muted', title: 'หน้าเดิม' }, '←' + (it.p + 1)) : null));
  const stop = e => e.stopPropagation();
  card.append(h('div', { class: 'acts' },
    h('button', { class: 'btn sm', type: 'button', title: 'หมุนซ้าย', 'aria-label': 'หมุนซ้าย', onclick: e => { stop(e); it.rot = (it.rot + 270) % 360; changed(); } }, ic('rotate-left')),
    h('button', { class: 'btn sm', type: 'button', title: 'หมุนขวา', 'aria-label': 'หมุนขวา', onclick: e => { stop(e); it.rot = (it.rot + 90) % 360; changed(); } }, ic('rotate-right')),
    h('button', { class: 'btn sm danger', type: 'button', title: 'ลบหน้านี้', 'aria-label': 'ลบหน้านี้', onclick: e => { stop(e); PLAN = PLAN.filter(x => x !== it); SEL.delete(it.id); changed(); } }, ic('trash-can'))));
  card.addEventListener('click', e => {
    if (e.shiftKey && lastClicked != null) {
      const a = PLAN.findIndex(x => x.id === lastClicked), b = PLAN.findIndex(x => x.id === it.id);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) SEL.add(PLAN[i].id);
    } else { SEL.has(it.id) ? SEL.delete(it.id) : SEL.add(it.id); }
    lastClicked = it.id; refreshSel();
  });
  card.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); card.click(); } if (e.key === 'Delete') { PLAN = PLAN.filter(x => x !== it); SEL.delete(it.id); changed(); } });
  card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(it.id)); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
  card.addEventListener('dragend', () => card.classList.remove('dragging'));
  card.addEventListener('dragover', e => { e.preventDefault(); $$('.pg.drop-before').forEach(x => x.classList.remove('drop-before')); card.classList.add('drop-before'); });
  card.addEventListener('dragleave', () => card.classList.remove('drop-before'));
  card.addEventListener('drop', e => {
    e.preventDefault(); card.classList.remove('drop-before');
    const id = +e.dataTransfer.getData('text/plain'); if (!id || id === it.id) return;
    const moving = SEL.has(id) ? PLAN.filter(x => SEL.has(x.id)) : PLAN.filter(x => x.id === id);
    const rest = PLAN.filter(x => !moving.includes(x)); const at = rest.indexOf(it);
    rest.splice(at < 0 ? rest.length : at, 0, ...moving); PLAN = rest; changed();
  });
  return card;
}
function changed() { planDirty = true; drawGrid(); }
function refreshSel() {
  for (const c of $$('.pg')) { const on = SEL.has(+c.dataset.id); c.classList.toggle('sel', on); c.setAttribute('aria-pressed', String(on)); }
  const info = $('#selInfo'); if (info) info.textContent = SEL.size ? `เลือก ${SEL.size} หน้า` : `${PLAN.length} หน้า · คลิกเพื่อเลือก, Shift+คลิกเลือกเป็นช่วง, ลากเพื่อย้าย`;
  for (const b of $$('[data-needsel]')) b.disabled = !SEL.size;
}
function drawGrid() {
  const g = $('#pgGrid'); if (!g) return;
  g.textContent = ''; PLAN.forEach((it, i) => g.append(pageCard(it, i)));
  if (!PLAN.length) g.append(h('p', { class: 'muted' }, 'ไม่มีหน้าเหลือ แทรกหน้าว่างหรือหน้าจากไฟล์อื่นได้'));
  const ap = $('#applyBar'); if (ap) ap.hidden = !planDirty;
  refreshSel();
}
const selItems = () => PLAN.filter(x => SEL.has(x.id));
const insertIndex = () => { const s = PLAN.map((x, i) => SEL.has(x.id) ? i : -1).filter(i => i >= 0); return s.length ? Math.max(...s) + 1 : PLAN.length; };
function paperSelect(id, def = 'A4') {
  return h('select', { id }, PAPERS.map(([n, w, hh]) => h('option', { value: n, selected: n === def }, `${n} (${fmtMM(w)}×${fmtMM(hh)} มม.)`)), h('option', { value: 'custom' }, 'กำหนดเอง (มม.)'));
}
function readPaper(selId, wId, hId) {
  const v = $('#' + selId).value;
  if (v === 'custom') { const w = parseFloat($('#' + wId).value), hh = parseFloat($('#' + hId).value); if (!(w > 0 && hh > 0)) return null; return { w: w * 72 / 25.4, h: hh * 72 / 25.4 }; }
  const p = PAPERS.find(x => x[0] === v); return { w: p[1] * 72 / 25.4, h: p[2] * 72 / 25.4 };
}
function customFields(selId, wId, hId) {
  const box = h('div', { class: 'row', hidden: true }, h('label', { class: 'field' }, h('span', null, 'กว้าง มม.'), h('input', { type: 'number', id: wId, value: '210', min: '10', step: '0.1' })), h('label', { class: 'field' }, h('span', null, 'สูง มม.'), h('input', { type: 'number', id: hId, value: '297', min: '10', step: '0.1' })));
  setTimeout(() => { const s = $('#' + selId); if (s) s.addEventListener('change', () => { box.hidden = s.value !== 'custom'; }); });
  return box;
}
async function dlgBlank() {
  const body = h('div', { style: 'display:grid;gap:10px' },
    h('label', { class: 'field' }, h('span', null, 'ขนาด'), h('select', { id: 'bkSize' }, h('option', { value: 'same' }, 'เท่ากับหน้าที่เลือก/หน้าสุดท้าย'), PAPERS.map(([n, w, hh]) => h('option', { value: n }, `${n} (${fmtMM(w)}×${fmtMM(hh)} มม.)`)))),
    h('label', { class: 'field' }, h('span', null, 'แนว'), h('select', { id: 'bkOr' }, h('option', { value: 'portrait' }, 'แนวตั้ง'), h('option', { value: 'landscape' }, 'แนวนอน'))),
    h('label', { class: 'field' }, h('span', null, 'จำนวนหน้า'), h('input', { type: 'number', id: 'bkN', value: '1', min: '1', max: '200' })));
  const ok = await modal('แทรกหน้าว่าง', body, [{ label: 'ยกเลิก', value: null }, { label: 'แทรก', value: 1, primary: true }]);
  if (!ok) return;
  let w, hh; const v = $('#bkSize').value;
  if (v === 'same') { const ref = selItems().slice(-1)[0] || PLAN[PLAN.length - 1]; const s = ref ? await itemSize(ref) : { w: 595.28, h: 841.89 }; w = s.w; hh = s.h; }
  else { const p = PAPERS.find(x => x[0] === v); w = p[1] * 72 / 25.4; hh = p[2] * 72 / 25.4; if ($('#bkOr').value === 'landscape') [w, hh] = [hh, w]; }
  const n = Math.max(1, Math.min(200, parseInt($('#bkN').value) || 1));
  const items = Array.from({ length: n }, () => ({ id: nextId++, src: 0, p: -1, rot: 0, resize: null, blank: { w, h: hh } }));
  PLAN.splice(insertIndex(), 0, ...items); changed();
}
async function dlgResize() {
  const body = h('div', { style: 'display:grid;gap:12px' },
    h('label', { class: 'field' }, h('span', null, 'ขนาดใหม่'), paperSelect('rsSize')), customFields('rsSize', 'rsW', 'rsH'),
    h('label', { class: 'field' }, h('span', null, 'แนว'), h('select', { id: 'rsOr' }, h('option', { value: 'auto' }, 'ตามหน้าเดิม'), h('option', { value: 'portrait' }, 'แนวตั้งทั้งหมด'), h('option', { value: 'landscape' }, 'แนวนอนทั้งหมด'))),
    h('div', { class: 'field' }, h('span', null, 'วิธีปรับ'),
      h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'rsMode', value: 'fit', checked: true }), h('span', null, h('b', null, 'ย่อ/ขยายเนื้อหาให้พอดี'), h('br'), h('small', { class: 'muted' }, 'คงสัดส่วน จัดกึ่งกลาง ตัวอักษรยังเป็นเวกเตอร์คมชัด'))),
      h('label', { class: 'opt' }, h('input', { type: 'radio', name: 'rsMode', value: 'canvas' }), h('span', null, h('b', null, 'เปลี่ยนเฉพาะขนาดกระดาษ'), h('br'), h('small', { class: 'muted' }, 'เนื้อหาขนาดเท่าเดิม วางกึ่งกลาง (ใช้เพิ่มขอบ หรือครอปขอบออก)')))),
    h('label', { class: 'opt' }, h('input', { type: 'checkbox', id: 'rsAll', checked: !SEL.size }), h('span', null, 'ใช้กับทุกหน้า (ไม่ติ๊ก = เฉพาะหน้าที่เลือก)')));
  const ok = await modal('ปรับขนาดหน้า', body, [{ label: 'ยกเลิก', value: null }, { label: 'ปรับขนาด', value: 1, primary: true }]);
  if (!ok) return;
  const P = readPaper('rsSize', 'rsW', 'rsH'); if (!P) { toast('ขนาดไม่ถูกต้อง'); return; }
  const mode = $('input[name="rsMode"]:checked').value, all = $('#rsAll').checked, orientV = $('#rsOr').value;
  const targets = all ? PLAN : selItems();
  for (const it of targets) it.resize = { w: Math.min(P.w, P.h), h: Math.max(P.w, P.h), mode, orient: orientV };
  changed(); toast(`ตั้งค่าขนาดใหม่ ${targets.length} หน้าแล้ว กด “นำไปใช้” ด้านล่างเพื่อสร้างไฟล์`, 4500);
}
async function insertFromFiles(files) {
  const at = insertIndex(); const items = [];
  files = [...files];
  const imgs = files.filter(isImageFile); const list = files.filter(f => !isImageFile(f)).map(f => ({ name: f.name, file: f }));
  if (imgs.length) { const r = await imagesDialog(imgs, 'insert'); if (r) list.push({ name: imgs.length > 1 ? `ภาพ ${imgs.length} ไฟล์` : imgs[0].name, bytes: r.bytes }); }
  if (!list.length) return;
  busy.on('กำลังเปิดไฟล์ที่จะแทรก');
  for (const f of list) {
    const b = f.bytes || new Uint8Array(await f.file.arrayBuffer()); if (!isPDF(b)) { toast(f.name + ' ไม่ใช่ PDF หรือภาพที่รองรับ'); continue; }
    try {
      const d = await PDFDocument.load(b, LOAD_OPTS); if (d.isEncrypted) { toast(f.name + ' ถูกล็อก แทรกไม่ได้'); continue; }
      const pj = await openPdfjs(b); const src = SOURCES.length; SOURCES.push({ name: f.name, bytes: b, pj });
      for (let p = 0; p < pj.numPages; p++) items.push({ id: nextId++, src, p, rot: 0, resize: null, blank: null });
    } catch (e) { toast('เปิด ' + f.name + ' ไม่ได้'); }
  }
  busy.off();
  if (items.length) { PLAN.splice(at, 0, ...items); changed(); toast(`แทรก ${items.length} หน้า`); }
}
function resizeLeaf(c, leaf, R) {
  const rot = (((c.lookup(leaf.get(N('Rotate'))) || PDFNumber.of(0)).asNumber() % 360) + 360) % 360;
  const nb = o => { const a = nums(c.lookup(o)); return a && a.length === 4 ? [Math.min(a[0], a[2]), Math.min(a[1], a[3]), Math.max(a[0], a[2]), Math.max(a[1], a[3])] : null; };
  const mb = nb(leaf.get(N('MediaBox'))) || [0, 0, 612, 792];
  const cb = nb(leaf.get(N('CropBox'))) || mb;
  const x0 = Math.max(mb[0], cb[0]), y0 = Math.max(mb[1], cb[1]), x1 = Math.min(mb[2], cb[2]), y1 = Math.min(mb[3], cb[3]);
  const bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
  const vw = rot % 180 ? bh : bw, vh = rot % 180 ? bw : bh;
  let TW = R.w, TH = R.h;
  const land = R.orient === 'auto' ? vw > vh : R.orient === 'landscape';
  if (land !== (TW > TH)) [TW, TH] = [TH, TW];
  const [uw, uh] = rot % 180 ? [TH, TW] : [TW, TH];
  const s = R.mode === 'fit' ? Math.min(uw / bw, uh / bh) : 1;
  const tx = (uw - bw * s) / 2 - x0 * s, ty = (uh - bh * s) / 2 - y0 * s;
  const pre = c.register(c.stream(`q ${f4(s)} 0 0 ${f4(s)} ${f4(tx)} ${f4(ty)} cm\n`));
  const post = c.register(c.stream('\nQ\n'));
  const cont = leaf.get(N('Contents')); const cl = c.lookup(cont);
  let refs = [];
  if (cl instanceof PDFArray) refs = cl.asArray(); else if (cont instanceof PDFRef) refs = [cont]; else if (cl instanceof PDFStream) refs = [c.register(cl)];
  leaf.set(N('Contents'), c.obj([pre, ...refs, post]));
  leaf.set(N('MediaBox'), c.obj([0, 0, uw, uh])); leaf.set(N('CropBox'), c.obj([0, 0, uw, uh]));
  for (const k of ['BleedBox', 'TrimBox', 'ArtBox']) leaf.delete(N(k));
  const an = c.lookup(leaf.get(N('Annots')));
  if (an instanceof PDFArray) for (const a of an.asArray()) {
    const ad = c.lookup(a); if (!(ad instanceof PDFDict)) continue; const r = nums(c.lookup(ad.get(N('Rect')))); if (!r) continue;
    ad.set(N('Rect'), c.obj([r[0] * s + tx, r[1] * s + ty, r[2] * s + tx, r[3] * s + ty]));
  }
}
async function buildFromPlan(items) {
  const doc = await PDFDocument.load(S.bytes, LOAD_OPTS);
  const c = doc.context; CUR = c;
  try {
    materializeInherited(doc);
    const leafRefs = doc.getPages().map(p => p.ref);
    const rootRef = doc.catalog.get(N('Pages'));
    // คัดลอกหน้าจากไฟล์อื่นครั้งเดียวต่อไฟล์ (ทรัพยากรที่ใช้ร่วมกันไม่ซ้ำ)
    const extCopies = new Map();
    for (const src of new Set(items.filter(x => x.src > 0 && !x.blank).map(x => x.src))) {
      const ed = await PDFDocument.load(SOURCES[src].bytes, LOAD_OPTS);
      const idxs = [...new Set(items.filter(x => x.src === src && !x.blank).map(x => x.p))];
      const copied = await doc.copyPages(ed, idxs);
      const m = new Map(); idxs.forEach((p, i) => m.set(p, copied[i])); extCopies.set(src, m);
    }
    const used = new Set(), out = [], made = [];
    // รอบแรก: สร้าง/โคลนหน้าจากต้นฉบับที่ยังไม่ถูกแก้ ก่อนหมุนหรือปรับขนาด
    for (const it of items) {
      let ref, leaf;
      if (it.blank) { leaf = c.obj({ Type: 'Page', MediaBox: [0, 0, it.blank.w, it.blank.h], Resources: {} }); ref = c.register(leaf); }
      else {
        let baseRef, baseLeaf;
        if (it.src === 0) { baseRef = leafRefs[it.p]; baseLeaf = c.lookup(baseRef); }
        else { const pg = extCopies.get(it.src).get(it.p); baseRef = pg.ref; baseLeaf = pg.node; }
        const key = it.src + ':' + it.p;
        if (!used.has(key)) { used.add(key); ref = baseRef; leaf = baseLeaf; }
        else { leaf = baseLeaf.clone(c); leaf.delete(N('Annots')); leaf.delete(N('StructParents')); ref = c.register(leaf); }
      }
      made.push([it, ref, leaf]);
    }
    for (const [it, ref, leaf] of made) {
      leaf.set(N('Parent'), rootRef);
      if (it.rot) { const cur = num(c.lookup(leaf.get(N('Rotate')))) || 0; leaf.set(N('Rotate'), PDFNumber.of((((cur + it.rot) % 360) + 360) % 360)); }
      if (it.resize) resizeLeaf(c, leaf, it.resize);
      out.push(ref);
    }
    const root = c.lookup(rootRef);
    root.set(N('Kids'), c.obj(out)); root.set(N('Count'), PDFNumber.of(out.length));
    return await saveDoc(doc);
  } finally { CUR = null; }
}
async function applyPlan() {
  if (!PLAN.length) { toast('ต้องมีอย่างน้อย 1 หน้า'); return; }
  busy.on('กำลังสร้างไฟล์ใหม่');
  try {
    const before = PLAN.length;
    const bytes = await buildFromPlan(PLAN);
    busy.off(); await commit(bytes, 'จัดหน้า'); toast(`สร้างไฟล์ใหม่ ${before} หน้า ขนาด ${fmtBytes(bytes.length)}`);
  } catch (e) { busy.off(); console.error(e); toast('ทำไม่สำเร็จ: ' + (e.message || e)); }
}
async function extractSelected() {
  const items = selItems(); if (!items.length) return;
  busy.on('กำลังแยกหน้าที่เลือก');
  try {
    const bytes = await buildFromPlan(items); busy.off();
    const nums_ = items.filter(x => x.src === 0 && !x.blank).map(x => x.p + 1);
    await saveBlob(`${S.base}_หน้า${nums_.length && nums_.length <= 6 ? nums_.join('-') : items.length + 'หน้า'}.pdf`, new Blob([bytes], { type: 'application/pdf' }));
  } catch (e) { busy.off(); toast('ทำไม่สำเร็จ: ' + (e.message || e)); }
}
function moveSel(dir) {
  const ids = SEL; if (!ids.size) return;
  const list = PLAN.slice();
  if (dir < 0) { for (let i = 1; i < list.length; i++) if (ids.has(list[i].id) && !ids.has(list[i - 1].id)) [list[i - 1], list[i]] = [list[i], list[i - 1]]; }
  else { for (let i = list.length - 2; i >= 0; i--) if (ids.has(list[i].id) && !ids.has(list[i + 1].id)) [list[i + 1], list[i]] = [list[i], list[i + 1]]; }
  PLAN = list; changed();
}
async function viewPages() {
  if (SOURCES[0] && SOURCES[0].pj !== S.pj) resetPlan();
  const B = (label, fn, opts = {}) => h('button', { class: 'btn sm' + (opts.cls ? ' ' + opts.cls : ''), type: 'button', onclick: fn, 'data-needsel': opts.sel ? '' : null, title: opts.title || null }, opts.icon ? ic(opts.icon) : null, label);
  const tools = h('div', { class: 'pg-tools' }, h('div', { class: 'row' },
    B('เลือกทั้งหมด', () => { PLAN.forEach(x => SEL.add(x.id)); refreshSel(); }, { icon: 'check-double' }),
    B('ล้างการเลือก', () => { SEL.clear(); refreshSel(); }, { icon: 'eraser' }),
    B('เลือกหน้าคี่', () => { SEL.clear(); PLAN.forEach((x, i) => i % 2 === 0 && SEL.add(x.id)); refreshSel(); }),
    B('เลือกหน้าคู่', () => { SEL.clear(); PLAN.forEach((x, i) => i % 2 === 1 && SEL.add(x.id)); refreshSel(); }),
    h('span', { class: 'muted' }, '|'),
    B('หมุนซ้าย', () => { selItems().forEach(x => x.rot = (x.rot + 270) % 360); changed(); }, { sel: 1, icon: 'rotate-left' }),
    B('หมุนขวา', () => { selItems().forEach(x => x.rot = (x.rot + 90) % 360); changed(); }, { sel: 1, icon: 'rotate-right' }),
    B('เลื่อนไปก่อน', () => moveSel(-1), { sel: 1, icon: 'arrow-left' }),
    B('เลื่อนไปหลัง', () => moveSel(1), { sel: 1, icon: 'arrow-right' }),
    B('ทำสำเนา', () => { const out = []; for (const x of PLAN) { out.push(x); if (SEL.has(x.id)) out.push({ ...x, id: nextId++ }); } PLAN = out; changed(); }, { sel: 1, icon: 'copy' }),
    B('ลบหน้าที่เลือก', () => { PLAN = PLAN.filter(x => !SEL.has(x.id)); SEL.clear(); changed(); }, { sel: 1, cls: 'danger', icon: 'trash-can' }),
    h('span', { class: 'muted' }, '|'),
    B('หน้าว่าง', dlgBlank, { icon: 'file-circle-plus' }),
    B('แทรก PDF / ภาพ', () => $('#fileInsert').click(), { icon: 'file-import', title: 'แทรก PDF, JPG, PNG, TIFF ต่อจากหน้าที่เลือก หรือท้ายไฟล์' }),
    B('ปรับขนาดหน้า', dlgResize, { icon: 'up-right-and-down-left-from-center' }),
    B('แยกหน้าที่เลือกเป็นไฟล์ใหม่', extractSelected, { sel: 1, icon: 'scissors' }),
    B('แยกเป็นหลายไฟล์…', dlgSplit, { icon: 'file-export', title: 'แบ่งไฟล์ทุก N หน้า, เป็นจำนวนไฟล์, ตามช่วงที่กำหนด หรือตามบุ๊กมาร์ก แล้วบันทึกเป็น ZIP' }),
    B('บันทึกหน้าที่เลือกเป็นภาพ', () => exportDialog(selItems()), { sel: 1, icon: 'image' })
  ), h('div', { class: 'row', style: 'margin-top:6px;justify-content:space-between' }, h('small', { class: 'muted', id: 'selInfo' }),
    h('div', { class: 'applybar', id: 'applyBar', hidden: !planDirty, role: 'status' },
      h('span', null, 'มีการแก้ไขหน้าที่ยังไม่ได้นำไปใช้'),
      h('button', { class: 'btn sm', type: 'button', onclick: () => { resetPlan(); drawGrid(); } }, ic('xmark'), 'ยกเลิกการเปลี่ยนแปลง'),
      h('button', { class: 'btn sm primary', type: 'button', onclick: applyPlan }, ic('check'), 'นำไปใช้'))));
  const panel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', null, 'จัดการหน้า'), h('small', { class: 'muted' }, 'เนื้อหาในหน้าไม่ถูกแตะ ตัวอักษรยังค้นหาได้ ฟอร์ม/ลิงก์คงอยู่')),
    tools, h('div', { class: 'pg-grid', id: 'pgGrid' }));
  setTimeout(drawGrid);
  return panel;
}
