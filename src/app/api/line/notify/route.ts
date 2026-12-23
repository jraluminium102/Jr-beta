import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { can } from "@/lib/rbac";
import { buildOverview, getNotifyConfig, setNotifyConfig, getLineCreds, hasSendCreds, PUBLIC_WEBHOOK_URL, svc, isMissingTable, NEED_MIGRATION_MSG } from "@/lib/line-server";
import { TEMPLATE_MAX } from "@/lib/line-notify";

export const dynamic = "force-dynamic";

// GET /api/line/notify — ภาพรวมหน้า "แจ้งเตือนไลน์": สถานะการเชื่อมต่อ · ค่าตั้ง · นัด 7 วันข้างหน้า + ผูกไลน์แล้วหรือยัง · ประวัติการส่ง
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "read");
  const data = await buildOverview(7);
  return ok({
    ...data,
    webhookUrl: PUBLIC_WEBHOOK_URL,
    canAdmin: can(ctx.role, "settings", "write"),
    canLink: can(ctx.role, "queue", "write"),
  });
});

const tpl = z.string().trim().min(1, "ข้อความว่างไม่ได้").max(TEMPLATE_MAX, `ข้อความยาวเกิน ${TEMPLATE_MAX} ตัวอักษร`);
const schema = z.object({
  mode: z.enum(["OFF", "TEST", "LIVE"]).optional(),
  kinds: z.object({ ASSESS: z.boolean(), CLEAR: z.boolean(), SHOWROOM: z.boolean(), MEASURE: z.boolean(), INSTALL: z.boolean() }).partial().optional(),
  include_pending: z.boolean().optional(),
  auto_link_phone: z.boolean().optional(),
  templates: z.object({ ASSESS: tpl, CLEAR: tpl, SHOWROOM: tpl, MEASURE: tpl, INSTALL: tpl }).partial().optional(),
  test_user_id: z.string().trim().max(64).optional(),
});

// POST /api/line/notify — แก้ค่าตั้ง (เปิด/ปิด/ทดสอบ · ข้อความ · ผู้ทดสอบ) — แอดมินเท่านั้น
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("settings", "write");
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err(p.error.errors[0].message, 400);
  const sb = svc();
  const cur = await getNotifyConfig(sb);
  const next = {
    ...cur,
    ...(p.data.mode ? { mode: p.data.mode } : {}),
    ...(p.data.include_pending != null ? { include_pending: p.data.include_pending } : {}),
    ...(p.data.auto_link_phone != null ? { auto_link_phone: p.data.auto_link_phone } : {}),
    ...(p.data.test_user_id != null ? { test_user_id: p.data.test_user_id } : {}),
    kinds: { ...cur.kinds, ...(p.data.kinds ?? {}) },
    templates: { ...cur.templates, ...(p.data.templates ?? {}) },
  };

  if (next.test_user_id && next.test_user_id !== cur.test_user_id) {
    const { data, error } = await sb.from("line_contacts").select("line_user_id").eq("line_user_id", next.test_user_id).maybeSingle();
    if (error) return err(isMissingTable(error) ? NEED_MIGRATION_MSG : error.message, 400);
    if (!data) return err("ไม่พบไลน์ที่เลือกเป็นผู้ทดสอบ", 400);
  }
  if (next.mode !== "OFF" && next.mode !== cur.mode) {
    const creds = await getLineCreds(sb);
    if (!hasSendCreds(creds) || !creds.secret) return err("ยังไม่ได้ใส่ค่าเชื่อมต่อไลน์ — เปิดใช้ไม่ได้", 400);
    if (next.mode === "TEST" && !next.test_user_id) return err("เลือกไลน์ผู้ทดสอบก่อน แล้วค่อยเปิดโหมดทดสอบ", 400);
  }

  const saved = await setNotifyConfig(next, sb);
  await audit({
    userId: ctx.user.id, action: "LINE_NOTIFY_CONFIG", table: "app_config",
    oldValue: { mode: cur.mode, kinds: cur.kinds, include_pending: cur.include_pending, auto_link_phone: cur.auto_link_phone },
    newValue: { mode: saved.mode, kinds: saved.kinds, include_pending: saved.include_pending, auto_link_phone: saved.auto_link_phone, templates_changed: JSON.stringify(cur.templates) !== JSON.stringify(saved.templates) },
  });
  return ok({ config: saved });
});
