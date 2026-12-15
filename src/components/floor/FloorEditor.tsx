"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Icon from "@/components/Icon";
import { baht } from "@/lib/money";
import { api } from "@/lib/api";
import { useUnsavedWarning } from "@/lib/useUnsavedWarning";
import { FloorPlanSvg } from "./FloorPlanSvg";
import ImportQuoteButton from "./ImportQuoteButton";
import { FloorQuoteSheet } from "./FloorQuoteSheet";
import { fixThai, changeKey } from "@/lib/floor-calc/thai-fix";
import {
  planFloor, draftItems, quickAdds, quoteFileName, groupNames, addItemToGroup, isExistingPile,
  PILE_TYPES, DEFAULT_CONTRACTOR, DEMO_WORKS, demoItem, demoPrice,
  parseNum, lineTotalOf, sumItems, netTotal,
} from "@/lib/floor-calc/engine.mjs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = any;
type JobOpt = {
  id: string; job_code: string; customer_name: string;
  address?: string; phone?: string; floor_note?: string | null;
};

const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const num = (v: unknown) => parseNum(v);
/** บรรทัดว่างล้วน (ไม่มีชื่อ ไม่มีราคา) — เช่นกด "+ เพิ่มบรรทัด" แล้วไม่ได้ใช้ → ตัดทิ้งตอนบันทึก ไม่ต้องบล็อก */
const isBlankRow = (it: Item) =>
  !String(it?.name ?? "").trim() && !parseNum(it?.unit_price) && !parseNum(it?.material_price) && !parseNum(it?.labor_price);

/**
 * หน้าคิดราคางานพื้น — สร้าง/แก้ใบเสนอ
 *
 * โฟลว์ตามที่เจ้าของสั่ง (6 ส.ค.69):
 *   กรอกแค่ กว้าง × ยาว → ระบบคิดเข็ม+คานให้ (ดูผังได้ทันที)
 *   → กด "สร้างรายการตั้งต้น" → ตารางรายการที่แก้ทับ/ลบ/เพิ่มเอง/แบ่งหมวดได้
 *   → บันทึก → พิมพ์ใบเสนอ (ฟอร์มช่าง) / ใบเบิกงวด
 */
