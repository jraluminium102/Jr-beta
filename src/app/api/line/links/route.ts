import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { svc, isMissingTable, isLineUserId, NEED_MIGRATION_MSG } from "@/lib/line-server";

export const dynamic = "force-dynamic";

const schema = z.object({
  line_user_id: z.string().trim(),
  phone_key: z.string().trim().regex(/^0\d{8,9}$/, "เบอร์โทรใช้ผูกไม่ได้").nullish(),
  customer_id: z.number().int().positive().nullish(),
  label: z.string().trim().max(200).nullish(),
});

// POST /api/line/links — ผูก "ไลน์คนนี้ = ลูกค้าคนนี้" (ด้วยเบอร์แรก และ/หรือ รหัสลูกค้า) · ผูกซ้ำ = ได้ของเดิมคืน
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "write");
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err(p.error.errors[0].message, 400);
  const b = p.data;
  if (!isLineUserId(b.line_user_id)) return err("รหัสไลน์ไม่ถูกต้อง", 400);
  if (!b.phone_key && !b.customer_id) return err("นัดนี้ไม่มีเบอร์โทรและไม่ได้ผูกลูกค้าในทะเบียน — ผูกไลน์ไม่ได้ ใส่เบอร์โทรก่อน", 400);

  const sb = svc();
  const { data: c, error: cErr } = await sb.from("line_contacts").select("line_user_id, display_name").eq("line_user_id", b.line_user_id).maybeSingle();
  if (cErr) return err(isMissingTable(cErr) ? NEED_MIGRATION_MSG : cErr.message, 400);
  if (!c) return err("ไม่พบไลน์นี้ในรายชื่อคนที่ทักเข้ามา", 404);

  if (b.customer_id) {
    const { data: cust, error: custErr } = await sb.from("customers").select("id").eq("id", b.customer_id).maybeSingle();
    if (custErr) return err(custErr.message, 400);
    if (!cust) return err("ไม่พบลูกค้ารายนี้ในทะเบียน (อาจถูกรวมกับรายอื่นแล้ว) — โหลดหน้าใหม่แล้วลองอีกครั้ง", 400);
  }

  const row = {
    line_user_id: b.line_user_id, phone_key: b.phone_key || null, customer_id: b.customer_id ?? null,
    label: b.label || null, created_by: ctx.user.id, created_by_name: ctx.profile.full_name?.trim() || null,
  };
  const { data, error } = await sb.from("line_links").insert(row).select("id").single();
  if (error) {
    if (error.code !== "23505") return err(error.message, 400);
    return ok({ id: null, existed: true });   // ผูกคู่นี้ไว้แล้ว
  }
  await audit({ userId: ctx.user.id, action: "LINE_LINK", table: "line_links", recordId: data.id, newValue: { to: c.display_name, label: row.label, by_phone: !!row.phone_key, customer_id: row.customer_id } });
  return ok({ id: data.id as string, existed: false });
});
