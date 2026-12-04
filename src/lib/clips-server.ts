import { unstable_noStore as noStore } from "next/cache";
import { createServiceClient } from "@/lib/supabase/admin";
import { HttpError } from "@/lib/bff/context";
import { dbError } from "@/lib/bff/db-error";
import { applyAction, setStatus, thaiToday, addDays, type Clip, type ClipStatus, type ActionInput } from "@/lib/clips";

/**
 * ระบบตัดคลิป ฝั่งเซิร์ฟเวอร์ (0177) — ใช้ร่วมกันระหว่าง API ออฟฟิศ /api/clips และลิงก์ทีมตัด /api/clip-team/<token>
 *   ตรรกะสถานะทั้งหมดอยู่ใน src/lib/clips.ts (ฟังก์ชันล้วน) — ไฟล์นี้แค่อ่าน/เขียนฐานข้อมูล
 */

type Sb = { from: (t: string) => any };
type DbErr = { code?: string; message?: string } | null | undefined;

/** ตาราง clip_jobs ยังไม่มี = ยังไม่ได้รัน 0177 */
export function isMissingTable(e: DbErr): boolean {
  if (!e) return false;
  return e.code === "42P01" || e.code === "PGRST205" || /schema cache|does not exist/i.test(e.message ?? "");
}
export const NEED_MIGRATION_MSG = "ระบบตัดคลิปยังไม่พร้อม — ต้องรันไฟล์ 0177_clip_jobs.sql ก่อน";

/** โทเคนลิงก์ทีมตัด (/clip-team/<token>) — env CLIP_TEAM_TOKEN ถ้ามี ไม่งั้นอ่าน app_config (0177) */
export async function getClipTeamToken(): Promise<string> {
  noStore();
  const env = process.env.CLIP_TEAM_TOKEN;
  if (env && env.length >= 8) return env;
  try {
    const sb = createServiceClient() as unknown as Sb;
    const { data } = await sb.from("app_config").select("value").eq("key", "clip_team_token").maybeSingle();
    const v = (data?.value as string | undefined) ?? "";
    return v.length >= 8 ? v : "";
  } catch {
    return "";
  }
}

