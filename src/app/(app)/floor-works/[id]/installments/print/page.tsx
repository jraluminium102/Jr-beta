import Link from "next/link";
import { netTotal } from "@/lib/floor-calc/engine.mjs";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { baht } from "@/lib/money";
import Icon from "@/components/Icon";
import FloorInstallmentSheet from "@/components/floor/FloorInstallmentSheet";
import PrintButton from "@/app/(app)/billing-notes/[id]/print/PrintButton";

export const dynamic = "force-dynamic";

/**
 * ใบเบิกงวดงานพื้น — ลอกโครงจากใบจริงของช่างเพยาว์ (คุณพิทยารัตน์ Rev03)
 *   หัวเรื่อง → มัดจำ/งวด (แต่ละงวดมีลิสต์รายการงาน) → งวดสุดท้าย → บัญชีรับเงิน → ลายเซ็น 2 ฝั่ง
 */
export default async function FloorInstallmentPrintPage({ params }: { params: { id: string } }) {
  const profile = await getProfile();
  if (!profile) notFound();

  const supabase = createClient();
  const { data } = await supabase
    .from("floor_quotations")
    .select("*, floor_installments(*)")
    .eq("id", params.id)
    .single();
  if (!data) notFound();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q = data as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rows = ((q.floor_installments ?? []) as any[]).slice().sort((a, b) => a.seq - b.seq);
  const contractor = q.contractor ?? {};
  const revLabel = q.rev > 0 ? ` (Rev${String(q.rev).padStart(2, "0")})` : "";
  const sum = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const quoteTotal = netTotal(q.total, q.discount); // ยอดใบเสนอ = หลังหักส่วนลด (เดิมเทียบก่อนส่วนลด → เตือนงวดไม่ตรงผิด ๆ)
  const diff = Math.round((quoteTotal - sum + Number.EPSILON) * 100) / 100;

  return (
    <div className="min-h-dvh bg-gray-100 print:bg-white">
      <div className="no-print sticky top-0 z-10 bg-white border-b px-4 py-3 flex items-center justify-between gap-3">
        <Link href={`/floor-works/${q.id}/installments`} className="press inline-flex items-center gap-1.5 text-sm text-ink-2">
          <Icon name="arrowLeft" size={16} /> กลับ
        </Link>
        <PrintButton />
      </div>

      {/* เตือนเจ้าหน้าที่ — ไม่พิมพ์ลงเอกสาร */}
      {Math.abs(diff) >= 0.01 && (
        <div className="no-print mx-auto mt-3 max-w-[210mm] rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <b>⚠ ผลรวมงวดไม่ตรงใบเสนอ</b> — ใบเสนอ {baht(quoteTotal)} · รวมงวด {baht(sum)} · ต่าง {baht(diff)}
        </div>
      )}

      <FloorInstallmentSheet
        customerName={q.customer_snapshot?.name ?? ""} revLabel={revLabel}
        rows={rows} contractor={contractor} date={q.issue_date}
      />
    </div>
  );
}
