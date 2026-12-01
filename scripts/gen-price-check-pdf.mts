/**
 * gen-price-check-pdf — ใบตรวจราคาขาย คิดราคา 4.0 (ฟอร์ม A4 ให้คนในออฟฟิศรีเช็ค)
 *   เจ้าของ 1 ธ.ค.69: "อยากได้ใบตรวจราคาของเว็บคิดราคา 4.0 · ทุกประเภททุกหมวด อย่างละ 2 ขนาด เล็ก กลาง
 *     เอาไปให้คนในออฟฟิศรีเช็คว่าราคาในเว็บถูกต้องกับราคาใช้จริงไหม · เขียนราคา option ให้ด้วย (เช่น คาดตาราง + เท่าไหร่)
 *     เอาแค่อันที่ใช้บ่อย · เอามาก่อน 10 บานที่ใช้บ่อย · ฟอร์ม A4 ตรวจง่าย · รายละเอียดการคิดราคาต้องครบ
 *     ขนาดแต่ละด้าน รูปแบบ สเปค สี กระจก · รอบที่แล้วตกหล่นเยอะ (ระแนงไม่บอกเว้นเท่าไหร่/ระแนงอะไร/โชว์หน้าไหน · กันสาดไม่มีกว้าง/ยื่น)"
 *
 *   ตัวเลข = เอนจินคิดราคาตัวเดียวกับหน้าเว็บ (scripts/lib/web-price.mts ประกอบ opt แบบ Calculator40Client)
 *            + ราคาสโตร์จริงทับ (--stock = ผล GET /api/stock ของเว็บจริง · ไม่ส่ง = สมุดราคาเปล่า จะไม่ตรงเว็บในบางรุ่น)
 *   1 รุ่น = 1 หน้า A4: ① สเปคที่กรอก (ครบทุกช่องบนหน้าเว็บ) ② ราคาเว็บ 2 ขนาด ③ ออปชั่นที่ใช้บ่อย (บวกเพิ่ม/รวมเป็น) + ช่องให้เขียน
 *
 *   รัน: node --experimental-strip-types scripts/gen-price-check-pdf.mts --stock <stock.json> [--keep-html] [--debug] [--date "1 ธ.ค. 69"]
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import { loadPB, webPrice, prodOf, type WebInput } from "./lib/web-price.mts";
import { glassDisplayName } from "../src/lib/calculator40/glass-catalog.mjs";
import { resolveAluColor } from "../src/lib/calculator40/alu-colors.ts";
import { HANDLE_FIELDS, HW_FROM_CUTLIST } from "../src/lib/calculator40/hardware-from-cutlist.ts";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const DEBUG = process.argv.includes("--debug");
const STOCK = arg("--stock");
const OUT = arg("--out") || "docs/ใบตรวจราคาขาย-คิดราคา4.0-ชุด1.pdf";
const DATE = arg("--date") || new Date().toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
const pb = loadPB(STOCK);

const GROUP_LABEL: Record<number, string> = { 1: "G1 บาน", 2: "G2 ระแนง·รั้ว·ราว", 3: "G3 หลังคา·ฝ้า·ผนัง", 4: "G4 ตู้", 5: "G5 มุ้ง", 6: "G6 ห้องกระจก", 7: "G7 ม่านซิป" };

// ───────────────────────── รายการที่ตรวจ ─────────────────────────
type Patch = Partial<Omit<WebInput, "prodId" | "spec" | "addons" | "cut">> & { spec?: Record<string, string>; addons?: Record<string, any>; cut?: Record<string, string> };
type OptDef = { name: string; detail?: string; patch: Patch };
type SizeDef = { tag: "เล็ก" | "กลาง"; patch: Patch & { w: number; h: number } };
type CaseDef = {
  prodId: string; title: string; kind: "slide" | "swing" | "awning" | "fixed" | "fold" | "louver" | "roof";
  base: Patch; sizes: [SizeDef, SizeDef]; opts: OptDef[];
  note?: string;                       // คำอธิบายสั้นใต้หัว (ภาษาง่าย)
  hideSpec?: string[];                 // คีย์สเปกที่ไม่เกี่ยวกับแบบที่ตรวจ (ไม่พิมพ์)
};

const merge = (a: Patch, b: Patch): Patch => ({ ...a, ...b, spec: { ...(a.spec || {}), ...(b.spec || {}) }, addons: { ...(a.addons || {}), ...(b.addons || {}) }, cut: { ...(a.cut || {}), ...(b.cut || {}) } });

// ── ออปชั่นที่ใช้ร่วมหลายรุ่น ──
const colorOpt = (key: string): OptDef => ({ name: `เปลี่ยนสีอลูมิเนียมเป็น "${resolveAluColor(key).label}"`, patch: { color: key } });
const glassOpt = (g: string): OptDef => ({ name: `เปลี่ยนกระจกเป็น "${g}"`, patch: { glassType: g } });
const GRID11: OptDef = { name: "คาดตาราง แนวนอน 1 เส้น + แนวตั้ง 1 เส้น", detail: "เส้นยาวเต็มช่อง · ติด 2 ฝั่งกระจก", patch: { addons: { grid: { nh: 1, nv: 1 } } } };
const GRID22: OptDef = { name: "คาดตาราง แนวนอน 2 เส้น + แนวตั้ง 2 เส้น", detail: "เส้นยาวเต็มช่อง · ติด 2 ฝั่งกระจก", patch: { addons: { grid: { nh: 2, nv: 2 } } } };
const MQ = (k: string, label: string, detail: string): OptDef => ({ name: label, detail, patch: { addons: { mosquito: k, mqFabric: "fiber" } } });
const MQ_SMALL = MQ("small", "เพิ่มมุ้งเฟรมเล็ก ผ้าไฟเบอร์ (มุ้งเต็มช่อง)", "");
const MQ_BIG = MQ("big", "เพิ่มมุ้งเฟรมใหญ่ ผ้าไฟเบอร์ (มุ้งเต็มช่อง)", "");
const MQ_PLEAT = MQ("pleat", "เพิ่มมุ้งจีบ (มุ้งเต็มช่อง)", "");
const WRAP3: OptDef = { name: "ครอบวงกบอลูมิเนียม 3 ด้าน", detail: "ด้านบน + ด้านข้าง 2 ข้าง", patch: { addons: { frame_wrap: "3" } } };
const WRAP4: OptDef = { name: "ครอบวงกบอลูมิเนียม 4 ด้าน", detail: "รอบช่องทั้ง 4 ด้าน", patch: { addons: { frame_wrap: "4" } } };
const CLOSER: OptDef = { name: "โช้คอัพประตู (โช้คแขนยื่น) 1 ชุด", patch: { addons: { closer: "arm" } } };
const DIGI_JR: OptDef = { name: "มือจับดิจิตอล JR Prime 1 ชุด", detail: "ไม่รวมโช้ค", patch: { addons: { digihandle: "24900" } } };
const DIGI_S1: OptDef = { name: "มือจับดิจิตอล S1 (ก้านโยก) 1 ชุด", detail: "ไม่รวมโช้ค", patch: { addons: { digihandle: "10000" } } };
const LOWRAIL: OptDef = { name: `เปลี่ยนรางเป็น "รางเตี้ย (งานใน)"`, detail: "แทนรางกันน้ำ", patch: { spec: { bottomrail: "รางเตี้ย (งานใน)" } } };
const SLIDE_EVECCA: OptDef = { name: "ชุดออโต้บานเลื่อน Evecca 1 ชุด", detail: "รวมสายพาน · สั่งงานด้วยรีโมท", patch: { addons: { slide_auto: { brand: "evecca" } } } };
// สีดำ = ราคาเท่าขาว (เจ้าของสั่งไม่ต้องใส่ในใบตรวจ 1 ธ.ค.69)
const C_SAHARA = colorOpt("sahara"), C_TEAK = colorOpt("wood_teak");
const G_CLEAR6 = glassOpt("ใส หนา 6 มม."), G_TEMP6 = glassOpt("เทมเปอร์ใส หนา 6 มม."), G_TEMP8 = glassOpt("เทมเปอร์ใส หนา 8 มม."), G_TEMP10 = glassOpt("เทมเปอร์ใส หนา 10 มม.");
const G_LAMI44 = glassOpt("ลามิเนตใส ฟิล์มใส 0.38 หนา 4+4 มม.");

const CASES: CaseDef[] = [
  {
    prodId: "sms_slide", title: "บานเลื่อน SMS", kind: "slide",
    base: { form: "สลับ" },
    sizes: [{ tag: "เล็ก", patch: { w: 100, h: 100, p: 2 } }, { tag: "กลาง", patch: { w: 250, h: 240, p: 2 } }],
    opts: [LOWRAIL, GRID11, MQ_SMALL, MQ_BIG, WRAP3, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_LAMI44, SLIDE_EVECCA],
  },
  {
    prodId: "euro_slide", title: "บานเลื่อน ยูโร", kind: "slide",
    base: { form: "สลับ" },
    sizes: [{ tag: "เล็ก", patch: { w: 100, h: 100, p: 2 } }, { tag: "กลาง", patch: { w: 250, h: 240, p: 2 } }],
    opts: [LOWRAIL, GRID11, MQ_SMALL, MQ_BIG, WRAP3, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_LAMI44, SLIDE_EVECCA],
  },
  {
    prodId: "slimlux", title: "บานเลื่อนเฟรมบาง SlimLux", kind: "slide",
    base: { form: "อิสระ" },
    sizes: [{ tag: "เล็ก", patch: { w: 250, h: 240, p: 2 } }, { tag: "กลาง", patch: { w: 400, h: 240, p: 4, form: "เปิดคู่กลาง" } }],
    opts: [
      { name: `เปลี่ยนรางเป็น "ซ่อนราง"`, detail: "แทนโชว์ราง", patch: { spec: { slxrail: "ซ่อนราง" } } },
      // ⚠ ต้องใช้ "ปุ่มของเสริม" (beam_support) — ช่องสเปค slxbeam แค่เปลี่ยนข้อความในใบเสนอ ไม่บวกเงิน (เจ้าของท้วง 1 ธ.ค.69)
      { name: "เสริมคานซัพพอร์ท", detail: "กดปุ่ม เสริมคาน ในหมวดของเสริม · กว้างเกิน 3 ม. +500 บาท/ม.", patch: { addons: { beam_support: "yes" }, spec: { slxbeam: "เสริมคานซัพพอร์ท" } } },
      { name: "Soft Close หน่วงบาน 1 ชุด", patch: { addons: { soft_close: "yes" } } },
      GRID11, MQ_PLEAT, WRAP3, C_SAHARA, G_TEMP8, G_TEMP10,
      { name: "ชุดออโต้บานเลื่อน SlimLux", detail: "ชุดบานแรก + บานเพิ่ม + ราง · ระบบสั่งงาน Touch Switch", patch: { addons: { slide_auto: { brand: "slimlux", touch: true } } } },
    ],
  },
  {
    prodId: "open_door", title: "บานเปิด", kind: "swing",
    base: { form: "มีธรณี" },
    sizes: [{ tag: "เล็ก", patch: { w: 80, h: 200, p: 1 } }, { tag: "กลาง", patch: { w: 160, h: 220, p: 2 } }],
    hideSpec: ["odside", "odbot", "odlitglass", "odwrapcolor"],
    opts: [
      { name: `เปลี่ยนเป็น "ไม่มีธรณี"`, patch: { form: "ไม่มีธรณี" } },
      { name: `เพิ่มมุ้ง (กรอบ FUJI) — ช่องสเปค มุ้ง = "มี"`, patch: { spec: { odmesh: "มี" } } },
      { name: `ตลับกุญแจ "มัลติพ้อย"`, detail: "แทนล็อคปกติ", patch: { spec: { odlock: "มัลติพ้อย" } } },
      { name: `ครอบวงกบ กล่อง 1.6"×4" เมืองทอง = "มี"`, detail: "ช่องสเปค ครอบวงกบ · สีกล่อง ดำ", patch: { spec: { odwrap: "มี" } } },
      CLOSER, DIGI_JR, GRID11, C_SAHARA, C_TEAK, G_TEMP6, G_LAMI44,
    ],
  },
  {
    prodId: "awning", title: "บานกระทุ้ง", kind: "awning",
    base: { form: "เปิดล่าง" },
    sizes: [{ tag: "เล็ก", patch: { w: 60, h: 60, p: 1 } }, { tag: "กลาง", patch: { w: 60, h: 120, p: 1 } }],
    opts: [
      { name: `เปลี่ยนเป็น "เปิดข้าง"`, patch: { form: "เปิดข้าง" } },
      { name: "เสริมแขนค้ำ 1 ชุด", patch: { addons: { awn_brace: "yes" } } },
      { name: "ทำเป็น Tilt & Turn", detail: "คิดต่อบาน", patch: { addons: { awn_tt: "yes" } } },
      GRID11, MQ_SMALL, WRAP4, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6,
      { name: "ชุดออโต้บานกระทุ้ง (ให้ระบบเลือกรุ่นตามขนาดบาน)", detail: "รวมค่าส่ง · สั่งงานด้วยรีโมท", patch: { addons: { awn_auto: "auto" } } },
    ],
  },
  {
    prodId: "fixed", title: "บานติดตาย", kind: "fixed",
    base: { form: "กระจกล้วน" },
    sizes: [{ tag: "เล็ก", patch: { w: 80, h: 80, p: 1 } }, { tag: "กลาง", patch: { w: 150, h: 150, p: 1 } }],
    opts: [GRID11, GRID22, WRAP4, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_TEMP10, G_LAMI44],
  },
  {
    prodId: "folding", title: "บานเฟี้ยม", kind: "fold",
    base: {},
    sizes: [{ tag: "เล็ก", patch: { w: 120, h: 200, p: 2, form: "2บาน: รวบเปิดซ้าย (2-0)" } }, { tag: "กลาง", patch: { w: 300, h: 240, p: 4, form: "4บาน: รวบเปิดซ้าย (4-0)" } }],
    opts: [
      { name: `เปลี่ยนธรณีเป็น "ธรณีหลังเต่า"`, detail: "แทนธรณีกันน้ำ", patch: { spec: { threshf: "ธรณีหลังเต่า" } } },
      { name: `เปลี่ยนธรณีเป็น "รางยู"`, detail: "แทนธรณีกันน้ำ", patch: { spec: { threshf: "รางยู" } } },
      { name: "ซ่อนราง", patch: { addons: { hide_track: "yes" } } },
      GRID11, MQ_PLEAT, WRAP3, C_SAHARA, C_TEAK, G_TEMP6, G_LAMI44,
    ],
  },
  {
    prodId: "velora", title: "Velora บานเปิด (เฟรมสลิม)", kind: "swing",
    base: {},
    sizes: [{ tag: "เล็ก", patch: { w: 80, h: 200, p: 1 } }, { tag: "กลาง", patch: { w: 90, h: 240, p: 1 } }],
    opts: [
      CLOSER, DIGI_S1, GRID11, WRAP3, G_TEMP8,
      { name: "ชุดออโต้ Velora (มอเตอร์ Kuangdi) 1 บาน", detail: "รวมค่าส่ง · ระบบสั่งงาน Touch Switch", patch: { addons: { velora_motor: { touch: true } } } },
      { name: "ชุดออโต้ Velora 1 บาน + สแกนหน้า", detail: "รวมค่าส่ง · ระบบสั่งงาน สแกนหน้า", patch: { addons: { velora_motor: { scan: true } } } },
    ],
  },
  {
    prodId: "louver", title: "ระแนงบังตา (ติดตาย)", kind: "louver",
    note: "ระแนงตั้ง = ใบวางแนวตั้ง เรียงไปตามความกว้าง · โชว์หน้า = หน้ากว้างของใบที่หันออกให้เห็น · เว้น = ช่องว่างระหว่างใบ",
    base: { form: "ตั้ง", spec: { rnBox: "1x1.6", rnFace: "4.5", rnGap: "2", rnFrame: "รวมโครง" } },
    sizes: [{ tag: "เล็ก", patch: { w: 100, h: 200 } }, { tag: "กลาง", patch: { w: 200, h: 240 } }],
    hideSpec: ["foldDir"],
    opts: [
      { name: "เปลี่ยนระยะเว้นเป็น 5 ซม.", detail: "กล่อง 1×1.6 นิ้ว โชว์หน้า 1.6 นิ้ว เหมือนเดิม", patch: { spec: { rnGap: "5" } } },
      { name: "เปลี่ยนเป็นระแนงนอน", detail: "ใบวางแนวนอน เรียงไปตามความสูง · สเปคอื่นเหมือนเดิม", patch: { form: "นอน" } },
      { name: `เปลี่ยนใบเป็นกล่อง 1×1.6 นิ้ว โชว์หน้า 1 นิ้ว (2.54 ซม.)`, detail: "หันด้านแคบออก · เว้น 2 ซม.", patch: { spec: { rnFace: "2.54" } } },
      { name: `เปลี่ยนใบเป็นกล่อง 1×4 นิ้ว โชว์หน้า 4 นิ้ว (10.16 ซม.)`, detail: "เว้น 2 ซม.", patch: { spec: { rnBox: "1x4", rnFace: "10.16" } } },
      { name: `เปลี่ยนใบเป็นกล่อง 1.6×4 นิ้ว โชว์หน้า 1.6 นิ้ว (4.5 ซม.)`, detail: "เว้น 2 ซม.", patch: { spec: { rnBox: "1.6x4", rnFace: "4.5" } } },
      { name: `โครงดาม = "ไม่รวมโครง"`, detail: "ตัดโครงดามออก", patch: { spec: { rnFrame: "ไม่รวมโครง" } } },
      C_SAHARA, C_TEAK,
      { name: `ทำเป็น "บานเลื่อน"`, detail: "ช่อง รูปแบบ ตัวล่าง = บานเลื่อน", patch: { spec: { panelform: "บานเลื่อน" } } },
      { name: `ทำเป็น "บานเปิด"`, detail: "ช่อง รูปแบบ ตัวล่าง = บานเปิด", patch: { spec: { panelform: "บานเปิด" } } },
    ],
  },
  {
    prodId: "roof", title: "กันสาด / หลังคาเพิง ไวนิล", kind: "roof",
    note: "ความกว้าง = ด้านที่ติดผนังบ้าน (ยาวไปตามผนัง) · ยื่น = ระยะที่หลังคายื่นออกจากผนัง · ราคาพื้นฐานยังไม่รวมเสา",
    base: { material: "ไวนิล" },
    sizes: [{ tag: "เล็ก", patch: { w: 200, h: 120 } }, { tag: "กลาง", patch: { w: 400, h: 200 } }],
    hideSpec: ["glassfilm", "rfsample", "hideslopemat"],
    opts: [
      { name: `เสา 4"×8" จำนวน 2 ต้น`, patch: { addons: { roof_pole: { pole4: 2 } } } },
      { name: "เสาแผง จำนวน 2 ต้น", patch: { addons: { roof_pole: { polep: 2 } } } },
      { name: `ปลายหลังคา = "รางน้ำอลู"`, detail: "แทนยื่นปลาย · ยาวเท่าความกว้างหลังคา", patch: { spec: { roofend: "รางน้ำอลู" } } },
      { name: `ปลายหลังคา = "รางน้ำสแตน M"`, detail: "แทนยื่นปลาย · ยาวเท่าความกว้างหลังคา", patch: { spec: { roofend: "รางน้ำสแตน M" } } },
      { name: `ปลายหลังคา = "ปิดปลาย"`, detail: "แทนยื่นปลาย", patch: { spec: { roofend: "ปิดปลาย" } } },
      { name: `แป = "แปคู่"`, detail: "แทนแปเดี่ยว", patch: { spec: { batten: "แปคู่" } } },
      { name: `โครงหลังคา = "โครงเหล็กชุบซิงค์"`, detail: "แทนโครงอลูมิเนียม", patch: { spec: { roofframe: "โครงเหล็กชุบซิงค์" } } },
      { name: `เปลี่ยนวัสดุมุงเป็น "โพลีตัน"`, patch: { material: "โพลีตัน" } },
      { name: `เปลี่ยนวัสดุมุงเป็น "เมทัลชีท EPS 1 นิ้ว PVC"`, patch: { material: "เมทัลชีท EPS 1 นิ้ว PVC" } },
      { name: `เปลี่ยนวัสดุมุงเป็น "ชินโคร์ HC"`, patch: { material: "ชินโคร์ HC" } },
      C_SAHARA,
    ],
  },
];

// ───────────────────────── คิดราคา ─────────────────────────
const inputOf = (c: CaseDef, s: SizeDef, o?: OptDef): WebInput => ({ prodId: c.prodId, ...(merge(merge(c.base, s.patch), o?.patch || {}) as any) });
const priceOf = (inp: WebInput) => { const r = webPrice(pb, inp); if (r.error) throw new Error(inp.prodId + ": " + r.error); return r; };

const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const n2 = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** ชื่อบรรทัดของเสริมจากเอนจิน → ตัดป้ายหลังบ้านออก ให้เหลือชื่อของ */
const cleanLine = (s: string) => String(s ?? "")
  .replace(/\s*\([^()]*(?:R3\.9|R4\.0|รวมค่าส่ง|บอดี้)[^()]*\)/g, "").replace(/\s*—\s*โครงบาน G1/, "")
  .replace(/\s*·\s*ระบบสั่งงาน:.*$/, "").replace(/\s*·\s*เลือกอัตโนมัติ.*$/, "")
  .replace(/\s{2,}/g, " ").trim();
