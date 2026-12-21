"use client";

import { useState } from "react";
import Icon from "@/components/Icon";
import { api } from "@/lib/api";
import DateField from "@/components/ui/DateField";
import type { QueueSales } from "@/lib/queue";
import { leaveDates, leaveDayLabel, LEAVE_MAX_ROWS } from "@/lib/leave-bulk.mjs";

type AvailKind = "LEAVE_FULL" | "LEAVE_HALF" | "OFFICE_HALF" | "HOLIDAY" | "WFH";

const KIND_META: Record<AvailKind, string> = {
  LEAVE_FULL:  "ลาทั้งวัน",
  LEAVE_HALF:  "ลาครึ่งวัน",
  OFFICE_HALF: "เช้าอยู่ออฟฟิศ (เลื่อนออกบ่าย)",
  HOLIDAY:     "วันหยุดพิเศษ",
  WFH:         "WFH (ทำงานที่บ้าน — ไม่ออกหน้างาน)",
};

type FormState = {
  sales_ids: string[];
  date: string;      // วันเริ่ม
  date_to: string;   // วันสิ้นสุด (ว่าง = วันเดียว)
  kind: AvailKind;
  half: "AM" | "PM" | "";
  note: string;
};

function initForm(): FormState {
  return { sales_ids: [], date: "", date_to: "", kind: "LEAVE_FULL", half: "", note: "" };
}

export type AvailRow = {
  id: string;
  sales_id: string;
  date: string;
  kind: AvailKind;
  half: string | null;
  note: string | null;
  sales?: { id: string; name: string; code: string } | null;
};

