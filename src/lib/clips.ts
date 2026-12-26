/**
 * ระบบตัดคลิป (เจ้าของสั่ง 4 ธ.ค.69 — ย้ายจาก Google Sheet มาเว็บ เพราะ "เอกเซลดูยากมาก")
 *   "ชั้นคนตรวจคลิป + โยนคลิปให้ไปทำ งงไปหมด ไม่มีระบบ สั่งแก้ก็ไม่มีกำหนด" · คนตัด = เบนซ์ · เวฟ
 *
 * 1 คลิป = 1 แถวในตาราง clip_jobs (0177) · ฟังก์ชันล้วน ไม่แตะ DB (หน้าเว็บ + API + scripts/verify-clips.mjs ใช้ร่วม)
 *   ⚠ แก้ไฟล์นี้ต้องรัน: node scripts/verify-clips.mjs
 *
 * ทางเดินของคลิป:  รอตัด → กำลังตัด → รอตรวจ ⇄ รอแก้ → ผ่าน → ตั้งเวลาแล้ว → โพสต์แล้ว   (+ พักไว้ ได้ทุกขั้น)
 *   ⚠ เจ้าของ 26 ธ.ค.69: "ตรวจผ่านไม่ต้องไปสเตจลงเวลาโพสต์แล้ว เพราะชั้นเมเนจทุกอย่างเองใน gg.drive … ถ้าต้องไปติ๊กในเว็บทำงานหลายขั้นตอนเกิน เอาแค่ให้เห็นคลิปตรวจแล้วพอ"
 *     → ในเว็บ "ผ่าน" = จบ · หน้าเว็บไม่มีขั้น ตั้งเวลาแล้ว / โพสต์แล้ว ให้กดอีก (เรื่องโพสต์อยู่ในไดรฟ์ของเจ้าของ) · ห้ามเอาช่องติ๊ก/เช็คลิสต์โพสต์กลับมา
 *     สถานะ scheduled / posted ยังอยู่ในระบบเพื่อคลิปเก่าที่เคยกดไว้ — หน้าเว็บนับรวมเป็น "ผ่านแล้ว" (isPassed)
 * กติกา (ร่างเดียวกับชีตเดิม — เจ้าของยังไม่ได้เคาะ):
 *   · ร่างแรกส่งภายใน 2 วันทำการหลังสั่ง · สั่งแก้ต้องมีโน้ต + กำหนดส่ง (ตั้งต้น 1 วันทำการ) · แก้ไม่เกิน 2 รอบ (เกิน = เตือน ไม่บล็อก)
 *   · คลิปต้องผ่านก่อนวันโพสต์ 2 วัน · วันทำการ = จันทร์–เสาร์ (ร้านหยุดอาทิตย์ — เหมือนคิวงาน)
 */

export type ClipStatus = "todo" | "editing" | "review" | "revise" | "approved" | "scheduled" | "posted" | "hold";

export const CLIP_STATUSES: ClipStatus[] = ["todo", "editing", "review", "revise", "approved", "scheduled", "posted", "hold"];
export const CLIP_STATUS_LABEL: Record<ClipStatus, string> = {
  todo: "รอตัด", editing: "กำลังตัด", review: "รอตรวจ", revise: "รอแก้",
  approved: "ผ่าน", scheduled: "ตั้งเวลาแล้ว", posted: "โพสต์แล้ว", hold: "พักไว้",
};
/** สีป้ายสถานะ (tailwind) — พื้นอ่อน ตัวเข้ม อ่านง่ายบนพื้นขาว */
export const CLIP_STATUS_CLS: Record<ClipStatus, string> = {
  todo: "bg-slate-100 text-slate-700 border-slate-300",
  editing: "bg-sky-100 text-sky-800 border-sky-300",
  review: "bg-violet-100 text-violet-800 border-violet-300",
  revise: "bg-amber-100 text-amber-900 border-amber-300",
  approved: "bg-emerald-100 text-emerald-800 border-emerald-300",
  scheduled: "bg-teal-100 text-teal-800 border-teal-300",
  posted: "bg-slate-100 text-slate-500 border-slate-200",
  hold: "bg-zinc-100 text-zinc-500 border-zinc-300",
};