const stripPrice = (s: string) => String(s).replace(/\s*·\s*[\d,]+$/, "").replace(/″/g, " นิ้ว");
const isRoof = (prod: any) => !!(prod.roofShape || prod.spanMeters);

/** ระแนง: จำนวนใบ + ระยะเว้นจริง — สูตรเดียวกับที่เว็บนับใบ (NLEAF1 ใน products.mjs) */
function louverLayout(f: any) {
  const face = Number(f.spec.rnFace) || 4.5, gap = Math.max(1, Number(f.spec.rnGap) || 5);
  const vertical = f.form === "ตั้ง";
  const spread = vertical ? f.w : f.h, leafLen = vertical ? f.h : f.w;
  const n = Math.max(Math.floor((spread - gap) / (face + gap)) + 1, 2);
  const gapReal = (spread - n * face) / (n - 1);
  return { face, gap, vertical, spread, leafLen, n, gapReal };
}

/** แถวสเปค (ป้าย → ค่า) ของ 1 ขนาด — ไล่ตามช่องที่มีบนหน้าเว็บ */
function specRows(c: CaseDef, r: any, handleMatters: boolean): [string, string][] {
  const f = r.__input, prod = f.prod, rows: [string, string][] = [];
  if (isRoof(prod)) {
    rows.push(["ความกว้าง (ด้านติดผนัง)", `${n2(f.w / 100)} ม.`]);
    rows.push(["ยื่นออกจากผนัง", `${n2(f.h / 100)} ม.`]);
    rows.push(["พื้นที่หลังคา", `${n2((f.w * f.h) / 10000)} ตร.ม.`]);
  } else {
    rows.push(["กว้าง", `${n0(f.w)} ซม.`]);
    rows.push(["สูง", `${n0(f.h)} ซม.`]);
    rows.push(["พื้นที่", `${n2((f.w * f.h) / 10000)} ตร.ม.`]);
  }
  if ((prod.maxP ?? 1) > 1 || (prod.defaults?.p ?? 1) > 1) rows.push(["จำนวนบาน", `${f.p} บาน`]);
  if (prod.forms?.length) rows.push([c.kind === "louver" ? "แนวระแนง (ช่อง รูปแบบ ตัวบน)" : isRoof(prod) ? "ทรงหลังคา" : "รูปแบบ", c.kind === "louver" ? (f.form === "ตั้ง" ? "ตั้ง (ใบแนวตั้ง)" : "นอน (ใบแนวนอน)") : f.form]);
  // ช่อง "บานติดตาย (ไม่เลื่อน/ไม่เปิด)" — เงื่อนไขเดียวกับหน้าเว็บ · มีผลกับจำนวนบานมุ้ง
  if (prod.group === 1 && !prod.composite && !prod.sellDirect && !prod.pFromForm && f.p > 1 && !/ติดตาย|ดัดโค้ง/.test(prod.name || ""))
    rows.push([`บานติดตาย (ไม่${/เปิด|เฟี้ยม|กระทุ้ง|หมุน|ยก|ประตู|PC|Velora/i.test(prod.name || "") ? "เปิด" : "เลื่อน"})`, `${f.fixedPanes || 0} บาน`]);
  if (!prod.noAluColor) rows.push([isRoof(prod) ? "สีโครงอลูมิเนียม" : "สีอลูมิเนียม", resolveAluColor(f.color).label]);
  if (prod.defGlass) rows.push(["กระจก", glassDisplayName(f.glassType)]);
  if (prod.materials) rows.push([prod.materialLabel || "วัสดุ", prod.materialLabels?.[f.material] ?? f.material]);
  if (f.sheetColor) rows.push(["สีวัสดุมุง", f.sheetColor]);
  for (const o of prod.specOpts ?? []) {
    if ((c.hideSpec || []).includes(o.key)) continue;
    const isAlt = typeof o.label === "string" && o.label.startsWith("[สลับ]");
    if (isAlt && f.spec.gslat !== "ระแนงสลับ") continue;
    if (o.showIf && f.spec[o.showIf.key] !== o.showIf.val) continue;
    const v = f.spec[o.key];
    if (v == null || v === "" || v === "—") continue;
    let lb = String(o.label).replace(/^\[สลับ\]\s*/, "");
    let vt = stripPrice(o.labels?.[v] ?? v);
    if (c.kind === "louver") {
      if (o.key === "rnBox") { lb = "ใบระแนงใช้กล่อง (ช่อง กล่องระแนง)"; vt = "กล่อง " + vt; }
      if (o.key === "rnFace") { lb = "โชว์หน้า (ช่อง ด้านโชว์)"; }
      if (o.key === "rnGap") { lb = "เว้นห่างระหว่างใบ (ช่อง ระยะ@)"; vt = v + " ซม."; }
      if (o.key === "gslat") continue;
      if (o.key === "panelform") lb = "ติดตาย / ทำเป็นบาน (ช่อง รูปแบบ ตัวล่าง)";
      if (o.key === "rnFrame") lb = "โครงดาม (กล่อง 1×1.6 นิ้ว)";
    }
    if (o.key === "roofdrop") { lb = "ตกสโลป"; vt = v + " ซม."; }
    rows.push([lb, vt]);
  }
  if (c.kind === "louver") {
    const L = louverLayout(f);
    rows.push(["จำนวนใบที่เว็บคิด", `${L.n} ใบ · ใบยาว ${n0(L.leafLen)} ซม.`]);
    rows.push(["ระยะเว้นจริง (เฉลี่ยให้เต็มช่อง)", `${n2(L.gapReal)} ซม.`]);
  }
  if (handleMatters) for (const h of HANDLE_FIELDS) rows.push([h.label, f.cut[h.key]]);
  rows.push(["ของเสริม / ออปชั่น", "ไม่เลือก (ราคาพื้นฐาน)"]);
  return rows;
}

