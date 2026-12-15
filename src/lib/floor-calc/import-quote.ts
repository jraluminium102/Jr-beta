import { readXlsx, type SheetGrid } from "./xlsx-read";
import { fixThai, type FixChange } from "./thai-fix";
import { DEFAULT_FOOTER_NOTES, round2 as r2 } from "./engine.mjs";
import { OWN_MARK } from "./quote-xlsx";

/**
 * แปลงใบเสนอราคา .xlsx ของผู้รับเหมา → โครงข้อมูลใบเสนอของเรา
 *
 * ปัญหาจริงที่ต้องรับมือ (เก็บจากใบจริง 2 ใบ ของช่างเพยาว์):
 *   · ชีทเกิน — chartsheet ว่าง, Sheet2 ว่าง, Sheet3 = ใบเบิกงวดปนมาในไฟล์เดียวกัน
 *   · หัวตารางแหก — "รายการ | รายการ" ซ้ำ, เลข 4 โผล่มาในหัว, คอลัมน์ค่าวัสดุหาย
 *   · หัวข้อหมวดถูกใส่เป็นรายการ (มีเลขลำดับ ยอด 0) เช่น "งานเฉลียงหน้าบ้านชั้น1"
 *   · "หมายเหตุ..." กับ "ยอดโดยรวม" ถูกใส่เป็นรายการด้วย
 *   · แถวขยะท้ายตารางเป็นสิบแถว (ลำดับ 18–32 ว่าง มีแต่เลข 0)
 *   · เลขลำดับไหลยาวข้ามหมวด (ควรเริ่ม 1 ใหม่ทุกหมวด)
 */

export type ImportedItem = {
  group_label: string;
  name: string;
  qty: number;
  unit: string;
  material_price: number | null;
  labor_price: number | null;
  unit_price: number;
  line_total: number;
  remark: string;
  source: "import";
  /** ยอดในไฟล์ต้นฉบับ — ใช้เตือนถ้าคิดใหม่แล้วไม่ตรง (ช่างพิมพ์ยอดทับสูตรบ่อย) */
  raw_total: number;
  /** ข้อความก่อนแก้คำ — หน้าตรวจใช้แก้ใหม่ตามคำที่ติ๊กไว้ (ติ๊กออก = คงคำเดิม) */
  raw: { group_label: string; name: string; unit: string; remark: string };
};

export type ImportResult = {
  sheetName: string;
  customer: { name: string; address: string; phone: string };
  issueDateRaw: string;
  items: ImportedItem[];
  /** ยอด "ยอดโดยรวม" ที่เขียนไว้ในไฟล์ (ถ้ามี) */
  statedTotal: number | null;
  computedTotal: number;
  changes: FixChange[];
  warnings: string[];
  /** ใบเบิกงวดที่ปนมาในไฟล์ (มักเป็น Sheet3) — ข้อความดิบ ให้คนอ่านตรวจเอง */
  installmentText: string[];
  /** true = ไฟล์ที่โหลดจากเว็บนี้ (ช่างอาจแก้แล้วส่งคืน) — อ่านได้ครบทั้งหมวด/ส่วนลด/หมายเหตุ */
  ownForm: boolean;
  rawCustomer: { name: string; address: string };
  /** มีค่าเฉพาะ ownForm — ใบช่างไม่แตะส่วนลด/หมายเหตุที่กรอกไว้บนเว็บ */
  discount?: number;
  note?: string;
  rawNote?: string;
};


