import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, created, err } from "@/lib/bff/response";
import { dbError } from "@/lib/bff/db-error";
import { loadClips, isMissingTable, NEED_MIGRATION_MSG, normClip } from "@/lib/clips-server";
import { newClipDefaults, thaiToday, isIso, type ClipEvent } from "@/lib/clips";

export const dynamic = "force-dynamic";
type Sb = { from: (t: string) => any };

// GET /api/clips — กระดานคลิป (ยังไม่โพสต์ทั้งหมด + โพสต์แล้ว 45 วันล่าสุด)
export const GET = withRoute(async () => {
  const ctx = await requirePermission("clips", "read");
  const { clips, needsMigration, dbMsg } = await loadClips(ctx.supabase as unknown as Sb);
  return ok({ clips, today: thaiToday(), needsMigration, dbMsg });
});

const linkOrEmpty = z.string().trim().max(2000).optional().nullable();
const createSchema = z.object({
  title: z.string().trim().min(1, "ใส่ชื่อคลิปก่อน").max(200),
  brief: z.string().trim().max(4000).optional().nullable(),
  raw_link: linkOrEmpty,
  editor: z.string().trim().max(40).optional().nullable(),
  post_date: z.string().optional().nullable(),
  due_date: z.string().optional().nullable(),
  owner_note: z.string().trim().max(4000).optional().nullable(),
});

// POST /api/clips — สั่งคลิปใหม่ (กำหนดส่งร่างแรกตั้งต้น = +2 วันทำการ)
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("clips", "write");
  const b = createSchema.parse(await req.json());
  const today = thaiToday();
  const def = newClipDefaults(today);
  const due = b.due_date ? b.due_date : def.due_date;
  if (!isIso(due)) return err("วันที่ต้องส่งไม่ถูกต้อง", 422);
  if (b.post_date && !isIso(b.post_date)) return err("วันโพสต์ไม่ถูกต้อง", 422);
  const by = ctx.profile.full_name?.trim() || "ออฟฟิศ";
  const ev: ClipEvent = { at: new Date().toISOString(), by, action: "create", due };
  const row = {
    title: b.title,
    brief: b.brief || null,
    raw_link: b.raw_link || null,
    editor: b.editor || null,
    post_date: b.post_date || null,
    owner_note: b.owner_note || null,
    status: def.status,
    ordered_at: def.ordered_at,
    due_date: due,
    history: [ev],
    created_by: ctx.user.id,
  };
  const sb = ctx.supabase as unknown as Sb;
  const { data, error } = await sb.from("clip_jobs").insert(row).select("*").single();
  if (error) {
    if (isMissingTable(error)) return err(NEED_MIGRATION_MSG, 400);
    throw dbError(error);
  }
  return created(normClip(data as Record<string, unknown>));
});
