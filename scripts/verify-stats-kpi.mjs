/**
 * verify-stats-kpi — เทสตัวคิด "ยอดขาย KPI" (ยอดงาน ณ ตอนมัดจำ) ของหน้าสถิติ
 *
 * รัน:  node --experimental-strip-types scripts/verify-stats-kpi.mjs
 * import โค้ดจริงจาก src/lib/stats-kpi.ts (ไม่ลอกสูตรมาเทส)
 * เคสอ้างอิง = งานจริง พ.ย.69 ที่เทียบกับสมุดจดมือของบัญชีแล้ว (คุณอภิวัฒน์ 70,000 · คุณอติคุณ 106,000)
 */
import { buildKpiIndex, auditOldTotal, endOfThaiDay, KPI_AUDIT_SINCE } from "../src/lib/stats-kpi.ts";

let pass = 0, fail = 0;
const eq = (name, got, exp) => {
  const ok = JSON.stringify(got) === JSON.stringify(exp);
  ok ? pass++ : fail++;
  console.log(`${ok ? "✅" : "❌"} ${name}${ok ? "" : `\n     ได้  : ${JSON.stringify(got)}\n     คาด : ${JSON.stringify(exp)}`}`);
};
// ตัวเลือกใบเสนอแบบเดียวกับ /api/stats (ส่งแล้วชนะร่าง → วันออกใบล่าสุด → id)
const rank = (q) => (q.status === "approved" || q.status === "sent" ? 1 : 0);
const pickQuote = (a, b) => (!a || rank(b) > rank(a) || (rank(b) === rank(a) && (String(b.issue_date ?? "") > String(a.issue_date ?? "") || (String(b.issue_date ?? "") === String(a.issue_date ?? "") && b.id > a.id))) ? b : a);
const idx = (o) => buildKpiIndex({ bills: [], quotes: [], audits: [], quoteRevs: [], depositEntries: [], pickQuote, ...o });
const bill = (o) => ({ id: 1, job_id: "J", quotation_id: null, status: "partial", total: 0, vat_amt: 0, wht_amt: 0, created_at: "2026-11-01T03:00:00Z", updated_at: "2026-11-01T03:00:00Z", ...o });
const quote = (o) => ({ id: 10, job_id: "J", status: "approved", total: 0, vat_amt: 0, issue_date: "2026-11-01", created_at: "2026-11-01T02:00:00Z", ...o });
const dep = (at, job = "J") => ({ job_id: job, created_at: at });
const v = (i, job = "J", d = "2026-12-31") => { const r = i.valueAtDeposit(job, d); return r ? [r.net, r.total, r.src] : null; };

console.log("\n═══ ① อ่านยอดเดิมจาก audit ═══");
eq("total ตรง ๆ", auditOldTotal({ total: 70000 }), 70000);
eq("total เป็นข้อความตัวเลข", auditOldTotal({ total: "70000.50" }), 70000.5);
eq("Σ งวดเดิม", auditOldTotal({ installments: [{ amount: 49000 }, { amount: "21000" }] }), 70000);
eq("งวดมียอดอ่านไม่ได้ → null", auditOldTotal({ installments: [{ amount: 49000 }, { amount: "x" }] }), null);
eq("ไม่มีข้อมูล → null", [auditOldTotal(null), auditOldTotal({}), auditOldTotal({ installments: [] }), auditOldTotal("x")], [null, null, null, null]);

console.log("\n═══ ② เวลาไทย ═══");
eq("สิ้นวัน 16 พ.ย. เวลาไทย = 16:59:59.999Z", new Date(endOfThaiDay("2026-11-16")).toISOString(), "2026-11-16T16:59:59.999Z");

