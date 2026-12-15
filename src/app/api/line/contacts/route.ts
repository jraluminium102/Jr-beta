import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { svc, isMissingTable, contactsQuery, NEED_MIGRATION_MSG } from "@/lib/line-server";
import type { LineContact } from "@/lib/line-notify";
import { can } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * GET /api/line/contacts?q= — คนที่ทักไลน์ร้านเข้ามา (ล่าสุดก่อน) สำหรับกดผูกกับลูกค้า
 *   ค้นได้ 3 ทาง: ชื่อไลน์ (ที่ลูกค้าตั้งเอง) · เบอร์โทรที่เขาพิมพ์มาในแชท · คำในข้อความล่าสุด (0181)
 *   ไลน์ไม่ส่ง "ชื่อที่ร้านตั้งให้ลูกค้าในแชท" ออกมา จึงค้นด้วยชื่อนั้นไม่ได้
 *   ยังไม่รัน 0181 = ค้นได้แค่ชื่อไลน์ (extra: false)
 */
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "read");
  // เบอร์ที่ลูกค้าพิมพ์มา + ข้อความล่าสุด = ให้เฉพาะคนที่ผูกไลน์ได้ (สิทธิ์เดียวกับปุ่มผูก) · คนดูอย่างเดียวได้แค่ชื่อ/รูปเหมือนเดิม
  const canLink = can(ctx.role, "queue", "write");
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  const sb = svc();
  const like = `%${q.replace(/[%_\\]/g, (c) => "\\" + c)}%`;
  const base = (cols: string) => sb.from("line_contacts").select(cols).order("last_seen_at", { ascending: false }).limit(60);

  const byName = await contactsQuery((cols) => (q ? base(cols).ilike("display_name", like) : base(cols)));
  if (byName.error) return err(isMissingTable(byName.error) ? NEED_MIGRATION_MSG : byName.error.message ?? "อ่านรายชื่อไม่ได้", 400);
  const out = new Map<string, LineContact>();
  const add = (rows: LineContact[] | null) => { for (const c of rows ?? []) if (!out.has(c.line_user_id)) out.set(c.line_user_id, c); };

  if (q && byName.extra && canLink) {
    // เบอร์: พิมพ์เลขมา ≥ 4 ตัว (มีขีด/เว้นวรรคได้) → หาในเบอร์ที่ลูกค้าพิมพ์มาในแชท · เจอจากเบอร์ขึ้นก่อน
    const digits = q.replace(/[๐-๙]/g, (c) => String("๐๑๒๓๔๕๖๗๘๙".indexOf(c))).replace(/\D/g, "");
    const numeric = digits.length >= 4 && /^[\d\s\-+()๐-๙]+$/.test(q);
    const [byPhone, byText] = await Promise.all([
      numeric ? base("line_user_id, display_name, picture_url, following, last_seen_at, phones, last_text, last_text_at").ilike("phones", `%${digits}%`) : Promise.resolve({ data: [], error: null }),
      base("line_user_id, display_name, picture_url, following, last_seen_at, phones, last_text, last_text_at").ilike("last_text", like),
    ]);
    if (!byPhone.error) add(byPhone.data as LineContact[]);
    add(byName.data);
    if (!byText.error) add(byText.data as LineContact[]);
  } else add(byName.data);

  const rows = [...out.values()].slice(0, 80);
  if (!canLink) return ok({ contacts: rows.map(({ phones: _p, last_text: _t, last_text_at: _a, ...c }) => c), extra: false });
  return ok({ contacts: rows, extra: byName.extra });
});
