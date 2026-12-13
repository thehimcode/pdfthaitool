// รวมโปรเจกต์เป็นไฟล์ HTML ไฟล์เดียว (สำหรับส่งต่อ หรือเผยแพร่เป็น artifact บน Claude)
// ใช้งาน:  node tools/build-single.mjs   → ได้ไฟล์ dist/pdf-thai-tool.html
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let html = readFileSync(join(root, 'index.html'), 'utf8');

// ฝังไฟล์ใน assets/ (โลโก้, favicon) เป็น data URI ทำก่อนรวม js/css เพื่อแตะเฉพาะ markup ใน index.html
const MIME = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', jpg: 'image/jpeg', webp: 'image/webp' };
html = html.replace(/(src|href)="(assets\/[^"]+)"/g, (_, attr, p) => {
  const mime = MIME[p.split('.').pop().toLowerCase()];
  if (!mime) throw new Error(`ไม่รู้จักชนิดไฟล์: ${p}`);
  return `${attr}="data:${mime};base64,${readFileSync(join(root, p)).toString('base64')}"`;
});

const safe = s => {
  if (/<\/script/i.test(s)) throw new Error('พบ </script ในโค้ด จะทำให้ไฟล์เดียวพัง');
  return s;
};
html = html.replace(/<link rel="stylesheet" href="(css\/[^"]+)">/g,
  (_, p) => `<style>\n${readFileSync(join(root, p), 'utf8')}</style>`);
html = html.replace(/<script src="(js\/[^"]+)"><\/script>/g,
  (_, p) => `<script>\n${safe(readFileSync(join(root, p), 'utf8'))}\n</script>`);

mkdirSync(join(root, 'dist'), { recursive: true });
const out = join(root, 'dist', 'pdf-thai-tool.html');
writeFileSync(out, html);
console.log(`สร้างแล้ว: ${out} (${(html.length / 1024).toFixed(0)} KB)`);
