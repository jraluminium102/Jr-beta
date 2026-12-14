import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok } from "@/lib/bff/response";
import { normalizePhone } from "@/lib/phone";
import { isPhotoQueue } from "@/lib/photo-queue";

export const dynamic = "force-dynamic";

// GET /api/jobs/search?q=<text>
// GET /api/jobs/search?customer_id=<N>  → งานทั้งหมดของลูกค้า เรียงล่าสุดก่อน
// ค้นงานด้วยชื่อลูกค้า หรือเบอร์โทร (รองรับมีขีด/ไม่มีขีด)
// ใช้สำหรับหน้าคิวงาน "เคลียร์แบบ" — เลือกงานเดิมที่จะผูก
// และ "ลูกค้าเก่าหน้างานเดิม" — auto-load งานล่าสุดของลูกค้า
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("jobs", "read");

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  const customerIdRaw = url.searchParams.get("customer_id");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = ctx.supabase as unknown as { from: (t: string) => any };

  // customer_id filter: ดึงงานทั้งหมดของลูกค้านั้น เรียงล่าสุดก่อน
  if (customerIdRaw) {
    const customerId = Number(customerIdRaw);
    if (!Number.isFinite(customerId) || customerId <= 0) {
      return ok<JobSearchResult[]>([]);
    }
    const { data, error } = await sb
      .from("jobs")
      .select("id, job_code, customer_id, customer_name, customer_tel, design_state, status, current_stage, customer_area, queue_entry_id")
      .eq("customer_id", customerId)
      .neq("status", "CANCELLED")
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) throw new Error(error.message);
    return ok<JobSearchResult[]>(await withSiteAddress(sb, (data ?? []) as JobRow[]));
  }

  if (!q) {
    return ok<JobSearchResult[]>([]);
  }

  // ค้นชื่อ ilike หรือ เบอร์ ilike ทั้ง raw และ digits-only
  const qDigits = normalizePhone(q);

  // build or filter: ค้นชื่อ + เบอร์ raw + เบอร์ digits
  // customer_tel อาจเก็บแบบมีขีดหรือไม่มีขีด — ค้นทั้งคู่
  const orParts: string[] = [
    `customer_name.ilike.%${q}%`,
    `customer_tel.ilike.%${q}%`,
  ];
  if (qDigits && qDigits !== q) {
    orParts.push(`customer_tel.ilike.%${qDigits}%`);
  }

  const { data, error } = await sb
    .from("jobs")
    .select("id, job_code, customer_id, customer_name, customer_tel, design_state, status, current_stage, customer_area, queue_entry_id")
    .neq("status", "CANCELLED")
    .or(orParts.join(","))
    .order("assess_date", { ascending: false })
    .limit(20);

  if (error) throw new Error(error.message);

  return ok<JobSearchResult[]>(await withSiteAddress(sb, (data ?? []) as JobRow[]));
});

// ที่อยู่หน้างานจริงของแต่ละงาน = ที่อยู่ในคิวประเมินที่สร้างงานนั้น (เจ้าของ 14 ธ.ค.69)
//   jobs.customer_area ของบางงานเป็นชื่อโซน ("กรุงเทพ-กลาง") หรือที่อยู่ทะเบียนลูกค้า ไม่ใช่หน้างาน
//   → รายการไซต์ในฟอร์มคิวโชว์ที่อยู่หนึ่ง แต่กดเลือกแล้วฟอร์มเติมอีกที่อยู่หนึ่ง (เหมือน "เด้ง")
//   ลำดับเดียวกับ /api/jobs/[id]/site-info: คิวตาม queue_entry_id ของงาน → คิวที่ชี้กลับมางาน (job_id) ล่าสุด
//   หาไม่ได้/คิวรีพลาด = site_address null (ฝั่งหน้าเว็บใช้ customer_area แทน) — ไม่ทำให้ค้นงานพัง
type JobRow = JobSearchResult & { queue_entry_id?: string | null };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function withSiteAddress(sb: { from: (t: string) => any }, rows: JobRow[]): Promise<JobSearchResult[]> {
  const site = new Map<string, string>();
  if (rows.length) {
    try {
      const QS = "id, job_id, address, job_type, created_at";
      const qeToJob = new Map<string, string>();
      for (const r of rows) if (r.queue_entry_id) qeToJob.set(r.queue_entry_id, r.id);
      const [byId, byJob] = await Promise.all([
        qeToJob.size
          ? sb.from("queue_entries").select(QS).in("id", Array.from(qeToJob.keys()))
          : Promise.resolve({ data: [] }),
        sb.from("queue_entries").select(QS).in("job_id", rows.map((r) => r.id)).order("created_at", { ascending: false }),
      ]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      type Q = Record<string, any>;
      for (const q of ((byId?.data ?? []) as Q[])) {
        const jid = qeToJob.get(q.id);
        const a = String(q.address ?? "").trim();
        if (jid && a && !site.has(jid)) site.set(jid, a);
      }
      for (const q of ((byJob?.data ?? []) as Q[])) {
        if (isPhotoQueue(q)) continue;   // คิวถ่ายผลงาน ไม่ใช่คิวที่สร้างงาน
        const a = String(q.address ?? "").trim();
        if (q.job_id && a && !site.has(q.job_id)) site.set(q.job_id, a);
      }
    } catch { /* best-effort */ }
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return rows.map(({ queue_entry_id: _qe, ...r }) => ({ ...r, site_address: site.get(r.id) ?? null }));
}

export type JobSearchResult = {
  id: string;
  job_code: string | null;
  customer_id?: number | null;   // ลูกค้าของงาน (ฟอร์มคิวถ่ายผลงานใช้ผูกประวัติ)
  customer_name: string;
  customer_tel: string | null;
  design_state: string;
  status: string;
  current_stage: number;
  customer_area: string | null;
  site_address?: string | null;  // ที่อยู่หน้างานจริง (จากคิวประเมินของงาน) · null = ไม่มีคิวผูก ใช้ customer_area
};
