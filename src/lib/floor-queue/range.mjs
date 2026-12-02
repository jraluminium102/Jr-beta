// range.mjs — ช่วงวันทำงานของคิวงานพื้น (วันเริ่ม → วันเสร็จงาน · migration 0176 · เจ้าของ 1 ธ.ค.69)
//   pure JS ไม่มี type — ใช้ร่วมกัน: หน้าคิวงานพื้น · ปฏิทินนัด · ข้อความคัดลอกไปไลน์ · API · golden test
//   วันที่ทุกตัวเป็น ISO "YYYY-MM-DD" · คิดเป็นวันปฏิทินล้วน (ไม่ผูกเขตเวลา)

const TH_MON_SHORT = ["", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

/** ช่วงยาวสุดที่ยอมกาง (กันพิมพ์ปีผิดแล้วได้รายการเป็นพันวัน) */
export const RANGE_MAX_DAYS = 120;

const dayNo = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000);
const isoOf = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

export const isIsoDate = (v) => typeof v === "string" && ISO_RE.test(v) && isoOf(dayNo(v)) === v;

/** เลื่อนวัน n วัน */
export function addDaysIso(iso, n) {
  return isoOf(dayNo(iso) + n);
}
/** b − a เป็นจำนวนวัน */
export function diffDays(a, b) {
  return dayNo(b) - dayNo(a);
}

/** วันเสร็จงานที่ใช้จริง: มี end_date ที่ถูกต้องและอยู่หลังวันเริ่ม = ตัวนั้น · นอกนั้น = วันเริ่ม (ทำวันเดียว) */
export function rangeEnd(entry) {
  const s = entry?.scheduled_date, e = entry?.end_date;
  if (!isIsoDate(s)) return null;
  return isIsoDate(e) && e > s ? e : s;
}
/** ทำหลายวันไหม */
export function isMultiDay(entry) {
  const s = entry?.scheduled_date, e = rangeEnd(entry);
  return !!s && !!e && e > s;
}
/** จำนวนวันในช่วง (นับวันเริ่มและวันเสร็จ) */
export function rangeLength(entry) {
  const e = rangeEnd(entry);
  return e ? diffDays(entry.scheduled_date, e) + 1 : 0;
}

/** ทุกวันในช่วง (ISO) — ยาวเกิน RANGE_MAX_DAYS ตัดที่เพดาน */
export function rangeDays(entry) {
  const s = entry?.scheduled_date, e = rangeEnd(entry);
  if (!s || !e) return [];
  const n = Math.min(diffDays(s, e) + 1, RANGE_MAX_DAYS);
  return Array.from({ length: n }, (_, i) => addDaysIso(s, i));
}

/** "4 - 10 ธ.ค." (เดือนเดียวกัน) · "28 ธ.ค. - 3 ม.ค." (ข้ามเดือน) · ทำวันเดียว = "" */
export function rangeLabel(entry) {
  if (!isMultiDay(entry)) return "";
  const s = entry.scheduled_date, e = rangeEnd(entry);
  const sm = +s.slice(5, 7), em = +e.slice(5, 7), sd = +s.slice(8, 10), ed = +e.slice(8, 10);
  const sameMonth = s.slice(0, 7) === e.slice(0, 7);
  return sameMonth ? `${sd} - ${ed} ${TH_MON_SHORT[em]}` : `${sd} ${TH_MON_SHORT[sm]} - ${ed} ${TH_MON_SHORT[em]}`;
}

/** วันสั้น "10 ธ.ค." */
export function dayShort(iso) {
  return isIsoDate(iso) ? `${+iso.slice(8, 10)} ${TH_MON_SHORT[+iso.slice(5, 7)]}` : "";
}
