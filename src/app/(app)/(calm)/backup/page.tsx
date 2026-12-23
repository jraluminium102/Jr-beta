"use client";

/**
 * สำรองข้อมูลทั้งระบบ (เจ้าของ 22 ธ.ค.69) — กดครั้งเดียวได้ไฟล์ zip เดียว เอาไปเก็บในกล่องเก็บข้อมูลของบริษัท
 *   โจทย์: "ถ้าเกิดปัญหา อยากให้เอาข้อมูลก้อนนี้ไปเริ่มต้นในเว็บใหม่ v2 ได้" → ข้อมูลดิบครบทุกตาราง (JSON) + โครงสร้าง + Excel ไว้เปิดดู
 *   ประกอบไฟล์ในเบราว์เซอร์ (อ่านทีละตาราง ทีละหน้า) — เซิร์ฟเวอร์ตอบได้ครั้งละไม่กี่ MB จึงส่งทั้งก้อนทีเดียวไม่ได้
 *   อ่านพลาดแม้ตารางเดียว = ไม่ออกไฟล์ (ห้ามได้ไฟล์ที่ขาดโดยไม่รู้) · จดว่า "สำรองแล้ว" หลังได้ไฟล์ครบเท่านั้น
 *   ตรรกะ src/lib/backup.mjs · เซิร์ฟเวอร์ src/lib/backup-server.ts · แถบเตือน src/components/BackupReminder.tsx
 */

import { useEffect, useRef, useState } from "react";
import { DatabaseBackup, Download, AlertTriangle, CheckCircle2, RefreshCw, X } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { ZipWriter } from "@/lib/zip-lite.mjs";
import {
  BACKUP_FORMAT, EXCEL_TABLES, FILE_EXCEL, FILE_MANIFEST, FILE_README, FILE_SCHEMA, FILE_SCHEMA_TXT, NOT_INCLUDED,
  backupFileName, buildXlsx, changedTables, excelSheets, readmeText, schemaText, writeTableJson,
} from "@/lib/backup.mjs";

type Col = { name: string; type: string; pk: boolean; required: boolean; fk?: string; enum?: string[]; default?: string; max?: number };
type TableInfo = { name: string; rows: number; missing: boolean; pk: string[]; columns: Col[] };
type Last = { at: string; by: string; tables: number; rows: number; bytes: number; file: string };
type Info = { last: Last | null; remind_days: number; due: boolean; never: boolean; daysSince: number | null; daysLeft: number; tables: TableInfo[]; spec_ok: boolean };
type Done = { file: string; url: string; bytes: number; tables: number; rows: number; changed: string[]; recorded: boolean; recording: boolean; recordErr: string };

