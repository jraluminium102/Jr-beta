import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { runReminders, sendSample, checkWebhook, setWebhookEndpoint, PUBLIC_WEBHOOK_URL, svc, isMissingTable, NEED_MIGRATION_MSG } from "@/lib/line-server";
import { addDays, thaiToday, SKIP_USER, sameApptKinds } from "@/lib/line-notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const kind = z.enum(["ASSESS", "CLEAR", "SHOWROOM", "MEASURE", "INSTALL"]);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("sample"), kind }),
  z.object({ action: z.literal("run") }),
  z.object({ action: z.literal("webhook-check") }),
  z.object({ action: z.literal("webhook-set") }),
  z.object({ action: z.literal("skip"), kind, ref_id: z.string().trim().min(1).max(64), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), customer_name: z.string().trim().max(200).optional() }),
  z.object({ action: z.literal("unskip"), kind, ref_id: z.string().trim().min(1).max(64), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
]);

/**
 * POST /api/line/send
 *   sample  — ส่งข้อความตัวอย่างเข้าไลน์ผู้ทดสอบ (แอดมิน)
 *   run     — ส่งแจ้งเตือนนัดของพรุ่งนี้ตอนนี้เลย ไม่รอเวลาอัตโนมัติ (แอดมิน · กดซ้ำไม่ส่งซ้ำ)
 *   skip / unskip — ตั้ง/ยกเลิก "นัดนี้ไม่ต้องส่ง" (คนจัดคิว)
 */
export const POST = withRoute(async (req: Request) => {
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err("คำสั่งไม่ถูกต้อง", 400);
  const b = p.data;

  if (b.action === "sample") {
    const ctx = await requirePermission("settings", "write");
    const r = await sendSample(b.kind, ctx.profile.full_name?.trim() || "แอดมิน");
    if (!r.ok) return err(`ส่งไม่สำเร็จ — ${r.error}`, 400);
    return ok({ sent: true, to: r.to });
  }

  // ตรวจการเชื่อมต่อ: ถามไลน์ว่า webhook ตั้งไว้ที่ไหน/เปิดไหม + ให้ไลน์ลองยิงมา 1 ครั้ง (ไม่มีข้อความออกไปหาใคร)
  if (b.action === "webhook-check") {
    await requirePermission("settings", "write");
    return ok(await checkWebhook());
  }

  // ตั้งที่อยู่ webhook ของไลน์ร้านให้ชี้มาเว็บเรา (ที่อยู่สาธารณะ) แล้วตรวจซ้ำทันที
  if (b.action === "webhook-set") {
    const ctx = await requirePermission("settings", "write");
    const r = await setWebhookEndpoint();
    await audit({ userId: ctx.user.id, action: "LINE_WEBHOOK_SET", table: "app_config", newValue: { endpoint: PUBLIC_WEBHOOK_URL, ok: r.ok, error: r.error || null } });
    if (!r.ok) return err(`ตั้งที่อยู่ Webhook ไม่สำเร็จ — ${r.error}`, 400);
    return ok(await checkWebhook());
  }

  if (b.action === "run") {
    const ctx = await requirePermission("settings", "write");
    const r = await runReminders({ date: addDays(thaiToday(), 1), by: ctx.profile.full_name?.trim() || "แอดมิน" });
    await audit({ userId: ctx.user.id, action: "LINE_NOTIFY_RUN", table: "line_notify_log", newValue: { date: r.date, mode: r.mode, sent: r.sent, failed: r.failed, total: r.total } });
    if (!r.ran) return err(r.reason ?? "ส่งไม่ได้", 400);
    return ok(r);
  }

  const ctx = await requirePermission("queue", "write");
  const sb = svc();
  if (b.action === "skip") {
    if (b.date < thaiToday()) return err("นัดนี้ผ่านไปแล้ว", 400);
    const { error } = await sb.from("line_notify_log").insert({
      kind: b.kind, ref_id: b.ref_id, appt_date: b.date, line_user_id: SKIP_USER, status: "SKIPPED",
      customer_name: b.customer_name || null, created_by_name: ctx.profile.full_name?.trim() || null,
    });
    if (error && error.code !== "23505") return err(isMissingTable(error) ? NEED_MIGRATION_MSG : error.message, 400);
    return ok({ skipped: true });
  }
  const { error } = await sb.from("line_notify_log").delete()
    .in("kind", sameApptKinds(b.kind)).eq("ref_id", b.ref_id).eq("appt_date", b.date).eq("line_user_id", SKIP_USER).eq("status", "SKIPPED");
  if (error) return err(error.message, 400);
  return ok({ skipped: false });
});
