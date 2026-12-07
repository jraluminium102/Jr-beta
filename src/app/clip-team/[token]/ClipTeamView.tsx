"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CLIP_RULES, CLIP_EDITORS_DEFAULT, CLIP_STATUS_LABEL, CLIP_STATUS_CLS, CLIP_REVIEWER, isReviewer,
  clipCode, dueInfo, thaiDay, clipSort, inEditorHands,
  type Clip, type DueTone,
} from "@/lib/clips";

/**
 * หน้าลิงก์ทีมตัด — ตัวหนังสือใหญ่ ปุ่มใหญ่ (ใช้บนมือถือได้)
 *   ชื่อที่เลือกจำไว้ในเครื่อง (localStorage) · รีเฟรชข้อมูลเองทุก 1 นาที
 */
type TeamClip = Omit<Clip, "owner_note">;
type Data = { clips: TeamClip[]; today: string };

const NAME_KEY = "clip_team_name";
const DUE_CLS: Record<DueTone, string> = {
  late: "bg-rose-100 text-rose-800 border-rose-300",
  today: "bg-orange-100 text-orange-800 border-orange-300",
  soon: "bg-amber-50 text-amber-900 border-amber-300",
  ok: "bg-slate-50 text-slate-700 border-slate-200",
  none: "",
};
const safeHref = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);

