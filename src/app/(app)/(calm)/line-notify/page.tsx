"use client";

/**
 * แจ้งเตือนลูกค้าทางไลน์ก่อนวันนัด (0180) — เจ้าของสั่ง 14 ธ.ค.69: เตือนก่อนถึงวัน ประเมิน / วัดจริง / ติดตั้ง
 *   หน้านี้ทำ 4 อย่าง: ต่อไลน์ร้าน · เปิด/ปิด/ทดสอบ · ผูก "ไลน์ไหน = ลูกค้าคนไหน" ของนัดที่จะถึง · ดูประวัติการส่ง
 *   ตรรกะ src/lib/line-notify.ts · เซิร์ฟเวอร์ src/lib/line-server.ts · ตัวส่งอัตโนมัติ /api/line/cron (ทุกวัน ~09:30 · เก็บตก ~17:00)
 */

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Link2, X, RefreshCw, Copy, CheckCircle2, AlertTriangle, Search, Send, Ban, Undo2, UserCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import {
  KIND_LABEL, NOTIFY_KINDS, DEFAULT_TEMPLATES, TEMPLATE_MAX, SEND_TIME_TEXT, SWEEP_TIME_TEXT, renderMessage, autoMessage, AUTO_TAG, thaiDateShort,
  type NotifyKind, type NotifyMode, type NotifyConfig, type ApptView,
} from "@/lib/line-notify";

const fieldCls =
  "w-full bg-white text-slate-900 text-[15px] px-2.5 py-2 rounded-lg border border-slate-300 " +
  "focus:border-[#1F4E78] focus:ring-2 focus:ring-[#1F4E78]/20 outline-none placeholder-slate-500 min-h-[40px]";
const btnBase = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary = "bg-[#1F4E78] hover:bg-[#183d5e] text-white";
const btnPlain = "bg-white hover:bg-slate-50 border border-slate-300 text-slate-800";
const card = "bg-white border border-slate-200 rounded-xl p-4";
const KIND_CLS: Record<NotifyKind, string> = {
  ASSESS: "bg-sky-100 text-sky-900 border-sky-200",
  CLEAR: "bg-amber-100 text-amber-900 border-amber-200",
  SHOWROOM: "bg-rose-100 text-rose-900 border-rose-200",
  MEASURE: "bg-violet-100 text-violet-900 border-violet-200",
  INSTALL: "bg-emerald-100 text-emerald-900 border-emerald-200",
};
const MODE_LABEL: Record<NotifyMode, string> = { OFF: "ปิดอยู่", TEST: "ทดสอบ", LIVE: "เปิดใช้จริง" };

type Contact = { line_user_id: string; display_name: string; picture_url: string | null; following: boolean; last_seen_at: string | null; phones?: string | null; last_text?: string | null; last_text_at?: string | null };
type Data = {
  needsMigration: boolean; dbMsg?: string; today: string; tomorrow: string; config: NotifyConfig;
  conn: { hasSecret: boolean; hasToken: boolean; autoToken?: boolean; fromEnv: boolean; bot: { basicId: string; displayName: string; chatMode: string } | null; botError: string; quota: { limit: number | null; used: number | null } };
  contactsCount: number;
  tester: { line_user_id: string; display_name: string; following: boolean } | null;
  appts: ApptView[]; warnings: string[];
  recent: { id: string; kind: string; appt_date: string; customer_name: string; to_name: string; status: string; error: string | null; at: string | null; test_mode: boolean; by?: string }[];
  webhookUrl: string; canAdmin: boolean; canLink: boolean;
};
type PickTarget = { mode: "link"; appt: ApptView } | { mode: "tester" };

const errMsg = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "เกิดข้อผิดพลาด");

