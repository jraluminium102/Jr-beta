// ============================================================
// สูตรคำนวณยอดเงิน — แหล่งความจริงเดียว (กฎเหล็ก: ยอดต้องตรง)
// ลำดับ: (ยอดรวม − ส่วนลด) → VAT → (− หัก ณ ที่จ่าย) = ยอดรับสุทธิ
// ============================================================
import type { QuotationItem, InstallmentFooter } from "./types";

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
// ⚠ ห้ามปัดบาทเต็ม — เจ้าของยืนยัน 15 ก.ค.69: "ไม่ปัดเศษ VAT โชว์เศษ แค่ตอนยอดสุดท้ายที่จะให้ลูกค้าจ่ายปัด"
//   (ตรงกับที่สั่งไว้ 13 ก.ค.) → เก็บสตางค์ทุกตัว · การปัดเกิดตอน "รับเงินจริง" (ใบเสร็จยึดเงินที่เข้าจริง)
//   helper roundBaht เดิมถูกลบทิ้งแล้ว — ไม่มีใครเรียก และเก็บไว้เสี่ยงคนหยิบไปใช้แล้วยอดไม่ตรง (subtotal+VAT≠total)

export interface MoneyInput {
  items: Pick<QuotationItem, "qty" | "unit_price">[];
  vat_rate: number; // 0 | 7
  discount_pct: number; // 0–100 · ใช้เมื่อ "ไม่ได้" ส่ง discount_amt (โหมด %)
  // ส่วนลดเป็น "จำนวนเงิน" (โหมดบาท) — ถ้าส่งมา (ไม่ null) จะใช้ค่านี้ตรง ๆ เป็นส่วนลด (authoritative)
  // ชนะ discount_pct เสมอ · clamp 0..subtotal · เลิกคิด amt กลับจาก % ทุกที่ (กัน round-trip drift · บัญชีสั่ง)
  discount_amt?: number;
  wht_rate: number; // 0 | 1 | 2 | 3 | 5
  // ── ค่าแรง (17 ก.ค.69) — หัก ณ ที่จ่ายคิดจาก "ค่าแรงอย่างเดียว" ไม่ใช่ทั้งบิล ──
  //   labor_amount = ค่าแรงเป็นบาท (authoritative · mirror discount_amt) ชนะ labor_pct · clamp 0..after_discount
  //   labor_pct    = ค่าแรงเป็น % ของ after_discount (ใช้เมื่อไม่ส่ง labor_amount)
  //   ⚠ legacy: ไม่ส่งทั้งคู่ = ฐาน WHT ยังเป็นทั้งบิล (after_discount) เหมือนเดิม — กันใบเก่า/golden เดิมพัง
  labor_amount?: number;
  labor_pct?: number;
}

export interface MoneyResult {
  subtotal: number;
  discount_amt: number;
  after_discount: number;
  vat_amt: number;
  total: number;
  wht_amt: number;
  net: number;
  labor_amt: number;    // ค่าแรงก่อน VAT ที่ใช้จริง (ฐาน WHT) · 0 ถ้าไม่ระบุ
  material_amt: number; // ค่าของ = after_discount − labor
}

export function computeTotals(input: MoneyInput): MoneyResult {
  const subtotal = round2(
    input.items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.unit_price) || 0), 0)
  );
  // ส่วนลด: โหมดบาท (discount_amt ส่งมา) ชนะเสมอ · ไม่งั้นคิดจาก % · clamp 0..subtotal (กัน after_discount ติดลบ)
  const rawDiscount = input.discount_amt != null
    ? (Number(input.discount_amt) || 0)
    : (subtotal * (Number(input.discount_pct) || 0)) / 100;
  const discount_amt = round2(Math.min(Math.max(0, rawDiscount), subtotal));
  const after_discount = round2(subtotal - discount_amt);
  // ค่าแรง: โหมดบาทชนะ % · clamp 0..after_discount (WHT คิดจากฐานก่อน VAT หลังส่วนลด · ท.ป.4/2528)
  const laborProvided = input.labor_amount != null || input.labor_pct != null;
  const rawLabor = input.labor_amount != null
    ? (Number(input.labor_amount) || 0)
    : (after_discount * (Number(input.labor_pct) || 0)) / 100;
  const labor_amt = round2(Math.min(Math.max(0, rawLabor), after_discount));
  const material_amt = round2(after_discount - labor_amt);
  // ห้ามปัดเศษกลางทาง (เจ้าของสั่ง 13ก.ค.69): รายการมีทศนิยม → VAT/หัก ณ ที่จ่าย เก็บ 2 ตำแหน่ง (สตางค์)
  // ไม่ปัดบาทเต็ม เพราะทำให้ยอดไม่ตรง (subtotal+VAT≠total) · ปัดเฉพาะตอนโชว์ยอดสุดท้ายถ้าจำเป็น
  const vat_amt = round2((after_discount * (Number(input.vat_rate) || 0)) / 100);
  const total = round2(after_discount + vat_amt);
  // ⚠ ฐาน WHT: ระบุค่าแรง → หักเฉพาะค่าแรง (17 ก.ค.69) · ไม่ระบุ → ทั้งบิล (legacy · จ้างทำของ 15 ก.ค.)
  const whtBase = laborProvided ? labor_amt : after_discount;
  const wht_amt = round2((whtBase * (Number(input.wht_rate) || 0)) / 100);
  const net = round2(total - wht_amt);
  return { subtotal, discount_amt, after_discount, vat_amt, total, wht_amt, net, labor_amt, material_amt };
}

// ── ส่วนลดหลายรายการ (multi-discount · ใบเสนอ) — 22 ก.ค.69 ──
//   แต่ละข้อ: amt (บาท) = ตัวตั้งจริง (authoritative · บัญชีสั่ง กัน round-trip drift) · pct = ตัวโชว์/ตัวช่วยกรอก
//   ยอดรวมส่วนลด = Σ(amt>0 ? amt : subtotal×pct/100) clamp 0..subtotal → ป้อน computeTotals เป็น discount_amt เดียว
//   ⚠ money core (computeTotals) รับ discount_amt เดียวเหมือนเดิม → billing/VAT/WHT/verify ไม่กระทบ
export interface DiscountLine {
  label?: string;
  pct?: number;   // % (โชว์/ช่วยกรอก · ไม่ authoritative)
  amt?: number;   // บาท (ตัวตั้งจริง)
}

export function sumDiscountLines(subtotal: number, lines?: DiscountLine[] | null): number {
  if (!Array.isArray(lines) || lines.length === 0) return 0;
  const sub = Math.max(0, Number(subtotal) || 0);
  let total = 0;
  for (const d of lines) {
    const amt = Number(d?.amt) || 0;
    const pct = Number(d?.pct) || 0;
    total += amt > 0 ? amt : (sub * pct) / 100;
  }
  return round2(Math.min(Math.max(0, total), sub));
}

