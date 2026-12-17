/**
 * pane-calc — "บาน 1 ช่อง" ในห้องกระจก/กั้นห้อง (G6) คิดราคายังไง
 * ─────────────────────────────────────────────────────────────────────────────
 * ทำไมต้องแยกออกมาเป็นไฟล์ (เจ้าของสั่ง 21 ส.ค.69 "ทำให้เป็นก้อนเดียวกัน"):
 *   บานเลื่อน SMS/ยูโร/SlimLux ที่อยู่ในห้องกระจก ต้องคิดราคา "เท่ากับหน้า G1 เป๊ะ"
 *   เดิม RoomComposer สร้าง opt เองแบบย่อ → ตกหล่น 2 อย่างเงียบ ๆ
 *     ① spec (ราง/มือจับ) ไม่ถูกส่ง → คิดตามค่าตั้งต้นเสมอ แถมไม่มีช่องให้เลือก
 *     ② อุปกรณ์จากใบตัด (cutHardwareLines) ไม่ถูกส่ง → ค่าของใช้รายการเก่าในสูตร (ไม่ผูกสโตร์)
 *   ย้ายมาที่นี่แล้ว หน้า G6 เรียกฟังก์ชันเดียว · สคริปต์ verify-room-parity เทียบกับ G1 ได้ตรง ๆ
 *
 * ⚠ แก้ไฟล์นี้ต้องรัน  node scripts/verify-room-parity.mjs
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-expect-error — engine เป็น ESM JS ล้วน
import { computeCost } from "./engine.mjs";
// @ts-expect-error — products เป็น ESM JS ล้วน
import { PRODUCTS } from "./products.mjs";
// @ts-expect-error — bootstrap เป็น ESM JS ล้วน (auto-เติม p.addons ตามชื่อรุ่น เช่น 'grid'/'closer'/'drop_floor' ฯลฯ)
import { applyBootstrap } from "./bootstrap.mjs";
// @ts-expect-error — r39-data เป็นไฟล์ข้อมูล .json (ใช้เป็น input ให้ applyBootstrap เติม addons) — ตรงแบบ pricebook.json (weight-backfill.ts/stock-link.ts) กันพัง node ESM loader ในสคริปต์ verify
import R39DATA from "./r39-data.json" with { type: "json" };
// @ts-expect-error — mosquito helper เป็น ESM JS ล้วน
import { computeMosquitoR4 } from "./mosquito.mjs";
// @ts-expect-error — door-zip helper เป็น ESM JS ล้วน
import { computeDoorZipR4 } from "./door-zip.mjs";
import { withUniversalAddons } from "./universal-addons.ts";
import { resolveAluColor } from "./alu-colors.ts";
import { stockColorOfCalc } from "./stock-link.ts";
import { cutHardwareLines, HANDLE_FIELDS, HW_FROM_CUTLIST } from "./hardware-from-cutlist.ts";
import type { PaneUse } from "./room-desc.ts";

// บั๊กที่แก้ (เจ้าของสั่ง 25 ส.ค.69 "ห้องกระจกไม่มีคาดตาราง"): PANE_BY_KEY ด้านล่างสร้าง snapshot ของ prod.addons
//   ตอนโมดูลนี้ถูก import — ปกติ Calculator40Client.tsx เป็นคนเรียก applyBootstrap (เติม 'grid'/'closer'/'thresh'/
//   'drop_floor' ฯลฯ ตามชื่อรุ่น) แต่ RoomComposer (ผู้ import ไฟล์นี้) ถูก import "ก่อน" โค้ดของ Calculator40Client.tsx
//   เองจะรัน (ES module: imports ทั้งหมดถูก evaluate ก่อนเสมอ) → PANE_BY_KEY แช่แข็ง addons "ก่อน" bootstrap เติม
//   ผลคือบานในห้องกระจก (G6) ขาด addon ที่หน้า G1 มีแบบเงียบๆ ทุกรุ่น (ไม่ใช่แค่ 'grid')
//   เรียกที่นี่เอง ก่อนสร้าง PANE_TYPES/PANE_BY_KEY กันพึ่งลำดับ import ของไฟล์อื่น (idempotent อยู่แล้ว ดู bootstrap.mjs)
applyBootstrap(PRODUCTS, R39DATA);

/** ผนังทึบ (รวมโครง) — ใส่เป็น "ช่องบาน" ในด้านได้ · ไม่ใช่ G1 จึงระบุมือ */
export const WALL_PANES: { key: string; label: string }[] = [
  { key: "wall_smartboard", label: "ผนังสมาร์ทบอร์ด (รวมโครง)" },
  { key: "wall_gypsum", label: "ผนังยิปซั่ม (รวมโครง)" },   // 17 ธ.ค.69
  { key: "wall_corrugated", label: "ผนังอลูลูกฟูก (รวมโครง)" },
  { key: "wall_composite", label: "ผนังคอมโพสิต (รวมโครง)" },
  { key: "wall_roofsheet", label: "ผนังแผ่นหลังคา (รวมโครง)" },   // 14 ต.ค.69 — เลือกวัสดุ (โพลีตัน/ดีไลท์/ชินโค/เมทัล/ไวนิล) ผ่าน pane.material
];

