import { z } from "zod";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok } from "@/lib/bff/response";
import { BACKUP_REMIND_DAYS, backupDue } from "@/lib/backup.mjs";
import { backupSvc, countRows, getBackupLast, readTables, requireBackupAdmin, setBackupLast, type BackupTable } from "@/lib/backup-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/backup            — รายการตาราง + จำนวนแถว + สำรองครั้งล่าสุด (แอดมินเท่านั้น)
// GET /api/backup?status=1   — เฉพาะ "ถึงรอบสำรองหรือยัง" (ใช้กับแถบเตือน · เบา ไม่นับแถว)
export const GET = withRoute(async (req: Request) => {
  await requireBackupAdmin();
  const sb = backupSvc();
  const last = await getBackupLast(sb);
  const due = backupDue(last?.at ?? null, Date.now());
  const base = { last, remind_days: BACKUP_REMIND_DAYS, ...due };
  if (new URL(req.url).searchParams.get("status")) return ok(base);

  const { tables, specOk } = await readTables();
  const out: (BackupTable & { rows: number; missing: boolean })[] = [];
  // นับทีละ 8 ตาราง (ไม่ยิงพร้อมกันทั้งหมด)
  for (let i = 0; i < tables.length; i += 8) {
    const part = await Promise.all(tables.slice(i, i + 8).map(async (t) => ({ ...t, ...(await countRows(sb, t.name)) })));
    out.push(...part);
  }
  return ok({ ...base, tables: out, spec_ok: specOk });
});

const doneSchema = z.object({
  tables: z.number().int().min(1).max(5000),
  rows: z.number().int().min(0),
  bytes: z.number().int().min(1),
  file: z.string().min(1).max(120),
});

// POST /api/backup — จดว่าสำรองเสร็จและเก็บไฟล์แล้ว (รีเซ็ตรอบเตือน) · หน้าเว็บเรียกตอนคนกด "เก็บไฟล์เรียบร้อยแล้ว" เท่านั้น
export const POST = withRoute(async (req: Request) => {
  const ctx = await requireBackupAdmin();
  const b = doneSchema.parse(await req.json());
  const last = { at: new Date().toISOString(), by: String(ctx.profile.full_name ?? "").trim() || "แอดมิน", ...b };
  await setBackupLast(last);
  await audit({ userId: ctx.user.id, action: "BACKUP_EXPORT", table: "app_config", newValue: { tables: b.tables, rows: b.rows, bytes: b.bytes, file: b.file } });
  return ok({ last, remind_days: BACKUP_REMIND_DAYS, ...backupDue(last.at, Date.now()) });
});
