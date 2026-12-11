/**
 * cutlist/hardware — อุปกรณ์/ฮาร์ดแวร์ร่วม (พอร์ตจากส่วน "⑤ สรุปอุปกรณ์" ในไฟล์ รวมใบตัด_JR_2)
 *   · sku = รหัสสโตร์ JR##### → ตัดสต็อก + เทียบคงเหลือได้ (เชื่อมหน้าสโตร์)
 *   · มือจับ = ตาราง lookup ยี่ห้อ+ชนิด+สี → SKU (จากคอลัมน์ AA:AB ในไฟล์)
 * หน่วยความยาว = ซม. เสมอ
 */
import type { CutInput, HardwareCtx } from "./engine";

// ── ตาราง lookup มือจับ (ยี่ห้อ+ชนิด+สี → SKU) — ตรงกับ AA:AB ในไฟล์ SMS ──
export const HANDLE_SKU: Record<string, string> = {
  "เมโทรกุญแจอบขาว": "JR00368", "เมโทรกุญแจดำ": "JR00371",
  "เมโทรล็อคอบขาว": "JR00369", "เมโทรล็อคดำ": "JR00372",
  "เมโทรดัมมี่อบขาว": "JR00370", "เมโทรดัมมี่ดำ": "JR00373",
  "Alignกุญแจอบขาว": "JR00377", "Alignกุญแจดำ": "JR00374",
  "Alignล็อคอบขาว": "JR00378", "Alignล็อคดำ": "JR00375",
  "Alignดัมมี่อบขาว": "JR00379", "Alignดัมมี่ดำ": "JR00376",
};
export const HANDLE_BRANDS = ["เมโทร", "Align"];
export const HANDLE_COLORS = ["อบขาว", "ดำ"];
// ชนิดมือจับต่อบาน (ซ้าย/ขวา) — ใช้ใน dropdown · "อื่นๆ" = พิมพ์ชื่อเอง (ดู otherHandleRow)
export const HANDLE_TYPES = ["กุญแจ+ล็อค", "ล็อค+ดัมมี่", "ล็อค", "ดัมมี่+ดัมมี่", "ดัมมี่", "Digital lock", "-", "อื่นๆ"];

const brandOf = (o: CutInput) => o.handleBrand || "เมโทร";
const colorOf = (o: CutInput) => o.handleColor || "อบขาว";
/** SKU มือจับตามชนิด (กุญแจ/ล็อค/ดัมมี่) + ยี่ห้อ + สีที่เลือก */
export const handleSku = (o: CutInput, part: "กุญแจ" | "ล็อค" | "ดัมมี่") => HANDLE_SKU[brandOf(o) + part + colorOf(o)] ?? "";

// นับชนิดมือจับจากช่องซ้าย/ขวา (handles="L" = บานเดียว ใช้ซ้ายอย่างเดียว)
export const handlePicks = (o: CutInput, handles: "LR" | "L") => (handles === "LR" ? [o.handleL, o.handleR] : [o.handleL]).filter(Boolean) as string[];
const countEq = (arr: string[], v: string) => arr.filter((x) => x === v).length;
/** จำนวน "มือจับกุญแจ" = นับ "กุญแจ+ล็อค" */
export const keyCount = (p: string[]) => countEq(p, "กุญแจ+ล็อค");
/** จำนวน "ตัวล็อค" (ตัวที่มีล็อค) = กุญแจ+ล็อค · ล็อค+ดัมมี่ · ล็อค */
export const lockCount = (p: string[]) => countEq(p, "กุญแจ+ล็อค") + countEq(p, "ล็อค+ดัมมี่") + countEq(p, "ล็อค");
/** จำนวน "ดัมมี่" = ล็อค+ดัมมี่ + 2×ดัมมี่คู่ + ดัมมี่ */
export const dummyCount = (p: string[]) => countEq(p, "ล็อค+ดัมมี่") + 2 * countEq(p, "ดัมมี่+ดัมมี่") + countEq(p, "ดัมมี่");
export const digitalCount = (p: string[]) => countEq(p, "Digital lock");

// แกนมือจับ B: สูง>280→2 · >140→1 · ไม่งั้น 0 (ต่อ 1 ตัวล็อค)
export const stemB = (H: number, hi = 280) => (H > hi ? 2 : H > 140 ? 1 : 0);

/** ชุดมือจับ (กุญแจ/ล็อค/ดัมมี่/Digital + แกน/ปลาย/ตัวที/ก้ามปู) ที่ใช้ร่วมประตู/เลื่อนหลายรุ่น
 *   lockScale = คูณจำนวนตัวล็อค (บางรุ่นแกน/ปลาย = 2×ล็อค) · handles="LR"|"L" */