type Built = {
  c: CaseDef; prod: any;
  sz: { tag: string; r: any; rows: [string, string][] }[];
  opts: { o: OptDef; auto: string; cells: { total: number; diff: number; warn: string }[] }[];
};

function build(c: CaseDef): Built {
  const prod = prodOf(c.prodId);
  // มือจับ (ยี่ห้อ/สี/ซ้าย/ขวา) พิมพ์เฉพาะรุ่นที่ช่องนี้มีผลกับราคา
  let handleMatters = false;
  if (HW_FROM_CUTLIST.has(c.prodId)) {
    const s = c.sizes[1], a = priceOf(inputOf(c, s)).sell.withInstall;
    const b = priceOf({ ...inputOf(c, s), cut: { handleL: "-", handleR: "-" } }).sell.withInstall;
    handleMatters = a !== b;
  }
  const sz = c.sizes.map((s) => { const r = priceOf(inputOf(c, s)); return { tag: s.tag, r, rows: specRows(c, r, handleMatters) }; });
  const opts = c.opts.map((o) => {
    const parts: string[] = [];
    const cells = c.sizes.map((s, i) => {
      const r = priceOf(inputOf(c, s, o));
      const warn = (r.lines || []).filter((l: any) => l.cat === "warn").map((l: any) => String(l.name || l.label || "")).join(" ");
      // ชิ้นที่เว็บบวกเพิ่มจริง (บรรทัดของเสริม) — บอกชื่อ + จำนวน (ม./ตร.ม./บาน) + เงิน ให้เห็นว่าก้อนนี้มาจากอะไร
      const baseNames = new Set((sz[i].r.lines || []).filter((l: any) => l.cat === "addon").map((l: any) => l.name));
      const add = (r.lines || []).filter((l: any) => l.cat === "addon" && !baseNames.has(l.name));
      parts.push(add.map((l: any) => {
        // มุ้ง: ชื่อบรรทัดบอกชนิด + จำนวนบานอยู่แล้ว · ของที่คิดตามความยาว (ครอบวงกบ) บอกกี่เมตร · หลายชิ้น (ชุดออโต้) บอกเงินรายชิ้น
        const q = l.unit === "ม." && !/\(\s*[\d.]+\s*ม\.\)/.test(l.name) ? " ยาว " + n2(l.qty) + " ม." : "";
        return cleanLine(l.name) + q + (add.length > 1 ? " " + n0(l.amount) : "");
      }).join(" + "));
      return { total: r.sell.withInstall, diff: r.sell.withInstall - sz[i].r.sell.withInstall, warn };
    });
    // พิมพ์เฉพาะเมื่อช่วยให้ตรวจได้: หลายชิ้น · มุ้ง (จำนวนบานมุ้ง) · ของคิดตามเมตร · หรือ 2 ขนาดได้ของไม่เหมือนกัน
    const useful = (p: string) => p.includes(" + ") || /มุ้ง|ยาว [\d.,]+ ม\./.test(p);
    const auto = !parts[0] && !parts[1] ? "" : parts[0] === parts[1] ? (useful(parts[0]) ? "เว็บคิด: " + parts[0] : "")
      : "เว็บคิด — เล็ก: " + (parts[0] || "ไม่มี") + " | กลาง: " + (parts[1] || "ไม่มี");
    return { o, auto, cells };
  });
  return { c, prod, sz, opts };
}

