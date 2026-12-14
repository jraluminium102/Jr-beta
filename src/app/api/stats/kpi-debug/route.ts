import { requirePermission, HttpError } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok } from "@/lib/bff/response";
import { createServiceClient } from "@/lib/supabase/admin";
import { KPI_BILL_AUDIT_ACTIONS } from "@/lib/stats-kpi";

export const dynamic = "force-dynamic";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = { from: (t: string) => any };

/**
 * GET /api/stats/kpi-debug?job=JR2026-656 — ดูที่มาของ "ยอดขาย KPI" ของงานหนึ่ง (อ่านอย่างเดียว · แอดมิน)
 *   ใบวางบิลของงาน + ประวัติแก้ยอด/ยกเลิกจาก audit + เวลาที่บันทึกเงินมัดจำ · ไม่ส่ง job = จำนวน audit แยก action
 */
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("finance", "read");
  if (ctx.profile?.role !== "ADMIN") throw new HttpError(403, "เฉพาะแอดมิน");
  const sb = createServiceClient() as unknown as Sb;
  const code = new URL(req.url).searchParams.get("job");
  const counts: Record<string, number | string> = {};
  for (const a of KPI_BILL_AUDIT_ACTIONS) {
    const { count, error } = await sb.from("audit_logs").select("id", { count: "exact", head: true }).eq("action", a);
    counts[a] = error ? "ERR " + (error.message ?? "") : count ?? 0;
  }
  { const { count, error } = await sb.from("audit_logs").select("id", { count: "exact", head: true }); counts._all = error ? "ERR " + (error.message ?? "") : count ?? 0; }
  { const { count, error } = await sb.from("quotation_revisions").select("id", { count: "exact", head: true }); counts._quote_revs = error ? "ERR " + (error.message ?? "") : count ?? 0; }
  if (!code) return ok({ counts });
  const { data: job } = await sb.from("jobs").select("id, job_code, deposit_date, deposit_amount, status").eq("job_code", code).maybeSingle();
  if (!job) throw new HttpError(404, "ไม่พบงาน");
  const { data: bills } = await sb.from("billing_notes").select("id, code, status, quotation_id, total, vat_amt, wht_amt, created_at, updated_at").eq("job_id", job.id).order("id");
  const ids = ((bills ?? []) as { id: number }[]).map((b) => String(b.id));
  const { data: audits, error: aErr } = ids.length
    ? await sb.from("audit_logs").select("id, action, table_name, rid:new_value->>_record_id, old_value, created_at").in("action", [...KPI_BILL_AUDIT_ACTIONS]).in("new_value->>_record_id", ids).order("id")
    : { data: [], error: null };
  const { data: deps } = await sb.from("finance_entries").select("id, type, amount, payment_date, is_voided, created_at, billing_installment_id").eq("job_id", job.id).order("created_at");
  const { data: quotes } = await sb.from("quotations").select("id, code, status, total, vat_amt, issue_date, created_at, revision_no").eq("job_id", job.id).order("id");
  const qids = ((quotes ?? []) as { id: number }[]).map((q) => q.id);
  const { data: revs } = qids.length
    ? await sb.from("quotation_revisions").select("id, quotation_id, revision_no, created_at, total:snapshot->total, vat_amt:snapshot->vat_amt").in("quotation_id", qids).order("id")
    : { data: [] };
  return ok({ counts, job, bills, audits, audit_error: aErr?.message ?? null, deposits: deps, quotes, quote_revs: revs });
});
