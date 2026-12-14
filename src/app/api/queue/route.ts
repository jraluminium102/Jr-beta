import { z } from "zod";
import { syncCustomerContact } from "@/lib/customer-contact-sync";
import { requirePermission, HttpError } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, created } from "@/lib/bff/response";
import { dbError } from "@/lib/bff/db-error";
import { can } from "@/lib/rbac";
import { resolveMapLink } from "@/lib/queue-geo";
import { fetchAllPaged } from "@/lib/supabase/fetch-all";
import { isPhotoQueue } from "@/lib/photo-queue";
import { LEAD_SOURCES, leadSourceKey, normLeadCode, hasLeadInfo, dropMissingQueueCols } from "@/lib/queue";

export const dynamic = "force-dynamic";

// Supabase generics are too complex for conditional chaining — use as any, same as /api/jobs
type Sb = { from: (t: string) => any };

const SELECT = "*, sales:sales_id(id,name,code,team), assistant:assistant_id(id,name,code)";
const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

// "" -> null (prevent date/uuid/number blanks from breaking DB)
// normalize queue_time format เก่า → HH:MM (จุด→โคลอน, ตัดวินาที) กัน import "10.00"/"9:30:00" เด้ง
function normTime(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const s = v.trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[:.](\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : s;
}

function clean(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(o).map(([k, v]) =>
      [k, k === "queue_time" ? normTime(v) : (v === "" ? null : v)])
  );
}

const entrySchema = z.object({
  status: z.enum(["PENDING", "PROPOSED", "CONFIRMED", "DONE", "CANCELLED"]).nullish(),
  queue_date: z.string().nullish(),
  queue_time: z.string().regex(TIME_RE, "รูปแบบเวลาต้องเป็น HH:MM").nullish(),
  job_type: z.string().nullish(),
  sales_id: z.string().uuid().nullish(),
  assistant_id: z.string().uuid().nullish(),
  line_contact: z.string().nullish(),
  contact_channel: z.enum(["LINE", "FB"]).optional(),
  // (0175) ที่มาของลูกค้า + รหัสแอด — ไม่บังคับ · รหัสจัดรูปให้เอง (ตัวใหญ่ ตัดยาวเกิน) ไม่เด้งเตือน
  lead_source: z.enum(LEAD_SOURCES).nullish(),
  lead_source_code: z.string().transform((s) => normLeadCode(s) || null).nullish(),
  customer_name: z.string().min(1, "กรุณาระบุชื่อลูกค้า"),
  tel: z.string().nullish(),
  address: z.string().nullish(),
  location_url: z.string().nullish(),
  lat: z.number().nullish(),
  lng: z.number().nullish(),
  job_size: z.enum(["SINGLE", "MULTI", "FULLDAY"]).nullish(),
  job_count: z.number().int().nullish(),
  assess_fee: z.number().nullish(),
  payment: z.string().nullish(),
  receipt_done: z.boolean().optional(),
  fee_paid: z.boolean().optional(),
  note_admin: z.string().nullish(),
  note_ai: z.string().nullish(),
  target_job_id: z.string().uuid().nullish(),      // (0044) เคลียร์แบบ / ลูกค้าเก่าหน้างานเดิม
  target_customer_id: z.number().int().nullish(),  // (0045) ลูกค้าเก่าหน้างานใหม่
  old_customer: z.boolean().optional(),            // (0168) ลูกค้าเก่าไม่มีในระบบ (รีมาร์ค)
  site_mode: z.enum(["EXISTING", "NEW"]).nullish(), // (0179) ลูกค้าเก่า: หน้างานเดิม / หน้างานใหม่ (จำไว้ให้ฟอร์มเปิดกลับมาถูก)
  site_ref_job_id: z.string().uuid().nullish(),     // (0179) หน้างานเดิม: งานเดิมที่ใช้อ้างอิงไซต์
  // (0070) ออกเอกสารในนาม: ตามหน้างาน / ที่อยู่อื่น / ในนามบริษัท
  bill_choice: z.enum(["SITE", "OTHER_ADDR", "COMPANY"]).optional(),
  bill_kind: z.enum(["INDIVIDUAL", "COMPANY"]).optional(),
  bill_name: z.string().nullish(),
  bill_tax_id: z.string().nullish(),
  bill_branch: z.string().nullish(),
  bill_address: z.string().nullish(),
  bill_postal: z.string().nullish(),
});

