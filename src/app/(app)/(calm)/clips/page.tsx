"use client";

/**
 * ระบบตัดคลิป — หน้าออฟฟิศ (เจ้าของ 4 ธ.ค.69: "ชั้นคนตรวจคลิป + โยนคลิปให้ไปทำ งงไปหมด ไม่มีระบบ สั่งแก้ก็ไม่มีกำหนด"
 *   ย้ายจาก Google Sheet เพราะ "เอกเซลดูยากมาก")
 *   กระดานแยกคอลัมน์ตามสถานะ → เห็นทันทีว่าคลิปไหนรอตรวจ / เลยกำหนด / ใครถืออะไร · แผนโพสต์ 14 วัน · กติกา
 *   คนตัด (เบนซ์ · เวฟ) ใช้ลิงก์ทีมตัด /clip-team/<token> · ตรรกะทั้งหมด src/lib/clips.ts (0177)
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Link2, ExternalLink, X, AlertTriangle, Clock, CheckCircle2, ChevronDown, Trash2, Copy, PencilLine } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import DateField from "@/components/ui/DateField";
import {
  CLIP_STATUS_LABEL, CLIP_STATUS_CLS, CLIP_RULES, ACTION_LABEL, MAX_REVISE_ROUNDS, REVISE_WORKDAYS,
  clipCode, dueInfo, postRisk, waitingReviewDays, editorLoads, editorNames, postPlan, clipSort,
  addWorkdays, addDays, thaiToday, thaiDay, newClipDefaults, isSunday,
  CLIP_REVIEWER, REVIEW_SLOW_DAYS, reviewerDesk, reviseMessage, type ReviewerDesk,
  type Clip, type ClipStatus, type ClipAction, type DueTone, type ClipEvent,
} from "@/lib/clips";

// ── สไตล์ (ธีมสบายตาเดียวกับหน้าคิวงานพื้น) ─────────────────────────────────
const fieldCls =
  "w-full bg-white text-slate-900 text-[15px] px-2.5 py-2 rounded-lg border border-slate-300 " +
  "focus:border-[#1F4E78] focus:ring-2 focus:ring-[#1F4E78]/20 outline-none placeholder-slate-500 min-h-[40px]";
const labelCls = "block text-[13px] font-medium text-slate-700 mb-1";
const btnPrimary = "bg-[#1F4E78] hover:bg-[#183d5e] text-white";
const btnPlain = "bg-white hover:bg-slate-50 border border-slate-300 text-slate-800";
const btnBase = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed";
const DUE_CLS: Record<DueTone, string> = {
  late: "bg-rose-100 text-rose-800 border-rose-300",
  today: "bg-orange-100 text-orange-800 border-orange-300",
  soon: "bg-amber-50 text-amber-800 border-amber-200",
  ok: "bg-slate-50 text-slate-700 border-slate-200",
  none: "",
};

type ListData = { clips: Clip[]; today: string; needsMigration: boolean; dbMsg?: string };

// คอลัมน์กระดาน = งานของคนตัดเท่านั้น · ผ่านแล้ว/ตั้งเวลา/โพสต์แล้ว ไม่ขึ้นกระดาน ไปอยู่แท็บ "งานของนาว" ที่เดียว (เจ้าของ 7 ธ.ค.69)
const COLUMNS: { key: string; title: string; hint: string; statuses: ClipStatus[] }[] = [
  { key: "todo", title: "รอตัด", hint: "สั่งแล้ว ยังไม่เริ่ม", statuses: ["todo"] },
  { key: "editing", title: "กำลังตัด", hint: "อยู่ในมือคนตัด", statuses: ["editing"] },
  { key: "review", title: "รอตรวจ", hint: `${CLIP_REVIEWER}ตรวจ`, statuses: ["review"] },
  { key: "revise", title: "รอแก้", hint: "สั่งแก้แล้ว มีกำหนดส่ง", statuses: ["revise"] },
];

/** ลิงก์ที่กดเปิดได้ (กันค่าแปลก ๆ เช่น javascript:) */
const safeHref = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);
const TAB_KEYS = ["desk", "board", "post", "plan", "rules"] as const;
type TabKey = (typeof TAB_KEYS)[number];
const TAB_KEY = "clips.tab";
const errMsg = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");