console.log("\n═══ ③ งานจริง พ.ย.69 (มัดจำก่อนเริ่มเก็บ audit บิล → ดูประวัติ Rev ใบเสนอ) ═══");
{
  // คุณอภิวัฒน์ JR2026-656: บิล/ใบเสนอ 70,000 ตอนมัดจำ → Rev เป็น 75,000 เมื่อ 4 ธ.ค. · สมุดจดมือ 70,000
  const i = idx({
    bills: [bill({ id: 298, quotation_id: 540, total: 75000, created_at: "2026-11-16T03:56:00Z", updated_at: "2026-12-07T02:06:00Z" })],
    quotes: [quote({ id: 540, total: 75000, created_at: "2026-11-16T03:49:00Z" })],
    quoteRevs: [{ quotation_id: 540, created_at: "2026-11-16T03:56:00Z", total: 70000, vat_amt: 0 }, { quotation_id: 540, created_at: "2026-12-04T09:19:00Z", total: 70000, vat_amt: 0 }],
    depositEntries: [dep("2026-11-17T03:07:00Z")],
  });
  eq("คุณอภิวัฒน์ → 70,000", v(i, "J", "2026-11-16"), [70000, 70000, "bill"]);
}
{
  // คุณอติคุณ JR2026-188: ใบเสนอ 113,420 (ก่อน VAT 106,000) ตอนมัดจำ → Rev 118,770 เมื่อ 7 ธ.ค. · บิลตอนนี้ 118,152.60 · สมุดจดมือ 106,000
  const i = idx({
    bills: [bill({ id: 286, quotation_id: 143, total: 118152.6, vat_amt: 7729.61, created_at: "2026-11-09T06:39:00Z" })],
    quotes: [quote({ id: 143, total: 118770, vat_amt: 7770, created_at: "2026-07-03T07:41:00Z" })],
    quoteRevs: [
      { quotation_id: 143, created_at: "2026-11-02T08:52:00Z", total: 113420, vat_amt: 7420 }, { quotation_id: 143, created_at: "2026-11-09T06:39:00Z", total: 113420, vat_amt: 7420 },
      { quotation_id: 143, created_at: "2026-12-07T03:02:00Z", total: 113420, vat_amt: 7420 }, { quotation_id: 143, created_at: "2026-12-07T06:43:00Z", total: 118770, vat_amt: 7770 },
    ],
    depositEntries: [dep("2026-11-18T02:23:00Z")],
  });
  eq("คุณอติคุณ → 106,000 (รวม VAT 113,420)", v(i, "J", "2026-11-17"), [106000, 113420, "bill"]);
}
{
  // ไม่เคยแก้หลังมัดจำ → เท่ายอดบิลปัจจุบัน (ต้องเท่าหน้า ยอดขายจริง) · ใบเสนอต่างจากบิลนิดหน่อยก็ไม่เอาใบเสนอมาแทน
  const i = idx({
    bills: [bill({ id: 5, quotation_id: 10, total: 107000, vat_amt: 7000 })],
    quotes: [quote({ id: 10, total: 110000, vat_amt: 7196.26 })],
    quoteRevs: [{ quotation_id: 10, created_at: "2026-10-30T03:00:00Z", total: 99999, vat_amt: 0 }],
    depositEntries: [dep("2026-11-05T03:00:00Z")],
  });
  eq("ไม่มีการแก้หลังมัดจำ → ยอดบิลปัจจุบัน", v(i), [100000, 107000, "bill"]);
}
{
  // Rev หลังมัดจำแต่ยอดกลับมาเท่าเดิม (แก้ข้อความ) → ยอดบิลปัจจุบัน
  const i = idx({
    bills: [bill({ id: 5, quotation_id: 10, total: 50000 })], quotes: [quote({ id: 10, total: 50000 })],
    quoteRevs: [{ quotation_id: 10, created_at: "2026-11-20T03:00:00Z", total: 50000, vat_amt: 0 }],
    depositEntries: [dep("2026-11-05T03:00:00Z")],
  });
  eq("Rev หลังมัดจำ ยอดเท่าเดิม → ไม่เปลี่ยน", v(i), [50000, 50000, "bill"]);
}