const cell = (row: string[] | undefined, c: number) => String(row?.[c] ?? "").trim();
const toNum = (s: string): number => {
  const n = Number(String(s).replace(/[, ]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const hasText = (s: string) => s.replace(/[\s0.\-]/g, "").length > 0;

const UNIT_WORDS = /^(งาน|ต้น|ตร\.?ม\.?|ตร\.?ว\.?|เมตร|ม\.|ชุด|จุด|ตัว|แผ่น|อัน|หลุม|ชิ้น|ห้อง|บาน)$/;

/**
 * หาว่าคอลัมน์ไหนคืออะไร
 *
 * ⚠ **ดูจากข้อมูลจริง ไม่ใช่หัวตาราง** — ใบช่างหัวตารางเลื่อนจากข้อมูล 1 ช่อง
 * (คำว่า "รายการ" ถูกพิมพ์ซ้ำ 2 ช่อง ทำให้ "ปริมาณ" ไปอยู่ตรงคอลัมน์ที่ข้อมูลเป็น "หน่วย")
 * ถ้าเชื่อหัวตาราง จะได้ ปริมาณ = "งาน" และ หน่วย = "18500" — เจอจริงในใบคุณนฤมิตร
 */
function detectColumns(rows: string[][]): { header: number; c: Record<string, number> } | null {
  let header = -1;
  for (let r = 0; r < Math.min(12, rows.length); r++) {
    const j = (rows[r] ?? []).join("|");
    if (/ลำดับ/.test(j) && /รายการ/.test(j)) { header = r; break; }
  }
  if (header < 0) return null;

  const body = rows.slice(header + 1).filter((row) => (row ?? []).some((v) => String(v ?? "").trim()));
  if (!body.length) return null;
  const width = Math.max(...body.map((r) => r.length));

  const score = { text: [] as number[], numeric: [] as number[], unit: [] as number[], len: [] as number[] };
  for (let c = 0; c < width; c++) {
    let text = 0, numeric = 0, unit = 0, len = 0;
    for (const row of body) {
      const v = cell(row, c);
      if (!v) continue;
      const isNum = /^-?[\d, ]+(\.\d+)?$/.test(v);
      if (isNum) numeric++;
      else { text++; len += v.length; }
      if (UNIT_WORDS.test(v)) unit++;
    }
    score.text[c] = text; score.numeric[c] = numeric; score.unit[c] = unit; score.len[c] = len;
  }

  // ชื่องาน = คอลัมน์ที่มีข้อความยาวรวมมากสุด
  let nameCol = 0;
  for (let c = 0; c < width; c++) if ((score.len[c] ?? 0) > (score.len[nameCol] ?? 0)) nameCol = c;

  // หน่วย = คอลัมน์หลังชื่องาน ที่มีคำหน่วย (งาน/ต้น/ตร.ม.) มากสุด
  let unitCol = -1;
  for (let c = nameCol + 1; c < width; c++) {
    if ((score.unit[c] ?? 0) > 0 && (unitCol < 0 || score.unit[c] > score.unit[unitCol])) unitCol = c;
  }
  // ปริมาณ = คอลัมน์ตัวเลขก่อนหน่วย (ถ้าไม่มีหน่วย = คอลัมน์ตัวเลขแรกหลังชื่อ)
  let qtyCol = -1;
  if (unitCol > nameCol + 0) {
    for (let c = unitCol - 1; c > nameCol; c--) if ((score.numeric[c] ?? 0) > 0) { qtyCol = c; break; }
  }
  if (qtyCol < 0) for (let c = nameCol + 1; c < width; c++) if ((score.numeric[c] ?? 0) > 0) { qtyCol = c; break; }

  // ยอดรวม = คอลัมน์ตัวเลขขวาสุด
  let totalCol = -1;
  for (let c = width - 1; c > (unitCol > 0 ? unitCol : qtyCol); c--) if ((score.numeric[c] ?? 0) > 0) { totalCol = c; break; }

  // บล็อกราคาอยู่ระหว่างหน่วยกับยอดรวม: ช่องแรก = ราคา/หน่วย(วัสดุ) · ช่องท้ายสุดก่อนยอดรวม = ราคางาน
  const priceCols: number[] = [];
  for (let c = (unitCol > 0 ? unitCol : qtyCol) + 1; c < totalCol; c++) if ((score.numeric[c] ?? 0) > 0) priceCols.push(c);
  const priceCol = priceCols[0] ?? -1;
  const workCol = priceCols.length > 1 ? priceCols[priceCols.length - 1] : -1;
  const laborCol = priceCols.length > 2 ? priceCols[1] : -1;

  // หมายเหตุ = คอลัมน์ข้อความหลังยอดรวม
  let remarkCol = -1;
  for (let c = totalCol + 1; c < width; c++) if ((score.text[c] ?? 0) > 0) { remarkCol = c; break; }

  if (nameCol < 0 || totalCol < 0) return null;
  return { header, c: { name: nameCol, qty: qtyCol, unit: unitCol, price: priceCol, labor: laborCol, work: workCol, total: totalCol, remark: remarkCol } };
}

/** ชีตไหนคือใบเสนอ — เลือกชีตที่มีหัวตารางและมีแถวข้อมูลมากสุด */
function pickQuoteSheet(sheets: SheetGrid[]): SheetGrid | null {
  let best: { s: SheetGrid; score: number } | null = null;
  for (const s of sheets) {
    if (!s.rows.length) continue;
    const flat = s.rows.map((r) => r.join("|")).join("\n");
    let score = s.rows.filter((r) => r.some((v) => String(v ?? "").trim())).length;
    if (/เอกสารแสดงปริมาณ|ใบเสนอราคา|ลำดับ/.test(flat)) score += 100;
    if (/ใบเบิกงวด/.test(flat)) score -= 200; // ชีตใบเบิกงวด ไม่ใช่ใบเสนอ
    if (!best || score > best.score) best = { s, score };
  }
  return best && best.score > 0 ? best.s : null;
}

const squash = (s: unknown) => String(s ?? "").replace(/\s+/g, "");
const OWN_H1 = ["ลำดับ", "รายการ", "ปริมาณ", "หน่วย", "ราคา/หน่วย/บาท", "", "", "ราคารวมสุทธิ(บาท)", "หมายเหตุ"];
const OWN_H2 = ["", "", "", "", "ค่าวัสดุ", "ค่าแรง", "ราคางาน", "", ""];

const OWN_COLS = ["ลำดับ", "รายการ", "ปริมาณ", "หน่วย", "ค่าวัสดุ", "ค่าแรง", "ราคางาน", "ราคารวมสุทธิ(บาท)", "หมายเหตุ"];

/**
 * หาหัวตารางของไฟล์ที่โหลดจากเว็บนี้ · ไม่ใช่ไฟล์ของเว็บ = null
 *   หัวตรงทั้ง 9 ช่อง 2 ชั้น = ใช่แน่ · มีตรากำกับแต่หัวไม่ครบ = มีคนลบ/แทรกคอลัมน์ → หาคอลัมน์จากชื่อหัวแทน
 *   (ถ้าปล่อยไปเข้าตัวอ่านใบช่าง ชื่องานจะกลายเป็นเลขลำดับ ส่วนลดหายเงียบ ๆ)
 */
function ownHeader(sheet: SheetGrid): { head: number; cols: number[] } | null {
  const { rows } = sheet;
  for (let r = 0; r < Math.min(15, rows.length - 1); r++) {
    if (OWN_H1.every((h, c) => squash(rows[r]?.[c]) === h) && OWN_H2.every((h, c) => squash(rows[r + 1]?.[c]) === h)) {
      return { head: r, cols: OWN_COLS.map((_, c) => c) };
    }
  }
  if (!sheet.marks?.includes(OWN_MARK)) return null;
  const head = rows.slice(0, 15).findIndex((row) => row.some((v) => squash(v) === "รายการ"));
  const cols = OWN_COLS.map((h) => {
    const c = (rows[head] ?? []).findIndex((v) => squash(v) === h);
    return c >= 0 ? c : (rows[head + 1] ?? []).findIndex((v) => squash(v) === h);
  });
  const missing = [1, 2, 6].filter((c) => head < 0 || cols[c] < 0).map((c) => OWN_COLS[c]);
  if (missing.length) throw new Error(`ไฟล์นี้ถูกลบคอลัมน์ “${missing.join("” “")}” ออก อ่านราคาไม่ได้ — กด “เซฟเป็น Excel” จากเว็บใหม่ แล้วแก้โดยไม่ลบคอลัมน์`);
  return { head, cols };
}

/**
 * อ่านไฟล์ที่โหลดจากเว็บนี้ (buildQuoteXlsx) — รู้ตำแหน่งคอลัมน์แน่นอน ไม่ต้องเดา
 *   ตัวอ่านแบบใบช่างใช้ไม่ได้: ชื่อหมวด/ยอดรวมอยู่คอลัมน์ A → หมวดหาย ส่วนลด/หมายเหตุหาย และเบอร์บนใบเป็นของช่าง ไม่ใช่ลูกค้า
 */
function parseOwnForm(sheet: SheetGrid, { head, cols }: { head: number; cols: number[] }): ImportResult {
  const at = (row: string[], i: number) => (cols[i] < 0 ? "" : cell(row, cols[i]));
  const rows = sheet.rows;
  const warnings: string[] = [];
  const all = new Map<string, FixChange>();
  const collect = (s: string) => {
    const r = fixThai(s);
    for (const c of r.changes) all.set(`${c.from}→${c.to}`, c);
    return r.text;
  };

  // หัวใบ: "รายการงาน  ชื่อ   ที่อยู่" (คั่นเว้นวรรค 3 ช่อง — ถ้าถูกแก้จนหาย แยกที่ "เลขที่" / เลขบ้านที่ตามด้วยที่อยู่จริงแทน)
  let rawCustomer = { name: "", address: "" }, dateRaw = "";
  for (let r = 0; r < head; r++) {
    const a = String((rows[r] ?? []).find((v) => String(v ?? "").trim()) ?? "").trim();
    if (/^รายการงาน/.test(a)) {
      const t = a.replace(/^รายการงาน\s*/, "");
      const cut = t.search(/\s{3,}/) >= 0 ? t.search(/\s{3,}/) : t.search(/\s(?:บ้าน)?เลขที่|\s\d+\/\d+(?=.*(?:หมู่|ซ\.|ซอย|ถ\.|ถนน|ต\.|ตำบล|แขวง|อ\.|อำเภอ|เขต|จ\.|กทม|กรุงเทพ|\d{5}))/);
      rawCustomer = cut > 0 ? { name: t.slice(0, cut).trim(), address: t.slice(cut).trim() } : { name: t.trim(), address: "" };
    } else if (/^วันที่/.test(a)) dateRaw = a.replace(/^วันที่\s*/, "");
  }

  const items: ImportedItem[] = [];
  const notes: string[] = [];
  let group = "", discount = 0, net: number | null = null;
  let zone: "table" | "notes" | "after" = "table";
  const price = (s: string) => (s === "" || s === "-" ? null : toNum(s));

  // แถวรายการสุดท้าย — หมายเหตุท้ายใบเริ่มหลังจากนี้เท่านั้น (กันหมวดที่ตั้งชื่อว่า "หมายเหตุ: …" กลืนรายการข้างล่าง)
  let lastItem = head + 1;
  rows.forEach((row, r) => { if (r > lastItem && at(row, 1) && (at(row, 2) || at(row, 6))) lastItem = r; });
  for (const [i, h] of [[4, "ค่าวัสดุ"], [5, "ค่าแรง"]] as const) {
    if (cols[i] < 0) warnings.push(`ไฟล์นี้ไม่มีคอลัมน์ “${h}” — นำเข้าแล้วช่อง${h}จะว่าง (ยอดยังเท่าเดิม)`);
  }

  // ลบคอลัมน์ลำดับ = Excel ทิ้งข้อความที่ผสานช่องเริ่มจากคอลัมน์นี้ไปด้วย (ลูกค้า ชื่อหมวด หมายเหตุ)
  const lostA = cols[0] < 0;
  if (lostA) warnings.push("ไฟล์นี้ถูกลบคอลัมน์ “ลำดับ” — ชื่อหมวดและหมายเหตุหายไปกับคอลัมน์นั้นด้วย ตรวจชื่อหมวดก่อนบันทึก (ชื่อลูกค้ากับหมายเหตุบนเว็บคงของเดิมไว้)");

  for (let r = head + 2; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const a = at(row, 0);
    const filled = row.map((v) => String(v ?? "").trim()).filter(Boolean);
    // แถวยอดรวม (ในตาราง = คอลัมน์ A · ท้ายใบ = คอลัมน์ D) — คิดใหม่เองจากรายการ เก็บแค่ส่วนลดกับยอดสุทธิไว้เทียบ
    //   ใช้ข้อความแรก/ตัวสุดท้ายของแถว — คอลัมน์ถูกลบ/แทรกก็ยังเจอ
    const label = filled[0] ?? "", value = filled.length > 1 ? filled[filled.length - 1] : "";
    if (value && !at(row, 2) && !at(row, 6) && /^(ยอดโดยรวม|ยอดรวม|รวมเป็นเงิน|ส่วนลด)/.test(label)) {
      const n = /^-?[\d,]+(\.\d+)?(e-?\d+)?$/i.test(value) ? toNum(value) : null; // #REF! = สูตรพัง ไม่ใช่ 0
      if (r <= lastItem) group = "";                             // จบหมวด — แถวถัดไปที่ไม่มีหัวหมวด = ไม่มีหมวด
      else if (/^ส่วนลด/.test(label)) discount = Math.abs(n ?? 0);
      else if (label === "ยอดโดยรวมสุทธิ") net = n;
      continue;
    }
    if (r > lastItem && /^หมายเหตุ\s*:/.test(label)) zone = "notes";
    if (zone === "notes") {
      if (!filled.length) { zone = "after"; continue; }
      const t = label.replace(/^หมายเหตุ\s*:\s*/, "").trim();
      if (t && !DEFAULT_FOOTER_NOTES.some((d: string) => squash(d) === squash(t))) notes.push(t);
      continue;
    }
    if (zone === "after" || !filled.length) continue;

    const rawName = at(row, 1);
    const isSeq = /^\d+([.,]\d+)?$/.test(a);
    // ชื่อหมวด = มีแต่ข้อความในคอลัมน์ A (หรือช่างพิมพ์หมวดใหม่ไว้ช่องรายการ โดยไม่มีเลขลำดับ/ตัวเลขใด ๆ)
    if (a && !isSeq && !rawName) { group = a; continue; }
    if (!a && rawName && r < lastItem && ![2, 4, 5, 6, 7].some((c) => at(row, c))) { group = rawName; continue; }
    if (!rawName) {
      if (toNum(at(row, 7)) || toNum(at(row, 6))) warnings.push(`แถวที่ ${r + 1} มีราคาแต่ไม่มีชื่องาน — ไม่ได้นำเข้า`);
      continue;
    }

    const qty = at(row, 2) === "" ? 1 : toNum(at(row, 2));
    const mat = price(at(row, 4)), lab = price(at(row, 5));
    const unitPrice = price(at(row, 6)) ?? r2((mat ?? 0) + (lab ?? 0));
    const total = toNum(at(row, 7));
    const computed = r2(r2(qty) * unitPrice);
    // ช่างพิมพ์ยอดทับสูตร → ยึดยอดในไฟล์ (กติกาเดียวกับใบช่าง)
    const mismatch = !!total && Math.abs(total - computed) > 0.5;
    const unit_price = mismatch && qty ? r2(total / qty) : unitPrice;
    if (mismatch) warnings.push(`“${rawName.slice(0, 40)}” — ยอดในไฟล์ ${total.toLocaleString()} แต่ ${qty} × ${unitPrice.toLocaleString()} = ${computed.toLocaleString()} → ใช้ยอดในไฟล์`);
    if (cols[4] >= 0 && cols[5] >= 0 && (mat != null || lab != null) && Math.abs((mat ?? 0) + (lab ?? 0) - unit_price) > 0.5) {
      warnings.push(`“${rawName.slice(0, 40)}” — ค่าวัสดุ + ค่าแรง = ${r2((mat ?? 0) + (lab ?? 0)).toLocaleString()} ไม่ตรงกับราคางาน ${unit_price.toLocaleString()} → ยอดคิดจากราคางาน`);
    }
    const raw = { group_label: group, name: rawName, unit: at(row, 3), remark: at(row, 8) };
    items.push({
      group_label: collect(raw.group_label), name: collect(raw.name), qty, unit: collect(raw.unit), remark: collect(raw.remark),
      material_price: mat, labor_price: lab, unit_price, line_total: r2(r2(qty) * unit_price),
      source: "import", raw_total: total, raw,
    });
  }

  const computedTotal = r2(items.reduce((s, it) => s + it.line_total, 0));
  const statedTotal = net == null ? null : r2(net + discount);
  if (statedTotal != null && Math.abs(statedTotal - computedTotal) > 0.5) {
    warnings.push(`ยอดรวมในไฟล์ ${statedTotal.toLocaleString()} ไม่ตรงกับผลบวกรายการ ${computedTotal.toLocaleString()}`);
  }
  const rawNote = lostA && !notes.length ? undefined : notes.join("\n");
  return {
    ownForm: true, sheetName: sheet.name, rawCustomer,
    customer: { name: collect(rawCustomer.name), address: collect(rawCustomer.address), phone: "" },
    issueDateRaw: dateRaw, items, statedTotal, computedTotal, discount, rawNote, note: collect(rawNote ?? ""),
    changes: [...all.values()], warnings, installmentText: [],
  };
}

export function importQuoteXlsx(buf: Buffer): ImportResult {
  const sheets = readXlsx(buf);
  const sheet = pickQuoteSheet(sheets);
  if (!sheet) throw new Error("ไม่พบชีตที่เป็นใบเสนอราคาในไฟล์นี้");
  const own = ownHeader(sheet);
  if (own) return parseOwnForm(sheet, own);

  const rows = sheet.rows;
  const warnings: string[] = [];
  const allChanges = new Map<string, FixChange>();
  const collect = (s: string) => {
    const r = fixThai(s);
    for (const c of r.changes) allChanges.set(`${c.from}→${c.to}`, c);
    return r.text;
  };

  // ── หัวเอกสาร: ลูกค้า / วันที่ / โทร ──
  let custRaw = "", dateRaw = "", phone = "";
  for (let r = 0; r < Math.min(8, rows.length); r++) {
    const line = (rows[r] ?? []).join(" ").trim();
    if (!custRaw && /รายการงาน/.test(line)) custRaw = line.replace(/.*?รายการงาน\s*/, "").trim();
    if (!dateRaw) dateRaw = /วันที่\s*([\d/.\-]+)/.exec(line)?.[1] ?? "";
    if (!phone) phone = /โทร\.?\s*([\d\- ]{8,})/.exec(line)?.[1]?.trim() ?? "";
  }
  // ชื่อลูกค้า = คำนำหน้า + ชื่อ · ที่อยู่ = ตั้งแต่ "เลขที่/บ้านเลขที่" หรือเลขบ้าน (123/45) เป็นต้นไป
  const addrAt = custRaw.search(/\s(?:บ้าน)?เลขที่\s*|\s\d+\/\d+/);
  const rawCustomer = addrAt > 0
    ? { name: custRaw.slice(0, addrAt), address: custRaw.slice(addrAt).replace(/^\s*(?:บ้าน)?เลขที่\s*/, "") }
    : { name: custRaw, address: "" };
  const customer = { name: collect(rawCustomer.name).trim(), address: collect(rawCustomer.address).trim(), phone };

  // ── ตาราง ──
  const det = detectColumns(rows);
  if (!det) throw new Error("อ่านหัวตารางไม่ออก — ไฟล์อาจเป็นคนละแบบ ลองแปลงเป็น .xlsx ปกติก่อน");
  const { c } = det;

  const items: ImportedItem[] = [];
  let statedTotal: number | null = null;
  let group = "", rawGroup = "";
  let junkRows = 0;

  for (let r = det.header + 2; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const rawName = cell(row, c.name);
    const qty = toNum(cell(row, c.qty));
    const total = c.total >= 0 ? toNum(cell(row, c.total)) : 0;
    const unitPrice = c.work >= 0 && cell(row, c.work) ? toNum(cell(row, c.work)) : toNum(cell(row, c.price));

    // แถวว่าง / แถวขยะ (ไม่มีชื่องาน และไม่มียอด)
    if (!hasText(rawName) && total === 0) { if (row.some((v) => String(v ?? "").trim())) junkRows++; continue; }

    // "ยอดโดยรวม" — ไม่ใช่รายการ เก็บไว้เทียบ
    if (/^ยอด(โดย)?รวม/.test(rawName)) { statedTotal = total || null; continue; }
    // "หมายเหตุ ..." — ไม่ใช่รายการ (ระบบมีหมายเหตุมาตรฐานของตัวเองอยู่แล้ว)
    if (/^หมายเหตุ/.test(rawName)) continue;

    // หัวข้อหมวด = มีชื่อ แต่ไม่มีปริมาณและไม่มียอด
    if (hasText(rawName) && qty === 0 && total === 0) {
      rawGroup = rawName.replace(/\($/, "").trim();
      group = collect(rawGroup);
      continue;
    }

    const name = collect(rawName);
    if (!name) continue;

    const matRaw = c.price >= 0 ? cell(row, c.price) : "";
    const labRaw = c.labor >= 0 ? cell(row, c.labor) : "";
    // ใบช่างบางแถวใส่ราคาซ้ำทั้งช่องวัสดุและค่าแรง (เช่น เข็ม KEMREX) → ถือว่าเป็นค่าวัสดุอย่างเดียว
    const mat = matRaw ? toNum(matRaw) : null;
    const lab = labRaw && toNum(labRaw) !== mat ? toNum(labRaw) : null;

    const filePrice = unitPrice || (qty ? r2(total / qty) : 0);
    const computed = r2((qty || 1) * filePrice);
    // ยอดในไฟล์ไม่ตรง ปริมาณ × ราคา (ช่างพิมพ์ยอดทับสูตร) → ยึด "ยอดในไฟล์" แล้วปรับราคาต่อหน่วยให้คูณได้ยอดนั้น
    //   เดิมหน้าจอโชว์ยอดไฟล์ แต่ตอนบันทึกคิด ปริมาณ × ราคา ใหม่ → ยอดเปลี่ยนเองหลังกดบันทึก (13 พ.ย.69)
    const mismatch = !!total && Math.abs(total - computed) > 0.5;
    const price = mismatch ? r2(total / (qty || 1)) : filePrice;

    items.push({
      group_label: group,
      name,
      qty: qty || 1,
      unit: collect(cell(row, c.unit)) || "งาน",
      material_price: mat && mat > 0 ? mat : null,
      labor_price: lab && lab > 0 ? lab : null,
      unit_price: price,
      line_total: r2((qty || 1) * price),
      remark: c.remark >= 0 ? collect(cell(row, c.remark)) : "",
      source: "import",
      raw_total: total,
      raw: { group_label: rawGroup, name: rawName, unit: cell(row, c.unit) || "งาน", remark: c.remark >= 0 ? cell(row, c.remark) : "" },
    });

    // ยอดในไฟล์ไม่ตรงกับ ปริมาณ × ราคา (ช่างพิมพ์ทับสูตร)
    if (mismatch) {
      warnings.push(`“${name.slice(0, 40)}” — ยอดในไฟล์ ${total.toLocaleString()} แต่ ${qty || 1} × ${filePrice.toLocaleString()} = ${computed.toLocaleString()} → ใช้ยอดในไฟล์ (ราคางานปรับเป็น ${price.toLocaleString()}/หน่วย)`);
    }
  }

  const computedTotal = r2(items.reduce((a, it) => a + it.line_total, 0));
  if (statedTotal != null && Math.abs(statedTotal - computedTotal) > 0.5) {
    warnings.push(`ยอดรวมในไฟล์ ${statedTotal.toLocaleString()} ไม่ตรงกับผลบวกรายการ ${computedTotal.toLocaleString()}`);
  }
  if (junkRows > 0) warnings.push(`ข้ามแถวว่าง/แถวขยะท้ายตาราง ${junkRows} แถว`);

  const extra = sheets.filter((s) => s !== sheet && s.rows.some((r) => r.some((v) => String(v ?? "").trim())));
  if (extra.length) warnings.push(`ไฟล์มีชีตอื่นอีก ${extra.length} ชีต (${extra.map((s) => s.name).join(", ")}) — ไม่ได้นำเข้า`);

  // ใบเบิกงวดที่ปนมา — เก็บข้อความดิบไว้ให้คนตรวจ (มักลอกจากงานอื่นมา ยอดไม่ตรง)
  const instSheet = sheets.find((s) => s.rows.some((r) => /ใบเบิกงวด/.test(r.join(" "))));
  const installmentText = instSheet
    ? instSheet.rows.map((r) => r.filter((v) => String(v ?? "").trim()).join(" ").trim()).filter(Boolean)
    : [];
  if (installmentText.length) {
    warnings.push("ไฟล์มีใบเบิกงวดปนมาด้วย — ตรวจก่อนใช้ ใบจริงมักลอกจากงานอื่นแล้วลืมแก้ (ยอด/วันที่ไม่ตรง)");
  }

  return {
    ownForm: false,
    sheetName: sheet.name,
    customer,
    rawCustomer,
    issueDateRaw: dateRaw,
    items,
    statedTotal,
    computedTotal,
    changes: [...allChanges.values()],
    warnings,
    installmentText,
  };
}