export default function ClipsPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["clips"],
    queryFn: async () => (await api.get<ListData>("/clips")).data,
    refetchInterval: 60_000,
  });
  // แท็บ "desk" = โต๊ะงานของนาว (ตรวจ · ส่งแก้ · ลงโพสต์) — เจ้าของ 7 ธ.ค.69 · จำแท็บล่าสุดไว้ในเครื่อง · เปิดตรงได้ด้วย /clips?tab=desk
  const [tab, setTabRaw] = useState<TabKey>("board");
  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("tab");
      const saved = fromUrl || localStorage.getItem(TAB_KEY);
      if (saved && (TAB_KEYS as readonly string[]).includes(saved)) setTabRaw(saved as TabKey);
    } catch { /* ignore */ }
  }, []);
  const setTab = (t: TabKey) => { setTabRaw(t); try { localStorage.setItem(TAB_KEY, t); } catch { /* ignore */ } };
  const [who, setWho] = useState<string>("ทั้งหมด");
  const [openId, setOpenId] = useState<string | null>(null);
  const [reviseFor, setReviseFor] = useState<string | null>(null);   // เปิดหน้าต่างพร้อมฟอร์มสั่งแก้
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [showPosted, setShowPosted] = useState(false);
  const [showHold, setShowHold] = useState(false);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const clips = q.data?.clips ?? [];
  const today = q.data?.today ?? "";
  const names = useMemo(() => editorNames(clips), [clips]);
  const loads = useMemo(() => (today ? editorLoads(clips, today, names) : []), [clips, today, names]);
  const shown = useMemo(() => clips.filter((c) =>
    who === "ทั้งหมด" ? true : who === "ยังไม่มีคนตัด" ? !(c.editor ?? "").trim() : (c.editor ?? "").trim() === who), [clips, who]);
  const sorted = useMemo(() => (today ? [...shown].sort(clipSort(today)) : shown), [shown, today]);
  const desk = useMemo(() => reviewerDesk(clips, today), [clips, today]);
  const passedCount = clips.filter((c) => c.status === "approved" || c.status === "scheduled").length;
  const postedList = useMemo(() => clips.filter((c) => c.status === "posted").sort((a, b) => String(b.posted_at ?? "").localeCompare(String(a.posted_at ?? ""))), [clips]);
  const needSchedule = clips.filter((c) => c.status === "approved").length;   // ผ่านแล้วแต่ยังไม่ลงเวลาโพสต์
  const riskCount = today ? clips.filter((c) => postRisk(c, today).risk).length : 0;
  // นับจากทุกคลิป (รวมคลิปที่ยังไม่มีคนตัด — ไม่อยู่ในสรุปรายคน)
  const lateCount = today ? clips.filter((c) => dueInfo(c, today).tone === "late").length : 0;
  const openClip = clips.find((c) => c.id === openId) ?? null;

  const refresh = () => qc.invalidateQueries({ queryKey: ["clips"] });
  const replaceLocal = (c: Clip) => qc.setQueryData<ListData>(["clips"], (old) => old ? { ...old, clips: old.clips.map((x) => (x.id === c.id ? c : x)) } : old);

  async function doAction(c: Clip, action: ClipAction, extra: { note?: string; due?: string; link?: string } = {}): Promise<boolean> {
    try {
      const r = await api.patch<Clip>(`/clips/${c.id}`, { action, ...extra, updated_at: c.updated_at });
      replaceLocal(r.data);
      const warn = (r.meta as { warn?: string } | undefined)?.warn;
      setToast({ text: warn ? `${ACTION_LABEL[action]} แล้ว · ${warn}` : `${clipCode(c.clip_no)} ${ACTION_LABEL[action]} แล้ว`, bad: !!warn });
      return true;
    } catch (e) {
      setToast({ text: errMsg(e), bad: true });
      if (e instanceof ApiError && (e.status === 409 || e.status === 422 || e.status === 404)) refresh();
      return false;
    }
  }

  // จิ้มเปลี่ยนสถานะตรง ๆ (ข้ามขั้นได้) — เจ้าของ 4 ธ.ค.69
  async function doSet(c: Clip, to: ClipStatus, extra: { note?: string; due?: string } = {}): Promise<boolean> {
    try {
      const r = await api.patch<Clip>(`/clips/${c.id}`, { set: to, ...extra, updated_at: c.updated_at });
      replaceLocal(r.data);
      const warn = (r.meta as { warn?: string } | undefined)?.warn;
      setToast({ text: `${clipCode(c.clip_no)} → ${CLIP_STATUS_LABEL[to]}${warn ? ` · ${warn}` : ""}`, bad: !!warn });
      return true;
    } catch (e) {
      setToast({ text: errMsg(e), bad: true });
      if (e instanceof ApiError && (e.status === 409 || e.status === 422 || e.status === 404)) refresh();
      return false;
    }
  }
  const openRevise = (id: string) => { setReviseFor(id); setOpenId(id); };
  // แก้วันโพสต์จากเช็คลิสต์ (แถวเดียว ช่องเดียว)
  async function saveDate(c: Clip, date: string): Promise<boolean> {
    try {
      const r = await api.patch<Clip>(`/clips/${c.id}`, { fields: { post_date: date }, updated_at: c.updated_at });
      replaceLocal(r.data);
      setToast({ text: `${clipCode(c.clip_no)} วันโพสต์ → ${thaiDay(date)}` });
      return true;
    } catch (e) {
      setToast({ text: errMsg(e), bad: true });
      if (e instanceof ApiError && (e.status === 409 || e.status === 404)) refresh();
      return false;
    }
  }

  // ก๊อปข้อความส่งแก้ไปวางไลน์ให้คนตัด
  async function copyRevise(c: Clip) {
    try {
      await navigator.clipboard.writeText(reviseMessage(c));
      setToast({ text: `คัดลอกข้อความส่งแก้ ${clipCode(c.clip_no)} แล้ว — วางในไลน์ให้${c.editor || "คนตัด"}ได้เลย` });
    } catch {
      setToast({ text: "คัดลอกไม่สำเร็จ ลองใหม่", bad: true });
    }
  }

  async function copyTeamLink() {
    try {
      const r = await api.get<{ url: string }>("/clips/link");
      await navigator.clipboard.writeText(r.data.url);
      setToast({ text: "คัดลอกลิงก์ทีมตัดแล้ว — ส่งให้เบนซ์/เวฟ ในไลน์ได้เลย" });
    } catch (e) {
      setToast({ text: errMsg(e), bad: true });
    }
  }
  async function openTeamLink() {
    try {
      const r = await api.get<{ url: string }>("/clips/link");
      window.open(r.data.url, "_blank", "noopener");
    } catch (e) {
      setToast({ text: errMsg(e), bad: true });
    }
  }

  if (q.isLoading) return <div className="p-6 text-slate-600">กำลังโหลด…</div>;
  if (q.error) return <div className="p-6 text-rose-700">โหลดไม่สำเร็จ: {errMsg(q.error)}</div>;

  return (
    <div className="space-y-4 max-w-[1500px] mx-auto">
      {/* หัวหน้า */}
      <div className="flex flex-wrap items-end gap-3 justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ระบบตัดคลิป</h1>
          <p className="text-sm text-slate-600">สั่งงาน · ตรวจ · สั่งแก้ มีกำหนดส่ง · แผนโพสต์ — คนตัดกดเริ่ม/ส่งตรวจผ่านลิงก์ทีมตัด · {CLIP_REVIEWER}ตรวจ ส่งแก้ และลงโพสต์</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={`${btnBase} ${btnPlain}`} onClick={copyTeamLink} disabled={q.data?.needsMigration}><Link2 size={16} />คัดลอกลิงก์ทีมตัด</button>
          <button className={`${btnBase} ${btnPlain}`} onClick={openTeamLink} disabled={q.data?.needsMigration}><ExternalLink size={16} />ดูหน้าทีมตัด</button>
          <button className={`${btnBase} ${btnPrimary}`} onClick={() => setCreating(true)} disabled={q.data?.needsMigration}><Plus size={16} />สั่งคลิปใหม่</button>
        </div>
      </div>

      {q.data?.needsMigration && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-900">
          <div className="font-bold">ยังใช้ไม่ได้ — ต้องรันไฟล์ <span className="font-mono">0177_clip_jobs.sql</span> ก่อน</div>
          <div className="text-sm mt-1">รันแล้วรีเฟรชหน้านี้ ระบบจะพร้อมใช้ทันที (ส่วนอื่นของเว็บไม่กระทบ)</div>
          {q.data?.dbMsg && <div className="text-xs mt-2 font-mono text-amber-800/80 break-all">ฐานข้อมูลตอบ: {q.data.dbMsg}</div>}
        </div>
      )}

      {/* สรุป */}
      {!q.data?.needsMigration && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 xl:grid-cols-5">
          {/* นาว = คนตรวจ · ส่งแก้ · ลงโพสต์ (ไม่ใช่คนตัด) → การ์ดงานของนาว กดเข้าโต๊ะงาน */}
          <button onClick={() => setTab("desk")}
            className={`col-span-2 text-left rounded-2xl p-4 border shadow-sm ${tab === "desk" ? "border-[#1F4E78] ring-2 ring-[#1F4E78]/25" : desk.counts.urgent ? "border-rose-300" : "border-slate-200"} ${desk.counts.waiting ? "bg-violet-50" : "bg-white"}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <div className="text-[13px] text-slate-700"><b className="text-slate-900 text-sm">{CLIP_REVIEWER}</b> · ตรวจ · ส่งแก้ · ลงโพสต์</div>
              <span className="text-xs font-semibold text-[#1F4E78]">เปิดงานของ{CLIP_REVIEWER} →</span>
            </div>
            <div className="grid grid-cols-4 gap-2 mt-2">
              {([
                ["รอตรวจ", desk.counts.review, desk.counts.reviewSlow ? `ค้างเกิน ${REVIEW_SLOW_DAYS} วัน ${desk.counts.reviewSlow}` : ""],
                ["รอคนตัดแก้", desk.counts.revise, desk.counts.reviseLate ? `เลยกำหนด ${desk.counts.reviseLate}` : ""],
                ["รอลงเวลาโพสต์", desk.counts.toSchedule, desk.counts.scheduleDue ? `ถึงวันแล้ว ${desk.counts.scheduleDue}` : ""],
                ["รอขึ้นโพสต์", desk.counts.scheduled, desk.counts.postDue ? `ถึงวันแล้ว ${desk.counts.postDue}` : ""],
              ] as const).map(([label, n, bad]) => (
                <div key={label} className="min-w-0">
                  <div className={`text-2xl font-bold tabular-nums leading-tight ${n ? "text-slate-900" : "text-slate-400"}`}>{n}</div>
                  <div className="text-xs text-slate-700 leading-tight">{label}</div>
                  {bad && <div className="text-[11px] font-semibold text-rose-700 leading-tight mt-0.5">{bad}</div>}
                </div>
              ))}
            </div>
          </button>
          <div className={`rounded-2xl p-4 border shadow-sm ${lateCount ? "bg-rose-50 border-rose-300" : "bg-white border-slate-200"}`}>
            <div className="text-[13px] text-slate-700">เลยกำหนดส่ง</div>
            <div className={`text-3xl font-bold tabular-nums ${lateCount ? "text-rose-700" : "text-slate-400"}`}>{lateCount}</div>
            <div className="text-xs text-slate-600">{riskCount ? `+ เสี่ยงไม่ทันวันโพสต์ ${riskCount}` : "ไม่มีคลิปเสี่ยงไม่ทันโพสต์"}</div>
          </div>
          {loads.map((l) => (
            <button key={l.name} onClick={() => setWho(who === l.name ? "ทั้งหมด" : l.name)}
              className={`text-left rounded-2xl p-4 border shadow-sm bg-white ${who === l.name ? "border-[#1F4E78] ring-2 ring-[#1F4E78]/25" : "border-slate-200"}`}>
              <div className="text-[13px] font-semibold text-slate-800">{l.name}</div>
              <div className="text-sm text-slate-700 mt-1">ในมือ <b className="tabular-nums">{l.inHand}</b> · ส่งแล้วรอตรวจ <b className="tabular-nums">{l.reviewing}</b></div>
              <div className="text-xs mt-1 flex flex-wrap gap-1">
                {l.late > 0 && <span className="px-1.5 rounded border bg-rose-100 text-rose-800 border-rose-300">เลยกำหนด {l.late}</span>}
                {l.dueToday > 0 && <span className="px-1.5 rounded border bg-orange-100 text-orange-800 border-orange-300">ต้องส่งวันนี้ {l.dueToday}</span>}
                {l.late === 0 && l.dueToday === 0 && <span className="text-slate-500">ไม่มีงานเลยกำหนด</span>}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* แท็บ + ตัวกรองคนตัด */}
      {!q.data?.needsMigration && (
        <div className="flex flex-wrap items-center gap-2 justify-between">
          <div className="inline-flex rounded-xl border border-slate-300 bg-white p-1" role="tablist">
            {([["desk", `งานของ${CLIP_REVIEWER}${desk.counts.waiting ? ` (${desk.counts.waiting})` : ""}`], ["board", "กระดานงาน"], ["post", `เช็คลิสต์โพสต์${needSchedule ? ` (${needSchedule})` : ""}`], ["plan", "แผนโพสต์ 14 วัน"], ["rules", "กติกา"]] as const).map(([k, t]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${tab === k ? "bg-[#1F4E78] text-white" : "text-slate-700 hover:bg-slate-100"}`}>{t}</button>
            ))}
          </div>
          {tab === "board" && (
            <div className="flex flex-wrap gap-1.5">
              {["ทั้งหมด", ...names, "ยังไม่มีคนตัด"].map((n) => (
                <button key={n} onClick={() => setWho(n)}
                  className={`px-3 py-1 rounded-full text-sm border ${who === n ? "bg-[#1F4E78] text-white border-[#1F4E78]" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>{n}</button>
              ))}
            </div>
          )}
        </div>
      )}

      {!q.data?.needsMigration && tab === "board" && (
        <>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4 items-start">
            {COLUMNS.map((col) => {
              const items = sorted.filter((c) => col.statuses.includes(c.status));
              return (
                <section key={col.key} id={`col-${col.key}`} className="rounded-2xl bg-slate-200/60 border border-slate-300/70 p-2.5">
                  <header className="flex items-baseline justify-between px-1 pb-2">
                    <h2 className="font-bold text-slate-900">{col.title} <span className="text-slate-500 font-semibold tabular-nums">{items.length}</span></h2>
                    <span className="text-[11px] text-slate-600">{col.hint}</span>
                  </header>
                  <div className="space-y-2">
                    {items.length === 0 && <div className="text-sm text-slate-500 px-1 py-3 text-center">— ว่าง —</div>}
                    {items.map((c) => (
                      <ClipCard key={c.id} c={c} today={today} onOpen={() => { setReviseFor(null); setOpenId(c.id); }} onSet={doSet} onRevise={() => openRevise(c.id)} />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>

          <Collapsible title="พักไว้" count={sorted.filter((c) => c.status === "hold").length} open={showHold} setOpen={setShowHold}>
            {sorted.filter((c) => c.status === "hold").map((c) => <ClipCard key={c.id} c={c} today={today} onOpen={() => { setReviseFor(null); setOpenId(c.id); }} onSet={doSet} onRevise={() => openRevise(c.id)} />)}
          </Collapsible>
          {/* ผ่านแล้ว = จบงานคนตัด → ไม่ขึ้นกระดาน บอกไว้ว่าไปอยู่ไหน */}
          <button onClick={() => setTab("desk")} className="w-full text-left rounded-2xl bg-white border border-slate-200 px-4 py-3 text-sm text-slate-700 hover:bg-slate-50">
            คลิปที่ผ่านแล้ว <b className="tabular-nums text-slate-900">{passedCount}</b> คลิป ไม่ขึ้นกระดานนี้ (จบงานคนตัดแล้ว) — อยู่ที่ <span className="font-semibold text-[#1F4E78]">งานของ{CLIP_REVIEWER} →</span>
          </button>
        </>
      )}

      {!q.data?.needsMigration && tab === "desk" && (
        <ReviewerDeskView desk={desk} today={today} onSet={doSet} onSaveDate={saveDate} onCopy={copyRevise}
          onOpen={(id) => { setReviseFor(null); setOpenId(id); }} onRevise={openRevise}
          posted={postedList} showPosted={showPosted} setShowPosted={setShowPosted} />
      )}

      {!q.data?.needsMigration && tab === "post" && <PostChecklist clips={clips} today={today} onSet={doSet} onSaveDate={saveDate} onOpen={(id) => { setReviseFor(null); setOpenId(id); }} />}

      {!q.data?.needsMigration && tab === "plan" && <PlanView clips={clips} today={today} onOpen={setOpenId} />}

      {tab === "rules" && (
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm max-w-3xl">
          <h2 className="font-bold text-lg text-slate-900 mb-1">กติกาทีมตัดคลิป</h2>
          <p className="text-sm text-slate-600 mb-3">หน้าลิงก์ทีมตัดโชว์กติกาชุดเดียวกันนี้ให้เบนซ์/เวฟเห็นด้วย</p>
          <ol className="space-y-2 list-decimal pl-5 text-[15px] text-slate-800">
            {CLIP_RULES.map((r) => <li key={r}>{r}</li>)}
          </ol>
          <h3 className="font-bold text-slate-900 mt-5 mb-1">ทางเดินของคลิป</h3>
          <p className="text-[15px] text-slate-800">รอตัด → กำลังตัด → รอตรวจ ({CLIP_REVIEWER}) → (ผ่าน หรือ สั่งแก้ → รอแก้ → ส่งตรวจใหม่) → ตั้งเวลาโพสต์ → โพสต์แล้ว</p>
        </div>
      )}

      {creating && (
        <NewClipModal today={today} names={names} onClose={() => setCreating(false)}
          onCreated={(c) => {
            qc.setQueryData<ListData>(["clips"], (old) => old ? { ...old, clips: [...old.clips, c] } : old);
            setCreating(false);
            setToast({ text: `สั่ง ${clipCode(c.clip_no)} แล้ว — ส่งร่างแรกภายใน ${thaiDay(c.due_date)}` });
          }} />
      )}
      {openClip && (
        <ClipModal key={openClip.id} c={openClip} today={today} names={names} startRevise={reviseFor === openClip.id}
          onClose={() => { setOpenId(null); setReviseFor(null); }} onAction={doAction} onSet={doSet}
          onSaved={(c) => { replaceLocal(c); setToast({ text: "บันทึกแล้ว" }); }}
          onDeleted={(id) => {
            qc.setQueryData<ListData>(["clips"], (old) => old ? { ...old, clips: old.clips.filter((x) => x.id !== id) } : old);
            setOpenId(null);
            setToast({ text: "ลบคลิปแล้ว" });
          }}
          onError={(e) => { setToast({ text: errMsg(e), bad: true }); if (e instanceof ApiError && e.status === 409) refresh(); }} />
      )}

      {toast && (
        <div role="status" className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium max-w-[92vw] ${toast.bad ? "bg-rose-700 text-white" : "bg-slate-900 text-white"}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

// ── ปุ่มเลือกสถานะ (จิ้มเปลี่ยนได้เลย ข้ามขั้นได้) ──────────────────────────────
const PICK_ORDER: ClipStatus[] = ["todo", "editing", "review", "revise", "approved", "scheduled", "posted", "hold"];
function StatusPicker({ cur, onPick, busy }: { cur: ClipStatus; onPick: (to: ClipStatus) => void; busy?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="เปลี่ยนสถานะ">
      {PICK_ORDER.map((s) => {
        const on = s === cur;
        return (
          <button key={s} type="button" disabled={busy || on} onClick={() => onPick(s)} aria-pressed={on}
            className={`px-3 py-2 rounded-xl text-sm font-semibold border transition-colors disabled:cursor-default ${on
              ? `${CLIP_STATUS_CLS[s]} ring-2 ring-offset-1 ring-[#1F4E78]`
              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"} ${busy && !on ? "opacity-50" : ""}`}>
            {on ? "● " : ""}{CLIP_STATUS_LABEL[s]}
          </button>
        );
      })}
    </div>
  );
}

// ── การ์ดคลิป ───────────────────────────────────────────────────────────────
function ClipCard({ c, today, onOpen, onSet, onRevise }: {
  c: Clip; today: string; onOpen: () => void;
  onSet: (c: Clip, to: ClipStatus) => Promise<boolean>;
  onRevise: () => void;
}) {
  const due = dueInfo(c, today);
  const risk = postRisk(c, today);
  const wait = waitingReviewDays(c, today);
  const [busy, setBusy] = useState(false);
  const pick = async (to: ClipStatus) => {
    if (to === c.status) return;
    if (to === "revise") { onRevise(); return; }   // สั่งแก้ต้องมีโน้ต + วันส่ง → เปิดฟอร์ม
    setBusy(true); await onSet(c, to); setBusy(false);
  };
  return (
    <article className={`bg-white rounded-xl border shadow-sm ${due.tone === "late" || risk.risk ? "border-rose-300" : "border-slate-200"}`}>
      <button onClick={onOpen} className="w-full text-left p-3 space-y-1.5 rounded-xl hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-[#1F4E78]/40 outline-none">
        <div className="flex items-start gap-2">
          <span className="font-mono text-xs text-slate-500 pt-0.5">{clipCode(c.clip_no)}</span>
          <span className="font-semibold text-slate-900 leading-snug flex-1 break-words">{c.title}</span>
        </div>
        <div className="flex flex-wrap gap-1 text-xs">
          <span className={`px-1.5 py-0.5 rounded border ${c.editor ? "bg-sky-50 text-sky-900 border-sky-200" : "bg-white text-slate-500 border-dashed border-slate-300"}`}>{c.editor || "ยังไม่มีคนตัด"}</span>
          {due.tone !== "none" && <span className={`px-1.5 py-0.5 rounded border ${DUE_CLS[due.tone]}`}>{due.text}</span>}
          {wait != null && <span className={`px-1.5 py-0.5 rounded border ${wait >= 2 ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-violet-50 text-violet-800 border-violet-200"}`}>{wait === 0 ? "ส่งมาวันนี้" : `รอตรวจ ${wait} วัน`}</span>}
          {c.revise_count > 0 && <span className={`px-1.5 py-0.5 rounded border ${c.revise_count > MAX_REVISE_ROUNDS ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-amber-50 text-amber-900 border-amber-200"}`}>แก้รอบ {c.revise_count}</span>}
        </div>
        {c.post_date && (
          <div className={`text-xs ${risk.risk ? "text-rose-700 font-semibold" : "text-slate-600"}`}>
            โพสต์ {thaiDay(c.post_date)}{risk.risk ? ` · ${risk.text}` : ""}
          </div>
        )}
        {c.status === "revise" && c.revise_note && <div className="text-xs text-amber-900 bg-amber-50 rounded px-2 py-1 line-clamp-2">แก้: {c.revise_note}</div>}
      </button>
      <div className="flex flex-wrap items-center gap-1.5 px-3 pb-3">
        <label className="sr-only" htmlFor={`st-${c.id}`}>เปลี่ยนสถานะ {clipCode(c.clip_no)}</label>
        <select id={`st-${c.id}`} value={c.status} disabled={busy} onChange={(e) => pick(e.target.value as ClipStatus)}
          className={`text-xs font-semibold rounded-lg border px-2 py-1.5 cursor-pointer ${CLIP_STATUS_CLS[c.status]}`}>
          {PICK_ORDER.map((s) => <option key={s} value={s}>{s === c.status ? `สถานะ: ${CLIP_STATUS_LABEL[s]}` : `→ ${CLIP_STATUS_LABEL[s]}`}</option>)}
        </select>
        {(c.status === "approved" || c.status === "scheduled") && (
          <label className={`w-full flex items-center gap-2 text-xs font-semibold rounded-lg border px-2 py-1.5 ${c.status === "scheduled" ? "bg-teal-50 border-teal-300 text-teal-800" : "bg-white border-slate-300 text-slate-700"} ${c.post_date ? "cursor-pointer" : "cursor-not-allowed opacity-80"}`}>
            <input type="checkbox" className="w-4 h-4 accent-teal-700" checked={c.status === "scheduled"} disabled={busy || !c.post_date}
              onChange={() => pick(c.status === "scheduled" ? "approved" : "scheduled")} />
            {c.post_date ? `ลงเวลาโพสต์แล้ว (${thaiDay(c.post_date)})` : "ลงเวลาโพสต์ — ใส่วันโพสต์ก่อน"}
          </label>
        )}
        {c.status === "review" && safeHref(c.draft_link) && <a href={safeHref(c.draft_link)} target="_blank" rel="noopener noreferrer" className={`${btnBase} ${btnPlain} !px-2 !py-1 text-xs`}><ExternalLink size={14} />ดูคลิป</a>}
        {c.status === "review" && <button disabled={busy} onClick={() => pick("approved")} className={`${btnBase} !px-2 !py-1 text-xs bg-emerald-700 hover:bg-emerald-800 text-white`}><CheckCircle2 size={14} />ผ่าน</button>}
      </div>
    </article>
  );
}


function Collapsible({ title, count, open, setOpen, children }: { title: string; count: number; open: boolean; setOpen: (v: boolean) => void; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <section className="rounded-2xl bg-white border border-slate-200">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between px-4 py-3 text-left" aria-expanded={open}>
        <span className="font-semibold text-slate-800">{title} <span className="text-slate-500 tabular-nums">{count}</span></span>
        <ChevronDown size={18} className={`text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 px-3 pb-3">{children}</div>}
    </section>
  );
}

// ── แผนโพสต์ 14 วัน ─────────────────────────────────────────────────────────
// ── เช็คลิสต์โพสต์ (เจ้าของ 4 ธ.ค.69 "หน้าผ่านแล้ว ออกแบบให้ชั้นเข้าไปเช็คลิสได้ง่ายๆ ว่าลงเวลาโพสหรือยัง แบบติ๊กวันโพส") ──
//   คลิปที่ผ่านแล้ว เรียงตามวันโพสต์ · ติ๊ก = ลงเวลาโพสต์แล้ว (ผ่าน ↔ ตั้งเวลาแล้ว) · แก้วันโพสต์ในแถวได้เลย
function PostChecklist({ clips, today, onSet, onSaveDate, onOpen }: {
  clips: Clip[]; today: string;
  onSet: (c: Clip, to: ClipStatus) => Promise<boolean>;
  onSaveDate: (c: Clip, date: string) => Promise<boolean>;
  onOpen: (id: string) => void;
}) {
  const byDate = (a: Clip, b: Clip) =>
    (a.post_date ?? "9999") < (b.post_date ?? "9999") ? -1 : (a.post_date ?? "9999") > (b.post_date ?? "9999") ? 1 : a.clip_no - b.clip_no;
  const waiting = clips.filter((c) => c.status === "approved").sort(byDate);
  const done = clips.filter((c) => c.status === "scheduled").sort(byDate);
  const weekAgo = addDays(today, -7);
  const posted = clips.filter((c) => c.status === "posted" && (c.post_date ?? thaiToday(new Date(c.posted_at ?? 0))) >= weekAgo)
    .sort((a, b) => String(b.post_date ?? "").localeCompare(String(a.post_date ?? "")));
  const lateCount = waiting.filter((c) => c.post_date && c.post_date <= today).length;
  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className={`px-3 py-1.5 rounded-xl border font-semibold ${waiting.length ? "bg-amber-50 text-amber-900 border-amber-300" : "bg-white text-slate-600 border-slate-200"}`}>ยังไม่ลงเวลา {waiting.length}</span>
        <span className="px-3 py-1.5 rounded-xl border font-semibold bg-teal-50 text-teal-800 border-teal-300">ลงเวลาแล้ว {done.length}</span>
        {lateCount > 0 && <span className="px-3 py-1.5 rounded-xl border font-semibold bg-rose-50 text-rose-800 border-rose-300">ถึงวันโพสต์แล้วแต่ยังไม่ลงเวลา {lateCount}</span>}
      </div>

      <PostGroup title="ยังไม่ลงเวลาโพสต์" hint="ติ๊กเมื่อตั้งเวลาโพสต์ในเพจแล้ว" empty="ลงเวลาครบทุกคลิปแล้ว">
        {waiting.map((c) => <PostRow key={c.id} c={c} today={today} onSet={onSet} onSaveDate={onSaveDate} onOpen={onOpen} />)}
      </PostGroup>
      <PostGroup title="ลงเวลาแล้ว" hint="รอขึ้นโพสต์ · ขึ้นแล้วกด “โพสต์แล้ว”" empty="—">
        {done.map((c) => <PostRow key={c.id} c={c} today={today} onSet={onSet} onSaveDate={onSaveDate} onOpen={onOpen} />)}
      </PostGroup>
      {posted.length > 0 && (
        <PostGroup title="โพสต์แล้ว (7 วันล่าสุด)" hint="" empty="">
          {posted.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-2.5 text-sm text-slate-600">
              <CheckCircle2 size={20} className="text-slate-400 shrink-0" />
              <button onClick={() => onOpen(c.id)} className="text-left flex-1 min-w-0 hover:underline"><span className="font-mono text-xs mr-1">{clipCode(c.clip_no)}</span>{c.title}</button>
              <span className="tabular-nums">{thaiDay(c.post_date)}</span>
            </li>
          ))}
        </PostGroup>
      )}
    </div>
  );
}

function PostGroup({ title, hint, empty, children }: { title: string; hint: string; empty: string; children: React.ReactNode }) {
  const list = Array.isArray(children) ? children : [children];
  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 border-b border-slate-200">
        <h2 className="font-bold text-slate-900">{title} <span className="text-slate-500 tabular-nums">{list.length}</span></h2>
        {hint && <span className="text-xs text-slate-600">{hint}</span>}
      </header>
      {list.length === 0 ? <div className="px-4 py-4 text-sm text-slate-500">{empty}</div> : <ul className="divide-y divide-slate-100">{children}</ul>}
    </section>
  );
}

function PostRow({ c, today, onSet, onSaveDate, onOpen }: {
  c: Clip; today: string;
  onSet: (c: Clip, to: ClipStatus) => Promise<boolean>;
  onSaveDate: (c: Clip, date: string) => Promise<boolean>;
  onOpen: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(c.post_date ?? "");
  useEffect(() => { setDate(c.post_date ?? ""); }, [c.post_date]);
  const checked = c.status === "scheduled";
  const noDate = !c.post_date;
  const tone = !c.post_date ? "none" : c.post_date < today ? "past" : c.post_date === today ? "today" : "later";
  const duePost = checked && (tone === "past" || tone === "today");   // ลงเวลาไว้ ถึงวันแล้ว → รอกด "โพสต์แล้ว"
  const rowCls = !checked && (tone === "past" || tone === "today") ? "bg-rose-50/60" : duePost ? "bg-amber-50/70" : "";
  async function tick() {
    if (busy || noDate) return;
    setBusy(true);
    await onSet(c, checked ? "approved" : "scheduled");
    setBusy(false);
  }
  async function changeDate(v: string) {
    setDate(v);
    // ล้างช่อง (กำลังพิมพ์ใหม่) = ยังไม่บันทึก · ล้างวันโพสต์ทำในหน้าต่างรายละเอียด
    if (!v || busy || v === (c.post_date ?? "")) return;
    setBusy(true);
    const okd = await onSaveDate(c, v);
    if (!okd) setDate(c.post_date ?? "");
    setBusy(false);
  }
  async function markPosted() {
    if (busy) return;
    setBusy(true);
    await onSet(c, "posted");
    setBusy(false);
  }
  return (
    <li className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 ${rowCls}`}>
      <label className={`flex items-center gap-2 shrink-0 ${noDate ? "cursor-not-allowed" : "cursor-pointer"}`} title={noDate ? "ใส่วันโพสต์ก่อน" : checked ? "ติ๊กออก = ยังไม่ได้ลงเวลา" : "ติ๊ก = ลงเวลาโพสต์แล้ว"}>
        <input type="checkbox" checked={checked} disabled={busy || noDate} onChange={tick}
          className="w-6 h-6 accent-teal-700 cursor-pointer disabled:cursor-not-allowed" aria-label={`ลงเวลาโพสต์แล้ว ${clipCode(c.clip_no)}`} />
        <span className={`text-sm font-semibold ${checked ? "text-teal-800" : "text-slate-700"}`}>{checked ? "ลงเวลาแล้ว" : "ยังไม่ลง"}</span>
      </label>
      <button onClick={() => onOpen(c.id)} className="text-left flex-1 min-w-[180px] hover:underline">
        <span className="font-mono text-xs text-slate-500 mr-1">{clipCode(c.clip_no)}</span>
        <span className="font-semibold text-slate-900">{c.title}</span>
        {c.editor && <span className="text-xs text-slate-600 ml-2">· {c.editor}</span>}
      </button>
      <div className="flex items-center gap-2">
        <span className="text-xs text-slate-600 whitespace-nowrap shrink-0">วันโพสต์</span>
        <DateField value={date} onChange={changeDate} className={`${fieldCls} !w-40 !min-h-[36px] !py-1 ${noDate ? "!border-amber-400" : ""}`} aria-label={`วันโพสต์ ${clipCode(c.clip_no)}`} />
        <span className={`text-xs whitespace-nowrap min-w-[5rem] ${tone === "past" && !checked ? "text-rose-700 font-semibold" : tone === "today" ? "text-orange-700 font-semibold" : "text-slate-600"}`}>
          {noDate ? "ใส่วันก่อนติ๊ก" : tone === "today" ? "วันนี้" : tone === "past" ? (checked ? thaiDay(c.post_date) : "เลยวันแล้ว") : thaiDay(c.post_date)}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        {safeHref(c.draft_link) && <a href={safeHref(c.draft_link)} target="_blank" rel="noopener noreferrer" className={`${btnBase} ${btnPlain} !px-2 !py-1 text-xs`}><ExternalLink size={14} />คลิป</a>}
        {checked && <button disabled={busy} onClick={markPosted} title={duePost ? "ถึงวันโพสต์แล้ว — เช็คว่าขึ้นจริง แล้วกดปุ่มนี้" : undefined}
          className={`${btnBase} ${duePost ? btnPrimary : btnPlain} !px-2 !py-1 text-xs`}>{duePost ? "ขึ้นแล้ว กดโพสต์แล้ว" : "โพสต์แล้ว"}</button>}
      </div>
    </li>
  );
}

// ── โต๊ะงานของนาว (เจ้าของ 7 ธ.ค.69 "นาวไม่ใช่คนตัดคลิป แต่เป็นคนลงโพสต์ คนตรวจ และส่งแก้ ออกแบบหน้านาวใหม่ให้ตรงงาน") ──
//   ซ้าย = ตรวจคลิป + งานที่ส่งแก้ไปแล้ว (ตามงาน) · ขวา = ลงเวลาโพสต์ + รอขึ้นโพสต์ · ทุกอย่างกดจบในแถว
function ReviewerDeskView({ desk, today, onSet, onSaveDate, onOpen, onRevise, onCopy, posted, showPosted, setShowPosted }: {
  desk: ReviewerDesk<Clip>; today: string;
  posted: Clip[]; showPosted: boolean; setShowPosted: (v: boolean) => void;
  onSet: (c: Clip, to: ClipStatus) => Promise<boolean>;
  onSaveDate: (c: Clip, date: string) => Promise<boolean>;
  onOpen: (id: string) => void;
  onRevise: (id: string) => void;
  onCopy: (c: Clip) => void;
}) {
  const k = desk.counts;
  const alerts: string[] = [];
  if (k.reviewSlow) alerts.push(`รอตรวจค้างเกิน ${REVIEW_SLOW_DAYS} วัน ${k.reviewSlow} คลิป`);
  if (k.reviseLate) alerts.push(`งานแก้เลยกำหนดส่ง ${k.reviseLate} คลิป`);
  if (k.scheduleDue) alerts.push(`ถึงวันโพสต์แล้วแต่ยังไม่ลงเวลา ${k.scheduleDue} คลิป`);
  if (k.postDue) alerts.push(`ถึงวันโพสต์แล้ว รอกด “โพสต์แล้ว” ${k.postDue} คลิป`);
  return (
    <div className="space-y-4">
      <div className={`rounded-2xl border px-4 py-3 shadow-sm ${alerts.length ? "bg-rose-50 border-rose-300" : "bg-white border-slate-200"}`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-bold text-lg text-slate-900">งานของ{CLIP_REVIEWER}</h2>
          <span className="text-sm text-slate-700">ตรวจคลิป → ส่งแก้ / ให้ผ่าน → ลงเวลาโพสต์ → กดโพสต์แล้ว</span>
        </div>
        {alerts.length > 0
          ? <ul className="mt-1.5 flex flex-wrap gap-1.5">{alerts.map((a) => <li key={a} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 bg-white text-sm font-semibold text-rose-800"><AlertTriangle size={14} />{a}</li>)}</ul>
          : <div className="mt-1 text-sm text-slate-600">{k.waiting ? `มีงานรอ ${k.waiting} คลิป · ไม่มีอะไรเลยกำหนด` : "ไม่มีงานค้าง"}</div>}
      </div>

      <div className="grid gap-4 xl:grid-cols-2 items-start">
        <div className="space-y-4">
          <PostGroup title="ตรวจคลิป" hint="เปิดดู แล้วกด ผ่าน หรือ สั่งแก้" empty="ไม่มีคลิปรอตรวจ">
            {desk.review.map((c) => <ReviewRow key={c.id} c={c} today={today} onSet={onSet} onOpen={onOpen} onRevise={onRevise} />)}
          </PostGroup>
          <PostGroup title="ส่งแก้แล้ว รอคนตัดส่งกลับ" hint="ส่งกลับมาแล้วจะขึ้นไปอยู่ช่อง ตรวจคลิป เอง" empty="ไม่มีงานแก้ค้าง">
            {desk.revise.map((c) => <ReviseRow key={c.id} c={c} today={today} onOpen={onOpen} onCopy={onCopy} />)}
          </PostGroup>
        </div>
        <div className="space-y-4">
          <PostGroup title="ลงเวลาโพสต์" hint="ใส่วันโพสต์ → ตั้งเวลาในเพจ → ติ๊ก" empty="ลงเวลาครบทุกคลิปแล้ว">
            {desk.toSchedule.map((c) => <PostRow key={c.id} c={c} today={today} onSet={onSet} onSaveDate={onSaveDate} onOpen={onOpen} />)}
          </PostGroup>
          <PostGroup title="ลงเวลาแล้ว รอขึ้นโพสต์" hint="ถึงวันแล้วเช็คว่าขึ้นจริง แล้วกด “โพสต์แล้ว”" empty="—">
            {desk.scheduled.map((c) => <PostRow key={c.id} c={c} today={today} onSet={onSet} onSaveDate={onSaveDate} onOpen={onOpen} />)}
          </PostGroup>
        </div>
      </div>

      <Collapsible title="โพสต์แล้ว (45 วันล่าสุด)" count={posted.length} open={showPosted} setOpen={setShowPosted}>
        {posted.map((c) => (
          <button key={c.id} onClick={() => onOpen(c.id)} className="text-left rounded-xl border border-slate-200 bg-white px-3 py-2 hover:bg-slate-50">
            <div className="text-sm font-semibold text-slate-900 leading-snug"><span className="font-mono text-xs font-normal text-slate-500 mr-1">{clipCode(c.clip_no)}</span>{c.title}</div>
            <div className="text-xs text-slate-600 mt-0.5">โพสต์ {thaiDay(c.post_date ?? (c.posted_at ? thaiToday(new Date(c.posted_at)) : null))}{c.editor ? ` · ตัดโดย ${c.editor}` : ""}</div>
          </button>
        ))}
      </Collapsible>
    </div>
  );
}

function ReviewRow({ c, today, onSet, onOpen, onRevise }: {
  c: Clip; today: string;
  onSet: (c: Clip, to: ClipStatus) => Promise<boolean>;
  onOpen: (id: string) => void;
  onRevise: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const wait = waitingReviewDays(c, today);
  const slow = wait != null && wait >= REVIEW_SLOW_DAYS;
  const risk = postRisk(c, today);
  const href = safeHref(c.draft_link);
  const pass = async () => { if (busy) return; setBusy(true); await onSet(c, "approved"); setBusy(false); };
  return (
    <li className={`px-4 py-3 space-y-2 ${slow || risk.risk ? "bg-rose-50/60" : ""}`}>
      <button onClick={() => onOpen(c.id)} className="block w-full text-left hover:underline">
        <span className="font-mono text-xs text-slate-500 mr-1">{clipCode(c.clip_no)}</span>
        <span className="font-semibold text-slate-900">{c.title}</span>
      </button>
      <div className="flex flex-wrap gap-1 text-xs">
        <span className={`px-1.5 py-0.5 rounded border ${c.editor ? "bg-sky-50 text-sky-900 border-sky-200" : "bg-white text-slate-500 border-dashed border-slate-300"}`}>{c.editor ? `ตัดโดย ${c.editor}` : "ยังไม่มีคนตัด"}</span>
        {wait != null && <span className={`px-1.5 py-0.5 rounded border ${slow ? "bg-rose-100 text-rose-800 border-rose-300 font-semibold" : "bg-violet-50 text-violet-800 border-violet-200"}`}>{wait === 0 ? "ส่งมาวันนี้" : `รอตรวจมา ${wait} วัน`}</span>}
        {c.revise_count > 0 && <span className={`px-1.5 py-0.5 rounded border ${c.revise_count >= MAX_REVISE_ROUNDS ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-amber-50 text-amber-900 border-amber-200"}`}>แก้มาแล้ว {c.revise_count} รอบ</span>}
        {c.post_date && <span className={`px-1.5 py-0.5 rounded border ${risk.risk ? "bg-rose-100 text-rose-800 border-rose-300 font-semibold" : "bg-white text-slate-700 border-slate-200"}`}>โพสต์ {thaiDay(c.post_date)}{risk.risk ? ` · ${risk.text}` : ""}</span>}
      </div>
      {c.revise_count > 0 && c.revise_note && <div className="text-xs text-amber-900 bg-amber-50 rounded px-2 py-1 whitespace-pre-wrap">สั่งแก้รอบก่อน: {c.revise_note}</div>}
      <div className="flex flex-wrap items-center gap-2">
        {href
          ? <a href={href} target="_blank" rel="noopener noreferrer" className={`${btnBase} ${btnPlain}`}><ExternalLink size={16} />ดูคลิป</a>
          : <span className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">ยังไม่มีลิงก์คลิป — ขอจากคนตัด</span>}
        <button disabled={busy} onClick={pass} className={`${btnBase} bg-emerald-700 hover:bg-emerald-800 text-white`}><CheckCircle2 size={16} />ผ่าน</button>
        <button disabled={busy} onClick={() => onRevise(c.id)} className={`${btnBase} bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300`}><PencilLine size={16} />สั่งแก้</button>
      </div>
    </li>
  );
}

function ReviseRow({ c, today, onOpen, onCopy }: { c: Clip; today: string; onOpen: (id: string) => void; onCopy: (c: Clip) => void }) {
  const due = dueInfo(c, today);
  return (
    <li className={`px-4 py-3 space-y-2 ${due.tone === "late" ? "bg-rose-50/60" : ""}`}>
      <button onClick={() => onOpen(c.id)} className="block w-full text-left hover:underline">
        <span className="font-mono text-xs text-slate-500 mr-1">{clipCode(c.clip_no)}</span>
        <span className="font-semibold text-slate-900">{c.title}</span>
      </button>
      <div className="flex flex-wrap gap-1 text-xs">
        <span className={`px-1.5 py-0.5 rounded border ${c.editor ? "bg-sky-50 text-sky-900 border-sky-200" : "bg-white text-slate-500 border-dashed border-slate-300"}`}>{c.editor ? `อยู่ที่ ${c.editor}` : "ยังไม่มีคนตัด"}</span>
        {due.tone !== "none"
          ? <span className={`px-1.5 py-0.5 rounded border font-semibold ${DUE_CLS[due.tone]}`}>{due.text}</span>
          : <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-300 font-semibold">ยังไม่ได้กำหนดวันส่ง</span>}
        <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-200">แก้รอบ {c.revise_count || 1}</span>
        {c.post_date && <span className="px-1.5 py-0.5 rounded border bg-white text-slate-700 border-slate-200">โพสต์ {thaiDay(c.post_date)}</span>}
      </div>
      {c.revise_note && <div className="text-sm text-amber-950 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 whitespace-pre-wrap">จุดที่แก้: {c.revise_note}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => onCopy(c)} className={`${btnBase} ${btnPlain} !py-1.5`}><Copy size={15} />คัดลอกข้อความส่งแก้</button>
        <button onClick={() => onOpen(c.id)} className={`${btnBase} ${btnPlain} !py-1.5`}>แก้โน้ต / วันส่ง</button>
      </div>
    </li>
  );
}

function PlanView({ clips, today, onOpen }: { clips: Clip[]; today: string; onOpen: (id: string) => void }) {
  const plan = postPlan(clips, today, 14);
  const empty = plan.filter((d) => d.clips.length === 0).length;
  const noDate = clips.filter((c) => !c.post_date && !["posted", "hold"].includes(c.status));
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px] items-start">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 text-sm text-slate-700">
          {empty ? <>มี <b className="text-rose-700">{empty} วัน</b> ที่ยังไม่มีคลิปลง</> : "ลงครบทุกวัน"} · คลิปที่เสี่ยงไม่ทันขึ้นสีแดง
        </div>
        <ul className="divide-y divide-slate-100">
          {plan.map((d) => (
            <li key={d.date} className={`flex gap-3 px-4 py-2.5 items-start ${d.date === today ? "bg-sky-50/60" : ""}`}>
              <div className={`w-28 shrink-0 text-sm pt-1 ${isSunday(d.date) ? "text-slate-500" : "text-slate-800"} ${d.date === today ? "font-bold" : ""}`}>
                {thaiDay(d.date)}{d.date === today ? " (วันนี้)" : ""}
              </div>
              <div className="flex flex-wrap gap-1.5 flex-1">
                {d.clips.length === 0 && <span className="text-sm text-rose-700/80 pt-1">ยังไม่มีคลิป</span>}
                {d.clips.map((c) => {
                  const risk = postRisk(c, today).risk;
                  return (
                    <button key={c.id} onClick={() => onOpen(c.id)}
                      className={`text-left text-sm px-2 py-1 rounded-lg border ${risk ? "bg-rose-50 border-rose-300 text-rose-900" : "bg-white border-slate-300 text-slate-800 hover:bg-slate-50"}`}>
                      <span className="font-mono text-xs text-slate-500 mr-1">{clipCode(c.clip_no)}</span>{c.title}
                      <span className={`ml-1.5 text-[11px] px-1 rounded border ${CLIP_STATUS_CLS[c.status]}`}>{CLIP_STATUS_LABEL[c.status]}</span>
                    </button>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      </div>
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
        <h3 className="font-bold text-slate-900 mb-2">ยังไม่ได้ลงวันโพสต์ <span className="text-slate-500 tabular-nums">{noDate.length}</span></h3>
        {noDate.length === 0 && <div className="text-sm text-slate-500">ไม่มี</div>}
        <div className="space-y-1.5">
          {noDate.map((c) => (
            <button key={c.id} onClick={() => onOpen(c.id)} className="w-full text-left text-sm px-2 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">
              <span className="font-mono text-xs text-slate-500 mr-1">{clipCode(c.clip_no)}</span>{c.title}
              <span className={`ml-1.5 text-[11px] px-1 rounded border ${CLIP_STATUS_CLS[c.status]}`}>{CLIP_STATUS_LABEL[c.status]}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── ช่องเลือกคนตัด (ชิป + พิมพ์ชื่ออื่น) ───────────────────────────────────
function EditorPicker({ value, onChange, names }: { value: string; onChange: (v: string) => void; names: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      {names.map((n) => (
        <button type="button" key={n} onClick={() => onChange(value === n ? "" : n)}
          className={`px-3 py-1.5 rounded-full text-sm border ${value === n ? "bg-[#1F4E78] text-white border-[#1F4E78]" : "bg-white text-slate-800 border-slate-300 hover:bg-slate-50"}`}>{n}</button>
      ))}
      <input className={`${fieldCls} !w-36 !min-h-[34px] !py-1`} placeholder="ชื่ออื่น…" value={names.includes(value) ? "" : value}
        onChange={(e) => onChange(e.target.value)} aria-label="ชื่อคนตัดอื่น" />
    </div>
  );
}

function Modal({ title, onClose, children, wide }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  // ชิดบนเสมอ (เดิมจัดกลางจอ → เนื้อหายาวกว่าจอแล้วหัวด้านบนถูกตัด เลื่อนขึ้นไม่ถึง — เจ้าของ 4 ธ.ค.69 "ข้อความหาย")
  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/40 flex items-start justify-center p-2 sm:p-4 overflow-y-auto" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" className={`bg-[#F8FAFC] text-slate-900 rounded-2xl shadow-xl w-full ${wide ? "max-w-6xl" : "max-w-xl"} my-2 sm:my-6`}>
        <div className="sticky top-0 z-10 bg-[#F8FAFC] rounded-t-2xl flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-200">
          <div className="font-bold text-lg leading-snug min-w-0 break-words">{title}</div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-200 shrink-0" aria-label="ปิด"><X size={20} /></button>
        </div>
        <div className="p-5 space-y-4">{children}</div>
      </div>
    </div>
  );
}


// ── สั่งคลิปใหม่ ────────────────────────────────────────────────────────────
function NewClipModal({ today, names, onClose, onCreated }: { today: string; names: string[]; onClose: () => void; onCreated: (c: Clip) => void }) {
  const def = newClipDefaults(today);
  const [f, setF] = useState({ title: "", brief: "", raw_link: "", editor: "", post_date: "", due_date: def.due_date, owner_note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const touched = !!(f.title.trim() || f.brief.trim() || f.raw_link.trim() || f.editor.trim() || f.post_date || f.owner_note.trim() || f.due_date !== def.due_date);
  const askClose = () => { if (!touched || window.confirm("กรอกไว้แล้วยังไม่ได้สั่งงาน — ปิดเลยไหม? (ที่กรอกจะหาย)")) onClose(); };
  async function save() {
    if (busy) return;
    if (!f.title.trim()) { setError("ใส่ชื่อคลิปก่อน"); return; }
    if (!f.due_date) { setError("เลือกวันที่ต้องส่งร่างแรก"); return; }
    setBusy(true); setError("");
    try {
      const r = await api.post<Clip>("/clips", f);
      onCreated(r.data);
    } catch (e) {
      setError(errMsg(e));
      setBusy(false);
    }
  }
  return (
    <Modal title="สั่งคลิปใหม่" onClose={askClose}>
      <div>
        <label className={labelCls}>ชื่อคลิป / หัวคลิป *</label>
        <input className={fieldCls} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="เช่น รีวิวหลังคาเพิงบ้านคุณสมชาย" autoFocus />
      </div>
      <div>
        <label className={labelCls}>คนตัด</label>
        <EditorPicker value={f.editor} onChange={(v) => set("editor", v)} names={names} />
      </div>
      <div>
        <label className={labelCls}>อยากได้แบบไหน (บรีฟ)</label>
        <textarea className={`${fieldCls} min-h-[90px]`} value={f.brief} onChange={(e) => set("brief", e.target.value)} placeholder="ความยาว · เปิดคลิปด้วยอะไร · ใส่ราคาไหม · เพลง ฯลฯ" />
      </div>
      <div>
        <label className={labelCls}>ลิงก์ไฟล์ดิบ</label>
        <input className={fieldCls} value={f.raw_link} onChange={(e) => set("raw_link", e.target.value)} placeholder="https://drive.google.com/…" inputMode="url" />
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>ต้องส่งร่างแรกภายใน *</label>
          <DateField value={f.due_date} onChange={(v) => set("due_date", v)} className={fieldCls} aria-label="ต้องส่งร่างแรกภายใน" />
          <div className="text-xs text-slate-600 mt-1">ตั้งต้น 2 วันทำการ ({thaiDay(def.due_date)})</div>
        </div>
        <div>
          <label className={labelCls}>วันโพสต์ (ถ้ามี)</label>
          <DateField value={f.post_date} onChange={(v) => set("post_date", v)} className={fieldCls} aria-label="วันโพสต์" />
        </div>
      </div>
      <div>
        <label className={labelCls}>โน้ตของคุณ (คนตัดไม่เห็น)</label>
        <textarea className={`${fieldCls} min-h-[60px]`} value={f.owner_note} onChange={(e) => set("owner_note", e.target.value)} placeholder="แคปชั่น · ลงแพลตฟอร์มไหน ฯลฯ" />
      </div>
      {error && <div className="text-sm text-rose-700">{error}</div>}
      <div className="flex justify-end gap-2">
        <button className={`${btnBase} ${btnPlain}`} onClick={askClose}>ยกเลิก</button>
        <button className={`${btnBase} ${btnPrimary}`} onClick={save} disabled={busy}>{busy ? "กำลังบันทึก…" : "สั่งงาน"}</button>
      </div>
    </Modal>
  );
}

// ── รายละเอียดคลิป ──────────────────────────────────────────────────────────
type EditForm = { title: string; brief: string; raw_link: string; editor: string; post_date: string; due_date: string; owner_note: string };
const toForm = (c: Clip): EditForm => ({
  title: c.title ?? "", brief: c.brief ?? "", raw_link: c.raw_link ?? "", editor: c.editor ?? "",
  post_date: c.post_date ?? "", due_date: c.due_date ?? "", owner_note: c.owner_note ?? "",
});

function ClipModal({ c, today, names, startRevise, onClose, onAction, onSet, onSaved, onDeleted, onError }: {
  c: Clip; today: string; names: string[]; startRevise?: boolean; onClose: () => void;
  onAction: (c: Clip, a: ClipAction, extra?: { note?: string; due?: string; link?: string }) => Promise<boolean>;
  onSet: (c: Clip, to: ClipStatus, extra?: { note?: string; due?: string }) => Promise<boolean>;
  onSaved: (c: Clip) => void; onDeleted: (id: string) => void; onError: (e: unknown) => void;
}) {
  const [f, setF] = useState<EditForm>(() => toForm(c));
  const [busy, setBusy] = useState(false);
  const [reviseOpen, setReviseOpen] = useState(!!startRevise && c.status !== "revise");
  const [rNote, setRNote] = useState("");
  const [rDue, setRDue] = useState(addWorkdays(today, REVISE_WORKDAYS));
  const [link, setLink] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const base = toForm(c);
  // ข้อมูลคลิปเปลี่ยนจากที่อื่น (รีเฟรชทุก 1 นาที / คนตัดกดส่ง) → อัปเดตเฉพาะช่องที่ยังไม่ได้แตะ ช่องที่กำลังพิมพ์ไม่หาย
  const baseRef = useRef<EditForm>(base);
  useEffect(() => {
    const nf = toForm(c), old = baseRef.current;
    setF((prev) => {
      const out = { ...prev };
      (Object.keys(out) as (keyof EditForm)[]).forEach((k) => { if (prev[k] === old[k]) out[k] = nf[k]; });
      return out;
    });
    baseRef.current = nf;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.updated_at]);
  const dirty = (Object.keys(f) as (keyof EditForm)[]).some((k) => f[k].trim() !== base[k].trim());
  const set = (k: keyof EditForm, v: string) => setF((p) => ({ ...p, [k]: v }));
  const due = dueInfo(c, today);
  const risk = postRisk(c, today);

  async function saveFields() {
    if (busy || !dirty) return;
    if (!f.title.trim()) { onError(new Error("ชื่อคลิปว่างไม่ได้")); return; }
    setBusy(true);
    try {
      const fields: Record<string, string> = {};
      (Object.keys(f) as (keyof EditForm)[]).forEach((k) => { if (f[k].trim() !== base[k].trim()) fields[k] = f[k]; });
      const r = await api.patch<Clip>(`/clips/${c.id}`, { fields, updated_at: c.updated_at });
      onSaved(r.data);
    } catch (e) { onError(e); }
    setBusy(false);
  }
  // กดเปลี่ยนสถานะตอนมีช่องแก้ค้าง → ถามก่อน (ตกลง = ทิ้งช่องที่แก้)
  const okToLeaveEdits = () => {
    if (!dirty) return true;
    if (!window.confirm("มีช่องข้อมูลคลิปที่แก้ไว้แต่ยังไม่ได้กดบันทึก — เปลี่ยนสถานะต่อจะไม่บันทึกช่องพวกนั้น ทำต่อไหม?")) return false;
    setF(base);
    return true;
  };
  async function pick(to: ClipStatus) {
    if (busy || to === c.status) return;
    if (to === "revise") { setReviseOpen(true); return; }   // สั่งแก้ต้องมีโน้ต + วันส่ง
    if (!okToLeaveEdits()) return;
    setReviseOpen(false);
    setBusy(true);
    await onSet(c, to);
    setBusy(false);
  }
  async function sendRevise() {
    if (busy || !okToLeaveEdits()) return;
    setBusy(true);
    const okd = await onSet(c, "revise", { note: rNote, due: rDue });
    setBusy(false);
    if (okd) onClose();
  }
  async function submitLink() {
    if (busy || !okToLeaveEdits()) return;
    setBusy(true);
    const okd = await onAction(c, "submit", { link });
    setBusy(false);
    if (okd) setLink("");
  }
  async function del() {
    setBusy(true);
    try { await api.del(`/clips/${c.id}`); onDeleted(c.id); } catch (e) { onError(e); setBusy(false); }
  }

  return (
    <Modal wide onClose={() => { if (!dirty || window.confirm("มีช่องที่แก้ไว้แต่ยังไม่ได้บันทึก — ปิดเลยไหม?")) onClose(); }}
      title={<span><span className="font-mono text-sm text-slate-500 mr-2">{clipCode(c.clip_no)}</span>{c.title}</span>}>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-start">
        {/* ซ้าย: สถานะ · ตรวจ · สั่งแก้ · ประวัติ */}
        <div className="space-y-4 min-w-0">
          <section className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
            <div className="text-sm font-semibold text-slate-800">สถานะ — จิ้มเพื่อเปลี่ยน</div>
            <StatusPicker cur={c.status} onPick={pick} busy={busy} />
            <div className="flex flex-wrap gap-2 text-sm pt-1">
              {due.tone !== "none" && <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${DUE_CLS[due.tone]}`}><Clock size={14} />{due.text}</span>}
              {risk.risk && <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-rose-50 text-rose-800 border-rose-300"><AlertTriangle size={14} />{risk.text}</span>}
              {c.revise_count > 0 && <span className="px-2 py-1 rounded-lg border bg-amber-50 text-amber-900 border-amber-200">สั่งแก้มาแล้ว {c.revise_count} รอบ (กติกาไม่เกิน {MAX_REVISE_ROUNDS})</span>}
              <span className="px-2 py-1 rounded-lg border bg-white text-slate-700 border-slate-200">สั่งเมื่อ {thaiDay(c.ordered_at)}</span>
              {c.editor && <span className="px-2 py-1 rounded-lg border bg-sky-50 text-sky-900 border-sky-200">คนตัด {c.editor}</span>}
            </div>
          </section>

          {reviseOpen && c.status !== "revise" && (
            <section className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-amber-950">สั่งแก้ (รอบที่ {c.revise_count + 1}{c.revise_count + 1 > MAX_REVISE_ROUNDS ? " — เกินกติกา" : ""})</div>
                <button onClick={() => setReviseOpen(false)} className="text-sm text-slate-600 hover:underline">ยกเลิก</button>
              </div>
              <textarea autoFocus className={`${fieldCls} min-h-[100px]`} value={rNote} onChange={(e) => setRNote(e.target.value)}
                placeholder={"บอกนาทีในคลิป เช่น\n0:05 ตัดช่วงเงียบออก\n0:20 ตัวหนังสือราคาใหญ่ขึ้น"} />
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className={labelCls}>ต้องส่งงานแก้ภายใน</label>
                  <DateField value={rDue} onChange={setRDue} className={`${fieldCls} !w-44`} aria-label="ต้องส่งงานแก้ภายใน" />
                </div>
                <button disabled={busy || !rNote.trim() || !rDue} onClick={sendRevise}
                  className={`${btnBase} bg-amber-500 hover:bg-amber-600 text-slate-900`}>ส่งให้แก้</button>
              </div>
            </section>
          )}

          {safeHref(c.draft_link) && (
            <section className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-sm">
              <div className="text-violet-900 font-semibold mb-1">คลิปที่ส่งตรวจล่าสุด</div>
              <a href={safeHref(c.draft_link)} target="_blank" rel="noopener noreferrer" className="text-[#1F4E78] underline break-all inline-flex items-center gap-1"><ExternalLink size={14} className="shrink-0" />{c.draft_link}</a>
            </section>
          )}
          {c.status === "revise" && c.revise_note && (
            <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 whitespace-pre-wrap break-words"><b>สั่งแก้ล่าสุด:</b> {c.revise_note}</section>
          )}

          {/* คนตัดส่งมาทางไลน์ → วางลิงก์ให้ (ขึ้นรอตรวจ + เก็บลิงก์) */}
          {(c.status === "todo" || c.status === "editing" || c.status === "revise") && (
            <details className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
              <summary className="cursor-pointer text-slate-700">คนตัดส่งคลิปมาทางไลน์? วางลิงก์ส่งตรวจแทนได้</summary>
              <div className="flex gap-2 mt-2">
                <input className={fieldCls} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" inputMode="url" />
                <button disabled={busy || !link.trim()} onClick={submitLink} className={`${btnBase} ${btnPrimary} shrink-0`}>ส่งตรวจ</button>
              </div>
            </details>
          )}

          <section>
            <h3 className="font-semibold text-slate-800 mb-2">ประวัติ</h3>
            <ol className="space-y-1.5 text-sm">
              {[...c.history].reverse().map((e, i) => <HistoryRow key={i} e={e} />)}
            </ol>
          </section>
        </div>

        {/* ขวา: ข้อมูลคลิป (แก้ได้) */}
        <section className="rounded-xl border border-slate-200 bg-white p-3 space-y-3 min-w-0">
          <div className="text-sm font-semibold text-slate-800">ข้อมูลคลิป</div>
          <div>
            <label className={labelCls}>ชื่อคลิป</label>
            <input className={fieldCls} value={f.title} onChange={(e) => set("title", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>คนตัด</label>
            <EditorPicker value={f.editor} onChange={(v) => set("editor", v)} names={names} />
          </div>
          <div>
            <label className={labelCls}>บรีฟ</label>
            <textarea className={`${fieldCls} min-h-[90px]`} value={f.brief} onChange={(e) => set("brief", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>ลิงก์ไฟล์ดิบ</label>
            <div className="flex gap-2">
              <input className={fieldCls} value={f.raw_link} onChange={(e) => set("raw_link", e.target.value)} inputMode="url" />
              {safeHref(c.raw_link) && <a href={safeHref(c.raw_link)} target="_blank" rel="noopener noreferrer" className={`${btnBase} ${btnPlain} shrink-0`} aria-label="เปิดไฟล์ดิบ"><ExternalLink size={16} /></a>}
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>กำหนดส่ง (รอบนี้)</label>
              <DateField value={f.due_date} onChange={(v) => set("due_date", v)} className={fieldCls} aria-label="กำหนดส่ง" />
            </div>
            <div>
              <label className={labelCls}>วันโพสต์</label>
              <DateField value={f.post_date} onChange={(v) => set("post_date", v)} className={fieldCls} aria-label="วันโพสต์" />
            </div>
          </div>
          <div>
            <label className={labelCls}>โน้ตของคุณ (คนตัดไม่เห็น)</label>
            <textarea className={`${fieldCls} min-h-[70px]`} value={f.owner_note} onChange={(e) => set("owner_note", e.target.value)} />
          </div>
          <div className="flex items-center justify-between gap-2">
            {dirty ? <span className="text-xs text-amber-800">ยังไม่ได้บันทึก</span> : <span />}
            <button disabled={busy || !dirty} onClick={saveFields} className={`${btnBase} ${btnPrimary}`}>{busy ? "กำลังบันทึก…" : "บันทึกข้อมูลคลิป"}</button>
          </div>
          <div className="pt-3 border-t border-slate-200 flex justify-end">
            {!confirmDel
              ? <button onClick={() => setConfirmDel(true)} className={`${btnBase} bg-white border border-rose-200 text-rose-700 hover:bg-rose-50`}><Trash2 size={16} />ลบคลิปนี้</button>
              : <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-rose-800">ลบแล้วเอากลับไม่ได้ (ประวัติหายด้วย) — แน่ใจไหม?</span>
                  <button onClick={() => setConfirmDel(false)} className={`${btnBase} ${btnPlain}`}>ไม่ลบ</button>
                  <button disabled={busy} onClick={del} className={`${btnBase} bg-rose-700 hover:bg-rose-800 text-white`}>ลบเลย</button>
                </div>}
          </div>
        </section>
      </div>
    </Modal>
  );
}


const EV_LABEL: Record<string, string> = { ...ACTION_LABEL, create: "สั่งงาน", edit: "แก้ข้อมูล", set: "เปลี่ยนสถานะ" };
function HistoryRow({ e }: { e: ClipEvent }) {
  const d = new Date(e.at);
  const when = Number.isNaN(d.getTime()) ? "" : d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <li className="flex gap-2 items-start">
      <span className="text-slate-500 w-28 shrink-0 tabular-nums">{when}</span>
      <span className="text-slate-800">
        <b>{e.by}</b> · {EV_LABEL[e.action] ?? e.action}
        {e.due ? <span className="text-slate-600"> · ส่งภายใน {thaiDay(e.due)}</span> : null}
        {e.note ? <span className="block text-slate-700 whitespace-pre-wrap">{e.note}</span> : null}
        {safeHref(e.link) ? <a href={safeHref(e.link)} target="_blank" rel="noopener noreferrer" className="block text-[#1F4E78] underline break-all">{e.link}</a> : null}
      </span>
    </li>
  );
}
