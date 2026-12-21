// ด่าน: ลงวันลา/วันหยุดหลายวัน หลายคน รอบเดียว (เจ้าของ 21 ธ.ค.69)
// รัน: node scripts/verify-leave-bulk.mjs
import fs from "node:fs";
import { leaveDates, planLeaveRows, leaveDayLabel, LEAVE_MAX_DAYS } from "../src/lib/leave-bulk.mjs";
let pass = 0, fail = 0;
const ok = (n, c) => { if (c) pass++; else { fail++; console.log("FAIL:", n); } };
const eq = (n, a, b) => ok(n + " → " + JSON.stringify(a), JSON.stringify(a) === JSON.stringify(b));
const read = (p) => fs.readFileSync(p, "utf8");

eq("วันเดียว (ไม่ใส่วันสิ้นสุด)", leaveDates("2026-12-26").dates, ["2026-12-26"]);
eq("วันเดียว (วันสิ้นสุดเท่าวันเริ่ม)", leaveDates("2026-12-26", "2026-12-26").dates, ["2026-12-26"]);
const ny = leaveDates("2026-12-26", "2027-01-03");
eq("หยุดปีใหม่ 26 ธ.ค.–3 ม.ค. = 9 วัน ข้ามปี", [ny.dates.length, ny.dates[0], ny.dates[5], ny.dates[6], ny.dates[8]], [9, "2026-12-26", "2026-12-31", "2027-01-01", "2027-01-03"]);
eq("ข้ามเดือน ก.พ. ปีอธิกสุรทิน", leaveDates("2028-02-28", "2028-03-01").dates, ["2028-02-28", "2028-02-29", "2028-03-01"]);
ok("วันสิ้นสุดก่อนวันเริ่ม = ไม่ลง", !!leaveDates("2026-12-26", "2026-12-25").error && !leaveDates("2026-12-26", "2026-12-25").dates.length);
ok("ไม่มีวันเริ่ม = ไม่ลง", !!leaveDates("").error);
ok("วันที่ไม่มีจริง = ไม่ลง", !!leaveDates("2026-02-31").error && !!leaveDates("2026-12-01", "2026-12-32").error);
ok("ปี พ.ศ. ยังเป็นรูปวันที่ได้ แต่ช่วงยาวเกิน = ไม่ลง", !!leaveDates("2026-12-26", "2569-12-27").error);
ok(`ครบ ${LEAVE_MAX_DAYS} วันพอดี = ลงได้ · เกิน 1 วัน = ไม่ลง`, leaveDates("2026-01-01", "2026-03-03").dates.length === LEAVE_MAX_DAYS && !!leaveDates("2026-01-01", "2026-03-04").error);

const p = planLeaveRows({ sales_ids: ["a", "b", "a"], dates: ny.dates, kind: "HOLIDAY", half: "AM", note: "  ปีใหม่ " }, []);
eq("2 คน × 9 วัน = 18 แถว (ชื่อซ้ำนับครั้งเดียว)", [p.rows.length, p.skipped], [18, 0]);
eq("แถว: วันหยุดไม่มีครึ่งวัน + หมายเหตุตัดช่องว่าง", p.rows[0], { sales_id: "a", date: "2026-12-26", kind: "HOLIDAY", half: null, note: "ปีใหม่" });
const again = planLeaveRows({ sales_ids: ["a", "b"], dates: ny.dates, kind: "HOLIDAY" }, p.rows);
eq("กดซ้ำชุดเดิม = ไม่เพิ่มสักแถว", [again.rows.length, again.skipped], [0, 18]);
const part = planLeaveRows({ sales_ids: ["a"], dates: ["2026-12-25", "2026-12-26"], kind: "HOLIDAY" }, [{ sales_id: "a", date: "2026-12-26T00:00:00", kind: "HOLIDAY", half: null }]);
eq("ช่วงทับของเดิมบางวัน = ลงเฉพาะวันที่ยังไม่มี", [part.rows.map((r) => r.date), part.skipped], [["2026-12-25"], 1]);
eq("คนละประเภท / คนละคน ในวันเดียวกัน = ลงได้", planLeaveRows({ sales_ids: ["a"], dates: ["2026-12-26"], kind: "HOLIDAY" }, [{ sales_id: "a", date: "2026-12-26", kind: "LEAVE_FULL", half: null }, { sales_id: "b", date: "2026-12-26", kind: "HOLIDAY", half: null }]).rows.length, 1);
const half = planLeaveRows({ sales_ids: ["a"], dates: ["2026-12-26"], kind: "LEAVE_HALF", half: "PM" }, [{ sales_id: "a", date: "2026-12-26", kind: "LEAVE_HALF", half: "AM" }]);
eq("ลาครึ่งวันบ่าย ไม่ชนกับครึ่งเช้าที่ลงไว้", [half.rows.length, half.rows[0]?.half], [1, "PM"]);
eq("หมายเหตุว่าง = null", planLeaveRows({ sales_ids: ["a"], dates: ["2026-12-26"], kind: "WFH", note: "   " }, []).rows[0].note, null);
eq("ป้ายวัน", [leaveDayLabel("2026-12-26"), leaveDayLabel("2027-01-03")], ["26 ธ.ค.", "3 ม.ค."]);

const rt = read("src/app/api/queue/availability/route.ts");
ok("API: ลงทั้งชุดด้วย insert คำสั่งเดียว (ครบหรือไม่ลงเลย)", /insert\(rows\)\.select\(SELECT\)/.test(rt) && !/for \(const r of rows\)/.test(rt));
ok("API: ต้องมีสิทธิ์แก้คิว + จำกัดจำนวน + เช็คของเดิมก่อน", rt.includes('requirePermission("queue", "write")') && rt.includes("LEAVE_MAX_ROWS") && rt.includes("planLeaveRows"));
ok("API: อ่านของเดิมครบทุกแถว (เกิน 1,000 ก็ไม่ตัด) · อ่านไม่ได้ = ไม่ลง", /const ex = await allRows</.test(rt) && /if \(error\) throw dbError\(error\);\r?\n    out\.push/.test(rt));
ok("API: รายการวันลาบนจออ่านครบทุกแถว (วันที่เพิ่งลงไม่หาย)", rt.includes("return ok(await allRows(build));"));
ok("API: แบบวันเดียวคนเดียวของเดิมยังใช้ได้", rt.includes("bodySchema.parse(raw)"));
const lm = read("src/components/queue/LeaveModal.tsx");
ok("ฟอร์ม: เลือกหลายคน + ช่วงวันที่ + บอกจำนวนก่อนกด", lm.includes("sales_ids") && lm.includes("date_to") && lm.includes("aria-pressed") && lm.includes("รายการ"));

console.log(`verify-leave-bulk: PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
