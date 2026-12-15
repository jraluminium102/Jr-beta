"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { Card } from "./ui";
import Icon from "./Icon";
import OptionAdder from "@/components/quotation/OptionAdder";
import { computeTotals, baht, sumDiscountLines, type DiscountLine } from "@/lib/money";
import DiscountLinesEditor from "@/components/quotation/DiscountLinesEditor";
import { allowLeave, useUnsavedWarning } from "@/lib/useUnsavedWarning";
import DateField from "@/components/ui/DateField";
import type { Customer } from "@/lib/types";
import { CONDITIONS_WORK, CONDITIONS_QUOTE, WORK_NOTE_PRESETS } from "@/app/(app)/quotations/[id]/print/quote-constants";

type ActiveJob = { id: string; job_code: string | null; current_stage: number; status: string; created_at: string };

// calc_recipe (0093) = สูตรคิดราคา 4.0 ต่อข้อ — passthrough ไม่แตะ (โหลดกลับเข้าเครื่องคิดได้)
type Item = { name: string; detail: string; qty: number; unit_price: number; category: string; product_id: string; group_label: string; calc_recipe?: unknown };
const blank = (): Item => ({ name: "", detail: "", qty: 1, unit_price: 0, category: "", product_id: "", group_label: "", calc_recipe: null });

type Hdr = { kind: string; name: string; tax_id: string; branch: string; postal_code: string; address: string; contact_person: string; phone: string };
const EMPTY_HDR: Hdr = { kind: "INDIVIDUAL", name: "", tax_id: "", branch: "สำนักงานใหญ่", postal_code: "", address: "", contact_person: "", phone: "" };

// "สร้างซ้ำ" (เจ้าของ 26 พ.ย.69) — ข้อมูลจากใบต้นทาง เตรียมโดย /quotations/new?copy=<id>
//   ใบใหม่ได้เลขใหม่ตอนบันทึก · ใบต้นทางไม่ถูกแตะ · เปลี่ยนลูกค้า/หัวบิลได้ก่อนบันทึก
export type QuotationCopySource = {
  id: number; code: string;
  customer_id: number | null; customer_name: string;
  header: Hdr;                       // หัวบิลของใบต้นทาง (ที่พิมพ์อยู่บนใบ)
  items: Item[];
  vat_rate: number; wht_rate: number;
  discounts: DiscountLine[];
  note: string;
  conditions_work: string[] | null;  // null = ใช้เงื่อนไขมาตรฐาน
  conditions_quote: string[] | null;
};

