/**
 * คิวถ่ายผลงาน (เจ้าของสั่ง 27 พ.ย.69) — คิวประเภทใหม่ในหน้าคิวงาน
 *   "ไม่ต้องเกี่ยวกับใบเสนอราคาหรือเซลล์ · มีให้แค่ใส่ชื่อคนไปถ่าย ได้ 1–3 คน · เวลา · ลูกค้า · โลเคชั่นเหมือนคิว · ไม่ต้องมีติ๊กอะไรเลย"
 *
 * เก็บในตารางคิวเดิม (queue_entries) ไม่มี migration:
 *   · job_type   = "ถ่ายผลงาน"  ← ตัวบอกประเภท ต้องตรงเป๊ะ ห้ามว่าง (ว่าง = ระบบถือเป็นคิวประเมิน แล้วจะสร้างงาน/ลูกค้าให้ตอนปิดคิว)
 *   · note_ai    = รายชื่อคนไปถ่าย คั่นด้วย ", " (คอลัมน์นี้มีในตารางมาตั้งแต่แรกแต่ไม่มีหน้าจอไหนใช้)
 *   · sales_id   = ว่างเสมอ → ไม่เข้าสถิติเซลล์ / ลิงก์คิวของเซลล์ / ปฏิทินรายเซลล์ / ตัวจัดคิวอัตโนมัติ
 *   · assess_fee = ว่างเสมอ → ไม่เข้า "เช็คค่าประเมิน"
 *   · status     = รอคอนเฟิม / คอนเฟิม (ดู PHOTO_CONFIRM_STATUS ข้างล่าง) · เลยวันแล้วระบบปิดเป็น "เสร็จ" ให้เอง
 *                  (ตัวเดียวกับโชว์รูม/เคลียร์แบบ — ไม่สร้างงาน ไม่เข้าแบบ)
 * ฟังก์ชันล้วน ไม่แตะ DB
 */

import { parseContactBlob } from "./queue-paste";
import { formatThaiPhone, primaryPhoneDigits } from "./phone";

export const PHOTO_JOB_TYPE = "ถ่ายผลงาน";
export const PHOTO_CREW_MAX = 3;

// ── สถานะ รอคอนเฟิม / คอนเฟิม (เจ้าของสั่ง 4 ธ.ค.69: "อยากได้สถานะด้วย รอคอนเฟิม / คอนเฟิม") ──
//   ไม่มี migration — ใช้ช่อง status เดิมของตารางคิว: รอคอนเฟิม = PROPOSED ("เสนอคิว รอลูกค้ายืนยัน") · คอนเฟิม = CONFIRMED
//   คิวถ่ายผลงานเก่าทั้งหมดเป็น CONFIRMED อยู่แล้ว = "คอนเฟิม" · PENDING (ไม่ควรมี) ถือเป็นรอคอนเฟิม
//   เลยวันแล้วระบบปิดเป็น DONE ให้ทั้ง 2 สถานะ (cron 0173 ครอบ PROPOSED อยู่แล้ว)
export type PhotoConfirm = "WAIT" | "OK";
export const PHOTO_CONFIRMS: PhotoConfirm[] = ["WAIT", "OK"];
export const PHOTO_CONFIRM_LABEL: Record<PhotoConfirm, string> = { WAIT: "รอคอนเฟิม", OK: "คอนเฟิม" };
export const PHOTO_CONFIRM_STATUS: Record<PhotoConfirm, "PROPOSED" | "CONFIRMED"> = { WAIT: "PROPOSED", OK: "CONFIRMED" };

/** สถานะคอนเฟิมของคิวที่ยังเปิดอยู่ · คิวที่ปิดแล้ว/ยกเลิก = null (ไม่มีให้เลือกแล้ว) */
export function photoConfirmOf(status: string | null | undefined): PhotoConfirm | null {
  if (status === "CONFIRMED") return "OK";
  if (status === "PROPOSED" || status === "PENDING") return "WAIT";
  return null;
}