export const lineTotal = (qty: number, unit_price: number) =>
  round2((Number(qty) || 0) * (Number(unit_price) || 0));

// footer ใบวางบิล (display-only) — คิด snapshot จาก subtotal + %ส่วนลด + %VAT + %หัก ณ ที่จ่าย
// ใช้ computeTotals แหล่งเดียว (เหมือนใบเสนอ) → ยอด/สุทธิ ถูกต้องตามกฎไทย · เก็บ % ไว้โชว์ด้วย
export function footerSnapshot(
  subtotal: number, discount_pct: number, vat_rate: number, wht_rate: number,
  discount_amt?: number, // โหมดบาท — ถ้าส่งมาใช้ตรง ๆ (authoritative) · ไม่ส่ง = คิดจาก % (เดิม)
  labor_amount?: number, // ค่าแรงบาท (authoritative) → WHT คิดเฉพาะค่าแรง (17 ก.ค.69) · ไม่ส่ง = ทั้งบิล (legacy)
  labor_pct?: number,    // ค่าแรง % ของ after_discount (ใช้เมื่อไม่ส่ง labor_amount)
): InstallmentFooter {
  const sub = Math.max(0, Number(subtotal) || 0);
  const dp = Math.max(0, Math.min(100, Number(discount_pct) || 0));
  const vr = Math.max(0, Number(vat_rate) || 0);
  const wr = Math.max(0, Number(wht_rate) || 0);
  const t = computeTotals({
    items: [{ qty: 1, unit_price: sub }], vat_rate: vr, discount_pct: dp, wht_rate: wr,
    ...(discount_amt != null ? { discount_amt } : {}),
    ...(labor_amount != null ? { labor_amount } : {}),
    ...(labor_pct != null ? { labor_pct } : {}),
  });
  return {
    subtotal: t.subtotal, discount_pct: dp, discount_amt: t.discount_amt,
    vat_rate: vr, vat_amt: t.vat_amt, wht_rate: wr, wht_amt: t.wht_amt, net: t.net,
  };
}

// ============================================================
// ถอด VAT ออกจาก "ยอดที่รวม VAT แล้ว" (back-out) — สำหรับ footer พิมพ์แยกงวด
// ยอดงวด (amount) เป็น "ตัวตั้ง" ไม่คิดใหม่ → แค่บอกว่าในนั้นเป็นยอดก่อน VAT เท่าไร / VAT เท่าไร
// ผลรวมทุกงวด = net ทั้งใบเสมอ (ไม่เพี้ยน) · บัญชี approve วิธี back-out สำหรับ "ใบวางบิล" (ไม่ใช่ใบกำกับภาษี)
// ⚠ ถ้าจะออกใบกำกับภาษีต่องวดจริง ต้องให้งวดสุดท้ายอุ้มเศษ VAT (คนละงาน — ใช้ตาราง receipts)
// ⚠⚠ contract สำคัญ: amountInclVat ต้องเป็น "ยอดรวม VAT ล้วน" (base×(1+rate)) — ห้ามถูกหัก ณ ที่จ่ายมาก่อน
//    ถ้ายอดงวดถูกหัก WHT ระดับใบแล้ว (amount=net) base/vat ที่ได้จะเพี้ยน → ต้องไม่แยกค่าแรง/ถอด VAT (บัญชีเตือน)
// ============================================================
// นโยบายการปัด = "Method A: ปัด VAT ก่อน แล้วให้ฐานอุ้มเศษ" (บัญชีเคาะ 15 ก.ค.69)
//   1) ตัวเลขที่มีผลทางกฎหมายคือ VAT (ม.86/4(5) ต้องแสดงจำนวนภาษีแยกชัดแจ้ง) → ปัดตัวนั้นให้ตรงที่สุด
//   2) ฐาน + VAT = ยอดรวม เป๊ะเสมอ (ไม่มีสตางค์ลอย)
//   3) ตรงกับที่ receipts/route.ts ทำอยู่เดิม → ใบเสร็จเก่าที่ถูกอยู่แล้วไม่ขยับแม้แต่สตางค์เดียว
// ⚠ สรรพากรไม่ได้กำหนดทิศทางการปัดของการถอด VAT ย้อนกลับเป็นกฎหมาย — นี่คือนโยบายบริษัท ควรให้ผู้สอบบัญชีเคาะรับรอง 1 ครั้ง
export function backoutVat(amountInclVat: number, vatRate: number): { base: number; vat: number } {
  const { base, vat } = splitCashReceived(amountInclVat, vatRate, 0);
  return { base, vat };
}

/**
 * แยก "เงินสดที่รับจริง" กลับเป็น ฐาน / VAT / หัก ณ ที่จ่าย — แหล่งความจริงเดียวของใบเสร็จ
 *
 * ทำไมต้องมี: ใบวางบิลที่มีหัก ณ ที่จ่าย เก็บ total = net (หลังถูกหักแล้ว) → งวดแตกจากยอดนั้น
 * ถ้าเอาเงินที่รับไปถอด VAT ตรง ๆ จะได้ฐานต่ำกว่าจริง → VAT ขายขาด กระทบ ภ.พ.30
 *   เงินรับ A = ฐาน × (1 + r/100 − w/100)   →   ฐาน = A / (1 + r/100 − w/100)
 * หลักภาษี: WHT = การหักเงินที่จ่าย (ม.50/69 ทวิ) ไม่ใช่ส่วนลดราคา → "ไม่ลดฐาน VAT"
 *          และ WHT คิดจากฐานก่อน VAT (ท.ป.4/2528) — ตรงกับ computeTotals ที่คิด wht จาก after_discount
 * ปัด: ปัดตัวภาษีก่อน แล้ว plug ฐาน = A − vat + wht → บังคับ ฐาน + VAT − WHT = A เป๊ะ
 *
 * ตัวอย่าง: A=104,000 · VAT 7% · WHT 3% → ฐาน 100,000 · VAT 7,000 · WHT 3,000 · รวมทั้งสิ้น 107,000
 */
export function splitCashReceived(
  cashReceived: number, vatRate: number, whtRate: number,
): { base: number; vat: number; wht: number; gross: number } {
  const A = round2(Number(cashReceived) || 0);
  const r = Math.max(0, Number(vatRate) || 0);
  const w = Math.max(0, Number(whtRate) || 0);
  if (r <= 0 && w <= 0) return { base: A, vat: 0, wht: 0, gross: A };
  const f = 1 + r / 100 - w / 100;
  const raw = f > 0 ? A / f : A; // f<=0 = หักมากกว่ายอด (ไม่เกิดจริง) → กันหารศูนย์/ติดลบ
  const vat = round2((raw * r) / 100);
  const wht = round2((raw * w) / 100);
  const base = round2(A - vat + wht); // plug — ฐานอุ้มเศษ
  return { base, vat, wht, gross: round2(base + vat) };
}

