"use client";

import { useState, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { baht, computeTotals, splitReceiptAmounts } from "@/lib/money";
import Icon from "@/components/Icon";
import DateField from "@/components/ui/DateField";

// ─────────────────────────────────────────────
// Edit billing total dialog
// ─────────────────────────────────────────────
export function EditBillingTotalButton({
  billingNoteId,
  currentTotal,
  hasAnyPayment,
  paidLocked,
}: {
  billingNoteId: number;
  currentTotal: number;
  /** มีงวดจ่ายแล้ว/ล็อกอยู่ไหม (จ่ายเต็ม/บางส่วน/มีใบเสร็จ-รายการเงินผูก) — true = ต้องผ่านโหมด Rev (เหตุผลบังคับ) */
  hasAnyPayment?: boolean;
  /** เงินที่รับจริงจากงวด locked (สำหรับเตือน "รับเกิน" ก่อนบันทึก) */
  paidLocked?: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(String(currentTotal));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [overpaidNotice, setOverpaidNotice] = useState<number | null>(null);

  const rev = !!hasAnyPayment;
  const reasonOk = !rev || reason.trim().length >= 5;
  const willOverpay = rev && (paidLocked ?? 0) > (Number(value) || 0) + 0.005;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const newTotal = Number(value);
    if (!newTotal || newTotal <= 0) { setError("ยอดต้องมากกว่า 0"); return; }
    if (!reasonOk) { setError("Rev (แก้แม้ชำระแล้ว) ต้องระบุเหตุผล อย่างน้อย 5 ตัวอักษร"); return; }
    setBusy(true);
    setError("");
    const res = await fetch(`/api/billing-notes/${billingNoteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(rev ? { total: newTotal, rev: true, reason: reason.trim() } : { total: newTotal }),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) {
      const overpaid = Number(json?.data?.overpaid) || 0;
      if (overpaid > 0.01) { setOverpaidNotice(overpaid); return; }
      setOpen(false); router.refresh();
    } else setError(json?.error ?? "แก้ยอดไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="press inline-flex items-center gap-1.5 glass-soft rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-dark min-h-[44px] focus:outline-none focus-visible:ring-2"
        aria-label="แก้ยอดบิล"
      >
        <Icon name="pencil" size={16} /> {rev ? "แก้ยอดบิล (Rev)" : "แก้ยอดบิล"}
      </button>
    );
  }

  if (overpaidNotice != null) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แจ้งเตือนรับเงินเกิน">
        <div className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 space-y-1">
            <p className="font-bold flex items-center gap-1.5"><Icon name="warn" size={16} /> รับเงินเกิน {baht(overpaidNotice)} บาท</p>
            <p>ยอดบิลใหม่ต่ำกว่าเงินที่ลูกค้าจ่ายมาแล้ว — <b>ต้องคืนเงินหรือออกเครดิตให้ลูกค้า</b> (บันทึก Rev สำเร็จแล้ว แต่ยอดนี้ยังค้างต้องจัดการ)</p>
            <p className="mt-1.5 text-[12px]">⚠ ใบวางบิลนี้มีบรรทัดปรับยอด — <b>อย่าออกใบกำกับภาษีจากใบนี้</b> · ให้ออก<b>ใบลดหนี้</b>/คืนเงินในระบบบัญชี (FlowAccount)</p>
          </div>
          <button type="button" onClick={() => { setOverpaidNotice(null); setOpen(false); router.refresh(); }}
            className="press w-full bg-brand text-white rounded-xl py-2.5 text-sm font-semibold min-h-[44px] focus:outline-none focus-visible:ring-2">
            รับทราบ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="แก้ยอดบิล"
    >
      <form
        onSubmit={submit}
        className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="pencil" size={18} /> {rev ? "แก้ยอดบิล (Rev — แก้แม้ชำระแล้ว)" : "แก้ยอดบิล"}
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
          ยอดปัจจุบัน:{" "}
          <b className="tabular-nums">{baht(currentTotal)} บาท</b>
          <br />
          {rev
            ? "งวดที่จ่ายแล้ว/มีใบเสร็จผูกอยู่จะถูกตรึงไว้เป๊ะ — ระบบ re-split เฉพาะงวดที่เหลือให้อัตโนมัติ"
            : "งวดชำระจะถูก re-split อัตโนมัติ — แก้งวดต่อได้ภายหลัง"}
        </div>

        {willOverpay && (
          <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
            ⚠ ยอดใหม่นี้ต่ำกว่าเงินที่รับมาแล้ว ({baht(paidLocked ?? 0)} บาท) — จะถือเป็น <b>&quot;รับเงินเกิน&quot;</b> ต้องคืน/เครดิตลูกค้า
          </div>
        )}

        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">
            ยอดบิลใหม่ (บาท) <span className="text-red-600">*</span>
          </span>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-right tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-brand"
            aria-label="ยอดบิลใหม่"
          />
        </label>

        {rev && (
          <label className="block text-sm">
            <span className="text-xs font-medium text-gray-500">เหตุผลที่ Rev <span className="text-red-600">*</span></span>
            <textarea
              required rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="เช่น ลูกค้าเพิ่มงาน / แก้ไขยอดหลังตกลงราคาใหม่"
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2 resize-none"
            />
          </label>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            disabled={busy || !value || Number(value) <= 0 || !reasonOk}
            className="press flex-1 bg-brand text-white rounded-xl py-2.5 text-sm font-semibold shadow-brand disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2"
          >
            {busy && (
              <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
            )}
            บันทึกยอดใหม่
          </button>
        </div>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// Edit breakdown (VAT / discount / WHT) — แก้ footer ในใบที่สร้างแล้ว (ยังไม่จ่าย)
// คิดใหม่จาก subtotal ของบิลเอง → net → re-split งวด (API โหมด B)
// ─────────────────────────────────────────────
export function EditBillingBreakdownButton({
  billingNoteId, subtotal, discount_pct, vat_rate, wht_rate, hasAnyPayment, paidLocked, forceRev,
}: {
  billingNoteId: number;
  subtotal: number;
  discount_pct: number;
  vat_rate: number;
  wht_rate: number;
  /** มีงวดจ่ายแล้ว/ล็อกอยู่ไหม — true = ต้องผ่านโหมด Rev (เหตุผลบังคับ) */
  hasAnyPayment?: boolean;
  /** เงินที่รับจริงจากงวด locked (สำหรับเตือน "รับเกิน") */
  paidLocked?: number;
  /** บิลค่าแรง (labor_amt) — ต้องผ่าน Rev เสมอไม่ว่าจ่ายหรือยัง (ทางเดียวที่ re-split ภาษีต่องวดถูก) */
  forceRev?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [disc, setDisc] = useState(discount_pct);
  const [vat, setVat] = useState(vat_rate);
  const [wht, setWht] = useState(wht_rate);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [overpaidNotice, setOverpaidNotice] = useState<number | null>(null);
  const [taxWarnNotice, setTaxWarnNotice] = useState(false);

  const rev = !!hasAnyPayment || !!forceRev;
  const reasonOk = !rev || reason.trim().length >= 5;

  const base = Number(subtotal) || 0;
  const t = useMemo(
    () => computeTotals({ items: [{ qty: 1, unit_price: base }], vat_rate: vat, discount_pct: disc, wht_rate: wht }),
    [base, vat, disc, wht]
  );
  const willOverpay = rev && (paidLocked ?? 0) > t.net + 0.005;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reasonOk) { setError("Rev (แก้แม้ชำระแล้ว) ต้องระบุเหตุผล อย่างน้อย 5 ตัวอักษร"); return; }
    setBusy(true);
    setError("");
    const res = await fetch(`/api/billing-notes/${billingNoteId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        rev ? { discount_pct: disc, vat_rate: vat, wht_rate: wht, rev: true, reason: reason.trim() }
          : { discount_pct: disc, vat_rate: vat, wht_rate: wht }
      ),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) {
      const overpaid = Number(json?.data?.overpaid) || 0;
      const warn = !!json?.data?.taxWarning;
      if (overpaid > 0.01) { setOverpaidNotice(overpaid); return; }
      if (warn) { setTaxWarnNotice(true); return; }
      setOpen(false); router.refresh();
    } else setError(json?.error ?? "แก้ยอดแยกไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="press inline-flex items-center gap-1.5 glass-soft rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-dark min-h-[44px] focus:outline-none focus-visible:ring-2"
        aria-label="แก้ VAT / ส่วนลด"
      >
        <Icon name="pencil" size={16} /> {rev ? "แก้ VAT / ส่วนลด (Rev)" : "แก้ VAT / ส่วนลด"}
      </button>
    );
  }

  if (overpaidNotice != null) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แจ้งเตือนรับเงินเกิน">
        <div className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 space-y-1">
            <p className="font-bold flex items-center gap-1.5"><Icon name="warn" size={16} /> รับเงินเกิน {baht(overpaidNotice)} บาท</p>
            <p>ยอดบิลใหม่ต่ำกว่าเงินที่ลูกค้าจ่ายมาแล้ว — <b>ต้องคืนเงินหรือออกเครดิตให้ลูกค้า</b> (บันทึก Rev สำเร็จแล้ว แต่ยอดนี้ยังค้างต้องจัดการ)</p>
            <p className="mt-1.5 text-[12px]">⚠ ใบวางบิลนี้มีบรรทัดปรับยอด — <b>อย่าออกใบกำกับภาษีจากใบนี้</b> · ให้ออก<b>ใบลดหนี้</b>/คืนเงินในระบบบัญชี (FlowAccount)</p>
          </div>
          <button type="button" onClick={() => { setOverpaidNotice(null); setOpen(false); router.refresh(); }}
            className="press w-full bg-brand text-white rounded-xl py-2.5 text-sm font-semibold min-h-[44px] focus:outline-none focus-visible:ring-2">
            รับทราบ
          </button>
        </div>
      </div>
    );
  }
  if (taxWarnNotice) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แจ้งเตือนตรวจภาษีต่องวด">
        <div className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 space-y-1">
            <p className="font-bold flex items-center gap-1.5"><Icon name="warn" size={16} /> บันทึกสำเร็จ — ตรวจภาษีต่องวดเอง</p>
            <p>มีงวดเก่าที่ระบบไม่มีข้อมูลภาษีต่องวดชัดเจน (ใบเก่า) — ยอดรวมถูกต้อง แต่การแยกฐาน/VAT/หัก ณ ที่จ่ายต่องวดของ Rev นี้ควรให้บัญชีตรวจซ้ำก่อนออกใบเสร็จ</p>
          </div>
          <button type="button" onClick={() => { setTaxWarnNotice(false); setOpen(false); router.refresh(); }}
            className="press w-full bg-brand text-white rounded-xl py-2.5 text-sm font-semibold min-h-[44px] focus:outline-none focus-visible:ring-2">
            รับทราบ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แก้ VAT / ส่วนลด">
      <form onSubmit={submit} className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="pencil" size={18} /> {rev ? "แก้ VAT / ส่วนลด (Rev — แก้แม้ชำระแล้ว)" : "แก้ VAT / ส่วนลด"}
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
          คิดใหม่จากยอดก่อนภาษี <b className="tabular-nums">{baht(base)} บาท</b> ·{" "}
          {rev ? "งวด locked ตรึงไว้ + re-split เฉพาะที่เหลือ" : "งวดชำระจะ re-split อัตโนมัติตามยอดใหม่"}
        </div>

        {willOverpay && (
          <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5">
            ⚠ ยอดใหม่นี้ต่ำกว่าเงินที่รับมาแล้ว ({baht(paidLocked ?? 0)} บาท) — จะถือเป็น <b>&quot;รับเงินเกิน&quot;</b> ต้องคืน/เครดิตลูกค้า
          </div>
        )}

        {rev && (
          <label className="block text-sm">
            <span className="text-xs font-medium text-gray-500">เหตุผลที่ Rev <span className="text-red-600">*</span></span>
            <textarea
              required rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
              placeholder="เช่น ลูกค้าเพิ่มงาน / แก้ไขยอดหลังตกลงราคาใหม่"
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2 resize-none"
            />
          </label>
        )}

        {/* footer เดียวกับตอนสร้าง */}
        <div className="space-y-1.5 text-sm">
          <div className="flex justify-between"><span className="text-ink-3">รวมเป็นเงิน</span><span className="tabular-nums">{baht(t.subtotal)} บาท</span></div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-ink-3 flex items-center gap-1">ส่วนลด
              <input type="number" min={0} step="any" value={disc || ""} onChange={(e) => setDisc(Math.max(0, Number(e.target.value) || 0))}
                className="w-12 border border-gray-200 rounded px-1 py-1 text-right outline-none tabular-nums" aria-label="ส่วนลด %" />%
            </span>
            <span className="flex items-center gap-1 tabular-nums text-red-700">-
              <input type="number" min={0} step="any" value={t.discount_amt || ""}
                onChange={(e) => setDisc(base > 0 ? Math.max(0, Math.round(((Number(e.target.value) || 0) / base) * 10000) / 100) : 0)}
                className="w-20 border border-gray-200 rounded px-1 py-1 text-right outline-none tabular-nums" aria-label="ส่วนลด บาท" /> บาท
            </span>
          </div>
          <div className="flex justify-between"><span className="text-ink-3">ราคาหลังหักส่วนลด</span><span className="tabular-nums">{baht(t.after_discount)} บาท</span></div>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-ink-3 flex items-center gap-1.5"><input type="checkbox" checked={vat === 7} onChange={(e) => setVat(e.target.checked ? 7 : 0)} /> ภาษีมูลค่าเพิ่ม 7%</span>
            <span className="tabular-nums">{baht(t.vat_amt)} บาท</span>
          </label>
          <div className="border-t border-gray-300/70 my-1.5" />
          <div className="flex justify-between font-bold"><span className="text-ink">จำนวนเงินรวมทั้งสิ้น</span><span className="tabular-nums" style={{ color: "#7d0f15" }}>{baht(t.total)} บาท</span></div>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-ink-3 flex items-center gap-1.5"><input type="checkbox" checked={wht > 0} onChange={(e) => setWht(e.target.checked ? 3 : 0)} /> หักภาษี ณ ที่จ่าย
              <select value={wht || 3} disabled={wht === 0} onChange={(e) => setWht(Number(e.target.value))} className="border border-gray-200 rounded px-1 py-1 outline-none text-xs disabled:opacity-50">
                <option value={1}>1%</option><option value={2}>2%</option><option value={3}>3%</option><option value={5}>5%</option>
              </select>
            </span>
            <span className="tabular-nums text-red-700">-{baht(t.wht_amt)} บาท</span>
          </label>
          <div className="flex justify-between font-bold text-base border-t border-gray-300/70 pt-1.5"><span className="text-ink">ยอดชำระ</span><span className="tabular-nums" style={{ color: "#7d0f15" }}>{baht(t.net)} บาท</span></div>
        </div>


        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยกเลิก
          </button>
          <button type="submit" disabled={busy || !reasonOk}
            className="press flex-1 bg-brand text-white rounded-xl py-2.5 text-sm font-semibold shadow-brand disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            บันทึก
          </button>
        </div>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// Edit issue_date (วันที่ออกบิล) — BL ไม่ใช่เอกสารภาษี แก้ได้ยืดหยุ่นกว่าใบเสร็จ