/**
 * ค่า status ที่ต้องส่งตอนบันทึกฟอร์ม · undefined = ไม่ต้องส่ง (ไม่แตะสถานะเดิม)
 *   คิวใหม่ → ตามที่เลือก · คิวเปิดอยู่ → ส่งเฉพาะตอนเปลี่ยน · คิวที่ปิดแล้ว → ส่งเฉพาะตอนเลื่อนวันไปข้างหน้า (เปิดคิวกลับ)
 */
export function photoStatusToSave(prevStatus: string | null | undefined, want: PhotoConfirm, reopen: boolean): "PROPOSED" | "CONFIRMED" | undefined {
  if (prevStatus == null) return PHOTO_CONFIRM_STATUS[want];
  const cur = photoConfirmOf(prevStatus);
  if (cur == null) return reopen && prevStatus === "DONE" ? PHOTO_CONFIRM_STATUS[want] : undefined;
  return cur === want ? undefined : PHOTO_CONFIRM_STATUS[want];
}

type PhotoLike = { job_type?: string | null; note_ai?: string | null } | null | undefined;

export const isPhotoQueue = (e: PhotoLike): boolean => String(e?.job_type ?? "").trim() === PHOTO_JOB_TYPE;

/** รายชื่อคนไปถ่าย (สูงสุด 3) จากค่าที่เก็บ */
export function photoCrew(e: PhotoLike): string[] {
  return String(e?.note_ai ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, PHOTO_CREW_MAX);
}

