import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getProfile, canWrite } from "@/lib/auth";
import { can } from "@/lib/rbac";
import { Card, Badge } from "@/components/ui";
import Icon from "@/components/Icon";
import { baht, receiptRegrossFix } from "@/lib/money";
import { ddmy } from "@/lib/format";
import VoidReceiptButton from "./VoidReceiptButton";
import EditReceiptDateButton from "./EditReceiptDateButton";
import EditReceiptAmountsButton from "./EditReceiptAmountsButton";
import ReissueReceiptButton from "./ReissueReceiptButton";
import { EditDocHeaderModal } from "@/components/finance/EditDocHeaderModal";
import type { Receipt } from "@/lib/types";

export const dynamic = "force-dynamic";

const PAYMENT_LABEL: Record<string, string> = {
  transfer: "โอนเงิน", cash: "เงินสด", cheque: "เช็ค",
};

type ReceiptWithVoid = Receipt & {
  is_voided?: boolean;
  void_reason?: string | null;
  voided_at?: string | null;
};

export default async function ReceiptDetail({ params }: { params: { id: string } }) {
  const profile = await getProfile();
  const supabase = createClient();
  const { data } = await supabase
    .from("receipts")
    .select("*")
    .eq("id", params.id)
    .single();
  if (!data) notFound();

  const rc = data as ReceiptWithVoid;
  const c = rc.customer_snapshot;
  // ยอดแยก = snapshot ณ วันออก (0095) · ใบเก่า base_amt=null → fallback amount − vat_amt (ใบเก่า wht=0 จึงตรง)
  const rcAny = rc as ReceiptWithVoid & { base_amt?: number | null; wht_amt?: number | null; wht_rate?: number | null };
  const rcBase = rcAny.base_amt != null ? Number(rcAny.base_amt) : rc.amount - rc.vat_amt;
  const rcWht = Number(rcAny.wht_amt) || 0;
  const rcWhtRate = Number(rcAny.wht_rate) || 0;
  const rcGross = Math.round((rcBase + rc.vat_amt) * 100) / 100;
  const writable = canWrite(profile?.role);

  // ดึงรหัสใบวางบิลอ้างอิง (ถ้ามี)
  let refCode: string | null = null;
  if (rc.billing_note_id) {
    const { data: bn } = await supabase.from("billing_notes").select("code").eq("id", rc.billing_note_id).single();
    refCode = bn?.code ?? null;
  }

  // ยอดบนใบเสร็จ "เกินเงินที่รับของงวด" (คิดย้อนขึ้นผิดตอนติ๊กหัก ณ ที่จ่าย · บั๊กก่อน 10 ธ.ค.69) → แถบเตือน + ปุ่มออกใหม่แทน
  //   ตรวจเฉพาะใบที่มีหัก + ผูกใบวางบิล (ใบส่วนใหญ่ไม่เข้า = ไม่มี query เพิ่ม) · อ่านอะไรไม่ได้ = ไม่ขึ้นแถบ (ไม่เดา)
  let fixWith: ReturnType<typeof receiptRegrossFix> = null;
  let fixNo: ReturnType<typeof receiptRegrossFix> = null;
  let settledAmt = 0;
  if (!rc.is_voided && rc.billing_note_id && rcWht > 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sbAny = supabase as any;
    const { data: bnW } = await sbAny.from("billing_notes").select("wht_rate").eq("id", rc.billing_note_id).maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const instId = (rc as any).installment_id;
    const { data: instW } = instId ? await sbAny.from("billing_installments").select("*").eq("id", instId).maybeSingle() : { data: null };
    const { data: feW, error: feErr } = await sbAny.from("finance_entries").select("amount").eq("receipt_id", rc.id).eq("is_voided", false);
    if (bnW && !feErr && (!instId || instW) && (feW ?? []).length <= 1) {
      settledAmt = (feW ?? []).length === 1 ? Number(feW[0].amount) || 0 : Number(rc.amount) || 0;
      fixWith = receiptRegrossFix(rcAny, bnW, instW, settledAmt);
      fixNo = fixWith ? receiptRegrossFix(rcAny, bnW, instW, settledAmt, 0) : null;
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <Link href="/receipts" aria-label="ย้อนกลับ" className="press glass-soft w-9 h-9 rounded-xl inline-flex items-center justify-center text-brand-dark">
            <Icon name="arrowLeft" size={18} />
          </Link>
          <h1 className="text-xl font-bold text-brand-dark font-mono">{rc.code}</h1>
          {rc.is_voided ? (
            <Badge tone="red" dot>ยกเลิกแล้ว</Badge>
          ) : (
            <Badge tone="emerald" dot>{PAYMENT_LABEL[rc.payment_method] ?? rc.payment_method}</Badge>
          )}
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link href={`/receipts/${rc.id}/print`} className="press inline-flex items-center gap-1.5 glass-soft rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-dark">
            <Icon name="printer" size={16} /> พิมพ์ / PDF
          </Link>
          {writable && !rc.is_voided && (
            <EditReceiptAmountsButton receiptId={rc.id} base={rcBase} vatRate={Number(rc.vat_rate) || 0} vatAmt={Number(rc.vat_amt) || 0} whtRate={rcWhtRate} whtAmt={rcWht} />
          )}
          {writable && !rc.is_voided && (
            <EditDocHeaderModal endpoint={`/api/receipts/${rc.id}/header`} snapshot={c} requireReason />
          )}
          {writable && !rc.is_voided && (
            <VoidReceiptButton receiptId={rc.id} />
          )}
        </div>
      </div>

      {fixWith && fixNo && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl px-5 py-3 text-sm text-amber-900 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <b>ยอดบนใบเสร็จนี้ไม่ตรงใบวางบิล</b> — รวมทั้งสิ้นบนใบ {baht(rcGross)} บาท แต่ยอดที่รับของงวดนี้ {baht(settledAmt)} บาท
            <div className="text-xs text-amber-800 mt-0.5">กดออกใหม่ ระบบจะยกเลิกใบนี้แล้วออกใบใหม่ให้ยอดตรง · เงินที่รับไว้ไม่เปลี่ยน</div>
          </div>
          {profile && can(profile.role, "finance", "void") && (
            <ReissueReceiptButton receiptId={rc.id} code={rc.code}
              old={{ base_amt: rcBase, vat_rate: Number(rc.vat_rate) || 0, vat_amt: Number(rc.vat_amt) || 0, wht_rate: rcWhtRate, wht_amt: rcWht, net: Number(rc.net) || 0 }}
              withWht={fixWith} noWht={fixNo} />
          )}
        </div>
      )}

      {rc.is_voided && (
        <div className="bg-red-50 border border-red-200 rounded-2xl px-5 py-3 text-sm text-red-800">
          <b>ใบเสร็จนี้ถูกยกเลิกแล้ว</b>
          {rc.void_reason && <span className="ml-2 text-red-600">— {rc.void_reason}</span>}
          {rc.voided_at && <div className="text-xs text-red-500 mt-0.5">เมื่อ {new Date(rc.voided_at).toLocaleString("th-TH")}</div>}
        </div>
      )}

      <Card className="p-6">
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <div>
            <div className="text-xs font-medium text-ink-3 mb-1">ลูกค้า</div>
            <div className="font-semibold">{c.name}</div>
            <div className="text-ink-2">{c.job}</div>
            <div className="text-xs text-ink-3 mt-1">{c.address}</div>
            {c.tax_id && <div className="text-xs text-ink-3">เลขผู้เสียภาษี: {c.tax_id}</div>}
          </div>
          <div className="sm:text-right">
            <div className="text-xs text-ink-3 inline-flex items-center gap-1 sm:justify-end">
              วันที่ออก: <b className="text-ink">{ddmy(rc.issue_date)}</b>
              {writable && !rc.is_voided && (
                <EditReceiptDateButton receiptId={rc.id} currentDate={rc.issue_date} currentCode={rc.code} />
              )}
            </div>
            <div className="text-xs text-ink-3">อ้างอิงใบวางบิล: {refCode ? <b className="text-ink font-mono">{refCode}</b> : "—"}</div>
            <div className="text-xs text-ink-3">วิธีชำระ: {PAYMENT_LABEL[rc.payment_method] ?? rc.payment_method}</div>
            <div className="text-xs text-ink-3">ผู้ติดต่อ: {c.contact_person || "—"} · โทร {c.phone || "—"}</div>
          </div>
        </div>

        <div className="flex justify-end mt-5">
          <table className="text-sm">
            <tbody>
              <tr><td className="pr-8 py-0.5 text-ink-3 tabular-nums">ฐานภาษี (ก่อน VAT)</td><td className="text-right tabular-nums">{baht(rcBase)}</td></tr>
              <tr><td className="pr-8 py-0.5 text-ink-3">VAT {rc.vat_rate}%</td><td className="text-right tabular-nums">{baht(rc.vat_amt)}</td></tr>
              <tr className="font-bold text-brand-dark text-lg"><td className="pr-8 py-1 border-t">จำนวนเงินรวมทั้งสิ้น</td><td className="text-right border-t tabular-nums">{baht(rcGross)} บาท</td></tr>
              {rcWht > 0 && (
                <>
                  <tr><td className="pr-8 py-0.5 text-ink-3">หัก ณ ที่จ่าย {rcWhtRate}%</td><td className="text-right tabular-nums">-{baht(rcWht)}</td></tr>
                  <tr className="font-bold text-brand-dark"><td className="pr-8 py-1 border-t">เงินสดรับสุทธิ</td><td className="text-right border-t tabular-nums">{baht(rc.net)} บาท</td></tr>
                </>
              )}
            </tbody>
          </table>
        </div>

        {rc.note && <div className="mt-5 text-xs text-ink-3"><b>หมายเหตุ:</b> {rc.note}</div>}
      </Card>
    </div>
  );
}