export const CLIP_EDITORS_DEFAULT = ["เบนซ์", "เวฟ"];
/** คนดูแลคลิป = ตรวจ · ส่งแก้ · ลงโพสต์ — ไม่ใช่คนตัด (เจ้าของ 7 ธ.ค.69 "นาวไม่ใช่คนตัดคลิป แต่เป็นคนลงโพสต์ คนตรวจ และส่งแก้")
 *  ไม่ขึ้นในรายชื่อคนตัด / สรุปงานในมือ / ปุ่มชื่อในลิงก์ทีมตัด · มีโต๊ะงานของตัวเองในหน้า /clips (แท็บ "งานของนาว") */
export const CLIP_REVIEWER = "นาว";
export const isReviewer = (name: string | null | undefined) => (name ?? "").trim() === CLIP_REVIEWER;
/** รอตรวจเกินกี่วัน = ค้างนาน (ขึ้นแดง) */
export const REVIEW_SLOW_DAYS = 2;
export const FIRST_DRAFT_WORKDAYS = 2;
export const REVISE_WORKDAYS = 1;
export const MAX_REVISE_ROUNDS = 2;
export const APPROVE_BEFORE_POST_DAYS = 2;

export type ClipEvent = {
  at: string;            // ISO datetime
  by: string;            // ชื่อคนทำ
  action: ClipAction | "create" | "edit" | "set";
  to?: ClipStatus;       // action "set" = จิ้มเปลี่ยนสถานะตรง ๆ → ไปสถานะไหน
  note?: string | null;
  due?: string | null;
  link?: string | null;
};

export type Clip = {
  id: string;
  clip_no: number;
  title: string;
  brief: string | null;
  raw_link: string | null;
  editor: string | null;
  status: ClipStatus;
  ordered_at: string;          // วันสั่ง YYYY-MM-DD
  due_date: string | null;     // กำหนดส่งรอบปัจจุบัน (ร่างแรก / งานแก้) — ว่าง = ไม่ได้อยู่ในมือคนตัด
  post_date: string | null;    // วันโพสต์ที่วางไว้
  draft_link: string | null;   // ลิงก์คลิปที่ส่งตรวจล่าสุด
  revise_note: string | null;  // จุดที่สั่งแก้ล่าสุด
  revise_count: number;
  owner_note: string | null;
  submitted_at: string | null; // ส่งตรวจล่าสุดเมื่อ (ISO)
  posted_at: string | null;
  history: ClipEvent[];
  created_at?: string;
  updated_at?: string;
};

/** รหัสคลิปที่โชว์ C001 */
export const clipCode = (n: number | null | undefined) => `C${String(Math.max(0, Number(n) || 0)).padStart(3, "0")}`;

// ── วันที่ (YYYY-MM-DD ล้วน ไม่มีเขตเวลา) ──
const toUTC = (iso: string) => new Date(iso.slice(0, 10) + "T00:00:00Z");
const fromUTC = (d: Date) => d.toISOString().slice(0, 10);
export const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toUTC(v).getTime());
export function addDays(iso: string, n: number): string { return fromUTC(new Date(toUTC(iso).getTime() + n * 86400000)); }
export function diffDays(a: string, b: string): number { return Math.round((toUTC(a).getTime() - toUTC(b).getTime()) / 86400000); }
export const isSunday = (iso: string) => toUTC(iso).getUTCDay() === 0;
/** บวกวันทำการ (ข้ามวันอาทิตย์) · n = 0 → วันเดิม (ถ้าเป็นอาทิตย์เลื่อนเป็นจันทร์) */
export function addWorkdays(iso: string, n: number): string {
  let d = iso;
  if (n <= 0) return isSunday(d) ? addDays(d, 1) : d;
  let left = n;
  while (left > 0) { d = addDays(d, 1); if (!isSunday(d)) left--; }
  return d;
}
/** วันนี้ตามเวลาไทย (เซิร์ฟเวอร์ Vercel เป็น UTC) */
export function thaiToday(now = new Date()): string { return fromUTC(new Date(now.getTime() + 7 * 3600_000)); }

