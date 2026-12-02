// sales-list.ts — รายการที่เซลล์คิดไว้ในหน้า /quote (โหมดเซลล์ของคิดราคา 4.0 · เจ้าของ 2 ธ.ค.69)
//   · จำรายการไว้ในเครื่อง (localStorage) — มือถือสลับแอปแล้วเบราว์เซอร์โหลดหน้าใหม่/ระบบอัปเดตแล้วโหลดใหม่ รายการไม่หาย
//   · ไม่ส่งอะไรเข้าระบบ ไม่ผูกลูกค้า · ไม่เก็บตัวเลขทุนลงเครื่อง (cost = 0)
//   · ข้อความสรุปราคาไว้กดคัดลอกไปวางในไลน์
// pure (ไม่มี React) — ทดสอบได้ด้วย scripts/verify-sales-quote.mjs

const LS_KEY = "qq.list.v1";

export type SalesListItem = {
  key: number; name: string; desc: string; qty: number; perUnit: number; cost: number;
  prodId?: string; groupLabel?: string; heading?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  recipe?: any;
  /** ลายนิ้วมือราคา ณ ตอนคิดข้อนี้ — ต่างจากปัจจุบัน = ราคาสโตร์/ระบบเปลี่ยนหลังจากคิด ต้องคิดใหม่ */
  stamp?: string;
};
export type SalesListState = {
  quote: SalesListItem[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  svc?: any;
  vat?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  discounts?: any[];
};

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const store = (): Store | null => {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
};

/** ตัดตัวเลขทุนออกก่อนเก็บลงเครื่อง + คัดเฉพาะแถวที่รูปร่างถูก */
export function sanitizeSalesList(raw: unknown): SalesListState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.quote)) return null;
  const quote: SalesListItem[] = [];
  let k = 1;
  for (const x of r.quote as Record<string, unknown>[]) {
    if (!x || typeof x !== "object") continue;
    const name = String(x.name ?? "").trim();
    const perUnit = Number(x.perUnit);
    const qty = Number(x.qty);
    if (!name || !Number.isFinite(perUnit) || perUnit < 0 || !Number.isFinite(qty) || qty <= 0) continue;
    quote.push({
      key: k++, name, desc: String(x.desc ?? ""), qty, perUnit, cost: 0,
      prodId: x.prodId ? String(x.prodId) : undefined,
      groupLabel: x.groupLabel ? String(x.groupLabel) : "",
      heading: x.heading ? String(x.heading) : "",
      recipe: x.recipe && typeof x.recipe === "object" ? x.recipe : null,
      stamp: typeof x.stamp === "string" ? x.stamp : "",
    });
  }
  const vat = Number(r.vat);
  // ส่วนลด: เก็บเฉพาะแถวที่เป็น ป้าย/บาท/% จริง (ข้อมูลในเครื่องเพี้ยนต้องไม่ทำหน้าพัง)
  const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const discounts = Array.isArray(r.discounts)
    ? (r.discounts as Record<string, unknown>[]).filter((d) => d && typeof d === "object")
        .map((d) => ({ label: String(d.label ?? ""), amt: num(d.amt), pct: num(d.pct) }))
    : undefined;
  return {
    quote,
    svc: r.svc && typeof r.svc === "object" ? r.svc : undefined,
    vat: vat === 0 || vat === 7 ? vat : undefined,
    discounts,
  };
}

export function loadSalesList(s: Store | null = store()): SalesListState | null {
  if (!s) return null;
  try {
    const raw = s.getItem(LS_KEY);
    return raw ? sanitizeSalesList(JSON.parse(raw)) : null;
  } catch { return null; }
}

export function saveSalesList(state: SalesListState, s: Store | null = store()): void {
  if (!s) return;
  try {
    const clean = sanitizeSalesList(state);
    const empty = !clean || (clean.quote.length === 0 && !(clean.discounts?.length));
    if (empty) s.removeItem(LS_KEY);
    else s.setItem(LS_KEY, JSON.stringify(clean));
  } catch { /* เครื่องเต็ม/โหมดส่วนตัว — ไม่จำก็ยังใช้งานได้ */ }
}

/** ลบรายการที่จำไว้ในเครื่อง (กด "ออกจากเครื่องนี้" — คนถัดไปที่ใช้เครื่องเดียวกันต้องไม่เห็นรายการเดิม) */
export function clearSalesList(s: Store | null = store()): void {
  try { s?.removeItem(LS_KEY); } catch { /* ignore */ }
}

const TH_MON = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const money = (n: number) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 });

export type SalesCopyInput = {
  items: { name: string; desc?: string; qty: number; perUnit: number }[];
  services?: { name: string; amount: number }[];
  discount?: number;      // ยอดส่วนลดรวม (บาท)
  vatRate?: number;       // 7 หรือ 0
  withDetail?: boolean;   // ใส่รายละเอียดงานใต้แต่ละข้อ
  /** วันที่ (ไว้ทดสอบ) — ไม่ส่ง = วันนี้เวลาไทย */
  today?: Date;
};

/** ข้อความสรุปราคา (วางในไลน์) — ใช้คำว่า "บาท" ไม่ใช้สัญลักษณ์ */
export function buildSalesCopy(inp: SalesCopyInput): string {
  const d = inp.today ?? new Date(Date.now() + 7 * 3600 * 1000);
  const dateTh = `${d.getUTCDate()} ${TH_MON[d.getUTCMonth()]} ${String(d.getUTCFullYear() + 543).slice(-2)}`;
  const out: string[] = [`สรุปราคาประเมิน JR Aluminium (${dateTh})`];
  let sub = 0;
  inp.items.forEach((it, i) => {
    const qty = Number(it.qty) || 1, unit = Number(it.perUnit) || 0, tot = qty * unit;
    sub += tot;
    out.push(`${i + 1}. ${it.name}` + (qty !== 1 ? ` × ${qty} ชุด (ชุดละ ${money(unit)} บาท)` : "") + ` = ${money(tot)} บาท`);
    if (inp.withDetail && it.desc) {
      for (const ln of String(it.desc).split("\n").map((s) => s.trim()).filter(Boolean)) out.push(`   ${ln}`);
    }
  });
  for (const s of inp.services ?? []) {
    if (!(s.amount > 0)) continue;
    sub += s.amount;
    out.push(`+ ${s.name} = ${money(s.amount)} บาท`);
  }
  const discount = Math.min(Math.max(0, Number(inp.discount) || 0), sub);
  const after = sub - discount;
  const vatRate = Number(inp.vatRate) || 0;
  const vat = Math.round(after * vatRate) / 100;
  const multi = inp.items.length + (inp.services ?? []).filter((s) => s.amount > 0).length > 1;
  if (multi || discount > 0 || vatRate > 0) out.push(`รวม ${money(sub)} บาท`);
  if (discount > 0) out.push(`ส่วนลด ${money(discount)} บาท`);
  if (vatRate > 0) out.push(`ภาษีมูลค่าเพิ่ม ${vatRate}% = ${money(vat)} บาท`);
  out.push(`รวมทั้งสิ้น ${money(after + vat)} บาท${vatRate > 0 ? "" : " (ยังไม่รวมภาษีมูลค่าเพิ่ม)"}`);
  out.push("* ราคาประเมินเบื้องต้น ยืนยันอีกครั้งหลังวัดหน้างานจริง");
  return out.join("\n");
}