console.log("\n═══ ④ งานที่มัดจำหลังเริ่มเก็บ audit บิล → เชื่อ audit ═══");
const AFTER = new Date(KPI_AUDIT_SINCE + 3 * 86400000).toISOString();            // บันทึกมัดจำ
const LATER = new Date(KPI_AUDIT_SINCE + 10 * 86400000).toISOString();           // แก้หลังมัดจำ
const LATER2 = new Date(KPI_AUDIT_SINCE + 12 * 86400000).toISOString();
const BEFORE = new Date(KPI_AUDIT_SINCE + 1 * 86400000).toISOString();           // ออกบิล/แก้ก่อนมัดจำ
{
  const i = idx({
    bills: [bill({ id: 7, quotation_id: 10, total: 85600, vat_amt: 5600, created_at: BEFORE })], quotes: [quote({ id: 10, total: 85600, vat_amt: 5600, created_at: BEFORE })],
    audits: [
      { action: "UPDATE_BILLING_TOTAL", record_id: null, rid: "7", old_value: { total: 64200 }, created_at: new Date(KPI_AUDIT_SINCE + 2 * 86400000).toISOString() }, // ก่อนมัดจำ — ไม่เกี่ยว
      { action: "REVISE_BILLING_AFTER_PAYMENT", record_id: null, rid: "7", old_value: { total: 74900 }, created_at: LATER },
      { action: "REVISE_BILLING_AFTER_PAYMENT", record_id: null, rid: 7, old_value: { installments: [{ amount: 40000 }, { amount: 40250 }] }, created_at: LATER2 },
    ],
    quoteRevs: [{ quotation_id: 10, created_at: LATER, total: 1, vat_amt: 0 }], // หลังเริ่มเก็บ audit ไม่ใช้ประวัติใบเสนอ
    depositEntries: [dep(AFTER)],
  });
  eq("แก้บิล 2 รอบหลังมัดจำ → ยอดก่อนการแก้ครั้งแรก 74,900 (ก่อน VAT 70,000)", v(i, "J", "2026-12-14"), [70000, 74900, "bill"]);
}
{
  const i = idx({ bills: [bill({ id: 7, total: 60000, created_at: BEFORE })], depositEntries: [dep(AFTER)] });
  eq("ไม่มี audit หลังมัดจำ → ยอดปัจจุบัน", v(i), [60000, 60000, "bill"]);
}
{
  // ยกเลิกบิลแล้วออกใหม่ยอดใหม่หลังมัดจำ → ใบที่ใช้ตอนมัดจำ (ใบเก่า) · ใบใหม่ไม่นับ
  const i = idx({
    bills: [bill({ id: 7, quotation_id: 10, status: "cancelled", total: 70000, created_at: BEFORE, updated_at: LATER }), bill({ id: 8, quotation_id: 10, total: 90000, created_at: LATER })],
    quotes: [quote({ id: 10, total: 90000, created_at: BEFORE })],
    audits: [{ action: "VOID_BILLING_NOTE", record_id: null, rid: "7", old_value: null, created_at: LATER }],
    depositEntries: [dep(AFTER)],
  });
  eq("ยกเลิกแล้วออกใหม่หลังมัดจำ → ยอดใบเดิม", v(i), [70000, 70000, "bill"]);
}
{
  // ใบซ้ำ ณ ตอนมัดจำ (ใบหนึ่งถูกยกเลิกทีหลัง อีกใบยังอยู่) → นับใบที่ยังอยู่ใบเดียว
  const i = idx({
    bills: [bill({ id: 7, quotation_id: 10, status: "cancelled", total: 70000, created_at: BEFORE, updated_at: LATER }), bill({ id: 8, quotation_id: 10, total: 70000, created_at: BEFORE })],
    depositEntries: [dep(AFTER)],
  });
  eq("ใบซ้ำ → ไม่นับสองรอบ", v(i), [70000, 70000, "bill"]);
}
{
  // บิลที่ยกเลิกไปก่อนมัดจำ ไม่นับ · เพิ่มบิลใบที่สองหลังมัดจำ (เพิ่มงาน) ไม่นับ
  const i = idx({
    bills: [
      bill({ id: 6, status: "cancelled", total: 999999, created_at: BEFORE, updated_at: BEFORE }),
      bill({ id: 7, total: 50000, created_at: BEFORE }), bill({ id: 9, total: 30000, created_at: LATER }),
    ],
    depositEntries: [dep(AFTER)],
  });
  eq("บิลยกเลิกก่อนมัดจำ + บิลเพิ่มหลังมัดจำ → เฉพาะบิลตอนมัดจำ", v(i), [50000, 50000, "bill"]);
}
{
  // หัก ณ ที่จ่ายระดับใบ: total = หลังหัก → ก่อน VAT ต้องบวก wht กลับ (เหมือนหน้า ยอดขายจริง)
  const i = idx({ bills: [bill({ id: 7, total: 104000, vat_amt: 7000, wht_amt: 3000, created_at: BEFORE })], depositEntries: [dep(AFTER)] });
  eq("บิลมีหัก ณ ที่จ่าย → ก่อน VAT 100,000 รวม VAT 107,000", v(i), [100000, 107000, "bill"]);
}

