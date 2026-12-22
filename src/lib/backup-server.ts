/**
 * สำรองข้อมูลทั้งระบบ — ฝั่งเซิร์ฟเวอร์ (เจ้าของ 22 ธ.ค.69)
 *   อ่านด้วย service role (ข้าม RLS — ต้องได้ครบทุกแถว) → ทุก route ที่เรียกไฟล์นี้ต้องผ่าน requireBackupAdmin() ก่อนเสมอ
 *   ตรรกะล้วนอยู่ที่ src/lib/backup.mjs
 */
import { createServiceClient } from "@/lib/supabase/admin";
import { requirePermission, Http, HttpError, type Ctx } from "@/lib/bff/context";
import { BACKUP_LAST_KEY, mergeTables, tablesFromSpec } from "@/lib/backup.mjs";
import { KNOWN_TABLES } from "@/lib/backup-tables.mjs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = { from: (t: string) => any };
export const backupSvc = () => createServiceClient() as unknown as Sb;

export type BackupColumn = { name: string; type: string; pk: boolean; required: boolean; fk?: string; enum?: string[]; default?: string; max?: number };
export type BackupTable = { name: string; columns: BackupColumn[]; pk: string[] };
export type BackupLast = { at: string; by: string; tables: number; rows: number; bytes: number; file: string };

/** สำรองข้อมูล = แอดมินเท่านั้น (ไฟล์มีข้อมูลลูกค้าทั้งระบบ) */
export async function requireBackupAdmin(): Promise<Ctx> {
  const ctx = await requirePermission("settings", "write");
  if (ctx.role !== "ADMIN") throw Http.forbidden();
  return ctx;
}

/** รายการตาราง + ช่อง จากฐานข้อมูลจริง (ใบอธิบายของ PostgREST) รวมกับรายชื่อจาก migration */
export async function readTables(): Promise<{ tables: BackupTable[]; specOk: boolean }> {
  let fromSpec: BackupTable[] = [];
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!, key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
    const r = await fetch(`${url}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });
    if (r.ok) fromSpec = tablesFromSpec(await r.json()) as BackupTable[];
  } catch (e) { console.warn("[backup] spec:", e instanceof Error ? e.message : e); }
  return { tables: mergeTables(fromSpec, KNOWN_TABLES) as BackupTable[], specOk: fromSpec.length > 0 };
}

const MISSING = new Set(["42P01", "PGRST205", "PGRST106"]);
/**
 * จำนวนแถว · ตารางไม่มีในฐานข้อมูล (migration ยังไม่รัน) = missing · อ่านไม่ได้เพราะเหตุอื่น = โยน error (ห้ามนับเป็น 0)
 *   ใช้ GET ไม่ใช้ HEAD — HEAD ที่พลาดไม่มีเนื้อหาตอบกลับ ไลบรารีเลยคืน "ไม่มี error + นับไม่ได้" แยกไม่ออกว่าตารางไม่มีหรือพัง
 */
export async function countRows(sb: Sb, table: string): Promise<{ rows: number; missing: boolean }> {
  const { count, error } = await sb.from(table).select("*", { count: "exact" }).range(0, 0);
  if (error) {
    if (MISSING.has(String(error.code)) || /does not exist|could not find the table/i.test(String(error.message))) return { rows: 0, missing: true };
    throw new HttpError(500, `นับแถวตาราง ${table} ไม่ได้: ${error.message}`);
  }
  if (typeof count !== "number") throw new HttpError(500, `นับแถวตาราง ${table} ไม่ได้ (ฐานข้อมูลไม่ตอบจำนวน)`);
  return { rows: count, missing: false };
}

/** ไม่เคยสำรอง = null · อ่านไม่ได้ = โยน error (ห้ามตอบว่า "ไม่เคยสำรอง" ทั้งที่แค่อ่านไม่ได้ — แถบเตือนจะขึ้นมั่ว) */
export async function getBackupLast(sb: Sb = backupSvc()): Promise<BackupLast | null> {
  const { data, error } = await sb.from("app_config").select("value").eq("key", BACKUP_LAST_KEY).maybeSingle();
  if (error) throw new HttpError(500, `อ่านวันที่สำรองล่าสุดไม่ได้: ${error.message}`);
  if (!data?.value) return null;
  try {
    const v = typeof data.value === "string" ? JSON.parse(data.value) : data.value;
    return v && typeof v.at === "string" ? (v as BackupLast) : null;
  } catch { return null; }
}
export async function setBackupLast(v: BackupLast, sb: Sb = backupSvc()): Promise<void> {
  const { error } = await sb.from("app_config").upsert({ key: BACKUP_LAST_KEY, value: JSON.stringify(v), updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error(error.message);
}