const TH_DOW = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
/** "พฤ. 10 ธ.ค." */
export function thaiDay(iso: string | null | undefined): string {
  if (!iso || !isIso(iso)) return "—";
  const d = toUTC(iso);
  return `${TH_DOW[d.getUTCDay()]} ${d.getUTCDate()} ${TH_MON[d.getUTCMonth()]}`;
}

// ── กำหนดส่ง ──
export type DueTone = "late" | "today" | "soon" | "ok" | "none";
/** คลิปนี้อยู่ในมือคนตัดไหม (มีกำหนดส่งที่ต้องนับ) */
export const inEditorHands = (s: ClipStatus) => s === "todo" || s === "editing" || s === "revise";
/** คลิปที่ยังเป็นงานของคนตัด = รอตัด · กำลังตัด · รอตรวจ · รอแก้
 *  ผ่านแล้ว / ตั้งเวลาแล้ว / โพสต์แล้ว = จบงานคนตัด → ไม่ขึ้นหน้าคนตัด (กระดานงาน + ลิงก์ทีมตัด) ไปอยู่หน้างานของนาวที่เดียว
 *  (เจ้าของ 7 ธ.ค.69 "เอา ผ่านแล้ว ออกไปจากหน้าคนตัดเลย เพราะมันจบเขาละ ให้เอาไปโผล่หน้านาวคนเดียวพอ") */
export const inEditorView = (s: ClipStatus) => inEditorHands(s) || s === "review";
/** ตรวจผ่านแล้ว = จบในเว็บ (รวมคลิปเก่าที่เคยกด ตั้งเวลาแล้ว / โพสต์แล้ว) */
export const isPassed = (s: ClipStatus) => s === "approved" || s === "scheduled" || s === "posted";
/** ป้ายกำหนดส่ง: เลยกำหนด 2 วัน / ส่งวันนี้ / พรุ่งนี้ / อีก 3 วัน */
export function dueInfo(c: Pick<Clip, "status" | "due_date">, today: string): { tone: DueTone; text: string } {
  if (!inEditorHands(c.status) || !c.due_date) return { tone: "none", text: "" };
  const d = diffDays(c.due_date, today);
  if (d < 0) return { tone: "late", text: `เลยกำหนด ${-d} วัน` };
  if (d === 0) return { tone: "today", text: "ต้องส่งวันนี้" };
  if (d === 1) return { tone: "soon", text: "ส่งพรุ่งนี้" };
  return { tone: "ok", text: `ส่งภายใน ${thaiDay(c.due_date)}` };
}
/** รอคุณตรวจมากี่วันแล้ว (นับจากวันที่ส่งตรวจ) */
export function waitingReviewDays(c: Pick<Clip, "status" | "submitted_at">, today: string): number | null {
  if (c.status !== "review" || !c.submitted_at) return null;
  return Math.max(0, diffDays(today, thaiToday(new Date(c.submitted_at))));
}
/** เสี่ยงไม่ทันวันโพสต์: มีวันโพสต์ ยังไม่ผ่าน และเหลือ ≤ 2 วัน (หรือเลยแล้ว) */
export function postRisk(c: Pick<Clip, "status" | "post_date">, today: string): { risk: boolean; text: string } {
  if (!c.post_date || ["approved", "scheduled", "posted", "hold"].includes(c.status)) return { risk: false, text: "" };
  const d = diffDays(c.post_date, today);
  if (d < 0) return { risk: true, text: `เลยวันโพสต์ ${-d} วัน ยังไม่ผ่าน` };
  if (d <= APPROVE_BEFORE_POST_DAYS) return { risk: true, text: d === 0 ? "โพสต์วันนี้ แต่ยังไม่ผ่าน" : `อีก ${d} วันโพสต์ แต่ยังไม่ผ่าน` };
  return { risk: false, text: "" };
}