// เปลี่ยนเดือน → เลขที่จะเปลี่ยนตาม (renumber, server แจ้งเลขใหม่กลับมา) — เตือนก่อนบันทึก
// ─────────────────────────────────────────────
export function EditBillingDateButton({
  billingNoteId, currentDate, currentCode,
}: { billingNoteId: number; currentDate: string; currentCode: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(currentDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // เตือนล่วงหน้าถ้าเดือน/ปีต่างจากเดิม (เทียบ ค.ศ. เดือน — เลขจริงเทียบที่ server อีกชั้น)
  const oldYm = currentDate.slice(0, 7);
  const newYm = date.slice(0, 7);
  const crossMonth = !!date && newYm !== oldYm;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!date) { setError("กรุณาเลือกวันที่"); return; }
    setBusy(true);
    setError("");
    const res = await fetch(`/api/billing-notes/${billingNoteId}/date`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ issue_date: date }),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) { setOpen(false); router.refresh(); }
    else setError(json?.error ?? "แก้วันที่ไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button
        onClick={() => { setDate(currentDate); setError(""); setOpen(true); }}
        aria-label="แก้วันที่ออก"
        className="press inline-flex items-center justify-center w-7 h-7 rounded-lg text-ink-3 hover:bg-gray-100 hover:text-brand-dark align-middle focus:outline-none focus-visible:ring-2"
      >
        <Icon name="pencil" size={13} />
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แก้วันที่ออกบิล">
      <form onSubmit={submit} className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="calendar" size={18} /> แก้วันที่ออกบิล
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2">
            <Icon name="close" size={18} />
          </button>
        </div>

        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">วันที่ออกบิล <span className="text-red-600">*</span></span>
          <DateField value={date} onChange={setDate}
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand" />
        </label>

        {crossMonth && (
          <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
            ⚠ วันที่ใหม่อยู่คนละเดือนกับเลขเอกสารปัจจุบัน (<b className="font-mono">{currentCode}</b>) —
            ระบบจะ<b>ออกเลขใหม่ให้ตามเดือนนี้</b> เลขเดิมจะไม่ถูกใช้อีก
          </p>
        )}

        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยกเลิก
          </button>
          <button type="submit" disabled={busy || !date}
            className="press flex-1 bg-brand text-white rounded-xl py-2.5 text-sm font-semibold shadow-brand disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            บันทึก
          </button>
        </div>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// Void billing note dialog
// ─────────────────────────────────────────────
type LinkedReceipt = { id: number; code: string; issue_date?: string; amount?: number; net?: number };

export function VoidBillingNoteButton({ billingNoteId, billingNoteCode }: { billingNoteId: number; billingNoteCode?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [linkedReceipts, setLinkedReceipts] = useState<LinkedReceipt[] | null>(null);

  async function openDialog() {
    setOpen(true);
    setError("");
    setLoadingLinks(true);
    try {
      const res = await fetch(`/api/billing-notes/${billingNoteId}/linked-receipts`);
      const json = await res.json().catch(() => null);
      setLinkedReceipts(res.ok ? (json?.data?.receipts ?? []) : []);
    } catch {
      setLinkedReceipts([]);
    } finally {
      setLoadingLinks(false);
    }
  }

  const hasReceipts = (linkedReceipts?.length ?? 0) > 0;
  // มีใบเสร็จ (cascade) → บังคับเหตุผล ≥5 ตัว (ตรง server) · ไม่มีใบเสร็จ (void ปกติ) → แค่ไม่ว่าง (เหมือนเดิม)
  const reasonOk = hasReceipts ? reason.trim().length >= 5 : reason.trim().length > 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!reasonOk) { setError(hasReceipts ? "ต้องระบุเหตุผล (อย่างน้อย 5 ตัวอักษร)" : "ต้องระบุเหตุผล"); return; }
    setBusy(true);
    setError("");
    const res = await fetch(`/api/billing-notes/${billingNoteId}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(hasReceipts ? { reason, cascade: true } : { reason }),
    });
    const json = await res.json();
    setBusy(false);
    if (res.ok) { setOpen(false); router.refresh(); }
    else setError(json.error ?? "ยกเลิกใบวางบิลไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button
        onClick={openDialog}
        className="press inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold bg-red-50 text-red-700 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
        aria-label="ยกเลิกใบวางบิล"
      >
        <Icon name="trash" size={16} /> ยกเลิกใบวางบิล
      </button>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="ยกเลิกใบวางบิล"
    >
      <form
        onSubmit={submit}
        className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-red-700 flex items-center gap-2">
            <Icon name="trash" size={18} /> ยกเลิกใบวางบิล
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        {loadingLinks && (
          <div className="text-sm text-gray-500 flex items-center gap-2 px-3 py-2.5">
            <span className="w-4 h-4 rounded-full border-2 border-gray-300 border-t-gray-500 animate-spin" />
            กำลังตรวจใบเสร็จที่ผูกอยู่...
          </div>
        )}

        {!loadingLinks && !hasReceipts && (
          <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
            ใบวางบิล{billingNoteCode ? ` ${billingNoteCode}` : ""}จะถูกยกเลิก — งวดทั้งหมดกลับเป็น &quot;รอชำระ&quot;
          </div>
        )}

        {!loadingLinks && hasReceipts && (
          <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 space-y-2">
            <p className="font-semibold flex items-center gap-1.5">
              <Icon name="warn" size={15} />
              มีใบเสร็จ/ใบกำกับภาษี {linkedReceipts!.length} ใบ ผูกอยู่กับบิลนี้
            </p>
            <p>เลขที่จะถูกยกเลิกถาวรทั้งหมด (กระทบรายงานภาษีขาย โปรดตรวจก่อนยืนยัน):</p>
            <ul className="list-disc list-inside space-y-0.5 font-mono text-xs">
              {billingNoteCode && <li>{billingNoteCode} (ใบวางบิล)</li>}
              {linkedReceipts!.map((r) => <li key={r.id}>{r.code}</li>)}
            </ul>
          </div>
        )}

        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">
            เหตุผล <span className="text-red-600">*</span>
          </span>
          <textarea
            required rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="เช่น แก้ไขมูลค่างาน / ลูกค้าขอออกใหม่"
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-red-400 resize-none"
          />
        </label>

        {error && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยกเลิก
          </button>
          <button type="submit" disabled={busy || loadingLinks || !reasonOk}
            className="press flex-1 bg-red-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-red-700 disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            {hasReceipts ? "ยืนยันยกเลิกทั้งหมด" : "ยืนยันยกเลิก"}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// Issue receipt for one installment (inline) — ออกใบเสร็จตามงวด ไม่ต้องย้ายหน้า
// POST /api/receipts (รับชำระ + ปิดงวด + ออกใบเสร็จในคราวเดียว · VAT ล็อกตามงานฝั่ง server)
// ─────────────────────────────────────────────
const RECEIPT_PAY_METHODS = [
  { value: "transfer", label: "โอนเงิน" },
  { value: "cash", label: "เงินสด" },
  { value: "cheque", label: "เช็ค" },
  { value: "other", label: "อื่นๆ" },
];

export function IssueReceiptButton({
  billingNoteId, installmentId, amount, defaultVat = 7, defaultWht = 0, netOfWht = false, billShowsWht = false, showOnsite = false, onsiteDeposit = false,
}: {
  billingNoteId: number; installmentId: number; amount: number; defaultVat?: number; defaultWht?: number;
  netOfWht?: boolean;      // ยอดงวดถูกหัก ณ ที่จ่ายมาแล้ว (บิลมีหักระดับใบ / งวด booked มีหัก) → ต้องตรงกับ POST /api/receipts
  billShowsWht?: boolean;  // ใบวางบิลโชว์ "หัก 3%" ที่งวดนี้ (บิลบริษัท งวดสุดท้าย) → ติ๊กหักไว้ให้ + บอกผู้ออกใบ
  showOnsite?: boolean; onsiteDeposit?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amt, setAmt] = useState(String(amount));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState("transfer");
  const [itemDesc, setItemDesc] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  // (เจ้าของสั่ง 3 ก.ย.69) เลือก VAT/WHT ที่จะโชว์บนใบเสร็จได้ (default = ของบิล) — ถอดจากยอดที่รวม VAT มาแล้ว
  const [vat, setVat] = useState<0 | 7>(defaultVat === 0 ? 0 : 7);
  // อัตราหักที่ติ๊กได้ = อัตราของบิล/งวด ถ้าเป็นอัตราที่ระบบรับ (1/2/3/5) · ไม่งั้น 3% (เดิมรับแค่ 3 → บิลอัตราอื่นติ๊กไม่ติด)
  const whtOpt = [1, 2, 3, 5].includes(Number(defaultWht)) ? Number(defaultWht) : 3;
  const [wht, setWht] = useState<number>([1, 2, 3, 5].includes(Number(defaultWht)) ? Number(defaultWht) : 0);
  // มัดจำหน้างาน (เฉพาะงวดแรก) — ตั้งต้นตามธงปัจจุบันของงาน
  const [onsite, setOnsite] = useState(onsiteDeposit);
  const t = splitReceiptAmounts(Number(amt) || 0, vat, wht, netOfWht); // { base, vat, wht, gross, cash } — พรีวิวยอดแยกบนใบเสร็จ (ตัวเดียวกับฝั่งเซิร์ฟเวอร์)

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const a = Number(amt) || 0;
    if (a <= 0) { setError("ยอดต้องมากกว่า 0"); return; }
    setBusy(true);
    setError("");
    const res = await fetch("/api/receipts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        billing_note_id: billingNoteId,
        installment_id: installmentId,
        amount: a,
        payment_method: method,
        issue_date: date,
        item_desc: itemDesc,
        note,
        vat_rate: vat,
        wht_rate: wht,
        ...(showOnsite ? { onsite_deposit: onsite } : {}),
      }),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) {
      setOpen(false);
      // ออกใบเสร็จเสร็จ → เด้งไปหน้าใบเสร็จที่เพิ่งออกเลย
      const rid = json?.data?.id;
      if (rid) router.push(`/receipts/${rid}`);
      else router.refresh();
    }
    else setError(json?.error ?? "ออกใบเสร็จไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="press inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 focus:outline-none focus-visible:ring-2"
        aria-label="ออกใบเสร็จงวดนี้"
      >
        <Icon name="receipt" size={14} /> ออกใบเสร็จ
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="ออกใบเสร็จงวดนี้">
      <form onSubmit={submit} className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="receipt" size={18} /> ออกใบเสร็จงวดนี้
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2.5">
          ออกใบเสร็จ = รับชำระ + ปิดงวดนี้ + ออกใบกำกับภาษีในคราวเดียว · ยอดที่กรอกเป็น <b>ยอดรวม VAT แล้ว</b> ระบบถอด VAT ให้
        </div>

        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">ยอดรับชำระ (รวม VAT แล้ว) <span className="text-red-600">*</span></span>
          <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={amt}
            onChange={(e) => setAmt(e.target.value)}
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm text-right tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-brand" />
        </label>

        {/* (เจ้าของสั่ง 3 ก.ย.69) เลือก VAT/WHT ที่จะโชว์บนใบเสร็จ + พรีวิวยอดแยก (ถอดจากยอดรวม VAT) */}
        <div className="rounded-xl border border-gray-200 p-3 space-y-2">
          <div className="flex items-center gap-4 text-sm">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={vat === 7} onChange={(e) => setVat(e.target.checked ? 7 : 0)} /> ภาษีมูลค่าเพิ่ม 7%
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={wht > 0} onChange={(e) => setWht(e.target.checked ? whtOpt : 0)} /> หัก ณ ที่จ่าย {whtOpt}%
            </label>
          </div>
          <div className="space-y-0.5 text-xs text-gray-500 border-t border-gray-100 pt-2">
            <div className="flex justify-between"><span>ยอดก่อน VAT</span><span className="tabular-nums">{baht(t.base)}</span></div>
            <div className="flex justify-between"><span>VAT {vat}%</span><span className="tabular-nums">{baht(t.vat)}</span></div>
            <div className="flex justify-between font-semibold text-gray-700"><span>รวมทั้งสิ้น</span><span className="tabular-nums">{baht(t.gross)} บาท</span></div>
            {wht > 0 && <div className="flex justify-between text-red-600"><span>หัก ณ ที่จ่าย {wht}%</span><span className="tabular-nums">-{baht(t.wht)}</span></div>}
            {wht > 0 && <div className="flex justify-between font-semibold text-gray-700"><span>เงินสดรับสุทธิ</span><span className="tabular-nums">{baht(t.cash)} บาท</span></div>}
          </div>
          <div className="text-xs text-gray-500">
            {billShowsWht
              ? (wht > 0
                ? "ใบวางบิลงวดนี้โชว์หัก ณ ที่จ่าย " + whtOpt + "% — ติ๊กไว้ให้แล้ว ยอดจะตรงกับใบวางบิล · ถ้าลูกค้าโอนเต็มไม่หัก ให้เอาติ๊กออก"
                : "ใบวางบิลงวดนี้โชว์หัก ณ ที่จ่าย " + whtOpt + "% แต่ใบเสร็จนี้ไม่หัก — ใช้เมื่อลูกค้าโอนเต็มจำนวนเท่านั้น")
              : (wht > 0 && !netOfWht ? "หัก ณ ที่จ่ายคิดจากยอดก่อน VAT ของยอดนี้ แล้วหักออก — ยอดรวมทั้งสิ้นเท่ากับยอดงวดในใบวางบิล" : "")}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm">
            <span className="text-xs font-medium text-gray-500">วันที่</span>
            <DateField value={date} onChange={(iso) => setDate(iso)}
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus-visible:ring-2" />
          </label>
          <label className="block text-sm">
            <span className="text-xs font-medium text-gray-500">วิธีชำระ</span>
            <select value={method} onChange={(e) => setMethod(e.target.value)}
              className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2">
              {RECEIPT_PAY_METHODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
        </div>

        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">รายการ (เลือกจากรายการ / พิมพ์เอง · เว้นว่าง = ใช้ชื่องวดเดิม)</span>
          <input value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} list="receipt-item-presets"
            placeholder="เช่น ค่างวดที่ 2 · ค่าแรงติดตั้ง (รวม VAT)"
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand" />
          <datalist id="receipt-item-presets">
            <option value="ค่าวัสดุกระจก อลูมิเนียม" />
            <option value="ค่าแรงติดตั้งกระจก อลูมิเนียม" />
          </datalist>
        </label>
        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">หมายเหตุ (พิมพ์บนใบเสร็จ)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
            placeholder="ข้อความเพิ่มเติม (ถ้ามี)"
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none resize-none focus-visible:ring-2 focus-visible:ring-brand" />
        </label>

        {showOnsite && (
          <label className="flex items-center gap-2 text-sm text-gray-700 min-h-[44px] cursor-pointer">
            <input type="checkbox" checked={onsite} onChange={(e) => setOnsite(e.target.checked)}
              className="w-5 h-5 accent-emerald-600 focus-visible:ring-2" />
            มัดจำหน้างาน (ลูกค้าจ่ายมัดจำที่หน้างานตอนประเมิน)
          </label>
        )}

        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยกเลิก
          </button>
          <button type="submit" disabled={busy || Number(amt) <= 0}
            className="press flex-1 bg-emerald-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            ออกใบเสร็จ
          </button>
        </div>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// Edit displayed status (override) — แก้ป้ายสถานะบนเอกสาร (ไม่กระทบยอดเงิน)
// ─────────────────────────────────────────────
const STATUS_OVERRIDE_OPTIONS = [
  { value: "", label: "อัตโนมัติ (ตามการชำระ)" },
  { value: "unpaid", label: "ยังไม่ชำระ" },
  { value: "partial", label: "ชำระบางส่วน" },
  { value: "paid", label: "ชำระครบ" },
];

export function EditBillingStatusButton({
  billingNoteId, current,
}: { billingNoteId: number; current: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(current ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch(`/api/billing-notes/${billingNoteId}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ display_status: val === "" ? null : val }),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) { setOpen(false); router.refresh(); }
    else setError(json?.error ?? "บันทึกไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)}
        className="press inline-flex items-center gap-1.5 glass-soft rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-dark min-h-[44px] focus:outline-none focus-visible:ring-2"
        aria-label="แก้สถานะที่แสดง">
        <Icon name="pencil" size={16} /> แก้สถานะ
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แก้สถานะที่แสดง">
      <form onSubmit={submit} className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="pencil" size={18} /> แก้สถานะที่แสดงบนเอกสาร
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
          เป็นแค่ <b>ป้ายสถานะที่โชว์บนเอกสาร</b> — ไม่กระทบยอดเงิน/งวด/การคำนวณ · เลือก &quot;อัตโนมัติ&quot; เพื่อกลับไปใช้สถานะจริงจากการชำระ
        </div>

        <label className="block text-sm">
          <span className="text-xs font-medium text-gray-500">สถานะที่จะแสดง</span>
          <select value={val} onChange={(e) => setVal(e.target.value)}
            className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand">
            {STATUS_OVERRIDE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>

        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยกเลิก
          </button>
          <button type="submit" disabled={busy}
            className="press flex-1 bg-brand text-white rounded-xl py-2.5 text-sm font-semibold shadow-brand disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            บันทึก
          </button>
        </div>
      </form>
    </div>
  );
}

