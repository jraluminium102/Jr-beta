import { getLineCreds, getAccessToken, verifySignature, touchContact, svc } from "@/lib/line-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/line/webhook — ไลน์เรียกมาทุกครั้งที่มีคนทัก/เพิ่มเพื่อน/บล็อก บัญชีทางการของร้าน (0180)
 *   ระบบแค่ "จดว่าใครทักมา" (รหัสไลน์ + ชื่อไลน์) เพื่อให้พนักงานกดผูกกับลูกค้าได้ — ไม่ตอบกลับ ไม่เก็บข้อความ
 *   ไม่มีการล็อกอิน: ยืนยันด้วยลายเซ็นของไลน์ (x-line-signature) เท่านั้น
 */
type Ev = { type?: string; timestamp?: number; source?: { type?: string; userId?: string } };

export async function POST(req: Request) {
  const raw = await req.text();
  const sb = svc();
  const creds = await getLineCreds(sb);
  if (!creds.secret) return new Response("not configured", { status: 503 });
  if (!verifySignature(raw, req.headers.get("x-line-signature"), creds.secret)) {
    return new Response("bad signature", { status: 401 });
  }
  let events: Ev[] = [];
  try {
    const body = JSON.parse(raw) as { events?: Ev[] };
    if (Array.isArray(body.events)) events = body.events;
  } catch { /* เนื้อหาอ่านไม่ออก = ไม่มีอะไรให้จด */ }

  // คนเดียวกันส่งมาหลายข้อความในชุดเดียว = จดครั้งเดียว (ยึดเหตุการณ์ล่าสุด) · ดึงชื่อ/รูปไม่เกิน 8 คนต่อชุด (ไลน์รอคำตอบไม่นาน)
  const latest = new Map<string, Ev>();
  for (const ev of events.slice(0, 500)) {
    const uid = ev?.source?.type === "user" ? ev.source.userId : undefined;
    if (uid) latest.set(uid, ev);   // แชทกลุ่ม/ห้อง ไม่จด
  }
  // โทเคนไว้ดึงชื่อ/รูปไลน์ — ขอครั้งเดียวต่อชุด และเฉพาะเมื่อมีคนที่ต้องดึงชื่อจริง · ออกไม่ได้ก็ยังจดรหัสไลน์ไว้ (ชื่อตามมารอบหน้า)
  let tokP: Promise<string> | null = null;
  const token = () => (tokP ??= getAccessToken(creds, { timeoutMs: 3000 }).then((t) => t.token, () => ""));
  let n = 0;
  for (const [uid, ev] of latest) {
    try {
      await touchContact(sb, token, uid, { follow: ev.type === "unfollow" ? false : true, at: ev.timestamp, noProfile: n >= 8 });
    } catch (e) {
      // ยังไม่รัน 0180 / ฐานข้อมูลสะดุด — ตอบ 200 ต่อไป (ไลน์จะได้ไม่ปิด webhook) แค่จดไม่ได้รอบนี้
      console.error("[line webhook]", e instanceof Error ? e.message : e);
    }
    n++;
  }
  return Response.json({ ok: true });
}

// เปิดลิงก์ในเบราว์เซอร์ = เช็คว่าที่อยู่ถูก (ไม่มีข้อมูลอะไร)
export async function GET() {
  return Response.json({ ok: true, service: "line-webhook" });
}