// ── การกระทำ ──
export type ClipAction =
  | "start"     // รอตัด → กำลังตัด (คนตัด)
  | "submit"    // กำลังตัด/รอแก้ → รอตรวจ (คนตัด · ต้องมีลิงก์คลิป)
  | "approve"   // รอตรวจ → ผ่าน (เจ้าของ)
  | "revise"    // รอตรวจ → รอแก้ (เจ้าของ · ต้องมีโน้ต + กำหนดส่ง)
  | "schedule"  // ผ่าน → ตั้งเวลาแล้ว
  | "post"      // ผ่าน/ตั้งเวลาแล้ว → โพสต์แล้ว
  | "hold"      // อะไรก็ได้ (ยกเว้นโพสต์แล้ว) → พักไว้
  | "resume"    // พักไว้ → กลับไปทำต่อ
  | "reopen";   // ผ่าน/ตั้งเวลา/โพสต์แล้ว → กลับไปรอตรวจ (กดผ่านผิด)

export const ACTION_LABEL: Record<ClipAction, string> = {
  start: "เริ่มตัด", submit: "ส่งตรวจ", approve: "ผ่าน", revise: "สั่งแก้", schedule: "ตั้งเวลาโพสต์แล้ว",
  post: "โพสต์แล้ว", hold: "พักไว้ก่อน", resume: "กลับมาทำต่อ", reopen: "ดึงกลับไปตรวจใหม่",
};
/** คนตัดกดได้แค่นี้ (ลิงก์ทีมตัด) */
export const EDITOR_ACTIONS: ClipAction[] = ["start", "submit"];

const FROM: Record<ClipAction, ClipStatus[]> = {
  start: ["todo"],
  submit: ["todo", "editing", "revise"],
  approve: ["review"],
  revise: ["review"],
  schedule: ["approved"],
  post: ["approved", "scheduled"],
  hold: ["todo", "editing", "review", "revise", "approved", "scheduled"],
  resume: ["hold"],
  reopen: ["approved", "scheduled", "posted"],
};
/** ปุ่มที่กดได้ในสถานะนี้ (เรียงตามที่ควรโชว์) */
export function actionsFor(s: ClipStatus, who: "owner" | "editor"): ClipAction[] {
  const order: ClipAction[] = who === "editor" ? EDITOR_ACTIONS : ["approve", "revise", "start", "submit", "resume", "reopen", "hold"];
  return order.filter((a) => FROM[a].includes(s));
}

/** claim = ใส่ชื่อคนกดเป็นคนตัดถ้ายังไม่มีคนตัด (ลิงก์ทีมตัด = true · ออฟฟิศกดแทน = false) */
export type ActionInput = { action: ClipAction; by: string; note?: string | null; due?: string | null; link?: string | null; claim?: boolean };
export type ClipPatch = Partial<Pick<Clip, "status" | "due_date" | "draft_link" | "revise_note" | "revise_count" | "submitted_at" | "posted_at" | "editor">> & { history: ClipEvent[] };

/**
 * คำนวณสิ่งที่ต้องบันทึกจากการกด 1 ครั้ง · ผิดกติกา = { error } (ไม่บันทึกอะไร)
 *   now = เวลาจริง (ISO) · today = วันไทย YYYY-MM-DD
 */