/** ค่าที่จะเก็บ จากช่องกรอกชื่อ (ตัดช่องว่าง · ตัดชื่อซ้ำ · สูงสุด 3) */
export function photoCrewField(names: string[]): string {
  const out: string[] = [];
  for (const n of names) {
    const t = String(n ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, PHOTO_CREW_MAX).join(", ");
}

// ── ประวัติถ่ายผลงาน (เจ้าของ 27 พ.ย.69: "ถ่ายผลงานมักมาจากลูกค้าที่ทำงานกับเราเสร็จแล้ว อยากได้เป็นประวัติด้วยว่าเคยถ่าย
//    และดึงข้อมูลหน้างานได้ ไม่ต้องกรอกซ้ำ · ลูกค้าไม่มีในระบบก็ให้กรอกแยกไปเลย ไม่ต้องสร้างในทะเบียน") ──
//   คิวที่เลือกจากงานในระบบ เก็บลิงก์ไว้ที่ target_job_id (งาน) + target_customer_id (ลูกค้า) ของตารางคิวเดิม
//     2 ช่องนี้เดิมใช้กับคิวประเมินลูกค้าเก่า/เคลียร์แบบ — กับคิวถ่ายผลงานไม่มีผลข้างเคียง เพราะทุกจุดที่ทำอะไรกับมันเช็ค job_type ก่อน
//   ลูกค้านอกระบบ = 2 ช่องนี้ว่าง · ไม่สร้างลูกค้าในทะเบียน
export type PhotoHistoryItem = {
  id: string; status: string;
  queue_date: string | null; queue_time: string | null;
  customer_name: string; tel: string | null; address: string | null; location_url: string | null; note_admin: string | null;
  crew: string[];
  target_job_id: string | null; target_customer_id: number | null; job_code: string | null;
};

/** ถ่ายไปแล้วหรือยัง: ปิดคิวแล้ว หรือเลยวันนัดแล้ว = ถ่ายแล้ว · ยังไม่ถึงวัน = นัดไว้ */
export function photoIsDone(h: { status?: string | null; queue_date?: string | null }, today: string): boolean {
  return h.status === "DONE" || (!!h.queue_date && h.queue_date.slice(0, 10) < today);
}

/** วันที่แบบสั้น 27/11/69 (พ.ศ. 2 หลัก) */
export function photoDateShort(iso: string | null | undefined): string {
  if (!iso) return "ยังไม่ลงวัน";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${String((Number(y) + 543) % 100).padStart(2, "0")}`;
}

/** ยังไม่ถึงวัน และยังรอลูกค้าคอนเฟิมอยู่ */
export function photoIsWaiting(h: { status?: string | null; queue_date?: string | null }, today: string): boolean {
  return !photoIsDone(h, today) && photoConfirmOf(h.status) === "WAIT";
}

/** ป้ายสั้นของคิว: ถ่ายแล้ว / รอคอนเฟิม / คอนเฟิม */
export function photoStateLabel(h: { status?: string | null; queue_date?: string | null }, today: string): string {
  return photoIsDone(h, today) ? "ถ่ายแล้ว" : PHOTO_CONFIRM_LABEL[photoConfirmOf(h.status) ?? "OK"];
}

/** ข้อความสั้นของประวัติ 1 รายการ: "ถ่ายแล้ว 27/11/69 · เป, ส้ม" / "นัดถ่าย 3/12/69 (รอคอนเฟิม) · เป" */
export function photoHistoryLabel(h: Pick<PhotoHistoryItem, "status" | "queue_date" | "crew">, today: string): string {
  return `${photoIsDone(h, today) ? "ถ่ายแล้ว" : "นัดถ่าย"} ${photoDateShort(h.queue_date)}${photoIsWaiting(h, today) ? " (รอคอนเฟิม)" : ""}${h.crew.length ? ` · ${h.crew.join(", ")}` : ""}`;
}

const copyTime = (t: string | null | undefined) => {
  const m = String(t ?? "").match(/(\d{1,2})[:.](\d{2})/);
  return m ? `${m[1].padStart(2, "0")}.${m[2]}` : "";
};

/** ข้อความคิวถ่ายผลงาน ไว้ก๊อปส่งไลน์ให้คนไปถ่าย */
export function buildPhotoCopy(e: {
  queue_date?: string | null; queue_time?: string | null; customer_name?: string | null; tel?: string | null;
  address?: string | null; location_url?: string | null; note_admin?: string | null; note_ai?: string | null; job_type?: string | null;
  status?: string | null;
}, dateLabel: string): string {
  const crew = photoCrew(e);
  const t = copyTime(e.queue_time);
  return [
    // คิวที่ยังรอลูกค้าคอนเฟิม → บอกคนไปถ่ายไว้ที่หัวข้อความ (คอนเฟิมแล้ว/ปิดแล้ว ไม่ต้องเขียน)
    `คิวถ่ายผลงาน ${dateLabel}${t ? ` เวลา ${t} น.` : ""}${photoConfirmOf(e.status) === "WAIT" ? " (รอคอนเฟิม)" : ""}`,
    `คนไปถ่าย: ${crew.length ? crew.join(", ") : "-"}`,
    "",
    `${String(e.customer_name ?? "").trim()}${e.tel?.trim() ? ` ${e.tel.trim()}` : ""}`,
    ...(e.address?.trim() ? [e.address.trim().replace(/\s+/g, " ")] : []),
    ...(e.location_url?.trim() ? ["", e.location_url.trim()] : []),
    ...(e.note_admin?.trim() ? ["", `หมายเหตุ: ${e.note_admin.trim()}`] : []),
  ].join("\n");
}

// ── วางข้อความลูกค้าทั้งก้อน → เติมช่องลูกค้าให้ (เจ้าของสั่ง 4 ธ.ค.69: "ก๊อปวางข้อมูลลูกค้าในช่องเดียว แล้วไป autofill เอง แพทเทิ้นเดิม") ──
//   ตัวแกะข้อความ = ตัวเดียวกับคิวประเมิน (src/lib/queue-paste.ts) · คิวถ่ายผลงานใช้แค่ ชื่อ / เบอร์ / ที่อยู่ / ลิงก์แผนที่
//   ⚠ แก้ส่วนนี้ต้องรัน: node scripts/verify-photo-queue.mjs
export type PhotoCustomerFields = { customer_name: string; tel: string; address: string; location_url: string };
export type PhotoPaste = {
  /** เฉพาะช่องที่อ่านออก (ช่องที่อ่านไม่ออก = ไม่มี key → ฟอร์มคงค่าที่กรอกไว้) */
  fields: Partial<PhotoCustomerFields>;
  /** ชื่อช่องที่เติมให้ ไว้บอกผู้ใช้ */
  got: string[];
  /**
   * คำที่ใช้เช็คว่าลูกค้านี้มีในระบบไหม เรียงตามความแม่น
   *   · เบอร์ (by "tel") — ส่งแบบมีขีด 089-053-4340: ตัวค้นงาน (/api/jobs/search) ค้นทั้งแบบมีขีดและเลขล้วนให้เอง (ส่งเลขล้วนไป = หาแบบมีขีดไม่เจอ)
   *   · ชื่อ (by "name") — ตัดคำนำหน้า/คำว่า ร้าน บริษัท ออก เอาคำแรก ≥ 3 ตัวอักษร · เจอด้วยชื่อ = "ชื่อคล้าย" เท่านั้น ต้องให้คนดูเอง
   */
  searchKeys: { q: string; by: "tel" | "name" }[];
};

const NAME_PREFIX_RE = /^((คุณ|พี่|น้อง|เฮีย|เจ๊|ป้า|ลุง|ร้าน|บริษัท|บจก\.?|หจก\.?|khun|mrs\.?|mr\.?|ms\.?|miss|k\.)\s*)+/i;

export function photoPaste(text: string): PhotoPaste {
  const p = parseContactBlob(String(text ?? ""));
  const fields: Partial<PhotoCustomerFields> = {};
  const got: string[] = [];
  const searchKeys: PhotoPaste["searchKeys"] = [];
  if (p.customer_name) { fields.customer_name = p.customer_name; got.push("ชื่อ"); }
  if (p.tel) { fields.tel = formatThaiPhone(p.tel) || p.tel; got.push("เบอร์"); }
  if (p.address) { fields.address = p.address; got.push("ที่อยู่"); }
  if (p.location_url) { fields.location_url = p.location_url; got.push("ลิงก์แผนที่"); }
  //   หลายเบอร์ → ค้นด้วยเบอร์แรก (เบอร์หลัก) · ค้นทั้งก้อน "081-…, 082-…" ไม่มีทางเจอ
  const telKey = primaryPhoneDigits(p.tel);
  if (telKey.length >= 9) searchKeys.push({ q: formatThaiPhone(telKey), by: "tel" });
  const core = String(p.customer_name ?? "").replace(NAME_PREFIX_RE, "").trim().split(/\s+/)[0] ?? "";
  if (core.length >= 3) searchKeys.push({ q: core, by: "name" });
  return { fields, got, searchKeys };
}

/**
 * ค่าที่ลงช่องลูกค้าตอนจิ้มผูกงานในระบบ
 *   ปกติ = ข้อมูลของงานในระบบ (jobVal) · แต่ถ้าวางข้อความเติมไว้ก่อนแล้ว (locked) = ยึดที่วาง ไม่ทับด้วยข้อมูลเดิมในระบบ — เติมให้เฉพาะช่องที่ยังว่าง
 */
export function photoPickValue(locked: string | null | undefined, jobVal: string | null | undefined, fallback = ""): string {
  return String(locked ?? "").trim() || String(jobVal ?? "").trim() || fallback;
}

// ── ผูกคิวถ่ายผลงานกับคิวเซลล์ (เจ้าของสั่ง 4 ธ.ค.69: "ลงไล้ไปถ่ายผลงาน อยากให้ผูกไปกับคิวไล้ด้วย
//    · เรียงเวลาให้เหมือนคิวหน้างาน · กันไม่ให้เสนอคิวไล้ซ้ำ · ก๊อปคิวไล้แล้วเอาถ่ายผลงานไปด้วย") ──
//   ไม่เก็บอะไรเพิ่ม (ไม่ตั้ง sales_id — ตั้งแล้วคิวจะไปโผล่ในสถิติเซลล์/ลิงก์คิวเซลล์/ค่าประเมิน)
//   จับจาก "ชื่อคนไปถ่าย" ตรงกับชื่อเซลล์ในระบบ (ไม่สนช่องว่าง/ตัวพิมพ์ · ตัด พี่/น้อง/คุณ หน้าชื่อ) — คนไปถ่ายที่เป็นเซลล์ 2 คน = ผูกทั้ง 2 คน
//   คนที่ไม่ใช่เซลล์ (เช่น ช่างภาพ) ไม่ผูกกับใคร
const crewKey = (s: string | null | undefined) =>
  String(s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, "").replace(/^(พี่|น้อง|คุณ)(?=.)/, "");

/** คนไปถ่ายคนนี้คือเซลล์ชื่อนี้ไหม */
export function photoCrewIsSales(crewName: string, salesName: string | null | undefined): boolean {
  const a = crewKey(crewName), b = crewKey(salesName);
  return !!a && a === b;
}

/** เซลล์ที่ไปถ่ายคิวนี้ (เรียงตามลำดับชื่อคนไปถ่าย) · ไม่ใช่คิวถ่ายผลงาน / ไม่มีเซลล์ไป = [] */
export function photoSalesOf<S extends { id: string; name: string }>(e: PhotoLike, sales: readonly S[]): S[] {
  if (!isPhotoQueue(e)) return [];
  const out: S[] = [];
  for (const c of photoCrew(e)) {
    const s = sales.find((x) => photoCrewIsSales(c, x.name));
    if (s && !out.some((o) => o.id === s.id)) out.push(s);
  }
  return out;
}

/** คิวนี้เป็นคิวของเซลล์คนนี้ไหม — คิวปกติดู sales_id · คิวถ่ายผลงานดูชื่อคนไปถ่าย */
export function queueOfSales(e: (PhotoLike & { sales_id?: string | null }) | null | undefined, salesId: string, salesName: string | null | undefined): boolean {
  if (!e) return false;
  if (isPhotoQueue(e)) return photoCrew(e).some((c) => photoCrewIsSales(c, salesName));
  return e.sales_id === salesId;
}

/** ช่วงเช้า/บ่ายของเวลา (กติกาเดียวกับตัวเสนอคิว: ก่อน 13:00 = เช้า) · ไม่มีเวลา = ทั้งวัน */
export function queueHalf(t: string | null | undefined): "AM" | "PM" | "FULL" {
  const m = String(t ?? "").match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return "FULL";
  return Number(m[1]) * 60 + Number(m[2]) < 13 * 60 ? "AM" : "PM";
}

/** บล็อกข้อความคิวถ่ายผลงาน ในข้อความ "คัดลอก <เซลล์>" (ต่อจากคิวประเมินของวันนั้น เรียงตามเวลา) */
export function photoCopyBlock(e: {
  queue_time?: string | null; customer_name?: string | null; tel?: string | null; address?: string | null;
  location_url?: string | null; note_admin?: string | null; note_ai?: string | null; job_type?: string | null; status?: string | null;
}): string {
  const t = copyTime(e.queue_time);
  const crew = photoCrew(e);
  const name = String(e.customer_name ?? "").trim();
  return [
    `${t || "-"} น. เข้าถ่ายผลงาน${name}${photoConfirmOf(e.status) === "WAIT" ? " (รอคอนเฟิม)" : ""}`,
    "",
    `( คนไปถ่าย: ${crew.length ? crew.join(", ") : "-"} )`,
    "",
    `${name} ${e.tel?.trim() || "-"}`,
    e.address?.trim().replace(/\s+/g, " ") || "-",
    "",
    e.location_url?.trim() || "-",
    ...(e.note_admin?.trim() ? ["", `หมายเหตุ: ${e.note_admin.trim()}`] : []),
  ].join("\n");
}
