// verify-field-stats.mjs — ทดสอบตัวนับ ออกหน้างาน / อยู่ออฟฟิศ / ติดกัน ของเซลล์ (src/lib/field-stats.ts) แบบไม่ต่อฐานข้อมูล
//   รัน: node scripts/verify-field-stats.mjs
//   ครอบคลุม: จับวันอยู่ออฟฟิศเองจากคิว (เช้า/บ่าย) · ต่างจังหวัด/งานเต็มวัน = ออกทั้งวัน · ลา · ถ่ายผลงาน · โชว์รูม
//             วันล่วงหน้าใช้ที่ตั้งไว้เอง · ขอบเขต "ต่างจังหวัด" (ชลบุรีขึ้นไป) · สายออกติดกัน
//   ⚠ แก้ src/lib/field-stats.ts ต้องรันไฟล์นี้ + node scripts/verify-queue-suggest.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vfs-"));
const emit = (name) => {
  const src = fs.readFileSync(path.join(root, `src/lib/${name}.ts`), "utf8");
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
    .replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"');
  fs.writeFileSync(path.join(tmp, `${name}.mjs`), out);
};
["phone", "queue", "queue-paste", "photo-queue", "field-stats"].forEach(emit);
const F = await import(pathToFileURL(path.join(tmp, "field-stats.mjs")).href);

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++; else { fail++; console.log(`✗ ${name}\n    ได้    ${a}\n    ควรเป็น ${b}`); }
};

// ธ.ค. 2026: 1 = อังคาร · 6 = อาทิตย์ · วันนี้ = พุธ 9
const TODAY = "2026-12-09", MONTH = "2026-12";
const BKK = { lat: 13.75, lng: 100.55 };
const PATTAYA = { lat: 12.93, lng: 100.88 };
const e = (date, time, extra = {}) => ({ sales_id: "s1", queue_date: date, queue_time: time, status: "CONFIRMED", job_type: "ประเมินหน้างาน", job_size: null, address: null, ...BKK, ...extra });
const entries = [
  e("2026-12-01", "10:00"),                                   // เช้าออก → บ่ายออฟฟิศ
  e("2026-12-02", "10:00"), e("2026-12-02", "14:00"),         // ออกทั้งวัน
  e("2026-12-03", "10:00", PATTAYA),                          // ต่างจังหวัดเจ้าเดียว → ออกทั้งวัน (ไม่นับบ่ายเป็นออฟฟิศ)
  e("2026-12-04", "10:00", { job_size: "FULLDAY" }),          // งานเต็มวัน
  // 5 (เสาร์) ไม่มีคิว → ออฟฟิศทั้งวัน · 6 อาทิตย์ · 7 ลาทั้งวัน · 8 ลาบ่าย
  e("2026-12-09", "10:00", { job_type: "โชว์รูม" }),          // โชว์รูม = อยู่ออฟฟิศ
  { sales_id: null, queue_date: "2026-12-09", queue_time: "14:00", status: "CONFIRMED", job_type: "ถ่ายผลงาน", note_ai: "ไล้, เวฟ", ...BKK },   // ไปถ่ายผลงานบ่าย
  e("2026-12-02", "10:00", { status: "CANCELLED" }),
  e("2026-12-10", "10:00"),                                   // ล่วงหน้า — ยังไม่นับออฟฟิศอัตโนมัติ
];
const avail = [
  { sales_id: "s1", date: "2026-12-07", kind: "LEAVE_FULL", half: null },
  { sales_id: "s1", date: "2026-12-08", kind: "LEAVE_HALF", half: "PM" },
];
const office = [
  { date: "2026-12-02", half: "AM", action: "add" },   // ตั้งไว้ แต่วันนั้นออกจริง → ไม่นับ
  { date: "2026-12-11", half: "PM", action: "add" },   // ล่วงหน้า ครึ่งวัน
  { date: "2026-12-12", half: "AM", action: "add" }, { date: "2026-12-12", half: "PM", action: "add" },   // ล่วงหน้า ทั้งวัน
  { date: "2026-12-14", half: "AM", action: "remove" },
];
const run = (extra = {}) => F.computeFieldStats({
  salesIds: ["s1"], entries, avail, officeBySales: { s1: office }, month: MONTH, today: TODAY,
  requiredDays: 4, streakWarn: 6, salesNames: { s1: "ไล้" }, ...extra,
})[0];