/** ชนิดบานในห้องกระจก = ทุกรุ่น G1 (บาน) + G2 (ระแนง·รั้ว·ราว · เจ้าของสั่ง 10 ต.ค.69 "รูปด้านเพิ่มระแนงได้") + ผนังทึบ
 *  รุ่นใหม่ใน group 1/2 โผล่เองไม่ต้องมาเติม */
export const PANE_TYPES: { key: string; label: string }[] = [
  ...Object.values(PRODUCTS as Record<string, any>)
    .filter((p: any) => p && (p.group === 1 || p.group === 2) && !p.pickerHide && !p.noPane)   // noPane = ไม่ใช่ "บาน" (อลูทึบ ไส้บาน: ไม่มีโครง/ค่าติดตั้ง — คิดจากการ์ดของตัวเอง)
    .map((p: any) => ({ key: p.id as string, label: p.name as string })),
  ...WALL_PANES.filter((w) => (PRODUCTS as Record<string, any>)[w.key]),
];

/** รุ่น + ของเสริม universal (งานไฟ/บานล่างทึบ/ม่านซิปหลังคา) + ม่านซิปประตู (มีเฉพาะ G6) */
export const PANE_BY_KEY: Record<string, any> = Object.fromEntries(
  PANE_TYPES.map((t) => {
    const base = (PRODUCTS as any)[t.key];
    return [t.key, base ? withUniversalAddons(base, { doorZip: true }) : base];
  })
);

/** สีอบพิเศษ/ตร.ม. (ราคาขาย) — ใช้กับผนังแผ่นอลู (ลูกฟูก/คอมโพ · prod.showColor) */
export const SHEET_FIN: Record<string, number> = { white: 0, sahara: 300, special: 1700, woodSpecial: 2400, woodStock: 2400 };
/** รุ่นที่ใช้ "สีโครงพิเศษ/ตร.ม." (R3.9) — เฉพาะผนังแผ่นที่ BOM ไม่คิดสีเอง · รุ่นอื่น (ระแนง/รั้ว/ราว/ฯลฯ) คิดสีจากเส้น/กล่องใน BOM แล้ว ห้ามบวกซ้ำ */
//   30 ต.ค.69 เจ้าของเคาะ: ลูกฟูกคิดค่าอบสีเฉพาะสีที่ต้องอบ (engine prod.sheetBakeFin) · คอมโพสิตไม่คิดสี → สองรุ่นนี้ออกจากชุดนี้ (G6 = G1)
export const SHEET_FIN_PRODS = new Set(["wall_smartboard", "wall_gypsum", "wall_roofsheet", "aluwave"]);