/**
 * แยกยอดใบเสร็จ เมื่อยอดตั้งต้นเป็น "ยอดเต็มรวม VAT" (ยังไม่ถูกหัก ณ ที่จ่าย) แล้วลูกค้าหัก ณ ที่จ่ายตอนจ่าย
 *   = ใบวางบิลที่ไม่มีหักระดับใบ (ยอดงวดเป็นยอดเต็ม) แต่โชว์ "หัก 3% งวดสุดท้าย" / ผู้ออกใบติ๊กหักตอนออกใบเสร็จ
 *   ฐาน + VAT = ยอดเต็ม (ไม่ gross-up) · หัก = ฐาน × w% · เงินสดรับ = ยอดเต็ม − หัก
 * ต้นเหตุ (เจ้าของแจ้ง 10 ธ.ค.69 · BL2569100056 → INV2569120008): เดิมใช้ splitCashReceived ซึ่งมองยอดงวดเป็น
 *   "เงินสดหลังหักแล้ว" → ดันฐานขึ้น 26,001 → 26,751.03 ใบเสร็จไม่ตรงใบวางบิล + VAT ขายเกินจริง
 * ตัวอย่าง: ยอดเต็ม 26,001 · VAT 7% · หัก 3% → ฐาน 24,300 · VAT 1,701 · หัก 729 · เงินสดรับ 25,272
 */
export function splitGrossLessWht(
  grossInclVat: number, vatRate: number, whtRate: number,
): { base: number; vat: number; wht: number; gross: number; cash: number } {
  const s = splitCashReceived(grossInclVat, vatRate, 0); // ฐาน + VAT = ยอดเต็ม เป๊ะ (ฐานอุ้มเศษ)
  const w = Math.max(0, Number(whtRate) || 0);
  const wht = round2((s.base * w) / 100);
  return { base: s.base, vat: s.vat, wht, gross: s.gross, cash: round2(s.gross - wht) };
}

/**
 * ยอดงวด/ยอดบิลนี้ "ถูกหัก ณ ที่จ่ายมาแล้ว" ไหม — ตัวตัดสินเดียว ใช้ทั้งตอนออกใบเสร็จ, จอพรีวิว, และปุ่มแก้ยอดใบเสร็จ
 *   งวด booked (มี base_amt · บิลค่าแรง) → ดูอัตราหักของงวดนั้น (ยอดงวด = ฐาน+VAT−หัก)
 *   งวดปกติ/บิลไม่มีงวด → ดูอัตราหักระดับใบ (bn.wht_rate>0 = total และยอดงวดเป็นยอดหลังหัก)
 *   false = ยอดเป็นยอดเต็มรวม VAT (การหักเกิดตอนลูกค้าจ่าย · รายการรับเงินต้องปิดลูกหนี้เต็มยอด)
 */
export function amountIsNetOfWht(
  bill: { wht_rate?: number | null } | null | undefined,
  inst?: { base_amt?: number | null; wht_rate?: number | null } | null,
): boolean {
  if (inst && inst.base_amt != null) return (Number(inst.wht_rate) || 0) > 0;
  return (Number(bill?.wht_rate) || 0) > 0;
}

/**
 * แหล่งเดียวของ "แยกยอดบนใบเสร็จ" — จอพรีวิวกับ POST /api/receipts ต้องเรียกตัวนี้ทั้งคู่
 *   amountIsNetOfWht = true  → ยอดที่ตั้งถูกหัก ณ ที่จ่ายมาแล้ว (บิลมีหักระดับใบ / งวด booked ที่มีหัก) → gross-up เหมือนเดิม
 *   amountIsNetOfWht = false → ยอดที่ตั้งเป็นยอดเต็มรวม VAT → ถอด VAT แล้วหักออก (ตรงกับที่ใบวางบิลโชว์)
 *   cash = เงินสดที่ได้รับจริง
 */
export function splitReceiptAmounts(
  amount: number, vatRate: number, whtRate: number, amountIsNetOfWht: boolean,
): { base: number; vat: number; wht: number; gross: number; cash: number } {
  if (amountIsNetOfWht || !(Number(whtRate) > 0)) {
    const s = splitCashReceived(amount, vatRate, whtRate);
    return { ...s, cash: round2(Number(amount) || 0) };
  }
  return splitGrossLessWht(amount, vatRate, whtRate);
}

/**
 * ใบเสร็จที่ "รวมทั้งสิ้นเกินเงินที่รับของงวด" เพราะถูกคิดย้อนขึ้นผิด (บั๊กก่อน 10 ธ.ค.69: บิลยอดเต็ม + ติ๊กหัก ณ ที่จ่าย)
 *   → คืนยอดที่ถูก (สูตรเดียวกับออกใบเสร็จปกติ) สำหรับ "ออกใหม่แทนใบเดิม" · ไม่เข้าเคส = null
 *   ใช้ทั้งหน้าใบเสร็จ (ขึ้นแถบเตือน + ปุ่ม) และ POST /api/receipts/[id]/reissue — ตัดสินที่เดียว
 *   settled = เงินที่รับจริงของงวด (รายการรับเงินที่ผูกใบเสร็จ) · whtRateOverride = 0 เมื่อลูกค้าโอนเต็มไม่หัก
 *   ตั้งใจแคบ: ไม่แตะบิลหักระดับใบ / งวดบิลค่าแรง / ใบที่ไม่มีหัก / ใบที่ยอดรวมไม่เกินเงินที่รับ (เช่น แก้ยอดเองตั้งใจ)
 */
export function receiptRegrossFix(
  rc: { base_amt?: number | null; amount?: number | null; vat_rate?: number | null; vat_amt?: number | null; wht_rate?: number | null; wht_amt?: number | null },
  bill: { wht_rate?: number | null } | null | undefined,
  inst: { base_amt?: number | null; wht_rate?: number | null; amount?: number | null } | null | undefined,
  settled: number,
  whtRateOverride?: number,
): { amount: number; base_amt: number; vat_rate: number; vat_amt: number; wht_rate: number; wht_amt: number; net: number } | null {
  if (inst && inst.base_amt != null) return null;
  if (amountIsNetOfWht(bill, inst)) return null;
  if (!((Number(rc.wht_amt) || 0) > 0)) return null;
  const S = round2(Number(settled) || 0);
  if (!(S > 0)) return null;
  // (นักบัญชี 10 ธ.ค.69) เงินที่รับต้อง = ยอดงวดบนใบวางบิล — ถ้ารายการรับเงินถูกลงเป็น "เงินหลังหัก" (25,272 ทั้งที่งวด 26,001)
  //   จะถอด VAT จากยอดต่ำ → ฐานภาษีต่ำกว่าจริง → ไม่ออกใหม่อัตโนมัติ ให้คนตรวจเอง
  if (inst && inst.amount != null && Math.abs(S - round2(Number(inst.amount) || 0)) > 0.01) return null;
  const oldVat = Number(rc.vat_amt) || 0;
  const oldBase = rc.base_amt != null ? Number(rc.base_amt) || 0 : (Number(rc.amount) || 0) - oldVat;
  if (!(round2(oldBase + oldVat) > S + 0.01)) return null;
  const vr = Number(rc.vat_rate) || 0;
  const wr = whtRateOverride != null ? Math.max(0, Number(whtRateOverride) || 0) : Number(rc.wht_rate) || 0;
  const s = splitReceiptAmounts(S, vr, wr, false);
  return { amount: S, base_amt: s.base, vat_rate: vr, vat_amt: s.vat, wht_rate: wr, wht_amt: s.wht, net: s.cash };
}