export function applyAction(c: Clip, input: ActionInput, now: string, today: string): { patch?: ClipPatch; error?: string; warn?: string } {
  const a = input.action;
  if (!FROM[a]) return { error: "ไม่รู้จักคำสั่งนี้" };
  if (!FROM[a].includes(c.status)) return { error: `คลิปนี้อยู่สถานะ "${CLIP_STATUS_LABEL[c.status]}" แล้ว — กด "${ACTION_LABEL[a]}" ไม่ได้ (รีเฟรชดูใหม่)` };
  const by = String(input.by ?? "").trim() || "ไม่ระบุชื่อ";
  const note = String(input.note ?? "").trim() || null;
  const link = String(input.link ?? "").trim() || null;
  const ev: ClipEvent = { at: now, by, action: a, ...(note ? { note } : {}) };
  const history = [...(Array.isArray(c.history) ? c.history : []), ev];
  const claim = input.claim !== false && !c.editor ? { editor: by } : {};
  let warn: string | undefined;

  switch (a) {
    case "start":
      return { patch: { status: "editing", history, ...claim } };
    case "submit": {
      if (!link || !/^https?:\/\/\S+$/i.test(link)) return { error: "วางลิงก์คลิปที่ตัดเสร็จก่อน (ลิงก์ไดรฟ์/ไลน์ ที่ขึ้นต้น https://)" };
      ev.link = link;
      return { patch: { status: "review", draft_link: link, submitted_at: now, due_date: null, history, ...claim } };
    }
    case "approve":
      return { patch: { status: "approved", due_date: null, history } };
    case "revise": {
      if (!note) return { error: "เขียนจุดที่ต้องแก้ก่อน (เช่น นาทีที่ 0:12 ตัดช่วงเงียบออก)" };
      const due = input.due ?? addWorkdays(today, REVISE_WORKDAYS);
      if (!isIso(due)) return { error: "เลือกวันที่ต้องส่งงานแก้" };
      if (due < today) return { error: "วันส่งงานแก้ต้องไม่ใช่วันที่ผ่านมาแล้ว" };
      ev.due = due;
      const rounds = (Number(c.revise_count) || 0) + 1;
      if (rounds > MAX_REVISE_ROUNDS) warn = `คลิปนี้สั่งแก้รอบที่ ${rounds} แล้ว (กติกาไม่เกิน ${MAX_REVISE_ROUNDS} รอบ)`;
      return { patch: { status: "revise", revise_note: note, revise_count: rounds, due_date: due, history }, warn };
    }
    case "schedule":
      return { patch: { status: "scheduled", history } };
    case "post":
      return { patch: { status: "posted", posted_at: now, history } };
    case "hold":
      return { patch: { status: "hold", history } };
    case "resume": {
      // กลับไปขั้นที่ควรอยู่: มีลิงก์ส่งแล้ว = รอตรวจ · เริ่มแล้วยังไม่ส่ง = กำลังตัด · ยังไม่เริ่ม = รอตัด (ให้กำหนดส่งใหม่)
      //   ดูจากขั้นล่าสุดก่อนพัก: ส่งตรวจ → รอตรวจ · สั่งแก้ → รอแก้ · เริ่มตัด → กำลังตัด · ไม่มี → รอตัด
      //   ดึงกลับไปตรวจ (reopen) = รอตรวจ เหมือนส่งตรวจ (กันผ่าน → ดึงกลับ → พัก → ทำต่อ แล้วเด้งกลับเป็น "ผ่าน")
      //   (ขั้นที่จิ้มเปลี่ยนสถานะตรง ๆ — action "set" — ก็นับด้วย)
      const next = statusBeforeHold(history);
      if (!inEditorHands(next)) return { patch: { status: next, history } };
      const due = input.due && isIso(input.due) ? input.due : addWorkdays(today, next === "revise" ? REVISE_WORKDAYS : FIRST_DRAFT_WORKDAYS);
      ev.due = due;
      return { patch: { status: next, due_date: due, history } };
    }
    case "reopen":
      return { patch: { status: "review", posted_at: null, history } };
  }
  return { error: "ไม่รู้จักคำสั่งนี้" };
}

/** สถานะล่าสุดก่อนพักไว้ (ดูจากประวัติ) — ไม่เจอ = รอตัด */
const EV_STATUS: Partial<Record<ClipEvent["action"], ClipStatus>> = {
  start: "editing", submit: "review", revise: "revise", approve: "approved", reopen: "review", schedule: "scheduled",
};
export function statusBeforeHold(history: ClipEvent[]): ClipStatus {
  for (let i = history.length - 1; i >= 0; i--) {
    const e = history[i];
    const s = e.action === "set" ? e.to : EV_STATUS[e.action];
    if (s && s !== "hold" && s !== "posted") return s;
  }
  return "todo";
}