function ago(iso: string | null): string {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return "เมื่อครู่";
  if (m < 60) return `${m} นาทีที่แล้ว`;
  if (m < 1440) return `${Math.round(m / 60)} ชม.ที่แล้ว`;
  return `${Math.round(m / 1440)} วันที่แล้ว`;
}
function clock(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(Date.parse(iso) + 7 * 3600_000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function Avatar({ url, name, big }: { url: string | null; name: string; big?: boolean }) {
  const sz = big ? "w-11 h-11" : "w-7 h-7";
  return url
    // eslint-disable-next-line @next/next/no-img-element
    ? <img src={url} alt="" referrerPolicy="no-referrer" className={`${sz} rounded-full object-cover bg-slate-200 shrink-0`} />
    : <span className={`${sz} rounded-full bg-slate-200 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0`}>{(name || "?").slice(0, 1)}</span>;
}
const fmtPhone = (d: string) => (d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d);

export default function LineNotifyPage() {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["line-notify"],
    queryFn: () => api.get<Data>("/line/notify").then((r) => r.data),
    refetchOnWindowFocus: false,
  });
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pick, setPick] = useState<PickTarget | null>(null);
  const reload = () => qc.invalidateQueries({ queryKey: ["line-notify"] });

  /** ทำงาน 1 อย่าง: ล็อกปุ่ม → เรียก → แจ้งผล → โหลดใหม่ */
  async function act(key: string, fn: () => Promise<string | void>, quick?: (d: Data) => Data) {
    if (busy) return;
    setBusy(key); setMsg(null);
    try {
      const t = await fn(); if (t) setMsg({ ok: true, text: t });
      // quick = แก้ข้อมูลบนจอทันที (ผูก/เลิกผูก) ไม่ต้องรอโหลดทั้งหน้า — ของจริงโหลดตามหลังมาทับเอง
      if (quick) { qc.setQueryData<Data>(["line-notify"], (d) => (d ? quick(d) : d)); void reload(); }
      else await reload();
    }
    catch (e) { setMsg({ ok: false, text: errMsg(e) }); }
    finally { setBusy(""); }
  }

  if (isLoading) return <div className="p-6 text-slate-600">กำลังโหลด…</div>;
  if (error || !data) return (
    <div className="p-6">
      <div className="text-rose-700 font-semibold">โหลดไม่ได้ — {errMsg(error)}</div>
      <button className={`${btnBase} ${btnPlain} mt-3`} onClick={() => refetch()}>ลองใหม่</button>
    </div>
  );

  if (data.needsMigration) return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-bold flex items-center gap-2"><Bell className="w-5 h-5" /> แจ้งเตือนลูกค้าทางไลน์</h1>
      <div className="mt-4 bg-amber-50 border border-amber-300 rounded-xl p-4 text-amber-900">
        <div className="font-semibold">ยังใช้ไม่ได้ — ต้องรันไฟล์ 0180_line_notify.sql ก่อน</div>
        <div className="text-sm mt-1">รันแล้วกดปุ่มด้านล่างเพื่อโหลดหน้านี้ใหม่ ส่วนอื่นของเว็บใช้งานได้ตามปกติ</div>
        {data.dbMsg && <div className="text-xs mt-2 text-amber-800/80 break-all">{data.dbMsg}</div>}
        <button className={`${btnBase} ${btnPlain} mt-3`} onClick={() => refetch()}><RefreshCw className="w-4 h-4" /> โหลดใหม่</button>
      </div>
    </div>
  );

  const { config: cfg, conn } = data;
  const connected = conn.hasSecret && conn.hasToken && !!conn.bot;
  const tomorrowAppts = data.appts.filter((a) => a.date === data.tomorrow && cfg.kinds[a.kind]);
  const eligible = tomorrowAppts.filter((a) => !a.blocked && !a.skipped);
  const willSend = eligible.filter((a) => a.recipients.some((r) => r.following));
  // โหมดทดสอบส่งเข้าผู้ทดสอบทุกนัด แม้ยังไม่ผูกไลน์ · ใช้จริงส่งเฉพาะที่ผูกแล้ว
  const runCount = cfg.mode === "TEST" ? eligible.length : willSend.length;

  const setMode = (mode: NotifyMode) => {
    if (mode === cfg.mode) return;
    if (mode === "LIVE" && !window.confirm(
      `เปิดใช้จริง = ลูกค้าจะได้รับข้อความจากไลน์ร้านจริง ทุกวันราว ${SEND_TIME_TEXT} (เตือนนัดของวันถัดไป · เก็บตกราว ${SWEEP_TIME_TEXT})\n\nพรุ่งนี้มีนัดที่ผูกไลน์แล้ว ${willSend.length} ราย\n\nยืนยันเปิดใช้จริง?`)) return;
    void act("mode", async () => { await api.post("/line/notify", { mode }); return `เปลี่ยนเป็น "${MODE_LABEL[mode]}" แล้ว`; });
  };
  const runNow = () => {
    const who = cfg.mode === "TEST" ? "เข้าไลน์ผู้ทดสอบ (ยังไม่ถึงลูกค้า)" : "ถึงลูกค้าจริง";
    if (!window.confirm(`ส่งแจ้งเตือนนัดของพรุ่งนี้ (${thaiDateShort(data.tomorrow)}) ตอนนี้เลย ${runCount} ราย — ${who}\n\nรายที่ส่งไปแล้วจะไม่ถูกส่งซ้ำ ยืนยัน?`)) return;
    void act("run", async () => {
      const r = (await api.post<{ sent: number; failed: number; already: number; noLink: number; partial: boolean; warnings: string[] }>("/line/send", { action: "run" })).data;
      return `ส่งแล้ว ${r.sent} ราย${r.failed ? ` · ไม่สำเร็จ ${r.failed}` : ""}${r.already ? ` · ส่งไปก่อนแล้ว ${r.already}` : ""}${r.noLink ? ` · ${cfg.mode === "TEST" ? "ในนี้" : ""}ยังไม่ผูกไลน์ ${r.noLink}` : ""}${r.partial ? " · ยังส่งไม่ครบ กดส่งอีกครั้งเพื่อส่งรายที่เหลือ" : ""}${r.warnings?.length ? ` · ${r.warnings.join(" · ")}` : ""}`;
    });
  };

  const days = [...new Set(data.appts.map((a) => a.date))];

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2"><Bell className="w-5 h-5" /> แจ้งเตือนลูกค้าทางไลน์</h1>
          <p className="text-sm text-slate-600 mt-0.5">ระบบส่งข้อความจากไลน์ร้านเตือนลูกค้า 1 วันก่อนวันนัด (ประเมินหน้างาน / เคลียร์แบบ / โชว์รูม / วัดจริง) — ทุกวันราว {SEND_TIME_TEXT} และเก็บตกนัดที่เพิ่งยืนยันหรือเพิ่งผูกไลน์อีกรอบราว {SWEEP_TIME_TEXT}</p>
        </div>
        <button className={`${btnBase} ${btnPlain}`} onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} /> โหลดใหม่
        </button>
      </div>

      {msg && (
        <div className={`rounded-lg px-3 py-2 text-sm flex items-start gap-2 border ${msg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-rose-50 border-rose-200 text-rose-900"}`}>
          {msg.ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span className="flex-1">{msg.text}</span>
          <button onClick={() => setMsg(null)} aria-label="ปิดข้อความ"><X className="w-4 h-4" /></button>
        </div>
      )}
      {data.warnings.map((w) => (
        <div key={w} className="rounded-lg px-3 py-2 text-sm bg-amber-50 border border-amber-200 text-amber-900">{w}</div>
      ))}

      {/* ── สถานะ + เปิด/ปิด ── */}
      <section className={card}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="font-semibold">สถานะ</div>
          <span className={`px-2.5 py-1 rounded-full text-sm font-semibold border ${
            cfg.mode === "LIVE" ? "bg-emerald-100 border-emerald-300 text-emerald-900" :
            cfg.mode === "TEST" ? "bg-amber-100 border-amber-300 text-amber-900" : "bg-slate-100 border-slate-300 text-slate-700"}`}>
            {MODE_LABEL[cfg.mode]}
          </span>
          <span className="text-sm text-slate-600">
            {connected ? <>ต่อกับไลน์ <b>{conn.bot!.displayName}</b> ({conn.bot!.basicId}) แล้ว</> : "ยังไม่ได้ต่อกับไลน์ร้าน"}
            {conn.quota.used != null && <> · เดือนนี้ส่งไป {conn.quota.used}{conn.quota.limit != null ? ` จาก ${conn.quota.limit}` : ""} ข้อความ</>}
          </span>
        </div>
        {data.canAdmin && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {(["OFF", "TEST", "LIVE"] as NotifyMode[]).map((m) => (
              <button key={m} disabled={!!busy || (m !== "OFF" && !connected)} onClick={() => setMode(m)}
                className={`${btnBase} ${cfg.mode === m ? btnPrimary : btnPlain}`}>
                {m === "OFF" ? "ปิด" : m === "TEST" ? "ทดสอบ (ส่งเข้าไลน์ผู้ทดสอบ)" : "เปิดใช้จริง (ส่งถึงลูกค้า)"}
              </button>
            ))}
            {cfg.mode !== "OFF" && (
              <button className={`${btnBase} ${btnPlain} ml-auto`} disabled={!!busy || !runCount} onClick={runNow}>
                <Send className="w-4 h-4" /> ส่งของพรุ่งนี้ตอนนี้ ({runCount})
              </button>
            )}
          </div>
        )}
        <div className="text-sm text-slate-600 mt-2">
          {cfg.mode === "OFF" && "ตอนนี้ระบบไม่ส่งอะไรเลย"}
          {cfg.mode === "TEST" && <>ทุกข้อความไปเข้าไลน์ผู้ทดสอบ{data.tester ? <> (<b>{data.tester.display_name || "ไม่มีชื่อ"}</b>)</> : ""} พร้อมบอกว่าของจริงจะถึงใคร (นัดที่ยังไม่ผูกไลน์ก็ส่งให้ดูด้วย) — ลูกค้ายังไม่ได้รับ · เปิดดูในแอปไลน์ของผู้ทดสอบ ห้องแชทของร้าน (ในหน้าแชทของร้านจะไม่เห็นข้อความที่ระบบส่ง)</>}
          {cfg.mode === "LIVE" && "ลูกค้าที่ผูกไลน์ไว้จะได้รับข้อความจริง"}
          {conn.botError && <span className="text-rose-700"> · {conn.botError}</span>}
        </div>
      </section>

      {data.canAdmin && <SetupCard data={data} busy={busy} act={act} onPickTester={() => setPick({ mode: "tester" })} defaultOpen={!connected || !data.tester} />}

      {/* ── นัดที่จะถึง ── */}
      <section className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="font-semibold">นัดที่จะถึง (7 วัน)</div>
          <div className="text-sm text-slate-600">คนที่ทักไลน์ร้านเข้ามาแล้ว {data.contactsCount} คน — ผูกได้เฉพาะคนที่ทักเข้ามาหลังต่อระบบ</div>
        </div>
        {!days.length && <div className="text-sm text-slate-600 mt-3">ไม่มีนัดใน 7 วันข้างหน้า</div>}
        {data.canLink && days.length > 0 && (
          <div className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-slate-800">
            <div className="font-semibold">ปกติผูกไลน์ตอนลงคิวได้เลย — ช่อง "ช่องทางติดต่อลูกค้า" ในฟอร์มคิว ไม่ต้องมาหน้านี้</div>
            <div className="mt-1">หน้านี้ไว้ตามเก็บนัดที่ยังไม่ผูก (ทำครั้งเดียวต่อลูกค้า 1 คน):</div>
            {cfg.auto_link_phone && <div className="mt-1 text-emerald-900"><b>ลูกค้าที่พิมพ์เบอร์โทรมาในแชทไลน์ร้าน ระบบผูกให้เอง ไม่ต้องกด</b> (เบอร์ต้องตรงกับเบอร์ในนัด และตรงอยู่คนเดียว) — ที่ต้องกดเองคือลูกค้าที่ไม่ได้พิมพ์เบอร์มา</div>}
            <ol className="list-decimal pl-5 mt-1 space-y-0.5">
              <li>ดูนัดที่ขึ้นว่า <span className="text-amber-800 font-medium">ยังไม่ผูกไลน์</span> แล้วกดปุ่ม <b>ผูกไลน์</b> ท้ายแถว</li>
              <li>หน้าต่างรายชื่อคนที่ทักไลน์ร้านจะเด้งขึ้นมา เรียงตามเวลาที่ทักล่าสุด (ลำดับเดียวกับในแชทไลน์ร้าน) — ดูรูปโปรไฟล์ เวลา และข้อความล่าสุด ว่าเป็นแชทของลูกค้าคนนี้ หรือพิมพ์เบอร์โทรลูกค้าในช่องค้น</li>
              <li>กดที่ชื่อไลน์ของลูกค้าคนนั้น — เสร็จ แถวจะขึ้นชื่อไลน์สีเขียว</li>
            </ol>
            <div className="text-xs text-slate-600 mt-1">ถ้าขึ้นป้ายเขียว "เบอร์ตรงกัน: …" (ลูกค้าพิมพ์เบอร์ของนัดนี้มาในแชท) หรือป้ายฟ้า "น่าจะใช่: …" กดป้ายนั้นได้เลย ไม่ต้องค้น · ชื่อที่ร้านตั้งให้ลูกค้าในแชทไลน์ ระบบมองไม่เห็น (ไลน์ไม่ส่งมาให้) เห็นแต่ชื่อที่ลูกค้าตั้งเอง · หาไม่เจอ = ลูกค้ายังไม่ได้ทักไลน์ร้านหลังต่อระบบ · ผูกผิดกดกากบาทที่ชื่อเพื่อเลิกผูกได้</div>
          </div>
        )}
        {days.map((d) => {
          const list = data.appts.filter((a) => a.date === d);
          const linked = list.filter((a) => a.recipients.length).length;
          return (
            <div key={d} className="mt-4">
              <div className="flex items-baseline gap-2 border-b border-slate-200 pb-1">
                <div className="font-semibold text-slate-900">
                  {d === data.today ? "วันนี้ · " : d === data.tomorrow ? "พรุ่งนี้ · " : ""}{thaiDateShort(d)}
                </div>
                <div className="text-xs text-slate-600">{list.length} นัด · ผูกไลน์แล้ว {linked}</div>
                {d === data.tomorrow && cfg.mode !== "OFF" && <div className="text-xs text-emerald-800 font-semibold">ส่งวันนี้ราว {SEND_TIME_TEXT} · เก็บตก {SWEEP_TIME_TEXT}</div>}
              </div>
              <div className="divide-y divide-slate-100">
                {list.map((a) => (
                  <ApptRow key={`${a.kind}|${a.ref_id}|${a.date}`} a={a} data={data} busy={busy} act={act} onLink={() => setPick({ mode: "link", appt: a })} />
                ))}
              </div>
            </div>
          );
        })}
      </section>

      {data.canAdmin && <TemplateCard cfg={cfg} tomorrow={data.tomorrow} busy={busy} act={act} hasTester={!!data.tester} />}

      {/* ── ประวัติ ── */}
      <section className={card}>
        <div className="font-semibold">ประวัติการส่งล่าสุด</div>
        {!data.recent.length ? <div className="text-sm text-slate-600 mt-2">ยังไม่มีการส่ง</div> : (
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-600 border-b border-slate-200">
                <th className="py-1.5 pr-3 font-medium">ส่งเมื่อ</th><th className="py-1.5 pr-3 font-medium">นัด</th>
                <th className="py-1.5 pr-3 font-medium">ลูกค้า</th><th className="py-1.5 pr-3 font-medium">ส่งถึงไลน์</th><th className="py-1.5 font-medium">ผล</th>
              </tr></thead>
              <tbody>
                {data.recent.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100 align-top">
                    <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">{clock(r.at)}{r.by && <span className="block text-xs text-slate-600">{r.by}</span>}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{r.kind === "TEST" ? "ตัวอย่าง" : `${KIND_LABEL[r.kind as NotifyKind] ?? r.kind} ${thaiDateShort(r.appt_date)}`}</td>
                    <td className="py-1.5 pr-3">{r.customer_name || "—"}</td>
                    <td className="py-1.5 pr-3">{r.to_name || "—"}{r.test_mode && <span className="text-amber-800"> (ทดสอบ)</span>}</td>
                    <td className="py-1.5">
                      {r.status === "SENT" ? <span className="text-emerald-800 font-semibold">ส่งแล้ว</span> :
                       r.status === "FAILED" ? <span className="text-rose-700">ไม่สำเร็จ — {r.error}</span> :
                       r.status === "SKIPPED" ? <span className="text-slate-600">ไม่ส่งซ้ำ — {r.error}</span> :
                       <span className="text-slate-600">กำลังส่ง / ไม่ทราบผล</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pick && <ContactPicker target={pick} tester={data.tester?.line_user_id ?? ""} onClose={() => setPick(null)} onPicked={(c) => {
        const t = pick; setPick(null);
        if (t.mode === "tester") void act("tester", async () => { await api.post("/line/notify", { test_user_id: c.line_user_id }); return `ตั้ง "${c.display_name || "ไม่มีชื่อ"}" เป็นผู้ทดสอบแล้ว`; });
        else void act("link", async () => {
          await api.post("/line/links", { line_user_id: c.line_user_id, phone_key: t.appt.phone_key || null, customer_id: t.appt.phone_only_link ? null : t.appt.customer_id, label: t.appt.customer_name });
          return `ผูกไลน์ "${c.display_name || "ไม่มีชื่อ"}" กับ ${t.appt.customer_name || "ลูกค้า"} แล้ว`;
        }, addOnScreen(t.appt, c));
      }} />}
    </div>
  );
}

type Act = (key: string, fn: () => Promise<string | void>, quick?: (d: Data) => Data) => Promise<void>;
type Who = { line_user_id: string; display_name: string; picture_url?: string | null };
/** บนจอ: ใส่ไลน์นี้ให้ทุกนัดของลูกค้าคนเดียวกัน (รหัสลูกค้าตรง หรือเบอร์แรกตรง — กติกาเดียวกับเซิร์ฟเวอร์) */
const addOnScreen = (a: ApptView, c: Who) => (d: Data): Data => ({
  ...d,
  appts: d.appts.map((x) => {
    const same = (a.customer_id != null && x.customer_id === a.customer_id) || (!!a.phone_key && x.phone_key === a.phone_key);
    if (!same || x.recipients.some((r) => r.line_user_id === c.line_user_id)) return x;
    return { ...x, suggestions: [], recipients: [...x.recipients, { link_id: `new-${c.line_user_id}`, line_user_id: c.line_user_id, display_name: c.display_name, picture_url: c.picture_url ?? null, following: true }] };
  }),
});
const removeOnScreen = (linkId: string) => (d: Data): Data => ({ ...d, appts: d.appts.map((x) => ({ ...x, recipients: x.recipients.filter((r) => r.link_id !== linkId) })) });

function ApptRow({ a, data, busy, act, onLink }: { a: ApptView; data: Data; busy: string; act: Act; onLink: () => void }) {
  const canKey = !!a.phone_key || a.customer_id != null;
  const [copied, setCopied] = useState(false);
  const copyMsg = async () => {
    const text = renderMessage(data.config.templates[a.kind], a);
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { window.prompt("ก๊อปข้อความนี้ไปส่งลูกค้า", text); }
  };
  const off = !data.config.kinds[a.kind];
  const past = a.date <= data.today;
  const link = (who: Who) => act("link", async () => {
    await api.post("/line/links", { line_user_id: who.line_user_id, phone_key: a.phone_key || null, customer_id: a.phone_only_link ? null : a.customer_id, label: a.customer_name });
    return `ผูกไลน์ "${who.display_name || "ไม่มีชื่อ"}" กับ ${a.customer_name || "ลูกค้า"} แล้ว`;
  }, addOnScreen(a, who));
  const unlink = (id: string, name: string) => {
    if (!window.confirm(`เลิกผูกไลน์ "${name || "ไม่มีชื่อ"}" กับ ${a.customer_name || "ลูกค้านี้"}?\nนัดครั้งต่อไปของลูกค้านี้จะไม่ส่งถึงไลน์นี้ (ผูกใหม่ได้ทุกเมื่อ)`)) return;
    void act("unlink", async () => { await api.del(`/line/links/${id}`); return "เลิกผูกแล้ว"; }, removeOnScreen(id));
  };
  const skip = (on: boolean) => act("skip", async () => {
    await api.post("/line/send", { action: on ? "skip" : "unskip", kind: a.kind, ref_id: a.ref_id, date: a.date, customer_name: a.customer_name });
    return on ? "นัดนี้จะไม่ส่งแจ้งเตือน" : "กลับมาส่งแจ้งเตือนนัดนี้ตามปกติ";
  });

  return (
    <div className="py-2.5 flex flex-col sm:flex-row sm:items-start gap-2">
      <div className="sm:w-[44%] min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${KIND_CLS[a.kind]}`}>{KIND_LABEL[a.kind]}</span>
          {a.time && <span className="text-sm tabular-nums text-slate-700">{a.time} น.</span>}
          <span className="font-medium text-slate-900 break-words">{a.customer_name || "ไม่มีชื่อ"}</span>
        </div>
        <div className="text-xs text-slate-600 mt-0.5">
          {[a.code, a.who && `ผู้เข้า: ${a.who}`, a.line_hint && `ชื่อไลน์ที่จดไว้: ${a.line_hint}`].filter(Boolean).join(" · ") || "—"}
        </div>
      </div>
      <div className="flex-1 min-w-0 text-sm">
        {off ? <span className="text-slate-500">ปิดการเตือนนัดประเภทนี้อยู่</span> :
         a.blocked ? (
           <div className="flex flex-wrap items-center gap-2">
             <span className={a.manual ? "text-amber-800 font-medium" : "text-slate-600"}>{a.manual ? "" : "ไม่ส่ง — "}{a.blocked}</span>
             {/* ข้อความเขียนว่า "พรุ่งนี้" จึงให้ก๊อปเฉพาะวันก่อนนัด */}
             {a.manual && a.date === data.tomorrow && <button onClick={copyMsg} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50"><Copy className="w-3.5 h-3.5" /> {copied ? "ก๊อปแล้ว" : "ก๊อปข้อความไปส่ง"}</button>}
           </div>
         ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {a.recipients.map((r) => (
              <span key={r.link_id} className={`inline-flex items-center gap-1.5 pl-1 pr-1.5 py-0.5 rounded-full border ${r.following ? "bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
                <Avatar url={r.picture_url} name={r.display_name} />
                <span className="max-w-[160px] truncate">{r.display_name || "ไม่มีชื่อ"}</span>
                {r.auto && <span className="text-[11px] text-emerald-800 font-semibold whitespace-nowrap" title="ลูกค้าพิมพ์เบอร์ของนัดนี้มาในแชทไลน์ร้าน ระบบจึงผูกให้เอง — ถ้าไม่ใช่ลูกค้าคนนี้ กดกากบาทเพื่อเลิกผูก (ระบบจะไม่ผูกคู่นี้กลับ)">ระบบผูกให้ (เบอร์ตรง)</span>}
                {!r.following && <span className="text-xs text-rose-700">บล็อกร้าน</span>}
                {data.canLink && !r.link_id.startsWith("new-") && <button disabled={!!busy} onClick={() => unlink(r.link_id, r.display_name)} aria-label="เลิกผูกไลน์นี้" className="text-slate-500 hover:text-rose-700"><X className="w-3.5 h-3.5" /></button>}
              </span>
            ))}
            {!a.recipients.length && !canKey && <span className="text-slate-600">นัดนี้ไม่มีเบอร์โทร — ใส่เบอร์ก่อนจึงผูกไลน์ได้</span>}
            {!a.recipients.length && canKey && <span className="text-amber-800 font-medium">ยังไม่ผูกไลน์</span>}
            {!a.recipients.length && canKey && data.canLink && a.suggestions.map((s) => (
              <button key={s.line_user_id} disabled={!!busy} onClick={() => link(s)}
                className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full border ${s.by === "phone" ? "border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-emerald-900" : "border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900"}`}>
                <Avatar url={s.picture_url} name={s.display_name} />
                <span className="max-w-[170px] truncate">{s.by === "phone" ? "เบอร์ตรงกัน" : "น่าจะใช่"}: {s.display_name || "ไม่มีชื่อ"}</span><span className="font-semibold whitespace-nowrap">· กดเพื่อผูก</span>
              </button>
            ))}
            {canKey && data.canLink && (
              <button disabled={!!busy} onClick={onLink} className={a.recipients.length
                ? "inline-flex items-center gap-1 text-[#1F4E78] font-semibold hover:underline"
                : "inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#1F4E78] text-white font-semibold hover:bg-[#173b5c] disabled:opacity-50"}>
                <Link2 className="w-3.5 h-3.5" /> {a.recipients.length ? "เพิ่มไลน์" : a.suggestions.length ? "เลือกคนอื่น" : "ผูกไลน์"}
              </button>
            )}
            {a.skipped && <span className="inline-flex items-center gap-1 text-slate-700"><Ban className="w-3.5 h-3.5" /> ตั้งไว้ว่าไม่ต้องส่ง</span>}
            {data.canLink && !past && (a.skipped
              ? <button disabled={!!busy} onClick={() => skip(false)} className="inline-flex items-center gap-1 text-slate-600 hover:underline"><Undo2 className="w-3.5 h-3.5" /> กลับมาส่ง</button>
              : a.recipients.length > 0 && !a.sent.some((s) => s.status === "SENT" && !s.test_mode) &&
                <button disabled={!!busy} onClick={() => skip(true)} className="text-slate-500 hover:underline">ไม่ต้องส่งนัดนี้</button>)}
          </div>
        )}
        {a.sent.map((s, i) => (
          <div key={i} className={`text-xs mt-1 ${s.status === "SENT" ? "text-emerald-800" : s.status === "FAILED" ? "text-rose-700" : "text-slate-600"}`}>
            {s.status === "SENT" ? "ส่งแล้ว" : s.status === "FAILED" ? `ส่งไม่สำเร็จ — ${s.error}` : s.status === "SKIPPED" ? `ไม่ส่งซ้ำ — ${s.error}` : "กำลังส่ง / ไม่ทราบผล"} · {s.to_name || "—"}{s.test_mode ? " (ทดสอบ)" : ""} · {clock(s.at)}
          </div>
        ))}
      </div>
    </div>
  );
}

// ช่องค่าลับ: ไม่ใช้ type="password" (เบราว์เซอร์จะมองเป็นฟอร์มล็อกอิน แล้วเติมอีเมล/รหัสผ่านของเว็บลงมาเอง) — บังตัวอักษรด้วย CSS แทน
const maskStyle = { WebkitTextSecurity: "disc" } as React.CSSProperties;

function SetupCard({ data, busy, act, onPickTester, defaultOpen }: { data: Data; busy: string; act: Act; onPickTester: () => void; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [channelId, setChannelId] = useState("");
  const [secret, setSecret] = useState("");
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const { conn } = data;
  const saveCreds = () => act("creds", async () => {
    await api.post("/line/secrets", { ...(channelId.trim() ? { channelId: channelId.trim() } : {}), ...(secret.trim() ? { secret: secret.trim() } : {}), ...(token.trim() ? { token: token.trim() } : {}) });
    setChannelId(""); setSecret(""); setToken("");
    return "บันทึกค่าเชื่อมต่อแล้ว";
  });
  // ตรวจ/ตั้ง webhook: ถามไลน์ตรง ๆ แล้วแปลผลเป็นภาษาคน
  type WhCheck = { tokenError: string; expected: string; endpoint: string; active: boolean | null; endpointError: string; test: { success: boolean | null; statusCode: number | null; reason: string; detail: string; error: string } };
  const [wh, setWh] = useState<{ ok: boolean; text: string; canFix: boolean } | null>(null);
  const readWh = (c: WhCheck) => {
    if (c.tokenError) return { ok: false, canFix: false, text: `ต่อไลน์ไม่ได้ — ${c.tokenError}` };
    if (c.endpointError) return { ok: false, canFix: true, text: `ไลน์ร้านยังไม่ได้ตั้งที่อยู่ Webhook (${c.endpointError})` };
    if (c.endpoint !== c.expected) return { ok: false, canFix: true, text: `ที่อยู่ Webhook ในไลน์ร้านไม่ใช่ของเว็บนี้ (ตอนนี้ตั้งเป็น ${c.endpoint || "ว่าง"}) — ไลน์จึงส่งมาไม่ถึง` };
    if (c.active === false) return { ok: false, canFix: false, text: "ที่อยู่ถูกแล้ว แต่สวิตช์ Webhook ในไลน์ร้านยังปิดอยู่ (ตั้งค่า → ตั้งค่าการตอบกลับ)" };
    if (c.test.success) return { ok: true, canFix: false, text: "เชื่อมต่อถูกต้อง — ไลน์ยิงมาถึงเว็บแล้ว ลองทักไลน์ร้าน 1 ข้อความแล้วกดโหลดใหม่" };
    return { ok: false, canFix: false, text: `ไลน์ยิงมาแล้วแต่ไม่ผ่าน (${c.test.statusCode ?? c.test.error ?? "?"} ${c.test.reason})${c.test.statusCode === 401 ? " — ความลับแชนแนลในข้อ 1 ไม่ตรงกับไลน์ร้าน" : ""}` };
  };
  const whRun = (action: "webhook-check" | "webhook-set") => act(action, async () => {
    setWh(null);
    const c = await api.post<WhCheck>("/line/send", { action });
    setWh(readWh(c.data));
  });
  const copy = async () => { try { await navigator.clipboard.writeText(data.webhookUrl); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* คัดลอกเองได้จากช่อง */ } };
  const step = (n: number, done: boolean) => (
    <span className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${done ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-700"}`}>{done ? "✓" : n}</span>
  );
  return (
    <section className={card}>
      <button className="w-full flex items-center justify-between text-left" onClick={() => setOpen((v) => !v)}>
        <span className="font-semibold">ต่อไลน์ร้าน + ทดสอบ (ทำครั้งเดียว)</span>
        <span className="text-sm text-slate-600">{open ? "ซ่อน" : "แสดง"}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-4">
          <div className="flex gap-3">
            {step(1, conn.hasSecret && conn.hasToken && !!conn.bot)}
            <div className="flex-1 min-w-0">
              <div className="font-medium">ใส่ค่าเชื่อมต่อของไลน์ร้าน</div>
              <div className="text-sm text-slate-600">
                {conn.fromEnv ? "ตั้งค่าไว้ที่ Vercel แล้ว (แก้ที่ Vercel)" :
                 conn.hasSecret && conn.hasToken ? "ใส่ไว้แล้ว — ใส่ใหม่เฉพาะเมื่อจะเปลี่ยนค่า (ระบบไม่แสดงค่าเดิม)" : "เปิดหน้าไลน์ร้าน → ตั้งค่า → Messaging API แล้วคัดลอก “แชนแนล ID” กับ “ความลับแชนแนล” มาวาง 2 ช่องแรก (ช่องที่สามเว้นว่างได้)"}
              </div>
              {!conn.fromEnv && (
                <div className="grid sm:grid-cols-2 gap-2 mt-2">
                  <input className={fieldCls} type="text" inputMode="numeric" autoComplete="off" name="line-ch-no" data-lpignore="true" data-1p-ignore="true" placeholder="แชนแนล ID (ตัวเลข)" value={channelId} onChange={(e) => setChannelId(e.target.value)} />
                  <input className={fieldCls} type="text" style={maskStyle} spellCheck={false} autoComplete="off" name="line-ch-key" data-lpignore="true" data-1p-ignore="true" placeholder="ความลับแชนแนล (Channel secret)" value={secret} onChange={(e) => setSecret(e.target.value)} />
                  <input className={fieldCls} type="text" style={maskStyle} spellCheck={false} autoComplete="off" name="line-ch-tk" data-lpignore="true" data-1p-ignore="true" placeholder="Channel access token (ไม่มีก็เว้นว่าง)" value={token} onChange={(e) => setToken(e.target.value)} />
                  <button className={`${btnBase} ${btnPrimary} sm:w-max`} disabled={!!busy || (!channelId.trim() && !secret.trim() && !token.trim())} onClick={saveCreds}>บันทึกค่าเชื่อมต่อ</button>
                </div>
              )}
            </div>
          </div>
          <div className="flex gap-3">
            {step(2, data.contactsCount > 0)}
            <div className="flex-1 min-w-0">
              <div className="font-medium">วางที่อยู่นี้ในช่อง “ลิงก์ Webhook” ของไลน์ร้าน (ตั้งค่า → Messaging API) กดบันทึก แล้วเปิดสวิตช์ “Webhook” ที่ ตั้งค่า → ตั้งค่าการตอบกลับ</div>
              <div className="flex gap-2 mt-1.5">
                <input className={`${fieldCls} font-mono text-[13px]`} readOnly value={data.webhookUrl} onFocus={(e) => e.currentTarget.select()} />
                <button className={`${btnBase} ${btnPlain} shrink-0`} onClick={copy}><Copy className="w-4 h-4" /> {copied ? "คัดลอกแล้ว" : "คัดลอก"}</button>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-2">
                <button className={`${btnBase} ${btnPlain}`} disabled={!!busy || !conn.hasToken} onClick={() => whRun("webhook-check")}>{busy === "webhook-check" ? "กำลังตรวจ…" : "ตรวจการเชื่อมต่อ"}</button>
                {wh?.canFix && <button className={`${btnBase} ${btnPrimary}`} disabled={!!busy} onClick={() => whRun("webhook-set")}>{busy === "webhook-set" ? "กำลังตั้ง…" : "ตั้งที่อยู่ให้อัตโนมัติ"}</button>}
              </div>
              {wh && <div className={`text-sm mt-1.5 font-medium ${wh.ok ? "text-emerald-800" : "text-rose-700"}`}>{wh.text}</div>}
              <div className="text-sm text-slate-600 mt-1">
                {data.contactsCount > 0 ? `ใช้ได้แล้ว — มีคนทักเข้ามา ${data.contactsCount} คน` : "ยังไม่มีใครทักเข้ามา — ลองทักไลน์ร้าน 1 ข้อความจากมือถือ แล้วกดโหลดใหม่ · ทักแล้วยังไม่ขึ้น = Channel secret ในข้อ 1 ผิด หรือยังไม่ได้เปิด Use webhook"}
              </div>
            </div>
          </div>
          <div className="flex gap-3">
            {step(3, !!data.tester)}
            <div className="flex-1 min-w-0">
              <div className="font-medium">เลือกไลน์ผู้ทดสอบ (ไลน์ของคุณเอง)</div>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                {data.tester && <span className="inline-flex items-center gap-1.5 text-sm"><UserCheck className="w-4 h-4 text-emerald-700" /> {data.tester.display_name || "ไม่มีชื่อ"}</span>}
                <button className={`${btnBase} ${btnPlain}`} disabled={!!busy || !data.contactsCount} onClick={onPickTester}>{data.tester ? "เปลี่ยนผู้ทดสอบ" : "เลือกผู้ทดสอบ"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function TemplateCard({ cfg, tomorrow, busy, act, hasTester }: { cfg: NotifyConfig; tomorrow: string; busy: string; act: Act; hasTester: boolean }) {
  const [tpl, setTpl] = useState(cfg.templates);
  const [kinds, setKinds] = useState(cfg.kinds);
  const [pending, setPending] = useState(cfg.include_pending);
  const [autoLink, setAutoLink] = useState(cfg.auto_link_phone);
  // โหลดค่าที่บันทึกไว้เข้าฟอร์มเฉพาะตอน "ค่าที่บันทึกเปลี่ยนจริง" (สลับโหมด/โหลดใหม่ ไม่ล้างข้อความที่พิมพ์ค้าง)
  const savedSig = JSON.stringify([cfg.templates, cfg.kinds, cfg.include_pending, cfg.auto_link_phone]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setTpl(cfg.templates); setKinds(cfg.kinds); setPending(cfg.include_pending); setAutoLink(cfg.auto_link_phone); }, [savedSig]);
  const dirty = useMemo(() => JSON.stringify([tpl, kinds, pending, autoLink]) !== JSON.stringify([cfg.templates, cfg.kinds, cfg.include_pending, cfg.auto_link_phone]), [tpl, kinds, pending, autoLink, cfg]);
  const save = () => act("tpl", async () => { await api.post("/line/notify", { templates: tpl, kinds, include_pending: pending, auto_link_phone: autoLink }); return "บันทึกแล้ว"; });
  const sample = (k: NotifyKind) => act("sample", async () => {
    const r = (await api.post<{ to: string }>("/line/send", { action: "sample", kind: k })).data;
    return `ส่งตัวอย่างเข้าไลน์ "${r.to || "ผู้ทดสอบ"}" แล้ว`;
  });
  return (
    <section className={card}>
      <div className="font-semibold">ข้อความที่ลูกค้าจะได้รับ</div>
      <div className="text-sm text-slate-600 mt-0.5">ใส่ <code>{"{วัน}"}</code> <code>{"{เวลา}"}</code> <code>{"{เวลาประมาณ}"}</code> <code>{"{ชื่อ}"}</code> ตรงที่อยากให้ระบบเติมให้ · นัดที่ไม่มีเวลา ช่อง {"{เวลา}"} จะว่าง</div>
      <div className="text-sm text-slate-600 mt-0.5">ระบบเติมคำว่า <b>{AUTO_TAG}</b> ต่อท้ายทุกข้อความที่ส่งเองให้ ไม่ต้องพิมพ์ในช่อง</div>
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3 mt-3">
        {NOTIFY_KINDS.map((k) => (
          <div key={k} className="min-w-0">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="w-4 h-4" checked={kinds[k]} onChange={(e) => setKinds({ ...kinds, [k]: e.target.checked })} />
              เตือนนัด{KIND_LABEL[k]}
            </label>
            <textarea className={`${fieldCls} mt-1.5 h-52 leading-snug`} maxLength={TEMPLATE_MAX} value={tpl[k]} onChange={(e) => setTpl({ ...tpl, [k]: e.target.value })} />
            <div className="text-xs text-slate-600 mt-1">ตัวอย่างที่ลูกค้าเห็น:</div>
            <div className="mt-1 text-sm whitespace-pre-wrap bg-[#E7F5E9] border border-emerald-200 rounded-lg px-2.5 py-2 text-slate-900">
              {autoMessage(tpl[k], { date: tomorrow, time: k === "INSTALL" ? "" : "10:00", customer_name: "คุณตัวอย่าง" }) || "—"}
            </div>
            <div className="flex gap-3 mt-1.5 text-sm">
              <button className="text-slate-600 hover:underline" onClick={() => setTpl({ ...tpl, [k]: DEFAULT_TEMPLATES[k] })}>คืนข้อความตั้งต้น</button>
              <button className="text-[#1F4E78] font-semibold hover:underline disabled:opacity-50" disabled={!!busy || dirty || !hasTester} onClick={() => sample(k)}
                title={dirty ? "บันทึกข้อความก่อน" : !hasTester ? "เลือกไลน์ผู้ทดสอบก่อน" : ""}>ส่งตัวอย่างเข้าไลน์ผู้ทดสอบ</button>
            </div>
          </div>
        ))}
      </div>
      <label className="flex items-start gap-2 text-sm mt-4">
        <input type="checkbox" className="w-4 h-4 mt-0.5" checked={pending} onChange={(e) => setPending(e.target.checked)} />
        <span>เตือนคิวงาน (ประเมิน / เคลียร์แบบ / โชว์รูม) ที่สถานะยังเป็น “รอ” ด้วย <span className="text-slate-600">(ปกติส่งเฉพาะคิวที่ “ยืนยัน” แล้ว · คิวสถานะ “เสนอ” ไม่ส่งเสมอ)</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm mt-2">
        <input type="checkbox" className="w-4 h-4 mt-0.5" checked={autoLink} onChange={(e) => setAutoLink(e.target.checked)} />
        <span>ผูกไลน์ให้เอง เมื่อลูกค้าพิมพ์เบอร์โทรมาในแชทตรงกับเบอร์ในนัด <span className="text-slate-600">(ต้องตรงอยู่คนเดียว · มี 2 คนขึ้นไปพิมพ์เบอร์เดียวกัน = ให้พนักงานเลือกเอง · คู่ที่พนักงานกดเลิกผูก ระบบไม่ผูกกลับ)</span></span>
      </label>
      <button className={`${btnBase} ${btnPrimary} mt-3`} disabled={!!busy || !dirty || NOTIFY_KINDS.some((k) => !tpl[k].trim())} onClick={save}>บันทึก</button>
    </section>
  );
}

function ContactPicker({ target, tester, onClose, onPicked }: { target: PickTarget; tester: string; onClose: () => void; onPicked: (c: Contact) => void }) {
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const { data, isLoading, error } = useQuery({
    queryKey: ["line-contacts", term],
    queryFn: () => api.get<{ contacts: Contact[]; extra?: boolean }>(`/line/contacts${term ? `?q=${encodeURIComponent(term)}` : ""}`).then((r) => r.data),
  });
  const linkedIds = target.mode === "link" ? new Set(target.appt.recipients.map((r) => r.line_user_id)) : new Set([tester]);
  const apptPhones = target.mode === "link" ? new Set(target.appt.phone_all ?? []) : new Set<string>();
  const phonesOf = (c: Contact) => String(c.phones ?? "").split(/\s+/).filter(Boolean);
  const hit = (c: Contact) => phonesOf(c).some((p) => apptPhones.has(p));
  // คนที่พิมพ์เบอร์ของนัดนี้มาในแชท ขึ้นบนสุด · ที่เหลือเรียงตามเวลาทักล่าสุดเหมือนเดิม
  const list = data ? [...data.contacts.filter(hit), ...data.contacts.filter((c) => !hit(c))] : null;
  const extra = data?.extra !== false;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-start sm:items-center justify-center p-3" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md max-h-[85dvh] flex flex-col text-slate-900">
        <div className="p-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <div className="font-semibold">{target.mode === "tester" ? "เลือกไลน์ผู้ทดสอบ" : `ผูกไลน์ให้ ${target.appt.customer_name || "ลูกค้า"}`}</div>
            <div className="text-sm text-slate-600">
              {target.mode === "tester" ? "เลือกไลน์ของคุณเอง (ต้องทักไลน์ร้านมาก่อน 1 ข้อความ)" :
               <>เลือกไลน์ของลูกค้าคนนี้จากคนที่ทักเข้ามา{target.appt.line_hint ? <> · ชื่อไลน์ที่จดไว้: <b>{target.appt.line_hint}</b></> : ""}</>}
            </div>
            <div className="text-xs text-slate-600 mt-1">
              รายชื่อนี้เป็น <b>ชื่อที่ลูกค้าตั้งเอง</b> ไม่ใช่ชื่อที่ร้านตั้งให้ในแชท (ไลน์ไม่ส่งชื่อนั้นมาให้ระบบ) — ดูรูปโปรไฟล์ เวลาที่ทัก{extra ? " และข้อความล่าสุด" : ""} เทียบกับแชทไลน์ร้าน
            </div>
          </div>
          <button onClick={onClose} aria-label="ปิด"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-3 border-b border-slate-100 relative">
          <Search className="w-4 h-4 absolute left-5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input autoFocus className={`${fieldCls} pl-8`} placeholder={extra ? "ค้น: เบอร์โทร · คำที่ลูกค้าพิมพ์มา · ชื่อไลน์" : "ค้นชื่อไลน์"} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="overflow-y-auto flex-1">
          {isLoading && <div className="p-4 text-sm text-slate-600">กำลังโหลด…</div>}
          {error && <div className="p-4 text-sm text-rose-700">{errMsg(error)}</div>}
          {list && !list.length && <div className="p-4 text-sm text-slate-600">{term ? "ไม่พบ — ลองค้นด้วยเบอร์โทรของลูกค้า หรือคำที่ลูกค้าเพิ่งพิมพ์มา (ค้นด้วยชื่อที่ร้านตั้งให้ในแชทไม่ได้) · ลูกค้าต้องทักไลน์ร้านเข้ามาหลังต่อระบบก่อน จึงจะขึ้นในรายชื่อ" : "ยังไม่มีใครทักเข้ามา"}</div>}
          {list?.map((c) => {
            const already = linkedIds.has(c.line_user_id);
            return (
              <button key={c.line_user_id} disabled={already || !c.following} onClick={() => onPicked(c)}
                className="w-full flex items-center gap-3 px-4 py-2.5 text-left border-b border-slate-100 hover:bg-slate-50 disabled:opacity-50 disabled:hover:bg-white">
                <Avatar url={c.picture_url} name={c.display_name} big />
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate">{c.display_name || "ไม่มีชื่อ"}</span>
                  <span className="block text-xs text-slate-600">ทักล่าสุด {ago(c.last_seen_at)} ({clock(c.last_seen_at)}){!c.following ? " · บล็อกร้านอยู่" : ""}</span>
                  {c.last_text && <span className="block text-xs text-slate-700 truncate">พิมพ์ว่า: “{c.last_text}”</span>}
                  {phonesOf(c).length > 0 && <span className={`block text-xs ${hit(c) ? "text-emerald-800 font-semibold" : "text-slate-600"}`}>{hit(c) ? "เบอร์ตรงกับนัดนี้ · " : "เบอร์ที่พิมพ์มา: "}{phonesOf(c).map(fmtPhone).join(", ")}</span>}
                </span>
                {already && <span className="text-xs text-emerald-800 font-semibold">{target.mode === "tester" ? "ผู้ทดสอบตอนนี้" : "ผูกแล้ว"}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
