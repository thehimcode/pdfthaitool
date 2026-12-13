# เครื่องมือ PDF ไทย — บริบทสำหรับ Claude Code

โปรแกรมอ่านและจัดการ PDF ที่ทำงานในเบราว์เซอร์ทั้งหมด (client-side) ไม่มีเซิร์ฟเวอร์ ไม่อัปโหลดไฟล์
ผู้ใช้เป็นคนไทย: **ตอบและเขียนข้อความบนหน้าจอเป็นภาษาไทย** คอมเมนต์ในโค้ดเป็นภาษาไทย

## หลักการที่ผู้ใช้กำหนด (ห้ามละเมิด)
1. รองรับภาษาไทยให้ดีที่สุด (ชื่อไฟล์ไทย, metadata ไทย/TIS-620, ฟอนต์ไทย, อักษร PUA ของฟอนต์ไทยรุ่นเก่า)
2. **ไม่ยุ่งกับเนื้อหาในไฟล์** ถ้าไม่จำเป็น: ข้อความ/เวกเตอร์คงเดิม, ไม่แก้ Producer/ModDate (`updateMetadata:false`),
   บันทึกด้วย `updateFieldAppearances:false` (ไม่งั้นฟอร์มไทยพัง), ฟีเจอร์ที่เปลี่ยนเนื้อหา (เช่นแปลงเป็นภาพ) ต้องเป็นตัวเลือกที่ผู้ใช้ติ๊กเองพร้อมคำเตือน
3. ใช้ผลลัพธ์เฉพาะเมื่อดีขึ้นจริง (เช่น บีบอัดแล้วต้องเล็กลง) และมีปุ่ม “ย้อนกลับ” เสมอ
4. ภาพ/การพิมพ์อิงความละเอียดจริงของต้นฉบับ (`pageImgDpi`, `exportDpiOrig`, `printDpiOrig`)

