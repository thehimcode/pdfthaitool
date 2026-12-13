// สร้างรุ่นสำหรับขึ้นโฮสต์ และรุ่นไฟล์เดียวแบบออฟไลน์
// ใช้งาน:  node tools/build-site.mjs
//   → dist/web/                       อัปโหลดทั้งโฟลเดอร์ขึ้นโฮสต์ (ติดตั้งเป็นโปรแกรมได้ = PWA, ไลบรารีอยู่บนโฮสต์เอง ไม่พึ่ง CDN)
//   → dist/web/pdf-thai-tool-offline.html   ไฟล์เดียวรวมทุกอย่าง (ปุ่ม “ดาวน์โหลดไฟล์เดียว” บนหน้าแรกชี้มาที่ไฟล์นี้)
// ไลบรารีดาวน์โหลดจาก npm ตามเวอร์ชันที่ตรึงไว้ ตรวจ sha512 ตาม registry แล้วเก็บแคชไว้ที่ tools/.cache (ไม่อยู่ใน git)
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync, statSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, 'tools', '.cache');
const out = join(root, 'dist', 'web');

// ---------- เวอร์ชันที่ตรึงไว้ (ต้องตรงกับ CDN ใน index.html / LIB ใน 01-core.js) ----------
const PKGS = {
  'pdf-lib': '1.17.1',
  'pdfjs-dist': '3.11.174',
  'fflate': '0.8.2',
  'utif': '3.1.0',
  'harfbuzzjs': '0.4.6',
  '@fortawesome/fontawesome-free': '6.7.2',
  'qrcode-generator': '1.4.4',
  '@fontsource/chakra-petch': '5.3.1',
  '@fontsource/ibm-plex-sans-thai': '5.3.1',
  '@fontsource/ibm-plex-mono': '5.3.2'
};
const SARABUN_RAW = 'https://raw.githubusercontent.com/google/fonts/0e4aaa3b703482fef38ee7385c92084070befd99/ofl/sarabun/';
// ฟอนต์หน้าจอ (เดิมโหลดจาก Google Fonts): ครอบครัว → น้ำหนักที่ใช้; เก็บเฉพาะชุดอักษรไทย/ละติน
const UI_FONTS = { 'chakra-petch': [500, 600], 'ibm-plex-sans-thai': [400, 500, 600], 'ibm-plex-mono': [400, 500] };
const KEEP_SUBSETS = /-(thai|latin|latin-ext)-\d+-normal\.woff2$/;