// อัตราหัก ณ ที่จ่าย — ปรับที่จุดเดียวนี้
// ✅ เจ้าของยืนยัน 15 ก.ค.69: "หักทั้งยอดที่ตั้งไว้ — ดึงงวด 1 แล้วเลือกหัก 3 ก็หักทั้งยอดที่ดึง"
//    = สัญญาเป็น "จ้างทำของ" → หัก 3% ทั้งก้อน (ของ+แรง) ไม่แยกค่าแรง/ค่าของ · ตรง ท.ป.4/2528 ข้อ 8
//    → computeTotals คิด wht จาก after_discount (ฐานเต็มก่อน VAT) = ถูกแล้ว ไม่ต้องแก้
// หมายเหตุ: WHT ที่ระดับใบ (เฉลี่ยลงงวด) กับ "เลือกหักตอนดึงงวด" ให้เลข "เท่ากันเป๊ะ" (เชิงเส้น — บัญชีเดินเลขยืนยัน)
export const WHT_LABOR_RATE = 3;

// แตกยอดก่อน VAT เป็น ค่าแรง/ค่าของ ตามสัดส่วน labor_ratio (%) — ค่าของ = ส่วนที่เหลือ (อุ้มเศษ ไม่ปัดสองตัว)
export function splitLaborMaterial(baseExVat: number, laborRatioPct: number): { labor: number; material: number } {
  const base = round2(Number(baseExVat) || 0);
  const ratio = Math.min(100, Math.max(0, Number(laborRatioPct) || 0));
  const labor = round2((base * ratio) / 100);
  return { labor, material: round2(base - labor) };
}

// เอกสารการเงินโชว์ 2 ตำแหน่งเสมอ (บัญชีสั่ง 11ก.ค.69) — VAT/หัก ณ ที่จ่าย/ส่วนลด/ยอด ต้องมี .00
export const baht = (n: number) =>
  (Number(n) || 0).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ============================================================
// "VAT ที่ใช้จริง" ของใบวางบิล — แหล่งความจริงเดียว
// ใช้ร่วมกันทั้ง หน้าใบวางบิล · หน้าสร้างใบเสร็จ · POST /api/receipts (เดิมต่างคนต่างคิด → ใบเสร็จไม่ตรงใบที่ส่งลูกค้า)
// ยึด vat_rate_set (0095) = "อัตรา VAT ของใบนี้ยืนยันแล้ว" — ธงที่ booked จริง ตรวจย้อนได้
//   · true  → ใช้ bn.vat_rate (ผู้ใช้ติ๊ก VAT ที่ใบวางบิลเอง)
//   · false → ใบเก่า/ใบนำเข้า (ยอด flatten อาจรวม VAT อยู่แล้ว) → ไม่รู้ชัด ให้ผู้เรียก fallback jobs.vat_rate
//
// ⚠ ห้ามเอา footer_override มาตัดสิน (บัญชีสั่ง 15 ก.ค.69): มันคือ display-only ไม่แตะยอด booked
//    ถ้าให้มันขับใบกำกับภาษี = เอกสารภาษีอ้างตัวเลขที่ไม่ผูกบัญชี ตรวจย้อนไม่ได้ ผิดหลัก audit trail
//    → กันไม่ให้ต่างกันตั้งแต่ต้นทางแทน: ช่องแก้ footer แบบ display-only ล็อก VAT ไว้ (แก้ได้ที่ "แก้ VAT/ส่วนลด" เท่านั้น)
// ⚠ known=false = "เดาจากงาน" → ห้ามใช้สรุปว่าใบนี้ No-VAT (ดู isNoVatBill)
//
// ทำไมต้องแยกจาก has_tax_breakdown (อย่าเอามารวมกัน — บัญชีเตือน):
//   has_tax_breakdown = "subtotal เป็นยอดก่อน VAT จริง (ตรง quotations.subtotal)" → คุม UI ปุ่มแก้ VAT/footer
//   vat_rate_set      = "อัตรา VAT ยืนยันแล้ว" → คุมใบเสร็จ
//   "แก้ยอดบิล" (mode A) ทำให้ subtotal ไม่ตรงใบเสนอแล้ว (has_tax_breakdown=false) แต่ "การตัดสินใจ VAT ยังอยู่"
// ============================================================
export interface BillVatSource {
  vat_rate?: number | null;
  vat_rate_set?: boolean | null;
  vat_amt?: number | null;
}

/** การตัดสินใจ VAT ที่ "ตัวใบวางบิลเอง" บอกได้ (ไม่พึ่งงาน) */
export function billVatDecision(bn: BillVatSource): { rate: number; known: boolean } {
  if (bn.vat_rate_set) return { rate: Number(bn.vat_rate) || 0, known: true };
  // ★ 14 ก.ย.69: ใบที่ "มี VAT จริง booked อยู่" (vat_amt > 0 + อัตรา > 0 · footer ใบวางบิลโชว์ VAT) = รู้ชัดว่ามี VAT
  //   เดิม vat_rate_set=false → known=false → ใบเสร็จหล่นไป fallback jobs.vat_rate (บางงาน=0) → VAT หายทั้งที่บิลมี VAT
  //   ต้นเหตุ VAT หายบนใบเสร็จซ้ำ ๆ = ใบโชว์ VAT (bn.vat_amt) แต่ใบเสร็จตัดสินด้วย flag คนละตัว → แยกออกจากกัน
  //   ★ ต้องเช็ค vat_amt > 0 (ไม่ใช่แค่ vat_rate) — กันใบเก่า import ที่ vat_rate=7 ค้างแต่ยอด flatten ไม่มี VAT จริง (vat_amt=0)
  //     → ใบเก่าพวกนั้น vat_amt=0 → known=false → fallback jobs.vat_rate เหมือนเดิม (คงการป้องกัน 15 ก.ค.)
  const r = Number(bn.vat_rate) || 0;
  const va = Number(bn.vat_amt) || 0;
  if (r > 0 && va > 0) return { rate: r, known: true };
  return { rate: 0, known: false };
}

/** อัตรา VAT ที่ใบเสร็จ/ใบกำกับต้องใช้ = ของใบวางบิลถ้ารู้ชัด · ไม่งั้น fallback อัตราของงาน (ใบเก่า) */
export function effectiveBillVat(bn: BillVatSource, jobVatRate: number): number {
  const d = billVatDecision(bn);
  return d.known ? d.rate : Number(jobVatRate) || 0;
}

