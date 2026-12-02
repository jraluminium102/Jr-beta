import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { getQuotePinInfo, setQuotePin, QUOTE_PIN_RE } from "@/lib/quick-quote/pin";

// GET /api/settings/quote-pin → รหัสผ่านหน้าคิดราคาของเซลล์ (/quote) ปัจจุบัน — เจ้าของลืมรหัส เปิดดูได้ที่หน้าตั้งค่า (2 ธ.ค.69)
//   ต้องมีสิทธิ์ "เขียน" ตั้งค่า (ADMIN) ถึงจะเห็นตัวรหัส
export const GET = withRoute(async () => {
  await requirePermission("settings", "write");
  const info = await getQuotePinInfo();
  return ok({ pin: info.pin, source: info.source });
});

const Schema = z.object({ pin: z.string().trim().regex(QUOTE_PIN_RE, "รหัสต้องเป็นตัวอักษรอังกฤษ/ตัวเลข 6–32 ตัว (ไม่มีเว้นวรรค)") });

// POST /api/settings/quote-pin { pin } → เปลี่ยนรหัส (ทุกเครื่องที่เคยใส่รหัสเก่าจะต้องใส่ใหม่)
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("settings", "write");
  const p = Schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err(p.error.errors[0].message, 400);
  const before = await getQuotePinInfo();
  if (before.source === "env") return err("รหัสนี้ถูกตั้งไว้ที่ระบบโฮสต์ (Vercel) เปลี่ยนจากหน้านี้ไม่ได้", 409);
  try {
    await setQuotePin(p.data.pin);
  } catch (e) {
    return err(e instanceof Error ? e.message : "บันทึกรหัสไม่สำเร็จ", 500);
  }
  // ไม่เก็บตัวรหัสลง audit log — บันทึกแค่ว่ามีการเปลี่ยน
  await audit({ userId: ctx.user.id, action: "SET_QUOTE_PIN", table: "app_config", newValue: { changed: true } });
  return ok({ pin: p.data.pin, source: "db" as const });
});
