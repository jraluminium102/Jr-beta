import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { svc, matchLine, customerOfJob } from "@/lib/line-server";

export const dynamic = "force-dynamic";

const schema = z.object({
  hint: z.string().trim().max(200).default(""),
  tel: z.string().trim().max(300).default(""),
  customer_id: z.number().int().positive().nullish(),
  /** คิวเคลียร์แบบ: งานเดิมที่เลือก — ใช้หาลูกค้าเพื่อ "โชว์" ไลน์ที่ผูกไว้แล้วเท่านั้น (การผูกใหม่จากฟอร์มยังใช้เบอร์) */
  job_id: z.string().uuid().nullish(),
});

/**
 * POST /api/line/match — หาไลน์ของลูกค้าจากช่อง "ชื่อไลน์ + เบอร์ + ลูกค้าเดิม" ในฟอร์มคิว (อ่านอย่างเดียว ไม่ผูก ไม่ส่งอะไร)
 *   ใช้ POST เพราะมีเบอร์ลูกค้า ไม่ให้ไปค้างอยู่ในที่อยู่ลิงก์
 *   สิทธิ์เดียวกับปุ่มผูก (เห็นข้อความล่าสุดของลูกค้า)
 */
export const POST = withRoute(async (req: Request) => {
  await requirePermission("queue", "write");
  const p = schema.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return err("ข้อมูลไม่ถูกต้อง", 400);
  const sb = svc();
  const customer_id = p.data.customer_id ?? (p.data.job_id ? await customerOfJob(sb, p.data.job_id) : null);
  return ok(await matchLine(sb, { hint: p.data.hint, tel: p.data.tel, customer_id }));
});