export default function QuotationForm({ customers, copyFrom = null }: { customers: Pick<Customer, "id" | "name" | "job" | "address">[]; copyFrom?: QuotationCopySource | null }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const manualMode = searchParams?.get("manual") === "1";
  // ไม่ default เป็นลูกค้าคนแรก — กันผูกผิดคนเงียบ ๆ (ต้องเลือก/ดึงจากเครื่องคิดราคาเสมอ)
  const [customerId, setCustomerId] = useState<number | "">("");
  // ลูกค้านอกระบบ: เลือกจากทะเบียน หรือ พิมพ์ชื่อใหม่ (สร้างเข้าระบบตอนบันทึก) — เจ้าของสั่ง 22 ส.ค.69
  const [custMode, setCustMode] = useState<"existing" | "new">("existing");
  const [newCust, setNewCust] = useState({ name: "", job: "", phone: "", address: "", tax_id: "" });
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [items, setItems] = useState<Item[]>([blank()]);
  const [vat, setVat] = useState(7);
  const [discounts, setDiscounts] = useState<DiscountLine[]>([]); // ส่วนลดหลายรายการ (0105)
  const [wht, setWht] = useState(0);
  const [note, setNote] = useState("");
  // เงื่อนไขท้ายใบ (แก้ได้ต่อใบ) — เริ่มจากค่ามาตรฐาน · ส่งเฉพาะเมื่อแก้ (null = ใช้มาตรฐาน)
  const [condWork, setCondWork] = useState<string[]>([...CONDITIONS_WORK]);
  const [condQuote, setCondQuote] = useState<string[]>([...CONDITIONS_QUOTE]);
  const [condEdited, setCondEdited] = useState(false);
  const [condOpen, setCondOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // กันกดบันทึกซ้ำ (เจ้าของ 26 ต.ค.69 "กดบันทึกซ้ำ ละจะเซฟซ้ำทำไม" — QT2569100080/0081 ใบเดียวกัน 2 ใบ)
  //   ① ล็อกทันทีที่กด (state busy ยังไม่ทันอัปเดตตอนดับเบิลคลิก) ② บันทึกสำเร็จแล้วไม่ปลดล็อก จนกว่าจะเปลี่ยนหน้า
  const submitLock = useRef(false);
  // หน้าต่างเลือกเมื่องานที่เลือกมีใบเสนออยู่แล้ว (1 งาน = 1 ใบเสนอ · 16 ต.ค.69) — resolve = ทางที่เลือก
  type JobChoice = { message: string; canReplace: number | null; existing: { id: number; code: string; has_bill: boolean }[] };
  const [jobChoice, setJobChoice] = useState<null | (JobChoice & { resolve: (v: "replace" | "new" | "cancel") => void })>(null);
  const askJobChoice = (c: JobChoice) => new Promise<"replace" | "new" | "cancel">((resolve) => setJobChoice({ ...c, resolve }));
  const [err, setErr] = useState("");
  const [activeJobs, setActiveJobs] = useState<ActiveJob[]>([]);
  const [activeJobsLoading, setActiveJobsLoading] = useState(false);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [bridgeJobId, setBridgeJobId] = useState<string>(""); // งานที่มาจากเช็คลิสต์ → preselect หลังโหลดงานลูกค้า
  // (0069) นามออกบิล ของลูกค้าที่เลือก
  type BProf = { id: number; bill_name: string; kind: string; branch: string; is_default: boolean; tax_id?: string; address?: string; postal_code?: string; contact_person?: string; phone?: string };
  const [billingProfiles, setBillingProfiles] = useState<BProf[]>([]);
  const [billingProfileId, setBillingProfileId] = useState<number | "">("");
  // หัวบิล (ออกในนาม) — autofill จากนามออกบิลที่เลือก (ซึ่งมาจากคิวได้) · แก้ได้แบบเดียวกับใบวางบิล
  const [hdr, setHdr] = useState<Hdr>(EMPTY_HDR);
  const [hdrOpen, setHdrOpen] = useState(false);
  // สร้างซ้ำ: หัวบิลของใบต้นทาง — ใช้ตราบที่ยังเป็นลูกค้าคนเดิมและยังไม่ได้เลือกนามออกบิลอื่น (เลือกนามอื่น/เปลี่ยนลูกค้า = ใช้ของใหม่)
  const [copyHdr, setCopyHdr] = useState<Hdr | null>(copyFrom ? copyFrom.header : null);
  // ผู้ใช้พิมพ์แก้หัวบิลเองแล้ว → ห้ามเอาหัวบิลของใบต้นทางมาทับตอนรายการนามออกบิลโหลดเสร็จทีหลัง (เน็ตช้า = พิมพ์ไปแล้วหาย)
  const hdrTouched = useRef(false);
  const editHdr = (p: Partial<Hdr>) => { hdrTouched.current = true; setHdr((h) => ({ ...h, ...p })); };
  const copyCustomerOk = !!copyFrom && copyFrom.customer_id != null && customers.some((c) => c.id === copyFrom.customer_id);
  const [calcCustomer, setCalcCustomer] = useState("");
  const [calcMatched, setCalcMatched] = useState(false); // preselect ให้แล้ว (จาก calc)
  const [calcExact, setCalcExact] = useState(false); // มั่นใจ (customer_id ตรง/ชื่อตรงเป๊ะรายเดียว) → เขียว; เดา → เหลือง

  type AgentResult = { agentName: string; passed: boolean; issues: string[]; suggestions: string[]; rawOutput: string };
  type AiReview = { agents: AgentResult[]; verdict: "APPROVE" | "NEEDS_REVISION" | "REJECT" };
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<AiReview | null>(null);
  const [aiErr, setAiErr] = useState("");
  const [fromCalc, setFromCalc] = useState(false); // มาจากเครื่องคิดราคา → โชว์ปุ่มย้อนกลับไปแก้

  // รับรายการจากเครื่องคิดราคา (สะพาน) ตอน mount
  useEffect(() => {
    // สร้างซ้ำจากใบเดิม → เติมฟอร์มจากใบต้นทาง · เคลียร์สะพานเครื่องคิดราคาที่ค้าง กันรายการอื่นมาปน
    if (copyFrom) {
      try { sessionStorage.removeItem("jr_quote_items"); localStorage.removeItem("jr_quote_bridge"); } catch { /* ignore */ }
      if (copyFrom.items.length) setItems(copyFrom.items.map((it) => ({ ...it })));
      setDiscounts(copyFrom.discounts.map((d) => ({ ...d })));
      setVat(copyFrom.vat_rate);
      setWht(copyFrom.wht_rate);
      setNote(copyFrom.note);
      if (copyFrom.conditions_work || copyFrom.conditions_quote) {
        if (copyFrom.conditions_work) setCondWork([...copyFrom.conditions_work]);
        if (copyFrom.conditions_quote) setCondQuote([...copyFrom.conditions_quote]);
        setCondEdited(true);
      }
      if (copyCustomerOk) setCustomerId(copyFrom.customer_id as number);
      setHdrOpen(true);   // เปิดช่องหัวบิลไว้เลย — เจ้าของ: "ที่สำคัญ ต้องเปลี่ยนหัวบิลได้ด้วย"
      return;
    }
    // เปิดจากปุ่ม "พิมพ์ใบเสนอเอง" (manual=1) → เริ่มใหม่ล้วน · เคลียร์สะพานเก่าทิ้ง กันรายการ calc ค้างเด้งเข้ามา
    if (manualMode) {
      try { sessionStorage.removeItem("jr_quote_items"); localStorage.removeItem("jr_quote_bridge"); } catch { /* ignore */ }
      return;
    }
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem("jr_quote_items") ?? localStorage.getItem("jr_quote_bridge");
    } catch {
      raw = null;
    }
    if (!raw) return;
    try {
      const payload = JSON.parse(raw) as { items?: Array<{ name?: string; detail?: string; qty?: number; unit_price?: number; category?: string; product_id?: string; group_label?: string; calc_recipe?: unknown }>; customer?: string; customer_id?: number | null; job_id?: string; discounts?: DiscountLine[] };
      if (payload.job_id) setBridgeJobId(String(payload.job_id));
      if (Array.isArray(payload.discounts) && payload.discounts.length) setDiscounts(payload.discounts); // ส่วนลดจากเครื่องคิด (0105)
      // VAT / หัก ณ ที่จ่าย จากหน้าคิดราคา (30 ต.ค.69) — ไม่ส่งมา = ค่าตั้งต้นเดิม (7% / ไม่หัก)
      {
        const px = payload as unknown as { vat_rate?: unknown; wht_rate?: unknown };
        if (px.vat_rate != null && Number.isFinite(Number(px.vat_rate))) setVat(Number(px.vat_rate));
        if (px.wht_rate != null && Number.isFinite(Number(px.wht_rate))) setWht(Number(px.wht_rate));
      }
      const bridged = (payload.items ?? [])
        .filter((it) => it && (it.name || it.unit_price))
        .map<Item>((it) => ({
          name: String(it.name ?? ""),
          detail: String(it.detail ?? ""),
          qty: Number(it.qty) || 1,
          unit_price: Number(it.unit_price) || 0,
          category: String(it.category ?? ""),     // หมวดสินค้าจากเครื่องคิดราคา → สถิติ (0046)
          product_id: String(it.product_id ?? ""),
          group_label: String(it.group_label ?? ""),
          calc_recipe: it.calc_recipe ?? null,     // สูตรคิดราคา 4.0 (0093) — เก็บลงใบ
        }));
      if (bridged.length) { setItems(bridged); setFromCalc(true); }
      // ลูกค้าจากเครื่องคิดราคา: ใช้ customer_id (เลือกจากทะเบียนแล้ว) ก่อน — แม่นยำสุด
      const cidFromCalc =
        payload.customer_id != null && customers.some((c) => c.id === Number(payload.customer_id))
          ? Number(payload.customer_id)
          : null;
      if (cidFromCalc != null) {
        // เลือกจากทะเบียนในหน้าคิดราคาแล้ว → มั่นใจ (เขียว)
        setCustomerId(cidFromCalc);
        setCalcMatched(true);
        setCalcExact(true);
        setCalcCustomer(customers.find((c) => c.id === cidFromCalc)?.name ?? String(payload.customer ?? ""));
      } else if (payload.customer) {
        // ไม่ได้เลือกจากทะเบียน → จับคู่จากชื่อ (แยกระดับความมั่นใจ กัน match ผิดเงียบ)
        const name = String(payload.customer);
        setCalcCustomer(name);
        const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
        const target = norm(name);
        if (target) {
          const exact = customers.filter((c) => norm(c.name) === target);
          if (exact.length === 1) {
            setCustomerId(exact[0].id); // ชื่อตรงเป๊ะรายเดียว → มั่นใจ (เขียว)
            setCalcMatched(true);
            setCalcExact(true);
          }
          // exact 0 (ชื่อไม่ตรงเป๊ะ) → ไม่เดา/ไม่ preselect ลูกค้าเด็ดขาด
          // (กันผูกผิดคนเงียบ โดยเฉพาะจากเครื่องคิดราคา "เต็มจอ" ที่ส่งมาแต่ชื่อพิมพ์มือ)
          // ปล่อย customerId ว่าง + calcMatched=false → โชว์แถบเตือนแดงให้เลือกเอง
          // exact >1 (ชื่อซ้ำเป๊ะหลายราย) → ไม่ preselect ให้เลือกเอง
        }
      }
    } catch {
      /* ignore malformed payload */
    } finally {
      try {
        sessionStorage.removeItem("jr_quote_items");
        localStorage.removeItem("jr_quote_bridge");
      } catch {
        /* ignore */
      }
    }
  }, []);

  // fetch งาน active ของลูกค้าเมื่อ customerId เปลี่ยน
  useEffect(() => {
    setActiveJobs([]);
    setSelectedJobId("");
    if (!customerId) return;
    let cancelled = false;
    setActiveJobsLoading(true);
    fetch(`/api/jobs/by-customer?customer_id=${customerId}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const jobs: ActiveJob[] = Array.isArray(json?.data) ? json.data : [];
        setActiveJobs(jobs);
        // งานจากเช็คลิสต์ (bridgeJobId) → เลือกงานนั้นให้ · ไม่งั้น "เว้นว่าง = สร้างงานใหม่"
        //   ⚠ ห้าม auto-เลือกงานเดิมแม้มีงานเดียว (เจ้าของสั่ง 24 ส.ค.69: หลายออเดอร์ชื่อซ้ำ อย่าไปรวม)
        const bridged = bridgeJobId && jobs.find((j) => j.id === bridgeJobId);
        setSelectedJobId(bridged ? bridgeJobId : "");
      })
      .catch(() => { if (!cancelled) setActiveJobs([]); })
      .finally(() => { if (!cancelled) setActiveJobsLoading(false); });
    return () => { cancelled = true; };
  }, [customerId]);

  // (0069) โหลดนามออกบิลของลูกค้า → default = นามหลัก
  useEffect(() => {
    setBillingProfiles([]); setBillingProfileId("");
    if (!customerId) return;
    let cancelled = false;
    fetch(`/api/billing-profiles?customer_id=${customerId}`)
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        const ps: BProf[] = Array.isArray(json?.data) ? json.data : [];
        setBillingProfiles(ps);
        const def = ps.find((p) => p.is_default) ?? ps[0];
        setBillingProfileId(def ? def.id : "");
      })
      .catch(() => { if (!cancelled) setBillingProfiles([]); });
    return () => { cancelled = true; };
  }, [customerId]);

  // autofill หัวบิลจากนามออกบิลที่เลือก (นามหลัก/บริษัทที่มาจากคิว จะเด้งเข้าฟอร์มให้เลย)
  useEffect(() => {
    // สร้างซ้ำ + ยังเป็นลูกค้าของใบต้นทาง → หัวบิลตามใบต้นทาง (ไม่ใช่นามหลักในทะเบียน ซึ่งอาจต่างจากที่พิมพ์บนใบเดิม)
    if (copyHdr && copyFrom && customerId !== "" && customerId === copyFrom.customer_id) { if (!hdrTouched.current) setHdr({ ...copyHdr }); return; }
    const p = billingProfiles.find((x) => x.id === billingProfileId);
    if (!p) { setHdr(EMPTY_HDR); return; }
    setHdr({
      kind: p.kind === "COMPANY" ? "COMPANY" : "INDIVIDUAL",
      name: p.bill_name ?? "", tax_id: p.tax_id ?? "",
      branch: p.branch || "สำนักงานใหญ่", postal_code: p.postal_code ?? "",
      address: p.address ?? "", contact_person: p.contact_person ?? "", phone: p.phone ?? "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingProfileId, billingProfiles, copyHdr]);

  // สลับ เลือกจากทะเบียน ↔ พิมพ์ชื่อใหม่: ลูกค้าใหม่ต้องไม่พกหัวบิลของลูกค้าที่เลือกไว้ก่อนหน้า (ไม่งั้นหัวเอกสารเป็นชื่อคนเก่า)
  function switchCustMode(m: "existing" | "new") {
    if (m === custMode) return;
    hdrTouched.current = false;
    setCustMode(m);
    if (m === "new") { setHdr(EMPTY_HDR); return; }
    if (copyHdr && copyFrom && customerId !== "" && customerId === copyFrom.customer_id) { setHdr({ ...copyHdr }); return; }
    const p = billingProfiles.find((x) => x.id === billingProfileId);
    setHdr(p ? {
      kind: p.kind === "COMPANY" ? "COMPANY" : "INDIVIDUAL",
      name: p.bill_name ?? "", tax_id: p.tax_id ?? "",
      branch: p.branch || "สำนักงานใหญ่", postal_code: p.postal_code ?? "",
      address: p.address ?? "", contact_person: p.contact_person ?? "", phone: p.phone ?? "",
    } : EMPTY_HDR);
  }

  // เตือนก่อนปิดแท็บ/ออกจากหน้า (เจ้าของสั่ง 15 ธ.ค.69) — พิมพ์อะไรไปแล้ว / รายการมาจากเครื่องคิดราคา (ปิด = หาย) / เพิ่ม-ลบ-สลับรายการ
  //   เปิดดูเฉย ๆ ไม่เตือน · บันทึกสำเร็จแล้วไม่เตือน
  const [touched, setTouched] = useState(false);
  const [saved, setSaved] = useState(false);
  const itemsChanged = JSON.stringify(items) !== JSON.stringify(copyFrom?.items.length ? copyFrom.items : [blank()]);
  const unsaved = !saved && (touched || itemsChanged);
  useUnsavedWarning(unsaved, unsaved);

  // ยอดพรีวิวต้องนับแถวชุดเดียวกับตอนบันทึก (ชื่อ + จำนวน > 0) — 30 ต.ค.69 นักบัญชีตรวจ: เดิมพรีวิวนับแถวไม่มีชื่อด้วย แต่ตอนบันทึกตัดทิ้ง → ยอดที่บันทึกต่ำกว่าที่เห็น
  const validItems = useMemo(() => items.filter((i) => i.name.trim() && Number(i.qty) > 0), [items]);
  const subtotalRaw = useMemo(() => validItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unit_price) || 0), 0), [validItems]);
  const discountTotal = useMemo(() => sumDiscountLines(subtotalRaw, discounts), [subtotalRaw, discounts]);
  const t = useMemo(() => computeTotals({ items: validItems, vat_rate: vat, discount_pct: 0, discount_amt: discountTotal, wht_rate: wht }), [validItems, vat, discountTotal, wht]);

  const setItem = (i: number, k: keyof Item, v: string | number) =>
    setItems(items.map((it, idx) => (idx === i ? { ...it, [k]: v } : it)));

  // จัดลำดับรายการ (เลื่อนขึ้น/ลง) — sort_order ตอนบันทึกใช้ลำดับ array นี้
  const moveItem = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const arr = [...items];
    [arr[i], arr[j]] = [arr[j], arr[i]];
    setItems(arr);
  };

  // Export Excel (CSV · UTF-8 BOM เปิดใน Excel ได้ ไม่ต้องมีไลบรารี)
  function exportCsv() {
    const rows: string[][] = [["#", "รายการ", "รายละเอียด", "จำนวน", "ราคา/หน่วย", "รวม"]];
    items.filter((i) => i.name.trim()).forEach((it, idx) =>
      rows.push([String(idx + 1), it.name, it.detail.replace(/\n/g, " · "), String(it.qty), String(it.unit_price), String((Number(it.qty) || 0) * (Number(it.unit_price) || 0))]));
    rows.push([]);
    rows.push(["", "", "", "", "ยอดก่อนภาษี", String(t.subtotal)]);
    if (t.discount_amt > 0) {
      const withAmt = discounts.filter((d) => (Number(d.amt) || 0) > 0);
      if (withAmt.length > 1) withAmt.forEach((d) => rows.push(["", "", "", "", `ส่วนลด${(d.label ?? "").trim() ? ` (${(d.label ?? "").trim()})` : ""}`, String(-(Number(d.amt) || 0))]));
      else rows.push(["", "", "", "", `ส่วนลด${t.subtotal > 0 ? ` ${Math.round((t.discount_amt / t.subtotal) * 100)}%` : ""}`, String(-t.discount_amt)]);
    }
    rows.push(["", "", "", "", `VAT ${vat}%`, String(t.vat_amt)]);
    rows.push(["", "", "", "", "ยอดรวมสุทธิ", String(t.total)]);
    if (t.wht_amt > 0) { rows.push(["", "", "", "", `หัก ณ ที่จ่าย ${wht}%`, String(-t.wht_amt)]); rows.push(["", "", "", "", "ยอดรับสุทธิ", String(t.net)]); }
    const csv = "﻿" + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `ใบเสนอราคา_${issueDate}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  async function aiVerify() {
    setAiErr(""); setAiResult(null);
    const valid = items.filter((i) => i.name.trim() && Number(i.qty) > 0);
    if (valid.length === 0) { setAiErr("ต้องมีรายการอย่างน้อย 1 บรรทัดก่อนตรวจ"); return; }
    setAiBusy(true);
    try {
      const res = await fetch("/api/ai/verify-quotation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customer_id: customerId, issue_date: issueDate, items: valid, vat_rate: vat, discount_pct: t.subtotal > 0 ? Math.round((t.discount_amt / t.subtotal) * 100) : 0, wht_rate: wht, note }),
      });
      const json = await res.json();
      if (!res.ok) { setAiErr(json.error ?? "ตรวจไม่สำเร็จ"); return; }
      setAiResult(json.data as AiReview);
    } catch {
      setAiErr("เชื่อมต่อ AI ไม่สำเร็จ");
    } finally {
      setAiBusy(false);
    }
  }

  async function submit() {
    if (submitLock.current) return;
    setErr("");
    if (custMode === "new") {
      if (!newCust.name.trim()) { setErr("กรอกชื่อลูกค้าใหม่ก่อน (ช่องบนสุด) แล้วกดบันทึกอีกครั้ง"); return; }
    } else {
      if (!customerId) { setErr("ต้องเลือกลูกค้าก่อน (ช่องบนสุด) แล้วกดบันทึกอีกครั้ง"); return; }
      if (activeJobsLoading) { setErr("กำลังโหลดรายการงานของลูกค้า รอสักครู่แล้วกดอีกครั้ง"); return; }
      // เว้นว่าง = สร้างงานใหม่ (ไม่รวมงานเดิม) = ค่าเริ่มต้นที่ถูกต้อง — ไม่บล็อกอีกต่อไป
    }
    const valid = items.filter((i) => i.name.trim() && Number(i.qty) > 0);
    if (valid.length === 0) { setErr("ต้องมีรายการอย่างน้อย 1 บรรทัด (ระบุชื่อ + จำนวน)"); return; }
    submitLock.current = true;
    setBusy(true);
    let done = false;
    // opt.replaceId = ใบนี้แทนใบเดิม (ยกเลิกใบเดิม) · opt.detachJob = แยกเป็นออเดอร์ใหม่ (ไม่ผูกงานเดิม → วางบิลแล้วได้งานใหม่)
    async function post(opt: { replaceId?: number; detachJob?: boolean } = {}) {
      return fetch("/api/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(custMode === "new"
            ? { new_customer: { name: newCust.name.trim(), job: newCust.job.trim(), phone: newCust.phone.trim(), address: newCust.address.trim(), tax_id: newCust.tax_id.trim() } }
            : {
                customer_id: customerId,
                ...(selectedJobId && !opt.detachJob ? { job_id: selectedJobId } : {}),
                ...(opt.detachJob ? { new_order: true } : {}),   // เลือก "ออเดอร์ใหม่" เอง → เซิร์ฟเวอร์ห้ามผูกงานคิวประเมินให้อัตโนมัติ
                ...(opt.replaceId ? { replace_quotation_id: opt.replaceId } : {}),
                ...(billingProfileId ? { billing_profile_id: billingProfileId } : {}),
              }),
          issue_date: issueDate,
          items: valid,
          vat_rate: vat,
          discount_amt: t.discount_amt,       // ยอดรวมส่วนลด (บาท) เป็นตัวตั้ง
          discounts,                          // breakdown หลายรายการ (0105)
          discount_label: discounts.length === 1 ? (discounts[0].label ?? "").trim() : "",
          wht_rate: wht,
          note,
          ...(hdr.name.trim() ? { header_override: hdr } : {}),
          ...(copyFrom ? { copy_of: copyFrom.id } : {}),   // สร้างซ้ำ — เซิร์ฟเวอร์ไม่นับใบต้นทางเป็น "กดบันทึกซ้ำ"
          ...(condEdited ? {
            conditions_work: condWork.map((s) => s.trim()).filter(Boolean),
            conditions_quote: condQuote.map((s) => s.trim()).filter(Boolean),
          } : {}),
        }),
      });
    }
    try {
      let res = await post();
      let json = await res.json().catch(() => ({}));
      // งานที่เลือกมีใบเสนออยู่แล้ว → ให้เลือก (แทนใบเดิม / แยกออเดอร์ใหม่ / ยกเลิก) · ไม่มีทางผูกซ้อนอีกแล้ว
      if (res.status === 409 && json?.needs_choice) {
        const canReplace = copyFrom && Number(json.can_replace) === copyFrom.id ? null : (json.can_replace ?? null);
        const pick = await askJobChoice({ message: String(json.error ?? ""), canReplace, existing: json.existing ?? [] });
        if (pick === "cancel") { setBusy(false); return; }
        res = await post(pick === "replace" ? { replaceId: Number(json.can_replace) } : { detachJob: true });
        json = await res.json().catch(() => ({}));
        if (pick === "new") setSelectedJobId("");
      }
      if (!res.ok) { setErr(json.error ?? `บันทึกไม่สำเร็จ (${res.status}) — ลองอีกครั้ง`); return; }
      if (!json?.data?.id) { setErr("บันทึกแล้วแต่ไม่ได้รหัสกลับ — เปิดหน้าใบเสนอราคาเพื่อตรวจสอบ"); return; }
      done = true;
      setSaved(true); allowLeave();
      // server ตอบ duplicate = ใบเดียวกันถูกบันทึกไปแล้วภายใน 2 นาที (กดซ้ำ/2 แท็บ) → เปิดใบเดิม + บอกให้รู้ (QA 30 ต.ค.69: เดิมเด้งเงียบ ๆ)
      router.push(`/quotations/${json.data.id}${json.data.duplicate ? "?dup=1" : ""}`);
    } catch {
      // เน็ตสะดุด/หลุด → ไม่ปล่อยปุ่มค้าง ต้องแจ้งให้กดใหม่ได้
      setErr("เชื่อมต่อไม่สำเร็จ (เน็ตสะดุด?) — ตรวจอินเทอร์เน็ตแล้วกดบันทึกอีกครั้ง");
    } finally {
      // บันทึกสำเร็จ = คงปุ่มล็อกไว้ระหว่างเปลี่ยนหน้า (เดิมปลดล็อกทันที → หน้ายังค้าง กดซ้ำได้ใบที่ 2)
      if (!done) { submitLock.current = false; setBusy(false); }
    }
  }

  return (
    <div className="space-y-5" onChangeCapture={() => setTouched(true)}>
      {/* portal ไป body — กันบรรพบุรุษที่มี backdrop-filter/transform ทำให้ fixed อิงกล่องแทนจอ */}
      {jobChoice && createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl text-ink" role="dialog" aria-modal="true">
            <div className="font-bold text-[16px] mb-1">งานนี้มีใบเสนอราคาอยู่แล้ว</div>
            <div className="text-[13px] text-ink-2 mb-3 leading-relaxed">{jobChoice.message}</div>
            {jobChoice.existing.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-1.5">
                {jobChoice.existing.map((q) => (
                  <span key={q.id} className="text-[12px] rounded-lg px-2 py-1 bg-gray-100 tabular-nums">
                    {q.code}{q.has_bill ? " · 💰 มีบิลแล้ว" : ""}
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => { jobChoice.resolve("new"); setJobChoice(null); }}
                className="press rounded-xl px-4 py-3 text-sm font-bold bg-brand text-white text-left min-h-[44px]">
                🆕 เป็นออเดอร์ใหม่ — แยกงานใหม่
                <span className="block text-[11px] font-normal opacity-85">ลูกค้าสั่งของเพิ่มอีกชุด · ใบเดิมยังอยู่ครบ · วางบิลแล้วได้งานใหม่ของตัวเอง</span>
              </button>
              {jobChoice.canReplace != null && (
                <button type="button" onClick={() => { jobChoice.resolve("replace"); setJobChoice(null); }}
                  className="press rounded-xl px-4 py-3 text-sm font-bold border border-gray-300 text-left min-h-[44px]">
                  🔁 ใบนี้แทนใบเดิม {jobChoice.existing.find((q) => q.id === jobChoice.canReplace)?.code ?? ""}
                  <span className="block text-[11px] font-normal text-ink-3">ออเดอร์เดียวกัน เสนอราคาใหม่ · ใบเดิมจะถูกยกเลิก (ยังไม่มีบิล)</span>
                </button>
              )}
              <button type="button" onClick={() => { jobChoice.resolve("cancel"); setJobChoice(null); }}
                className="press rounded-xl px-4 py-2.5 text-sm text-ink-3 min-h-[44px]">ยกเลิก (ยังไม่บันทึก)</button>
            </div>
            <div className="mt-3 text-[11px] text-ink-3">จะแก้ราคาใบเดิมที่มีบิลแล้ว ให้เข้าใบเดิมแล้วกด Rev แทน</div>
          </div>
        </div>,
        document.body,
      )}
      <h1 className="text-xl font-bold text-brand-dark flex items-center gap-2.5">
        <span className="text-white rounded-xl w-9 h-9 inline-flex items-center justify-center bg-brand shadow-brand">
          <Icon name="file" size={18} />
        </span>
        สร้างใบเสนอราคา {copyFrom ? `(สร้างซ้ำจาก ${copyFrom.code})` : fromCalc ? "(จากเครื่องคิดราคา)" : "(พิมพ์เอง / นอกระบบ)"}
        <span className="text-xs font-normal text-ink-3">{copyFrom ? "(ก๊อปรายการ+ราคา+หัวบิลมาจากใบเดิม · ได้เลขใหม่เมื่อบันทึก)" : fromCalc ? "(รายการ+ราคา+ลูกค้า ดึงมาจากเครื่องคิดราคา · รหัสออกอัตโนมัติเมื่อบันทึก)" : "(พิมพ์รายการเอง · เลย์เอาท์เหมือนใบเสนอปกติ · รหัสออกอัตโนมัติเมื่อบันทึก)"}</span>
      </h1>

      {copyFrom && (
        <div className="rounded-xl px-4 py-3 bg-sky-50 border border-sky-200 text-sm text-sky-900 space-y-1">
          <div><b>สร้างซ้ำจาก {copyFrom.code}</b>{copyFrom.customer_name ? ` (${copyFrom.customer_name})` : ""} — เป็นใบใหม่ ได้เลขใหม่ตอนกดบันทึก · ใบเดิมไม่ถูกแก้</div>
          <div className="text-[13px]">เปลี่ยนลูกค้าได้ที่ช่องแรก · เปลี่ยนหัวบิล (ออกในนามใคร ที่อยู่ เลขผู้เสียภาษี) ได้ที่ช่อง “แก้หัวบิล” ด้านล่าง · รายการ ราคา ส่วนลด แก้ได้ตามปกติ</div>
          {!copyCustomerOk && (
            <div className="text-[13px] text-amber-800 font-semibold">ลูกค้าของใบเดิมไม่อยู่ในทะเบียนที่ใช้งานแล้ว — เลือกลูกค้าใหม่ หรือกด “พิมพ์ชื่อใหม่” ก่อนบันทึก</div>
          )}
        </div>
      )}

      {fromCalc && (
        <button type="button" onClick={() => { allowLeave(); router.push("/calculator40?restore=1"); }}
          className="press inline-flex items-center gap-1.5 glass-soft rounded-xl px-4 py-2 text-sm font-semibold text-brand-dark">
          <Icon name="arrowLeft" size={16} /> กลับไปแก้ในเครื่องคิดราคา
        </button>
      )}

      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <Card className="p-5">
            {/* เลือกลูกค้า: จากทะเบียน หรือ พิมพ์ชื่อใหม่ (นอกระบบ → สร้างเข้าระบบตอนบันทึก) */}
            <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 text-sm mb-3">
              {(["existing", "new"] as const).map((m) => (
                <button key={m} type="button" onClick={() => switchCustMode(m)}
                  className={`px-3 py-1.5 ${custMode === m ? "bg-brand text-white" : "text-ink-2"}`}>
                  {m === "existing" ? "เลือกจากทะเบียน" : "พิมพ์ชื่อใหม่ (นอกระบบ)"}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              {custMode === "existing" ? (
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">ลูกค้า / งาน *</span>
                  <select value={customerId} onChange={(e) => { hdrTouched.current = false; setCustomerId(e.target.value ? Number(e.target.value) : ""); }}
                    className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none">
                    <option value="">— เลือกลูกค้า —</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} · {c.job}{c.address ? ` — 📍${c.address.slice(0, 40)}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">ชื่อลูกค้าใหม่ *</span>
                  <input value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
                    placeholder="ชื่อลูกค้า (จะบันทึกเข้าทะเบียนให้อัตโนมัติ)"
                    className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none" />
                </label>
              )}
              <label className="block">
                <span className="text-xs font-medium text-ink-3">วันที่</span>
                <DateField value={issueDate} onChange={(iso) => setIssueDate(iso)} className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none" aria-label="วันที่" />
              </label>
            </div>
            {custMode === "new" && (
              <div className="grid grid-cols-2 gap-3 text-sm mt-3">
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">งาน / รายละเอียด</span>
                  <input value={newCust.job} onChange={(e) => setNewCust({ ...newCust, job: e.target.value })}
                    placeholder="เช่น บ้านคุณสมชาย" className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none" />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-ink-3">เบอร์โทร</span>
                  <input value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
                    placeholder="(ไม่บังคับ)" className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none" />
                </label>
                <label className="block col-span-2">
                  <span className="text-xs font-medium text-ink-3">ที่อยู่</span>
                  <input value={newCust.address} onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
                    placeholder="(ไม่บังคับ · ใช้ขึ้นหัวเอกสาร)" className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none" />
                </label>
                <p className="col-span-2 text-[11px] text-ink-3">ลูกค้าใหม่จะถูกบันทึกเข้าทะเบียนให้อัตโนมัติ · ปรับหัวเอกสาร/นิติบุคคลได้ที่ "แก้หัวบิล" ด้านล่าง</p>
              </div>
            )}
            {custMode === "existing" && customers.length === 0 && (
              <p className="text-sm text-amber-700 mt-2">ยังไม่มีลูกค้า — สลับไป "พิมพ์ชื่อใหม่" หรือเพิ่มที่เมนู "ทะเบียนลูกค้า" ก่อน</p>
            )}
            {/* (0069) เลือกนามออกบิล — หัวเอกสารจะเป็นนามนี้ · แก้/เพิ่มนามได้ที่ทะเบียนลูกค้า */}
            {customerId !== "" && billingProfiles.length > 0 && (
              <label className="block mt-3">
                <span className="text-xs font-medium text-ink-3">ออกเอกสารในนาม</span>
                <select value={billingProfileId} onChange={(e) => { hdrTouched.current = false; setCopyHdr(null); setBillingProfileId(e.target.value ? Number(e.target.value) : ""); }}
                  className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none">
                  {billingProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.bill_name} {p.kind === "COMPANY" ? `(นิติบุคคล${p.branch ? " · " + p.branch : ""})` : "(บุคคล)"}{p.is_default ? " · นามหลัก" : ""}
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-ink-3 mt-1 block">หัวเอกสารจะเป็นนามนี้ · เพิ่ม/แก้นามได้ที่ทะเบียนลูกค้า</span>
              </label>
            )}

            {/* แก้หัวบิลตรงนี้ (ออกในนามนิติบุคคล) — autofill จากนามออกบิลที่เลือก (ข้อมูลบริษัทจากคิวเด้งเข้าให้) · แก้ได้เฉพาะใบนี้ */}
            {(customerId !== "" || custMode === "new") && (
              <div className="mt-3">
                <button type="button" onClick={() => setHdrOpen((v) => !v)} className="press text-sm font-semibold text-brand-dark inline-flex items-center gap-1.5">
                  <Icon name="pencil" size={14} /> แก้หัวบิล / ออกในนามบริษัท {hdrOpen ? "▲" : "▼"}
                  {hdr.kind === "COMPANY" && <span className="text-[11px] font-normal text-ink-3">· {hdr.name || "นิติบุคคล"}</span>}
                </button>
                {hdrOpen && (
                  <div className="mt-2 rounded-xl border border-brand/20 bg-brand/5 p-3 space-y-2">
                    <p className="text-[11px] text-ink-3">{copyHdr && copyFrom && customerId === copyFrom.customer_id
                      ? `หัวบิลตามใบเดิม ${copyFrom.code} · แก้ตรงนี้ = เฉพาะใบใหม่นี้ · ไม่กระทบใบเดิมและทะเบียน`
                      : "autofill จากนามออกบิลที่เลือก (ถ้ามีข้อมูลบริษัทจากคิวจะเด้งเข้าให้) · แก้ตรงนี้ = เฉพาะใบนี้ · ไม่กระทบทะเบียน"}</p>
                    <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 text-sm">
                      {(["INDIVIDUAL", "COMPANY"] as const).map((k) => (
                        <button key={k} type="button" onClick={() => editHdr({ kind: k })}
                          className={`px-3 py-1.5 ${hdr.kind === k ? "bg-brand text-white" : "text-ink-2"}`}>
                          {k === "INDIVIDUAL" ? "บุคคลธรรมดา" : "นิติบุคคล"}
                        </button>
                      ))}
                    </div>
                    <input value={hdr.name} onChange={(e) => editHdr({ name: e.target.value })} placeholder={hdr.kind === "COMPANY" ? "ชื่อบริษัท" : "ชื่อลูกค้า"} className="w-full glass-soft rounded-lg px-3 py-2 text-sm outline-none" />
                    <input value={hdr.tax_id} onChange={(e) => editHdr({ tax_id: e.target.value })} placeholder="เลขผู้เสียภาษี 13 หลัก" className="w-full glass-soft rounded-lg px-3 py-2 text-sm outline-none" />
                    {hdr.kind === "COMPANY" && (
                      <div className="flex items-center gap-3 text-sm flex-wrap">
                        <label className="flex items-center gap-1.5"><input type="radio" checked={!hdr.branch.startsWith("สาขา")} onChange={() => editHdr({ branch: "สำนักงานใหญ่" })} /> สำนักงานใหญ่</label>
                        <label className="flex items-center gap-1.5"><input type="radio" checked={hdr.branch.startsWith("สาขา")} onChange={() => editHdr({ branch: "สาขาที่ " })} /> สาขา</label>
                        {hdr.branch.startsWith("สาขา") && (
                          <input value={hdr.branch.replace(/\D/g, "")} onChange={(e) => editHdr({ branch: "สาขาที่ " + e.target.value.replace(/\D/g, "") })} placeholder="รหัสสาขา" className="glass-soft rounded-lg px-3 py-2 text-sm outline-none max-w-[150px]" />
                        )}
                      </div>
                    )}
                    <textarea value={hdr.address} onChange={(e) => editHdr({ address: e.target.value })} rows={2} placeholder="ที่อยู่ออกบิล (ตามภาษี)" className="w-full glass-soft rounded-lg px-3 py-2 text-sm outline-none resize-none" />
                    <input value={hdr.postal_code} onChange={(e) => editHdr({ postal_code: e.target.value.replace(/\D/g, "").slice(0, 5) })} inputMode="numeric" placeholder="รหัสไปรษณีย์" className="glass-soft rounded-lg px-3 py-2 text-sm outline-none max-w-[160px]" />
                    <div className="grid grid-cols-2 gap-2">
                      <input value={hdr.contact_person} onChange={(e) => editHdr({ contact_person: e.target.value })} placeholder="ผู้ติดต่อ" className="glass-soft rounded-lg px-3 py-2 text-sm outline-none" />
                      <input value={hdr.phone} onChange={(e) => editHdr({ phone: e.target.value })} placeholder="เบอร์โทร" className="glass-soft rounded-lg px-3 py-2 text-sm outline-none" />
                    </div>
                  </div>
                )}
              </div>
            )}
            {calcCustomer && calcMatched && calcExact && (
              <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2 mt-2">
                ✓ ผูกลูกค้าจากเครื่องคิดราคา: <strong>{calcCustomer}</strong> (ตรงทะเบียน)
              </p>
            )}
            {calcCustomer && calcMatched && !calcExact && (
              <p className="text-xs text-amber-800 bg-amber-100 rounded-lg px-3 py-2 mt-2 border border-amber-300">
                ⚠️ เดาลูกค้าให้จากชื่อ "<strong>{calcCustomer}</strong>" — <strong>โปรดยืนยัน</strong>ในช่องด้านบนว่าตรงคนก่อนบันทึก
              </p>
            )}
            {calcCustomer && !calcMatched && (
              <p className="text-xs text-rose-700 bg-rose-50 rounded-lg px-3 py-2 mt-2 border border-rose-200">
                ไม่พบ/มีชื่อคล้ายหลายคนกับ "<strong>{calcCustomer}</strong>" ในทะเบียน — เลือกลูกค้าให้ตรงเอง (หรือเพิ่มที่เมนูทะเบียนลูกค้า)
              </p>
            )}

            {/* Job picker — แสดงเมื่อเลือกลูกค้าแล้ว */}
            {customerId !== "" && (
              <div className="mt-3">
                {activeJobsLoading && (
                  <p className="text-xs text-ink-3 flex items-center gap-1.5">
                    <Icon name="refresh" size={13} className="animate-spin" /> กำลังโหลดรายการงาน…
                  </p>
                )}
                {!activeJobsLoading && activeJobs.length === 0 && (
                  <p className="text-xs text-ink-3 bg-white/40 rounded-lg px-3 py-2 border border-gray-200/70">
                    🆕 ออเดอร์ใหม่ — ระบบจะสร้างงานให้ตอนวางบิล
                  </p>
                )}
                {!activeJobsLoading && activeJobs.length > 0 && (
                  <label className="block">
                    <span className="text-xs font-medium text-ink-3">ออเดอร์นี้เป็นงานใหม่ หรือผูกกับงานเดิม?</span>
                    <select
                      value={selectedJobId}
                      onChange={(e) => setSelectedJobId(e.target.value)}
                      className="w-full glass-soft rounded-lg px-3 py-2.5 mt-1 outline-none text-sm text-ink"
                    >
                      <option value="">🆕 งานใหม่ (แนะนำ — ไม่รวมกับออเดอร์เดิม)</option>
                      {activeJobs.map((j) => (
                        <option key={j.id} value={j.id}>
                          🔗 ผูกกับ {j.job_code ?? j.id} — {j.status} ({new Date(j.created_at).toLocaleDateString("th-TH", { day: "2-digit", month: "short", year: "2-digit" })})
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-ink-3 mt-0.5 block">
                      ค่าเริ่มต้น = <b>งานใหม่</b> (ลูกค้ามี {activeJobs.length} งานอยู่แล้ว แต่จะไม่รวมให้) · "ผูกกับงานเดิม" ใช้กับงานที่ยังไม่มีใบเสนอ (เช่น งานจากคิวประเมิน) · 1 งาน = 1 ใบเสนอ ถ้างานมีใบแล้วระบบจะให้เลือกแทนใบเดิมหรือแยกงาน · แก้ราคาใบเดิมใช้ Rev
                    </span>
                  </label>
                )}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h3 className="font-bold text-brand-dark mb-3">รายการ</h3>
            <div className="space-y-2">
              {items.map((it, i) => (
                <div key={i} className="glass-soft rounded-xl p-3.5">
                  <input value={it.group_label} onChange={(e) => setItem(i, "group_label", e.target.value)} placeholder="หัวข้อชุด (เว้นว่าง=ไม่มี · เช่น ห้องนอน 1)"
                    className="w-full glass rounded-md px-3 py-1.5 text-xs mb-2 outline-none text-brand-dark font-semibold" />
                  <div className="flex gap-2">
                    <input value={it.name} onChange={(e) => setItem(i, "name", e.target.value)} placeholder="ชื่อรายการ เช่น ประตูบานเปิดคู่"
                      className="flex-1 glass rounded-md px-3 py-2 text-sm font-medium outline-none" />
                    {items.length > 1 && (
                      <>
                        <button onClick={() => moveItem(i, -1)} disabled={i === 0} aria-label="เลื่อนขึ้น"
                          className="press w-8 rounded-md inline-flex items-center justify-center text-ink-2 glass hover:bg-white/70 disabled:opacity-30">▲</button>
                        <button onClick={() => moveItem(i, 1)} disabled={i === items.length - 1} aria-label="เลื่อนลง"
                          className="press w-8 rounded-md inline-flex items-center justify-center text-ink-2 glass hover:bg-white/70 disabled:opacity-30">▼</button>
                        <button onClick={() => setItems(items.filter((_, idx) => idx !== i))} aria-label="ลบรายการ"
                          className="press w-9 rounded-md inline-flex items-center justify-center text-red-700 bg-red-50 hover:bg-red-100">
                          <Icon name="trash" size={15} />
                        </button>
                      </>
                    )}
                  </div>
                  <textarea value={it.detail} onChange={(e) => setItem(i, "detail", e.target.value)} rows={Math.max(4, (it.detail.match(/\n/g)?.length ?? 0) + 1)}
                    placeholder={"รายละเอียด (บรรทัด = บุลเล็ต · บรรทัดว่าง = เว้นวรรค · ขึ้นต้น # = หัวข้อหนาแดง)\n- ชุดล็อค + กุญแจ\n\n#หมายเหตุ\n- ราคารวมติดตั้ง\nรายละเอียดงาน\n- สีอลูมิเนียม: อบขาว"}
                    className="w-full glass rounded-md px-3 py-2 text-sm mt-2 outline-none resize-y leading-relaxed" style={{ minHeight: "6rem" }} />
                  <OptionAdder detail={it.detail} onChange={(v) => setItem(i, "detail", v)} />
                  <div className="flex items-center gap-3 text-sm flex-wrap mt-2.5">
                    <label className="text-xs text-ink-3">จำนวน
                      <input type="number" min={0} value={it.qty} onChange={(e) => setItem(i, "qty", Number(e.target.value))} className="w-16 ml-1.5 glass rounded-md px-2 py-1 text-right outline-none" />
                    </label>
                    <label className="text-xs text-ink-3">ราคา/หน่วย
                      <input type="number" min={0} value={it.unit_price} onChange={(e) => setItem(i, "unit_price", Number(e.target.value))} className="w-28 ml-1.5 glass rounded-md px-2 py-1 text-right outline-none" />
                    </label>
                    <span className="ml-auto font-bold text-brand-dark">{baht((Number(it.qty) || 0) * (Number(it.unit_price) || 0))} บาท</span>
                  </div>
                </div>
              ))}
            </div>
            <button onClick={() => setItems([...items, blank()])} className="press w-full mt-3 glass-soft rounded-xl py-2.5 text-sm inline-flex items-center justify-center gap-1.5 text-ink-2 hover:bg-white/70">
              <Icon name="plus" size={15} /> เพิ่มรายการ
            </button>
          </Card>

          {/* เงื่อนไขท้ายใบ (แก้ได้ต่อใบ) — เริ่มจากค่ามาตรฐาน · แก้แล้วพิมพ์ลงใบนี้เท่านั้น */}
          <Card className="p-5">
            <button onClick={() => setCondOpen((v) => !v)} className="press w-full flex items-center justify-between">
              <h3 className="font-bold text-brand-dark">เงื่อนไขท้ายใบเสนอราคา {condEdited && <span className="text-xs font-normal text-amber-700">· แก้แล้ว</span>}</h3>
              <span className="text-ink-3 text-sm">{condOpen ? "▲" : "▼ แก้ไข"}</span>
            </button>
            {condOpen && (
              <div className="mt-3 space-y-4">
                {([["เงื่อนไขการเข้าทำงาน", condWork, setCondWork], ["เงื่อนไขแบบและใบเสนอราคา", condQuote, setCondQuote]] as const).map(([title, list, setList]) => (
                  <div key={title}>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-semibold text-brand-dark">{title}</span>
                      <button onClick={() => { setList([...list, ""]); setCondEdited(true); }} className="press text-xs text-brand font-semibold">+ เพิ่มข้อ</button>
                    </div>
                    {/* ติ๊กเพิ่มหมายเหตุการทำงานสำเร็จรูป (เจ้าของสั่ง 5 ต.ค.69) — เฉพาะ "เงื่อนไขการเข้าทำงาน" */}
                    {title === "เงื่อนไขการเข้าทำงาน" && (
                      <div className="mb-2 flex flex-wrap gap-1.5">
                        {WORK_NOTE_PRESETS.map((p) => {
                          const on = list.includes(p.text);
                          return (
                            <button key={p.label} type="button" title={p.text}
                              onClick={() => { setList(on ? list.filter((x) => x !== p.text) : [...list, p.text]); setCondEdited(true); }}
                              className={`press text-[11px] rounded-full px-2.5 py-1 border ${on ? "bg-brand text-white border-brand" : "bg-white text-ink-2 border-ink-3/30 hover:border-brand/50"}`}>
                              {on ? "✓ " : "+ "}{p.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <div className="space-y-1.5">
                      {list.map((c, ci) => (
                        <div key={ci} className="flex gap-1.5">
                          <textarea value={c} rows={c.length > 80 ? 3 : 1}
                            onChange={(e) => { setList(list.map((x, xi) => xi === ci ? e.target.value : x)); setCondEdited(true); }}
                            className="flex-1 glass rounded-md px-2.5 py-1.5 text-xs outline-none resize-y" />
                          <button onClick={() => { setList(list.filter((_, xi) => xi !== ci)); setCondEdited(true); }} aria-label="ลบข้อ"
                            className="press w-8 rounded-md inline-flex items-center justify-center text-red-700 bg-red-50 hover:bg-red-100 shrink-0"><Icon name="trash" size={13} /></button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {condEdited && (
                  <button onClick={() => { setCondWork([...CONDITIONS_WORK]); setCondQuote([...CONDITIONS_QUOTE]); setCondEdited(false); }}
                    className="press text-xs text-ink-3">↺ คืนค่ามาตรฐาน</button>
                )}
                <p className="text-[11px] text-ink-3">* ไม่แก้ = ใช้เงื่อนไขมาตรฐาน · แก้แล้วจะพิมพ์เฉพาะใบนี้</p>
              </div>
            )}
          </Card>
        </div>

        <div>
          <Card className="p-5 sticky top-4">
            <h3 className="font-bold text-brand-dark mb-3">สรุปยอด</h3>
            {/* footer แบบเดียวกับใบวางบิล/FlowAccount: ส่วนลด %+บาท · VAT ติ๊ก · หัก ณ ที่จ่าย ติ๊ก+% */}
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-ink-3">รวมเป็นเงิน</span><span className="tabular-nums">{baht(t.subtotal)} บาท</span></div>
              <DiscountLinesEditor subtotal={t.subtotal} lines={discounts} onChange={setDiscounts} />
              {t.discount_amt > 0 && <div className="flex justify-between"><span className="text-ink-3">ราคาหลังหักส่วนลด</span><span className="tabular-nums">{baht(t.after_discount)} บาท</span></div>}
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-ink-3 flex items-center gap-1.5">
                  <input type="checkbox" checked={vat === 7} onChange={(e) => setVat(e.target.checked ? 7 : 0)} /> ภาษีมูลค่าเพิ่ม 7%
                </span>
                <span className="tabular-nums">{baht(t.vat_amt)} บาท</span>
              </label>
              <div className="border-t border-gray-300/70 my-1.5" />
              <div className="flex justify-between font-bold"><span className="text-ink">จำนวนเงินรวมทั้งสิ้น</span><span className="tabular-nums" style={{ color: "#7d0f15" }}>{baht(t.total)} บาท</span></div>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-ink-3 flex items-center gap-1.5">
                  <input type="checkbox" checked={wht > 0} onChange={(e) => setWht(e.target.checked ? 3 : 0)} /> หักภาษี ณ ที่จ่าย
                  <select value={wht || 3} disabled={wht === 0} onChange={(e) => setWht(Number(e.target.value))}
                    className="glass-soft rounded px-1.5 py-1 outline-none text-xs disabled:opacity-50">
                    <option value={1}>1%</option><option value={2}>2%</option><option value={3}>3%</option><option value={5}>5%</option>
                  </select>
                </span>
                <span className="tabular-nums text-red-700">-{baht(t.wht_amt)} บาท</span>
              </label>
              {wht > 0 && <div className="flex justify-between font-bold text-lg"><span className="text-ink">ยอดชำระ</span><span className="tabular-nums" style={{ color: "#7d0f15" }}>{baht(t.net)} บาท</span></div>}
            </div>

            {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mt-3">{err}</p>}

            {/* AI ตรวจก่อนบันทึก (3 agents: DataValidator → BusinessRules → FinalReviewer) */}
            <button onClick={aiVerify} disabled={aiBusy} className="press w-full mt-4 rounded-xl py-2.5 text-sm font-semibold text-white disabled:opacity-60" style={{ background: "#1f2937" }}>
              {aiBusy ? "⏳ AI กำลังตรวจ…" : "🤖 ตรวจก่อนบันทึก (AI)"}
            </button>
            {aiErr && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mt-2">{aiErr}</p>}
            {aiResult && (
              <div className="mt-2 glass-soft rounded-xl p-3 text-sm">
                <div className="font-bold" style={{ color: aiResult.verdict === "APPROVE" ? "#0f7a38" : aiResult.verdict === "NEEDS_REVISION" ? "#b45309" : "#b3151d" }}>
                  {aiResult.verdict === "APPROVE" ? "✅ ผ่าน พร้อมบันทึก" : aiResult.verdict === "NEEDS_REVISION" ? "🟡 มีจุดควรปรับ" : "🔴 ควรแก้ก่อนบันทึก"}
                </div>
                {aiResult.agents.map((a, i) => (
                  <div key={i} className="mt-2 pt-2 border-t border-gray-200/60">
                    <div className="text-xs font-semibold text-ink">{a.agentName} {a.passed ? "✅" : "⚠️"}</div>
                    {a.rawOutput && <div className="text-xs text-ink-2 mt-0.5">{a.rawOutput}</div>}
                    {a.issues.map((x, j) => <div key={`i${j}`} className="text-xs" style={{ color: "#b3151d" }}>• {x}</div>)}
                    {a.suggestions.map((x, j) => <div key={`s${j}`} className="text-xs" style={{ color: "#b45309" }}>○ {x}</div>)}
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 space-y-2">
              <button onClick={submit} disabled={busy} className="press w-full rounded-xl py-3 text-sm font-semibold text-white bg-brand shadow-brand disabled:opacity-60">
                {busy ? "กำลังบันทึก…" : "บันทึกใบเสนอราคา"}
              </button>
              <button onClick={exportCsv} className="press w-full glass-soft rounded-xl py-2.5 text-sm text-ink-2 inline-flex items-center justify-center gap-1.5">
                <Icon name="file" size={14} /> Export Excel (CSV)
              </button>
              <button onClick={() => { allowLeave(); router.back(); }} className="press w-full glass-soft rounded-xl py-2.5 text-sm text-ink-2">ยกเลิก</button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ k, v, bold, big, red }: { k: string; v: number; bold?: boolean; big?: boolean; red?: boolean }) {
  return (
    <div className={`flex justify-between ${big ? "text-lg" : "text-sm"} ${bold ? "font-bold" : ""} py-0.5`}>
      <span className={bold ? "text-ink" : "text-ink-3"}>{k}</span>
      <span style={red ? { color: "#b3151d" } : bold ? { color: "#7d0f15" } : {}}>{v < 0 ? "-" : ""}{baht(Math.abs(v))} บาท</span>
    </div>
  );
}
