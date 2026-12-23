/**
 * แจ้งเตือนลูกค้าทางไลน์ก่อนวันนัด (0180) — ตรรกะล้วน ไม่แตะฐานข้อมูล/เครือข่าย (ทดสอบด้วย scripts/verify-line-notify.mjs)
 *   เจ้าของสั่ง 14 ธ.ค.69: เตือนก่อนถึงวัน ประเมิน / วัดจริง / ติดตั้ง
 *
 *   นัด 5 แบบ:
 *     ASSESS  = คิวงาน ประเภท "ประเมินหน้างาน" ที่สถานะ "ยืนยัน" (รอ/เสนอ = ลูกค้ายังไม่ตกลงวัน → ไม่ส่ง)
 *     CLEAR   = คิวงาน ประเภท "เคลียร์แบบ" (เจ้าของ 23 ธ.ค.69) — เงื่อนไขเดียวกับ ASSESS แต่ข้อความคนละแบบ (แบบเดียวกับปุ่มคอนเฟิร์มของคิวเคลียร์แบบ)
 *     SHOWROOM = คิวงาน ประเภท "โชว์รูม" (เจ้าของ 23 ธ.ค.69 "อยากให้ส่งให้หมด โชว์รูมเอาประโยคคุณแต่งเลย … ส่วนอื่น ๆ ไม่ต้อง") — เงื่อนไขเดียวกับ ASSESS
 *               คิวประเภทอื่น ๆ (พิมพ์เอง / ถ่ายผลงาน) ไม่ส่ง — เจ้าของบอกไม่ต้อง
 *     MEASURE = นัดวัดจริง (งานผลิตสถานะรอวัด ที่ตั้งวันนัดวัดแล้ว)
 *     INSTALL = วันติดตั้งที่ตั้งไว้ในหน้าผลิต + คิวช่างในปฏิทินติดตั้ง (วันแรกของแต่ละช่วง)
 *   ผู้รับ = ไลน์ที่พนักงานกดผูกไว้กับลูกค้า (เบอร์โทรเบอร์แรก หรือรหัสลูกค้าตรงกัน)
 *   ⚠ แก้ไฟล์นี้ต้องรัน node scripts/verify-line-notify.mjs
 */
import { primaryPhoneDigits, parsePhones } from "./phone";
import { assessConfirmText, otherConfirmText, showroomConfirmText } from "./queue-confirm";

export type NotifyKind = "ASSESS" | "CLEAR" | "SHOWROOM" | "MEASURE" | "INSTALL";
export const NOTIFY_KINDS: NotifyKind[] = ["ASSESS", "CLEAR", "SHOWROOM", "MEASURE", "INSTALL"];
export const KIND_LABEL: Record<NotifyKind, string> = { ASSESS: "ประเมินหน้างาน", CLEAR: "เคลียร์แบบ", SHOWROOM: "โชว์รูม", MEASURE: "วัดจริง", INSTALL: "ติดตั้ง" };

/** OFF = ไม่ส่งอะไร · TEST = ส่งเข้าไลน์ผู้ทดสอบแทนลูกค้า · LIVE = ส่งถึงลูกค้าจริง */
export type NotifyMode = "OFF" | "TEST" | "LIVE";

export type NotifyConfig = {
  mode: NotifyMode;
  kinds: Record<NotifyKind, boolean>;
  /** คิวประเมินสถานะ "รอ" ส่งด้วยไหม (ค่าเริ่มต้น = ไม่ส่ง ส่งเฉพาะ "ยืนยัน") */
  include_pending: boolean;
  templates: Record<NotifyKind, string>;
  /** ไลน์ของผู้ทดสอบ (โหมดทดสอบ + ปุ่มส่งตัวอย่าง) */
  test_user_id: string;
  /** ผูกไลน์ให้เองเมื่อมีคน "คนเดียว" พิมพ์เบอร์ตรงกับเบอร์ของนัดมาในแชท (เจ้าของ 15 ธ.ค.69: ต้องคอยมากดผูกเอง ทำงานช้า) */
  auto_link_phone: boolean;
};

export const TEMPLATE_MAX = 1000;
export const DEFAULT_TEMPLATES: Record<NotifyKind, string> = {
  // เหมือนปุ่ม "คอนเฟิร์ม" ในหน้าคิวงานทุกตัวอักษร (เจ้าของสั่ง 17 ธ.ค.69) · ระบบส่งก่อนนัด 1 วันเสมอ จึงเป็น "วันพรุ่งนี้"
  ASSESS: assessConfirmText("วันพรุ่งนี้", "{เวลาประมาณ}"),
  // เหมือนปุ่ม "คอนเฟิร์ม" ของคิวเคลียร์แบบในหน้าคิวงานทุกตัวอักษร (เจ้าของสั่ง 23 ธ.ค.69)
  CLEAR: otherConfirmText("วันพรุ่งนี้", "{เวลาประมาณ}"),
  // เหมือนปุ่ม "คอนเฟิร์ม" ของคิวโชว์รูมในหน้าคิวงานทุกตัวอักษร (เจ้าของให้แต่ง 23 ธ.ค.69)
  SHOWROOM: showroomConfirmText("วันพรุ่งนี้", "{เวลาประมาณ}"),
  // เจ้าของสั่ง 17 ธ.ค.69: เปลี่ยนเป็น "ค่ะ" สั้นกระชับ โทนผู้หญิงพูด ตัดบรรทัดเลื่อนนัดออก
  MEASURE:
    "สวัสดีค่ะ แจ้งเตือนนัดวัดขนาดหน้างานจริงนะคะ 📏\n" +
    "📅 พรุ่งนี้ {วัน} {เวลาประมาณ}\n" +
    "แล้วเจอกันนะคะ 😊",
  INSTALL:
    "สวัสดีครับ JR Aluminium ขอแจ้งเตือนนัดเข้าติดตั้งครับ 🔧\n" +
    "📅 พรุ่งนี้ {วัน} {เวลา}\n" +
    "หากไม่สะดวกหรือต้องการเลื่อนนัด แจ้งในแชทนี้ได้เลยครับ 🙏",
};

