"use client";

/**
 * ช่อง "ผูกไลน์ลูกค้า" ในฟอร์มคิว (เจ้าของ 17 ธ.ค.69: "จัดคิวแล้วต้องไปผูกไลน์ในหน้านั้นอีกรอบ" ยาก → ย้ายมาจบตอนลงคิว)
 *   พิมพ์ชื่อไลน์/เบอร์ → หาคนที่ทักไลน์ร้านให้เอง · มั่นใจคนเดียว = เลือกให้ก่อน (เห็นรูป กดเปลี่ยนได้) · ไม่แน่ใจ = ให้กดเลือก
 *   ⚠ ช่องนี้ "ไม่แตะชื่อไลน์ที่เมม" (line_contact) เด็ดขาด — เจ้าของ 21 ธ.ค.69: ต้องได้ทั้งชื่อที่ร้านตั้ง (ใช้ในข้อความก๊อปคิว) และการผูกไลน์ แยกกัน
 *     เดิมต้องพิมพ์ชื่อไลน์จริงทับช่องชื่อเพื่อหาคน ชื่อที่เมมเลยหาย → ช่องค้นของตัวเองอยู่ในกล่องนี้
 *   ตรงนี้ "ยังไม่ผูก" — ส่งแผนให้ฟอร์ม (onPlan) แล้วผูกจริงหลังบันทึกคิวสำเร็จ · ไม่เลือกก็บันทึกคิวได้ปกติ
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { phoneKey, phoneKeys, type LineMatch, type LineMatchContact as C } from "@/lib/line-notify";

export type LinePlan = { link: C | null; unlink: string[] };

const ago = (iso?: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return "";
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 1 ? "เมื่อครู่" : m < 60 ? `${m} นาทีที่แล้ว` : m < 1440 ? `${Math.round(m / 60)} ชม.ที่แล้ว` : `${Math.round(m / 1440)} วันที่แล้ว`;
};

function Face({ c }: { c: { picture_url?: string | null; display_name: string } }) {
  const [bad, setBad] = useState(false);
  if (c.picture_url && !bad)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={c.picture_url} alt="" onError={() => setBad(true)} className="w-9 h-9 rounded-full object-cover shrink-0 bg-slate-100" />;
  return <span className="w-9 h-9 rounded-full shrink-0 bg-slate-200 text-slate-700 flex items-center justify-center text-sm font-semibold">{[...(c.display_name || "?")][0]}</span>;
}

function Info({ c, tag }: { c: C; tag?: string }) {
  return (
    <span className="flex-1 min-w-0 text-left">
      <span className="block text-[13px] font-semibold text-slate-900 truncate">{c.display_name || "ไม่มีชื่อ"}</span>
      <span className="block text-[11px] text-slate-600 truncate">{tag ? `${tag} · ` : ""}ทักล่าสุด {ago(c.last_seen_at) || "—"}</span>
      {c.last_text && <span className="block text-[11px] text-slate-700 truncate">“{c.last_text}”</span>}
      {c.linked_label && <span className="block text-[11px] text-amber-800 truncate">ผูกอยู่กับ {c.linked_label}</span>}
    </span>
  );
}

const BY_TAG: Record<string, string> = { phone: "เบอร์ตรงกัน", name: "ชื่อคล้ายกัน" };

export default function LineLinkPicker({ hint, tel, customerId, jobId, editing, resetKey, onPlan }: {
  hint: string; tel: string; customerId: number | null; editing: boolean;
  /** คิวเคลียร์แบบ: งานเดิมที่เลือก — ให้ระบบหาไลน์ที่ผูกไว้กับลูกค้าของงานนั้นมาโชว์ (การผูกใหม่ยังใช้เบอร์) */
  jobId?: string | null;
  /** เปลี่ยน = ฟอร์มนี้กลายเป็นลูกค้าคนละคน (เลือกลูกค้าเดิมคนใหม่ / วางข้อความใหม่) → ล้างที่เลือกไว้ */
  resetKey: string;
  onPlan: (p: LinePlan | null) => void;
}) {
  const key = JSON.stringify([hint.trim(), phoneKeys(tel), customerId, jobId ?? null]);
  const [res, setRes] = useState<{ key: string; data: LineMatch } | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [manual, setManual] = useState<C | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);   // "ไม่ใช่คนนี้" — ระบบไม่เลือกคนนี้ให้อีกในฟอร์มนี้
  const [removed, setRemoved] = useState<string[]>([]);       // การผูกเดิมที่กดเลิก (ลบจริงตอนบันทึก)
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; list: C[] } | null>(null);
  const first = useRef(true);
  const opened = useRef<{ resetKey: string; linked: C[] } | null>(null);

  useEffect(() => { setManual(null); setDismissed([]); setRemoved([]); setOpen(false); setQ(""); }, [resetKey]);

  // หาไลน์ใหม่ทุกครั้งที่ ชื่อไลน์/เบอร์/ลูกค้า เปลี่ยน (รอพิมพ์นิ่งก่อน)
  useEffect(() => {
    let off = false;
    const t = setTimeout(async () => {
      try {
        const r = await api.post<LineMatch>("/line/match", { hint: hint.trim().slice(0, 200), tel: tel.trim().slice(0, 300), customer_id: customerId, ...(customerId == null && jobId ? { job_id: jobId } : {}) });
        if (off) return;
        if (!opened.current) opened.current = { resetKey, linked: editing ? r.data.linked : [] };
        setRes({ key, data: r.data }); setFailed(false);
      } catch { if (!off) setFailed(true); }
    }, first.current ? 0 : 450);
    first.current = false;
    return () => { off = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, retry]);

  // ค้นในรายชื่อทั้งหมด
  const term = q.trim();
  useEffect(() => {
    if (!term) return;   // ไม่ได้พิมพ์ค้น = ใช้รายชื่อที่ระบบหาให้
    let off = false;
    const t = setTimeout(async () => {
      try {
        const r = await api.get<{ contacts: C[] }>(`/line/contacts${term ? `?q=${encodeURIComponent(term)}` : ""}`);
        if (!off) setFound({ q: term, list: r.data.contacts });
      } catch { if (!off) setFound({ q: term, list: [] }); }
    }, 350);
    return () => { off = true; clearTimeout(t); };
  }, [term]);

  const fresh = res?.key === key ? res.data : null;   // ผลของค่าที่อยู่ในช่องตอนนี้เท่านั้น — ผลเก่าห้ามให้ระบบเลือกเอง
  const view = res?.data ?? null;                     // ระหว่างรอผลใหม่ โชว์ของเดิมจาง ๆ ไว้ก่อน (ช่องไม่เด้งขึ้นลงตอนพิมพ์)
  const linked = useMemo(() => view?.linked ?? [], [view]);
  const kept = linked.filter((l) => !removed.includes(l.link_id ?? ""));
  const pre = fresh && !linked.length && fresh.preselect && !dismissed.includes(fresh.preselect)
    ? fresh.suggestions.find((c) => c.line_user_id === fresh.preselect) ?? null : null;
  // เปิดคิวเดิมมาแก้อย่างอื่น (เวลา/สถานะ) แล้วกดบันทึก = ไม่มีใครดูช่องนี้ → ชื่อตรงอย่างเดียวไม่เลือกให้ ขึ้นให้กดเอง
  const auto = pre && (!editing || pre.by === "phone") ? pre : null;
  const pickedRaw = manual ?? auto;
  const picked = pickedRaw && !kept.some((l) => l.line_user_id === pickedRaw.line_user_id) ? pickedRaw : null;
  const hasKey = !!phoneKey(tel) || customerId != null;

  const planSig = JSON.stringify([picked?.line_user_id ?? null, hasKey, removed]);
  useEffect(() => {
    onPlan({ link: hasKey ? picked : null, unlink: removed });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planSig]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => onPlan(null), []);   // เปลี่ยนเป็น FB / ไม่ใช่คิวประเมิน = ไม่ผูกอะไร

  if (res && !res.data.ready) return null;   // ระบบแจ้งเตือนไลน์ยังไม่พร้อม = ฟอร์มคิวเหมือนเดิม

  const pick = (c: C) => {
    setManual(c); setOpen(false); setQ("");
    setRemoved((r) => r.filter((id) => !linked.some((l) => l.link_id === id && l.line_user_id === c.line_user_id)));
  };
  const unpick = () => { if (picked) setDismissed((d) => [...d, picked.line_user_id]); setManual(null); };

  // แก้เบอร์/ชื่อของคิวเดิมแล้วการผูกหลุด → เสนอคนเดิมขึ้นก่อน
  const prev = !linked.length && opened.current?.resetKey === resetKey ? opened.current.linked.filter((l) => !removed.includes(l.link_id ?? "")) : [];
  const sugg = [...prev, ...(view?.suggestions ?? []).filter((c) => !prev.some((p) => p.line_user_id === c.line_user_id))];
  // ชื่อที่น่าจะใช่ก่อน แล้วต่อด้วยคนที่เพิ่งคุย (ส่วนมากลงคิววันที่คุย)
  const options = [...sugg, ...(view?.recent ?? []).filter((c) => !sugg.some((s) => s.line_user_id === c.line_user_id))].slice(0, 6);
  const row = "w-full flex items-center gap-2 px-2 py-1.5 border-b border-slate-100 last:border-0 hover:bg-slate-50 disabled:opacity-50";

  const choosing = open || (!picked && !kept.length);   // ยังไม่มีใคร = โชว์ช่องค้น + รายชื่อเลย
  const hits = term ? (found?.q === term ? found.list : null) : null;
  const list = term ? hits ?? [] : options;

  return (
    <div role="group" aria-label="ผูกไลน์ลูกค้า" className={`mt-2 rounded-lg border border-slate-300 bg-white/80 p-2 space-y-1.5 ${view && !fresh && !failed ? "opacity-70" : ""}`}>
      <div className="text-[12px] font-semibold text-slate-900">ผูกไลน์ลูกค้า <span className="font-normal text-slate-600">— ให้ระบบส่งแจ้งเตือนก่อนวันนัด · ไม่เปลี่ยนชื่อที่เมมด้านบน</span></div>
      {linked.map((l) => {
        const gone = removed.includes(l.link_id ?? "");
        return (
          <div key={l.link_id} className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${gone ? "border-slate-200 bg-slate-50" : "border-emerald-200 bg-emerald-50"}`}>
            <Face c={l} />
            <span className="flex-1 min-w-0">
              <span className={`block text-[13px] font-semibold truncate ${gone ? "line-through text-slate-500" : "text-slate-900"}`}>{l.display_name || "ไม่มีชื่อ"}</span>
              <span className={`block text-[11px] ${gone ? "text-slate-600" : l.following ? "text-emerald-800" : "text-rose-700"}`}>
                {gone ? "จะเลิกผูกตอนบันทึก" : l.following ? "ผูกไลน์แล้ว" : "ผูกไว้ แต่ลูกค้าบล็อกไลน์ร้าน ส่งไม่ถึง"}
              </span>
            </span>
            <button type="button" className="press text-[12px] text-slate-700 hover:underline shrink-0 px-1 py-1"
              onClick={() => setRemoved((r) => (gone ? r.filter((x) => x !== l.link_id) : [...r, l.link_id ?? ""]))}>{gone ? "ไม่เลิกแล้ว" : "ไม่ใช่คนนี้"}</button>
          </div>
        );
      })}

      {picked && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1.5">
          <div className="flex items-center gap-2">
            <Face c={picked} />
            <Info c={picked} tag={!manual && auto ? (auto.by === "phone" ? "เบอร์ตรงกัน" : "ชื่อตรงกัน") : undefined} />
            <button type="button" onClick={unpick} className="press text-[12px] text-slate-700 hover:underline shrink-0 px-1 py-1">ไม่ใช่คนนี้</button>
          </div>
          <p className="text-[11px] text-emerald-900 mt-1">
            {hasKey ? `${!manual ? "ระบบเลือกให้ — ดูรูปว่าใช่ลูกค้าคนนี้ไหม · " : ""}ผูกให้ตอนกดบันทึกคิว` : "ใส่เบอร์โทรลูกค้าด้วย ไม่งั้นผูกไลน์ไม่ได้"}
          </p>
        </div>
      )}

      {choosing && (view || failed) && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="ค้นรายชื่อไลน์"
            onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); if (e.key === "Escape" && (q || open)) { e.stopPropagation(); setQ(""); setOpen(false); } }}
            placeholder="ค้นจากชื่อไลน์จริงของลูกค้า / เบอร์ / คำที่ลูกค้าพิมพ์มา" className="w-full px-2.5 py-2 text-[13px] text-slate-900 placeholder-slate-500 outline-none border-b border-slate-200 rounded-t-lg bg-white" />
          {!term && <p className="px-2 pt-1.5 text-[11px] text-slate-700">{sugg.length ? "น่าจะเป็นคนนี้ กดเลือก" : "คนที่เพิ่งคุยกับไลน์ร้าน กดเลือก"} (ข้ามได้)</p>}
          <div className="max-h-64 overflow-y-auto">
            {term && !hits && <p className="px-2 py-2 text-[12px] text-slate-600">กำลังค้น…</p>}
            {list.map((c) => (
              <button key={c.line_user_id} type="button" disabled={!c.following || kept.some((l) => l.line_user_id === c.line_user_id)} onClick={() => pick(c)} className={row}>
                <Face c={c} /><Info c={c} tag={!c.following ? "บล็อกไลน์ร้าน" : prev.includes(c) ? "ผูกไว้กับเบอร์เดิมของคิวนี้" : BY_TAG[c.by ?? ""]} />
              </button>
            ))}
            {term && hits && !hits.length && <p className="px-2 py-2 text-[12px] text-slate-600">ไม่เจอ — ค้นได้เฉพาะชื่อที่ลูกค้าตั้งเอง (ชื่อที่ร้านตั้งให้ ไลน์ไม่ส่งมาให้ระบบ) ลองค้นด้วยเบอร์ หรือคำที่ลูกค้าเพิ่งพิมพ์มา</p>}
            {!term && !list.length && <p className="px-2 py-1.5 text-[11px] text-slate-600">ไม่มีใครคุยกับไลน์ร้านใน 30 วัน</p>}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 text-[11px]">
        {!fresh && !failed && <span className="text-slate-600">กำลังหาไลน์ลูกค้า…</span>}
        {failed && <button type="button" onClick={() => { setFailed(false); setRetry((n) => n + 1); }} className="press text-rose-700 hover:underline">หาไลน์ไม่ได้ชั่วคราว (คิวบันทึกได้ปกติ) — ลองใหม่</button>}
        {res && (picked || kept.length > 0) && <button type="button" onClick={() => { setOpen((o) => !o); setQ(""); }} className="press text-brand hover:underline py-0.5">{open ? "ปิดรายชื่อ" : kept.length ? "ผูกไลน์เพิ่มอีกคน" : "เลือกคนอื่น"}</button>}
      </div>
    </div>
  );
}
