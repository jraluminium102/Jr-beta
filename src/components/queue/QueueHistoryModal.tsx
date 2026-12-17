"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icon";
import { api, ApiError } from "@/lib/api";
import { thaiDate, dayLabel } from "@/lib/queue";
import type { QueueHistoryItem, QueueSlot } from "@/lib/queue-history";

// ประวัติคิวงาน: ย้ายวันเวลา / ลบคิว + ปุ่มเอากลับมา (เจ้าของสั่ง 17 ธ.ค.69)
const slotText = (s: QueueSlot) =>
  (s.date ? `${dayLabel(s.date)} ${thaiDate(s.date)}` : "ยังไม่ลงวัน") + (s.time ? ` · ${s.time} น.` : s.date ? " · ไม่ระบุเวลา" : "");
const when = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString();   // เวลาไทย
  return `${thaiDate(d.slice(0, 10))} ${d.slice(11, 16)} น.`;
};

const TABS = [["all", "ทั้งหมด"], ["move", "ย้ายวันเวลา"], ["delete", "ลบคิว"]] as const;

export default function QueueHistoryModal({ onClose, onRestored }: { onClose: () => void; onRestored: (date: string | null) => void }) {
  const [items, setItems] = useState<QueueHistoryItem[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("all");
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const lock = useRef(false);

  const load = useCallback(async (before?: number) => {
    setLoading(true);
    try {
      const r = await api.get<QueueHistoryItem[]>(`/queue/history${before ? `?before=${before}` : ""}`);
      setItems((old) => (before ? [...old, ...r.data] : r.data));
      setNext((r.meta?.next as number | null) ?? null);
    } catch (e) { setErr(e instanceof Error ? e.message : "โหลดประวัติไม่สำเร็จ"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return items.filter((i) => (tab === "all" || i.kind === tab)
      && (!kw || `${i.customer_name} ${i.address} ${i.from.sales ?? ""} ${i.to?.sales ?? ""} ${i.by}`.toLowerCase().includes(kw)));
  }, [items, tab, q]);

  async function restore(i: QueueHistoryItem) {
    if (lock.current) return;
    const what = i.kind === "delete" ? `เอาคิวของ "${i.customer_name}" กลับมา` : `ย้ายคิวของ "${i.customer_name}" กลับ`;
    const where = `${slotText(i.from)}${i.from.sales ? ` · ${i.from.sales}` : ""}`;
    if (!window.confirm(`${what}?\n${where}`)) return;
    lock.current = true; setBusyId(i.id); setErr(""); setMsg("");
    const send = (force: boolean) => api.post<{ queue_date: string | null; notes: string[] }>("/queue/history", { id: i.id, force });
    try {
      let r;
      try { r = await send(false); }
      catch (e) {
        if (!(e instanceof ApiError && (e.details as { needs_confirm?: boolean } | undefined)?.needs_confirm)) throw e;
        if (!window.confirm(`${e.message}\n\nยืนยันเอากลับไหม?`)) return;
        r = await send(true);
      }
      setMsg([`${i.kind === "delete" ? "เอาคิวกลับมาแล้ว" : "ย้ายกลับแล้ว"}: ${i.customer_name} · ${where}`, ...r.data.notes].join(" · "));
      onRestored(r.data.queue_date);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "เอากลับไม่สำเร็จ ลองอีกครั้ง");
      await load();   // อาจมีคนอื่นเอากลับไปแล้ว → ให้ปุ่มตรงกับของจริง
    } finally { lock.current = false; setBusyId(null); }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 scrim" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label="ประวัติคิว" className="relative w-full max-w-2xl max-h-[92dvh] flex flex-col glass rounded-2xl p-4 sm:p-6 fade-in">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2"><Icon name="clipboard" size={18} /> ประวัติคิว</h2>
          <button type="button" onClick={onClose} aria-label="ปิด" className="press text-ink-3 hover:text-ink rounded-lg p-2"><Icon name="close" size={18} /></button>
        </div>
        <div className="flex flex-wrap gap-2 mb-2">
          <div className="flex rounded-xl overflow-hidden border border-gray-200/80 text-sm font-semibold">
            {TABS.map(([k, label]) => (
              <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k}
                className={`press px-3.5 py-2 ${tab === k ? "bg-brand text-white" : "glass-soft text-ink-2"}`}>{label}</button>
            ))}
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นประวัติ" placeholder="ค้นชื่อลูกค้า / เซลล์ / คนแก้"
            className="flex-1 min-w-[180px] glass-soft rounded-xl px-3 py-2 text-sm outline-none" />
        </div>
        {msg && <p role="status" className="mb-2 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{msg}</p>}
        {err && <p role="alert" className="mb-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{err}</p>}

        <div className="flex-1 overflow-y-auto space-y-2">
          {shown.map((i) => (
            <div key={i.id} className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 flex flex-wrap sm:flex-nowrap items-center gap-3">
              <div className="flex-1 min-w-0 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className={`text-[12px] font-semibold rounded-md px-1.5 py-0.5 ${i.kind === "delete" ? "bg-red-50 text-red-700" : "bg-sky-50 text-sky-800"}`}>
                    {i.kind === "delete" ? "ลบคิว" : i.from.date === i.to?.date && i.from.time === i.to?.time ? "เปลี่ยนเซลล์" : "ย้ายวันเวลา"}
                  </span>
                  <b className="text-ink break-words">{i.customer_name}</b>
                  <span className="text-[12px] text-ink-3">{i.job_type}</span>
                </div>
                <div className={`mt-1 ${i.to ? "text-ink-3" : "text-ink-2"}`}>{i.to && "จาก "}{slotText(i.from)}{i.from.sales && ` · ${i.from.sales}`}</div>
                {i.to && <div className="text-ink">เป็น <b>{slotText(i.to)}</b>{i.to.sales && ` · ${i.to.sales}`}</div>}
                <div className="mt-0.5 text-[12px] text-ink-3">{when(i.at)} · โดย {i.by}</div>
              </div>
              {i.state === "can" ? (
                <button type="button" onClick={() => restore(i)} disabled={busyId != null}
                  className="press shrink-0 rounded-xl px-3.5 py-2.5 text-sm font-semibold border border-brand text-brand-dark disabled:opacity-50">
                  {busyId === i.id ? "กำลังเอากลับ…" : i.kind === "delete" ? "เอาคิวกลับมา" : "ย้ายกลับ"}
                </button>
              ) : <span className="shrink-0 text-[12px] text-ink-3 max-w-[110px] sm:max-w-[160px]">{i.note}</span>}
            </div>
          ))}
          {!loading && !err && shown.length === 0 && (
            <p className="text-center text-sm text-ink-3 py-10">
              {items.length ? "ไม่พบรายการที่ค้น" : "ยังไม่มีประวัติ — เริ่มเก็บตั้งแต่ 17 ธ.ค. 2026 คิวที่ย้ายหรือลบก่อนหน้านั้นไม่มีข้อมูล"}
            </p>
          )}
          {loading && <p className="text-center text-sm text-ink-3 py-6">กำลังโหลด…</p>}
          {!loading && next && (
            <button type="button" onClick={() => load(next)} className="press w-full glass-soft rounded-xl py-2.5 text-sm text-ink-2">ดูเก่ากว่านี้</button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