// ─────────────────────────────────────────────
// Installment editor
// ─────────────────────────────────────────────
export type InstallmentRow = {
  id?: number;
  seq: number;
  label: string;
  amount: number;
  due_date: string | null;
  status: string;
  paid_amount: number;
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function InstallmentEditor({
  billingNoteId,
  total,
  initialInstallments,
}: {
  billingNoteId: number;
  total: number;
  initialInstallments: InstallmentRow[];
  hasAnyPayment?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // แยกงวด: locked (จ่ายเต็ม/จ่ายบางส่วน/มีใบเสร็จ-รายการเงินผูก — ตรึงไว้ ไม่แตะ) / ยังไม่จ่าย (แก้ได้)
  // ⚠ client รู้แค่ status/paid_amount (ไม่รู้ receipts/finance_entries ที่ผูกอยู่) — เป็น preview เท่านั้น
  //   ตัวตัดสินจริงอยู่ที่ RPC replace_unpaid_installments (0126) ฝั่ง server เสมอ
  const isLocked = (i: InstallmentRow) =>
    i.status === "paid" || (Number(i.paid_amount) || 0) > 0;
  const lockedRows = initialInstallments.filter(isLocked).slice().sort((a, b) => a.seq - b.seq);
  const hasPaid = lockedRows.length > 0;
  const lockedSum = round2(lockedRows.reduce((s, i) => s + (Number(i.amount) || 0), 0));
  const paidLocked = round2(lockedRows.reduce((s, i) => s + (Number(i.paid_amount) || 0), 0));
  const maxPaidSeq = lockedRows.reduce((m, i) => Math.max(m, i.seq), 0);

  const [reason, setReason] = useState("");
  const reasonOk = !hasPaid || reason.trim().length >= 5;

  // rid stable key — แก้ได้เฉพาะงวดที่ยังไม่ locked
  const ridRef = useRef(0);
  type EditRow = { rid: number; label: string; amount: number; due_date: string | null };
  const [rows, setRows] = useState<EditRow[]>(() =>
    initialInstallments
      .filter((i) => !isLocked(i))
      .sort((a, b) => a.seq - b.seq)
      .map((i) => ({ rid: ridRef.current++, label: i.label, amount: i.amount, due_date: i.due_date }))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [overpaidNotice, setOverpaidNotice] = useState<number | null>(null); // แสดงเตือนหลังบันทึกสำเร็จ ก่อนปิด/refresh

  const sum = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));
  // ★ total วิ่งตามงวด (เจ้าของสั่ง 12 ก.ย.69): ยอดบิลใหม่ = งวด locked (ตรึง) + Σ งวดที่แก้ได้ · ไม่บังคับให้ตรงยอดเดิม
  const newTotalComputed = round2(lockedSum + sum);
  const overpaidPreview = hasPaid ? round2(paidLocked - newTotalComputed) : 0; // >0 = รับเกิน (เตือน ไม่บล็อก)
  // เป้าหมายสำหรับปุ่มช่วย (เกลี่ย/ใส่ส่วนต่าง) = ยอดบิลเดิม − งวด locked · แค่ preset เริ่มต้น แก้ต่อได้อิสระ
  const helperTarget = round2(total - lockedSum);

  function addRow() {
    const remaining = round2(helperTarget - sum);
    setRows([
      ...rows,
      { rid: ridRef.current++, label: `งวด ${maxPaidSeq + rows.length + 1}`, amount: remaining > 0 ? remaining : 0, due_date: null },
    ]);
  }

  function removeRow(idx: number) {
    setRows(rows.filter((_, i) => i !== idx));
  }

  // เกลี่ยยอด (ตามยอดบิลเดิม) เท่ากันทุกงวด — งวดสุดท้ายดูดเศษ · เป็นแค่ตัวช่วย แก้ต่อได้
  function splitEven() {
    const n = rows.length;
    if (n === 0) return;
    const per = round2(helperTarget / n);
    setRows(rows.map((r, i) => ({
      ...r,
      amount: i === n - 1 ? round2(helperTarget - per * (n - 1)) : per,
    })));
    setError("");
  }

  // ใส่ส่วนต่างที่เหลือ (เทียบยอดบิลเดิม) ลงงวดสุดท้าย — กัน ≤ 0 (API บังคับ amount > 0)
  function fillLast() {
    const n = rows.length;
    if (n === 0) return;
    const others = round2(rows.slice(0, n - 1).reduce((s, r) => s + (Number(r.amount) || 0), 0));
    const last = round2(helperTarget - others);
    if (last <= 0) {
      setError(`งวดอื่นรวม ${baht(others)} เกิน/เท่ายอดบิลเดิมแล้ว — ลดยอดงวดอื่นก่อน หรือพิมพ์ยอดงวดสุดท้ายเอง`);
      return;
    }
    setRows(rows.map((r, i) => (i === n - 1 ? { ...r, amount: last } : r)));
    setError("");
  }

  function updateRow(idx: number, field: string, value: string | number | null) {
    setRows(rows.map((r, i) => i === idx ? { ...r, [field]: value } : r));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // total วิ่งตามงวด — ไม่บล็อกเรื่องผลรวมไม่ตรงยอดเดิมอีกต่อไป · เช็คแค่ให้ยอดแต่ละงวด > 0 (API บังคับ)
    if (!hasPaid && rows.length === 0) { setError("ต้องมีอย่างน้อย 1 งวด"); return; }
    if (rows.some((r) => (Number(r.amount) || 0) <= 0)) { setError("ยอดแต่ละงวดต้องมากกว่า 0"); return; }
    if (hasPaid && !reasonOk) { setError("Rev (แก้แม้ชำระแล้ว) ต้องระบุเหตุผล อย่างน้อย 5 ตัวอักษร"); return; }
    setBusy(true);
    setError("");
    // มีงวด locked → ใช้โหมด Rev (เก็บงวด locked ไว้ + ยอดบิลเปลี่ยนได้); ไม่มี → replace ทั้งชุด (เดิม)
    const payload = hasPaid
      ? { installments: rows.map((r) => ({ label: r.label, amount: Number(r.amount) || 0, due_date: r.due_date ?? null })), rev: true, reason: reason.trim() }
      : { installments: rows.map((r, idx) => ({ seq: idx + 1, label: r.label, amount: Number(r.amount) || 0, due_date: r.due_date ?? null })) };
    const res = await fetch(`/api/billing-notes/${billingNoteId}/installments`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => null);
    setBusy(false);
    if (res.ok) {
      const overpaid = Number(json?.data?.overpaid) || 0;
      if (overpaid > 0.01) { setOverpaidNotice(overpaid); return; } // ค้างเตือนไว้ก่อนปิด
      setOpen(false); router.refresh();
    } else setError(json?.error ?? "บันทึกไม่สำเร็จ");
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="press inline-flex items-center gap-1.5 glass-soft rounded-xl px-4 py-2.5 text-sm font-semibold text-brand-dark min-h-[44px] focus:outline-none focus-visible:ring-2"
        aria-label="แก้ไขงวดชำระ"
      >
        <Icon name="clipboard" size={16} /> แก้ไขงวด
      </button>
    );
  }

  // บันทึก Rev สำเร็จแล้วพบว่า "รับเกิน" — เตือนเด่น ๆ ก่อนปิด (ห้ามซ่อน/ห้ามทำให้เงินหาย)
  if (overpaidNotice != null) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="แจ้งเตือนรับเงินเกิน">
        <div className="relative w-full max-w-sm bg-white rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="text-sm text-red-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 space-y-1">
            <p className="font-bold flex items-center gap-1.5"><Icon name="warn" size={16} /> รับเงินเกิน {baht(overpaidNotice)} บาท</p>
            <p>ยอดบิลใหม่ต่ำกว่าเงินที่ลูกค้าจ่ายมาแล้ว — <b>ต้องคืนเงินหรือออกเครดิตให้ลูกค้า</b> (บันทึก Rev สำเร็จแล้ว แต่ยอดนี้ยังค้างต้องจัดการ)</p>
            <p className="mt-1.5 text-[12px]">⚠ ใบวางบิลนี้มีบรรทัดปรับยอด — <b>อย่าออกใบกำกับภาษีจากใบนี้</b> · ให้ออก<b>ใบลดหนี้</b>/คืนเงินในระบบบัญชี (FlowAccount)</p>
          </div>
          <button type="button" onClick={() => { setOverpaidNotice(null); setOpen(false); router.refresh(); }}
            className="press w-full bg-brand text-white rounded-xl py-2.5 text-sm font-semibold min-h-[44px] focus:outline-none focus-visible:ring-2">
            รับทราบ
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-16 bg-black/60 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="แก้ไขงวดชำระ"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-xl bg-white rounded-2xl p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="clipboard" size={18} /> แก้ไขงวดชำระ
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2">
            <Icon name="close" size={18} />
          </button>
        </div>

        {/* Rev: เหตุผลบังคับ (แก้แม้ชำระแล้ว) — ยอดบิลใหม่วิ่งตามงวดเอง ไม่ต้องกรอกยอดรวม */}
        {hasPaid && (
          <div className="rounded-xl border border-brand/20 bg-brand-soft/40 p-3 space-y-2">
            <label className="block text-sm">
              <span className="text-xs font-medium text-gray-500">เหตุผลที่ Rev <span className="text-red-600">*</span></span>
              <textarea
                required rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder="เช่น ลูกค้าเพิ่มงาน / แก้ไขยอดหลังตกลงราคาใหม่"
                className="mt-1 w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm outline-none focus-visible:ring-2 resize-none"
              />
            </label>
          </div>
        )}

        {/* สรุปยอด — โชว์ยอดบิลใหม่ที่วิ่งตามงวด (ไม่บล็อก) */}
        <div className="text-sm px-3 py-2 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-900">
          {hasPaid && (
            <>ล็อกไว้ (ตรึง ไม่แตะ) <b className="tabular-nums">{baht(lockedSum)}</b>{" · "}งวดที่แก้ได้รวม <b className="tabular-nums">{baht(sum)}</b>{" · "}</>
          )}
          ยอดบิลใหม่ (ตามงวด): <b className="tabular-nums">{baht(newTotalComputed)} บาท</b>
        </div>
        {hasPaid && overpaidPreview > 0.01 && (
          <div className="text-sm px-3 py-2 rounded-xl border bg-red-50 border-red-200 text-red-800">
            <b className="flex items-center gap-1.5"><Icon name="warn" size={15} /> รับเงินเกิน {baht(overpaidPreview)} บาท</b>
            ยอดบิลใหม่ต่ำกว่าเงินที่รับมาแล้ว — บันทึกได้ แต่ต้องคืนเงิน/ออกใบลดหนี้ในระบบบัญชี (ห้ามออกใบกำกับภาษีจากใบนี้)
          </div>
        )}

        {/* งวด locked (จ่ายแล้ว/มีใบเสร็จ-รายการเงินผูก — ตรึงไว้ แก้ไม่ได้) */}
        {lockedRows.map((p) => (
          <div key={`locked-${p.id}`} className="grid grid-cols-12 gap-2 items-center bg-emerald-50/60 border border-emerald-100 rounded-lg px-1 py-1.5">
            <div className="col-span-1 text-xs text-gray-400 text-center">{p.seq}</div>
            <div className="col-span-4 text-sm text-ink-2 truncate px-1">{p.label}</div>
            <div className="col-span-3 text-sm text-right tabular-nums font-medium px-1">{baht(p.amount)} บาท</div>
            <div className="col-span-4 text-xs text-emerald-700 font-medium text-center inline-flex items-center justify-center gap-1">
              <Icon name="shield" size={13} /> ล็อก
            </div>
          </div>
        ))}

        {/* งวดที่ยังไม่จ่าย (แก้ได้) — ปุ่มลบติดช่องยอด เห็นชัดเสมอ, วันที่อยู่บรรทัดล่าง */}
        <div className="space-y-2.5">
          {rows.map((row, idx) => (
            <div key={row.rid} className="rounded-xl border border-gray-200 bg-gray-50/50 p-2.5">
              <div className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-center text-xs text-gray-400">{maxPaidSeq + idx + 1}</span>
                <input
                  type="text"
                  value={row.label}
                  onChange={(e) => updateRow(idx, "label", e.target.value)}
                  placeholder="รายละเอียดงวด"
                  className="flex-1 min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm outline-none focus-visible:ring-2"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  value={row.amount}
                  onChange={(e) => updateRow(idx, "amount", e.target.value === "" ? 0 : Number(e.target.value))}
                  placeholder="ยอด"
                  className="w-24 sm:w-28 shrink-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-right tabular-nums outline-none focus-visible:ring-2"
                />
                <button
                  type="button"
                  onClick={() => removeRow(idx)}
                  aria-label={`ลบงวดที่ ${maxPaidSeq + idx + 1}`}
                  title="ลบงวดนี้"
                  className="shrink-0 press w-9 h-9 inline-flex items-center justify-center rounded-lg text-red-600 bg-red-50 border border-red-200 hover:bg-red-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                  <Icon name="trash" size={16} />
                </button>
              </div>
              <div className="flex items-center gap-2 mt-1.5 pl-7">
                <span className="text-[11px] text-gray-400 shrink-0">กำหนดชำระ</span>
                <DateField
                  value={row.due_date ?? ""}
                  onChange={(iso) => updateRow(idx, "due_date", iso || null)}
                  className="border border-gray-200 rounded-lg px-2 py-1 text-xs outline-none focus-visible:ring-2"
                />
              </div>
            </div>
          ))}
          {rows.length === 0 && (
            <p className="text-xs text-ink-3 text-center py-2">— ไม่มีงวดที่ยังไม่จ่าย (จ่ายครบยอดแล้ว) —</p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={addRow}
            className="press inline-flex items-center gap-1.5 border border-dashed border-gray-300 rounded-xl px-4 py-2 text-sm text-gray-500 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2"
          >
            <Icon name="plus" size={16} /> เพิ่มงวด
          </button>
          <button
            type="button"
            onClick={splitEven}
            disabled={rows.length === 0}
            className="press inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-brand-dark glass-soft hover:bg-brand/5 min-h-[44px] disabled:opacity-40 focus:outline-none focus-visible:ring-2"
            title="แบ่งยอดที่เหลือเท่ากันทุกงวด (งวดสุดท้ายดูดเศษ)"
          >
            <Icon name="clipboard" size={15} /> เกลี่ยเท่ากัน
          </button>
          <button
            type="button"
            onClick={fillLast}
            disabled={rows.length === 0}
            className="press inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-brand-dark glass-soft hover:bg-brand/5 min-h-[44px] disabled:opacity-40 focus:outline-none focus-visible:ring-2"
            title="เติมส่วนต่างที่เหลือลงงวดสุดท้ายให้ครบยอด"
          >
            <Icon name="plus" size={15} /> ใส่ส่วนต่างงวดสุดท้าย
          </button>
        </div>

        {error && (
          <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยกเลิก
          </button>
          <button type="submit" disabled={busy || !reasonOk}
            className="press flex-1 bg-brand text-white rounded-xl py-2.5 text-sm font-semibold shadow-brand disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            {hasPaid ? "บันทึก Rev" : "บันทึกงวด"}
          </button>
        </div>
      </form>
    </div>
  );
}