/** ผ่านเมื่อไร (ISO) — เวลาที่คลิปเข้ากลุ่ม "ผ่านแล้ว" รอบล่าสุด ดูจากประวัติ · ยังไม่ผ่าน = null · ประวัติไม่มี = เวลาแก้ล่าสุด */
export function passedAt(c: Pick<Clip, "status" | "history" | "posted_at" | "updated_at">): string | null {
  if (!isPassed(c.status)) return null;
  const h = Array.isArray(c.history) ? c.history : [];
  let at: string | null = null, prev = false;
  for (let i = 0; i < h.length; i++) {
    const e = h[i];
    const s: ClipStatus | undefined = e.action === "set" ? e.to : e.action === "post" ? "posted" : e.action === "hold" ? "hold"
      : e.action === "resume" ? statusBeforeHold(h.slice(0, i)) : EV_STATUS[e.action];
    if (!s) continue;   // สร้าง / แก้รายละเอียด ไม่เปลี่ยนสถานะ
    const p = isPassed(s);
    if (p && !prev) at = e.at ?? null;
    if (!p) at = null;
    prev = p;
  }
  return at ?? c.posted_at ?? c.updated_at ?? null;
}

/**
 * เจ้าของจิ้มเปลี่ยนสถานะตรง ๆ (เจ้าของ 4 ธ.ค.69 "เปลี่ยนสถานะควรทำง่าย ๆ เช่น รอตัด รอตรวจ รอแก้ กำลังตัด ผ่าน")
 *   ข้ามขั้นได้ทุกทาง · จัดช่องที่เกี่ยวให้เอง (กำหนดส่ง · เวลาส่ง/โพสต์)
 *   ไป "รอแก้" ยังต้องมีโน้ต + วันส่ง (หัวใจของระบบ: สั่งแก้ต้องมีกำหนด)
 */
export function setStatus(
  c: Clip, to: ClipStatus, input: { by: string; note?: string | null; due?: string | null }, now: string, today: string,
): { patch?: ClipPatch; error?: string; warn?: string } {
  if (!CLIP_STATUSES.includes(to)) return { error: "ไม่รู้จักสถานะนี้" };
  if (to === "revise") {
    if (c.status === "revise") return { error: "คลิปนี้อยู่ \"รอแก้\" อยู่แล้ว — ถ้าจะสั่งแก้เพิ่ม แก้ช่องกำหนดส่ง/โน้ตแทน" };
    if (!input.due) return { error: "เลือกวันที่ต้องส่งงานแก้" };
    // ใช้ตรรกะสั่งแก้เดิม (โน้ต + วันส่ง + นับรอบ) แต่ยอมจากทุกสถานะ
    const res = applyAction({ ...c, status: "review" }, { action: "revise", by: input.by, note: input.note, due: input.due }, now, today);
    if (res.patch && c.status === "posted") res.patch.posted_at = null;
    return res;
  }
  if (to === c.status) return { error: `คลิปนี้อยู่ "${CLIP_STATUS_LABEL[to]}" อยู่แล้ว` };
  const by = String(input.by ?? "").trim() || "ไม่ระบุชื่อ";
  const ev: ClipEvent = { at: now, by, action: "set", to, note: `${CLIP_STATUS_LABEL[c.status]} → ${CLIP_STATUS_LABEL[to]}` };
  const history = [...(Array.isArray(c.history) ? c.history : []), ev];
  const patch: ClipPatch = { status: to, history };
  if (c.status === "posted") patch.posted_at = null;
  if (to === "todo" || to === "editing") {
    // กลับเข้ามือคนตัด: ใช้กำหนดส่งเดิมถ้ายังไม่เลย ไม่งั้นนับใหม่
    const keep = inEditorHands(c.status) && c.due_date && c.due_date >= today ? c.due_date : null;
    const due = input.due && isIso(input.due) ? input.due : keep ?? addWorkdays(today, FIRST_DRAFT_WORKDAYS);
    if (due < today) return { error: "กำหนดส่งต้องไม่ใช่วันที่ผ่านมาแล้ว" };
    patch.due_date = due;
    ev.due = due;
  } else if (to === "review") {
    patch.due_date = null;
    patch.submitted_at = now;
  } else if (to === "approved" || to === "scheduled") {
    patch.due_date = null;
  } else if (to === "posted") {
    patch.due_date = null;
    patch.posted_at = now;
  }
  return { patch };
}

