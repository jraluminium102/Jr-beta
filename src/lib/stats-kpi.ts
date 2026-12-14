/**
 * ยอดขาย KPI (เจ้าของสั่ง 10 ธ.ค.69) — "ยอดงาน ณ ตอนที่ลูกค้ามัดจำ" ไม่ขยับตามการแก้ใบหลังมัดจำ
 *   บัญชีจดสมุดยอดมัดจำด้วยยอดแรกที่ใช้มัดจำ → ใช้จ่ายค่าคอม/วัด KPI
 *   หน้า "ยอดขายจริง" = ยอดปัจจุบัน (แก้ใบ/Rev หลังมัดจำแล้วยอดเปลี่ยนตาม)
 *
 * วิธีคิด (อ่านอย่างเดียว ไม่เก็บอะไรเพิ่ม · คิดย้อนจากประวัติที่ระบบเก็บอยู่แล้ว):
 *   จุดตรึง T = เวลาที่ "บันทึกเงินมัดจำก้อนแรก" ของงาน (finance_entries DEPOSIT ตัวแรก รวมตัวที่ถูกยกเลิกทีหลัง)
 *               แต่ไม่เกินสิ้นวันมัดจำ (เวลาไทย) — บันทึกย้อนหลัง/นำเข้าทีหลัง ไม่ทำให้การแก้ใบระหว่างนั้นหลุดเข้ามา (QA 10 ธ.ค.69)
 *               ไม่มีรายการเงิน = สิ้นวันมัดจำ
 *   ข้อจำกัดที่รู้: บิลที่ยกเลิกก่อน T แต่ไม่มี audit การยกเลิก ใช้ updated_at แทน (ถูกแตะทีหลัง = อาจนับเกิน) · ยอดแยกหมวดสินค้าในหน้าไม่ได้ตรึง
 *   1) ใบวางบิลที่ยังใช้อยู่ ณ T → Σ ยอดก่อน VAT ของแต่ละใบ ณ T
 *        ยอด ณ T = ยอดเดิมใน audit ของ "การแก้ยอดครั้งแรกหลัง T" (ไม่มี = ไม่เคยแก้ = ยอดปัจจุบัน)
 *        ⚠ audit ของใบวางบิลเพิ่งเริ่มเก็บได้จริง 10 ธ.ค.69 (เดิม record_id เป็น uuid → เลขบิลใส่ไม่ได้ หายเงียบ)
 *          งานที่มัดจำก่อน KPI_AUDIT_SINCE จึงดูจาก "ประวัติ Rev ใบเสนอ" แทน: ใบเสนอของบิลถูกแก้ยอดหลัง T
 *          → ใช้ยอดใบเสนอ ณ T (ลองกับสมุดจดมือ พ.ย.69: คุณอภิวัฒน์ 70,000 · คุณอติคุณ 106,000 ตรง)
 *        ใบที่ถูกยกเลิกหลัง T นับด้วย (ตอนมัดจำยังใช้อยู่) — เว้นแต่ใบเสนอเดียวกันมีใบที่ยังใช้อยู่ ณ T อีกใบ (ใบซ้ำ) → นับใบที่ยังอยู่
 *        ใบที่ออกหลัง T ไม่นับ (เพิ่มงานหลังมัดจำ = อัปเดตหลังมัดจำ)
 *   2) ไม่มีบิล ณ T → ใบเสนอล่าสุดที่มีอยู่ ณ T (ยอด ณ T จากประวัติ Rev ถ้ามี)
 *   3) ไม่มีเอกสารอะไรเลย ณ T (มัดจำก่อนออกเอกสาร) → ชุดใบวางบิลของ "วันแรกที่ออกบิล"
 *   4) คิดไม่ได้ → null (ผู้เรียกใช้ยอดปัจจุบันแทน)
 *
 * pure — ไม่แตะฐานข้อมูล · เทสที่ scripts/verify-stats-kpi.mjs
 */

export type KpiBill = {
  id: number; job_id: string | null; quotation_id: number | null; status: string;
  total: number | null; vat_amt: number | null; wht_amt: number | null;
  created_at?: string | null; updated_at?: string | null;
};
export type KpiQuote = {
  id: number; job_id: string | null; status: string;
  total: number | null; vat_amt: number | null; created_at?: string | null;
};
/** rid = เลขเอกสารที่ไม่ใช่ uuid (audit() เก็บไว้ใน new_value._record_id เพราะคอลัมน์ record_id เป็น uuid) */
export type KpiAudit = { action: string; record_id: string | number | null; rid?: string | number | null; old_value: unknown; created_at: string };
export type KpiQuoteRev = { quotation_id: number; created_at: string; total: unknown; vat_amt: unknown };
export type KpiDepositEntry = { job_id: string | null; created_at: string | null };
export type KpiValue = { net: number; total: number; src: "bill" | "quote" };

