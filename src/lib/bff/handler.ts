import { ZodError } from "zod";
import { err } from "./response";
import { HttpError } from "./context";
import { createServiceClient } from "@/lib/supabase/admin";

// ครอบ route handler: แปลง error เป็น response shape เดียวกันทั้งระบบ
export function withRoute<Args extends unknown[]>(
  fn: (...args: Args) => Promise<Response>
) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof HttpError) return err(e.message, e.status);
      if (e instanceof ZodError) return err("Validation failed", 422, e.flatten());
      console.error("[BFF]", e);
      return err("Internal error", 500);
    }
  };
}

const AUDIT_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// audit log helper (best-effort, ไม่ block response)
export async function audit(entry: {
  jobId?: string | null;
  userId: string | null;   // null = ช่างผ่านลิงก์ (ไม่มี user) → ดูว่าใครทำได้จาก new_value.by
  action: string;
  table: string;
  recordId?: string;
  oldValue?: unknown;
  newValue?: unknown;
}) {
  try {
    const svc = createServiceClient();
    // ⚠ คอลัมน์ record_id เป็น uuid — เลขเอกสารที่ไม่ใช่ uuid (ใบวางบิล/ใบเสร็จ/ใบเสนอ = เลขรัน · รายงานภาษี = เดือน) ใส่ไม่ได้
    //   เดิมส่งเลขนั้นเข้า record_id ตรง ๆ → insert ล้ม (invalid uuid) แล้ว audit หายเงียบทั้งแถว (เจอ 10 ธ.ค.69: audit ใบวางบิล 0 แถว)
    //   แก้: ไม่ใช่ uuid → record_id = null แล้วเก็บเลขไว้ที่ new_value._record_id แทน
    const rid = entry.recordId == null || entry.recordId === "" ? null : String(entry.recordId);
    const ridIsUuid = !!rid && AUDIT_UUID_RE.test(rid);
    let newValue: unknown = entry.newValue ?? null;
    if (rid && !ridIsUuid) {
      newValue = newValue && typeof newValue === "object" && !Array.isArray(newValue)
        ? { ...(newValue as Record<string, unknown>), _record_id: rid }
        : { _record_id: rid, ...(newValue == null ? {} : { value: newValue }) };
    }
    const { error } = await svc.from("audit_logs").insert({
      job_id: entry.jobId ?? null,
      user_id: entry.userId || null,   // "" → null (uuid ว่างจะ insert ไม่ผ่าน แล้ว audit หายเงียบ)
      action: entry.action,
      table_name: entry.table,
      record_id: ridIsUuid ? rid : null,
      old_value: (entry.oldValue ?? null) as never,
      new_value: newValue as never,
    } as never);
    if (error) console.error("[audit] insert failed", entry.action, error.message);
  } catch (e) {
    console.error("[audit]", e);
  }
}
