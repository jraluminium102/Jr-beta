import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { setLineCreds, getBotInfo, svc } from "@/lib/line-server";

export const dynamic = "force-dynamic";

const schema = z.object({
  secret: z.string().trim().min(16, "Channel secret สั้นผิดปกติ").max(200).optional(),
  token: z.string().trim().min(40, "Channel access token สั้นผิดปกติ").max(1000).optional(),
}).refine((v) => v.secret != null || v.token != null, { message: "ไม่มีค่าให้บันทึก" });

// POST /api/line/secrets — บันทึกค่าเชื่อมต่อไลน์ร้าน (แอดมินเท่านั้น) · ค่าที่บันทึก "ไม่ถูกส่งกลับ" ไปหน้าเว็บอีกเลย
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("settings", "write");
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err(p.error.errors[0].message, 400);

  let bot = null;
  if (p.data.token) {
    const r = await getBotInfo(p.data.token);
    if (!r.bot) return err(`ไลน์ไม่รับโทเคนนี้ — ${r.error || "ตรวจว่าคัดลอกมาครบทั้งบรรทัด"}`, 400);
    bot = r.bot;
  }
  await setLineCreds({ secret: p.data.secret, token: p.data.token }, svc());
  await audit({
    userId: ctx.user.id, action: "LINE_NOTIFY_SECRETS", table: "app_config",
    newValue: { secret_set: p.data.secret != null, token_set: p.data.token != null, bot: bot?.basicId ?? null },
  });
  return ok({ saved: true, bot });
});
