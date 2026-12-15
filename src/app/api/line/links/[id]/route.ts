import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { svc, addAutoDeny } from "@/lib/line-server";

export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// DELETE /api/line/links/[id] — เลิกผูกไลน์กับลูกค้า (ลบเฉพาะการผูก · รายชื่อคนที่ทักมายังอยู่ ผูกใหม่ได้)
export const DELETE = withRoute(async (_req: Request, { params }: { params: { id: string } }) => {
  const ctx = await requirePermission("queue", "write");
  if (!UUID_RE.test(params.id)) return err("รหัสไม่ถูกต้อง", 400);
  const sb = svc();
  const { data: row, error: rErr } = await sb.from("line_links").select("id, line_user_id, label, phone_key, customer_id").eq("id", params.id).maybeSingle();
  if (rErr) return err(rErr.message, 400);
  if (!row) return err("ไม่พบการผูกนี้ (อาจถูกยกเลิกไปแล้ว)", 404);
  // คนกดเลิกผูก = ระบบห้ามผูกคู่นี้กลับเอง (คนกดผูกเองใหม่ได้เสมอ) — จำ "ก่อน" ลบ: จำไม่ได้ = ยังไม่ลบ (ไม่งั้นระบบผูกกลับทันที)
  try { await addAutoDeny(sb, row); } catch { return err("เลิกผูกไม่สำเร็จ (บันทึกไม่ได้ชั่วคราว) — ลองอีกครั้ง", 500); }
  const { data, error } = await sb.from("line_links").delete().eq("id", params.id).select("id, line_user_id, label");
  if (error) return err(error.message, 400);
  if (!data?.length) return err("ไม่พบการผูกนี้ (อาจถูกยกเลิกไปแล้ว)", 404);
  await audit({ userId: ctx.user.id, action: "LINE_UNLINK", table: "line_links", recordId: params.id, oldValue: { label: data[0].label } });
  return ok({ deleted: true });
});
