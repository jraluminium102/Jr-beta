import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { dbError } from "@/lib/bff/db-error";
import { getClip, saveClip, runClipAction, runClipSet } from "@/lib/clips-server";
import { isIso, type ClipAction, type ClipEvent, type ClipStatus } from "@/lib/clips";

export const dynamic = "force-dynamic";
type Sb = { from: (t: string) => any };
type Params = { params: { id: string } };

const ACTIONS = ["start", "submit", "approve", "revise", "schedule", "post", "hold", "resume", "reopen"] as const;

const actionSchema = z.object({
  action: z.enum(ACTIONS),
  note: z.string().trim().max(4000).optional().nullable(),
  due: z.string().optional().nullable(),
  link: z.string().trim().max(2000).optional().nullable(),
  updated_at: z.string().optional().nullable(),
});

const setSchema = z.object({
  set: z.enum(["todo", "editing", "review", "revise", "approved", "scheduled", "posted", "hold"]),
  note: z.string().trim().max(4000).optional().nullable(),
  due: z.string().optional().nullable(),
  updated_at: z.string().optional().nullable(),
});

const FIELDS = ["title", "brief", "raw_link", "editor", "post_date", "due_date", "owner_note", "draft_link"] as const;
type Field = (typeof FIELDS)[number];
const FIELD_LABEL: Record<Field, string> = {
  title: "ชื่อคลิป", brief: "บรีฟ", raw_link: "ลิงก์ไฟล์ดิบ", editor: "คนตัด", post_date: "วันโพสต์",
  due_date: "กำหนดส่ง", owner_note: "โน้ต", draft_link: "ลิงก์คลิปที่ส่ง",
};
const editSchema = z.object({
  fields: z.object({
    title: z.string().trim().min(1, "ชื่อคลิปว่างไม่ได้").max(200).optional(),
    brief: z.string().trim().max(4000).nullable().optional(),
    raw_link: z.string().trim().max(2000).nullable().optional(),
    editor: z.string().trim().max(40).nullable().optional(),
    post_date: z.string().nullable().optional(),
    due_date: z.string().nullable().optional(),
    owner_note: z.string().trim().max(4000).nullable().optional(),
    draft_link: z.string().trim().max(2000).nullable().optional(),
  }),
  updated_at: z.string().optional().nullable(),
});

// PATCH /api/clips/:id — { action, note?, due?, link? } = กดปุ่มสถานะ · { fields: {...} } = แก้ข้อมูลคลิป
export const PATCH = withRoute(async (req: Request, { params }: Params) => {
  const ctx = await requirePermission("clips", "write");
  const body = await req.json();
  const sb = ctx.supabase as unknown as Sb;
  const by = ctx.profile.full_name?.trim() || "ออฟฟิศ";

  // { set: "approved", note?, due? } = จิ้มเปลี่ยนสถานะตรง ๆ (ข้ามขั้นได้)
  if (body && typeof body === "object" && "set" in body) {
    const b = setSchema.parse(body);
    if (b.due != null && b.due !== "" && !isIso(b.due)) return err("วันที่ไม่ถูกต้อง", 422);
    const res = await runClipSet(sb, params.id, b.set as ClipStatus, { by, note: b.note, due: b.due || null }, b.updated_at);
    return ok(res.clip, res.warn ? { warn: res.warn } : undefined);
  }

  if (body && typeof body === "object" && "action" in body) {
    const b = actionSchema.parse(body);
    if (b.due != null && b.due !== "" && !isIso(b.due)) return err("วันที่ไม่ถูกต้อง", 422);
    const res = await runClipAction(sb, params.id, {
      action: b.action as ClipAction, by, note: b.note, due: b.due || null, link: b.link, claim: false,
    }, b.updated_at);
    return ok(res.clip, res.warn ? { warn: res.warn } : undefined);
  }

  const b = editSchema.parse(body);
  const cur = await getClip(sb, params.id);
  if (b.updated_at && cur.updated_at && Date.parse(b.updated_at) !== Date.parse(cur.updated_at)) {
    return err("คลิปนี้เพิ่งถูกแก้จากอีกเครื่อง — รีเฟรชแล้วลองใหม่", 409);
  }
  const patch: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const k of FIELDS) {
    if (!(k in b.fields)) continue;
    let v = (b.fields as Record<string, unknown>)[k];
    if (typeof v === "string") v = v.trim();
    if (v === "") v = null;
    if ((k === "post_date" || k === "due_date") && v != null && !isIso(v)) return err(`${FIELD_LABEL[k]} ไม่ถูกต้อง`, 422);
    if (k === "title" && v == null) return err("ชื่อคลิปว่างไม่ได้", 422);
    if ((cur as unknown as Record<string, unknown>)[k] === v) continue;
    patch[k] = v;
    changed.push(FIELD_LABEL[k]);
  }
  if (changed.length === 0) return ok(cur);
  const ev: ClipEvent = { at: new Date().toISOString(), by, action: "edit", note: `แก้ ${changed.join(" · ")}` };
  if ("due_date" in patch) ev.due = (patch.due_date as string | null) ?? null;
  patch.history = [...cur.history, ev];
  const clip = await saveClip(sb, cur, patch);
  return ok(clip);
});

// DELETE /api/clips/:id — ลบคลิป (หน้าเว็บถามยืนยันก่อน)
export const DELETE = withRoute(async (_req: Request, { params }: Params) => {
  const ctx = await requirePermission("clips", "write");
  const sb = ctx.supabase as unknown as Sb;
  const { data, error } = await sb.from("clip_jobs").delete().eq("id", params.id).select("id");
  if (error) throw dbError(error);
  if (!data || data.length === 0) return err("ไม่พบคลิปนี้ (อาจถูกลบไปแล้ว)", 404);
  return ok({ id: params.id });
});