const built = CASES.map(build);

if (DEBUG) {
  for (const b of built) {
    console.log(`\n══ ${b.c.title} (${b.c.prodId}) ══`);
    b.sz.forEach((s) => console.log(`  [${s.tag}] ${s.rows.map(([k, v]) => k + "=" + v).join(" · ")}\n     → ${n0(s.r.sell.withInstall)}  (ของ ${n0(s.r.sell.parts?.mat ?? 0)} ผลิต ${n0(s.r.sell.parts?.prod ?? 0)} ติดตั้ง ${n0(s.r.sell.parts?.inst ?? 0)})`));
    for (const x of b.opts) console.log("   +", x.o.name.padEnd(58), x.cells.map((cc) => (cc.diff >= 0 ? "+" : "") + n0(cc.diff) + " → " + n0(cc.total) + (cc.warn ? " ⚠" + cc.warn.slice(0, 60) : "")).join("   |   "));
  }
}

// ───────────────────────── รูปประกอบ (ภาพร่างบอกด้านกว้าง/สูง) ─────────────────────────
function sketch(c: CaseDef, r: any): string {
  const roof = c.kind === "roof";
  const f = r.__input, BW = roof ? 50 : 54, BH = roof ? 27 : 34;
  const s = Math.min(BW / f.w, BH / f.h), rw = Math.max(8, f.w * s), rh = Math.max(8, f.h * s);
  const x0 = 6 + (BW - rw) / 2, y0 = (roof ? 10 : 4) + (BH - rh) / 2;
  const L = (x1: number, y1: number, x2: number, y2: number, cls = "ln") => `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="${cls}"/>`;
  let inner = "";
  const p = Math.max(1, f.p || 1), pw = rw / p;
  if (c.kind === "roof") {
    // มองจากด้านบน: ผนังบ้านอยู่ด้านบนของรูป · หลังคายื่นลงมา
    inner += `<rect x="${x0 - 3}" y="${y0 - 2.6}" width="${rw + 6}" height="2.6" class="wall"/><text x="${x0 + rw / 2}" y="${y0 - 3.8}" class="d c">ผนังบ้าน</text>`;
    inner += `<rect x="${x0}" y="${y0}" width="${rw}" height="${rh}" class="box"/>`;
    const nl = Math.max(2, Math.min(9, Math.round(rw / 5)));
    for (let i = 1; i < nl; i++) inner += L(x0 + (rw * i) / nl, y0, x0 + (rw * i) / nl, y0 + rh, "thin");
    inner += `<rect x="${x0 + rw / 2 - 11}" y="${y0 + rh / 2 - 2.6}" width="22" height="4.6" fill="#fff"/><text x="${x0 + rw / 2}" y="${y0 + rh / 2 + 1}" class="t c">มองจากด้านบน</text>`;
    inner += `<text x="${x0 + rw / 2}" y="${y0 + rh + 4.6}" class="d c">ความกว้าง ${n2(f.w / 100)} ม.</text>`;
    inner += `<text x="${x0 + rw + 3.4}" y="${y0 + rh / 2}" class="d c" transform="rotate(90 ${x0 + rw + 3.4} ${y0 + rh / 2})">ยื่น ${n2(f.h / 100)} ม.</text>`;
    return `<svg viewBox="0 0 70 46" class="sk">${inner}</svg>`;
  }
  inner += `<rect x="${x0}" y="${y0}" width="${rw}" height="${rh}" class="box"/>`;
  if (c.kind === "louver") {
    const Lz = louverLayout(f), nDraw = Math.min(Lz.n, 16);
    for (let i = 0; i < nDraw; i++) {
      const t = (i + 0.5) / nDraw;
      inner += Lz.vertical
        ? `<rect x="${(x0 + rw * t - rw / nDraw * 0.3).toFixed(2)}" y="${y0}" width="${(rw / nDraw * 0.6).toFixed(2)}" height="${rh}" class="slat"/>`
        : `<rect x="${x0}" y="${(y0 + rh * t - rh / nDraw * 0.3).toFixed(2)}" width="${rw}" height="${(rh / nDraw * 0.6).toFixed(2)}" class="slat"/>`;
    }
  } else {
    for (let i = 0; i < p; i++) {
      const px = x0 + pw * i;
      if (i > 0) inner += L(px, y0, px, y0 + rh);
      inner += `<rect x="${px + 1}" y="${y0 + 1}" width="${Math.max(1, pw - 2)}" height="${Math.max(1, rh - 2)}" class="pane"/>`;
      const cx = px + pw / 2, cy = y0 + rh / 2;
      if (c.kind === "slide") inner += `<text x="${cx}" y="${cy + 1.2}" class="arw c">${f.form === "เปิดคู่กลาง" && (i === 0 || i === p - 1) ? "ติดตาย" : "↔"}</text>`;
      if (c.kind === "swing") inner += (i % 2 === 0 ? L(px + pw - 1, y0 + 1, px + 1, cy, "dash") + L(px + 1, cy, px + pw - 1, y0 + rh - 1, "dash") : L(px + 1, y0 + 1, px + pw - 1, cy, "dash") + L(px + pw - 1, cy, px + 1, y0 + rh - 1, "dash"));
      if (c.kind === "awning") inner += f.form === "เปิดข้าง"
        ? L(px + pw - 1, y0 + 1, px + 1, cy, "dash") + L(px + 1, cy, px + pw - 1, y0 + rh - 1, "dash")
        : L(px + 1, y0 + rh - 1, cx, y0 + 1, "dash") + L(cx, y0 + 1, px + pw - 1, y0 + rh - 1, "dash");
      if (c.kind === "fold") inner += L(px + 1, y0 + 1, px + pw - 1, y0 + rh - 1, "dash");
    }
  }
  inner += `<text x="${x0 + rw / 2}" y="${y0 + rh + 4.6}" class="d c">กว้าง ${n0(f.w)} ซม.</text>`;
  inner += `<text x="${x0 + rw + 3.4}" y="${y0 + rh / 2}" class="d c" transform="rotate(90 ${x0 + rw + 3.4} ${y0 + rh / 2})">สูง ${n0(f.h)} ซม.</text>`;
  return `<svg viewBox="0 0 70 46" class="sk">${inner}</svg>`;
}