/**
 * ใบนี้ "ไม่มี VAT แน่ชัด" ไหม → รับชำระแล้วติ๊กว่าชำระพอ ไม่ต้องออกใบกำกับภาษี
 *
 * ⚠ ต่างจาก effectiveBillVat ตรงที่ "ดู footer_override ด้วย" — ตั้งใจ ไม่ใช่ความไม่สอดคล้อง:
 *   · effectiveBillVat = ขับ "ตัวเลข" บนเอกสารภาษี → ห้าม ov แตะ (ov ไม่ผูกยอด booked · ตรวจย้อนไม่ได้)
 *   · isNoVatBill      = "บล็อกไม่ให้ออกเอกสาร" → ov ใช้ได้ เพราะทิศนี้ fail-safe (กันไม่ให้ออกใบ ไม่ใช่ออกใบผิด)
 * ถ้าไม่มีบรรทัด ov นี้: ใบเก่าที่ footer (ที่ส่งลูกค้าจริง) โชว์ VAT 0 แต่ vat_rate_set=false
 *   → ปุ่มออกใบเสร็จจะโผล่ (เดิมซ่อน) → กดแล้ว fallback jobs.vat_rate=7 = ออกใบกำกับ VAT 7%
 *     ขัดกับใบที่ส่งลูกค้าไปแล้ว (บัญชีจับได้ตอนรีวิว 15 ก.ค.69 — regression จาก 0095)
 */
export function isNoVatBill(
  bn: BillVatSource & { footer_override?: { vat_rate?: number | null; net?: number | null } | null },
): boolean {
  const d = billVatDecision(bn);
  if (d.known) return d.rate <= 0;
  const ov = bn.footer_override;
  return !!(ov && typeof ov.net === "number" && (Number(ov.vat_rate) || 0) <= 0);
}

// ============================================================
// แบ่งงวดชำระอัตโนมัติตามยอดสุทธิ (PRD P0-5)
// ⏳ Q-2: งวด 4-5 "เหลือ-40k" ตีความว่ากันเงินประกัน 40,000 ไว้งวดสุดท้าย
//          (รอพี่นัทยืนยันสูตรชัด — ปรับ RETENTION ได้ที่นี่จุดเดียว)
//
// [DECIMAL FIX] รองรับสตางค์ (2 ตำแหน่ง) ครบลูกโซ่:
//   - a = round2(net) ไม่ปัดบาทเต็มอีกต่อไป
//   - งวดที่คิด %: round2(a * pct)
//   - งวด "ส่วนที่เหลือ" = round2(a - ผลรวมงวดอื่น) → อุ้มเศษสตางค์
//   - ผลรวมทุกงวด = a เป๊ะเสมอ (constraint tg_check_installment_sum tol 0.01 ผ่านแน่)
// ============================================================
export interface InstallmentPlan {
  seq: number;
  label: string;
  amount: number;
}

const RETENTION = 40000; // เงินประกันงวดท้าย (4-5 งวด) — คงเป็นจำนวนเต็ม (ตกลงกับลูกค้าไว้ชัดเจน)

// ── คำอธิบายงวด (ใบค่าแรง planInstallments) — 22 ก.ค.69 ──
//   หัวงวดตามตำแหน่ง: งวดแรก(เบิกมัดจำ) / กลาง(เข้าติดตั้ง 50%) / สุดท้าย(เก็บงานเรียบร้อย) · retention = เงินประกัน
//   บรรทัดย่อยชนิดเงิน (เฉพาะมี VAT): ค่าวัสดุ/ค่าแรง/เงินประกัน (รวมVat)
//   ⚠ label เป็น "ข้อความ" ล้วน — ไม่กระทบยอด/golden test (cell เช็คแค่ kind/amount/base/vat/wht) · แก้ต่อใบได้ (PrintLabelEditor)
// นามออกบิลเป็น "บริษัท/นิติบุคคล" ไหม — ใช้ตัดสินว่าใส่หมายเหตุ "หักภาษี ณ ที่จ่าย" ในงวดค่าแรง (เจ้าของสั่ง 6 ต.ค.69)
export const isCompanyName = (name?: string | null): boolean =>
  /บริษัท|จำกัด|หจก|ห้างหุ้นส่วน|บมจ|บจก/.test(String(name ?? ""));

// ── หัก ณ ที่จ่าย "งวดสุดท้าย" ของบิลบริษัท (เจ้าของสั่ง 22 ต.ค.69) — โชว์บนใบวางบิลอย่างเดียว ไม่แตะยอด booked ──
//   เข้าเมื่อ: นามออกบิลเป็นบริษัท + บิลมี VAT + ยังไม่มี WHT ที่ไหนในบิลเลย (ทั้งใบ / งวด booked / footer งวดที่แก้แล้ว)
//   ฐาน = ยอดงวดสุดท้าย (รวม VAT) ถอด VAT ออก × 3% · ยอดเงินจริงยังเป็นยอดงวดเดิม — ลูกค้าหักเองตอนจ่าย (ติ๊ก 3% ตอนออกใบเสร็จ)
export const LAST_INST_WHT_RATE = 3;
type WhtInst = { seq: number; amount: number; sort_order: number; base_amt?: number | null; wht_rate?: number | null; footer_override?: { wht_amt?: number; wht_rate?: number; net?: number } | null };
export function lastInstallmentWht(
  bill: BillVatSource & { customer_snapshot?: { name?: string | null } | null; wht_amt?: number | null; footer_override?: { wht_amt?: number; net?: number } | null },
  installments: WhtInst[],
): { seq: number; rate: number; wht: number; fromOverride: boolean } | null {
  if (!isCompanyName(bill.customer_snapshot?.name)) return null;
  // VAT ต้อง "รู้ชัด" (billVatDecision) — กันใบเก่า import ที่ vat_rate=7 ค้างแต่ไม่มี VAT จริง
  const vd = billVatDecision(bill);
  const vr = vd.known ? vd.rate : 0;
  if (!(vr > 0) || (Number(bill.wht_amt) || 0) > 0 || installments.length === 0) return null;
  if (bill.footer_override && typeof bill.footer_override.net === "number" && (Number(bill.footer_override.wht_amt) || 0) > 0) return null;
  const sorted = installments.slice().sort((a, b) => a.sort_order - b.sort_order);
  const last = sorted[sorted.length - 1];
  const ovWht = (i: WhtInst) => (i.footer_override && typeof i.footer_override.net === "number") ? Number(i.footer_override.wht_amt) || 0 : 0;
  // บิลค่าแรง (ภาษี booked ต่องวด) = ระบบคุม WHT เองแล้ว (งวดท้ายอาจเป็นเงินประกัน) · งวดอื่นแก้ footer ให้หักไว้แล้ว → ไม่เติม
  if (installments.some((i) => i.base_amt != null)) return null;
  if (sorted.slice(0, -1).some((i) => ovWht(i) > 0)) return null;
  // งวดสุดท้ายเคยแก้ footer ใส่หักเองแล้ว → ใช้ยอดนั้น (หน้าพิมพ์งวดนั้นโชว์จาก footer อยู่แล้ว)
  if (ovWht(last) > 0) return { seq: last.seq, rate: Number(last.footer_override?.wht_rate) || LAST_INST_WHT_RATE, wht: ovWht(last), fromOverride: true };
  const amt = Number(last.amount) || 0;
  if (amt <= 0) return null;
  // ใช้ตัวเดียวกับใบเสร็จ (splitGrossLessWht) → ยอดหักบนใบวางบิล = ยอดหักบนใบเสร็จ เป๊ะทุกสตางค์
  return { seq: last.seq, rate: LAST_INST_WHT_RATE, wht: splitGrossLessWht(amt, vr, LAST_INST_WHT_RATE).wht, fromOverride: false };
}