export default function FloorEditor({
  mode, initial, jobs,
}: {
  mode: "create" | "edit";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  initial?: any;
  jobs: JobOpt[];
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** ข้อความ "บันทึกแล้ว" หลังกดเซฟ — เดิมโหมดแก้ไขไม่มีอะไรตอบกลับเลย กดแล้วเหมือนไม่ทำงาน */
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  /** เลข rev ปัจจุบันของใบ (โหมดแก้ไข) — ขยับเฉพาะตอนกด "บันทึกเป็น Rev ใหม่" · "บันทึกทับ" คงเลขเดิม (เจ้าของสั่ง 9 ธ.ค.69) */
  const [rev, setRev] = useState<number>(Number(initial?.rev) || 0);

  const initCalc = initial?.calc ?? {};
  const [width, setWidth] = useState<string>(String(initCalc.width ?? "3"));
  const [length, setLength] = useState<string>(String(initCalc.length ?? "6"));
  const [pileKey, setPileKey] = useState<string>(String(initCalc.pile_key ?? "i18"));
  // จำนวนเสาเข็มที่แก้เอง — "" = ใช้ที่ระบบคิดจากผัง · มีค่า = ยึดตามกรอก (นับของจริงหน้างาน)
  //   ตอนเปิดใบเก่า: ถ้าจำนวนที่บันทึกไว้ต่างจากที่ผังคิด แปลว่าเคยแก้เอง → คงค่าไว้
  const [pilesOverride, setPilesOverride] = useState<string>(() => {
    const savedN = Number(initCalc.piles);
    if (!Number.isFinite(savedN) || savedN <= 0) return "";
    const auto = planFloor(num(initCalc.width ?? 3) || 0.1, num(initCalc.length ?? 6) || 0.1).piles;
    return savedN !== auto ? String(savedN) : "";
  });

  const [jobId, setJobId] = useState<string>(initial?.job_id ?? "");
  const [cName, setCName] = useState(initial?.customer_snapshot?.name ?? "");
  const [cAddr, setCAddr] = useState(initial?.customer_snapshot?.address ?? "");
  const [cPhone, setCPhone] = useState(initial?.customer_snapshot?.phone ?? "");
  const [issueDate, setIssueDate] = useState(initial?.issue_date ?? todayISO());
  const [note, setNote] = useState(initial?.note ?? "");
  const [discount, setDiscount] = useState<number | string>(Number(initial?.discount) || 0);

  const [items, setItems] = useState<Item[]>(
    (initial?.floor_quotation_items ?? [])
      .slice()
      .sort((a: Item, b: Item) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
  );

  // มีของแก้ยังไม่บันทึก → เตือนก่อนกดลิงก์ออกจากหน้า (เดิมไม่มี — แก้แล้วกดเมนูอื่น ของหายเงียบ ๆ = "เซฟไม่ติด")
  const snapshot = JSON.stringify({ cName, cAddr, cPhone, issueDate, note, discount: String(discount), jobId, items, width, length, pileKey, pilesOverride });
  const savedSnap = useRef<string | null>(null);
  if (savedSnap.current === null) savedSnap.current = snapshot;
  const dirty = snapshot !== savedSnap.current;
  useUnsavedWarning(dirty && !saving);

  const plan = useMemo(() => planFloor(num(width) || 0.1, num(length) || 0.1), [width, length]);
  // จำนวนเข็มที่ใช้จริง = ที่แก้เอง (ถ้ามี) ไม่งั้นที่ผังคิด · ไหลเข้ารายการข้อ 1/ข้อ 2 ตอนสร้าง
  const effectivePiles = pilesOverride.trim() !== "" && num(pilesOverride) > 0 ? Math.round(num(pilesOverride)) : plan.piles;
  const pilesEdited = effectivePiles !== plan.piles;

  // แก้รายการทั้งหมดทำใน <FloorQuoteSheet> (บนกระดาษ A4 โดยตรง) — ที่นี่เหลือแค่ปุ่มเพิ่มลัด

  /** ชื่อหมวดที่มีอยู่ (เรียงตามที่ปรากฏบนใบ) */
  const groups = useMemo(() => groupNames(items) as string[], [items]);

  /** หมวดปลายทางของปุ่มลัด — ถ้ายังไม่เลือก/หมวดที่เลือกหายไป = หมวดสุดท้าย */
  const [addTo, setAddTo] = useState<string>("");
  const targetGroup = groups.includes(addTo) ? addTo : groups[groups.length - 1];

  /** เพิ่มรายการลงท้ายหมวดที่เลือก (logic อยู่ใน engine — มี verify คุม) */
  const addItem = (item: Item) => setItems((p) => addItemToGroup(p, item, targetGroup));

  /** แผงเพิ่มงานรื้อ — เลือกประเภท + ใส่ ตร.ม. → คิดราคา (เรต×ช่วง + ขั้นต่ำ) ให้อัตโนมัติ */
  const [demoKey, setDemoKey] = useState<string>(DEMO_WORKS[0].key);
  const [demoArea, setDemoArea] = useState<string>("");
  const demoCalc = demoPrice(demoKey, num(demoArea));
  const addDemo = () => {
    const it = demoItem(demoKey, num(demoArea));
    if (it) { addItem(it); setDemoArea(""); }
  };

  /**
   * นำเข้าจากไฟล์ผู้รับเหมา — ราคาใช้ตามไฟล์ทั้งหมด (เจ้าของสั่ง "ไม่เกี่ยวกับราคาในเว็บ แค่จัดฟอร์ม")
   * picked = คำที่ติ๊กไว้ในหน้าตรวจ → แก้ใหม่จากข้อความดิบเฉพาะคำนั้น (เดิมติ๊กคำที่มั่นใจออกแล้วยังโดนแก้อยู่ดี)
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyImport = (p: any, picked: Set<string>) => {
    const fix = (s: string) => fixThai(s, (c) => picked.has(changeKey(c))).text;
    setItems(p.items.map(({ raw, ...it }: Item) => ({
      ...it, group_label: fix(raw.group_label), name: fix(raw.name), unit: fix(raw.unit), remark: fix(raw.remark), source: "manual",
    })));
    if (p.rawCustomer?.name) setCName(fix(p.rawCustomer.name));
    if (p.rawCustomer?.address || (p.ownForm && p.rawCustomer?.name)) setCAddr(fix(p.rawCustomer.address));
    if (p.customer?.phone) setCPhone(p.customer.phone);
    // ไฟล์ที่โหลดจากเว็บนี้ มีส่วนลด/หมายเหตุครบ → ตามไฟล์ · ใบช่างไม่มี → ไม่แตะของที่กรอกไว้
    if (p.ownForm) { setDiscount(p.discount ?? 0); if (p.rawNote != null) setNote(fix(p.rawNote)); }
    setErr(null);
  };

  const buildDraft = () => {
    const next = draftItems(plan, pileKey, { piles: effectivePiles });
    setItems((prev) => {
      // เก็บรายการที่พิมพ์เองไว้ (source=manual) แทนที่เฉพาะส่วนที่ระบบคิด
      const keep = prev.filter((it) => it.source === "manual");
      return [...next, ...keep];
    });
  };

  // ── บันทึก ──
  //   newRev = true → นับ rev +1 (ชื่อไฟล์ต่อท้าย revN) · false → บันทึกทับ เลข rev/ชื่อไฟล์คงเดิม (API: skip_rev)
  //   โหมดสร้างใบใหม่ไม่เกี่ยว (ใบแรก = rev 0 เสมอ)
  const save = async (newRev: boolean = true) => {
    setErr(null);
    setSavedMsg(null);
    if (!cName.trim()) return setErr("กรุณากรอกชื่อลูกค้า (ช่อง “รายการงาน” บนหัวใบ)");
    // ตัดบรรทัดว่างล้วนทิ้งเอง (เดิมบรรทัดว่างแค่บรรทัดเดียวบล็อกการบันทึกทั้งใบ แต่ข้อความเตือนอยู่บนสุดของหน้า มองไม่เห็น)
    const rows = items.filter((it) => !isBlankRow(it));
    if (rows.length === 0) return setErr("ยังไม่มีรายการ — กด “สร้างรายการตั้งต้น” หรือเพิ่มเอง");
    const noName = rows.findIndex((it) => !String(it.name ?? "").trim());
    if (noName >= 0) {
      const g = String(rows[noName].group_label ?? "").trim();
      const nInGroup = rows.slice(0, noName + 1).filter((it) => String(it.group_label ?? "").trim() === g).length;
      return setErr(`มีบรรทัดที่ใส่ราคาแล้วแต่ยังไม่มีชื่องาน — ${g ? `หมวด “${g}” ` : ""}ข้อ ${nInGroup} (ใส่ชื่อ หรือกด ✕ ลบบรรทัดนั้น)`);
    }

    setSaving(true);
    const payload = {
      customer: { name: cName, address: cAddr, phone: cPhone },
      job_id: jobId || null,
      issue_date: issueDate,
      note,
      discount: Math.max(0, num(discount)),
      calc: {
        width: num(width), length: num(length), pile_key: pileKey,
        rows_w: plan.rowsW, rows_l: plan.rowsL, piles: effectivePiles,
        beam_len: plan.beamLen, area: plan.area,
      },
      items: rows.map((it, i) => ({ ...it, line_total: lineTotalOf(it), sort_order: i })),
      ...(mode === "create" ? { contractor: DEFAULT_CONTRACTOR } : {}),
      ...(mode === "edit" && !newRev ? { skip_rev: true } : {}),
    };
    try {
      // api client เติม prefix /api ให้เอง และคืน { data } — ห้ามใส่ /api ซ้ำ
      if (mode === "create") {
        const { data } = await api.post<{ id: number }>("/floor-quotations", payload);
        savedSnap.current = snapshot; // บันทึกแล้ว — ไม่ต้องเตือนตอนพาไปหน้าใบ
        router.push(`/floor-works/${data.id}`);
      } else {
        const { data } = await api.patch<{ rev: number }>(`/floor-quotations/${initial.id}`, payload);
        if (rows.length !== items.length) setItems(rows); // บรรทัดว่างที่ตัดทิ้ง ให้หายจากจอด้วย
        savedSnap.current = JSON.stringify({ cName, cAddr, cPhone, issueDate, note, discount: String(discount), jobId, items: rows.length !== items.length ? rows : items, width, length, pileKey, pilesOverride });
        const r = Number(data?.rev ?? (newRev ? rev + 1 : rev)) || 0;
        setRev(r);
        const fileTxt = `ชื่อไฟล์เวลาพิมพ์/โหลด = “${quoteFileName(cName, r)}”`;
        setSavedMsg(newRev
          ? `บันทึกเป็น Rev ใหม่แล้ว — ใบนี้เป็น rev${r} · ${fileTxt}`
          : `บันทึกทับแล้ว — ${r > 0 ? `ยังเป็น rev${r} เหมือนเดิม` : "ยังเป็นใบแรก (ไม่มี rev)"} · ${fileTxt}`);
        router.refresh();
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  /** เลือกงาน = เติมชื่อ/ที่อยู่/เบอร์ทับของเดิมทันที (เจ้าของสั่ง "ไม่ต้องเอาอันเดิมไว้") */
  const pickJob = (id: string) => {
    setJobId(id);
    if (!id) return;                       // เลือก "ไม่ผูก" = ไม่ไปยุ่งกับที่พิมพ์ไว้
    const j = jobs.find((x) => x.id === id);
    if (!j) return;
    setCName(j.customer_name ?? "");
    setCAddr(j.address ?? "");
    setCPhone(j.phone ?? "");
  };

  return (
    <div className="space-y-5">
      {err && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-sm text-red-800">{err}</div>
      )}
      {savedMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          ✓ {savedMsg}
        </div>
      )}

      {/* ═══ 0. นำเข้าจากไฟล์ผู้รับเหมา ═══ */}
      <section className="card p-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-bold text-ink flex items-center gap-2"><Icon name="file" size={18} /> {mode === "edit" ? "อัปโหลด Excel ตรวจคำผิด / แก้ใบ" : "มีใบเป็นไฟล์ Excel อยู่แล้ว?"}</h2>
            <p className="text-sm text-ink-3 mt-0.5">
              ใช้ได้ทั้งไฟล์ที่ช่างทำมา และไฟล์ที่โหลดจากเว็บนี้ไปแก้ — ระบบจัดเข้าฟอร์ม ตรวจคำผิดให้ใหม่
              <b> ราคาใช้ตามไฟล์ทั้งหมด</b>
            </p>
          </div>
          <ImportQuoteButton onImport={applyImport} />
        </div>
      </section>

      {/* ═══ 1. ขนาดพื้นที่ + ผัง ═══ */}
      <section className="card p-4">
        <h2 className="font-bold text-ink mb-3 flex items-center gap-2">
          <Icon name="ruler" size={18} /> ขนาดพื้นที่
          <span className="text-xs font-normal text-ink-3">กรอกแค่ กว้าง × ยาว — ระบบคิดเข็ม/คานให้เอง</span>
        </h2>
        <div className="grid md:grid-cols-[minmax(0,1fr)_320px] gap-4">
          <div className="rounded-xl border border-gray-200 bg-white p-2">
            <FloorPlanSvg width={num(width) || 0.1} length={num(length) || 0.1} />
            <div className="flex flex-wrap gap-4 text-xs text-ink-2 px-2 pb-1">
              <span><i className="inline-block w-3 h-3 rounded-sm align-[-1px] mr-1" style={{ background: "#b3151d" }} />เสาเข็ม</span>
              <span><i className="inline-block w-3 h-3 rounded-sm align-[-1px] mr-1" style={{ background: "#2f6f8f" }} />คาน</span>
              <span className="text-ink-3">ตัวเลขแดง = ระยะระหว่างเข็ม · เทา = ระยะยื่นปลาย</span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-ink-3">กว้าง (ม.)</span>
                <input type="number" step="0.1" min="0.5" value={width}
                  onChange={(e) => setWidth(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 tabular-nums font-semibold" />
              </label>
              <label className="block">
                <span className="text-xs text-ink-3">ยาว (ม.)</span>
                <input type="number" step="0.1" min="0.5" value={length}
                  onChange={(e) => setLength(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 tabular-nums font-semibold" />
              </label>
            </div>
            <label className="block">
              <span className="text-xs text-ink-3">ชนิดเข็ม</span>
              <select value={pileKey} onChange={(e) => setPileKey(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2">
                {PILE_TYPES.map((p: { key: string; label: string; price: number; note?: string; existing?: boolean }) => (
                  <option key={p.key} value={p.key}>
                    {p.label}{p.existing ? "" : ` · ${baht(p.price)}`}{p.note ? ` (${p.note})` : ""}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-gray-50 border border-gray-200 py-2">
                <div className="text-[10px] text-ink-3">พื้นที่</div>
                <div className="font-bold tabular-nums text-lg leading-tight">{plan.area.toFixed(1)}</div>
                <div className="text-[10px] text-ink-3">ตร.ม.</div>
              </div>
              {/* เสาเข็ม — แก้จำนวนเองได้ (นับของจริงหน้างาน) · ไหลเข้าข้อ 1/ข้อ 2 ตอนกด "สร้างรายการตั้งต้น" */}
              <div className={`rounded-lg border py-2 ${pilesEdited ? "bg-amber-50 border-amber-300" : "bg-gray-50 border-gray-200"}`}>
                <div className="text-[10px] text-ink-3">เสาเข็ม {pilesEdited ? <span className="text-amber-700">✎ แก้เอง</span> : "✎"}</div>
                <input
                  type="number" min="1" step="1" inputMode="numeric"
                  value={pilesOverride === "" ? String(plan.piles) : pilesOverride}
                  onChange={(e) => setPilesOverride(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  aria-label="จำนวนเสาเข็ม (แก้เองได้)"
                  className="w-full bg-transparent text-center font-bold tabular-nums text-lg leading-tight outline-none"
                />
                <div className="text-[10px] text-ink-3 leading-tight">
                  {pilesEdited
                    ? <button type="button" onClick={() => setPilesOverride("")} className="press text-amber-700 underline">↺ คืนที่ระบบคิด ({plan.piles})</button>
                    : "ต้น"}
                </div>
              </div>
              <div className="rounded-lg bg-gray-50 border border-gray-200 py-2">
                <div className="text-[10px] text-ink-3">คานรวม</div>
                <div className="font-bold tabular-nums text-lg leading-tight">{plan.beamLen.toFixed(1)}</div>
                <div className="text-[10px] text-ink-3">ม.</div>
              </div>
            </div>

            {plan.tooTight && (
              <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-xs text-amber-900">
                ด้านแคบกว่า 1 ม. — วางเข็มให้ห่างขั้นต่ำ 1 ม. ไม่ได้ ตรวจหน้างานก่อนใช้ราคานี้
              </div>
            )}

            {/* เข็มเดิม: จำนวนที่ระบบคิดคือ "ถ้าลงใหม่จะต้องใช้กี่ต้น" ไม่ใช่ของที่มีจริงหน้างาน */}
            {isExistingPile(pileKey) && (
              <div className="rounded-lg bg-sky-50 border border-sky-300 px-3 py-2 text-xs text-sky-900">
                ไม่คิดค่าตอกเข็ม — มีแต่ <b>ค่าตัดหัวเข็ม 2,000/ต้น</b> · ฟุตติ้ง/คาน/พื้น คิดเหมือนเดิม
                <span className="block mt-0.5 text-sky-800">
                  ระบบเดาจำนวนเข็มจากพื้นที่ให้ ({effectivePiles} ต้น) — <b>นับของจริงหน้างานแล้วแก้ช่อง “เสาเข็ม” ด้านบน</b>ได้เลย
                </span>
              </div>
            )}

            <button type="button" onClick={buildDraft}
              className="press w-full rounded-xl bg-brand text-white font-semibold py-2.5">
              สร้างรายการตั้งต้น
            </button>
            <p className="text-[11px] text-ink-3">
              เข็ม/ขุด/ฟุตติ้ง/คาน คิดจากผัง · ทราย/เทพื้น/กระเบื้อง เป็นค่าแนะนำตามพื้นที่ — แก้ทับได้ทุกช่อง
              <br />รายการที่พิมพ์เองไว้แล้วจะไม่ถูกลบ
            </p>
          </div>
        </div>
      </section>

      {/* ═══ 2. ลูกค้า ═══ */}
      <section className="card p-4">
        <h2 className="font-bold text-ink mb-3 flex items-center gap-2"><Icon name="users" size={18} /> ลูกค้า</h2>
        <div className="grid md:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-xs text-ink-3">ผูกงานในระบบ (เฉพาะงานที่ทำพื้นโดย JR)</span>
            <select value={jobId} onChange={(e) => pickJob(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="">— ไม่ผูก (ลูกค้านอกระบบ) —</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>{j.job_code} · {j.customer_name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">ชื่อลูกค้า *</span>
            <input value={cName} onChange={(e) => setCName(e.target.value)}
              placeholder="เช่น คุณพิทยารัตน์"
              className="w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block md:col-span-2">
            <span className="text-xs text-ink-3">ที่อยู่</span>
            <input value={cAddr} onChange={(e) => setCAddr(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">เบอร์โทร</span>
            <input value={cPhone} onChange={(e) => setCPhone(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block">
            <span className="text-xs text-ink-3">วันที่ออกเอกสาร</span>
            <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
        </div>
      </section>

      {/* ═══ 3. ใบเสนอ — แก้ตรงบนกระดาษได้เลย ═══ */}
      <section className="card p-4">
        <div className="mb-3">
          <h2 className="font-bold text-ink flex items-center gap-2 flex-wrap">
            <Icon name="clipboard" size={18} /> ใบเสนอราคา
            <span className="text-xs font-normal text-ink-3">
              {items.length} รายการ · คลิกที่ช่องไหนก็แก้ได้เลย — หน้านี้คือหน้าที่จะพิมพ์ออกมา
            </span>
          </h2>
          {/* แถบเพิ่มรายการ — ปุ่มลัด + แผงงานรื้อ อยู่โซนเดียวกัน (ชิดซ้าย ใต้หัวข้อ) */}
          <div className="mt-3 flex flex-col gap-2">
          {/* ปุ่มลัด — ต้องเลือกก่อนว่าจะลงหมวดไหน (เดิมต่อท้ายสุดเสมอ เลยไปโผล่ผิดหมวด) */}
          <div className="flex gap-1.5 flex-wrap items-center">
            {groups.length > 1 && (
              <label className="flex items-center gap-1 text-xs text-ink-3">
                ลงหมวด
                <select value={targetGroup} onChange={(e) => setAddTo(e.target.value)}
                  className="rounded-lg border border-gray-300 px-2 py-1 text-xs max-w-[190px]">
                  {groups.map((g) => (
                    <option key={g} value={g}>{g || "(ไม่มีหมวด)"}</option>
                  ))}
                </select>
              </label>
            )}
            {quickAdds(plan.area).map((qa: { label: string; item: Item }) => (
              <button key={qa.label} type="button" onClick={() => addItem(qa.item)}
                className="press rounded-full border border-gray-300 px-3 py-1 text-xs font-medium hover:border-brand hover:text-brand">
                + {qa.label}
              </button>
            ))}
          </div>

          {/* แผงเพิ่มงานรื้อ — ใส่ ตร.ม. แล้วคิดราคา (เรต×ช่วง + ขั้นต่ำ) อัตโนมัติ · ลงบนใบเป็น ตร.ม.×เรต แก้พื้นที่ต่อได้ */}
          <div className="flex items-end gap-2 flex-wrap rounded-xl border border-gray-200 bg-gray-50/60 px-3 py-2 w-fit">
            <label className="flex flex-col gap-0.5 text-xs text-ink-3">งานรื้อ
              <select value={demoKey} onChange={(e) => setDemoKey(e.target.value)}
                className="rounded-lg border border-gray-300 px-2 py-1 text-xs max-w-[210px]">
                {DEMO_WORKS.map((d: { key: string; label: string }) => (
                  <option key={d.key} value={d.key}>{d.label}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5 text-xs text-ink-3">พื้นที่ (ตร.ม.)
              <input type="number" inputMode="decimal" value={demoArea} onChange={(e) => setDemoArea(e.target.value)}
                placeholder="เช่น 12" className="w-24 rounded-lg border border-gray-300 px-2 py-1 text-xs" />
            </label>
            <div className="text-xs leading-tight min-w-[150px]">
              <div className="font-semibold text-brand-dark">{baht(num(demoCalc?.price))} บาท</div>
              <div className="text-ink-3" style={{ fontSize: 10 }}>
                {num(demoArea) > 0
                  ? `${num(demoArea)} × ${num(demoCalc?.rate).toLocaleString()}/ตร.ม.${demoCalc?.atMin ? " · ติดขั้นต่ำ" : ""}${demoCalc?.warn ? " · ⚠ เกิน 30 รีเช็ค" : ""}`
                  : `ยังไม่ใส่พื้นที่ → เหมาขั้นต่ำ ${baht(num(demoCalc?.min))}`}
              </div>
            </div>
            <button type="button" onClick={addDemo}
              className="press rounded-full border border-gray-300 px-3 py-1 text-xs font-medium hover:border-brand hover:text-brand">
              + เพิ่มงานรื้อ
            </button>
          </div>
          </div>
        </div>

        {/* กระดาษ A4 จริง — ขยาย/ย่อให้เต็มความกว้างจอเสมอ (เจ้าของ 11 พ.ย.69: "แผ่นเล็กมาก ขยายเต็มจอ") สัดส่วนเท่าของจริง พิมพ์ยังได้ 210mm */}
        <ScaledA4>
            <FloorQuoteSheet
              editable
              customer={{ name: cName, address: cAddr, phone: cPhone }}
              issueDate={issueDate}
              revLabel={rev > 0 ? ` (Rev${String(rev).padStart(2, "0")})` : ""}
              contractor={initial?.contractor ?? DEFAULT_CONTRACTOR}
              note={note}
              items={items}
              onItems={setItems}
              discount={Number(discount) || 0}
              onDiscount={setDiscount}
              onCustomer={(p) => { if (p.name !== undefined) setCName(p.name); if (p.address !== undefined) setCAddr(p.address); }}
              onNote={setNote}
            />
        </ScaledA4>
        <datalist id="floor-remarks"><option value="งานเพิ่ม" /></datalist>
      </section>


      {/* ═══ 4. หมายเหตุ + บันทึก ═══ */}
      <section className="card p-4 space-y-3">
        <label className="block">
          <span className="text-xs text-ink-3">หมายเหตุเพิ่มเติม (ขึ้นท้ายใบ ต่อจากหมายเหตุมาตรฐาน)</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <div className="flex gap-3 flex-wrap justify-between items-center">
          {/* ซ้าย = ออกไฟล์/เอกสารอื่น · ขวา = บันทึก (แยกกันชัด กันกดผิดปุ่ม) */}
          <div className="flex gap-2 flex-wrap">
            <Link href="/floor-works" className="press rounded-xl border border-gray-300 px-4 py-2.5 text-sm">ยกเลิก</Link>
            {mode === "edit" && (
              <>
                <a href={`/api/floor-quotations/${initial.id}/xlsx`}
                  className="press rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium">
                  เซฟเป็น Excel
                </a>
                <Link href={`/floor-works/${initial.id}/print?auto=1`} target="_blank"
                  className="press rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium">
                  พิมพ์ / PDF
                </Link>
                <Link href={`/floor-works/${initial.id}/installments`}
                  className="press rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium">
                  ใบเบิกงวด
                </Link>
              </>
            )}
          </div>
          {mode === "create" ? (
            <button type="button" onClick={() => save()} disabled={saving}
              className="press rounded-xl bg-brand text-white font-semibold px-8 py-2.5 disabled:opacity-50">
              {saving ? "กำลังบันทึก…" : "บันทึกใบเสนอ"}
            </button>
          ) : (
            <div className="flex gap-2 flex-wrap justify-end">
              <button type="button" onClick={() => save(false)} disabled={saving}
                className="press rounded-xl border-2 border-brand text-brand bg-white font-semibold px-5 py-2.5 disabled:opacity-50">
                {saving ? "กำลังบันทึก…" : rev > 0 ? `บันทึกทับ (rev${rev} เดิม)` : "บันทึกทับ (ไม่ขึ้น rev)"}
              </button>
              <button type="button" onClick={() => save(true)} disabled={saving}
                className="press rounded-xl bg-brand text-white font-semibold px-5 py-2.5 disabled:opacity-50">
                {saving ? "กำลังบันทึก…" : `บันทึกเป็น Rev ใหม่ (rev${rev + 1})`}
              </button>
            </div>
          )}
        </div>
        {mode === "edit" && (
          <div className="text-xs text-ink-3 text-right space-y-0.5">
            <p><b>บันทึกทับ</b> = เลข rev และชื่อไฟล์คงเดิม “{quoteFileName(cName, rev)}” (เหมาะกับแก้คำผิด/แก้เล็กน้อย)</p>
            <p><b>บันทึกเป็น Rev ใหม่</b> = ชื่อไฟล์จะเป็น “{quoteFileName(cName, rev + 1)}” (เหมาะกับแก้แล้วต้องส่งลูกค้าใหม่)</p>
          </div>
        )}
      </section>

      {/* แถบบันทึกลอยล่างจอ — ใบ A4 ยาว ถ้าไม่มีอันนี้ต้องเลื่อนสุดหน้าทุกครั้งกว่าจะเจอปุ่มเซฟ */}
      <div className="sticky bottom-3 z-20 flex justify-end pointer-events-none">
        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-2 max-w-full rounded-2xl border border-gray-200 bg-white/95 backdrop-blur px-4 py-2.5 shadow-lg">
          {/* ผลการบันทึกโชว์ที่แถบนี้ด้วย — เดิมโชว์แค่บนสุดของหน้า กดเซฟจากแถบล่างแล้วไม่เห็นอะไรเลย (เหมือนเซฟไม่ติด) */}
          {err ? (
            <span className="text-xs font-semibold text-red-700 max-w-[420px]">⚠ {err}</span>
          ) : savedMsg && !dirty ? (
            <span className="text-xs font-semibold text-emerald-700">✓ บันทึกแล้ว</span>
          ) : dirty ? (
            <span className="text-xs font-semibold text-amber-700">● ยังไม่บันทึก</span>
          ) : null}
          <span className="text-xs text-ink-3 hidden sm:block">
            {items.length} รายการ · ยอดสุทธิ {baht(netTotal(sumItems(items), discount))} บาท
          </span>
          {mode === "create" ? (
            <button type="button" onClick={() => save()} disabled={saving}
              className="press rounded-xl bg-brand text-white font-semibold px-6 py-2 disabled:opacity-50 whitespace-nowrap">
              {saving ? "กำลังบันทึก…" : "บันทึกใบเสนอ"}
            </button>
          ) : (
            <>
              <button type="button" onClick={() => save(false)} disabled={saving}
                title={"เลข rev และชื่อไฟล์คงเดิม"}
                className="press rounded-xl border-2 border-brand text-brand bg-white font-semibold px-4 py-2 disabled:opacity-50 whitespace-nowrap">
                {saving ? "กำลังบันทึก…" : "บันทึกทับ"}
              </button>
              <button type="button" onClick={() => save(true)} disabled={saving}
                title={"นับ rev เพิ่ม 1 · ชื่อไฟล์ต่อท้าย rev ใหม่"}
                className="press rounded-xl bg-brand text-white font-semibold px-4 py-2 disabled:opacity-50 whitespace-nowrap">
                {saving ? "กำลังบันทึก…" : `บันทึกเป็น Rev ใหม่ (rev${rev + 1})`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * ห่อกระดาษ A4 (กว้างคงที่ 210mm ≈ 794px) แล้ว scale ให้พอดีความกว้างที่มีเสมอ — จอใหญ่ขยายขึ้น จอเล็กย่อลง
 *   ใช้ transform เพื่อให้สัดส่วน/การตัดหน้าเหมือนพิมพ์จริง (ช่องแก้บนใบยังพิมพ์ได้ตามปกติ)
 *   ความสูง wrapper = สูงจริง × scale (ไม่งั้น transform ทิ้งที่ว่างใต้ใบ)
 */
function ScaledA4({ children }: { children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useEffect(() => {
    const o = outer.current, i = inner.current;
    if (!o || !i) return;
    const A4_PX = i.offsetWidth || 794;
    const update = () => {
      const w = o.clientWidth - 24; // หัก padding p-3 ซ้าย-ขวา
      const sc = w > 0 ? w / A4_PX : 1;
      setScale(sc);
      setHeight(i.offsetHeight * sc);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(o); ro.observe(i);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={outer} className="bg-gray-100 rounded-xl p-3 -mx-1 overflow-hidden" style={{ height: height != null ? height + 24 : undefined }}>
      <div ref={inner} className="origin-top-left" style={{ width: "210mm", transform: `scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}
