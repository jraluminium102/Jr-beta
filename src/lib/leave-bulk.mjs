// leave-bulk.mjs — ลงวันลา/วันหยุดหลายวัน หลายคน รอบเดียว (เจ้าของ 21 ธ.ค.69: "หยุดปีใหม่หลายวัน ต้องมากดทีละคนทีละวัน ลำบากมาก")
//   pure function — ใช้ร่วมกัน: LeaveModal.tsx · api/queue/availability · scripts/verify-leave-bulk.mjs

export const LEAVE_MAX_DAYS = 62;      // ช่วงยาวสุดต่อครั้ง
export const LEAVE_MAX_ROWS = 1000;    // คน × วัน ต่อครั้ง

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toMs = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
const realDate = (iso) => ISO.test(String(iso ?? "")) && fromMs(toMs(iso)) === iso;   // 2026-02-31 = ไม่ใช่วันจริง

/**
 * วันทั้งหมดในช่วง (รวมหัวท้าย) · ไม่ใส่วันสิ้นสุด = วันเดียว
 * @param {string} from @param {string} [to]
 * @returns {{ dates: string[], error: string }}
 */
export function leaveDates(from, to) {
  if (!realDate(from)) return { dates: [], error: "กรุณาระบุวันที่" };
  const end = to ? to : from;
  if (!realDate(end)) return { dates: [], error: "วันสิ้นสุดไม่ถูกต้อง" };
  if (end < from) return { dates: [], error: "วันสิ้นสุดต้องไม่ก่อนวันเริ่ม" };
  const n = Math.round((toMs(end) - toMs(from)) / 86400000) + 1;
  if (n > LEAVE_MAX_DAYS) return { dates: [], error: `ลงได้ครั้งละไม่เกิน ${LEAVE_MAX_DAYS} วัน (ช่วงนี้ ${n} วัน)` };
  return { dates: Array.from({ length: n }, (_, i) => fromMs(toMs(from) + i * 86400000)), error: "" };
}

const sig = (r) => [r.sales_id, r.date, r.kind, r.half ?? ""].join("|");

/**
 * แถวที่จะบันทึก = คน × วัน ลบแถวที่ลงไว้เหมือนกันเป๊ะอยู่แล้ว (คน+วัน+ประเภท+ครึ่งวัน) — กดซ้ำ/ช่วงทับกัน ไม่เกิดแถวซ้ำ
 * @param {{ sales_ids: string[], dates: string[], kind: string, half?: string|null, note?: string|null }} i
 * @param {{ sales_id: string, date: string, kind: string, half?: string|null }[]} existing
 */
export function planLeaveRows(i, existing) {
  const have = new Set((existing ?? []).map((r) => sig({ ...r, date: String(r.date).slice(0, 10) })));
  const half = i.kind === "LEAVE_HALF" ? i.half ?? null : null;
  const note = String(i.note ?? "").trim() || null;
  const rows = [];
  let skipped = 0;
  for (const sales_id of [...new Set(i.sales_ids)]) for (const date of i.dates) {
    const r = { sales_id, date, kind: i.kind, half, note };
    if (have.has(sig(r))) skipped++; else rows.push(r);
  }
  return { rows, skipped };
}

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** "26 ธ.ค." */
export const leaveDayLabel = (iso) => `${+iso.slice(8, 10)} ${TH_MON[+iso.slice(5, 7) - 1]}`;
