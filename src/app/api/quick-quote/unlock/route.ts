import { cookies } from "next/headers";
import { getQuotePin, pinToken, safeEqual, pinGuardLocked, pinGuardBump, QQ_COOKIE, QQ_COOKIE_MAX_AGE } from "@/lib/quick-quote/pin";

export const dynamic = "force-dynamic";

/**
 * POST /api/quick-quote/unlock  { pin }  → ตั้งคุกกี้ให้เครื่องนี้เข้าหน้า /quote ได้ (ถ้ารหัสถูก)
 *   public route (ไม่ต้องล็อกอิน) · คุกกี้เก็บ "ลายเซ็นของรหัส" (httpOnly) — เปลี่ยนรหัสที่หน้าตั้งค่า = ทุกเครื่องหลุดเอง
 * DELETE → ลบคุกกี้ (ออกจากเครื่องนี้)
 *
 * กันเดารหัส 2 ชั้น:
 *   ① ต่อเครื่องที่ยิงมา (นับในหน่วยความจำ · นับ "ทุกครั้งที่ลอง" ก่อนทำอย่างอื่น — ยิงพร้อมกันหลายร้อยครั้งก็ผ่านได้แค่ MAX_TRY)
 *   ② รวมทุกเครื่อง (นับใส่ผิดในฐานข้อมูล — เซิร์ฟเวอร์มีหลายตัว ชั้น ① อย่างเดียวรั่วได้)
 */
const WINDOW_MS = 10 * 60_000, MAX_TRY = 8;
const tries = new Map<string, { n: number; at: number }>();
function clientKey(req: Request): string {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
}
const tooMany = () => Response.json({ error: "ใส่รหัสผิดหลายครั้ง — รอ 10 นาทีแล้วลองใหม่" }, { status: 429 });

export async function POST(req: Request) {
  // ① นับก่อน await ใด ๆ (กันยิงขนานแล้วลอดด่าน)
  const who = clientKey(req), now = Date.now();
  const prev = tries.get(who);
  const cur = prev && now - prev.at <= WINDOW_MS ? { n: prev.n + 1, at: prev.at } : { n: 1, at: now };
  tries.set(who, cur);
  if (tries.size > 5000) tries.clear();   // กันโตไม่จำกัด
  if (cur.n > MAX_TRY) return tooMany();

  const expected = await getQuotePin();
  if (!expected) {
    return Response.json({ error: "ยังไม่ได้ตั้งรหัสผ่าน — ให้เจ้าของตั้งที่หน้า ตั้งค่า ของเว็บหลักก่อน" }, { status: 503 });
  }
  // ② รวมทุกเครื่อง
  if (await pinGuardLocked()) return tooMany();

  let pin = "";
  try {
    const body = await req.json();
    pin = String(body?.pin ?? "").trim();
  } catch {
    return Response.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  }
  if (!pin || !safeEqual(pin, expected)) {
    await pinGuardBump();
    await new Promise((r) => setTimeout(r, 400)); // หน่วงกันเดา
    return Response.json({ error: "รหัสผ่านไม่ถูกต้อง" }, { status: 401 });
  }
  tries.delete(who);
  cookies().set(QQ_COOKIE, pinToken(expected), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production",
    path: "/", maxAge: QQ_COOKIE_MAX_AGE,
  });
  return Response.json({ ok: true });
}

export async function DELETE() {
  cookies().set(QQ_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return Response.json({ ok: true });
}
