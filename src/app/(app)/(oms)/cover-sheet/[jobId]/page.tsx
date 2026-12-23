"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { ArrowLeft, Zap, Save, Printer, Plus, Trash2, Highlighter, Layers, PenSquare, TriangleAlert } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { thDate } from "@/lib/format";
import { Spinner, EmptyState } from "@/components/ui/primitives";
import { useUnsavedWarning } from "@/lib/useUnsavedWarning";
import type {
  CoverColor, CoverContent, CoverLine, CoverMode,
  CoverSheetGetResponse, GenerateResponse,
} from "@/lib/cover-sheet/types";
import { EMPTY_CONTENT, WARN_PRESETS, effectiveHl } from "@/lib/cover-sheet/types";
import { HIGHLIGHT_HEX, nextHighlight } from "@/lib/highlight-colors";
// ของที่ช่างต้องเตรียม — รายการ/ข้อความมาจากที่เดียวกับตัวสร้างอัตโนมัติ
import { ROOF_PREP, PREP_EXTRAS, LAMP_COLORS, INSTALL_REMINDERS, PREP_CHECKLIST, prepText, lampPrepText, roofPrepKeys } from "@/lib/cover-sheet/generate.mjs";

const COLOR_HEX: Record<CoverColor, string> = { "": "#111827", red: "#c00000", blue: "#1a56db", green: "#15803d" };
const COLOR_LABEL: Record<CoverColor, string> = { "": "ดำ", red: "แดง", blue: "น้ำเงิน", green: "เขียว" };
const nextN = (left: CoverLine[]) => left.reduce((m, l) => Math.max(m, l.kind === "group" ? (l.n ?? 0) : 0), 0) + 1;

// ── บรรทัด spec (บุลเลท) ในคอลัมน์ซ้าย — พื้นขาว อ่านออกชัด ──
// ช่องแจ้งช่าง: ไม่เลือกสี = แดง (ตรงกับหน้าพิมพ์) → ตัวเลือก แดง/น้ำเงิน/เขียว
const MID_COLORS: [CoverColor, string][] = [["", "แดง"], ["blue", "น้ำเงิน"], ["green", "เขียว"]];
const DEFAULT_COLORS: [CoverColor, string][] = (Object.keys(COLOR_LABEL) as CoverColor[]).map((c) => [c, COLOR_LABEL[c]]);

function SpecRow({ line, onChange, onRemove, onEnter, placeholder = "พิมพ์รายการ…", redDefault = false }: {
  line: CoverLine; onChange: (p: Partial<CoverLine>) => void; onRemove: () => void; onEnter?: () => void; placeholder?: string;
  redDefault?: boolean; // true = ช่องแจ้งช่าง (ไม่เลือกสี = แดง)
}) {
  const hl = effectiveHl(line);
  const colorVal: CoverColor = redDefault && line.color === "red" ? "" : (line.color ?? "");
  const textHex = redDefault && !colorVal ? COLOR_HEX.red : COLOR_HEX[colorVal];
  const options = redDefault ? MID_COLORS : DEFAULT_COLORS;
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-gray-400 select-none">–</span>
      <input
        value={line.text}
        onChange={(e) => onChange({ text: e.target.value })}
        placeholder={placeholder}
        onKeyDown={(e) => { if (e.key === "Enter" && onEnter) { e.preventDefault(); onEnter(); } }}
        style={{ color: textHex, background: hl ? HIGHLIGHT_HEX[hl] : "#fff" }}
        className="flex-1 min-w-0 rounded-md border border-gray-300 px-2.5 py-2 text-[15px] placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-sky-300"
      />
      <select
        value={colorVal} onChange={(e) => onChange({ color: e.target.value as CoverColor })}
        aria-label="สี" title="สีตัวอักษร"
        className="rounded-md border border-gray-300 bg-white px-1.5 py-2 text-[13px] text-gray-800 focus:outline-none"
        style={{ color: textHex }}
      >
        {options.map(([c, label]) => <option key={c} value={c}>{label}</option>)}
      </select>
      {/* กดวนสีไฮไลต์: ไม่มี→เหลือง→เขียว→ชมพู→ฟ้า→ส้ม→ไม่มี — เขียนทั้ง hlc(ใหม่)+hl(เก่า sync ไว้กันหน้าจอ/รายงานเก่าอ่าน boolean) */}
      <button type="button" onClick={() => { const n = nextHighlight(hl); onChange({ hlc: n, hl: n !== "" }); }}
        title={`ไฮไลต์: ${hl ? hl : "ไม่มี"} (กดเปลี่ยน)`}
        style={hl ? { background: HIGHLIGHT_HEX[hl] } : undefined}
        className={`shrink-0 rounded-md border w-8 h-8 grid place-items-center ${hl ? "border-gray-400 text-black" : "bg-white border-gray-300 text-gray-400 hover:text-gray-700"}`}>
        <Highlighter size={14} />
      </button>
      <button type="button" onClick={onRemove} title="ลบ"
        className="shrink-0 rounded-md border border-gray-200 bg-white w-8 h-8 grid place-items-center text-gray-400 hover:text-rose-600 hover:border-rose-200">
        <Trash2 size={14} />
      </button>
    </div>
  );
}

