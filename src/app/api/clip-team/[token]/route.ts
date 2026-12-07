import { z } from "zod";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { createServiceClient } from "@/lib/supabase/admin";
import { getClipTeamToken, tokenMatches, loadClips, runClipAction, NEED_MIGRATION_MSG } from "@/lib/clips-server";
import { EDITOR_ACTIONS, CLIP_EDITORS_DEFAULT, isReviewer, inEditorView, thaiToday, type Clip, type ClipAction } from "@/lib/clips";

/**
 * ลิงก์ทีมตัด (ไม่ต้องล็อกอิน) — /clip-team/<token>
 *   คนตัดดูงานของตัวเอง + กดได้แค่ "เริ่มตัด" กับ "ส่งตรวจ" (ผ่าน/สั่งแก้/ลบ = ออฟฟิศเท่านั้น)
 *   ไม่ส่งโน้ตเจ้าของ/ผู้สร้าง ออกไป
 */
export const dynamic = "force-dynamic";
type Sb = { from: (t: string) => any };
type Params = { params: { token: string } };

async function gate(token: string) {
  const expected = await getClipTeamToken();
  return tokenMatches(token, expected);
}

function forTeam(c: Clip) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { owner_note, ...rest } = c as Clip & { created_by?: unknown };
  delete (rest as { created_by?: unknown }).created_by;
  // ประวัติ (ชื่อจริงคนในออฟฟิศ · การแก้ข้อมูล) ไม่ต้องใช้ในหน้าทีมตัด — ไม่ส่งออกไป
  return { ...rest, history: [] };
}

export const GET = withRoute(async (_req: Request, { params }: Params) => {
  if (!(await gate(params.token))) return err("ลิงก์นี้ใช้ไม่ได้แล้ว — ขอลิงก์ใหม่จากออฟฟิศ", 404);
  const sb = createServiceClient() as unknown as Sb;
  const { clips, needsMigration } = await loadClips(sb, 7);
  if (needsMigration) return err(NEED_MIGRATION_MSG, 503);
  // ส่งเฉพาะคลิปที่ยังเป็นงานของคนตัด — ผ่านแล้ว/โพสต์แล้ว จบงานคนตัดแล้ว ไม่ต้องขึ้นหน้านี้ (เจ้าของ 7 ธ.ค.69)
  return ok({ clips: clips.filter((c) => inEditorView(c.status)).map(forTeam), today: thaiToday() });
});

const actSchema = z.object({
  id: z.string().uuid(),
  action: z.string(),
  by: z.string().trim().min(1, "เลือกชื่อตัวเองก่อน").max(40),
  link: z.string().trim().max(2000).optional().nullable(),
  note: z.string().trim().max(2000).optional().nullable(),
  updated_at: z.string().optional().nullable(),
});

export const POST = withRoute(async (req: Request, { params }: Params) => {
  if (!(await gate(params.token))) return err("ลิงก์นี้ใช้ไม่ได้แล้ว — ขอลิงก์ใหม่จากออฟฟิศ", 404);
  const b = actSchema.parse(await req.json());
  if (!EDITOR_ACTIONS.includes(b.action as ClipAction)) return err("ปุ่มนี้ออฟฟิศเป็นคนกด", 403);
  const sb = createServiceClient() as unknown as Sb;
  // ชื่อคนกดต้องเป็นคนตัดที่ระบบรู้จัก (เบนซ์ · เวฟ · ชื่อที่ออฟฟิศเคยใส่ในคลิป) — กันชื่อมั่วกลายเป็น "คนตัด" ใหม่บนกระดาน
  const { data: eds } = await sb.from("clip_jobs").select("editor").not("editor", "is", null).limit(1000);
  const known = new Set([...CLIP_EDITORS_DEFAULT, ...((eds ?? []) as { editor: string | null }[]).map((r) => (r.editor ?? "").trim()).filter(Boolean)]);
  // คนดูแลคลิป (นาว) ไม่ใช่คนตัด — กดเริ่มตัด/ส่งตรวจในลิงก์นี้ไม่ได้
  if (isReviewer(b.by)) return err("ชื่อนี้เป็นคนตรวจ/ลงโพสต์ ไม่ใช่คนตัด — ใช้หน้าระบบตัดคลิปในเว็บออฟฟิศ", 422);
  if (!known.has(b.by)) return err("ไม่รู้จักชื่อนี้ — กดเลือกชื่อตัวเองจากปุ่มด้านบน (ชื่อใหม่ให้ออฟฟิศใส่ในคลิปก่อน)", 422);
  const res = await runClipAction(sb, b.id, { action: b.action as ClipAction, by: b.by, link: b.link, note: b.note }, b.updated_at);
  return ok(forTeam(res.clip));
});