export default function ClipTeamView({ token }: { token: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [name, setName] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);

  useEffect(() => { try { setName(localStorage.getItem(NAME_KEY) || ""); } catch { /* ignore */ } }, []);
  const pickName = (n: string) => { setName(n); try { localStorage.setItem(NAME_KEY, n); } catch { /* ignore */ } };

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/clip-team/${encodeURIComponent(token)}`, { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || "โหลดไม่สำเร็จ");
      setData(j.data as Data);
      setLoadErr("");
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : "โหลดไม่สำเร็จ");
    }
  }, [token]);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);

  async function act(c: TeamClip, action: "start" | "submit", extra: { link?: string; note?: string } = {}): Promise<boolean> {
    if (!name) { setToast({ text: "เลือกชื่อตัวเองด้านบนก่อน", bad: true }); return false; }
    try {
      const res = await fetch(`/api/clip-team/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: c.id, action, by: name, updated_at: c.updated_at, ...extra }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) {
        if (res.status === 409 || res.status === 422) load();
        throw new Error(j.error || "บันทึกไม่สำเร็จ");
      }
      const nc = j.data as TeamClip;
      setData((d) => d ? { ...d, clips: d.clips.map((x) => (x.id === nc.id ? nc : x)) } : d);
      setToast({ text: action === "start" ? `${clipCode(c.clip_no)} เริ่มตัดแล้ว` : `${clipCode(c.clip_no)} ส่งตรวจแล้ว — รอ${CLIP_REVIEWER}ตรวจ` });
      return true;
    } catch (e) {
      setToast({ text: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ", bad: true });
      return false;
    }
  }

  const today = data?.today ?? "";
  const names = useMemo(() => Array.from(new Set([...CLIP_EDITORS_DEFAULT, ...(data?.clips ?? []).map((c) => (c.editor ?? "").trim()).filter(Boolean)])).filter((n) => !isReviewer(n)), [data]);
  const sorted = useMemo(() => (data && today ? [...data.clips].sort(clipSort(today) as (a: TeamClip, b: TeamClip) => number) : []), [data, today]);
  const mineOrAll = (c: TeamClip) => showAll || !name || (c.editor ?? "").trim() === name;
  const todo = sorted.filter((c) => inEditorHands(c.status) && mineOrAll(c) && (c.editor ?? "").trim());
  const unassigned = sorted.filter((c) => inEditorHands(c.status) && !(c.editor ?? "").trim());
  const waiting = sorted.filter((c) => c.status === "review" && mineOrAll(c));
  const done = sorted.filter((c) => ["approved", "scheduled", "posted"].includes(c.status) && mineOrAll(c));

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-slate-900">
      <div className="max-w-3xl mx-auto p-3 sm:p-5 space-y-4">
        <header>
          <h1 className="text-2xl font-bold">งานตัดคลิป · JR</h1>
          <p className="text-[15px] text-slate-700">ตัดเสร็จ วางลิงก์แล้วกด “ส่งตรวจ” ได้เลย ไม่ต้องทักบอก</p>
        </header>

        <section className="bg-white rounded-2xl border border-slate-200 p-3">
          <div className="text-sm text-slate-700 mb-2">ฉันคือ</div>
          <div className="flex flex-wrap gap-2">
            {names.map((n) => (
              <button key={n} onClick={() => pickName(n)}
                className={`px-5 py-2.5 rounded-full text-base font-semibold border ${name === n ? "bg-[#1F4E78] text-white border-[#1F4E78]" : "bg-white text-slate-800 border-slate-300"}`}>{n}</button>
            ))}
          </div>
          {name && (
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="w-4 h-4" />
              ดูงานของทั้งทีม
            </label>
          )}
        </section>

        {loadErr && <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-rose-800">{loadErr}</div>}
        {!data && !loadErr && <div className="text-slate-600">กำลังโหลด…</div>}

        {data && (
          <>
            <Group title={name && !showAll ? `งานของ ${name} ที่ต้องทำ` : "งานที่ต้องทำ"} count={todo.length} empty="ไม่มีงานค้าง">
              {todo.map((c) => <TeamCard key={c.id} c={c} today={today} onAct={act} />)}
            </Group>
            {unassigned.length > 0 && (
              <Group title="ยังไม่มีคนรับ (กดเริ่มตัด = รับงานนี้)" count={unassigned.length}>
                {unassigned.map((c) => <TeamCard key={c.id} c={c} today={today} onAct={act} />)}
              </Group>
            )}
            <Group title={`ส่งแล้ว รอ${CLIP_REVIEWER}ตรวจ`} count={waiting.length} empty="—">
              {waiting.map((c) => <TeamCard key={c.id} c={c} today={today} onAct={act} />)}
            </Group>
            {done.length > 0 && (
              <Group title="ผ่านแล้ว / โพสต์แล้ว (7 วันล่าสุด)" count={done.length}>
                {done.map((c) => <TeamCard key={c.id} c={c} today={today} onAct={act} />)}
              </Group>
            )}
          </>
        )}

        <section className="bg-white rounded-2xl border border-slate-200 p-4">
          <h2 className="font-bold mb-2">กติกาทีมตัดคลิป</h2>
          <ol className="list-decimal pl-5 space-y-1.5 text-[15px] text-slate-800">
            {CLIP_RULES.map((r) => <li key={r}>{r}</li>)}
          </ol>
        </section>
      </div>

      {toast && (
        <div role="status" className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-3 rounded-xl shadow-lg text-[15px] font-medium max-w-[92vw] ${toast.bad ? "bg-rose-700 text-white" : "bg-slate-900 text-white"}`}>
          {toast.text}
        </div>
      )}
    </div>
  );
}

function Group({ title, count, empty, children }: { title: string; count: number; empty?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="font-bold text-lg mb-2">{title} <span className="text-slate-500 tabular-nums">{count}</span></h2>
      <div className="space-y-2.5">
        {count === 0 && empty ? <div className="text-slate-600 bg-white rounded-xl border border-slate-200 p-3">{empty}</div> : children}
      </div>
    </section>
  );
}

function TeamCard({ c, today, onAct }: {
  c: TeamClip; today: string;
  onAct: (c: TeamClip, a: "start" | "submit", extra?: { link?: string; note?: string }) => Promise<boolean>;
}) {
  const due = dueInfo(c, today);
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const canSubmit = c.status === "todo" || c.status === "editing" || c.status === "revise";
  const run = async (a: "start" | "submit") => {
    if (busy) return;
    setBusy(true);
    const okd = await onAct(c, a, a === "submit" ? { link, note } : {});
    setBusy(false);
    if (okd) { setLink(""); setNote(""); }
  };
  return (
    <article className={`bg-white rounded-2xl border p-4 space-y-2.5 ${due.tone === "late" ? "border-rose-300" : "border-slate-200"}`}>
      <div className="flex items-start gap-2">
        <span className="font-mono text-sm text-slate-500 pt-0.5">{clipCode(c.clip_no)}</span>
        <h3 className="font-bold text-[17px] leading-snug flex-1">{c.title}</h3>
      </div>
      <div className="flex flex-wrap gap-1.5 text-sm">
        <span className={`px-2 py-0.5 rounded border ${CLIP_STATUS_CLS[c.status]}`}>{CLIP_STATUS_LABEL[c.status]}</span>
        {c.editor && <span className="px-2 py-0.5 rounded border bg-sky-50 text-sky-900 border-sky-200">{c.editor}</span>}
        {due.tone !== "none" && <span className={`px-2 py-0.5 rounded border font-semibold ${DUE_CLS[due.tone]}`}>{due.text}</span>}
        {c.post_date && <span className="px-2 py-0.5 rounded border bg-white text-slate-700 border-slate-200">โพสต์ {thaiDay(c.post_date)}</span>}
        {c.revise_count > 0 && <span className="px-2 py-0.5 rounded border bg-amber-50 text-amber-900 border-amber-200">แก้รอบ {c.revise_count}</span>}
      </div>

      {c.status === "revise" && c.revise_note && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[15px] text-amber-950 whitespace-pre-wrap">
          <div className="font-bold mb-0.5">ต้องแก้</div>{c.revise_note}
        </div>
      )}
      {c.brief && <div className="text-[15px] text-slate-800 whitespace-pre-wrap"><span className="text-slate-500">บรีฟ: </span>{c.brief}</div>}

      <div className="flex flex-wrap gap-2 text-sm">
        {safeHref(c.raw_link) && <a href={safeHref(c.raw_link)} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[#1F4E78] font-semibold">เปิดไฟล์ดิบ</a>}
        {safeHref(c.draft_link) && <a href={safeHref(c.draft_link)} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-[#1F4E78] font-semibold">คลิปที่ส่งล่าสุด</a>}
      </div>

      {c.status === "todo" && (
        <button disabled={busy} onClick={() => run("start")} className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white font-semibold disabled:opacity-50">เริ่มตัด</button>
      )}
      {canSubmit && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
          <div className="text-sm font-semibold text-slate-800">ตัดเสร็จแล้ว? วางลิงก์คลิป</div>
          <input value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" placeholder="https://drive.google.com/…"
            className="w-full bg-white text-[15px] px-3 py-2.5 rounded-lg border border-slate-300 outline-none focus:border-[#1F4E78] focus:ring-2 focus:ring-[#1F4E78]/20" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="ฝากบอก (ไม่ใส่ก็ได้)"
            className="w-full bg-white text-[15px] px-3 py-2.5 rounded-lg border border-slate-300 outline-none focus:border-[#1F4E78] focus:ring-2 focus:ring-[#1F4E78]/20" />
          <button disabled={busy || !link.trim()} onClick={() => run("submit")}
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#1F4E78] hover:bg-[#183d5e] text-white font-semibold disabled:opacity-50">ส่งตรวจ</button>
        </div>
      )}
    </article>
  );
}
