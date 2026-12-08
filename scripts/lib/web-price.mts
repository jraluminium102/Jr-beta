/**
 * web-price — คิดราคา "แบบเดียวกับหน้าคิดราคา 4.0" จากสคริปต์ (ใช้ทำใบตรวจราคา)
 *   ประกอบ opt ชุดเดียวกับ Calculator40Client (useMemo "คิดราคาสด") สำหรับรุ่นปกติ
 *   (ไม่รวม: ห้องกระจก · หลังคาหลายด้าน · ตู้ · ผสมบาน — รุ่นพวกนี้หน้าเว็บประกอบข้อมูลเพิ่มเอง)
 *   ราคาสโตร์: ส่ง rows ของ /api/stock เข้ามา → ทับสมุดราคาแบบเดียวกับ page.tsx (buildPriceOverride)
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import { computeCost } from "../../src/lib/calculator40/engine.mjs";
import { PRODUCTS } from "../../src/lib/calculator40/products.mjs";
import { applyBootstrap } from "../../src/lib/calculator40/bootstrap.mjs";
import { computeMosquitoR4 } from "../../src/lib/calculator40/mosquito.mjs";
import { withUniversalAddons } from "../../src/lib/calculator40/universal-addons.ts";
import { resolveAluColor } from "../../src/lib/calculator40/alu-colors.ts";
import { stockColorOfCalc, buildPriceOverride, applyPriceOverride } from "../../src/lib/calculator40/stock-link.ts";
import { cutHardwareLines, HANDLE_FIELDS, HW_FROM_CUTLIST } from "../../src/lib/calculator40/hardware-from-cutlist.ts";

const R39DATA = JSON.parse(fs.readFileSync(new URL("../../src/lib/calculator40/r39-data.json", import.meta.url), "utf8"));
const PB0 = JSON.parse(fs.readFileSync(new URL("../../src/lib/calculator40/pricebook.json", import.meta.url), "utf8"));
applyBootstrap(PRODUCTS, R39DATA);

export type WebInput = {
  prodId: string;
  w: number; h: number; p?: number;          // ซม.
  form?: string; color?: string; glassType?: string; material?: string; sheetColor?: string;
  spec?: Record<string, string>;
  addons?: Record<string, any>;
  cut?: Record<string, string>;              // มือจับจากใบตัด (ยี่ห้อ/สี/ซ้าย/ขวา)
  fixedPanes?: number;
};

/** สมุดราคาแบบที่หน้าเว็บใช้: pricebook.json + ราคาสโตร์จริงทับ (ไม่ส่ง = สมุดราคาเปล่า) */
export function loadPB(stockFile?: string | null): any {
  const pb = JSON.parse(JSON.stringify(PB0));
  if (!stockFile) return pb;
  const raw = JSON.parse(fs.readFileSync(stockFile, "utf8"));
  // รับได้ทั้ง { rows } · ผลดิบของ /api/stock { success, data } · หรือ array ตรง ๆ
  // ⚠ ต้องส่งแถวสโตร์ "แบบเดียวกับที่หน้าเว็บดึง" (calculator40/page.tsx: เรียงตาม id · คอลัมน์ name, sku, color, supplier, is_weight_based, unit_cost, price_per_kg)
  //   /api/stock เรียงแถวคนละลำดับ → ของที่มีหลายแถวชื่อ/ขนาดเดียวกัน หยิบแถวคนละตัว = ราคากล่องสีบางบรรทัดไม่เท่าหน้าเว็บ
  //   (เจอ 8 ธ.ค.69: หลังคาเลื่อน เทาซาฮาร่า — จันทัน 1.6×4 หน้าเว็บ 1,303.74 แต่ลำดับของ /api/stock ได้ 1,220 · ทดสอบแล้วตัวต้นเหตุคือลำดับแถว ไม่ใช่คอลัมน์)
  const PAGE_COLS = ["name", "sku", "color", "supplier", "is_weight_based", "unit_cost", "price_per_kg"];
  const rows = (raw.rows ?? raw.data ?? raw).filter((r: any) => r.is_active !== false)
    .sort((a: any, b: any) => (Number(a.id) || 0) - (Number(b.id) || 0))
    .map((r: any) => Object.fromEntries(PAGE_COLS.map((k) => [k, r[k]])));
  return applyPriceOverride(pb, buildPriceOverride(rows, PB0));
}

export const prodOf = (id: string): any => withUniversalAddons((PRODUCTS as any)[id]);

/** ค่าตั้งต้น specOpts — ตรงกับหน้าเว็บ (specOpts.forEach → def ?? opts[0]) */
export function specDefaults(prod: any): Record<string, string> {
  const s: Record<string, string> = {};
  for (const o of prod?.specOpts ?? []) s[o.key] = o.def ?? o.opts?.[0] ?? "";
  return s;
}
export const cutDefaults = (): Record<string, string> => Object.fromEntries(HANDLE_FIELDS.map((f) => [f.key, f.def]));