const btnBase = "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary = "bg-[#1F4E78] hover:bg-[#183d5e] text-white";
const btnPlain = "bg-white hover:bg-slate-50 border border-slate-300 text-slate-800";
const card = "bg-white border border-slate-200 rounded-xl p-4";

const thaiDateTime = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const mb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
const todayThai = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

export default function BackupPage() {
  const [info, setInfo] = useState<Info | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<{ i: number; n: number; table: string; rows: number } | null>(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [showTables, setShowTables] = useState(false);
  const stop = useRef(false);

  async function load() {
    setLoadErr("");
    try { setInfo((await api.get<Info>("/backup")).data); }
    catch (e) { setLoadErr(e instanceof ApiError && e.status === 403 ? "หน้านี้ใช้ได้เฉพาะบัญชีแอดมิน" : errMsg(e)); }
  }
  useEffect(() => { load(); }, []);

  // ปิดแท็บกลางทาง = ไฟล์ไม่ได้ → เตือนก่อน
  useEffect(() => {
    if (!busy) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [busy]);
  useEffect(() => () => { if (done?.url) URL.revokeObjectURL(done.url); }, [done?.url]);
  // ออกจากหน้านี้กลางทาง = หยุดสำรอง (ไม่ปล่อยให้วิ่งต่อโดยไม่มีใครเห็นผล)
  useEffect(() => () => { stop.current = true; }, []);

  async function run() {
    if (busy) return;
    setBusy(true); setErr(""); setDone(null); stop.current = false;
    try {
      // รายการตาราง + จำนวนแถว ณ ตอนเริ่ม (อ่านใหม่ทุกครั้ง ไม่ใช้ของที่ค้างบนจอ)
      const fresh = (await api.get<Info>("/backup")).data;
      setInfo(fresh);
      // อ่านโครงสร้างตารางไม่ได้ = ไม่รู้รหัสหลัก เรียงแถวให้คงที่ไม่ได้ → ไม่สำรอง (ดีกว่าได้ไฟล์ที่แถวซ้ำ/หายโดยไม่รู้)
      if (!fresh.spec_ok) throw new Error("ตอนนี้อ่านโครงสร้างตารางจากฐานข้อมูลไม่ได้ จึงยังไม่สำรอง รอสักครู่แล้วกดใหม่");
      const tables = fresh.tables.filter((t) => !t.missing);
      if (!tables.length) throw new Error("ไม่พบตารางในฐานข้อมูล");
      const zw = new ZipWriter();
      const keep: Record<string, Record<string, unknown>[]> = {};
      const summary: { name: string; rows: number; expected: number | null }[] = [];
      const redacted = new Set<string>();

      for (let i = 0; i < tables.length; i++) {
        const t = tables[i];
        const hold: Record<string, unknown>[] | null = EXCEL_TABLES.includes(t.name) ? (keep[t.name] = []) : null;
        // เรียงตามรหัสหลักให้ลำดับคงที่ทุกหน้า · ไม่รู้รหัสหลัก = ใช้ช่อง id ถ้ามี
        const order = t.pk.length ? t.pk : t.columns.some((c) => c.name === "id") ? ["id"] : t.columns.slice(0, 1).map((c) => c.name);
        // รหัสหลักช่องเดียว → ไล่ต่อจากค่าล่าสุด (มีคนเพิ่ม/ลบแถวระหว่างสำรองก็ไม่ข้าม ไม่ซ้ำ) · นอกนั้นนับตำแหน่ง
        if (!order.length) throw new Error(`ตาราง ${t.name} ไม่มีช่องให้เรียง จึงยังไม่สำรอง`);
        const keyCol = order.length === 1 ? order[0] : null;
        let limit = 1000, from = 0, after: string | null = null;
        setProg({ i: i + 1, n: tables.length, table: t.name, rows: 0 });
        async function* pages() {
          for (;;) {
            if (stop.current) throw new Error("ยกเลิกแล้ว — ยังไม่ได้ไฟล์สำรอง");
            let rows: Record<string, unknown>[] | null = null;
            for (let tries = 0; rows === null; tries++) {
              try {
                const pos = keyCol && after != null ? `&after=${encodeURIComponent(after)}` : `&from=${from}`;
                const r = await api.get<Record<string, unknown>[]>(`/backup/table?name=${t.name}&limit=${limit}&order=${order.join(",")}${pos}`);
                rows = r.data;
                for (const k of ((r.meta?.redacted as string[] | undefined) ?? [])) redacted.add(k);
              } catch (e) {
                const st = e instanceof ApiError ? e.status : 0;
                if (st === 401 || st === 403 || st === 422) throw e;
                // ใหญ่เกิน → ขอหน้าเล็กลง · เซิร์ฟเวอร์สะดุด → รอแล้วลองใหม่ 3 รอบ · ยังไม่ได้ = หยุด ไม่ออกไฟล์
                //   (คำตอบใหญ่เกินบางทีมาเป็นหน้า error ของโฮสต์ ไม่มีรหัส 413 → ลองซ้ำ 2 รอบแล้วไม่ได้ ก็ลดขนาดหน้าเหมือนกัน)
                if (st === 413 && limit > 1) { limit = Math.max(1, Math.floor(limit / 4)); tries = -1; continue; }
                if (stop.current) throw new Error("ยกเลิกแล้ว — ยังไม่ได้ไฟล์สำรอง");
                if (tries < 2) { await new Promise((res) => setTimeout(res, 1500 * (tries + 1))); continue; }
                if (limit > 1) { limit = Math.max(1, Math.floor(limit / 4)); tries = -1; continue; }
                throw new Error(`อ่านตาราง ${t.name} ไม่ได้ (แถวที่ ${from + 1}): ${errMsg(e)}`);
              }
            }
            if (keyCol && rows.length) {
              const v = rows[rows.length - 1][keyCol];
              if (v == null || typeof v === "object") throw new Error(`อ่านตาราง ${t.name} ไม่ได้: รหัสหลักของแถวว่าง`);
              after = String(v);
            }
            if (hold) hold.push(...rows);
            from += rows.length;
            setProg({ i: i + 1, n: tables.length, table: t.name, rows: from });
            yield rows;
            if (rows.length < limit) return;
          }
        }
        const n = await writeTableJson(zw, t.name, pages());
        // ตรวจจำนวน: ต้องอยู่ระหว่าง จำนวนที่นับไว้ตอนเริ่ม กับ จำนวนตอนอ่านจบ (ต่างได้เพราะมีคนบันทึกงานระหว่างนั้น)
        //   หลุดช่วงนี้ = อ่านได้ไม่ครบจริง → หยุด ไม่ออกไฟล์ที่ขาดโดยไม่รู้
        if (n !== t.rows) {
          const now = (await api.get<{ rows: number }>(`/backup/table?name=${t.name}&count=1`)).data.rows;
          if (n < Math.min(t.rows, now) || n > Math.max(t.rows, now)) throw new Error(`ตาราง ${t.name} อ่านได้ ${n} แถว แต่ในระบบมี ${now} แถว — กดสำรองใหม่อีกครั้ง`);
        }
        summary.push({ name: t.name, rows: n, expected: t.rows });
      }

      // นับใหม่ทุกตารางตอนจบ — ตารางไหนจำนวนขยับ = มีคนบันทึกงานระหว่างสำรอง (ข้อมูลช่วงนั้นอาจมาไม่ครบชุด) → บอกให้รู้
      const end = (await api.get<Info>("/backup")).data;
      const endCounts: Record<string, number> = {};
      for (const t of end.tables) if (!t.missing) endCounts[t.name] = t.rows;
      const changed = changedTables(summary, endCounts);
      if (stop.current) throw new Error("ยกเลิกแล้ว — ยังไม่ได้ไฟล์สำรอง");

      const madeAt = new Date().toISOString();
      const manifest = {
        format: BACKUP_FORMAT, made_at: madeAt, source: window.location.host,
        tables: summary.map((s) => ({ ...s, file: `data/${s.name}.json`, pk: tables.find((t) => t.name === s.name)?.pk ?? [] })),
        total_rows: summary.reduce((s, t) => s + t.rows, 0),
        redacted: [...redacted].sort(), not_included: NOT_INCLUDED, changed_during_backup: changed,
        skipped_missing_tables: fresh.tables.filter((t) => t.missing).map((t) => t.name),
      };
      await zw.addBytes(FILE_MANIFEST, JSON.stringify(manifest, null, 2));
      await zw.addBytes(FILE_SCHEMA, JSON.stringify({ format: BACKUP_FORMAT, note: "pk = รหัสหลัก · fk = ช่องที่โยงไปตารางอื่น · required = ห้ามว่าง · enum = ค่าที่เลือกได้ · default = ค่าตั้งต้น", tables: tables.map((t) => ({ name: t.name, pk: t.pk, columns: t.columns })) }, null, 2));
      await zw.addBytes(FILE_SCHEMA_TXT, "\ufeff" + schemaText(tables));
      await zw.addBytes(FILE_EXCEL, await buildXlsx(excelSheets(keep)));
      await zw.addBytes(FILE_README, "\ufeff" + readmeText({ made_at: thaiDateTime(madeAt), source: window.location.host, tables: summary, redacted: manifest.redacted, changed }));

      const blob = new Blob(zw.finish() as BlobPart[], { type: "application/zip" });
      const file = backupFileName(todayThai());
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove();

      // ไฟล์ถึงเครื่องแล้ว = จดว่าสำรองรอบนี้แล้วทันที ไม่ต้องกดยืนยันอีกรอบ
      //   (เจ้าของ 24 ธ.ค.69: "เมื่อวานโหลดไปแล้ว ทำไมวันนี้ยังขึ้นอีก" — เดิมต้องกด "เก็บไฟล์เรียบร้อยแล้ว" อีกปุ่ม เจ้าของไม่ได้กด แถบเตือนเลยไม่หาย)
      const d: Done = { file, url, bytes: blob.size, tables: summary.length, rows: manifest.total_rows, changed, recorded: false, recording: true, recordErr: "" };
      setDone(d);
      void record(d);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false); setProg(null);
    }
  }

  /** จดว่าสำรองรอบนี้แล้ว (รีเซ็ตรอบเตือน) — เรียกเองทันทีที่ได้ไฟล์ · จดไม่สำเร็จ = มีปุ่มให้กดจดอีกครั้ง */
  async function record(d: Done) {
    setDone((x) => (x ? { ...x, recording: true, recordErr: "" } : x));
    try {
      const r = await api.post<Partial<Info>>("/backup", { tables: d.tables, rows: d.rows, bytes: d.bytes, file: d.file });
      setInfo((s) => (s ? { ...s, ...r.data } : s));
      setDone((x) => (x ? { ...x, recorded: true, recording: false } : x));
      window.dispatchEvent(new Event("jr-backup-done"));
    } catch (e) { setDone((x) => (x ? { ...x, recording: false, recordErr: errMsg(e) } : x)); }
  }

  if (loadErr) return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-bold flex items-center gap-2"><DatabaseBackup className="w-5 h-5" /> สำรองข้อมูล</h1>
      <div className="mt-4 text-rose-700 font-semibold">โหลดไม่ได้ — {loadErr}</div>
      <button className={`${btnBase} ${btnPlain} mt-3`} onClick={load}><RefreshCw className="w-4 h-4" /> ลองใหม่</button>
    </div>
  );
  if (!info) return <div className="p-6 text-slate-600">กำลังโหลด…</div>;

  const live = info.tables.filter((t) => !t.missing);
  const totalRows = live.reduce((s, t) => s + t.rows, 0);
  const pct = prog ? Math.round(((prog.i - 1) / prog.n) * 100) : 0;

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h1 className="text-xl font-bold flex items-center gap-2"><DatabaseBackup className="w-5 h-5" /> สำรองข้อมูล</h1>
        <p className="text-sm text-slate-600 mt-0.5">กดครั้งเดียวได้ไฟล์เดียว เก็บข้อมูลทั้งระบบ เอาไปตั้งต้นเว็บใหม่หรือกู้ข้อมูลได้</p>
      </div>

      <div className={`${card} ${info.due ? "!border-rose-300 !bg-rose-50" : ""}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {info.last ? (
              <>
                <div className="font-semibold text-slate-900">สำรองครั้งล่าสุด {thaiDateTime(info.last.at)}</div>
                <div className="text-sm text-slate-700 mt-0.5">{info.last.tables} ตาราง · {info.last.rows.toLocaleString()} แถว · {mb(info.last.bytes)} · โดย {info.last.by}</div>
              </>
            ) : <div className="font-semibold text-slate-900">ยังไม่เคยสำรองข้อมูล</div>}
            <div className={`text-sm mt-1 ${info.due ? "text-rose-800 font-semibold" : "text-slate-700"}`}>
              {info.due ? (info.never ? "ควรสำรองครั้งแรกตอนนี้" : `ถึงรอบสำรองแล้ว (ผ่านมา ${info.daysSince} วัน)`) : `รอบถัดไปอีก ${info.daysLeft} วัน (เตือนทุก ${info.remind_days} วัน)`}
            </div>
          </div>
          <button className={`${btnBase} ${btnPrimary}`} onClick={run} disabled={busy || !info.spec_ok}>
            <Download className="w-4 h-4" /> {busy ? "กำลังสำรอง…" : "สำรองข้อมูลตอนนี้"}
          </button>
        </div>

        {busy && prog && (
          <div className="mt-4" role="status" aria-live="polite">
            <div className="h-2 rounded-full bg-slate-200 overflow-hidden"><div className="h-full bg-[#1F4E78] transition-all" style={{ width: `${pct}%` }} /></div>
            <div className="mt-1.5 flex items-center justify-between gap-3 text-sm text-slate-700">
              <span>ตารางที่ {prog.i} จาก {prog.n} · <span className="font-mono text-xs">{prog.table}</span> · {prog.rows.toLocaleString()} แถว</span>
              <button className="inline-flex items-center gap-1 text-slate-700 hover:underline" onClick={() => { stop.current = true; }}><X className="w-3.5 h-3.5" /> ยกเลิก</button>
            </div>
            <p className="text-xs text-slate-600 mt-1">อย่าปิดหน้านี้จนกว่าจะได้ไฟล์</p>
          </div>
        )}

        {err && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <div><div className="font-semibold">สำรองไม่สำเร็จ ยังไม่ได้ไฟล์</div><div className="break-words">{err}</div></div>
          </div>
        )}

        {done && (
          <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-3 text-sm text-emerald-900">
            <div className="flex items-center gap-2 font-semibold"><CheckCircle2 className="w-4 h-4" /> ได้ไฟล์แล้ว {done.file} ({mb(done.bytes)})</div>
            <div className="mt-0.5">{done.tables} ตาราง · {done.rows.toLocaleString()} แถว · ไฟล์อยู่ในโฟลเดอร์ดาวน์โหลดของเครื่องนี้</div>
            <ul className="mt-2 list-disc pl-5 space-y-0.5 text-emerald-950">
              <li>ย้ายไฟล์ไปเก็บในกล่องเก็บข้อมูลของบริษัท แยกโฟลเดอร์ตามรอบ ไม่ทับของเก่า</li>
              <li>เก็บสำเนาอีกหนึ่งที่ เผื่อกล่องเก็บข้อมูลเสีย</li>
              <li>เก็บทั้งก้อน ไม่ต้องแตกไฟล์</li>
            </ul>
            {done.changed.length > 0 && <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900">ระหว่างที่สำรอง มีคนบันทึกงานอยู่ ({done.changed.length} ตาราง) ไฟล์ใช้ได้ แต่งานที่บันทึกในช่วงนั้นอาจมาไม่ครบชุด ถ้าอยากให้ครบเป๊ะ กดสำรองอีกครั้งตอนไม่มีคนใช้เว็บ</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {done.recorded
                ? <span className="inline-flex items-center gap-1.5 font-semibold"><CheckCircle2 className="w-4 h-4" /> จดแล้วว่าสำรองรอบนี้เรียบร้อย แถบเตือนจะหายไป</span>
                : done.recording
                  ? <span className="inline-flex items-center gap-1.5 font-semibold">กำลังจดว่าสำรองแล้ว…</span>
                  : <button className={`${btnBase} ${btnPrimary} !py-2`} onClick={() => record(done)}><CheckCircle2 className="w-4 h-4" /> จดว่าสำรองแล้ว (กดอีกครั้ง)</button>}
              <a href={done.url} download={done.file} className={`${btnBase} ${btnPlain} !py-2`}><Download className="w-4 h-4" /> ดาวน์โหลดอีกครั้ง</a>
            </div>
            <p className="mt-2 text-emerald-950">ไม่เห็นไฟล์ในโฟลเดอร์ดาวน์โหลด กด "ดาวน์โหลดอีกครั้ง" ได้เลย ไม่ต้องสำรองใหม่</p>
            {done.recordErr && <p className="mt-2 text-rose-800">ได้ไฟล์แล้ว แต่ระบบจดว่าสำรองแล้วไม่สำเร็จ แถบเตือนจะยังอยู่ — กดปุ่ม "จดว่าสำรองแล้ว" อีกครั้ง ({done.recordErr})</p>}
          </div>
        )}
      </div>

      <div className={card}>
        <h2 className="font-bold text-slate-900">ในไฟล์มีอะไร</h2>
        <ul className="mt-2 list-disc pl-5 space-y-1 text-sm text-slate-800">
          <li><b>ข้อมูลดิบครบทุกตาราง ทุกช่อง</b> ({live.length} ตาราง ตอนนี้รวม {totalRows.toLocaleString()} แถว) เป็นรูปแบบกลางที่ระบบไหนก็อ่านได้ ใช้ตั้งต้นเว็บใหม่หรือกู้ข้อมูล</li>
          <li><b>โครงสร้างของแต่ละตาราง</b> ว่ามีช่องอะไร ช่องไหนโยงไปตารางไหน</li>
          <li><b>ไฟล์ Excel</b> เปิดดูเองได้เลย 4 แผ่น: ลูกค้า คิวงาน ใบเสนอราคา รายการในใบเสนอราคา</li>
          <li><b>ใบอธิบาย</b> ว่าแต่ละส่วนคืออะไร ใช้ยังไง</li>
        </ul>
        <h2 className="font-bold text-slate-900 mt-4">ที่ไม่ได้อยู่ในไฟล์</h2>
        <ul className="mt-2 list-disc pl-5 space-y-1 text-sm text-slate-800">{NOT_INCLUDED.map((s) => <li key={s}>{s}</li>)}</ul>
        {!info.spec_ok && <p className="mt-3 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">ตอนนี้อ่านโครงสร้างตารางจากฐานข้อมูลไม่ได้ จึงยังสำรองไม่ได้ รอสักครู่แล้วกดโหลดหน้านี้ใหม่</p>}
        <button className="mt-3 text-sm text-[#1F4E78] hover:underline" onClick={() => setShowTables((s) => !s)}>{showTables ? "ซ่อนรายชื่อตาราง" : "ดูรายชื่อตารางทั้งหมด"}</button>
        {showTables && (
          <div className="mt-2 max-h-72 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-sm">
              <tbody>
                {info.tables.map((t) => (
                  <tr key={t.name} className="border-b border-slate-100 last:border-0">
                    <td className="px-3 py-1.5 font-mono text-xs text-slate-800">{t.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-700">{t.missing ? "ไม่มีในฐานข้อมูล" : `${t.rows.toLocaleString()} แถว`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
