/**
 * gen-price-check-pdf — ใบตรวจราคาขาย คิดราคา 4.0 (ฟอร์ม A4 ให้คนในออฟฟิศรีเช็ค)
 *   เจ้าของ 1 ธ.ค.69: "อยากได้ใบตรวจราคาของเว็บคิดราคา 4.0 · ทุกประเภททุกหมวด อย่างละ 2 ขนาด เล็ก กลาง
 *     เอาไปให้คนในออฟฟิศรีเช็คว่าราคาในเว็บถูกต้องกับราคาใช้จริงไหม · เขียนราคา option ให้ด้วย (เช่น คาดตาราง + เท่าไหร่)
 *     เอาแค่อันที่ใช้บ่อย · เอามาก่อน 10 บานที่ใช้บ่อย · ฟอร์ม A4 ตรวจง่าย · รายละเอียดการคิดราคาต้องครบ
 *     ขนาดแต่ละด้าน รูปแบบ สเปค สี กระจก · รอบที่แล้วตกหล่นเยอะ (ระแนงไม่บอกเว้นเท่าไหร่/ระแนงอะไร/โชว์หน้าไหน · กันสาดไม่มีกว้าง/ยื่น)"
 *   เจ้าของท้วงรอบ 2–3 (1 ธ.ค.69): ไม่ต้องใส่แถวสีดำ (ดำ = ขาว) · "ตัวหนังสือเยอะ สเปคกินพื้นที่เกิน ดีเทลน้อยแต่เขียนให้ดูเยอะ
 *     ออกแบบให้มนุษย์ใช้หน่อย" · คาดตารางต้องมีรูปว่าดีไซน์ไหน
 *     → หน้าเดียว 3 ก้อน: การ์ดขนาด+ราคา 2 ใบ · สเปคเป็นช่องสั้น ๆ (ของที่ "ไม่มี" รวมเป็นบรรทัดเดียว) · ตารางออปชั่นบอกแค่ "บวกเพิ่ม"
 *
 *   ตัวเลข = เอนจินคิดราคาตัวเดียวกับหน้าเว็บ (scripts/lib/web-price.mts ประกอบ opt แบบ Calculator40Client)
 *            + ราคาสโตร์จริงทับ (--stock = ผล GET /api/stock ของเว็บจริง · ไม่ส่ง = สมุดราคาเปล่า จะไม่ตรงเว็บในบางรุ่น)
 *
 *   รัน: node --experimental-strip-types scripts/gen-price-check-pdf.mts --stock <stock.json> [--keep-html] [--shots] [--debug] [--json out.json] [--date "1 ธ.ค. 69"]
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from "node:fs";
import { loadPB, webPrice, prodOf, fullInput, type WebInput } from "./lib/web-price.mts";
import { glassDisplayName } from "../src/lib/calculator40/glass-catalog.mjs";
import { resolveAluColor } from "../src/lib/calculator40/alu-colors.ts";
import { HANDLE_FIELDS, HW_FROM_CUTLIST } from "../src/lib/calculator40/hardware-from-cutlist.ts";

const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const DEBUG = process.argv.includes("--debug");
const STOCK = arg("--stock");
// --set 2 = ชุดขนาดใหญ่ (เจ้าของสั่ง 2 ธ.ค.69: "อีกชุด ขนาดใหญ่กว่าชุดแรก 2 ขนาด รวมแล้วเช็ค 4 ขนาด") · รายการ/ออปชั่นชุดเดียวกับชุด 1
const SET = Number(arg("--set") || 1) === 2 ? 2 : 1;
// --batch 2 = ชุดที่ 3: 20 ประเภทใหม่ × 4 ขนาด ในไฟล์เดียว (เจ้าของสั่ง 8 ธ.ค.69) · ไม่ใช้ --set
// --batch 3 = ชุดที่ 4: อีก 20 ประเภทที่เหลือ × 4 ขนาด (เจ้าของสั่ง 14 ธ.ค.69 "ทำ 22 ประเภทที่ทำได้เลย" — 2 ประเภทเว็บไม่มีราคาตั้งต้น จึงเหลือ 20)
const BATCH: 1 | 2 | 3 = Number(arg("--batch")) === 3 ? 3 : Number(arg("--batch")) === 2 ? 2 : 1;
const MULTI = BATCH >= 2;                 // ชุดแบบ ประเภทละ 4 ขนาด (2 หน้า)
const SET_NO = BATCH === 3 ? 4 : 3;       // เลขชุดที่พิมพ์บนใบ ของชุดแบบ 4 ขนาด
const SET_TXT = MULTI ? `ชุดที่ ${SET_NO} · 20 ประเภท × 4 ขนาด` : SET === 2 ? "ชุดที่ 2 · ขนาดใหญ่" : "ชุดที่ 1";
const OUT = arg("--out") || (MULTI ? `docs/ใบตรวจราคาขาย-คิดราคา4.0-ชุด${SET_NO}-20ประเภท-4ขนาด.pdf` : SET === 2 ? "docs/ใบตรวจราคาขาย-คิดราคา4.0-ชุด2-ขนาดใหญ่.pdf" : "docs/ใบตรวจราคาขาย-คิดราคา4.0-ชุด1.pdf");
const DATE = arg("--date") || new Date().toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "2-digit" });
const pb = loadPB(STOCK);

const GROUP_LABEL: Record<number, string> = { 1: "G1 บาน", 2: "G2 ระแนง·รั้ว·ราว", 3: "G3 หลังคา·ฝ้า·ผนัง", 4: "G4 ตู้", 5: "G5 มุ้ง", 6: "G6 ห้องกระจก", 7: "G7 ม่านซิป" };

// ───────────────────────── รายการที่ตรวจ ─────────────────────────
type Patch = Partial<Omit<WebInput, "prodId" | "spec" | "addons" | "cut">> & { spec?: Record<string, string>; addons?: Record<string, any>; cut?: Record<string, string> };
/** กลุ่มออปชั่น (หัวแถวคั่นในตาราง) — เรียงตามลำดับนี้ */
type Grp = "spec" | "add" | "mat" | "color" | "glass" | "auto";
const GRP_LABEL: Record<Grp, string> = { spec: "เปลี่ยนแบบ / สเปค", add: "ของเสริม", mat: "เปลี่ยนวัสดุมุง", color: "เปลี่ยนสีอลู (จากอบขาว)", glass: "เปลี่ยนกระจก", auto: "ระบบออโต้" };
const GRP_ORDER: Grp[] = ["spec", "add", "mat", "color", "glass", "auto"];
/** patch เป็นฟังก์ชันได้ — รับจำนวนบานของขนาดนั้น (คาดตาราง: เส้นตั้ง = ต่อบาน × จำนวนบาน) */
/** showTotal = พิมพ์ราคารวมใต้ตัวเลขบวกเพิ่ม (รุ่นที่ขายราคาตายตัวต่อชุด เช่น YKK Exhido — คนตรวจรู้ราคาชุด ไม่ได้รู้ส่วนต่าง) */
type OptDef = { g: Grp; name: string; detail?: string; grid?: { nh: number; nv: number }; showTotal?: boolean; patch: Patch | ((p: number) => Patch) };
type SizeDef = { tag: string; patch: Patch & { w: number; h: number } };
type CaseDef = {
  prodId: string; title: string; kind: "slide" | "swing" | "awning" | "fixed" | "fold" | "louver" | "roof" | "plain";   // plain = กรอบสี่เหลี่ยมเปล่า + ป้ายด้าน (รั้ว ราว ฝ้า ผนัง พื้น ม่าน)
  base: Patch; sizes: [SizeDef, SizeDef]; sizes2: [SizeDef, SizeDef]; opts: OptDef[];   // sizes = ชุด 1 (เล็ก·กลาง) · sizes2 = ชุด 2 (ใหญ่·ใหญ่มาก)
  note?: string;                       // คำอธิบายสั้นใต้หัว (ภาษาง่าย)
  hideSpec?: string[];                 // คีย์สเปกที่ไม่เกี่ยวกับแบบที่ตรวจ (ไม่พิมพ์)
  dims?: [string, string];             // ชื่อด้าน แทน กว้าง / สูง (เช่น ยาว / สูง · กว้างพื้น / ยาวพื้น)
  noPane?: boolean;                    // ไม่พิมพ์ "N บาน" (รุ่นที่ช่องจำนวนไม่ใช่บาน)
  labelDiff?: boolean;                 // สเปคที่ต่างกันระหว่าง 2 ขนาด: พิมพ์ "ชื่อช่อง ค่า" (ไม่ใช่ค่าเปล่า ๆ)
  no?: number; part?: 1 | 2;           // ชุด 3: ลำดับประเภท + หน้าที่ (1 = เล็ก·กลาง · 2 = ใหญ่·ใหญ่มาก)
  opts2?: OptDef[];                    // ออปชั่นของหน้า ใหญ่·ใหญ่มาก ถ้าไม่เหมือนหน้าแรก (เช่น YKK รุ่นบานคู่ มีเฉพาะขนาดกว้าง)
  colorFrom?: string;                  // สีอลูตั้งต้นของรุ่น ถ้าไม่ใช่อบขาว (หัวกลุ่ม "เปลี่ยนสีอลู (จาก…)")
};

const merge = (a: Patch, b: Patch): Patch => ({ ...a, ...b, spec: { ...(a.spec || {}), ...(b.spec || {}) }, addons: { ...(a.addons || {}), ...(b.addons || {}) }, cut: { ...(a.cut || {}), ...(b.cut || {}) } });

// ── ออปชั่นที่ใช้ร่วมหลายรุ่น ──
// สีดำ = ราคาเท่าขาว (เจ้าของสั่งไม่ต้องใส่ในใบตรวจ 1 ธ.ค.69)
const colorOpt = (key: string): OptDef => ({ g: "color", name: resolveAluColor(key).label, patch: { color: key } });
const glassOpt = (g: string): OptDef => ({ g: "glass", name: g, patch: { glassType: g } });
// คาดตาราง: ดีไซน์ "ต่อบาน" (มีรูปประกอบ) — เว็บกรอกเป็นจำนวนเส้นทั้งช่อง → เส้นนอนยาวเต็มช่อง · เส้นตั้ง = ต่อบาน × จำนวนบาน
const GRID = (nh: number, nv: number): OptDef => ({
  g: "add", name: `คาดตาราง แบ่งบานละ ${(nh + 1) * (nv + 1)} ช่อง`, detail: `ต่อบาน: เส้นนอน ${nh} + เส้นตั้ง ${nv} · ติด 2 ฝั่งกระจก`,
  grid: { nh, nv }, patch: (p) => ({ addons: { grid: { nh, nv: nv * p } } }),
});
const GRID11 = GRID(1, 1), GRID22 = GRID(2, 2);
const MQ = (k: string, label: string): OptDef => ({ g: "add", name: label, detail: "มุ้งเต็มช่อง", patch: { addons: { mosquito: k, mqFabric: "fiber" } } });
const MQ_SMALL = MQ("small", "มุ้งเฟรมเล็ก ผ้าไฟเบอร์"), MQ_BIG = MQ("big", "มุ้งเฟรมใหญ่ ผ้าไฟเบอร์"), MQ_PLEAT = MQ("pleat", "มุ้งจีบ");
const WRAP3: OptDef = { g: "add", name: "ครอบวงกบอลู 3 ด้าน", detail: "บน + 2 ข้าง", patch: { addons: { frame_wrap: "3" } } };
const WRAP4: OptDef = { g: "add", name: "ครอบวงกบอลู 4 ด้าน", detail: "รอบช่อง", patch: { addons: { frame_wrap: "4" } } };
const CLOSER: OptDef = { g: "add", name: "โช้คอัพประตู แขนยื่น 1 ชุด", patch: { addons: { closer: "arm" } } };
const DIGI_JR: OptDef = { g: "add", name: "มือจับดิจิตอล JR Prime", detail: "ไม่รวมโช้ค", patch: { addons: { digihandle: "24900" } } };
const DIGI_S1: OptDef = { g: "add", name: "มือจับดิจิตอล S1 ก้านโยก", detail: "ไม่รวมโช้ค", patch: { addons: { digihandle: "10000" } } };
const LOWRAIL: OptDef = { g: "spec", name: "รางเตี้ย (งานใน)", detail: "แทนรางกันน้ำ", patch: { spec: { bottomrail: "รางเตี้ย (งานใน)" } } };
const SLIDE_EVECCA: OptDef = { g: "auto", name: "ชุดออโต้บานเลื่อน Evecca", detail: "รวมสายพาน · รีโมท", patch: { addons: { slide_auto: { brand: "evecca" } } } };
const C_SAHARA = colorOpt("sahara"), C_TEAK = colorOpt("wood_teak");
const G_CLEAR6 = glassOpt("ใส หนา 6 มม."), G_TEMP6 = glassOpt("เทมเปอร์ใส หนา 6 มม."), G_TEMP8 = glassOpt("เทมเปอร์ใส หนา 8 มม."), G_TEMP10 = glassOpt("เทมเปอร์ใส หนา 10 มม.");
const G_LAMI44 = glassOpt("ลามิเนตใส ฟิล์มใส 0.38 หนา 4+4 มม.");