/** อินพุตเต็ม (เติมค่าตั้งต้นของรุ่นให้ครบ) — ใช้ทั้งคิดราคาและพิมพ์สเปกลงใบตรวจ */
export function fullInput(inp: WebInput) {
  const prod = prodOf(inp.prodId);
  if (!prod) throw new Error("ไม่มีรุ่น " + inp.prodId);
  const material = inp.material ?? prod.defMaterial ?? "";
  let sheetColor = inp.sheetColor ?? "";
  if (prod.sheetColors && material) {
    let sc = prod.sheetColors[material];
    if (typeof sc === "string") sc = (prod.sheetColorSets || {})[sc] || [];
    sc = sc || [];
    if (!sc.some((x: any) => x.n === sheetColor)) sheetColor = sc[0]?.n ?? "";
  }
  return {
    prod, prodId: inp.prodId,
    w: inp.w, h: inp.h, p: inp.p ?? prod.defaults?.p ?? 1,
    form: inp.form ?? prod.defForm,
    color: inp.color ?? "white",
    glassType: prod.defGlass ? (inp.glassType ?? prod.defGlass) : "",
    material, sheetColor,
    spec: { ...specDefaults(prod), ...(inp.spec || {}) } as Record<string, string>,
    addons: { ...(inp.addons || {}) } as Record<string, any>,
    cut: { ...cutDefaults(), ...(inp.cut || {}) } as Record<string, string>,
    fixedPanes: inp.fixedPanes ?? 0,
  };
}

/** คิดราคา — คืนผลเต็มของเอนจิน (sell.withInstall = ราคาขายรวมติดตั้งที่หน้าเว็บโชว์) */
export function webPrice(pb: any, inp: WebInput): any {
  const f = fullInput(inp);
  const { prod } = f;
  if (prod.composite || prod.multiSide) throw new Error("รุ่นนี้หน้าเว็บประกอบข้อมูลเพิ่มเอง ยังไม่รองรับ: " + prod.id);
  const rc = resolveAluColor(f.color);
  // ค่าตั้งต้นช่องกำไรบนหน้า = pb.PROFIT[รุ่น] (pickProduct → defProfit) · โหมดตามตาราง (profitManual = false)
  const dp = (pb?.PROFIT ?? {})[prod.id] ?? (pb?.PROFIT ?? {}).__default ?? { mat: 100, prod: 100, inst: 200 };
  const profitPct = Number(dp.mat);
  let addons: Record<string, any> = f.addons;
  // บานเปิด: เลือกมุ้งในสเปกแล้ว ปุ่มมุ้งบวกบานไม่คิดเงิน (กันคิดซ้ำ)
  if (prod.id === "open_door" && String(f.spec?.odmesh ?? "ไม่มี") !== "ไม่มี" && addons?.mosquito && addons.mosquito !== "none") addons = { ...addons, mosquito: "none" };
  // ระแนงบังตา: ช่อง "รูปแบบ" = ปุ่มทำเป็นบาน
  if (prod.id === "louver" && f.spec?.panelform && f.spec.panelform !== "ติดตาย" && !(addons?.louver_door && addons.louver_door !== "ติดตาย")) addons = { ...addons, louver_door: f.spec.panelform };
  const opt: any = {
    w: f.w, h: f.h, p: f.p, form: f.form,
    color: rc.bake, colorName: rc.label, stockColor: stockColorOfCalc(f.color), colorKey: f.color,
    profitPct, profitMat: profitPct, profitProd: Number(dp.prod) || 0, profitInst: Number(dp.inst) || 0, profitManual: false,
    spec: f.spec, addons,
  };
  const hwl = cutHardwareLines({ prodId: prod.id, w: f.w, h: f.h, p: f.p, form: f.form, spec: f.spec, cut: f.cut });
  if (hwl?.length) opt.hardwareLines = hwl;
  opt.hwNoCutSpec = HW_FROM_CUTLIST.has(prod.id) && !hwl?.length;
  if (f.glassType) opt.glassType = f.glassType;
  if (f.material) opt.material = f.material;
  if (addons?.dgNc) opt.digiNc = true;
  if (addons?.handleQty > 1) opt.handleQty = addons.handleQty;
  const mq = computeMosquitoR4(PRODUCTS, addons || {}, { wCm: f.w, hCm: f.h, movePanes: Math.max(1, f.p - (f.fixedPanes || 0)), form: f.form,
    colorOpt: { color: opt.color, colorKey: opt.colorKey, stockColor: opt.stockColor } }, pb, profitPct, profitPct);
  if (mq) opt.mosquitoR4 = mq;
  if (prod.sheetColors) { opt.sheetColor = f.sheetColor || ""; opt.roofMat = true; }
  const r: any = computeCost(pb, prod, opt);
  r.__input = f; r.__mosq = mq;
  return r;
}