/** action ใน audit_logs ที่เปลี่ยนยอด/สถานะใบวางบิล (ทุก route ที่แก้ยอดบิลเขียน audit พร้อมยอดเดิม) */
export const KPI_BILL_AUDIT_ACTIONS = [
  "UPDATE_BILLING_TOTAL", "UPDATE_BILLING_BREAKDOWN", "REVISE_BILLING_AFTER_PAYMENT", "UPDATE_INSTALLMENTS", "VOID_BILLING_NOTE",
] as const;

/** งานที่บันทึกมัดจำตั้งแต่เวลานี้ = ประวัติแก้ยอดบิลใน audit ครบ → เชื่อ audit อย่างเดียว · ก่อนหน้านี้ดูประวัติ Rev ใบเสนอก่อน */
export const KPI_AUDIT_SINCE = Date.parse("2026-12-11T00:00:00+07:00");

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const ms = (s: string | null | undefined): number => { if (!s) return 0; const t = Date.parse(s); return Number.isFinite(t) ? t : 0; };
const DAY = 86_400_000, TH = 7 * 3_600_000;
/** สิ้นวัน (เวลาไทย) ของวันที่ YYYY-MM-DD */
export const endOfThaiDay = (ymd: string): number => Date.parse(ymd.slice(0, 10) + "T23:59:59.999+07:00");
/** สิ้นวัน (เวลาไทย) ของ timestamp */
const endOfThaiDayOf = (t: number): number => Math.floor((t + TH) / DAY) * DAY + DAY - 1 - TH;

/** ยอดรวมของบิล "ก่อนการแก้ครั้งนั้น" จาก audit — total ตรง ๆ หรือ Σ งวดเดิม · อ่านไม่ได้ = null */
export function auditOldTotal(oldValue: unknown): number | null {
  if (!oldValue || typeof oldValue !== "object") return null;
  const o = oldValue as { total?: unknown; installments?: unknown };
  if (o.total != null && Number.isFinite(Number(o.total))) return round2(Number(o.total));
  if (Array.isArray(o.installments) && o.installments.length > 0) {
    let s = 0;
    for (const it of o.installments) {
      const a = Number((it as { amount?: unknown } | null)?.amount);
      if (!Number.isFinite(a)) return null;
      s += a;
    }
    return round2(s);
  }
  return null;
}

