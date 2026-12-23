"use client";

import { useEffect, useRef, useState, useMemo } from "react";
import dynamic from "next/dynamic";
import Icon from "@/components/Icon";

// แผนที่ปักหมุด — โหลด client-only (Leaflet แตะ window)
const MapPicker = dynamic(() => import("./MapPicker"), {
  ssr: false,
  loading: () => <div className="rounded-xl border border-gray-200 bg-gray-50 flex items-center justify-center text-sm text-ink-3" style={{ height: 280 }}>กำลังโหลดแผนที่…</div>,
});
import { Badge } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import DateField from "@/components/ui/DateField";
import { formatThaiPhone } from "@/lib/phone";
import {
  FEE_OPTIONS, PAYMENT_OPTIONS, JOB_SIZE_META, STATUS_META, STATUS_ORDER, parseLatLng, estimateMinutes, isOfficeOn,
  LEAD_SOURCES, LEAD_CODE_MAX, normLeadCode, leadSourceFromCode, leadSourceOptionLabel, LEAD_SURVEY_TEXT,
  type QueueEntry, type QueueSales, type JobSize, type QueueStatus, type QueueTeam,
} from "@/lib/queue";
import { parseContactBlob } from "@/lib/queue-paste";
import { phoneKey } from "@/lib/line-notify";
import LineLinkPicker, { type LinePlan } from "@/components/queue/LineLinkPicker";
import { sysFill as sysFillRaw, backToOwn as backToOwnRaw, markAuto as markAutoRaw, findSiteJob, MEM_FIELDS as MEM_FIELDS_RAW } from "@/lib/queue-form-memory.mjs";
import { isPhotoQueue, queueOfSales, queueHalf } from "@/lib/photo-queue";
import type { JobSearchResult } from "@/app/api/jobs/search/route";

// ---- ชนิดลูกค้าที่ค้นมา ----
type CustomerSearchResult = {
  id: number;
  name: string;
  phone: string | null;
  line_id: string | null;
  address: string | null;
  contact_channel?: string | null;
};

// ---- helpers ----------------------------------------------------------------
// เทียบชื่อลูกค้าแบบหลวม (ตัด "คุณ"/ช่องว่าง) — ใช้เตือน "ชื่อนี้มีในทะเบียนแล้ว" ตอนเพิ่มลูกค้าใหม่
const normCustName = (s: string) => String(s ?? "").replace(/^คุณ\s*/, "").replace(/\s+/g, "").toLowerCase();

