// ตัวเลือก "ชื่อที่ขึ้นหัวใบปะหน้า / แบบช่าง" (เจ้าของ 4 ธ.ค.69 "ใบปะหน้า + ชื่อแบบ มีแก้ไขได้ หรือให้เราเลือกได้ว่าจะเอาชื่อไหน นิติบุคคล/บุคคลธรรมดา")
//   1) ชื่อลูกค้า (คนจริง · jobs.customer_name) — ค่าเริ่มต้นเสมอ (กฎ: ผลิต/ติดตั้งใช้ชื่อคนจริง)
//   2) นามออกบิลที่ต่างจากชื่อลูกค้า (เช่น บริษัท) จากใบเสนอ / ใบวางบิล ของงานนี้ — customer_snapshot.name ต่อใบ
//   อ่านอย่างเดียว ไม่แตะชื่อในงาน/ทะเบียน/เอกสาร (กฎเหล็ก ชื่อลูกค้า ≠ นามออกบิล)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySb = { from: (t: string) => any };

export type NameOption = { name: string; label: string };

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const keyOf = (v: string) => v.replace(/\s+/g, "").toLowerCase();

export async function jobNameOptions(sb: AnySb, jobId: string, customerName: string): Promise<NameOption[]> {
  const out: NameOption[] = [];
  const seen = new Set<string>();
  const add = (name: string, label: string) => {
    const n = clean(name); if (!n) return;
    const k = keyOf(n); if (seen.has(k)) return;
    seen.add(k); out.push({ name: n, label });
  };
  add(customerName, "ชื่อลูกค้า (บุคคลธรรมดา)");
  // พังเงียบได้ (ตัวเลือกเสริม) — อ่านไม่ได้ก็เหลือแค่ชื่อลูกค้า
  try {
    const [q, b] = await Promise.all([
      sb.from("quotations").select("code, customer_snapshot, created_at").eq("job_id", jobId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(20),
      sb.from("billing_notes").select("code, customer_snapshot, created_at").eq("job_id", jobId).neq("status", "cancelled").order("created_at", { ascending: false }).limit(20),
    ]);
    for (const r of ((b?.data ?? []) as { code?: string; customer_snapshot?: { name?: string } | null }[])) add(r.customer_snapshot?.name ?? "", `นามออกบิล (ใบวางบิล ${r.code ?? ""})`.replace(" )", ")"));
    for (const r of ((q?.data ?? []) as { code?: string; customer_snapshot?: { name?: string } | null }[])) add(r.customer_snapshot?.name ?? "", `นามออกบิล (ใบเสนอ ${r.code ?? ""})`.replace(" )", ")"));
  } catch { /* ignore */ }
  return out;
}
