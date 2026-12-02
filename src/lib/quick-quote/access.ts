import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getQuotePin, pinToken, safeEqual, QQ_COOKIE } from "./pin";

/**
 * ใครเข้าหน้าคิดราคาของเซลล์ (/quote) ได้
 *   "pin"   = เครื่องนี้ใส่รหัสถูกแล้ว (คุกกี้ลายเซ็นตรงกับรหัสปัจจุบัน — เปลี่ยนรหัสแล้วหลุดเอง)
 *   "login" = ล็อกอินเว็บหลักอยู่ (บัญชียังเปิดใช้) → ไม่ต้องใส่รหัส (เจ้าของ/ออฟฟิศเปิดลิงก์แล้วใช้ได้เลย)
 *   null    = ยังไม่ผ่าน → โชว์หน้าใส่รหัส
 */
export async function salesAccess(): Promise<"pin" | "login" | null> {
  try {
    const token = cookies().get(QQ_COOKIE)?.value ?? "";
    if (token) {
      const pin = await getQuotePin();
      if (pin && safeEqual(token, pinToken(pin))) return "pin";
    }
  } catch { /* อ่านคุกกี้ไม่ได้ = ถือว่ายังไม่ผ่าน */ }
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase as any).from("profiles").select("*").eq("id", user.id).maybeSingle();
    if (data && data.is_active !== false) return "login";
  } catch { /* ไม่ได้ล็อกอิน */ }
  return null;
}