export type Pane = {
  key: number;
  typeKey: string;   // R4.0 product id
  form?: string;     // รูปแบบเปิด (อิสระ/สลับ/ลากจูง/เปิดคู่กลาง) — undefined = prod.defForm
  w: number; h: number; n: number;   // เมตร, เมตร, จำนวนบาน
  fixedPanes?: number;               // บานติดตาย (ลด movePanes ของมุ้ง)
  addons: Record<string, any>;
  colorIdx?: string; // สีอลูต่อบาน override ("" = ตามห้อง)
  glassOvr?: string; // กระจกต่อบาน override ("" = ตามห้อง)
  use?: PaneUse;     // ประตู/หน้าต่าง — คุมคำขึ้นต้นในใบเสนอ
  sill?: string;     // พื้นล่างประตู — label เท่านั้น
  spec?: Record<string, string>;  // specOpts ของรุ่น (ราง/มือจับ) — ไม่ตั้ง = ค่าตั้งต้นของรุ่น
  cut?: Record<string, string>;   // มือจับจากใบตัด (ยี่ห้อ/สี/ซ้าย/ขวา) — เฉพาะรุ่น HW_FROM_CUTLIST
  material?: string;              // วัสดุแผ่น (เฉพาะรุ่นที่มี prod.materials เช่น ผนังแผ่นหลังคา) — ไม่ตั้ง = prod.defMaterial
};

/** ค่าตั้งต้น specOpts — ต้องตรงกับหน้า G1 (Calculator40Client: specOpts.forEach) */
export function specDefaults(prod: any): Record<string, string> {
  const s: Record<string, string> = {};
  for (const o of (prod?.specOpts ?? [])) s[o.key] = o.def ?? o.opts?.[0] ?? "";
  return s;
}
export const paneSpec = (prod: any, pane: Pane): Record<string, string> => ({ ...specDefaults(prod), ...(pane.spec || {}) });
export const paneCut = (pane: Pane): Record<string, string> => {
  const c: Record<string, string> = {};
  for (const f of HANDLE_FIELDS) c[f.key] = pane.cut?.[f.key] ?? f.def;
  return c;
};

/**
 * ราคาต่อบาน (ขายรวมติดตั้ง) — ชุด opt เดียวกับหน้า G1
 * @returns amount = ราคาขายรวมติดตั้ง · mosqLabel = ข้อความมุ้งที่ขึ้นใบ · r = ผลเต็มจาก engine
 */
/** กำไร 3 ก้อน + โหมด — ห้องกระจก G6 ต้องส่งมาครบ ไม่งั้นช่อง % บนจอเป็นของตาย */
export type PaneProfit = { manual?: boolean; edit?: { mat?: boolean; prod?: boolean; inst?: boolean } | null; mat?: number; prod?: number; inst?: number };