// ---------- ดาวน์โหลด + แตก npm tarball ----------
async function getBytes(url) {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
async function cached(name, fetcher) {
  const p = join(cacheDir, name.replace(/[\/@]/g, '_'));
  if (existsSync(p)) return readFileSync(p);
  const b = await fetcher(); mkdirSync(cacheDir, { recursive: true }); writeFileSync(p, b); return b;
}
function untar(buf) {
  const files = new Map(); let off = 0, pax = null;
  const str = (o, n) => buf.toString('utf8', o, o + n).replace(/\0.*$/s, '');
  while (off + 512 <= buf.length) {
    const name0 = str(off, 100); if (!name0) break;
    const size = parseInt(str(off + 124, 12).trim() || '0', 8), type = str(off + 156, 1), prefix = str(off + 345, 155);
    const data = buf.subarray(off + 512, off + 512 + size);
    if (type === 'x') { const m = /\d+ path=([^\n]*)\n/.exec(data.toString('utf8')); pax = m ? m[1] : null; }
    else if (type === '0' || type === '' || type === '\0') {
      const full = pax || (prefix ? prefix + '/' + name0 : name0); pax = null;
      files.set(full.replace(/^[^/]+\//, ''), Buffer.from(data));   // ตัด "package/"
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}
async function pkg(name) {
  const ver = PKGS[name];
  const tgz = await cached(`${name}@${ver}.tgz`, async () => {
    const meta = JSON.parse((await getBytes(`https://registry.npmjs.org/${name}/${ver}`)).toString());
    const b = await getBytes(meta.dist.tarball);
    const [alg, want] = meta.dist.integrity.split('-');
    const got = createHash(alg).update(b).digest('base64');
    if (got !== want) throw new Error(`${name}@${ver}: ${alg} ไม่ตรงกับ registry`);
    return b;
  });
  return untar(gunzipSync(tgz));
}
const need = (files, p, pk) => { const b = files.get(p); if (!b) throw new Error(`ไม่พบ ${p} ใน ${pk}`); return b; };

// ---------- รวบรวมไลบรารี → แผนที่ vendor/<path> → bytes ----------
console.log('เตรียมไลบรารี…');
const V = new Map();
{
  const f = await pkg('pdf-lib'); V.set('pdf-lib.min.js', need(f, 'dist/pdf-lib.min.js', 'pdf-lib'));
}
{
  const f = await pkg('pdfjs-dist');
  V.set('pdf.min.js', need(f, 'build/pdf.min.js', 'pdfjs-dist'));
  V.set('pdf.worker.min.js', need(f, 'build/pdf.worker.min.js', 'pdfjs-dist'));
  for (const [p, b] of f) if (/^(cmaps|standard_fonts)\//.test(p)) V.set(p, b);
}
V.set('fflate.js', need(await pkg('fflate'), 'umd/index.js', 'fflate'));
V.set('UTIF.js', need(await pkg('utif'), 'UTIF.js', 'utif'));
{
  const f = await pkg('harfbuzzjs'); for (const n of ['hb.js', 'hbjs.js', 'hb.wasm']) V.set('hb/' + n, need(f, n, 'harfbuzzjs'));
}
{
  const f = await pkg('@fortawesome/fontawesome-free');
  for (const n of ['css/fontawesome.min.css', 'css/solid.min.css', 'webfonts/fa-solid-900.woff2', 'webfonts/fa-solid-900.ttf']) V.set('fa/' + n, need(f, n, 'fontawesome'));
}
{
  const f = await pkg('qrcode-generator'); V.set('qrcode.js', f.get('qrcode.min.js') || need(f, 'qrcode.js', 'qrcode-generator'));
}
for (const w of ['Regular', 'Bold']) V.set(`sarabun/Sarabun-${w}.ttf`, await cached(`Sarabun-${w}.ttf`, () => getBytes(SARABUN_RAW + `Sarabun-${w}.ttf`)));
// ฟอนต์หน้าจอ: รวม @font-face ของทุกครอบครัวเป็น fonts.css (ใช้ woff2 อย่างเดียว ทุกเบราว์เซอร์ปัจจุบันรองรับ)
const fontFaces = [];   // [{ css (ใช้ URL_PLACEHOLDER), file }]
for (const [fam, weights] of Object.entries(UI_FONTS)) {
  const f = await pkg('@fontsource/' + fam);
  for (const w of weights) {
    const css = need(f, `${w}.css`, fam).toString();
    for (const block of css.match(/@font-face\s*{[^}]*}/g) || []) {
      const m = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(block);
      if (!m || !KEEP_SUBSETS.test(m[1])) continue;
      V.set('fonts/' + m[1], need(f, 'files/' + m[1], fam));
      fontFaces.push({ file: m[1], css: block.replace(/src:[^;]+;/, 'src: url(@@URL@@) format("woff2");') });
    }
  }
}
const fontsCss = url => fontFaces.map(x => x.css.replace('@@URL@@', url(x.file))).join('\n');
V.set('fonts/fonts.css', Buffer.from(fontsCss(f => f)));

// ---------- แก้ index.html ----------
const src = readFileSync(join(root, 'index.html'), 'utf8');
const CDN = {
  'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js': 'pdf-lib.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': 'pdf.min.js',
  'https://cdn.jsdelivr.net/npm/fflate@0.8.2/umd/index.js': 'fflate.js',
  'https://cdn.jsdelivr.net/npm/utif@3.1.0/UTIF.js': 'UTIF.js',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/fontawesome.min.css': 'fa/css/fontawesome.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.7.2/css/solid.min.css': 'fa/css/solid.min.css'
};
const GF = /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\s*<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>\s*<link href="https:\/\/fonts\.googleapis\.com\/css2[^"]*" rel="stylesheet">/;
if (!GF.test(src)) throw new Error('ไม่พบลิงก์ Google Fonts ใน index.html (แก้ GF ใน build-site.mjs)');
for (const u of Object.keys(CDN)) if (!src.includes(u)) throw new Error('ไม่พบใน index.html: ' + u);
const left = src.match(/https:\/\/(cdnjs|cdn\.jsdelivr|fonts\.g)[^"']*/g)?.filter(u => !CDN[u] && !/fonts\.g/.test(u));
if (left && left.length) throw new Error('ยังมี CDN ที่ไม่ได้แปลง: ' + left.join(', '));
const firstScript = '<script src="https://cdnjs.cloudflare.com/ajax/libs/pdf-lib';
const localLib = obj => `<script>window.LOCAL_LIB = ${obj};</script>\n`;

const WEB_LIB = {
  pdfWorker: 'vendor/pdf.worker.min.js', cmaps: 'vendor/cmaps/', stdFonts: 'vendor/standard_fonts/',
  hbJs: 'vendor/hb/hb.js', hbjsJs: 'vendor/hb/hbjs.js', hbWasm: 'vendor/hb/hb.wasm',
  sarabun: { regular: 'vendor/sarabun/Sarabun-Regular.ttf', bold: 'vendor/sarabun/Sarabun-Bold.ttf' },
  qrcode: 'vendor/qrcode.js', pwa: true, offlineFile: 'pdf-thai-tool-offline.html'
};

// ---------- รุ่นเว็บไซต์ ----------
console.log('สร้าง dist/web …');
rmSync(out, { recursive: true, force: true });
const put = (rel, data) => { const p = join(out, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };
const copyDir = rel => { for (const n of readdirSync(join(root, rel))) { const r = rel + '/' + n; if (statSync(join(root, r)).isDirectory()) copyDir(r); else put(r, readFileSync(join(root, r))); } };
copyDir('css'); copyDir('js'); copyDir('assets');
for (const [p, b] of V) put('vendor/' + p, b);

let web = src.replace(GF, '<link rel="stylesheet" href="vendor/fonts/fonts.css">');
for (const [u, p] of Object.entries(CDN)) web = web.replace(u, 'vendor/' + p);
web = web.replace('<link rel="icon"', [
  '<meta name="theme-color" content="#10B981">',
  '<meta name="description" content="อ่านและจัดการ PDF ภาษาไทยในเบราว์เซอร์ ไฟล์ไม่ถูกอัปโหลด">',
  '<link rel="manifest" href="manifest.webmanifest">',
  '<link rel="apple-touch-icon" href="assets/icon-192.png">',
  '<link rel="icon"'].join('\n'));
web = web.replace('<script src="vendor/pdf-lib.min.js">', localLib(JSON.stringify(WEB_LIB)) + '<script src="vendor/pdf-lib.min.js">');
put('index.html', web);

const IMG_TYPES = { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/tiff': ['.tif', '.tiff'], 'image/webp': ['.webp'], 'image/gif': ['.gif'], 'image/bmp': ['.bmp'] };
put('manifest.webmanifest', JSON.stringify({
  name: 'เครื่องมือ PDF ไทย', short_name: 'PDF ไทย', lang: 'th', dir: 'ltr',
  description: 'อ่านและจัดการ PDF ภาษาไทย ทำงานในเครื่องทั้งหมด ไม่อัปโหลดไฟล์',
  start_url: './', scope: './', display: 'standalone', background_color: '#ffffff', theme_color: '#10B981',
  icons: [
    { src: 'assets/pdf-manager-mint-logo.svg', sizes: 'any', type: 'image/svg+xml' },
    { src: 'assets/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'assets/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ],
  file_handlers: [{ action: './', accept: { 'application/pdf': ['.pdf'], ...IMG_TYPES } }]
}, null, 2));

// ไฟล์ที่ service worker เก็บไว้ตั้งแต่ติดตั้ง (cmaps/standard_fonts เก็บเมื่อถูกใช้ครั้งแรก, ไฟล์ออฟไลน์ไม่เก็บ)
const list = [];
const walk = rel => { for (const n of readdirSync(join(out, rel))) { const r = rel ? rel + '/' + n : n; if (statSync(join(out, r)).isDirectory()) walk(r); else list.push(r); } };
walk('');
const precache = list.filter(p => !/^vendor\/(cmaps|standard_fonts)\//.test(p) && !/^vendor\/fa\/webfonts\/.*\.ttf$/.test(p) && p !== 'index.html').sort();
const hash = createHash('sha256'); for (const p of ['index.html', ...precache]) hash.update(p).update(readFileSync(join(out, p)));
const VERSION = hash.digest('hex').slice(0, 12);
put('sw.js', `// สร้างโดย tools/build-site.mjs — ห้ามแก้ตรงนี้
const CACHE = 'pdfthai-${VERSION}';
const PRECACHE = ${JSON.stringify(['./', ...precache])};
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pdfthai-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {   // หน้าโปรแกรม: ใช้ที่เก็บไว้ (เปิดได้แม้ออฟไลน์) ไฟล์ดาวน์โหลดออฟไลน์ไปเอาจากเครือข่าย
    if (url.pathname.endsWith('.html') && !url.pathname.endsWith('/index.html')) return;
    e.respondWith(caches.match('./', { cacheName: CACHE }).then(r => r || fetch(req)));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true }); if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && /\\/vendor\\/(cmaps|standard_fonts)\\//.test(url.pathname)) c.put(req, res.clone());
    return res;
  }));
});
`);
put('.htaccess', `# สำหรับโฮสต์ Apache (cPanel/DirectAdmin ฯลฯ) — โฮสต์อื่นไม่ใช้ไฟล์นี้
AddType application/manifest+json .webmanifest
AddType application/wasm .wasm
AddType font/woff2 .woff2
AddType font/ttf .ttf
AddCharset utf-8 .html .js .css .webmanifest
<IfModule mod_headers.c>
  # ให้เบราว์เซอร์ตรวจเวอร์ชันใหม่ทุกครั้ง (โปรแกรมอัปเดตตัวเองผ่าน sw.js)
  <FilesMatch "^(sw\\.js|index\\.html|manifest\\.webmanifest)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
  <FilesMatch "offline\\.html$">
    Header set Content-Disposition "attachment; filename=pdf-thai-tool.html"
  </FilesMatch>
</IfModule>
`);

// ---------- รุ่นไฟล์เดียวออฟไลน์ ----------
console.log('สร้างไฟล์เดียวออฟไลน์…');
const MIME = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', jpg: 'image/jpeg', webp: 'image/webp' };
const dataUri = (mime, b) => `data:${mime};base64,${b.toString('base64')}`;
const vjs = p => V.get(p).toString('utf8').replace(/<\/script/gi, '<\\/script');   // กัน </script ในโค้ดไลบรารี
const appJs = p => { const s = readFileSync(join(root, p), 'utf8'); if (/<\/script/i.test(s)) throw new Error('พบ </script ใน ' + p); return s; };
const faCss = p => V.get('fa/css/' + p).toString().replace(/src:url\(\.\.\/webfonts\/fa-solid-900\.woff2\)[^;}]*/g,
  `src:url(${dataUri('font/woff2', V.get('fa/webfonts/fa-solid-900.woff2'))}) format("woff2")`);
let off = src.replace(/(src|href)="(assets\/[^"]+)"/g, (_, a, p) => {
  const mime = MIME[p.split('.').pop().toLowerCase()]; if (!mime) throw new Error('ไม่รู้จักชนิดไฟล์: ' + p);
  return `${a}="${dataUri(mime, readFileSync(join(root, p)))}"`;
});
off = off.replace(GF, () => `<style>\n${fontsCss(f => dataUri('font/woff2', V.get('fonts/' + f)))}\n</style>`);
off = off.replace(/<link rel="stylesheet" href="(https:[^"]+)">/g, (m, u) => {
  if (!CDN[u]) throw new Error('ไม่รู้จัก ' + u);
  const css = faCss(CDN[u].split('/').pop());
  if (/url\(\.\.\//.test(css)) throw new Error('ยังมี url(../) ใน ' + u);
  return `<style>\n${css}\n</style>`;
});
off = off.replace(/<link rel="stylesheet" href="(css\/[^"]+)">/g, (_, p) => `<style>\n${readFileSync(join(root, p), 'utf8')}</style>`);
const OFF_LIB = `{
  pdfWorker: URL.createObjectURL(new Blob([Uint8Array.from(atob("${V.get('pdf.worker.min.js').toString('base64')}"), c => c.charCodeAt(0))], { type: 'text/javascript' })),
  hbJs: "${dataUri('text/javascript', V.get('hb/hb.js'))}",
  hbjsJs: "${dataUri('text/javascript', V.get('hb/hbjs.js'))}",
  hbWasm: "${dataUri('application/wasm', V.get('hb/hb.wasm'))}",
  sarabun: { regular: "${dataUri('font/ttf', V.get('sarabun/Sarabun-Regular.ttf'))}", bold: "${dataUri('font/ttf', V.get('sarabun/Sarabun-Bold.ttf'))}" },
  qrcode: "${dataUri('text/javascript', V.get('qrcode.js'))}",
  offline: true
}`;
off = off.replace(firstScript, localLib(OFF_LIB) + firstScript);
off = off.replace(/<script src="(https:[^"]+)"><\/script>/g, (m, u) => { if (!CDN[u]) throw new Error('ไม่รู้จัก ' + u); return `<script>\n${vjs(CDN[u])}\n</script>`; });
off = off.replace(/<script src="(js\/[^"]+)"><\/script>/g, (_, p) => `<script>\n${appJs(p)}\n</script>`);
if (/(src|href)="https:/.test(off.replace(/<script>[\s\S]*?<\/script>/g, ''))) throw new Error('ไฟล์ออฟไลน์ยังอ้างอิง https อยู่');
put('pdf-thai-tool-offline.html', off);

const size = p => (statSync(join(out, p)).size / 1024 / 1024).toFixed(2) + ' MB';
let total = 0; for (const p of list) total += statSync(join(out, p)).size;
console.log(`เสร็จ: ${out}`);
console.log(`  เว็บไซต์ ${list.length + 3} ไฟล์ (${(total / 1024 / 1024).toFixed(1)} MB) · sw เวอร์ชัน ${VERSION}`);
console.log(`  ไฟล์เดียวออฟไลน์ ${size('pdf-thai-tool-offline.html')}`);
