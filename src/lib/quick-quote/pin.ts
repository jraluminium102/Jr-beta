import { createHmac, timingSafeEqual } from "node:crypto";
import { unstable_noStore as noStore } from "next/cache";
import { createServiceClient } from "@/lib/supabase/admin";

/**
 * รหัสผ่านหน้าคิดราคาของเซลล์ (/quote · public · เซลล์ใส่ครั้งเดียว เครื่องจำไว้)
 * ลำดับ: env QUICK_QUOTE_PIN → app_config key=quote_pin → "" (ยังไม่ตั้ง = ล็อกไว้)
 * เจ้าของดู/เปลี่ยนรหัสได้เองที่หน้า ตั้งค่า (2 ธ.ค.69 "จำ Pin ไม่ได้") — ไม่ต้องแตะฐานข้อมูล
 */
const CONFIG_KEY = "quote_pin";
/** คุกกี้ที่บอกว่าเครื่องนี้ใส่รหัสถูกแล้ว — เก็บ "ลายเซ็นของรหัส" ไม่ใช่ตัวรหัส · เปลี่ยนรหัส = ทุกเครื่องหลุดเอง */
export const QQ_COOKIE = "qq_auth";
export const QQ_COOKIE_MAX_AGE = 60 * 60 * 24 * 180; // 180 วัน

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = { from: (t: string) => any };

export type QuotePinInfo = { pin: string; source: "env" | "db" | "none" };

export async function getQuotePinInfo(): Promise<QuotePinInfo> {
  noStore(); // ห้ามแคช — เปลี่ยนรหัสแล้วต้องมีผลทันที
  const env = process.env.QUICK_QUOTE_PIN;
  if (env && env.length >= 3) return { pin: env, source: "env" };
  try {
    const sb = createServiceClient() as unknown as Sb;
    const { data } = await sb.from("app_config").select("value").eq("key", CONFIG_KEY).maybeSingle();
    const v = String((data?.value as string | undefined) ?? "");
    return v.length >= 3 ? { pin: v, source: "db" } : { pin: "", source: "none" };
  } catch {
    return { pin: "", source: "none" };
  }
}

export async function getQuotePin(): Promise<string> {
  return (await getQuotePinInfo()).pin;
}

/** รหัสที่ยอมให้ตั้ง: 6–32 ตัว ตัวอักษรอังกฤษ/ตัวเลข/ขีด (พิมพ์ง่ายบนมือถือ ไม่มีเว้นวรรค · สั้นกว่านี้เดาง่ายเกิน) */
export const QUOTE_PIN_RE = /^[A-Za-z0-9_-]{6,32}$/;

export async function setQuotePin(pin: string): Promise<void> {
  if (!QUOTE_PIN_RE.test(pin)) throw new Error("รหัสต้องเป็นตัวอักษรอังกฤษ/ตัวเลข 6–32 ตัว");
  const sb = createServiceClient() as unknown as Sb;
  const { error } = await sb.from("app_config").upsert({ key: CONFIG_KEY, value: pin, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw new Error("บันทึกรหัสไม่สำเร็จ");
}

// ── ตัวกันเดารหัส (รวมทุกเครื่อง) ──
//   นับ "ใส่ผิด" รวมกันในฐานข้อมูล (app_config) — เซิร์ฟเวอร์มีหลายตัว นับในหน่วยความจำอย่างเดียวไม่พอ
//   ผิดรวมเกิน GUARD_MAX ครั้งใน 10 นาที = พักการใส่รหัสทุกเครื่อง 10 นาที (เครื่องที่เข้าไว้แล้วใช้ต่อได้ปกติ)
const GUARD_KEY = "quote_pin_guard";
const GUARD_WINDOW_MS = 10 * 60_000;
const GUARD_MAX = 40;
async function readGuard(sb: Sb): Promise<{ n: number; at: number }> {
  const { data } = await sb.from("app_config").select("value").eq("key", GUARD_KEY).maybeSingle();
  try {
    const g = JSON.parse(String(data?.value ?? "")) as { n?: number; at?: number };
    const n = Number(g?.n) || 0, at = Number(g?.at) || 0;
    return Date.now() - at < GUARD_WINDOW_MS ? { n, at } : { n: 0, at: 0 };
  } catch { return { n: 0, at: 0 }; }
}
/** ตอนนี้ถูกพักการใส่รหัสอยู่ไหม (อ่านไม่ได้ = ไม่พัก — ตัวเทียบรหัสยังทำงานตามปกติ) */
export async function pinGuardLocked(): Promise<boolean> {
  noStore();
  try { return (await readGuard(createServiceClient() as unknown as Sb)).n >= GUARD_MAX; } catch { return false; }
}
/** นับใส่ผิด 1 ครั้ง */
export async function pinGuardBump(): Promise<void> {
  try {
    const sb = createServiceClient() as unknown as Sb;
    const g = await readGuard(sb);
    const next = { n: g.n + 1, at: g.at || Date.now() };
    await sb.from("app_config").upsert({ key: GUARD_KEY, value: JSON.stringify(next), updated_at: new Date().toISOString() }, { onConflict: "key" });
  } catch { /* นับไม่ได้ก็ไม่ให้ล้มทั้งคำขอ */ }
}

/** ลายเซ็นของรหัส (ใส่ในคุกกี้) — ผูกกับกุญแจฝั่งเซิร์ฟเวอร์ เดาจากรหัสอย่างเดียวไม่ได้ */
export function pinToken(pin: string): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.QUICK_QUOTE_PIN || "jr-quick-quote";
  return createHmac("sha256", key).update(`qq:${pin}`).digest("hex");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
