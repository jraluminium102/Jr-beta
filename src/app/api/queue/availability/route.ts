import { z } from "zod";
import { requirePermission, HttpError } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, created } from "@/lib/bff/response";
import { dbError } from "@/lib/bff/db-error";
import { leaveDates, planLeaveRows, LEAVE_MAX_ROWS } from "@/lib/leave-bulk.mjs";

export const dynamic = "force-dynamic";
type Sb = { from: (t: string) => any };

const SELECT = "*, sales:sales_id(id,name,code,team,role)";

const bodySchema = z.object({
  sales_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD"),
  kind: z.enum(["LEAVE_FULL", "LEAVE_HALF", "OFFICE_HALF", "HOLIDAY", "WFH"]),
  half: z.enum(["AM", "PM"]).nullish(),
  note: z.string().nullish(),
});

// อ่านครบทุกแถว — Supabase ตัดที่ 1,000 แถวต่อคำขอ (ลงทีละหลายคนหลายวัน ตารางโตเร็ว · โดนตัด = วันลาที่เพิ่งลงหายจากจอ / เช็คซ้ำพลาด)
async function allRows<T>(build: () => any): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 50000; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw dbError(error);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

// ลงหลายวัน หลายคน รอบเดียว (21 ธ.ค.69) — เช่น หยุดปีใหม่ทั้งร้าน
const bulkSchema = z.object({
  sales_ids: z.array(z.string().uuid()).min(1, "กรุณาเลือกเซลล์").max(100),
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD"),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD").nullish(),
  kind: bodySchema.shape.kind,
  half: bodySchema.shape.half,
  note: z.string().max(300).nullish(),
});

async function postBulk(sb: Sb, raw: unknown) {
  const b = bulkSchema.parse(raw);
  if (b.kind === "LEAVE_HALF" && !b.half) throw new HttpError(422, "กรุณาระบุช่วงเวลา (เช้า/บ่าย)");
  const { dates, error: dErr } = leaveDates(b.date_from, b.date_to ?? undefined);
  if (dErr) throw new HttpError(422, dErr);
  const ids = [...new Set(b.sales_ids)];
  if (ids.length * dates.length > LEAVE_MAX_ROWS) throw new HttpError(422, `ลงได้ครั้งละไม่เกิน ${LEAVE_MAX_ROWS} รายการ (เลือกไว้ ${ids.length} คน × ${dates.length} วัน) — แบ่งลงทีละช่วง`);
  // แถวที่ลงไว้เหมือนกันเป๊ะอยู่แล้ว = ข้าม (กดซ้ำ / ช่วงทับกัน ไม่เกิดแถวซ้ำ)
  //   อ่านของเดิมไม่ได้ = allRows โยน error → ไม่ลง (ไม่เสี่ยงแถวซ้ำ)
  const ex = await allRows<{ sales_id: string; date: string; kind: string; half: string | null }>(() => sb.from("sales_availability").select("sales_id, date, kind, half")
    .in("sales_id", ids).eq("kind", b.kind).gte("date", dates[0]).lte("date", dates[dates.length - 1]).order("id"));
  const { rows, skipped } = planLeaveRows({ sales_ids: ids, dates, kind: b.kind, half: b.half ?? null, note: b.note ?? null }, ex);
  if (!rows.length) return ok({ created: [], skipped });
  // insert คำสั่งเดียว = ลงครบทุกแถวหรือไม่ลงเลย (ไม่ค้างครึ่งชุด)
  const { data, error } = await sb.from("sales_availability").insert(rows).select(SELECT);
  if (error) throw dbError(error);
  return created({ created: data ?? [], skipped });
}

// GET /api/queue/availability — list sales_availability records
// Optional ?sales_id=<uuid> to filter by one sales rep
// Optional ?month=YYYY-MM    to filter by specific month (for list view per-month)
// No date filter by default — returns ALL records so past-month leaves are visible
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "read");
  const sb = ctx.supabase as unknown as Sb;

  const url = new URL(req.url);
  const salesFilter = url.searchParams.get("sales_id");
  const monthFilter = url.searchParams.get("month"); // "YYYY-MM"

  const build = () => {
  let query = sb
    .from("sales_availability")
    .select(SELECT)
    .order("date", { ascending: true })
    .order("sales_id")
    .order("id");

  // กรองตาม month ถ้าระบุมา — ใช้สำหรับ conflict check ใน QueueModal
  if (monthFilter) {
    const mMatch = monthFilter.match(/^(\d{4})-(\d{2})$/);
    if (mMatch) {
      const [, yr, mo] = mMatch;
      const dateFrom = `${yr}-${mo}-01`;
      const last = new Date(Number(yr), Number(mo), 0);
      const dateTo = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}-${String(last.getDate()).padStart(2, "0")}`;
      query = query.gte("date", dateFrom).lte("date", dateTo);
    }
  }

  if (salesFilter) {
    query = query.eq("sales_id", salesFilter);
  }
  return query;
  };

  return ok(await allRows(build));
});

// POST /api/queue/availability — create a leave/availability record (ADMIN)
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "write");
  const raw = await req.json();
  const sb = ctx.supabase as unknown as Sb;
  if (raw && typeof raw === "object" && Array.isArray((raw as { sales_ids?: unknown }).sales_ids)) return postBulk(sb, raw);
  const body = bodySchema.parse(raw);

  // half is required for LEAVE_HALF
  if (body.kind === "LEAVE_HALF" && !body.half) {
    throw new HttpError(422, "LEAVE_HALF ต้องระบุ half (AM หรือ PM)");
  }

  const { data, error } = await sb
    .from("sales_availability")
    .insert({
      sales_id: body.sales_id,
      date: body.date,
      kind: body.kind,
      half: body.half ?? null,
      note: body.note ?? null,
    })
    .select(SELECT)
    .single();
  if (error) throw dbError(error);
  if (!data) throw new HttpError(400, "บันทึกวันลาไม่สำเร็จ");
  return created(data);
});

// DELETE /api/queue/availability?id=<uuid> — remove a leave record (ADMIN)
export const DELETE = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "write");
  const sb = ctx.supabase as unknown as Sb;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) throw new HttpError(400, "ต้องระบุ id ของรายการที่จะลบ (?id=...)");

  const { data, error } = await sb
    .from("sales_availability")
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw dbError(error);
  if (!data || data.length === 0)
    throw new HttpError(404, "ไม่พบรายการวันลานี้ (อาจถูกลบไปแล้ว)");
  return ok({ id });
});