// opt.stemBHigh: เกณฑ์ความสูงที่แกน B เป็น 2 อัน (ตั้งต้น 280 ทุกรุ่น · รางบนเฟรมปกติ = 200 ตามไฟล์ 10 ธ.ค.69)
export function handleHardware(handles: "LR" | "L" = "LR", opt: { stemBHigh?: number } = {}): HardwareDef[] {
  const hi = opt.stemBHigh ?? 280;
  const P = (o: CutInput) => handlePicks(o, handles);
  return [
    { name: (o) => `มือจับ กุญแจ (${brandOf(o)})`, sku: (o) => handleSku(o, "กุญแจ"), qty: (o) => keyCount(P(o)), unit: "ชุด" },
    { name: (o) => `มือจับ ล็อค (${brandOf(o)})`, sku: (o) => handleSku(o, "ล็อค"), qty: (o) => lockCount(P(o)), unit: "ชุด" },
    { name: (o) => `มือจับ ดัมมี่ (${brandOf(o)})`, sku: (o) => handleSku(o, "ดัมมี่"), qty: (o) => dummyCount(P(o)), unit: "ชุด" },
    { name: "Digital lock (ซื้อแยก)", qty: (o) => digitalCount(P(o)), unit: "ชุด", noStock: true, note: "ไม่ตัดสต็อก" },
    { name: "แกนมือจับ A", sku: "JR00478", qty: (o) => 2 * lockCount(P(o)), unit: "อัน" },
    { name: "แกนมือจับ B", sku: "JR00479", qty: (o) => stemB(o.H, hi) * lockCount(P(o)), unit: "อัน", note: "สูง>140→1 · >" + hi + "→2" },
    { name: "ปลายมือจับ ดำ", sku: "JR00476", qty: (o) => 2 * lockCount(P(o)), unit: "อัน" },
    { name: "ตัวที เงิน", sku: "JR00475", qty: (o) => lockCount(P(o)), unit: "อัน" },
    { name: "ก้ามปูรับล็อค", sku: "JR00477", qty: (o) => 2 * lockCount(P(o)), unit: "อัน" },
    otherHandleRow("handleL", { label: "มือจับ ซ้าย (อื่นๆ)" }),
    ...(handles === "LR" ? [otherHandleRow("handleR", { label: "มือจับ ขวา (อื่นๆ)" })] : []),
  ];
}

export type HardwareDef = {
  name: string | ((o: CutInput) => string);
  qty: (o: CutInput, ctx: HardwareCtx) => number;
  sku?: string | ((o: CutInput) => string);
  unit?: string;
  note?: string;
  noStock?: boolean;
  /** ทศนิยมของจำนวน (ตั้งต้น 1) — ชีตตัดบางแถวปัด 2 ตำแหน่ง เช่น ยางเฟี้ยมยูโร ROUND(…,2) */
  dp?: number;
};

/**
 * แถวอุปกรณ์ "อื่นๆ พิมพ์เอง" — ใช้ร่วมกับทุก opt ที่มีตัวเลือก "อื่นๆ" (มือจับ/มือจับใบแม่-ใบลูก ฯลฯ)
 *   key = ชื่อฟิลด์ตัวเลือก (เช่น "handleL","motherHandle") · ค่าข้อความที่พิมพ์เก็บคู่กันที่ `${key}_other`
 *   เมื่อค่า option = "อื่นๆ" → ออกแถว noStock 1 รายการ ชื่อ = ข้อความที่พิมพ์ (ว่าง = label เริ่มต้น)
 *   gate = เงื่อนไขเพิ่มเติม (เช่น มือจับใบลูก ต้องมีบานลองก่อน) — ไม่ใส่ = ใช้ได้เสมอ
 */
export function otherHandleRow(key: string, opts?: { label?: string; gate?: (o: CutInput) => boolean }): HardwareDef {
  const otherKey = `${key}_other`;
  const gate = opts?.gate ?? (() => true);
  const label = opts?.label ?? "มือจับ (อื่นๆ)";
  return {
    name: (o) => String((o as unknown as Record<string, unknown>)[otherKey] ?? "").trim() || label,
    qty: (o) => (gate(o) && (o as unknown as Record<string, unknown>)[key] === "อื่นๆ" ? 1 : 0),
    unit: "ชุด",
    noStock: true,
    note: "พิมพ์เอง — ไม่ตัดสต็อก",
  };
}

