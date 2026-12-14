"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Icon from "@/components/Icon";
import { baht } from "@/lib/money";

// ออกใบเสร็จใหม่แทนใบเดิม เมื่อยอดบนใบเดิมไม่ตรงใบวางบิล (เจ้าของสั่ง 10 ธ.ค.69)
//   เงินที่รับไว้ไม่ขยับ — ระบบยกเลิกเฉพาะ "เอกสาร" ใบเดิม แล้วออกใบใหม่ (เลขใหม่ วันที่เดิม) ผูกเงินก้อนเดิม
export type ReissueAmounts = { base_amt: number; vat_rate: number; vat_amt: number; wht_rate: number; wht_amt: number; net: number };

function Rows({ a }: { a: ReissueAmounts }) {
  const gross = Math.round((a.base_amt + a.vat_amt) * 100) / 100;
  return (
    <div className="space-y-0.5 text-xs tabular-nums">
      <div className="flex justify-between"><span className="text-gray-500">ก่อน VAT</span><span>{baht(a.base_amt)}</span></div>
      <div className="flex justify-between"><span className="text-gray-500">VAT {a.vat_rate}%</span><span>{baht(a.vat_amt)}</span></div>
      <div className="flex justify-between font-semibold"><span>รวมทั้งสิ้น</span><span>{baht(gross)}</span></div>
      <div className="flex justify-between"><span className="text-gray-500">หัก ณ ที่จ่าย{a.wht_rate > 0 ? ` ${a.wht_rate}%` : ""}</span><span>{a.wht_amt > 0 ? `-${baht(a.wht_amt)}` : "—"}</span></div>
      <div className="flex justify-between font-semibold"><span>รับสุทธิ</span><span>{baht(a.net)}</span></div>
    </div>
  );
}

export default function ReissueReceiptButton({
  receiptId, code, old, withWht, noWht,
}: { receiptId: number; code: string; old: ReissueAmounts; withWht: ReissueAmounts; noWht: ReissueAmounts }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [deduct, setDeduct] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const next = deduct ? withWht : noWht;

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/receipts/${receiptId}/reissue`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wht_rate: next.wht_rate }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) { setError(json?.error ?? "ออกใหม่ไม่สำเร็จ"); return; }
      if (json?.data?.notice) alert(json.data.notice);
      setOpen(false);
      const nid = json?.data?.id;
      if (nid) router.push(`/receipts/${nid}`);
      else router.refresh();
    } catch {
      setError("เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)}
        className="press inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold bg-amber-500 text-white hover:bg-amber-600 min-h-[44px] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
        <Icon name="receipt" size={16} /> ออกใหม่ให้ตรงใบวางบิล
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" role="dialog" aria-modal="true" aria-label="ออกใบเสร็จใหม่แทนใบเดิม">
      <div className="relative w-full max-w-md bg-white rounded-2xl p-6 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="receipt" size={18} /> ออกใหม่แทน {code}
          </h2>
          <button type="button" onClick={() => setOpen(false)} aria-label="ปิด"
            className="press w-9 h-9 inline-flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 focus:outline-none focus-visible:ring-2">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5">
          ระบบจะยกเลิกใบนี้ แล้วออกใบใหม่ (เลขใหม่ วันที่เดิม) ให้ยอดตรงใบวางบิล · เงินที่รับไว้และสถานะงวดไม่เปลี่ยน
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-gray-200 p-3">
            <div className="text-xs font-semibold text-red-700 mb-1.5">ใบเดิม (จะยกเลิก)</div>
            <Rows a={old} />
          </div>
          <div className="rounded-xl border border-emerald-300 bg-emerald-50/50 p-3">
            <div className="text-xs font-semibold text-emerald-800 mb-1.5">ใบใหม่</div>
            <Rows a={next} />
          </div>
        </div>

        <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer">
          <input type="checkbox" checked={deduct} onChange={(e) => setDeduct(e.target.checked)} className="mt-0.5 w-5 h-5 accent-emerald-600" />
          <span>ลูกค้าหัก ณ ที่จ่าย {withWht.wht_rate}% <span className="text-gray-500">(เอาติ๊กออกถ้าลูกค้าโอนเต็มจำนวน)</span></span>
        </label>

        <p className="text-xs text-gray-500">หลังออกใหม่ ต้องส่งใบใหม่ให้ลูกค้า และขอใบเดิมคืนจากลูกค้า (ใบเดิมพิมพ์ออกมาจะมีตรา "ยกเลิก")</p>

        {error && <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={() => setOpen(false)} disabled={busy}
            className="press flex-1 border border-gray-200 rounded-xl py-2.5 text-sm text-gray-700 hover:bg-gray-50 min-h-[44px] focus:outline-none focus-visible:ring-2">
            ยังไม่ออก
          </button>
          <button type="button" onClick={submit} disabled={busy}
            className="press flex-1 bg-emerald-600 text-white rounded-xl py-2.5 text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 focus:outline-none focus-visible:ring-2">
            {busy && <span className="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            ยกเลิกใบเดิม + ออกใบใหม่
          </button>
        </div>
      </div>
    </div>
  );
}
