// verify-fee-ask.mjs — ข้อความ "ถามเซลล์ทางไลน์: ลูกค้าจ่ายค่าประเมินยัง" (src/lib/fee-check.ts + FeeCheck.tsx)
//   รัน: node scripts/verify-fee-ask.mjs
//   เจ้าของ 21 ธ.ค.69: "ต้องก๊อปถามลูกค้าที่เข้าประเมินไปแล้ว ตอนนี้มี 1 คน คุณชยา แต่พอกดก๊อปมันไม่ขึ้นมาสักคน"
//     สาเหตุ: หน้าจอตั้งต้นช่วง เมื่อวาน–วันนี้ → คิวที่เข้าไปหลายวันก่อนหลุด
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vfee-"));
const out = ts.transpileModule(fs.readFileSync(path.join(root, "src/lib/fee-check.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
fs.writeFileSync(path.join(tmp, "fee.mjs"), out);
const F = await import(pathToFileURL(path.join(tmp, "fee.mjs")).href);
let pass = 0, fail = 0;
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log(`✗ ${n}\n    ได้ ${JSON.stringify(a)}\n    ควรเป็น ${JSON.stringify(b)}`); } };
const ok = (n, c) => eq(n, !!c, true);

const TODAY = "2026-12-21";
const q = (name, date, extra = {}) => ({ customer_name: name, queue_date: date, queue_time: "14:00", assess_fee: 500, fee_paid: false, payment: "", status: "DONE", address: "บ้าน " + name, sales_id: "s1", sales: { name: "ไล้" }, ...extra });
// ข้อมูลแบบของจริงวันที่เจ้าของแจ้ง
const rows = [
  q("คุณมะลิ", "2026-12-10", { payment: "รอค่าประเมิน", sales_id: "s2", sales: { name: "แม็ก" } }),
  q("คุณสิตางศุ์", "2026-12-15", { payment: "มัดจำหน้างาน", sales_id: "s2", sales: { name: "แม็ก" } }),
  q("คุณชยา", "2026-12-17"),
  q("คุณวัลลีย์", "2026-12-22", { status: "CONFIRMED" }),
  q("คุณจ่ายแล้ว", "2026-12-16", { fee_paid: true }),
  q("คุณซ่อน", "2026-12-01", { payment: F.FEE_HIDDEN }),
  q("คุณยกเลิกค่า", "2026-12-02", { payment: F.FEE_VOID }),
  q("คุณยกเลิกคิว", "2026-12-03", { status: "CANCELLED" }),
  q("คุณไม่มีค่า", "2026-12-04", { assess_fee: 0 }),
  q("คุณยังไม่ลงวัน", null),
];
const all = F.feeAskGroups(rows, F.FEE_CHECK_FROM, TODAY);
eq("ทุกคิวที่เข้าประเมินไปแล้ว = เจอคุณชยา (เข้าไป 4 วันก่อน)", all.map((g) => [g.sales, g.rows.map((r) => r.customer_name)]), [["ไล้", ["คุณชยา"]]]);
ok("ข้อความ: หัว + วันคิว + เวลา ชื่อ + ที่อยู่", all[0].text === "พี่ไล้ จ่ายค่าประเมินยัง\nคิว 17/12/69\nเวลา 14.00 คุณชยา\nบ้าน คุณชยา");
eq("ช่วงเดิม (เมื่อวาน–วันนี้) = ไม่เจอใคร ← ตัวที่เจ้าของเจอ", F.feeAskGroups(rows, F.feeAddDays(TODAY, -1), TODAY).length, 0);
eq("เฉพาะคิววันนี้", F.feeAskGroups([...rows, q("คุณวันนี้", TODAY)], TODAY, TODAY).flatMap((g) => g.rows.map((r) => r.customer_name)), ["คุณวันนี้"]);
ok("ไม่รวมคิวล่วงหน้า / ส่งเลขแล้ว / เลือกวิธีแล้ว / จ่ายแล้ว / ซ่อน / ยกเลิก / ไม่มีค่าประเมิน / ยังไม่ลงวัน", all.flatMap((g) => g.rows).length === 1);
const two = F.feeAskGroups([...rows, q("คุณเก่า", "2026-11-05", { sales_id: "s2", sales: { name: "แม็ก" } }), q("คุณไม่มีเซลล์", "2026-12-18", { sales_id: null, sales: null })], F.FEE_CHECK_FROM, TODAY);
eq("แยกก้อนตามเซลล์ · ไม่มีเซลล์ไว้ท้าย", two.map((g) => g.sales), ["แม็ก", "ไล้", F.FEE_ASK_NO_SALES]);

const ui = fs.readFileSync(path.join(root, "src/components/queue/FeeCheck.tsx"), "utf8");
ok("หน้าจอ: ตั้งต้น = ทุกคิวที่เข้าประเมินไปแล้ว (ไม่ใช่ เมื่อวาน–วันนี้)", /useState<"ALL" \| "TODAY">\("ALL"\)/.test(ui) && /askMode === "TODAY" \? today : FEE_CHECK_FROM/.test(ui) && !/yesterday|YESTERDAY/.test(ui));
ok("หน้าจอ: ส่งถึงวันนี้เท่านั้น (ไม่รวมคิวล่วงหน้า)", ui.includes("feeAskGroups(rows, askStart, today)"));

console.log(`verify-fee-ask: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