export default function CoverSheetEditorPage({ params }: { params: { jobId: string } }) {
  const jobId = params.jobId;
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["cover-sheet", jobId],
    queryFn: () => api.get<CoverSheetGetResponse>(`/cover-sheets/${jobId}`),
  });

  const [mode, setMode] = useState<CoverMode>("short");
  const [content, setContent] = useState<CoverContent>(EMPTY_CONTENT);
  const [quotationId, setQuotationId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [changingQuote, setChangingQuote] = useState(false); // (0136) กำลังสลับใบเสนอ/rev ที่ pin ไว้
  const [measurer, setMeasurer] = useState("");     // ตัวช่วย "วัดงาน" — ชื่อคนวัด
  const [measureDate, setMeasureDate] = useState(""); // วันวัด (YYYY-MM-DD)
  const [lampColor, setLampColor] = useState("");     // ตัวช่วย "โคมไฟ" — ไฟสีอะไร (จิ้มหรือพิมพ์เอง)
  const [lampCount, setLampCount] = useState("");     // โคมไฟกี่อัน

  // เตือน "มีของยังไม่บันทึก" (เจ้าของสั่ง 25 ส.ค.69) — เทียบ 4 ตัวที่แก้ได้ (content/mode/measurer/measureDate)
  // กับ snapshot ล่าสุดที่โหลด/บันทึกแล้ว · savedRef กัน false-positive ตอนโหลดครั้งแรก
  const savedRef = useRef<string>("");
  // (0136) true = เพิ่งกด "สร้าง/อัปเดตจากใบเสนอล่าสุด" → บันทึกครั้งถัดไปส่ง sync_rev เคลียร์ป้ายเตือน (เซฟแก้ typo เฉย ๆ ไม่เคลียร์)
  const pulledRef = useRef(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const d = data?.data;
    if (!d || loadedOnce) return;
    const c = d.cover?.content;
    const loadedMode = d.cover?.mode ?? "short";
    const loadedContent: CoverContent = {
      headerName: c?.headerName ?? "",
      floorNote: c?.floorNote ?? d.job?.floor_note ?? "",
      warnings: c?.warnings ?? [],
      left: c?.left ?? [],
      mid: (c?.mid ?? []).filter((l) => (l.text ?? "").trim()), // ของเก่าจาก textarea มีบรรทัดว่างแทรก — ตัดทิ้ง (พิมพ์ก็ไม่โชว์อยู่แล้ว)
      right: c?.right ?? [],
      prepDone: c?.prepDone ?? [],
    };
    setMode(loadedMode);
    setContent(loadedContent);
    setQuotationId(d.quotation?.id ?? null);
    setLoadedOnce(true);
    savedRef.current = JSON.stringify({ mode: loadedMode, content: loadedContent, measurer: "", measureDate: "" });
    setDirty(false);
  }, [data, loadedOnce]);

  useEffect(() => {
    if (!loadedOnce) return;
    setDirty(JSON.stringify({ mode, content, measurer, measureDate }) !== savedRef.current);
  }, [loadedOnce, mode, content, measurer, measureDate]);

  useUnsavedWarning(dirty);

  const job = data?.data?.job ?? null;
  const quotation = data?.data?.quotation ?? null;
  const quotationOptions = data?.data?.quotations ?? []; // (0136) รายการใบเสนอ/rev ให้เลือก
  const revStale = !!data?.data?.rev_stale;               // (0136) ใบเสนอถูก Rev หลังสร้างใบปะหน้านี้
  const showFloorNote = !!job && job.floor_work && job.floor_work !== "none";
  // ใบเสนอที่อ้างอิงมีหลังคาชินโคไลท์/โพลีตันไหม — ติดป้าย "มีในใบเสนอ" ที่ปุ่มของเตรียม
  const quoteRoofKeys = roofPrepKeys(quotation?.items ?? []) as string[];

  // ── left mutations ──
  const patchLeft = (i: number, p: Partial<CoverLine>) =>
    setContent((c) => ({ ...c, left: c.left.map((l, j) => (j === i ? { ...l, ...p } : l)) }));
  const removeLeft = (i: number) =>
    setContent((c) => ({ ...c, left: c.left.filter((_, j) => j !== i) }));
  const addSpec = () =>
    setContent((c) => ({ ...c, left: [...c.left, { text: "", color: "", hl: false, kind: "spec" }] }));
  const addGroupHead = () =>
    setContent((c) => ({ ...c, left: [...c.left, { text: "", kind: "group", n: nextN(c.left) }] }));

  // ── mid/right = textarea (บรรทัดละโน้ต) ──
  //    → เลิก textarea: แจ้งช่าง (13 พ.ย.69) + แจ้งลูกค้า (3 พ.ย.69) เป็นรายบรรทัด สี/ไฮไลต์ได้เหมือนคอลัมน์ซ้าย
  const updateSide = (key: "mid" | "right", i: number, p: Partial<CoverLine>) =>
    setContent((c) => ({ ...c, [key]: c[key].map((l, j) => (j === i ? { ...l, ...p } : l)) }));
  const removeSide = (key: "mid" | "right", i: number) =>
    setContent((c) => ({ ...c, [key]: c[key].filter((_, j) => j !== i) }));
  const addSide = (key: "mid" | "right", after?: number) =>
    setContent((c) => {
      const next = [...c[key]];
      next.splice(after == null ? next.length : after + 1, 0, { text: "", color: "", hl: false });
      return { ...c, [key]: next };
    });

  // ── คำเตือนมุมซ้ายบน ──
  const toggleWarn = (w: string) => setContent((c) => {
    const cur = c.warnings ?? [];
    return { ...c, warnings: cur.includes(w) ? cur.filter((x) => x !== w) : [...cur, w] };
  });
  const addCustomWarn = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    setContent((c) => ({ ...c, warnings: (c.warnings ?? []).includes(t) ? (c.warnings ?? []) : [...(c.warnings ?? []), t] }));
  };

  // ตัวช่วย "วัดงาน" → แทรก "พี่{คนวัด}วัดงาน {วันที่}" ไว้บนสุดของช่องแจ้งช่าง
  const addMeasureNote = () => {
    const name = measurer.trim();
    if (!name) return;
    const d = measureDate ? measureDate.split("-").reverse().join("/") : ""; // YYYY-MM-DD → DD/MM/YYYY
    const note = `พี่${name}วัดงาน${d ? " " + d : ""}`;
    setContent((c) => ({ ...c, mid: [{ text: note, color: "" as CoverColor, hl: false }, ...c.mid] }));
    setMeasurer(""); setMeasureDate("");
  };

  // ── ของที่ช่างต้องเตรียม (ช่องกลาง · เจ้าของ 24 พ.ย.69) — จิ้มแล้วเพิ่มบรรทัด จิ้มซ้ำเอาออก ──
  const midTexts = content.mid.map((l) => (l.text ?? "").trim());
  const addMid = (texts: string[]) => setContent((c) => {
    const have = new Set(c.mid.map((l) => (l.text ?? "").trim()));
    const add = texts.filter((t) => t && !have.has(t)).map((t) => ({ text: t, color: "" as CoverColor, hl: false }));
    return add.length ? { ...c, mid: [...c.mid, ...add] } : c;
  });
  const roofSetOn = (key: string) => (ROOF_PREP.find((p) => p.key === key)?.items ?? []).every((n) => midTexts.includes(prepText(n)));
  const toggleRoofSet = (key: string) => {
    const texts = (ROOF_PREP.find((p) => p.key === key)?.items ?? []).map((n) => prepText(n));
    if (!roofSetOn(key)) { addMid(texts); return; }
    // เอาออก — บรรทัดที่อีกชุดซึ่งยังเลือกอยู่ต้องใช้ด้วย (ยางเดิน) เก็บไว้
    const keep = new Set(ROOF_PREP.filter((p) => p.key !== key && roofSetOn(p.key)).flatMap((p) => p.items.map((n) => prepText(n))));
    const drop = new Set(texts.filter((t) => !keep.has(t)));
    setContent((c) => ({ ...c, mid: c.mid.filter((l) => !drop.has((l.text ?? "").trim())) }));
  };
  // นั่งร้าน/ข้อต่อ/ตีนเป็ด — นับว่าเลือกแล้วแม้พิมพ์จำนวนต่อท้าย (เช่น "เตรียม นั่งร้าน 2 ชั้น")
  const extraOn = (name: string) => midTexts.some((t) => t.startsWith(prepText(name)));
  const toggleExtra = (name: string) => {
    if (!extraOn(name)) { addMid([prepText(name)]); return; }
    setContent((c) => ({ ...c, mid: c.mid.filter((l) => !(l.text ?? "").trim().startsWith(prepText(name))) }));
  };
  // เช็คของเตรียม — รายการตายตัวขึ้นทุกใบ · ติ๊ก = เตรียมแล้ว (พิมพ์ออกมาเป็นช่องติ๊ก)
  const prepDone = content.prepDone ?? [];
  const togglePrep = (t: string) => setContent((c) => {
    const cur = c.prepDone ?? [];
    return { ...c, prepDone: cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t] };
  });
  // ข้อความเตือนช่าง (เจ้าของ 23 ธ.ค.69) — เลือกได้หลายข้อ · จิ้มซ้ำ = เอาบรรทัดนั้นออก
  const reminderOn = (t: string) => midTexts.includes(t);
  const toggleReminder = (t: string) => {
    if (!reminderOn(t)) { addMid([t]); return; }
    setContent((c) => ({ ...c, mid: c.mid.filter((l) => (l.text ?? "").trim() !== t) }));
  };
  const lampN = Math.max(0, Math.round(Number(lampCount) || 0));
  const addLamp = () => {
    if (lampN < 1) return;
    addMid([lampPrepText(lampN, lampColor)]);
    setLampCount(""); setLampColor("");
  };

  const doGenerate = async () => {
    if (content.left.length > 0 && !window.confirm("จะสร้างใหม่ตามโหมดนี้ — รายการ 'สั่งของเตรียมผลิต' เดิมจะถูกแทนที่ · ช่องแจ้งช่าง/ลูกค้าจะเติมจากหมายเหตุใบเสนอ (ที่พิมพ์เองไว้ไม่หาย) ต่อไหม?")) return;
    setGenerating(true);
    try {
      // ส่ง quotation_id ปัจจุบัน (ที่ pin ไว้/เลือกจากดรอปดาวน์) ไปด้วย — กันเผลอสลับไปใบอื่นตอนสร้างซ้ำ (0136)
      const r = await api.post<GenerateResponse>(`/cover-sheets/${jobId}/generate`, { mode, quotation_id: quotationId ?? undefined });
      // แจ้งช่าง(mid)/แจ้งลูกค้า(right): เติมบรรทัดใหม่จากหมายเหตุ ต่อท้ายของที่พิมพ์เอง (dedup ตามข้อความ · ของเดิมไม่หาย)
      const mergeSide = (existing: CoverLine[], incoming?: CoverLine[]) => {
        const seen = new Set(existing.map((l) => l.text.trim()).filter(Boolean));
        const add = (incoming ?? []).filter((l) => l.text.trim() && !seen.has(l.text.trim()));
        return [...existing, ...add];
      };
      setContent((c) => ({
        ...c,
        left: r.data.left,
        mid: mergeSide(c.mid, r.data.mid),
        right: mergeSide(c.right, r.data.right),
      }));
      setQuotationId(r.data.quotation_id);
      pulledRef.current = true; // ดึงจากใบเสนอล่าสุดแล้ว — เซฟรอบถัดไปจะเคลียร์ป้ายเตือน
    } catch (e) {
      alert(e instanceof ApiError ? e.message : "สร้างอัตโนมัติไม่สำเร็จ");
    } finally { setGenerating(false); }
  };

  // (0136) สลับใบเสนอ/rev ที่ใช้อ้างอิง — pin อย่างเดียว (ไม่ส่ง content = ไม่ทับของที่ยังไม่เซฟ) แล้ว refetch โชว์รายการของใบที่เลือก
  const doChangeQuotation = async (newId: number) => {
    setChangingQuote(true);
    try {
      await api.put(`/cover-sheets/${jobId}`, { quotation_id: newId }); // pin-only · ไม่แตะ content/dirty
      setQuotationId(newId);
      await qc.invalidateQueries({ queryKey: ["cover-sheet", jobId] });
    } catch (e) {
      alert(e instanceof ApiError ? e.message : "เปลี่ยนใบเสนออ้างอิงไม่สำเร็จ");
    } finally { setChangingQuote(false); }
  };

  const doSave = async () => {
    setSaving(true);
    try {
      await api.put(`/cover-sheets/${jobId}`, { mode, content, quotation_id: quotationId, sync_rev: pulledRef.current });
      pulledRef.current = false;
      setSaveMsg("บันทึกแล้ว ✓");
      savedRef.current = JSON.stringify({ mode, content, measurer, measureDate });
      setDirty(false);
      qc.invalidateQueries({ queryKey: ["cover-sheet", jobId] });
      setTimeout(() => setSaveMsg(null), 2500);
    } catch (e) {
      alert(e instanceof ApiError ? e.message : "บันทึกไม่สำเร็จ");
    } finally { setSaving(false); }
  };

  const btn = "focusable pressable inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold min-h-[44px] disabled:opacity-40";

  return (
    <div className="max-w-[1500px] mx-auto pb-10">
      {/* แถบบน */}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <Link href="/production" className="focusable pressable inline-flex items-center gap-1.5 text-sm text-white/80 hover:text-white">
          <ArrowLeft size={16} /> กลับหน้าผลิต
        </Link>
        <div className="flex items-center gap-2 flex-wrap">
          {/* โหมดสร้าง */}
          <div className="flex items-center gap-1 rounded-xl border border-white/20 p-1 bg-white/10">
            {(["short", "grouped"] as CoverMode[]).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)}
                className={`px-3 py-1.5 rounded-lg text-[13px] font-medium min-h-[36px] ${mode === m ? "bg-white text-gray-900" : "text-white/80"}`}>
                {m === "short" ? "รวมสั้น" : "แยกตามชุด"}
              </button>
            ))}
          </div>
          <button type="button" onClick={doGenerate} disabled={generating || !quotation}
            title={!quotation ? "งานนี้ยังไม่มีใบเสนอราคา" : undefined}
            className={`${btn} text-white bg-sky-500`}>
            <Zap size={15} /> {generating ? "กำลังสร้าง…" : "สร้างอัตโนมัติ"}
          </button>
          <button type="button" onClick={doSave} disabled={saving} className={`${btn} text-white bg-emerald-600`}>
            <Save size={15} /> {saving ? "กำลังบันทึก…" : "บันทึก"}
          </button>
          <Link href={`/cover-sheet/${jobId}/print`} className={`${btn} text-gray-900 bg-white`}>
            <Printer size={15} /> พิมพ์
          </Link>
          {/* สแตมป์สเปคลงแบบ (PDF) — เฉพาะงานมัดจำแล้ว (เกณฑ์เดียวกับที่ระบบใช้ทั้งระบบ: deposit_date ไม่ว่าง) */}
          {job?.deposit_date ? (
            <Link href={`/cover-sheet/${jobId}/drawing`} className={`${btn} text-white bg-violet-600`}>
              <PenSquare size={15} /> สแตมป์สเปคลงแบบ
            </Link>
          ) : (
            <span title="ต้องมัดจำก่อนถึงจะสแตมป์สเปคลงแบบได้" className={`${btn} text-white/50 bg-white/10 cursor-not-allowed`}>
              <PenSquare size={15} /> สแตมป์สเปคลงแบบ
            </span>
          )}
        </div>
      </div>

      {saveMsg && <div className="mb-3 rounded-lg bg-emerald-500 text-white text-[13px] font-medium px-3 py-2 inline-block">{saveMsg}</div>}

      {isLoading ? <Spinner /> : error ? (
        <EmptyState title="โหลดข้อมูลไม่สำเร็จ" sub={error instanceof ApiError ? error.message : "ลองรีเฟรช"} />
      ) : (
        <>
          {/* ชื่อลูกค้า — ตัวใหญ่ กลางจอ (ให้เห็นชัดในหน้าแก้ไข ไม่ต้องกดพิมพ์) */}
          <div className="text-center mb-2">
            <span className="text-white/70 text-[15px]">ชื่อลูกค้า</span>{" "}
            <span className="text-white text-2xl font-bold">{(content.headerName ?? "").trim() || job?.customer_name || "—"}</span>
            {job?.job_code && <span className="text-white/50 text-[13px] ml-2 tnum">({job.job_code})</span>}
          </div>
          {/* เลือก/แก้ชื่อหัวใบ (เจ้าของ 4 ธ.ค.69) — ชื่อลูกค้า (บุคคล) / นามออกบิล (บริษัท) / พิมพ์เอง · ไม่แตะชื่อในงานหรือเอกสาร */}
          <div className="rounded-2xl bg-white border border-black/10 shadow-sm px-4 py-3 mb-4 flex items-center gap-2 flex-wrap">
            <span className="text-[13px] font-semibold text-gray-700 shrink-0">ชื่อบนใบปะหน้า:</span>
            {(data?.data?.name_options ?? [{ name: job?.customer_name ?? "", label: "ชื่อลูกค้า (บุคคลธรรมดา)" }]).filter((o) => o.name).map((o) => {
              const cur = (content.headerName ?? "").trim() || (job?.customer_name ?? "");
              const on = cur === o.name;
              return (
                <button key={o.name} type="button"
                  onClick={() => setContent((c) => ({ ...c, headerName: o.name === (job?.customer_name ?? "").replace(/\s+/g, " ").trim() ? "" : o.name }))}
                  title={o.label}
                  className={`rounded-lg border px-3 py-1.5 text-[13px] text-left disabled:opacity-60 ${on ? "bg-sky-50 border-sky-500 text-sky-900 font-semibold" : "bg-white border-gray-300 text-gray-700 hover:border-gray-400"}`}>
                  {on ? "● " : ""}{o.name} <span className="text-[11px] font-normal text-gray-500">· {o.label}</span>
                </button>
              );
            })}
            <input value={content.headerName ?? ""} maxLength={200}
              onChange={(e) => setContent((c) => ({ ...c, headerName: e.target.value }))}
              placeholder="หรือพิมพ์ชื่อเอง (ว่าง = ชื่อลูกค้า)" aria-label="พิมพ์ชื่อบนใบปะหน้าเอง"
              className="flex-1 min-w-[220px] rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-[14px] text-gray-900 outline-none focus:border-sky-500" />
            <span className="w-full text-[11.5px] text-gray-500">เปลี่ยนแค่ชื่อที่พิมพ์บนใบปะหน้า — ชื่อลูกค้าในงานและเอกสารบิลไม่เปลี่ยน · กดบันทึกก่อนพิมพ์</span>
          </div>

          {/* แถบข้อมูลงาน (การ์ดขาว อ่านง่าย) */}
          <div className="rounded-2xl bg-white border border-black/10 shadow-sm p-4 mb-4 flex items-start gap-4 flex-wrap">
            {/* ⚠️ คำเตือนมุมซ้ายบนใบพิมพ์ — เลือกจากดรอปดาวน์/พิมพ์เพิ่ม */}
            <div className="flex-1 min-w-[280px]">
              <label className="text-[11px] block mb-1 text-gray-500">⚠️ คำเตือน (มุมซ้ายบนใบพิมพ์) — เลือก / พิมพ์เพิ่ม</label>
              <div className="flex flex-wrap gap-1.5 items-center">
                {WARN_PRESETS.map((w) => {
                  const on = (content.warnings ?? []).includes(w);
                  return (
                    <button key={w} type="button" onClick={() => toggleWarn(w)}
                      className={`text-[12px] rounded-full px-2.5 py-1.5 border ${on ? "bg-rose-600 text-white border-rose-600" : "bg-white text-gray-700 border-gray-300 hover:border-rose-300"}`}>
                      {on ? "✓ " : ""}{w}
                    </button>
                  );
                })}
                {(content.warnings ?? []).filter((w) => !WARN_PRESETS.includes(w)).map((w) => (
                  <span key={w} className="inline-flex items-center gap-1 text-[12px] rounded-full px-2.5 py-1.5 bg-rose-600 text-white">
                    {w}<button type="button" onClick={() => toggleWarn(w)} title="ลบ" className="ml-0.5 leading-none">✕</button>
                  </span>
                ))}
                <input placeholder="พิมพ์เตือนเอง + Enter"
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomWarn(e.currentTarget.value); e.currentTarget.value = ""; } }}
                  className="text-[13px] text-gray-900 placeholder-gray-400 rounded-full px-3 py-2 border border-gray-300 bg-white w-52 focus:outline-none focus:ring-2 focus:ring-sky-300" />
              </div>
            </div>
            <div className="flex-1 min-w-[220px] max-w-[420px]">
              <label className="text-[11px] block mb-1 text-gray-500">🧱 งานพื้น (มุมขวาบนใบพิมพ์) — กรอกได้เลย</label>
              <input value={content.floorNote ?? ""} onChange={(e) => setContent((c) => ({ ...c, floorNote: e.target.value }))}
                placeholder="เช่น พื้นช่าง / งานพื้น ผรม. / ปูกระเบื้องก่อน"
                className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-[14px] text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-sky-300" />
            </div>
          </div>

          <div className="space-y-4">
            {/* ⚠ (0136) ใบเสนอถูก Rev หลังสร้างใบปะหน้านี้ — ไม่ทับของที่แก้มือ แค่เตือนให้กดอัปเดตเอง */}
            {revStale && (
              <div className="rounded-2xl bg-orange-50 border border-orange-300 text-orange-900 text-[13px] px-4 py-3 flex items-center gap-2.5 flex-wrap">
                <TriangleAlert size={16} className="shrink-0 text-orange-600" />
                <span>ใบเสนอราคาที่อ้างอิงอยู่ถูก <b>Rev</b> หลังสร้างใบปะหน้านี้ — เนื้อหาด้านล่างอาจไม่ตรงกับใบเสนอปัจจุบันแล้ว</span>
                <button type="button" onClick={doGenerate} disabled={generating}
                  className="ml-auto shrink-0 rounded-lg bg-orange-600 text-white text-[12.5px] font-semibold px-3 py-2 min-h-[38px] disabled:opacity-40">
                  {generating ? "กำลังดึง…" : "สร้าง/อัปเดตจากใบเสนอล่าสุด"}
                </button>
              </div>
            )}

            {/* ─── ใบเสนอราคาอ้างอิง (ด้านบน · เต็มกว้าง · รายการเรียงหลายคอลัมน์ พับเลื่อนได้) ─── */}
            <details open className="rounded-2xl bg-white border border-black/10 shadow-sm">
              <summary className="cursor-pointer select-none text-[13px] font-bold text-gray-800 p-4 flex items-center justify-between">
                <span>📄 ใบเสนอราคาอ้างอิง <span className="text-gray-400 font-normal">(กดเพื่อย่อ/ขยาย)</span></span>
                {quotation && <span className="text-[12px] tnum text-gray-400">{quotation.code}</span>}
              </summary>
              <div className="px-4 pb-4">
                {/* (0136) เลือกใบเสนอ/rev เอง — default = ใบที่ pin ไว้/เลือกอัตโนมัติ (บิลก่อน/ล่าสุด) */}
                {quotationOptions.length > 0 && (
                  <div className="flex items-center gap-2 flex-wrap mb-3" onClick={(e) => e.stopPropagation()}>
                    <label htmlFor="cover-quote-select" className="text-[12px] text-gray-500 shrink-0">อ้างอิงใบเสนอ/rev:</label>
                    <select id="cover-quote-select" value={quotationId ?? ""} disabled={changingQuote}
                      onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v) && v !== quotationId) doChangeQuotation(v); }}
                      className="text-[13px] rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-gray-900 min-h-[38px] focus:outline-none focus:ring-2 focus:ring-sky-300 disabled:opacity-50">
                      {quotationOptions.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.code}{q.revision_no ? ` · Rev ${q.revision_no}` : ""}{q.revision_label ? ` (${q.revision_label})` : ""} · {thDate(q.created_at)}{q.has_bill ? " · มีบิล" : ""}
                        </option>
                      ))}
                    </select>
                    {changingQuote && <span className="text-[12px] text-gray-400">กำลังเปลี่ยน…</span>}
                  </div>
                )}
                {!quotation ? (
                  <div className="text-[13px] text-gray-400">งานนี้ยังไม่มีใบเสนอราคา</div>
                ) : (
                  // การ์ดต่อข้อ — auto-fit: ข้อน้อยขยายเต็มความกว้าง (อ่านง่าย ไม่บีบเป็นแถบแคบสูง) · ข้อเยอะค่อยแตกหลายคอลัมน์ (≥420px/คอลัมน์)
                  <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))]">
                    {quotation.items.map((it, i) => (
                      <div key={i} className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                        <div className="flex items-start gap-2 mb-1.5">
                          <span className="shrink-0 mt-0.5 inline-grid place-items-center w-5 h-5 rounded-full bg-gray-200 text-gray-600 text-[10.5px] font-bold tnum">{i + 1}</span>
                          <div className="min-w-0">
                            {it.group_label && <div className="text-[11px] font-medium text-sky-700 leading-tight">{it.group_label}</div>}
                            <div className="text-[14px] font-semibold text-gray-900 leading-snug">{it.name}</div>
                          </div>
                        </div>
                        <div className="text-[13.5px] whitespace-pre-wrap text-gray-700 leading-relaxed pl-7">{it.detail}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>

            {/* ─── ใบปะหน้า (3 คอลัมน์ · เต็มกว้าง) — minmax(0,..) ให้ทุกคอลัมน์หดได้เท่ากัน ─── */}
            <div className="grid gap-4 md:grid-cols-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
              {/* คอลัมน์ 1: สั่งของเตรียมผลิต */}
              <div className="rounded-2xl bg-white border border-black/10 shadow-sm p-4">
                <div className="font-bold text-gray-900 text-[13.5px] mb-1 underline underline-offset-2">รายละเอียด สั่งของเตรียมผลิต</div>
                <div className="text-[11px] text-gray-400 mb-3">
                  {mode === "short" ? "โหมดรวมสั้น — รายการล้วน (สเปคซ้ำหลายชุดรวมกัน)" : "โหมดแยกตามชุด — มีหัวข้อชุด + เลข"}
                </div>
                {content.left.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-[13px] text-gray-500">
                    ยังไม่มีรายการ<br />กด <b className="text-sky-600">สร้างอัตโนมัติ</b> เพื่อดึงสเปคจากใบเสนอ<br />หรือกดปุ่มด้านล่างเพื่อกรอกเอง
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {content.left.map((l, i) => l.kind === "group" ? (
                      <div key={i} className="flex items-center gap-1.5 pt-1.5">
                        <span className="inline-grid place-items-center w-6 h-6 rounded-full border-[1.6px] border-rose-500 text-rose-600 text-[11px] font-bold shrink-0">{l.n}</span>
                        <input value={l.text} onChange={(e) => patchLeft(i, { text: e.target.value })}
                          placeholder="ชื่อชุด / จุดติดตั้ง"
                          className="flex-1 min-w-0 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-[13.5px] font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-sky-300" />
                        <button type="button" onClick={() => removeLeft(i)} title="ลบหัวข้อชุด"
                          className="shrink-0 rounded-md border border-gray-200 bg-white w-8 h-8 grid place-items-center text-gray-400 hover:text-rose-600">
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ) : (
                      <SpecRow key={i} line={l} onChange={(p) => patchLeft(i, p)} onRemove={() => removeLeft(i)} />
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2 mt-3">
                  <button type="button" onClick={addSpec}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-sky-700 border border-dashed border-sky-300 rounded-lg px-2.5 py-2 min-h-[38px] hover:bg-sky-50">
                    <Plus size={13} /> เพิ่มบรรทัด
                  </button>
                  <button type="button" onClick={addGroupHead}
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-gray-600 border border-dashed border-gray-300 rounded-lg px-2.5 py-2 min-h-[38px] hover:bg-gray-50">
                    <Layers size={13} /> เพิ่มหัวข้อชุด
                  </button>
                </div>
              </div>

              {/* คอลัมน์ 2: แจ้งช่าง (textarea แดง) */}
              <div className="rounded-2xl bg-white border border-black/10 shadow-sm p-4">
                <div className="font-bold text-[#c00000] text-[13.5px] mb-1 underline underline-offset-2">รายละเอียด แจ้งช่างตอนติดตั้ง</div>
                <div className="text-[11px] text-gray-400 mb-2">กรอกเอง หรือจิ้มตัวช่วยด้านล่าง — 1 บรรทัด/โน้ต (เช่น พี่เนียน วัดงาน) · เลือกสีตัวอักษร/ไฮไลต์ได้ทีละบรรทัด · Enter = บรรทัดใหม่</div>
                {/* เช็คของเตรียม — ขึ้นทุกใบ บนสุดของช่องกลางในใบพิมพ์ */}
                <div className="mb-2 rounded-lg bg-gray-50 border border-gray-300 p-2.5">
                  <div className="text-[12px] font-semibold text-gray-800">☑ เช็คของเตรียม — ขึ้นบนสุดของช่องนี้ทุกใบ</div>
                  <div className="text-[11.5px] text-gray-500 mb-1.5">ติ๊กข้อที่เตรียมแล้ว · ข้อที่ยังไม่ติ๊กพิมพ์ออกเป็นช่องว่างไว้ติ๊กด้วยปากกา</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
                    {(PREP_CHECKLIST as string[]).map((t) => (
                      <label key={t} className="flex items-center gap-2 min-h-[36px] text-[13.5px] text-gray-900 cursor-pointer">
                        <input type="checkbox" checked={prepDone.includes(t)} onChange={() => togglePrep(t)} style={{ colorScheme: "light" }} className="w-[18px] h-[18px] shrink-0 accent-emerald-600" />
                        <span>{t}</span>
                      </label>
                    ))}
                  </div>
                </div>
                {/* ตัวช่วย "วัดงาน" — กรอกคนวัด+วันที่(จิ้มปฏิทิน) กด+เพิ่ม → แทรก "พี่..วัดงาน วว/ดด/ปปปป" บนสุด */}
                <div className="mb-2 rounded-lg bg-rose-50 border border-rose-200 p-2.5">
                  <div className="text-[12px] font-semibold text-rose-700 mb-1.5">📏 ใส่วันวัดงาน (เขียนให้อัตโนมัติ)</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={measurer} onChange={(e) => setMeasurer(e.target.value)} placeholder="ชื่อคนวัด เช่น เป"
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addMeasureNote(); } }}
                      className="min-w-[110px] flex-1 rounded-md border border-gray-300 bg-white px-2.5 py-2 text-[14px] text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-rose-200" />
                    <input type="date" value={measureDate} onChange={(e) => setMeasureDate(e.target.value)} title="เลือกวันวัดงาน"
                      className="rounded-md border border-gray-300 bg-white px-2.5 py-2 text-[14px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-rose-200" />
                    <button type="button" onClick={addMeasureNote} disabled={!measurer.trim()}
                      className="shrink-0 rounded-md bg-rose-600 text-white text-[13px] font-semibold px-3.5 py-2 min-h-[38px] disabled:opacity-40">+ เพิ่มลงช่องล่าง</button>
                  </div>
                </div>
                {/* ตัวช่วย "ของที่ช่างต้องเตรียม" — จิ้มแล้วเขียนบรรทัด "เตรียม …" ลงช่องล่าง · จิ้มซ้ำ = เอาออก */}
                <div className="mb-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 space-y-2.5">
                  <div className="text-[12px] font-semibold text-amber-800">🧰 ของที่ช่างต้องเตรียม (จิ้มเลือก · จิ้มซ้ำ = เอาออก)</div>
                  <div>
                    <div className="text-[11.5px] text-gray-600 mb-1">ตามงานหลังคา — ใบเสนอมีหลังคาแบบนี้ กด “สร้างอัตโนมัติ” จะขึ้นให้เอง</div>
                    <div className="flex flex-wrap gap-1.5">
                      {ROOF_PREP.map((p) => {
                        const on = roofSetOn(p.key);
                        const inQuote = quoteRoofKeys.includes(p.key);
                        return (
                          <button key={p.key} type="button" onClick={() => toggleRoofSet(p.key)} aria-pressed={on}
                            title={p.items.map((n) => prepText(n)).join(" · ")}
                            className={`text-left rounded-lg px-2.5 py-2 min-h-[38px] border text-[13px] ${on ? "bg-amber-600 text-white border-amber-600" : "bg-white text-gray-800 border-gray-300 hover:border-amber-400"}`}>
                            <span className="font-semibold">{on ? "✓ " : ""}{p.label}</span>
                            {inQuote && !on && <span className="ml-1.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold px-1.5 py-0.5">มีในใบเสนอ</span>}
                            <span className={`block text-[11.5px] ${on ? "text-white/85" : "text-gray-500"}`}>{p.items.join(" · ")}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-gray-600 mb-1">โคมไฟ — เลือกสีไฟ ใส่จำนวน แล้วกดเพิ่ม</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {LAMP_COLORS.map((c) => (
                        <button key={c} type="button" onClick={() => setLampColor(lampColor === c ? "" : c)} aria-pressed={lampColor === c}
                          className={`rounded-full px-2.5 py-1.5 min-h-[34px] border text-[12.5px] ${lampColor === c ? "bg-amber-600 text-white border-amber-600" : "bg-white text-gray-800 border-gray-300 hover:border-amber-400"}`}>
                          {c}
                        </button>
                      ))}
                      <input value={LAMP_COLORS.includes(lampColor) ? "" : lampColor} onChange={(e) => setLampColor(e.target.value)} placeholder="สีอื่น พิมพ์เอง"
                        aria-label="สีไฟ (พิมพ์เอง)"
                        className="w-[120px] rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-[13.5px] text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-200" />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <input type="number" min={1} step={1} inputMode="numeric" value={lampCount} onChange={(e) => setLampCount(e.target.value)} placeholder="กี่อัน"
                        aria-label="จำนวนโคมไฟ (อัน)"
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLamp(); } }}
                        className="w-[84px] rounded-md border border-gray-300 bg-white px-2.5 py-2 text-[14px] text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-amber-200" />
                      <span className="text-[13px] text-gray-600">อัน</span>
                      <button type="button" onClick={addLamp} disabled={lampN < 1}
                        className="shrink-0 rounded-md bg-amber-600 text-white text-[13px] font-semibold px-3.5 py-2 min-h-[38px] disabled:opacity-40">+ เพิ่มโคมไฟ</button>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11.5px] text-gray-600 mb-1">อื่น ๆ</div>
                    <div className="flex flex-wrap gap-1.5">
                      {PREP_EXTRAS.map((n) => {
                        const on = extraOn(n);
                        return (
                          <button key={n} type="button" onClick={() => toggleExtra(n)} aria-pressed={on}
                            className={`rounded-full px-3 py-1.5 min-h-[34px] border text-[13px] ${on ? "bg-amber-600 text-white border-amber-600" : "bg-white text-gray-800 border-gray-300 hover:border-amber-400"}`}>
                            {on ? "✓ " : ""}{n}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                {/* ตัวช่วย "ข้อความเตือนช่าง" — เลือกได้หลายข้อ ลงเป็นบรรทัดในช่องล่าง */}
                <div className="mb-2 rounded-lg bg-sky-50 border border-sky-200 p-2.5">
                  <div className="text-[12px] font-semibold text-sky-800 mb-1.5">📌 ข้อความเตือนช่าง (จิ้มเลือกได้หลายข้อ · จิ้มซ้ำ = เอาออก)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {(INSTALL_REMINDERS as string[]).map((t) => {
                      const on = reminderOn(t);
                      return (
                        <button key={t} type="button" onClick={() => toggleReminder(t)} aria-pressed={on}
                          className={`text-left rounded-lg px-3 py-1.5 min-h-[36px] border text-[13px] ${on ? "bg-sky-600 text-white border-sky-600" : "bg-white text-gray-800 border-gray-300 hover:border-sky-400"}`}>
                          {on ? "✓ " : ""}{t}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {content.mid.map((l, i) => (
                    <SpecRow key={i} line={l} placeholder="รื้อของเดิม พร้อมเก็บสี" redDefault
                      onChange={(p) => updateSide("mid", i, p)} onRemove={() => removeSide("mid", i)} onEnter={() => addSide("mid", i)} />
                  ))}
                  <button type="button" onClick={() => addSide("mid")}
                    className="rounded-md border border-dashed border-gray-300 bg-white px-3 py-2 text-[13px] text-gray-600 hover:border-rose-300 hover:text-rose-700">
                    + เพิ่มบรรทัด
                  </button>
                </div>
              </div>

              {/* คอลัมน์ 3: แจ้งลูกค้า (textarea) */}
              <div className="rounded-2xl bg-white border border-black/10 shadow-sm p-4">
                <div className="font-bold text-[#c00000] text-[13.5px] mb-1 underline underline-offset-2">แจ้งลูกค้า + เตรียมของติดตั้ง</div>
                <div className="text-[11px] text-gray-400 mb-2">กรอกเอง — 1 บรรทัด/โน้ต (เช่น สีเก็บงาน) · เลือกสีตัวอักษร/ไฮไลต์ได้ทีละบรรทัด · Enter = บรรทัดใหม่</div>
                <div className="space-y-1.5">
                  {content.right.map((l, i) => (
                    <SpecRow key={i} line={l} placeholder="สีเก็บงาน"
                      onChange={(p) => updateSide("right", i, p)} onRemove={() => removeSide("right", i)} onEnter={() => addSide("right", i)} />
                  ))}
                  <button type="button" onClick={() => addSide("right")}
                    className="rounded-md border border-dashed border-gray-300 bg-white px-3 py-2 text-[13px] text-gray-600 hover:border-sky-300 hover:text-sky-700">
                    + เพิ่มบรรทัด
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