// เวลา "HH:MM"/"H.MM" → นาที (รองรับข้อมูล import จุด) · null ถ้าพาร์สไม่ได้
// ข้อความเสนอคิวให้ลูกค้า (ฟอร์มที่เจ้าของให้ 9 พ.ย.69) — ก๊อปจากฟอร์มคิวไปวางแชทได้เลย
//   "วัน__ที่ วัน/เดือน/ปี69" → "วันพุธที่ 18/11/69" · เวลา "14.00 น." · ค่าประเมินเติมเมื่อกรอก >0 ไม่งั้นเว้น "__" ให้พิมพ์เอง
const DOW_FULL = ["อาทิตย์", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์", "เสาร์"];
export function buildCustomerOfferText(dateIso: string, time: string, fee: string | number | null | undefined): string {
  const m = String(dateIso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  let dayTxt = "__ที่ วัน/เดือน/ปี69";
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const be2 = String(Number(m[1]) + 543).slice(-2);
    dayTxt = `${DOW_FULL[d.getDay()]}ที่ ${Number(m[3])}/${Number(m[2])}/${be2}`;
  }
  const tm = String(time ?? "").match(/(\d{1,2})[:.](\d{2})/);
  const timeTxt = tm ? `${tm[1].padStart(2, "0")}.${tm[2]}` : "__";
  const feeNum = Number(fee);
  const feeTxt = fee !== "" && fee != null && Number.isFinite(feeNum) && feeNum > 0 ? feeNum.toLocaleString("th-TH") : "__";
  return `มีคิวประเมินหน้างานเร็วสุดได้วัน${dayTxt} เวลาประมาณ ${timeTxt} น. ค่ะ\n\nประเมินหน้างาน จะมีค่าใช้จ่าย ${feeTxt} บาท แต่หักคืนให้ลูกค้าเมื่อตกลงงานกับเรา\nลูกค้าชำระเงินสดกับทางช่างในวันประเมินได้เลยนะคะ`;
}

function timeToMin(t: string | null): number | null {
  if (!t) return null;
  const m = String(t).match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// ประเภทงานที่ "เข้า flow ลูกค้า" (สร้างลูกค้า+งาน+ใบเสนอ+แบบ ตอน DONE) = ประเมินหน้างานเท่านั้น
// ("" / "ประเมิน" = ค่าเดิม/ข้อมูล import ถือเป็นประเมินด้วย)
export const ASSESS_JOB_TYPE = "ประเมินหน้างาน";
export function isAssessJobType(jt: string | null | undefined): boolean {
  const v = (jt ?? "").trim();
  return v === "" || v === ASSESS_JOB_TYPE || v === "ประเมิน";
}

const DESIGN_STATE_LABEL: Record<string, string> = {
  NOT_STARTED:      "ยังไม่เริ่ม",
  DRAWING:          "กำลังเขียนแบบ",
  PENDING_CUSTOMER: "รอเซลล์ตรวจแบบ",
  REVISING:         "กำลังแก้ไข",
  DONE:             "เสร็จแล้ว",
};

// ตัวเลือกการชำระ (ฟีเจอร์ A) — ย้ายไป @/lib/queue (PAYMENT_OPTIONS) ใช้ร่วมกับดรอปดาวในตารางคิว

// ---- slot-conflict helpers --------------------------------------------------

type SlotConflict = {
  kind: "leave" | "full" | "warn";
  msg: string;
};

type AvailabilityRow = {
  sales_id: string;
  date: string;
  kind: string;
  half: string | null;
};

type ExistingSlot = {
  id: string;
  sales_id: string | null;
  job_type?: string | null;
  note_ai?: string | null;
  queue_date: string | null;
  queue_time: string | null;
  status: string;
  customer_name: string;
  lat?: number | null;
  lng?: number | null;
};

// ประเภทงาน: หมวด
type JobCat = "ประเมินหน้างาน" | "โชว์รูม" | "เคลียร์แบบ" | "อื่นๆ";

// old = ลูกค้าเก่ามีในระบบ (ผูกทะเบียน) · old_ext = ลูกค้าเก่าไม่มีในระบบ (0168 · กรอกเองเหมือนลูกค้าใหม่ แค่ติดแท็ก)
type CustMode = "new" | "old" | "old_ext";
const CUST_MODE_LABEL: Record<CustMode, string> = { new: "ลูกค้าใหม่", old: "ลูกค้าเก่า (มีในระบบ)", old_ext: "ลูกค้าเก่า (ไม่มีในระบบ)" };
type OldCustomerMode = "" | "existing_site" | "new_site";

// ---- จำค่าที่ผู้ใช้กรอกเอง แยกจากค่าที่ระบบเติมจากลูกค้าเดิม/ไซต์เดิม (เจ้าของ 14 ธ.ค.69 "กดแล้วเด้ง ต้องเลือกใหม่แต่แรก") ----
type MemField = "customer_name" | "tel" | "address" | "location_url" | "line_contact" | "contact_channel";
type FormMem = { own: Record<string, string>; auto: Record<string, string> };
const MEM_FIELDS = MEM_FIELDS_RAW as MemField[];
type MemPatch = Partial<Record<MemField, string | null | undefined>>;
const sysFill = sysFillRaw as (s: FormState, patch: MemPatch) => FormState;
const backToOwn = backToOwnRaw as (s: FormState, fields?: MemField[]) => FormState;
const markAuto = markAutoRaw as (s: FormState, fields?: MemField[], from?: Partial<Record<MemField, string>>) => FormState;
type SiteInfoLite = {
  customer_name: string; tel: string | null; address: string | null;
  location_url: string | null; lat: number | null; lng: number | null;
  line_contact: string | null; contact_channel: string;
};

type FormState = {
  status: QueueStatus;
  queue_date: string;
  queue_time: string;
  job_type: string;
  sales_id: string;
  assistant_id: string;
  line_contact: string;
  contact_channel: string;
  lead_source: string;       // (0175) ที่มาของลูกค้า — "" = ยังไม่ระบุ
  lead_source_code: string;  // (0175) รหัสแอด เช่น A12
  customer_name: string;
  tel: string;
  address: string;
  location_url: string;
  job_size: "" | JobSize;
  job_count: string;   // จำนวนงาน/จุด (ช่องว่าง = ไม่ระบุ) — หน้าคิวเซลล์โชว์ (29 ต.ค.69)
  assess_fee: string;
  feeCustom: boolean;
  payment: string;
  receipt_done: boolean;
  fee_paid: boolean;
  note_admin: string;
  target_job_id: string | null;      // (0044) เคลียร์แบบ / ลูกค้าเก่าหน้างานเดิม
  clear_revise: boolean;             // (0044) toggle "มีแก้ใบเสนอ+แบบ"
  target_customer_id: number | null; // (0045) ลูกค้าเก่าหน้างานใหม่
  custMode: CustMode;                // (0045) ลูกค้าใหม่ / ลูกค้าเก่า
  oldCustomerMode: OldCustomerMode;  // (0045) หน้างานเดิม / หน้างานใหม่
  mem: FormMem;                      // ค่าที่ผู้ใช้กรอกเอง vs ค่าที่ระบบเติม (ไม่ส่งไปเซิร์ฟเวอร์) — ดู queue-form-memory.mjs
  // (0070) ออกเอกสารในนาม
  bill_choice: "SITE" | "OTHER_ADDR" | "COMPANY";
  bill_kind: "INDIVIDUAL" | "COMPANY";
  bill_name: string;
  bill_tax_id: string;
  bill_branch: string;
  bill_address: string;
  bill_postal: string;
};

function initForm(e?: QueueEntry | null): FormState {
  const fee = e?.assess_fee ?? null;
  // (0070) entry อาจมีฟิลด์ bill_* (คอลัมน์ใหม่) ที่ type ยังไม่ประกาศ — cast อ่านแบบปลอดภัย
  const eb = e as (QueueEntry & { bill_choice?: string; bill_kind?: string; bill_name?: string; bill_tax_id?: string; bill_branch?: string; bill_address?: string; bill_postal?: string }) | null | undefined;

  // derive custMode / oldCustomerMode จาก entry ที่มีอยู่จริง
  // เฉพาะ ประเมินหน้างาน เท่านั้น (เคลียร์แบบ ใช้ target_job_id แต่ custMode ไม่เกี่ยว)
  // หลัง fix: existing_site ใช้ target_customer_id (เหมือน new_site) + target_job_id=null
  //   → ข้อมูลเก่าที่บันทึก target_job_id สำหรับ existing_site ยังรองรับด้วย fallback เดิม
  const jt = e?.job_type;
  const isAssess = !e || isAssessJobType(jt); // entry ใหม่ default เป็น assess
  let initCustMode: CustMode = "new";
  let initOldCustomerMode: OldCustomerMode = "";
  if (e && isAssess) {
    if (e.old_customer) initCustMode = "old_ext";
    if (e.target_customer_id != null || e.target_job_id != null) {
      initCustMode = "old";
      // ข้อมูลเก่า: target_job_id ที่ไม่ใช่เคลียร์แบบ = existing_site (backward compat)
      if (e.target_job_id != null && isAssessJobType(e.job_type)) {
        initOldCustomerMode = "existing_site";
      } else if (e.target_customer_id != null) {
        // new_site หรือ existing_site ใหม่ → แสดงเป็น new_site (ข้อมูลในฟอร์มมีครบแล้ว)
        initOldCustomerMode = "new_site";
      }
    }
  }

  return {
    status: e?.status ?? "PENDING",
    queue_date: e?.queue_date ?? "",
    queue_time: e?.queue_time ?? "",
    job_type: e?.job_type ?? ASSESS_JOB_TYPE,
    sales_id: e?.sales_id ?? "",
    assistant_id: e?.assistant_id ?? "",
    line_contact: e?.line_contact ?? "",
    contact_channel: e?.contact_channel ?? "LINE",
    // (0175) ค่าแปลกที่ไม่อยู่ในรายการ → เว้นว่าง (กันส่งค่าที่บันทึกไม่ผ่านกลับไป)
    lead_source: (LEAD_SOURCES as readonly string[]).includes(String(e?.lead_source ?? "")) ? String(e?.lead_source) : "",
    lead_source_code: e?.lead_source_code ?? "",
    customer_name: e?.customer_name ?? "",
    tel: e?.tel ?? "",
    address: e?.address ?? "",
    location_url: e?.location_url ?? "",
    job_size: (e?.job_size ?? "") as "" | JobSize,
    job_count: e?.job_count != null ? String(e.job_count) : "",
    assess_fee: fee != null ? String(fee) : "",
    feeCustom: fee != null && !FEE_OPTIONS.includes(fee),
    payment: e?.payment ?? "",
    receipt_done: e?.receipt_done ?? false,
    fee_paid: e?.fee_paid ?? false,
    note_admin: e?.note_admin ?? "",
    target_job_id: e?.target_job_id ?? null,      // (BUG-1) restore จาก entry จริง
    clear_revise: true,
    target_customer_id: e?.target_customer_id ?? null, // (BUG-1) restore จาก entry จริง
    custMode: initCustMode,
    mem: { own: {}, auto: {} },
    oldCustomerMode: initOldCustomerMode,
    // (0070) ออกเอกสารในนาม
    bill_choice: (eb?.bill_choice as FormState["bill_choice"]) ?? "SITE",
    bill_kind: (eb?.bill_kind as FormState["bill_kind"]) ?? "INDIVIDUAL",
    bill_name: eb?.bill_name ?? "",
    bill_tax_id: eb?.bill_tax_id ?? "",
    bill_branch: eb?.bill_branch ?? "สำนักงานใหญ่",
    bill_address: eb?.bill_address ?? "",
    bill_postal: eb?.bill_postal ?? "",
  };
}

export function QueueModal({
  entry, preset, salesList, onClose, onSaved, readOnly = false, contextMonth,
}: {
  entry?: QueueEntry | null;
  preset?: { queue_date?: string; queue_time?: string; sales_id?: string };
  salesList: QueueSales[];
  onClose: () => void;
  onSaved: (savedDate?: string | null) => void;
  readOnly?: boolean;
  contextMonth?: string; // เดือนที่ผู้ใช้ดูอยู่ (YYYY-MM) → ใช้เป็น from_date hint ใน suggest
}) {
  const editing = !!entry;
  const [f, setF] = useState<FormState>(() => {
    const base = initForm(entry);
    if (!entry && preset) {
      return {
        ...base,
        queue_date: preset.queue_date ?? base.queue_date,
        queue_time: preset.queue_time ?? base.queue_time,
        sales_id: preset.sales_id ?? base.sales_id,
      };
    }
    return base;
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setF((s) => ({ ...s, [k]: v }));
  // ค่าฟอร์มล่าสุด — ใช้ในงานที่รอโหลด (หลัง await ตัวแปร f ที่จับไว้เป็นของเก่า)
  const fRef = useRef(f);
  fRef.current = f;

  // ---- วางข้อความแล้วเติมข้อมูลอัตโนมัติ ----
  const [pasteText, setPasteText] = useState("");
  const [pasteMsg, setPasteMsg] = useState("");
  const [pasteN, setPasteN] = useState(0);             // วางข้อความใหม่ = อาจเป็นลูกค้าคนละคน → ล้างไลน์ที่เลือกไว้
  const linePlanRef = useRef<LinePlan | null>(null);   // ไลน์ที่เลือกในฟอร์ม — ผูกจริงหลังบันทึกคิวสำเร็จ
  const [surveyCopied, setSurveyCopied] = useState(false); // (0175) ก๊อปแบบสอบถาม "รู้จัก JR จากไหน"
  function applyPaste() {
    const p = parseContactBlob(pasteText);
    setPasteN((n) => n + 1);
    const got: string[] = [];
    setF((s) => ({
      ...s,
      customer_name: p.customer_name ?? s.customer_name,
      tel: p.tel ? (formatThaiPhone(p.tel) || p.tel) : s.tel,
      address: p.address ?? s.address,
      location_url: p.location_url ?? s.location_url,
      contact_channel: p.contact_channel ?? s.contact_channel,
      line_contact: p.line_contact ?? s.line_contact,
      // (0175) เจอรหัสแอด → เติมรหัส + ที่มาคู่กันเสมอ · ไม่เจอ = คงค่าที่กรอกไว้
      lead_source_code: p.lead_source_code ?? s.lead_source_code,
      lead_source: p.lead_source ?? s.lead_source,
    }));
    if (p.lead_source_code) got.push(`ที่มา (${p.lead_source_code})`);
    if (p.customer_name) got.push("ชื่อ");
    if (p.tel) got.push("เบอร์");
    if (p.address) got.push("ที่อยู่");
    if (p.location_url) got.push("ลิงก์แมพ");
    if (p.contact_channel || p.line_contact) got.push("ช่องทาง");
    setPasteMsg(got.length ? `เติมให้แล้ว: ${got.join(" · ")} — ตรวจ/แก้ได้ก่อนบันทึก (วันนัดกรอกเอง)` : "อ่านไม่ออก — ลองวางใหม่ หรือกรอกเอง");
  }

  const [resolved, setResolved] = useState<{ lat: number; lng: number } | null>(null);
  const [resolving, setResolving] = useState(false);
  // หมุดที่เลือกบนแผนที่เอง (ปัก/ลาก/ค้นหา) — ได้พิกัดแน่นอน ไม่ต้องพึ่งการอ่านลิงก์
  // เปิดงานเก่าที่มีพิกัดอยู่แล้ว → โชว์หมุดตำแหน่งเดิมทันที
  const [manualCoords, setManualCoords] = useState<{ lat: number; lng: number } | null>(
    entry?.lat != null && entry?.lng != null ? { lat: entry.lat, lng: entry.lng } : null
  );
  const [coordText, setCoordText] = useState(""); // ช่องวางพิกัด lat,lng เอง (ตอนลิงก์อ่านไม่ได้)
  // พิกัดโดยประมาณจากที่อยู่ตัวหนังสือ (เจ้าของ 9 พ.ย.69) — label บอกว่าหาเจอระดับไหน · ล้างเมื่อผู้ใช้ปัก/วางพิกัด/เปลี่ยนลิงก์เอง
  const [geoLabel, setGeoLabel] = useState<string | null>(null);
  const [geocoding, setGeocoding] = useState(false);
  const [geoErr, setGeoErr] = useState("");
  async function geocodeFromAddress() {
    const addr = (f.address || "").trim();
    if (addr.length < 6) { setGeoErr("กรอกที่อยู่ก่อน (อย่างน้อย แขวง/เขต หรือถนน)"); return; }
    setGeocoding(true); setGeoErr("");
    try {
      const r = await api.post<{ lat: number; lng: number; label: string }>("/queue/geocode", { address: addr });
      setManualCoords({ lat: r.data.lat, lng: r.data.lng });
      setCoordText("");
      setGeoLabel(r.data.label || "ระดับถนน/แขวง");
    } catch (e) {
      setGeoErr(e instanceof Error ? e.message : "หาพิกัดจากที่อยู่ไม่เจอ");
    } finally { setGeocoding(false); }
  }
  // พิกัด: หมุดที่เลือกเอง > parse ตรงๆ (raw/ลิงก์เต็ม) > server แกะลิงก์ย่อ
  const coords = manualCoords ?? parseLatLng(f.location_url) ?? resolved;
  const [suggesting, setSuggesting] = useState(false);
  const [suggestMsg, setSuggestMsg] = useState("");
  const [offerCopied, setOfferCopied] = useState(false);
  async function copyOfferText() {
    try {
      await navigator.clipboard.writeText(buildCustomerOfferText(f.queue_date, f.queue_time, f.assess_fee));
      setOfferCopied(true); setTimeout(() => setOfferCopied(false), 1500);
    } catch { alert("คัดลอกไม่สำเร็จ ลองใหม่"); }
  }
  // ตารางของเซลล์ในวันที่ระบบเสนอ — ให้เจ้าของเช็คได้ทันทีว่าเสนอถูกไหม (เจ้าของ 3 พ.ย.69 "ปกติเช็ค 2 รอบ")
  //   8 ธ.ค.69: เก็บเป็นรายการตัวเลือก (ตัวเลือกที่ 1, 2, 3 …) — ลูกค้าไม่สะดวก → กดขอตัวเลือกถัดไป · ย้อนกลับไปใช้ตัวเลือกเก่าได้
  type SuggestOpt = {
    date: string; time: string; sales: string;
    sales_id: string; reason: string;
    rejected: null | "slot" | "day";   // ลูกค้าไม่สะดวก: เฉพาะช่วงนั้น / ทั้งวัน
    items: { queue_time: string | null; customer_name: string; address: string | null; job_type: string | null; job_size: string | null; km: number | null; min: number | null }[];
    notes: string[];
    skipped: string[];   // วันที่เร็วกว่านี้ + เหตุผลที่ลงไม่ได้ (เจ้าของ 7 ธ.ค.69 "ทำไมข้ามวันนี้ไป")
  };
  const [suggestOpts, setSuggestOpts] = useState<SuggestOpt[]>([]);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const suggestPlan: SuggestOpt | null = suggestOpts[suggestIdx] ?? null;
  // ค่าที่เจ้าของเลือกเองไว้ตอนกดเสนอรอบแรก (เซลล์/เวลา/วันเริ่มหา) — รอบถัดไปใช้ค่าเดิม ไม่ใช่ค่าที่ระบบเติมลงฟอร์มจากรอบก่อน
  const suggestBaseRef = useRef<{ sales_id: string | null; time: string | null; from_date: string | null } | null>(null);
  const optDayShort = (d: string) => {
    const [y, m, dd] = d.split("-").map(Number);
    return ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."][new Date(Date.UTC(y, m - 1, dd)).getUTCDay()] + " " + dd + "/" + m;
  };
  // กดที่ตัวเลือกเก่า → เอาวัน/เวลา/เซลล์ของตัวเลือกนั้นกลับมาลงฟอร์ม
  function pickSuggestOpt(i: number) {
    const o = suggestOpts[i];
    if (!o) return;
    setSuggestIdx(i);
    setF((s) => ({ ...s, queue_date: o.date, queue_time: o.time, sales_id: suggestBaseRef.current?.sales_id || o.sales_id }));
    setSuggestMsg("✓ ตัวเลือกที่ " + (i + 1) + ": " + o.reason);
  }

  // แกะลิงก์แผนที่ผ่าน server (รองรับ maps.app.goo.gl) เมื่อ parse ตรงๆ ไม่ได้
  const resolveReqRef = useRef(0);
  async function resolveUrl(rawIn: string) {
    const req = ++resolveReqRef.current;
    const raw = String(rawIn ?? "").trim();
    if (!raw || parseLatLng(raw)) { setResolved(null); return; }
    if (!/^https?:\/\//i.test(raw)) { setResolved(null); return; }
    setResolving(true);
    try {
      const r = await api.post<{ lat: number; lng: number }>("/queue/resolve-location", { url: raw });
      if (req === resolveReqRef.current) setResolved(r.data ?? null);
    } catch { if (req === resolveReqRef.current) setResolved(null); }
    finally { if (req === resolveReqRef.current) setResolving(false); }
  }
  function resolveLink() { void resolveUrl(f.location_url); }
  // ระบบเปลี่ยนลิงก์โลเคชั่นให้ (ไซต์เดิม ↔ ที่ผู้ใช้กรอกเอง) → หมุด/พิกัดของที่เก่าใช้ไม่ได้แล้ว
  function locationMoved(nextUrl: string, known?: { lat: number; lng: number } | null) {
    setManualCoords(null); setCoordText(""); setGeoLabel(null);
    if (known) { resolveReqRef.current++; setResolving(false); setResolved(known); }
    else void resolveUrl(nextUrl);
  }

  // ---- slot-conflict check ----
  const [conflicts, setConflicts] = useState<SlotConflict[]>([]);
  const [checkingConflict, setCheckingConflict] = useState(false);
  // ref เก็บ AbortController ปัจจุบัน ยกเลิก request เก่าก่อนเริ่ม request ใหม่
  const conflictAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!f.queue_date || !f.queue_time || !f.sales_id) { setConflicts([]); return; }

    // ยกเลิก request เก่าถ้ายังค้างอยู่
    conflictAbortRef.current?.abort();
    const controller = new AbortController();
    conflictAbortRef.current = controller;

    setCheckingConflict(true);

    async function checkConflict() {
      try {
        // โหลด availability + existing entries ของวันนั้น (timeout 8 วินาที)
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const [availRes, entryRes] = await Promise.all([
          api.get<AvailabilityRow[]>(`/queue/availability?sales_id=${f.sales_id}`),
          api.get<ExistingSlot[]>(`/queue?month=${f.queue_date!.slice(0, 7)}&sales=${f.sales_id}`),
        ]);
        clearTimeout(timeoutId);

        if (controller.signal.aborted) return;

        const found: SlotConflict[] = [];
        const slot = f.queue_time.slice(0, 5);
        const date = f.queue_date;
        // AM/PM จากเวลาจริง (รองรับเวลาอิสระ ไม่ใช่แค่ 10:00/14:00) — < 12:00 = เช้า
        const min = timeToMin(f.queue_time);
        const isAMSlot = min != null && min < 12 * 60;
        const isPMSlot = min != null && min >= 12 * 60;

        // ตรวจวันลา
        const av = (availRes.data ?? []).filter((a) => a.sales_id === f.sales_id && a.date === date);
        const isFullLeave = av.some((a) => a.kind === "LEAVE_FULL" || a.kind === "HOLIDAY" || a.kind === "WFH");
        const isWfh = av.some((a) => a.kind === "WFH");
        // ลา = บล็อก · "อยู่ออฟฟิศ" (OFFICE_HALF จากวันลา) = เตือนอย่างเดียว ลงได้ (เจ้าของ 3 พ.ย.69 "เตือนเหมือนลูกค้าไกล แต่ยังลงได้")
        const isAMLeave = av.some((a) => a.kind === "LEAVE_HALF" && a.half === "AM");
        const isPMLeave = av.some((a) => a.kind === "LEAVE_HALF" && a.half === "PM");
        const isOfficeAMAvail = av.some((a) => a.kind === "OFFICE_HALF");

        if (isFullLeave) found.push({ kind: "leave", msg: isWfh ? "เซลล์ WFH ทำงานที่บ้านวันนี้ (ปกติไม่ออกประเมิน)" : "เซลล์ลา/วันหยุดทั้งวันในวันนี้" });
        else if (isAMLeave && isAMSlot) found.push({ kind: "leave", msg: "เซลล์ลาช่วงเช้า — เลือกเวลาบ่าย" });
        else if (isPMLeave && isPMSlot) found.push({ kind: "leave", msg: "เซลล์ลาช่วงบ่าย — เลือกเวลาเช้า" });

        // วันออฟฟิศ (ประจำสัปดาห์ office_slots + ย้ายรายวัน office_overrides + OFFICE_HALF ในวันลา) — เตือนอย่างเดียว ลงได้
        //   ⚠ เดิมดูแค่ตารางประจำสัปดาห์ ไม่ดูวันที่ย้าย/เพิ่มรายวัน → ลงทับวันออฟฟิศโดยไม่เตือน
        const half = isAMSlot ? "AM" : isPMSlot ? "PM" : null;
        if (half && !isFullLeave) {
          const selSales = salesList.find((s) => s.id === f.sales_id);
          const wd = new Date(date + "T00:00:00").getDay();
          const onOffice = (selSales ? isOfficeOn(selSales, date, wd, half) : false) || (half === "AM" && isOfficeAMAvail);
          if (onOffice) {
            found.push({ kind: "warn", msg: `⚠ ตรงกับวันออฟฟิศของ ${selSales?.name ?? "เซลล์"} ช่วง${isAMSlot ? "เช้า" : "บ่าย"} — ปกติไม่ออกประเมิน (ลงได้ถ้าจำเป็น)` });
          }
        }

        // คิวของเซลล์คนนี้ในวันนั้น — รวมคิวถ่ายผลงานที่เซลล์คนนี้ไปถ่าย (จับจากชื่อคนไปถ่าย · 4 ธ.ค.69)
        const selName = salesList.find((s) => s.id === f.sales_id)?.name ?? "";
        const mine = (entryRes.data ?? []).filter((e) =>
          queueOfSales(e, f.sales_id, selName) &&
          e.queue_date === date &&
          e.status !== "CANCELLED" &&
          (!editing || e.id !== entry!.id)
        );
        const regular = mine.filter((e) => !isPhotoQueue(e));
        // ตรวจชนคิวเดิม
        const sameSlot = regular.filter((e) => e.queue_time?.slice(0, 5) === slot);
        if (sameSlot.length > 0) {
          found.push({ kind: "full", msg: `slot นี้มีคิวอยู่แล้ว: ${sameSlot.map((x) => x.customer_name).join(", ")}` });
        }
        // ชนคิวถ่ายผลงาน: ดูตามช่วงเช้า/บ่าย (เวลาถ่ายมักไม่ตรง 10:00/14:00 เป๊ะ) · ไม่มีเวลา = ทั้งวัน
        const myHalf = queueHalf(f.queue_time);
        const photoClash = mine.filter((e) => isPhotoQueue(e) && (queueHalf(e.queue_time) === "FULL" || myHalf === "FULL" || queueHalf(e.queue_time) === myHalf));
        if (photoClash.length > 0) {
          found.push({ kind: "full", msg: `ช่วงนี้${selName ? " " + selName : "เซลล์"}ไปถ่ายผลงาน: ${photoClash.map((x) => `${x.queue_time ? x.queue_time.slice(0, 5) + " " : ""}${x.customer_name}`).join(", ")}` });
        }

        // ตรวจ FULLDAY: ต้องการทั้ง 2 slot
        if (f.job_size === "FULLDAY") {
          const otherSlot = slot === "10:00" ? "14:00" : "10:00";
          const otherTaken = regular.filter((e) => e.queue_time?.slice(0, 5) === otherSlot);
          //   งานเต็มวัน + เซลล์มีคิวถ่ายผลงานวันนั้น (ช่วงไหนก็ตาม) = ไม่ว่างทั้งวัน
          const photoThatDay = mine.filter((e) => isPhotoQueue(e) && !photoClash.includes(e));
          if (photoThatDay.length > 0) found.push({ kind: "warn", msg: `งานเต็มวัน — วันนี้${selName ? " " + selName : "เซลล์"}มีคิวถ่ายผลงาน ${photoThatDay.map((x) => x.customer_name).join(", ")}` });
          if (otherTaken.length > 0) {
            found.push({ kind: "warn", msg: `งานเต็มวัน — slot ${otherSlot} ถูกจองแล้ว` });
          }
        }

        // ตรวจเกิน 2 slot ต่อวัน (นับคิวถ่ายผลงานของเซลล์คนนี้ด้วย)
        const dayCount = mine.length;
        if (dayCount >= 2 && !sameSlot.length && !photoClash.length) {
          found.push({ kind: "warn", msg: "เซลล์มีคิวครบ 2 ช่องในวันนี้แล้ว" });
        }

        // R-45min (แจ้งเตือนตอนลงคิวเอง): คิวที่ 2 ในวันเดียว ห่างกันเกิน 45 นาที
        //   ประมาณจากเส้นตรงแบบระมัดระวัง (24 km/h · detour 1.45) — เตือนอย่างเดียว ไม่บล็อก
        if (coords) {
          let worst: { name: string; mins: number } | null = null;
          for (const o of (entryRes.data ?? [])) {
            if (!queueOfSales(o, f.sales_id, selName) || o.queue_date !== date || o.status === "CANCELLED") continue;
            if (editing && o.id === entry!.id) continue;
            if (o.lat == null || o.lng == null) continue;
            const mins = estimateMinutes({ lat: o.lat, lng: o.lng }, coords, { avgSpeedKmh: 24, detourFactor: 1.45 });
            if (mins > 45 && (!worst || mins > worst.mins)) worst = { name: o.customer_name, mins };
          }
          if (worst) found.push({ kind: "warn", msg: `โลเคชั่นไกลจากคิว "${worst.name}" ในวันนี้ ~${worst.mins} นาที (เกิน 45) — ควรจับคู่งานที่ใกล้กัน` });
        }

        setConflicts(found);
      } catch {
        if (!controller.signal.aborted) setConflicts([]);
      } finally {
        if (!controller.signal.aborted) setCheckingConflict(false);
      }
    }

    checkConflict();
    return () => { controller.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.queue_date, f.queue_time, f.sales_id, f.job_size, coords?.lat, coords?.lng]);

  // ---- local mirror ของเซลล์หลัก + ผู้ช่วย เพื่อเพิ่มใหม่แล้วเห็นใน dropdown ทันที ----
  const [localMain, setLocalMain] = useState<QueueSales[]>(() =>
    salesList.filter((s) => s.role !== "ASSISTANT")
  );
  const [localAssistants, setLocalAssistants] = useState<QueueSales[]>(() =>
    salesList.filter((s) => s.role === "ASSISTANT")
  );
  // sync เมื่อ salesList prop เปลี่ยน (เช่น parent reload)
  useEffect(() => {
    setLocalMain(salesList.filter((s) => s.role !== "ASSISTANT"));
    setLocalAssistants(salesList.filter((s) => s.role === "ASSISTANT"));
  }, [salesList]);
  const mainSales = localMain;

  // "เพิ่มเซลล์เอง" inline form state (เซลล์หลัก role=MAIN)
  const [addingSales, setAddingSales] = useState(false);
  const [newSalesName, setNewSalesName] = useState("");
  const [newSalesTeam, setNewSalesTeam] = useState<QueueTeam>("BKK");
  const [addSalesBusy, setAddSalesBusy] = useState(false);
  const [addSalesErr, setAddSalesErr] = useState("");

  // ประเภทงาน: หมวด (0044 เพิ่ม "เคลียร์แบบ")
  const [jobCat, setJobCat] = useState<JobCat>(() => {
    const jt = entry?.job_type;
    if (isAssessJobType(jt)) return "ประเมินหน้างาน";
    if (jt === "โชว์รูม") return "โชว์รูม";
    if (jt === "เคลียร์แบบ") return "เคลียร์แบบ";
    return "อื่นๆ";
  });

  // ---- (0044) ค้นงานเดิม (เคลียร์แบบ / ลูกค้าเก่าหน้างานเดิม) ----
  const [jobSearch, setJobSearch] = useState("");
  const [jobSearchResults, setJobSearchResults] = useState<JobSearchResult[]>([]);
  const [jobSearchBusy, setJobSearchBusy] = useState(false);
  const [selectedJob, setSelectedJob] = useState<JobSearchResult | null>(null);
  const jobSearchAbortRef = useRef<AbortController | null>(null);
  const jobSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ---- (0045) ค้นลูกค้าเดิม (ประเมินลูกค้าเก่า) ----
  const [custSearch, setCustSearch] = useState("");
  const [custSearchResults, setCustSearchResults] = useState<CustomerSearchResult[]>([]);
  const [custSearchBusy, setCustSearchBusy] = useState(false);
  const [selectedCust, setSelectedCust] = useState<CustomerSearchResult | null>(null);
  const custSearchAbortRef = useRef<AbortController | null>(null);
  const custSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // เตือนชื่อซ้ำตอน "ลูกค้าใหม่" — promote เช็คซ้ำด้วยเบอร์เท่านั้น ถ้าแถวเดิมไม่มีเบอร์จะได้ลูกค้าซ้ำ (เคสคุณป้อ 4 พ.ย.69)
  const [nameDup, setNameDup] = useState<CustomerSearchResult[]>([]);
  const nameDupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // loading state สำหรับดึงข้อมูลไซต์เดิม (existing_site)
  const [siteInfoBusy, setSiteInfoBusy] = useState(false);
  // ลูกค้านี้ไม่มีงานในระบบ (existing_site auto-load คืน 0 งาน)
  const [noJobsForCust, setNoJobsForCust] = useState(false);
  // กำลังเปลี่ยนไซต์ (กด [เปลี่ยนไซต์] หลัง auto-pick) → โชว์ job search
  const [changingSite, setChangingSite] = useState(false);
  // เก็บงานที่ auto-pick ล่าสุด (ใช้กดยกเลิกเปลี่ยนไซต์กลับมา)
  const lastAutoJobRef = useRef<JobSearchResult | null>(null);
  // งานทั้งหมดของลูกค้าเก่า (ล่าสุดก่อน) — ไว้ให้เลือก "ไซต์" ตรง ๆ เมื่อลูกค้ามีหลายหน้างาน (เจ้าของ 3 พ.ย.69 เคสคุณภาวิณี)
  const [custJobs, setCustJobs] = useState<JobSearchResult[]>([]);

  // debounce ค้นงาน (เคลียร์แบบ หรือ ลูกค้าเก่าหน้างานเดิม + กำลังเปลี่ยนไซต์)
  const needsJobSearch = jobCat === "เคลียร์แบบ" || (jobCat === "ประเมินหน้างาน" && f.oldCustomerMode === "existing_site" && changingSite);
  useEffect(() => {
    if (!needsJobSearch) return;
    if (!jobSearch.trim()) { setJobSearchResults([]); return; }

    if (jobSearchTimerRef.current) clearTimeout(jobSearchTimerRef.current);
    jobSearchTimerRef.current = setTimeout(async () => {
      jobSearchAbortRef.current?.abort();
      const ctrl = new AbortController();
      jobSearchAbortRef.current = ctrl;
      setJobSearchBusy(true);
      try {
        const r = await api.get<JobSearchResult[]>(`/jobs/search?q=${encodeURIComponent(jobSearch.trim())}`);
        if (!ctrl.signal.aborted) setJobSearchResults(r.data ?? []);
      } catch {
        if (!ctrl.signal.aborted) setJobSearchResults([]);
      } finally {
        if (!ctrl.signal.aborted) setJobSearchBusy(false);
      }
    }, 350);

    return () => {
      if (jobSearchTimerRef.current) clearTimeout(jobSearchTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobSearch, needsJobSearch]);

  // debounce เช็คชื่อซ้ำในทะเบียน (ลูกค้าใหม่ / ลูกค้าเก่าไม่มีในระบบ)
  useEffect(() => {
    if (jobCat !== "ประเมินหน้างาน" || f.custMode === "old") { setNameDup([]); return; }
    const key = normCustName(f.customer_name);
    if (key.length < 2) { setNameDup([]); return; }
    if (nameDupTimerRef.current) clearTimeout(nameDupTimerRef.current);
    nameDupTimerRef.current = setTimeout(async () => {
      try {
        const r = await api.get<CustomerSearchResult[]>(`/customers?q=${encodeURIComponent(f.customer_name.trim())}`);
        setNameDup((r.data ?? []).filter((c) => normCustName(c.name) === key).slice(0, 3));
      } catch { setNameDup([]); }
    }, 450);
    return () => { if (nameDupTimerRef.current) clearTimeout(nameDupTimerRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.customer_name, f.custMode, jobCat]);

  // debounce ค้นลูกค้าเดิม (0045)
  useEffect(() => {
    if (jobCat !== "ประเมินหน้างาน" || f.custMode !== "old") return;
    if (!custSearch.trim()) { setCustSearchResults([]); return; }

    if (custSearchTimerRef.current) clearTimeout(custSearchTimerRef.current);
    custSearchTimerRef.current = setTimeout(async () => {
      custSearchAbortRef.current?.abort();
      const ctrl = new AbortController();
      custSearchAbortRef.current = ctrl;
      setCustSearchBusy(true);
      try {
        const r = await api.get<CustomerSearchResult[]>(`/customers?q=${encodeURIComponent(custSearch.trim())}`);
        if (!ctrl.signal.aborted) setCustSearchResults(r.data ?? []);
      } catch {
        if (!ctrl.signal.aborted) setCustSearchResults([]);
      } finally {
        if (!ctrl.signal.aborted) setCustSearchBusy(false);
      }
    }, 350);

    return () => {
      if (custSearchTimerRef.current) clearTimeout(custSearchTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custSearch, f.custMode, jobCat]);

  // ---- ลูกค้าเก่า: กันผลโหลดเก่ามาทับ + จำสิ่งที่เลือก (เจ้าของ 14 ธ.ค.69 "กดแล้วเด้ง ต้องเลือกใหม่แต่แรก") ----
  //   siteReqRef  = เลขรอบการโหลดไซต์ — เปลี่ยนลูกค้า/โหมดระหว่างรอ → ผลรอบเก่าถูกทิ้ง (เดิมข้อมูลของคนก่อนมาทับ)
  //   siteTouched = ผู้ใช้แตะส่วนลูกค้า/หน้างานแล้วหรือยัง — เปิดคิวเดิมแล้วไม่แตะ = คงค่าที่บันทึกไว้ทุกตัว
  //   oldStash    = สิ่งที่เลือกไว้ตอนอยู่ "ลูกค้าเก่า" — กดไปปุ่มอื่นแล้วกดกลับ ได้ของเดิมคืนครบ
  const siteReqRef = useRef(0);
  const [siteTouched, setSiteTouched] = useState(false);
  const [restoringCust, setRestoringCust] = useState(false);
  const [siteLoadErr, setSiteLoadErr] = useState(false);
  const lastSiteRef = useRef<{ custId: number; job: JobSearchResult } | null>(null);
  type OldStash = {
    cust: CustomerSearchResult | null; job: JobSearchResult | null; jobs: JobSearchResult[]; noJobs: boolean;
    mode: OldCustomerMode; tcid: number | null; tjid: string | null;
    fields: Record<MemField, string>; autoKeys: MemField[];
    pending: boolean;   // ตอนจำไว้ ไซต์ยังโหลดไม่เสร็จ/โหลดพลาด → คืนกลับมาต้องโหลดต่อ
  };
  const oldStashRef = useRef<OldStash | null>(null);
  const catStashRef = useRef<{ custMode: CustMode; old: OldStash | null } | null>(null);
  function touchSite() { siteReqRef.current++; setSiteInfoBusy(false); setSiteLoadErr(false); setSiteTouched(true); }
  function resetPickers() {
    setSelectedCust(null); setSelectedJob(null); setCustJobs([]); setNoJobsForCust(false); setChangingSite(false);
    setCustSearch(""); setCustSearchResults([]); setJobSearch(""); setJobSearchResults([]);
    lastAutoJobRef.current = null;
  }
  function makeOldStash(): OldStash | null {
    if (!selectedCust && f.target_customer_id == null && f.target_job_id == null) return null;
    const fields = {} as Record<MemField, string>;
    for (const k of MEM_FIELDS) fields[k] = f[k];
    return {
      cust: selectedCust, job: selectedJob ?? (changingSite ? lastAutoJobRef.current : null), jobs: custJobs, noJobs: noJobsForCust,
      mode: f.oldCustomerMode, tcid: f.target_customer_id, tjid: f.target_job_id,
      fields, autoKeys: Object.keys(f.mem.auto) as MemField[],
      pending: siteInfoBusy || siteLoadErr,
    };
  }
  // คืนสิ่งที่เคยเลือกไว้ใน "ลูกค้าเก่า" (refill = เติมค่าที่ระบบเคยเติมกลับเข้าช่องด้วย)
  function restoreOldStash(st: OldStash, refill: boolean, extra?: Partial<FormState>) {
    const fill: MemPatch = {};
    if (refill) for (const k of st.autoKeys) fill[k] = st.fields[k];
    const next = sysFill(f, fill);
    setF((s) => ({ ...sysFill(s, fill), ...extra, custMode: "old", oldCustomerMode: st.mode, target_customer_id: st.tcid, target_job_id: st.tjid }));
    if (next.location_url !== f.location_url) locationMoved(next.location_url);
    setSelectedCust(st.cust); setSelectedJob(st.job); setCustJobs(st.jobs); setNoJobsForCust(st.noJobs); setChangingSite(false);
    setCustSearch(""); setCustSearchResults([]); setJobSearch(""); setJobSearchResults([]);
    lastAutoJobRef.current = st.job;
    if (st.job && st.cust) lastSiteRef.current = { custId: st.cust.id, job: st.job };
    // หน้างานเดิมที่ตอนจำไว้ยังโหลดไม่เสร็จ → โหลดต่อให้ (ไม่ปล่อยค้างแบบไม่มีไซต์ ไม่มีปุ่ม)
    if (st.cust && st.mode === "existing_site" && (st.pending || (!st.job && !st.noJobs))) {
      if (st.job) void selectTargetJob(st.job, { existingSiteCustId: st.cust.id });
      else void autoLoadLatestJob(st.cust.id);
    }
  }

  // ปุ่ม ลูกค้าใหม่ / ลูกค้าเก่า (มีในระบบ) / ลูกค้าเก่า (ไม่มีในระบบ)
  //   เดิม: กดสลับทีไร ล้างชื่อ+เบอร์+ลูกค้า/หน้างานที่เลือกทิ้งหมด → ตอนนี้ไม่ล้างของที่กรอกเอง และจำที่เลือกไว้
  function switchCustMode(mode: CustMode) {
    const from = f.custMode;
    if (from === mode) return;
    touchSite();
    // ใหม่ ↔ เก่า (ไม่มีในระบบ): คนเดียวกัน แค่ติด/ถอดป้าย — ค่าที่กรอกอยู่ครบ
    if (from !== "old" && mode !== "old") { setF((s) => ({ ...s, custMode: mode })); return; }
    if (from === "old") {
      oldStashRef.current = makeOldStash();
      const next = backToOwn(f);
      setF((s) => ({ ...backToOwn(s), custMode: mode, oldCustomerMode: "", target_job_id: null, target_customer_id: null }));
      if (next.location_url !== f.location_url) locationMoved(next.location_url);
      resetPickers();
      return;
    }
    const st = oldStashRef.current;
    if (st) { restoreOldStash(st, true); return; }
    setF((s) => ({ ...s, custMode: "old", oldCustomerMode: "", target_job_id: null, target_customer_id: null }));
    resetPickers();
    setCustSearch(f.customer_name.trim());   // พิมพ์ชื่อไว้แล้ว → ค้นทะเบียนให้เลย ไม่ต้องพิมพ์ซ้ำ
  }

  // เปลี่ยนประเภทงาน — เดิมล้างลูกค้าที่เลือกทิ้ง · ตอนนี้จำไว้ กลับมา "ประเมินหน้างาน" ได้ของเดิมคืน
  function switchJobCat(cat: JobCat) {
    if (cat === jobCat) return;
    touchSite();
    if (jobCat === "ประเมินหน้างาน") catStashRef.current = { custMode: f.custMode, old: f.custMode === "old" ? makeOldStash() : null };
    setJobCat(cat);
    resetPickers();
    const job_type = cat === "ประเมินหน้างาน" ? ASSESS_JOB_TYPE : cat === "โชว์รูม" ? "โชว์รูม" : cat === "เคลียร์แบบ" ? "เคลียร์แบบ" : "";
    const cs = cat === "ประเมินหน้างาน" ? catStashRef.current : null;
    // คืนลูกค้าเก่าที่เลือกไว้ + เติมชื่อ/เบอร์/ที่อยู่ของลูกค้านั้นกลับ (กันชื่อคนอื่นที่พิมพ์ระหว่างนั้นไปติดลูกค้าที่ผูก)
    if (cs && cs.custMode === "old" && cs.old) { restoreOldStash(cs.old, true, { job_type }); return; }
    setF((s) => ({ ...s, job_type, custMode: cs?.custMode ?? "new", oldCustomerMode: "", target_job_id: null, target_customer_id: null }));
  }

  async function selectTargetJob(j: JobSearchResult, opts?: { existingSiteCustId?: number }) {
    // โหมด: เคลียร์แบบ (ผูกงานเดิม target_job_id) vs ประเมินหน้างานเดิม (สร้างงานใหม่ target_customer_id)
    //   forced = ถูกเรียกจากโฟลว์ "หน้างานเดิม" ตรง ๆ (ตอนเพิ่งสลับประเภทงานกลับมา jobCat ที่จับไว้ยังเป็นค่าเก่า)
    const forced = opts?.existingSiteCustId != null;
    const isClearDesign = !forced && jobCat === "เคลียร์แบบ";
    const existingCustId = opts?.existingSiteCustId ?? (f.oldCustomerMode === "existing_site" ? selectedCust?.id : undefined);
    const isExistingSite = existingCustId != null && (forced || jobCat === "ประเมินหน้างาน");
    const req = ++siteReqRef.current;
    setSiteTouched(true);
    setSiteLoadErr(false);
    setSelectedJob(j);
    setJobSearch("");
    setJobSearchResults([]);
    if (isExistingSite) {
      setChangingSite(false);
      lastAutoJobRef.current = j;
      lastSiteRef.current = { custId: existingCustId as number, job: j };
    }
    // ผูกทันที ไม่รอโหลดข้อมูลไซต์ (เดิมผูกหลังโหลดเสร็จ → เน็ตช้า/กดต่อเร็ว ค่าที่ผูกหาย)
    setF((s) => ({
      ...s,
      target_job_id: isClearDesign ? j.id : null,
      target_customer_id: isExistingSite ? existingCustId ?? null : null,
    }));

    // ทั้ง 2 โหมด: ดึง site-info ของงานนั้นมา auto-fill ให้ครบ (ที่อยู่/โลเคชั่น/เบอร์/Line)
    setSiteInfoBusy(true);
    let info: SiteInfoLite | null = null;
    try {
      // จำกัดเวลา: เน็ตค้างแล้วปุ่มบันทึกต้องไม่ถูกล็อกค้าง — เกินเวลา = ใช้ข้อมูลจากตัวงานเท่าที่มี
      const r = await Promise.race([
        api.get<SiteInfoLite>(`/jobs/${j.id}/site-info`),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 12000)),
      ]);
      info = r.data ?? null;
    } catch { info = null; }
    if (req !== siteReqRef.current) return;   // เปลี่ยนลูกค้า/ไซต์/โหมดไปแล้วระหว่างรอ → ทิ้งผลรอบนี้
    const got = info;
    const patch: MemPatch = got ? {
      customer_name: got.customer_name || j.customer_name,
      tel: got.tel ? formatThaiPhone(got.tel) : null,
      address: got.address,
      location_url: got.location_url,
      line_contact: got.line_contact,
      contact_channel: got.contact_channel || null,
    } : {
      customer_name: j.customer_name,
      tel: j.customer_tel ? formatThaiPhone(j.customer_tel) : null,
      address: j.customer_area,
    };
    // หน้างานเดิม: ไซต์นี้ไม่มีที่อยู่/ลิงก์แผนที่ → ต้องไม่ค้างของไซต์ก่อนหน้า (ถอนกลับเป็นของที่ผู้ใช้กรอกเอง)
    const drop: MemField[] = isExistingSite ? (["address", "location_url"] as MemField[]).filter((k) => patch[k] == null) : [];
    const apply = (s: FormState) => sysFill(drop.length ? backToOwn(s, drop) : s, patch);
    const cur = fRef.current;
    const next = apply(cur);
    setF(apply);
    const known = got && got.lat != null && got.lng != null ? { lat: got.lat, lng: got.lng } : null;
    if (known || next.location_url !== cur.location_url) locationMoved(next.location_url, known);
    setSiteInfoBusy(false);
  }

  function clearTargetJob() {
    // ถ้าอยู่ใน existing_site mode → เปิด search box ให้เลือกไซต์ใหม่ (คงค่า address/location ไว้)
    if (jobCat === "ประเมินหน้างาน" && f.oldCustomerMode === "existing_site") {
      touchSite();
      // บันทึกงานเดิมไว้ให้ [ยกเลิก] กู้คืน
      if (selectedJob) lastAutoJobRef.current = selectedJob;
      setSelectedJob(null);
      setChangingSite(true);
      setJobSearch("");
      setJobSearchResults([]);
      // ลูกค้าที่ผูกไว้ (target_customer_id) คงอยู่ — เดิมล้างตรงนี้ กด [ยกเลิก] แล้วบันทึกไม่ผ่านทั้งที่เห็นไซต์อยู่
    } else {
      touchSite();
      setSelectedJob(null);
      setF((s) => ({ ...s, target_job_id: null, customer_name: "", tel: "" }));
    }
  }

  // ---- (0045) เลือก / ล้างลูกค้าเดิม ----
  function selectCustomer(c: CustomerSearchResult) {
    touchSite();
    setSelectedCust(c);
    setCustSearch("");
    setCustSearchResults([]);
    // เติมชื่อ+เบอร์+ที่อยู่+line จากลูกค้า (ของที่ผู้ใช้กรอกไว้ถูกจำไว้ — เลือก "หน้างานใหม่"/เปลี่ยนลูกค้า แล้วได้คืน)
    const fill: MemPatch = { customer_name: c.name, tel: c.phone ? formatThaiPhone(c.phone) : null, address: c.address, line_contact: c.line_id,
      // ลูกค้า FB ในทะเบียน → ช่องทางเป็น FB ให้เลย (เดิมค้าง Line แล้วระบบพยายามผูกไลน์)
      contact_channel: c.contact_channel === "FB" || c.contact_channel === "LINE" ? c.contact_channel : null };
    setF((s) => ({
      ...sysFill(s, fill),
      target_customer_id: null,    // ยังไม่ผูกจนกว่าจะเลือก หน้างานเดิม/หน้างานใหม่
      target_job_id: null,
      oldCustomerMode: "",
    }));
    // reset job picker + flags ถ้าเปลี่ยนลูกค้า
    setSelectedJob(null);
    setJobSearch("");
    setJobSearchResults([]);
    setNoJobsForCust(false);
    setChangingSite(false);
    lastAutoJobRef.current = null;
    lastSiteRef.current = null;
    oldStashRef.current = null;
    setCustJobs([]);
  }

  function clearCustomer() {
    touchSite();
    setSelectedCust(null);
    setSelectedJob(null);
    setJobSearch("");
    setJobSearchResults([]);
    setNoJobsForCust(false);
    setChangingSite(false);
    lastAutoJobRef.current = null;
    lastSiteRef.current = null;
    oldStashRef.current = null;
    setCustJobs([]);
    // ถอนเฉพาะค่าที่ระบบเติมจากลูกค้า/ไซต์คนนี้ — ของที่ผู้ใช้กรอกเองกลับมา (เดิมล้างทุกช่อง)
    const next = backToOwn(f);
    setF((s) => ({ ...backToOwn(s), target_customer_id: null, target_job_id: null, oldCustomerMode: "" }));
    if (next.location_url !== f.location_url) locationMoved(next.location_url);
  }

  function selectOldCustomerMode(mode: OldCustomerMode) {
    if (!selectedCust || !mode) return;
    // กดปุ่มที่เลือกอยู่แล้วซ้ำ = ไม่ทำอะไร (เดิมโหลด "ไซต์ล่าสุด" มาทับไซต์ที่เพิ่งเลือก)
    if (f.oldCustomerMode === mode) {
      // ยกเว้น: หน้างานเดิมที่ยังไม่มีไซต์ขึ้น (โหลดพลาด/ค้าง) → กดซ้ำ = ลองโหลดใหม่
      if (mode === "existing_site" && !selectedJob && !noJobsForCust && !siteInfoBusy && !changingSite) void autoLoadLatestJob(selectedCust.id);
      return;
    }
    touchSite();
    const cid = selectedCust.id;
    setJobSearch("");
    setJobSearchResults([]);
    setChangingSite(false);
    if (mode === "new_site") {
      // หน้างานใหม่ = ไซต์ใหม่ → ถอนที่อยู่/โลเคชั่นของไซต์เก่า กลับเป็นที่ผู้ใช้กรอก/วางไว้เอง (ไม่มี = ว่าง) · ชื่อ/เบอร์/Line คงไว้
      const next = backToOwn(f, ["address", "location_url"]);
      setF((s) => ({ ...backToOwn(s, ["address", "location_url"]), oldCustomerMode: mode, target_customer_id: cid, target_job_id: null }));
      if (next.location_url !== f.location_url) locationMoved(next.location_url);
      setSelectedJob(null);
      setNoJobsForCust(false);
      return;
    }
    // หน้างานเดิม: ผูกลูกค้าทันที (ไม่รอเลือกไซต์) แล้วโหลดไซต์
    setF((s) => ({ ...s, oldCustomerMode: mode, target_customer_id: cid, target_job_id: null }));
    setNoJobsForCust(false);
    const last = lastSiteRef.current;
    if (last && last.custId === cid && custJobs.length > 0) {
      // เคยเลือกไซต์ของลูกค้านี้ไว้แล้ว → กลับไปไซต์นั้น (ไม่เด้งไปไซต์ล่าสุด)
      void selectTargetJob(last.job, { existingSiteCustId: cid });
      return;
    }
    setSelectedJob(null);
    lastAutoJobRef.current = null;
    void autoLoadLatestJob(cid);
  }

  // auto-load งานของลูกค้า: มีงาน → เลือกงานล่าสุดเป็นไซต์อ้างอิง + ดึง site-info ของงานนั้น (ไม่ปนที่อยู่ไซต์อื่น)
  //   ลูกค้ามีหลายไซต์ → โชว์รายการไซต์ให้กดเลือกได้เลย
  //   ไม่มีงานเลย → เติมจากทะเบียน/คิวเดิมของลูกค้า แล้วให้กรอกเอง
  //   โหลดไม่ขึ้น → บอก + ปุ่มลองใหม่ (ลูกค้าที่เลือกยังอยู่ ไม่ต้องเริ่มใหม่)
  async function autoLoadLatestJob(customerId: number) {
    const req = ++siteReqRef.current;
    setSiteInfoBusy(true);
    setSiteLoadErr(false);
    let jobs: JobSearchResult[];
    try {
      const jr = await api.get<JobSearchResult[]>(`/jobs/search?customer_id=${customerId}`);
      jobs = jr.data ?? [];
    } catch {
      if (req === siteReqRef.current) { setSiteInfoBusy(false); setSiteLoadErr(true); }
      return;
    }
    if (req !== siteReqRef.current) return;
    setCustJobs(jobs);
    if (jobs.length > 0) {
      setChangingSite(false);
      await selectTargetJob(jobs[0], { existingSiteCustId: customerId });
      return;
    }
    setNoJobsForCust(true);
    try {
      const cr = await api.get<SiteInfoLite>(`/customers/${customerId}/site-info`);
      if (req !== siteReqRef.current) return;
      const info = cr.data;
      if (info) {
        setF((s) => sysFill(s, {
          customer_name: info.customer_name || null,
          tel: info.tel ? formatThaiPhone(info.tel) : null,
          address: info.address,
          location_url: info.location_url,
          line_contact: info.line_contact,
          contact_channel: info.contact_channel || null,
        }));
        const known = info.lat != null && info.lng != null ? { lat: info.lat, lng: info.lng } : null;
        if (known || info.location_url != null) locationMoved(info.location_url ?? "", known);
      }
    } catch { /* ไม่มีข้อมูลให้เติม — กรอกเองได้ ลูกค้าผูกไว้แล้ว */ }
    if (req === siteReqRef.current) setSiteInfoBusy(false);
  }

  // เปิดคิวเดิมที่ผูกลูกค้าเก่า → โหลดลูกค้า + หน้างานที่เลือกไว้กลับมาแสดง
  //   (เดิม: ขึ้นช่องค้นว่าง ๆ เหมือนยังไม่ได้เลือก + หน้างานเดิมกลายเป็น "หน้างานใหม่")
  useEffect(() => {
    const cid = entry?.target_customer_id;
    if (!entry || cid == null || !isAssessJobType(entry.job_type)) return;
    let alive = true;
    const req = siteReqRef.current;
    setRestoringCust(true);
    (async () => {
      try {
        const [cr, jobs] = await Promise.all([
          api.get<CustomerSearchResult>(`/customers/${cid}`),
          api.get<JobSearchResult[]>(`/jobs/search?customer_id=${cid}`).then((r) => r.data ?? []),   // โหลดไม่ขึ้น = ถือว่ากู้ไม่สำเร็จทั้งชุด (ไม่ตีเป็น "ไม่มีงาน")
        ]);
        if (!alive || req !== siteReqRef.current) return;   // ผู้ใช้เริ่มเลือกเองแล้ว → ไม่ทับ
        const c = cr.data;
        if (!c || c.id == null) return;
        const saved = entry.site_mode ?? null;   // (0179) null = คิวเก่าก่อนมีช่องนี้
        const job = saved === "NEW" ? null : (findSiteJob(entry, jobs) as JobSearchResult | null);
        const mode: OldCustomerMode = saved === "NEW" ? "new_site" : (saved === "EXISTING" || job) ? "existing_site" : "";
        setSelectedCust({ id: c.id, name: c.name, phone: c.phone ?? null, line_id: c.line_id ?? null, address: c.address ?? null });
        setCustJobs(jobs);
        setSelectedJob(job);
        lastAutoJobRef.current = job;
        if (job) lastSiteRef.current = { custId: c.id, job };
        setNoJobsForCust(mode === "existing_site" && jobs.length === 0);
        // ค่าที่บันทึกไว้เป็นของลูกค้า/ไซต์ที่ผูกอยู่ (หน้างานใหม่: ที่อยู่เป็นของที่ผู้ใช้กรอกเอง ไม่นับ)
        const fields: MemField[] = mode === "existing_site" ? MEM_FIELDS : ["customer_name", "tel", "line_contact", "contact_channel"];
        // ค่าตั้งต้น = ที่บันทึกไว้ในคิว (ช่องที่ผู้ใช้พิมพ์แก้ระหว่างรอโหลด นับเป็นของผู้ใช้ ไม่ถูกล้างทีหลัง)
        const saved0 = initForm(entry);
        setF((s) => (s.custMode !== "old" || s.target_customer_id !== cid ? s : markAuto({ ...s, oldCustomerMode: mode }, fields, saved0)));
      } catch { /* โหลดไม่ขึ้น → คงค่าที่บันทึกไว้ (มีข้อความบอกในฟอร์ม) */ }
      finally { if (alive) setRestoringCust(false); }
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [ค้นงานอื่น] ในหน้างานเดิม: โชว์เฉพาะงานของลูกค้าที่เลือก — เดิมเลือกงานของลูกค้าคนอื่นได้ ชื่อ/เบอร์/ที่อยู่ของคนอื่นเลยมาทับ ทั้งที่คิวผูกลูกค้าคนนี้
  const siteSearchResults = selectedCust
    ? jobSearchResults.filter((j) => j.customer_id == null || j.customer_id === selectedCust.id)
    : jobSearchResults;

  // ไซต์ของลูกค้า = งานที่ที่อยู่ (customer_area) ต่างกัน — รวมงานที่อยู่เดียวกันเป็นไซต์เดียว
  const custSites = useMemo(() => {
    const norm = (a: string | null | undefined) => String(a ?? "").replace(/\s+/g, " ").replace(/\s*\d{5}\s*$/, "").trim();
    const groups: { key: string; area: string; jobs: JobSearchResult[] }[] = [];
    for (const j of custJobs) {
      // ที่อยู่หน้างานจริง (จากคิวประเมินของงาน) มาก่อน — ตรงกับที่ฟอร์มเติมให้ตอนกดเลือก
      const siteAddr = (j.site_address ?? "").trim() || (j.customer_area ?? "").trim();
      const key = norm(siteAddr) || `#${j.id}`;
      const g = groups.find((x) => x.key === key);
      if (g) g.jobs.push(j); else groups.push({ key, area: siteAddr || "(ไม่มีที่อยู่)", jobs: [j] });
    }
    return groups;
  }, [custJobs]);

  // "เพิ่มผู้ช่วยเอง" inline form state
  const [addingAssistant, setAddingAssistant] = useState(false);
  const [managingAssist, setManagingAssist] = useState(false); // (ข้อ 1) โหมดลบรายชื่อผู้ช่วย
  const [newAssistantName, setNewAssistantName] = useState("");
  const [addAssistBusy, setAddAssistBusy] = useState(false);
  const [addAssistErr, setAddAssistErr] = useState("");

  // ref สำหรับ AbortController ของ suggestAuto
  const suggestAbortRef = useRef<AbortController | null>(null);
  // ref กันกดบันทึกรัว (synchronous ก่อน state busy re-render)
  const savingRef = useRef(false);

  // next = ลูกค้าไม่สะดวกตัวเลือกที่กำลังดูอยู่ ("slot" เฉพาะช่วงนั้น · "day" ทั้งวัน) → ขอตัวเลือกถัดไป ไม่ซ้ำกับที่เสนอไปแล้ว
  async function suggestAuto(next?: "slot" | "day") {
    const isNext = (next === "slot" || next === "day") && suggestOpts.length > 0 && !!suggestBaseRef.current;
    // ถ้ามีวันนัดอยู่แล้ว ถามก่อนเขียนทับ (กันเผลอกดทับวันที่ตกลงกับลูกค้า) — ขอตัวเลือกถัดไป = ตั้งใจเปลี่ยนอยู่แล้ว ไม่ต้องถาม
    if (!isNext && f.queue_date && !window.confirm("มีวันนัดอยู่แล้ว จะให้ระบบเสนอวัน/เวลาใหม่ทับไหม?")) return;
    // ตัวเลือกที่กำลังดู = ลูกค้าไม่สะดวก (ตามปุ่มที่กด) · ตัวเลือกอื่นที่เสนอไปแล้ว = ไม่เสนอช่วงนั้นซ้ำ
    const prevOpts: SuggestOpt[] = isNext
      ? suggestOpts.map((o, i): SuggestOpt => ({ ...o, rejected: i === suggestIdx ? (next === "day" || o.rejected === "day" ? "day" : "slot") : (o.rejected ?? "slot") }))
      : [];
    // ยกเลิก request เก่าถ้ายังค้างอยู่
    suggestAbortRef.current?.abort();
    const controller = new AbortController();
    suggestAbortRef.current = controller;

    setSuggesting(true); setSuggestMsg(""); if (!isNext) { setSuggestOpts([]); setSuggestIdx(0); }
    // timeout 10 วินาที
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
      let fromDate: string | null = null;
      const refMonth = f.queue_date ? f.queue_date.slice(0, 7) : (contextMonth ?? null);
      if (refMonth) {
        const firstDay = `${refMonth}-01`;
        const todayStr = (() => {
          const n = new Date();
          return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
        })();
        fromDate = firstDay >= todayStr ? firstDay : todayStr;
      }

      const base = isNext && suggestBaseRef.current ? suggestBaseRef.current
        : { sales_id: f.sales_id || null, time: (f.queue_time || "").slice(0, 5) || null, from_date: fromDate };
      suggestBaseRef.current = base;

      const r = await api.post<{
        queue_date: string; queue_time: string;
        sales_id: string; sales_name: string; reason: string;
        day_plan?: { queue_time: string | null; customer_name: string; address: string | null; job_type: string | null; job_size: string | null; km: number | null; min: number | null }[];
        day_notes?: string[];
        skipped?: string[];
      }>("/queue/suggest", {
        sales_id: base.sales_id,
        job_size: f.job_size || null,
        address: f.address || null,
        location_url: f.location_url || null,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        from_date: base.from_date,
        exclude_slots: prevOpts.map((o) => ({ date: o.date, time: o.rejected === "day" ? null : (o.time.slice(0, 5) as "10:00" | "14:00") })),
        exclude_id: entry?.id ?? null,   // แก้คิวเดิมแล้วกดเสนอ → ไม่นับช่องของตัวเอง
        // (ข้อ 12) ถ้าเลือกเวลาเอง (10:00/14:00) → ล็อกเวลานั้น ให้ระบบหาแค่วัน+โลเคชั่นใกล้
        // ไม่ส่งกับงานหลายจุด/เต็มวัน (MULTI ต้องจัดบ่ายก่อน, FULLDAY ต้องใช้ 2 slot)
        fixed_time:
          f.job_size === "MULTI" || f.job_size === "FULLDAY"
            ? null
            : (base.time as "10:00" | "14:00" | null),
      });
      clearTimeout(timeoutId);
      if (controller.signal.aborted) return;
      setF((s) => ({
        ...s,
        queue_date: r.data.queue_date,
        queue_time: r.data.queue_time,
        sales_id: isNext ? (base.sales_id || r.data.sales_id) : (s.sales_id || r.data.sales_id),
      }));
      setSuggestMsg("✓ " + (isNext ? "ตัวเลือกที่ " + (prevOpts.length + 1) + ": " : "") + r.data.reason);
      setSuggestOpts([...prevOpts, { date: r.data.queue_date, time: r.data.queue_time, sales: r.data.sales_name, sales_id: r.data.sales_id, reason: r.data.reason, rejected: null, items: r.data.day_plan ?? [], notes: r.data.day_notes ?? [], skipped: r.data.skipped ?? [] }]);
      setSuggestIdx(prevOpts.length);
    } catch (e) {
      clearTimeout(timeoutId);
      if (controller.signal.aborted) {
        setSuggestMsg("หมดเวลา — ลองใหม่อีกครั้ง");
      } else {
        setSuggestMsg(e instanceof Error ? e.message : "เสนอคิวไม่สำเร็จ");
      }
    } finally {
      if (!controller.signal.aborted) setSuggesting(false);
      else setSuggesting(false);
    }
  }

  // ---- เพิ่มเซลล์หลัก (MAIN) ใหม่ถาวรใน queue_sales ----
  async function addMainSales() {
    const trimmedName = newSalesName.trim();
    if (!trimmedName) { setAddSalesErr("กรุณาระบุชื่อเซลล์"); return; }

    // ชื่อซ้ำใน local list → เลือกตัวเดิมแทนสร้างซ้ำ
    const existing = localMain.find((s) => s.name.trim().toLowerCase() === trimmedName.toLowerCase());
    if (existing) {
      setF((s) => ({ ...s, sales_id: existing.id }));
      setAddingSales(false); setNewSalesName(""); setAddSalesErr("");
      return;
    }

    setAddSalesBusy(true); setAddSalesErr("");
    try {
      const code = trimmedName.toLowerCase().replace(/\s+/g, "_").slice(0, 20) || `s_${Date.now().toString(36)}`;
      const res = await api.post<{ id: string; name: string }>("/queue/sales", {
        name: trimmedName,
        code,
        team: newSalesTeam,
        role: "MAIN",
        active: true,
      });
      const newRecord: QueueSales = {
        id: res.data.id,
        name: res.data.name,
        code,
        team: newSalesTeam,
        role: "MAIN",
        active: true,
        start_label: null,
        start_lat: null,
        start_lng: null,
        profile_id: null,
        parent_sales_id: null,
      };
      setLocalMain((prev) => [...prev, newRecord]);
      setF((s) => ({ ...s, sales_id: res.data.id }));
      setAddingSales(false); setNewSalesName("");
    } catch (e) {
      setAddSalesErr(e instanceof Error ? e.message : "เพิ่มเซลล์ไม่สำเร็จ");
    } finally {
      setAddSalesBusy(false);
    }
  }

  // ---- ข้อ 3: Create a new ASSISTANT record in queue_sales ----
  async function addAssistant() {
    if (!newAssistantName.trim()) { setAddAssistErr("กรุณาระบุชื่อผู้ช่วย"); return; }

    // ตรวจชื่อซ้ำใน local list ก่อน — ถ้าซ้ำให้เลือกตัวเดิมแทนการสร้างซ้ำ
    const trimmedName = newAssistantName.trim();
    const existing = localAssistants.find(
      (a) => a.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (existing) {
      setF((s) => ({ ...s, assistant_id: existing.id }));
      setAddingAssistant(false);
      setNewAssistantName("");
      setAddAssistErr("");
      return;
    }

    setAddAssistBusy(true); setAddAssistErr("");
    try {
      const res = await api.post<{ id: string; name: string }>("/queue/sales", {
        name: trimmedName,
        code: trimmedName.toLowerCase().replace(/\s+/g, "_").slice(0, 20),
        team: "BKK",
        role: "ASSISTANT",
        active: true,
      });
      // เพิ่มเข้า local mirror ทันที และเลือกเป็นค่าที่เลือกอยู่
      const newRecord: QueueSales = {
        id: res.data.id,
        name: res.data.name,
        code: trimmedName.toLowerCase().replace(/\s+/g, "_").slice(0, 20),
        team: "BKK",
        role: "ASSISTANT",
        active: true,
        start_label: null,
        start_lat: null,
        start_lng: null,
        profile_id: null,
        parent_sales_id: null,
      };
      setLocalAssistants((prev) => [...prev, newRecord]);
      setF((s) => ({ ...s, assistant_id: res.data.id }));
      setAddingAssistant(false);
      setNewAssistantName("");
    } catch (e) {
      setAddAssistErr(e instanceof Error ? e.message : "เพิ่มผู้ช่วยไม่สำเร็จ");
    } finally {
      setAddAssistBusy(false);
    }
  }

  // (ข้อ 1) ลบผู้ช่วยเซลล์ — soft delete (active=false) คิวเก่าที่ผูกไว้ยังอยู่
  async function deleteAssistant(id: string, name: string) {
    if (!window.confirm(`ลบผู้ช่วย "${name}"?\n(จะหายจากรายชื่อ แต่คิวเก่าที่เคยเลือกไว้ยังอยู่ครบ)`)) return;
    try {
      await api.del(`/queue/sales?id=${id}`);
      setLocalAssistants((prev) => prev.filter((a) => a.id !== id));
      setF((s) => (s.assistant_id === id ? { ...s, assistant_id: "" } : s));
    } catch (e) {
      alert(e instanceof Error ? e.message : "ลบผู้ช่วยไม่สำเร็จ");
    }
  }

  /** ผูก/เลิกผูกไลน์ตามที่เลือกในฟอร์ม — เรียกหลังบันทึกคิวสำเร็จแล้วเท่านั้น · พลาด = คืนข้อความ ไม่ทำให้คิวล้ม */
  async function commitLine(plan: LinePlan | null, p: { tel: string | null; target_customer_id: number | null; customer_name: string }): Promise<string> {
    if (!plan) return "";
    const bad: string[] = [];
    const msg = (e: unknown) => (e instanceof Error ? e.message : "ไม่ทราบสาเหตุ");
    // เลิกผูกคนผิดก่อนเสมอ — ผูกคนใหม่พลาด ก็ยังไม่เหลือคนผิดค้างอยู่
    for (const id of plan.unlink) {
      try { await api.del(`/line/links/${id}`); }
      catch (e) { if (!(e instanceof ApiError && e.status === 404)) bad.push(msg(e)); }   // 404 = ถูกเลิกผูกไปแล้วจากอีกหน้า
    }
    const phone = phoneKey(p.tel) || null;
    if (plan.link && (phone || p.target_customer_id)) {
      try { await api.post("/line/links", { line_user_id: plan.link.line_user_id, phone_key: phone, customer_id: p.target_customer_id, label: p.customer_name.slice(0, 200) }); }
      catch (e) { bad.push(msg(e)); }
    }
    return bad.join(" · ");
  }

  async function save() {
    if (savingRef.current) return; // กันกดบันทึกรัว/ดับเบิลแท็ป
    const isOldAssess = jobCat === "ประเมินหน้างาน" && f.custMode === "old";
    const savedAsIs = editing && !siteTouched;   // เปิดคิวเดิมแล้วไม่แตะส่วนลูกค้า/หน้างาน

    // ---- validation ----
    if (jobCat === "เคลียร์แบบ") {
      if (!f.target_job_id) { setErr("กรุณาเลือกงานเดิม"); return; }
    } else if (jobCat === "ประเมินหน้างาน" && f.custMode === "old") {
      // เปิดคิวเดิมแล้วไม่ได้แตะส่วนลูกค้า/หน้างาน = ค่าที่บันทึกไว้ผ่านมาแล้ว ไม่ต้องให้เลือกซ้ำ
      if (!savedAsIs) {
        if (!selectedCust) { setErr("กรุณาค้นและเลือกลูกค้าเดิมก่อน"); return; }
        if (f.oldCustomerMode === "") { setErr("กรุณาเลือก: หน้างานเดิม หรือ หน้างานใหม่"); return; }
        if (f.oldCustomerMode === "existing_site" && siteInfoBusy) { setErr("กำลังโหลดข้อมูลหน้างานเดิม — รอสักครู่แล้วกดบันทึกอีกครั้ง"); return; }
        // หน้างานเดิม: ต้องมีไซต์ที่เลือก (หรือลูกค้ายังไม่มีงานเดิมเลย = กรอกที่อยู่เอง)
        if (f.oldCustomerMode === "existing_site" && !selectedJob && !noJobsForCust) {
          setErr(changingSite ? "ยังไม่ได้เลือกไซต์ — เลือกจากผลค้น หรือกด [ยกเลิก] ใต้ช่องค้นเพื่อใช้ไซต์เดิมที่เลือกไว้" : "กรุณาเลือกงาน/ไซต์เดิมก่อน");
          return;
        }
      }
      if (!f.customer_name.trim()) { setErr("กรุณาระบุชื่อลูกค้า"); return; }
    } else {
      if (!f.customer_name.trim()) { setErr("กรุณาระบุชื่อลูกค้า"); return; }
    }

    // ---- ข้อ 1: ตรวจ/ยืนยันก่อนเปลี่ยนสถานะเป็น DONE ----
    if (f.status === "DONE") {
      if (jobCat === "เคลียร์แบบ") {
        const ok = window.confirm(
          `ยืนยันปิดคิวเคลียร์แบบ?\nระบบจะผูกงาน${selectedJob ? ` "${selectedJob.job_code ?? selectedJob.customer_name}"` : "เดิม"}${f.clear_revise ? " และตั้ง design_state = REVISING" : ""}`
        );
        if (!ok) return;
      } else if (isAssessJobType(f.job_type)) {
        if (!f.queue_date) { setErr("กรุณาระบุวันที่นัดก่อนยืนยันประเมินเสร็จ"); return; }
        if (!f.sales_id) { setErr("กรุณาเลือกเซลล์ก่อนยืนยันประเมินเสร็จ"); return; }

        let confirmMsg: string;
        if (f.custMode === "old" && f.oldCustomerMode === "existing_site") {
          confirmMsg = `ยืนยันประเมินเสร็จ? สร้างงานใหม่ที่ไซต์เดิมของ "${selectedCust?.name ?? f.customer_name}"${selectedJob ? ` (อ้างอิงไซต์: ${selectedJob.job_code ?? selectedJob.customer_name})` : ""}`;
        } else if (f.custMode === "old") {
          confirmMsg = `ยืนยันประเมินเสร็จ? (ลูกค้าเก่า "${selectedCust?.name ?? f.customer_name}" — สร้างงานใหม่ใต้ลูกค้านี้)`;
        } else {
          confirmMsg = "ยืนยันว่าประเมินเสร็จ? ระบบจะสร้างลูกค้า + งานจริงทันที และย้อนกลับยาก";
        }
        const confirmed = window.confirm(confirmMsg);
        if (!confirmed) return;

        // เตือนถ้าไม่มีเบอร์โทร (เฉพาะลูกค้าใหม่ เพราะลูกค้าเก่าอาจไม่มีเบอร์ใหม่)
        const telRaw = f.tel.trim();
        if (!telRaw && f.custMode !== "old") {
          const telOk = window.confirm(
            "ยังไม่ได้ใส่เบอร์โทร ระบบจะถือเป็นลูกค้าใหม่เสมอ (เสี่ยงลูกค้าซ้ำ) — ยืนยัน?"
          );
          if (!telOk) return;
        }
      } else {
        const ok = window.confirm(
          `ปิดงานคิวนี้ (${f.job_type || "อื่นๆ"}) โดยไม่สร้างลูกค้า/งานในระบบ — ยืนยัน?`
        );
        if (!ok) return;
      }
    }

    // ---- ข้อ 2: ตรวจ conflict ร้าย (leave / full) ก่อน save ----
    const leaveConflicts = conflicts.filter((c) => c.kind === "leave");
    if (leaveConflicts.length > 0) {
      setErr("เซลล์ลาวันนี้ เปลี่ยนวัน/เซลล์ก่อน");
      return;
    }
    const fullConflicts = conflicts.filter((c) => c.kind === "full");
    if (fullConflicts.length > 0) {
      const reason = fullConflicts.map((c) => c.msg).join(" / ");
      const ok = window.confirm(`${reason} — ยืนยันบันทึกทับ?`);
      if (!ok) return;
    }
    // เตือนเมื่อ queue_date มีค่าแต่ queue_time ว่าง
    if (f.queue_date && !f.queue_time) {
      const slotOk = window.confirm("ยังไม่ได้เลือก slot เวลา (เช้า/บ่าย) — ยืนยันบันทึกโดยไม่ระบุเวลา?");
      if (!slotOk) return;
    }

    savingRef.current = true;
    setBusy(true); setErr("");
    const linePlan = linePlanRef.current;   // ไลน์ที่เลือก "ตอนกดบันทึก" — แก้ฟอร์มระหว่างรอบันทึกต้องไม่เปลี่ยนคนที่ผูก

    // ---- format เบอร์โทรก่อน save (ฟีเจอร์ C) ----
    const telFormatted = f.tel.trim() ? formatThaiPhone(f.tel) || null : null;

    // กัน edge: เลือก "อื่นๆ" แต่ไม่พิมพ์ → job_type="" จะถูกตีเป็นประเมิน เลย default เป็น "อื่นๆ"
    const jobTypeOut =
      jobCat === "เคลียร์แบบ" ? "เคลียร์แบบ" :
      jobCat === "อื่นๆ" && !f.job_type.trim() ? "อื่นๆ" :
      (f.job_type || null);

    const payload = {
      status: f.status,
      queue_date: f.queue_date || null,
      queue_time: f.queue_time || null,
      job_type: jobTypeOut,
      sales_id: f.sales_id || null,
      assistant_id: f.assistant_id || null,
      line_contact: f.line_contact || null,
      contact_channel: f.contact_channel || "LINE",
      lead_source: f.lead_source || null,                         // (0175) ไม่บังคับ
      lead_source_code: normLeadCode(f.lead_source_code) || null, // (0175) ไม่บังคับ
      customer_name: f.customer_name.trim(),
      tel: telFormatted,
      address: f.address || null,
      location_url: f.location_url || null,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      job_size: f.job_size || null,
      job_count: f.job_count !== "" && Number.isInteger(Number(f.job_count)) ? Number(f.job_count) : null,
      assess_fee: f.assess_fee && Number.isFinite(Number(f.assess_fee)) ? Number(f.assess_fee) : null,
      payment: f.payment || null,
      receipt_done: f.receipt_done,
      fee_paid: Number(f.assess_fee) > 0 ? f.fee_paid : false,   // ไม่มีค่าประเมิน = ไม่มีอะไรต้องชำระ (เจ้าของ 18 พ.ย.69)
      note_admin: f.note_admin || null,
      target_job_id: f.target_job_id || null,        // (0044) เคลียร์แบบเท่านั้น
      clear_revise: f.clear_revise,                  // (0044) — stripped server-side ก่อน .update()
      target_customer_id: f.target_customer_id ?? (isOldAssess && !savedAsIs && f.oldCustomerMode ? selectedCust?.id ?? null : null), // (0045) ลูกค้าเก่าหน้างานใหม่ + หน้างานเดิม
      // (0179) จำว่าเลือก หน้างานเดิม (ไซต์ไหน) / หน้างานใหม่ — เปิดคิวกลับมาแก้แล้วเห็นตามที่เลือก
      //   ไม่ได้แตะส่วนนี้ = ไม่ส่ง (คงค่าเดิม) · คิวลูกค้าใหม่ที่เพิ่งสร้าง = ไม่ส่ง
      ...(savedAsIs || !(isOldAssess || editing) ? {} : {
        site_mode: isOldAssess ? (f.oldCustomerMode === "existing_site" ? "EXISTING" : f.oldCustomerMode === "new_site" ? "NEW" : null) : null,
        site_ref_job_id: isOldAssess && f.oldCustomerMode === "existing_site" ? selectedJob?.id ?? null : null,
      }),
      old_customer: jobCat === "ประเมินหน้างาน" && f.custMode === "old_ext", // (0168) ลูกค้าเก่าไม่มีในระบบ
      // (0070) ออกเอกสารในนาม
      bill_choice: f.bill_choice,
      bill_kind: f.bill_choice === "COMPANY" ? "COMPANY" : "INDIVIDUAL",
      bill_name: f.bill_name || null,
      bill_tax_id: f.bill_tax_id || null,
      bill_branch: f.bill_branch || null,
      bill_address: f.bill_address || null,
      bill_postal: f.bill_postal || null,
    };
    // แจ้งผลตอนปิดงาน (ใช้ทั้ง edit และ "สร้างเป็นเสร็จเลย") — jobId = งานที่ promote สร้าง/ผูก
    const announceDone = (jobId: unknown) => {
      if (jobCat === "เคลียร์แบบ") {
        alert(jobId
          ? `ปิดคิวเคลียร์แบบแล้ว${f.clear_revise ? " — ตั้งสถานะแบบ: กำลังแก้ไข" : ""}\nงาน: ${selectedJob?.job_code ?? "(ไม่ทราบ code)"}`
          : "ปิดคิวแล้วแต่ผูกงานไม่สำเร็จ — แจ้งแอดมิน");
      } else if (isAssessJobType(payload.job_type)) {
        if (!jobId) { alert("เข้าประเมินเสร็จแล้วแต่ผูกงานไม่สำเร็จ — แจ้งแอดมิน"); return; }
        if (f.custMode === "old" && f.oldCustomerMode === "existing_site") {
          alert(`ประเมินเสร็จ — ผูกงานเดิม${selectedJob ? ` "${selectedJob.job_code ?? selectedJob.customer_name}"` : ""} + อัปเดต assess_date แล้ว`);
        } else if (f.custMode === "old") {
          alert(`ประเมินเสร็จ — สร้างงานใหม่ใต้ลูกค้า "${selectedCust?.name ?? f.customer_name}" (ลูกค้าเดิม ไม่เพิ่มซ้ำ)\nดูต่อได้ที่หน้า "ติดตามงาน"`);
        } else {
          alert("เข้าประเมินเสร็จ — บันทึกลูกค้าเข้าทะเบียน + สร้างงานในระบบให้แล้ว\nดูต่อได้ที่หน้า \"ติดตามงาน\" (ไม่ต้องกรอกซ้ำ)");
        }
      }
    };
    try {
      let doneJobId: unknown;
      // (0175) แถวที่ระบบตอบกลับไม่มีคอลัมน์ lead_source = ฐานข้อมูลยังไม่มีช่องนี้ → ค่าที่กรอกไม่ถูกเก็บ (คิวบันทึกแล้วตามปกติ)
      let leadNotSaved = false;
      const checkLead = (row: unknown) => {
        if ((payload.lead_source || payload.lead_source_code) && row && typeof row === "object" && "customer_name" in row && !("lead_source" in row)) leadNotSaved = true;
      };
      if (editing) {
        const r = await api.patch<{ id: string }>(`/queue/${entry!.id}`, payload);
        doneJobId = r.meta?.job_id;
        checkLead(r.data);
      } else {
        const c = await api.post<{ id: string }>("/queue", payload);
        checkLead(c.data);
        // ⚠ POST /api/queue "ไม่" รัน DONE→promote (มีเฉพาะ PATCH) → ถ้าสร้างเป็น "เสร็จ" เลย
        //    งานจะไม่ถูกสร้าง/ไม่ผูกลูกค้าเดิม/ไม่เข้าเขียนแบบ → ต้อง PATCH ซ้ำเพื่อ promote (บั๊กเจ้าของแจ้ง 4 ส.ค.)
        if (payload.status === "DONE" && c.data?.id) {
          const r = await api.patch<{ id: string }>(`/queue/${c.data.id}`, payload);
          doneJobId = r.meta?.job_id;
        }
      }
      // ยกเลิกคิว = ไม่ผูกไลน์
      const lineErr = (payload.status as string) === "CANCELLED" ? "" : await commitLine(linePlan, payload);
      if (payload.status === "DONE") announceDone(doneJobId);
      if (lineErr) alert(`บันทึกคิวแล้ว\n\nแต่ผูกไลน์ไม่สำเร็จ — ${lineErr}\nเปิดคิวนี้แล้วเลือกไลน์อีกครั้งได้ (ไม่ต้องลงคิวใหม่)`);
      // (0175) บอกให้รู้เฉย ๆ หลังบันทึกสำเร็จ — ไม่บล็อก ไม่ต้องกดซ้ำ
      if (leadNotSaved) alert("บันทึกคิวแล้ว\n\nแต่ยังเก็บ \"ลูกค้ามาจากไหน / รหัสแอด\" ไม่ได้ เพราะฐานข้อมูลยังไม่ได้เปิดใช้ช่องนี้ (ไฟล์ 0175_queue_lead_source.sql)\nแจ้งเจ้าของให้เปิดใช้ก่อน แล้วค่อยกรอกที่มาอีกครั้ง");
      onSaved((payload as { queue_date?: string | null }).queue_date ?? null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
      setBusy(false);
    } finally {
      savingRef.current = false;
    }
  }

  async function remove() {
    if (!entry || !confirm(`ลบคิวของ "${entry.customer_name}" ?\n(เอากลับมาได้ที่ปุ่ม "ประวัติคิว")`)) return;
    setBusy(true); setErr("");
    try {
      await api.del(`/queue/${entry.id}`);
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "ลบไม่สำเร็จ");
      setBusy(false);
    }
  }

  // ตรวจว่า payment ที่บันทึกอยู่ไม่ตรงกับ 4 ตัวเลือก → เพิ่มเป็น option แรก (กันข้อมูลหาย)
  const paymentNotInList = f.payment && !(PAYMENT_OPTIONS as readonly string[]).includes(f.payment);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <div className="absolute inset-0 scrim" onClick={onClose} />
      <div className="relative w-full max-w-2xl max-h-[92dvh] overflow-y-auto glass rounded-2xl p-5 sm:p-6 fade-in">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-brand-dark flex items-center gap-2">
            <Icon name="calendar" size={18} />
            {readOnly ? "รายละเอียดคิว" : editing ? "แก้ไขคิว" : "เพิ่มคิวงาน"}
          </h2>
          <button onClick={onClose} aria-label="ปิด" className="press text-ink-3 hover:text-ink rounded-lg p-1">
            <Icon name="close" size={18} />
          </button>
        </div>

        <fieldset disabled={readOnly} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm border-0 p-0 m-0 min-w-0">

          {/* ---- วางข้อความ → เติมข้อมูลอัตโนมัติ ---- */}
          {!readOnly && (
            <div className="sm:col-span-2">
              <details open={!editing} className="rounded-xl border border-brand/20 bg-brand/5">
                <summary className="cursor-pointer select-none px-3 py-2 text-sm font-semibold text-brand-dark flex items-center gap-1.5">
                  <Icon name="clipboard" size={15} /> วางข้อความลูกค้า → เติมข้อมูลให้อัตโนมัติ
                </summary>
                <div className="px-3 pb-3 space-y-2">
                  <textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    rows={4}
                    placeholder={"วางทั้งก้อนได้เลย เช่น\nK.Avinash 082-271-4312\nเลขที่ 144/160 ... ตำบลกะทู้ อำเภอกะทู้ ภูเก็ต 83120\nhttps://maps.app.goo.gl/...\nFB Avinash Pednekar"}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-ink outline-none focus:ring-2 focus:ring-brand/40"
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    <button type="button" onClick={applyPaste} disabled={!pasteText.trim()}
                      className="press inline-flex items-center gap-1.5 rounded-lg bg-brand text-white px-3.5 py-2 text-sm font-semibold disabled:opacity-40">
                      <Icon name="check" size={15} /> เติมข้อมูลให้อัตโนมัติ
                    </button>
                    {pasteText && <button type="button" onClick={() => { setPasteText(""); setPasteMsg(""); }} className="press text-xs text-ink-3 hover:text-ink">ล้าง</button>}
                    {pasteMsg && <span className="text-[11px] text-emerald-700">{pasteMsg}</span>}
                  </div>
                </div>
              </details>
            </div>
          )}

          {/* ---- ประเภทงาน (ย้ายขึ้นก่อน เพื่อ jobCat เคลียร์แบบ เปลี่ยน UI ลูกค้า) ---- */}
          <Field group label="ประเภทงาน">
            <div className="space-y-1.5">
              <select
                value={jobCat}
                onChange={(e) => switchJobCat(e.target.value as JobCat)}
                className={inp}>
                <option value="ประเมินหน้างาน">ประเมินหน้างาน</option>
                <option value="โชว์รูม">โชว์รูม</option>
                <option value="เคลียร์แบบ">เคลียร์แบบ</option>
                <option value="อื่นๆ">อื่นๆ (พิมพ์เอง)</option>
              </select>
              {jobCat === "อื่นๆ" && (
                <input
                  value={f.job_type}
                  onChange={(e) => set("job_type", e.target.value)}
                  placeholder="ระบุประเภทงาน เช่น วัดพื้นที่"
                  className={inp}
                />
              )}
              {jobCat !== "ประเมินหน้างาน" && jobCat !== "เคลียร์แบบ" && (
                <p className="text-[11px] text-ink-3">ℹ️ ประเภทนี้ไม่เข้าระบบลูกค้า (ไม่สร้างใบเสนอ/แบบตอนปิดงาน)</p>
              )}
            </div>
          </Field>

          {/* ---- ชื่อลูกค้า หรือ ค้นงานเดิม (เคลียร์แบบ) ---- */}
          {jobCat === "เคลียร์แบบ" ? (
            <Field group label="ค้นงานเดิม *" wide>
              {/* (BUG-1) แจ้งเมื่อ edit แล้วมี target_job_id อยู่แล้ว แต่ยังไม่ได้ค้นใหม่ */}
              {editing && f.target_job_id && !selectedJob && (
                <div className="mb-2 glass-soft rounded-xl px-3 py-2.5 flex items-start gap-2 border border-sky-200">
                  <Icon name="info" size={14} className="shrink-0 mt-0.5 text-sky-600" />
                  <p className="text-xs text-sky-700">
                    ผูกงานเดิมไว้แล้ว — กดเปลี่ยนโหมดถ้าต้องการแก้ (ไม่แตะ = คงค่าเดิม)
                  </p>
                </div>
              )}
              {selectedJob ? (
                /* การ์ดงานที่เลือกแล้ว */
                <div className="glass-soft rounded-xl px-3 py-2.5 flex items-start gap-2.5">
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-brand-dark text-sm">
                      {selectedJob.job_code ?? "—"} · {selectedJob.customer_name}
                    </div>
                    <div className="text-xs text-ink-3 mt-0.5">
                      แบบ: {DESIGN_STATE_LABEL[selectedJob.design_state] ?? selectedJob.design_state}
                      {selectedJob.customer_tel && ` · ${selectedJob.customer_tel}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearTargetJob}
                    className="press shrink-0 text-xs text-ink-3 hover:text-red-600 px-1.5 py-1 rounded-lg"
                  >
                    [เปลี่ยน]
                  </button>
                </div>
              ) : (
                /* ช่องค้นหา */
                <div className="space-y-1.5">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none">
                      <Icon name="search" size={14} />
                    </span>
                    <input
                      value={jobSearch}
                      onChange={(e) => setJobSearch(e.target.value)}
                      placeholder="พิมพ์ชื่อลูกค้า หรือเบอร์โทร…"
                      className={`${inp} pl-8`}
                    />
                    {jobSearchBusy && (
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3">
                        <Icon name="refresh" size={13} className="animate-spin" />
                      </span>
                    )}
                  </div>
                  {jobSearchResults.length > 0 && (
                    <div className="glass-soft rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                      {jobSearchResults.map((j) => (
                        <button
                          key={j.id}
                          type="button"
                          onClick={() => selectTargetJob(j)}
                          className="w-full text-left px-3 py-2.5 hover:bg-white/60 border-b border-gray-100 last:border-0 transition-colors"
                        >
                          <div className="font-semibold text-sm text-brand-dark">
                            {j.job_code ?? "—"} · {j.customer_name}
                          </div>
                          <div className="text-xs text-ink-3 mt-0.5">
                            แบบ: {DESIGN_STATE_LABEL[j.design_state] ?? j.design_state}
                            {j.customer_tel && ` · ${j.customer_tel}`}
                            {j.customer_area && ` · ${j.customer_area}`}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  {jobSearch.trim() && !jobSearchBusy && jobSearchResults.length === 0 && (
                    <p className="text-xs text-ink-3">ไม่พบงาน — ลองค้นด้วยชื่อหรือเบอร์อื่น</p>
                  )}
                </div>
              )}
              {/* toggle มีแก้ใบเสนอ + แบบ */}
              <label className="flex items-center gap-2 mt-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={f.clear_revise}
                  onChange={(e) => set("clear_revise", e.target.checked)}
                  className="w-4 h-4 accent-brand"
                />
                <span className="text-xs text-ink-2">มีแก้ใบเสนอ + แบบ (ตั้ง REVISING อัตโนมัติตอนปิดคิว)</span>
              </label>
            </Field>
          ) : jobCat === "ประเมินหน้างาน" ? (
            /* ---- ประเมินหน้างาน: ลูกค้าใหม่ / ลูกค้าเก่า ---- */
            <Field group label="ลูกค้า *" wide>
              {/* toggle ลูกค้าใหม่ / ลูกค้าเก่า */}
              <div className="flex gap-2 mb-2">
                {(["new", "old", "old_ext"] as CustMode[]).map((mode) => {
                  const isActive = f.custMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => switchCustMode(mode)}
                      className={`press flex-1 rounded-lg px-3 py-2 text-sm font-semibold border transition-colors min-h-[44px]
                        ${isActive
                          ? "bg-brand text-white border-brand"
                          : "glass-soft text-ink-2 hover:bg-white/60"
                        }`}
                    >
                      {CUST_MODE_LABEL[mode]}
                    </button>
                  );
                })}
              </div>
              {f.custMode === "old_ext" && (
                <div className="text-xs text-violet-800 bg-violet-50 rounded-lg px-2.5 py-1.5 mb-2">
                  ลูกค้าเก่าที่ไม่มีชื่อในทะเบียน — กรอกข้อมูลเหมือนลูกค้าใหม่ ระบบจะติดแท็ก "ลูกค้าเก่า" ให้คนทำใบเสนอ/เช็คลิสต์/แบบเห็น
                </div>
              )}

              {f.custMode !== "old" ? (
                /* ลูกค้าใหม่ — พิมพ์ชื่อเอง (+ เตือนถ้าทะเบียนมีชื่อนี้อยู่แล้ว) */
                <div className="space-y-1.5">
                  <input
                    value={f.customer_name}
                    onChange={(e) => set("customer_name", e.target.value)}
                    placeholder="คุณ…"
                    className={inp}
                  />
                  {nameDup.length > 0 && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 space-y-1.5">
                      <p className="text-xs text-amber-800 font-semibold">ทะเบียนมีชื่อนี้อยู่แล้ว — ถ้าเป็นคนเดียวกัน กดใช้แถวเดิม (กันลูกค้าซ้ำ)</p>
                      {nameDup.map((c) => (
                        <div key={c.id} className="flex items-center gap-2">
                          <div className="flex-1 min-w-0 text-xs text-amber-900 truncate">
                            {c.name} <span className="text-amber-700">#{c.id}</span>{c.phone ? ` · ${formatThaiPhone(c.phone)}` : " · ไม่มีเบอร์"}{c.address ? ` · ${c.address}` : ""}
                          </div>
                          <button type="button"
                            onClick={() => {
                              setF((s) => ({ ...s, custMode: "old", oldCustomerMode: "", target_job_id: null, target_customer_id: null }));
                              setNameDup([]);
                              selectCustomer(c);
                            }}
                            className="press shrink-0 rounded-lg bg-amber-600 text-white px-2.5 py-1 text-[11px] font-semibold">
                            ใช้ลูกค้าเดิมนี้
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                /* ลูกค้าเก่า — ค้น → เลือก → เลือก mode หน้างาน */
                <div className="space-y-2.5">
                  {/* เปิดคิวเดิม: กำลังโหลดลูกค้าที่ผูกไว้ */}
                  {restoringCust && !selectedCust && (
                    <div className="glass-soft rounded-xl px-3 py-2.5 flex items-center gap-2 text-sky-600">
                      <Icon name="refresh" size={14} className="animate-spin shrink-0" />
                      <span className="text-xs">กำลังโหลดลูกค้าเดิมที่ผูกไว้…</span>
                    </div>
                  )}
                  {/* โหลดลูกค้าที่ผูกไว้ไม่ขึ้น — ค่าเดิมยังอยู่ บันทึกได้ */}
                  {editing && !selectedCust && !restoringCust && !siteTouched && (f.target_customer_id != null || f.target_job_id != null) && (
                    <div className="glass-soft rounded-xl px-3 py-2.5 flex items-start gap-2 border border-sky-200">
                      <Icon name="info" size={14} className="shrink-0 mt-0.5 text-sky-600" />
                      <p className="text-xs text-sky-700">
                        คิวนี้ผูกลูกค้าเดิมไว้แล้ว — ไม่แตะส่วนนี้ = คงค่าเดิม บันทึกได้เลย · จะเปลี่ยนลูกค้าค่อยค้นใหม่ด้านล่าง
                      </p>
                    </div>
                  )}
                  {/* ค้นลูกค้า */}
                  {restoringCust && !selectedCust ? null : !selectedCust ? (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none">
                          <Icon name="search" size={14} />
                        </span>
                        <input
                          value={custSearch}
                          onChange={(e) => setCustSearch(e.target.value)}
                          placeholder="พิมพ์ชื่อลูกค้า หรือเบอร์โทร…"
                          className={`${inp} pl-8`}
                        />
                        {custSearchBusy && (
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3">
                            <Icon name="refresh" size={13} className="animate-spin" />
                          </span>
                        )}
                      </div>
                      {custSearchResults.length > 0 && (
                        <div className="glass-soft rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                          {custSearchResults.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => selectCustomer(c)}
                              className="w-full text-left px-3 py-2.5 hover:bg-white/60 border-b border-gray-100 last:border-0 transition-colors"
                            >
                              <div className="font-semibold text-sm text-brand-dark">{c.name}</div>
                              <div className="text-xs text-ink-3 mt-0.5">
                                {c.phone && `โทร: ${c.phone}`}
                                {c.address && ` · ${c.address}`}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                      {custSearch.trim() && !custSearchBusy && custSearchResults.length === 0 && (
                        <p className="text-xs text-ink-3">ไม่พบลูกค้า — ลองค้นด้วยชื่อหรือเบอร์อื่น</p>
                      )}
                    </div>
                  ) : (
                    /* การ์ดลูกค้าที่เลือกแล้ว */
                    <div className="glass-soft rounded-xl px-3 py-2.5 flex items-start gap-2.5">
                      <div className="flex-1 min-w-0">
                        <div className="font-semibold text-brand-dark text-sm">{selectedCust.name}</div>
                        <div className="text-xs text-ink-3 mt-0.5">
                          {selectedCust.phone && `โทร: ${selectedCust.phone}`}
                          {selectedCust.address && ` · ${selectedCust.address}`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={clearCustomer}
                        className="press shrink-0 text-xs text-ink-3 hover:text-red-600 px-1.5 py-1 rounded-lg"
                      >
                        [เปลี่ยน]
                      </button>
                    </div>
                  )}

                  {/* เลือก mode หน้างาน (แสดงเมื่อเลือกลูกค้าแล้ว) */}
                  {selectedCust && (
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-ink-2">เลือกหน้างาน:</p>
                      <div className="flex gap-2">
                        {(["existing_site", "new_site"] as OldCustomerMode[]).map((mode) => {
                          if (!mode) return null;
                          const isActive = f.oldCustomerMode === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => selectOldCustomerMode(mode)}
                              className={`press flex-1 rounded-lg px-2 py-2 text-sm font-semibold border transition-colors min-h-[44px]
                                ${isActive
                                  ? "bg-sky-600 text-white border-sky-600"
                                  : "glass-soft text-ink-2 hover:bg-white/60"
                                }`}
                            >
                              {mode === "existing_site" ? "หน้างานเดิม" : "หน้างานใหม่"}
                            </button>
                          );
                        })}
                      </div>
                      {f.oldCustomerMode === "" && editing && !siteTouched && (
                        <p className="text-[11px] text-ink-2 bg-white/50 rounded-lg px-2.5 py-1.5">
                          คิวนี้ผูกลูกค้าเดิมไว้แล้ว (บันทึกไว้ก่อนระบบจำหน้างาน) — บันทึกได้เลย · กดเลือกเฉพาะตอนจะเปลี่ยนหน้างาน
                        </p>
                      )}
                      {f.oldCustomerMode === "existing_site" && (
                        <p className="text-[11px] text-sky-700 bg-sky-50 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                          <Icon name="info" size={12} />
                          สร้างงานใหม่ที่ไซต์เดิม (ดึงที่อยู่/โลเคชั่น/คอนแทคเดิมมาให้)
                        </p>
                      )}
                      {f.oldCustomerMode === "new_site" && (
                        <p className="text-[11px] text-emerald-700 bg-emerald-50 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                          <Icon name="info" size={12} />
                          สร้างงานใหม่ใต้ลูกค้าเดิม — ลูกค้าไม่เพิ่มซ้ำ
                        </p>
                      )}
                    </div>
                  )}

                  {/* ไซต์อ้างอิง (เมื่อเลือก หน้างานเดิม) — auto-pick งานล่าสุด, เปลี่ยนได้ */}
                  {selectedCust && f.oldCustomerMode === "existing_site" && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-ink-2">ไซต์อ้างอิง</p>

                      {/* กำลังโหลด auto */}
                      {siteInfoBusy && !selectedJob && (
                        <div className="glass-soft rounded-xl px-3 py-2.5 flex items-center gap-2 text-sky-600">
                          <Icon name="refresh" size={14} className="animate-spin shrink-0" />
                          <span className="text-xs">กำลังโหลดไซต์ล่าสุด…</span>
                        </div>
                      )}

                      {/* auto-picked แล้ว — โชว์การ์ด */}
                      {selectedJob && !changingSite && (
                        <div className="glass-soft rounded-xl px-3 py-2.5 flex items-start gap-2.5">
                          {siteInfoBusy && (
                            <span className="shrink-0 text-sky-500 mt-0.5">
                              <Icon name="refresh" size={14} className="animate-spin" />
                            </span>
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="font-semibold text-brand-dark text-sm">
                              ไซต์อ้างอิง: {selectedJob.job_code ?? "—"} · {selectedJob.site_address || selectedJob.customer_area || selectedJob.customer_name}
                            </div>
                            <div className="text-xs text-ink-3 mt-0.5">
                              {selectedJob.customer_name}
                              {selectedJob.customer_tel && ` · ${selectedJob.customer_tel}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={clearTargetJob}
                            className="press shrink-0 text-xs text-ink-3 hover:text-sky-600 px-1.5 py-1 rounded-lg"
                          >
                            [ค้นงานอื่น]
                          </button>
                        </div>
                      )}

                      {/* ลูกค้ามีหลายไซต์ → เลือกไซต์ตรง ๆ (ไม่ต้องพิมพ์ค้น) */}
                      {(custSites.length > 1 || (custSites.length === 1 && !selectedJob && !siteInfoBusy)) && !changingSite && (
                        <div className="space-y-1">
                          <p className="text-[11px] text-ink-3">ลูกค้านี้มี {custSites.length} หน้างาน — เลือกไซต์ที่จะไป:</p>
                          <div className="glass-soft rounded-xl overflow-hidden">
                            {custSites.map((g) => {
                              const active = !!selectedJob && g.jobs.some((j) => j.id === selectedJob.id);
                              return (
                                <button
                                  key={g.key}
                                  type="button"
                                  onClick={() => { if (!active && selectedCust) void selectTargetJob(g.jobs[0], { existingSiteCustId: selectedCust.id }); }}
                                  className={`w-full text-left px-3 py-2 border-b border-gray-100 last:border-0 transition-colors flex items-start gap-2 ${active ? "bg-sky-600 text-white" : "hover:bg-white/60"}`}
                                >
                                  <span className={`shrink-0 mt-0.5 text-[11px] font-bold ${active ? "text-white" : "text-sky-600"}`}>{active ? "●" : "○"}</span>
                                  <span className="flex-1 min-w-0">
                                    <span className={`block text-xs leading-snug ${active ? "text-white" : "text-brand-dark"}`}>{g.area}</span>
                                    <span className={`block text-[11px] mt-0.5 ${active ? "text-white/80" : "text-ink-3"}`}>
                                      {g.jobs.map((j) => j.job_code ?? "—").join(", ")}{g.jobs[0].customer_tel ? ` · ${g.jobs[0].customer_tel}` : ""}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* โหลดหน้างานเดิมไม่ขึ้น — ลูกค้าที่เลือกยังอยู่ กดลองใหม่ได้ */}
                      {(siteLoadErr || (custJobs.length === 0 && !noJobsForCust && !changingSite)) && !selectedJob && !siteInfoBusy && (
                        <div className="glass-soft rounded-xl px-3 py-2 flex items-center gap-2 border border-red-200">
                          <p className="flex-1 text-xs text-red-700">
                            {siteLoadErr ? "โหลดหน้างานเดิมของลูกค้าไม่สำเร็จ" : "ยังไม่ได้โหลดหน้างานเดิมของลูกค้า"} — ลูกค้าที่เลือกยังอยู่ กดปุ่มขวาได้เลย
                          </p>
                          <button type="button" onClick={() => { if (selectedCust) void autoLoadLatestJob(selectedCust.id); }}
                            className="press shrink-0 rounded-lg bg-sky-600 text-white px-2.5 py-1 text-[11px] font-semibold">
                            {siteLoadErr ? "ลองใหม่" : "โหลดหน้างาน"}
                          </button>
                        </div>
                      )}

                      {/* ไม่มีงานเลย — โน้ต + ให้กรอกเอง */}
                      {noJobsForCust && !selectedJob && !siteInfoBusy && (
                        <div className="glass-soft rounded-xl px-3 py-2 flex items-start gap-2 border border-amber-200">
                          <Icon name="info" size={13} className="shrink-0 mt-0.5 text-amber-600" />
                          <p className="text-xs text-amber-700">
                            ลูกค้านี้ยังไม่มีงานเดิมในระบบ — กรอกที่อยู่/โลเคชั่นเองด้านล่าง
                          </p>
                        </div>
                      )}

                      {/* search box — แสดงเมื่อกำลังเปลี่ยนไซต์ */}
                      {changingSite && (
                        <div className="space-y-1.5">
                          <div className="relative">
                            <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-3 pointer-events-none">
                              <Icon name="search" size={14} />
                            </span>
                            <input
                              value={jobSearch}
                              onChange={(e) => setJobSearch(e.target.value)}
                              placeholder="พิมพ์ชื่อลูกค้า หรือเบอร์โทร…"
                              className={`${inp} pl-8`}
                            />
                            {jobSearchBusy && (
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-3">
                                <Icon name="refresh" size={13} className="animate-spin" />
                              </span>
                            )}
                          </div>
                          {siteSearchResults.length > 0 && (
                            <div className="glass-soft rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                              {siteSearchResults.map((j) => (
                                <button
                                  key={j.id}
                                  type="button"
                                  onClick={() => selectTargetJob(j)}
                                  className="w-full text-left px-3 py-2.5 hover:bg-white/60 border-b border-gray-100 last:border-0 transition-colors"
                                >
                                  <div className="font-semibold text-sm text-brand-dark">
                                    {j.job_code ?? "—"} · {j.customer_name}
                                  </div>
                                  <div className="text-xs text-ink-3 mt-0.5">
                                    แบบ: {DESIGN_STATE_LABEL[j.design_state] ?? j.design_state}
                                    {j.customer_tel && ` · ${j.customer_tel}`}
                                    {(j.site_address || j.customer_area) && ` · ${j.site_address || j.customer_area}`}
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                          {jobSearch.trim() && !jobSearchBusy && siteSearchResults.length === 0 && (
                            <p className="text-xs text-ink-3">
                              {jobSearchResults.length > 0
                                ? "เจอแต่งานของลูกค้าคนอื่น — ถ้าจะเปลี่ยนลูกค้า กด [เปลี่ยน] ที่การ์ดลูกค้าด้านบน"
                                : "ไม่พบงาน — ลองค้นด้วยชื่อหรือเบอร์อื่น"}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setChangingSite(false);
                              setJobSearch("");
                              setJobSearchResults([]);
                              // กู้งานที่ auto-pick ไว้ก่อนหน้า (ถ้ามี)
                              if (lastAutoJobRef.current) {
                                setSelectedJob(lastAutoJobRef.current);
                              }
                            }}
                            className="press text-xs text-ink-3 hover:text-ink-1 px-1.5 py-1 rounded-lg"
                          >
                            [ยกเลิก]
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ชื่อลูกค้า (auto-fill จากลูกค้าเดิม แต่แก้ได้) */}
                  {selectedCust && (
                    <div>
                      <p className="text-xs font-medium text-ink-2 mb-1">
                        {f.oldCustomerMode === "new_site" ? "ชื่อลูกค้า (แก้ได้ถ้าต่าง)" : "ชื่อลูกค้า"}
                      </p>
                      <input
                        value={f.customer_name}
                        onChange={(e) => set("customer_name", e.target.value)}
                        placeholder="คุณ…"
                        className={inp}
                        readOnly={f.oldCustomerMode === "existing_site" && !!selectedJob}
                      />
                    </div>
                  )}
                </div>
              )}
            </Field>
          ) : (
            <Field label="ชื่อลูกค้า *" wide>
              <input value={f.customer_name} onChange={(e) => set("customer_name", e.target.value)}
                placeholder="คุณ…" className={inp} />
            </Field>
          )}

          {/* Main sales rep (role=MAIN only) — เพิ่มเซลล์ใหม่เองได้ */}
          <Field group label="เซลล์">
            {addingSales ? (
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    value={newSalesName}
                    onChange={(e) => setNewSalesName(e.target.value)}
                    placeholder="ชื่อเซลล์ใหม่"
                    className={`${inp} flex-1`}
                  />
                  <select value={newSalesTeam} onChange={(e) => setNewSalesTeam(e.target.value as QueueTeam)}
                    className="glass-soft rounded-lg px-2 py-1.5 text-xs outline-none shrink-0">
                    <option value="BKK">กทม.</option>
                    <option value="PHUKET">ภูเก็ต</option>
                  </select>
                  <button type="button" onClick={addMainSales} disabled={addSalesBusy}
                    className="press glass-soft rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-dark disabled:opacity-60 shrink-0">
                    {addSalesBusy ? "…" : "บันทึก"}
                  </button>
                  <button type="button" onClick={() => { setAddingSales(false); setNewSalesName(""); setAddSalesErr(""); }}
                    className="press glass-soft rounded-lg px-2 text-xs text-ink-3 shrink-0">
                    <Icon name="close" size={13} />
                  </button>
                </div>
                {addSalesErr && <p className="text-[11px] text-red-600">{addSalesErr}</p>}
              </div>
            ) : (
              <div className="flex gap-1.5">
                <select value={f.sales_id} onChange={(e) => set("sales_id", e.target.value)} className={`${inp} flex-1`}>
                  <option value="">— ยังไม่ระบุ —</option>
                  {mainSales.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.team === "PHUKET" ? "ภูเก็ต" : "กทม."})
                    </option>
                  ))}
                </select>
                {!readOnly && (
                  <button type="button" onClick={() => setAddingSales(true)}
                    className="press glass-soft rounded-lg px-2.5 text-xs text-ink-2 shrink-0"
                    title="เพิ่มเซลล์เอง">
                    <Icon name="plus" size={14} />
                  </button>
                )}
              </div>
            )}
          </Field>

          {/* Assistant (role=ASSISTANT) หรือเซลล์หลักคนอื่นที่ไปด้วย (เซลล์รอง · เจ้าของ 9 พ.ย.69) — เก็บช่องเดียว assistant_id */}
          <Field group label="ผู้ช่วย / เซลล์รอง (ไปด้วย)">
            {addingAssistant ? (
              <div className="space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    value={newAssistantName}
                    onChange={(e) => setNewAssistantName(e.target.value)}
                    placeholder="ชื่อผู้ช่วย"
                    className={`${inp} flex-1`}
                  />
                  <button type="button" onClick={addAssistant} disabled={addAssistBusy}
                    className="press glass-soft rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-dark disabled:opacity-60">
                    {addAssistBusy ? "…" : "บันทึก"}
                  </button>
                  <button type="button" onClick={() => { setAddingAssistant(false); setNewAssistantName(""); setAddAssistErr(""); }}
                    className="press glass-soft rounded-lg px-2 text-xs text-ink-3">
                    <Icon name="close" size={13} />
                  </button>
                </div>
                {addAssistErr && <p className="text-[11px] text-red-600">{addAssistErr}</p>}
              </div>
            ) : managingAssist ? (
              /* (ข้อ 1) โหมดจัดการ — ลิสต์ชื่อผู้ช่วยทั้งหมด กดลบได้ทีละคน */
              <div className="space-y-1.5">
                {localAssistants.length === 0 ? (
                  <p className="text-[11px] text-ink-3 px-1 py-1.5">ยังไม่มีผู้ช่วยในระบบ</p>
                ) : (
                  localAssistants.map((a) => (
                    <div key={a.id} className="flex items-center gap-2 glass-soft rounded-lg px-2.5 py-1.5">
                      <span className="flex-1 text-sm truncate">{a.name}</span>
                      <button type="button" onClick={() => deleteAssistant(a.id, a.name)}
                        className="press inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-red-600 bg-red-50 border border-red-200 shrink-0"
                        title={`ลบ ${a.name}`}>
                        <Icon name="trash" size={13} /> ลบ
                      </button>
                    </div>
                  ))
                )}
                <button type="button" onClick={() => setManagingAssist(false)}
                  className="press text-xs font-semibold text-brand-dark underline px-1 pt-0.5">เสร็จ</button>
              </div>
            ) : (
              <div className="flex gap-1.5">
                <select value={f.assistant_id} onChange={(e) => set("assistant_id", e.target.value)}
                  className={`${inp} flex-1`}>
                  <option value="">— ไม่มีผู้ช่วย/เซลล์รอง —</option>
                  {localAssistants.length > 0 && (
                    <optgroup label="ผู้ช่วย">
                      {localAssistants.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="เซลล์รอง (เซลล์อีกคนไปด้วย)">
                    {localMain.filter((s) => s.id !== f.sales_id).map((s) => (
                      <option key={s.id} value={s.id}>{s.name}{s.team === "PHUKET" ? " (ภูเก็ต)" : ""}</option>
                    ))}
                  </optgroup>
                </select>
                {!readOnly && localAssistants.length > 0 && (
                  <button type="button" onClick={() => setManagingAssist(true)}
                    className="press rounded-lg px-2.5 text-xs text-red-600 bg-red-50 border border-red-200 shrink-0"
                    title="จัดการ/ลบรายชื่อผู้ช่วย">
                    <Icon name="trash" size={14} />
                  </button>
                )}
                {!readOnly && (
                  <button type="button" onClick={() => setAddingAssistant(true)}
                    className="press glass-soft rounded-lg px-2.5 text-xs text-ink-2 shrink-0"
                    title="เพิ่มผู้ช่วยเอง">
                    <Icon name="plus" size={14} />
                  </button>
                )}
              </div>
            )}
          </Field>

          {!readOnly && (
            <Field group label="จัดวันอัตโนมัติ (เสนอวันว่างเร็วสุดตามกฎ)" wide>
              <button type="button" onClick={() => suggestAuto()} disabled={suggesting}
                className="press inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-60"
                style={{ background: "#1F4E78" }}>
                <Icon name="calendar" size={15} />
                {suggesting ? "กำลังหา…" : "เสนอวัน-เวลา-เซลล์ ที่ว่างเร็วสุด"}
              </button>
              <p className="text-[11px] mt-1.5 text-ink-3">
                เลือกเซลล์/เวลาเองไว้ก่อนได้ → ระบบจะหาแค่วันที่ใกล้สุด · งานหลายจุดจะจัดบ่ายให้อัตโนมัติ
              </p>
              {suggestMsg && <p className="text-[11px] mt-1 text-ink-2">{suggestMsg}</p>}
              {suggestPlan && (
                <div className="mt-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2.5">
                  {/* ตัวเลือกที่เสนอไปแล้ว (เจ้าของ 8 ธ.ค.69) — กดเพื่อย้อนกลับไปใช้ตัวเลือกนั้น */}
                  {suggestOpts.length > 1 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {suggestOpts.map((o, i) => (
                        <button key={i} type="button" onClick={() => pickSuggestOpt(i)}
                          className={"press rounded-lg border px-2 py-1 text-[11.5px] leading-tight text-left " + (i === suggestIdx ? "border-sky-700 bg-sky-700 text-white" : "border-slate-300 bg-white text-ink-2")}>
                          <span className="font-semibold">ตัวเลือก {i + 1}</span> · {optDayShort(o.date)} {f.job_size === "FULLDAY" ? "ทั้งวัน" : o.time === "14:00" ? "บ่าย" : "เช้า"} · {o.sales}
                          {o.rejected && <span className={"block " + (i === suggestIdx ? "text-white/85" : "text-rose-700")}>{o.rejected === "day" ? "ลูกค้าไม่สะดวกทั้งวัน" : "ลูกค้าไม่สะดวก"}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="text-[12px] font-semibold text-sky-800">
                    ตารางของ {suggestPlan.sales} วัน {suggestPlan.date.split("-").reverse().join("/")} — {suggestPlan.items.length ? `มีคิวอยู่แล้ว ${suggestPlan.items.length} คิว` : "ยังไม่มีคิวอื่น (ว่างทั้งวัน)"}
                  </div>
                  {suggestPlan.notes.length > 0 && (
                    <ul className="text-[11.5px] text-amber-800 mt-1 space-y-0.5">
                      {suggestPlan.notes.map((n, i) => <li key={i} className="leading-snug">• {n}</li>)}
                    </ul>
                  )}
                  <ul className="mt-1.5 space-y-1">
                    {[...suggestPlan.items.map((it) => ({ ...it, isNew: false })), { queue_time: suggestPlan.time, customer_name: f.customer_name || "(คิวใหม่นี้)", address: f.address || null, job_type: jobCat || null, job_size: f.job_size || null, km: null, min: null, isNew: true }]
                      .sort((a, b) => {
                        const tm = (t: string | null) => { const m = String(t ?? "").match(/(\d{1,2})[:.](\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : 9999; };
                        return tm(a.queue_time) - tm(b.queue_time);
                      })
                      .map((it, i) => (
                        <li key={i} className={`flex items-start gap-2 text-[11.5px] leading-snug rounded-lg px-2 py-1 ${it.isNew ? "bg-sky-600 text-white" : "bg-white/70 text-ink-1"}`}>
                          <span className="shrink-0 font-bold tabular-nums w-[42px]">{it.queue_time ?? "—:—"}</span>
                          <span className="flex-1 min-w-0">
                            <span className="font-semibold">{it.isNew ? "← คิวใหม่: " : ""}{it.customer_name || "—"}</span>
                            {it.job_type && it.job_type !== "ประเมินหน้างาน" ? <span className={it.isNew ? " text-white/80" : " text-ink-3"}> · {it.job_type}</span> : null}
                            {it.address ? <span className={`block truncate ${it.isNew ? "text-white/80" : "text-ink-3"}`}>{it.address}</span> : null}
                            {!it.isNew && it.km != null ? <span className="block text-emerald-700">ห่างจากงานใหม่ {it.km} กม. ~{it.min} นาที</span> : null}
                            {!it.isNew && it.km == null && suggestPlan.items.length > 0 ? <span className="block text-amber-700">ไม่มีพิกัดเทียบระยะ</span> : null}
                          </span>
                        </li>
                      ))}
                  </ul>
                  {suggestPlan.skipped.length > 0 && (
                    <div className="mt-2 rounded-lg border border-slate-200 bg-white/80 px-2.5 py-1.5">
                      <div className="text-[11.5px] font-semibold text-ink-1">วันที่เร็วกว่านี้ ทำไมลงไม่ได้</div>
                      <ul className="text-[11.5px] text-ink-2 mt-0.5 space-y-0.5">
                        {suggestPlan.skipped.map((n, i) => <li key={i} className="leading-snug">• {n}</li>)}
                      </ul>
                    </div>
                  )}
                  {/* ลูกค้าไม่สะดวก → ขอตัวเลือกถัดไป (ไม่ซ้ำกับที่เสนอไปแล้ว) */}
                  <div className="mt-2 rounded-lg border border-sky-300 bg-white px-2.5 py-2">
                    <div className="text-[11.5px] font-semibold text-ink-1">ลูกค้าไม่สะดวกตัวเลือกนี้?</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <button type="button" disabled={suggesting} onClick={() => suggestAuto("slot")}
                        className="press rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-60" style={{ background: "#1F4E78" }}>
                        {suggesting ? "กำลังหา…" : (f.job_size === "FULLDAY" ? "ไม่สะดวกวันนี้" : "ไม่สะดวกช่วงนี้") + " → เสนอตัวเลือกที่ " + (suggestOpts.length + 1)}
                      </button>
                      {f.job_size !== "FULLDAY" && (
                        <button type="button" disabled={suggesting} onClick={() => suggestAuto("day")}
                          className="press rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[12px] font-semibold text-ink-1 disabled:opacity-60">
                          ไม่สะดวกทั้งวันนี้ → ข้ามไปวันอื่น
                        </button>
                      )}
                    </div>
                    <div className="text-[10.5px] text-ink-3 mt-1">ตัวเลือกที่เสนอไปแล้วจะไม่ถูกเสนอซ้ำ{suggestOpts.length > 1 ? " · กดที่ตัวเลือกด้านบนเพื่อย้อนกลับไปใช้ได้" : ""}</div>
                  </div>
                  <p className="text-[10.5px] text-ink-3 mt-1.5">ไม่ถูกใจ → เปลี่ยนวัน/เวลา/เซลล์เองได้เลยด้านล่าง</p>
                </div>
              )}
            </Field>
          )}

          {/* ข้อความเสนอคิวให้ลูกค้า (เจ้าของ 9 พ.ย.69) — เติมวัน/เวลา/ค่าประเมินจากฟอร์มให้ กดคัดลอกไปวางแชท */}
          {jobCat === "ประเมินหน้างาน" && f.queue_date && (
            <Field group label="ข้อความเสนอคิวให้ลูกค้า (ก๊อปไปวางแชท)" wide>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
                <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed text-ink-1">{buildCustomerOfferText(f.queue_date, f.queue_time, f.assess_fee)}</pre>
                <div className="flex items-center gap-2 mt-2">
                  <button type="button" onClick={copyOfferText}
                    className={`press inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold text-white ${offerCopied ? "bg-emerald-600" : "bg-brand"}`}>
                    <Icon name={offerCopied ? "check" : "copy"} size={15} />
                    {offerCopied ? "คัดลอกแล้ว ✓" : "คัดลอกข้อความ"}
                  </button>
                  <span className="text-[11px] text-ink-3">
                    {!f.queue_time ? "ยังไม่ได้เลือกเวลา → เวลาเป็น __ " : ""}
                    {!(Number(f.assess_fee) > 0) ? "ยังไม่ได้ใส่ค่าประเมิน → ยอดเป็น __ (ไปแก้ช่องค่าประเมินด้านล่างแล้วข้อความจะเปลี่ยนให้)" : ""}
                  </span>
                </div>
              </div>
            </Field>
          )}

          <Field label="วันที่นัด">
            <DateField value={f.queue_date} onChange={(iso) => set("queue_date", iso)} className={inp} />
          </Field>
          <Field group label="เวลา (slot)">
            <div className="space-y-1.5">
              <div className="flex gap-2">
                {(["", "10:00", "14:00"] as const).map((slot) => {
                  const isActive = f.queue_time === slot;
                  const label = slot === "" ? "— ยังไม่ระบุ" : slot === "10:00" ? "เช้า 10:00" : "บ่าย 14:00";
                  return (
                    <button key={slot} type="button"
                      onClick={() => set("queue_time", slot)}
                      className={`press flex-1 rounded-lg px-2 py-2 text-sm font-semibold border transition-colors min-h-[44px]
                        ${isActive
                          ? slot === "10:00" ? "bg-sky-600 text-white border-sky-600"
                            : slot === "14:00" ? "bg-amber-500 text-white border-amber-500"
                            : "bg-gray-200 text-ink border-gray-300"
                          : "glass-soft text-ink-2 hover:bg-white/60"
                        }`}>
                      {label}
                    </button>
                  );
                })}
              </div>
              {/* กรอกเวลาเอง — ไม่ล็อกแค่ 10:00/14:00 */}
              <label className="flex items-center gap-2 text-xs text-ink-3">
                หรือกรอกเวลาเอง
                <input type="time" step={60} value={f.queue_time} onChange={(e) => set("queue_time", e.target.value.slice(0, 5))}
                  className="glass-soft rounded-lg px-2.5 py-1.5 text-sm outline-none tabular-nums" />
              </label>
            </div>
          </Field>

          {/* แสดงคำเตือน conflict */}
          {(conflicts.length > 0 || checkingConflict) && (
            <div className="col-span-1 sm:col-span-2">
              {checkingConflict ? (
                <p className="text-[11px] text-ink-3 flex items-center gap-1">
                  <Icon name="refresh" size={11} className="animate-spin" /> ตรวจสอบ slot…
                </p>
              ) : (
                <div className="space-y-1">
                  {conflicts.map((c, i) => (
                    <p key={i} role="alert"
                      className={`text-[12px] rounded-lg px-2.5 py-1.5 flex items-center gap-1.5
                        ${c.kind === "leave" ? "bg-red-50 text-red-700" :
                          c.kind === "full" ? "bg-orange-50 text-orange-800" :
                          "bg-amber-50 text-amber-800"}`}>
                      <Icon name={c.kind === "leave" ? "warn" : "info"} size={13} />
                      {c.msg}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          <Field group label="ช่องทางติดต่อลูกค้า">
            <div className="flex gap-1.5">
              <select value={f.contact_channel} onChange={(e) => set("contact_channel", e.target.value)}
                className="glass-soft rounded-lg px-2 py-2 text-sm outline-none shrink-0">
                <option value="LINE">Line</option>
                <option value="FB">FB</option>
              </select>
              <input value={f.line_contact} onChange={(e) => set("line_contact", e.target.value)}
                placeholder={f.contact_channel === "FB" ? "ชื่อ/ลิงก์ FB" : "ชื่อไลน์ที่ร้านตั้ง (เมม)"} className={`${inp} flex-1 min-w-0`} />
            </div>
            {f.contact_channel !== "FB" && <p className="mt-1 text-[11px] text-ink-3">พิมพ์ชื่อที่ร้านตั้งให้ลูกค้าในไลน์ — ชื่อนี้ขึ้นในข้อความก๊อปคิว</p>}
            {!readOnly && (jobCat === "ประเมินหน้างาน" || jobCat === "เคลียร์แบบ") && f.contact_channel === "FB" && (
              <p className="mt-1 text-[11px] text-amber-800">ลูกค้า FB: ระบบไม่ผูกไลน์และไม่ส่งแจ้งเตือนให้ — ก่อนวันนัดกดปุ่ม "คอนเฟิร์ม" ที่คิวนี้ แล้วก๊อปไปส่งใน FB เอง</p>
            )}
            {/* ผูกไลน์ลูกค้าตรงนี้เลย (17 ธ.ค.69) — ใช้ส่งแจ้งเตือนก่อนวันนัด · ไม่เลือกก็บันทึกคิวได้ */}
            {!readOnly && (jobCat === "ประเมินหน้างาน" || jobCat === "เคลียร์แบบ") && f.contact_channel !== "FB" && (
              <LineLinkPicker
                hint={f.line_contact} tel={f.tel} editing={editing}
                customerId={f.target_customer_id ?? (f.custMode === "old" ? selectedCust?.id ?? null : null)}
                jobId={jobCat === "เคลียร์แบบ" ? f.target_job_id : null}
                resetKey={`${jobCat}|${f.target_job_id ?? ""}|${f.custMode}|${f.target_customer_id ?? (f.custMode === "old" ? selectedCust?.id ?? "" : "")}|${pasteN}`}
                onPlan={(p) => { linePlanRef.current = p; }}
              />
            )}
          </Field>

          {/* (0175) ที่มาของลูกค้า + รหัสแอด — ไม่บังคับ ไม่มีคำเตือน · วางข้อความลูกค้าที่มี (A12) ด้านบนแล้วเติมให้เอง */}
          <Field group label="ลูกค้ามาจากไหน (ไม่บังคับ)">
            <div className="flex gap-1.5">
              <select value={f.lead_source} onChange={(e) => set("lead_source", e.target.value)}
                aria-label="ที่มาของลูกค้า"
                className="glass-soft rounded-lg px-2 py-2 text-sm outline-none min-w-0 flex-1">
                <option value="">— ยังไม่ระบุ —</option>
                {/* เลข + ชื่อ ตรงกับแบบสอบถามที่ส่งลูกค้า (ลูกค้าตอบเลขไหน เลือกเลขนั้น) */}
                {LEAD_SOURCES.map((k) => <option key={k} value={k}>{leadSourceOptionLabel(k)}</option>)}
              </select>
              <input value={f.lead_source_code}
                onChange={(e) => set("lead_source_code", normLeadCode(e.target.value))}
                onBlur={(e) => {
                  // จัดรูปรหัส + ถ้ายังไม่ได้เลือกที่มา เดาจากตัวอักษรนำ (A/T/Y/G) · เดาไม่ได้ = ปล่อยว่าง
                  const code = normLeadCode(e.target.value);
                  const guess = leadSourceFromCode(code);
                  setF((s) => ({ ...s, lead_source_code: code, lead_source: s.lead_source || guess || "" }));
                }}
                maxLength={LEAD_CODE_MAX} aria-label="รหัสแอด"
                placeholder="รหัสแอด เช่น A12" className="glass-soft rounded-lg px-3 py-2 outline-none w-36 shrink-0" />
            </div>
            {/* ก๊อปแบบสอบถามไปวางแชทลูกค้า — ลูกค้าตอบเป็นเลข แล้วเลือกเลขเดียวกันในช่องด้านบน */}
            {!readOnly && (
              <button type="button"
                onClick={async () => {
                  try { await navigator.clipboard.writeText(LEAD_SURVEY_TEXT); setSurveyCopied(true); setTimeout(() => setSurveyCopied(false), 2000); }
                  catch { window.prompt("ก๊อปข้อความนี้ไปวางแชทลูกค้า", LEAD_SURVEY_TEXT); }
                }}
                className="press mt-1 inline-flex items-center gap-1 text-[11px] text-brand hover:underline">
                <Icon name="clipboard" size={12} /> {surveyCopied ? "ก๊อปแล้ว วางในแชทลูกค้าได้เลย" : "ก๊อปแบบสอบถามถามลูกค้า (ตอบเป็นเลข 1–6)"}
              </button>
            )}
            {jobCat === "ประเมินหน้างาน" && f.custMode === "old" && !f.lead_source && !f.lead_source_code && (
              <span className="mt-1 block text-[11px] text-ink-3">ลูกค้าเก่า: เว้นว่างได้ ระบบใช้ที่มาเดิมของลูกค้าให้เอง</span>
            )}
          </Field>

          {/* เบอร์โทร — onBlur format ใส่ขีด (ฟีเจอร์ C) · หลายเบอร์ได้ (14 ธ.ค.69): คั่น , หรือ / · ชื่อเจ้าของเบอร์ในวงเล็บ */}
          <Field label="เบอร์โทร (ใส่ได้หลายเบอร์)">
            <input
              value={f.tel}
              onChange={(e) => set("tel", e.target.value)}
              onBlur={(e) => {
                set("tel", formatThaiPhone(e.target.value));
              }}
              placeholder="085-691-9545, 081-234-5678 (ชื่อเจ้าของเบอร์)"
              className={inp}
              inputMode="tel"
              title="หลายเบอร์: คั่นด้วย , หรือ / · ใส่ชื่อเจ้าของเบอร์ในวงเล็บหลังเบอร์ได้ · เบอร์แรก = เบอร์หลัก"
              // readonly ถ้าเคลียร์แบบ + เลือกงานแล้ว หรือ ลูกค้าเก่าหน้างานเดิม + เลือกงานแล้ว
              readOnly={
                (jobCat === "เคลียร์แบบ" && !!selectedJob) ||
                (jobCat === "ประเมินหน้างาน" && f.custMode === "old" && f.oldCustomerMode === "existing_site" && !!selectedJob)
              }
            />
          </Field>

          {/* ที่อยู่ / โลเคชั่น: ซ่อนใน mode เคลียร์แบบ (ไม่จำเป็น) */}
          {jobCat !== "เคลียร์แบบ" && (
            <>
              <Field label="ที่อยู่" wide>
                <textarea value={f.address} onChange={(e) => set("address", e.target.value)} rows={2}
                  className={`${inp} resize-none`} />
              </Field>

              {/* ── โลเคชั่น: ลิงก์(ให้เซลล์) + สเตตัสชัด + ปักหมุดง่าย ── */}
              <div className="sm:col-span-2 space-y-2">
                {/* ขั้น 1: ลิงก์แมพ — บันทึกไว้ส่งให้เซลล์เสมอ แม้ระบบอ่านพิกัดไม่ได้ */}
                <label className="block text-sm font-medium text-ink-2">
                  1) ลิงก์แมพ <span className="font-normal text-ink-3">— วางลิงก์ที่ลูกค้าส่งมา (เก็บไว้ส่งให้เซลล์เสมอ)</span>
                </label>
                <input value={f.location_url}
                  onChange={(e) => { set("location_url", e.target.value); setResolved(null); setManualCoords(null); setCoordText(""); setGeoLabel(null); }}
                  onBlur={resolveLink}
                  placeholder="วางลิงก์ Google Maps ที่นี่" className={inp} />

                {/* ขั้น 2: สเตตัสใหญ่ ชัดเจน — บอกตลอดว่าเซฟพิกัดลงระบบแล้วหรือยัง */}
                {resolving ? (
                  <div className="rounded-lg bg-sky-50 border border-sky-200 px-3 py-2.5 text-sm text-sky-800 flex items-center gap-2">
                    <Icon name="refresh" size={16} className="animate-spin shrink-0" /> กำลังอ่านพิกัดจากลิงก์…
                  </div>
                ) : coords && geoLabel && manualCoords ? (
                  <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2.5 text-sm text-amber-900">
                    <div className="font-semibold flex items-center gap-1.5"><Icon name="check" size={16} className="shrink-0" /> ใช้พิกัดโดยประมาณจากที่อยู่ (ระดับถนน/แขวง)</div>
                    <div className="text-[12px] mt-0.5">{geoLabel} · {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)} — พอให้ระบบจับคู่คิวใกล้กันได้ · ถ้าหมุดบนแผนที่ไม่ตรงบ้านลูกค้า ลากหมุดแก้ได้</div>
                  </div>
                ) : coords ? (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-sm text-emerald-800">
                    <div className="font-semibold flex items-center gap-1.5"><Icon name="check" size={16} className="shrink-0" /> บันทึกโลเคชั่นลงระบบแล้ว ✓</div>
                    <div className="text-[12px] mt-0.5 text-emerald-700">
                      {manualCoords ? "ปักหมุดเอง" : resolved ? "ระบบอ่านลิงก์ + ปักหมุดให้อัตโนมัติ" : "อ่านพิกัดจากลิงก์"} · {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                    </div>
                  </div>
                ) : f.location_url ? (
                  <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2.5 text-sm text-amber-900">
                    <div className="font-semibold flex items-center gap-1.5"><Icon name="warn" size={16} className="shrink-0" /> ระบบอ่านพิกัดจากลิงก์นี้ไม่ได้</div>
                    <div className="text-[12px] mt-0.5">ลิงก์ถูกเก็บให้เซลล์เรียบร้อย — แต่ต้อง <b>ปักหมุดเอง 1 ครั้ง</b> เพื่อใช้จัดคิว (เลือกวิธีด้านล่าง 👇)</div>
                  </div>
                ) : (
                  <div className="rounded-lg bg-amber-50/60 border border-amber-200 px-3 py-2.5 text-sm text-amber-900">
                    📍 ยังไม่มีพิกัด → ตอน "เสนอวัน" ระบบจะไม่จับคู่กับคิวอื่นที่อยู่ใกล้กันในวันเดียวกัน (จะได้แต่วันว่างทั้งวัน) — วางลิงก์ด้านบน · ปักหมุด · หรือหาจากที่อยู่ด้านล่าง
                  </div>
                )}

                {/* ขั้น 3: ปักเอง — โชว์เด่นเฉพาะตอน "ยังไม่มีพิกัด" (อ่านลิงก์ไม่ได้/ยังไม่ปัก) */}
                {!coords && !resolving && (
                  <div className="rounded-lg bg-amber-50/60 border border-amber-200 p-3 space-y-2">
                    <p className="text-[12px] font-semibold text-amber-900">ปักหมุดเอง — เลือกทางใดก็ได้:</p>
                    <div className="text-[12px] text-ink-2 flex flex-wrap items-center gap-2">
                      <span>⓪ <b>หาจากที่อยู่ที่กรอก</b> (โดยประมาณ ระดับถนน/แขวง — พอใช้จับคู่คิว)</span>
                      <button type="button" onClick={geocodeFromAddress} disabled={geocoding || (f.address || "").trim().length < 6}
                        className="px-2.5 py-1 rounded-md bg-amber-600 text-white text-[12px] font-semibold disabled:opacity-50">
                        {geocoding ? "กำลังหา…" : "หาพิกัดจากที่อยู่"}
                      </button>
                      {geoErr && <span className="text-red-700">{geoErr}</span>}
                    </div>
                    <p className="text-[12px] text-ink-2">① <b>คลิกหรือลากหมุด</b> บนแผนที่ด้านล่าง</p>
                    <div className="text-[12px] text-ink-2">
                      ② หรือ <b>วางพิกัด</b>: {f.location_url && /^https?:\/\//i.test(f.location_url) && (
                        <a href={f.location_url} target="_blank" rel="noopener noreferrer" className="text-brand font-semibold underline">เปิดแมพ</a>
                      )} {f.location_url && /^https?:\/\//i.test(f.location_url) && "→ "}กดค้างที่หมุดใน Google Maps → ก๊อปตัวเลขพิกัด → วางช่องนี้
                      <input value={coordText}
                        onChange={(e) => { const v = e.target.value; setCoordText(v); const c = parseLatLng(v); if (c) { setManualCoords(c); setGeoLabel(null); } }}
                        placeholder="เช่น 13.65782, 100.47339"
                        className={`${inp} mt-1`} />
                    </div>
                  </div>
                )}

                {/* แผนที่ปักหมุด */}
                <MapPicker
                  lat={coords?.lat ?? null}
                  lng={coords?.lng ?? null}
                  onChange={(lat, lng) => { setManualCoords({ lat, lng }); setCoordText(""); setGeoLabel(null); }}
                />
              </div>

              {/* (0070) ออกเอกสารในนาม — เลือกได้ตั้งแต่ลงคิว → กดเสร็จแล้วเป็น "นามออกบิล" ให้ลูกค้าอัตโนมัติ */}
              <Field group label="ออกเอกสารในนาม" wide>
                <div className="flex flex-col gap-1.5 text-sm">
                  {([
                    ["SITE", "ตามชื่อหน้างาน (ใช้ชื่อ/ที่อยู่ลูกค้าด้านบน)"],
                    ["OTHER_ADDR", "ที่อยู่อื่น (ออกบิลคนละที่กับหน้างาน)"],
                    ["COMPANY", "ในนามบริษัท (นิติบุคคล)"],
                  ] as const).map(([v, label]) => (
                    <label key={v} className="flex items-center gap-2 cursor-pointer">
                      <input type="radio" name="bill_choice" checked={f.bill_choice === v} onChange={() => set("bill_choice", v)} />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                {f.bill_choice === "OTHER_ADDR" && (
                  <textarea value={f.bill_address} onChange={(e) => set("bill_address", e.target.value)} rows={2}
                    placeholder="ที่อยู่ออกบิล (คนละที่กับหน้างาน)" className={`${inp} mt-2 resize-none`} />
                )}
                {f.bill_choice === "COMPANY" && (
                  <div className="mt-2 space-y-2">
                    <input value={f.bill_name} onChange={(e) => set("bill_name", e.target.value)} placeholder="ชื่อบริษัท" className={inp} />
                    <div className="grid grid-cols-2 gap-2">
                      <input value={f.bill_tax_id} onChange={(e) => set("bill_tax_id", e.target.value)} placeholder="เลขผู้เสียภาษี 13 หลัก" className={inp} />
                      <input value={f.bill_branch} onChange={(e) => set("bill_branch", e.target.value)} placeholder="สำนักงานใหญ่ / สาขาที่ 00001" className={inp} />
                    </div>
                    <textarea value={f.bill_address} onChange={(e) => set("bill_address", e.target.value)} rows={2} placeholder="ที่อยู่บริษัท (ตามภาษี)" className={`${inp} resize-none`} />
                    <input value={f.bill_postal} onChange={(e) => set("bill_postal", e.target.value.replace(/\D/g, "").slice(0, 5))} inputMode="numeric" placeholder="รหัสไปรษณีย์" className={`${inp} max-w-[180px]`} />
                  </div>
                )}
                <p className="text-[11px] text-ink-3 mt-1.5">พอกดคิวเสร็จ ระบบบันทึกเป็น &quot;นามออกบิล&quot; ให้ลูกค้าอัตโนมัติ · แก้ทีหลังได้ในทะเบียนลูกค้า</p>
              </Field>
            </>
          )}

          <Field group label="ขนาดงาน">
            <div className="flex gap-1.5">
              <select value={f.job_size} onChange={(e) => set("job_size", e.target.value as "" | JobSize)} className={inp}>
                <option value="">— เลือก —</option>
                {(Object.keys(JOB_SIZE_META) as JobSize[]).map((k) => (
                  <option key={k} value={k}>{JOB_SIZE_META[k]}</option>
                ))}
              </select>
              <input type="number" min={1} inputMode="numeric" value={f.job_count} placeholder="จำนวนงาน"
                title="จำนวนงาน/จุดที่ต้องประเมิน (ไม่ใส่ = ไม่ระบุ)"
                onChange={(e) => set("job_count", e.target.value)} className={`${inp} w-24 shrink-0`} />
            </div>
          </Field>

          <Field group label="ค่าประเมิน">
            {f.feeCustom ? (
              <div className="flex gap-1.5">
                <input type="number" value={f.assess_fee}
                  onChange={(e) => set("assess_fee", e.target.value)} className={inp} />
                <button type="button" onClick={() => { set("feeCustom", false); set("assess_fee", ""); }}
                  className="press glass-soft rounded-lg px-2 text-xs text-ink-2">เลือก</button>
              </div>
            ) : (
              <select value={f.assess_fee} onChange={(e) => {
                if (e.target.value === "__custom") { set("feeCustom", true); set("assess_fee", ""); }
                else set("assess_fee", e.target.value);
              }} className={inp}>
                <option value="">— เลือก —</option>
                {FEE_OPTIONS.map((v) => <option key={v} value={v}>{v.toLocaleString()}</option>)}
                <option value="__custom">พิมพ์เอง…</option>
              </select>
            )}
          </Field>

          {/* ---- การชำระ — dropdown (ฟีเจอร์ A) ---- */}
          <Field label="การชำระ">
            <div className="space-y-1.5">
              <select
                value={f.payment}
                onChange={(e) => set("payment", e.target.value)}
                className={inp}
              >
                {/* ถ้าค่าเดิมไม่ตรง 4 ตัวเลือก → แสดงเป็น option แรก กันข้อมูลหาย */}
                {paymentNotInList && (
                  <option value={f.payment}>{f.payment}</option>
                )}
                <option value="">— ยังไม่ระบุ —</option>
                {PAYMENT_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
              {/* hint มัดจำหน้างาน */}
              {f.payment === "มัดจำหน้างาน" && (
                <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                  <Icon name="warn" size={12} className="shrink-0 mt-0.5" />
                  ปิดคิวแล้วจะมัดจำอัตโนมัติ เข้าผลิตทันที (ไม่รอแบบ) + ติดป้ายด่วน
                </p>
              )}
            </div>
          </Field>

          <Field label="สถานะ">
            <select value={f.status} onChange={(e) => set("status", e.target.value as QueueStatus)} className={inp}>
              {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS_META[s].th}</option>)}
            </select>
          </Field>
          {/* ไม่กรอกค่าประเมิน (หรือ 0) → ไม่ต้องติ๊กชำระ (เจ้าของ 12 พ.ย.69) · เคยติ๊กไว้ยังโชว์ให้เอาออกได้ */}
          {Number(f.assess_fee) > 0 && (
          <Field group label="ชำระค่าประเมิน">
            <label className="flex items-center gap-2 mt-1.5 cursor-pointer">
              <input type="checkbox" checked={f.fee_paid}
                onChange={(e) => set("fee_paid", e.target.checked)}
                className="w-4 h-4 accent-emerald-600" />
              <span className="text-ink-2">ชำระค่าประเมินแล้ว</span>
            </label>
          </Field>
          )}
          {/* ช่องติ๊ก "ใบเสร็จ" เอาออกแล้ว — ไม่มีใครมาติ๊ก (เจ้าของ 18 พ.ย.69) · ค่า receipt_done เดิมยังส่งกลับตามเดิม ไม่ล้าง */}

          <Field label="หมายเหตุแอดมิน" wide>
            <input value={f.note_admin} onChange={(e) => set("note_admin", e.target.value)} className={inp} />
          </Field>
        </fieldset>

        {err && (
          <p role="alert" className="mt-3 text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{err}</p>
        )}

        <div className="flex items-center gap-2 mt-5">
          {!readOnly && (
            <button onClick={save} disabled={busy}
              className="press inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold text-white bg-brand shadow-brand disabled:opacity-60">
              <Icon name="check" size={16} /> {busy ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มคิว"}
            </button>
          )}
          <Badge tone={STATUS_META[f.status].tone}>{STATUS_META[f.status].th}</Badge>
          {!readOnly && editing && (
            <button onClick={remove} disabled={busy}
              className="press inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-red-700 hover:bg-red-50 disabled:opacity-60">
              <Icon name="trash" size={16} /> ลบ
            </button>
          )}
          <button onClick={onClose} className="press rounded-xl px-4 py-2.5 text-sm text-ink-2 ml-auto">
            {readOnly ? "ปิด" : "ยกเลิก"}
          </button>
        </div>
      </div>
    </div>
  );
}

const inp = "w-full glass-soft rounded-lg px-3 py-2 outline-none";

// group = ข้างในมีปุ่ม/หลายช่อง → ห้ามใช้ <label> ครอบ
//   <label> ส่งการกด "ตรงไหนก็ได้ในกล่อง" ไปให้ปุ่มแรกข้างใน: กดการ์ดไซต์อ้างอิง = กดปุ่ม "ลูกค้าใหม่" (เจ้าของแจ้ง 15 ธ.ค.69)
//   ด่าน: scripts/verify-label-buttons.mjs
function Field({ label, wide, group, children }: { label: string; wide?: boolean; group?: boolean; children: React.ReactNode }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag {...(group ? { role: "group", "aria-label": label } : {})} className={`block ${wide ? "col-span-1 sm:col-span-2" : ""}`}>
      <span className="text-xs font-medium text-ink-3">{label}</span>
      <div className="mt-1">{children}</div>
    </Tag>
  );
}