export function billInstallmentLabel(
  i: number, n: number, kind: "material" | "labor" | "retention", vatRate: number,
  opts?: { company?: boolean; whtRate?: number },
): string {
  const head =
    kind === "retention" ? "งวดสุดท้าย  เบิกเงินประกันผลงาน"
      : i === 0 ? "งวดแรก  เบิกมัดจำลูกค้าตกลงว่าจ้างงาน"
        : i === n - 1 ? "งวดสุดท้าย  เบิกส่วนที่เหลือ เมื่อเก็บงานเรียบร้อยแล้ว"
          : `งวดที่ ${i + 1}  เบิกวันแรกเข้าติดตั้ง และงานเสร็จแล้ว 50%`;
  if (!(Number(vatRate) > 0)) return head;   // ไม่มี VAT = ไม่มีบรรทัดย่อยชนิดเงิน
  // บริษัท + งวดค่าแรง(มี WHT) → "ค่าแรงติดตั้ง (รวมVat + หักภาษี ณ ที่จ่าย X%)" (เจ้าของสั่ง 6 ต.ค.69)
  if (kind === "labor" && opts?.company && Number(opts?.whtRate) > 0) {
    return `${head}\n- ค่าแรงติดตั้ง (รวมVat + หักภาษี ณ ที่จ่าย ${Number(opts.whtRate)}%)`;
  }
  const sub = kind === "labor" ? "ค่าแรง" : kind === "retention" ? "เงินประกัน" : "ค่าวัสดุ";
  return `${head}\n- ${sub} (รวมVat)`;
}

// ── คำอธิบายงวด "กดวางบิลอัตโนมัติ" (suggestInstallments) — เจ้าของเคาะ 22 ก.ค.69 ──
//   งวดแรก = มัดจำ · งวดกลาง = ไมล์สโตน %ตามจำนวนงวด · งวดสุดท้าย = "ส่วนที่เหลือ เก็บงานเรียบร้อย"
//   ⚠ งวดประกัน (retention) คงจำนวนเงินเท่าเดิม แต่ "เลิกใช้คำว่าเงินประกัน" → หัว = งวดสุดท้าย, บรรทัดย่อย VAT = ค่าแรง
//   ไมล์สโตนงวดกลาง: 4งวด → 50/80% · 5งวด → 40/60/80% (i เริ่ม 0 · index 1..n-2 คืองวดกลาง)
//   แยกจาก billInstallmentLabel เพราะใบค่าแรง (planInstallments) ยังใช้คำว่า "เงินประกัน" ตามบัญชี
const SUGGEST_MID: Record<number, { p: number; first?: boolean }[]> = {
  3: [{ p: 50, first: true }],
  4: [{ p: 50, first: true }, { p: 80 }],
  5: [{ p: 40, first: true }, { p: 60 }, { p: 80 }],
};
export function suggestLabel(
  i: number, n: number, kind: "material" | "retention", vatRate: number,
  opts?: { company?: boolean },
): string {
  let head: string;
  if (i === 0) head = "งวดแรก  เบิกมัดจำลูกค้าตกลงว่าจ้างงาน";
  else if (i === n - 1) head = "งวดสุดท้าย  เบิกส่วนที่เหลือ เมื่อเก็บงานเรียบร้อยแล้ว";
  else {
    const m = (SUGGEST_MID[n] ?? [])[i - 1] ?? { p: 50, first: i === 1 };
    head = m.first
      ? `งวดที่ ${i + 1}  เบิกวันแรกเข้าติดตั้ง และงานเสร็จแล้ว ${m.p}%`
      : `งวดที่ ${i + 1}  เบิกเมื่องานติดตั้งเสร็จแล้ว ${m.p}%`;
  }
  if (!(Number(vatRate) > 0)) return head;   // ไม่มี VAT = ไม่มีบรรทัดย่อยชนิดเงิน
  // เจ้าของเคาะ 24 ก.ค.69: งวดสุดท้าย = "ค่าแรง (รวมVat)" เสมอ ไม่ว่าแบ่งกี่งวด (เดิมเฉพาะแผนมีเงินประกัน) · งวดอื่น = ค่าวัสดุ
  // บริษัท → งวดสุดท้ายระบุหัก ณ ที่จ่าย (เจ้าของสั่ง 22 ต.ค.69 · ยอดแสดงจาก lastInstallmentWht)
  if (i === n - 1 && opts?.company) return `${head}\n- ค่าแรงติดตั้ง (รวมVat + หักภาษี ณ ที่จ่าย ${LAST_INST_WHT_RATE}%)`;
  const sub = i === n - 1 ? "ค่าแรง" : "ค่าวัสดุ";
  return `${head}\n- ${sub} (รวมVat)`;
}

export function suggestInstallments(net: number, vatRate = 0, opts?: { company?: boolean }): InstallmentPlan[] {
  // round2 (ไม่ใช่ Math.round) — คงสตางค์ไว้ ไม่ปัดเป็นบาทเต็ม
  const a = Math.max(0, round2(Number(net) || 0));
  const mk = (parts: number[], kinds: ("material" | "retention")[]): InstallmentPlan[] =>
    parts.map((amt, i) => ({ seq: i + 1, label: suggestLabel(i, parts.length, kinds[i], vatRate, opts), amount: amt }));

  if (a <= 100000) {
    // 2 งวด: 70% / 30% (งวด 2 = เหลือ → อุ้มเศษ · ผลรวม = a เป๊ะ)
    const g1 = round2(a * 0.7);
    return mk([g1, round2(a - g1)], ["material", "material"]);
  }
  if (a <= 300000) {
    // 3 งวด: 40% / 50% / 10% (งวด 3 = เหลือ)
    const g1 = round2(a * 0.4), g2 = round2(a * 0.5);
    return mk([g1, g2, round2(a - g1 - g2)], ["material", "material", "material"]);
  }
  if (a <= 500000) {
    // 3 งวด: 35% / ส่วนที่เหลือ / ประกัน 30,000 (เจ้าของเคาะ 21ก.ค.69)
    const ret = 30000;
    const g1 = round2(a * 0.35);
    return mk([g1, round2(a - g1 - ret), ret], ["material", "material", "retention"]);
  }
  if (a <= 700000) {
    // 4 งวด: 35% / 30% / ส่วนที่เหลือ / ประกัน 40,000 (เหมือนเดิม)
    const g1 = round2(a * 0.35), g2 = round2(a * 0.3);
    const g3 = round2(a - g1 - g2 - RETENTION);
    return mk([g1, g2, g3, RETENTION], ["material", "material", "material", "retention"]);
  }
  // 5 งวด: 25% × 3 / ส่วนที่เหลือ / RETENTION(40,000)
  const g = round2(a * 0.25);
  const g4 = round2(a - g * 3 - RETENTION);
  return mk([g, g, g, g4, RETENTION], ["material", "material", "material", "material", "retention"]);
}