// GET /api/queue — list entries + sales dropdown
// Supports query params:
//   ?month=YYYY-MM   filter by calendar month  (default: current month)
//   ?week=YYYY-Www   filter by ISO week        (overrides month if both given)
//   ?sales=<uuid>    filter by sales_id        (ADMIN only, ignored for SALES role)
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "read");
  const sb = ctx.supabase as unknown as Sb;
  const canWrite = can(ctx.role, "queue", "write");

  const url = new URL(req.url);
  const monthParam = url.searchParams.get("month"); // "YYYY-MM"
  const weekParam  = url.searchParams.get("week");  // "YYYY-Www"
  const salesParam = url.searchParams.get("sales"); // uuid

  const { data: salesRows } = await sb
    .from("queue_sales")
    .select("*")
    .eq("active", true)
    .order("team")
    .order("name");

  // Compute date range filter (default = current month)
  let dateFrom: string | null = null;
  let dateTo: string | null = null;

  if (weekParam) {
    // Parse ISO week "YYYY-Www" → Monday and Sunday of that week
    const m = weekParam.match(/^(\d{4})-W(\d{2})$/);
    if (m) {
      const [, yr, wk] = m;
      const [wFrom, wTo] = isoWeekRange(Number(yr), Number(wk));
      dateFrom = wFrom;
      dateTo = wTo;
    }
  } else {
    // Default or explicit month filter
    const monthStr = monthParam ?? currentMonth();
    const mMatch = monthStr.match(/^(\d{4})-(\d{2})$/);
    if (mMatch) {
      const [, yr, mo] = mMatch;
      dateFrom = `${yr}-${mo}-01`;
      dateTo = lastDayOfMonth(Number(yr), Number(mo));
    }
  }

  // โชว์: (1) คิวรอจัด (queue_date null) เสมอ · (2) คิวในเดือนที่ดู ·
  // (3) คิวเลยวัน "ยังไม่ปิด" (PENDING/PROPOSED/CONFIRMED ก่อนเดือนนี้) — กันงานค้างหายข้ามเดือน
  const orFilter = (dateFrom && dateTo)
    ? `queue_date.is.null,and(queue_date.gte.${dateFrom},queue_date.lte.${dateTo}),and(status.in.(PENDING,PROPOSED,CONFIRMED),queue_date.lt.${dateFrom})`
    : null;

  // SALES role: show only their own queue entries (RLS also guards at DB level)
  let unlinked = false;
  let salesEq: string | null = null;
  let salesKeep: string | null = null;
  if (!canWrite && ctx.role === "SALES") {
    const mine = (salesRows ?? []).find(
      (s: any) => s.profile_id === ctx.user.id
    );
    if (mine) {
      salesEq = mine.id;
    } else {
      unlinked = true;
    }
  } else if (canWrite && salesParam) {
    // ADMIN can filter by sales_id via ?sales=
    //   + คิวถ่ายผลงาน (ไม่มี sales_id — ผูกกับเซลล์จากชื่อคนไปถ่าย) ต้องมาด้วย ไม่งั้นฟอร์มคิวตรวจชนไม่เห็น (4 ธ.ค.69) → กรองฝั่งนี้หลังดึง
    salesKeep = salesParam;
  }

  // ⚠ ต้องแบ่งหน้า (fetchAllPaged) — clause (3) ยกคิว "ค้างไม่ปิด" ทั้งอดีตมาด้วย ซึ่งอาจ >1,000 แถว
  //   เดิม query เดียวโดน cap ~1,000 + เรียง queue_date ASC (คิวเก่าก่อน) → คิวเดือนล่าสุด (เช่น ก.ย.) ถูกตัดหาย
  //   = บั๊ก "กดเลือกเดือนแล้วไม่โชว์คิวเดือนนั้น" · เพิ่ม .order("id") ท้ายสุดให้เพจไม่ซ้ำ/หาย
  const rowsAll = unlinked ? [] : await fetchAllPaged((from, to) => {
    let q = sb
      .from("queue_entries")
      .select(SELECT)
      .order("queue_date", { ascending: true, nullsFirst: true })
      .order("queue_time", { ascending: true, nullsFirst: true })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to);
    if (orFilter) q = q.or(orFilter);
    if (salesEq) q = q.eq("sales_id", salesEq);
    return q;
  });
  const rows = salesKeep
    ? (rowsAll as { sales_id?: string | null; job_type?: string | null }[]).filter((r) => r.sales_id === salesKeep || isPhotoQueue(r))
    : rowsAll;

  return ok(rows, {
    can_write: canWrite,
    role: ctx.role,
    unlinked,
    sales: salesRows ?? [],
    filter: { date_from: dateFrom, date_to: dateTo, sales_id: salesParam ?? null },
  });
});