// ───────────────────────── HTML ─────────────────────────
const TOTAL_PG = built.length + 1;
const pgHead = (n: number) => `<div class="ph"><div class="pt">ใบตรวจราคาขาย · คิดราคา 4.0 <span class="set">ชุดที่ 1 · 10 รายการที่ใช้บ่อย</span></div>
  <div class="who">ผู้ตรวจ ............................ วันที่ตรวจ ................ <span class="pn">หน้า ${n}/${TOTAL_PG}</span></div></div>`;

function casePage(b: Built, idx: number): string {
  const { c, prod, sz } = b;
  // รวมป้ายสเปคของ 2 ขนาด (ลำดับตามขนาดแรก · ป้ายที่มีเฉพาะขนาดหลังต่อท้ายก่อนแถวสุดท้าย)
  const labels: string[] = [];
  for (const s of sz) for (const [k] of s.rows) if (!labels.includes(k)) labels.push(k);
  const last = "ของเสริม / ออปชั่น"; labels.splice(labels.indexOf(last), 1); labels.push(last);
  const val = (s: Built["sz"][number], k: string) => s.rows.find(([kk]) => kk === k)?.[1] ?? "—";
  const specTr = labels.map((k) => {
    const a = val(sz[0], k), bb = val(sz[1], k), same = a === bb;
    return `<tr><th>${esc(k)}</th>${same ? `<td colspan="2" class="same">${esc(a)}</td>` : `<td class="s0 dif">${esc(a)}</td><td class="s1 dif">${esc(bb)}</td>`}</tr>`;
  }).join("");
  const parts = (r: any) => { const p = r.sell.parts; return p ? `ค่าของ ${n0(p.mat)} + ค่าแรงผลิต ${n0(p.prod)} + ค่าแรงติดตั้ง ${n0(p.inst)}` : ""; };
  const perSqm = (r: any) => { const f = r.__input, a = (f.w * f.h) / 10000; return a > 0 ? n0(r.sell.withInstall / a) + " บาท/ตร.ม." : ""; };
  const sizeTxt = (r: any) => { const f = r.__input; return isRoof(f.prod) ? `กว้าง ${n2(f.w / 100)} × ยื่น ${n2(f.h / 100)} ม.` : `${n0(f.w)} × ${n0(f.h)} ซม.` + (((f.prod.maxP ?? 1) > 1 || (f.prod.defaults?.p ?? 1) > 1) ? ` · ${f.p} บาน` : ""); };
  const diffTxt = (d: number) => (d === 0 ? `<span class="zero">ไม่บวก</span>` : (d > 0 ? "+" : "−") + n0(Math.abs(d)));
  const optTr = b.opts.map((x, i) => `<tr><td class="c no">${i + 1}</td>
    <td class="on">${esc(x.o.name)}${x.o.detail || x.auto ? `<div class="od">${esc([x.o.detail, x.auto].filter(Boolean).join(" · "))}</div>` : ""}${x.cells.some((cc) => cc.warn) ? `<div class="ow">${esc([...new Set(x.cells.map((cc) => cc.warn).filter(Boolean))].join(" · ").replace(/⚠️?\s*/g, ""))}</div>` : ""}</td>
    <td class="n s0 df">${diffTxt(x.cells[0].diff)}</td><td class="n s0 tt">${n0(x.cells[0].total)}</td>
    <td class="n s1 df">${diffTxt(x.cells[1].diff)}</td><td class="n s1 tt">${n0(x.cells[1].total)}</td>
    <td class="c tick"><span class="bx"></span></td><td class="wr"></td></tr>`).join("");

  return `<section class="pg"><div class="in">${pgHead(idx + 2)}
  <div class="jh"><span class="jn">${idx + 1}</span><h2>${esc(c.title)}</h2>
    <span class="path">ในเว็บ: หน้าคิดราคา 4.0 → หมวด <b>${esc(GROUP_LABEL[prod.group] || "")}</b> → รุ่น <b>${esc(prod.name)}</b></span></div>
  ${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}

  <div class="sec">① สเปคที่ใช้คิด — กรอกในเว็บตามนี้ทุกช่อง</div>
  <div class="top">
    <table class="spec"><colgroup><col class="k"><col><col></colgroup>
      <thead><tr><th>ช่องในเว็บ</th><th class="s0">ขนาดเล็ก</th><th class="s1">ขนาดกลาง</th></tr></thead>
      <tbody>${specTr}</tbody></table>
    <div class="sks">
      <div class="skb"><div class="skt s0">ขนาดเล็ก</div>${sketch(c, sz[0].r)}</div>
      <div class="skb"><div class="skt s1">ขนาดกลาง</div>${sketch(c, sz[1].r)}</div>
    </div>
  </div>

  <div class="sec">② ราคาขายพื้นฐานในเว็บ (รวมค่าติดตั้ง · ยังไม่รวม VAT · 1 ชุด)</div>
  <table class="price"><colgroup><col class="k"><col><col></colgroup>
    <thead><tr><th></th><th class="s0">ขนาดเล็ก · ${esc(sizeTxt(sz[0].r))}</th><th class="s1">ขนาดกลาง · ${esc(sizeTxt(sz[1].r))}</th></tr></thead>
    <tbody>
      <tr class="big"><th>ราคาในเว็บ</th><td class="s0"><b>${n0(sz[0].r.sell.withInstall)}</b> บาท</td><td class="s1"><b>${n0(sz[1].r.sell.withInstall)}</b> บาท</td></tr>
      <tr class="sm"><th>แยกเป็น</th><td>${esc(parts(sz[0].r))}</td><td>${esc(parts(sz[1].r))}</td></tr>
      <tr class="sm"><th>เฉลี่ย</th><td>${esc(perSqm(sz[0].r))}</td><td>${esc(perSqm(sz[1].r))}</td></tr>
      <tr class="chk"><th>ผลตรวจ</th>
        <td><span class="bx"></span> ตรง &nbsp; <span class="bx"></span> ไม่ตรง → ราคาที่ใช้จริง <span class="dots"></span> บาท</td>
        <td><span class="bx"></span> ตรง &nbsp; <span class="bx"></span> ไม่ตรง → ราคาที่ใช้จริง <span class="dots"></span> บาท</td></tr>
    </tbody></table>

  <div class="sec">③ ออปชั่นที่ใช้บ่อย — เลือกเพิ่ม<u>ทีละอย่าง</u>จากสเปคข้อ ① (ไม่ซ้อนกัน) · หน่วย บาท</div>
  <table class="opt"><colgroup><col class="c1"><col><col class="c3"><col class="c4"><col class="c3"><col class="c4"><col class="c5"><col class="c6"></colgroup>
    <thead><tr><th rowspan="2" class="c">#</th><th rowspan="2">ออปชั่น</th><th colspan="2" class="c s0">ขนาดเล็ก</th><th colspan="2" class="c s1">ขนาดกลาง</th><th rowspan="2" class="c">ตรง<br>ทั้งคู่</th><th rowspan="2">ไม่ตรง → เขียนราคาที่ใช้จริง<br><span class="th2">(บอกด้วยว่าขนาดไหน)</span></th></tr>
    <tr><th class="n s0">บวกเพิ่ม</th><th class="n s0">รวมเป็น</th><th class="n s1">บวกเพิ่ม</th><th class="n s1">รวมเป็น</th></tr></thead>
    <tbody>${optTr}</tbody></table>
  <div class="memo">หมายเหตุผู้ตรวจ <span class="dots long"></span></div>
</div></section>`;
}

