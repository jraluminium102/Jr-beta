/**
 * ตรวจใบเสนอราคางานพื้นตอนพิมพ์หลายหน้า — พิมพ์ PDF จริงแล้วอ่านตำแหน่งข้อความรายหน้า (เจ้าของสั่ง 15 ธ.ค.69)
 *   1. ทุกหน้ามีหัวใบ + หัวตาราง  2. ขอบบนทุกหน้าเท่าหน้าแรก (ไม่ชนขอบกระดาษ)  3. ขอบล่างไม่ตกขอบ
 *   4. ยอดรวม + ลายเซ็นอยู่หน้าเดียวกัน หน้าสุดท้าย  5. รายการครบ ไม่หาย ไม่ซ้ำ  6. ไม่มีหน้าเปล่า
 *   ใบเบิกงวด (?inst=) ตรวจแบบเดียวกัน ยกเว้นหัวตาราง (ใบนี้ไม่มีตาราง)
 * วิธีใช้: npx next dev -p 3111  แล้ว  BASE_URL=http://localhost:3111 node scripts/verify-floor-print.mjs
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
if (!(await fetch(BASE, { method: "HEAD" }).then(() => true).catch(() => false))) {
  console.log("⏭  ข้าม verify-floor-print — ยังไม่มีเซิร์ฟเวอร์ที่ " + BASE);
  process.exit(0);
}
const mm = (pt) => (pt / 72) * 25.4;
const PHONE = "089-035-8526"; // เบอร์บนหัวใบ = หมุดของหัว (ตัวเลขอ่านจาก PDF ได้แน่)
let failed = 0;
const browser = await chromium.launch();
const page = await browser.newPage();
mkdirSync("scratch-print", { recursive: true });

const CASES = [
  ...[6, 14, 18, 20, 22, 24, 26, 28, 30, 45, 90].map((n) => ({ n, q: `n=${n}`, name: `${n} บรรทัด` })),
  ...[1, 2, 3, 4, 6, 9].map((k) => ({ inst: true, n: k < 3 ? k * 5 : k * 5 + 40, q: `inst=${k}`, name: `ใบเบิก ${k} งวด` })),
];
for (const { n, q, name, inst } of CASES) {
  await page.goto(`${BASE}/dev-floor-test?${q}`, { waitUntil: "networkidle" });
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  writeFileSync(`scratch-print/floor-${q.replace("=", "")}.pdf`, pdf);
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise;
  const errs = [], seen = [], tops = [];
  let totalPage = 0, signPage = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const its = (await (await doc.getPage(p)).getTextContent()).items.filter((i) => i.str.trim());
    const text = its.map((i) => i.str).join("").replace(/\s/g, "");
    if (!its.length) { errs.push(`หน้า ${p} ว่าง`); continue; }
    if (!text.includes(PHONE)) errs.push(`หน้า ${p} ไม่มีหัวใบ`);
    if (!inst && !/\(บาท\)/.test(text)) errs.push(`หน้า ${p} ไม่มีหัวตาราง`);
    const ys = its.map((i) => i.transform[5]);
    tops.push(297 - mm(Math.max(...ys)));
    if (mm(Math.min(...ys)) < 12) errs.push(`หน้า ${p} ข้อความชิดขอบล่าง ${mm(Math.min(...ys)).toFixed(1)}mm`);
    for (const m of text.matchAll(/#(\d+)#/g)) seen.push(+m[1]);
    if (text.includes(inst ? "000-0-00000-0" : "-500.00")) totalPage = p;
    if (text.includes(inst ? "......" : "........./")) signPage = p;
  }
  if (Math.max(...tops) - Math.min(...tops) > 0.5) errs.push(`ขอบบนไม่เท่ากัน ${tops.map((t) => t.toFixed(1)).join("/")}mm`);
  if (totalPage !== signPage || signPage !== doc.numPages) errs.push(`ยอดรวมหน้า ${totalPage} ลายเซ็นหน้า ${signPage} จาก ${doc.numPages}`);
  if (seen.join() !== Array.from({ length: n }, (_, i) => i + 1).join()) errs.push(`รายการไม่ครบ/ซ้ำ: ${seen.join()}`);
  if (errs.length) failed++;
  console.log(`${errs.length ? "❌" : "✅"} ${name} → ${doc.numPages} หน้า · ขอบบน ${tops.map((t) => t.toFixed(1)).join("/")}mm ${errs.join(" · ")}`);
}
await browser.close();
console.log(failed ? `❌ ไม่ผ่าน ${failed} เคส` : "✅ ผ่านทั้งหมด");
process.exit(failed ? 1 : 0);