// POST /api/queue — create new queue entry (ADMIN)
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "write");
  const body = entrySchema.parse(clean(await req.json()));
  const sb = ctx.supabase as unknown as Sb;

  // resolve พิกัดจากลิงก์โลเคชั่น (รองรับลิงก์ย่อ goo.gl) ถ้ายังไม่มี lat/lng
  if (body.location_url && (body.lat == null || body.lng == null)) {
    const co = await resolveMapLink(body.location_url);
    if (co) { body.lat = co.lat; body.lng = co.lng; }
  }

  // (0175) ลูกค้าเก่า: ไม่ได้กรอกที่มา → คงที่มาเดิมของลูกค้าไว้ (คิวแรกสุดของลูกค้าที่มีที่มา) · กรอกมาเอง = ใช้ตามที่กรอก
  //   best-effort: หาไม่เจอ / ยังไม่รัน migration → ปล่อยว่าง ไม่บล็อกการสร้างคิว
  if (!body.lead_source && !body.lead_source_code && (body.target_customer_id != null || body.target_job_id)) {
    try {
      let cid: number | null = body.target_customer_id ?? null;
      if (cid == null && body.target_job_id) {
        const { data: jr } = await sb.from("jobs").select("customer_id").eq("id", body.target_job_id).maybeSingle();
        cid = (jr as { customer_id?: number | null } | null)?.customer_id ?? null;
      }
      if (cid != null) {
        const { data: prev } = await sb.from("queue_entries")
          .select("lead_source, lead_source_code")
          .or(`customer_id.eq.${Number(cid)},target_customer_id.eq.${Number(cid)}`)
          .order("created_at", { ascending: true }).limit(200);
        const p = ((prev ?? []) as { lead_source: string | null; lead_source_code: string | null }[])
          .find((q) => hasLeadInfo(q)); // "ไม่ทราบ" เฉย ๆ ไม่นับเป็นที่มา
        if (p) {
          body.lead_source = p.lead_source ? leadSourceKey(p.lead_source) : null;
          body.lead_source_code = normLeadCode(p.lead_source_code) || null;
        }
      }
    } catch (e) { console.warn("[queue POST] inherit lead source:", e instanceof Error ? e.message : e); }
  }

  let insertRow: Record<string, unknown> = { ...body, status: body.status ?? "PENDING", created_by: ctx.user.id };
  let { data, error } = await sb.from("queue_entries").insert(insertRow).select(SELECT).single();
  // กันพัง: ถ้า migration ที่เพิ่มคอลัมน์ยังไม่รัน (0077 bill_postal · 0175 lead_source) → ตัดคอลัมน์นั้นแล้วลองใหม่ (คิวต้องเซฟได้เสมอ)
  for (let i = 0; i < 3 && error; i++) {
    const slim = dropMissingQueueCols(insertRow, error.message);
    if (!slim) break;
    insertRow = slim;
    ({ data, error } = await sb.from("queue_entries").insert(insertRow).select(SELECT).single());
  }
  if (error) throw dbError(error);
  if (!data) throw new HttpError(400, "สร้างคิวไม่สำเร็จ");
  // ลูกค้าเก่า: ช่องทาง/ไลน์ที่กรอกในคิว → ทะเบียน (0170 ไลน์ใหม่ไม่ทับ ของเดิมย้ายไป "ไลน์เดิม")
  if (body.target_customer_id != null && (body.line_contact || body.contact_channel)) {
    try { await syncCustomerContact(sb, body.target_customer_id, { line_contact: body.line_contact, contact_channel: body.contact_channel }); }
    catch (e) { console.warn("[queue POST] sync customer contact:", e instanceof Error ? e.message : e); }
  }
  return created(data);
});

// ── helpers ────────────────────────────────────────────────────────────────────

function currentMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

function lastDayOfMonth(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0)); // day=0 = last day of prev month
  return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, "0")}-${String(last.getUTCDate()).padStart(2, "0")}`;
}

// Returns [monday, saturday] ISO strings for ISO week wk of year yr
// ร้านทำงาน จ-ส (6 วัน) ให้ตรงกับ weekDays() ใน QueueCalendarView ที่ render 6 คอลัมน์เท่านั้น
// เดิมคืน sunday (+6) → คิววันอาทิตย์ถูกนับใน count แต่ไม่ render → แก้เป็น +5 (เสาร์)
function isoWeekRange(yr: number, wk: number): [string, string] {
  // Jan 4 is always in week 1 (ISO 8601)
  const jan4 = new Date(Date.UTC(yr, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7; // 1=Mon…7=Sun
  const monday = new Date(jan4.getTime() - (jan4Dow - 1) * 86400000 + (wk - 1) * 7 * 86400000);
  const saturday = new Date(monday.getTime() + 5 * 86400000);
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  return [fmt(monday), fmt(saturday)];
}
