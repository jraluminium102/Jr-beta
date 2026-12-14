import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok } from "@/lib/bff/response";
import { isPhotoQueue } from "@/lib/photo-queue";
import { dbError } from "@/lib/bff/db-error";

export const dynamic = "force-dynamic";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = { from: (t: string) => any };

export type SiteInfo = {
  customer_name: string;
  tel: string | null;
  address: string | null;
  location_url: string | null;
  lat: number | null;
  lng: number | null;
  line_contact: string | null;
  contact_channel: string;
};

// GET /api/jobs/[id]/site-info
// คืนข้อมูลไซต์จากงานเดิม เพื่อ auto-fill ฟอร์มคิว "ลูกค้าเก่า หน้างานเดิม"
// ลำดับ fallback: queue_entry เดิม → job → customer
export const GET = withRoute(async (_req: Request, { params }: { params: { id: string } }) => {
  const ctx = await requirePermission("jobs", "read");
  const sb = ctx.supabase as unknown as Sb;

  // โหลด job
  const { data: job, error: jobErr } = await sb
    .from("jobs")
    .select("customer_name, customer_tel, customer_area, customer_id, queue_entry_id")
    .eq("id", params.id)
    .maybeSingle();

  if (jobErr) throw dbError(jobErr);
  if (!job) {
    const { err: errFn } = await import("@/lib/bff/response");
    return errFn("ไม่พบงานนี้", 404);
  }

  const j = job as {
    customer_name: string;
    customer_tel: string | null;
    customer_area: string | null;
    customer_id: number | null;
    queue_entry_id: string | null;
  };

  const QF = "id, job_id, tel, address, location_url, lat, lng, line_contact, contact_channel, created_at, job_type";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Q = Record<string, any>;

  // โหลดพร้อมกัน: ลูกค้า (phone match + fallback) · คิวของงานนี้ · จำนวนงานของลูกค้า
  //   คิวของงานนี้ = queue_entry_id ของงาน หรือคิวที่ชี้กลับมางานนี้ (queue.job_id — งานเก่าบางตัว queue_entry_id ว่าง/ไม่ตรง)
  const [custRes, linkRes, backRes, cntRes] = await Promise.all([
    j.customer_id
      ? sb.from("customers").select("address, line_id, phone").eq("id", j.customer_id).maybeSingle()
      : Promise.resolve({ data: null }),
    j.queue_entry_id
      ? sb.from("queue_entries").select(QF).eq("id", j.queue_entry_id).maybeSingle()
      : Promise.resolve({ data: null }),
    sb.from("queue_entries").select(QF).eq("job_id", params.id).order("created_at", { ascending: false }).limit(10),
    j.customer_id
      ? sb.from("jobs").select("id", { count: "exact", head: true }).eq("customer_id", j.customer_id)
      : Promise.resolve({ count: 1 }),
  ]);
  let custAddress: string | null = null;
  let custLineId: string | null = null;
  let custPhone: string | null = null;
  if (custRes?.data) {
    const c = custRes.data as { address: string | null; line_id: string | null; phone: string | null };
    custAddress = c.address;
    custLineId = c.line_id;
    custPhone = c.phone;
  }
  const linked: Q | null = ((linkRes?.data ?? null) as Q | null) ?? (((backRes?.data ?? []) as Q[]).find((q) => !isPhotoQueue(q)) ?? null);   // คิวถ่ายผลงานไม่ใช่คิวที่สร้างงาน
  const custJobCount = Number((cntRes as { count?: number | null })?.count ?? 1);

  // คิวที่จับด้วยเบอร์ของลูกค้า (กันงาน import ไม่ลิงก์คิว)
  const phoneSrc = custPhone ?? j.customer_tel;
  const cdigits = String(phoneSrc ?? "").replace(/[^0-9]/g, "");
  const phoneCandidates = Array.from(new Set([phoneSrc, cdigits].filter((v) => v && v !== ""))) as string[];
  let byPhone: Q[] = [];
  if (phoneCandidates.length) {
    const { data } = await sb.from("queue_entries").select(QF).in("tel", phoneCandidates).order("created_at", { ascending: false });
    byPhone = ((data ?? []) as Q[]).filter((q) => !isPhotoQueue(q));   // คิวถ่ายผลงาน (27 พ.ย.69) ไม่นับ
  }
  // (14 ธ.ค.69) คิวที่จับด้วยเบอร์ = ลูกค้าคนเดียวกัน แต่อาจเป็น "คนละหน้างาน"
  //   เดิม: ลูกค้าหลายหน้างาน กดเลือกไซต์ไหน ที่อยู่/แผนที่ก็เด้งเป็นของคิวล่าสุดเสมอ (เจ้าของแจ้ง "เลือกหน้างานแล้วเด้ง")
  //   ลูกค้ามีงานเดียว → ใช้คิวตามเบอร์ได้ทุกใบ (ไม่มีไซต์อื่นให้ปน — พฤติกรรมเดิม)
  //   ลูกค้ามีหลายงาน → ที่อยู่/แผนที่ ใช้เฉพาะคิวของงานนี้ · ไม่มี = ใช้ที่อยู่ของตัวงาน (ไม่ยืมของไซต์อื่น) · เบอร์/ไลน์ยังใช้ร่วมได้ (ของลูกค้า)
  const sitePhone = custJobCount > 1 ? byPhone.filter((q) => q.job_id === params.id) : byPhone;

  // เลือกค่าต่อ field: คิวของงานนี้ก่อน → แล้วค่อยคิวที่จับด้วยเบอร์ (ล่าสุด)
  const pickFrom = (list: Q[], k: string) => {
    if (linked && linked[k] != null && linked[k] !== "") return linked[k];
    const f = list.find((q) => q[k] != null && q[k] !== "");
    return f ? f[k] : null;
  };
  const pick = (k: string) => pickFrom(byPhone, k);       // ข้อมูลติดต่อ (ของลูกค้า)
  const pickSite = (k: string) => pickFrom(sitePhone, k); // ข้อมูลไซต์ (ของงานนี้)
  const locSrc: Q | null =
    linked && linked.location_url ? linked : sitePhone.find((q) => q.location_url) ?? null;

  // fallback chain
  const tel = pick("tel") ?? j.customer_tel ?? custPhone;
  const address = pickSite("address") ?? j.customer_area ?? custAddress;
  const location_url = locSrc?.location_url ?? null;
  const lat = locSrc?.lat ?? null;
  const lng = locSrc?.lng ?? null;
  const line_contact = pick("line_contact") ?? custLineId;
  const contact_channel = pick("contact_channel") ?? "LINE";

  return ok<SiteInfo>({
    customer_name: j.customer_name,
    tel,
    address,
    location_url,
    lat,
    lng,
    line_contact,
    contact_channel,
  });
});