// ============================================================
// planInstallments — แบ่งงวด + ภาษี "booked ต่องวด" (17 ก.ค.69 · accountant design)
//   หัก ณ ที่จ่ายเฉพาะค่าแรง → WHT กองที่ "งวดค่าแรง" ก้อนเดียว (งวดค่าของ wht=0)
//   เงินประกัน (retention) = เลื่อนรับเงินฝั่งค่าของ → งวดสุดท้ายจริง (kind=retention, wht=0)
//   ⚠ ทำงานในโดเมน base (ไม่ใช่ amount): amount = base + vat − wht (นิยาม) →
//      Σamount=net · Σbase=after_discount · Σvat=vat_total · Σwht=wht_total เป๊ะ (กัน double-round)
//   accountant เดินเลข 4 เคส (รวมงานใหญ่ 5 งวด) ครบทั้ง 4 invariant · verify-billing section ⑨
// ============================================================
export interface InstallmentTaxPlan {
  seq: number;
  label: string;
  amount: number;    // เงินรับจริงของงวด = base + vat − wht
  base_amt: number;  // ฐานก่อน VAT ของงวด
  vat_amt: number;
  wht_amt: number;
  vat_rate: number;
  wht_rate: number;
  kind: "material" | "labor" | "retention";
}

// จำนวนงวด + สัดส่วน "ฝั่งค่าของ" (ตัดด้วย net คงความคุ้นเดิม) — ปรับจุดเดียวนี้ (เจ้าของ/บัญชีเคาะได้)
function bracketMaterial(net: number): [number, number[]] {
  if (net <= 100000) return [1, [1.0]];
  if (net <= 300000) return [2, [0.6, 0.4]];
  if (net <= 700000) return [2, [0.5, 0.5]];
  return [3, [0.4, 0.3, 0.3]];
}

export function planInstallments(opts: {
  material_amt: number; labor_amt: number; vat_rate: number; wht_rate: number;
  hasRetention?: boolean; retention?: number; company?: boolean;   // company=นามออกบิลเป็นนิติบุคคล → งวดค่าแรงระบุ WHT
}): { installments: InstallmentTaxPlan[]; retentionApplied: boolean; retentionRequested: boolean } {
  const material_amt = round2(Math.max(0, Number(opts.material_amt) || 0));
  const labor_amt = round2(Math.max(0, Number(opts.labor_amt) || 0));
  const vrRate = Math.max(0, Number(opts.vat_rate) || 0);
  const wrRate = Math.max(0, Number(opts.wht_rate) || 0);
  const vr = vrRate / 100, wr = wrRate / 100;
  const retention = round2(Number(opts.retention) || 40000);
  const hasRetention = !!opts.hasRetention;

  const after_discount = round2(material_amt + labor_amt);
  const vat_total = round2(after_discount * vr);
  const wht_total = round2(labor_amt * wr);   // ฐาน = ค่าแรงล้วน
  const net = round2(after_discount + vat_total - wht_total);

  // งวดค่าแรง — WHT ทั้งใบกองที่นี่ก้อนเดียว
  const hasLabor = labor_amt > 0.005;
  let L: InstallmentTaxPlan | null = null;
  if (hasLabor) {
    const base = round2(labor_amt);
    const vat = round2(labor_amt * vr);
    L = { seq: 0, label: "", base_amt: base, vat_amt: vat, wht_amt: wht_total, amount: round2(base + vat - wht_total), vat_rate: vrRate, wht_rate: wrRate, kind: "labor" };
  }
  const labNet = L ? L.amount : 0;
  const matNet = round2(net - labNet);

  // งวดเงินประกัน — งวดสุดท้ายจริง, กันจากฝั่งค่าของ, wht=0
  const useRet = hasRetention && matNet > retention + 0.005;
  let R: InstallmentTaxPlan | null = null;
  if (useRet) {
    const base = vr > 0 ? round2(retention / (1 + vr)) : retention;
    R = { seq: 0, label: "", base_amt: base, vat_amt: round2(retention - base), wht_amt: 0, amount: retention, vat_rate: vrRate, wht_rate: 0, kind: "retention" };
  }

  // งวดค่าของย่อย — ปิดยอด base/vat ที่เหลือของฝั่งค่าของ (งวดสุดท้ายอุ้มเศษ)
  const matBaseSplit = round2(material_amt - (useRet ? R!.base_amt : 0));
  const matVatSplit = round2(vat_total - (hasLabor ? L!.vat_amt : 0) - (useRet ? R!.vat_amt : 0));
  const M: InstallmentTaxPlan[] = [];
  if (matBaseSplit > 0.005) {
    const [nMat, ratios] = bracketMaterial(net);
    let accB = 0, accV = 0;
    for (let i = 0; i < nMat; i++) {
      let b: number, v: number;
      if (i < nMat - 1) { b = round2(matBaseSplit * ratios[i]); v = round2(b * vr); }
      else { b = round2(matBaseSplit - accB); v = round2(matVatSplit - accV); }  // อุ้มเศษ
      accB = round2(accB + b); accV = round2(accV + v);
      M.push({ seq: 0, label: "", base_amt: b, vat_amt: v, wht_amt: 0, amount: round2(b + v), vat_rate: vrRate, wht_rate: 0, kind: "material" });
    }
  }

  const out: InstallmentTaxPlan[] = [...M];
  if (L) out.push(L);
  if (R) out.push(R);
  const n = out.length;
  out.forEach((it, i) => {
    it.seq = i + 1;
    it.label = billInstallmentLabel(i, n, it.kind, vrRate, { company: opts.company, whtRate: wrRate });   // บริษัท → งวดค่าแรงระบุ WHT
  });
  return { installments: out, retentionApplied: useRet, retentionRequested: hasRetention };
}