export function buildKpiIndex<Q extends KpiQuote>(input: {
  bills: KpiBill[]; quotes: Q[]; audits: KpiAudit[]; quoteRevs: KpiQuoteRev[]; depositEntries: KpiDepositEntry[];
  /** ตัวเลือก "ใบเสนอล่าสุด" ตัวเดียวกับหน้าสถิติ (ส่งแล้วชนะร่าง → วันออกใบล่าสุด → id) */
  pickQuote: (a: Q | undefined, b: Q) => Q;
}) {
  const billsByJob = new Map<string, KpiBill[]>();
  for (const b of input.bills) { if (!b.job_id) continue; const a = billsByJob.get(b.job_id) ?? []; a.push(b); billsByJob.set(b.job_id, a); }
  const quotesByJob = new Map<string, Q[]>();
  const quoteById = new Map<number, Q>();
  for (const q of input.quotes) { quoteById.set(q.id, q); if (!q.job_id) continue; const a = quotesByJob.get(q.job_id) ?? []; a.push(q); quotesByJob.set(q.job_id, a); }

  // ประวัติแก้ยอด / ยกเลิก ของแต่ละบิล (เรียงเก่า → ใหม่)
  const changesByBill = new Map<string, { at: number; oldTotal: number }[]>();
  const voidAtByBill = new Map<string, number>();
  for (const a of input.audits) {
    const rawId = a.rid ?? a.record_id;
    if (rawId == null || rawId === "") continue;
    const id = String(rawId), at = ms(a.created_at);
    if (!at) continue;
    if (a.action === "VOID_BILLING_NOTE") { voidAtByBill.set(id, Math.max(voidAtByBill.get(id) ?? 0, at)); continue; }
    const old = auditOldTotal(a.old_value);
    if (old == null) continue;
    const arr = changesByBill.get(id) ?? []; arr.push({ at, oldTotal: old }); changesByBill.set(id, arr);
  }
  for (const arr of changesByBill.values()) arr.sort((x, y) => x.at - y.at);

  const revsByQuote = new Map<number, { at: number; net: number; total: number }[]>();
  for (const r of input.quoteRevs) {
    const at = ms(r.created_at); if (!at || r.total == null || !Number.isFinite(Number(r.total))) continue;
    const arr = revsByQuote.get(Number(r.quotation_id)) ?? [];
    arr.push({ at, net: round2(num(r.total) - num(r.vat_amt)), total: round2(num(r.total)) });
    revsByQuote.set(Number(r.quotation_id), arr);
  }
  for (const arr of revsByQuote.values()) arr.sort((x, y) => x.at - y.at);

  // เวลาที่บันทึกเงินมัดจำก้อนแรกของงาน
  const depositAt = new Map<string, number>();
  for (const e of input.depositEntries) {
    if (!e.job_id) continue; const at = ms(e.created_at); if (!at) continue;
    const cur = depositAt.get(e.job_id); if (cur == null || at < cur) depositAt.set(e.job_id, at);
  }

  const cancelled = (b: KpiBill) => b.status === "cancelled";
  // เวลายกเลิกของบิล: audit → updated_at → ไม่รู้ (ถือว่ายกเลิกไปนานแล้ว = ไม่นับ)
  const voidAt = (b: KpiBill): number => voidAtByBill.get(String(b.id)) ?? ms(b.updated_at);
  const activeAt = (b: KpiBill, t: number) => ms(b.created_at) <= t && (!cancelled(b) || voidAt(b) > t);
  const billAt = (b: KpiBill, t: number): { net: number; total: number } => {
    const cur = num(b.total), curNet = cur - num(b.vat_amt) + num(b.wht_amt), curGross = cur + num(b.wht_amt);
    const first = (changesByBill.get(String(b.id)) ?? []).find((c) => c.at > t);
    if (!first || Math.abs(first.oldTotal - cur) < 0.005) return { net: round2(curNet), total: round2(curGross) };
    // รู้แค่ "ยอดรวม" เดิม → แตกก่อน VAT ด้วยสัดส่วนของใบปัจจุบัน (สมมติสถานะ VAT/หัก ณ ที่จ่าย ไม่เปลี่ยน)
    if (!(cur > 0)) return { net: first.oldTotal, total: first.oldTotal };
    return { net: round2(first.oldTotal * (curNet / cur)), total: round2(first.oldTotal * (curGross / cur)) };
  };
  const quoteNow = (q: Q) => ({ net: round2(num(q.total) - num(q.vat_amt)), total: round2(num(q.total)) });
  const quoteAt = (q: Q, t: number): { net: number; total: number } => {
    const first = (revsByQuote.get(q.id) ?? []).find((r) => r.at > t);
    return first ? { net: first.net, total: first.total } : quoteNow(q);
  };
  const billsValueAt = (jobBills: KpiBill[], t: number): KpiValue | null => {
    const act = jobBills.filter((b) => activeAt(b, t));
    if (!act.length) return null;
    const groups = new Map<string, KpiBill[]>();
    for (const b of act) { const k = b.quotation_id != null ? "q:" + b.quotation_id : "b:" + b.id; const a = groups.get(k) ?? []; a.push(b); groups.set(k, a); }
    let net = 0, total = 0;
    for (const g of groups.values()) {
      const live = g.filter((b) => !cancelled(b));
      // ทุกใบของใบเสนอนี้ถูกยกเลิกทีหลัง (ยกเลิกแล้วออกใหม่) → ใบล่าสุด ณ T คือใบที่ใช้มัดจำ
      const use = live.length ? live : [g.slice().sort((x, y) => ms(y.created_at) - ms(x.created_at) || y.id - x.id)[0]];
      // งานที่มัดจำก่อนเริ่มเก็บ audit บิลได้: ใบเสนอของบิลถูกแก้ยอดหลัง T → ยอดใบเสนอ ณ T (ทั้งกลุ่มนับครั้งเดียว)
      const q = use[0].quotation_id != null ? quoteById.get(Number(use[0].quotation_id)) : undefined;
      if (q && q.status !== "cancelled" && t < KPI_AUDIT_SINCE) {
        const qa = quoteAt(q, t), qn = quoteNow(q);
        if (Math.abs(qa.net - qn.net) > 0.5) { net += qa.net; total += qa.total; continue; }
      }
      for (const b of use) { const v = billAt(b, t); net += v.net; total += v.total; }
    }
    return { net: round2(net), total: round2(total), src: "bill" };
  };

  /** ยอดงาน ณ ตอนมัดจำ ของงานหนึ่ง · null = คิดไม่ได้ (ไม่มีเอกสาร) → ใช้ยอดปัจจุบัน */
  function valueAtDeposit(jobId: string, depositDate: string | null | undefined): KpiValue | null {
    const dd = String(depositDate ?? "").slice(0, 10);
    const eod = /^\d{4}-\d{2}-\d{2}$/.test(dd) ? endOfThaiDay(dd) : 0;
    const rec = depositAt.get(jobId) ?? 0;
    const t = rec && eod ? Math.min(rec, eod) : rec || eod;
    if (!t) return null;
    const jb = billsByJob.get(jobId) ?? [];
    const a = billsValueAt(jb, t);
    if (a) return a;
    let q: Q | undefined;
    for (const x of quotesByJob.get(jobId) ?? []) { if (x.status === "cancelled" || ms(x.created_at) > t) continue; q = input.pickQuote(q, x); }
    if (q) return { ...quoteAt(q, t), src: "quote" };
    const liveBills = jb.filter((b) => !cancelled(b) && ms(b.created_at) > 0);
    if (liveBills.length) {
      const t2 = endOfThaiDayOf(Math.min(...liveBills.map((b) => ms(b.created_at))));
      const c = billsValueAt(jb, t2);
      if (c) return c;
    }
    return null;
  }
  return { valueAtDeposit, depositRecordedAt: (jobId: string) => depositAt.get(jobId) ?? null };
}