export function LeaveModal({
  salesList,
  onClose,
  onSaved,
}: {
  salesList: QueueSales[];
  onClose: () => void;
  onSaved: (savedDate?: string, savedRecords?: AvailRow[]) => void;
}) {
  const [f, setF] = useState<FormState>(initForm);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setF((s) => ({ ...s, [k]: v }));

  // Main sales reps only (no assistants in leave UI — assistants don't have independent schedules)
  const mainSales = salesList.filter((s) => s.role === "MAIN");

  const teams = [...new Set(mainSales.map((s) => s.team))];
  const toggle = (id: string) => set("sales_ids", f.sales_ids.includes(id) ? f.sales_ids.filter((x) => x !== id) : [...f.sales_ids, id]);
  const range = f.date ? leaveDates(f.date, f.date_to || undefined) : { dates: [] as string[], error: "" };
  const total = range.dates.length * f.sales_ids.length;
  // ลงครบแต่มีบางรายการที่ลงไว้แล้ว → บอกก่อนปิด
  const [done, setDone] = useState<{ created: AvailRow[]; skipped: number } | null>(null);

  async function save() {
    if (!f.sales_ids.length) { setErr("กรุณาเลือกเซลล์อย่างน้อย 1 คน"); return; }
    if (!f.date) { setErr("กรุณาระบุวันที่"); return; }
    if (range.error) { setErr(range.error); return; }
    if (total > LEAVE_MAX_ROWS) { setErr(`ลงได้ครั้งละไม่เกิน ${LEAVE_MAX_ROWS} รายการ — แบ่งลงทีละช่วง`); return; }
    if (f.kind === "LEAVE_HALF" && !f.half) { setErr("กรุณาระบุช่วงเวลา (เช้า/บ่าย)"); return; }
    setBusy(true); setErr("");
    try {
      const res = await api.post<{ created: AvailRow[]; skipped: number }>("/queue/availability", {
        sales_ids: f.sales_ids,
        date_from: f.date,
        date_to: f.date_to || null,
        kind: f.kind,
        half: f.half || null,
        note: f.note || null,
      });
      const out = { created: res.data?.created ?? [], skipped: res.data?.skipped ?? 0 };
      // ส่งวันเริ่ม + record ที่เพิ่งสร้าง → parent เติมเข้า state ทันที (optimistic, กัน race ตอน refetch)
      if (out.skipped === 0) { onSaved(f.date, out.created); return; }
      setDone(out); setBusy(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
        <div className="absolute inset-0 scrim" />
        <div role="dialog" aria-label="บันทึกวันลาแล้ว" className="relative w-full max-w-md glass rounded-2xl p-5 sm:p-6 fade-in text-sm">
          <h2 className="text-base font-bold text-brand-dark mb-2">{done.created.length ? `บันทึกแล้ว ${done.created.length} รายการ` : "ไม่มีรายการใหม่"}</h2>
          <p className="text-ink-2">ข้าม {done.skipped} รายการ เพราะลงไว้เหมือนกันอยู่แล้ว</p>
          <div className="flex mt-5">
            <button onClick={() => onSaved(f.date, done.created)} className="press rounded-xl px-5 py-2.5 text-sm font-semibold text-white bg-brand shadow-brand ml-auto">ปิด</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 scrim" onClick={onClose} />
      <div className="relative w-full max-w-md glass rounded-2xl p-5 sm:p-6 fade-in">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-bold text-brand-dark flex items-center gap-2">
            <Icon name="calendar" size={17} /> บันทึกวันลา / วันหยุด
          </h2>
          <button onClick={onClose} aria-label="ปิด" className="press text-ink-3 hover:text-ink rounded-lg p-1">
            <Icon name="close" size={17} />
          </button>
        </div>

        <div className="space-y-3 text-sm">
          {/* เซลล์ — เลือกได้หลายคน (ไม่ใช้ <label> ครอบปุ่ม) */}
          <div role="group" aria-label="เซลล์">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs font-medium text-ink-3">เซลล์ * <span className="font-normal">(เลือกได้หลายคน)</span></span>
              <span className="ml-auto flex flex-wrap gap-x-3 text-xs">
                <button type="button" onClick={() => set("sales_ids", mainSales.map((s) => s.id))} className="press text-brand hover:underline py-0.5">ทุกคน</button>
                {teams.length > 1 && teams.map((t) => (
                  <button key={t} type="button" onClick={() => set("sales_ids", mainSales.filter((s) => s.team === t).map((s) => s.id))} className="press text-brand hover:underline py-0.5">{t === "PHUKET" ? "ทีมภูเก็ต" : "ทีม กทม."}</button>
                ))}
                {f.sales_ids.length > 0 && <button type="button" onClick={() => set("sales_ids", [])} className="press text-ink-2 hover:underline py-0.5">ล้าง</button>}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {mainSales.map((s) => {
                const on = f.sales_ids.includes(s.id);
                return (
                  <button key={s.id} type="button" aria-pressed={on} onClick={() => toggle(s.id)}
                    className={`press inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[13px] ${on ? "border-brand bg-brand text-white font-semibold" : "border-slate-300 bg-white text-ink"}`}>
                    {on && <Icon name="check" size={13} />}{s.name}{teams.length > 1 && <span className={on ? "text-white/80" : "text-ink-3"}>· {s.team === "PHUKET" ? "ภูเก็ต" : "กทม."}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ช่วงวันที่ */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-xs font-medium text-ink-3">ตั้งแต่วันที่ *</span>
              <div className="mt-1">
                <DateField value={f.date} onChange={(iso) => setF((s) => ({ ...s, date: iso, date_to: s.date_to && iso && s.date_to < iso ? "" : s.date_to }))} className={inp} aria-label="ตั้งแต่วันที่" />
              </div>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-ink-3">ถึงวันที่ <span className="font-normal">(วันเดียวไม่ต้องใส่)</span></span>
              <div className="mt-1">
                <DateField value={f.date_to} onChange={(iso) => set("date_to", iso)} min={f.date || undefined} className={inp} aria-label="ถึงวันที่" />
              </div>
            </label>
          </div>
          {range.error ? <p className="text-xs text-red-700">{range.error}</p> : total > 0 && (
            <p className="text-xs text-ink-2 bg-white/70 border border-slate-200 rounded-lg px-2.5 py-1.5">
              จะลง <b>{range.dates.length} วัน</b>{range.dates.length > 1 ? ` (${leaveDayLabel(range.dates[0])} – ${leaveDayLabel(range.dates[range.dates.length - 1])} นับทุกวันรวมเสาร์อาทิตย์)` : ` (${leaveDayLabel(range.dates[0])})`} × <b>{f.sales_ids.length} คน</b> = {total} รายการ
            </p>
          )}

          {/* Kind selector */}
          <label className="block">
            <span className="text-xs font-medium text-ink-3">ประเภท *</span>
            <div className="mt-1">
              <select
                value={f.kind}
                onChange={(e) => { set("kind", e.target.value as AvailKind); set("half", ""); }}
                className={inp}
              >
                {(Object.keys(KIND_META) as AvailKind[]).map((k) => (
                  <option key={k} value={k}>{KIND_META[k]}</option>
                ))}
              </select>
            </div>
          </label>

          {/* Half-day picker (only shown for LEAVE_HALF) */}
          {f.kind === "LEAVE_HALF" && (
            <label className="block">
              <span className="text-xs font-medium text-ink-3">ช่วงเวลาที่ลา *</span>
              <div className="mt-1 flex gap-2">
                {(["AM", "PM"] as const).map((h) => (
                  <label key={h} className="flex items-center gap-1.5 cursor-pointer text-ink">
                    <input
                      type="radio"
                      name="half"
                      value={h}
                      checked={f.half === h}
                      onChange={() => set("half", h)}
                      className="accent-brand"
                    />
                    {h === "AM" ? "เช้า (AM)" : "บ่าย (PM)"}
                  </label>
                ))}
              </div>
            </label>
          )}

          {/* Optional note */}
          <label className="block">
            <span className="text-xs font-medium text-ink-3">หมายเหตุ</span>
            <div className="mt-1">
              <input
                value={f.note}
                onChange={(e) => set("note", e.target.value)}
                placeholder="เช่น ไปงานสัมมนา"
                className={inp}
              />
            </div>
          </label>
        </div>

        {err && (
          <p role="alert" className="mt-3 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">
            {err}
          </p>
        )}

        <div className="flex items-center gap-2 mt-5">
          <button
            onClick={save}
            disabled={busy}
            className="press inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold text-white bg-brand shadow-brand disabled:opacity-60"
          >
            <Icon name="check" size={15} /> {busy ? "กำลังบันทึก…" : total > 1 ? `บันทึก ${total} รายการ` : "บันทึก"}
          </button>
          <button onClick={onClose} className="press rounded-xl px-4 py-2.5 text-sm text-ink-2 ml-auto">
            ยกเลิก
          </button>
        </div>
      </div>
    </div>
  );
}

const inp = "w-full glass-soft rounded-lg px-3 py-2 outline-none text-sm";