// ============================================================
// Rev ใบวางบิลได้แม้ชำระแล้ว (24 ส.ค.69 · accountant approve) — วางแผนงวด "ที่เหลือ" (unpaid) เท่านั้น
//   งวด locked (paid/partial-paid/มี receipt-finance ผูก) ตรึงไว้เป๊ะ ไม่แตะ — คำนวณจากยอดที่ "เหลือ" หลังหักไปแล้ว
//   ฟังก์ชัน pure (ไม่แตะ DB) — DB-touching (หา locked set จริง) อยู่ที่ lib/billing.ts:classifyLockedInstallments
//   ทดสอบได้ตรงด้วย scripts/verify-billing-rev.mjs (ไม่ต้องมี DB จริง)
// ============================================================
export interface RevPlanItem {
  label: string;
  amount: number;          // + = เก็บเงินเพิ่ม · − = รายการปรับปรุงยอด "รับเกินจากลูกค้า" (บาท)
  due_date: string | null;
  base_amt?: number | null;
  vat_amt?: number;
  wht_amt?: number;
  vat_rate?: number;
  wht_rate?: number;
  kind?: string | null;
}
export interface RevPlanResult {
  items: RevPlanItem[];
  newTotal: number;   // = lockedSum + Σ(items.amount) เสมอ (invariant ที่ RPC บังคับซ้ำอีกชั้น)
  overpaid: number;   // > 0 = paidLocked มากกว่า newTotal → ต้องคืน/เครดิตลูกค้า (แสดงเตือน ไม่บล็อก)
  taxWarning: boolean; // true = มีงวด locked ที่ไม่รู้ kind/base_amt (ใบเก่า) → เตือน "ตรวจภาษีต่องวดเอง"
}

const ADJUSTMENT_LABEL = "ปรับปรุงยอด — รับเงินเกินจากลูกค้า (Rev) ต้องคืน/เครดิตให้ลูกค้า";

/** บิลธรรมดา (ไม่มี labor_amt) — วางแผนใหม่จากยอดเป้าหมายทั้งใบ (newTotalTarget) ลบ lockedSum */
export function planRevUnpaidInstallments(opts: {
  newTotalTarget: number;
  lockedSum: number;
  paidLocked: number;
  vatRate: number;
}): RevPlanResult {
  const target = round2(Number(opts.newTotalTarget) || 0);
  const lockedSum = round2(Number(opts.lockedSum) || 0);
  const paidLocked = round2(Number(opts.paidLocked) || 0);
  const remaining = round2(target - lockedSum);

  if (remaining < -0.005) {
    // ยอดใหม่ต่ำกว่างวด locked (เกิดจาก "ยอดใหม่ < paidLocked" ที่เจ้าของอนุญาตให้ผ่าน 24 ส.ค.69)
    const items: RevPlanItem[] = [{ label: ADJUSTMENT_LABEL, amount: remaining, due_date: null }];
    const newTotal = round2(lockedSum + remaining); // = target เป๊ะ
    return { items, newTotal, overpaid: round2(Math.max(0, paidLocked - newTotal)), taxWarning: false };
  }
  if (remaining <= 0.005) {
    return { items: [], newTotal: lockedSum, overpaid: round2(Math.max(0, paidLocked - lockedSum)), taxWarning: false };
  }
  const plan = suggestInstallments(remaining, opts.vatRate);
  const items: RevPlanItem[] = plan.map((p) => ({ label: p.label, amount: p.amount, due_date: null }));
  const newTotal = round2(lockedSum + remaining);
  return { items, newTotal, overpaid: round2(Math.max(0, paidLocked - newTotal)), taxWarning: false };
}

/** บิลค่าแรง (labor_amt != null) — วางแผนใหม่จากฐาน material/labor ที่เหลือ (ก่อน VAT) ผ่าน planInstallments
 *  เพื่อให้ภาษีต่องวดถูกต้อง (base/vat/wht booked) เหมือนตอนสร้างบิลจริง */
export function planRevUnpaidInstallmentsLabor(opts: {
  targetMaterialBase: number;  // bt.material_amt ใหม่ทั้งใบ (หลังส่วนลด ก่อน VAT)
  targetLaborBase: number;     // bt.labor_amt ใหม่ทั้งใบ (หลังส่วนลด ก่อน VAT)
  lockedMaterialBase: number;  // Σ base_amt งวด locked kind=material/retention
  lockedLaborBase: number;     // Σ base_amt งวด locked kind=labor
  lockedUnknownBase: number;   // Σ (base_amt ?? amount) งวด locked ที่ไม่รู้ kind/base_amt ชัด (ใบเก่า) — กันไว้ฝั่ง material อนุรักษ์นิยม
  lockedSum: number;
  paidLocked: number;
  vatRate: number;
  whtRate: number;
  hasRetention?: boolean;
  retention?: number;
  /** ยอดเป้าหมายทั้งใบ (bt.net) — ใช้เทียบ overpaid เมื่อไม่เหลือให้วางแผน (remMaterial+remLabor<=0) */
  newTotalTarget: number;
}): RevPlanResult {
  const lockedSum = round2(Number(opts.lockedSum) || 0);
  const paidLocked = round2(Number(opts.paidLocked) || 0);
  const taxWarning = (Number(opts.lockedUnknownBase) || 0) > 0.005;

  const remLabor = round2(Math.max(0, (Number(opts.targetLaborBase) || 0) - (Number(opts.lockedLaborBase) || 0)));
  const remMaterial = round2(Math.max(
    0,
    (Number(opts.targetMaterialBase) || 0) - (Number(opts.lockedMaterialBase) || 0) - (Number(opts.lockedUnknownBase) || 0),
  ));

  if (remLabor + remMaterial <= 0.005) {
    const target = round2(Number(opts.newTotalTarget) || 0);
    const remaining = round2(target - lockedSum);
    if (remaining < -0.005) {
      const items: RevPlanItem[] = [{ label: ADJUSTMENT_LABEL, amount: remaining, due_date: null }];
      return { items, newTotal: round2(lockedSum + remaining), overpaid: round2(Math.max(0, paidLocked - target)), taxWarning: true };
    }
    return { items: [], newTotal: lockedSum, overpaid: round2(Math.max(0, paidLocked - lockedSum)), taxWarning };
  }

  const plan = planInstallments({
    material_amt: remMaterial, labor_amt: remLabor,
    vat_rate: opts.vatRate, wht_rate: opts.whtRate,
    hasRetention: opts.hasRetention, retention: opts.retention,
  });
  const items: RevPlanItem[] = plan.installments.map((p) => ({
    label: p.label, amount: p.amount, due_date: null,
    base_amt: p.base_amt, vat_amt: p.vat_amt, wht_amt: p.wht_amt, vat_rate: p.vat_rate, wht_rate: p.wht_rate, kind: p.kind,
  }));
  const newSum = round2(items.reduce((s, it) => s + it.amount, 0));
  const newTotal = round2(lockedSum + newSum);
  return { items, newTotal, overpaid: round2(Math.max(0, paidLocked - newTotal)), taxWarning };
}
