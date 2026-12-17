"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icon";
import { api } from "@/lib/api";
import DateField from "@/components/ui/DateField";
import type { QueueEntry } from "@/lib/queue";
import {
  PHOTO_CREW_MAX, PHOTO_JOB_TYPE, photoCrew, photoCrewField, photoHistoryLabel, photoIsDone, photoIsWaiting, photoDateShort,
  PHOTO_CONFIRMS, PHOTO_CONFIRM_LABEL, photoConfirmOf, photoStatusToSave, photoPaste, photoPickValue, photoSalesOf, photoCrewField as crewField,
  type PhotoHistoryItem, type PhotoConfirm,
} from "@/lib/photo-queue";

/**
 * ฟอร์มคิวถ่ายผลงาน (เจ้าของสั่ง 27 พ.ย.69) — ฟอร์มสั้น แยกจากฟอร์มคิวประเมิน
 *   มีแค่: วันที่ · เวลา · คนไปถ่าย 1–3 คน · ลูกค้า · เบอร์ · ที่อยู่ · ลิงก์แผนที่ · โน้ต
 *   ไม่มีเซลล์ ค่าประเมิน ช่องชำระ หรือช่องติ๊กใด ๆ · บันทึกลงตารางคิวเดิม (ดู src/lib/photo-queue.ts)
 *
 * รอบ 2 (27 พ.ย.69): "ถ่ายผลงานมักมาจากลูกค้าที่ทำงานกับเราเสร็จแล้ว — อยากได้เป็นประวัติว่าเคยถ่าย และดึงข้อมูลหน้างานได้ ไม่ต้องกรอกซ้ำ
 *   ลูกค้าไม่มีในระบบก็ให้กรอกแยกไปเลย ไม่ต้องสร้างในทะเบียน"
 *   · ลูกค้าในระบบ: ค้นงานเดิม → จิ้ม → เติมชื่อ/เบอร์/ที่อยู่/ลิงก์แผนที่ให้ + ผูกคิวกับงานนั้น (ประวัติ)
 *   · ลูกค้านอกระบบ: กรอกเองทั้งหมด ไม่ผูกอะไร ไม่สร้างลูกค้าในทะเบียน
 *
 * รอบ 3 (4 ธ.ค.69): "ก๊อปวางข้อมูลลูกค้าในช่องเดียว แล้วไป autofill เอง แพทเทิ้นเดิม · อยากได้สถานะด้วย รอคอนเฟิม / คอนเฟิม"
 *   · กล่อง "วางข้อความลูกค้า" บนสุด (ตัวแกะข้อความเดียวกับคิวประเมิน) → เติม ชื่อ/เบอร์/ที่อยู่/ลิงก์แผนที่ · วันเวลากรอกเอง
 *     เติมแล้วเช็คให้ว่าลูกค้านี้มีในระบบไหม: เจอ = โชว์งานให้จิ้มผูก (ข้อมูลที่วางไม่ถูกทับ) · ไม่เจอ = สลับเป็น "ลูกค้านอกระบบ" ให้เอง
 *   · สถานะ รอคอนเฟิม / คอนเฟิม เก็บที่ช่อง status เดิม (PROPOSED / CONFIRMED) ไม่มี migration — ดู src/lib/photo-queue.ts
 */

type JobHit = {
  id: string; job_code: string | null; customer_id?: number | null; customer_name: string;
  customer_tel: string | null; status: string; current_stage: number; customer_area: string | null;
};
type SiteInfo = { customer_name: string; tel: string | null; address: string | null; location_url: string | null };
type Link = { job_id: string; customer_id: number | null; job_code: string | null; customer_name: string };

type Form = {
  queue_date: string; queue_time: string; crew: string[];
  customer_name: string; tel: string; address: string; location_url: string; note_admin: string;
  confirm: PhotoConfirm;
};