function coverPage(): string {
  const rows = built.map((b, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(b.c.title)}</b></td>
    <td class="s0">${esc(sumSize(b.sz[0].r))}</td><td class="n s0"><b>${n0(b.sz[0].r.sell.withInstall)}</b></td>
    <td class="s1">${esc(sumSize(b.sz[1].r))}</td><td class="n s1"><b>${n0(b.sz[1].r.sell.withInstall)}</b></td>
    <td class="c">${b.opts.length}</td><td class="c">${i + 2}</td></tr>`).join("");
  return `<section class="pg cover"><div class="in">${pgHead(1)}
  <h1>ใบตรวจราคาขาย เว็บคิดราคา 4.0</h1>
  <p class="lead">ชุดที่ 1 — 10 รายการที่ใช้บ่อย · อย่างละ 2 ขนาด (เล็ก · กลาง) พร้อมราคาออปชั่นที่ใช้บ่อย<br>
  ราคาทุกตัวในใบนี้ดึงจากเว็บ ณ วันที่ ${esc(DATE)} · เป็นราคาขายรวมค่าติดตั้ง ยังไม่รวม VAT · คิด 1 ชุด</p>
  <div class="how"><div class="hh">วิธีตรวจ</div>
    <ol>
      <li><b>ข้อ ①</b> คือสเปคที่เว็บใช้คิดราคา เขียนครบทุกช่องตามหน้าเว็บ (ขนาดแต่ละด้าน รูปแบบ สี กระจก สเปค) ถ้าจะลองกดเองให้กรอกตามนี้</li>
      <li><b>ข้อ ②</b> คือราคาพื้นฐานของสเปคนั้น ให้เทียบกับราคาที่ใช้ขายจริง ถ้าตรงติ๊ก "ตรง" ถ้าไม่ตรงติ๊ก "ไม่ตรง" แล้วเขียนราคาที่ใช้จริง</li>
      <li><b>ข้อ ③</b> คือออปชั่น คิดทีละอย่าง: "บวกเพิ่ม" = ราคาที่เพิ่มจากข้อ ② · "รวมเป็น" = ราคาทั้งชุดเมื่อเลือกออปชั่นนั้นอย่างเดียว</li>
      <li>ออปชั่นที่เป็นการ <b>เปลี่ยน</b> (เปลี่ยนสี เปลี่ยนกระจก เปลี่ยนราง) ราคาอาจลดลงได้ จะขึ้นเครื่องหมายลบ</li>
      <li>ถ้าสเปคในใบไม่ใช่แบบที่ขายจริง หรือขาดออปชั่นที่ใช้บ่อย ให้เขียนบอกในช่องหมายเหตุท้ายหน้า</li>
    </ol></div>
  <table class="sumt"><colgroup><col class="c1"><col><col class="cs"><col class="cp"><col class="cs"><col class="cp"><col class="co"><col class="co"></colgroup>
    <thead><tr><th class="c">#</th><th>รายการ</th><th class="s0">ขนาดเล็ก</th><th class="n s0">ราคาเว็บ<br>(บาท)</th><th class="s1">ขนาดกลาง</th><th class="n s1">ราคาเว็บ<br>(บาท)</th><th class="c">ออปชั่น<br>(ข้อ)</th><th class="c">หน้า</th></tr></thead>
    <tbody>${rows}</tbody></table>
  <p class="foot">สีอลูมิเนียมตั้งต้นทุกรายการ = อบขาว · รายการอื่น (ทุกประเภท ทุกหมวด) จะออกเป็นชุดถัดไปในฟอร์มเดียวกัน</p>
</div></section>`;
}
function sumSize(r: any): string {
  const f = r.__input;
  if (isRoof(f.prod)) return `กว้าง ${n2(f.w / 100)} × ยื่น ${n2(f.h / 100)} ม.`;
  return `${n0(f.w)} × ${n0(f.h)} ซม.` + (((f.prod.maxP ?? 1) > 1 || (f.prod.defaults?.p ?? 1) > 1) ? ` · ${f.p} บาน` : "");
}

const css = `
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { color: #111827; background: #fff; font: 9pt/1.3 "Leelawadee UI", "Tahoma", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.pg { width: 210mm; height: 297mm; padding: 8mm 10mm 7mm; page-break-after: always; break-after: page; overflow: hidden; position: relative; }
.pg:last-child { page-break-after: auto; break-after: auto; }
.ph { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.6pt solid #111827; padding-bottom: 1.2mm; margin-bottom: 2.6mm; font-size: 8.2pt; }
.pt { font-weight: 700; } .set { font-weight: 400; color: #4b5563; margin-left: 2mm; }
.pn { font-weight: 700; margin-left: 3mm; }
.jh { display: flex; align-items: baseline; gap: 2.4mm; flex-wrap: wrap; }
.jn { display: inline-block; min-width: 7.4mm; text-align: center; font-size: 13pt; font-weight: 700; color: #fff; background: #111827; border-radius: 1.2mm; padding: 0 1.4mm; }
h2 { font-size: 15pt; margin: 0; line-height: 1.15; }
.path { font-size: 8.2pt; color: #374151; }
.note { margin: 1.2mm 0 0; font-size: 8.4pt; color: #1f2937; background: #f3f4f6; border-left: 2.2pt solid #6b7280; padding: 1mm 2mm; }
.sec { margin: 2.4mm 0 1mm; font-size: 9.6pt; font-weight: 700; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; font-variant-numeric: tabular-nums; }
th, td { border: 0.6pt solid #9ca3af; padding: 0.42mm 1.6mm; vertical-align: middle; text-align: left; }
thead th { background: #e5e7eb; font-size: 8.4pt; }
th.s0, td.s0 { background-color: #eef4fb; } th.s1, td.s1 { background-color: #fdf5e6; }
thead th.s0 { background-color: #d5e4f5; } thead th.s1 { background-color: #f8e3bd; }
.c { text-align: center; } .n { text-align: right; white-space: nowrap; }
.top { display: grid; grid-template-columns: 1fr 47mm; gap: 2.5mm; align-items: start; }
.spec col.k { width: 46mm; }
.spec tbody th { font-weight: 600; background: #f9fafb; font-size: 8.5pt; }
.spec td { font-size: 8.8pt; line-height: 1.22; } .spec td.same { text-align: center; background: #fff; } .spec td.dif { font-weight: 700; }
.sks { display: flex; flex-direction: column; gap: 2mm; }
.skb { border: 0.6pt solid #9ca3af; }
.skt { font-size: 8pt; font-weight: 700; padding: 0.4mm 1.6mm; border-bottom: 0.6pt solid #9ca3af; }
.skt.s0 { background: #d5e4f5; } .skt.s1 { background: #f8e3bd; }
.sk { display: block; width: 100%; height: auto; }
.sk .box { fill: #fff; stroke: #111827; stroke-width: 0.5; } .sk .pane { fill: #f3f6fa; stroke: #6b7280; stroke-width: 0.22; }
.sk .ln { stroke: #111827; stroke-width: 0.4; } .sk .thin { stroke: #9ca3af; stroke-width: 0.2; } .sk .dash { stroke: #6b7280; stroke-width: 0.25; stroke-dasharray: 1 0.8; fill: none; }
.sk .slat { fill: #9ca3af; } .sk .wall { fill: #374151; }
.sk text { font-family: "Leelawadee UI", Tahoma, sans-serif; fill: #111827; } .sk .c { text-anchor: middle; }
.sk .d { font-size: 3.5px; font-weight: 700; } .sk .t { font-size: 2.9px; fill: #4b5563; } .sk .arw { font-size: 3.6px; fill: #374151; }
.price col.k { width: 24mm; }
.price tbody th { background: #f9fafb; font-weight: 600; font-size: 8.5pt; }
.price tr.big td { font-size: 10pt; padding-top: 0.2mm; padding-bottom: 0.2mm; } .price tr.big b { font-size: 16pt; }
.price tr.sm td { font-size: 8.2pt; color: #374151; background: #fff; }
.price tr.chk td { height: 8mm; background: #fff; font-size: 9pt; }
.bx { display: inline-block; width: 3.8mm; height: 3.8mm; border: 0.9pt solid #111827; vertical-align: -0.8mm; }
.dots { display: inline-block; width: 24mm; border-bottom: 0.7pt dotted #111827; height: 3.6mm; }
.dots.long { width: 158mm; }
.opt col.c1 { width: 6mm; } .opt col.c3 { width: 14.5mm; } .opt col.c4 { width: 15mm; } .opt col.c5 { width: 10mm; } .opt col.c6 { width: 36mm; }
.opt tbody td { height: 7.3mm; }
.opt td.on { font-size: 9pt; line-height: 1.2; } .od { font-size: 7.4pt; color: #4b5563; } .ow { font-size: 7.2pt; color: #92400e; }
.opt td.df { font-weight: 700; font-size: 9.6pt; } .opt td.tt { font-size: 8.6pt; color: #374151; }
.opt td.no { color: #4b5563; font-size: 8.4pt; } .opt td.wr { background: #fff; }
.zero { font-weight: 400; color: #6b7280; font-size: 8.2pt; }
.th2 { font-weight: 400; font-size: 7.2pt; color: #4b5563; }
.memo { margin-top: 2.6mm; font-size: 8.6pt; white-space: nowrap; }
.cover h1 { font-size: 22pt; margin: 10mm 0 2mm; }
.lead { font-size: 10.5pt; margin: 0 0 6mm; line-height: 1.5; color: #1f2937; }
.how { border: 0.8pt solid #111827; padding: 3mm 4mm 2mm; margin-bottom: 7mm; }
.hh { font-weight: 700; font-size: 11pt; margin-bottom: 1mm; }
.how ol { margin: 0; padding-left: 5.5mm; } .how li { margin-bottom: 1.6mm; font-size: 10pt; line-height: 1.45; }
.sumt td, .sumt th { padding: 1.6mm 1.8mm; font-size: 9.6pt; }
.sumt col.c1 { width: 8mm; } .sumt col.cs { width: 36mm; } .sumt col.cp { width: 21mm; } .sumt col.co { width: 14mm; }
.foot { margin-top: 5mm; font-size: 9pt; color: #374151; }
`;

const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ใบตรวจราคาขาย คิดราคา 4.0</title><style>${css}</style></head><body>
${coverPage()}
${built.map((b, i) => casePage(b, i)).join("\n")}
</body></html>`;

if (!DEBUG || process.argv.includes("--pdf")) {
  const tmp = "docs/_price-check.html";
  fs.writeFileSync(tmp, html);
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file:///" + process.cwd().replace(/\\/g, "/") + "/" + tmp, { waitUntil: "networkidle" });
  // กันล้นหน้า: หน้าไหนเนื้อหาสูงเกิน A4 ให้แจ้ง (ต้องลดจำนวนออปชั่น/แถว)
  const over = await page.evaluate(() => {
    const out: { page: number; zoom: number }[] = [];
    document.querySelectorAll(".pg").forEach((el, i) => {
      const pg = el as HTMLElement, inn = pg.querySelector(".in") as HTMLElement | null;
      if (!inn) return;
      const cs = getComputedStyle(pg), avail = pg.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      if (inn.scrollHeight > avail + 1) { const z = Math.floor((avail / inn.scrollHeight) * 1000) / 1000; (inn.style as any).zoom = String(z); out.push({ page: i + 1, zoom: z }); }
    });
    return out;
  });
  if (over.length) console.log("ย่อให้พอดีหน้า:", JSON.stringify(over));
  await page.pdf({ path: OUT, format: "A4", printBackground: true, margin: { top: "0", bottom: "0", left: "0", right: "0" } });
  if (process.argv.includes("--shots")) {
    await page.setViewportSize({ width: 794, height: 1123 });
    const n = await page.evaluate(() => document.querySelectorAll(".pg").length);
    for (const i of [0, 1, 3, 4, 9, 10].filter((x) => x < n)) await page.locator(".pg").nth(i).screenshot({ path: `docs/_price-check-p${i + 1}.png` });
  }
  await browser.close();
  if (!process.argv.includes("--keep-html")) fs.unlinkSync(tmp);
  console.log(`${OUT} · ${built.length} รายการ · ${TOTAL_PG} หน้า` + (STOCK ? "" : " · ⚠ ไม่ได้ทับราคาสโตร์ (--stock)"));
}
