"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui";
import Icon from "@/components/Icon";
import { baht } from "@/lib/money";
import { CHANNEL } from "@/lib/constants";
import { LedgerEditModal, ledgerApi } from "@/components/stats/LedgerEditModal";

/**
 * หน้า "สถิติ & KPI" — รื้อใหม่ 9 พ.ย.69 หลังออดิต 3 ทีม (นักบัญชี · นักวิเคราะห์ · QA)
 *   · ทุกคำว่า "ปิดได้/ขาย" = ลูกค้ามัดจำในช่วงที่เลือก (ฐานเดียวทั้งหน้า) · กลุ่ม "ติดตามจากที่ประเมิน" แยกชัด
 *   · ตัวเลขหลักกดดูรายชื่อได้ทุกตัว (ตรวจย้อนกลับได้) · เทียบช่วงก่อนหน้า · เตือนเมื่อข้อมูลโหลดไม่ครบ
 *   · ค่าเงิน null = ไม่มีสิทธิ์ (ซ่อนทั้งคอลัมน์)
 */

type Money = number | null;
type Kind = "NEW" | "OLD" | "ADDON" | "SPECIAL";
type Row = {
  id: string; job_code: string | null; customer_name: string; date: string | null; net: Money; net_vat: Money; sales: string; area: string; src: "bill" | "quote" | "none" | "manual"; stage: string; days?: number | null; note?: string;
  // แก้สมุดบัญชีด้วยมือ (24 พ.ย.69): manual = รายการที่เพิ่มเอง · adj = ช่องที่ตั้งทับ · *_auto = ค่าที่ระบบคิดเอง
  manual: boolean; adj: { net: boolean; deposit: boolean; onsite: boolean; sales?: boolean; fee?: boolean }; net_auto: Money; deposit_auto: Money; onsite_auto: boolean; sales_auto?: string; fee_auto?: Money;
  net_now?: Money; // โหมดยอดขาย KPI: ยอดปัจจุบัน (ยอดขายจริง) ไว้เทียบ
  line: string; assess_date: string | null; deposit: Money; deposit_gross: Money; fee: Money; vat: boolean; kind: Kind; kind_auto: boolean; kind_guess: Kind; onsite: boolean; ledger_note: string; cancelled: boolean;
};
type LeadRow = { assessed: number; won_cohort: number; close_rate: number; deposited: number; revenue: Money; deposit_sum: Money };
type Stats = {
  range: { from: string; to: string; today: string; span_days: number };
  can_finance: boolean;
  can_ledger_edit?: boolean;
  sales_names?: string[];
  warnings: string[];
  summary: {
    assessed: number; quoted: number; quoted_amount: Money; deposited: number; revenue: Money; revenue_vat: Money;
    revenue_from_quote: number; revenue_zero: number; revenue_multi_quote: number; cancelled_after_deposit: number; cancelled_after_deposit_amount: Money; avg_ticket: Money;
    deposit_sum: Money; deposit_gross_sum: Money; fee_sum: Money; kinds: Record<Kind, number>; kinds_amount: Record<Kind, Money>; onsite: number; vat_count: number; kind_auto: number;
    ledger_manual?: number; ledger_edited?: number; ledger_excluded?: number;
    onsite_by_sales: { name: string; n: number }[]; goal_monthly: Money; period: "calendar" | "acct"; mode?: "actual" | "kpi";
    prev: { from: string; to: string; assessed: number; quoted: number; deposited: number; revenue: Money; quoted_amount: Money };
    cohort: { assessed: number; quoted: number; won: number; lost: number; pending: number; quote_rate: number; close_rate: number; close_rate_of_quoted: number; won_amount: Money; pending_amount: Money; lag_median_days: number; immature: boolean };
    quotation_docs: number; ext_quotes: number; ext_pct: number;
  };
  lists: { deposits: Row[]; quoted: Row[]; assessed: Row[]; cohort_won: Row[]; cohort_pending: Row[]; cohort_lost: Row[]; cancelled_after_deposit: Row[]; ledger_excluded?: Row[] };
  byMonth: { month: string; partial: boolean; assessed: number; cohort_won: number; cohort_close_rate: number; quoted: number; quoted_amount: Money; deposited: number; revenue: Money; revenue_vat: Money; deposit_per_quote: number; deposit_sum: Money; fee_sum: Money; kinds: Record<Kind, number>; onsite: number; goal: Money }[];
  byArea: { area: string; assessed: number; deposited: number; revenue: Money }[];
  areaUnknown: number; areaOther: number; areaUnknownDep: number;
  byChannel: { channel: string; assessed: number; deposited: number }[];
  // (0175) ยอดมัดจำแยกตามที่มาของลูกค้า + รหัสแอด — ผลรวมทุกแถว = leadSourceTotal = การ์ดด้านบน
  byLeadSource?: (LeadRow & { source: string; label: string; codes: (LeadRow & { code: string })[] })[];
  leadSourceTotal?: LeadRow;
  leadSourceReady?: boolean;
  topItems: { name: string; quoted_jobs: number; sold_jobs: number; qty: number }[];
  byCategory: { category: string; quoted_jobs: number; quoted_qty: number; quoted_revenue: Money; sold_jobs: number; sold_qty: number; sold_revenue: Money; avg_price: Money }[];
  uncategorizedItems: number;
  bySales: { name: string; assessed: number; other_visits: number; quoted_cohort: number; won_cohort: number; close_rate: number; deposited: number; quoted_amount: Money; sold_amount: Money }[];
  drawing: { done: number; avg_days: number; late: number; byDesigner: { name: string; ref: number | null; done: number; avg_days: number; late: number }[] };
  quotation: { done: number; avg_days: number; median_days: number; no_time: number; buckets: { d0: number; d1_2: number; d3_5: number; d6: number }; cycle_avg_days: number; cycle_median_days: number };
  issues: { total: number; open: number; bySeverity: Record<string, number> };
};