{
  // บันทึกมัดจำย้อนหลัง (รับเงิน 5 พ.ย. มาบันทึก 20 พ.ย.) + ใบเสนอถูก Rev วันที่ 10 พ.ย. → ตรึงที่สิ้นวันมัดจำ ไม่ใช่เวลาที่มาบันทึก
  const i = idx({
    bills: [bill({ id: 7, quotation_id: 10, total: 90000, created_at: "2026-11-01T03:00:00Z" })], quotes: [quote({ id: 10, total: 90000 })],
    quoteRevs: [{ quotation_id: 10, created_at: "2026-11-10T03:00:00Z", total: 80000, vat_amt: 0 }],
    depositEntries: [dep("2026-11-20T03:00:00Z")],
  });
  eq("บันทึกมัดจำย้อนหลัง → ตรึงที่สิ้นวันมัดจำ", v(i, "J", "2026-11-05"), [80000, 80000, "bill"]);
}

console.log("\n═══ ⑤ ไม่มีบิลตอนมัดจำ ═══");
{
  // มัดจำตอนมีแต่ใบเสนอ → ยอดใบเสนอ ณ ตอนนั้น (Rev ทีหลังไม่นับ) · บิลที่ออกทีหลังไม่นับ
  const i = idx({
    quotes: [quote({ id: 10, total: 53500, vat_amt: 3500, created_at: "2026-11-01T02:00:00Z" })],
    quoteRevs: [{ quotation_id: 10, created_at: "2026-11-20T02:00:00Z", total: 42800, vat_amt: 2800 }],
    bills: [bill({ id: 7, quotation_id: 10, total: 53500, vat_amt: 3500, created_at: "2026-11-21T02:00:00Z" })],
    depositEntries: [dep("2026-11-05T02:00:00Z")],
  });
  eq("มีแต่ใบเสนอตอนมัดจำ → ยอดใบเสนอ ณ ตอนนั้น", v(i), [40000, 42800, "quote"]);
}
{
  // มัดจำก่อนมีเอกสารใด ๆ (มัดจำหน้างาน) → บิลของวันแรกที่ออกบิล (บิลวันหลังไม่นับ)
  const i = idx({
    bills: [bill({ id: 7, total: 30000, created_at: "2026-11-10T02:00:00Z" }), bill({ id: 8, total: 20000, created_at: "2026-11-10T09:00:00Z" }), bill({ id: 9, total: 5000, created_at: "2026-11-12T02:00:00Z" })],
    quotes: [quote({ id: 10, total: 50000, created_at: "2026-11-09T02:00:00Z" })],
    depositEntries: [dep("2026-11-05T02:00:00Z")],
  });
  eq("มัดจำก่อนมีเอกสาร → บิลวันแรก 2 ใบ", v(i), [50000, 50000, "bill"]);
}
{
  const i = idx({ depositEntries: [dep("2026-11-05T02:00:00Z")] });
  eq("ไม่มีเอกสารเลย → null (ผู้เรียกใช้ยอดปัจจุบัน)", v(i), null);
  eq("ไม่มีวันมัดจำ + ไม่มีรายการเงิน → null", idx({ bills: [bill({ total: 100 })] }).valueAtDeposit("J", null), null);
}
{
  // ไม่มีรายการเงินมัดจำ (งานเก่านำเข้า) → ใช้สิ้นวันมัดจำเวลาไทย
  const i = idx({ bills: [bill({ id: 7, total: 40000, created_at: "2026-11-16T10:00:00Z" }), bill({ id: 8, total: 9000, created_at: "2026-11-16T18:00:00Z" })] });
  eq("ไม่มีรายการเงิน → ตัดที่สิ้นวันมัดจำ (ไทย)", v(i, "J", "2026-11-16"), [40000, 40000, "bill"]);
}
{
  // ใบเสนอถูกยกเลิก / งานอื่น ไม่ปน
  const i = idx({
    quotes: [quote({ id: 10, status: "cancelled", total: 99999 }), quote({ id: 11, total: 20000 }), quote({ id: 12, job_id: "OTHER", total: 77777 })],
    depositEntries: [dep("2026-11-05T02:00:00Z"), dep("2026-11-01T00:00:00Z", "OTHER")],
  });
  eq("ข้ามใบเสนอที่ยกเลิก / ไม่ปนงานอื่น", v(i), [20000, 20000, "quote"]);
}

console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail ? 1 : 0);