/** ข้อความตั้งต้นรุ่นเก่าที่ถูกบันทึกติดไปกับค่าตั้ง (กดเปิดโหมดทดสอบก็บันทึกทั้งชุด) — ไม่มีใครแก้ = เลื่อนมาใช้ตั้งต้นรุ่นใหม่ให้ */
const RETIRED_DEFAULTS: Partial<Record<NotifyKind, string[]>> = {
  ASSESS: [
    "สวัสดีครับ JR Aluminium ขอแจ้งเตือนนัดประเมินหน้างานครับ 😊\n" +
    "📅 พรุ่งนี้ {วัน} {เวลา}\n" +
    "หากไม่สะดวกหรือต้องการเลื่อนนัด แจ้งในแชทนี้ได้เลยครับ 🙏",
  ],
  MEASURE: [
    "สวัสดีครับ JR Aluminium ขอแจ้งเตือนนัดวัดขนาดหน้างานจริงครับ 📏\n" +
    "📅 พรุ่งนี้ {วัน} {เวลา}\n" +
    "หากไม่สะดวกหรือต้องการเลื่อนนัด แจ้งในแชทนี้ได้เลยครับ 🙏",
  ],
};

/** "\\uD83D\\uDE0A" ที่หลุดเป็นตัวหนังสือ → อีโมจิจริง (ข้อความที่เพี้ยนจากการ build อาจถูกบันทึกค้างในค่าตั้ง) */
export function fixEscapes(s: string): string {
  return String(s ?? "").replace(/\\u([0-9a-fA-F]{4})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

export function defaultConfig(): NotifyConfig {
  return {
    mode: "OFF",
    // ติดตั้ง = ปิดไว้ก่อน (เจ้าของ 14 ธ.ค.69: "ติดตั้งยังไม่ต้องแจ้งเอง ขอคิดก่อน") — เปิดได้ที่หน้าเว็บ
    kinds: { ASSESS: true, CLEAR: true, SHOWROOM: true, MEASURE: true, INSTALL: false },
    include_pending: false,
    templates: { ...DEFAULT_TEMPLATES },
    test_user_id: "",
    auto_link_phone: true,
  };
}

/** ค่าที่เก็บ (JSON) → ค่าตั้งที่ใช้ได้เสมอ · ค่าแปลก/ขาด = ค่าเริ่มต้น (โหมดแปลก = ปิด) */
export function normConfig(raw: unknown): NotifyConfig {
  const d = defaultConfig();
  let o: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try { const p = JSON.parse(raw); if (p && typeof p === "object") o = p as Record<string, unknown>; } catch { /* ค่าเสีย = ค่าเริ่มต้น */ }
  } else if (raw && typeof raw === "object") {
    o = raw as Record<string, unknown>;
  }
  const mode = o.mode === "LIVE" || o.mode === "TEST" ? o.mode : "OFF";
  const kindsIn = (o.kinds && typeof o.kinds === "object" ? o.kinds : {}) as Record<string, unknown>;
  const tplIn = (o.templates && typeof o.templates === "object" ? o.templates : {}) as Record<string, unknown>;
  const kinds = { ...d.kinds };
  const templates = { ...d.templates };
  for (const k of NOTIFY_KINDS) {
    if (typeof kindsIn[k] === "boolean") kinds[k] = kindsIn[k] as boolean;
    const t = typeof tplIn[k] === "string" ? fixEscapes(tplIn[k] as string).trim() : "";
    if (t && !RETIRED_DEFAULTS[k]?.includes(t)) templates[k] = t.slice(0, TEMPLATE_MAX);
  }
  return {
    mode,
    kinds,
    include_pending: o.include_pending === true,
    templates,
    test_user_id: typeof o.test_user_id === "string" ? o.test_user_id.trim() : "",
    auto_link_phone: o.auto_link_phone !== false,
  };
}

// ── วันที่ (เวลาไทย) ──────────────────────────────────────────
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isIso = (s: unknown): s is string => typeof s === "string" && ISO_RE.test(s);
const toUTC = (iso: string) => new Date(iso + "T00:00:00Z");
const fromUTC = (d: Date) => d.toISOString().slice(0, 10);
export function addDays(iso: string, n: number): string { return fromUTC(new Date(toUTC(iso).getTime() + n * 86400000)); }
/** วันนี้ตามเวลาไทย (YYYY-MM-DD) */
export function thaiToday(now = new Date()): string { return fromUTC(new Date(now.getTime() + 7 * 3600_000)); }
/** ชั่วโมงตอนนี้ตามเวลาไทย (0–23) */
export function thaiHour(now = new Date()): number { return new Date(now.getTime() + 7 * 3600_000).getUTCHours(); }

const TH_DOW = ["วันอาทิตย์", "วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์"];
const TH_DOW_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** "วันพุธที่ 16 ธ.ค." — ใช้ในข้อความถึงลูกค้า */
export function thaiDateLong(iso: string): string {
  if (!isIso(iso)) return "";
  const d = toUTC(iso);
  return `${TH_DOW[d.getUTCDay()]}ที่ ${d.getUTCDate()} ${TH_MON[d.getUTCMonth()]}`;
}
/** "พ. 16 ธ.ค." — ใช้ในหน้าเว็บ */
export function thaiDateShort(iso: string): string {
  if (!isIso(iso)) return "—";
  const d = toUTC(iso);
  return `${TH_DOW_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${TH_MON[d.getUTCMonth()]}`;
}

/** เวลานัดที่เก็บหลายแบบ ("10.00" · "9:30:00" · "14:00") → "10:00" · อ่านไม่ออก/ไม่มี = "" */
export function fmtTime(raw: string | null | undefined): string {
  const m = String(raw ?? "").trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!m) return "";
  const h = Number(m[1]), mi = Number(m[2]);
  if (h > 23 || mi > 59) return "";
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

// ── นัด ────────────────────────────────────────────────────────
export type Appt = {
  kind: NotifyKind;
  /** คิว (ประเมิน) / งานผลิต (วัดจริง) / งาน (ติดตั้ง) */
  ref_id: string;
  date: string;
  time: string;                 // "10:00" หรือ ""
  customer_name: string;
  code: string;                 // เลขงาน (ถ้ามี)
  who: string;                  // เซลล์ / คนวัด (โชว์ในหน้าเว็บ)
  phone_key: string;            // เบอร์แรก ตัวเลขล้วน · ใช้ไม่ได้ = ""
  /** ทุกเบอร์ของนัดนี้ (เลขล้วน) — ใช้ "แนะนำ" ไลน์ที่พิมพ์เบอร์ตรงกันมาในแชทเท่านั้น · การผูก/การส่งยังยึด phone_key */
  phone_all: string[];
  customer_id: number | null;
  line_hint: string;            // ชื่อไลน์ที่พนักงานพิมพ์ไว้ (ใช้แนะนำตอนผูก)
  /** มีค่า = นัดนี้ระบบไม่ส่ง พร้อมเหตุผล (โชว์ในหน้าเว็บ) */
  blocked: string;
  /** ลูกค้าติดต่อทาง FB/IG = ระบบไม่ผูกไลน์ ไม่ส่ง · พนักงานส่งข้อความบอกเอง (เจ้าของ 17 ธ.ค.69) */
  manual?: boolean;
  /**
   * ผูกไลน์ "ใหม่" ให้นัดนี้ด้วยเบอร์อย่างเดียว ไม่ติดรหัสลูกค้า — คิวเคลียร์แบบที่เบอร์บนคิวไม่ใช่เบอร์ที่รู้จักของลูกค้าเจ้าของงาน
   *   (เช่น เบอร์ผู้รับเหมา/ดีไซเนอร์) ถ้าติดรหัสลูกค้าไปด้วย คนนั้นจะได้ข้อความนัดวัดจริง/ติดตั้งของลูกค้าทุกงานไปด้วย
   */
  phone_only_link?: boolean;
  /** เบอร์แรกของคิวก่อน ๆ / ทะเบียน ของลูกค้ารายเดียวกัน — ผูกไลน์ตอนประเมินครั้งเดียว ใช้ต่อถึงวัดจริง/ติดตั้ง แม้เบอร์บนงานถูกแก้ */
  link_phones?: string[];
};

/** ช่องทางที่ระบบส่งไลน์ให้ไม่ได้ (FB/IG) → ป้ายช่องทาง · ไลน์/ไม่ระบุ/อื่น ๆ = "" */
export function manualChannel(ch: string | null | undefined): string {
  const c = String(ch ?? "").trim().toUpperCase();
  return c === "FB" || c === "IG" ? c : "";
}
const manualMsg = (ch: string) => `ลูกค้าติดต่อทาง ${ch} — ส่งข้อความบอกเอง`;

/** เบอร์ที่ใช้เป็นกุญแจผูกไลน์ได้ = เบอร์แรก 9–10 หลักขึ้นต้น 0 (กันเลขมั่ว/เลขสั้นไปตรงกับคนอื่น) */
export function phoneKey(raw: string | null | undefined): string {
  const d = primaryPhoneDigits(raw);
  return /^0\d{8,9}$/.test(d) ? d : "";
}

/** ทุกเบอร์ในช่องเบอร์โทร (เลขล้วน 9–10 หลักขึ้นต้น 0 · ไม่ซ้ำ) */
export function phoneKeys(...raws: (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const raw of raws) {
    for (const p of parsePhones(raw).phones) if (/^0\d{8,9}$/.test(p.digits) && !out.includes(p.digits)) out.push(p.digits);
    const k = phoneKey(raw);
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

const ASSESS_TYPES = new Set(["", "ประเมินหน้างาน", "ประเมิน"]);
const CLEAR_TYPE = "เคลียร์แบบ";
const SHOWROOM_TYPE = "โชว์รูม";
/**
 * แบบของนัดที่ถือว่าเป็น "นัดเดียวกัน" ในประวัติการส่ง — ประเมิน / เคลียร์แบบ / โชว์รูม มาจากคิวใบเดียวกัน (ref_id = รหัสคิว)
 *   แก้ประเภทคิวหลังส่งไปแล้ว/หลังตั้ง "ไม่ต้องส่ง" ต้องไม่ทำให้ลูกค้าได้ข้อความรอบสอง (ข้อความ 2 แบบไม่เหมือนกัน กันด้วยข้อความซ้ำไม่ได้)
 */
const QUEUE_KINDS = ["ASSESS", "CLEAR", "SHOWROOM"];
/** นัดที่มาจากคิวงาน (รหัสอ้างอิง = รหัสคิว · ช่องทาง/เบอร์อยู่บนคิวเอง) */
export const isQueueKind = (kind: string): boolean => QUEUE_KINDS.includes(kind);
export function sameApptKinds(kind: string): string[] {
  return isQueueKind(kind) ? [kind, ...QUEUE_KINDS.filter((k) => k !== kind)] : [kind];
}

/** ประเภทคิว → แบบของการแจ้งเตือน · ประเภทที่ระบบไม่ส่ง (อื่น ๆ ที่พิมพ์เอง / ถ่ายผลงาน) = null */
export function queueKind(jobType: string | null | undefined): "ASSESS" | "CLEAR" | "SHOWROOM" | null {
  const jt = String(jobType ?? "").trim();
  return ASSESS_TYPES.has(jt) ? "ASSESS" : jt === CLEAR_TYPE ? "CLEAR" : jt === SHOWROOM_TYPE ? "SHOWROOM" : null;
}

export type QueueRow = {
  id: string; status: string | null; queue_date: string | null; queue_time: string | null;
  job_type: string | null; customer_name: string | null; tel: string | null;
  line_contact?: string | null; contact_channel?: string | null; target_customer_id?: number | null; target_job_id?: string | null;
  sales?: { name?: string | null } | null;
  job?: { customer_id?: number | null; job_code?: string | null } | null;
};

/** คิวงาน → นัดประเมิน / เคลียร์แบบ / โชว์รูม (ประเภทอื่น / ยกเลิก / เสร็จแล้ว / ไม่มีวัน = null) */
export function apptFromQueue(q: QueueRow, cfg: Pick<NotifyConfig, "include_pending">, cust?: CustomerLite | null): Appt | null {
  if (!q || !isIso(q.queue_date)) return null;
  const kind = queueKind(q.job_type);
  if (!kind) return null;
  const st = String(q.status ?? "");
  if (st === "CANCELLED" || st === "DONE") return null;
  let blocked = "";
  if (st === "PROPOSED") blocked = "ยังรอลูกค้าคอนเฟิมวัน";
  else if (st === "PENDING" && !cfg.include_pending) blocked = "สถานะยังเป็น \"รอ\" (ส่งเฉพาะคิวที่ยืนยันแล้ว)";
  else if (st !== "CONFIRMED" && st !== "PENDING") blocked = "สถานะคิวไม่รู้จัก";
  const ch = manualChannel(q.contact_channel);
  const pk = phoneKey(q.tel);
  const strangerPhone = kind === "CLEAR" && !!pk && !(cust ? custPhones(cust) : []).includes(pk);
  return {
    kind, ref_id: String(q.id), date: q.queue_date, time: fmtTime(q.queue_time),
    customer_name: String(q.customer_name ?? "").trim(), code: String(q.job?.job_code ?? ""),
    who: String(q.sales?.name ?? "").trim(),
    phone_key: phoneKey(q.tel),
    phone_all: phoneKeys(q.tel),
    customer_id: numOrNull(q.target_customer_id) ?? numOrNull(q.job?.customer_id),
    line_hint: String(q.line_contact ?? "").trim(),
    blocked: blocked || (ch ? manualMsg(ch) : ""),
    ...(ch ? { manual: true } : {}),
    ...(strangerPhone ? { phone_only_link: true } : {}),
    ...(cust ? { link_phones: custPhones(cust) } : {}),
  };
}

export type JobLite = {
  job_code?: string | null; customer_name?: string | null; customer_tel?: string | null;
  customer_id?: number | null; status?: string | null; hidden_from_production?: boolean | null;
};
export type CustomerLite = { id: number; phone?: string | null; line_id?: string | null; contact_channel?: string | null; queue_phones?: string[] };

function numOrNull(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** งานที่ยังควรเตือนลูกค้า: ไม่ยกเลิก · ไม่ปิดงานแล้ว · ไม่ถูกซ่อน (ลูกค้าขึ้นผิด/ซ้ำ) */
export function jobActive(j: JobLite | null | undefined): boolean {
  return !!j && j.status !== "CANCELLED" && j.status !== "COMPLETED" && j.hidden_from_production !== true;
}

/** เบอร์ในทะเบียน + เบอร์คิวก่อน ๆ ของลูกค้า (ใช้ตามหาไลน์ที่เคยผูกไว้) */
export function custPhones(cust: Pick<CustomerLite, "phone" | "queue_phones"> | null | undefined): string[] {
  return [...new Set([phoneKey(cust?.phone), ...(cust?.queue_phones ?? [])].filter(Boolean))];
}

function jobParts(job: JobLite | null | undefined, cust: CustomerLite | null | undefined, blocked = "") {
  const ch = manualChannel(cust?.contact_channel);
  return {
    blocked: blocked || (ch ? manualMsg(ch) : ""),
    ...(ch ? { manual: true } : {}),
    link_phones: custPhones(cust),
    customer_name: String(job?.customer_name ?? "").trim(),
    code: String(job?.job_code ?? ""),
    // เบอร์บนตัวงานก่อน ไม่มีค่อยใช้เบอร์ในทะเบียนลูกค้า
    phone_key: phoneKey(job?.customer_tel) || phoneKey(cust?.phone),
    phone_all: phoneKeys(job?.customer_tel, cust?.phone),
    customer_id: numOrNull(job?.customer_id),
    line_hint: String(cust?.line_id ?? "").trim(),
  };
}

export type MeasureRow = {
  id: string; job_id: string | null; status: string | null;
  measure_scheduled: string | null; measure_time?: string | null; measurer_name?: string | null;
  job?: JobLite | null;
};

/** งานผลิต → นัดวัดจริง (ไม่ใช่สถานะรอวัด / ไม่มีวันนัด / งานยกเลิก = null) */
export function apptFromMeasure(p: MeasureRow, cust?: CustomerLite | null): Appt | null {
  if (!p || p.status !== "PENDING_MEASURE" || !isIso(p.measure_scheduled)) return null;
  if (!jobActive(p.job)) return null;
  return {
    kind: "MEASURE", ref_id: String(p.id), date: p.measure_scheduled, time: fmtTime(p.measure_time),
    who: String(p.measurer_name ?? "").trim(),
    ...jobParts(p.job, cust),
  };
}

/** สถานะงานผลิตที่ยังถือว่า "มีวันติดตั้งรออยู่" (ตรงกับหน้าแผนติดตั้ง) */
export const INSTALL_PROD_STATUSES = ["QUEUED", "MANUFACTURING", "QC", "READY", "ISSUE"];

export type InstallProdRow = { id: string; job_id: string | null; status: string | null; planned_install_date: string | null; job?: JobLite | null };
export type InstallAssignRow = { job_id: string | null; date: string | null; job?: JobLite | null };

/**
 * นัดติดตั้งในช่วงวัน [from, to] — 1 งาน 1 วัน = 1 นัด
 *   แหล่ง 1: คิวช่างในปฏิทินติดตั้ง — เตือนเฉพาะ "วันแรกของแต่ละช่วง" (งานติดตั้งต่อเนื่องหลายวัน ไม่เตือนทุกวัน)
 *   แหล่ง 2: วันติดตั้งที่ตั้งในหน้าผลิต (planned_install_date) — ใช้เฉพาะงานที่ "ยังไม่มีคิวช่าง" เลย
 *            งานที่มีคิวช่างแล้ว ยึดวันในคิวช่างอย่างเดียว (กันลูกค้าได้ 2 วันไม่ตรงกัน)
 *   assigns ต้องมี: คิวช่างตั้งแต่วันก่อน from 1 วัน + คิวช่างทั้งหมดตั้งแต่วันนั้นของงานที่อยู่ใน prods
 *   prodStatusByJob = สถานะงานผลิตของงานที่มีคิวช่าง (ไม่ส่งมา = ไม่เช็ค)
 *   งานติดปัญหา (ISSUE) / งานผลิตยังไม่ถึงขั้นรอติดตั้ง = ขึ้นในรายการแต่ไม่ส่ง
 */
export function installAppts(
  prods: InstallProdRow[], assigns: InstallAssignRow[], from: string, to: string,
  custById: Map<number, CustomerLite> = new Map(),
  prodStatusByJob: Map<string, string> = new Map(),
): Appt[] {
  const out = new Map<string, Appt>();
  const inRange = (d: string | null): d is string => isIso(d) && d >= from && d <= to;
  const custOf = (j: JobLite | null | undefined) => { const id = numOrNull(j?.customer_id); return id ? custById.get(id) ?? null : null; };
  const statusBlock = (st: string | null | undefined) =>
    st === "ISSUE" ? "งานติดปัญหาอยู่ (หน้าผลิต)" :
    st && !INSTALL_PROD_STATUSES.includes(st) ? "งานผลิตยังไม่ถึงขั้นรอติดตั้ง" : "";

  const days = new Map<string, Set<string>>();   // job_id → วันที่มีคิวช่าง
  for (const a of assigns ?? []) {
    if (!a?.job_id || !isIso(a.date)) continue;
    if (!days.has(a.job_id)) days.set(a.job_id, new Set());
    days.get(a.job_id)!.add(a.date);
  }
  for (const a of assigns ?? []) {
    if (!a?.job_id || !inRange(a.date) || !jobActive(a.job)) continue;
    if (days.get(a.job_id)?.has(addDays(a.date, -1))) continue;   // เมื่อวานก็ติดตั้ง = ไม่ใช่วันแรกของช่วง
    const key = `${a.job_id}|${a.date}`;
    if (out.has(key)) continue;
    out.set(key, {
      kind: "INSTALL", ref_id: String(a.job_id), date: a.date, time: "", who: "",
      ...jobParts(a.job, custOf(a.job), statusBlock(prodStatusByJob.get(a.job_id))),
    });
  }

  for (const p of prods ?? []) {
    if (!p?.job_id || !inRange(p.planned_install_date) || !jobActive(p.job)) continue;
    if (!INSTALL_PROD_STATUSES.includes(String(p.status ?? ""))) continue;
    if (days.has(p.job_id)) continue;   // มีคิวช่างแล้ว = ยึดวันในคิวช่าง
    out.set(`${p.job_id}|${p.planned_install_date}`, {
      kind: "INSTALL", ref_id: String(p.job_id), date: p.planned_install_date, time: "", who: "",
      ...jobParts(p.job, custOf(p.job), statusBlock(p.status)),
    });
  }
  return [...out.values()];
}

/** เรียงนัด: วัน → เวลา (ไม่มีเวลาไว้ท้าย) → ประเภท → ชื่อ */
export function sortAppts(list: Appt[]): Appt[] {
  const kindOrder: Record<NotifyKind, number> = { ASSESS: 0, CLEAR: 1, SHOWROOM: 2, MEASURE: 3, INSTALL: 4 };
  return [...list].sort((a, b) =>
    a.date.localeCompare(b.date) ||
    (a.time || "99").localeCompare(b.time || "99") ||
    kindOrder[a.kind] - kindOrder[b.kind] ||
    a.customer_name.localeCompare(b.customer_name, "th"));
}

// ── ผู้รับ ─────────────────────────────────────────────────────
export type LineLink = { id: string; line_user_id: string; phone_key: string | null; customer_id: number | null; label?: string | null; created_by_name?: string | null };
export type LineContact = { line_user_id: string; display_name: string; picture_url?: string | null; following: boolean; last_seen_at?: string | null; phones?: string | null; last_text?: string | null; last_text_at?: string | null };

/** ลิงก์ที่ตรงกับนัดนี้ (รหัสลูกค้าตรง หรือเบอร์แรกตรง) */
//   ตรงตัว (เบอร์ของนัด / รหัสลูกค้า) ก่อนเสมอ · ไม่มีเลย ค่อยใช้ไลน์ที่ผูกไว้กับเบอร์ในคิวก่อน ๆ ของลูกค้ารายเดียวกัน (link_phones)
export function linksFor(a: Pick<Appt, "phone_key" | "customer_id" | "link_phones">, links: LineLink[]): LineLink[] {
  const direct = (links ?? []).filter((l) =>
    (a.customer_id != null && l.customer_id != null && Number(l.customer_id) === a.customer_id) ||
    (!!a.phone_key && !!l.phone_key && l.phone_key === a.phone_key));
  if (direct.length || !a.link_phones?.length) return direct;
  // ลิงก์ที่ระบุลูกค้ารายอื่นไว้แล้ว ห้ามหยิบมา (เบอร์ออฟฟิศ/ผู้รับเหมาใช้ร่วมหลายราย)
  return (links ?? []).filter((l) => l.customer_id == null && !!l.phone_key && a.link_phones!.includes(l.phone_key));
}

/** รหัสไลน์ผู้รับของนัดนี้ (ไม่ซ้ำ) */
export function recipientIds(a: Pick<Appt, "phone_key" | "customer_id" | "link_phones">, links: LineLink[]): string[] {
  return [...new Set(linksFor(a, links).map((l) => l.line_user_id))];
}

/** ชื่อสำหรับเทียบ: ตัวเล็ก ตัดช่องว่าง/อีโมจิ/เครื่องหมาย (สระ-วรรณยุกต์ไทยเก็บไว้) */
export function nameKey(s: string | null | undefined): string {
  return String(s ?? "").toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

/**
 * ชื่อไลน์ที่เป็นไปได้ จากช่อง "ชื่อไลน์" ที่พนักงานจดไว้ในคิว/ทะเบียน
 *   ของจริงจดปนชื่อลูกค้า เช่น "Mine (คุณติมา)" · "Pla-Whale(คุณภวรร)" · "puisitangคุณสิตางศุ์" → ชื่อไลน์ = ส่วนหน้า
 *   คืนกุญแจเทียบ (nameKey) เรียงจากเจาะจงสุด: ตัดวงเล็บ+ตัดหลัง "คุณ" → ตัดวงเล็บ → ทั้งช่อง
 */
export function hintNames(hint: string | null | undefined): string[] {
  const raw = String(hint ?? "");
  const noParen = raw.replace(/[(（][^)）]*[)）]?/g, " ");
  const cut = noParen.indexOf("คุณ");
  const beforeKhun = cut > 0 ? noParen.slice(0, cut) : "";
  const out: string[] = [];
  for (const c of [beforeKhun, noParen, raw]) {
    const k = nameKey(c);
    if (k.length >= 2 && !out.includes(k)) out.push(k);
  }
  return out;
}

const rawKey = (s: string | null | undefined) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "").toLowerCase();
/**
 * ชื่อไลน์ที่เป็น "สัญลักษณ์ล้วน" จากช่องที่จดไว้ เช่น "^^ (คุณชยา)" → "^^" (nameKey ตัดสัญลักษณ์ทิ้งหมดจนว่าง จึงต้องเทียบแยก)
 *   เอาเฉพาะส่วนหน้า (ก่อนวงเล็บ / ก่อน "คุณ") ที่ไม่มีตัวหนังสือ-ตัวเลขเลย และยาว ≥ 2 ตัว
 */
export function hintSymbols(hint: string | null | undefined): string[] {
  const raw = String(hint ?? "");
  const noParen = raw.replace(/[(（][^)）]*[)）]?/g, " ");
  const cut = noParen.indexOf("คุณ");
  const out: string[] = [];
  for (const c of [cut > 0 ? noParen.slice(0, cut) : "", noParen]) {
    const k = rawKey(c);
    if (k.length >= 2 && !nameKey(c) && !out.includes(k)) out.push(k);
  }
  return out;
}

/**
 * แนะนำไลน์ที่น่าจะใช่ จากชื่อไลน์ที่พนักงานจดไว้ — ให้คนกดยืนยันเอง ระบบไม่ผูกให้เอง (ชื่อไลน์ซ้ำกันได้)
 *   ชื่อตรงกันทั้งชื่อมาก่อน · ชื่อที่มีอยู่ในกันและกัน (≥ 3 ตัวอักษร) ตามมา
 */
export function suggestContacts<C extends { display_name: string }>(hint: string, contacts: C[], max = 3): C[] {
  const { exact, part } = nameMatches(hint, contacts);
  return [...exact, ...part].slice(0, max);
}
/** แยกผลเทียบชื่อ: ตรงทั้งชื่อ / มีอยู่ในกันและกัน */
export function nameMatches<C extends { display_name: string }>(hint: string, contacts: C[]): { exact: C[]; part: C[] } {
  const names = hintNames(hint);
  const syms = hintSymbols(hint);
  if (!names.length && !syms.length) return { exact: [], part: [] };
  const exact: C[] = [], part: C[] = [];
  for (const c of contacts ?? []) {
    const n = nameKey(c.display_name);
    // ชื่อไลน์เป็นสัญลักษณ์ล้วน ("^^" · ":)") — เทียบตัวต่อตัวทั้งชื่อเท่านั้น
    if (!n) { if (syms.includes(rawKey(c.display_name))) exact.push(c); continue; }
    if (names.includes(n)) exact.push(c);
    else if (n.length >= 3 && names.some((h) => h.length >= 3 && (n.includes(h) || h.includes(n)))) part.push(c);
  }
  return { exact, part };
}

// ── สิ่งที่ลูกค้าพิมพ์มาในแชท (0181) ────────────────────────────
//   ไลน์ไม่ส่ง "ชื่อที่ร้านตั้งให้ลูกค้าในแชท" ออกมา → หาคนจากเบอร์โทรที่เขาพิมพ์มา + ข้อความล่าสุด แทนชื่อ
const THAI_NUM = "๐๑๒๓๔๕๖๗๘๙";
/**
 * เบอร์มือถือไทยในข้อความแชท → เลขล้วน 10 หลัก (ไม่ซ้ำ · ตามลำดับที่เจอ)
 *   รับ 081-234-5678 · 081 234 5678 · 0812345678 · +66 81 234 5678 · เลขไทย
 *   เอาเฉพาะมือถือ (06/08/09) ที่ไม่ติดกับเลขอื่น — เลขบัญชี/เลขบัตร/ขนาด ไม่นับ
 */
export function phonesInText(text: string | null | undefined): string[] {
  const s = String(text ?? "").replace(/[๐-๙]/g, (c) => String(THAI_NUM.indexOf(c)));
  const out: string[] = [];
  const re = /(?<![\d+])(?:\+66[ -]?|0)([689](?:[ -]?\d){8})(?!\d)/g;
  for (const m of s.matchAll(re)) {
    const d = "0" + m[1].replace(/\D/g, "");
    if (d.length === 10 && !out.includes(d)) out.push(d);
  }
  return out;
}

export const CONTACT_PHONES_MAX = 5;
/** รวมเบอร์ที่เจอใหม่เข้ากับของเดิม (คั่นด้วยช่องว่าง) — ใหม่สุดอยู่หน้า · ไม่ซ้ำ · ไม่เกิน 5 */
export function mergePhones(existing: string | null | undefined, found: string[]): string {
  const old = String(existing ?? "").split(/\s+/).filter((x) => /^0\d{9}$/.test(x));
  const out: string[] = [];
  for (const p of [...(found ?? []), ...old]) if (/^0\d{9}$/.test(p) && !out.includes(p)) out.push(p);
  return out.slice(0, CONTACT_PHONES_MAX).join(" ");
}

export const LAST_TEXT_MAX = 120;
const MSG_KIND_TEXT: Record<string, string> = { image: "(ส่งรูป)", sticker: "(ส่งสติกเกอร์)", video: "(ส่งวิดีโอ)", audio: "(ส่งข้อความเสียง)", file: "(ส่งไฟล์)", location: "(ส่งตำแหน่ง)" };
/** ข้อความสั้น ๆ ไว้ให้พนักงานดูว่าเป็นแชทของใคร — บรรทัดเดียว ตัดเหลือ 120 ตัวอักษร · ไม่ใช่ข้อความ = บอกชนิด */
export function textSnippet(msg: { type?: string; text?: string } | null | undefined): string {
  if (!msg) return "";
  if (msg.type === "text") {
    const t = String(msg.text ?? "").replace(/\s+/g, " ").trim();
    return t.length > LAST_TEXT_MAX ? t.slice(0, LAST_TEXT_MAX - 1) + "…" : t;
  }
  return MSG_KIND_TEXT[String(msg.type ?? "")] ?? "";
}

/** ไลน์ที่ "พิมพ์เบอร์ตรงกับเบอร์ของนัดนี้" มาในแชท — หลักฐานแน่นกว่าชื่อ แต่ยังให้คนกดยืนยันเอง */
export function suggestByPhone<C extends { phones?: string | null }>(apptPhones: string[], contacts: C[], max = 3): C[] {
  const want = new Set((apptPhones ?? []).filter((p) => /^0\d{8,9}$/.test(p)));
  if (!want.size) return [];
  return (contacts ?? []).filter((c) => String(c.phones ?? "").split(/\s+/).some((p) => want.has(p))).slice(0, max);
}

// ── ผูกไลน์ให้เองจากเบอร์ที่พิมพ์มา ──────────────────────────────
export const AUTO_LINK_BY = "ระบบ (เบอร์ตรงกัน)";
/** กุญแจของการผูก 1 คู่ — ใช้จำคู่ที่คน "กดเลิกผูก" ไว้ ระบบจะได้ไม่ผูกคู่นั้นกลับเอง */
export const linkPairKey = (uid: string, phoneKey: string | null | undefined, customerId: number | null | undefined) => `${uid}|${phoneKey || ""}|${customerId ?? ""}`;
/** คู่นี้เคยถูกคนเลิกผูกไหม (ไลน์เดียวกัน + เบอร์เดียวกัน หรือ ลูกค้าคนเดียวกัน) */
export function pairDenied(uid: string, a: Pick<Appt, "phone_key" | "customer_id" | "link_phones">, deny: string[]): boolean {
  for (const d of deny ?? []) {
    const [u, p, c] = String(d).split("|");
    if (u !== uid) continue;
    if (p && ((a.phone_key && p === a.phone_key) || a.link_phones?.includes(p))) return true;
    if (c && a.customer_id != null && Number(c) === a.customer_id) return true;
  }
  return false;
}
export type AutoLink = { line_user_id: string; phone_key: string | null; customer_id: number | null; label: string };
/**
 * นัดที่ระบบผูกไลน์ให้เองได้ — ต้องครบทุกข้อ:
 *   1) นัดนั้นยังไม่มีไลน์ผูกอยู่เลย (มีคนผูกไว้แล้ว = ไม่แตะ)
 *   2) มีคนที่ยังเป็นเพื่อนกับร้าน "คนเดียวเท่านั้น" ที่พิมพ์เบอร์ตรงกับเบอร์ใดเบอร์หนึ่งของนัดมาในแชท (2 คนขึ้นไป = ให้คนเลือกเอง)
 *   3) คู่นั้นไม่เคยถูกคนกดเลิกผูก
 *   กุญแจที่ผูก: เขาพิมพ์ "เบอร์แรก" ของนัด = ผูกด้วยเบอร์แรก (+ รหัสลูกค้า) เหมือนคนกดผูกเอง
 *                เขาพิมพ์เบอร์รองของนัด = ผูกด้วยรหัสลูกค้าอย่างเดียว (นัดไม่มีรหัสลูกค้า = ไม่ผูก ให้คนเลือกเอง)
 *                — กันนัดอื่นที่ใช้เบอร์แรกร่วมกัน (ออฟฟิศ/ผู้รับเหมา) ได้ข้อความไปหาคนที่ไม่เคยพิมพ์เบอร์นั้น
 *   ชื่อไลน์ไม่ถูกใช้ตัดสิน
 */
export function autoLinkPlan<C extends { line_user_id: string; phones?: string | null; following?: boolean }>(
  appts: Pick<Appt, "phone_key" | "phone_all" | "customer_id" | "customer_name" | "manual" | "link_phones" | "phone_only_link">[], contacts: C[], links: LineLink[], deny: string[] = [],
): AutoLink[] {
  const out = new Map<string, AutoLink>();
  for (const a of appts ?? []) {
    if (a.manual) continue;   // ลูกค้า FB/IG = ไม่ผูกไลน์ให้
    if (!a.phone_key && a.customer_id == null) continue;
    if (linksFor(a, links).length) continue;
    const hit = suggestByPhone(a.phone_all, (contacts ?? []).filter((c) => c.following !== false), 50);
    const ids = [...new Set(hit.map((c) => c.line_user_id))];
    if (ids.length !== 1) continue;
    if (pairDenied(ids[0], a, deny)) continue;
    const typedFirst = !!a.phone_key && hit.some((c) => String(c.phones ?? "").split(/\s+/).includes(a.phone_key));
    const cid = a.phone_only_link ? null : a.customer_id;
    if (!typedFirst && cid == null) continue;
    const phone = typedFirst ? a.phone_key : null;
    const key = linkPairKey(ids[0], phone, cid);
    if (!out.has(key)) out.set(key, { line_user_id: ids[0], phone_key: phone, customer_id: cid, label: a.customer_name });
  }
  return [...out.values()];
}

// ── เลือกไลน์ในฟอร์มคิว (เจ้าของ 17 ธ.ค.69: ผูกให้จบตอนลงคิว ไม่ต้องไปอีกหน้า) ──
export type LineMatchContact = LineContact & { by?: "phone" | "name"; link_id?: string; linked_label?: string };
export type LineMatch = { ready: boolean; linked: LineMatchContact[]; suggestions: LineMatchContact[]; preselect: string | null; recent: LineMatchContact[] };
/** หาคนจากชื่อ/รายชื่อให้เลือก เอาเฉพาะคนที่คุยกับร้านไม่เกินกี่วัน (เจ้าของ 17 ธ.ค.69: "เอาคนที่มีประวัติการคุยไม่เกิน 30 วัน" — ส่วนมากลงคิววันที่คุย) · เบอร์ตรงไม่จำกัดวัน */
export const RECENT_CHAT_DAYS = 30;
export function chattedRecently(c: Pick<LineContact, "last_seen_at">, nowMs: number): boolean {
  const t = c.last_seen_at ? Date.parse(c.last_seen_at) : NaN;
  return Number.isFinite(t) && nowMs - t <= RECENT_CHAT_DAYS * 86400_000;
}
/**
 * ไลน์ที่ "เลือกให้ก่อน" ในฟอร์มคิว (พนักงานเห็นรูป กดเปลี่ยนได้ และผูกจริงตอนกดบันทึก) — ไม่มั่นใจ = null ให้คนกดเลือก
 *   1) พิมพ์เบอร์ตรงกับนัดมาในแชท และมีคนเดียว   2) ไม่มีใครพิมพ์เบอร์ + ชื่อไลน์ตรงทั้งชื่อคนเดียว ในกลุ่มที่คุยไม่เกิน 30 วัน
 *   เบอร์ชี้คนหนึ่ง ชื่อชี้อีกคน = ไม่เลือก · exclude = คนที่ผูกกับลูกค้าอื่นอยู่ / คู่ที่เคยกดเลิกผูก = ไม่เลือก
 */
export function preselectLine(hint: string, phones: string[], contacts: LineContact[], nowMs: number, exclude: Set<string> = new Set()): string | null {
  const act = [...new Map((contacts ?? []).filter((c) => c.following !== false).map((c) => [c.line_user_id, c] as const)).values()];
  const byPhone = suggestByPhone(phones, act, 50);
  const exact = nameMatches(hint, act.filter((c) => chattedRecently(c, nowMs))).exact;
  let hit: LineContact | null = null;
  if (byPhone.length) {
    if (byPhone.length > 1) return null;
    if (exact.length && !exact.some((c) => c.line_user_id === byPhone[0].line_user_id)) return null;
    hit = byPhone[0];
  } else {
    if (exact.length !== 1) return null;
    hit = exact[0];
  }
  return exclude.has(hit.line_user_id) ? null : hit.line_user_id;
}

// ── ข้อความ ────────────────────────────────────────────────────
/** เติมค่าลงแบบข้อความ: {วัน} {เวลา} {ชื่อ} · ช่องว่างซ้อน/ท้ายบรรทัดถูกเก็บ */
export function renderMessage(tpl: string, a: Pick<Appt, "date" | "time" | "customer_name">): string {
  const vars: Record<string, string> = {
    "วัน": thaiDateLong(a.date),
    "เวลา": a.time ? `เวลา ${a.time} น.` : "",
    "เวลาประมาณ": a.time ? `เวลาประมาณ ${a.time.replace(":", ".")} น.` : "",
    "ชื่อ": a.customer_name,
  };
  return fixEscapes(tpl)
    .replace(/\{(วัน|เวลาประมาณ|เวลา|ชื่อ)\}/g, (_m, k: string) => vars[k] ?? "")
    .split("\n").map((l) => l.replace(/[ \t]{2,}/g, " ").trimEnd()).join("\n")
    .trim();
}

/**
 * ป้ายท้ายข้อความที่ "ระบบส่งเอง" ทุกแบบ (เจ้าของ 23 ธ.ค.69: "ขอเพิ่มทุกอันว่า (ข้อความอัตโนมัติ)")
 *   เติมตอนส่ง ไม่ได้อยู่ในข้อความที่แก้ได้ — แก้ข้อความ/คืนข้อความตั้งต้นแล้วป้ายไม่หาย · พิมพ์ป้ายไว้ในข้อความเองแล้ว = ไม่เติมซ้ำ
 *   ปุ่มคอนเฟิร์มในหน้าคิวงาน และปุ่มก๊อปไปส่งเอง (ลูกค้า FB) คนเป็นคนส่ง = ไม่มีป้าย → ใช้ renderMessage ตามเดิม
 */
export const AUTO_TAG = "(ข้อความอัตโนมัติ)";
export function autoMessage(tpl: string, a: Pick<Appt, "date" | "time" | "customer_name">): string {
  const t = renderMessage(tpl, a);
  return !t || t.includes(AUTO_TAG) ? t : t + "\n\n" + AUTO_TAG;
}

/** ข้อความโหมดทดสอบ: ขึ้นหัวบอกว่าของจริงจะถึงใคร */
export function testWrap(text: string, a: Pick<Appt, "customer_name" | "kind">, toName: string): string {
  return `[ทดสอบ] นัด${KIND_LABEL[a.kind]} · ${a.customer_name || "ไม่มีชื่อ"}\n${toName ? `ของจริงจะส่งถึงไลน์: ${toName}` : "ยังไม่ได้ผูกไลน์ลูกค้า — ถ้าเปิดใช้จริง ลูกค้าคนนี้จะยังไม่ได้รับ"}\n──────────\n${text}`;
}

// ── ตัดสินใจส่ง ────────────────────────────────────────────────
export type LogRow = { id: string; kind: string; ref_id: string; appt_date: string; line_user_id: string; status: string; http_status?: number | null; created_at?: string | null; retry_key?: string | null };
/** โหมดทดสอบจดผู้รับเป็น "TEST:<รหัสไลน์ผู้ทดสอบ>" — แถวทดสอบจะไม่ไปกันการส่งจริงถึงคนเดียวกันทีหลัง */
export const TEST_USER_PREFIX = "TEST:";
export const SKIP_USER = "*";
export const logKey = (kind: string, ref: string, date: string, user: string) => `${kind}|${ref}|${date}|${user}`;

export function isSkipped(a: Pick<Appt, "kind" | "ref_id" | "date">, logs: LogRow[]): boolean {
  const kinds = sameApptKinds(a.kind);
  return (logs ?? []).some((l) => kinds.includes(l.kind) && l.ref_id === a.ref_id && l.appt_date === a.date && l.line_user_id === SKIP_USER && l.status === "SKIPPED");
}

/** แถวที่ค้าง "กำลังส่ง" นานเกินนี้ = ถือว่าไม่รู้ผล ลองใหม่ได้ (ใช้กุญแจกันซ้ำเดิม ไลน์ไม่ส่งซ้ำให้) */
export const STALE_SENDING_MS = 3 * 60_000;

/**
 * เจอแถวประวัติเดิมของ (นัด, ผู้รับ) แล้ว ควรทำอะไร
 *   send-new   = ยังไม่เคยส่ง
 *   skip       = ส่งแล้ว / กำลังส่งอยู่
 *   retry-same = ค้างกำลังส่ง หรือพังฝั่งเครือข่าย/เซิร์ฟเวอร์ไลน์ → ลองใหม่ด้วยกุญแจกันซ้ำเดิม
 *   retry-new  = ไลน์ตอบปฏิเสธ (4xx เช่น โควตาหมด) → ลองใหม่ด้วยกุญแจใหม่
 */
export function sendDecision(existing: LogRow | undefined, nowMs: number): "send-new" | "skip" | "retry-same" | "retry-new" {
  if (!existing) return "send-new";
  if (existing.status === "SENT" || existing.status === "SKIPPED") return "skip";
  if (existing.status === "SENDING") {
    const at = existing.created_at ? Date.parse(existing.created_at) : NaN;
    return Number.isFinite(at) && nowMs - at < STALE_SENDING_MS ? "skip" : "retry-same";
  }
  const hs = Number(existing.http_status ?? 0);
  return hs >= 400 && hs < 500 ? "retry-new" : "retry-same";
}

/** ช่วงเวลาที่ตัวตั้งเวลาอัตโนมัติส่งได้ (เวลาไทย) — นอกช่วงนี้ไม่ส่ง กันคนนอกเรียกลิงก์ตั้งเวลาเองกลางดึก */
//   เจ้าของกำหนด 14 ธ.ค.69: ส่ง 09:30 น. · เก็บตก 17:00 น. (vercel.json)
export const CRON_WINDOW = { from: 9, to: 19 };
// Vercel แพ็กเกจที่ใช้อยู่ยิงไม่ตรงนาที (ช้าได้ถึง 1 ชม. — 17 ธ.ค.69 ตั้ง 09:30 ยิงจริง 10:13) → vercel.json ตั้ง 09:00 เพื่อให้ออกในช่วง 09:00–10:00
export const SEND_TIME_TEXT = "09:30 น.";
export const SWEEP_TIME_TEXT = "17:00 น.";
export function inCronWindow(now = new Date()): boolean {
  const h = thaiHour(now);
  return h >= CRON_WINDOW.from && h < CRON_WINDOW.to;
}

/** หน้าตาของสิ่งที่ API ส่งให้หน้าเว็บ (ต่อ 1 นัด) */
export type ApptView = Appt & {
  recipients: { link_id: string; line_user_id: string; display_name: string; picture_url: string | null; following: boolean; auto?: boolean }[];
  suggestions: { line_user_id: string; display_name: string; picture_url: string | null; last_seen_at: string | null; by?: "phone" | "name" }[];
  skipped: boolean;
  sent: { to_name: string; status: string; at: string | null; error: string | null; test_mode: boolean }[];
};
