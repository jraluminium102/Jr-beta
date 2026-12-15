import Link from "next/link";
import { notFound } from "next/navigation";
import Calculator40Client from "@/components/Calculator40Client";
import CalculatorClient from "@/components/CalculatorClient";
import QuotationForm from "@/components/QuotationForm";
import QuotationEditButton from "@/app/(app)/quotations/[id]/QuotationEditButton";
import CustomerHeaderEditButton from "@/app/(app)/quotations/[id]/CustomerHeaderEditButton";

/** หน้าทดสอบ "เตือนก่อนปิดแท็บ" (dev เท่านั้น — production คืน 404) · ใช้โดย scripts/verify-unsaved-close.mjs · ?p=calc|r39|form|edit */
export const dynamic = "force-dynamic";

export default function DevUnsavedTest({ searchParams }: { searchParams: { p?: string } }) {
  if (process.env.NODE_ENV === "production") notFound();
  const p = searchParams.p;
  return (
    <div className="p-4">
      <Link href="/dev-unsaved-test?p=form">ไปหน้าใบเสนอ</Link>
      {p === "calc" && <Calculator40Client customers={[]} />}
      {p === "r39" && <CalculatorClient customers={[]} />}
      {p === "form" && <QuotationForm customers={[]} />}
      {p === "edit" && (
        <>
          <QuotationEditButton quotationId={1} vatRate={7} discountPct={0} whtRate={0} note=""
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            items={[{ id: 1, name: "บานเลื่อน", detail: "", qty: 1, unit_price: 100, sort_order: 0 }] as any} />
          <CustomerHeaderEditButton quotationId={1} current={{ name: "คุณเอ" }} hasCustomerLink={false} />
        </>
      )}
    </div>
  );
}
