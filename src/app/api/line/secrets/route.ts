import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { getLineCreds, setLineCreds, getBotInfo, issueStatelessToken, svc, type BotInfo } from "@/lib/line-server";

export const dynamic = "force-dynamic";

const schema = z.object({
  channelId: z.string().trim().regex(/^\d{6,20}$/, "Channel ID ต้องเป็นตัวเลขล้วน").optional(),
  secret: z.string().trim().min(16, "Channel secret สั้นผิดปกติ").max(200).optional(),
  token: z.string().trim().min(40, "Channel access token สั้นผิดปกติ").max(1000).optional(),
}).refine((v) => v.channelId != null || v.secret != null || v.token != null, { message: "ไม่มีค่าให้บันทึก" });

// POST /api/line/secrets — บันทึกค่าเชื่อมต่อไลน์ร้าน (แอดมินเท่านั้น) · ค่าที่บันทึก "ไม่ถูกส่งกลับ" ไปหน้าเว็บอีกเลย
//   ทางหลัก: Channel ID + Channel secret → ระบบลองออกโทเคนอายุสั้นกับไลน์ก่อนบันทึก (คู่ไม่ถูก = ไม่บันทึก)
//   ทางเลือก: Channel access token แบบถาวร (ถ้ามี) → ลองเรียกไลน์ด้วยโทเคนนั้นก่อนบันทึก
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("settings", "write");
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err(p.error.errors[0].message, 400);
  const sb = svc();
  const cur = await getLineCreds(sb);
  // ตั้งค่าไว้ที่ Vercel = ค่าที่บันทึกจากหน้าเว็บจะไม่ถูกใช้ → ไม่รับ (กันบันทึกแล้วเข้าใจว่าเปลี่ยนแล้ว)
  if (cur.fromEnv) return err("ค่าเชื่อมต่อไลน์ตั้งไว้ที่ Vercel — ต้องแก้ที่ Vercel", 400);

  let bot: BotInfo | null = null;
  if (p.data.token) {
    const r = await getBotInfo(p.data.token);
    if (!r.bot) return err(`ไลน์ไม่รับโทเคนนี้ — ${r.error || "ตรวจว่าคัดลอกมาครบทั้งบรรทัด"}`, 400);
    bot = r.bot;
  }
  if (p.data.channelId != null || p.data.secret != null) {
    // รวมกับค่าที่บันทึกไว้เดิม (ใส่มาทีละช่องได้) — ครบคู่เมื่อไรลองกับไลน์จริงก่อนบันทึก
    const channelId = p.data.channelId ?? cur.channelId;
    const secret = p.data.secret ?? cur.secret;
    // ไม่ครบคู่ = ตรวจกับไลน์ไม่ได้ → ไม่บันทึก (ความลับแชนแนลผิด = ระบบรับคนทักเข้ามาไม่ได้แบบเงียบ ๆ)
    if (!channelId || !secret) return err("ใส่ทั้ง แชนแนล ID และ ความลับแชนแนล (ระบบจะลองกับไลน์ก่อนบันทึก)", 400);
    const t = await issueStatelessToken(channelId, secret);
    if (!t.token) return err(`แชนแนล ID กับ ความลับแชนแนล คู่นี้ใช้ไม่ได้ — ${t.error || "ตรวจว่าคัดลอกมาครบ"}`, 400);
    if (!bot) bot = (await getBotInfo(t.token)).bot;
  }
  await setLineCreds({ secret: p.data.secret, token: p.data.token, channelId: p.data.channelId }, sb);
  await audit({
    userId: ctx.user.id, action: "LINE_NOTIFY_SECRETS", table: "app_config",
    newValue: { channel_id_set: p.data.channelId != null, secret_set: p.data.secret != null, token_set: p.data.token != null, bot: bot?.basicId ?? null },
  });
  return ok({ saved: true, bot });
});
