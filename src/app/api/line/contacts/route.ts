import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { svc, isMissingTable, NEED_MIGRATION_MSG } from "@/lib/line-server";

export const dynamic = "force-dynamic";

// GET /api/line/contacts?q= — คนที่ทักไลน์ร้านเข้ามา (ล่าสุดก่อน) สำหรับกดผูกกับลูกค้า
export const GET = withRoute(async (req: Request) => {
  await requirePermission("queue", "read");
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  let query = svc().from("line_contacts")
    .select("line_user_id, display_name, picture_url, following, last_seen_at")
    .order("last_seen_at", { ascending: false }).limit(60);
  if (q) query = query.ilike("display_name", `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`);
  const { data, error } = await query;
  if (error) return err(isMissingTable(error) ? NEED_MIGRATION_MSG : error.message, 400);
  return ok({ contacts: data ?? [] });
});