const CASES: CaseDef[] = [
  {
    prodId: "sms_slide", title: "บานเลื่อน SMS", kind: "slide",
    base: { form: "สลับ" },
    sizes: [{ tag: "เล็ก", patch: { w: 100, h: 100, p: 2 } }, { tag: "กลาง", patch: { w: 250, h: 240, p: 2 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 360, h: 240, p: 3, form: "อิสระ" } }, { tag: "ใหญ่มาก", patch: { w: 480, h: 260, p: 4, form: "เปิดคู่กลาง" } }],
    opts: [LOWRAIL, GRID11, MQ_SMALL, MQ_BIG, WRAP3, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_LAMI44, SLIDE_EVECCA],
  },
  {
    prodId: "euro_slide", title: "บานเลื่อน ยูโร", kind: "slide",
    base: { form: "สลับ" },
    sizes: [{ tag: "เล็ก", patch: { w: 100, h: 100, p: 2 } }, { tag: "กลาง", patch: { w: 250, h: 240, p: 2 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 360, h: 240, p: 3, form: "อิสระ" } }, { tag: "ใหญ่มาก", patch: { w: 480, h: 260, p: 4, form: "เปิดคู่กลาง" } }],
    opts: [LOWRAIL, GRID11, MQ_SMALL, MQ_BIG, WRAP3, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_LAMI44, SLIDE_EVECCA],
  },
  {
    prodId: "slimlux", title: "บานเลื่อนเฟรมบาง SlimLux", kind: "slide",
    base: { form: "อิสระ" },
    sizes: [{ tag: "เล็ก", patch: { w: 250, h: 240, p: 2 } }, { tag: "กลาง", patch: { w: 400, h: 240, p: 4, form: "เปิดคู่กลาง" } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 450, h: 260, p: 3, form: "ลากจูง" } }, { tag: "ใหญ่มาก", patch: { w: 600, h: 280, p: 4, form: "เปิดคู่กลาง" } }],
    opts: [
      // ซ่อนราง / เสริมคาน = ช่องสเปคของ SlimLux (1 ธ.ค.69 เลือกแล้วเอนจินบวกเงินเอง: ซ่อนราง 5,000 · เสริมคาน 4,000 +500/ม.ที่เกิน 3 ม.)
      //   ⚠ ห้ามใส่ Soft Close / มุ้ง / ครอบวงกบ — SlimLux มี Soft Close + สลิงมาในตัว และเจ้าของเคาะ 21 ส.ค.69 ว่าสลิมไม่มีมุ้ง/ครอบวงกบ
      { g: "spec", name: "ซ่อนราง", detail: "แทนโชว์ราง", patch: { spec: { slxrail: "ซ่อนราง" } } },
      { g: "spec", name: "เสริมคานซัพพอร์ท", detail: "กว้างเกิน 3 ม. +500 บาท/ม.", patch: { spec: { slxbeam: "เสริมคานซัพพอร์ท" } } },
      GRID11, C_SAHARA, G_TEMP8, G_TEMP10,
      { g: "auto", name: "ชุดออโต้บานเลื่อน SlimLux", detail: "บานแรก + บานเพิ่ม + ราง · Touch Switch", patch: { addons: { slide_auto: { brand: "slimlux", touch: true } } } },
    ],
  },
  {
    prodId: "open_door", title: "บานเปิด", kind: "swing",
    base: { form: "มีธรณี" },
    sizes: [{ tag: "เล็ก", patch: { w: 80, h: 200, p: 1 } }, { tag: "กลาง", patch: { w: 160, h: 220, p: 2 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 100, h: 240, p: 1 } }, { tag: "ใหญ่มาก", patch: { w: 200, h: 260, p: 2 } }],
    hideSpec: ["odside", "odbot", "odlitglass", "odwrapcolor"],
    opts: [
      { g: "spec", name: "ไม่มีธรณี", patch: { form: "ไม่มีธรณี" } },
      { g: "spec", name: "มุ้ง กรอบ FUJI", detail: "ช่อง มุ้ง = มี", patch: { spec: { odmesh: "มี" } } },
      { g: "spec", name: "ตลับกุญแจ มัลติพ้อย", detail: "แทนล็อคปกติ", patch: { spec: { odlock: "มัลติพ้อย" } } },
      { g: "spec", name: "ครอบวงกบ กล่อง 1.6×4 นิ้ว เมืองทอง", detail: "ช่อง ครอบวงกบ = มี", patch: { spec: { odwrap: "มี" } } },
      CLOSER, DIGI_JR, GRID11, C_SAHARA, C_TEAK, G_TEMP6, G_LAMI44,
    ],
  },
  {
    prodId: "awning", title: "บานกระทุ้ง", kind: "awning",
    base: { form: "เปิดล่าง" },
    sizes: [{ tag: "เล็ก", patch: { w: 60, h: 60, p: 1 } }, { tag: "กลาง", patch: { w: 60, h: 120, p: 1 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 80, h: 120, p: 1 } }, { tag: "ใหญ่มาก", patch: { w: 100, h: 150, p: 1 } }],
    opts: [
      { g: "spec", name: "เปิดข้าง", detail: "แทนเปิดล่าง", patch: { form: "เปิดข้าง" } },
      { g: "add", name: "แขนค้ำ 1 ชุด", patch: { addons: { awn_brace: "yes" } } },
      { g: "add", name: "ทำเป็น Tilt & Turn", patch: { addons: { awn_tt: "yes" } } },
      GRID11, MQ_SMALL, WRAP4, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6,
      { g: "auto", name: "ชุดออโต้บานกระทุ้ง", detail: "เว็บเลือกรุ่นตามขนาดบาน · รีโมท", patch: { addons: { awn_auto: "auto" } } },
    ],
  },
  {
    prodId: "fixed", title: "บานติดตาย", kind: "fixed",
    base: { form: "กระจกล้วน" },
    sizes: [{ tag: "เล็ก", patch: { w: 80, h: 80, p: 1 } }, { tag: "กลาง", patch: { w: 150, h: 150, p: 1 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 200, h: 240, p: 1 } }, { tag: "ใหญ่มาก", patch: { w: 300, h: 260, p: 2 } }],
    opts: [GRID11, GRID22, WRAP4, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_TEMP10, G_LAMI44],
  },
  {
    prodId: "folding", title: "บานเฟี้ยม", kind: "fold",
    base: {},
    sizes: [{ tag: "เล็ก", patch: { w: 120, h: 200, p: 2, form: "2บาน: รวบเปิดซ้าย (2-0)" } }, { tag: "กลาง", patch: { w: 300, h: 240, p: 4, form: "4บาน: รวบเปิดซ้าย (4-0)" } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 400, h: 250, p: 5, form: "5บาน: รวบเปิดซ้าย (5-0)" } }, { tag: "ใหญ่มาก", patch: { w: 480, h: 260, p: 6, form: "6บาน: รวบเปิดซ้าย (6-0)" } }],
    opts: [
      { g: "spec", name: "ธรณีหลังเต่า", detail: "แทนธรณีกันน้ำ", patch: { spec: { threshf: "ธรณีหลังเต่า" } } },
      { g: "spec", name: "รางยู", detail: "แทนธรณีกันน้ำ", patch: { spec: { threshf: "รางยู" } } },
      { g: "add", name: "ซ่อนราง", patch: { addons: { hide_track: "yes" } } },
      GRID11, MQ_PLEAT, WRAP3, C_SAHARA, C_TEAK, G_TEMP6, G_LAMI44,
    ],
  },
  {
    prodId: "velora", title: "Velora บานเปิด (เฟรมสลิม)", kind: "swing",
    base: {},
    sizes: [{ tag: "เล็ก", patch: { w: 80, h: 200, p: 1 } }, { tag: "กลาง", patch: { w: 90, h: 240, p: 1 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 100, h: 260, p: 1 } }, { tag: "ใหญ่มาก", patch: { w: 180, h: 260, p: 2 } }],
    opts: [
      CLOSER, DIGI_S1, GRID11, WRAP3, G_TEMP8,
      { g: "auto", name: "ชุดออโต้ Velora", detail: "มอเตอร์ Kuangdi · Touch Switch", patch: { addons: { velora_motor: { touch: true } } } },
      { g: "auto", name: "ชุดออโต้ Velora + สแกนหน้า", detail: "มอเตอร์ Kuangdi", patch: { addons: { velora_motor: { scan: true } } } },
    ],
  },
  {
    prodId: "louver", title: "ระแนงบังตา (ติดตาย)", kind: "louver",
    note: "ระแนงตั้ง = ใบแนวตั้ง · โชว์หน้า = ด้านของใบที่หันออก · เว้น = ช่องว่างระหว่างใบ",
    base: { form: "ตั้ง", spec: { rnBox: "1x1.6", rnFace: "4.5", rnGap: "2", rnFrame: "รวมโครง" } },
    sizes: [{ tag: "เล็ก", patch: { w: 100, h: 200 } }, { tag: "กลาง", patch: { w: 200, h: 240 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 300, h: 240 } }, { tag: "ใหญ่มาก", patch: { w: 400, h: 260 } }],
    hideSpec: ["foldDir"],
    opts: [
      { g: "spec", name: "เว้น 5 ซม.", detail: "แทนเว้น 2 ซม.", patch: { spec: { rnGap: "5" } } },
      { g: "spec", name: "ระแนงนอน", detail: "ใบแนวนอน", patch: { form: "นอน" } },
      { g: "spec", name: "กล่อง 1×1.6 นิ้ว โชว์หน้า 1 นิ้ว", detail: "หันด้านแคบออก (2.54 ซม.)", patch: { spec: { rnFace: "2.54" } } },
      { g: "spec", name: "กล่อง 1×4 นิ้ว โชว์หน้า 4 นิ้ว", detail: "10.16 ซม.", patch: { spec: { rnBox: "1x4", rnFace: "10.16" } } },
      { g: "spec", name: "กล่อง 1.6×4 นิ้ว โชว์หน้า 1.6 นิ้ว", detail: "4.5 ซม.", patch: { spec: { rnBox: "1.6x4", rnFace: "4.5" } } },
      { g: "spec", name: "ไม่รวมโครงดาม", patch: { spec: { rnFrame: "ไม่รวมโครง" } } },
      { g: "spec", name: "ทำเป็นบานเลื่อน", patch: { spec: { panelform: "บานเลื่อน" } } },
      { g: "spec", name: "ทำเป็นบานเปิด", patch: { spec: { panelform: "บานเปิด" } } },
      C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "roof", title: "กันสาด / หลังคาเพิง ไวนิล", kind: "roof",
    note: "กว้าง = ด้านที่ติดผนังบ้าน · ยื่น = ระยะที่ยื่นออกจากผนัง · ราคานี้ยังไม่รวมเสา",
    base: { material: "ไวนิล" },
    sizes: [{ tag: "เล็ก", patch: { w: 200, h: 120 } }, { tag: "กลาง", patch: { w: 400, h: 200 } }],
    sizes2: [{ tag: "ใหญ่", patch: { w: 500, h: 300 } }, { tag: "ใหญ่มาก", patch: { w: 600, h: 400 } }],
    hideSpec: ["glassfilm", "rfsample", "hideslopemat"],
    opts: [
      { g: "add", name: "เสา 4×8 นิ้ว 2 ต้น", patch: { addons: { roof_pole: { pole4: 2 } } } },
      { g: "add", name: "เสาแผง 2 ต้น", patch: { addons: { roof_pole: { polep: 2 } } } },
      { g: "spec", name: "ปลายหลังคา รางน้ำอลู", detail: "แทนยื่นปลาย · ยาวเท่าความกว้าง", patch: { spec: { roofend: "รางน้ำอลู" } } },
      { g: "spec", name: "ปลายหลังคา รางน้ำสแตน M", detail: "แทนยื่นปลาย · ยาวเท่าความกว้าง", patch: { spec: { roofend: "รางน้ำสแตน M" } } },
      { g: "spec", name: "ปลายหลังคา ปิดปลาย", detail: "แทนยื่นปลาย", patch: { spec: { roofend: "ปิดปลาย" } } },
      { g: "spec", name: "แปคู่", detail: "แทนแปเดี่ยว", patch: { spec: { batten: "แปคู่" } } },
      { g: "spec", name: "โครงเหล็กชุบซิงค์", detail: "แทนโครงอลู", patch: { spec: { roofframe: "โครงเหล็กชุบซิงค์" } } },
      // 26 พ.ย.69: ไวนิล เทา/น้ำตาล (แผ่นคนละขนาด/ราคา) เลือกที่ช่อง สีวัสดุมุง · ชินโคร์ Grand 10 มม. ใส = วัสดุมุงใหม่
      { g: "mat", name: "ไวนิล สีเทา / สีน้ำตาล", detail: "ช่อง สีวัสดุมุง = สีเทา หรือ สีน้ำตาล", patch: { sheetColor: "สีเทา" } },
      { g: "mat", name: "โพลีตัน", patch: { material: "โพลีตัน" } },
      { g: "mat", name: "เมทัลชีท EPS 1 นิ้ว PVC", patch: { material: "เมทัลชีท EPS 1 นิ้ว PVC" } },
      { g: "mat", name: "ชินโคร์ HC", patch: { material: "ชินโคร์ HC" } },
      { g: "mat", name: "ชินโคร์ Grand 10 มม. ใส", patch: { material: "ชินโคร์ Grand 10มม" } },
      C_SAHARA,
    ],
  },
];

