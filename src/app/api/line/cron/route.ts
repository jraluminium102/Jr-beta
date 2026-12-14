import { runReminders } from "@/lib/line-server";
import { addDays, thaiToday, inCronWindow } from "@/lib/line-notify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * GET /api/line/cron — ตัวตั้งเวลาของ Vercel เรียกวันละ 2 รอบ ~09:30 และ ~17:00 เวลาไทย (vercel.json · รอบสอง = เก็บตก) → ส่งแจ้งเตือนนัดของ "พรุ่งนี้"
 *   ไม่มีการล็อกอิน จึงกันไว้ 3 ชั้น:
 *     1) ตั้ง CRON_SECRET ไว้ = ต้องมีหัว Authorization ตรงกัน (Vercel ใส่ให้เอง)
 *     2) ส่งได้เฉพาะช่วงเวลาที่กำหนด (เวลาไทย) — นอกช่วงไม่ทำอะไร
 *     3) ส่งซ้ำไม่ได้ (ประวัติการส่งกันไว้) → ใครเรียกลิงก์นี้เอง ผลก็เท่ากับที่ระบบจะส่งอยู่แล้ว
 *   คืนแค่ตัวเลขสรุป ไม่มีชื่อ/เบอร์ลูกค้า
 */
export async function GET(req: Request) {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }
  if (!inCronWindow()) return Response.json({ ok: true, ran: false, reason: "outside-window" });
  try {
    const r = await runReminders({ date: addDays(thaiToday(), 1), by: "ระบบอัตโนมัติ" });
    return Response.json({ ok: true, ran: r.ran, mode: r.mode, total: r.total, sent: r.sent, failed: r.failed, already: r.already });
  } catch (e) {
    console.error("[line cron]", e instanceof Error ? e.message : e);
    return Response.json({ ok: false }, { status: 500 });
  }
}