/**
 * สักหลาด 5×3 (เมตร) — รอบกรอบบาน (ขวางบน+เสากุญแจ) × 4 ต่อบาน + เฟรมบน/ล่าง (รางเสียบ) + เฟรมข้าง
 *   พอร์ตจากสูตรไฟล์ (เปิดคู่กลาง/ลากจูง อ้างความยาวขวางบน · ชีตอิสระอ้าง E17=จำนวน → ตามไฟล์ตรง ๆ ผ่าน crossAsCount)
 *   panels = สปส.บานของรุ่น · postName = ชื่อโปรไฟล์เสากุญแจ (ชื่อต่างกันบางรุ่น)
 */
export function smsFeltMeters(o: CutInput, ctx: HardwareCtx, panels: number, postName = "เสากุญแจ ML", crossAsCount = false): number {
  // ชีต SMS_ตัด_อิสระ D68 อ้าง $E$17 = "จำนวน" ขวางบน ไม่ใช่ความยาว (ลากจูง/คู่กลาง อ้างความยาว)
  //   เจ้าของสั่ง 18 ก.ย.69 "ตีให้เท่าไฟล์เด๊ะ ๆ" → อิสระคิดตามไฟล์ตรง ๆ (600×300 3 บาน = 110.1 ม. ตรงชีต)
  //   ⚠ น่าจะเป็นสูตรพิมพ์ผิดในไฟล์ (ควรเป็น D17) — ถ้าเจ้าของแก้ไฟล์ ให้ส่ง crossAsCount=false
  const cross = crossAsCount ? ctx.qty("ขวางบน") : ctx.len("ขวางบน");
  const post = ctx.len(postName);
  const topF = ctx.len("เฟรมบน");
  const botF = ctx.len("เฟรมล่าง");
  const sideF = ctx.len("เฟรมข้าง");
  const rail7 = o.rail === "รางเตี้ย7มม";
  const cm = 2 * 2 * (cross + post) * panels + 2 * panels * topF + (rail7 ? 0 : 2 * panels * botF) + sideF;
  return cm / 100;
}

// ยางรูน้ำ/วาว: 2 + เพิ่มทุก 50ซม. เมื่อเฟรมล่าง (W−4.4) เกิน 150
const drainCount = (o: CutInput) => 2 + Math.max(0, Math.ceil((o.W - 4.4 - 150) / 50));

/**
 * ⑤ อุปกรณ์ SMS บานเลื่อน (อิสระ/สลับ · เปิดคู่กลาง · ลากจูง) — เหมือนกันทุกรุ่น ต่างที่ "panels"
 *   panels = ฟังก์ชันจำนวนบานที่คิดล้อ/น็อต/สักหลาด (อิสระ=N · เปิดคู่กลาง=2 · ลากจูง=N−1)
 *   handles = "LR" (2 มือจับ ซ้าย/ขวา) | "L" (มือจับเดียว) · postName = ชื่อเสากุญแจของรุ่น
 */
export function smsSlideHardware(
  panelsFn: (o: CutInput) => number,
  handles: "LR" | "L" = "LR",
  postName = "เสากุญแจ ML",
  crossAsCount = false,
): HardwareDef[] {
  return [
    { name: "ล้อ 27", sku: "JR00576", qty: (o) => 2 * panelsFn(o), unit: "ตัว" },
    ...handleHardware(handles),
    { name: "น็อต 1\" (ประกอบบาน)", sku: "JR00864", qty: (o) => 4 * panelsFn(o), unit: "ตัว" },
    { name: "น็อต 1\" (ประกอบเฟรม)", sku: "JR00864", qty: () => 8, unit: "ตัว" },
    { name: "น็อต 6 หุน (ยึดล้อ)", sku: "JR00863", qty: (o) => 4 * panelsFn(o), unit: "ตัว" },
    { name: "สักหลาด 5×3 (รวม)", sku: "JR00794", qty: (o, ctx) => smsFeltMeters(o, ctx, panelsFn(o), postName, crossAsCount), unit: "ม.", noStock: true, note: "ม้วนละ 250ม. · สะสมครบม้วนค่อยตัด (ไม่หักอัตโนมัติ)" },
    { name: "ยางรูน้ำลง", sku: "JR00589", qty: drainCount, unit: "อัน", note: "2 + เฟรมล่าง>150 เพิ่มทุก 50ซม." },
    { name: "วาวรูน้ำออก", sku: "JR00485", qty: drainCount, unit: "อัน", note: "2 + เฟรมล่าง>150 เพิ่มทุก 50ซม." },
    // ซิลิโคนรอบวงกบ ใน+นอก — สูตรเดียวกับคิดราคา 4.0 (เส้นรอบรูป ×2 ÷ 12.5 ม./หลอด) · รหัสจากเจ้าของ 19 ส.ค.69
    { name: "ซิลิโคน ใน+นอก", sku: "JR00504", qty: (o) => Math.ceil(((2 * (o.W + o.H)) / 100) * 2 / 12.5), unit: "หลอด" },
  ];
}