// ───────────────────────── ชุดที่ 3 (--batch 2) ─────────────────────────
// เจ้าของสั่ง 8 ธ.ค.69 "ส่งที่เหลือมา 20 ประเภท 4 ขนาด" — 20 ประเภทที่ยังไม่เคยอยู่ในใบ · ประเภทละ 2 หน้า (เล็ก·กลาง / ใหญ่·ใหญ่มาก) ในไฟล์เดียว
const sz = (tag: string, w: number, h: number, more: Patch = {}): SizeDef => ({ tag, patch: { w, h, ...more } as any });
const S4 = (a: [number, number, Patch?], b: [number, number, Patch?], c: [number, number, Patch?], d: [number, number, Patch?]) => ({
  sizes: [sz("เล็ก", a[0], a[1], a[2]), sz("กลาง", b[0], b[1], b[2])] as [SizeDef, SizeDef],
  sizes2: [sz("ใหญ่", c[0], c[1], c[2]), sz("ใหญ่มาก", d[0], d[1], d[2])] as [SizeDef, SizeDef],
});
const sp = (g: Grp, name: string, spec: Record<string, string>, detail?: string): OptDef => ({ g, name, detail, patch: { spec } });
const ad = (name: string, addons: Record<string, any>, detail?: string, g: Grp = "add"): OptDef => ({ g, name, detail, patch: { addons } });
const mat = (name: string, material: string, detail?: string, g: Grp = "mat"): OptDef => ({ g, name, detail, patch: { material } });
const G_TEMP12 = glassOpt("เทมเปอร์ใส หนา 12 มม.");
const NO_SILL: OptDef = { g: "spec", name: "ไม่มีธรณี", patch: { form: "ไม่มีธรณี" } };
const CORR_H = sp("spec", "ลูกฟูกวางแนวนอน", { corrDir: "แนวนอน" }, "แทนแนวตั้ง");
const CORR_D = sp("spec", "ลูกฟูกวางเฉียง 45 องศา", { corrDir: "เฉียง", corrDeg: "45" }, "แทนแนวตั้ง");