function ymd(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
function monthLabel(ym: string) { const [y, m] = ym.split("-").map(Number); return `${TH_MON[m - 1]} ${(y + 543) % 100}`; }
// รอบบัญชี: คีย์เดือน M = 29 ของเดือน M−1 → 28 ของเดือน M
function acctRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split("-").map(Number);
  return { from: ymd(new Date(y, m - 2, 29)), to: ymd(new Date(y, m - 1, 28)) };
}
function acctLabel(ym: string) { const r = acctRange(ym); return `${fmtDate(r.from)}–${fmtDate(r.to)}`; }
const KIND_TH: Record<Kind, { th: string; short: string; cls: string }> = {
  NEW: { th: "ลูกค้าใหม่", short: "N", cls: "bg-sky-100 text-sky-800" },
  OLD: { th: "ลูกค้าเก่า", short: "O", cls: "bg-violet-100 text-violet-800" },
  ADDON: { th: "งานเพิ่ม", short: "เพิ่ม", cls: "bg-amber-100 text-amber-900" },
  SPECIAL: { th: "พิเศษ (ช่าง/พาร์ตเนอร์)", short: "พิเศษ", cls: "bg-stone-200 text-stone-700" },
};
const fmtDate = (s: string | null | undefined) => { if (!s) return "-"; const [y, m, d] = s.slice(0, 10).split("-"); return `${Number(d)}/${Number(m)}/${(Number(y) + 543) % 100}`; };
const fmtRange = (from: string, to: string) => (from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`);

const PRESETS = [
  { key: "this_month", label: "เดือนนี้" },
  { key: "last_month", label: "เดือนก่อน" },
  { key: "ytd", label: "ปีนี้" },
  { key: "12m", label: "12 เดือน" },
  { key: "last_year", label: "ปีก่อน" },
];
function rangeFor(key: string, period: "calendar" | "acct" = "calendar"): { from: string; to: string } {
  const now = new Date();
  // รอบบัญชี (29→28): "เดือนนี้" = รอบที่วันนี้อยู่ · เดือนที่เลือก = 29 เดือนก่อน → 28 เดือนนั้น
  if (period === "acct") {
    const curKey = now.getDate() >= 29 ? ymd(new Date(now.getFullYear(), now.getMonth() + 1, 1)).slice(0, 7) : ymd(now).slice(0, 7);
    if (key.startsWith("m:")) return acctRange(key.slice(2));
    if (key === "this_month") return { from: acctRange(curKey).from, to: ymd(now) };
    if (key === "last_month") { const [y, m] = curKey.split("-").map(Number); return acctRange(ymd(new Date(y, m - 2, 1)).slice(0, 7)); }
    const [cy, cm] = curKey.split("-").map(Number);
    if (key === "last_year") return { from: acctRange(`${cy - 1}-01`).from, to: acctRange(`${cy - 1}-12`).to };
    if (key === "12m") return { from: acctRange(ymd(new Date(cy, cm - 12, 1)).slice(0, 7)).from, to: ymd(now) };
    return { from: acctRange(`${cy}-01`).from, to: ymd(now) }; // ytd
  }
  if (key.startsWith("m:")) { const [y, m] = key.slice(2).split("-").map(Number); return { from: `${key.slice(2)}-01`, to: ymd(new Date(y, m, 0)) }; }
  if (key === "this_month") return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: ymd(now) };
  if (key === "last_month") return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) };
  if (key === "last_year") return { from: `${now.getFullYear() - 1}-01-01`, to: `${now.getFullYear() - 1}-12-31` };
  if (key === "12m") return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 11, 1)), to: ymd(now) };
  return { from: `${now.getFullYear()}-01-01`, to: ymd(now) }; // ytd
}
function monthOptions(): string[] {
  const now = new Date(); const out: string[] = [];
  for (let i = 0; i < 24; i++) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); }
  return out;
}

const STAGE_TH: Record<string, { th: string; cls: string }> = {
  WON: { th: "มัดจำแล้ว", cls: "bg-emerald-100 text-emerald-800" },
  QUOTED: { th: "ส่งใบแล้ว รอตัดสินใจ", cls: "bg-amber-100 text-amber-900" },
  ASSESSED: { th: "ประเมินแล้ว ยังไม่ส่งใบ", cls: "bg-sky-100 text-sky-800" },
  LOST: { th: "ยกเลิก", cls: "bg-gray-200 text-gray-700" },
};
const SRC_TH: Record<Row["src"], string> = { bill: "จากใบวางบิล", quote: "จากใบเสนอ (ยังไม่มีบิล)", none: "ไม่มียอด", manual: "กรอกเอง" };
const SRC_CLS: Record<Row["src"], string> = { bill: "", quote: "bg-amber-50 text-amber-800", none: "bg-red-50 text-red-700", manual: "bg-sky-50 text-sky-800" };

type TabKey = "stats" | "ledger" | "kpi";
type ModalState = { title: string; rows: Row[]; kind: "money" | "quoted" | "cohort" | "lost" };

export default function StatsPage() {
  const [sel, setSel] = useState("this_month");
  const [tab, setTab] = useState<TabKey>("stats");
  const [data, setData] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [modal, setModal] = useState<ModalState | null>(null);
  const months = useMemo(() => monthOptions(), []);
  const seq = useRef(0);

  // โหมดยอดขาย (เจ้าของสั่ง 10 ธ.ค.69): จริง = ยอดปัจจุบัน · KPI = ยอด ณ ตอนมัดจำ (แก้ใบ/Rev หลังมัดจำยอดไม่เปลี่ยน — แบบสมุดจดมือ)
  //   จำไว้ใน URL (?v=kpi) เปิดลิงก์ตรงเข้าโหมด KPI ได้ · null = ยังไม่ได้อ่าน URL (ยังไม่โหลด กันยิงสองรอบ)
  const [mode, setMode] = useState<"actual" | "kpi" | null>(null);
  useEffect(() => { setMode(new URLSearchParams(window.location.search).get("v") === "kpi" ? "kpi" : "actual"); }, []);
  const switchMode = (m: "actual" | "kpi") => {
    if (m === mode) return;
    setMode(m);
    const u = new URL(window.location.href);
    if (m === "kpi") u.searchParams.set("v", "kpi"); else u.searchParams.delete("v");
    window.history.replaceState(null, "", u.toString());
  };

  // รอบเดือน: ยอดขายจริง = เดือนปฏิทิน (ปุ่มสลับ "รอบบัญชี 29–28" เอาออก 10 ธ.ค.69) · ยอดขาย KPI = ตัดยอดค่าคอมวันที่ 28
  //   ยอดวันที่ 29–31 ยกไปรวมเดือนถัดไป → เดือน M = 29 ของเดือนก่อน → 28 ของเดือน M (เจ้าของสั่ง 10 ธ.ค.69)
  const period: "calendar" | "acct" = mode === "kpi" ? "acct" : "calendar";

  const load = useCallback(async (key: string, per: "calendar" | "acct", md: "actual" | "kpi") => {
    const my = ++seq.current; // กันคำตอบเก่ามาทับเมื่อกดเปลี่ยนช่วงเร็ว ๆ
    setLoading(true); setErr("");
    try {
      const { from, to } = rangeFor(key, per);
      const res = await fetch(`/api/stats?from=${from}&to=${to}&period=${per}${md === "kpi" ? "&mode=kpi" : ""}`, { cache: "no-store" });
      const json = await res.json();
      if (my !== seq.current) return;
      if (!res.ok || !json.success) throw new Error(json.error ?? "โหลดสถิติไม่สำเร็จ");
      setData(json.data as Stats);
    } catch (e) { if (my === seq.current) setErr(e instanceof Error ? e.message : "เกิดข้อผิดพลาด"); }
    finally { if (my === seq.current) setLoading(false); }
  }, []);
  useEffect(() => { if (mode) load(sel, period, mode); }, [sel, period, mode, load]);
  const reload = () => { if (mode) load(sel, period, mode); };

  // ปิด modal ด้วย Esc + ล็อกสกรอลพื้นหลัง
  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setModal(null); };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
  }, [modal]);

  const open = (title: string, rows: Row[], kind: ModalState["kind"] = "money") => setModal({ title, rows, kind });
  const rangeTxt = data ? fmtRange(data.range.from, data.range.to) : "";

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-xl font-bold text-brand-dark flex items-center gap-2.5">
          <span className="text-white rounded-xl w-9 h-9 inline-flex items-center justify-center bg-brand shadow-brand"><Icon name="chart" size={18} /></span>
          สถิติ &amp; KPI
          {mode === "kpi" && <span className="rounded-lg bg-emerald-700 px-2 py-0.5 text-xs font-bold text-white">ยอดขาย KPI</span>}
          {data && <span className="text-sm font-medium text-ink-3">· {rangeTxt}</span>}
        </h1>
        <div className="flex items-center gap-2 flex-wrap">
          <select value={sel.startsWith("m:") ? sel : ""} onChange={(e) => e.target.value && setSel(e.target.value)}
            className="rounded-xl border border-black/10 bg-white px-3 py-1.5 text-sm text-ink-2 shadow-sm">
            <option value="">เลือกเดือน…</option>
            {months.map((m) => <option key={m} value={`m:${m}`}>{monthLabel(m)}</option>)}
          </select>
          <div className="flex gap-1.5 glass rounded-xl p-1">
            {PRESETS.map((r) => (
              <button key={r.key} onClick={() => setSel(r.key)}
                className={`press rounded-lg px-3 py-1.5 text-sm font-medium ${sel === r.key ? "bg-brand text-white shadow-brand" : "text-ink-2 hover:bg-white/60"}`}>{r.label}</button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
        <div className="flex gap-1.5 glass rounded-xl p-1 w-fit" role="group" aria-label="เลือกแบบยอดขาย">
          {([["actual", "ยอดขายจริง"], ["kpi", "ยอดขาย KPI"]] as const).map(([k, th]) => (
            <button key={k} onClick={() => switchMode(k)} aria-pressed={mode === k}
              className={`press rounded-lg px-4 py-1.5 text-sm font-bold ${mode === k ? (k === "kpi" ? "bg-emerald-700 text-white" : "bg-ink text-white") : "text-ink-2 hover:bg-white/60"}`}>{th}</button>
          ))}
        </div>
        <span className="text-[12.5px] text-ink-3">
          {mode === "kpi"
            ? "ยอดงาน ณ ตอนมัดจำ — แก้ใบหรือ Rev หลังมัดจำ ยอดไม่เปลี่ยน · ตัดยอดวันที่ 28 ยอดวันที่ 29–31 ยกไปเดือนถัดไป (แบบสมุดจดมือ · ใช้คิดค่าคอม)"
            : "ยอดงานปัจจุบัน — แก้ใบหรือ Rev หลังมัดจำ ยอดเปลี่ยนตาม"}
        </span>
      </div>

      {data && data.summary.mode === "kpi" && data.can_finance && (() => {
        const ch = data.lists.deposits.filter((r) => !r.cancelled && r.net != null && r.net_now != null && Math.abs((r.net ?? 0) - (r.net_now ?? 0)) >= 1);
        if (!ch.length) return null;
        const diff = ch.reduce((a, r) => a + ((r.net_now ?? 0) - (r.net ?? 0)), 0);
        return (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 flex items-center gap-2 flex-wrap">
            <span>ช่วงนี้มี <b>{ch.length} งาน</b> ที่ยอดเปลี่ยนหลังมัดจำ — ยอดขายจริงตอนนี้{diff >= 0 ? "มากกว่า" : "น้อยกว่า"}ยอด KPI รวม <b>{baht(Math.abs(diff))} บาท</b></span>
            <button onClick={() => open(`งานที่ยอดเปลี่ยนหลังมัดจำ (${ch.length} งาน) — ตัวเลขที่โชว์คือยอด KPI`, ch)} className="press rounded-lg border border-emerald-400 bg-white px-2.5 py-1 text-[12.5px] font-semibold text-emerald-800">ดูรายการ</button>
          </div>
        );
      })()}

      <div className="flex gap-1.5 glass rounded-xl p-1 w-fit">
        {([{ k: "stats", label: "สถิติ", icon: "chart" }, { k: "ledger", label: "สมุดบัญชี (ยอดมัดจำ)", icon: "file" }, { k: "kpi", label: "KPI ทีมงาน", icon: "users" }] as const).map((t) => (
          <button key={t.k} onClick={() => setTab(t.k)}
            className={`press rounded-lg px-4 py-1.5 text-sm font-semibold inline-flex items-center gap-1.5 ${tab === t.k ? "bg-brand text-white shadow-brand" : "text-ink-2 hover:bg-white/60"}`}>
            <Icon name={t.icon} size={15} /> {t.label}
          </button>
        ))}
      </div>

      {data && data.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <b>ข้อมูลบางส่วนโหลดไม่ครบ</b> ตัวเลขบนหน้านี้อาจต่ำกว่าจริง — {data.warnings.join(" · ")}
        </div>
      )}

      {err && !data ? (
        <Card className="p-6"><p className="text-red-700 text-sm">{err}</p></Card>
      ) : loading && !data ? (
        <Card className="p-10"><p className="text-center text-ink-3">กำลังโหลด…</p></Card>
      ) : data ? (
        <div className={`relative transition-opacity ${loading ? "opacity-50 pointer-events-none" : ""}`}>
          {loading && <div className="absolute inset-x-0 top-2 z-10 text-center text-sm font-semibold text-brand">กำลังโหลดช่วงใหม่…</div>}
          {err && <p className="text-red-700 text-sm mb-2">{err}</p>}
          {tab === "stats" ? <StatsTab data={data} open={open} reload={reload} goLedger={() => { setTab("ledger"); window.scrollTo({ top: 0 }); }} />
            : tab === "ledger" ? <LedgerTab data={data} reload={reload} />
            : <KpiTab data={data} open={open} />}
        </div>
      ) : null}

      {modal && <ListModal m={modal} canFin={!!data?.can_finance} onClose={() => setModal(null)} />}
    </div>
  );
}

/* ─────────────────────── ที่มาของลูกค้า (0175) ─────────────────────── */
// อัตราปิด: "25% (2/8)" · ยังไม่มีงานประเมินในช่วง = ขีด
function leadRate(r: LeadRow) {
  return r.assessed ? <>{r.close_rate}% <span className="text-[10.5px] font-normal text-ink-3">({r.won_cohort}/{r.assessed})</span></> : "–";
}
// แถวที่มา 1 แถว + แถวย่อยรายรหัสแอด (ถ้าที่มานั้นมีรหัส)
function LeadRows({ g, canFin }: { g: NonNullable<Stats["byLeadSource"]>[number]; canFin: boolean }) {
  return (
    <>
      <tr className="border-b border-gray-100">
        <td className="py-2 font-semibold text-ink-2">{g.label}</td>
        <td className="text-center tabular-nums text-ink-2">{g.assessed}</td>
        <td className="text-center tabular-nums text-ink-2">{leadRate(g)}</td>
        <td className="text-center tabular-nums font-semibold text-emerald-700">{g.deposited}</td>
        {canFin && <td className="text-right tabular-nums font-semibold text-emerald-700">{baht(g.revenue ?? 0)}</td>}
        {canFin && <td className="text-right tabular-nums text-ink-2">{baht(g.deposit_sum ?? 0)}</td>}
      </tr>
      {g.codes.map((c) => (
        <tr key={c.code || "-"} className="border-b border-gray-100 text-[13px] text-ink-3">
          <td className="py-1.5 pl-5">{c.code ? <span className="font-mono font-semibold text-ink-2">{c.code}</span> : "ไม่มีรหัส"}</td>
          <td className="text-center tabular-nums">{c.assessed}</td>
          <td className="text-center tabular-nums">{leadRate(c)}</td>
          <td className="text-center tabular-nums text-emerald-700">{c.deposited}</td>
          {canFin && <td className="text-right tabular-nums text-emerald-700">{baht(c.revenue ?? 0)}</td>}
          {canFin && <td className="text-right tabular-nums">{baht(c.deposit_sum ?? 0)}</td>}
        </tr>
      ))}
    </>
  );
}

/* ─────────────────────── TAB: สถิติ ─────────────────────── */
type Open = (title: string, rows: Row[], kind?: ModalState["kind"]) => void;

function StatsTab({ data, open, reload, goLedger }: { data: Stats; open: Open; reload: () => void; goLedger: () => void }) {
  const canFin = data.can_finance;
  const s = data.summary, c = s.cohort, L = data.lists;
  const acct = s.period === "acct";
  const moneyMax = useMemo(() => Math.max(1, ...data.byMonth.flatMap((m) => [m.quoted_amount ?? 0, m.revenue ?? 0])), [data]);
  const countMax = useMemo(() => Math.max(1, ...data.byMonth.flatMap((m) => [m.quoted, m.deposited])), [data]);
  const areaMax = useMemo(() => Math.max(1, ...data.byArea.map((a) => a.assessed)), [data]);
  const chMax = useMemo(() => Math.max(1, ...data.byChannel.map((x) => x.assessed)), [data]);
  const itemMax = useMemo(() => Math.max(1, ...data.topItems.map((i) => i.quoted_jobs)), [data]);
  const prevTxt = fmtRange(s.prev.from, s.prev.to);
  const partialNote = data.range.to >= data.range.today ? ` (ถึง ${fmtDate(data.range.today)})` : "";

  return (
    <div className="space-y-4">
      {/* กลุ่ม 1: ที่เกิดขึ้นจริงในช่วงนี้ */}
      <div>
        <div className="text-xs font-semibold text-ink-3 mb-1.5">เกิดขึ้นในช่วงนี้{partialNote} · เทียบกับช่วงก่อนหน้า ({prevTxt})</div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="เข้าประเมินหน้างาน" value={s.assessed} delta={delta(s.assessed, s.prev.assessed)} onClick={() => open(`เข้าประเมินในช่วงนี้ (${s.assessed} งาน)`, L.assessed, "cohort")} />
          <Kpi label="ส่งใบเสนอราคา" value={s.quoted} delta={delta(s.quoted, s.prev.quoted)} color="#1F4E78"
            sub={canFin ? <>ยอดเสนอรวม {baht(s.quoted_amount ?? 0)} บาท{deltaTxt(s.quoted_amount, s.prev.quoted_amount)}</> : undefined}
            onClick={() => open(`ส่งใบเสนอราคาในช่วงนี้ (${s.quoted} งาน)`, L.quoted, "quoted")} />
          <Kpi label="ลูกค้ามัดจำ" value={s.deposited} delta={delta(s.deposited, s.prev.deposited)} color="#0f7a38"
            sub={canFin && s.deposited ? <>เฉลี่ย {baht(s.avg_ticket ?? 0)} บาท/งาน</> : undefined}
            onClick={() => open(`ลูกค้ามัดจำในช่วงนี้ (${s.deposited} งาน)`, L.deposits)} />
          {canFin ? (
            <Kpi label="ยอดขายที่ปิดได้ · ก่อน VAT" value={`${baht(s.revenue ?? 0)} บาท`} delta={delta(s.revenue ?? 0, s.prev.revenue ?? 0)} color="#1F4E78"
              sub={<>หลัง VAT {baht(s.revenue_vat ?? 0)} บาท</>} onClick={() => open(`ยอดขายที่ปิดได้ — ลูกค้ามัดจำในช่วงนี้ (${s.deposited} งาน)`, L.deposits)} />
          ) : <div />}
        </div>
        {canFin && (
          <p className="text-[11px] text-ink-3 mt-1.5 leading-relaxed">
            <b>ยอดขายที่ปิดได้</b> = มูลค่างานของลูกค้าที่ <b>มัดจำในช่วงนี้</b> (นับตามวันมัดจำ ไม่สนว่าประเมินเดือนไหน) · ยอดเต็มมูลค่างาน ไม่ใช่เงินที่เก็บได้ · ก่อน VAT = หลังหักส่วนลด ยังไม่หักภาษี ณ ที่จ่าย · ใช้ยอดใบวางบิล ถ้ายังไม่วางบิลใช้ยอดใบเสนอล่าสุด · ยอดเดือนที่ผ่านมาเปลี่ยนได้ถ้าแก้บิล/ใบเสนอ หรือยกเลิกงานทีหลัง
            {s.revenue_from_quote > 0 && <> · <span className="text-amber-700">{s.revenue_from_quote} งานยังไม่มีใบวางบิล (ใช้ยอดใบเสนอ)</span></>}
            {s.revenue_multi_quote > 0 && <> · <span className="text-amber-700">{s.revenue_multi_quote} งานมีใบเสนอที่ส่งแล้วหลายใบ (ใช้ใบล่าสุดใบเดียว)</span></>}
            {s.revenue_zero > 0 && <> · <span className="text-red-700">{s.revenue_zero} งานไม่มียอด (ไม่มีทั้งบิลและใบเสนอ · ไม่นับในค่าเฉลี่ย)</span></>}
            {s.cancelled_after_deposit > 0 && <> · <button className="underline decoration-dotted text-ink-2" onClick={() => open(`มัดจำในช่วงนี้แล้วยกเลิกภายหลัง (${s.cancelled_after_deposit} งาน)`, L.cancelled_after_deposit, "lost")}>ไม่รวม {s.cancelled_after_deposit} งานที่มัดจำแล้วยกเลิกทีหลัง (เงินมัดจำที่รับไว้ {baht(s.cancelled_after_deposit_amount ?? 0)} บาท รวม VAT)</button></>}
          </p>
        )}
      </div>

      {/* กลุ่ม 2: ติดตามจากที่ประเมินในช่วงนี้ */}
      <div>
        <div className="text-xs font-semibold text-ink-3 mb-1.5">ติดตามผล: งานที่เข้าประเมินในช่วงนี้ ตอนนี้ไปถึงไหน ({c.assessed} งาน)</div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="ส่งใบเสนอแล้ว" value={`${c.quote_rate}%`} color="#1F4E78" sub={<>{c.quoted} จาก {c.assessed} งาน</>} />
          <Kpi label="มัดจำแล้ว (อัตราปิดการขาย)" value={`${c.close_rate}%`} color="#0f7a38"
            sub={<>{c.won} จาก {c.assessed} งาน · คิดเฉพาะที่ส่งใบแล้ว {c.close_rate_of_quoted}%{canFin ? <> · {baht(c.won_amount ?? 0)} บาท</> : null}</>}
            onClick={() => open(`ประเมินช่วงนี้แล้วมัดจำแล้ว (${c.won} งาน)`, L.cohort_won)} />
          <Kpi label="รอตัดสินใจ" value={c.pending} color="#b45309"
            sub={canFin ? <>มูลค่าใบเสนอ {baht(c.pending_amount ?? 0)} บาท</> : <>ยังไม่มัดจำ ยังไม่ยกเลิก</>}
            onClick={() => open(`ประเมินช่วงนี้ ยังรอตัดสินใจ (${c.pending} งาน)`, L.cohort_pending, "cohort")} />
          <Kpi label="ยกเลิก / ไม่ได้งาน" value={c.lost} color="#7d0f15" sub={<>{pctOf(c.lost, c.assessed)}% ของที่ประเมิน</>}
            onClick={() => open(`ประเมินช่วงนี้แล้วยกเลิก (${c.lost} งาน)`, L.cohort_lost, "lost")} />
        </div>
        <p className="text-[11px] text-ink-3 mt-1.5 leading-relaxed">
          ปกติลูกค้าใช้เวลาจากวันประเมินถึงวันมัดจำประมาณ <b>{c.lag_median_days} วัน</b> (ค่ากลางของงานที่ปิดได้ทั้งหมด)
          {c.immature && <span className="text-amber-700"> · ช่วงนี้ยังใหม่ อัตราปิดจะยังต่ำกว่าความจริง เพราะหลายงานยังรอตัดสินใจอยู่</span>}
          {s.quotation_docs > 0 && <> · ใบเสนอราคาที่ออก (นับเอกสาร) {s.quotation_docs} ใบ</>}
        </p>
      </div>

      {/* สมุดบัญชี (ยอดมัดจำ) อยู่แท็บของตัวเอง — ที่นี่แค่สรุปสั้น + ปุ่มไป */}
      <button onClick={goLedger} className="press text-left w-full">
        <Card className="p-4 hover:ring-2 hover:ring-brand/30 flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="text-xs font-semibold text-ink-3">สมุดบัญชี (ยอดมัดจำ) · {fmtRange(data.range.from, data.range.to)}</div>
            <div className="text-sm text-ink-2 mt-0.5 tabular-nums">
              มัดจำ <b>{s.deposited}</b> งาน · ใหม่ {s.kinds.NEW} / เก่า {s.kinds.OLD}{s.kinds.ADDON ? ` / งานเพิ่ม ${s.kinds.ADDON}` : ""}{s.kinds.SPECIAL ? ` / พิเศษ ${s.kinds.SPECIAL}` : ""} · มัดจำหน้างาน {s.onsite}
              {canFin && <> · ยอดมัดจำรับ <b>฿{baht(s.deposit_sum ?? 0)}</b></>}
            </div>
          </div>
          <span className="text-sm font-semibold text-brand inline-flex items-center gap-1">เปิดตารางแจกแจง <Icon name="external" size={14} /></span>
        </Card>
      </button>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* รายเดือน */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-1 flex-wrap gap-2">
            <h3 className="font-bold text-brand-dark">รายเดือน: เสนอราคา → มัดจำ</h3>
            <div className="flex items-center gap-3 text-[11px] text-ink-3">
              <span className="inline-flex items-center gap-1"><span className="w-3 h-2 rounded-sm inline-block bg-sky-400" /> ส่งใบเสนอ</span>
              <span className="inline-flex items-center gap-1"><span className="w-3 h-2 rounded-sm inline-block bg-emerald-600" /> มัดจำ</span>
            </div>
          </div>
          <p className="text-[11px] text-ink-3 mb-3">{acct ? "รอบบัญชี: เดือน M = 29 ของเดือนก่อน → 28 ของเดือน M (แบบที่บัญชีสรุปเทียบเป้า) · " : ""}% = งานที่มัดจำในเดือนนั้น ÷ งานที่ส่งใบเสนอในเดือนนั้น (คนละชุดงานกันได้ — บอกจังหวะ ไม่ใช่อัตราปิดของงานชุดเดียวกัน) · <b>%ปิด (ชุดประเมิน)</b> = งานที่ประเมินเดือนนั้นแล้วมัดจำได้แล้วถึงวันนี้ · ตารางนับทั้งเดือน ส่วนการ์ดด้านบนนับถึงวันสิ้นสุดช่วง — เดือนที่ยังไม่จบอาจต่างกันถ้ามีคิว/นัดลงวันล่วงหน้า</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
                <th className="py-1.5 font-semibold">เดือน</th>
                <th className="font-semibold text-center">ประเมิน</th>
                <th className="font-semibold text-center text-sky-700">ส่งใบเสนอ</th>
                <th className="font-semibold text-center text-emerald-700">มัดจำ</th>
                <th className="font-semibold text-center">มัดจำ/เสนอ</th>
                <th className="font-semibold w-[22%]">{canFin ? "ยอด (ก่อน VAT)" : "จำนวนงาน"}</th>
                {canFin && <th className="font-semibold text-right">ยอดมัดจำรับ</th>}
                <th className="font-semibold text-center">ใหม่/เก่า</th>
                <th className="font-semibold text-center">หน้างาน</th>
                {canFin && <th className="font-semibold text-center">เทียบเป้า</th>}
                <th className="font-semibold text-center">%ปิด (ชุดประเมิน)</th>
              </tr></thead>
              <tbody>
                {data.byMonth.map((m) => (
                  <tr key={m.month} className="border-b border-gray-100 last:border-0">
                    <td className="py-2 font-medium text-ink-2 whitespace-nowrap">{monthLabel(m.month)}{acct && <div className="text-[10px] text-ink-3 font-normal">{acctLabel(m.month)}</div>}{m.partial && <span className="ml-1 text-[10px] text-amber-700">ยังไม่จบเดือน</span>}</td>
                    <td className="text-center tabular-nums text-ink-3">{m.assessed}</td>
                    <td className="text-center tabular-nums text-sky-700 font-semibold">{m.quoted}{canFin && <div className="text-[10.5px] font-normal text-ink-3">{baht(m.quoted_amount ?? 0)} บาท</div>}</td>
                    <td className="text-center tabular-nums text-emerald-700 font-semibold">{m.deposited}{canFin && <div className="text-[10.5px] font-normal text-ink-3">{baht(m.revenue ?? 0)} บาท</div>}</td>
                    <td className="text-center tabular-nums font-semibold">{m.quoted ? `${m.deposit_per_quote}%` : "–"}</td>
                    <td className="py-2 pr-2">
                      <div className="space-y-1">
                        <div className="h-2 rounded bg-gray-100 overflow-hidden"><div className="h-full bg-sky-400" style={{ width: `${((canFin ? (m.quoted_amount ?? 0) : m.quoted) / (canFin ? moneyMax : countMax)) * 100}%` }} /></div>
                        <div className="h-2 rounded bg-gray-100 overflow-hidden"><div className="h-full bg-emerald-600" style={{ width: `${((canFin ? (m.revenue ?? 0) : m.deposited) / (canFin ? moneyMax : countMax)) * 100}%` }} /></div>
                      </div>
                    </td>
                    {canFin && <td className="text-right tabular-nums text-ink-2">{baht(m.deposit_sum ?? 0)}</td>}
                    <td className="text-center tabular-nums text-ink-2">{m.kinds.NEW}/{m.kinds.OLD}{(m.kinds.ADDON + m.kinds.SPECIAL) > 0 && <span className="text-[10.5px] text-ink-3"> +{m.kinds.ADDON + m.kinds.SPECIAL}</span>}</td>
                    <td className="text-center tabular-nums text-ink-3">{m.onsite || "–"}</td>
                    {canFin && <td className="text-center tabular-nums">{(m.goal ?? 0) > 0 ? <span className={(m.revenue ?? 0) >= (m.goal ?? 0) ? "text-emerald-700 font-semibold" : "text-ink-2"}>{Math.round(((m.revenue ?? 0) / (m.goal ?? 1)) * 100)}%</span> : "–"}</td>}
                    <td className="text-center tabular-nums text-ink-2">{m.assessed ? <>{m.cohort_close_rate}% <span className="text-[10.5px] text-ink-3">({m.cohort_won}/{m.assessed})</span></> : "–"}</td>
                  </tr>
                ))}
                {data.byMonth.length === 0 && <tr><td colSpan={canFin ? 11 : 8} className="py-3 text-center text-ink-3">ไม่มีข้อมูล</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        {/* (0175) ยอดมัดจำแยกตามที่มาของลูกค้า / รหัสแอด */}
        {data.byLeadSource && data.leadSourceTotal && (
          <Card className="p-5 lg:col-span-2">
            <h3 className="font-bold text-brand-dark mb-1">ยอดมัดจำแยกตามที่มาของลูกค้า (รหัสแอด)</h3>
            <p className="text-[11px] text-ink-3 mb-3 leading-relaxed">
              ดูว่าแอดตัวไหนพาลูกค้ามาจนมัดจำ · <b>เข้าประเมิน</b> = งานที่ประเมินในช่วงนี้ · <b>อัตราปิด</b> = ในงานที่ประเมินช่วงนี้ มัดจำแล้วกี่งาน · <b>มัดจำ / ยอด</b> = ลูกค้าที่มัดจำในช่วงนี้ (นับตามวันมัดจำ) · แถวรวมตรงกับการ์ดด้านบน · ลูกค้าที่ไม่ได้ระบุที่มาอยู่แถว &quot;ไม่ทราบ&quot; · ลูกค้าเก่าใช้ที่มาเดิมของลูกค้า
              {data.leadSourceReady === false && <span className="text-amber-700"> · ยังไม่ได้เปิดใช้ช่องที่มาของลูกค้าในฐานข้อมูล (ไฟล์ 0175_queue_lead_source.sql) ตอนนี้ทุกงานจึงอยู่แถว &quot;ไม่ทราบ&quot;</span>}
            </p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[620px]">
                <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
                  <th className="py-1.5 font-semibold">ที่มา / รหัสแอด</th>
                  <th className="font-semibold text-center">เข้าประเมิน</th>
                  <th className="font-semibold text-center">อัตราปิด</th>
                  <th className="font-semibold text-center text-emerald-700">มัดจำ (งาน)</th>
                  {canFin && <th className="font-semibold text-right text-emerald-700">ยอดขาย ก่อน VAT (บาท)</th>}
                  {canFin && <th className="font-semibold text-right">ยอดมัดจำรับ (บาท)</th>}
                </tr></thead>
                <tbody>
                  {data.byLeadSource.map((g) => (
                    <LeadRows key={g.source} g={g} canFin={canFin} />
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-gray-300 font-bold text-ink">
                    <td className="py-2">รวม</td>
                    <td className="text-center tabular-nums">{data.leadSourceTotal.assessed}</td>
                    <td className="text-center tabular-nums">{leadRate(data.leadSourceTotal)}</td>
                    <td className="text-center tabular-nums text-emerald-700">{data.leadSourceTotal.deposited}</td>
                    {canFin && <td className="text-right tabular-nums text-emerald-700">{baht(data.leadSourceTotal.revenue ?? 0)}</td>}
                    {canFin && <td className="text-right tabular-nums">{baht(data.leadSourceTotal.deposit_sum ?? 0)}</td>}
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        )}

        {/* พื้นที่ */}
        <Card className="p-5">
          <h3 className="font-bold text-brand-dark mb-1">พื้นที่ลูกค้า</h3>
          <p className="text-[11px] text-ink-3 mb-2.5">เข้าประเมิน = งานที่ประเมินในช่วงนี้ · มัดจำ/ยอดขาย = ลูกค้าที่มัดจำในช่วงนี้</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
                <th className="py-1.5 font-semibold">พื้นที่</th>
                <th className="font-semibold text-center">เข้าประเมิน</th>
                <th className="font-semibold text-center text-emerald-700">มัดจำ</th>
                {canFin && <th className="font-semibold text-right text-emerald-700">ยอดขาย</th>}
              </tr></thead>
              <tbody>
                {data.byArea.map((a) => (
                  <tr key={a.area} className="border-b border-gray-100 last:border-0">
                    <td className="py-1.5 font-medium text-ink-2">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-block h-2 rounded" style={{ width: `${Math.max(4, (a.assessed / areaMax) * 56)}px`, background: "#1F4E78" }} />
                        {a.area}
                      </span>
                    </td>
                    <td className="text-center tabular-nums text-ink-2">{a.assessed}</td>
                    <td className="text-center tabular-nums font-semibold text-emerald-700">{a.deposited}</td>
                    {canFin && <td className="text-right tabular-nums text-ink-2">{baht(a.revenue ?? 0)}</td>}
                  </tr>
                ))}
                {data.byArea.length === 0 && <tr><td colSpan={canFin ? 4 : 3} className="py-3 text-center text-ink-3">ไม่มีข้อมูล</td></tr>}
              </tbody>
            </table>
          </div>
          {(data.areaOther > 0 || data.areaUnknown > 0 || data.areaUnknownDep > 0) && (
            <p className="text-[11px] text-ink-3 mt-2">
              {data.areaOther > 0 && <>* เข้าประเมินอีก {data.areaOther} งานมีที่อยู่แต่ระบุพื้นที่ไม่ได้ </>}
              {data.areaUnknown > 0 && <>· {data.areaUnknown} งานไม่มีที่อยู่ </>}
              {data.areaUnknownDep > 0 && <>· มัดจำอีก {data.areaUnknownDep} งานระบุพื้นที่ไม่ได้ (รวมอยู่ในการ์ดยอดขายแล้ว)</>}
            </p>
          )}
        </Card>

        {/* ช่องทาง */}
        <Card className="p-5">
          <h3 className="font-bold text-brand-dark mb-1">ช่องทางลูกค้า</h3>
          <p className="text-[11px] text-ink-3 mb-2.5">จากช่องทางในคิว/ทะเบียนลูกค้า · แท่ง = เข้าประเมิน · ตัวเลขเขียว = มัดจำในช่วงนี้</p>
          <div className="space-y-2">
            {data.byChannel.map((x) => (
              <div key={x.channel} className="flex items-center gap-2 text-xs">
                <span className="w-20 text-ink-3">{CHANNEL[x.channel as keyof typeof CHANNEL] ?? x.channel}</span>
                <div className="flex-1 h-3 rounded bg-gray-100 overflow-hidden"><div className="h-full" style={{ width: `${(x.assessed / chMax) * 100}%`, background: "#1F4E78" }} /></div>
                <span className="w-10 text-right tabular-nums text-ink-2">{x.assessed}</span>
                <span className="w-14 text-right tabular-nums font-semibold text-emerald-700">มัดจำ {x.deposited}</span>
              </div>
            ))}
          </div>

          <h3 className="font-bold text-brand-dark mt-5 mb-1">ประเภทงานนิยม</h3>
          <p className="text-[11px] text-ink-3 mb-2.5">นับ "จำนวนงาน" ที่มีสินค้านั้นในใบเสนอล่าสุด (ไม่นับซ้ำเมื่อ Rev) · เฉพาะใบที่คิดผ่านระบบ · เขียว = งานที่มัดจำในช่วงนี้</p>
          <div className="space-y-1.5">
            {data.topItems.map((it) => (
              <div key={it.name} className="flex items-center gap-2 text-xs">
                <span className="w-36 truncate text-ink-3" title={it.name}>{it.name}</span>
                <div className="flex-1 h-3 rounded bg-gray-100 overflow-hidden"><div className="h-full bg-sky-400" style={{ width: `${(it.quoted_jobs / itemMax) * 100}%` }} /></div>
                <span className="w-14 text-right tabular-nums text-ink-2">{it.quoted_jobs} งาน</span>
                <span className="w-14 text-right tabular-nums font-semibold text-emerald-700">{it.sold_jobs} ขาย</span>
              </div>
            ))}
            {data.topItems.length === 0 && <p className="text-ink-3 text-sm">ไม่มีข้อมูล</p>}
          </div>
        </Card>

        {/* สินค้าตามหมวด */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-baseline justify-between mb-1 flex-wrap gap-1">
            <h3 className="font-bold text-brand-dark">สินค้าตามหมวด</h3>
            {data.uncategorizedItems > 0 && <span className="text-[11px] text-amber-600">ยังไม่จัดหมวด {data.uncategorizedItems.toLocaleString()} รายการ (ใบพิมพ์เอง/นำเข้า)</span>}
          </div>
          <p className="text-[11px] text-ink-3 mb-3">เสนอ = ใบเสนอล่าสุดของงานที่ส่งใบในช่วงนี้ · ขาย = ใบเสนอล่าสุดของงานที่มัดจำในช่วงนี้ · นับเป็นงาน (ไม่นับซ้ำเมื่อ Rev) · ยอดหักส่วนลดตามสัดส่วนแล้ว ก่อน VAT</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[640px]">
              <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
                <th className="py-2 font-semibold">หมวดสินค้า</th>
                <th className="font-semibold text-center text-sky-700">เสนอ (งาน)</th>
                <th className="font-semibold text-center text-sky-700">เสนอ (จำนวน)</th>
                {canFin && <th className="font-semibold text-right text-sky-700">ยอดเสนอ (บาท)</th>}
                <th className="font-semibold text-center text-emerald-700">ขาย (งาน)</th>
                <th className="font-semibold text-center text-emerald-700">ขาย (จำนวน)</th>
                {canFin && <th className="font-semibold text-right">ราคาเฉลี่ย/หน่วย</th>}
                {canFin && <th className="font-semibold text-right text-emerald-700">ยอดขาย (บาท)</th>}
              </tr></thead>
              <tbody>
                {data.byCategory.map((x) => (
                  <tr key={x.category} className="border-b border-gray-100">
                    <td className="py-2 font-medium text-ink-2">{x.category}</td>
                    <td className="text-center tabular-nums text-ink-3">{x.quoted_jobs.toLocaleString()}</td>
                    <td className="text-center tabular-nums text-ink-3">{x.quoted_qty.toLocaleString()}</td>
                    {canFin && <td className="text-right tabular-nums text-ink-3">{baht(x.quoted_revenue ?? 0)}</td>}
                    <td className="text-center tabular-nums font-semibold text-emerald-700">{x.sold_jobs.toLocaleString()}</td>
                    <td className="text-center tabular-nums font-semibold text-emerald-700">{x.sold_qty.toLocaleString()}</td>
                    {canFin && <td className="text-right tabular-nums text-ink-3">{baht(x.avg_price ?? 0)}</td>}
                    {canFin && <td className="text-right tabular-nums font-semibold text-emerald-700">{baht(x.sold_revenue ?? 0)}</td>}
                  </tr>
                ))}
                {data.byCategory.length === 0 && <tr><td colSpan={canFin ? 8 : 5} className="py-3 text-center text-ink-3">ยังไม่มีข้อมูลหมวด</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>

        {/* นอกระบบ + issues */}
        <Card className="p-4 lg:col-span-2">
          <div className="grid sm:grid-cols-2 gap-4 items-center">
            <div className="flex items-center gap-3">
              <div className="text-xs text-ink-3 shrink-0">ใบเสนอนอกระบบ<br /><span className="text-[10px]">(พิมพ์เอง/นำเข้า · นับเฉพาะใบที่ส่งแล้ว)</span></div>
              <div className="flex-1">
                <div className="flex items-baseline gap-2"><span className="text-lg font-bold tabular-nums text-amber-600">{s.ext_pct}%</span><span className="text-[11px] text-ink-3">{s.ext_quotes}/{s.quotation_docs} ใบ</span></div>
                <div className="relative h-2 rounded-full bg-gray-100 overflow-hidden mt-1">
                  <div className="absolute inset-y-0 left-0 bg-emerald-400" style={{ width: `${100 - s.ext_pct}%` }} />
                  <div className="absolute inset-y-0 right-0 bg-amber-400" style={{ width: `${s.ext_pct}%` }} />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs sm:justify-end flex-wrap">
              <span className="text-ink-3">ปัญหาที่บันทึก ({data.issues.total} · ค้าง {data.issues.open}):</span>
              <SevPill label="สูง" n={data.issues.bySeverity.HIGH ?? 0} cls="bg-red-100 text-red-800" />
              <SevPill label="กลาง" n={data.issues.bySeverity.MEDIUM ?? 0} cls="bg-amber-100 text-amber-900" />
              <SevPill label="ต่ำ" n={data.issues.bySeverity.LOW ?? 0} cls="bg-gray-200 text-gray-700" />
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

/* ─────────────────────── TAB: KPI ─────────────────────── */
function KpiTab({ data, open }: { data: Stats; open: Open }) {
  const canFin = data.can_finance;
  const { drawing, quotation } = data;
  const bkMax = Math.max(1, quotation.buckets.d0, quotation.buckets.d1_2, quotation.buckets.d3_5, quotation.buckets.d6);

  return (
    <div className="space-y-4">
      {/* เซลล์รายคน */}
      <Card className="p-5">
        <h3 className="font-bold text-brand-dark mb-1 flex items-center gap-2"><Icon name="users" size={17} /> เซลล์รายคน</h3>
        <p className="text-[11px] text-ink-3 mb-3 leading-relaxed">
          <b>ประเมิน / ส่งใบ / มัดจำจากประเมิน / %ปิด</b> = งานที่เซลล์คนนั้นเข้าประเมินในช่วงนี้ แล้วตอนนี้ไปถึงไหน ·
          <b> เข้าหน้างานอื่น</b> = คิวที่ไปจริงแล้ว (วัด/เคลียร์แบบ ฯลฯ) ในช่วงนี้ ·
          <b> มัดจำในช่วง / ยอดขาย</b> = ลูกค้าที่มัดจำในช่วงนี้ (ฐานเดียวกับการ์ดยอดขาย) · <b>ยอดเสนอ</b> = งานที่ส่งใบเสนอในช่วงนี้ · เซลล์ยึดจากคิวประเมิน
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
              <th className="py-2 font-semibold">เซลล์</th>
              <th className="font-semibold text-center">ประเมิน</th>
              <th className="font-semibold text-center">เข้าหน้างานอื่น</th>
              <th className="font-semibold text-center">ส่งใบแล้ว</th>
              <th className="font-semibold text-center">มัดจำจากประเมิน</th>
              <th className="font-semibold text-center">% ปิด</th>
              <th className="font-semibold text-center text-emerald-700">มัดจำในช่วง</th>
              {canFin && <th className="font-semibold text-right text-sky-700">ยอดเสนอ (บาท)</th>}
              {canFin && <th className="font-semibold text-right text-emerald-700">ยอดขาย (บาท)</th>}
            </tr></thead>
            <tbody>
              {data.bySales.map((x) => (
                <tr key={x.name} className="border-b border-gray-100 last:border-0">
                  <td className="py-2 font-medium text-ink-2">{x.name}</td>
                  <td className="text-center tabular-nums text-ink-2">
                    {x.assessed ? <button onClick={() => open(`เข้าประเมินในช่วงนี้ — ${x.name}`, data.lists.assessed.filter((r) => r.sales === x.name), "cohort")} className="press underline decoration-dotted underline-offset-2 hover:text-brand">{x.assessed}</button> : 0}
                  </td>
                  <td className="text-center tabular-nums text-ink-3">{x.other_visits}</td>
                  <td className="text-center tabular-nums text-ink-2">{x.quoted_cohort}</td>
                  <td className="text-center tabular-nums text-ink-2">{x.won_cohort}</td>
                  <td className="text-center tabular-nums font-semibold">{x.assessed ? `${x.close_rate}%` : "–"}</td>
                  <td className="text-center tabular-nums font-semibold text-emerald-700">
                    {x.deposited ? <button onClick={() => open(`ลูกค้ามัดจำในช่วงนี้ — ${x.name}`, data.lists.deposits.filter((r) => r.sales === x.name))} className="press underline decoration-dotted underline-offset-2 hover:text-brand">{x.deposited}</button> : 0}
                  </td>
                  {canFin && <td className="text-right tabular-nums text-ink-3">{baht(x.quoted_amount ?? 0)}</td>}
                  {canFin && <td className="text-right tabular-nums font-semibold text-emerald-700">{baht(x.sold_amount ?? 0)}</td>}
                </tr>
              ))}
              {data.bySales.length === 0 && <tr><td colSpan={canFin ? 9 : 7} className="py-4 text-center text-ink-3">ไม่มีข้อมูล</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* เขียนแบบ */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-brand-dark flex items-center gap-2"><Icon name="pencil" size={16} /> เขียนแบบ</h3>
            <Link href="/designer" className="press text-xs text-brand font-semibold inline-flex items-center gap-1 hover:underline">เปิดหน้าเขียนแบบ <Icon name="external" size={13} /></Link>
          </div>
          <div className="grid grid-cols-3 gap-2 mb-4">
            <Mini label="เขียนเสร็จในช่วงนี้" value={drawing.done} />
            <Mini label="ใช้เวลาเฉลี่ย/งาน" value={`${drawing.avg_days} วัน`} color="#1F4E78" />
            <Mini label="เสร็จช้ากว่ากำหนด" value={drawing.late} color={drawing.late ? "#b3151d" : "#0f7a38"} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
                <th className="py-1.5 font-semibold">ผู้เขียนแบบ</th>
                <th className="font-semibold text-center">จำนวนงาน</th>
                <th className="font-semibold text-center">เฉลี่ย (วัน)</th>
                <th className="font-semibold text-center">ช้า</th>
              </tr></thead>
              <tbody>
                {drawing.byDesigner.map((d) => (
                  <tr key={d.ref ?? d.name} className="border-b border-gray-100 last:border-0">
                    <td className="py-1.5 font-medium">
                      {d.ref != null
                        ? <Link href={`/designer?designer=${d.ref}`} className="press text-brand hover:underline">{d.name}</Link>
                        : <span className="text-ink-2">{d.name}</span>}
                    </td>
                    <td className="text-center tabular-nums text-ink-2">{d.done}</td>
                    <td className="text-center tabular-nums text-ink-3">{d.avg_days}</td>
                    <td className={`text-center tabular-nums ${d.late ? "text-red-700 font-semibold" : "text-ink-3"}`}>{d.late}</td>
                  </tr>
                ))}
                {drawing.byDesigner.length === 0 && <tr><td colSpan={4} className="py-3 text-center text-ink-3">ยังไม่มีงานเขียนเสร็จในช่วงนี้</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-ink-3 mt-2">เวลาเฉลี่ย = วันเริ่มเขียน → วันเขียนเสร็จ · “ช้า” = เขียนเสร็จเลยวันกำหนดส่งแบบ · กดชื่อผู้เขียนเพื่อดูงานในบอร์ด</p>
        </Card>

        {/* ใบเสนอราคา */}
        <Card className="p-5">
          <h3 className="font-bold text-brand-dark mb-3 flex items-center gap-2"><Icon name="file" size={16} /> ใบเสนอราคา</h3>
          <div className="grid grid-cols-3 gap-2 mb-4">
            <Mini label="ส่งใบเสนอในช่วงนี้" value={quotation.done} />
            <Mini label="ประเมิน → ส่งใบ (เฉลี่ย)" value={`${quotation.avg_days} วัน`} color="#1F4E78" />
            <Mini label="ส่งใบ → มัดจำ (ค่ากลาง)" value={`${quotation.cycle_median_days} วัน`} color="#0f7a38" />
          </div>
          <h4 className="text-xs font-semibold text-ink-2 mb-2">ใช้เวลาทำใบเสนอ (นับจากวันประเมิน)</h4>
          <div className="space-y-1.5">
            {[
              { label: "ภายในวันเดียว", v: quotation.buckets.d0, c: "#0f7a38" },
              { label: "1–2 วัน", v: quotation.buckets.d1_2, c: "#34d399" },
              { label: "3–5 วัน", v: quotation.buckets.d3_5, c: "#fbbf24" },
              { label: "เกิน 5 วัน", v: quotation.buckets.d6, c: "#b3151d" },
            ].map((b) => (
              <div key={b.label} className="flex items-center gap-2 text-xs">
                <span className="w-24 text-ink-3">{b.label}</span>
                <div className="flex-1 h-3 rounded bg-gray-100 overflow-hidden"><div className="h-full rounded" style={{ width: `${(b.v / bkMax) * 100}%`, background: b.c }} /></div>
                <span className="w-8 text-right tabular-nums text-ink-2">{b.v}</span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-ink-3 mt-3">
            ค่ากลางเวลาทำใบเสนอ {quotation.median_days} วัน{quotation.no_time > 0 ? ` · อีก ${quotation.no_time} งานไม่มีวันประเมิน หรือวันส่งใบมาก่อนวันประเมิน (ไม่นับ)` : ""} ·
            ส่งใบ → มัดจำ เฉลี่ย {quotation.cycle_avg_days} วัน (จากงานที่มัดจำในช่วงนี้)
          </p>
        </Card>
      </div>
    </div>
  );
}

/* ─── modal รายชื่อ ─── */
function ListModal({ m, canFin, onClose }: { m: ModalState; canFin: boolean; onClose: () => void }) {
  const showMoney = canFin && m.kind !== "lost";
  const moneyLabel = m.kind === "quoted" || m.kind === "cohort" ? "ยอดใบเสนอ (บาท)" : "ก่อน VAT (บาท)";
  const sumNet = m.rows.reduce((a, r) => a + (r.net ?? 0), 0), sumVat = m.rows.reduce((a, r) => a + (r.net_vat ?? 0), 0);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={m.title} className="bg-white rounded-t-2xl sm:rounded-2xl w-full sm:max-w-3xl max-h-[85vh] flex flex-col shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-black/10">
          <h3 className="font-bold text-ink">{m.title}</h3>
          <button onClick={onClose} aria-label="ปิด" className="press text-ink-3 hover:text-ink"><Icon name="close" size={20} /></button>
        </div>
        <div className="overflow-y-auto p-3">
          {m.rows.length === 0 ? <p className="text-center text-ink-3 py-6 text-sm">ไม่มีรายการ</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-ink-3 text-xs border-b border-gray-200/70">
                <th className="py-1.5 font-semibold">ลูกค้า</th>
                <th className="font-semibold">พื้นที่</th>
                <th className="font-semibold">เซลล์</th>
                <th className="font-semibold text-center">{m.kind === "money" ? "วันมัดจำ" : m.kind === "quoted" ? "วันส่งใบ" : m.kind === "lost" ? "วันที่" : "วันประเมิน/ส่งใบ"}</th>
                {m.kind === "cohort" && <th className="font-semibold text-center">สถานะ</th>}
                {m.kind === "cohort" && <th className="font-semibold text-center">รอมา</th>}
                {m.kind === "lost" && <th className="font-semibold">เหตุผล</th>}
                {showMoney && <th className="font-semibold text-right">{moneyLabel}</th>}
                {showMoney && m.kind === "money" && <th className="font-semibold text-right">หลัง VAT (บาท)</th>}
              </tr></thead>
              <tbody>
                {m.rows.map((r) => (
                  <tr key={r.id} className="border-b border-gray-100 last:border-0">
                    <td className="py-1.5 text-ink-2">
                      <span className="font-medium">{r.customer_name || "(ไม่มีชื่อ)"}</span>
                      {r.job_code ? <span className="text-[11px] text-ink-3"> · {r.job_code}</span> : ""}
                      {showMoney && m.kind === "money" && r.src !== "bill" && <span className={`ml-1.5 text-[10px] rounded px-1 ${SRC_CLS[r.src]}`}>{SRC_TH[r.src]}</span>}
                    </td>
                    <td className="text-ink-3 text-xs">{r.area}</td>
                    <td className="text-ink-3 text-xs">{r.sales}</td>
                    <td className="text-center tabular-nums text-ink-3 text-xs">{fmtDate(r.date)}</td>
                    {m.kind === "cohort" && <td className="text-center text-[11px]"><span className={`rounded-full px-2 py-0.5 font-semibold ${STAGE_TH[r.stage]?.cls ?? ""}`}>{STAGE_TH[r.stage]?.th ?? r.stage}</span></td>}
                    {m.kind === "cohort" && <td className="text-center tabular-nums text-xs text-ink-3">{r.days != null ? `${r.days} วัน` : "–"}</td>}
                    {m.kind === "lost" && <td className="text-xs text-ink-3">{r.note ?? "-"}</td>}
                    {showMoney && <td className="text-right tabular-nums text-ink-2">{baht(r.net ?? 0)}</td>}
                    {showMoney && m.kind === "money" && <td className="text-right tabular-nums text-ink-2">{baht(r.net_vat ?? 0)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="px-4 py-2.5 border-t border-black/10 text-xs text-ink-3 flex justify-between">
          <span>รวม {m.rows.length} งาน</span>
          {showMoney && <span className="tabular-nums">{moneyLabel.replace(" (บาท)", "")} {baht(sumNet)} บาท{m.kind === "money" ? <> · หลัง VAT {baht(sumVat)} บาท</> : null}</span>}
        </div>
      </div>
    </div>
  );
}

/* ─── ชิ้นส่วน ─── */
const pctOf = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
function delta(cur: number, prev: number): { txt: string; up: boolean | null } | null {
  if (!prev && !cur) return null;
  if (!prev) return { txt: "ใหม่", up: true };
  const p = Math.round(((cur - prev) / prev) * 100);
  return { txt: `${p > 0 ? "+" : ""}${p}%`, up: p > 0 ? true : p < 0 ? false : null };
}
function deltaTxt(cur: Money, prev: Money): string {
  const d = delta(cur ?? 0, prev ?? 0); return d ? ` (${d.txt})` : "";
}
/* ─── เป้ายอดงานต่อเดือน (บัญชี: "ยอดรวมที่ต้องหาทั้งหมด") ─── */
function GoalBar({ goal, got, label, onSaved }: { goal: number; got: number; label: string; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(String(goal));
  const [busy, setBusy] = useState(false);
  const pct = goal ? Math.min(100, Math.round((got / goal) * 100)) : 0;
  const remain = goal - got;
  async function save() {
    const n = Number(String(val).replace(/,/g, "")); if (!Number.isFinite(n) || n < 0) return alert("ใส่ตัวเลขเป้าเป็นบาท");
    setBusy(true);
    try {
      const res = await fetch("/api/stats/goal", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goal: n }) });
      const j = await res.json(); if (!res.ok || !j.success) throw new Error(j.error ?? "บันทึกไม่สำเร็จ");
      setEditing(false); onSaved();
    } catch (e) { alert(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); } finally { setBusy(false); }
  }
  return (
    <Card className="p-4 mt-3">
      <div className="flex items-center justify-between flex-wrap gap-2 text-sm">
        <div><b>เป้ายอดงาน {label}</b> <span className="text-ink-3">฿{baht(goal)}</span></div>
        <div className="tabular-nums">
          ได้แล้ว <b className={remain <= 0 ? "text-emerald-700" : ""}>฿{baht(got)}</b> ({pct}%) ·{" "}
          {remain > 0 ? <>ขาดอีก <b className="text-red-700">฿{baht(remain)}</b></> : <span className="text-emerald-700 font-semibold">ถึงเป้าแล้ว เกิน ฿{baht(-remain)}</span>}
          {!editing && <button onClick={() => { setVal(String(goal)); setEditing(true); }} className="press ml-3 text-xs text-brand underline decoration-dotted">แก้เป้า</button>}
        </div>
      </div>
      <div className="relative h-3 rounded-full bg-gray-100 overflow-hidden mt-2"><div className={`absolute inset-y-0 left-0 rounded-full ${remain <= 0 ? "bg-emerald-600" : "bg-brand"}`} style={{ width: `${pct}%` }} /></div>
      {editing && (
        <div className="flex items-center gap-2 mt-2 text-sm">
          <input value={val} onChange={(e) => setVal(e.target.value)} inputMode="numeric" className="rounded-lg border border-black/10 px-2 py-1 w-40 tabular-nums" />
          <span className="text-ink-3 text-xs">บาท/เดือน (ก่อน VAT) · ใช้กับทุกเดือน</span>
          <button onClick={save} disabled={busy} className="press rounded-lg bg-brand text-white px-3 py-1 text-xs font-semibold disabled:opacity-60">{busy ? "…" : "บันทึก"}</button>
          <button onClick={() => setEditing(false)} className="press text-xs text-ink-3">ยกเลิก</button>
        </div>
      )}
    </Card>
  );
}

/* ─────────────────────── TAB: สมุดบัญชี (ยอดมัดจำ) ─────────────────────── */
//   หน้าตาแบบไฟล์ "ยอดมัดจำ - 2569" ของบัญชี: การ์ดสรุป → เป้า → ตารางแจกแจงแบ่งรายเดือน ตัวหนังสือใหญ่ เต็มกว้าง (เจ้าของ 9 พ.ย.69: "ตารางเล็กเกิน ออกแบบใหม่")
function LedgerTab({ data, reload }: { data: Stats; reload: () => void }) {
  const canFin = data.can_finance;
  const s = data.summary, L = data.lists;
  const acct = s.period === "acct";
  const singleMonth = data.byMonth.length === 1;
  return (
    <div className="space-y-4">
      <div>
        <div className="text-xs font-semibold text-ink-3 mb-1.5">ตามสมุดบัญชี: ลูกค้าที่มัดจำในช่วงนี้ ({s.deposited} งาน · ไม่รวมที่ยกเลิกมัดจำ)</div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {canFin && <Kpi label="ยอดมัดจำที่รับ · ก่อน VAT" value={`฿${baht(s.deposit_sum ?? 0)}`} color="#0f7a38" sub={<>เงินรับจริงรวม VAT ฿{baht(s.deposit_gross_sum ?? 0)} · ค่าประเมิน/3D ฿{baht(s.fee_sum ?? 0)}</>} />}
          <Kpi label="ลูกค้าใหม่ / เก่า" value={<>{s.kinds.NEW} <span className="text-ink-3 text-base">/</span> {s.kinds.OLD}</>} color="#1F4E78"
            sub={<>ใหม่ {pctOf(s.kinds.NEW, s.kinds.NEW + s.kinds.OLD)}% · เก่า {pctOf(s.kinds.OLD, s.kinds.NEW + s.kinds.OLD)}%{canFin ? <> · ฿{baht(s.kinds_amount.NEW ?? 0)} / ฿{baht(s.kinds_amount.OLD ?? 0)}</> : null}</>} />
          <Kpi label="งานเพิ่ม / พิเศษ" value={<>{s.kinds.ADDON} <span className="text-ink-3 text-base">/</span> {s.kinds.SPECIAL}</>}
            sub={<>งานเพิ่ม = ไม่ผ่านประเมิน (ช่างวัดจริง) · พิเศษ = ช่าง/พาร์ตเนอร์</>} />
          <Kpi label="มัดจำหน้างาน" value={s.onsite} color="#b45309"
            sub={s.onsite_by_sales.length ? <>{s.onsite_by_sales.map((x) => `${x.name} ${x.n}`).join(" · ")}</> : <>ลูกค้าจ่ายมัดจำวันเดียวกับที่ประเมิน</>} />
        </div>
        {singleMonth && canFin && (s.goal_monthly ?? 0) > 0 && (
          <GoalBar goal={s.goal_monthly ?? 0} got={s.revenue ?? 0} label={acct ? `รอบบัญชี ${acctLabel(data.byMonth[0].month)}` : monthLabel(data.byMonth[0].month)} onSaved={reload} />
        )}
        <p className="text-[11px] text-ink-3 mt-1.5 leading-relaxed">
          ใหม่/เก่า ระบบตัดสินจากประวัติลูกค้า (คิวติ๊กลูกค้าเก่า · ลูกค้าคนเดิมตามทะเบียน/เบอร์/ชื่อ เคยมีงานก่อนหน้า = เก่า · ไม่มีคิวประเมินและเคยเป็นลูกค้า = งานเพิ่ม · ช่าง/พาร์ตเนอร์ = พิเศษ) — แก้ได้ในตารางด้านล่างถ้าไม่ตรง
          {s.vat_count > 0 && <> · มี VAT {s.vat_count} งาน (บอกเฉย ๆ ยอดทุกตัวเป็นก่อน VAT)</>}
        </p>
      </div>

      <LedgerTable rows={L.deposits} canFin={canFin} onChanged={reload} period={s.period} kpi={s.mode === "kpi"} title={`ลูกค้ามัดจำ ${fmtRange(data.range.from, data.range.to)}`}
        canEdit={!!data.can_ledger_edit} salesNames={data.sales_names ?? []} excluded={L.ledger_excluded ?? []} />
    </div>
  );
}

/* ─── ตารางแจกแจงแบบสมุดบัญชี (คอลัมน์ตามไฟล์ "ยอดมัดจำ" ของบัญชี) ─── */
function monthKeyClient(iso: string | null, period: "calendar" | "acct"): string {
  if (!iso) return "";
  if (period === "calendar" || Number(iso.slice(8, 10)) < 29) return iso.slice(0, 7);
  let y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7)) + 1; if (m > 12) { m = 1; y++; }
  return `${y}-${String(m).padStart(2, "0")}`;
}
type KindFilter = "ALL" | Kind | "ONSITE" | "AUTO";
function LedgerTable({ rows, canFin, onChanged, title, period, kpi, canEdit, salesNames: allSales, excluded }: {
  rows: Row[]; canFin: boolean; onChanged: () => void; title: string; period: "calendar" | "acct"; kpi?: boolean;
  /** แก้สมุดบัญชีด้วยมือได้ (เพิ่มรายการ · แก้ยอด · เอาออก · ตั้งมัดจำหน้างาน) */
  canEdit: boolean; salesNames: string[]; excluded: Row[];
}) {
  const [saving, setSaving] = useState<string | null>(null);
  // หน้าต่างแก้รายการ: undefined = ปิด · null = เพิ่มรายการใหม่ · Row = แก้แถวนั้น
  const [editing, setEditing] = useState<Row | null | undefined>(undefined);
  const cols = canFin ? (canEdit ? 13 : 12) : 9;
  //   ⚠ ทุกการบันทึก = อ่านก้อนเดิม → แก้ → เขียนกลับทั้งก้อน · กด 2 แถวติดกันก่อนตัวแรกเสร็จ ตัวหลังจะทับตัวแรกหาย → ล็อกทั้งตารางระหว่างบันทึก (QA 24 พ.ย.69)
  const locked = saving !== null;
  async function ledgerDo(id: string, fn: () => Promise<unknown>) {
    if (saving !== null) return;
    setSaving(id);
    try { await fn(); onChanged(); }
    catch (e) { alert(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); } finally { setSaving(null); }
  }
  // กดป้ายมัดจำหน้างาน = สลับ ใช่/ไม่ใช่ · สลับกลับมาเท่าที่ระบบดู = เลิกตั้งทับ
  function toggleOnsite(r: Row) {
    const next = !r.onsite;
    ledgerDo(r.id, () => (r.manual ? ledgerApi.putManual(r.id, { onsite: next }) : ledgerApi.patchJob(r.id, { onsite: next === r.onsite_auto ? null : next })));
  }
  function restore(r: Row) { ledgerDo(r.id, () => ledgerApi.patchJob(r.id, { excluded: false })); }
  const [q, setQ] = useState("");
  const [kf, setKf] = useState<KindFilter>("ALL");
  const [salesF, setSalesF] = useState("");
  const salesNames = useMemo(() => [...new Set(rows.map((r) => r.sales))].sort((a, b) => a.localeCompare(b, "th")), [rows]);
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return rows.filter((r) =>
      (!k || [r.customer_name, r.line, r.sales, r.job_code ?? "", r.ledger_note, r.area].join(" ").toLowerCase().includes(k))
      && (kf === "ALL" || (kf === "ONSITE" ? r.onsite : kf === "AUTO" ? r.kind_auto && !r.cancelled : r.kind === kf))
      && (!salesF || r.sales === salesF));
  }, [rows, q, kf, salesF]);
  const live = shown.filter((r) => !r.cancelled);
  const sum = (list: Row[], f: (r: Row) => number) => list.reduce((a, r) => a + f(r), 0);
  const kindsOf = (list: Row[]) => list.reduce((a, r) => { a[r.kind]++; return a; }, { NEW: 0, OLD: 0, ADDON: 0, SPECIAL: 0 } as Record<Kind, number>);
  // แบ่งกลุ่มรายเดือน (เรียงเดือนใหม่ → เก่า · ในเดือนเรียงวันมัดจำเก่า → ใหม่ เหมือนสมุด)
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of shown) { const k = monthKeyClient(r.date, period); const a = m.get(k) ?? []; a.push(r); m.set(k, a); }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([k, list]) => ({ key: k, list: list.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.customer_name.localeCompare(b.customer_name, "th")) }));
  }, [shown, period]);
  const multi = groups.length > 1;

  async function patch(id: string, body: Record<string, unknown>) {
    // รายการที่เพิ่มเอง ไม่มีงานจริงให้แก้ → แก้ที่สมุดบัญชี
    if (id.startsWith("m:")) return ledgerDo(id, () => ledgerApi.putManual(id, "customer_kind" in body ? { kind: body.customer_kind } : { note: body.ledger_note }));
    setSaving(id);
    try {
      const res = await fetch(`/api/jobs/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json(); if (!res.ok || !j.success) throw new Error(j.error ?? "บันทึกไม่สำเร็จ");
      onChanged();
    } catch (e) { alert(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ"); } finally { setSaving(null); }
  }
  function editNote(r: Row) {
    const v = window.prompt("หมายเหตุบัญชี (เช่น มี 2 PO รวมกัน · งานผลิตอย่างเดียว) — เว้นว่างเพื่อลบ", r.ledger_note);
    if (v == null) return; patch(r.id, { ledger_note: v.trim() });
  }
  function exportCsv() {
    const head = ["เดือน", "ลำดับ", "ชื่อลูกค้า", "ไลน์/ชื่อติดต่อ", "รหัสงาน", "เข้าประเมิน", "วันที่มัดจำ", "ยอดมัดจำ (ก่อน VAT)", "เงินมัดจำรับจริง (รวม VAT)", "ค่าประเมิน/3D", "ยอดงานทั้งหมด (ก่อน VAT)", "VAT", "ใหม่/เก่า", "เซลล์", "พื้นที่", "มัดจำหน้างาน", "ที่มายอด", "หมายเหตุ", "สถานะ"];
    const esc = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const lines = [head.join(",")];
    for (const g of groups) {
      let n = 0;
      for (const r of g.list) {
        lines.push([monthLabel(g.key), r.cancelled ? "" : ++n, r.customer_name, r.line, r.job_code ?? "", r.assess_date ?? "", r.date ?? "", canFin ? r.deposit ?? 0 : "", canFin ? r.deposit_gross ?? 0 : "", canFin ? r.fee ?? 0 : "", canFin ? r.net ?? 0 : "", r.vat ? "Vat" : "", KIND_TH[r.kind].short, r.sales, r.area, r.onsite ? "มัดจำหน้างาน" : "", SRC_TH[r.src], r.ledger_note + (r.cancelled ? (r.ledger_note ? " · " : "") + "ยกเลิกมัดจำ: " + (r.note ?? "") : ""), r.cancelled ? "ยกเลิกมัดจำ" : ""].map(esc).join(","));
      }
      const lv = g.list.filter((r) => !r.cancelled), kk = kindsOf(lv);
      if (canFin) lines.push([monthLabel(g.key), "", `รวม ${lv.length} งาน`, "", "", "", "", sum(lv, (r) => r.deposit ?? 0), sum(lv, (r) => r.deposit_gross ?? 0), sum(lv, (r) => r.fee ?? 0), sum(lv, (r) => r.net ?? 0), "", `N ${kk.NEW} · O ${kk.OLD} · เพิ่ม ${kk.ADDON} · พิเศษ ${kk.SPECIAL}`, "", "", `หน้างาน ${lv.filter((r) => r.onsite).length}`, "", "", ""].map(esc).join(","));
    }
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `ยอดมัดจำ-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  const chip = (k: KindFilter, label: string, cls = "") => (
    <button key={k} onClick={() => setKf(k)}
      className={`press rounded-full px-3 py-1 text-[13px] font-semibold border ${kf === k ? "bg-ink text-white border-ink" : `bg-white border-black/10 text-ink-2 hover:bg-gray-50 ${cls}`}`}>{label}</button>
  );
  const th = "py-2.5 px-2 font-semibold text-[12.5px] text-ink-3 whitespace-nowrap";
  const td = "py-2.5 px-2 align-middle";
  const tot = kindsOf(live);

  return (
    <Card className="p-0 overflow-hidden">
      <div className="px-5 pt-4 pb-3 border-b border-gray-200/70">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h3 className="font-bold text-brand-dark text-lg">{title} <span className="text-sm font-medium text-ink-3">· {live.length} งาน{shown.length - live.length ? ` · ยกเลิกมัดจำ ${shown.length - live.length}` : ""}</span></h3>
          <div className="flex items-center gap-2 flex-wrap">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นชื่อ / ไลน์ / รหัสงาน" className="rounded-lg border border-black/10 px-3 py-1.5 text-sm w-52" />
            <select value={salesF} onChange={(e) => setSalesF(e.target.value)} className="rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-sm">
              <option value="">เซลล์ทุกคน</option>
              {salesNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {canEdit && <button onClick={() => setEditing(null)} disabled={locked} title="เพิ่มงานที่ไม่ได้เปิดในระบบ เข้ายอดมัดจำ" className="disabled:opacity-50 press inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-sm font-semibold border border-brand text-brand bg-white"><Icon name="plus" size={15} /> เพิ่มรายการ</button>}
            <button onClick={exportCsv} className="press rounded-lg px-3.5 py-1.5 text-sm font-semibold bg-brand text-white shadow-brand">ส่งออก CSV</button>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap mt-2.5">
          {chip("ALL", "ทั้งหมด")}
          {chip("NEW", `ใหม่ (N) ${tot.NEW}`)}
          {chip("OLD", `เก่า (O) ${tot.OLD}`)}
          {chip("ADDON", `งานเพิ่ม ${tot.ADDON}`)}
          {chip("SPECIAL", `พิเศษ ${tot.SPECIAL}`)}
          {chip("ONSITE", `มัดจำหน้างาน ${live.filter((r) => r.onsite).length}`)}
        </div>
        <p className="text-[12px] text-ink-3 mt-2">ยอดทุกตัวก่อน VAT · ยอดมัดจำของงานที่มี VAT ถอด VAT ออกให้ตรงสมุด (เงินรับจริงดูตอนชี้ที่ตัวเลข / ใน CSV) · <b>ใหม่/เก่า</b> ระบบตัดสินให้จากประวัติลูกค้า (เปลี่ยนได้ในช่องถ้าไม่ตรง) · <b>หมายเหตุ</b> กดที่ช่องเพื่อพิมพ์ · งานที่ยกเลิกหลังมัดจำขึ้นขีดฆ่า ไม่รวมยอด/จำนวน{canEdit && <> · <b>ไม่ตรงกับสมุด</b> กดปุ่ม แก้ ท้ายแถว (แก้ยอด / เอาออก) หรือ เพิ่มรายการ ด้านบน · ป้าย <span className="rounded bg-sky-100 px-1 text-sky-800">แก้เอง</span> = ตัวเลขที่กรอกทับค่าของระบบ</>}</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[14px] min-w-[1180px]">
          <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur"><tr className="text-left border-b border-gray-200">
            <th className={`${th} w-10`}>#</th>
            <th className={th}>ชื่อลูกค้า / ไลน์</th>
            <th className={`${th} text-center`}>เข้าประเมิน</th>
            <th className={`${th} text-center`}>วันมัดจำ</th>
            {canFin && <th className={`${th} text-right`}>ยอดมัดจำ</th>}
            {canFin && <th className={`${th} text-right`}>ค่าประเมิน/3D</th>}
            {canFin && <th className={`${th} text-right`}>ยอดงานทั้งหมด</th>}
            <th className={`${th} text-center`}>VAT</th>
            <th className={`${th} text-center`}>ใหม่/เก่า</th>
            <th className={th}>เซลล์</th>
            <th className={`${th} text-center`}>มัดจำหน้างาน</th>
            <th className={th}>หมายเหตุ</th>
            {canEdit && <th className={`${th} text-center w-14`}>จัดการ</th>}
          </tr></thead>
          {groups.map((g) => {
            const lv = g.list.filter((r) => !r.cancelled), kk = kindsOf(lv);
            let n = 0;
            return (
              <tbody key={g.key} className="border-b-4 border-gray-100">
                {multi && (
                  <tr className="bg-brand/5"><td colSpan={cols} className="px-3 py-2 text-[13.5px] font-bold text-brand-dark">
                    {monthLabel(g.key)}{period === "acct" && <span className="font-medium text-ink-3"> · รอบ {acctLabel(g.key)}</span>}
                    <span className="font-medium text-ink-2"> · {lv.length} งาน{canFin ? ` · ยอดงาน ฿${baht(sum(lv, (r) => r.net ?? 0))} · มัดจำ ฿${baht(sum(lv, (r) => r.deposit ?? 0))}` : ""} · N {kk.NEW} / O {kk.OLD}</span>
                  </td></tr>
                )}
                {g.list.map((r, i) => {
                  const idx = r.cancelled ? null : ++n;
                  return (
                    <tr key={r.id} className={`border-b border-gray-100 ${i % 2 ? "bg-gray-50/50" : ""} ${r.cancelled ? "text-ink-3 line-through decoration-red-400/70" : ""} ${saving === r.id ? "opacity-50" : ""}`}>
                      <td className={`${td} tabular-nums text-ink-3`}>{idx ?? ""}</td>
                      <td className={`${td} no-underline`}>
                        <div className="font-semibold text-ink-1 text-[15px] leading-tight">{r.customer_name || "(ไม่มีชื่อ)"}
                          {r.cancelled && <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 no-underline align-middle">ยกเลิกมัดจำ</span>}
                          {r.manual && <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-800 align-middle" title="รายการที่เพิ่มเอง ไม่มีงานในระบบ">เพิ่มเอง</span>}
                        </div>
                        <div className="text-[12px] text-ink-3 mt-0.5 truncate max-w-[260px]" title={r.line}>{r.line || "–"}{r.job_code && <span> · {r.job_code}</span>}</div>
                      </td>
                      <td className={`${td} text-center tabular-nums text-ink-3`}>{r.kind === "ADDON" ? <span className="text-[12px]">ไม่ผ่านประเมิน</span> : fmtDate(r.assess_date)}</td>
                      <td className={`${td} text-center tabular-nums font-medium`}>{fmtDate(r.date)}{period === "acct" && r.date && Number(r.date.slice(8, 10)) >= 29 && <div className="text-[11px] font-normal text-emerald-800" title="มัดจำวันที่ 29–31 ของเดือนก่อน ยกมารวมเดือนนี้">ยกมา</div>}</td>
                      {canFin && <td className={`${td} text-right tabular-nums`} title={r.vat ? `รับจริงรวม VAT ${baht(r.deposit_gross ?? 0)} บาท` : undefined}>{baht(r.deposit ?? 0)}
                        {r.adj.deposit && <div className="text-[11px] text-sky-800" title={`ระบบคิดได้ ${baht(r.deposit_auto ?? 0)} บาท`}><span className="rounded bg-sky-100 px-1">แก้เอง</span> เดิม {baht(r.deposit_auto ?? 0)}</div>}</td>}
                      {canFin && <td className={`${td} text-right tabular-nums text-ink-3`}>{(r.fee ?? 0) ? baht(r.fee ?? 0) : "–"}
                        {r.adj.fee && <div className="text-[11px] text-sky-800" title={`ระบบคิดได้ ${baht(r.fee_auto ?? 0)} บาท`}><span className="rounded bg-sky-100 px-1">แก้เอง</span> เดิม {baht(r.fee_auto ?? 0)}</div>}</td>}
                      {canFin && <td className={`${td} text-right tabular-nums font-bold text-[15px]`}>{baht(r.net ?? 0)}
                        {r.src === "quote" && <div className="text-[11px] font-normal text-amber-700">จากใบเสนอ ยังไม่วางบิล</div>}
                        {r.src === "none" && <div className="text-[11px] font-normal text-red-700">ไม่มียอด</div>}
                        {r.adj.net && <div className="text-[11px] font-normal text-sky-800" title={`ระบบคิดได้ ${baht(r.net_auto ?? 0)} บาท`}><span className="rounded bg-sky-100 px-1">แก้เอง</span> เดิม {baht(r.net_auto ?? 0)}</div>}
                        {kpi && r.net_now != null && Math.abs((r.net ?? 0) - r.net_now) >= 1 && <div className="text-[11px] font-normal text-emerald-800" title="ยอดในหน้า ยอดขายจริง (แก้ใบหลังมัดจำแล้วเปลี่ยนตาม)">ยอดจริงตอนนี้ {baht(r.net_now)}</div>}</td>}
                      <td className={`${td} text-center text-[12.5px] text-ink-3`}>{r.vat ? "Vat" : ""}</td>
                      <td className={`${td} text-center`}>
                        {r.cancelled ? <span className="text-[12px]">{KIND_TH[r.kind].short}</span> : (
                          <select value={r.kind} disabled={locked} onChange={(e) => patch(r.id, { customer_kind: e.target.value })}
                            title={r.kind_auto ? `ระบบตัดสินจากประวัติลูกค้า: ${KIND_TH[r.kind].th}` : `ตั้งเอง: ${KIND_TH[r.kind].th}`}
                            className={`rounded-lg px-2 py-1 text-[13px] font-bold border-0 cursor-pointer ${KIND_TH[r.kind].cls}`}>
                            {(Object.keys(KIND_TH) as Kind[]).map((k) => <option key={k} value={k}>{KIND_TH[k].short} — {KIND_TH[k].th}</option>)}
                          </select>
                        )}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>{r.sales}
                        {r.adj.sales && <div className="text-[11px] text-sky-800" title={`ระบบดูว่าเป็น ${r.sales_auto ?? "-"}`}><span className="rounded bg-sky-100 px-1">แก้เอง</span> เดิม {r.sales_auto ?? "-"}</div>}</td>
                      <td className={`${td} text-center`}>
                        {canEdit && !r.cancelled ? (
                          <button onClick={() => toggleOnsite(r)} disabled={locked}
                            title={`กดเพื่อเปลี่ยนเป็น ${r.onsite ? "ไม่ใช่มัดจำหน้างาน" : "มัดจำหน้างาน"}${r.adj.onsite ? ` · ตั้งเอง (ระบบดูว่า${r.onsite_auto ? "ใช่" : "ไม่ใช่"})` : ""}`}
                            className={`press rounded-md px-2 py-0.5 text-[12px] font-semibold ${r.onsite ? "bg-amber-100 text-amber-900" : "text-ink-3/40 hover:bg-gray-100 hover:text-ink-3"}`}>
                            {r.onsite ? "หน้างาน" : "–"}{r.adj.onsite && <span className="ml-1 text-sky-700" aria-label="ตั้งเอง">●</span>}
                          </button>
                        ) : r.onsite && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[12px] font-semibold text-amber-900">หน้างาน</span>}
                      </td>
                      <td className={`${td} text-[13px] text-ink-3 max-w-[240px]`}>
                        <button onClick={() => !r.cancelled && editNote(r)} className={`press text-left w-full ${r.cancelled ? "cursor-default" : "hover:text-brand"}`} title="กดเพื่อแก้หมายเหตุ">
                          {r.ledger_note || (r.cancelled ? "" : <span className="text-ink-3/50">＋ หมายเหตุ</span>)}
                          {r.cancelled && <span className="text-red-700"> เหตุผล: {r.note}</span>}
                        </button>
                      </td>
                      {canEdit && (
                        <td className={td + " text-center"}>
                          {!r.cancelled && (
                            <button onClick={() => setEditing(r)} disabled={locked} title={r.manual ? "แก้ / ลบ รายการที่เพิ่มเอง" : "แก้ยอดงาน ยอดมัดจำ ค่าประเมิน ชื่อคนประเมิน หรือเอารายการนี้ออก"}
                              className="press inline-flex items-center gap-1 rounded-lg border border-black/10 bg-white px-2 py-1 text-[12.5px] font-semibold text-ink-2 hover:border-brand hover:text-brand">
                              <Icon name="pencil" size={13} /> แก้
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
                {multi && canFin && (
                  <tr className="bg-gray-50 font-semibold text-[13.5px]">
                    <td className={td} colSpan={4}>รวม {monthLabel(g.key)} · {lv.length} งาน</td>
                    <td className={`${td} text-right tabular-nums`}>{baht(sum(lv, (r) => r.deposit ?? 0))}</td>
                    <td className={`${td} text-right tabular-nums`}>{baht(sum(lv, (r) => r.fee ?? 0))}</td>
                    <td className={`${td} text-right tabular-nums text-emerald-700`}>{baht(sum(lv, (r) => r.net ?? 0))}</td>
                    <td className={`${td} text-center font-normal text-ink-3`}>{lv.filter((r) => r.vat).length}</td>
                    <td className={`${td} text-center text-[12px] whitespace-nowrap`}>N {kk.NEW} · O {kk.OLD}</td>
                    <td />
                    <td className={`${td} text-center text-amber-800`}>{lv.filter((r) => r.onsite).length || ""}</td>
                    <td />
                    {canEdit && <td />}
                  </tr>
                )}
              </tbody>
            );
          })}
          {shown.length === 0 && <tbody><tr><td colSpan={cols} className="py-8 text-center text-ink-3">ไม่มีรายการ</td></tr></tbody>}
          <tfoot><tr className="border-t-2 border-gray-300 bg-white font-bold text-[14.5px]">
            <td className={td} colSpan={4}>รวมทั้งหมด {live.length} งาน{shown.length - live.length ? <span className="font-medium text-ink-3"> (ไม่รวมยกเลิกมัดจำ {shown.length - live.length})</span> : null}</td>
            {canFin && <td className={`${td} text-right tabular-nums`}>{baht(sum(live, (r) => r.deposit ?? 0))}</td>}
            {canFin && <td className={`${td} text-right tabular-nums`}>{baht(sum(live, (r) => r.fee ?? 0))}</td>}
            {canFin && <td className={`${td} text-right tabular-nums text-emerald-700`}>{baht(sum(live, (r) => r.net ?? 0))}</td>}
            <td className={`${td} text-center font-normal text-ink-3`}>{live.filter((r) => r.vat).length}</td>
            <td className={`${td} text-center text-[12.5px] whitespace-nowrap`}>N {tot.NEW} · O {tot.OLD}{tot.ADDON ? ` · เพิ่ม ${tot.ADDON}` : ""}{tot.SPECIAL ? ` · พิเศษ ${tot.SPECIAL}` : ""}</td>
            <td />
            <td className={`${td} text-center text-amber-800`}>{live.filter((r) => r.onsite).length || ""}</td>
            <td />
            {canEdit && <td />}
          </tr></tfoot>
        </table>
      </div>

      {/* รายการที่ถูกเอาออกจากยอดมัดจำ — ไม่รวมในตัวเลขไหนเลย · เอากลับได้ */}
      {excluded.length > 0 && (
        <div className="px-5 py-3.5 border-t border-gray-200/70 bg-gray-50/60">
          <div className="text-[13px] font-bold text-ink-2">เอาออกจากยอดมัดจำแล้ว {excluded.length} รายการ <span className="font-medium text-ink-3">· ไม่ถูกนับเป็นยอดมัดจำ/ยอดขายในหน้านี้ (งานและเอกสารจริงยังอยู่ครบ)</span></div>
          <div className="mt-2 divide-y divide-gray-200/70">
            {excluded.map((r) => (
              <div key={r.id} className={`flex items-center gap-3 flex-wrap py-1.5 text-[13.5px] ${saving === r.id ? "opacity-50" : ""}`}>
                <span className="font-semibold text-ink-2">{r.customer_name || "(ไม่มีชื่อ)"}</span>
                <span className="text-ink-3 text-[12.5px]">{r.job_code ?? ""} · มัดจำ {fmtDate(r.date)} · {r.sales}{canFin ? ` · ยอดงาน ${baht(r.net ?? 0)} บาท · มัดจำ ${baht(r.deposit ?? 0)} บาท` : ""}</span>
                {canEdit && <button onClick={() => restore(r)} disabled={locked} className="press ml-auto rounded-lg border border-black/10 bg-white px-2.5 py-1 text-[12.5px] font-semibold text-brand">เอากลับ</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {editing !== undefined && (
        <LedgerEditModal row={editing} salesNames={allSales} kpi={kpi} onClose={() => setEditing(undefined)} onSaved={onChanged} />
      )}
    </Card>
  );
}

function Kpi({ label, value, color, sub, delta: d, onClick }: { label: string; value: React.ReactNode; color?: string; sub?: React.ReactNode; delta?: ReturnType<typeof delta>; onClick?: () => void }) {
  const inner = (
    <Card className={`p-4 h-full ${onClick ? "hover:ring-2 hover:ring-brand/30" : ""}`}>
      <div className="text-xs font-medium text-ink-3 flex items-center gap-1">{label}{onClick && <Icon name="search" size={11} />}</div>
      <div className="flex items-baseline gap-2 mt-1.5">
        <div className="text-xl sm:text-2xl font-extrabold tabular-nums" style={{ color: color ?? "#1f2127" }}>{value}</div>
        {d && <span className={`text-[11px] font-semibold tabular-nums ${d.up === true ? "text-emerald-700" : d.up === false ? "text-red-700" : "text-ink-3"}`} title="เทียบช่วงก่อนหน้า">{d.txt}</span>}
      </div>
      {sub != null && <div className="text-[11px] text-ink-3 mt-0.5 tabular-nums">{sub}</div>}
    </Card>
  );
  return onClick ? <button onClick={onClick} className="press text-left w-full h-full">{inner}</button> : inner;
}
function Mini({ label, value, color }: { label: string; value: React.ReactNode; color?: string }) {
  return (
    <div className="rounded-xl border border-gray-200/70 bg-white/50 p-3 text-center">
      <div className="text-xl font-extrabold tabular-nums" style={{ color: color ?? "#1f2127" }}>{value}</div>
      <div className="text-[11px] text-ink-3 mt-0.5">{label}</div>
    </div>
  );
}
function SevPill({ label, n, cls }: { label: string; n: number; cls: string }) {
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-semibold ${cls}`}>{label} {n}</span>;
}