// ตัวเลือกมือจับสำหรับ UI (spec.opts) — ใส่ในรุ่นเลื่อน/ประตูที่มีมือจับ
export const HANDLE_OPTS_LR = [
  { key: "handleBrand", label: "ยี่ห้อมือจับ", choices: HANDLE_BRANDS },
  { key: "handleColor", label: "สีมือจับ", choices: HANDLE_COLORS },
  { key: "handleL", label: "มือจับ บานหลัก", choices: HANDLE_TYPES },
  { key: "handleR", label: "มือจับ บานรอง", choices: HANDLE_TYPES },
] as const;
export const HANDLE_OPTS_L = [
  { key: "handleBrand", label: "ยี่ห้อมือจับ", choices: HANDLE_BRANDS },
  { key: "handleColor", label: "สีมือจับ", choices: HANDLE_COLORS },
  { key: "handleL", label: "มือจับ", choices: HANDLE_TYPES },
] as const;

/**
 * ระบบมุ้ง SMS เลื่อน (FREE/CENTER/TOW) — พอร์ตจาก JR_SMS_เลื่อนอิสระ_รวม.xlsx (⑤ อุปกรณ์)
 *   "เฟรมเล็ก" = มุ้งเสริมง่าย (ไม่มีมือจับ/ล้อแยก) · "เฟรมใหญ่" = มุ้งเต็มบาน (มีล้อ+มือจับของตัวเอง)
 *   panelsFn = จำนวนมุ้ง (FREE/TOW = meshCount กรอกเอง · CENTER = 2 คงที่เสมอ)
 */
const meshHandleSku = (o: CutInput, part: "กุญแจ" | "ล็อค" | "ดัมมี่") =>
  HANDLE_SKU[(o.meshHandleBrand || "เมโทร") + part + (o.handleColor || "อบขาว")] ?? "";
const meshHandlePicks = (o: CutInput) => [o.meshHandleL, o.meshHandleR].filter(Boolean) as string[];

export function smsMeshHardware(panelsFn: (o: CutInput) => number): HardwareDef[] {
  const isBig = (o: CutInput) => o.mesh === "เฟรมใหญ่";
  const P = (o: CutInput) => (isBig(o) ? meshHandlePicks(o) : []);
  return [
    { name: "ล้อมุ้ง", sku: (o) => (isBig(o) ? "JR00576" : ""), qty: (o) => ((o.mesh ?? "ไม่มี") === "ไม่มี" ? 0 : 2 * panelsFn(o)), unit: "อัน", note: "1 บาน 2 อัน · เฟรมเล็ก ยังไม่มีรหัส SKU (รอผูก)" },
    { name: (o) => `มือจับมุ้ง กุญแจ (${o.meshHandleBrand || "เมโทร"})`, sku: (o) => meshHandleSku(o, "กุญแจ"), qty: (o) => keyCount(P(o)), unit: "ชุด" },
    { name: (o) => `มือจับมุ้ง ล็อค (${o.meshHandleBrand || "เมโทร"})`, sku: (o) => meshHandleSku(o, "ล็อค"), qty: (o) => lockCount(P(o)), unit: "ชุด" },
    { name: (o) => `มือจับมุ้ง ดัมมี่ (${o.meshHandleBrand || "เมโทร"})`, sku: (o) => meshHandleSku(o, "ดัมมี่"), qty: (o) => dummyCount(P(o)), unit: "ชุด" },
    { name: "แกนมือจับ A มุ้ง", sku: "JR00478", qty: (o) => 2 * lockCount(P(o)), unit: "อัน" },
    { name: "แกนมือจับ B มุ้ง", sku: "JR00479", qty: (o) => stemB(o.H) * lockCount(P(o)), unit: "อัน", note: "สูง>140→1 · >280→2" },
    { name: "ปลายมือจับ ดำ มุ้ง", sku: "JR00476", qty: (o) => 2 * lockCount(P(o)), unit: "อัน" },
    { name: "ตัวที เงิน มุ้ง", sku: "JR00475", qty: (o) => lockCount(P(o)), unit: "อัน" },
    { name: "ก้ามปูรับล็อค มุ้ง", sku: "JR00477", qty: (o) => 2 * lockCount(P(o)), unit: "อัน" },
  ];
}