const st = run();
eq("รายวันอยู่ออฟฟิศ", st.office_list.map((o) => `${o.date.slice(8)}${o.half}${o.auto ? "" : "*"}`), ["01PM", "05FULL", "08AM", "09AM", "11PM*", "12FULL*"]);
eq("ถึงวันนี้ (ระบบดูเอง)", st.office_past, 2.5);
eq("ตั้งล่วงหน้า", st.office_planned, 1.5);
eq("รวม", st.office_days, 4);
eq("ออกหน้างาน (วัน) นับแบบเดิม: 0.5 + 1 + 1 + 1 + คิวล่วงหน้า 0.5", st.field_days, 4);
eq("ต่างจังหวัด 1 วัน", st.upcountry_days, 1);
eq("ติดกันยาวสุด = 2,3,4 ธ.ค. (วันที่ 1 บ่ายอยู่ออฟฟิศ ตัดสาย)", st.streak_max, 3);
eq("ติดกันถึงวันนี้ = 0 (วันนี้ไม่ได้ออกประเมิน)", st.streak_now, 0);

// ไม่ส่งชื่อเซลล์ → ไม่รู้ว่าไปถ่ายผลงาน → วันที่ 9 อยู่ออฟฟิศทั้งวัน
eq("ไม่ส่งชื่อ = ไม่นับคิวถ่ายผลงาน", run({ salesNames: undefined }).office_list.find((o) => o.date === "2026-12-09")?.half, "FULL");
// คนอื่นไปถ่าย ไม่ใช่ไล้ → ไม่กันไล้
eq("ชื่อไม่ตรง = ไม่นับ", run({ salesNames: { s1: "แม็ก" } }).office_list.find((o) => o.date === "2026-12-09")?.half, "FULL");
// ดูเดือนก่อน (ทั้งเดือนผ่านแล้ว) → ทุกวันทำงานที่ไม่มีคิว = ออฟฟิศทั้งวัน · พ.ย. 2026 มีวันทำงาน 25 วัน (30 − อาทิตย์ 5)
eq("เดือนที่ผ่านแล้ว ไม่มีคิว = ออฟฟิศทุกวันทำงาน", run({ month: "2026-11" }).office_days, 25);
// เดือนหน้า → นับเฉพาะที่ตั้งไว้
eq("เดือนหน้า ยังไม่ตั้ง = 0", run({ month: "2027-01" }).office_days, 0);

// ขอบเขตต่างจังหวัด (ชลบุรีขึ้นไป = ออกทั้งวัน)
eq("ตัวเมืองชลบุรี = ต่างจังหวัด", F.isUpcountry(null, 13.361, 100.985), true);
eq("บางปะกง = ต่างจังหวัด", F.isUpcountry(null, 13.50, 100.99), true);
eq("พัทยา = ต่างจังหวัด", F.isUpcountry(null, PATTAYA.lat, PATTAYA.lng), true);
eq("หนองจอก = ใกล้", F.isUpcountry(null, 13.85, 100.93), false);
eq("บางบ่อ สมุทรปราการ = ใกล้", F.isUpcountry(null, 13.58, 100.85), false);
eq("ที่อยู่เขียนชลบุรี ไม่มีพิกัด = ต่างจังหวัด", F.isUpcountry("ต.บ้านสวน อ.เมือง ชลบุรี"), true);
eq("ไม่รู้ = ใกล้", F.isUpcountry(""), false);

// officeDays ตรง ๆ: ลาเช้า (ไม่ระบุครึ่ง = เช้า) + ไม่มีคิว → ออฟฟิศบ่าย
eq("ลาครึ่งวันไม่ระบุ = ลาเช้า", F.officeDays({ entries: [], salesId: "s1", avail: [{ sales_id: "s1", date: "2026-12-08", kind: "LEAVE_HALF", half: null }], office: [], from: "2026-12-08", to: "2026-12-08", today: TODAY }).map((o) => o.half), ["PM"]);
eq("WFH = ไม่อยู่ออฟฟิศ", F.officeDays({ entries: [], salesId: "s1", avail: [{ sales_id: "s1", date: "2026-12-08", kind: "WFH", half: null }], office: [], from: "2026-12-08", to: "2026-12-08", today: TODAY }).length, 0);
eq("คิวไม่มีเวลา = ออกทั้งวัน", F.officeDays({ entries: [e("2026-12-08", null)], salesId: "s1", avail: [], office: [], from: "2026-12-08", to: "2026-12-08", today: TODAY }).length, 0);
eq("15:30 = บ่าย → ออฟฟิศเช้า", F.officeDays({ entries: [e("2026-12-08", "15.30")], salesId: "s1", avail: [], office: [], from: "2026-12-08", to: "2026-12-08", today: TODAY }).map((o) => o.half), ["AM"]);

console.log(`\nverify-field-stats: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