// ── สรุป ──
export type EditorLoad = { name: string; inHand: number; late: number; dueToday: number; reviewing: number };
/** งานในมือต่อคน (รอตัด+กำลังตัด+รอแก้) · เลยกำหนด · ส่งวันนี้ · ส่งแล้วรอตรวจ */
export function editorLoads(clips: Pick<Clip, "editor" | "status" | "due_date">[], today: string, names: string[] = CLIP_EDITORS_DEFAULT): EditorLoad[] {
  const all = Array.from(new Set([...names, ...clips.map((c) => (c.editor ?? "").trim()).filter(Boolean)])).filter((n) => !isReviewer(n));
  return all.map((name) => {
    const mine = clips.filter((c) => (c.editor ?? "").trim() === name);
    const hands = mine.filter((c) => inEditorHands(c.status));
    return {
      name,
      inHand: hands.length,
      late: hands.filter((c) => dueInfo(c, today).tone === "late").length,
      dueToday: hands.filter((c) => dueInfo(c, today).tone === "today").length,
      reviewing: mine.filter((c) => c.status === "review").length,
    };
  });
}

/** ชื่อคนตัดทั้งหมด (ตั้งต้น + ที่เคยใส่) */
export function editorNames(clips: Pick<Clip, "editor">[]): string[] {
  return Array.from(new Set([...CLIP_EDITORS_DEFAULT, ...clips.map((c) => (c.editor ?? "").trim()).filter(Boolean)])).filter((n) => !isReviewer(n));
}

// ── โต๊ะงานคนดูแลคลิป (ตรวจ · ส่งแก้) — ผ่านแล้ว = จบ ไม่มีขั้นลงเวลาโพสต์ (เจ้าของ 26 ธ.ค.69) ──
export type ReviewerDesk<C> = {
  review: C[];       // รอตรวจ — ส่งมานานสุดขึ้นก่อน
  revise: C[];       // ส่งแก้ไปแล้ว รอคนตัดส่งกลับ — กำหนดส่งใกล้/เลยแล้วขึ้นก่อน
  passed: C[];       // ตรวจผ่านแล้ว (ดูอย่างเดียว) — ผ่านล่าสุดขึ้นก่อน
  counts: {
    review: number; reviewSlow: number;        // ค้างตรวจ ≥ REVIEW_SLOW_DAYS วัน
    revise: number; reviseLate: number;        // งานแก้เลยกำหนดส่ง
    passed: number;
    waiting: number;                           // งานที่รอนาวลงมือ = รอตรวจ
    urgent: number;                            // ต้องรีบ = ค้างตรวจนาน + งานแก้เลยกำหนด
  };
};
export function reviewerDesk<C extends Pick<Clip, "status" | "due_date" | "submitted_at" | "clip_no" | "history" | "posted_at" | "updated_at">>(clips: C[], today: string): ReviewerDesk<C> {
  const byStr = (ka: string | null | undefined, kb: string | null | undefined) => {
    const a = ka || "9999", b = kb || "9999";
    return a < b ? -1 : a > b ? 1 : 0;
  };
  const review = clips.filter((c) => c.status === "review").sort((a, b) => byStr(a.submitted_at, b.submitted_at) || a.clip_no - b.clip_no);
  const revise = clips.filter((c) => c.status === "revise").sort((a, b) => byStr(a.due_date, b.due_date) || a.clip_no - b.clip_no);
  const passed = clips.filter((c) => isPassed(c.status)).map((c) => ({ c, at: passedAt(c) ?? "" }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0) || b.c.clip_no - a.c.clip_no).map((x) => x.c);
  const reviewSlow = review.filter((c) => (waitingReviewDays(c, today) ?? 0) >= REVIEW_SLOW_DAYS).length;
  const reviseLate = revise.filter((c) => dueInfo(c, today).tone === "late").length;
  return {
    review, revise, passed,
    counts: { review: review.length, reviewSlow, revise: revise.length, reviseLate, passed: passed.length, waiting: review.length, urgent: reviewSlow + reviseLate },
  };
}

