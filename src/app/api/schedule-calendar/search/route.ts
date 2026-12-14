import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok } from "@/lib/bff/response";
import { fetchAllPaged } from "@/lib/supabase/fetch-all";
import { rangeDays } from "@/lib/floor-queue/range.mjs";
import { matchesName, searchKey } from "@/lib/floor-queue/search.mjs";

export const dynamic = "force-dynamic";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = { from: (t: string) => any };

/**
 * GET /api/schedule-calendar/search?q=ชื่อลูกค้า
 *   หาว่าลูกค้าชื่อนี้มีนัด (วัดจริง + คิวงานพื้นที่ลงวันแล้ว) อยู่เดือนไหนบ้าง — ทุกเดือน ไม่ใช่แค่เดือนที่เปิดดู
 *   ใช้กับช่องค้นหาของหน้าปฏิทินนัด (เจ้าของ 11 ธ.ค.69) · อ่านอย่างเดียว · สิทธิ์เดียวกับหน้าปฏิทิน (production read)
 *   คืน { months: [{ ym: "2026-12", days: 5 }] } เรียงเดือนเก่า → ใหม่ · คำค้นสั้นกว่า 2 ตัว = ไม่หา
 *   เกณฑ์ตรงกับที่หน้าปฏิทินโชว์: นัดวัด = PENDING_MEASURE/MEASURED ไม่นับงานยกเลิก · งานพื้น = ถัง scheduled กางทุกวันในช่วง
 */
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("production", "read");
  const sb = ctx.supabase as unknown as Sb;
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
  if (searchKey(q).length < 2) return ok({ months: [] });

  const days = new Set<string>();

  // คิวงานพื้น — select("*") (ห้ามเรียกชื่อ end_date ตรง ๆ · ฐานที่ยังไม่รัน 0176 จะพังทั้ง query)
  const floors = await fetchAllPaged<Record<string, unknown>>((from, to) => sb
    .from("floor_queue_entries")
    .select("*, job:job_id(customer_name)")
    .eq("bucket", "scheduled")
    .not("scheduled_date", "is", null)
    .order("scheduled_date", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to));
  for (const f of floors) {
    const job = f.job as { customer_name?: string } | null;
    const title = (f.customer_name as string) || job?.customer_name || "";
    if (!matchesName(title, q)) continue;
    for (const d of rangeDays(f) as string[]) days.add(d);
  }

  // นัดวัดจริง
  const prods = await fetchAllPaged<Record<string, unknown>>((from, to) => sb
    .from("productions")
    .select("id, status, measure_scheduled, job:job_id(customer_name, status)")
    .in("status", ["PENDING_MEASURE", "MEASURED"])
    .not("measure_scheduled", "is", null)
    .order("measure_scheduled", { ascending: true })
    .order("id", { ascending: true })
    .range(from, to));
  for (const p of prods) {
    const job = p.job as { customer_name?: string; status?: string } | null;
    if (job?.status === "CANCELLED") continue;
    if (!matchesName(job?.customer_name ?? "", q)) continue;
    days.add(String(p.measure_scheduled).slice(0, 10));
  }

  const byMonth = new Map<string, number>();
  for (const d of days) {
    const ym = d.slice(0, 7);
    byMonth.set(ym, (byMonth.get(ym) ?? 0) + 1);
  }
  const months = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([ym, n]) => ({ ym, days: n }));
  return ok({ months });
});
