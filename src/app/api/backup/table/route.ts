import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { redactRows, safeTableName } from "@/lib/backup.mjs";
import { backupSvc, countRows, requireBackupAdmin } from "@/lib/backup-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** คำตอบของ Vercel ใหญ่ได้ราว 4.5MB — เกินนี้ให้หน้าเว็บขอหน้าเล็กลง (ไม่ปล่อยให้พังกลางทาง) */
const MAX_BYTES = 3_500_000;

// GET /api/backup/table?name=<ตาราง>&limit=<≤1000>&order=<ช่อง,ช่อง>&after=<ค่ารหัสหลักแถวสุดท้ายของหน้าก่อน> | &from=<แถวเริ่ม>
//   อ่านทีละหน้า เรียงตามรหัสหลัก · แอดมินเท่านั้น · อ่านอย่างเดียว
//   รหัสหลักช่องเดียว → ไล่ต่อจากค่าล่าสุด (after) — มีคนเพิ่ม/ลบแถวระหว่างสำรองก็ไม่ข้ามแถว ไม่ซ้ำแถว
//   รหัสหลักหลายช่อง/ไม่มี → นับตำแหน่ง (from)
// GET /api/backup/table?name=<ตาราง>&count=1 — จำนวนแถวตอนนี้ (ใช้ตรวจหลังอ่านจบ)
export const GET = withRoute(async (req: Request) => {
  await requireBackupAdmin();
  const p = new URL(req.url).searchParams;
  const name = String(p.get("name") ?? "");
  if (!safeTableName(name)) return err("ชื่อตารางไม่ถูกต้อง", 422);
  const sb = backupSvc();
  if (p.get("count")) return ok(await countRows(sb, name));

  const from = Math.max(0, Math.floor(Number(p.get("from") ?? 0)) || 0);
  const limit = Math.min(1000, Math.max(1, Math.floor(Number(p.get("limit") ?? 1000)) || 1000));
  const order = String(p.get("order") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  // ต้องมีช่องให้เรียงเสมอ — อ่านทีละหน้าโดยไม่เรียง ฐานข้อมูลไม่รับประกันลำดับ แถวอาจซ้ำ/หายโดยจำนวนยังตรง
  if (!order.length || order.some((c) => !safeTableName(c)) || order.length > 6) return err("ช่องที่ใช้เรียงไม่ถูกต้อง", 422);
  const after = p.get("after");
  if (after != null && order.length !== 1) return err("after ใช้ได้กับการเรียงช่องเดียว", 422);

  let q = sb.from(name).select("*");
  for (const c of order) q = q.order(c, { ascending: true });
  if (after != null) q = q.gt(order[0], after);
  const { data, error } = await (after != null || (order.length === 1 && from === 0) ? q.limit(limit) : q.range(from, from + limit - 1));
  if (error) return err(`อ่านตาราง ${name} ไม่ได้: ${error.message}`, 500);

  const { rows, redacted } = redactRows(name, (data ?? []) as Record<string, unknown>[]);
  if (limit > 1 && Buffer.byteLength(JSON.stringify(rows), "utf8") > MAX_BYTES) return err("too_big", 413);
  return ok(rows, { redacted, limit });
});