/** ข้อความส่งแก้ (ก๊อปไปวางไลน์ให้คนตัด) — เลขคลิป · รอบ · วันส่ง · จุดที่แก้ */
export function reviseMessage(c: Pick<Clip, "clip_no" | "title" | "revise_count" | "due_date" | "revise_note" | "editor">): string {
  const lines = [
    `งานแก้ ${clipCode(c.clip_no)} ${c.title}${c.revise_count > 0 ? ` (แก้รอบ ${c.revise_count})` : ""}`,
    `ส่งภายใน: ${c.due_date ? thaiDay(c.due_date) : "ยังไม่ได้กำหนด"}`,
    `จุดที่แก้: ${(c.revise_note ?? "").trim() || "—"}`,
    "แก้เสร็จ วางลิงก์แล้วกด “ส่งตรวจ” ในลิงก์ทีมตัดได้เลย",
  ];
  return ((c.editor ?? "").trim() ? `${(c.editor ?? "").trim()} ` : "") + lines.join("\n");
}

/** แผนโพสต์ N วันข้างหน้า: วันละแถว + คลิปที่ลงวันนั้น · ไม่มีคลิป = ว่าง (ยกเว้นวันที่ไม่ต้องลง) */
export function postPlan<C extends Pick<Clip, "post_date" | "status">>(clips: C[], today: string, days = 14): { date: string; clips: C[] }[] {
  const out: { date: string; clips: C[] }[] = [];
  for (let i = 0; i < days; i++) {
    const d = addDays(today, i);
    out.push({ date: d, clips: clips.filter((c) => c.post_date === d && c.status !== "hold") });
  }
  return out;
}

/** เรียงในคอลัมน์: เลยกำหนด/ใกล้กำหนดก่อน → วันโพสต์ใกล้ก่อน → เลขคลิป */
export function clipSort(today: string) {
  const rank: Record<DueTone, number> = { late: 0, today: 1, soon: 2, ok: 3, none: 4 };
  return (a: Clip, b: Clip) => {
    const ra = rank[dueInfo(a, today).tone], rb = rank[dueInfo(b, today).tone];
    if (ra !== rb) return ra - rb;
    if ((a.due_date ?? "") !== (b.due_date ?? "")) return (a.due_date ?? "9999") < (b.due_date ?? "9999") ? -1 : 1;
    if ((a.post_date ?? "") !== (b.post_date ?? "")) return (a.post_date ?? "9999") < (b.post_date ?? "9999") ? -1 : 1;
    if (a.status === "review" && b.status === "review") return String(a.submitted_at ?? "").localeCompare(String(b.submitted_at ?? ""));
    return a.clip_no - b.clip_no;
  };
}

/** ข้อมูลตั้งต้นตอนสั่งคลิปใหม่ */
export function newClipDefaults(today: string) {
  return { ordered_at: today, due_date: addWorkdays(today, FIRST_DRAFT_WORKDAYS), status: "todo" as ClipStatus };
}

/** ข้อความกติกา (โชว์ในหน้าเว็บ + ลิงก์ทีมตัด) */
export const CLIP_RULES: string[] = [
  "สั่งงานและสั่งแก้ในเว็บนี้เท่านั้น ไม่สั่งในไลน์ (ไลน์ใช้แค่ส่งไฟล์)",
  `ร่างแรกส่งภายใน ${FIRST_DRAFT_WORKDAYS} วันทำการหลังวันสั่ง (หยุดวันอาทิตย์)`,
  "ตัดเสร็จ: วางลิงก์คลิปแล้วกด “ส่งตรวจ” — ไม่ต้องทักบอก",
  `${CLIP_REVIEWER}ตรวจรวดเดียวช่วง 16:00–17:00 ทุกวัน`,
  `สั่งแก้ต้องบอกนาทีในคลิป + วันส่ง (ปกติ ${REVISE_WORKDAYS} วันทำการ)`,
  `แก้ไม่เกิน ${MAX_REVISE_ROUNDS} รอบต่อคลิป`,
  `คลิปต้องผ่านก่อนวันโพสต์ ${APPROVE_BEFORE_POST_DAYS} วัน`,
  "ประชุมสั้นวันจันทร์ 15 นาที ดูแผนโพสต์ 2 สัปดาห์",
];
