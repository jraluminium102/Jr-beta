import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, notFound, err } from "@/lib/bff/response";
import { dbError } from "@/lib/bff/db-error";
import { isIsoDate, addDaysIso, diffDays, RANGE_MAX_DAYS } from "@/lib/floor-queue/range.mjs";

export const dynamic = "force-dynamic";
type Sb = { from: (t: string) => any };
type Params = { params: { id: string } };

const SELECT = "*, job:job_id(job_code, customer_name, current_stage)";

// ทุกช่องแก้ inline ได้ (ส่งมาเฉพาะที่เปลี่ยน) — "" ในช่องวันที่ → null
const patchSchema = z.object({
  job_id: z.string().uuid().nullish(),
  customer_name: z.string().trim().min(1).optional(),
  work_desc: z.string().optional(),
  extra_note: z.string().optional(),
  duration_note: z.string().optional(),
  scheduled_date: z.string().nullish(),
  end_date: z.string().nullish(),   // (0176) วันเสร็จงาน · "" / null = ทำวันเดียว
  start_time: z.string().optional(),
  status: z.enum(["confirmed", "wait_cf", "wait_cf_jr"]).optional(),
  bucket: z.enum(["scheduled", "after_jr", "deposit_wait"]).optional(),
  kind: z.enum(["work", "assess"]).optional(),
  sort_order: z.number().int().optional(),
});

// PATCH /api/floor-queue/:id — แก้คิว (ย้ายถัง/ลงวันที่/เปลี่ยนสถานะ/แก้ข้อความ ฯลฯ)
export const PATCH = withRoute(async (req: Request, { params }: Params) => {
  const ctx = await requirePermission("floor_queue", "write");
  const body = patchSchema.parse(await req.json());

  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) clean[k] = v === "" ? null : v;

  // ลงวันที่ให้ถังท้าย (after_jr/deposit_wait) โดยไม่ได้สั่งเปลี่ยน bucket มาด้วย → ย้ายเข้าปฏิทินอัตโนมัติ
  if (clean.scheduled_date && clean.bucket === undefined) clean.bucket = "scheduled";
  // ถอดวันที่ออก (ย้ายกลับถัง) โดยไม่ได้สั่ง bucket มาด้วย → ต้องระบุ bucket ปลายทางเอง (กันแถว "หาย" ไม่เข้าถังไหนเลย)
  //   เช็คทั้ง "" (จาก UI) และ null (จาก API ตรง) — zod รับได้ทั้งคู่
  if ((body.scheduled_date === "" || body.scheduled_date === null) && clean.bucket === undefined) {
    return err("ถอดวันที่ออกต้องเลือกถังปลายทางด้วย (รอต่อหลัง JR เสร็จ / มัดจำแล้ว รอลงคิว)", 422);
  }

  const sb = ctx.supabase as unknown as Sb;

  // ── วันเสร็จงาน (0176) ──────────────────────────────────────────────────────
  //   แตะวันเริ่มหรือวันเสร็จ → อ่านแถวเดิมมาคิดคู่กัน (select * · ฐานที่ยังไม่รัน 0176 จะไม่มีช่อง end_date = ข้ามทั้งก้อน)
  if ("scheduled_date" in clean || "end_date" in clean) {
    const { data: cur, error: curErr } = await sb.from("floor_queue_entries").select("*").eq("id", params.id).maybeSingle();
    if (curErr) throw dbError(curErr);
    if (!cur) return notFound("ไม่พบคิวนี้");
    const hasCol = "end_date" in (cur as Record<string, unknown>);
    const oldStart = ((cur as { scheduled_date?: string | null }).scheduled_date ?? null) as string | null;
    const oldEnd = ((cur as { end_date?: string | null }).end_date ?? null) as string | null;
    const newStart = ("scheduled_date" in clean ? (clean.scheduled_date as string | null) : oldStart) ?? null;

    if ("end_date" in clean) {
      const wantEnd = (clean.end_date as string | null) ?? null;
      if (wantEnd) {
        if (!hasCol) return err("ยังบันทึกวันเสร็จงานไม่ได้ — ต้องรันไฟล์ 0176_floor_queue_end_date.sql ในฐานข้อมูลก่อน", 409);
        if (!newStart) return err("ใส่วันเสร็จงานได้เมื่อลงวันเริ่มงานแล้ว", 422);
        if (!isIsoDate(newStart) || !isIsoDate(wantEnd)) return err("รูปแบบวันที่ไม่ถูกต้อง", 422);
        if (wantEnd < newStart) return err("วันเสร็จงานต้องไม่ก่อนวันเริ่มงาน", 422);
        if (diffDays(newStart, wantEnd) + 1 > RANGE_MAX_DAYS) return err(`ช่วงวันทำงานยาวเกิน ${RANGE_MAX_DAYS} วัน — ตรวจวันที่อีกครั้ง`, 422);
        clean.end_date = wantEnd === newStart ? null : wantEnd;   // เท่าวันเริ่ม = ทำวันเดียว
      } else if (!hasCol) {
        delete clean.end_date;   // ล้างวันเสร็จงานบนฐานที่ยังไม่มีช่องนี้ = ไม่ต้องทำอะไร
      }
    } else if (hasCol && oldEnd) {
      // เปลี่ยนแค่วันเริ่ม: เลื่อนทั้งช่วงตาม (ทำกี่วันเท่าเดิม) · ถอดกลับถัง = ล้างวันเสร็จงาน
      if (!newStart) clean.end_date = null;
      else if (oldStart && isIsoDate(oldStart) && isIsoDate(newStart) && isIsoDate(oldEnd) && newStart !== oldStart) {
        clean.end_date = addDaysIso(oldEnd, diffDays(oldStart, newStart));
      }
    }
  }

  const { data, error } = await sb
    .from("floor_queue_entries")
    .update(clean)
    .eq("id", params.id)
    .select(SELECT)
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return err("งานนี้อยู่ในคิวอยู่แล้ว (ผูกได้แค่ 1 แถวต่องาน)", 409);
    throw dbError(error);
  }
  if (!data) return notFound("ไม่พบคิวนี้");
  return ok(data);
});

// DELETE /api/floor-queue/:id — ลบคิว
export const DELETE = withRoute(async (_req: Request, { params }: Params) => {
  const ctx = await requirePermission("floor_queue", "write");
  const sb = ctx.supabase as unknown as Sb;
  const { error } = await sb.from("floor_queue_entries").delete().eq("id", params.id);
  if (error) throw dbError(error);
  return ok({ id: params.id });
});