## โครงสร้าง
```
index.html                 หน้าหลัก โหลด css/js ตามลำดับ (ไม่ต้อง build ดับเบิลคลิกเปิดได้)
css/style.css              สไตล์ทั้งหมด ใช้ CSS variables (:root) รองรับโหมดมืด
js/vendor/gray-jpeg-encoder.js   ตัวเข้ารหัส JPEG เทา 1 ช่อง (ดัดแปลงจาก jpeg-js, BSD)
js/01-core.js              ตัวช่วยพื้นฐาน, modal/toast/busy, การบันทึกไฟล์, ขนาดกระดาษ, ตัวช่วย pdf-lib,
                           ถอดสตรีม/predictor, ระบบสี/ICC, ตัวอ่าน content stream (parseContent), ถอดภาพเป็นพิกเซล
js/02-document.js          เปิดไฟล์, ประวัติ/ย้อนกลับ, saveDoc + collectGarbage, วิเคราะห์ไฟล์ (analyze)
js/03-views-info-pages.js  แถบบน/แท็บ, หน้าว่าง, แท็บข้อมูลไฟล์, แท็บจัดการหน้า (PLAN → buildFromPlan, resizeLeaf)
js/03b-preflight.js        ตรวจไฟล์ก่อนส่งโรงพิมพ์ (แผงบนสุดของแท็บข้อมูลไฟล์): ฟอนต์ฝัง, dpi ภาพ, RGB/CMYK, ระยะตัดตก,
                           ขนาดหน้า ฯลฯ ใช้ผล analyze() + imposePages() อ่านอย่างเดียว เกณฑ์อยู่ที่ PF_PROFILES
js/03c-split.js            แยกเป็นหลายไฟล์ (ทุก N หน้า/จำนวนไฟล์/ช่วงที่กำหนด/บุ๊กมาร์ก) หน้าต่างจากแท็บจัดการหน้า
                           ใช้ copyPages ต่อไฟล์ + คัดลอก Info/XMP/OutputIntents ส่งออกด้วย deliverFiles (ZIP/โฟลเดอร์)
js/04-compress-gray.js     บีบอัด (ภาพ, รวมสตรีมซ้ำ, แปลงทุกหน้าเป็นภาพ), ขาวดำ (ซ้อนชั้น Saturation / แปลงสีจริง)
js/05-reader-print.js      หน้าจออ่าน (เลื่อนต่อเนื่อง, ซูม, ค้นหาไทย, สารบัญ, เต็มจอ), การพิมพ์ (เวกเตอร์/ภาพ)
js/06-export-images.js     บันทึกหน้าเป็นภาพ (dpi ตามต้นฉบับ), เมนูคลิกขวาในหน้าจออ่าน
js/07-image-import.js      เปิด/แทรก JPG PNG TIFF WebP GIF BMP เป็นหน้า PDF (JPEG ฝังไฟล์เดิม, CMYK, ICC, EXIF orientation)
js/07b-impose.js           แท็บจัดหน้าพิมพ์ (imposition): เรียงหน้า/ทำซ้ำเต็มแผ่น, หน้า-หลัง, เส้นตัด, ระยะตัดตก
                           ฝังหน้าเดิมเป็น Form XObject (embedPages) ขนาดจริง 100% ไม่แปลงเป็นภาพ
                           เพิ่มระยะตัดตกให้หน้าที่ไม่ได้เผื่อมา (สะท้อนขอบ/ขยายงาน) ทั้งตอนจัดหน้าและบันทึกไฟล์ส่งร้าน (TrimBox/BleedBox)
                           pdf-lib ไม่คัดลอก /Group ของหน้าตอนฝัง → copyGroups() ใส่กลับเอง (ไม่งั้นภาพไล่จางใสพิมพ์เพี้ยนบางเครื่อง)
                           งาน RGB ที่มีความโปร่งใสแต่หน้าไม่มี /Group → blendFor() ใส่ /Group /CS /DeviceRGB ให้แผ่น
                           (ไม่งั้น RIP/Acrobat เลือกพื้นที่สีผสมเอง และเส้นตัด CMYK ทำให้ไปผสมใน CMYK → ไล่สี/จางใสเพี้ยน)
                           เส้นตัดใช้ 0 G ในงาน RGB, 1 1 1 1 K ในงาน CMYK; คัดลอก OutputIntents ของต้นฉบับไปด้วย
js/07c-stamp.js            แท็บลายน้ำ/เลขหน้า: ข้อความไทยจัดวางด้วย HarfBuzz (harfbuzzjs) + ฟอนต์ Sarabun แล้ววาดเป็นเส้น
                           (glyph = Form XObject ใช้ซ้ำ) ห่อเนื้อหาเดิมด้วย q/Q ไม่แก้สตรีมเดิม, ภาพตัวอย่างวาด glyph ชุดเดียวกันด้วย Path2D
                           pdf-lib วางสระ/วรรณยุกต์ไทยเองไม่ได้ ห้ามใช้ drawText กับข้อความไทย
                           โหมดรูปภาพ/โลโก้ (IW): ฝังภาพด้วย readImageFile() ของ 07 ครั้งเดียว วางด้วย cm ตรง ๆ (ไม่ห่อ Form จึงเอียงได้)
js/08-extract-sample-init.js  แท็บดึงรูปภาพ, ฟังก์ชัน setDPI/crc32, ไฟล์ตัวอย่าง, PWA (installBox/setupPWA), init() (ต้องโหลดเป็นไฟล์สุดท้าย)
tools/build-single.mjs     รวมเป็นไฟล์เดียว (ไลบรารีจาก CDN) → dist/pdf-thai-tool.html ใช้กับ Claude artifact
tools/build-site.mjs       รุ่นขึ้นโฮสต์ → dist/web/ (ไลบรารีอยู่ใน vendor/, PWA: manifest + sw.js + .htaccess)
                           และ dist/web/pdf-thai-tool-offline.html (ไฟล์เดียวรวมทุกอย่าง ใช้ได้ไม่ต่อเน็ต)
                           ดาวน์โหลดไลบรารีจาก npm ตามเวอร์ชันใน PKGS ตรวจ sha512 แคชที่ tools/.cache
assets/icon-*.png          ไอคอนแอป (PWA) สร้างจาก pdf-manager-mint-logo.svg
```
ทุกไฟล์เป็น classic script ใช้ตัวแปร global ร่วมกัน (`S` = สถานะไฟล์, `RV` = หน้าจออ่าน, `PLAN`/`SOURCES` = จัดการหน้า)
ลำดับโหลดใน index.html สำคัญ: init() อยู่ไฟล์สุดท้าย