const toTimeInput = (t: string | null | undefined) => {
  const m = String(t ?? "").match(/(\d{1,2})[:.](\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : "";
};
const localToday = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};

function initForm(e: QueueEntry | null, presetDate?: string): Form {
  const crew = photoCrew(e);
  return {
    queue_date: e?.queue_date ?? presetDate ?? "",
    queue_time: toTimeInput(e?.queue_time),
    crew: Array.from({ length: PHOTO_CREW_MAX }, (_, i) => crew[i] ?? ""),
    customer_name: e?.customer_name ?? "",
    tel: e?.tel ?? "",
    address: e?.address ?? "",
    location_url: e?.location_url ?? "",
    note_admin: e?.note_admin ?? "",
    // คิวใหม่ตั้งต้น = รอคอนเฟิม (นัดไว้ก่อน ลูกค้าตอบแล้วค่อยกดคอนเฟิม) · คิวที่ระบบปิดไปแล้ว ถ้าเลื่อนวันเปิดกลับ = คอนเฟิม เหมือนเดิม
    confirm: e ? photoConfirmOf(e.status) ?? "OK" : "WAIT",
  };
}

const inp = "w-full glass-soft rounded-lg px-3 py-2.5 outline-none text-sm";
const seg = (on: boolean) => `px-3 py-1.5 text-sm ${on ? "bg-brand text-white" : "text-ink-2"}`;

export default function PhotoQueueModal({ entry, presetDate, knownCrew, salesPeople = [], readOnly, onClose, onSaved }: {
  entry: QueueEntry | null;
  presetDate?: string;
  /** ชื่อคนที่เคยไปถ่าย — ขึ้นเป็นตัวเลือกให้จิ้ม ไม่ต้องพิมพ์ซ้ำ */
  knownCrew: string[];
  /** เซลล์ในระบบ — คนไปถ่ายชื่อตรงเซลล์ = คิวนี้ผูกกับคิวของเซลล์คนนั้น (4 ธ.ค.69) */
  salesPeople?: { id: string; name: string; role?: string | null }[];
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (savedDate: string | null) => void;
}) {
  const editing = !!entry;
  const today = useMemo(localToday, []);
  const [view, setView] = useState<"form" | "history">("form");
  const [f, setF] = useState<Form>(() => initForm(entry, presetDate));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lock = useRef(false);   // กันกดบันทึกซ้ำ (ดับเบิลคลิก = คิวซ้ำ 2 แถว)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }));
  const setCrew = (i: number, v: string) => setF((s) => ({ ...s, crew: s.crew.map((c, j) => (j === i ? v : c)) }));

  // ── ลูกค้าในระบบ / นอกระบบ ──
  //   คิวใหม่ตั้งต้น = ในระบบ (ส่วนมากเป็นลูกค้าที่ทำงานเสร็จแล้ว) · คิวเดิม = ตามที่บันทึกไว้
  const [mode, setMode] = useState<"system" | "outside">(() => (entry && !entry.target_job_id && entry.target_customer_id == null ? "outside" : "system"));
  const [link, setLink] = useState<Link | null>(() => (entry?.target_job_id
    ? { job_id: entry.target_job_id, customer_id: entry.target_customer_id ?? null, job_code: null, customer_name: entry.customer_name }
    : null));

  // ── ประวัติถ่ายผลงานทั้งหมด (โหลดครั้งเดียวตอนเปิด) — ใช้ทำป้าย "เคยถ่ายแล้ว" + หน้ารายการประวัติ ──
  const [hist, setHist] = useState<PhotoHistoryItem[]>([]);
  const [histErr, setHistErr] = useState("");
  const [histLoaded, setHistLoaded] = useState(false);
  useEffect(() => {
    let dead = false;
    api.get<PhotoHistoryItem[]>("/queue/photo-history")
      .then((r) => { if (!dead) { setHist(r.data ?? []); setHistErr(""); } })
      .catch((e) => { if (!dead) setHistErr(e instanceof Error ? e.message : "โหลดประวัติไม่สำเร็จ"); })
      .finally(() => { if (!dead) setHistLoaded(true); });
    return () => { dead = true; };
  }, []);
  // รหัสงานของคิวที่กำลังแก้ (รายการคิวไม่ได้พกรหัสงานมา) — ได้จากประวัติ
  const linkCode = link?.job_code ?? (entry ? hist.find((h) => h.id === entry.id)?.job_code ?? null : null);
  // ประวัติของงาน/ลูกค้า ไม่นับคิวที่กำลังแก้อยู่
  const others = useMemo(() => hist.filter((h) => !entry || h.id !== entry.id), [hist, entry]);
  const histOfJob = (jobId: string) => others.filter((h) => h.target_job_id === jobId);
  const histOfCustOtherJob = (cid: number | null | undefined, jobId: string) =>
    cid == null ? [] : others.filter((h) => h.target_customer_id === cid && h.target_job_id !== jobId);

  // ── ค้นงานเดิม (ชื่อลูกค้า / เบอร์) ──
  const [jq, setJq] = useState("");
  const [hits, setHits] = useState<JobHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState("");
  useEffect(() => {
    const q = jq.trim();
    if (readOnly || mode !== "system" || q.length < 2) { setHits([]); setSearched(""); return; }
    let dead = false;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await api.get<JobHit[]>(`/jobs/search?q=${encodeURIComponent(q)}`);
        if (!dead) { setHits(r.data ?? []); setSearched(q); }
      } catch { if (!dead) { setHits([]); setSearched(q); } }
      finally { if (!dead) setSearching(false); }
    }, 350);
    return () => { dead = true; clearTimeout(t); };
  }, [jq, mode, readOnly]);

  // ── วางข้อความลูกค้าทั้งก้อน → เติมช่องให้ (4 ธ.ค.69) ──
  const [pasteText, setPasteText] = useState("");
  const [pasteMsg, setPasteMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [checking, setChecking] = useState(false);   // กำลังเช็คว่าลูกค้าที่วางมามีในระบบไหม
  const [pasted, setPasted] = useState(false);        // วางเติมแล้ว → จิ้มผูกงานทีหลังไม่ทับข้อมูลที่วาง (มีปุ่ม "ใช้ข้อมูลในระบบแทน")
  // ค่าล่าสุดของโหมด/การผูก — ผลเช็คในระบบกลับมาช้า ระหว่างนั้นผู้ใช้อาจจิ้มผูกงาน/สลับโหมดเองไปแล้ว ห้ามทับ
  const modeRef = useRef(mode); modeRef.current = mode;
  const linkRef = useRef(link); linkRef.current = link;
  const pasteSeq = useRef(0);                         // กดเติมซ้ำ/ปิดฟอร์มระหว่างเช็ค → ทิ้งผลรอบเก่า
  useEffect(() => () => { pasteSeq.current = -1; }, []);
  async function applyPaste() {
    if (readOnly || checking || filling) return;
    const p = photoPaste(pasteText);
    if (!p.got.length) { setPasteMsg({ tone: "warn", text: "อ่านไม่ออก — ลองวางใหม่ หรือกรอกเองด้านล่าง" }); return; }
    setErr("");
    setPasted(true);
    setF((s) => ({ ...s, ...p.fields }));
    const filled = `เติมให้แล้ว: ${p.got.join(" · ")}`;
    const tail = "ตรวจ/แก้ได้ก่อนบันทึก (วัน เวลา คนไปถ่าย กรอกเอง)";
    // ผูกงานไว้แล้ว หรือเลือก "ลูกค้านอกระบบ" อยู่ → เติมอย่างเดียว ไม่แตะการผูก
    if (mode !== "system" || link) { setPasteMsg({ tone: "ok", text: `${filled} — ${tail}` }); return; }
    // ยังไม่ได้ผูกงาน → เช็คให้ว่าลูกค้านี้มีในระบบไหม (เบอร์ก่อน แล้วค่อยชื่อ)
    const seq = ++pasteSeq.current;
    setChecking(true);
    setPasteMsg({ tone: "ok", text: `${filled} · กำลังเช็คว่าลูกค้านี้มีในระบบไหม…` });
    try {
      let found: JobHit[] = [];
      let key: { q: string; by: "tel" | "name" } | null = null;
      for (const k of p.searchKeys) {
        const r = await api.get<JobHit[]>(`/jobs/search?q=${encodeURIComponent(k.q)}`);
        if (pasteSeq.current !== seq) return;
        if ((r.data ?? []).length) { found = r.data ?? []; key = k; break; }
      }
      if (pasteSeq.current !== seq) return;
      // ระหว่างรอ ผู้ใช้จิ้มผูกงานเอง/สลับเป็นนอกระบบเองไปแล้ว → ไม่แตะ
      if (modeRef.current !== "system" || linkRef.current) { setPasteMsg({ tone: "ok", text: `${filled} — ${tail}` }); return; }
      if (found.length && key) {
        setJq(key.q); setHits(found); setSearched(key.q);   // ช่องค้นโชว์คำที่ใช้เช็ค (ตั้ง jq = คำเดียวกัน ไม่งั้นตัวค้นอัตโนมัติจะล้างผลทิ้ง)
        setPasteMsg(key.by === "tel"
          ? { tone: "ok", text: `${filled} · เบอร์นี้มีในระบบ ${found.length} งาน — จิ้มเลือกงานด้านล่างเพื่อเก็บเป็นประวัติ (ข้อมูลที่วางไว้ไม่ถูกทับ)` }
          : { tone: "warn", text: `${filled} · ไม่เจอเบอร์นี้ในระบบ แต่มีชื่อคล้ายกัน ${found.length} งาน — ดูให้ชัวร์ว่าคนเดียวกันก่อนจิ้ม · ถ้าไม่ใช่ กด “ลูกค้านอกระบบ”` });
      } else {
        setMode("outside"); setLink(null); setJq(""); setHits([]); setSearched("");
        setPasteMsg({ tone: "ok", text: `${filled} · ไม่เจอลูกค้านี้ในระบบ → ตั้งเป็น “ลูกค้านอกระบบ” ให้แล้ว — ${tail}` });
      }
    } catch {
      if (pasteSeq.current !== seq) return;
      setPasteMsg({ tone: "warn", text: `${filled} · เช็คในระบบไม่สำเร็จ — ค้นงานเองด้านล่าง หรือกด “ลูกค้านอกระบบ”` });
    } finally {
      if (pasteSeq.current === seq) setChecking(false);
    }
  }

  const [filling, setFilling] = useState(false);
  async function pickJob(j: JobHit) {
    setErr("");
    setLink({ job_id: j.id, customer_id: j.customer_id ?? null, job_code: j.job_code, customer_name: j.customer_name });
    setJq(""); setHits([]);
    // วางข้อความเติมไว้ก่อนแล้ว → ยึดที่วาง (ข้อมูลใหม่จากลูกค้า) ไม่ทับด้วยข้อมูลเดิมในระบบ — งานในระบบเติมให้เฉพาะช่องที่ยังว่าง
    const keep = pasted
      ? { customer_name: f.customer_name, tel: f.tel, address: f.address, location_url: f.location_url }
      : { customer_name: "", tel: "", address: "", location_url: "" };
    // เติมจากงานก่อน (ชื่อ/เบอร์/พื้นที่) แล้วค่อยทับด้วยข้อมูลหน้างานเต็ม (ที่อยู่ + ลิงก์แผนที่จากคิวประเมินเดิม)
    setF((s) => ({
      ...s,
      customer_name: photoPickValue(keep.customer_name, j.customer_name),
      tel: photoPickValue(keep.tel, j.customer_tel),
      address: photoPickValue(keep.address, j.customer_area),
      location_url: photoPickValue(keep.location_url, ""),
    }));
    setFilling(true);
    try {
      const r = await api.get<SiteInfo>(`/jobs/${j.id}/site-info`);
      const si = r.data;
      setF((s) => ({
        ...s,
        customer_name: photoPickValue(keep.customer_name, si.customer_name, s.customer_name),
        tel: photoPickValue(keep.tel, si.tel, s.tel),
        address: photoPickValue(keep.address, si.address, s.address),
        location_url: photoPickValue(keep.location_url, si.location_url, s.location_url),
      }));
    } catch {
      setErr("ดึงข้อมูลหน้างานไม่ครบ — ตรวจที่อยู่/ลิงก์แผนที่แล้วเติมเองได้");
    } finally { setFilling(false); }
  }
  async function fillFromSystem() {
    if (!link || filling || checking || readOnly) return;
    setErr(""); setPasted(false); setFilling(true);
    try {
      const r = await api.get<SiteInfo>(`/jobs/${link.job_id}/site-info`);
      const si = r.data;
      setF((s) => ({
        ...s,
        customer_name: si.customer_name || link.customer_name || s.customer_name,
        tel: si.tel || s.tel,
        address: si.address || s.address,
        location_url: si.location_url || s.location_url,
      }));
    } catch {
      setErr("ดึงข้อมูลหน้างานไม่สำเร็จ — ข้อมูลในช่องยังเป็นของเดิม ตรวจแล้วแก้เองได้");
    } finally { setFilling(false); }
  }
  function switchMode(m: "system" | "outside") {
    if (m === mode) return;
    setMode(m); setErr("");
    if (m === "outside") { setLink(null); setJq(""); setHits([]); }   // นอกระบบ = ไม่ผูกงาน (ข้อมูลที่กรอกไว้ยังอยู่)
  }

  // คิวที่ระบบปิดเป็น "เสร็จ" ไปแล้ว: เลื่อนวันไปข้างหน้า = เปิดคิวกลับ (เลือกสถานะได้อีกครั้ง) · ไม่เลื่อน = ปิดอยู่เหมือนเดิม ไม่มีสถานะให้เลือก
  const closed = !!entry && photoConfirmOf(entry.status) == null;
  const reopening = !!entry && entry.status === "DONE" && !!f.queue_date && f.queue_date >= today && f.queue_date !== (entry.queue_date ?? "");
  const canPickConfirm = !closed || reopening;

  const crewPicked = f.crew.map((c) => c.trim()).filter(Boolean);
  // ตัวเลือกให้จิ้ม: เซลล์ก่อน (ชื่อตรงเป๊ะ = ผูกคิวได้) แล้วค่อยคนที่เคยไปถ่าย
  const salesNames = salesPeople.filter((s) => s.role !== "ASSISTANT").map((s) => s.name.trim()).filter(Boolean);
  const crewChoices = Array.from(new Set([...salesNames, ...knownCrew])).filter((n) => !crewPicked.includes(n));
  // เซลล์ที่ไปถ่ายคิวนี้ (จากชื่อที่กรอก) → เรียงในคิวเซลล์ · กันเสนอคิวชน · ก๊อปไปกับคิวเซลล์
  const linkedSales = photoSalesOf({ job_type: PHOTO_JOB_TYPE, note_ai: crewField(f.crew) }, salesPeople);
  function addCrew(name: string) {
    const i = f.crew.findIndex((c) => !c.trim());
    if (i >= 0) setCrew(i, name);
  }

  async function save() {
    if (lock.current || readOnly || filling || checking) return;
    setErr("");
    const crew = photoCrewField(f.crew);
    if (!f.queue_date) { setErr("เลือกวันที่ไปถ่ายก่อน"); return; }
    if (!crew) { setErr("ใส่ชื่อคนไปถ่ายอย่างน้อย 1 คน"); return; }
    if (mode === "system" && !link) { setErr("ค้นแล้วจิ้มเลือกงานของลูกค้าก่อน — ถ้าลูกค้าไม่มีในระบบ กด “ลูกค้านอกระบบ” แล้วกรอกเอง"); return; }
    if (!f.customer_name.trim()) { setErr("ใส่ชื่อลูกค้าก่อน"); return; }
    const payload = {
      job_type: PHOTO_JOB_TYPE,           // ห้ามว่าง — ว่าง = ระบบถือเป็นคิวประเมิน
      queue_date: f.queue_date,
      queue_time: f.queue_time || null,
      note_ai: crew,                      // รายชื่อคนไปถ่าย
      customer_name: f.customer_name.trim(),
      tel: f.tel.trim() || null,
      address: f.address.trim() || null,
      location_url: f.location_url.trim() || null,
      note_admin: f.note_admin.trim() || null,
      // ผูกกับงาน/ลูกค้าในระบบ = ประวัติว่าเคยถ่ายงานนี้ · ลูกค้านอกระบบ = ว่างทั้งคู่ (ไม่สร้างลูกค้าในทะเบียน)
      target_job_id: mode === "system" && link ? link.job_id : null,
      target_customer_id: mode === "system" && link ? link.customer_id : null,
    };
    lock.current = true; setBusy(true);
    let done = false;
    try {
      // แก้คิวที่ระบบปิดเป็น "เสร็จ" ไปแล้ว (เลยวัน) แล้วเลื่อนไปวันข้างหน้า → เปิดคิวกลับ ไม่งั้นค้างเป็นเสร็จทั้งที่ยังไม่ได้ไป
      //   สถานะ รอคอนเฟิม/คอนเฟิม: ส่งเฉพาะตอนสร้างใหม่ · ตอนเปลี่ยน · ตอนเปิดคิวกลับ (ไม่งั้นไม่แตะสถานะเดิม)
      const status = photoStatusToSave(entry ? entry.status : null, f.confirm, reopening);
      if (entry) await api.patch(`/queue/${entry.id}`, status ? { ...payload, status } : payload);
      else await api.post("/queue", { ...payload, status, sales_id: null, assess_fee: null });
      done = true;
      onSaved(f.queue_date || null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ ลองอีกครั้ง");
    } finally {
      if (!done) { lock.current = false; setBusy(false); }
    }
  }

  async function remove() {
    if (!entry || lock.current || readOnly) return;
    if (!window.confirm(`ลบคิวถ่ายผลงานของ ${entry.customer_name} ?\nจะหายจากประวัติถ่ายผลงานด้วย (เอากลับมาได้ที่ปุ่ม "ประวัติคิว")`)) return;
    lock.current = true; setBusy(true);
    try {
      await api.del(`/queue/${entry.id}`);
      onSaved(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "ลบไม่สำเร็จ ลองอีกครั้ง");
      lock.current = false; setBusy(false);
    }
  }

  // ── หน้ารายการประวัติ ──
  const [hq, setHq] = useState("");
  const histShown = useMemo(() => {
    const kw = hq.trim().toLowerCase();
    return hist.filter((h) => !kw || `${h.customer_name} ${h.job_code ?? ""} ${h.crew.join(" ")} ${h.address ?? ""} ${h.tel ?? ""}`.toLowerCase().includes(kw));
  }, [hist, hq]);

  const linkedPrev = link ? histOfJob(link.job_id) : [];

  // portal ไป body — ปุ่มเปิดอยู่ในแถบหัวที่ตรึงบน (มี backdrop-filter) ถ้าไม่ย้าย หน้าต่างจะโดนตัด
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
      <div className="absolute inset-0 scrim" onClick={busy ? undefined : onClose} />
      <div className="relative w-full max-w-lg max-h-[94dvh] overflow-y-auto glass rounded-2xl p-5 sm:p-6 fade-in" role="dialog" aria-modal="true" aria-label="คิวถ่ายผลงาน">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div>
            <h2 className="text-base font-bold text-brand-dark flex items-center gap-2"><Icon name="camera" size={17} /> {view === "history" ? "ประวัติถ่ายผลงาน" : editing ? "แก้คิวถ่ายผลงาน" : "เพิ่มคิวถ่ายผลงาน"}</h2>
            <p className="text-xs text-ink-3 mt-0.5">ไม่เกี่ยวกับใบเสนอราคาและเซลล์ · ไม่มีช่องให้ติ๊ก · เลยวันแล้วระบบปิดคิวให้เอง</p>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="ปิด" className="press text-ink-3 hover:text-ink rounded-lg p-1"><Icon name="close" size={17} /></button>
        </div>

        <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 mb-4">
          <button type="button" onClick={() => setView("form")} className={seg(view === "form")}>{editing ? "แก้คิว" : "เพิ่มคิว"}</button>
          <button type="button" onClick={() => setView("history")} className={seg(view === "history")}>ประวัติที่เคยถ่าย{histLoaded && !histErr ? ` (${hist.length})` : ""}</button>
        </div>

        {view === "history" ? (
          <div>
            <input value={hq} onChange={(e) => setHq(e.target.value)} placeholder="ค้นชื่อลูกค้า / รหัสงาน / คนไปถ่าย…" aria-label="ค้นประวัติ" className={`${inp} mb-3`} />
            {!histLoaded && <p className="text-center text-ink-3 py-8 text-sm">กำลังโหลด…</p>}
            {histLoaded && histErr && <p className="rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2">โหลดประวัติไม่สำเร็จ: {histErr}</p>}
            {histLoaded && !histErr && histShown.length === 0 && <p className="text-center text-ink-3 py-8 text-sm">{hist.length === 0 ? "ยังไม่มีประวัติถ่ายผลงาน" : "ไม่เจอตามคำค้น"}</p>}
            {histLoaded && !histErr && histShown.length > 0 && (
              <div className="rounded-xl border border-gray-200/80 bg-white divide-y divide-gray-100">
                {histShown.map((h) => {
                  const done = photoIsDone(h, today);
                  const waiting = photoIsWaiting(h, today);
                  return (
                    <div key={h.id} className="px-3 py-2.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-ink">{h.customer_name}</span>
                        {h.job_code
                          ? <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-ink-2 tabular-nums">{h.job_code}</span>
                          : <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-ink-3">นอกระบบ</span>}
                        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${done ? "bg-emerald-100 text-emerald-800" : waiting ? "bg-amber-100 text-amber-900" : "bg-sky-100 text-sky-800"}`}>{done ? "ถ่ายแล้ว" : waiting ? "รอคอนเฟิม" : "คอนเฟิม"}</span>
                      </div>
                      <div className="text-xs text-ink-2 mt-0.5 tabular-nums">
                        {photoDateShort(h.queue_date)}{toTimeInput(h.queue_time) ? ` · ${toTimeInput(h.queue_time).replace(":", ".")} น.` : ""} · คนไปถ่าย {h.crew.length ? h.crew.join(", ") : "—"}
                      </div>
                      {h.address && <div className="text-xs text-ink-3 mt-0.5">{h.address}</div>}
                      {h.note_admin && <div className="text-xs text-ink-3 mt-0.5">โน้ต: {h.note_admin}</div>}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex justify-end mt-5">
              <button type="button" onClick={onClose} className="press rounded-xl px-4 py-2.5 text-sm font-semibold glass-soft text-ink-2">ปิด</button>
            </div>
          </div>
        ) : (
          <>
            <fieldset disabled={readOnly || busy} className="space-y-3.5">
              {/* วางข้อความลูกค้าทั้งก้อน → เติมช่องให้ (แพทเทิร์นเดียวกับคิวประเมิน) */}
              {!readOnly && (
                <details open={!editing} className="rounded-xl border border-brand/20 bg-brand/5">
                  <summary className="cursor-pointer select-none px-3 py-2 text-sm font-semibold text-brand-dark flex items-center gap-1.5">
                    <Icon name="clipboard" size={15} /> วางข้อความลูกค้า → เติมข้อมูลให้อัตโนมัติ
                  </summary>
                  <div className="px-3 pb-3 space-y-2">
                    <textarea value={pasteText} onChange={(e) => setPasteText(e.target.value)} rows={4} aria-label="วางข้อความลูกค้า"
                      placeholder={"วางทั้งก้อนได้เลย เช่น\nคุณสมชาย ใจดี 081-234-5678\nร้าน... เลขที่ 111 ตำบล... อำเภอ... ปทุมธานี 12000\nhttps://maps.app.goo.gl/..."}
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-ink outline-none focus:ring-2 focus:ring-brand/40" />
                    <div className="flex items-center gap-2 flex-wrap">
                      <button type="button" onClick={applyPaste} disabled={!pasteText.trim() || checking || filling}
                        className="press inline-flex items-center gap-1.5 rounded-lg bg-brand text-white px-3.5 py-2 text-sm font-semibold disabled:opacity-40">
                        <Icon name="check" size={15} /> {checking ? "กำลังเช็ค…" : "เติมข้อมูลให้อัตโนมัติ"}
                      </button>
                      {pasteText && !checking && <button type="button" onClick={() => { setPasteText(""); setPasteMsg(null); }} className="press text-xs text-ink-3 hover:text-ink">ล้าง</button>}
                    </div>
                    {pasteMsg && <p className={`text-xs ${pasteMsg.tone === "ok" ? "text-emerald-700" : "text-amber-700"}`}>{pasteMsg.text}</p>}
                  </div>
                </details>
              )}

              <div>
                <span className="text-xs font-medium text-ink-3">สถานะ</span>
                {canPickConfirm ? (
                  <div className="flex items-center gap-2 flex-wrap mt-1">
                    <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 bg-white">
                      {PHOTO_CONFIRMS.map((c) => (
                        <button key={c} type="button" onClick={() => set("confirm", c)} aria-pressed={f.confirm === c}
                          className={`px-4 py-2 text-sm font-semibold ${f.confirm === c ? (c === "WAIT" ? "bg-amber-500 text-white" : "bg-emerald-600 text-white") : "text-ink-2"}`}>
                          {PHOTO_CONFIRM_LABEL[c]}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-ink-3">{reopening ? "เลื่อนวันไปข้างหน้า = เปิดคิวนี้กลับมา" : f.confirm === "WAIT" ? "ลูกค้ายังไม่ยืนยันวัน" : "ลูกค้ายืนยันวันแล้ว"}</span>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-ink-2">{entry?.status === "CANCELLED" ? "ยกเลิกแล้ว" : "ถ่ายแล้ว (เลยวัน ระบบปิดคิวให้)"} <span className="text-[11px] text-ink-3">· ถ้ายังไม่ได้ไปถ่าย เลื่อนวันไปข้างหน้าแล้วเลือกสถานะได้</span></p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-xs font-medium text-ink-3">วันที่ไปถ่าย *</span>
                  <DateField value={f.queue_date} onChange={(iso) => set("queue_date", iso)} className={`${inp} mt-1`} aria-label="วันที่ไปถ่าย" />
                </div>
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">เวลา</span>
                  <input type="time" value={f.queue_time} onChange={(e) => set("queue_time", e.target.value)} className={`${inp} mt-1 tabular-nums`} />
                </label>
              </div>

              <div>
                <span className="text-xs font-medium text-ink-3">คนไปถ่าย * <span className="font-normal">(ใส่ได้ 1–{PHOTO_CREW_MAX} คน)</span></span>
                <div className="grid grid-cols-3 gap-2 mt-1">
                  {f.crew.map((c, i) => (
                    <input key={i} value={c} onChange={(e) => setCrew(i, e.target.value)} placeholder={`คนที่ ${i + 1}${i === 0 ? "" : " (ถ้ามี)"}`}
                      aria-label={`คนไปถ่าย คนที่ ${i + 1}`} className={inp} />
                  ))}
                </div>
                {!readOnly && crewChoices.length > 0 && crewPicked.length < PHOTO_CREW_MAX && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-[11px] text-ink-3">จิ้มเลือก:</span>
                    {crewChoices.slice(0, 12).map((n) => (
                      <button key={n} type="button" onClick={() => addCrew(n)}
                        className={`press rounded-full border px-2.5 py-1 text-xs font-semibold ${salesNames.includes(n) ? "border-brand/40 bg-brand/5 text-brand-dark" : "border-gray-300 bg-white text-ink-2"}`}>+ {n}</button>
                    ))}
                  </div>
                )}
                {linkedSales.length > 0 ? (
                  <p className="text-[11px] text-emerald-700 mt-1.5">
                    ผูกกับคิวของ <b>{linkedSales.map((s) => s.name).join(", ")}</b> — ขึ้นในคิว{linkedSales.length > 1 ? "ทุกคน" : ""}ตามเวลา · ระบบไม่เสนอคิวประเมินช่วงนี้ซ้ำ · กด “คัดลอก {linkedSales[0].name}” ได้คิวนี้ไปด้วย
                  </p>
                ) : crewPicked.length > 0 && salesNames.length > 0 ? (
                  <p className="text-[11px] text-ink-3 mt-1.5">ไม่มีชื่อเซลล์ในคนไปถ่าย — คิวนี้ไม่ผูกกับคิวเซลล์ (ถ้าเซลล์ไปด้วย จิ้มชื่อเซลล์ด้านบน)</p>
                ) : null}
              </div>

              {/* ลูกค้า: ในระบบ (ค้นงานเดิม → เติมให้ + เก็บประวัติ) / นอกระบบ (กรอกเอง ไม่สร้างในทะเบียน) */}
              <div className="rounded-xl border border-brand/20 bg-brand/5 p-3 space-y-2.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-ink-2">ลูกค้า</span>
                  <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 bg-white">
                    <button type="button" onClick={() => switchMode("system")} aria-pressed={mode === "system"} className={seg(mode === "system")}>ลูกค้าในระบบ</button>
                    <button type="button" onClick={() => switchMode("outside")} aria-pressed={mode === "outside"} className={seg(mode === "outside")}>ลูกค้านอกระบบ</button>
                  </div>
                </div>

                {mode === "system" && link && (
                  <div className="rounded-lg bg-white border border-emerald-300 px-3 py-2 text-sm flex items-center justify-between gap-2 flex-wrap">
                    <span className="min-w-0">
                      <span className="text-emerald-700 font-semibold">ผูกกับงาน </span>
                      <b className="tabular-nums">{linkCode ?? "ในระบบ"}</b> · {link.customer_name}
                      {filling && <span className="text-ink-3"> · กำลังดึงข้อมูลหน้างาน…</span>}
                      {!filling && pasted && !readOnly && (
                        <span className="block text-[11px] text-amber-800 mt-0.5">
                          ชื่อ/เบอร์/ที่อยู่ ใช้ตามข้อความที่วาง ไม่ได้ดึงจากงานนี้ ·{" "}
                          <button type="button" onClick={fillFromSystem} className="press font-semibold underline">ใช้ข้อมูลในระบบแทน</button>
                        </span>
                      )}
                    </span>
                    {!readOnly && (
                      <button type="button" onClick={() => setLink(null)} className="press shrink-0 text-xs font-semibold text-brand underline">เปลี่ยนงาน</button>
                    )}
                  </div>
                )}
                {mode === "system" && link && linkedPrev.length > 0 && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900">
                    <b>งานนี้เคยมีคิวถ่ายแล้ว {linkedPrev.length} ครั้ง</b>
                    {linkedPrev.slice(0, 3).map((h) => <div key={h.id}>· {photoHistoryLabel(h, today)}</div>)}
                  </div>
                )}

                {mode === "system" && !link && !readOnly && (
                  <div>
                    <input value={jq} onChange={(e) => setJq(e.target.value)} placeholder="ค้นชื่อลูกค้า หรือเบอร์โทร แล้วจิ้มเลือกงาน" aria-label="ค้นงานของลูกค้า"
                      className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-brand/30" />
                    {searching && <p className="text-[11px] text-ink-3 mt-1">กำลังค้น…</p>}
                    {!searching && searched && hits.length === 0 && (
                      <p className="text-xs text-ink-3 mt-1.5">ไม่เจองานของ “{searched}” ในระบบ — ถ้าเป็นลูกค้าที่ไม่มีในระบบ กด “ลูกค้านอกระบบ” แล้วกรอกเอง</p>
                    )}
                    {hits.length > 0 && (
                      <div className="mt-1.5 rounded-lg border border-gray-200 bg-white divide-y divide-gray-100 max-h-56 overflow-y-auto">
                        {hits.map((j) => {
                          const prev = histOfJob(j.id);
                          const prevOther = prev.length ? [] : histOfCustOtherJob(j.customer_id, j.id);
                          return (
                            <button key={j.id} type="button" onClick={() => pickJob(j)} className="press w-full text-left px-3 py-2 hover:bg-brand/5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <b className="text-sm text-ink">{j.customer_name}</b>
                                <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] font-semibold text-ink-2 tabular-nums">{j.job_code ?? "—"}</span>
                                <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${j.status === "COMPLETED" ? "bg-emerald-100 text-emerald-800" : "bg-gray-100 text-ink-3"}`}>
                                  {j.status === "COMPLETED" ? "งานจบแล้ว" : `ขั้น ${j.current_stage}`}
                                </span>
                                {prev.length > 0 && <span className="rounded bg-amber-100 text-amber-900 px-1.5 py-0.5 text-[11px] font-semibold">{photoHistoryLabel(prev[0], today)}</span>}
                                {prevOther.length > 0 && <span className="rounded bg-sky-100 text-sky-800 px-1.5 py-0.5 text-[11px] font-semibold">ลูกค้านี้เคยถ่ายงานอื่น</span>}
                              </div>
                              <div className="text-xs text-ink-3 mt-0.5">{[j.customer_tel, j.customer_area].filter(Boolean).join(" · ") || "ไม่มีเบอร์/พื้นที่ในงาน"}</div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {histLoaded && histErr && <p className="text-[11px] text-amber-700 mt-1">โหลดประวัติถ่ายผลงานไม่สำเร็จ — ป้าย “เคยถ่ายแล้ว” อาจไม่ขึ้น</p>}
                  </div>
                )}
                {mode === "outside" && (
                  <p className="text-[11px] text-ink-3">กรอกเองทั้งหมด · ไม่สร้างลูกค้าในทะเบียน · ยังขึ้นในประวัติถ่ายผลงาน (ป้าย “นอกระบบ”)</p>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-xs font-medium text-ink-3">ชื่อลูกค้า *</span>
                    <input value={f.customer_name} onChange={(e) => set("customer_name", e.target.value)} placeholder="เช่น คุณสมชาย" className={`${inp} mt-1`} />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-ink-3">เบอร์โทร</span>
                    <input value={f.tel} onChange={(e) => set("tel", e.target.value)} placeholder="(ไม่บังคับ)" inputMode="tel" className={`${inp} mt-1 tabular-nums`} />
                  </label>
                </div>
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">ที่อยู่</span>
                  <textarea value={f.address} onChange={(e) => set("address", e.target.value)} rows={2} placeholder="บ้านเลขที่ หมู่บ้าน ซอย เขต" className={`${inp} mt-1 resize-none`} />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">ลิงก์แผนที่ (โลเคชั่น)</span>
                  <input value={f.location_url} onChange={(e) => set("location_url", e.target.value)} placeholder="วางลิงก์ Google Maps" className={`${inp} mt-1`} />
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-medium text-ink-3">โน้ต</span>
                <input value={f.note_admin} onChange={(e) => set("note_admin", e.target.value)} placeholder="เช่น ถ่ายห้องกระจกหลังบ้าน · โทรก่อนเข้า" className={`${inp} mt-1`} />
              </label>
            </fieldset>

            {err && <p className="mt-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2">{err}</p>}

            <div className="flex items-center justify-between gap-2 mt-5">
              {editing && !readOnly ? (
                <button type="button" onClick={remove} disabled={busy}
                  className="press rounded-xl px-3.5 py-2.5 text-sm font-semibold bg-red-50 text-red-700 disabled:opacity-60">ลบคิวนี้</button>
              ) : <span />}
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} disabled={busy} className="press rounded-xl px-4 py-2.5 text-sm font-semibold glass-soft text-ink-2">{readOnly ? "ปิด" : "ยกเลิก"}</button>
                {!readOnly && (
                  <button type="button" onClick={save} disabled={busy || filling || checking}
                    className="press rounded-xl px-5 py-2.5 text-sm font-semibold text-white bg-brand shadow-brand disabled:opacity-60">
                    {busy ? "กำลังบันทึก…" : "บันทึก"}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