export function panePrice(
  pane: Pane, pb: any, roomColor: string, roomGlass: string, profitPct: number, movePanesOverride?: number,
  profitOpt?: PaneProfit,
): { amount: number; mosqLabel?: string; r?: any } {
  // รุ่นนอกลิสต์ (เช่น บานย่อยในชุดผสมบาน) → ใช้ตัวจาก PRODUCTS ตรง ๆ ห้ามคืน 0 เงียบ ๆ
  const prod = PANE_BY_KEY[pane.typeKey] || (PRODUCTS as any)[pane.typeKey];
  if (!prod) return { amount: 0 };
  const rc = resolveAluColor(pane.colorIdx || roomColor);
  const glassType = prod.defGlass ? (pane.glassOvr || roomGlass || prod.defGlass) : undefined;
  const wCm = (pane.w || 1) * 100, hCm = (pane.h || 1) * 100;
  const formVal = (prod.forms?.length ? (pane.form || prod.defForm) : prod.defForm);
  const opt: any = {
    w: wCm, h: hCm, p: pane.n || 1, form: formVal,
    color: rc.bake, colorName: rc.label, glassType, material: (prod.materials ? (pane.material || prod.defMaterial) : prod.defMaterial) ?? undefined,
    stockColor: stockColorOfCalc(pane.colorIdx || roomColor),   // ราคาเส้นตามสีจริงในสโตร์
    colorKey: pane.colorIdx || roomColor,                        // ราคาเส้นแยกสีจากไฟล์ถอดทุน
    profitPct, installProfitPct: profitPct, addons: pane.addons || {},
    // กำไร 3 ก้อนแยก + โหมดกรอกเอง — ไม่ส่งมา = ใช้สูตรตามไฟล์เหมือนเดิมเป๊ะ
    //   (เจ้าของจับได้ 10 ก.ย.69 "ช่องกำไรค่าผลิต/ค่าติดตั้ง ไม่มีผลกับราคาเลย")
    // R4.1: แก้ทีละก้อน (edit) — ก้อนที่ไม่ได้แตะยังตามตาราง · ใบเก่า (manual ล้วน) = ทั้ง 3 ก้อนตาม % ที่กรอก
    ...(profitOpt && profitOpt.edit ? { profitEdit: profitOpt.edit } : {}),
    ...(profitOpt && (profitOpt.manual || profitOpt.edit) ? {
      profitManual: !!profitOpt.manual,
      profitMat: profitOpt.mat ?? profitPct,
      profitProd: profitOpt.prod ?? profitPct,
      profitInst: profitOpt.inst ?? profitPct,
      installProfitPct: profitOpt.inst ?? profitPct,
    } : {}),
    spec: paneSpec(prod, pane),                                  // ราง/มือจับ ฯลฯ — ชุดเดียวกับ G1
    // finRate เป็นราคาขาย → ÷(1+กำไร%) เป็นทุน แล้วเอนจิน ×(1+กำไร%) กลับ (ไม่ขึ้นกับกำไร%)
    // สีโครงพิเศษ/ตร.ม. (R3.9) — เฉพาะรุ่นแผ่นที่ "ไม่มีเส้นอลูใน BOM" (ผนังลูกฟูก/คอมโพสิต) เท่านั้น
    //   🐞 QA 30 ต.ค.69: รุ่นที่ BOM คิดสีจากเส้นแล้ว (ระแนง/ประตูรั้ว/ราว/บานเลื่อนระแนง/วงกบไม้/Velora) ถูกบวกซ้ำ → ห้องกระจกแพงกว่าหน้า G1 11–44%
    //   กำไร 0% ต้องเป็น 0 ไม่ใช่เด้งเป็น 100 (`|| 100` เดิม)
    frameColorRate: (prod.showColor && SHEET_FIN_PRODS.has(prod.id))
      ? ((SHEET_FIN[rc.bake] || 0) / (1 + (Number.isFinite(profitPct) ? profitPct : 100) / 100)) : 0,
  };
  const movePanes = movePanesOverride ?? Math.max(1, (pane.n || 1) - (pane.fixedPanes || 0));
  const mq = computeMosquitoR4(PRODUCTS, pane.addons || {}, { wCm, hCm, movePanes, form: formVal,
    colorOpt: { color: opt.color, colorKey: opt.colorKey, stockColor: opt.stockColor } }, pb, profitPct, profitPct);   // กรอบมุ้งสีเดียวกับบาน
  if (mq) opt.mosquitoR4 = mq;
  if (pane.addons?.dgNc) opt.digiNc = true;
  if (pane.addons?.handleQty > 1) opt.handleQty = pane.addons.handleQty;   // จำนวนชุดมือจับ (เจ้าของเคาะ 24ส.ค.69) — เว้น/1 = พฤติกรรมเดิม
  const dz = computeDoorZipR4(pane.addons || {}, { wCm, hCm }, pb, profitPct);
  if (dz) opt.doorZipR4 = dz;
  // อุปกรณ์จากใบตัด (รุ่นที่เปิดแล้ว) — ต้องส่งเหมือน G1 ไม่งั้นค่าของคนละชุด/คนละราคา
  const hwl = cutHardwareLines({ prodId: prod.id, w: wCm, h: hCm, p: pane.n || 1, form: formVal, spec: opt.spec, cut: paneCut(pane) });
  if (hwl?.length) opt.hardwareLines = hwl;
  opt.hwNoCutSpec = HW_FROM_CUTLIST.has(prod.id) && !hwl?.length;
  const r: any = computeCost(pb, prod, opt);
  return { amount: r.sell.withInstall, mosqLabel: mq?.label, r };
}