const CASES_B: CaseDef[] = [
  {
    prodId: "bansolid", title: "บานโซลิด", kind: "swing",
    note: "บานทึบ ลูกฟูก 2 ทาง + เส้นคาดตาราง · ไม่มีกระจก",
    base: { form: "มีธรณี" },
    ...S4([80, 200, { p: 1 }], [90, 220, { p: 1 }], [160, 220, { p: 2 }], [180, 240, { p: 2 }]),
    opts: [
      NO_SILL,
      sp("spec", "โซลิด 1 ชั้น", { solidLayer: "โซลิด 1 ชั้น" }, "ลูกฟูกฝั่งเดียว"),
      CORR_H, CORR_D,
      sp("spec", "เส้นคาดตาราง ฝั่งนอกฝั่งเดียว", { gridSide: "ฝั่งนอก" }, "แทน 2 ฝั่ง"),
      DIGI_JR, WRAP3, C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "fold_euro", title: "บานเฟี้ยม ยูโร", kind: "fold",
    base: {},
    ...S4([120, 200, { p: 2, form: "2บาน: รวบเปิดซ้าย (2-0)" }], [240, 240, { p: 3, form: "3บาน: รวบเปิดซ้าย (3-0)" }],
      [320, 250, { p: 4, form: "4บาน: รวบเปิดซ้าย (4-0)" }], [480, 260, { p: 6, form: "6บาน: รวบเปิดซ้าย (6-0)" }]),
    hideSpec: ["lock"],
    opts: [
      sp("spec", "รางยู", { threshf: "รางยู" }, "แทนธรณีกันน้ำ"),
      ad("ซ่อนราง", { hide_track: "yes" }),
      GRID11, MQ_PLEAT, WRAP3, C_SAHARA, C_TEAK, G_TEMP6, G_LAMI44,
    ],
  },
  {
    prodId: "topslide", title: "บานเลื่อนรางบน", kind: "slide",
    note: "บานเลื่อนแขวนรางบน ไม่มีรางล่าง",
    base: {},
    ...S4([160, 200, { p: 2 }], [240, 240, { p: 2 }], [360, 240, { p: 3 }], [480, 260, { p: 4 }]),
    hideSpec: ["lock"],
    opts: [
      ad("Soft Close (หน่วงบาน)", { soft_close: "yes" }),
      ad("สลิงเปิดซ้อน", { sling: "yes" }),
      ad("ซ่อนราง", { inner_track: "yes" }),
      GRID11, WRAP3, C_SAHARA, C_TEAK, G_TEMP6, G_TEMP8,
      { g: "auto", name: "ชุดออโต้บานเลื่อน Evecca", detail: "รวมสายพาน · รีโมท", patch: { addons: { slide_auto: { brand: "evecca" } } } },
    ],
  },
  {
    prodId: "pcdoor", title: "ประตูบานเปิด PC Door", kind: "fixed",
    note: "แบ่ง 2 = บานเปิด 1 + บานเลื่อน 1 · แบ่ง 4 = บานเปิด 2 + บานเลื่อน 2",
    base: { form: "แบ่ง 2" },
    ...S4([150, 200, { p: 2 }], [180, 220, { p: 2 }], [300, 220, { p: 4, form: "แบ่ง 4" }], [360, 240, { p: 4, form: "แบ่ง 4" }]),
    hideSpec: ["lock"],
    opts: [
      sp("spec", "ไม่มีธรณี", { pcsill: "ไม่มีธรณี" }),
      sp("spec", "ไม่ใส่ล้อ + ซอฟต์โคลส", { pcsoft: "ไม่ใส่" }),
      GRID11, MQ_SMALL, WRAP3, C_SAHARA, C_TEAK, G_TEMP6,
    ],
  },
  {
    prodId: "banyok", title: "บานยก", kind: "fixed",
    base: { form: "เดี่ยว" },
    ...S4([80, 100], [100, 150], [120, 180], [150, 200]),
    opts: [
      { g: "spec", name: "แบบถ่วง", detail: "แทนแบบเดี่ยว", patch: { form: "ถ่วง" } },
      GRID11, MQ_SMALL, WRAP4, C_SAHARA, C_TEAK, G_TEMP6,
      { g: "auto", name: "ชุดออโต้บานยก", detail: "เว็บเลือกมอเตอร์ตามน้ำหนักบาน", patch: { addons: { motor: "auto" } } },
    ],
  },
  {
    prodId: "banklet", title: "บานเกล็ด", kind: "fixed",
    note: "บานเกล็ดอลู ใบนอน ปรับเปิด-ปิดได้",
    base: {},
    ...S4([60, 100, { p: 1 }], [100, 120, { p: 1 }], [200, 150, { p: 2 }], [300, 150, { p: 3 }]),
    opts: [
      MQ_SMALL, WRAP4, C_SAHARA, C_TEAK,
      { g: "auto", name: "มอเตอร์บานเกล็ด", patch: { addons: { banklet_motor: "yes" } } },
    ],
  },
  {
    prodId: "shower", title: "ห้องอาบน้ำ Shower", kind: "fixed", labelDiff: true,
    note: "ขนาดบนการ์ด = บานตาย · ประตูกับช่องปูนเขียนไว้ใต้ขนาด",
    base: { form: "บานตาย+บานเปิด", material: "สแตนเลส" },
    ...S4([30, 200, { spec: { dw: "60", dh: "200", cw: "90" } }], [60, 200, { spec: { dw: "60", dh: "200", cw: "120" } }],
      [90, 200, { spec: { dw: "70", dh: "200", cw: "160" } }], [120, 210, { spec: { dw: "80", dh: "210", cw: "200" } }]),
    opts: [
      { g: "spec", name: "บานตายอย่างเดียว", detail: "ไม่มีประตู", patch: { form: "บานตาย" } },
      { g: "spec", name: "บานตาย + บานเลื่อน", detail: "แทนบานเปิด", patch: { form: "บานตาย+บานเลื่อน" } },
      mat("ชุดอลูมิเนียม", "อลูมิเนียม", "แทนชุดสแตนเลส", "spec"),
      sp("spec", "ไม่มีราวกลมด้านบน", { rail: "ไม่มี" }),
      ad("เข้ามุม (รูปตัว L)", { shower_corner: "yes" }),
      ad("อุปกรณ์สีดำ", { shower_hw: "black" }, "แทนสีเงิน"),
      ad("อุปกรณ์สีทอง", { shower_hw: "gold" }, "แทนสีเงิน"),
    ],
  },
  {
    prodId: "frameless_door", title: "บานเปลือย (กระจกไม่มีเฟรม)", kind: "swing",
    base: { material: "สวิง (ประตู)" },
    ...S4([90, 200, { p: 1 }], [100, 220, { p: 1 }], [180, 220, { p: 2 }], [200, 240, { p: 2 }]),
    opts: [
      mat("แบบติดตาย", "ติดตาย", "แทนสวิง", "spec"),
      mat("แบบเลื่อน", "เลื่อน", "แทนสวิง", "spec"),
      G_TEMP12,
    ],
  },
  {
    prodId: "pivot", title: "บานหมุน (Pivot)", kind: "swing",
    base: { form: "มีธรณี" },
    ...S4([100, 220, { p: 1 }], [120, 240, { p: 1 }], [150, 260, { p: 1 }], [240, 260, { p: 2 }]),
    opts: [NO_SILL, GRID11, DIGI_JR, WRAP3, C_SAHARA, C_TEAK, G_TEMP6, G_TEMP8],
  },
  {
    prodId: "gate", title: "ประตูรั้วบานเลื่อน", kind: "plain", noPane: true,
    note: "ราคารวมมอเตอร์ 1 ตัว + รีโมท 1 ตัว + รางใหม่",
    base: { form: "ตั้ง", material: "1x1.6" },
    ...S4([300, 150], [400, 180], [500, 200], [600, 200]),
    hideSpec: ["gaterailLen"],
    opts: [
      sp("spec", "มือผลัก (ไม่มีมอเตอร์)", { drive: "มือผลัก (ไม่มีมอเตอร์)" }),
      { g: "spec", name: "ระแนงนอน", detail: "แทนระแนงตั้ง", patch: { form: "นอน" } },
      sp("spec", "แบบแปะนอก", { gfit: "แปะนอก" }, "แทนยัดใน"),
      sp("spec", "เว้นห่าง 2 ซม.", { rnGap: "2" }, "แทน 5 ซม."),
      { g: "spec", name: "กล่อง 1×4 นิ้ว โชว์หน้า 4 นิ้ว", detail: "แทนกล่อง 1×1.6 นิ้ว", patch: { material: "1x4", spec: { rnFace: "10.16" } } },
      sp("spec", "ใช้รางเดิม", { gaterail: "ใช้รางเดิม" }, "แทนรางใหม่"),
      sp("add", "เดินไฟ (เหมา)", { gwire: "มี" }),
      sp("add", "รีโมทเพิ่ม 1 ตัว", { gremote: "2" }, "รวมเป็น 2 ตัว"),
      ad("มอเตอร์เพิ่ม 1 ตัว", { gate_motor: 1 }),
      ad("บานโค้ง (รางโค้ง)", { gate_curve: "yes" }),
      C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "handrail", title: "ราวกันตก กระจก", kind: "plain", dims: ["ยาว", "สูง"], noPane: true,
    note: "ในเว็บ: ความยาวราวกรอกที่ช่อง กว้าง",
    base: { material: "ตรง|ยูเหล็ก+ครอบอลู" },
    hideSpec: ["glassThick"],
    ...S4([200, 110], [300, 110], [500, 110], [800, 110]),
    opts: [
      mat("ยึดแบบหมุดแปะข้าง", "ตรง|หมุดแปะข้าง", "แทนยูเหล็ก + ครอบอลู", "spec"),
      mat("ยึดแบบเสาตั้ง + ราวจับอลู", "ตรง|เสาตั้ง+ราวจับอลู", "แทนยูเหล็ก + ครอบอลู", "spec"),
      mat("ทรงเฉียง (ราวบันได)", "เฉียง|ยูเหล็ก+ครอบอลู", "แทนทรงตรง", "spec"),
      G_TEMP12,
      ad("ราวจับด้านบน ยู 5 หุน", { handrail_grip: "u5" }),
      ad("ราวจับด้านบน กล่อง 1×2 นิ้ว", { handrail_grip: "box" }),
    ],
  },
  {
    prodId: "bar_slide", title: "ระแนงเลื่อน (ลูกฟูก)", kind: "slide",
    note: "บานเลื่อนทึบ ใส่ลูกฟูกแทนกระจก",
    base: { form: "ภายนอก", material: "อิสระ" },
    ...S4([200, 220, { p: 2 }], [300, 240, { p: 2 }], [400, 240, { p: 3, material: "ลากจูง" }], [480, 260, { p: 4, material: "เปิดคู่กลาง" }]),
    opts: [
      { g: "spec", name: "รางล่างแบบภายใน", detail: "แทนภายนอก", patch: { form: "ภายใน" } },
      CORR_H, CORR_D, MQ_SMALL, WRAP3, C_SAHARA, C_TEAK,
      { g: "auto", name: "ชุดออโต้บานเลื่อน Evecca", detail: "รวมสายพาน · รีโมท", patch: { addons: { slide_auto: { brand: "evecca" } } } },
    ],
  },
  {
    prodId: "roof_gable", title: "หลังคาจั่ว ไวนิล", kind: "plain", dims: ["กว้าง", "ยื่น"],
    note: "ในเว็บ: G3 หลังคา → ทรงหลังคา เลือก จั่ว สโลป 2 ทาง · ราคานี้ยังไม่รวมเสา",
    base: { material: "ไวนิล" },
    ...S4([300, 300], [400, 400], [500, 500], [600, 600]),
    hideSpec: ["roofglass"],
    opts: [
      ad("เสา 4×8 นิ้ว 4 ต้น", { roof_pole: { pole4: 4 } }),
      sp("spec", "ปลายหลังคา รางน้ำอลู", { roofend: "รางน้ำอลู" }, "แทนยื่นปลาย"),
      sp("spec", "ปลายหลังคา ปิดปลาย", { roofend: "ปิดปลาย" }, "แทนยื่นปลาย"),
      sp("spec", "แปคู่", { batten: "แปคู่" }, "แทนแปเดี่ยว"),
      { g: "mat", name: "ไวนิล สีเทา / สีน้ำตาล", detail: "ช่อง สีวัสดุมุง = สีเทา หรือ สีน้ำตาล", patch: { sheetColor: "สีเทา" } },
      mat("โพลีตัน", "โพลีตัน"), mat("เมทัลชีท EPS 1 นิ้ว PVC", "เมทัลชีท EPS 1 นิ้ว PVC"), mat("ชินโคร์ HC", "ชินโคร์ HC"),
      C_SAHARA,
    ],
  },
  {
    prodId: "roof_slide", title: "หลังคาเลื่อน ไวนิล", kind: "roof",
    note: "ในเว็บ: G3 หลังคา → ทรงหลังคา เลือก หลังคาเลื่อน · ราคานี้ยังไม่รวมมอเตอร์และเสา",
    base: { form: "เลื่อนยื่น", material: "ไวนิล" },
    ...S4([300, 300], [400, 300], [500, 400], [600, 500]),
    hideSpec: ["roofglass"],
    opts: [
      sp("spec", "มีส่วนติดตาย 100 ซม.", { fixw: "100" }, "ช่อง ส่วนติดตาย"),
      sp("spec", "แปคู่", { batten: "แปคู่" }, "แทนแปเดี่ยว"),
      ad("เสา 4×8 นิ้ว 2 ต้น", { roof_pole: { pole4: 2 } }),
      mat("โพลีตัน", "โพลีตัน"), mat("ชินโคร์ HC", "ชินโคร์ HC"),
      C_SAHARA,
      { g: "auto", name: "มอเตอร์หลังคาเลื่อน 300 กก.", patch: { addons: { slide_motor: { kw: "300", count: 1, sensor: false } } } },
      { g: "auto", name: "มอเตอร์หลังคาเลื่อน 1,500 กก.", detail: "ไม่รวมเซนเซอร์", patch: { addons: { slide_motor: { kw: "1500", count: 1, sensor: false } } } },
    ],
  },
  {
    prodId: "ceil_gypsum", title: "ฝ้ายิปซัม ฉาบเรียบ", kind: "plain", dims: ["กว้าง", "ยาว"],
    note: "ในเว็บ: ความยาวฝ้ากรอกที่ช่อง สูง",
    base: { form: "ไม่ใส่ฉนวน" },
    ...S4([300, 300], [400, 500], [500, 600], [600, 800]),
    opts: [
      { g: "spec", name: "ใส่ฉนวน rockwool 3 นิ้ว", patch: { form: 'ใส่ฉนวน rockwool 3"' } },
      sp("spec", "ไม่ทาสี", { ceilfinish: "ไม่ทาสี" }, "แทนทาสีขาว"),
      sp("spec", "ฝ้าเฉียงตามหลังคา", { ceilslope: "ฝ้าเฉียงตามหลังคา" }, "แทนฝ้าตรง"),
      sp("spec", "โครงอลูมิเนียม", { ceilframe: "อลูมิเนียม" }, "แทนเหล็กชุบซิงค์"),
    ],
  },
  {
    prodId: "wall_smartboard", title: "ผนังสมาร์ทบอร์ด 12 มม. 2 หน้า", kind: "plain",
    base: { form: 'ใส่ฉนวน 3"' },
    ...S4([200, 260], [300, 270], [400, 280], [600, 300]),
    hideSpec: ["wallpaintcolor", "wallpaintprice"],
    opts: [
      { g: "spec", name: "ไม่ใส่ฉนวน", patch: { form: "ไม่ใส่ฉนวน" } },
      sp("spec", "ไม่ทาสี", { wallpaint: "ไม่ทาสี" }, "แทนทาสีขาว"),
      sp("spec", "โครงอลูมิเนียม", { wallframe: "อลูมิเนียม" }, "แทนเหล็กชุบซิงค์"),
    ],
  },
  {
    prodId: "floor_wpc", title: "พื้นไม้เทียม WPC", kind: "plain", dims: ["กว้างพื้น", "ยาวพื้น"],
    note: "โครงเหล็กกล่อง 2×4 นิ้ว · รุ่นพื้น Entrée",
    base: { material: "Entrée" },
    ...S4([200, 300], [300, 400], [400, 500], [500, 600]),
    opts: [
      sp("spec", "สูงพื้น 10 ซม.", { wpcH: "10" }, "แทนสูง 30 ซม. (ไม่มีค่าขา)"),
      sp("spec", "ระยะตงซอย 40 ซม.", { wpcJoist: "40" }, "แทน 30 ซม."),
      sp("spec", "ไม่มีตงขวาง", { wpcCross: "0" }, "แทนระยะ 100 ซม."),
      sp("spec", "ไม่ปิดขอบ", { wpcEdgeW: "0", wpcEdgeL: "0" }, "แทนปิดขอบ 4 ด้าน"),
      mat("รุ่น DuraTECH+", "DuraTECH+"), mat("รุ่น DuraTECH+ Anti-Slip", "DuraTECH+ Anti-Slip"), mat("รุ่น DuraLIGHT+", "DuraLIGHT+"),
    ],
  },
  {
    prodId: "screen", title: "มุ้งเฟรมเล็ก", kind: "slide",
    note: "มุ้งบานเลื่อน ผ้าไฟเบอร์",
    base: { form: "อิสระ", material: "ไฟเบอร์" },
    ...S4([100, 100, { p: 2 }], [250, 240, { p: 2 }], [360, 240, { p: 3 }], [480, 260, { p: 4 }]),
    opts: [
      mat("ผ้าไนล่อน", "ไนล่อน"), mat("ผ้าสแตนเลส", "สแตนเลส"), mat("ผ้ากันแมว", "กันแมว"), mat("ผ้ากันหนู", "กันหนู"),
      ad("รื้อมุ้งเดิม", { screen_demo: "yes" }),
      C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "screen_big", title: "มุ้งเฟรมใหญ่", kind: "slide",
    note: "มุ้งบานเลื่อน ผ้าไฟเบอร์",
    base: { form: "อิสระ", material: "ไฟเบอร์" },
    ...S4([100, 100, { p: 2 }], [250, 240, { p: 2 }], [360, 240, { p: 3 }], [480, 260, { p: 4 }]),
    opts: [
      mat("ผ้าไนล่อน", "ไนล่อน"), mat("ผ้าสแตนเลส", "สแตนเลส"), mat("ผ้ากันแมว", "กันแมว"), mat("ผ้านิรภัยสแตน 304", "นิรภัยสแตน 304"),
      ad("รื้อมุ้งเดิม", { screen_demo: "yes" }),
      C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "zipscreen", title: "ม่านซิป (Zip Screen)", kind: "plain",
    note: "รุ่น = อัตโนมัติ (เว็บเลือกรุ่นตามขนาด) · ผ้า F05 5% · รวมมอเตอร์ + รีโมท 1 ตัว",
    base: { form: "อัตโนมัติ", material: "5" },
    ...S4([200, 200], [300, 240], [400, 300], [500, 300]),
    opts: [
      mat("ผ้า F00 ทึบ 99%", "0", "แทน F05 5%"), mat("ผ้า PET ใส", "PET", "แทน F05 5%"),
      ad("Smart Module (Wi-Fi / เสียง)", { zip_smart: "yes" }),
      ad("รีโมทเพิ่ม 1 ตัว", { zip_remote: 1 }),
      ad("ก้านดึงมือ 1 ชุด", { pullrod: 1 }, "สำรองไฟดับ"),
      ad("ไม่เอารีโมทในชุด", { zip_noremote: "yes" }),
    ],
  },
];

// ───────────────────────── ชุดที่ 4 (--batch 3) ─────────────────────────
// เจ้าของสั่ง 14 ธ.ค.69 "ทำ 22 ประเภทที่ทำได้เลย ส่งมา" — ประเภทที่เหลือและตัวสร้างใบคิดได้
//   ⚠ 2 ประเภท (ระแนงบานเกล็ดอลู bar_grid_z · ระแนงหมุนเปิด-ปิด bar_openclose) เว็บไม่มีราคาตั้งต้น ต้องกรอกราคาขายต่อ ตร.ม. เอง → ไม่มีอะไรให้ตรวจ (หมายเหตุไว้ที่หน้าปก)
const FRAME_ALU = sp("spec", "โครงอลูมิเนียม", { wallframe: "อลูมิเนียม" }, "แทนเหล็กชุบซิงค์");
const RN_FRAME = sp("spec", "รวมโครงดาม", { rnFrame: "รวมโครง" }, "แทนไม่รวมโครง");
const solidSlide = (prodId: string, title: string, pick: string): CaseDef => ({
  prodId, title, kind: "slide",
  note: `ในเว็บ: G1 บาน → บานโซลิด → ชนิดบาน เลือก ${pick} · บานเลื่อนทึบ ลูกฟูก 2 ทาง + เส้นคาดตาราง ไม่มีกระจก`,
  base: { form: "สลับ" },
  ...S4([160, 200, { p: 2 }], [240, 220, { p: 2 }], [360, 240, { p: 3, form: "อิสระ" }], [480, 260, { p: 4, form: "เปิดคู่กลาง" }]),
  opts: [
    LOWRAIL,
    sp("spec", "โซลิด 1 ชั้น", { solidLayer: "โซลิด 1 ชั้น" }, "ลูกฟูกฝั่งเดียว"),
    CORR_H, CORR_D,
    sp("spec", "เส้นคาดตาราง ฝั่งนอกฝั่งเดียว", { gridSide: "ฝั่งนอก" }, "แทน 2 ฝั่ง"),
    sp("spec", "เส้นคาดตาราง 3 แถบต่อบาน", { gridPat: "ระบุจำนวนแถบ", gridN: "3" }, "แทนคาดเต็มบาน"),
    MQ_SMALL, WRAP3, C_SAHARA, C_TEAK, SLIDE_EVECCA,
  ],
});
const ceilRanae = (prodId: string, title: string): CaseDef => ({
  prodId, title, kind: "plain", dims: ["กว้าง", "ยาว"],
  note: "ในเว็บ: ความยาวฝ้ากรอกที่ช่อง สูง",
  base: {},
  ...S4([200, 300], [300, 400], [400, 500], [600, 800]),
  opts: [RN_FRAME, C_SAHARA, C_TEAK],
});
const WALL4 = () => S4([200, 240], [300, 270], [400, 280], [600, 300]);

const CASES_C: CaseDef[] = [
  {
    prodId: "eseries", title: "บานเลื่อน E-series", kind: "slide",
    base: { form: "สลับ" },
    ...S4([160, 200, { p: 2 }], [250, 240, { p: 2 }], [360, 240, { p: 3, form: "อิสระ" }], [480, 260, { p: 4, form: "เปิดคู่กลาง" }]),
    opts: [LOWRAIL, GRID11, MQ_SMALL, MQ_BIG, WRAP3, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_LAMI44, SLIDE_EVECCA],
  },
  solidSlide("solid_slide_euro", "บานโซลิด เลื่อน ยูโร", "เลื่อน ยูโร"),
  solidSlide("solid_slide_sms", "บานโซลิด เลื่อน SMS", "เลื่อน SMS"),
  {
    prodId: "curve_fixed", title: "บานติดตายดัดโค้ง", kind: "fixed",
    note: "ราคารวมค่าดัดโค้งแล้ว",
    base: {},
    ...S4([100, 50, { p: 1 }], [150, 75, { p: 1 }], [200, 100, { p: 1 }], [300, 150, { p: 1 }]),
    opts: [GRID11, WRAP4, C_SAHARA, C_TEAK, G_CLEAR6, G_TEMP6, G_TEMP8],
  },
  {
    prodId: "curve_open", title: "บานเปิดดัดโค้ง", kind: "swing",
    note: "บานสั่งร้านอื่น · ราคาบานขึ้นตามความสูง (ไม่เกิน 2.4 / 2.6 / 2.7 / 2.8 ม.)",
    base: {},
    ...S4([90, 240, { p: 1 }], [100, 260, { p: 1 }], [180, 240, { p: 2 }], [200, 280, { p: 2 }]),
    opts: [GRID11, MQ_SMALL, WRAP3, CLOSER, DIGI_JR, C_SAHARA, C_TEAK, G_TEMP8, G_LAMI44],
  },
  {
    prodId: "fold_lift", title: "บานเฟี้ยมยก", kind: "plain",
    note: "บานเฟี้ยมพับยกขึ้นด้านบน",
    base: {},
    ...S4([150, 120, { p: 2 }], [200, 120, { p: 2 }], [300, 150, { p: 2 }], [400, 150, { p: 4 }]),
    opts: [
      GRID11, MQ_SMALL, WRAP4, C_SAHARA, C_TEAK, G_TEMP6,
      { g: "auto", name: "ชุดออโต้บานเฟี้ยมยก", detail: "เว็บเลือกมอเตอร์ตามน้ำหนักบาน", patch: { addons: { motor: "auto" } } },
      { g: "auto", name: "ชุดออโต้ + เซนเซอร์กันฝน", patch: { addons: { motor: "auto", rain_sensor: "yes" } } },
    ],
  },
  {
    prodId: "woodjamb", title: "บานเปิดครอบวงกบเมืองทอง", kind: "swing",
    note: "กล่องอลูครอบวงกบไม้เดิม · บานเดี่ยว: ช่อง รูปแบบ ไม่มีผลกับราคา",
    base: { form: "แม่ลูก" },
    ...S4([90, 200, { p: 1 }], [100, 220, { p: 1 }], [130, 210, { p: 2 }], [180, 240, { p: 2, form: "เท่ากัน" }]),
    hideSpec: ["motherw", "lock"],
    opts: [
      sp("spec", "ไม่มีธรณี", { sill: "ไม่มีธรณี" }),
      sp("spec", "กล่องอลู สีอบขาว", { boxcolor: "อบขาว" }, "แทนสีดำ"),
      sp("spec", "ตลับกุญแจ มัลติพ้อยล็อค", { locktype: "มัลติพ้อยล็อค" }, "แทนล็อคปกติ"),
      sp("spec", "มือจับ Cmech", { handle: "Cmech" }, "แทนคิงโบ ล็อค+กุญแจ"),
      sp("spec", "ไม่ใส่มือจับ", { handle: "ไม่ใส่" }),
      GRID11, MQ_SMALL, CLOSER, DIGI_JR, C_SAHARA, C_TEAK, G_TEMP6,
    ],
  },
  {
    prodId: "velora_auto", title: "สวิงออโต้ Velora", kind: "swing", colorFrom: "สีอบพิเศษ",
    note: "ราคารวมชุดมอเตอร์ + สแกนหน้า + ค่าส่ง 1 ครั้ง · สีตั้งต้นของรุ่นนี้ในเว็บ = สีอบพิเศษ",
    base: { color: "special" },
    ...S4([100, 220, { p: 1 }], [110, 240, { p: 1 }], [180, 220, { p: 2 }], [200, 260, { p: 2 }]),
    hideSpec: ["lock"],
    opts: [
      sp("spec", "ออปเสริม Touch Switch", { autoopt: "Touch Switch" }, "แทนสแกนหน้า"),
      sp("spec", "ไม่มีออปเสริม", { autoopt: "ไม่มี" }, "ไม่เอาสแกนหน้า"),
      GRID11, MQ_SMALL, WRAP3, colorOpt("white"), C_SAHARA, G_TEMP8,
    ],
    opts2: [
      sp("spec", "ออปเสริม Touch Switch", { autoopt: "Touch Switch" }, "แทนสแกนหน้า"),
      sp("spec", "ไม่มีออปเสริม", { autoopt: "ไม่มี" }, "ไม่เอาสแกนหน้า"),
      sp("spec", "ค่าส่งคิดต่อบาน", { ship: "ต่อบาน" }, "แทนครั้งเดียว"),
      GRID11, MQ_SMALL, WRAP3, colorOpt("white"), C_SAHARA, G_TEMP8,
    ],
  },
  {
    prodId: "ykk", title: "บานสำเร็จ YKK", kind: "plain", noPane: true,
    note: "1 ชุด · รุ่น Ventilation กับ Tostem Airflow คิดตามพื้นที่ · รุ่น Exhido ราคาเดียวต่อชุด ไม่ขึ้นกับขนาด",
    base: { material: "Ventilation" },
    ...S4([80, 200, { p: 1 }], [100, 220, { p: 1 }], [150, 220, { p: 1 }], [180, 240, { p: 1 }]),
    hideSpec: ["lock"],
    opts: [
      mat("รุ่น Tostem Airflow", "Tostem Airflow", "แทน Ventilation", "spec"),
      { ...mat("รุ่น Exhido Single เล็ก", "Exhido Single เล็ก", "บานเดี่ยว กว้างไม่เกิน 80 ซม.", "spec"), showTotal: true },
      { ...mat("รุ่น Exhido Single ใหญ่", "Exhido Single ใหญ่", "บานเดี่ยว กว้างไม่เกิน 110 ซม.", "spec"), showTotal: true },
      MQ_SMALL, WRAP3, CLOSER,
    ],
    opts2: [
      mat("รุ่น Tostem Airflow", "Tostem Airflow", "แทน Ventilation", "spec"),
      { ...mat("รุ่น Exhido Master & Slave", "Exhido Master & Slave", "บานแม่ลูก กว้างไม่เกิน 155 ซม.", "spec"), showTotal: true },
      { ...mat("รุ่น Exhido Double", "Exhido Double", "บานคู่", "spec"), showTotal: true },
      MQ_SMALL, WRAP3, CLOSER,
    ],
  },
  {
    prodId: "louver_slip", title: "ระแนงสลับ (คละกล่อง 2 แบบ)", kind: "plain",
    note: "ระแนงนอน สลับกล่อง A 3 ท่อน : กล่อง B 5 ท่อน",
    base: { form: "นอน" },
    ...S4([200, 100], [300, 150], [400, 200], [600, 240]),
    opts: [
      RN_FRAME,
      sp("spec", "ระยะห่าง 5 ซม.", { rnGap: "5" }, "แทน 2.5 ซม."),
      sp("spec", "กล่อง A เป็น 1×4 นิ้ว", { boxA: "1x4", showA: "10.16" }, "แทน 1.6×4 นิ้ว · โชว์หน้า 4 นิ้วเท่าเดิม"),
      sp("spec", "กล่อง B เป็น 1×1 นิ้ว", { boxB: "1x1", showB: "2.54" }, "แทน 1×1.6 นิ้ว · โชว์หน้า 1 นิ้ว"),
      MQ_SMALL, WRAP4, C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "louver_rotate", title: "ระแนงปรับหมุนได้", kind: "plain",
    note: "กล่อง 1×4 นิ้ว โชว์หน้า 4 นิ้ว · ราคารวมชุดมอเตอร์แล้ว",
    base: { form: "นอน" },
    ...S4([100, 150], [200, 240], [300, 240], [400, 300]),
    opts: [
      sp("spec", "ไม่เอาชุดมอเตอร์", { rnMotor: "ไม่เอา" }),
      { g: "spec", name: "ใบระแนงแนวตั้ง", detail: "แทนแนวนอน", patch: { form: "ตั้ง" } },
      MQ_SMALL, WRAP4, C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "alu_solid", title: "อลูทึบ (ไส้บาน)", kind: "plain", dims: ["กว้างไส้", "สูงไส้"], noPane: true,
    note: "ไส้บานอย่างเดียว 1 ชิ้น · ไม่มีโครงบาน ไม่มีค่าติดตั้ง",
    base: { material: "คอมโพสิต 3 มม." },
    ...S4([60, 100, { p: 1 }], [90, 200, { p: 1 }], [120, 240, { p: 1 }], [150, 300, { p: 1 }]),
    hideSpec: ["corrDeg", "gridColor"],
    opts: [
      mat("คอมโพสิต 4 มม.", "คอมโพสิต 4 มม."),
      mat("โซลิดชีท (อลูแผ่น) 3 มม.", "โซลิดชีท (อลูแผ่น) 3 มม."),
      mat("ลูกฟูก เล็ก วางตั้ง", "ลูกฟูก เล็ก", "มุมลูกฟูก 90 องศา"),
      { g: "mat", name: "ลูกฟูก เล็ก วางเฉียง 45 องศา", detail: "ช่อง มุมลูกฟูก = 45", patch: { material: "ลูกฟูก เล็ก", spec: { corrDeg: "45" } } },
      mat("ลูกฟูก กลาง วางตั้ง", "ลูกฟูก กลาง"),
      mat("ลูกฟูก ใหญ่ วางตั้ง", "ลูกฟูก ใหญ่"),
      sp("add", "เส้นคาดตาราง ยาวรวม 300 ซม.", { gridM: "3" }, "ช่อง เส้นคาดตาราง = 300 · สีอบขาว"),
    ],
  },
  {
    prodId: "wall_isowall", title: "ผนังไอโซวอล 100 มม.", kind: "plain",
    note: "ขายราคาเท่าผนังสมาร์ทบอร์ด (ใส่ฉนวน) ขนาดเดียวกัน · สูงเกิน 240 ซม. ใช้แผ่นยาว 3 ม.",
    base: {},
    ...WALL4(),
    opts: [],
  },
  {
    prodId: "wall_corrugated", title: "ผนังอลูลูกฟูก (รวมโครง)", kind: "plain",
    base: {},
    ...WALL4(),
    opts: [FRAME_ALU, C_SAHARA, C_TEAK],
  },
  {
    prodId: "wall_composite", title: "ผนังคอมโพสิต (รวมโครง)", kind: "plain",
    base: { form: "คอมโพสิต 3มม." },
    ...WALL4(),
    opts: [
      { g: "spec", name: "คอมโพสิต 4 มม.", detail: "แทน 3 มม.", patch: { form: "คอมโพสิต 4มม." } },
      FRAME_ALU, C_SAHARA, C_TEAK,
    ],
  },
  {
    prodId: "wall_roofsheet", title: "ผนังแผ่นหลังคา (รวมโครง)", kind: "plain",
    base: { material: "โพลีตัน" },
    ...WALL4(),
    opts: [
      FRAME_ALU,
      mat("ไวนิล", "ไวนิล"), mat("ดีไลท์", "ดีไลท์"), mat("ชินโคร์ Shade 4 มม.", "ชินโคร์ Shade 4มม"), mat("ชินโคร์ HC", "ชินโคร์ HC"),
      mat("ชินโคร์ Grand 10 มม.", "ชินโคร์ Grand 10มม"), mat("เมทัลชีท EPS 1 นิ้ว PVC", "เมทัลชีท EPS 1 นิ้ว PVC"), mat("เมทัลชีท EPS 2 นิ้ว PVC", "เมทัลชีท EPS 2 นิ้ว PVC"),
    ],
  },
  ceilRanae("ceil_ranae_1x5", "ฝ้าระแนงอลู 1×5 ซม. (โชว์ 1 เว้น 5)"),
  ceilRanae("ceil_ranae_16_5", "ฝ้าระแนงอลู 1.6 นิ้ว (โชว์ 1 นิ้ว เว้น 5)"),
  ceilRanae("ceil_ranae_16_2", "ฝ้าระแนงอลู 1.6 นิ้ว (โชว์ 1 นิ้ว เว้น 2)"),
  {
    prodId: "ceil_wood", title: "ฝ้าไม้เทียม / ฝ้าอลู", kind: "plain", dims: ["กว้าง", "ยาว"],
    note: "ในเว็บ: ความยาวฝ้ากรอกที่ช่อง สูง",
    base: { material: "ไม้ทิพย์|สีพื้น" },
    ...S4([200, 300], [300, 400], [400, 500], [600, 800]),
    opts: [
      mat("ไม้ทิพย์ ลายไม้", "ไม้ทิพย์|ลายไม้"), mat("fameline สีมาตรฐาน", "fameline|สีมาตรฐาน"),
      mat("HIGO C19 (งานใน)", "HIGO|C19 (ใน)"), mat("HIGO P155 (งานนอก)", "HIGO|P155 (นอก)"),
      mat("remood Entree เรียบ", "remood|Entree เรียบ"), mat("remood Duratech+ เรียบ 13", "remood|Duratech+ เรียบ13"),
      mat("remood LIGHT+ เรียบ 12", "remood|LIGHT+ เรียบ12"), mat("remood Duralight+ เรียบ 15", "remood|Duralight+ เรียบ15"),
    ],
  },
];

// หน้าที่จะพิมพ์: ชุด 1/2 = รายการเดิม 1 หน้า/รายการ · ชุด 3/4 = ประเภทละ 2 หน้า (เล็ก·กลาง แล้วต่อด้วย ใหญ่·ใหญ่มาก)
const CASES4: CaseDef[] = BATCH === 3 ? CASES_C : CASES_B;
const RUN: CaseDef[] = MULTI
  ? CASES4.flatMap((c, i) => [{ ...c, no: i + 1, part: 1 as const }, { ...c, no: i + 1, part: 2 as const, sizes: c.sizes2, opts: c.opts2 ?? c.opts }])
  : CASES;
if (SET === 2 && !MULTI) for (const c of CASES) c.sizes = c.sizes2;

// ───────────────────────── คิดราคา ─────────────────────────
const patchOf = (o: OptDef | undefined, p: number): Patch => (!o ? {} : typeof o.patch === "function" ? o.patch(p) : o.patch);
const inputOf = (c: CaseDef, s: SizeDef, o?: OptDef): WebInput => {
  const bs = merge(c.base, s.patch);
  const p = Number((bs as any).p ?? prodOf(c.prodId).defaults?.p ?? 1) || 1;
  return { prodId: c.prodId, ...(merge(bs, patchOf(o, p)) as any) };
};
const priceOf = (inp: WebInput) => { const r = webPrice(pb, inp); if (r.error) throw new Error(inp.prodId + ": " + r.error); return r; };

const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const n2 = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
const esc = (s: any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const isRoof = (prod: any) => !!(prod.roofShape || prod.spanMeters);
const hasPanes = (prod: any) => (prod.maxP ?? 1) > 1 || (prod.defaults?.p ?? 1) > 1;

/** ระแนง: จำนวนใบ + ระยะเว้นจริง — สูตรเดียวกับที่เว็บนับใบ (NLEAF1 ใน products.mjs) */
function louverLayout(f: any) {
  const face = Number(f.spec.rnFace) || 4.5, gap = Math.max(1, Number(f.spec.rnGap) || 5);
  const vertical = f.form === "ตั้ง";
  const spread = vertical ? f.w : f.h, leafLen = vertical ? f.h : f.w;
  const n = Math.max(Math.floor((spread - gap) / (face + gap)) + 1, 2);
  const gapReal = (spread - n * face) / (n - 1);
  return { face, gap, vertical, spread, leafLen, n, gapReal };
}

// ── สเปค แบบสั้น: ป้ายสั้น + ค่า (ตัดวงเล็บอธิบาย/รหัสโปรไฟล์ออก) · ค่าที่แปลว่า "ไม่มี" แยกไปรวมบรรทัดเดียว ──
type Item = { k: string; v: string };
const NONE = /^(ไม่มี|ไม่ใส่|ไม่เสริม\S*|ไม่เลือก.*|ไม่|0|-|—)$/;
const shortLabel = (s: string) => String(s).replace(/\s*\([^)]*\)/g, "").replace(/\s{2,}/g, " ").trim();
const shortVal = (s: string) => String(s).replace(/\s*·\s*[\d,]+$/, "").replace(/″/g, " นิ้ว")
  .replace(/\s*\((?:\+|[A-Z]{1,4}-?\d)[^)]*\)/g, "").replace(/\s{2,}/g, " ").trim();

/** สเปคของ 1 ขนาด — ไล่ตามช่องที่มีบนหน้าเว็บ (ไม่รวม กว้าง/สูง/จำนวนบาน ที่อยู่บนการ์ดขนาดแล้ว) */
function specItems(c: CaseDef, r: any, handleMatters: boolean): Item[] {
  const f = r.__input, prod = f.prod, out: Item[] = [];
  if (prod.forms?.length && !(prod.forms.length === 1 && f.form === "มาตรฐาน")) out.push({ k: c.kind === "louver" ? "แนวระแนง" : isRoof(prod) ? "ทรงหลังคา" : "รูปแบบ", v: c.kind === "louver" ? (f.form === "ตั้ง" ? "ตั้ง (ใบแนวตั้ง)" : "นอน (ใบแนวนอน)") : f.form });
  if (!prod.noAluColor) out.push({ k: isRoof(prod) ? "สีโครงอลู" : "สีอลู", v: resolveAluColor(f.color).label });
  if (prod.defGlass) out.push({ k: "กระจก", v: glassDisplayName(f.glassType) });
  if (prod.materials) out.push({ k: shortLabel(prod.materialLabel || "วัสดุ"), v: shortVal(String(prod.materialLabels?.[f.material] ?? f.material)).split("|").join(" · ") });
  if (f.sheetColor) out.push({ k: "สีวัสดุมุง", v: f.sheetColor });
  for (const o of prod.specOpts ?? []) {
    if ((c.hideSpec || []).includes(o.key)) continue;
    const isAlt = typeof o.label === "string" && o.label.startsWith("[สลับ]");
    if (isAlt && f.spec.gslat !== "ระแนงสลับ") continue;
    if (o.showIf && f.spec[o.showIf.key] !== o.showIf.val) continue;
    const v = f.spec[o.key];
    if (v == null || v === "" || v === "—") continue;
    let lb = shortLabel(String(o.label).replace(/^\[สลับ\]\s*/, ""));
    let vt = shortVal(o.labels?.[v] ?? v);
    if (c.kind === "louver") {
      if (o.key === "gslat") continue;
      if (o.key === "rnBox") { lb = "ใบระแนง"; vt = "กล่อง " + vt; }
      if (o.key === "rnFace") lb = "โชว์หน้า";
      if (o.key === "rnGap") { lb = "เว้นห่าง"; vt = v + " ซม."; }
      if (o.key === "panelform") lb = "ทำเป็น";
      if (o.key === "rnFrame") lb = "โครงดาม";
    }
    if (o.key === "roofdrop") { lb = "ตกสโลป"; vt = v + " ซม."; }
    if (o.key === "fixw") lb = "ส่วนติดตาย";
    if (o.unitM) vt = Number(v) > 0 ? n0(Number(v) * 100) + " ซม." : "ไม่มี";
    else if (o.type === "number" && String(o.label).includes("(ซม.")) vt = v + " ซม.";   // ช่องตัวเลขที่ป้ายบอกหน่วย ซม. (สูงสัน · ประตู · ช่องปูน · สูงพื้น)
    out.push({ k: lb, v: vt });
  }
  if (c.kind === "louver") { const L = louverLayout(f); out.push({ k: "จำนวนใบ", v: `${L.n} ใบ (เว้นจริง ${n2(L.gapReal)} ซม.)` }); }
  if (handleMatters) for (const h of HANDLE_FIELDS) out.push({ k: shortLabel(h.label), v: String(f.cut[h.key] ?? "") });
  return out;
}

type Built = {
  c: CaseDef; prod: any;
  sz: { tag: string; r: any; items: Item[] }[];
  opts: { o: OptDef; cells: { total: number; diff: number; warn: string }[] }[];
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
  const sz = c.sizes.map((s) => { const r = priceOf(inputOf(c, s)); return { tag: s.tag, r, items: specItems(c, r, handleMatters) }; });
  // เรียงตามกลุ่ม (ลำดับในกลุ่มคงเดิม)
  const sorted = [...c.opts].sort((a, b) => GRP_ORDER.indexOf(a.g) - GRP_ORDER.indexOf(b.g));
  const opts = sorted.map((o) => ({
    o,
    cells: c.sizes.map((s, i) => {
      const r = priceOf(inputOf(c, s, o));
      const warn = (r.lines || []).filter((l: any) => l.cat === "warn").map((l: any) => String(l.name || l.label || "")).join(" ");
      return { total: r.sell.withInstall, diff: r.sell.withInstall - sz[i].r.sell.withInstall, warn };
    }),
  }));
  return { c, prod, sz, opts };
}

const built = RUN.map(build);

if (DEBUG) {
  for (const b of built) {
    console.log(`\n══ ${b.c.title} (${b.c.prodId}) ══`);
    b.sz.forEach((s) => console.log(`  [${s.tag}] ${s.r.__input.w}×${s.r.__input.h} p${s.r.__input.p} · ${s.items.map((x) => x.k + "=" + x.v).join(" · ")}\n     → ${n0(s.r.sell.withInstall)}`));
    for (const x of b.opts) console.log("   +", (GRP_LABEL[x.o.g].slice(0, 10) + " | " + x.o.name).padEnd(62), x.cells.map((cc) => (cc.diff >= 0 ? "+" : "") + n0(cc.diff) + " → " + n0(cc.total) + (cc.warn ? " ⚠" + cc.warn.slice(0, 60) : "")).join("   |   "));
  }
}
// --json = ตัวเลขทุกช่อง + ค่าที่ต้องกรอกในเว็บ (ไว้กดเทียบกับเว็บจริง)
if (arg("--json")) {
  const dump = built.map((b) => ({
    prodId: b.c.prodId, title: b.c.title, name: b.prod.name,
    sizes: b.c.sizes.map((s, i) => {
      const inp = inputOf(b.c, s), f = b.sz[i].r.__input;
      return { tag: s.tag, w: f.w, h: f.h, p: f.p, form: f.form, color: f.color, glassType: f.glassType, material: f.material, spec: inp.spec || {}, base: b.sz[i].r.sell.withInstall,
        opts: b.opts.map((x) => ({ name: x.o.name, g: x.o.g, patch: patchOf(x.o, f.p), total: x.cells[i].total, diff: x.cells[i].diff })) };
    }),
  }));
  fs.writeFileSync(arg("--json")!, JSON.stringify(dump, null, 1));
}

// --items = ทุกราคาในใบ เป็น "ข้อในใบเสนอ + สูตร" แบบที่หน้าคิดราคาเก็บ → เอาไปโหลดเข้าเว็บจริง (?restore=1) กด ✏️ ทีละข้อ แล้วอ่านราคาบนจอมาเทียบ
//   (ตรวจว่าเว็บจริง + ราคาสโตร์สด ได้เลขเดียวกับใบ — เจ้าของสั่ง 1 ธ.ค.69 "เช็คราคาเว็บดี ๆ")
if (arg("--items")) {
  const recipeOf = (inp: WebInput) => {
    const f = fullInput(inp);
    const dp = (pb?.PROFIT ?? {})[f.prod.id] ?? (pb?.PROFIT ?? {}).__default ?? { mat: 100, prod: 100, inst: 200 };
    return { v: 1, kind: "std", prodId: f.prodId, group: f.prod.group, w: String(f.w), h: String(f.h), p: String(f.p), form: f.form ?? "", color: f.color, glassType: f.glassType, material: f.material,
      spec: f.spec, addons: f.addons, motorSell: "", motorPct: "", fixedPanes: f.fixedPanes, profit: String(dp.mat), profitProd: String(dp.prod), profitInst: String(dp.inst), profitManual: false, profitEdit: null,
      laborMode: "all", useSel: "auto", sillSel: "", cutSel: f.cut, kindOpts: {}, faceColorCode: "", depth: "", shelves: "", sheetColor: f.sheetColor, roofSegs: [], subs: [] };
  };
  const items: any[] = [];
  for (const b of built) b.c.sizes.forEach((s, i) => {
    const push = (label: string, inp: WebInput, expect: number) => items.push({ label, expect,
      item: { key: items.length + 1, name: label, qty: 1, perUnit: expect, cost: 0, prodId: b.c.prodId, groupLabel: "", recipe: recipeOf(inp) } });
    push(`${b.c.title} | ${s.tag} | ราคาพื้นฐาน`, inputOf(b.c, s), b.sz[i].r.sell.withInstall);
    for (const x of b.opts) push(`${b.c.title} | ${s.tag} | ${x.o.name}`, inputOf(b.c, s, x.o), x.cells[i].total);
  });
  fs.writeFileSync(arg("--items")!, JSON.stringify(items));
  console.log("items", items.length);
}

// ───────────────────────── รูปประกอบ ─────────────────────────
const svgLine = (x1: number, y1: number, x2: number, y2: number, cls = "ln") => `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" class="${cls}"/>`;

/** ภาพร่างบอกด้านกว้าง/สูง (กันสาด = มองจากด้านบน) */
function sketch(c: CaseDef, r: any): string {
  const roof = c.kind === "roof";
  const f = r.__input, BW = 42, BH = roof ? 26 : 34;
  const s = Math.min(BW / f.w, BH / f.h), rw = Math.max(8, f.w * s), rh = Math.max(8, f.h * s);
  const x0 = 5 + (BW - rw) / 2, y0 = (roof ? 9 : 3) + (BH - rh) / 2;
  const L = svgLine;
  let inner = "";
  const p = Math.max(1, f.p || 1), pw = rw / p;
  if (roof) {
    // มองจากด้านบน: ผนังบ้านอยู่ด้านบนของรูป · หลังคายื่นลงมา
    inner += `<rect x="${x0 - 3}" y="${y0 - 2.6}" width="${rw + 6}" height="2.6" class="wall"/><text x="${x0 + rw / 2}" y="${y0 - 3.8}" class="d c">ผนังบ้าน</text>`;
    inner += `<rect x="${x0}" y="${y0}" width="${rw}" height="${rh}" class="box"/>`;
    const nl = Math.max(2, Math.min(9, Math.round(rw / 5)));
    for (let i = 1; i < nl; i++) inner += L(x0 + (rw * i) / nl, y0, x0 + (rw * i) / nl, y0 + rh, "thin");
    inner += `<rect x="${x0 + rw / 2 - 11}" y="${y0 + rh / 2 - 2.6}" width="22" height="4.6" fill="#fff"/><text x="${x0 + rw / 2}" y="${y0 + rh / 2 + 1}" class="t c">มองจากด้านบน</text>`;
    inner += `<text x="${x0 + rw / 2}" y="${y0 + rh + 4.6}" class="d c">กว้าง ${n2(f.w / 100)} ม.</text>`;
    inner += `<text x="${x0 + rw + 3.4}" y="${y0 + rh / 2}" class="d c" transform="rotate(90 ${x0 + rw + 3.4} ${y0 + rh / 2})">ยื่น ${n2(f.h / 100)} ม.</text>`;
    return `<svg viewBox="0 0 58 46" class="sk">${inner}</svg>`;
  }
  inner += `<rect x="${x0}" y="${y0}" width="${rw}" height="${rh}" class="box"/>`;
  if (c.kind === "plain") {
    // กรอบเปล่า — ไม่วาดบาน
  } else if (c.kind === "louver") {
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
      // เปิดคู่กลาง = เปิดจากกลางออกสองข้าง (ครึ่งซ้ายเลื่อนไปซ้าย · ครึ่งขวาเลื่อนไปขวา)
      if (c.kind === "slide") inner += `<text x="${cx}" y="${cy + 1.2}" class="arw c">${f.form === "เปิดคู่กลาง" ? (i < p / 2 ? "←" : "→") : "↔"}</text>`;
      if (c.kind === "swing") inner += (i % 2 === 0 ? L(px + pw - 1, y0 + 1, px + 1, cy, "dash") + L(px + 1, cy, px + pw - 1, y0 + rh - 1, "dash") : L(px + 1, y0 + 1, px + pw - 1, cy, "dash") + L(px + pw - 1, cy, px + 1, y0 + rh - 1, "dash"));
      if (c.kind === "awning") inner += f.form === "เปิดข้าง"
        ? L(px + pw - 1, y0 + 1, px + 1, cy, "dash") + L(px + 1, cy, px + pw - 1, y0 + rh - 1, "dash")
        : L(px + 1, y0 + rh - 1, cx, y0 + 1, "dash") + L(cx, y0 + 1, px + pw - 1, y0 + rh - 1, "dash");
      if (c.kind === "fold") inner += L(px + 1, y0 + 1, px + pw - 1, y0 + rh - 1, "dash");
    }
  }
  const [dw, dh] = c.dims ?? ["กว้าง", "สูง"];
  const dv = (v: number) => (isRoof(f.prod) ? n2(v / 100) + " ม." : n0(v) + " ซม.");
  inner += `<text x="${x0 + rw / 2}" y="${y0 + rh + 4.6}" class="d c">${dw} ${dv(f.w)}</text>`;
  inner += `<text x="${x0 + rw + 3.4}" y="${y0 + rh / 2}" class="d c" transform="rotate(90 ${x0 + rw + 3.4} ${y0 + rh / 2})">${dh} ${dv(f.h)}</text>`;
  return `<svg viewBox="0 0 58 46" class="sk">${inner}</svg>`;
}

/** รูปคาดตาราง "ต่อ 1 บาน" — ให้เห็นว่าราคานี้คือดีไซน์ไหน */
function gridIcon(g: { nh: number; nv: number }): string {
  const x = 1, y = 1, w = 11, h = 13;
  let s = `<rect x="${x}" y="${y}" width="${w}" height="${h}" class="gb"/>`;
  for (let i = 1; i <= g.nh; i++) s += svgLine(x, y + (h * i) / (g.nh + 1), x + w, y + (h * i) / (g.nh + 1), "gl");
  for (let i = 1; i <= g.nv; i++) s += svgLine(x + (w * i) / (g.nv + 1), y, x + (w * i) / (g.nv + 1), y + h, "gl");
  return `<svg viewBox="0 0 13 15" class="gi">${s}</svg>`;
}

// ───────────────────────── HTML ─────────────────────────
const TOTAL_PG = built.length + 1;
const N_TYPES = MULTI ? CASES4.length : built.length;
const pgHead = (n: number) => `<div class="ph"><div class="pt">ใบตรวจราคาขาย · คิดราคา 4.0 <span class="set">${SET_TXT}</span></div>
  <div class="who">ผู้ตรวจ ............................ วันที่ ................ <span class="pn">หน้า ${n}/${TOTAL_PG}</span></div></div>`;

const sizeTxt = (r: any, c?: CaseDef) => { const f = r.__input; return isRoof(f.prod) ? `กว้าง ${n2(f.w / 100)} × ยื่น ${n2(f.h / 100)} ม.` : c?.dims ? `${c.dims[0]} ${n0(f.w)} × ${c.dims[1]} ${n0(f.h)} ซม.` : `${n0(f.w)} × ${n0(f.h)} ซม.`; };
const paneTxt = (r: any, c?: CaseDef) => { const f = r.__input; return hasPanes(f.prod) && !c?.noPane ? `${f.p} บาน` : ""; };
const perSqm = (r: any) => { const f = r.__input, a = (f.w * f.h) / 10000; return a > 0 ? `${n2(a)} ตร.ม. · ${n0(r.sell.withInstall / a)} บาท/ตร.ม.` : ""; };

function casePage(b: Built, idx: number): string {
  const { c, prod, sz } = b;
  // สเปคที่เหมือนกันทั้ง 2 ขนาด → ช่องสั้น ๆ ก้อนเดียว · ที่ต่างกัน → เขียนบนการ์ดขนาด
  const keys: string[] = [];
  for (const s of sz) for (const it of s.items) if (!keys.includes(it.k)) keys.push(it.k);
  const val = (i: number, k: string) => sz[i].items.find((x) => x.k === k)?.v ?? "";
  const common = keys.filter((k) => val(0, k) === val(1, k));
  const diffKeys = keys.filter((k) => val(0, k) !== val(1, k));
  const yes = common.filter((k) => !NONE.test(val(0, k))), no = common.filter((k) => NONE.test(val(0, k)));
  const cells = yes.map((k) => `<div class="cell"><span class="ck">${esc(k)}</span><span class="cv">${esc(val(0, k))}</span></div>`).join("");

  const card = (i: number) => {
    const r = sz[i].r, extra = diffKeys.map((k) => [k, val(i, k)]).filter(([, v]) => v && !NONE.test(v)).map(([k, v]) => (c.labelDiff ? k + " " + v : v));
    return `<div class="card s${i}">
      <div class="ct">ขนาด${esc(sz[i].tag)}</div>
      <div class="cb"><div class="csk">${sketch(c, r)}</div>
        <div class="ci">
          <div class="csz">${esc(sizeTxt(r, c))}${paneTxt(r, c) ? ` <span>· ${esc(paneTxt(r, c))}</span>` : ""}</div>
          ${extra.length ? `<div class="cdf">${esc(extra.join(" · "))}</div>` : ""}
          <div class="cpr"><b>${n0(r.sell.withInstall)}</b> บาท</div>
          <div class="cpm">${esc(perSqm(r))}</div>
        </div></div>
      <div class="cchk"><span class="bx"></span> ตรง <span class="bx sp"></span> ไม่ตรง → ใช้จริง <span class="dots"></span> บาท</div>
    </div>`;
  };

  const diffTxt = (d: number) => (d === 0 ? `<span class="zero">ไม่บวก</span>` : (d > 0 ? "+" : "−") + n0(Math.abs(d)));
  let lastG: Grp | null = null, no_ = 0;
  const optTr = b.opts.map((x) => {
    let head = "";
    if (x.o.g !== lastG) { lastG = x.o.g; head = `<tr class="grp"><td colspan="6">${esc(x.o.g === "mat" && !isRoof(prod) ? "เปลี่ยนวัสดุ / รุ่น" : x.o.g === "color" && c.colorFrom ? `เปลี่ยนสีอลู (จาก${c.colorFrom})` : GRP_LABEL[x.o.g])}</td></tr>`; }
    no_++;
    const warn = [...new Set(x.cells.map((cc) => cc.warn).filter(Boolean))].join(" · ").replace(/⚠️?\s*/g, "");
    const tot = (i: number) => (x.o.showTotal ? `<div class="tt">รวม ${n0(x.cells[i].total)}</div>` : "");
    return `${head}<tr><td class="c no">${no_}</td>
    <td class="on"><div class="onw">${x.o.grid ? gridIcon(x.o.grid) : ""}<div>${esc(x.o.name)}${x.o.detail ? `<div class="od">${esc(x.o.detail)}</div>` : ""}${warn ? `<div class="ow">${esc(warn.slice(0, 90))}</div>` : ""}</div></div></td>
    <td class="n s0 df">${diffTxt(x.cells[0].diff)}${tot(0)}</td><td class="n s1 df">${diffTxt(x.cells[1].diff)}${tot(1)}</td>
    <td class="c tick"><span class="bx"></span></td><td class="wr"></td></tr>`;
  }).join("");

  return `<section class="pg"><div class="in">${pgHead(idx + 2)}
  <div class="jh"><span class="jn">${c.no ?? idx + 1}</span><h2>${esc(c.title)}${c.part ? ` <span class="part">${c.part === 1 ? "ขนาดเล็ก · กลาง" : "ขนาดใหญ่ · ใหญ่มาก"}</span>` : ""}</h2>
    <span class="path">ในเว็บ: ${esc(GROUP_LABEL[prod.group] || "")} → ${esc(prod.name)}</span></div>
  ${c.note ? `<p class="note">${esc(c.note)}</p>` : ""}

  <div class="cards">${card(0)}${card(1)}</div>

  <div class="sec">สเปคที่ใช้คิด <small>เหมือนกันทั้ง 2 ขนาด</small></div>
  <div class="cells">${cells}</div>
  ${no.length ? `<div class="none"><b>ไม่มี:</b> ${esc(no.join(" · "))} · ของเสริม</div>` : `<div class="none"><b>ไม่มี:</b> ของเสริม</div>`}

  <div class="sec">ออปชั่น <small>ราคาที่บวกเพิ่มจากราคาข้างบน เมื่อเลือกอย่างนั้นอย่างเดียว (บาท)</small></div>
  ${b.opts.length ? `<table class="opt"><colgroup><col class="c1"><col><col class="cs"><col class="cs"><col class="c5"><col class="c6"></colgroup>
    <thead><tr><th class="c">#</th><th>ออปชั่น</th><th class="n s0">ขนาด${esc(sz[0].tag)}</th><th class="n s1">ขนาด${esc(sz[1].tag)}</th><th class="c">ตรง</th><th>ไม่ตรง → ราคาที่ใช้จริง</th></tr></thead>
    <tbody>${optTr}</tbody></table>` : `<p class="noopt">รุ่นนี้ไม่มีออปชั่นที่ทำให้ราคาเปลี่ยน — ตรวจแค่ราคาตามขนาดข้างบน</p>`}
  <div class="memo">หมายเหตุ <span class="dots long"></span></div>
</div></section>`;
}

/** หน้าปกชุด 3: 1 แถว = 1 ประเภท · 4 ขนาดเรียงซ้ายไปขวา */
function coverPage4(): string {
  const cell = (b: Built, i: number) => `<td class="s${i} c4"><div class="c4z">${esc(sizeTxt(b.sz[i].r, b.c))}${paneTxt(b.sz[i].r, b.c) ? " · " + esc(paneTxt(b.sz[i].r, b.c)) : ""}</div><b>${n0(b.sz[i].r.sell.withInstall)}</b></td>`;
  const rows = CASES4.map((c, i) => { const a = built[i * 2], b = built[i * 2 + 1];
    return `<tr><td class="c">${i + 1}</td><td><b>${esc(c.title)}</b></td>${cell(a, 0)}${cell(a, 1)}${cell(b, 0)}${cell(b, 1)}<td class="c">${i * 2 + 2}–${i * 2 + 3}</td></tr>`; }).join("");
  return `<section class="pg cover"><div class="in">${pgHead(1)}
  <h1>ใบตรวจราคาขาย เว็บคิดราคา 4.0</h1>
  <p class="lead">ชุดที่ ${SET_NO} · ${N_TYPES} ประเภท${BATCH === 3 ? "ที่เหลือ" : "ใหม่"} ประเภทละ 4 ขนาด (เล็ก · กลาง · ใหญ่ · ใหญ่มาก) · ราคาจากเว็บ ณ วันที่ ${esc(DATE)}</p>
  <div class="how">
    <div class="step"><span class="sn">1</span><div><b>ดูขนาดกับสเปค</b> แล้วเทียบ "ราคาเว็บ" กับราคาที่ใช้ขายจริง</div></div>
    <div class="step"><span class="sn">2</span><div><b>ติ๊ก ตรง หรือ ไม่ตรง</b> ถ้าไม่ตรง เขียนราคาที่ใช้จริงลงไป</div></div>
    <div class="step"><span class="sn">3</span><div><b>ออปชั่น</b> คือราคาที่บวกเพิ่มเมื่อเลือกอย่างนั้นอย่างเดียว ตรวจแบบเดียวกัน</div></div>
  </div>
  <p class="rule">ทุกราคา = ราคาขายรวมค่าติดตั้ง · ยังไม่รวม VAT · 1 ชุด · สีอลูอบขาว${CASES4.some((c) => c.colorFrom) ? " (ยกเว้นรุ่นที่เขียนไว้ว่าสีตั้งต้นเป็นสีอื่น)" : ""} · ประเภทละ 2 หน้า (เล็ก · กลาง แล้วต่อด้วย ใหญ่ · ใหญ่มาก)</p>
  <table class="sumt s4"><colgroup><col class="c1"><col><col class="c4w"><col class="c4w"><col class="c4w"><col class="c4w"><col class="co"></colgroup>
    <thead><tr><th class="c">#</th><th>รายการ</th><th class="s0">เล็ก</th><th class="s1">กลาง</th><th class="s0">ใหญ่</th><th class="s1">ใหญ่มาก</th><th class="c">หน้า</th></tr></thead>
    <tbody>${rows}</tbody></table>
  ${BATCH === 3 ? `<p class="nop"><b>ไม่อยู่ในใบนี้ 2 ประเภท:</b> ระแนงบานเกล็ดอลู · ระแนงหมุนเปิด-ปิด — เว็บยังไม่มีราคาตั้งต้น ต้องกรอกราคาขายต่อ ตร.ม. เอง จึงไม่มีราคาให้ตรวจ</p>` : ""}
</div></section>`;
}

function coverPage(): string {
  if (MULTI) return coverPage4();
  const rows = built.map((b, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(b.c.title)}</b></td>
    <td class="s0">${esc(sizeTxt(b.sz[0].r))}${paneTxt(b.sz[0].r) ? " · " + esc(paneTxt(b.sz[0].r)) : ""}</td><td class="n s0"><b>${n0(b.sz[0].r.sell.withInstall)}</b></td>
    <td class="s1">${esc(sizeTxt(b.sz[1].r))}${paneTxt(b.sz[1].r) ? " · " + esc(paneTxt(b.sz[1].r)) : ""}</td><td class="n s1"><b>${n0(b.sz[1].r.sell.withInstall)}</b></td>
    <td class="c">${i + 2}</td></tr>`).join("");
  return `<section class="pg cover"><div class="in">${pgHead(1)}
  <h1>ใบตรวจราคาขาย เว็บคิดราคา 4.0</h1>
  <p class="lead">${SET === 2 ? "ชุดที่ 2 · 10 รายการเดิม ขนาดใหญ่ขึ้นอีก 2 ขนาด (ต่อจากชุดที่ 1 เล็ก · กลาง)" : "ชุดที่ 1 · 10 รายการที่ใช้บ่อย"} · ราคาจากเว็บ ณ วันที่ ${esc(DATE)}</p>
  <div class="how">
    <div class="step"><span class="sn">1</span><div><b>ดูขนาดกับสเปค</b> แล้วเทียบ "ราคาเว็บ" กับราคาที่ใช้ขายจริง</div></div>
    <div class="step"><span class="sn">2</span><div><b>ติ๊ก ตรง หรือ ไม่ตรง</b> ถ้าไม่ตรง เขียนราคาที่ใช้จริงลงไป</div></div>
    <div class="step"><span class="sn">3</span><div><b>ออปชั่น</b> คือราคาที่บวกเพิ่มเมื่อเลือกอย่างนั้นอย่างเดียว ตรวจแบบเดียวกัน</div></div>
  </div>
  <p class="rule">ทุกราคา = ราคาขายรวมค่าติดตั้ง · ยังไม่รวม VAT · 1 ชุด · สีอลูอบขาว</p>
  <table class="sumt"><colgroup><col class="c1"><col><col class="cz"><col class="cp"><col class="cz"><col class="cp"><col class="co"></colgroup>
    <thead><tr><th class="c">#</th><th>รายการ</th><th class="s0">ขนาด${esc(built[0].sz[0].tag)}</th><th class="n s0">ราคาเว็บ</th><th class="s1">ขนาด${esc(built[0].sz[1].tag)}</th><th class="n s1">ราคาเว็บ</th><th class="c">หน้า</th></tr></thead>
    <tbody>${rows}</tbody></table>
</div></section>`;
}

const css = `
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { color: #111827; background: #fff; font: 10pt/1.3 "Leelawadee UI", "Tahoma", sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.pg { width: 210mm; height: 297mm; padding: 9mm 11mm 8mm; page-break-after: always; break-after: page; overflow: hidden; position: relative; }
.pg:last-child { page-break-after: auto; break-after: auto; }
.ph { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1.4pt solid #111827; padding-bottom: 1.2mm; margin-bottom: 4mm; font-size: 8.4pt; color: #374151; }
.pt { font-weight: 700; color: #111827; } .set { font-weight: 400; color: #4b5563; margin-left: 1.5mm; }
.pn { font-weight: 700; color: #111827; margin-left: 3mm; }
.jh { display: flex; align-items: center; gap: 3mm; }
.jn { display: inline-block; min-width: 9mm; text-align: center; font-size: 15pt; font-weight: 700; color: #fff; background: #111827; border-radius: 1.4mm; padding: 0.4mm 1.6mm; }
h2 { font-size: 19pt; margin: 0; line-height: 1.15; }
.path { margin-left: auto; font-size: 8.4pt; color: #6b7280; text-align: right; }
.note { margin: 1.6mm 0 0; font-size: 9pt; color: #374151; }
.c { text-align: center; } .n { text-align: right; white-space: nowrap; }
.bx { display: inline-block; width: 4.4mm; height: 4.4mm; border: 1pt solid #111827; border-radius: 0.5mm; vertical-align: -1mm; background: #fff; }
.dots { display: inline-block; width: 24mm; border-bottom: 0.8pt dotted #111827; height: 4mm; }
.dots.long { width: 166mm; }

.cards { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; margin-top: 3.5mm; }
.card { border: 1pt solid #111827; border-radius: 1.8mm; overflow: hidden; }
.ct { font-weight: 700; font-size: 10.5pt; padding: 1mm 3mm; }
.card.s0 .ct { background: #d5e4f5; } .card.s1 .ct { background: #f8e3bd; }
.cb { display: grid; grid-template-columns: 44mm 1fr; gap: 1.5mm; padding: 1.5mm 3mm 1.2mm 1.5mm; align-items: center; }
.csz { font-size: 11.5pt; font-weight: 700; line-height: 1.2; } .csz span { font-weight: 600; }
.cdf { font-size: 8.8pt; color: #374151; line-height: 1.25; margin-top: 0.4mm; }
.cpr { margin-top: 1.2mm; font-size: 11pt; line-height: 1.1; } .cpr b { font-size: 25pt; letter-spacing: -0.3pt; }
.cpm { font-size: 8pt; color: #6b7280; margin-top: 0.5mm; }
.cchk { border-top: 0.7pt solid #9ca3af; padding: 2mm 3mm; font-size: 10pt; display: flex; align-items: center; gap: 1.6mm; white-space: nowrap; }
.cchk .bx.sp { margin-left: 2.5mm; } .cchk .dots { flex: 1; width: auto; }
.sk { display: block; width: 100%; height: auto; }
.sk .box { fill: #fff; stroke: #111827; stroke-width: 0.5; } .sk .pane { fill: #f3f6fa; stroke: #6b7280; stroke-width: 0.22; }
.sk .ln { stroke: #111827; stroke-width: 0.4; } .sk .thin { stroke: #9ca3af; stroke-width: 0.2; } .sk .dash { stroke: #6b7280; stroke-width: 0.25; stroke-dasharray: 1 0.8; fill: none; }
.sk .slat { fill: #9ca3af; } .sk .wall { fill: #374151; }
.sk text { font-family: "Leelawadee UI", Tahoma, sans-serif; fill: #111827; } .sk .c { text-anchor: middle; }
.sk .d { font-size: 3.6px; font-weight: 700; } .sk .t { font-size: 2.8px; fill: #4b5563; } .sk .arw { font-size: 4.6px; fill: #374151; }

.sec { margin: 4.5mm 0 1.5mm; font-size: 11pt; font-weight: 700; }
.sec small { font-weight: 400; color: #6b7280; font-size: 8.6pt; margin-left: 1.5mm; }
.cells { display: grid; grid-template-columns: repeat(4, 1fr); border-top: 0.6pt solid #9ca3af; border-left: 0.6pt solid #9ca3af; }
.cell { border-right: 0.6pt solid #9ca3af; border-bottom: 0.6pt solid #9ca3af; padding: 0.8mm 2mm 1.1mm; }
.ck { display: block; font-size: 7.6pt; color: #6b7280; line-height: 1.2; } .cv { display: block; font-size: 10pt; font-weight: 600; line-height: 1.22; }
.none { margin-top: 1.4mm; font-size: 8.8pt; color: #4b5563; }

table { width: 100%; border-collapse: collapse; table-layout: fixed; font-variant-numeric: tabular-nums; }
th, td { border: 0.6pt solid #9ca3af; padding: 0.6mm 2mm; vertical-align: middle; text-align: left; }
thead th { background: #e5e7eb; font-size: 9pt; }
th.s0, td.s0 { background-color: #eef4fb; } th.s1, td.s1 { background-color: #fdf5e6; }
thead th.s0 { background-color: #d5e4f5; } thead th.s1 { background-color: #f8e3bd; }
.opt col.c1 { width: 7mm; } .opt col.cs { width: 24mm; } .opt col.c5 { width: 12mm; } .opt col.c6 { width: 44mm; }
.opt tbody td { height: 8.6mm; }
.opt tr.grp td { height: auto; padding: 0.7mm 2mm; background: #f3f4f6; font-size: 8.4pt; font-weight: 700; color: #374151; }
.opt td.on { font-size: 10.2pt; line-height: 1.2; } .od { font-size: 7.8pt; color: #6b7280; } .ow { font-size: 7.4pt; color: #92400e; }
.onw { display: flex; align-items: center; gap: 2mm; }
.gi { width: 6.4mm; height: 7.4mm; flex: none; } .gi .gb { fill: #f3f6fa; stroke: #111827; stroke-width: 0.9; } .gi .gl { stroke: #111827; stroke-width: 0.7; }
.opt td.df { font-weight: 700; font-size: 12pt; }
.opt td.no { color: #6b7280; font-size: 8.6pt; } .opt td.wr { background: #fff; }
.zero { font-weight: 400; color: #6b7280; font-size: 9pt; }
.memo { margin-top: 3mm; font-size: 9pt; white-space: nowrap; color: #374151; }

.cover h1 { font-size: 24pt; margin: 12mm 0 1.5mm; }
.lead { font-size: 11pt; margin: 0 0 7mm; color: #374151; }
.how { display: grid; gap: 2.4mm; margin-bottom: 4mm; }
.step { display: flex; align-items: center; gap: 3mm; font-size: 11.5pt; }
.sn { flex: none; width: 7.5mm; height: 7.5mm; border-radius: 50%; background: #111827; color: #fff; font-weight: 700; font-size: 11pt; display: inline-flex; align-items: center; justify-content: center; }
.rule { font-size: 9.6pt; color: #374151; background: #f3f4f6; padding: 2mm 3mm; border-radius: 1.2mm; margin: 0 0 8mm; }
.sumt td, .sumt th { padding: 2mm 2mm; font-size: 10pt; }
h2 .part { font-size: 11pt; font-weight: 600; color: #4b5563; margin-left: 2mm; }
.sumt.s4 td, .sumt.s4 th { padding: 1.1mm 1.6mm; font-size: 9.4pt; } .sumt.s4 col.c4w { width: 31mm; } .sumt.s4 col.co { width: 13mm; }
.sumt.s4 td.c4 { text-align: right; line-height: 1.2; } .sumt.s4 td.c4 b { font-size: 11pt; } .c4z { font-size: 7.4pt; color: #4b5563; }
.nop { margin: 3mm 0 0; font-size: 9pt; color: #374151; }
.tt { font-size: 7.6pt; font-weight: 400; color: #4b5563; line-height: 1.1; }
.noopt { margin: 0; padding: 2.5mm 3mm; border: 0.6pt solid #9ca3af; font-size: 10pt; color: #374151; }
.sumt col.c1 { width: 8mm; } .sumt col.cz { width: 40mm; } .sumt col.cp { width: 20mm; } .sumt col.co { width: 12mm; }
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
  // กันล้นหน้า: หน้าไหนเนื้อหาสูงเกิน A4 ให้ย่อให้พอดี + แจ้ง (ถ้าย่อเยอะ = ต้องลดจำนวนออปชั่น)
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
    for (let i = 0; i < n; i++) await page.locator(".pg").nth(i).screenshot({ path: `docs/_price-check-p${i + 1}.png` });
  }
  await browser.close();
  if (!process.argv.includes("--keep-html")) fs.unlinkSync(tmp);
  console.log(`${OUT} · ${N_TYPES} รายการ · ${TOTAL_PG} หน้า` + (STOCK ? "" : " · ⚠ ไม่ได้ทับราคาสโตร์ (--stock)"));
}