## ไลบรารี (CDN, ตรึงเวอร์ชัน)
ไฟล์ที่โหลดภายหลัง (pdf.js worker, cmaps, HarfBuzz, Sarabun, QR) อ้างผ่าน `LIB` ใน 01-core.js เท่านั้น ห้ามเขียน URL ตรง ๆ
รุ่นเว็บไซต์/ออฟไลน์ตั้ง `window.LOCAL_LIB` แทนค่า CDN; เปลี่ยนเวอร์ชันไลบรารีต้องแก้ทั้ง index.html, LIB และ PKGS ใน build-site.mjs
- pdf-lib 1.17.1 — แก้ไขโครงสร้าง PDF (`S.doc`)
- pdf.js 3.11.174 (UMD) — แสดงผล/ข้อความ/ภาพที่ถอดเองไม่ได้ (`S.pj`)
- fflate 0.8.2 — ZIP และ inflate (ทำ shim `self.pako` ให้ UTIF)
- UTIF 3.1.0 — อ่าน TIFF
- Font Awesome Free 6.7.2 (solid) — ไอคอนทั้งโปรแกรม ใช้ `ic('ชื่อ')` ใน 01-core.js หรือ `<i class="ico fa-solid fa-ชื่อ" aria-hidden="true">` ใน HTML
  ปุ่มไอคอนอย่างเดียว (`.btn.icon`, `.ib`) ต้องมี `title` + `aria-label` เสมอ; ใช้เฉพาะชื่อไอคอนที่อยู่ในชุด solid ฟรี (ชื่อผิดจะไม่แสดงอะไรเลย)
- harfbuzzjs 0.4.6 + ฟอนต์ Sarabun (google/fonts ตรึง commit) — โหลดเฉพาะตอนเปิดแท็บลายน้ำ/เลขหน้า
- qrcode-generator 1.4.4 — สร้าง QR พร้อมเพย์ในหน้าต่างบริจาค (โหลดเฉพาะตอนกดปุ่มบริจาค)

## ปุ่มบริจาคทุนการศึกษา
ปุ่มมุมขวาบน (`#btnDonate`) ตั้งค่าช่องทางที่ค่าคงที่ `DONATE` ใน `js/03-views-info-pages.js`
ใส่ `promptpay` แล้วจะสร้าง QR พร้อมเพย์ให้เอง ช่องที่เว้นว่างจะไม่แสดง

## จุดที่ต้องระวัง
- เวลาแก้เอกสารใหม่ที่โหลดด้วย `PDFDocument.load` ให้ตั้ง `CUR = doc.context` ระหว่างทำงาน (ฟังก์ชัน `L()/dget()` ใช้ context นี้) แล้วคืน `CUR = null` ใน finally
- ทุกการแก้ให้จบด้วย `commit(bytes, 'ชื่องาน')` เพื่อให้ย้อนกลับได้
- `modal()` คืนค่าก่อนลบหน้าต่าง อ่านค่าจากช่องกรอกหลัง await ได้
- เมื่อเปิดใน Claude (artifact) ดาวน์โหลดต้องผ่าน `claude.use('downloads')` ใน `saveBlob()` (มีแล้ว), เปิดแท็บ/พิมพ์/เขียนโฟลเดอร์ใช้ไม่ได้
- เปิดจาก file:// การพิมพ์แบบเวกเตอร์ใน iframe ใช้ไม่ได้ ระบบจะเปิดแท็บใหม่แทน; บน http(s) พิมพ์เวกเตอร์ได้ในคลิกเดียว

## การทดสอบ
เปิด `index.html` ใน Chrome/Edge แล้วกด “ลองด้วยไฟล์ตัวอย่าง” ทดสอบทุกแท็บ
แนะนำให้รันผ่านเซิร์ฟเวอร์ในเครื่องเพื่อให้เหมือนใช้งานจริง: `npx serve .` หรือ `python -m http.server 8000`
ตรวจไฟล์ที่ได้ด้วย `qpdf --check`, `pdfimages -list`, `pdffonts` (ถ้ามี poppler/qpdf)