/** เทียบโทเคนแบบไม่รั่วเวลา (ยาวไม่เท่า = ไม่ผ่าน) */
export function tokenMatches(given: string, expected: string): boolean {
  if (!expected || !given || given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** แถวจากฐานข้อมูล → Clip (กันค่าแปลก ๆ) */
export function normClip(r: Record<string, unknown>): Clip {
  return {
    ...(r as unknown as Clip),
    clip_no: Number(r.clip_no) || 0,
    revise_count: Number(r.revise_count) || 0,
    history: Array.isArray(r.history) ? (r.history as Clip["history"]) : [],
  };
}

/**
 * รายการคลิป: ทุกตัวที่ยังไม่โพสต์ + โพสต์แล้วไม่เกิน postedDays วัน
 *   คืน { clips, needsMigration } — ยังไม่รัน 0177 ไม่ throw (หน้าเว็บขึ้นกล่องบอกให้รัน)
 */
export async function loadClips(sb: Sb, postedDays = 45): Promise<{ clips: Clip[]; needsMigration: boolean; dbMsg?: string }> {
  // 00:00 เวลาไทย = 17:00Z ของวันก่อน · ใส่ "..." ครอบ (ค่ามี : ในตัวกรอง or ของ PostgREST)
  const since = addDays(thaiToday(), -postedDays - 1) + "T17:00:00Z";
  const { data, error } = await sb.from("clip_jobs").select("*")
    .or(`status.neq.posted,posted_at.gte."${since}"`)
    .order("clip_no", { ascending: false })   // ใหม่ก่อน — ถ้าเกิน 1,000 ตัว ตัวเก่าสุดหลุดแทนตัวใหม่
    .limit(1000);
  if (error) {
    // แนบข้อความจริงจากฐานข้อมูลไว้ด้วย (รันแล้วยังขึ้นกล่องนี้ = ดูสาเหตุจริงได้)
    if (isMissingTable(error)) return { clips: [], needsMigration: true, dbMsg: `${(error as DbErr)?.code ?? ""} ${(error as DbErr)?.message ?? ""}`.trim() };
    throw dbError(error as { code?: string; message: string });
  }
  return { clips: ((data ?? []) as Record<string, unknown>[]).map(normClip), needsMigration: false };
}

/** อ่านคลิปตัวเดียว (ไม่เจอ = 404) */
export async function getClip(sb: Sb, id: string): Promise<Clip> {
  const { data, error } = await sb.from("clip_jobs").select("*").eq("id", id).maybeSingle();
  if (error) {
    if (isMissingTable(error)) throw new HttpError(400, NEED_MIGRATION_MSG);
    throw dbError(error as { code?: string; message: string });
  }
  if (!data) throw new HttpError(404, "ไม่พบคลิปนี้ (อาจถูกลบไปแล้ว — รีเฟรชดูใหม่)");
  return normClip(data as Record<string, unknown>);
}

/**
 * บันทึกแบบกันชนกัน: เขียนได้เฉพาะถ้าแถวยังเป็นเวอร์ชันเดียวกับที่อ่านมา (updated_at เดิม)
 *   มีคนกดอย่างอื่นไปก่อน → 409 ให้รีเฟรช (ไม่ทับงานของอีกคน)
 */
export async function saveClip(sb: Sb, cur: Clip, patch: Record<string, unknown>): Promise<Clip> {
  let q = sb.from("clip_jobs").update(patch).eq("id", cur.id);
  if (cur.updated_at) q = q.eq("updated_at", cur.updated_at);
  const { data, error } = await q.select("*").maybeSingle();
  if (error) throw dbError(error as { code?: string; message: string });
  if (!data) throw new HttpError(409, "คลิปนี้เพิ่งถูกแก้จากอีกเครื่อง — รีเฟรชแล้วลองใหม่");
  return normClip(data as Record<string, unknown>);
}

/** กดปุ่มสถานะ 1 ครั้ง (เริ่มตัด / ส่งตรวจ / ผ่าน / สั่งแก้ ฯลฯ) */
export async function runClipAction(sb: Sb, id: string, input: ActionInput, seenUpdatedAt?: string | null): Promise<{ clip: Clip; warn?: string }> {
  const cur = await getClip(sb, id);
  // หน้าจอเห็นเวอร์ชันเก่า (อีกคนกดไปแล้ว) → ไม่ให้กดทับ
  if (seenUpdatedAt && cur.updated_at && seenUpdatedAt !== cur.updated_at && !sameInstant(seenUpdatedAt, cur.updated_at)) {
    throw new HttpError(409, "คลิปนี้เพิ่งถูกแก้จากอีกเครื่อง — รีเฟรชแล้วลองใหม่");
  }
  const res = applyAction(cur, input, new Date().toISOString(), thaiToday());
  if (res.error || !res.patch) throw new HttpError(422, res.error ?? "บันทึกไม่ได้");
  const clip = await saveClip(sb, cur, res.patch as Record<string, unknown>);
  return { clip, warn: res.warn };
}

/** เจ้าของจิ้มเปลี่ยนสถานะตรง ๆ (ข้ามขั้นได้) */
export async function runClipSet(sb: Sb, id: string, to: ClipStatus, input: { by: string; note?: string | null; due?: string | null }, seenUpdatedAt?: string | null): Promise<{ clip: Clip; warn?: string }> {
  const cur = await getClip(sb, id);
  if (seenUpdatedAt && cur.updated_at && !sameInstant(seenUpdatedAt, cur.updated_at)) {
    throw new HttpError(409, "คลิปนี้เพิ่งถูกแก้จากอีกเครื่อง — รีเฟรชแล้วลองใหม่");
  }
  const res = setStatus(cur, to, input, new Date().toISOString(), thaiToday());
  if (res.error || !res.patch) throw new HttpError(422, res.error ?? "บันทึกไม่ได้");
  const clip = await saveClip(sb, cur, res.patch as Record<string, unknown>);
  return { clip, warn: res.warn };
}

function sameInstant(a: string, b: string): boolean {
  const x = Date.parse(a), y = Date.parse(b);
  return Number.isFinite(x) && x === y;
}
