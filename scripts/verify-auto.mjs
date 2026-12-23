/**
 * verify-auto — มอเตอร์ / ชุดออโต้ ต้องตรงชีต "ราคาออโต้" ในไฟล์ถอดทุน และขึ้นถูกหมวด
 * ─────────────────────────────────────────────────────────────────────────────
 * เจ้าของสั่ง 3 ก.ย.69: "ในชีทราคาออโต้ คือรายละเอียดมอเตอร์ที่ใช้ในบานแต่ละประเภท
 *   อยากให้ใส่เข้าไปในคิดราคาให้ตามหมวด ... ถ้าลูกค้าเลือกมอเตอร์นั้น ๆ ให้ขึ้นตามประเภทบาน
 *   ห้ามขึ้นมั่ว ** ราคาเป็นราคาทุน ใส่ไปเลย เพราะค่าของสุดท้ายเรา ×2"
 *
 * ตรวจ 4 ชั้น
 *   ① ตารางราคากลาง PB.MOTOR = ชีตราคาออโต้ (ทุกแถว)
 *   ② ทุนของชุดออโต้ = สูตรในชีต "คิดทุน <รุ่น>" (บวกค่าส่ง/คูณบาน/อุปกรณ์พิเศษ ให้ถูก)
 *   ③ ขาย = ทุน × กำไร% (ไม่ใช่ ×2.5 ขั้นต่ำ 6,000 แบบ R3.9)
 *   ④ ขึ้นถูกหมวด — รุ่นที่ชีตไม่มีมอเตอร์ ต้องไม่มีให้เลือก
 */
import fs from "node:fs";
const NL = "\n";   // ขึ้นบรรทัดใหม่ (เลี่ยงพิมพ์ escape ตรง ๆ ในสคริปต์แก้ไฟล์)
import { PRODUCTS } from "../src/lib/calculator40/products.mjs";
import { computeCost, autoSetsFor, motorSizeOk, pickMotorByWeight, MOTOR_ADDON_IDS } from "../src/lib/calculator40/engine.mjs";
import { applyBootstrap } from "../src/lib/calculator40/bootstrap.mjs";
const R39DATA = JSON.parse(fs.readFileSync("src/lib/calculator40/r39-data.json", "utf8"));

const PB = JSON.parse(fs.readFileSync("src/lib/calculator40/pricebook.json", "utf8"));
let pass = 0, fail = 0;
const ok = (label, cond, got = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✅" : "❌"} ${label}${cond || got === "" ? "" : `  (${got})`}`); };
const C = (id, o) => computeCost(PB, PRODUCTS[id], { color: "white", colorKey: "white", spec: {}, addons: {}, ...o });
const addonCost = (r, re) => Math.round(r.lines.filter((l) => l.cat === "addon" && re.test(l.name)).reduce((s, l) => s + (Number(l.cost) || 0), 0));
const addonSell = (r, re) => Math.round(r.lines.filter((l) => l.cat === "addon" && re.test(l.name)).reduce((s, l) => s + (Number(l.amount) || 0), 0));

// ── ① ตารางราคากลาง = ชีตราคาออโต้ ──────────────────────────────────
console.log("\n═══ ① PB.MOTOR ตรงชีต \"ราคาออโต้\" ═══");
{
  const FILE = {
    "บานยก ยก80": 4500, "บานยก ยก300": 12500, "บานยก ค่าส่ง": 1700,
    "หลังคาเลื่อน ยก80": 4500, "หลังคาเลื่อน ยก300": 12500, "หลังคาเลื่อน ยก1500": 13325, "หลังคาเลื่อน ค่าส่ง": 1700,
    "ฟันเฟือง/ม.": 340, "เซนเซอร์กันฝน": 1100,
    "บานเกล็ด": 1800, "ระแนงหมุน": 1800,
    "กระทุ้ง โช้ค50": 3575, "กระทุ้ง โช้ค80": 3725, "กระทุ้ง โซ่เดี่ยว50": 1900, "กระทุ้ง โซ่คู่50": 2600,
    "กระทุ้ง อุปกรณ์พิเศษ": 600, "กระทุ้ง ค่าส่ง": 1700,
    "เลื่อน Evecca": 13480, "เลื่อน Evecca สายพาน/ม.": 75, "เลื่อน Evecca Smart lock": 6500, "เลื่อน Evecca ค่าส่ง": 1700,
    "เลื่อน ช่างแซก": 8000, "เลื่อน ช่างแซก ตาแมว": 1000, "เลื่อน ช่างแซก ราง/ม.": 950,
    "เลื่อน ช่างแซก Touch": 1000, "เลื่อน ช่างแซก Infrared": 9000,
    "เลื่อน SlimLux ชุดแรก": 6900, "เลื่อน SlimLux บานเพิ่ม": 2250, "เลื่อน SlimLux ราง/ม.": 1100,
    "เลื่อน SlimLux สแกนหน้า": 2750, "เลื่อน SlimLux Touch": 100,
    "ประตูรั้ว": 10000, "ประตูรั้ว เดินไฟ": 2000,
  };
  for (const [k, v] of Object.entries(FILE)) ok(`${k} = ${v.toLocaleString()}`, PB.MOTOR[k] === v, String(PB.MOTOR[k]));
}

// ── ② ทุนตรงสูตรในชีต "คิดทุน <รุ่น>" ────────────────────────────────
console.log("\n═══ ② ทุนชุดออโต้ = สูตรในชีตคิดทุน ═══");
{
  // บานยก D51 = ราคา + ค่าส่ง (เจ้าของยืนยันเลข 6,200 / 14,200)
  const lift80 = C("banyok", { w: 150, h: 150, p: 1, form: "เดี่ยว", addons: { motor: "80" } });
  ok("บานยก 80 กก. = 6,200 (4,500 + ค่าส่ง 1,700)", addonCost(lift80, /บานยก/) === 6200, String(addonCost(lift80, /บานยก/)));
  const lift300 = C("banyok", { w: 150, h: 150, p: 1, form: "เดี่ยว", addons: { motor: "300" } });
  ok("บานยก 300 กก. = 14,200 (12,500 + ค่าส่ง 1,700)", addonCost(lift300, /บานยก/) === 14200, String(addonCost(lift300, /บานยก/)));
  // เฟี้ยมยกใช้หมวดเดียวกัน
  const fl = C("fold_lift", { w: 240, h: 240, p: 2, form: "2บาน: 2-0 พับข้างเดียว", addons: { motor: "300" } });
  ok("เฟี้ยมยกใช้ชุดเดียวกับบานยก = 14,200", addonCost(fl, /บานยก/) === 14200, String(addonCost(fl, /บานยก/)));

  // กระทุ้ง D54 = บาน×ราคา + ค่าส่ง(ครั้งเดียว) + อุปกรณ์พิเศษ 600 เมื่อโช็ค ≥2 บาน
  const a1 = C("awning", { w: 130, h: 100, p: 1, form: "เปิดบน", addons: { awn_auto: "choke50" } });   // 130×100/บาน = อยู่ในช่วงโช้ค 50
  ok("กระทุ้ง โช็ค50 1 บาน = 5,275 (3,575 + ค่าส่ง)", addonCost(a1, /./) === 5275, String(addonCost(a1, /./)));
  const a2 = C("awning", { w: 150, h: 100, p: 2, form: "เปิดบน", addons: { awn_auto: "choke50" } });
  ok("กระทุ้ง โช็ค50 2 บาน = 9,450 (3,575×2 + ค่าส่ง + พิเศษ 600)", addonCost(a2, /./) === 9450, String(addonCost(a2, /./)));
  const a3 = C("awning", { w: 150, h: 100, p: 2, form: "เปิดบน", addons: { awn_auto: "chain1" } });
  ok("โซ่ 2 บาน ไม่บวกอุปกรณ์พิเศษ = 5,500 (1,900×2 + ค่าส่ง)", addonCost(a3, /./) === 5500, String(addonCost(a3, /./)));

  // SMS D57 — Evecca = ชุด + สายพาน(กว้าง×2 ม.) + ค่าส่ง
  const ev = C("sms_slide", { w: 300, h: 200, p: 2, form: "2 บาน (SS)", addons: { slide_auto: { brand: "evecca" } } });
  ok("Evecca 3 ม. = 15,630 (13,480 + ส่ง 1,700 + สายพาน 75×6)", addonCost(ev, /Evecca/) === 15630, String(addonCost(ev, /Evecca/)));
  // ช่างแซก = (ชุด + ตาแมว + ราง/ม. + ออป) × MIN(บาน,3) · "เปิดคู่กลาง" = 1
  const cs2 = C("sms_slide", { w: 400, h: 200, p: 2, form: "2 บาน (SS)", addons: { slide_auto: { brand: "changsaek" } } });
  ok("ช่างแซก 2 บาน กว้าง 4 ม. = 25,600 ((8,000+1,000+3,800)×2)", addonCost(cs2, /./) === 25600, String(addonCost(cs2, /./)));
  const cs4 = C("sms_slide", { w: 400, h: 200, p: 4, form: "4 บาน (SSSS)", addons: { slide_auto: { brand: "changsaek" } } });
  ok("ช่างแซก 4 บาน = คูณสูงสุด 3 ชุด = 38,400", addonCost(cs4, /./) === 38400, String(addonCost(cs4, /./)));
  const csC = C("sms_slide", { w: 400, h: 200, p: 4, form: "เปิดคู่กลาง (SSSS)", addons: { slide_auto: { brand: "changsaek" } } });
  ok("ช่างแซก เปิดคู่กลาง = 1 ชุด = 12,800", addonCost(csC, /./) === 12800, String(addonCost(csC, /./)));

  // SlimLux D58 = ชุดแรก + บานเพิ่ม×(บาน−1) + ราง×กว้าง×บาน + (สแกนหน้า | Touch)
  const sl = C("slimlux", { w: 300, h: 200, p: 2, form: "2 บาน (SS)", addons: { slide_auto: { brand: "slimlux" } } });
  ok("SlimLux 2 บาน 3 ม. = 17,550 (6,900 + ค่าส่ง 1,700 + 2,250 + ราง 6,600 + Touch 100 · ไฟล์ v1 D57 รวมค่าส่ง 13 ต.ค.69)", addonCost(sl, /./) === 17550, String(addonCost(sl, /./)));
  const slS = C("slimlux", { w: 300, h: 200, p: 2, form: "2 บาน (SS)", addons: { slide_auto: { brand: "slimlux", scan: true } } });
  ok("SlimLux เลือกสแกนหน้า = +2,650 จาก Touch", addonCost(slS, /./) - addonCost(sl, /./) === 2650, String(addonCost(slS, /./) - addonCost(sl, /./)));

  // บานเกล็ด · ระแนงหมุน (ไม่มีค่าส่ง)
  const bk = C("banklet", { w: 100, h: 150, p: 1, form: "เดี่ยว", addons: { banklet_motor: "yes" } });
  ok("บานเกล็ด มอเตอร์ = 1,800 (ไม่มีค่าส่ง)", addonCost(bk, /./) === 1800, String(addonCost(bk, /./)));
  const rOn = C("louver_rotate", { w: 200, h: 240, p: 1, form: "นอน" });
  const rOff = C("louver_rotate", { w: 200, h: 240, p: 1, form: "นอน", spec: { rnMotor: "ไม่เอา" } });
  ok("ระแนงหมุน ค่าตั้งต้น = มีมอเตอร์ (ตามไฟล์)", Math.round(rOn.cost.total - rOff.cost.total) === 1800, String(Math.round(rOn.cost.total - rOff.cost.total)));
}

// ── ③ ขายมอเตอร์ = "ขายขั้นต่ำ" ตามชีตราคาออโต้ (ไม่ผ่านกำไร) ──────────
//   เจ้าของสั่ง 5 ก.ย.69 "มอเตอร์คิดแยกกับการคูณกำไรรวม เป็นราคาขายเลย · แต่ให้แสดงราคาทุนด้วย"
console.log("\n═══ ③ ขายมอเตอร์ = ขายขั้นต่ำตามไฟล์ (กด +/- กำไร ราคาต้องนิ่ง) ═══");
{
  const r = C("banyok", { w: 150, h: 150, p: 1, form: "เดี่ยว", addons: { motor: "80" } });
  ok("บานยก 80: ขาย 25,000 (ขายขั้นต่ำตามไฟล์)", addonSell(r, /บานยก/) === 25000, String(addonSell(r, /บานยก/)));
  const r70 = C("banyok", { w: 150, h: 150, p: 1, form: "เดี่ยว", profitPct: 70, addons: { motor: "80" } });
  ok("บานยก 80: กำไร 70% ราคายังนิ่ง 25,000", addonSell(r70, /บานยก/) === 25000, String(addonSell(r70, /บานยก/)));
  const r300 = C("banyok", { w: 150, h: 150, p: 1, form: "เดี่ยว", addons: { motor: "300" } });
  ok("บานยก 300: ขาย 35,000", addonSell(r300, /บานยก/) === 35000, String(addonSell(r300, /บานยก/)));
  const bk = C("banklet", { w: 100, h: 150, p: 1, form: "เดี่ยว", addons: { banklet_motor: "yes" } });
  ok("มอเตอร์บานเกล็ด: ขาย 12,000", addonSell(bk, /./) === 12000, String(addonSell(bk, /./)));
}

// ── ④ ขึ้นถูกหมวด — ห้ามขึ้นมั่ว ──────────────────────────────────
console.log("\n═══ ④ มอเตอร์ขึ้นตามประเภทบาน (ห้ามขึ้นมั่ว) ═══");
{
  // "ออปชั่นร่วม" = เซนเซอร์กันฝน (เจ้าของสั่ง 4 ก.ย.69 ให้เลือกได้ทุกมอเตอร์ ยกเว้น SlimLux)
  //   ไม่ใช่หมวดมอเตอร์ของรุ่น → ตัดออกก่อนเทียบ แต่มีเทสของตัวเองด้านล่าง
  const groups = (id) => [...new Set(autoSetsFor(PB, PRODUCTS[id]).map((m) => m.group))].filter((g) => g !== "ออปชั่นร่วม").join(",");
  const EXPECT = {
    banyok: "บานยก / เฟี้ยมยก", fold_lift: "บานยก / เฟี้ยมยก",
    roof_slide: "หลังคาเลื่อน", banklet: "บานเกล็ด 38.1", awning: "บานกระทุ้ง",
    sms_slide: "เลื่อน SMS/ยูโร", euro_slide: "เลื่อน SMS/ยูโร", slimlux: "SlimLux",
    gate: "ประตูรั้ว", louver_rotate: "ระแนงหมุน",
  };
  for (const [id, g] of Object.entries(EXPECT)) ok(`${id} → หมวด "${g}"`, groups(id) === g, groups(id) || "(ว่าง)");
  // รุ่นที่ชีตไม่มีมอเตอร์ ต้องไม่มีให้เลือกเลย
  //   4 ก.ย.69: roof/roof_gable/roof_multi ออกจากรายการนี้ — เจ้าของสั่ง "ไม่มีมอเตอร์ให้เลือกในหลังคา" ให้ใส่เข้าไป
  //   10 ก.ย.69: velora ออกจากรายการนี้ — เจ้าของเพิ่มมอเตอร์ Kuangdi ลงชีต "ราคาออโต้" แถว 34-36 เอง
  for (const id of ["fixed", "open_door", "folding", "pcdoor", "shower", "louver", "handrail"])
    ok(`${id} ไม่มีมอเตอร์ให้เลือก (ชีตไม่มี)`, autoSetsFor(PB, PRODUCTS[id]).length === 0, groups(id));
  // ยี่ห้อชุดเลื่อนต้องไม่ข้ามรุ่น
  ok("SMS ไม่มี SlimLux ให้เลือก", !autoSetsFor(PB, PRODUCTS.sms_slide).some((m) => m.group === "SlimLux"));
  // ── SlimLux ต้องไม่ไปโผล่ในรุ่นอื่น รวมรุ่น R3.9 ที่ bootstrap สร้างให้ตอนรันจริง ──
  //   (เจ้าของท้วง 4 ก.ย.69 "บานเลื่อนรางบน เอาช้อยมอเตอร์ SlimLux ออก" — bootstrap ใส่ slide_auto
  //    ให้ทุกรุ่นที่ชื่อมีคำว่า "เลื่อน" โดยไม่จำกัดยี่ห้อ → UI โชว์ครบ 3 ยี่ห้อ)
  {
    const P2 = JSON.parse(JSON.stringify(PRODUCTS, (k, v) => (typeof v === "function" ? undefined : v)));
    applyBootstrap(P2, R39DATA);
    const bad = Object.entries(P2).filter(([id, p]) => (p.addons || []).includes("slide_auto")
      && (!Array.isArray(p.autoBrands) || (p.autoBrands.includes("slimlux") && id !== "slimlux")));
    ok("ทุกรุ่นที่มีชุดออโต้เลื่อน ต้องจำกัดยี่ห้อ + SlimLux เฉพาะรุ่น SlimLux",
      bad.length === 0, bad.map(([id, p]) => id + ":" + JSON.stringify(p.autoBrands ?? null)).slice(0, 6).join(" · "));
  }
  ok("SlimLux ไม่มี Evecca/ช่างแซก ให้เลือก", !autoSetsFor(PB, PRODUCTS.slimlux).some((m) => m.group === "เลื่อน SMS/ยูโร"));
  ok("ประตูรั้วไม่มีชุดเลื่อน SMS", !autoSetsFor(PB, PRODUCTS.gate).some((m) => /เลื่อน|SlimLux/.test(m.group)));
  // ── เซนเซอร์กันฝน (เจ้าของสั่ง 4 ก.ย.69 "เพิ่มเป็นออปชั่นให้เลือก ทุกมอเตอร์ ยกเว้น SlimLux") ──
  const hasSensor = (id) => (PRODUCTS[id].addons || []).includes("rain_sensor")
    || (PRODUCTS[id].addons || []).includes("slide_motor");   // ชุดหลังคาเลื่อนมีเซนเซอร์ในตัวเลือกอยู่แล้ว
  for (const id of ["banyok", "fold_lift", "banklet", "gate", "awning", "sms_slide", "euro_slide", "bar_slide",
                    "zipscreen", "roof", "roof_gable", "roof_multi", "roof_slide"])
    ok(`${id} เลือกเซนเซอร์กันฝนได้`, hasSensor(id), JSON.stringify(PRODUCTS[id].addons));
  ok("SlimLux ต้องไม่มีเซนเซอร์กันฝน (เจ้าของสั่งยกเว้น)", !hasSensor("slimlux"), JSON.stringify(PRODUCTS.slimlux.addons));
  ok("หลังคา (เพิง/จั่ว/หลายด้าน) เลือกมอเตอร์ได้แล้ว",
    ["roof", "roof_gable", "roof_multi"].every((id) => (PRODUCTS[id].addons || []).includes("slide_motor")));
  ok("เซนเซอร์กันฝนคิดทุน 1,100 ตามชีต", (PB.MOTOR["เซนเซอร์กันฝน"] ?? 0) === 1100, String(PB.MOTOR["เซนเซอร์กันฝน"]));

  // ── ของต่อพ่วงมอเตอร์ต้อง "ห้อยกับมอเตอร์" จริง (เจ้าของท้วง 4 ก.ย.69) ──
  //   ① ลำดับ: มอเตอร์ต้องมาก่อนเซนเซอร์เสมอ (ลำดับบนหน้าจอวิ่งตาม prod.addons ในหมวดเดียวกัน)
  //   ② ไม่เลือกมอเตอร์ = ห้ามคิดเงินเซนเซอร์ แม้ค่าจะค้างอยู่ในสูตรเดิม
  //   ③ มอเตอร์ที่ engine ปฏิเสธ (ยก 80 กก. เกินพื้นที่) ก็ไม่นับว่ามีมอเตอร์
  //   ดึงจากเอนจินตรง ๆ (เคยลอกไว้ พอเพิ่ม velora_motor เทสเลยแดงทั้งที่เรียงถูก)
  const MOTOR_IDS = MOTOR_ADDON_IDS;
  for (const [id, p] of Object.entries(PRODUCTS)) {
    const ads = p.addons || [];
    if (!ads.includes("rain_sensor")) continue;
    const iS = ads.indexOf("rain_sensor");
    const iM = Math.min(...MOTOR_IDS.map((m) => { const k = ads.indexOf(m); return k < 0 ? 99 : k; }));
    ok(`${id}: มอเตอร์มาก่อนเซนเซอร์`, iM < iS, JSON.stringify(ads));
  }
  const sensorLines = (id, addons, w = 300, h = 240) =>
    (computeCost(PB, PRODUCTS[id], { w, h, p: 2, glassType: "เขียว 6มม.", addons }).lines || [])
      .filter((l) => /เซนเซอร์กันฝน/.test(l.name || "")).length;
  for (const id of ["banyok", "fold_lift", "banklet", "awning", "sms_slide", "euro_slide", "bar_slide"])
    ok(`${id}: ไม่เลือกมอเตอร์ = ไม่คิดเงินเซนเซอร์`, sensorLines(id, { rain_sensor: "yes" }) === 0);
  ok("banyok: เลือกมอเตอร์แล้วเซนเซอร์คิดเงินได้", sensorLines("banyok", { motor: "300", rain_sensor: "yes" }) === 1);
  // 17 ก.ย.69 เจ้าของสั่ง "อยากให้เลือกได้ แม้ไม่ตรงเงื่อนไข ตอนนี้ล็อกไม่ให้คิดราคา"
  //   + "บานกระทุ้ง ออพชั่นเซนเซอร์ฝนหาย ถ้าเลือกไม่ตรงเงื่อนไข"
  //   ⇒ เกินพิกัด = คิดราคาตามปกติ ติดคำเตือนที่ชื่อบรรทัด และเซนเซอร์ต้องไม่หาย (เดิมเช็ค === 0)
  ok("banyok: มอเตอร์ 80 กก. เกินพื้นที่ = ยังคิดเงินเซนเซอร์ได้ (เตือนแทนบล็อก)",
    sensorLines("banyok", { motor: "80", rain_sensor: "yes" }) === 1);
  ok("banyok: มอเตอร์ 80 กก. ในพื้นที่ที่ใช้ได้ = คิดเงินเซนเซอร์ได้",
    sensorLines("banyok", { motor: "80", rain_sensor: "yes" }, 150, 100) === 1);
  ok("หลังคา: ไม่เลือกมอเตอร์ = ไม่มีทั้งมอเตอร์และเซนเซอร์",
    sensorLines("roof", { slide_motor: { kw: "none" }, rain_sensor: "yes" }) === 0);
  ok("ประตูรั้ว/ม่านซิป: มอเตอร์อยู่ในชุดเสมอ → เลือกเซนเซอร์ได้เลย",
    sensorLines("gate", { rain_sensor: "yes" }) === 1 && sensorLines("zipscreen", { rain_sensor: "yes" }) === 1);
  // ── มอเตอร์หลังคาเลื่อน: ราคาขายตายตัวตามไฟล์ ไม่ผ่านกำไร (ชีต "คิดทุน หลังคาเลื่อน" แถว 49-51 + หมายเหตุแถว 60) ──
  //   เจ้าของท้วง 4 ก.ย.69 "กด +- กำไรแล้วราคาดิ้น" — ของถูกคือนิ่งทุกกำไร% และนิ่งทุกขนาดยก
  {
    const mo = (o) => (computeCost(PB, PRODUCTS.roof_slide, { w: 400, h: 250, p: 1, glassType: "เขียว 6มม.", ...o }).lines || [])
      .filter((l) => /มอเตอร์หลังคาเลื่อน|เซนเซอร์กันฝน/.test(l.name || ""));
    const at = (pp, kw, count) => mo({ profitPct: pp, addons: { slide_motor: { kw, count } } });
    const amt = (rows, re) => (rows.find((l) => re.test(l.name)) || {}).amount ?? 0;
    for (const pp of [50, 80, 100, 150, 200])
      ok(`หลังคาเลื่อน กำไร ${pp}% → มอเตอร์ยังขาย 50,000 (ไม่ผ่านกำไร)`, amt(at(pp, "1500"), /มอเตอร์/) === 50000, String(amt(at(pp, "1500"), /มอเตอร์/)));
    // ขายขั้นต่ำแยกตามขนาดยก (ชีตราคาออโต้: 80 = 30,000 · 300 = 40,000 · 1500 = 45,000)
    for (const [kw, want] of [["80", 30000], ["300", 40000], ["1500", 50000]])
      ok(`หลังคาเลื่อน ยก ${kw} กก. → ขาย ${want.toLocaleString()}`, amt(at(100, kw), /มอเตอร์/) === want, String(amt(at(100, kw), /มอเตอร์/)));
    // 26 พ.ย.69 (ไฟล์ #40): มอเตอร์ 1 ตัวเสมอ — ยกเลิก "ตัวถัดไป 25,000" · ใบเก่าที่กรอกหลายตัวคิด 1 ตัว
    ok("หลังคาเลื่อน กรอก 2 ตัว (ใบเก่า) → คิด 1 ตัว 40,000", amt(at(100, "300", 2), /มอเตอร์/) === 40000, String(amt(at(100, "300", 2), /มอเตอร์/)));
    ok("หลังคาเลื่อน กรอก 3 ตัว (ใบเก่า) → คิด 1 ตัว 40,000", amt(at(100, "300", 3), /มอเตอร์/) === 40000);
    ok("ไม่มีราคา \"ตัวถัดไป\" ในตารางแล้ว", PB.MOTORSELL["หลังคาเลื่อน ตัวถัดไป"] === undefined);
    ok("หลังคาเลื่อน 1,500 กก. เลือกไม่เอาเซนเซอร์ → ไม่มีทั้งราคาและทุนเซนเซอร์", (() => { const rr = mo({ profitPct: 100, addons: { slide_motor: { kw: "1500", sensor: false } } }); return !rr.some((l) => /เซนเซอร์/.test(l.name)) && (rr.find((l) => /มอเตอร์/.test(l.name)) || {}).cost === 13325 + 1700; })());
    ok("เซนเซอร์กันฝน (หลังคา) ขาย 2,000 ตายตัว", amt(at(100, "1500"), /เซนเซอร์/) === 2000);
    // ทุนต้องเข้าทุนรวมตามปกติ และต้องนิ่งเมื่อเปลี่ยนกำไร
    const cost = (pp) => computeCost(PB, PRODUCTS.roof_slide, { w: 400, h: 250, p: 1, glassType: "เขียว 6มม.", profitPct: pp, addons: { slide_motor: { kw: "1500" } } }).cost.total;
    ok("ทุนมอเตอร์ยังเข้าทุนรวม (ไม่ใช่ขายฟรี)", cost(100) > computeCost(PB, PRODUCTS.roof_slide, { w: 400, h: 250, p: 1, glassType: "เขียว 6มม.", addons: {} }).cost.total);
    ok("กด +/- กำไร ทุนรวมต้องไม่ดิ้น", cost(50) === cost(200), cost(50) + " vs " + cost(200));
    // ป้ายกำกับระบบสั่งงาน (เจ้าของสั่งให้เขียนลงใบเสนอ)
    const names = (id, o) => (computeCost(PB, PRODUCTS[id], { w: 300, h: 240, p: 2, glassType: "เขียว 6มม.", ...o }).lines || []).map((l) => l.name || "").join(" | ");
    ok("Evecca เขียนระบบสั่งงาน รีโมท+จอควบคุม+สมาร์ทโฮม",
      names("sms_slide", { addons: { slide_auto: { brand: "evecca" } } }).includes("ระบบสั่งงาน: รีโมท + จอควบคุม + สมาร์ทโฮม"));
    ok("บานกระทุ้ง เขียนระบบสั่งงาน รีโมท",
      /ระบบสั่งงาน: รีโมท/.test(names("awning", { w: 240, h: 120, p: 2, addons: { awn_auto: "choke50" } })));
    ok("หลังคาเลื่อน เขียนระบบสั่งงาน รีโมท", /ระบบสั่งงาน: รีโมท/.test(names("roof_slide", { addons: { slide_motor: { kw: "1500" } } })));
    ok("มอเตอร์หลังคาเลื่อนไม่มีคำว่า 'ยก' ในชื่อแล้ว", !/มอเตอร์หลังคาเลื่อน ยก/.test(names("roof_slide", { addons: { slide_motor: { kw: "1500" } } })));
    // ระบบสั่งงาน SlimLux — ไฟล์เขียน "บังคับเลือก 1" · เจ้าของยืนยัน 10 ก.ย.69
    //   (กลับคำสั่ง 4 ก.ย.69 ที่เคยให้เลือกทั้งสอง — กลับมาตามไฟล์)
    const sl = (o) => names("slimlux", { addons: { slide_auto: { brand: "slimlux", ...o } } });
    const one = (t) => (/สแกนหน้า/.test(t) ? 1 : 0) + (/Touch Switch/.test(t) ? 1 : 0);
    ok("SlimLux: ติ๊กทั้งคู่ → ได้อย่างเดียว (สแกนหน้าชนะ)",
      one(sl({ touch: true, scan: true })) === 1 && /สแกนหน้า/.test(sl({ touch: true, scan: true })));
    ok("SlimLux: สแกนหน้าอย่างเดียว", one(sl({ scan: true })) === 1 && /สแกนหน้า/.test(sl({ scan: true })));
    ok("SlimLux: ทัชสวิชอย่างเดียว", one(sl({ touch: true })) === 1 && /Touch Switch/.test(sl({ touch: true })));
    ok("SlimLux: ไม่เลือกอะไร = ได้ทัชสวิช", one(sl({})) === 1 && /Touch Switch/.test(sl({})));
  }

  // ── รุ่นที่ "มีมอเตอร์ในชุด" แต่เลือกแบบไม่ใช้มอเตอร์ได้ ต้องไม่มีของต่อพ่วงเหลือค้าง ──
  const lineNames = (id, o) => (computeCost(PB, PRODUCTS[id], { w: 400, h: 180, p: 1, ...o }).lines || []).map((l) => l.name || "");
  {
    const g = lineNames("gate", { spec: { drive: "มือผลัก" }, addons: { rain_sensor: "yes", gate_motor: 2 } });
    ok("ประตูรั้วมือผลัก: ไม่มีมอเตอร์ในชุด → ไม่มีเซนเซอร์", !g.some((n) => /เซนเซอร์กันฝน/.test(n)), g.join(" | "));
    ok("ประตูรั้วมือผลัก: เพิ่มมอเตอร์ไม่ได้", !g.some((n) => /มอเตอร์/.test(n)), g.join(" | "));
    const z = lineNames("zipscreen", { w: 300, h: 240, motor: "manual", addons: { rain_sensor: "yes" } });
    ok("ม่านซิปมือดึงล้วน: ไม่มีเซนเซอร์", !z.some((n) => /เซนเซอร์กันฝน/.test(n)), z.join(" | "));
  }
}

// ── ⑮ SlimLux — ราคาเส้นตามสี (เจ้าของเคาะ 10 ก.ย.69) ──────────────
//   ราคาในสูตรเดิม = สีมิว (ยังไม่อบสี) → อบขาว/อบดำ/เทาซาฮาร่า ใช้ราคาตามไฟล์
//   ⚠ รหัสเว็บ/สโตร์ขึ้นต้น XSW/OPK — ไฟล์เขียน WM-K* (คนละชุด) จับคู่ด้วยน้ำหนัก
console.log(NL + "═══ ⑮ SlimLux — ราคาเส้นตามสี ═══");
{
  const BAKED = { "OPK-A201-40": 1233.8, "OPK-A202-40": 775, "OPK-A203-40": 429, "OPK-A204-40": 454,
    "XSW40008": 1414.8, "XSW400013": 132.2, "XSW400023": 223.12 };
  for (const key of ["white", "black", "sahara"])
    for (const [code, want] of Object.entries(BAKED))
      ok("ราคาอบ " + key + " " + code + " = " + want, (PB.ALUCOLOR_KEY[key] || {})[code] === want, String((PB.ALUCOLOR_KEY[key] || {})[code]));
  const S = (ck, bake) => computeCost(PB, PRODUCTS.slimlux,
    { w: 200, h: 240, p: 2, form: "อิสระ", glassType: "เทมเปอร์ 6มม.", color: bake, colorKey: ck, spec: { slHandle: "มือจับล็อค" } });
  const wh = S("white", "white"), sp = S("special", "special");
  // 11 ก.ย.69: ชีต "คิดทุน SlimLux" C12–C20 บวกค่าอบเรตเทาทุกเส้น (ขาว/ดำ/เทา) — เส้นที่ใช้ราคาอบสำเร็จจากไฟล์ (7 รหัส) ไม่บวกซ้ำ
  //   เส้นดิบที่ไม่มีราคาอบ (กล่อง/ฉาก/บังใบ) → ค่าอบ 100/กก. × กก.ของเส้นพวกนั้น
  // 21 ก.ย.69: เส้นที่น้ำหนักมาจากตารางกล่อง (l.kgBox) มีไว้ชั่งบานอย่างเดียว ไม่เข้ากองค่าอบ
  const rawKg = (wh.lines || []).filter((l) => l.cat === "alu" && !l.kgBox && !/\(อบขาว/.test(l.name)).reduce((s, l) => s + l.qty * (l.kg || 0), 0);
  // 8 ต.ค.69 ระบบเรตแบรนด์: กล่อง/ฉากเมืองทองซื้อมาอบขาวแล้ว (Fuji/ตลาด 188-193 บาท/กก. = ราคาสำเร็จ)
  //   เดิมเว็บบวกค่าอบ 100/กก. ทับอีกชั้น = คิดซ้ำ → ตอนนี้ค่าอบอบขาวต้องเป็น 0
  ok("อบขาว: ไม่มีค่าอบซ้ำแล้ว (ทุกเส้นมีราคาสีสำเร็จ)", wh.cost.bake === 0, String(wh.cost.bake) + " · เส้นดิบ " + rawKg.toFixed(2) + " กก.");
  ok("อบขาว: ทุนสูงกว่าเดิม (เดิมคิดราคามิว)", wh.cost.total > 9000, String(wh.cost.total));
  ok("สีอื่น (อบพิเศษ): ยังคิดค่าอบตามปกติ", sp.cost.bake > 0, String(sp.cost.bake));
  ok("สีอบพิเศษแพงกว่าอบขาว", sp.cost.total > wh.cost.total);
  // น้ำหนักต้องตรงกับที่ไฟล์เขียน (จับคู่ WM ↔ XSW ด้วยน้ำหนัก)
  for (const [xsw, wm] of [["OPK-A201-40", "WM-K04"], ["OPK-A202-40", "WM-K01"], ["OPK-A203-40", "WM-K02"],
    ["OPK-A204-40", "WM-K03"], ["XSW40008", "WM-K15"], ["XSW400013", "WM-K20"]])
    ok("น้ำหนัก " + xsw + " = " + wm, Math.abs(PB.ALUWEIGHT[xsw] - PB.ALUWEIGHT[wm]) < 0.02,
      PB.ALUWEIGHT[xsw] + " vs " + PB.ALUWEIGHT[wm]);

  // ค่าเปิดตู้อบ — เจ้าของเคาะ 10 ก.ย.69 "บวกสีขาวดำด้วย เฉพาะ SlimLux Velora
  //   เพราะเราซื้อมาเป็นสีมิว" → prod.millBar
  const oven = (id, ck, bk, o) => computeCost(PB, PRODUCTS[id],
    { w: 200, h: 240, p: 2, glassType: "เทมเปอร์ 6มม.", color: bk, colorKey: ck, ...(o || {}) }).cost.openOven;
  ok("SlimLux อบขาว: คิดค่าเปิดตู้อบ 2,000", oven("slimlux", "white", "white", { form: "อิสระ" }) === 2000);
  ok("SlimLux ดำ: คิดค่าเปิดตู้อบ 2,000", oven("slimlux", "black", "white", { form: "อิสระ" }) === 2000);
  ok("Velora อบขาว: คิดค่าเปิดตู้อบ 2,000", oven("velora", "white", "white") === 2000);
  ok("SlimLux อบพิเศษ: ยังคิดเหมือนเดิม", oven("slimlux", "special", "special", { form: "อิสระ" }) === 2000);
  // รุ่นอื่นซื้อเส้นอบขาวมาแล้ว — ห้ามโดนด้วย
  for (const id of ["sms_slide", "euro_slide", "open_door", "fixed", "banyok"])
    ok(id + " อบขาว: ไม่คิดค่าเปิดตู้อบ", oven(id, "white", "white", { form: PRODUCTS[id].defForm }) === 0,
      String(oven(id, "white", "white", { form: PRODUCTS[id].defForm })));
}

// ── ⑭ ห้องกระจก G6 — ช่องกำไรค่าผลิต/ค่าติดตั้ง ต้องมีผลจริง ────
//   เจ้าของจับได้ 10 ก.ย.69 "ลากยังไงราคาก็ไม่ขยับ" — RoomComposer ส่งแต่ profitPct ตัวเดียว
//   และไม่เคยส่ง profitManual → ทุกบานใช้สูตรตามไฟล์เสมอ ช่อง % เป็นของตาย
console.log(NL + "═══ ⑭ ห้องกระจก G6 — กำไร 3 ก้อนต้องมีผล ═══");
{
  const M = (mat, prod, inst) => computeCost(PB, PRODUCTS.fixed,
    { w: 150, h: 200, p: 1, glassType: "เขียว 6มม.", profitManual: true, profitMat: mat, profitProd: prod, profitInst: inst });
  const base = M(100, 100, 200);
  ok("ขยับ % ค่าผลิต → ก้อนค่าผลิตขยับ", M(100, 300, 200).sell.parts.prod > base.sell.parts.prod);
  ok("ขยับ % ค่าผลิต → ก้อนค่าติดตั้งนิ่ง", M(100, 300, 200).sell.parts.inst === base.sell.parts.inst);
  ok("ขยับ % ค่าติดตั้ง → ก้อนค่าติดตั้งขยับ", M(100, 100, 500).sell.parts.inst > base.sell.parts.inst);
  ok("ขยับ % ค่าติดตั้ง → ก้อนค่าผลิตนิ่ง", M(100, 100, 500).sell.parts.prod === base.sell.parts.prod);

  // ซอร์ส: นับจำนวนครั้งด้วย split (ไม่ใช้ regex — อ่านง่ายกว่า/พังยากกว่า)
  const cnt = (t, k) => t.split(k).length - 1;
  const rc = fs.readFileSync("src/components/calculator40/RoomComposer.tsx", "utf8");
  ok("RoomComposer: ทุก computeCost ส่งกำไร 3 ก้อน",
    cnt(rc, "computeCost(") > 0 && cnt(rc, "profitManual: true") >= cnt(rc, "computeCost("),
    "computeCost " + cnt(rc, "computeCost(") + " จุด · ส่งกำไร " + cnt(rc, "profitManual: true"));
  // นับเป็นรายบรรทัด — ทุกบรรทัดที่เรียก panePrice ต้องมีกำไรต่อท้ายอาร์กิวเมนต์
  {
    const pp = rc.split(NL).filter((l) => l.includes("panePrice("));
    ok("RoomComposer: panePrice ทุกจุดส่งกำไรต่อ",
      pp.length > 0 && pp.every((l) => l.includes(", pf)") || l.includes(", profitOpt)")),
      pp.length + " จุด · ส่งต่อ " + pp.filter((l) => l.includes(", pf)") || l.includes(", profitOpt)")).length);
  }
  ok("RoomComposer: ส่ง profitOpt ต่อให้คอมโพเนนต์ลูกครบ",
    cnt(rc, "profitPct={profitPct}") === cnt(rc, "profitOpt={profitOpt}"),
    cnt(rc, "profitPct={profitPct}") + " vs " + cnt(rc, "profitOpt={profitOpt}"));
  const cc = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  // ทั้งห้องกระจก (G6) และผสมบาน (G1) ต้องได้กำไร 3 ก้อน — บั๊กเดียวกัน
  ok("หน้าคิดราคา: ส่งกำไร 3 ก้อนให้ห้องกระจก + ผสมบานครบ",
    cnt(cc, "<RoomComposer") + cnt(cc, "<SubPanesSection") === cnt(cc, "profitOpt={{ manual: profitManual"),
    (cnt(cc, "<RoomComposer") + cnt(cc, "<SubPanesSection")) + " vs " + cnt(cc, "profitOpt={{ manual: profitManual"));
  // 29 ต.ค.69: หน้าคิดราคาเรียก subCalc (ขาย/ทุน/ของ ทั้งก้อน) แทน subPrice — ยังต้องส่งกำไร 3 ก้อนเหมือนเดิม
  ok("ผสมบาน (G1): subCalc ส่งกำไร 3 ก้อนต่อ",
    cnt(cc, "subCalc(") > 0 && cnt(cc, "subCalc(") === cnt(cc, "manual: profitManual, edit: profitEdit, mat: profitPct"),
    cnt(cc, "subPrice(") + " จุด");
}

// ── ⑬ มอเตอร์ Velora บานเปิดสลิม (Kuangdi) — ชีตราคาออโต้ แถว 34-36 ──
//   เจ้าของเพิ่มลงไฟล์เอง 10 ก.ย.69 → ทุน 6,800/บาน + ค่าส่ง 1,700
//   ขาย (เจ้าของแก้ 12 ก.ย.69): 1 บาน 24,000 · คู่ 28,000 (เดิม 20,000/บาน = คู่ 40,000)
console.log("\n═══ ⑬ มอเตอร์ Velora (Kuangdi) ═══");
{
  const V = (o) => computeCost(PB, PRODUCTS.velora, { w: 220, h: 200, glassType: "เทมเปอร์ใส 6มม.", ...o });
  const ln = (r, re) => (r.lines || []).find((l) => re.test(l.name || "")) || {};

  ok("ราคาตรงไฟล์: ทุน 6,800/บาน", PB.MOTOR["Velora Kuangdi"] === 6800, String(PB.MOTOR["Velora Kuangdi"]));
  ok("ราคาตรงไฟล์: ค่าส่ง 1,700", PB.MOTOR["Velora ค่าส่ง"] === 1700);
  ok("ราคาตรงไฟล์: 1 บาน 24,000", PB.MOTORSELL["Velora บานเปิดสลิม"] === 24000, String(PB.MOTORSELL["Velora บานเปิดสลิม"]));
  ok("ราคาตรงไฟล์: คู่ 28,000", PB.MOTORSELL["Velora บานเปิดสลิม คู่"] === 28000, String(PB.MOTORSELL["Velora บานเปิดสลิม คู่"]));

  const m1 = V({ p: 1, addons: { velora_motor: {} } }), m2 = V({ p: 2, addons: { velora_motor: {} } });
  ok("1 บาน → ขาย 24,000", ln(m1, /ชุดออโต้ Velora/).amount === 24000, String(ln(m1, /Velora/).amount));
  ok("2 บาน (คู่) → ขาย 28,000 ไม่ใช่ 48,000", ln(m2, /ชุดออโต้ Velora/).amount === 28000, String(ln(m2, /Velora/).amount));
  ok("ทุน 1 บาน = 8,500 (6,800 + ค่าส่ง)", ln(m1, /ชุดออโต้ Velora/).cost === 8500, String(ln(m1, /Velora/).cost));
  ok("ทุน 2 บาน = 15,300 (ค่าส่งครั้งเดียว)", ln(m2, /ชุดออโต้ Velora/).cost === 15300, String(ln(m2, /Velora/).cost));
  ok("มอเตอร์ขายฟิก ไม่ผ่านกำไร", ln(m2, /ชุดออโต้ Velora/).fixedSell === true);

  ok("ไม่เลือกระบบสั่งงาน = ได้ทัชสวิช", !!ln(m1, /Touch Switch/).amount);
  const sc = V({ p: 2, addons: { velora_motor: { scan: true } } });
  ok("เลือกสแกนหน้า → ไม่ได้ทัชสวิชซ้ำ", !!ln(sc, /สแกนหน้า/).amount && !ln(sc, /Touch Switch/).amount);
  const both = V({ p: 2, addons: { velora_motor: { scan: true, touch: true } } });
  ok("ติ๊กทั้งคู่ → ได้อย่างเดียว (บังคับเลือก 1 ตามไฟล์)", !!ln(both, /สแกนหน้า/).amount && !ln(both, /Touch Switch/).amount);

  // ออปชั่นลูก: เซนเซอร์ต้องมีมอเตอร์ก่อน
  const noM = V({ p: 1, addons: { rain_sensor: "yes" } });
  ok("ไม่มีมอเตอร์ → ไม่มีเซนเซอร์กันฝน", !(noM.lines || []).some((l) => l.cat === "addon" && /เซนเซอร์/.test(l.name || "")));
  const wS = V({ p: 1, addons: { velora_motor: {}, rain_sensor: "yes" } });
  ok("มีมอเตอร์ → เซนเซอร์ขึ้นได้ 2,000", ln(wS, /เซนเซอร์/).amount === 2000);
  ok("มอเตอร์มาก่อนเซนเซอร์ในรายการออปชั่น",
    PRODUCTS.velora.addons.indexOf("velora_motor") < PRODUCTS.velora.addons.indexOf("rain_sensor"));

  // ไม่ไปโดนรุ่นอื่น (เคยแก้ผิดไปลง pcdoor มาก่อน)
  ok("PC Door ไม่มีมอเตอร์ Velora ติดไป", !PRODUCTS.pcdoor.addons.includes("velora_motor"), JSON.stringify(PRODUCTS.pcdoor.addons));
  ok("PC Door ออปชั่นครบเหมือนเดิม", PRODUCTS.pcdoor.addons.includes("digihandle") && PRODUCTS.pcdoor.addons.length === 7);

  // ── ช่องแก้ราคามอเตอร์ + โชว์ทุน/กำไรมอเตอร์ (เจ้าของ 12 ก.ย.69) ──
  //   "ยังไม่แสดงต้นทุนราคามอเตอร์ · ไม่มีช่องแก้ราคามอเตอร์แยก แบบเพิ่มกำไรมอเตอร์ · กดคูณกำไรทุนแล้วเหมือนคูณมอเตอร์ไปด้วย"
  const mo = (r) => r.motor || {};
  // 26 พ.ย.69 (ไฟล์ #38): ระบบสั่งงาน Velora ขายฟิกด้วย (Touch 300 · สแกนหน้า 6,900) → อยู่ในก้อนชุดออโต้ · ทุน 15,300 + Touch 100 · ขาย 28,000 + 300
  ok("ส่งก้อนมอเตอร์ให้หน้าจอ (ทุน/ขาย/กำไร)", mo(m2).cost === 15400 && mo(m2).sell === 28300 && mo(m2).profit === 12900, JSON.stringify(mo(m2)));
  ok("ยังไม่แก้ = ไม่ติดธงแก้มือ", mo(m2).edited === false);
  const mFix = V({ p: 2, addons: { velora_motor: {} }, motorSell: 35000 });
  ok("กรอกราคาขายมอเตอร์ 35,000 → ใช้ตามนั้น", mo(mFix).sell === 35000 && mo(mFix).edited === true, JSON.stringify(mo(mFix)));
  ok("กรอกราคาแล้วยอดรวมขยับเท่าส่วนต่างมอเตอร์", mFix.sell.withInstall - m2.sell.withInstall === 6700,
    mFix.sell.withInstall + " vs " + m2.sell.withInstall);
  ok("บรรทัดชุดออโต้ในใบก็เปลี่ยนตาม (มอเตอร์ + ระบบสั่งงาน รวม 35,000)", Math.abs(ln(mFix, /ชุดออโต้ Velora/).amount + ln(mFix, /Touch Switch/).amount - 35000) < 0.01, ln(mFix, /ชุดออโต้ Velora/).amount + " + " + ln(mFix, /Touch Switch/).amount);
  const mPct = V({ p: 2, addons: { velora_motor: {} }, motorPct: 150 });
  ok("กรอก % กำไรมอเตอร์ 150 → ทุน 15,400 × 2.5 ปัดร้อย = 38,500", mo(mPct).sell === 38500, JSON.stringify(mo(mPct)));
  ok("กรอกบาทชนะ %", mo(V({ p: 2, addons: { velora_motor: {} }, motorSell: 30000, motorPct: 999 })).sell === 30000);
  // กฎเดิมต้องไม่พัง: กด +/- กำไรค่าของ ราคามอเตอร์ต้องนิ่ง
  const mP200 = V({ p: 2, addons: { velora_motor: {} }, profitPct: 200, profitManual: true });
  ok("กำไรค่าของ 200% → ราคามอเตอร์ไม่ขยับ", mo(mP200).sell === 28300, JSON.stringify(mo(mP200)));
  // มอเตอร์ที่ฝังในสูตรบาน (ประตูรั้ว) ก็แก้ราคาได้เหมือนกัน
  const G = (o) => computeCost(PB, PRODUCTS.gate, { w: 400, h: 180, p: 1, ...o });
  const g0 = G({}), gFix = G({ motorSell: 40000 });
  ok("ประตูรั้ว: แก้ราคามอเตอร์ได้ (ยอดรวมขยับเท่าส่วนต่าง)", mo(gFix).sell === 40000 && Math.round(gFix.sell.withInstall - g0.sell.withInstall) === Math.round(40000 - mo(g0).sell),
    JSON.stringify(mo(g0)) + " → " + JSON.stringify(mo(gFix)));
  // หน้าจอต้องต่อสายครบ (ช่องกรอก → opt → สูตรข้อ → เปลี่ยนรุ่นล้างค่า)
  const cli = fs.readFileSync(new URL("../src/components/Calculator40Client.tsx", import.meta.url), "utf8");
  ok("หน้าคิดราคา: ส่ง motorSell/motorPct เข้า engine", cli.includes("motorSell: Number(motorSell)") && cli.includes("motorPct: Number(motorPct)"));
  ok("หน้าคิดราคา: เก็บลงสูตรข้อ (Rev/แก้ย้อนหลังได้)", cli.includes("addons, motorSell, motorPct, fixedPanes") && cli.includes("setMotorSell(r.motorSell"));
  ok("หน้าคิดราคา: เปลี่ยนรุ่นแล้วล้างราคามอเตอร์ที่แก้ไว้", cli.includes('setMotorSell(""); setMotorPct("");'));
  ok("หน้าคิดราคา: โชว์ทุน/กำไรมอเตอร์", cli.includes("motor.cost") && cli.includes("motor.profit") && cli.includes("ราคาขายมอเตอร์"));
  // QA 12 ก.ย.69: % ติดลบจนราคาต่ำกว่า 0 = ไม่รับ และห้ามติดธง "แก้ราคาเอง" (จอเคยขึ้นว่าแก้แล้วทั้งที่ราคาเท่าไฟล์)
  const mNeg = V({ p: 2, addons: { velora_motor: {} }, motorPct: -150 });
  ok("% ติดลบเกิน −100 → ราคาเท่าไฟล์ + ไม่ติดธงแก้มือ", mo(mNeg).sell === 28300 && mo(mNeg).edited === false, JSON.stringify(mo(mNeg)));
  ok("% −50 (ลดราคาได้จริง) ยังใช้ได้", mo(V({ p: 2, addons: { velora_motor: {} }, motorPct: -50 })).sell === 7700,
    JSON.stringify(mo(V({ p: 2, addons: { velora_motor: {} }, motorPct: -50 }))));
  // เศษสตางค์: ผลรวมรายบรรทัดต้องเท่ายอดที่กรอกเป๊ะ (ประตูรั้ว = มอเตอร์ 2 บรรทัด)
  for (const target of [53333.33, 40000, 12345.67]) {
    const g = G({ addons: { gate_motor: 1 }, motorSell: target });
    const sum = (g.lines || []).filter((l) => l.fixedSell).reduce((s, l) => s + (l.sellFixed != null ? l.sellFixed : l.amount), 0);
    ok("ผลรวมบรรทัดมอเตอร์ = ยอดที่กรอก " + target, Math.abs(sum - target) < 0.005, sum + " vs " + target);
  }
}

// ── ⑧ น้ำหนักบาน + เลือกมอเตอร์อัตโนมัติ ─────────────────────────────
//   เจ้าของสั่ง 8 ก.ย.69 "คำนวณ นน.บาน แล้วให้เว็บเลือกออโต้ให้ได้ไหม"
//   น้ำหนัก = อลู(ยาวตัดจริง × กก./เส้น ÷ ความยาวเส้น) + กระจก(พื้นที่ × ความหนา × 2.5)
console.log("\n═══ ⑧ น้ำหนักบาน → เลือกขนาดมอเตอร์เอง ═══");
{
  const W = (id, o) => computeCost(PB, PRODUCTS[id], { glassType: "เขียว 6มม.", ...o });
  const mline = (r) => (r.lines || []).find((l) => /ออโต้บานยก|มอเตอร์หลังคาเลื่อน/.test(l.name || "")) || {};
  const warn = (r) => (r.lines || []).filter((l) => l.cat === "warn").map((l) => l.name).join(" | ");

  // กระจกเขียว 6 มม. 1 ตร.ม. = 15 กก. เป๊ะ (2.5 × 6)
  const g1 = W("fixed", { w: 100, h: 100, p: 1 });
  ok("กระจก 6 มม. 1 ตร.ม. = 15 กก.", g1.weight.glass === 15, String(g1.weight.glass));
  const g2 = W("fixed", { w: 100, h: 100, p: 1, glassType: "ลามิเนต 5+5 ฟิล์ม 0.38" });
  ok("ลามิเนต 5+5 = กระจก 10 มม. → 25 กก.", g2.weight.glass === 25 && g2.weight.glassMM === 10, g2.weight.glass + " / " + g2.weight.glassMM);
  const g3 = W("fixed", { w: 100, h: 100, p: 1, glassType: "อินซูเลท 6+6+6มม." });
  ok("อินซูเลท 6+6+6 = เนื้อกระจก 12 มม. (ไม่นับช่องอากาศ)", g3.weight.glassMM === 12, String(g3.weight.glassMM));

  // น้ำหนักต้องนิ่งเมื่อเปลี่ยนกำไร (เป็นสเปค ไม่ใช่ราคา)
  ok("น้ำหนักไม่ขยับตามกำไร", W("banyok", { w: 200, h: 200, p: 1, profitPct: 50 }).weight.total === W("banyok", { w: 200, h: 200, p: 1, profitPct: 200 }).weight.total);

  // เลือกอัตโนมัติ
  const small = W("banyok", { w: 150, h: 150, p: 1, addons: { motor: "auto" } });
  ok("บานยกเล็ก (" + small.weight.total + " กก.) → เลือก 80 กก.", /บานยก 80 กก/.test(mline(small).name || ""), mline(small).name || warn(small));
  const big = W("banyok", { w: 300, h: 250, p: 1, addons: { motor: "auto" } });
  ok("บานยกใหญ่ (" + big.weight.total + " กก.) → เลือก 300 กก.", /บานยก 300 กก/.test(mline(big).name || ""), mline(big).name || warn(big));
  ok("เลือกอัตโนมัติแล้วบอกน้ำหนักที่ใช้ตัดสินใจด้วย", /เลือกอัตโนมัติจากน้ำหนักบาน/.test(mline(big).name || ""), mline(big).name || "");

  // เลือกเองแล้วเกินพิกัด = คิดเงินได้ แต่ต้องติดคำเตือนที่ชื่อบรรทัด
  //   17 ก.ย.69 เจ้าของสั่งให้เลือกได้แม้ไม่ตรงเงื่อนไข (เดิมเช็ค !amount + cat:'warn')
  const over = W("banyok", { w: 300, h: 250, p: 1, addons: { motor: "80" } });
  ok("เลือก 80 กก. เองแต่บานหนักเกิน → คิดเงิน + เตือนเกินพิกัด",
    mline(over).amount > 0 && /เกินพิกัด/.test(mline(over).name || ""), mline(over).name || warn(over));

  // หนักเกินตัวใหญ่สุด = เตือน ไม่เดา
  const huge = W("fold_lift", { w: 700, h: 280, p: 6, addons: { motor: "auto" } });
  ok("หนักเกิน 300 กก. → เตือน ไม่เลือกให้มั่ว", /เกินมอเตอร์ตัวใหญ่สุด/.test(warn(huge)), warn(huge));

  // 🐞 QA 8 ก.ย.69 #1 — แผ่นแทนกระจก (คอมโพสิต/ลูกฟูก/เกล็ด Z) ไฟล์ไม่มีน้ำหนัก → ต้องเตือน ไม่ใช่นับ 0 เงียบ
  const pan = W("banyok", { w: 200, h: 250, p: 1, glassType: "แผ่นคอมโพสิต", addons: { motor: "auto" } });
  ok("แผ่นคอมโพสิต: ขึ้นเตือนว่ายังไม่มีน้ำหนัก", (pan.weight.missing || []).some((m) => /แผ่นคอมโพสิต/.test(m)), JSON.stringify(pan.weight.missing));
  ok("แผ่นคอมโพสิต: ไม่เลือกมอเตอร์ให้มั่ว", !mline(pan).amount && /น้ำหนักยังไม่ครบ/.test(warn(pan)), warn(pan));

  // 🐞 QA 8 ก.ย.69 #2 — auto เลือกไม่สำเร็จ = ไม่มีมอเตอร์ → เซนเซอร์กันฝนต้องไม่โผล่ทั้ง engine และ UI
  const noW = W("banyok", { w: 200, h: 200, p: 1, glassType: "กระจกเงาทอง", addons: { motor: "auto", rain_sensor: "yes" } });
  ok("auto ล้มเหลว: ไม่มีบรรทัดเซนเซอร์กันฝน (engine)", !(noW.lines || []).some((l) => l.cat === "addon" && /เซนเซอร์กันฝน/.test(l.name || "")), warn(noW));
  ok("auto ล้มเหลว: UI ก็ต้องไม่โชว์เซนเซอร์ (motorSizeOk เดียวกัน)", motorSizeOk("auto", noW.weight, [80, 300]) === false);
  const okW = W("banyok", { w: 200, h: 200, p: 1, addons: { motor: "auto", rain_sensor: "yes" } });
  ok("auto สำเร็จ: เซนเซอร์กันฝนขึ้นตามปกติ", (okW.lines || []).some((l) => l.cat === "addon" && /เซนเซอร์กันฝน/.test(l.name || "")));
  ok("auto สำเร็จ: UI เห็นตรงกับ engine", motorSizeOk("auto", okW.weight, [80, 300]) === true);
  // motorSizeOk ยังเป็นตัวบอก "เกินพิกัดไหม" เหมือนเดิม (ใช้ตัดสินโหมดอัตโนมัติ + ป้ายเตือน)
  //   แต่ 17 ก.ย.69 เป็นต้นไป UI ไม่ใช้มันซ่อนออปชั่นร่วมแล้ว — เลือกรุ่นเองก็ถือว่ามีมอเตอร์
  ok("เลือก 80 เองแต่เกินพิกัด: motorSizeOk ยังบอกว่าเกิน (ไว้ขึ้นป้ายเตือน)", motorSizeOk("80", big.weight, [80, 300]) === false);

  // เผื่อความปลอดภัย 80% ของพิกัด (เจ้าของสั่ง 8 ก.ย.69 "เผื่อ")
  // เวฟ 8 (16 ก.ย.69): บานยกหักค่าเข้ามุมตามไฟล์ v1 → 180×180 น้ำหนักลดจาก 65.94 เหลือ 63.37 กก. (ต่ำกว่าเกณฑ์เผื่อ 64)
  //   เลื่อนจุดทดสอบเป็น 185×185 = 66.53 กก. เพื่อให้ยังทดสอบ "กลไกเผื่อ 80%" ได้จริง
  const mid = W("banyok", { w: 185, h: 185, p: 1, addons: { motor: "auto" } });
  ok("บาน " + mid.weight.total + " กก. เกิน 80% ของ 80 (=64) → ขยับขึ้น 300", /บานยก 300 กก/.test(mline(mid).name || ""), mline(mid).name || warn(mid));
  // 17 ก.ย.69: เกินพิกัดแล้วยังคิดเงิน → คำเตือนย้ายจากบรรทัด cat:'warn' มาอยู่ท้ายชื่อบรรทัดมอเตอร์
  ok("เลือก 80 เองตอนน้ำหนัก 66.53 → เตือนเกินพิกัด (เผื่อแล้วรับได้ 64)",
    /เกินพิกัด/.test(mline(W("banyok", { w: 185, h: 185, p: 1, addons: { motor: "80" } })).name || ""));
  ok("ป้ายบอก % เผื่อด้วย", pickMotorByWeight(small.weight, [80, 300]).pct === 80, String(pickMotorByWeight(small.weight, [80, 300]).pct));

  // แผ่นมุงหลังคา — เจ้าของให้น้ำหนัก 7 ตัว 8 ก.ย.69 (เมทัลชีทขอติดไว้ก่อน)
  const rv = W("roof_slide", { w: 400, h: 250, p: 1, material: "ไวนิล", addons: { slide_motor: { kw: "auto" } } });
  // 26 ก.ย.69 โมเดลใหม่: ไม่กรอก fixw = ผืนเลื่อนล้วน (มอเตอร์ลากทั้งผืน) → ชุดที่มีส่วนติดตายต้องกรอก fixw
  //   ผืนรวม 550×150 · ฟิก 400 → บานเลื่อน 150×150 = ชุดเดิมที่เคยใช้เป็นตัวอ้างอิงน้ำหนัก
  const rvFix = W("roof_slide", { w: 550, h: 150, p: 1, form: "เลื่อนข้าง", material: "ไวนิล", spec: { fixw: 400 }, addons: { slide_motor: { kw: "auto" } } });
  ok("หลังคาไวนิล: คิดน้ำหนักแผ่นได้ (7 กก./ตร.ม.)", rv.weight.sheet > 0, String(rv.weight.sheet));
  ok("หลังคาเลื่อน: 'น้ำหนักที่ต้องยก' = เฉพาะส่วนเลื่อน ไม่ใช่ทั้งผืน", rvFix.weight.load > 0 && rvFix.weight.load < rvFix.weight.total, rvFix.weight.load + " / " + rvFix.weight.total);
  ok("ผืนเลื่อนล้วน (ไม่มีฟิก): ต้องลากทั้งผืน = น้ำหนักรวม", Math.abs(rv.weight.load - rv.weight.total) < 0.01, rv.weight.load + " / " + rv.weight.total);
  const mt = W("roof_slide", { w: 400, h: 250, p: 1, material: "เมทัลชีท EPS 2 นิ้ว PVC", addons: { slide_motor: { kw: "auto" } } });
  ok("เมทัลชีท: ยังไม่มีน้ำหนัก → เตือนให้เลือกมอเตอร์เอง", (mt.weight.missing || []).some((m) => /เมทัลชีท/.test(m)), JSON.stringify(mt.weight.missing).slice(0, 90));
  ok("หลังคาไวนิล: คิดน้ำหนักโครงได้ (BOX_KG ครบ 9 ก.ย.69)", rv.weight.box > 0, String(rv.weight.box));
  ok("หลังคาไวนิล: ข้อมูลครบ → เลือกมอเตอร์ให้ได้จริง", /มอเตอร์หลังคาเลื่อน \d+ กก/.test(mline(rv).name || ""), mline(rv).name || warn(rv));
  // น้ำหนักโครงต้องคิดตาม "ยาวตัดจริง" ไม่ใช่ตามเส้นที่ซื้อ (จันทันบานเลื่อนยาว 1.5 ม. ไม่ใช่ 6 ม.)
  //   เลื่อน 150×150 ไวนิล: แผ่น 2.25 ตร.ม. × 7 = 15.75 กก. · โครง 12.10 กก. → ลากรวม 27.85 กก.
  // เวฟ 5 (16 ก.ย.69): 32.8 → 27.85 เพราะถอด "กล่องเหล็ก 1×1 (เลื่อน)" ออกตามชีต "คิดทุน หลังคาเลื่อน" K6 = 0
  //   (โน้ตในชีต: "บานเลื่อนไม่ใช้เสาเหล็ก แขวนกับราง") — เหล็ก 4.5 ม. × 6.6/6 = 4.95 กก. ที่หายไปคือก้อนนี้
  // 21 ก.ย.69: 27.85 → 27.71 เพราะน้ำหนักกล่องยึดชีต "น้ำหนักโปรไฟล์" ทั้งชีต (แปคู่ 1×1½ = 1.992 · แซด 4" = 4.062 · แปเดี่ยว 1.6×1.6 = 3.96)
  ok("น้ำหนักโครงคิดตามยาวตัดจริง ไม่ใช่ 6 ม./เส้น", Math.abs(rvFix.weight.load - 27.71) < 0.05, String(rvFix.weight.load));

  // 🐞 QA 8 ก.ย.69 — น้ำหนักโครงกล่องต้องนับเฉพาะรุ่นที่ประกาศ weightSpec
  //   ไม่งั้นวันที่เจ้าของเติม BOX_KG น้ำหนักจะแอบไปโผล่ที่หลังคาทรงอื่น (รางน้ำอลูใช้ box เดียวกัน)
  {
    const PB2 = JSON.parse(JSON.stringify(PB));
    PB2.BOX_KG = { "กล่อง|4": 5, "กล่อง|1.6X4": 6 };
    const box = (id) => computeCost(PB2, PRODUCTS[id], { w: 400, h: 250, p: 1, glassType: "เขียว 6มม.", material: "ไวนิล" }).weight.box;
    ok("เติม BOX_KG แล้ว: หลังคาเลื่อนนับน้ำหนักโครงได้", box("roof_slide") > 0, String(box("roof_slide")));
    for (const id of ["roof", "roof_gable", "glasshouse"])
      ok("เติม BOX_KG แล้ว: " + id + " ต้องไม่นับตาม (ไม่มี weightSpec)", box(id) === 0, String(box(id)));
  }

  // หลังคาเลื่อน: โครงกล่องยังไม่มีน้ำหนักในไฟล์ → ห้ามเดา
  ok("หลังคาเลื่อน: น้ำหนักไม่ครบ (เมทัลชีท) → ไม่เลือกให้ ขึ้นเตือนแทน", /น้ำหนักยังไม่ครบ/.test(warn(mt)), warn(mt));
  ok("หลังคาเลื่อน: เลือกขนาดเองยังใช้ได้ตามปกติ", (W("roof_slide", { w: 400, h: 250, p: 1, addons: { slide_motor: { kw: "300" } } }).lines || []).some((l) => /มอเตอร์หลังคาเลื่อน 300/.test(l.name || "")));
}

// ── ⑨ มอเตอร์บานกระทุ้ง — เลือกรุ่นตามขนาด กว้าง×ยื่น ต่อบาน (เจ้าของอัปเดต 9 ก.ย.69) ──
console.log("\n═══ ⑨ มอเตอร์บานกระทุ้ง — รุ่น/ขนาดที่ทำได้ ═══");
{
  const A = (w, h, p, sel) => computeCost(PB, PRODUCTS.awning, { w, h, p, glassType: "เขียว 6มม.", addons: { awn_auto: sel } });
  const mo = (r) => (r.lines || []).find((l) => /ชุดออโต้กระทุ้ง/.test(l.name || "")) || {};
  const wn = (r) => (r.lines || []).filter((l) => l.cat === "warn").map((l) => l.name).join(" | ");

  // ราคาขายขั้นต่ำต่อบาน (ฟิกตามไฟล์)
  for (const [k, want] of [["choke30", 20000], ["choke50", 20000], ["choke80", 22000], ["chain1", 18000], ["chain2", 22000]])
    ok("ขาย " + k + " = " + want.toLocaleString() + "/บาน", PB.AWN_MOTOR[k].sell === want, String(PB.AWN_MOTOR[k].sell));

  // เลือกอัตโนมัติตามขนาด (ไล่ตาม AWN_MOTOR_ORDER — เล็กไปใหญ่ โช้คก่อนโซ่)
  for (const [w, h, p, want] of [
    [100, 100, 1, "โช้ค เปิด 30"],     // 100×100 — โช้ค 30 พอดี
    [80, 120, 1, "โช้ค เปิด 50"],      // สูง 120 เกินโช้ค 30 (max 110)
    [180, 180, 1, "โช้ค เปิด 80"],     // ใหญ่เกินโช้ค 50
    [200, 100, 1, "โซ่คู่ เปิด 40"],   // กว้าง 200 เตี้ย 100 — โช้คไม่ได้ (ต้องสูง ≥115)
    [60, 60, 1, "โซ่เดี่ยว 50"],       // เตี้ย 60 — มีแต่โซ่เดี่ยวที่ต่ำสุด 55
  ]) ok("บาน " + w + "×" + h + " → " + want, (mo(A(w, h, p, "auto")).name || "").includes(want), mo(A(w, h, p, "auto")).name || wn(A(w, h, p, "auto")).slice(0, 60));

  // เกินทุกรุ่น = เตือน ไม่คิดเงิน
  ok("บาน 50×50 เล็กเกินทุกรุ่น → เตือน ไม่คิดเงิน", !mo(A(50, 50, 1, "auto")).amount && /ไม่มีรุ่นไหนทำได้/.test(wn(A(50, 50, 1, "auto"))), wn(A(50, 50, 1, "auto")).slice(0, 60));
  ok("บาน 300×300 ใหญ่เกินทุกรุ่น → เตือน", !mo(A(300, 300, 1, "auto")).amount && /ไม่มีรุ่นไหนทำได้/.test(wn(A(300, 300, 1, "auto"))));

  // เลือกรุ่นเองแล้วขนาดไม่เข้าเกณฑ์ = คิดเงินได้ + เตือน + บอกรุ่นที่ใช้ได้
  //   17 ก.ย.69 เจ้าของสั่ง "เลือกได้แม้ไม่ตรงเงื่อนไข" + "เซนเซอร์ฝนต้องไม่หาย"
  //   ⇒ คำเตือนย้ายมาต่อท้ายชื่อบรรทัดชุดออโต้ (เดิมเป็นบรรทัด cat:'warn' แทนราคา)
  const bad = A(100, 100, 1, "choke80");
  ok("เลือกโช้ค 80 เองแต่บานเล็กไป → คิดเงิน + เตือน", mo(bad).amount > 0 && /ทำได้ 90×115/.test(mo(bad).name || ""), (mo(bad).name || wn(bad)).slice(0, 80));
  ok("เตือนแล้วบอกด้วยว่ารุ่นไหนใช้ได้", /ใช้ได้:/.test(mo(bad).name || ""), (mo(bad).name || "").slice(0, 110));
  ok("บานกระทุ้งเลือกรุ่นไม่เข้าเงื่อนไข: เซนเซอร์กันฝนต้องไม่หาย",
    (computeCost(PB, PRODUCTS.awning, { w: 100, h: 100, p: 1, glassType: "เขียว 6มม.", addons: { awn_auto: "choke80", rain_sensor: "yes" } }).lines || [])
      .some((l) => l.cat === "addon" && /เซนเซอร์กันฝน/.test(l.name || "")));

  // ขนาดคิดต่อบาน ไม่ใช่ทั้งชุด
  ok("กว้าง 240 ซม. 2 บาน = 120 ซม./บาน (ไม่ใช่ 240)", /120×150/.test(mo(A(240, 150, 2, "auto")).name || ""), mo(A(240, 150, 2, "auto")).name || "");

  // โช้ค 30 — เจ้าของเคาะ 9 ก.ย.69 "ตั้งทุนเท่า 50" (3,575) → ไม่ต้องเตือนเรื่องทุนอีก
  ok("โช้ค 30 ทุนเท่าโช้ค 50", PB.MOTOR["กระทุ้ง โช้ค30"] === PB.MOTOR["กระทุ้ง โช้ค50"], String(PB.MOTOR["กระทุ้ง โช้ค30"]));
  ok("โช้ค 30 ไม่มีคำเตือนเรื่องทุนแล้ว", !/ยังไม่มีราคาทุนในไฟล์/.test(wn(A(100, 100, 1, "choke30"))), wn(A(100, 100, 1, "choke30")).slice(0, 60));
  ok("โช้ค 30 ราคาขาย 20,000 · ทุน 5,275 (3,575 + ค่าส่ง)", mo(A(100, 100, 1, "choke30")).amount === 20000 && mo(A(100, 100, 1, "choke30")).cost === 5275,
    mo(A(100, 100, 1, "choke30")).amount + " / " + mo(A(100, 100, 1, "choke30")).cost);
  // กลไกเตือน "ไม่มีทุน" ต้องยังทำงาน ถ้ามีรุ่นใหม่ที่ยังไม่ได้เติมทุน
  ok("กลไกเตือน 'ไม่มีทุน' ยังอยู่ (ลองถอดทุนออก)", (() => {
    const PB3 = JSON.parse(JSON.stringify(PB)); delete PB3.MOTOR["กระทุ้ง โช้ค30"];
    const r = computeCost(PB3, PRODUCTS.awning, { w: 100, h: 100, p: 1, glassType: "เขียว 6มม.", addons: { awn_auto: "choke30" } });
    return (r.lines || []).some((l) => l.cat === "warn" && /ยังไม่มีราคาทุนในไฟล์/.test(l.name || ""));
  })());

  // 🐞 QA 9 ก.ย.69 — ทุกจุดที่เรียก <AddonsSection> ต้องส่ง size ให้ครบ
  //   ห้องกระจก G6 เคยไม่ส่ง → หน้าจอเห็นบาน "0×0" เตือนผิดตลอด + เซนเซอร์กันฝนไม่โผล่ให้เลือกเลย
  //   (ราคาไม่พัง เพราะเอนจินอ่านขนาดจาก pane เอง — พังเฉพาะฝั่ง UI จึงไม่มีเทสไหนจับได้)
  {
    for (const file of ["src/components/Calculator40Client.tsx", "src/components/calculator40/RoomComposer.tsx"]) {
      const src = fs.readFileSync(file, "utf8");
      // นับเฉพาะ JSX จริง (ขึ้นบรรทัดใหม่หลังชื่อคอมโพเนนต์) ไม่นับที่อ้างในคอมเมนต์หัวไฟล์
      //   ตัดแต่ละ element ให้จบที่ "/>" ของตัวมันเอง ไม่งั้นจะไปเห็น size ของ element ถัดไปแล้วผ่านฟรี
      const calls = src.split(/<AddonsSection\s*\n/).slice(1).map((c) => c.slice(0, c.indexOf("/>")));
      const has = (c) => /\bsize=\{/.test(c);
      ok(file.split("/").pop() + ": <AddonsSection> ทุกจุดส่ง size", calls.length > 0 && calls.every(has),
        calls.length + " จุด · ส่ง size " + calls.filter(has).length);
    }
  }

  // ขนาดไม่เข้าเกณฑ์ = ไม่มีมอเตอร์ → เซนเซอร์กันฝนต้องไม่โผล่ (กฎออปชั่นลูก)
  const noM = computeCost(PB, PRODUCTS.awning, { w: 50, h: 50, p: 1, glassType: "เขียว 6มม.", addons: { awn_auto: "auto", rain_sensor: "yes" } });
  ok("ขนาดไม่เข้าเกณฑ์: ไม่มีเซนเซอร์กันฝนตามมา", !(noM.lines || []).some((l) => l.cat === "addon" && /เซนเซอร์กันฝน/.test(l.name || "")));
}

// ── ⑩ % กำไรค่าของตั้งต้น (R4.1) — เจ้าของเคาะ 10 ก.ย.69 ─────────────────────────────
//   "ถ้าราคาไม่เท่าคอลัมน์ราคาขายรวมทั้งชุด ให้ set default กำไรของราคาทุนเอาให้มันเท่า"
//   ต้องแตะเฉพาะฝั่ง "ค่าของ" · ค่าแรงขายล็อกตามตาราง · มอเตอร์ขายฟิกต้องไม่ถูกคูณตาม
//   % ที่โชว์ต้องเอาไปคูณทุนแล้วได้ราคาจริง (บั๊กเดิม: โชว์ 47% แต่ราคา = ทุน × 1.96 — เจ้าของจับได้)
console.log("\n═══ ⑩ % กำไรค่าของตั้งต้น (R41.matPct) ═══");
{
  const R = (id, o, pb) => computeCost(pb || PB, PRODUCTS[id], { w: 200, h: 200, p: 1, glassType: "เขียว 6มม.", ...o });
  // 13 ต.ค.69 รุ่นที่มีกำไรสุทธิ (R41.net) ไม่ใช้ matPct แล้ว → ตัวช่วยนี้ปิด net ของรุ่นนั้น เพื่อทดสอบกลไก % สำรอง
  const withPct = (id, pct) => { const p = JSON.parse(JSON.stringify(PB)); p.R41.matPct[id] = { _: pct }; if (p.R41.net) delete p.R41.net[id]; return p; };
  const netOf = (r) => { const sT = r.sell.withInstall, cT = r.cost.total + (r.labor.prod || 0) + (r.labor.install || 0); return ((sT - sT * 30 / 130 - cT) / sT) * 100; };
  ok("ไม่เหลือ matAdjPct ค้างใน PB.SELL (เลขที่ไม่มีผลแล้ว หลอกคนแก้)", Object.values(PB.SELL.products).every((x) => x.matAdjPct == null));

  for (const id of ["sms_slide", "open_door", "pivot", "awning", "banyok", "fold_euro", "fold_lift", "fixed", "curve_fixed", "bansolid"]) {
    // % ตั้งต้นตามแบบย่อยของค่าตั้งต้นรุ่น (บานโซลิดแยก 1/2 ชั้น) — ไม่มีแบบย่อย = ค่าทั้งรุ่น
    const vk0 = (R(id, {}).sellModel || {}).vk, M0 = PB.R41.matPct[id] || {};
    const m0 = vk0 && M0[vk0] != null ? M0[vk0] : M0._;
    ok(id + ": มี % ค่าของตั้งต้น", typeof m0 === "number", String(m0));
    const lo = R(id, {}, withPct(id, m0 - 20)), hi = R(id, {}, withPct(id, m0 + 20));
    ok(id + ": ปรับ % แล้วทุนไม่ขยับ", lo.cost.total === hi.cost.total);
    ok(id + ": % ขึ้น → ค่าของ (ขาย) ขึ้น", hi.sell.parts.mat > lo.sell.parts.mat, lo.sell.parts.mat + " → " + hi.sell.parts.mat);
    ok(id + ": % ขึ้น → ค่าแรงขาย 2 ก้อนนิ่ง", lo.sell.parts.prod === hi.sell.parts.prod && lo.sell.parts.inst === hi.sell.parts.inst);
    // 13 ต.ค.69 กำไรสุทธิตาราง R4.1 เป็นตัวตัดสิน → ราคาตั้งต้นต้องได้กำไรสุทธิ = ตาราง (ปัดร้อยขึ้นได้ไม่เกิน ~1%)
    const r0 = R(id, {}), nt = r0.sellModel.net, nv = netOf(r0);
    ok(id + ": กำไรสุทธิ = ตาราง R4.1 (" + nt + "%)", nt != null && nv >= nt - 0.01 && nv < nt + 1, nv.toFixed(2) + "%");
  }

  // % ที่โชว์ต้องคูณกลับได้ราคาจริงทุกก้อน
  for (const [id, o] of [["sms_slide", { w: 300, h: 250, p: 2, form: "อิสระ" }], ["slimlux", { w: 250, h: 240, p: 2, form: "อิสระ", color: "white", colorKey: "white" }],
    ["open_door", {}], ["awning", {}], ["banyok", {}], ["fold_euro", {}], ["curve_fixed", {}], ["fixed", {}], ["bansolid", {}], ["roof", { w: 400, h: 200, material: "ไวนิล" }]]) {
    const r = R(id, o), tag = id + " " + (o.w || 200) + "×" + (o.h || 200);
    // 30 ต.ค.69 ปัดรอบเดียว: % ที่โชว์ถอยจากฐานจริง (ทศนิยม 1 ตำแหน่ง) → คูณกลับคลาดได้ไม่เกิน 1 ช่องร้อย
    ok(tag + ": ค่าของขาย ≈ ปัดร้อย(ทุน × (1 + % ที่โชว์)) (±100)", Math.abs(r.sell.beforeLabor - Math.ceil(r.cost.total * (1 + r.profit3.mat / 100) / 100) * 100) <= 100, r.sell.beforeLabor + " (%=" + r.profit3.mat + ")");
    ok(tag + ": % ค่าผลิต = ขาย ÷ ทุน − 1", !(r.labor.prod > 0) || r.profit3.prod === Math.round((r.sell.parts.prod / r.labor.prod - 1) * 100), r.profit3.prod + " · " + r.sell.parts.prod + "/" + r.labor.prod);
    ok(tag + ": % ค่าติดตั้ง = ขาย ÷ ทุน − 1", !(r.labor.install > 0) || r.profit3.inst === Math.round((r.sell.parts.inst / r.labor.install - 1) * 100), r.profit3.inst + " · " + r.sell.parts.inst + "/" + r.labor.install);
  }

  // กดแก้ % เองทีละก้อน (profitEdit) — ก้อนที่แตะต้องมีผล · ก้อนที่ไม่แตะคงตามตาราง
  for (const id of ["sms_slide", "awning", "banyok"]) {
    const base = R(id, {});
    const mat = (pp) => R(id, { profitEdit: { mat: true }, profitMat: pp });
    ok(id + ": แก้ % ค่าของ 50 → 200 ราคาขยับจริง", mat(50).sell.withInstall < mat(200).sell.withInstall, mat(50).sell.withInstall + " → " + mat(200).sell.withInstall);
    ok(id + ": แก้ % ค่าของ → ค่าแรงขายยังตามตาราง", mat(200).sell.parts.prod === base.sell.parts.prod && mat(200).sell.parts.inst === base.sell.parts.inst);
    const pe = R(id, { profitEdit: { prod: true }, profitProd: 300 });
    ok(id + ": แก้ % ค่าผลิต 300 → ค่าผลิต = ทุน × 4", pe.sell.parts.prod === Math.round(base.labor.prod * 4), pe.sell.parts.prod + " vs " + Math.round(base.labor.prod * 4));
    ok(id + ": แก้ % ค่าผลิต → ค่าติดตั้ง + ค่าของ (ก่อนค่าแรง) นิ่ง", pe.sell.parts.inst === base.sell.parts.inst && pe.sell.beforeLabor === base.sell.beforeLabor);
    ok(id + ": ใบเก่า (profitManual ล้วน) = ทั้ง 3 ก้อนตาม % ที่กรอก",
      R(id, { profitManual: true, profitMat: 100, profitProd: 100, profitInst: 100 }).sell.parts.inst === Math.round(base.labor.install * 2));
  }

  // ไม่ตีกับมอเตอร์ — มอเตอร์ขายฟิก ต้องไม่ถูกคูณด้วย % ค่าของ
  {
    const noM = R("banyok", {}), withM = R("banyok", { addons: { motor: "auto" } });
    const mLine = (withM.lines || []).find((l) => /ออโต้บานยก/.test(l.name || "")) || {};
    ok("บานยก: ส่วนต่างขาย = ราคามอเตอร์เป๊ะ (ไม่โดนคูณกำไรค่าของ)",
      withM.sell.withInstall - noM.sell.withInstall === mLine.amount, (withM.sell.withInstall - noM.sell.withInstall) + " vs " + mLine.amount);
    const hi = R("banyok", { addons: { motor: "auto" } }, withPct("banyok", 300));
    const mHi = (hi.lines || []).find((l) => /ออโต้บานยก/.test(l.name || "")) || {};
    ok("ดัน % ค่าของเป็น 300 ราคามอเตอร์ยังนิ่ง", mHi.amount === mLine.amount, mHi.amount + " vs " + mLine.amount);
    ok("ดัน % ค่าของแล้วราคารวมขยับจริง", hi.sell.withInstall > withM.sell.withInstall);
  }

  // 🐞 เจ้าของเจอเอง 9 ก.ย.69 "กดเปลี่ยน % ช่องติดตั้ง ช่องอื่นดันเปลี่ยนตาม"
  //   สาเหตุ: state ค้างค่าเก่า (100/100/200) พอสลับเป็นโหมดกรอกเอง จอเลิกอ่านตัวคูณจริง
  //   กันซ้ำ 2 ชั้น — ① ซอร์สต้องสลับโหมดผ่าน seedManual() ที่เดียว ② เอนจินต้องแยก 3 ก้อนจริง
  {
    const src = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
    // ทุกจุดที่สลับเป็นโหมดกรอกเอง ต้องเรียก seedManual() — ห้ามเรียก setProfitManual(true) ลอย ๆ
    const bare = (src.match(/setProfitManual\(true\)/g) || []).length;
    ok("สลับโหมดกรอกเองผ่าน seedManual() ที่เดียว (กัน 3 ช่องกระโดด)", bare === 1, "setProfitManual(true) โผล่ " + bare + " จุด (ต้อง 1 = ในตัว seedManual เอง)");
    ok("seedManual คัดลอกตัวคูณที่โชว์อยู่ครบ 3 ช่องก่อนสลับโหมด",
      /function seedManual\(\) \{[\s\S]{0,220}setProfit\(shownPct\.mat\);[\s\S]{0,80}setProfitProd\(shownPct\.prod\);[\s\S]{0,80}setProfitInst\(shownPct\.inst\);/.test(src));
    ok("ช่อง % ทุกจุดอ่านจาก shownPct (ไม่ใช่ state ดิบ)",
      !/value=\{profit\}|value=\{profitProd\}|value=\{profitInst\}/.test(src), "");

    // เอนจิน: โหมดกรอกเอง 3 ก้อนต้องเป็นอิสระต่อกันจริง — ขยับติดตั้งอย่างเดียว ของ/ผลิต ต้องนิ่ง
    const M = (pm, pp, pi) => computeCost(PB, PRODUCTS.sms_slide,
      { w: 300, h: 250, p: 2, glassType: "เขียว 6มม.", form: "อิสระ", profitManual: true, profitMat: pm, profitProd: pp, profitInst: pi });
    const base = M(113, 109, 106), onlyInst = M(113, 109, 150);
    ok("ขยับ % ติดตั้งอย่างเดียว: ค่าของไม่ขยับ", base.sell.beforeLabor === onlyInst.sell.beforeLabor, base.sell.beforeLabor + " vs " + onlyInst.sell.beforeLabor);
    // ดูที่ก้อนตรง ๆ (sell.parts) — ยอดรวมปัดร้อยทีเดียว เอายอดมาลบกันเศษจะไหลข้ามก้อน
    ok("ขยับ % ติดตั้งอย่างเดียว: ค่าผลิตไม่ขยับ", base.sell.parts.prod === onlyInst.sell.parts.prod, base.sell.parts.prod + " vs " + onlyInst.sell.parts.prod);
    ok("ขยับ % ติดตั้งอย่างเดียว: ค่าติดตั้งขยับจริง", onlyInst.sell.parts.inst > base.sell.parts.inst);
    const onlyMat = M(150, 109, 106);
    ok("ขยับ % ค่าของอย่างเดียว: ค่าติดตั้งไม่ขยับ", base.sell.parts.inst === onlyMat.sell.parts.inst);

    // R4.1: ช่อง % ทุกช่องแก้ผ่าน editPct → ติดธงเฉพาะก้อนที่แตะ (ไม่สลับทั้งหน้าเป็นโหมดกรอกเอง)
    // 14 ต.ค.69 ช่องโชว์/รับกำไรแบบ R4.1 (ขาย − ทุน) ÷ ขาย → editMargin แปลงแล้วส่งต่อ editPct ที่เดียว
    ok("ช่อง % ทุกช่องเรียก editMargin → editPct (ไม่มี seedManual ลอยในช่องกรอก)",
      // 15 ต.ค.69 (e5bcc1fe) เอาช่อง "กำไร ค่าของ %" แถวบนออก เหลือ 5 ช่อง → ตรวจว่าไม่มีช่องไหนเรียก editPct ตรง ๆ แทนนับจำนวน
      !/seedManual\(\); setProfit/.test(src) && (src.match(/editMargin\("(mat|prod|inst)", v\)/g) || []).length >= 3 && !/onChange=\{\(v: string\) => editPct\(/.test(src)
        && /const editMargin = \(k: "mat" \| "prod" \| "inst", v: string\) => editPct\(k, marginToPct\(v\)\)/.test(src),
      String((src.match(/editMargin\("(mat|prod|inst)", v\)/g) || []).length));
    ok("การ์ด 3 ก้อนแก้ผ่าน editMargin ตามชื่อก้อน", /const setPct = \(v: string\) => editMargin\(label === "ค่าของ" \? "mat" : label === "ค่าผลิต" \? "prod" : "inst", v\);/.test(src));
    ok("รุ่น R4.1 ติดธงรายก้อน · ใบเก่าโหมดกรอกเองเริ่มธงครบ 3 ก้อน",
      /if \(isR41Prod\) \{ setProfitEdit\(\(e\) => \(\{ \.\.\.\(e \|\| \(profitManual \? \{ mat: true, prod: true, inst: true \} : \{\}\)\), \[k\]: true \}\)\); set\(v\); return; \}/.test(src));
    ok("คืนค่าตามไฟล์ / เปลี่ยนรุ่น = ล้างธงแก้เอง", /setProfitManual\(false\); setProfitEdit\(null\);/.test(src) && /setProfitInst\(String\(dp\.inst\)\);\s*setProfitEdit\(null\);/.test(src));
    ok("สูตรข้อเก็บ + คืนธงแก้เอง", /profitManual, profitEdit, laborMode,/.test(src) && /setProfitEdit\(r\.profitEdit/.test(src));
    ok("ส่งธงแก้เองให้บานย่อย/ห้องกระจกครบ 3 จุด", (src.match(/edit: profitEdit/g) || []).length === 3, String((src.match(/edit: profitEdit/g) || []).length));
    ok("ส่งธงแก้เองเข้าเอนจิน", /\.\.\.\(profitEdit \? \{ profitEdit \} : \{\}\)/.test(src));
    const pcs = fs.readFileSync("src/lib/calculator40/pane-calc.ts", "utf8");
    ok("pane-calc ส่งธงแก้เองต่อให้เอนจิน", /profitOpt && profitOpt\.edit \? \{ profitEdit: profitOpt\.edit \}/.test(pcs));
  }

  // ⑥ ทุกรุ่นที่มีสูตรราคาขายตามไฟล์ (PB.SELL) ต้องย้ายมาใช้โมเดล R4.1 หมด — ห้ามมีรุ่นตกค้างสูตรเก่า
  {
    // floor_wpc / alu_solid (14–16 พ.ย.69) = สินค้าใหม่ที่ไม่มีในตาราง R4.1 → ใช้ระบบกำไรของไฟล์ตรง ๆ (เป้ากำไรสุทธิ 30%) เทียบ Excel ใน verify-file-calc
    const FILE_SELL = new Set(["floor_wpc", "alu_solid"]);
    const left = Object.keys(PB.SELL.products).filter((id) => PRODUCTS[id] && !FILE_SELL.has(id) && !(R(id, {}).sellModel || {}).r41);
    ok("รุ่นใน PB.SELL ใช้โมเดล R4.1 ครบ", left.length === 0, left.join(", "));
  }
}

// ── ⑫ 3 ก้อนราคาขาย — ค่าแรงขายตรง ★ ตาราง R4.1 · รวมแล้วเท่าราคาขายจริง ─────────────
//   กฎเจ้าของ 10 ก.ย.69 "ค่าแรงทั้งหมด ติดตั้ง ผลิต ควรราคาเท่าในไฟล์ 4.1 เป๊ะ ๆ · อย่าไปเมคราคาค่าแรงเด็ดขาด"
//   ① ทุกแถวในตาราง (scripts/fixtures/r41-rows.json ดึงจาก PDF) ที่ทุนค่าแรงเว็บ = ตาราง → ขายต้องเท่าตารางทุกบาท
//   ② ขนาดนอกตาราง → ทุน × ตัวคูณของแถวอ้างอิง (แถวเดียวกับที่โชว์ใน "ดูวิธีคิด")
//   ③ ขยับกำไรค่าของ / ใส่มอเตอร์ → ค่าแรง 2 ก้อนนิ่ง
console.log("\n═══ ⑫ 3 ก้อนราคาขาย — ค่าแรงตรงตาราง R4.1 · รวมเท่าราคาขาย ═══");
{
  const FX = JSON.parse(fs.readFileSync("scripts/fixtures/r41-rows.json", "utf8")).rows.filter((x) => x.id && x.inputs && PRODUCTS[x.id]);
  let cmp = 0, bad = 0, sumBad = 0;
  for (const x of FX) {
    const r = computeCost(PB, PRODUCTS[x.id], x.inputs);
    const P = r.sell.parts;
    if (Math.abs(P.mat + P.prod + P.inst - r.sell.withInstall) > 0.01) sumBad++;
    for (const [c, s, wc, ws] of [["cP", "sP", r.labor.prod, P.prod], ["cI", "sI", r.labor.install, P.inst]]) {
      if (Math.abs(wc - x.pdf[c]) > 1) continue;   // ทุนค่าแรงเว็บยังไม่ตรงตาราง = เรื่องสูตรค่าแรง (audit-r41-pdf รายงานแยก)
      cmp++;
      if (ws !== x.pdf[s]) { bad++; if (bad <= 5) console.log("     ✗", x.id, x.vk, x.w + "×" + x.h, s, ws, "ตาราง", x.pdf[s]); }
    }
  }
  ok("ค่าแรงขายตรงตาราง R4.1 ทุกช่องที่ทุนตรง (" + cmp + " ช่อง)", cmp > 300 && bad === 0, bad + " ช่องไม่ตรง");
  ok("3 ก้อนบวกกันเท่าราคาขายทุกแถวในตาราง (" + FX.length + " แถว)", sumBad === 0, sumBad + " แถว");

  const CASES = [
    ["sms_slide", { w: 300, h: 250, p: 2, form: "อิสระ" }], ["sms_slide", { w: 600, h: 300, p: 3, form: "อิสระ" }],
    ["open_door", { w: 150, h: 200, p: 1 }], ["pivot", {}], ["awning", { w: 120, h: 120, p: 1 }],
    ["banyok", {}], ["fold_euro", {}], ["fold_lift", {}], ["curve_fixed", { w: 100, h: 50, p: 1 }],
    ["fixed", {}], ["bansolid", {}], ["velora", {}], ["pcdoor", {}], ["banklet", {}], ["gate", {}],
    ["roof", { w: 300, h: 200, p: 1, material: "ไวนิล" }],
    ["roof_gable", { w: 800, h: 600, p: 1, material: "กระจก 5+5" }],
    ["roof_slide", { w: 400, h: 250, p: 1, material: "ไวนิล" }],
    ["louver", { w: 200, h: 240, p: 1 }], ["shower", {}], ["handrail", {}],
  ];
  let off = 0;
  for (const [id, o] of CASES) {
    const r = computeCost(PB, PRODUCTS[id], { w: 200, h: 200, p: 1, glassType: "เขียว 6มม.", ...o });
    const P = r.sell.parts, sm = r.sellModel || {};
    if (!sm.r41) { off++; console.log("     ✗", id, "ไม่ได้ใช้โมเดล R4.1"); continue; }
    for (const [lbl, ref, cost, sell] of [["ผลิต", sm.refProd, r.labor.prod, P.prod], ["ติดตั้ง", sm.refInst, r.labor.install, P.inst]]) {
      if (!(cost > 0)) { if (sell !== 0) { off++; console.log("     ✗", id, lbl, "ทุน 0 แต่ขาย", sell); } continue; }
      if (!ref) { off++; console.log("     ✗", id, lbl, "ไม่มีแถวอ้างอิง"); continue; }
      const want = Math.abs(ref.cost - cost) <= 1 ? ref.sell : Math.round(cost * ref.sell / ref.cost);
      if (sell !== want) { off++; console.log("     ✗", id, lbl, sell, "want", want); }
    }
    if (Math.abs(P.mat + P.prod + P.inst - r.sell.withInstall) > 0.01) { off++; console.log("     ✗", id, "3 ก้อนรวมไม่เท่ายอดขาย"); }
  }
  ok("ขนาดนอกตาราง: ค่าแรงขาย = ทุน × ตัวคูณแถวอ้างอิง (" + CASES.length + " เคส)", off === 0, off + " จุดเพี้ยน");
  {
    const r = computeCost(PB, PRODUCTS.sms_slide, { w: 350, h: 260, p: 2, form: "อิสระ", glassType: "เขียว 6มม." });
    const nodes = PB.R41.labor.sms_slide.filter((n) => !n.small);
    const near = nodes.reduce((a, n) => (Math.abs(n.cP - r.labor.prod) < Math.abs(a.cP - r.labor.prod) ? n : a));
    ok("SMS 350×260: แถวอ้างอิงค่าผลิต = แถวในตารางที่ทุนใกล้สุด", r.sellModel.refProd.cost === near.cP, r.sellModel.refProd.cost + " vs " + near.cP);
  }

  // ก้อนค่าแรงต้องนิ่งเมื่อขยับกำไรค่าของ (กฎ "ไม่ยุ่งกับค่าแรง")
  const pbHi = JSON.parse(JSON.stringify(PB)); pbHi.R41.matPct.sms_slide = { _: PB.R41.matPct.sms_slide._ + 40 }; delete pbHi.R41.net.sms_slide;
  const pbLo = JSON.parse(JSON.stringify(PB)); delete pbLo.R41.net.sms_slide;
  const lo = computeCost(pbLo, PRODUCTS.sms_slide, { w: 300, h: 250, p: 2, glassType: "เขียว 6มม.", form: "อิสระ" });
  const hi = computeCost(pbHi, PRODUCTS.sms_slide, { w: 300, h: 250, p: 2, glassType: "เขียว 6มม.", form: "อิสระ" });
  ok("ดันกำไรค่าของ: ก้อนค่าแรงผลิตไม่ขยับ", lo.sell.parts.prod === hi.sell.parts.prod, lo.sell.parts.prod + " vs " + hi.sell.parts.prod);
  ok("ดันกำไรค่าของ: ก้อนค่าแรงติดตั้งไม่ขยับ", lo.sell.parts.inst === hi.sell.parts.inst, lo.sell.parts.inst + " vs " + hi.sell.parts.inst);
  ok("ดันกำไรค่าของ: ก้อนค่าของขยับจริง", hi.sell.parts.mat > lo.sell.parts.mat);

  // มอเตอร์ขายฟิกต้องลงที่ก้อนค่าของ ไม่ใช่ค่าแรง
  const noM = computeCost(PB, PRODUCTS.banyok, { w: 200, h: 200, p: 1, glassType: "เขียว 6มม." });
  const wM = computeCost(PB, PRODUCTS.banyok, { w: 200, h: 200, p: 1, glassType: "เขียว 6มม.", addons: { motor: "auto" } });
  ok("ใส่มอเตอร์: ก้อนค่าแรงไม่ขยับ", noM.sell.parts.prod === wM.sell.parts.prod && noM.sell.parts.inst === wM.sell.parts.inst);
  ok("ใส่มอเตอร์: 3 ก้อนยังรวมได้เท่าราคาขาย", Math.abs(wM.sell.parts.mat + wM.sell.parts.prod + wM.sell.parts.inst - wM.sell.withInstall) < 0.01);

  // จอต้องอ่านจาก sell.parts ไม่ใช่ลบกันเอง
  const src = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  ok("การ์ดกำไรอ่านก้อนจาก sell.parts", /\["ค่าผลิต",[^\]]*sellParts\.prod\]/.test(src) && /\["ค่าติดตั้ง",[^\]]*sellParts\.inst\]/.test(src));
  ok("ไม่เหลือการลบ mfgOnly − beforeLabor ในการ์ดกำไร", !/setProfitProd, result\.sell\.mfgOnly - result\.sell\.beforeLabor/.test(src));
  ok("ดูวิธีคิดค่าแรง: ใช้ก้อนขายจริง + แถวอ้างอิงในตาราง R4.1",
    /const sell = isProd \? sellParts\.prod : sellParts\.inst;/.test(src) && /sm\.r41 \? \(isProd \? sm\.refProd : sm\.refInst\) : null/.test(src));
}

// ── ⑰ บานโซลิด 1 ชั้น / 2 ชั้น (เจ้าของเคาะ 10 ก.ย.69) ───────────────────────────
//   ชีตคิดทุน B10: โซลิด 1 ชั้น = ลูกฟูกฝั่งเดียว · เส้นคาดตาราง 2 ฝั่งเท่าเดิม (เจ้าของเลือกตามสูตรทุน)
//   ด่านไม่พึ่งเลขเอนจิน: ทุนต่างของ 2 แบบ ต้องเท่าส่วนต่างในตาราง R4.1 (PDF) ทุกขนาด
console.log("\n═══ ⑰ บานโซลิด 1 ชั้น / 2 ชั้น ═══");
{
  const S = (o) => computeCost(PB, PRODUCTS.bansolid, { p: 1, form: "มีธรณี", color: "white", colorKey: "white", ...o });
  const line = (r, re) => (r.lines || []).find((l) => re.test(l.name || "")) || {};
  ok("บานโซลิดมีตัวเลือก แบบโซลิด 1/2 ชั้น (ค่าตั้งต้น 2 ชั้น)", (PRODUCTS.bansolid.specOpts || []).some((o) => o.key === "solidLayer" && o.def === "โซลิด 2 ชั้น" && o.opts.includes("โซลิด 1 ชั้น")));
  const FXS = JSON.parse(fs.readFileSync("scripts/fixtures/r41-rows.json", "utf8")).rows.filter((x) => x.id === "bansolid");
  for (const [w, h] of [[80, 200], [90, 240], [120, 280]]) {
    const two = S({ w, h, spec: { solidLayer: "โซลิด 2 ชั้น" } }), one = S({ w, h, spec: { solidLayer: "โซลิด 1 ชั้น" } });
    const t2 = FXS.find((x) => x.vk === "โซลิด 2 ชั้น" && x.w === w && x.h === h), t1 = FXS.find((x) => x.vk === "โซลิด 1 ชั้น" && x.w === w && x.h === h);
    ok(w + "×" + h + ": ตาราง R4.1 มีทั้ง 2 แบบ", !!(t1 && t2));
    if (!(t1 && t2)) continue;
    const dWeb = two.cost.total - one.cost.total, dPdf = t2.pdf.cM - t1.pdf.cM;
    // 8 ต.ค.69 ลูกฟูกย้ายมาคิดตามเรตแบรนด์ Fuji (491/เส้น แทน 432 ที่ไฟล์ปักไว้) → ส่วนต่าง 2-1 ชั้น โตขึ้น ~13.6%
    //   ตาราง R4.1 (PDF) ของบานโซลิดยังเป็นชุดเก่า — ต้อง regen หลังเจ้าของเคาะราคาลูกฟูกรอบใหม่
    const dWant = Math.round(dPdf * 491 / 432);
    ok(w + "×" + h + ": ทุน 2 ชั้น − 1 ชั้น ≈ ตาราง R4.1 ปรับราคาลูกฟูกใหม่ (" + dWant + ")", Math.abs(dWeb - dWant) <= 25, String(Math.round(dWeb)));
    // สูตรชีตคิดทุน B24 (P=1): ROUNDUP(ROUNDUP(กว้าง/10) × ฝั่ง / INT(600/สูง)) — ปัดขึ้นทั้งก้อน ไม่ใช่ครึ่งหนึ่งเป๊ะ (90×240: 5 กับ 9)
    const corr = (sides) => Math.ceil(Math.ceil(w / 10) * sides / Math.max(1, Math.trunc(600 / h)));
    ok(w + "×" + h + ": ลูกฟูกตามสูตรชีต B24 (1 ชั้น " + corr(1) + " · 2 ชั้น " + corr(2) + " เส้น)",
      line(one, /ลูกฟูก/).qty === corr(1) && line(two, /ลูกฟูก/).qty === corr(2), line(one, /ลูกฟูก/).qty + " / " + line(two, /ลูกฟูก/).qty);
    ok(w + "×" + h + ": เส้นคาดตารางเท่ากัน 2 ฝั่ง", line(one, /เส้นคาด/).qty === line(two, /เส้นคาด/).qty);
    // 14 พ.ย.69 ไฟล์ถอดทุน ข้อ 24 (11 พ.ย.69): โซลิด 1 ชั้น ค่าแรงผลิต+ติดตั้ง −25% (เดิมเท่ากันทั้ง 2 แบบ) · ข้อ 29: ผลิต = 34 ชม. + 1.1666 ชม./ตร.ม. × 87.5
    ok(w + "×" + h + ": ค่าแรงทุน 1 ชั้น = 75% ของ 2 ชั้น", Math.abs(one.labor.prod - two.labor.prod * 0.75) < 0.01 && Math.abs(one.labor.install - two.labor.install * 0.75) < 0.01, one.labor.prod + " / " + two.labor.prod);
    // 16 พ.ย.69 ไฟล์ล่าสุด (บันทึก #27): ผลิต = (16 ชม. + 0.832 ชม./ตร.ม.) × 1.5 คน × 87.5 (เดิม 34 + 1.1666 × 1 คน ของไฟล์ 12 พ.ย.)
    ok(w + "×" + h + ": ค่าแรงผลิต 2 ชั้น = (16 + 0.832 × ตร.ม.) × 1.5 คน × 87.5 ตามไฟล์", Math.abs(two.labor.prod - (16 + 0.832 * w * h / 10000) * 1.5 * 87.5) < 0.01, String(two.labor.prod));
    ok(w + "×" + h + ": 1 ชั้น ใช้แถวอ้างอิง/% ของ 1 ชั้น", one.sellModel.vk === "โซลิด 1 ชั้น" && one.sellModel.refInst && one.sellModel.refInst.vk === "โซลิด 1 ชั้น");
  }
  ok("ไม่เลือก = 2 ชั้น (ใบเก่า)", S({ w: 90, h: 240 }).cost.total === S({ w: 90, h: 240, spec: { solidLayer: "โซลิด 2 ชั้น" } }).cost.total);
  // ใบตัดต้องได้ตัวเลือกไปด้วย — ส่งผ่าน from-recipe
  const fr = fs.readFileSync("src/lib/cutlist/from-recipe.ts", "utf8");
  ok("ใบตัด: ส่งแบบโซลิดจากคิดราคาไปใบตัด", /solidLayer: recipe\.spec\?\.solidLayer === "โซลิด 1 ชั้น" \? "โซลิด 1 ชั้น" : "โซลิด 2 ชั้น"/.test(fr));
}

// ── ⑱ นับเส้นอลูแบบไฟล์ (aluWaste) — Velora · บานระแนงเลื่อน (10 ก.ย.69) ─────────────
//   เลขทุกตัวในบล็อกนี้มาจากชีตคิดทุนใน ถอดทุน_รวมทั้งหมด v20.1.xlsx (ค่าที่ชีตคำนวณไว้) — ไม่ใช่เลขที่เอนจินคิด
console.log("\n═══ ⑱ นับเส้นอลูแบบไฟล์ — Velora · บานระแนงเลื่อน ═══");
{
  const v = computeCost(PB, PRODUCTS.velora, { w: 220, h: 200, p: 1, glassType: "เทมเปอร์ใส 6มม.", color: "white", colorKey: "white" });
  // เวฟ 3 (16 ก.ย.69): ไฟล์ v1 แทรกแถว 17 "ลูกฟูก 2 ทาง ตั้ง+นอน [JR01994]" = 580.32 → ชีต D25 = 8,731.89
  // 8 ต.ค.69 +79.26 = ลูกฟูก 2 ทาง คิดตามเรตแบรนด์ Fuji (491/เส้น) แทนราคาปักในไฟล์ 432
  ok("Velora 220×200 อบขาว: ทุนรวม = ชีต v1 D25 + ลูกฟูกเรตใหม่ 8,811.15", Math.abs(v.cost.total - 8811.15) <= 0.5, String(v.cost.total));
  const q = (r, re) => (r.lines || []).filter((l) => l.cat === "alu" && re.test(l.name || "")).reduce((a, l) => a + Number(l.qty), 0);
  ok("Velora วงกบ = ชีต B15 1.3433 เส้น", Math.abs(q(v, /^วงกบ/) - 1.34333) < 0.001, String(q(v, /^วงกบ/)));
  ok("Velora กรอบบาน = ชีต B16 1.781 เส้น", Math.abs(q(v, /^กรอบบาน/) - 1.781) < 0.001, String(q(v, /^กรอบบาน/)));
  const b = computeCost(PB, PRODUCTS.bar_slide, { w: 600, h: 300, p: 3, form: "ภายนอก", material: "อิสระ", color: "white", colorKey: "white" });
  for (const [re, want, lbl] of [[/^เฟรมบน/, 1.21875, "เฟรมบน B11"], [/^เฟรมข้าง/, 1.21875, "เฟรมข้าง B12"], [/^เฟรมล่างกันน้ำ \(ภายนอก/, 1.21875, "เฟรมล่าง B13"],
    [/^เสากุญแจ/, 1.21875, "เสากุญแจ B14"], [/^เสาเกี่ยวธรรมดา/, 1.21875, "เสาเกี่ยวธรรมดา B15"], [/^เสาเกี่ยวรับแรง/, 1.21875, "เสาเกี่ยวรับแรง B16"],
    [/^ขวางบน/, 2.4375, "ขวาง B17"], [/^ตบปิดเฟรม/, 2.4375, "ตบปิดเฟรม B18"], [/^ตบราง \(ภายนอก/, 3, "ตบราง B19 (เต็มเส้น)"]])
    ok("บานระแนงเลื่อน 600×300 3 บาน: " + lbl + " = " + want + " เส้น", Math.abs(q(b, re) - want) < 0.001, String(q(b, re)));
}

// ── ⑲ E-series — เส้นสีมิว อบทุกสี · ราคาตามไฟล์เท่านั้น ไม่ดึงสโตร์ (เจ้าของ 11 ก.ย.69) ─────────
//   เลขอ้างอิงจากชีต "คิดทุน E-series" v20.1: D29 ทุนรวม 32,125.92 (600×300 3 บาน อบขาว)
//   ค่าอบ = ทุนรวม − (อลู 15,281.69 + กระจก 4,910.4 + อุปกรณ์ 1,010 + สิ้นเปลือง 434 + ค่าเปิดตู้อบ 2,000) = 8,489.83
//   เรตค่าอบจากชีต "อัปเดตราคาอลู": เทา 100 · อบพิเศษ 173 · ลายไม้อบพิเศษ 190
console.log("\n═══ ⑲ E-series — อบทุกสี · ราคาตามไฟล์ ═══");
{
  const BAKE_OF = { white: "white", black: "white", sahara: "sahara", sahara_black: "sahara", aztec: "special", wood_teak: "woodStock", special: "special", wood_special: "woodSpecial" };
  const E = (key, pb, extra = {}) => computeCost(pb || PB, PRODUCTS.eseries, { w: 600, h: 300, p: 3, form: "อิสระ", glassType: "เขียว 6มม.", color: BAKE_OF[key], colorKey: key, ...extra });
  const white = E("white");
  ok("อบขาว 600×300 3 บาน = ชีต D29 32,125.92", Math.abs(white.cost.total - 32125.92) <= 0.5, String(white.cost.total));
  ok("อบขาว: ค่าอบ 8,489.83 (เรตเทา 100 ตามชีต H6)", Math.abs(white.cost.bake - 8489.83) <= 0.5, String(white.cost.bake));
  const kg = 8489.83 / 100;
  const bakeLine = (r) => ((r.lines || []).find((l) => /^ค่าอบสี/.test(l.name || "")) || {}).amount || 0;
  ok("ค่าเปิดตู้อบ 2,000 ทุกสี (ชีต B28)", Object.keys(BAKE_OF).every((k) => E(k).cost.openOven === 2000));
  for (const [k, rate] of [["black", 100], ["sahara", 100], ["sahara_black", 100], ["special", 173], ["aztec", 173], ["wood_teak", 190], ["wood_special", 190]]) {
    const r = E(k);
    ok("สี " + k + ": ค่าอบเรต " + rate + "/กก. ตามชีต", Math.abs(bakeLine(r) - rate * kg) <= 1, bakeLine(r) + " vs " + (rate * kg).toFixed(2));
  }
  // เทา = ขาว × สัดส่วน เทา÷ขาว ไฟล์ v20.1 (เจ้าของ 11 ก.ย.69 "เทาต้องแพงกว่าขาว") — ส่วนต่างคิดบน ค่าเส้น+ค่าอบ ไม่รวมค่าเปิดตู้อบ
  ok("สัดส่วน เทา÷ขาว = 1.073 (เฉลี่ย 109 รหัส B/F ชีตราคาสี v20.1)", PB.GREY_RATIO && PB.GREY_RATIO.ratio === 1.073, JSON.stringify(PB.GREY_RATIO));
  for (const k of ["sahara", "sahara_black"]) {
    const g = E(k), want = (white.cost.alu + white.cost.bake) * (PB.GREY_RATIO.ratio - 1);
    ok("สี " + k + ": แพงกว่าขาว = (ค่าเส้น+ค่าอบ) × 7.3%", Math.abs(g.cost.total - white.cost.total - want) <= 1, (g.cost.total - white.cost.total).toFixed(2) + " vs " + want.toFixed(2));
  }
  // ราคาสโตร์ห้ามทับ — ใส่ราคาปลอมทุกช่องที่มาจากสโตร์ ทุนต้องเท่าเดิมเป๊ะ
  const pbS = JSON.parse(JSON.stringify(PB));
  pbS.SKUPRICE = { ...(pbS.SKUPRICE || {}), JR00456: 999, JR00794: 999, JR00864: 999 };
  pbS.ALUCODE = { ...(pbS.ALUCODE || {}), "E-01": 9999, "E-07E": 9999 };
  pbS.ALUCODE_FROM_STOCK = { "E-01": true, "E-07E": true };
  pbS.ALUCOLOR_STOCK = { "อบขาว": { "E-01": 9999 }, "เทาซาฮาร่า": { "E-01": 9999 } };
  ok("ราคาสโตร์ไม่ทับ E-series (ไม่สต็อก)", E("white", pbS, { stockColor: "อบขาว" }).cost.total === white.cost.total, String(E("white", pbS, { stockColor: "อบขาว" }).cost.total));
  // เรตต่อโลอลูจากสโตร์ (ตัวคูณแบรนด์ SMS) ก็ห้ามทับ — E-series ใช้แบรนด์ SMS ร่วมกับบานเลื่อน SMS ที่สต็อกจริง
  // 8 ต.ค.69 ราคาอลู = น้ำหนัก × เรตแบรนด์ → ตัวที่ต้องขยับคือ PB.ALU_BRAND ไม่ใช่ PB.ALU
  const pbK = JSON.parse(JSON.stringify(PB));
  pbK.ALU = { ...pbK.ALU, SMS: (pbK.ALU_BASE.SMS || 187) + 13 };
  for (const k of Object.keys(pbK.ALU_BRAND.sms)) pbK.ALU_BRAND.sms[k] += 13;
  ok("เรตต่อโลอลูในสโตร์ขยับ → E-series ไม่ขยับ", E("white", pbK).cost.total === white.cost.total, String(E("white", pbK).cost.total));
  ok("เรตต่อโลอลูในสโตร์ขยับ → บานเลื่อน SMS ยังขยับตามปกติ",
    computeCost(pbK, PRODUCTS.sms_slide, { w: 300, h: 250, p: 2, form: "อิสระ", glassType: "เขียว 6มม." }).cost.total !== computeCost(PB, PRODUCTS.sms_slide, { w: 300, h: 250, p: 2, form: "อิสระ", glassType: "เขียว 6มม." }).cost.total);
  ok("ล็อคก้นหอยใช้ราคาไฟล์ 100 (ไม่ใช่สโตร์)", ((E("white", pbS).lines || []).find((l) => l.name === "ล็อคก้นหอย") || {}).unitPrice === 100);
  // รุ่นอื่นยังใช้สโตร์ตามปกติ (ธงไม่รั่ว)
  // 18 ก.ย.69 ราคาไฟล์มาก่อนสโตร์แล้ว (เจ้าของสั่ง) → ตรวจ "ธงไม่รั่ว" ในโหมดสโตร์ (PB.PRICE_SOURCE = "store")
  const pbSs = { ...pbS, PRICE_SOURCE: "store" };
  const sms = computeCost(pbSs, PRODUCTS.sms_slide, { w: 300, h: 250, p: 2, form: "อิสระ", glassType: "เขียว 6มม." });
  const smsBase = computeCost(PB, PRODUCTS.sms_slide, { w: 300, h: 250, p: 2, form: "อิสระ", glassType: "เขียว 6มม." });
  ok("รุ่นอื่น (SMS) ยังดึงราคาสโตร์ได้ตามปกติ", sms.cost.total !== smsBase.cost.total);
  ok("ไม่มีราคาสี E-series ในตารางไฟล์ (คิด ขาว + ค่าอบ ล้วน)", !Object.values(PB.ALUCOLOR_KEY || {}).some((t) => t && t["E-01"] != null) && !Object.values(PB.ALUCOLOR || {}).some((t) => t && t["E-01"] != null));
}

// ── ⑳ ลำดับราคาสี (เจ้าของ 11 ก.ย.69) ─────────────────────────────
//   "อบขาว ดำ ถูกสุด → เทาซาฮาร่า ดำซาฮาร่า → เอสเทคเกรย์ (มีแค่ยูโร) → ไม้สักทอง · มะฮอกกานี/ไวท์โอ๊ค มีแค่ยูโร"
//   ① ทุกรุ่นที่เลือกสีได้ ขนาดตั้งต้น (ราคาไฟล์ ไม่มีสโตร์)  ② สโตร์จำลองเคสที่เคยพังจริง
console.log("\n═══ ⑳ ลำดับราคาสี — ขาว ≤ ดำ < เทา=ดำซาฮาร่า ≤ แอทแทค < ลายไม้ ═══");
{
  const fsx = await import("node:fs");
  const BAKE = { white: "white", black: "white", sahara: "sahara", sahara_black: "sahara", aztec: "sahara", wood_teak: "woodStock", wood_maho: "woodStock", wood_whiteoak: "woodStock" };
  const EURO_ONLY = ["aztec", "wood_maho", "wood_whiteoak"];
  const colorsSrc = fsx.readFileSync(new URL("../src/lib/calculator40/alu-colors.ts", import.meta.url), "utf8");
  const special = new Set([...((/SPECIAL_COLOR_PRODUCTS = new Set\(\[([\s\S]*?)\]\)/.exec(colorsSrc) || [])[1] || "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
  ok("อ่านรายชื่อรุ่นยูโรที่มีสีพิเศษได้", special.has("open_door") && special.has("fold_euro"), [...special].join(","));
  // เจ้าของ 11 ก.ย.69: Aztec gray / มะฮอกกานี / ไวท์โอ๊ค มีแค่ บานเปิดยูโร · บานเลื่อนยูโร · บานโซลิด · PC Door (E-series ใบเก่า aztec = สีอบพิเศษ ⑲)
  // เจ้าของยืนยันซ้ำ 17 ก.ย.69: เฟี้ยมยูโรมี · บานโซลิดไม่มี (ของเดิมสลับกัน)
  // 14 พ.ย.69 +alu_solid (อลูทึบ ไส้บาน): ชีตคิดทุนของเจ้าของ (12 พ.ย.69) ให้เลือกสีไส้ครบ + มีราคาทุกสีในตาราง ราคาสี!B199:K201 — ไม่ใช่เส้นโปรไฟล์ที่โรงงานจำกัดสี
  ok("3 สีพิเศษเลือกได้ 5 รุ่น + อลูทึบ เท่านั้น (9 พ.ย.69: โซลิดเลื่อนยูโร · 14 พ.ย.69: อลูทึบตามชีต)", [...special].sort().join(",") === "alu_solid,euro_slide,fold_euro,open_door,pcdoor,solid_slide_euro", [...special].join(","));
  ok("ธง euroColors ในสูตร = รายชื่อใน alu-colors", Object.values(PRODUCTS).filter((p) => p.euroColors).map((p) => p.id).sort().join(",") === [...special].sort().join(","),
    Object.values(PRODUCTS).filter((p) => p.euroColors).map((p) => p.id).join(","));
  const AC = await import("../src/lib/calculator40/alu-colors.ts");
  ok("ใบเก่า: กระทุ้ง Aztec → สีอบพิเศษ", AC.allowedColorFor("awning", "aztec") === "special");
  ok("ใบเก่า: บานหมุน มะฮอกกานี → ลายไม้อบพิเศษ · กระทุ้งคงมะฮอกกานี (สต็อก 13 ต.ค.69)", AC.allowedColorFor("pivot", "wood_maho") === "wood_special" && AC.allowedColorFor("sms_slide", "wood_whiteoak") === "wood_special" && AC.allowedColorFor("awning", "wood_maho") === "wood_maho");
  ok("รุ่นที่มีสีนี้ / สีปกติ → คงเดิม", AC.allowedColorFor("open_door", "aztec") === "aztec" && AC.allowedColorFor("pcdoor", "wood_maho") === "wood_maho" && AC.allowedColorFor("awning", "sahara") === "sahara");
  // 17 ก.ย.69: เฟี้ยมยูโร (fold_euro) ย้ายไปอยู่กลุ่ม "มี 3 สีพิเศษ" · บานโซลิดย้ายออก
  // 12 ต.ค.69 เจ้าของเปิดมะฮอกกานี/ไวท์โอ๊คสต็อกให้บานโซลิด (ไม่มี Aztec)
  const woodSrc = new Set([...((/WOOD_STOCK_COLOR_PRODUCTS = new Set\(\[([\s\S]*?)\]\)/.exec(colorsSrc) || [])[1] || "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
  ok("ธง woodStockColors ในสูตร = รายชื่อใน alu-colors", Object.values(PRODUCTS).filter((p) => p.woodStockColors).map((p) => p.id).sort().join(",") === [...woodSrc].sort().join(","),
    Object.values(PRODUCTS).filter((p) => p.woodStockColors).map((p) => p.id).join(","));
  ok("บานโซลิด เลือกมะฮอกกานี/ไวท์โอ๊คได้ · Aztec ไม่ได้", AC.aluColorKeysFor("bansolid").includes("wood_maho") && AC.aluColorKeysFor("bansolid").includes("wood_whiteoak") && !AC.aluColorKeysFor("bansolid").includes("aztec"));
  ok("ใบเก่าบานโซลิด: มะฮอกกานีคงเดิม · Aztec → สีอบพิเศษ", AC.allowedColorFor("bansolid", "wood_maho") === "wood_maho" && AC.allowedColorFor("bansolid", "aztec") === "special");
  {
    const bs = (k, c) => computeCost(PB, PRODUCTS.bansolid, { w: 90, h: 240, p: 1, spec: {}, addons: {}, colorKey: k, color: c });
    const mh = bs("wood_maho", "woodStock"), ws = bs("wood_special", "woodSpecial");
    ok("บานโซลิด มะฮอกกานี คิดแบบสีสต็อก (ไม่อบ ไม่เปิดตู้ ถูกกว่าลายไม้อบพิเศษ)", mh.aluKg < 0.5 && !(mh.cost.openOven > 0) && mh.cost.total < ws.cost.total, mh.cost.total + " / " + ws.cost.total);
  }
  ok("ตัวเลือกสีบานหมุน/เฟี้ยมยก ไม่มี 3 สีพิเศษ · กระทุ้งไม่มี Aztec แต่มีมะฮอกกานี/ไวท์โอ๊ค", ["pivot", "fold_lift"].every((id) => !AC.aluColorKeysFor(id).some((k) => ["aztec", "wood_maho", "wood_whiteoak"].includes(k)))
    && !AC.aluColorKeysFor("awning").includes("aztec") && AC.aluColorKeysFor("awning").includes("wood_maho") && AC.aluColorKeysFor("awning").includes("wood_whiteoak"));
  // สีพิมพ์ลงใบอย่างเดียว (ไฟล์ไม่มีสูตรสี) — ผนังลูกฟูก/ผนังคอมโพสิต/ตู้
  const LABEL_ONLY = new Set(["wall_corrugated", "wall_composite", "cabinet"]);
  // ⏳ รุ่นใหม่ v1 ที่ยังเทียบลำดับราคาสีไม่ได้ (คนละเหตุผล — ห้ามลบทิ้งเงียบ ๆ)
  //   woodjamb    = ไฟล์ให้ราคาสีแค่ "บังใบกล่อง 802" ตัวเดียว (ราคาสี แถว 125) อีก 4 โปรไฟล์ไม่มีแถวในชีตราคาสี → ทุกสีเท่ากันหมด
  //                 ⇒ ต้องให้เจ้าของเติมราคาสีของ กล่องเรียบ 1.6×4 · วงกบ/ธรณีมีติ่ง · กรอบบาน 3" มี/ไม่มีบังใบ ลงไฟล์ก่อน
  //   velora_auto = ชีตบังคับ "สีอบพิเศษ" เสมอ ไม่มีให้เลือกสี และราคาเส้นรวมค่าอบมาแล้ว
  const NO_COLOR_TABLE_IN_FILE = new Set(["woodjamb", "velora_auto"]);
  // ราวกันตก: ชีต H7 คิดสีเฉพาะ "กล่องอลู 1×1.6" (ระบบเสาตั้ง) · ระบบยูเหล็ก+ครอบอลู (ค่าตั้งต้น) ไฟล์ไม่มีส่วนต่างสี
  // อลูทึบ (14 พ.ย.69): ค่าตั้งต้น = คอมโพสิต (ทุกสีราคาเดียวตามชีต) → เทียบลำดับสีด้วยไส้ "ลูกฟูก เล็ก" (เส้น JR01994 คิดตามน้ำหนัก × เรตต่อโล เหมือนบานโซลิด)
  const OVR = { handrail: { material: "เฉียง|เสาตั้ง+ราวจับอลู" }, alu_solid: { material: "ลูกฟูก เล็ก" } };
  const order = (id, c) => {
    const bad = [];
    // 8 ต.ค.69 เรตแบรนด์: Fuji/SMS ขาว=ดำ แต่ "ตลาด" ดำ 203 > อบขาว 188 → ดำต้องไม่ถูกกว่าขาว (เท่ากันหรือแพงกว่าได้)
    if (c.black < c.white - 0.5) bad.push("ดำถูกกว่าขาว");
    if (Math.abs(c.sahara - c.sahara_black) > 0.5) bad.push("เทา≠ดำซาฮาร่า");
    if (!(c.sahara > c.white + 0.5)) bad.push("เทาไม่แพงกว่าขาว");
    if (c.wood_teak != null && !(c.wood_teak > c.sahara + 0.5)) bad.push("สักทองไม่แพงกว่าเทา");
    // ✅ ลูกฟูก 2 ทาง มีราคาแอทแทคแล้ว (เจ้าของให้เรต 16 ก.ย.69): 203 บ./กก. × 2.544 กก./เส้น = 516.43
    //   แต่เรตนี้ "ถูกกว่า" ซาฮาร่าจริง ๆ เมื่อคิดต่อกิโล: ขาว 169.8 · แอทแทค 203 · ซาฮาร่า 270 บ./กก.
    //   เส้นนี้จึงไม่เข้ากฎทั่วไปที่ว่าแอทแทคต้องแพงกว่าเทา — เป็นราคาจริงจากเจ้าของ ไม่ใช่ราคาตกหล่น
    //   (ไฟล์ยังไม่มีช่องแอทแทคของแถวลูกฟูก รบกวนเจ้าของเติมในชีต "ราคาสี" แถว 156 คอลัมน์ G ด้วย)
    // 10 ต.ค.69 เจ้าของสั่ง: เส้นที่ "แบรนด์นั้นไม่มีสีสต็อค" ต้องซื้อขาวมาอบเอง
    //   = เรตสีอบพิเศษ + เปิดตู้อบ → รุ่นที่ผสมเส้นหลายแบรนด์ (PC Door มีเส้นเมืองทอง/SMS ปน)
    //   แอทแทคจะ "แพงกว่าลายไม้" ได้ตามจริง เพราะลายไม้ซื้อเส้นสำเร็จสีได้ แต่แอทแทคต้องอบเอง
    //   ไม่ใช่ราคาผิด — เป็นผลของวิธีซื้อจริง จึงยกเว้นกฎลำดับสีให้รุ่นพวกนี้
    const AZTEC_CHEAPER_BY_DESIGN = new Set(["bansolid"]);
    const AZTEC_BAKED_SELF = new Set(["pcdoor"]);
    if (c.aztec != null && AZTEC_BAKED_SELF.has(id) && !(c.aztec > c.sahara + 0.5)) bad.push("แอทแทคไม่แพงกว่าเทา (รุ่นอบเอง)");
    if (c.aztec != null && !AZTEC_CHEAPER_BY_DESIGN.has(id) && !AZTEC_BAKED_SELF.has(id)
      && !(c.aztec >= c.sahara - 0.5 && c.aztec < c.wood_teak)) bad.push("แอทแทคไม่อยู่ระหว่างเทากับสักทอง");
    for (const k of ["wood_maho", "wood_whiteoak"]) if (c[k] != null && !(c[k] > c.sahara + 0.5)) bad.push(k + " ไม่แพงกว่าเทา");
    return bad;
  };
  const costs = (pb, p, extra = (k) => ({})) => {
    const base = { w: p.defaults?.w ?? 200, h: p.defaults?.h ?? 200, p: p.defaults?.p ?? 1, form: p.defForm ?? (p.forms || [])[0] ?? "" };
    if (p.defMaterial) base.material = p.defMaterial;
    if (p.defGlass) base.glassType = p.defGlass;
    const c = {};
    for (const k of Object.keys(BAKE)) {
      if (EURO_ONLY.includes(k) && !special.has(p.id)) continue;
      try { const x = computeCost(pb, p, { ...base, color: BAKE[k], colorKey: k, ...extra(k) }); if (!x.error) c[k] = x.cost.total; } catch { /* รุ่นที่คิดขนาดตั้งต้นไม่ได้ */ }
    }
    return c;
  };
  const round = (c) => JSON.stringify(Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v)])));
  let checked = 0;
  for (const p of Object.values(PRODUCTS)) {
    if (p.composite || p.sellDirect || p.sellZip || LABEL_ONLY.has(p.id) || NO_COLOR_TABLE_IN_FILE.has(p.id)) continue;
    if (!(p.alu || []).length && !p.showColor) continue;
    const c = costs(PB, p, () => OVR[p.id] || {});
    if (c.white == null || c.sahara == null) continue;
    checked++;
    const bad = order(p.id, c);
    ok(p.id + ": ลำดับราคาสี (ราคาไฟล์)", bad.length === 0, bad.join(", ") + " " + round(c));
  }
  ok("ตรวจครบทุกรุ่นที่เลือกสีได้ (≥ 25 รุ่น)", checked >= 25, String(checked));
  // ใบเก่าที่เลือก 3 สีนี้ ในรุ่นที่เอาตัวเลือกออกแล้ว → Aztec = สีอบพิเศษ · มะฮอกกานี/ไวท์โอ๊ค = ลายไม้อบพิเศษ (แพงกว่าสักทอง)
  const baseOf = (p) => ({ w: p.defaults?.w ?? 200, h: p.defaults?.h ?? 200, p: p.defaults?.p ?? 1, form: p.defForm ?? (p.forms || [])[0] ?? "", ...(p.defGlass ? { glassType: p.defGlass } : {}) });

  // ③ ค่าเปิดตู้อบ 2,000 — เทียบชีตคิดทุนรายรุ่น (เจ้าของเคาะ 12 ก.ย.69 "เติมให้ตรงไฟล์")
  //   ระแนงบังตา C18 · ระแนงหมุน C21 · ระแนงสลับ · ประตูรั้ว · บานเกล็ด E7/C28 · บานเลื่อนรางบน C22 — ทุกใบคิดเฉพาะสีอบพิเศษ/ลายไม้อบพิเศษ
  //   ⚠ ระแนงบังตา + ฝ้าระแนง เคยผูกบรรทัดนี้กับ spec.rnCustomColor ที่ "ไม่มีอยู่จริงในระบบ" → นับได้ 0 เสมอ (ตกเงิน 2,000 เงียบ ๆ)
  {
    const ovenOf = (id, colorKey, color) => {
      const p = PRODUCTS[id], b = baseOf(p);
      const r = computeCost(PB, p, { ...b, color, colorKey });
      return (r.lines || []).filter((l) => /เปิดตู้อบ/.test(l.name)).reduce((a, l) => a + (Number(l.amount) || 0), 0);
    };
    for (const id of ["louver", "louver_rotate", "louver_slip", "gate", "banklet", "topslide"]) {
      ok(id + ": ค่าเปิดตู้อบ 2,000 (สีอบพิเศษ)", ovenOf(id, "special", "special") === 2000, String(ovenOf(id, "special", "special")));
      ok(id + ": ค่าเปิดตู้อบ 2,000 (ลายไม้อบพิเศษ)", ovenOf(id, "wood_special", "woodSpecial") === 2000, String(ovenOf(id, "wood_special", "woodSpecial")));
      const cheap = ["white", "sahara", "wood_teak"].map((k) => ovenOf(id, k, ({ white: "white", sahara: "sahara", wood_teak: "woodStock" })[k]));
      ok(id + ": ขาว/เทา/ลายไม้สต็อค ไม่คิดค่าเปิดตู้อบ", cheap.every((v) => v === 0), cheap.join("/"));
    }
    // บานเกล็ด: ชีต E6 คูณสีลงเฟรม+ใบเกล็ด · ลายไม้สต็อค 1.6 (เท่าบานติดตาย ไม่ใช่ 1.5859 ตัวกลาง)
    const bkFrame = (colorKey, color) => {
      const p = PRODUCTS.banklet;
      const r = computeCost(PB, p, { ...baseOf(p), color, colorKey });
      return (r.lines || []).find((l) => /เฟรม 1/.test(l.name))?.unitPrice ?? 0;
    };
    ok("บานเกล็ด เฟรม 1\"×4\" ขาว = 905", bkFrame("white", "white") === 905, String(bkFrame("white", "white")));
    // 15 ต.ค.69 สีกล่องคิดตาม กก. (เจ้าของ "ต้องเปลี่ยนเป็นคิดค่าอบตาม กก. เหมือนเส้นอื่น") — เฟรม = กล่อง 1"×4" ฟูจิ 6.05 กก.
    ok("บานเกล็ด เฟรม ลายไม้สต็อค = 905 + 6.05×(282−193) = 1,443.45", Math.abs(bkFrame("wood_teak", "woodStock") - 1443.45) < 0.5, String(bkFrame("wood_teak", "woodStock")));
    ok("บานเกล็ด เฟรม เทาซาฮาร่า = 905 + 6.05×(205−193) = 977.6", Math.abs(bkFrame("sahara", "sahara") - 977.6) < 0.5, String(bkFrame("sahara", "sahara")));
    ok("บานเกล็ด เฟรม สีอบพิเศษ = ราคาขาว 905 (ค่าอบไปอยู่กองค่าอบ 173/กก.)", bkFrame("special", "special") === 905, String(bkFrame("special", "special")));
    const bkAll = ["white", "sahara", "wood_teak", "special", "wood_special"].map((k, i) => {
      const p = PRODUCTS.banklet, color = ["white", "sahara", "woodStock", "special", "woodSpecial"][i];
      return computeCost(PB, p, { ...baseOf(p), color, colorKey: k }).cost.total;
    });
    ok("บานเกล็ด: ลำดับราคาสี ขาว < เทา < ลายไม้สต็อค < อบพิเศษ < ลายไม้อบพิเศษ",
      bkAll.every((v, i) => i === 0 || v > bkAll[i - 1] + 0.5), bkAll.map((v) => Math.round(v)).join(" < "));
  }
  // 17 ก.ย.69: เฟี้ยมยูโรมี 3 สีพิเศษจริง จึงไม่ต้องแปลงเป็นอบพิเศษ · สลับเป็นบานโซลิดที่ไม่มี
  for (const id of ["awning", "pivot", "bansolid", "fold_lift", "sms_slide"]) {
    const p = PRODUCTS[id], cost = (x) => computeCost(PB, p, { ...baseOf(p), ...x }).cost.total;
    const ws = cost({ color: "woodSpecial", colorKey: "wood_special" }), sp = cost({ color: "special", colorKey: "special" });
    const tk = cost({ color: "woodStock", colorKey: "wood_teak" });
    for (const k of ["wood_maho", "wood_whiteoak"]) {
      const old = cost({ color: "woodStock", colorKey: k, stockColor: k === "wood_maho" ? "มะฮอกกานี" : "ไวท์โอ็ค" });
      // 12 ต.ค.69 บานโซลิดเปิดมะฮอกกานี/ไวท์โอ๊คสต็อกแล้ว → ต้องได้ราคาสีสต็อก (ใกล้สักทอง ±3%) ไม่ใช่ลายไม้อบพิเศษ
      if (p.woodStockColors) ok(id + ": " + k + " = ลายไม้สต็อก (ใกล้สักทอง · ถูกกว่าลายไม้อบพิเศษ)", Math.abs(old - tk) / tk < 0.03 && old < ws, old + " / สักทอง " + tk + " / อบพิเศษ " + ws);
      else ok(id + ": ใบเก่า " + k + " = ลายไม้อบพิเศษ (แพงกว่าสักทอง)", Math.abs(old - ws) < 0.01 && ws > tk, old + " / " + ws + " / สักทอง " + tk);
    }
    const az = cost({ color: "sahara", colorKey: "aztec", stockColor: "Aztecgray" }), azOld = cost({ color: "special", colorKey: "aztec" });
    ok(id + ": ใบเก่า aztec = สีอบพิเศษ", Math.abs(az - sp) < 0.01 && Math.abs(azOld - sp) < 0.01, az + " / " + azOld + " / " + sp);
  }
  for (const id of ["open_door", "euro_slide", "fold_euro", "pcdoor"]) {
    const p = PRODUCTS[id], cost = (x) => computeCost(PB, p, { ...baseOf(p), ...x }).cost.total;
    const m = cost({ color: "woodStock", colorKey: "wood_maho" }), ws = cost({ color: "woodSpecial", colorKey: "wood_special" });
    const az = cost({ color: "sahara", colorKey: "aztec" }), sp = cost({ color: "special", colorKey: "special" });
    ok(id + ": มะฮอกกานี/Aztec ใช้ราคาสีสต็อกของตัวเอง (ไม่ใช่อบพิเศษ)", Math.abs(m - ws) > 1 && az < sp, m + " vs " + ws + " · " + az + " vs " + sp);
  }

  // ② สโตร์จำลอง — ต้องใช้ Node ที่อ่าน TypeScript ได้ (stock-link.ts)
  const SL = await import("../src/lib/calculator40/stock-link.ts").catch((e) => ({ err: e }));
  if (SL.err) ok("โหลด stock-link.ts ได้", false, String(SL.err.message || SL.err).slice(0, 160));
  else {
    // เคสจริง F7864: ขาว/ดำ/เทา ราคา 0 · สักทอง 3,170 → เดิมเอา 3,170 เป็นราคาขาว = เทาแพงกว่าสักทอง
    const rows = [
      { name: "F7864-เสาบานเปิด 10 ซม.", sku: "F7864", color: "อบขาว", unit_cost: 0 },
      { name: "F7864-เสาบานเปิด 10 ซม.", sku: "F7864", color: "ดำ", unit_cost: 0 },
      { name: "F7864-เสาบานเปิด 10 ซม.", sku: "F7864", color: "เทาซาฮาร่า", unit_cost: 0 },
      { name: "F7864-เสาบานเปิด 10 ซม.-ลายไม้สักทอง", sku: "F7864", color: "", unit_cost: 3170 },
      { name: "JR02885-วงกบ Velora", sku: "JR02885", color: "มิว", unit_cost: 1500 },
    ];
    const ov = SL.buildPriceOverride(rows, PB);
    ok("สโตร์: ขาว/ดำ/เทา ราคา 0 แต่สักทอง 3,170 → ห้ามเอาเป็นราคาขาว", !(ov.ALUCODE.F7864 > 0), String(ov.ALUCODE.F7864));
    ok("สโตร์: เส้นดิบ (มิว 1,500) ยังเป็นราคาฐานได้", ov.ALUCODE.JR02885 === 1500, String(ov.ALUCODE.JR02885));
    const pbA = SL.applyPriceOverride(JSON.parse(JSON.stringify(PB)), ov);
    const cA = costs(pbA, PRODUCTS.open_door, (k) => ({ stockColor: SL.stockColorOfCalc(k) }));
    ok("สโตร์ F7864: บานเปิด ลำดับราคาสีถูก", order("open_door", cA).length === 0, order("open_door", cA).join(", ") + " " + round(cA));
    // กล่องเมืองทอง: สโตร์ตั้งทุกสีเท่าราคาขาว (ก๊อป) · ลายไม้บางขนาดถูกกว่าตัวคูณเทาในไฟล์
    const boxRows = [];
    for (const [nm, px, teak] of [["กล่อง 2\"x4\"", 1540, 1600], ["กล่อง 1\"x4\"", 905, 905], ["กล่อง 1.6\"x4\"", 1220, 1394], ["กล่อง 4\"x4\"", 2210, 3223.35], ["กล่อง 1\"x1.6\"", 485, 683]]) {
      for (const col of ["มิว", "อบขาว", "ดำ", "เทาซาฮาร่า", "Aztec gray"]) boxRows.push({ name: nm + "-" + col, unit_cost: px });
      boxRows.push({ name: nm + "-ลายไม้สักทอง", unit_cost: teak });
    }
    const pbB = SL.applyPriceOverride(JSON.parse(JSON.stringify(PB)), SL.buildPriceOverride(boxRows, PB));
    ok("สโตร์กล่องจำลองอ่านได้", !!(pbB.BOXPRICE && pbB.BOXPRICE["กล่อง|2X4"] && pbB.BOXPRICE["กล่อง|2X4"]["เทาซาฮาร่า"] === 1540), JSON.stringify(pbB.BOXPRICE && pbB.BOXPRICE["กล่อง|2X4"]));
    for (const id of ["gate", "roof", "louver_rotate", "handrail", "fixed", "slimlux", "pcdoor"]) {
      const c = costs(pbB, PRODUCTS[id], (k) => ({ stockColor: SL.stockColorOfCalc(k), ...(OVR[id] || {}) }));
      const bad = order(id, c);
      ok("สโตร์กล่องราคาเท่าขาว: " + id + " ลำดับราคาสีถูก", bad.length === 0, bad.join(", ") + " " + round(c));
    }
  }
  // ตัวคูณสีกล่องใน pricebook ต้องเท่ากับ CF_EXPR ในสูตร (แหล่งเดียวกัน)
  const prodSrc = fsx.readFileSync(new URL("../src/lib/calculator40/products.mjs", import.meta.url), "utf8");
  // 15 ต.ค.69: CF ในสูตร = mult อย่างเดียว (ราคาขาว) — สีกล่องคิดตาม กก. ใน engine · ห้ามมีตัวคูณสีฝังในสูตรอีก
  ok("CF_EXPR ในสูตร = mult (ไม่มีตัวคูณสีฝัง)", /const CF_EXPR = "mult";/.test(prodSrc), "");
}

// ── ⑪ บานติดตายดัดโค้ง — กล่องเปิด+ตบปิดเปิด คิดตามยาวจริง ไม่ใช่ซื้อเต็มเส้น ──────
//   ไฟล์ ถอดทุน v20.1 ชีต "คิดทุน ตายดัดโค้ง" D14 = (กว้าง/600) × buf_scrap 1.3 × (1267+582)
//   เดิมเว็บ ceil(กว้าง/600) × 1849 → กว้าง 1 ม. คิด 1,849 แทน 400.62 → ทุนเกิน 50% (QA จับ 9 ก.ย.69)
console.log("\n═══ ⑪ บานติดตายดัดโค้ง — ทุนต้องตรงไฟล์ ═══");
{
  const r = computeCost(PB, PRODUCTS.curve_fixed, { w: 100, h: 50, p: 1, glassType: "เขียว 6มม." });
  const box = (r.lines || []).find((l) => /กล่องเปิด/.test(l.name || "")) || {};
  ok("กล่องเปิด+ตบปิดเปิด = 400.62 (ไม่ใช่ 1,849 เต็มเส้น)", Math.abs((box.amount || 0) - 400.62) < 0.5, String(box.amount));
  ok("ทุนรวม = 2,800 ตรงไฟล์ D15", r.cost.total === 2800, String(r.cost.total));
  ok("ค่าแรงผลิต 1,076 ตรงไฟล์ D21", Math.round(r.labor.prod) === 1076, String(r.labor.prod));
  ok("ค่าแรงติดตั้ง 2,519 ตรงไฟล์ D22", Math.round(r.labor.install) === 2519, String(r.labor.install));
  // ราคาขายยึด ★ ตาราง R4.1 (เจ้าของเคาะ 10 ก.ย.69) — เลขจาก PDF แถว "ตายดัดโค้ง 80×80": ผลิต 2,400 · ติดตั้ง 7,024 · รวม 15,400
  const t = computeCost(PB, PRODUCTS.curve_fixed, { w: 80, h: 80, p: 1, glassType: "เขียว 6มม." });
  ok("R4.1 แถว 80×80: ค่าผลิต (ขาย) 2,400 ตรงตาราง", t.sell.parts.prod === 2400, String(t.sell.parts.prod));
  ok("R4.1 แถว 80×80: ค่าติดตั้ง (ขาย) 7,024 ตรงตาราง", t.sell.parts.inst === 7024, String(t.sell.parts.inst));
  ok("R4.1 แถว 80×80: ยอดรวมใกล้ 15,400 (±2%)", Math.abs(t.sell.withInstall / 15400 - 1) <= 0.02, String(t.sell.withInstall));
  // กว้างขึ้นเป็น 2 เท่า ทุนกล่องต้องขึ้นเป็น 2 เท่า (ไม่ใช่กระโดดทีละเส้น)
  const r2 = computeCost(PB, PRODUCTS.curve_fixed, { w: 200, h: 50, p: 1, glassType: "เขียว 6มม." });
  const box2 = (r2.lines || []).find((l) => /กล่องเปิด/.test(l.name || "")) || {};
  ok("กว้าง 2 เท่า → ทุนกล่อง 2 เท่า (ไม่กระโดดเป็นเส้น)", Math.abs((box2.amount || 0) - (box.amount || 0) * 2) < 0.5, box.amount + " → " + box2.amount);
}

// ── ⑦ มอเตอร์ที่ฝังอยู่ในสูตรบาน (ไม่ใช่ออปชั่น) ก็ต้องขายฟิก ───────────
//   เจ้าของเคาะ 5 ก.ย.69: ประตูรั้วตัวแรก 25,000 · ระแนงหมุน 12,000
console.log("\n═══ ⑦ มอเตอร์ในสูตรบาน — ขายฟิก ทุนยังอยู่ในทุนรวม ═══");
{
  const R = (id, o) => computeCost(PB, PRODUCTS[id], { w: 300, h: 200, p: 2, glassType: "เขียว 6มม.", ...o });
  const fx = (r, re) => (r.lines || []).find((l) => l.fixedSell && re.test(l.name || "")) || {};

  const g = R("gate", {});
  ok("ประตูรั้ว มอเตอร์ในชุด ขาย 25,000 ฟิก", fx(g, /^มอเตอร์$/).sellFixed === 25000, String(fx(g, /^มอเตอร์$/).sellFixed));
  ok("ประตูรั้ว มอเตอร์ในชุด ยังโชว์ทุน 10,000", fx(g, /^มอเตอร์$/).cost === 10000, String(fx(g, /^มอเตอร์$/).cost));
  const gManual = R("gate", { spec: { drive: "มือผลัก (ไม่มีมอเตอร์)" } });
  ok("ประตูรั้วมือผลัก: ทุนรวมต่างกัน = ทุนมอเตอร์ 10,000 + รีโมทแถม 500", Math.round(g.cost.total - gManual.cost.total) === 10500, String(Math.round(g.cost.total - gManual.cost.total)));
  // 13 ต.ค.69 กำไรสุทธิตาราง R4.1 เป็นตัวตัดสิน — ตารางคิดมอเตอร์ผ่านกำไรสุทธิ 35% → ถอดมอเตอร์ ราคาลด ≈ ทุน 10,000 ÷ (1 − 30/130 − 35%) ไม่ใช่ 25,000 ฟิก
  const gDiv = 1 - 30 / 130 - PB.R41.net.gate.ระแนง / 100;
  // 26 พ.ย.69 (ไฟล์ #39): มอเตอร์ขายฟิก 25,000 "นอกฐานกำไร" → ถอดมอเตอร์ ราคาลด 25,000 พอดี (เดิม 13 ต.ค.69 ผ่านกำไรสุทธิ ≈ ทุน ÷ ตัวหาร)
  ok("ประตูรั้วมือผลัก: ขายต่างกัน = ราคามอเตอร์ฟิก 25,000", g.sell.withInstall - gManual.sell.withInstall === 25000 && gDiv > 0, String(Math.round(g.sell.withInstall - gManual.sell.withInstall)));
  const gNet = (r) => { const sT = r.sell.withInstall, cT = r.cost.total + r.labor.prod + r.labor.install; return ((sT - sT * 30 / 130 - cT) / sT) * 100; };
  ok("ประตูรั้ว มี/ไม่มีมอเตอร์ กำไรสุทธิเท่าตาราง 35%", [g, gManual].every((r) => gNet(r) >= 34.99 && gNet(r) < 36), gNet(g).toFixed(2) + " / " + gNet(gManual).toFixed(2));
  const gp = (pp) => R("gate", { profitPct: pp, profitManual: true });
  ok("ประตูรั้ว: กด +/- กำไร ทุนรวมไม่ดิ้น", Math.round(gp(50).cost.total) === Math.round(gp(200).cost.total));

  const lv = R("louver_rotate", {});
  ok("ระแนงหมุน มอเตอร์ขาย 12,000 ฟิก", fx(lv, /มอเตอร์ระแนงหมุน/).sellFixed === 12000, String(fx(lv, /มอเตอร์ระแนงหมุน/).sellFixed));
  ok("ระแนงหมุน มอเตอร์ยังโชว์ทุน 1,800", fx(lv, /มอเตอร์ระแนงหมุน/).cost === 1800, String(fx(lv, /มอเตอร์ระแนงหมุน/).cost));
  const lvNo = R("louver_rotate", { spec: { rnMotor: "ไม่เอา" } });
  ok("ระแนงหมุน ไม่เอามอเตอร์: ทุนหาย 1,800", Math.round(lv.cost.total - lvNo.cost.total) === 1800, String(Math.round(lv.cost.total - lvNo.cost.total)));
  // 13 ต.ค.69 ตาราง R4.1 ระแนงหมุน กำไรสุทธิ 26% รวมมอเตอร์ผ่านกำไร → ไม่เอามอเตอร์ = ราคาลด ≈ 1,800 ÷ (1 − 30/130 − 26%) · ไม่ขาดทุนเหมือนเดิม (เดิมหัก 12,000 จนกำไรติดลบ)
  const lDiv = 1 - 30 / 130 - PB.R41.net.louver_rotate / 100;
  ok("ระแนงหมุน ไม่เอามอเตอร์: ขายลด = ราคามอเตอร์ฟิก 12,000", lv.sell.withInstall - lvNo.sell.withInstall === 12000 && lDiv > 0, String(Math.round(lv.sell.withInstall - lvNo.sell.withInstall)));
  ok("ระแนงหมุน ไม่เอามอเตอร์: กำไรสุทธิยังเท่าตาราง 26%", gNet(lvNo) >= 25.99 && gNet(lvNo) < 27, gNet(lvNo).toFixed(2));
}

// ── เส้นที่แบรนด์ไม่มีสีสต็อค = ซื้อขาวมาอบเอง → เรตสีอบพิเศษ + เปิดตู้อบ (เจ้าของสั่ง 10 ต.ค.69) ──
//    "PC Door ถ้ามีเส้นอื่นปน ก็ต้องคิดอบสีเส้นที่ไม่มีสีสต็อค คิดเรทสีอบพิเศษ เปิดตู้เลย"
//    PC Door ผสมเส้นเมืองทอง/SMS กับฟูจิ → สั่ง Aztec: ฟูจิมีสีขาย (เรตเทา) · เมืองทอง/SMS ไม่มี (อบเอง)
console.log("\n═══ เส้นไม่มีสีสต็อค → อบสีพิเศษ + เปิดตู้อบ ═══");
{
  const AZ = { w: 300, h: 220, p: 2, colorKey: "aztec", color: "special", colorName: "Aztec gray" };
  const az = computeCost(PB, PRODUCTS.pcdoor, AZ);
  const bake = (az.lines || []).filter((l) => l.cat === "bake");
  const sp = bake.find((l) => /อบสีพิเศษ — เส้นที่แบรนด์ไม่มีสี/.test(l.name));
  ok("PC Door แอทแทค: มีบรรทัดค่าอบสีพิเศษของเส้นที่ไม่มีสีสต็อค", !!sp, bake.map((l) => l.name).join(" | "));
  ok("เรตที่ใช้ = สีอบพิเศษ (PB.BAKE.special)", sp?.unitPrice === PB.BAKE.special, String(sp?.unitPrice));
  // 15 ต.ค.69 เจ้าของย้ำ: สีสต็อก (Aztec = สีสต็อกฟูจิ) ไม่คิดค่าเปิดตู้อบ แม้มีเส้นที่ต้องอบเอง — คิดเฉพาะงานอบสีพิเศษ/ลายไม้อบพิเศษ
  ok("สีสต็อก: ไม่คิดค่าเปิดตู้อบ (คิดแค่ค่าอบต่อกก. ของเส้นที่ไม่มีสี)", !bake.some((l) => /เปิดตู้อบ/.test(l.name)) && az.cost.openOven === 0, String(az.cost.openOven));
  const spOven = computeCost(PB, PRODUCTS.pcdoor, { w: 300, h: 220, p: 2, colorKey: "special", color: "special" });
  ok("สีอบพิเศษ: ยังคิดค่าเปิดตู้อบ 2,000", spOven.cost.openOven === (PB.BAKE_OPEN_OVEN || 0) && spOven.cost.openOven > 0, String(spOven.cost.openOven));
  ok("opt.noOven (ใบเสนอคิดตู้อบครั้งเดียว): ชุดนี้ไม่คิดซ้ำ", computeCost(PB, PRODUCTS.pcdoor, { w: 300, h: 220, p: 2, colorKey: "special", color: "special", noOven: true }).cost.openOven === 0);
  // เส้นที่แบรนด์ "มีสีนั้นขาย" ยังคิดเรตของสีนั้นตามเดิม (ไม่เหมาเป็นอบพิเศษทั้งงาน)
  ok("เส้นที่แบรนด์มีสีขาย ยังคิดเรตสีเดิม",
    bake.some((l) => l.unitPrice === PB.BAKE.sahara && !/ไม่มีสี/.test(l.name)),
    bake.map((l) => l.name + "=" + l.unitPrice).join(" | "));
  // รุ่นที่ใช้เส้นฟูจิล้วน — แอทแทคเป็นสีสต็อคของฟูจิ ต้องไม่โดนอบพิเศษ/เปิดตู้
  for (const id of ["euro_slide", "open_door", "fold_euro"]) {
    const c = computeCost(PB, PRODUCTS[id], AZ);
    const b2 = (c.lines || []).filter((l) => l.cat === "bake");
    ok(id + " แอทแทค: เส้นฟูจิล้วน ไม่ต้องอบเอง/ไม่เปิดตู้",
      !b2.some((l) => /ไม่มีสี|เปิดตู้อบ/.test(l.name)), b2.map((l) => l.name).join(" | "));
  }
}
// 12 ต.ค.69 — บานตู้ Futuretech: ค่ากรีดรางเป็นออปชั่น (เจ้าของ "ไม่มีค่ากรีดรางตลอด เป็น option อย่าคิดเข้าไป")
console.log("\n═══ บานตู้ Futuretech ค่ากรีดราง = ออปชั่น ═══");
{
  const cab = (spec) => computeCost(PB, PRODUCTS.cabinet_face, { w: 60, h: 120, p: 1, form: "บานเลื่อน", color: "white", colorKey: "white", spec });
  const g = (c) => (c.lines || []).find((l) => /กรีดราง/.test(l.name))?.amount || 0;
  ok("ค่าตั้งต้น ไม่คิดค่ากรีดราง", g(cab({})) === 0, String(g(cab({}))));
  ok("กดเลือก กรีดราง = 800 บาท/เมตร × 2×กว้าง", Math.abs(g(cab({ groove: "กรีดราง" })) - 800 * 1.2) < 0.5, String(g(cab({ groove: "กรีดราง" }))));
  ok("มีตัวเลือกให้กด (ค่าตั้งต้น ไม่กรีด)", (PRODUCTS.cabinet_face.specOpts || []).some((o) => o.key === "groove" && o.def === "ไม่กรีด"));
}
// 12 ต.ค.69 — % ค่าของแยกตามขนาด (R41.matPctBySize · เจ้าของเคาะ "ตั้ง % แยกตามช่วงขนาด")
console.log("\n═══ % ค่าของแยกตามขนาด (R41.matPctBySize) ═══");
{
  const { r41MatPct } = await import("../src/lib/calculator40/engine.mjs");
  const SZ = PB.R41.matPctBySize || {};
  ok("มี % แยกขนาดของบานเลื่อนยูโร/รางบน/SlimLux/ระแนง", ["euro_slide", "topslide", "slimlux", "louver"].every((k) => SZ[k]), Object.keys(SZ).join(","));
  const e = SZ.euro_slide && SZ.euro_slide._;
  if (e && e.p3) {
    const [[a1, p1], [a2, p2]] = e.p3;
    ok("ที่ขนาดในตาราง = % ของจุดนั้นเป๊ะ", r41MatPct(PB, "euro_slide", "", a1, 3) === p1 && r41MatPct(PB, "euro_slide", "", a2, 3) === p2, `${r41MatPct(PB, "euro_slide", "", a1, 3)} / ${p1}`);
    const mid = r41MatPct(PB, "euro_slide", "", (a1 + a2) / 2, 3);
    ok("ระหว่างจุด = ไล่ค่าเส้นตรง (อยู่ระหว่าง 2 จุด)", mid >= Math.min(p1, p2) && mid <= Math.max(p1, p2), `${p1} · ${mid} · ${p2}`);
    ok("เล็กกว่าจุดแรก = ค่าจุดแรก", r41MatPct(PB, "euro_slide", "", 0.5, 3) === p1);
    ok("จำนวนบานที่ตารางไม่มี (6 บาน) → ใช้ชุดที่ใกล้สุด (4 บาน)", r41MatPct(PB, "euro_slide", "", 9.6, 6) === r41MatPct(PB, "euro_slide", "", 9.6, 4));
    const pbNoNet = JSON.parse(JSON.stringify(PB)); delete pbNoNet.R41.net.euro_slide;   // กลไกสำรอง (รุ่นที่ไม่มีกำไรสุทธิ)
    const c = computeCost(pbNoNet, PRODUCTS.euro_slide, { w: 450, h: 240, p: 3, form: "อิสระ", color: "white", colorKey: "white" });
    ok("% ที่โชว์ = % ที่ใช้คิด (ทุน × (1+%) = ค่าของขาย)", c.profit3.mat === r41MatPct(PB, "euro_slide", "", 10.8, 3), `${c.profit3.mat}`);
  }
  ok("รุ่นที่ไม่มีจุด ยังใช้ % เดียวตามเดิม", r41MatPct(PB, "open_door", "", 2, 1) === (PB.R41.matPct.open_door._ ?? PB.R41.matPct.open_door));
}
// 12 ต.ค.69 — เส้น colorIn (ราคาไฟล์รวมสีแล้ว ห้ามอบซ้ำ) แต่สีที่ไฟล์ไม่มีราคาสี (สีพิเศษ/ลายไม้อบพิเศษ)
//   เคยตกไปราคาขาวและไม่โดนค่าอบ = คิดสีฟรี (SMS ขวาง B20054 · Velora ลูกฟูก)
//   กฎ: ไม่มีราคาสี = ซื้อเส้นขาวมาอบเอง → เข้ากองค่าอบ · ยกเว้น colorInAlways (ไส้เสาบาน · Velora ออโต้ · ครอบวงกบไม้)
console.log("\n═══ เส้นราคารวมสี (colorIn) ต้องไม่คิดสีฟรี ═══");
{
  const V = (k, color) => computeCost(PB, PRODUCTS.velora, { w: 90, h: 220, p: 1, spec: {}, addons: {}, colorKey: k, color });
  const w = V("white", "white"), sp = V("special", "special"), ws = V("wood_special", "woodSpecial");
  // 14 พ.ย.69: เลิกราคาตายตัวลูกฟูกสีอบพิเศษ (687 = ราคาสีเทา · ไฟล์ถอดทุน 12 พ.ย.69 แก้บั๊กนี้ ข้อ 17-18) → สีอบพิเศษ/ลายไม้อบพิเศษ ลูกฟูกเข้ากองค่าอบ "เท่ากัน" ทั้งคู่
  //   (เดิมด่านนี้เช็คว่า ลายไม้อบพิเศษ กก. มากกว่า สีอบพิเศษ — ซึ่งสะท้อนบั๊กสีอบพิเศษไม่โดนค่าอบลูกฟูก)
  const corrKg = (c) => (c.lines || []).filter((l) => l.code === "JR01994").reduce((a, l) => a + (Number(l.qty) || 0) * 2.544, 0);
  ok("Velora สีอบพิเศษ + ลายไม้อบพิเศษ: ลูกฟูก (ไม่มีราคาสี) เข้ากองค่าอบทั้งคู่", Math.abs(ws.aluKg - sp.aluKg) < 0.01 && corrKg(sp) > 0.5 && sp.aluKg >= corrKg(sp) - 0.01, sp.aluKg + " / " + ws.aluKg + " (ลูกฟูก " + Math.round(corrKg(sp) * 100) / 100 + " กก.)");
  {
    const line = (c) => (c.lines || []).find((l) => l.code === "JR01994") || {};
    const bs = (k, color) => computeCost(PB, PRODUCTS.bansolid, { w: 150, h: 200, p: 1, form: "มีธรณี", spec: {}, addons: {}, colorKey: k, color });
    const b0 = bs("white", "white"), b1 = bs("special", "special"), b2 = bs("wood_special", "woodSpecial");
    ok("บานโซลิด สีอบพิเศษ: ลูกฟูกใช้ราคาขาว + ค่าอบตามน้ำหนัก (ไม่ใช่ราคาเทา 687)", line(b1).unitPrice === line(b0).unitPrice && line(b2).unitPrice === line(b0).unitPrice && Math.abs(b1.aluKg - b2.aluKg) < 0.01 && b1.aluKg > b0.aluKg + 20, line(b1).unitPrice + " · " + b1.aluKg + " กก.");
  }
  ok("Velora ทุน ลายไม้อบพิเศษ ≥ สีอบพิเศษ", ws.cost.total >= sp.cost.total - 0.5, sp.cost.total + " / " + ws.cost.total);
  const S = (k, color) => computeCost(PB, PRODUCTS.sms_slide, { w: 400, h: 240, p: 3, spec: {}, addons: {}, colorKey: k, color });
  const sw = S("white", "white"), ss = S("special", "special"), st = S("wood_teak", "woodStock");
  const kgB = (c) => (c.lines || []).filter((l) => l.code === "B20054").reduce((a, l) => a + l.qty * 6.6, 0);
  ok("SMS สีอบพิเศษ: ขวาง B20054 เข้ากองค่าอบ", ss.aluKg > sw.aluKg + kgB(ss) - 0.5, sw.aluKg + " → " + ss.aluKg);
  ok("SMS ลายไม้สักทอง: ขวาง B20054 มีราคาสีในไฟล์ → ไม่อบซ้ำ", st.aluKg < 0.5, String(st.aluKg));
  const L = (id, k, color) => computeCost(PB, PRODUCTS[id], { spec: {}, addons: {}, colorKey: k, color });
  ok("SlimLux ไส้เสาบาน OPK-A202 ไม่อบแม้สีพิเศษ (อยู่ข้างใน)",
    L("slimlux", "special", "special").aluKg === computeCost(PB, { ...PRODUCTS.slimlux, alu: PRODUCTS.slimlux.alu.filter((a) => a.code !== "OPK-A202-40") }, { spec: {}, addons: {}, colorKey: "special", color: "special" }).aluKg, "");
  ok("Velora ออโต้ สีพิเศษ: ไม่อบซ้ำ (ราคารวมค่าอบแล้ว)", L("velora_auto", "special", "special").aluKg < 0.5, String(L("velora_auto", "special", "special").aluKg));
}
// ── ㉑ ออดิตออปชั่น 13 ต.ค.69 (เจ้าของ: "บัคกำไรบางอันขึ้น 0 · คาดตาราง/ทึบล่าง สีถูกไหม") ──
{
  const G = { ...PRODUCTS.sms_slide, addons: ["grid", "mosquito"] };   // bootstrap เป็นคนเติม grid ให้ตอนรันจริง — จำลองที่นี่
  const run = (prod, color, colorKey, addons) => computeCost(PB, prod, { w: 200, h: 220, p: 2, spec: {}, addons, color, colorKey });
  // 30 ต.ค.69 เจ้าของเคาะ "ถอดจริง": คาดตาราง = เส้นกลาง (รหัสกลาง · ราคาตามสี) ติด 2 ฝั่ง ในกองอลู — ไม่เหมา ฿/ม. แล้ว
  const gridAlu = (c, re) => (c.lines || []).find((l) => l.cat === "alu" && re.test(l.name));
  for (const [color, key] of [["white", "white"], ["sahara", "sahara"], ["woodStock", "wood_teak"]]) {
    // ราคาเส้นต้องเท่าเส้นคาดตารางของบานโซลิด (รหัสกลาง 'เส้นกลาง' ตัวเดียวกัน ทางเดินราคาเดียวกัน)
    const want = (computeCost(PB, PRODUCTS.bansolid, { w: 150, h: 200, p: 1, form: "มีธรณี", color, colorKey: key, spec: {}, addons: {} }).lines.find((l) => /เส้นคาดตาราง/.test(l.name)) || {}).unitPrice;
    const c = run(G, color, key, { grid: { nh: 2, nv: 1 } });
    const hz = gridAlu(c, /เส้นคาดตาราง แนวนอน/), vt = gridAlu(c, /เส้นคาดตาราง แนวตั้ง/);
    ok(`คาดตาราง สี ${color}: เส้นกลาง นอน 2×2 ฝั่ง = 4 ชิ้น · ตั้ง 1×2 = 2 ชิ้น · ราคาเส้น ${want}`,
      hz && vt && hz.pieces === 4 && vt.pieces === 2 && hz.unitPrice === want && !(c.lines || []).some((l) => l.cat === "addon" && /คาดตาราง/.test(l.name)),
      hz && vt ? `${hz.pieces}/${vt.pieces} @${hz.unitPrice}` : "ไม่มีบรรทัดเส้นกลาง");
  }
  const gc = run(G, "white", "white", { grid: { nh: 0, nv: 0, nc: 2 } });
  ok("คาดตาราง เส้นโค้ง 2 เส้น = เหมา 6,000 (ยังเหมา)", (gc.lines || []).some((l) => l.cat === "addon" && /เส้นโค้ง/.test(l.name) && l.amount === 6000));
  // ทุนออปชั่นเหมา (ขาย R3.9) = ขาย ÷ 2 เท่ากันทุกรุ่น — ไม่ขึ้นกับ PB.PROFIT.mat ของรุ่น (ยูโร 80 · SlimLux 120 เคยทำให้ต่างกัน)
  for (const id of ["sms_slide", "euro_slide", "slimlux"]) {
    const P = { ...PRODUCTS[id], addons: ["mosquito"] };
    const a = run(P, "white", "white", {}), b = run(P, "white", "white", { mosquito: "small" });
    const ml = (b.lines || []).find((l) => l.cat === "addon" && /มุ้ง/.test(l.name));
    ok(`${id}: ทุนมุ้งเหมา = ขาย ÷ 2`, ml && Math.abs((b.cost.total - a.cost.total) - ml.amount / 2) < 1, ml ? `ขาย ${ml.amount} ทุน +${(b.cost.total - a.cost.total).toFixed(0)}` : "ไม่มีบรรทัด");
  }
  // ครอบวงกบไม้ ยืมค่าแรงบานเปิด → ค่าแรงขายต้องสูงกว่าทุน (เดิม alias หลุด → กำไรค่าแรง 0)
  const wj = computeCost(PB, PRODUCTS.woodjamb, { w: 90, h: 240, p: 1, spec: {}, addons: {}, color: "white", colorKey: "white" });
  ok("ครอบวงกบไม้: ค่าแรงขาย (ผลิต+ติดตั้ง) > ทุนค่าแรง", wj.sell && wj.sell.parts && wj.sell.parts.prod + wj.sell.parts.inst > wj.labor.prod + wj.labor.install + 1,
    `ขาย ${wj.sell && wj.sell.parts ? wj.sell.parts.prod + "+" + wj.sell.parts.inst : "-"} · ทุน ${wj.labor.prod}+${wj.labor.install}`);
}
// ── ㉒ บานเปิดดัดโค้ง (สั่งร้าน) ไม่ขายสีอบพิเศษ/ลายไม้อบพิเศษ (เจ้าของ 13 ต.ค.69) ──
{
  const AC2 = await import("../src/lib/calculator40/alu-colors.ts");
  const ks = AC2.aluColorKeysFor("curve_open");
  ok("เปิดดัดโค้ง: ไม่มีสีอบพิเศษ / ลายไม้อบพิเศษ ให้เลือก", !ks.some((k) => ["special", "wood_special", "wood_fuji_oak", "wood_fuji_makha"].includes(k)) && ks.includes("wood_teak") && ks.includes("sahara"), ks.join(","));
  ok("ธง noSpecialBake ในสูตร = รายชื่อใน alu-colors", Object.values(PRODUCTS).filter((p) => p.noSpecialBake).map((p) => p.id).sort().join(",") === [...AC2.NO_SPECIAL_BAKE_PRODUCTS].sort().join(","));
  ok("รุ่นอื่นยังมีสีอบพิเศษ (เช่น บานเปิด)", AC2.aluColorKeysFor("open_door").includes("special"));
}
// ── ㉓ ออปชั่นตาม Excel 13 ต.ค.69 (ตรวจกับ v1 ด้วย Excel จริง · opt-misc) ──────────────────────────
//   เลข "ไฟล์" ทุกตัวมาจาก Excel คำนวณจริง (ส่วนต่างทุน เปิด−ปิด ออปชั่น) · ปิดตารางเรตแบรนด์ (ALU_BRAND_ON=false) = ราคาเส้นเท่าไฟล์
console.log("\n═══ ㉓ ออปชั่นตาม Excel — ครอบวงกบบานเปิด · เฟี้ยมธรณี · E-series รางใน · PC Door แบ่ง 4 · Shower · คาดตาราง Fuji · ลูกฟูกค่าสี ═══");
{
  const PF = { ...PB, ALU_BRAND_ON: false };
  const RUN = (id, o) => computeCost(PF, PRODUCTS[id], { color: "white", colorKey: "white", spec: {}, addons: {}, ...o });
  const dCost = (id, base, on) => RUN(id, { ...base, ...on, spec: { ...(base.spec || {}), ...(on.spec || {}) } }).cost.total - RUN(id, base).cost.total;
  const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;

  // ── ข้อ 1: บานเปิด ครอบวงกบ = วัสดุจริง (ชีต "คิดทุน บานเปิด" แถว 19-20) · 150×200 1 บาน ──
  const OD = { w: 150, h: 200, p: 1, form: "มีธรณี" };
  const COLS = [["ขาว", "white", "white", 1453.83, 1656.42], ["เทาซาฮาร่า", "sahara", "sahara", 2285.38, null], ["Aztec", "sahara", "aztec", 2285.38, null],
    ["ลายไม้สักทอง", "woodStock", "wood_teak", 2389.32, null], ["สีอบพิเศษ", "special", "special", 2892.41, null], ["ลายไม้อบพิเศษ", "woodSpecial", "wood_special", 3033.77, null]];
  for (const [nm, bake, key, want, wantBlade] of COLS) {
    const base = { ...OD, color: bake, colorKey: key };
    const d = dCost("open_door", base, { spec: { odwrap: "มี" } });
    ok(`บานเปิด ครอบวงกบ "มี" สี${nm}: ทุน +${want} (Excel)`, near(d, want), d.toFixed(2));
    if (wantBlade) {
      const d2 = dCost("open_door", base, { spec: { odwrap: "มี+บังใบ" } });
      ok(`บานเปิด ครอบวงกบ "มี+บังใบ" สี${nm}: ทุน +${wantBlade} (Excel)`, near(d2, wantBlade), d2.toFixed(2));
    }
  }
  ok("บานเปิด 200×240 2 บาน ครอบวงกบ มี: ทุน +1,797.47 / +บังใบ 2,047.93 (Excel)",
    near(dCost("open_door", { w: 200, h: 240, p: 2, form: "มีธรณี" }, { spec: { odwrap: "มี" } }), 1797.47)
    && near(dCost("open_door", { w: 200, h: 240, p: 2, form: "มีธรณี" }, { spec: { odwrap: "มี+บังใบ" } }), 2047.93));
  ok("บานเปิด ครอบวงกบ: ค่าตั้งต้น 'ไม่มี' → ไม่มีบรรทัดครอบวงกบ/บังใบ",
    !RUN("open_door", OD).lines.some((l) => /ครอบวงกบ|บังใบ/.test(l.name)));
  {
    const a = RUN("open_door", { ...OD, spec: { odwrap: "มี", odwrapcolor: "ดำ" } }), b = RUN("open_door", { ...OD, spec: { odwrap: "มี", odwrapcolor: "อบขาว" } });
    const code = (r) => (r.lines.find((l) => /ครอบวงกบ 1\.6/.test(l.name)) || {}).code;
    ok("สีกล่อง ดำ = JR01985 · อบขาว = JR01984 (ราคาเท่ากัน)", code(a) === "JR01985" && code(b) === "JR01984" && near(a.cost.total, b.cost.total, 0.01), `${code(a)}/${code(b)}`);
    const w = RUN("open_door", { ...OD, spec: { odwrap: "มี+บังใบ", odwrapcolor: "อบขาว" } });
    ok("บังใบ 4 หุน สีอบขาว = JR01687 · สีดำ = JR01688", (w.lines.find((l) => /บังใบ 4 หุน/.test(l.name)) || {}).code === "JR01687"
      && (RUN("open_door", { ...OD, spec: { odwrap: "มี+บังใบ" } }).lines.find((l) => /บังใบ 4 หุน/.test(l.name)) || {}).code === "JR01688");
    const sell = (spec) => RUN("open_door", { ...OD, spec }).sell.withInstall;
    ok("ครอบวงกบเข้ากำไรค่าวัสดุ: ขายเพิ่ม > ทุนเพิ่ม (ไม่ใช่ขาย = ทุน)", sell({ odwrap: "มี" }) - sell({}) > dCost("open_door", OD, { spec: { odwrap: "มี" } }) * 1.5, String(sell({ odwrap: "มี" }) - sell({})));
  }
  // ปุ่ม frame_wrap (เหมา R3.9) ต้องไม่ขายซ้ำใน บานเปิด / ครอบวงกบไม้ — แต่ใบเก่าที่เลือกไว้ต้องยังคิดราคาเดิม
  {
    const P3 = JSON.parse(JSON.stringify(PRODUCTS, (k, v) => (typeof v === "function" ? undefined : v)));
    applyBootstrap(P3, R39DATA);
    ok("บานเปิด: ไม่มีปุ่ม frame_wrap (bootstrap ต้องไม่ใส่กลับ)", !(P3.open_door.addons || []).includes("frame_wrap"), (P3.open_door.addons || []).join(","));
    ok("ครอบวงกบไม้: ไม่มีปุ่ม frame_wrap (ขายซ้ำกับตัวรุ่น)", !(P3.woodjamb.addons || []).includes("frame_wrap"), (P3.woodjamb.addons || []).join(","));
    ok("รุ่นอื่นยังมีปุ่ม frame_wrap (เลื่อน SMS · ติดตาย)", (P3.sms_slide.addons || []).includes("frame_wrap") && (P3.fixed.addons || []).includes("frame_wrap"));
    ok("ปุ่มอื่นของ บานเปิด/ครอบวงกบไม้ ยังอยู่ครบ (ธรณี · มุ้ง · มือจับ)", ["thresh", "mosquito", "cmech"].every((a) => P3.open_door.addons.includes(a)) && P3.woodjamb.addons.includes("mosquito"));
    const legacy = RUN("open_door", { ...OD, addons: { frame_wrap: "3" } });
    ok("ใบเก่าที่เลือก frame_wrap ไว้บนบานเปิด: ยังคิดราคาเดิม (700 × (กว้าง+2สูง))", legacy.lines.some((l) => l.cat === "addon" && /ครอบวงกบอลู/.test(l.name) && l.amount === 5.5 * 700), "");
  }

  // ── ข้อ 3: เฟี้ยม ธรณี (ชีต "คิดทุน เฟี้ยม" B6/C14/D36) ──
  {
    const F2 = { w: 120, h: 200, p: 2, form: "2บาน: รวบเปิดซ้าย (2-0)" }, F4 = { w: 320, h: 240, p: 4, form: "4บาน: รวบเปิดซ้าย (4-0)" };
    const d = (b, t) => dCost("folding", b, { spec: { threshf: t } });
    ok("เฟี้ยม หลังเต่า (B24018 905): ทุน −540 ทั้ง 120×200 และ 320×240 (Excel)", near(d(F2, "ธรณีหลังเต่า"), -540) && near(d(F4, "ธรณีหลังเต่า"), -540), `${d(F2, "ธรณีหลังเต่า")}/${d(F4, "ธรณีหลังเต่า")}`);
    ok("เฟี้ยม รางยู (B24017 305 + กรีดพื้น 200/ม.): ทุน −900 @1.2 ม. · −500 @3.2 ม. (Excel)", near(d(F2, "รางยู"), -900) && near(d(F4, "รางยู"), -500), `${d(F2, "รางยู")}/${d(F4, "รางยู")}`);
    const code = (t) => (RUN("folding", { ...F2, spec: { threshf: t } }).lines.find((l) => /เฟรมล่าง|รางยู/.test(l.name) && l.cat === "alu") || {}).code;
    ok("เฟี้ยม: เฟรมล่างตามธรณี = B24003 / B24018 / B24017", code("ธรณีกันน้ำ") === "B24003" && code("ธรณีหลังเต่า") === "B24018" && code("รางยู") === "B24017", [code("ธรณีกันน้ำ"), code("ธรณีหลังเต่า"), code("รางยู")].join("/"));
    // ใบตัดต้องได้รหัสเฟรมล่างเดียวกัน
    const CE = await import("../src/lib/cutlist/engine.ts"), CP = await import("../src/lib/cutlist/products.ts");
    const cutCode = (t) => CE.computeCutList(CP.SMS240_BIFOLD, { W: 120, H: 200, N: 2, rail: "2L0R", fold2: "เดี่ยว", foldSill: t }).rows.filter((r) => ["B24003", "B24018", "B24017"].includes(r.code) && r.qty > 0).map((r) => r.code).join(",");
    ok("ใบตัดเฟี้ยม: เฟรมล่างได้รหัสเดียวกับคิดราคา (กันน้ำ/หลังเต่า/รางยู)", cutCode("ธรณีกันน้ำ") === "B24003" && cutCode("ธรณีหลังเต่า") === "B24018" && cutCode("รางยู") === "B24017",
      [cutCode("ธรณีกันน้ำ"), cutCode("ธรณีหลังเต่า"), cutCode("รางยู")].join("/"));
    const fr2 = fs.readFileSync("src/lib/cutlist/from-recipe.ts", "utf8");
    ok("from-recipe ส่งธรณีเฟี้ยม (threshf) ไปใบตัด", /foldSill/.test(fr2) && /spec\?\.threshf/.test(fr2));
  }

  // ── ข้อ 4: E-series รางล่างภายใน ── (ไม่มีใบตัด E-series ในระบบ — ตรวจฝั่งคิดราคาอย่างเดียว)
  {
    const E = (w, h, p) => ({ w, h, p, form: "อิสระ" }), low = { spec: { bottomrail: "รางเตี้ย (งานใน)" } };
    ok("E-series รางเตี้ย (งานใน) 300×220 2 บาน: ทุน −2,412.11 (E-03 825 · ถาดลองน้ำ 0) (Excel)", near(dCost("eseries", E(300, 220, 2), low), -2412.11), String(dCost("eseries", E(300, 220, 2), low)));
    ok("E-series รางเตี้ย (งานใน) 600×250 4 บาน: ทุน −3,669.99 (Excel)", near(dCost("eseries", E(600, 250, 4), low), -3669.99), String(dCost("eseries", E(600, 250, 4), low)));
    const r = RUN("eseries", { ...E(300, 220, 2), ...low });
    ok("E-series งานใน: ไม่มีถาดลองน้ำ E-03B · เฟรมล่าง E-03 ราคา 825", !r.lines.some((l) => /E-03B|ถาดลองน้ำ/.test(l.name)) && r.lines.some((l) => l.code === "E-03" && /ภายใน/.test(l.name) && l.unitPrice === 825));
    ok("E-series รางกันน้ำ (ค่าตั้งต้น): ยังมีถาดลองน้ำ + เฟรมล่าง 2,152", RUN("eseries", E(300, 220, 2)).lines.some((l) => l.code === "E-03B") && RUN("eseries", E(300, 220, 2)).lines.some((l) => l.code === "E-03" && l.unitPrice === 2152));
  }

  // ── ข้อ 5: PC Door แบ่ง 4 ──
  {
    const d = dCost("pcdoor", { w: 160, h: 220, p: 2, form: "แบ่ง 2" }, { p: 4, form: "แบ่ง 4" });
    const d2 = dCost("pcdoor", { w: 240, h: 240, p: 2, form: "แบ่ง 2" }, { p: 4, form: "แบ่ง 4" });
    ok("PC Door แบ่ง 4 (160×220): ทุน +4,415.03 · (240×240) +4,672.63 (Excel)", near(d, 4415.03) && near(d2, 4672.63), `${d.toFixed(2)}/${d2.toFixed(2)}`);
    const q = (form, p, re) => ((RUN("pcdoor", { w: 160, h: 220, p, form }).lines.find((l) => re.test(l.name)) || {}).qty);
    ok("PC Door แบ่ง 4: กลอน+ปลายกลอน ×2 ชุด · น็อตประกอบบาน 8", q("แบ่ง 4", 4, /^กลอน/) === 2 && q("แบ่ง 4", 4, /^ปลายกลอน/) === 2 && q("แบ่ง 4", 4, /^น็อตประกอบ/) === 8);
    ok("PC Door: ชิ้นส่วนมือจับ (แกน/ปลาย/ตัวที/ก้ามปู) ไม่คูณจำนวนบาน — แบ่ง 4 = แบ่ง 2", ["แกนมือจับ A", "แกนมือจับ B", "ปลายมือจับ", "ตัวที", "ก้ามปู"].every((n) => q("แบ่ง 4", 4, new RegExp("^" + n)) === q("แบ่ง 2", 2, new RegExp("^" + n))));
  }

  // ── ข้อ 6: Shower ชุดอลู ยู 5 หุน สีเทา 230 ──
  {
    const A = { w: 80, h: 200, p: 1, form: "บานตาย", material: "อลูมิเนียม" };
    const u5 = (colorKey, color) => RUN("shower", { ...A, colorKey, color }).lines.filter((l) => /ยู5หุนอลู/.test(l.name));
    ok("Shower อลู สีเทาซาฮาร่า: ยู 5 หุน 230/เส้น · อบขาว/ดำ/ลายไม้ 200/เส้น", u5("sahara", "sahara")[0].unitPrice === 230 && u5("sahara_black", "sahara")[0].unitPrice === 230
      && u5("white", "white")[0].unitPrice === 200 && u5("black", "white")[0].unitPrice === 200 && u5("wood_teak", "woodStock")[0].unitPrice === 200,
      [u5("sahara", "sahara")[0].unitPrice, u5("white", "white")[0].unitPrice].join("/"));
    const g = dCost("shower", A, { colorKey: "sahara", color: "sahara" });
    ok("Shower อลู เทา 80×200: ทุน +28 · ประตู 90×210 +56 (Excel)", near(g, 28, 1.5)
      && near(dCost("shower", { w: 90, h: 210, p: 1, form: "บานตาย+บานเปิด", material: "อลูมิเนียม", spec: { dw: "60", dh: "200", cw: "150" } }, { colorKey: "sahara", color: "sahara" }), 56, 1.5), String(g));
  }

  // ── ข้อ 7 (แก้ 30 ต.ค.69): รุ่นขายเหมา (R3.9 สำรอง) คาดตารางยังเหมา ฿/ม. ตามสี · UI ใช้ gridRateFor ตารางเดียวกับ engine ──
  {
    // รุ่น R3.9 สำรอง (sellR39) เกิดจาก bootstrap — ทำบนสำเนา ไม่แตะ PRODUCTS จริง
    const P4 = JSON.parse(JSON.stringify(PRODUCTS, (k, v) => (typeof v === "function" ? undefined : v)));
    applyBootstrap(P4, R39DATA);
    const L = Object.values(P4).find((p) => p && p.sellR39 && p.group === 1) || Object.values(P4).find((p) => p && p.sellR39);
    const LG = { ...L, addons: [...(L.addons || []), "grid"] };
    const gl = (color, key) => (computeCost(PB, LG, { w: 200, h: 220, p: 2, form: LG.defForm, spec: {}, addons: { grid: { nh: 2, nv: 1 } }, color, colorKey: key }).lines.find((l) => l.cat === "addon" && /คาดตาราง/.test(l.name)) || {}).unitPrice;
    ok(`รุ่นขายเหมา (${L.id}) คาดตาราง ลายไม้ Fuji = 300 · อบพิเศษ 300 · ลายไม้สต็อก 250 · ขาว 200`, gl("woodSpecial", "wood_fuji_oak") === 300 && gl("special", "special") === 300 && gl("woodStock", "wood_teak") === 250 && gl("white", "white") === 200,
      [gl("woodSpecial", "wood_fuji_oak"), gl("special", "special"), gl("woodStock", "wood_teak"), gl("white", "white")].join("/"));
    const ui = fs.readFileSync("src/components/calculator40/AddonsSection.tsx", "utf8");
    ok("UI คาดตาราง ส่ง colorKey ให้ gridRateFor (ตารางเดียวกับ engine)", /gridRateFor\(color, colorKey\)/.test(ui));
  }

  // ── ข้อ 8: ทึบล่างลูกฟูก / แผ่นลูกฟูกแทนกระจก = ของจริง (เจ้าของสั่ง 29 ต.ค.69 "อลูลูกฟูกที่เป็นออปชั่น ก็ต้องคิดเป็นของ") ──
  //   เส้นลูกฟูก 2 หน้า JR01994 กว้าง 10 ซม. · จำนวน = ceil(กว้างแผ่น ÷ 10 ซม.) · ยาว = สูงแผ่น · ราคาตามสี (ชีตราคาสี) เหมือนบานโซลิด
  //   คอมโพสิต / เกล็ด Z ยังเหมา R3.9 (ยังไม่มีทุนของจริง)
  {
    const OP = { w: 150, h: 220, p: 1, form: "มีธรณี" };
    const ODP = { ...PRODUCTS.open_door, addons: [...PRODUCTS.open_door.addons, "solid_panel"] };
    const run = (key, bake, type, extra) => computeCost(PF, ODP, { ...OP, color: bake, colorKey: key, spec: {}, addons: { solid_panel: { type, w: 1.5, h: 0.6 } }, ...(extra || {}) });
    const base = computeCost(PF, ODP, { ...OP, color: "white", colorKey: "white", spec: {}, addons: {} });
    const lk = run("white", "white", "look");
    const ln = lk.lines.find((l) => l.cat === "alu" && /ลูกฟูก2ทาง \(ทึบล่าง\)/.test(l.name));
    ok("ทึบล่างลูกฟูก 1.5×0.6 → เส้นลูกฟูก 15 ชิ้น × 0.6 ม. ในกองอลู", ln && ln.pieces === 15 && Math.abs(ln.count.seg - 0.6) < 0.01, ln ? `${ln.pieces} × ${ln.count.seg}` : "ไม่มีบรรทัด");
    ok("ไม่มีบรรทัดเหมา 'แผ่นทึบล่าง' แล้ว", !lk.lines.some((l) => l.cat === "addon" && /แผ่นทึบล่าง/.test(l.name)));
    ok("ราคาเส้นสีขาว = 432 (JR01994 เหมือนบานโซลิด)", ln && ln.unitPrice === 432, ln ? String(ln.unitPrice) : "");
    const gBase = base.lines.find((l) => l.cat === "glass"), gLk = lk.lines.find((l) => l.cat === "glass");
    ok("หักกระจกส่วนทึบ 0.9 ตร.ม. ออก", gBase && gLk && Math.abs((gBase.qty - gLk.qty) - 0.9) < 0.01, gBase && gLk ? `${gBase.qty} → ${gLk.qty}` : "");
    ok("ทุนของขึ้น (เส้นลูกฟูก) · ขายขึ้นตาม", lk.cost.total > base.cost.total - 0.9 * 264 && lk.sell.withInstall > base.sell.withInstall, `${base.sell.withInstall} → ${lk.sell.withInstall}`);
    const sah = run("sahara", "sahara", "look").lines.find((l) => l.cat === "alu" && /ทึบล่าง/.test(l.name));
    ok("สีเทาซาฮาร่า: ราคาเส้นตามชีตราคาสี 687", sah && sah.unitPrice === 687, sah ? String(sah.unitPrice) : "");
    ok("ทึบล่างคอมโพสิต: ยังเหมา 3,300 ทุกสี", ["white", "sahara"].every((k, i) => { const l = run(k, ["white", "sahara"][i], "comp").lines.find((x) => x.cat === "addon" && /แผ่นทึบล่าง/.test(x.name)); return l && l.unitPrice === 3300; }));
    // แผ่นลูกฟูกแทนกระจก (ทั้งบาน) — ติดตาย 150×150 = กระจก 2.25 ตร.ม. → 2.25 ÷ (1.5 × 0.1) = 15 เส้น × 1.5 ม.
    const fx = computeCost(PF, PRODUCTS.fixed, { w: 150, h: 150, p: 1, glassType: "แผ่นลูกฟูก", color: "white", colorKey: "white", spec: {}, addons: {} });
    const fl = fx.lines.find((l) => l.cat === "alu" && /ลูกฟูก2ทาง \(แทนกระจก\)/.test(l.name));
    ok("แผ่นลูกฟูกแทนกระจก ติดตาย 150×150 → 15 เส้น × 1.5 ม. · ไม่มีบรรทัดกระจก", fl && fl.pieces === 15 && Math.abs(fl.count.seg - 1.5) < 0.01 && !fx.lines.some((l) => l.cat === "glass"), fl ? `${fl.pieces} × ${fl.count.seg}` : "ไม่มีบรรทัด");
    ok("แผ่นลูกฟูกแทนกระจก ไม่เตือน 'ยังไม่มีน้ำหนัก'", !(fx.weight && fx.weight.missing || []).some((m) => /แผ่นลูกฟูก/.test(m)));
    const ui = fs.readFileSync("src/components/calculator40/AddonsSection.tsx", "utf8");
    ok("UI ทึบล่าง: ลูกฟูกบอกว่าถอดเส้นจริง", /อลูลูกฟูก \(ถอดเส้นจริง\)/.test(ui));
  }

  // ── ข้อ 9: Shower เข้ามุม/อุปกรณ์ดำ บวกหลังขั้นต่ำ · ราวจับยู 5 หุน ซ่อนเมื่อแบบเสาตั้งมีราวจับแล้ว ──
  {
    const S = { w: 80, h: 200, p: 1, form: "บานตาย", material: "สแตนเลส" };
    const sell = (addons) => RUN("shower", { ...S, addons }).sell.withInstall;
    ok("Shower เข้ามุม: ขายเพิ่ม 3,000 เต็ม (บวกหลังขั้นต่ำ 14,000 — เดิมโดนดูดเหลือ 2,000)", sell({ shower_corner: "yes" }) - sell({}) === 3000, String(sell({ shower_corner: "yes" }) - sell({})));
    ok("Shower อุปกรณ์ดำ +4,000 · ทอง +6,000 บวกเต็ม", sell({ shower_hw: "black" }) - sell({}) === 4000 && sell({ shower_hw: "gold" }) - sell({}) === 6000);
    ok("Shower ขั้นต่ำ 14,000 (บานตาย) ยังทำงานเมื่อไม่เลือกออปชั่น", sell({}) >= 14000, String(sell({})));
    const H = (material) => RUN("handrail", { w: 400, h: 100, p: 4, material, addons: { handrail_grip: "u5" } }).lines.filter((l) => l.cat === "addon" && /ราวจับด้านบน/.test(l.name)).length;
    ok("ราวกันตก: แบบเสาตั้ง+ราวจับอลู ไม่คิดราวจับยู 5 หุนซ้ำ · แบบอื่นยังคิด 500/ม.", H("เฉียง|เสาตั้ง+ราวจับอลู") === 0 && H("ตรง|เสาตั้ง+ราวจับอลู") === 0 && H("เฉียง|ยูเหล็ก+ครอบอลู") === 1 && H("เฉียง|หมุดแปะข้าง") === 1,
      [H("เฉียง|เสาตั้ง+ราวจับอลู"), H("เฉียง|ยูเหล็ก+ครอบอลู"), H("เฉียง|หมุดแปะข้าง")].join("/"));
    const ui = fs.readFileSync("src/components/calculator40/AddonsSection.tsx", "utf8");
    ok("UI ราวจับ: ซ่อนด้วย handrailHasGrip ตัวเดียวกับ engine", /handrailHasGrip\(material\)/.test(ui));
  }
}
// 14 ต.ค.69 เจ้าของ: บานตู้ Futuretech เส้นสีดำยาว 6 ม. (เฟรม 975 · มือจับ 1,500) · เส้นสีชุบยาว 3 ม. (เฟรม 875 · มือจับ 1,015)
//   ไฟล์ชีตหาร 600 ทั้งสองสี = นับเส้นชุบขาดครึ่ง
console.log("\n═══ บานตู้ Futuretech — ความยาวเส้นตามสี ═══");
{
  const ft = (m) => computeCost(PB, PRODUCTS.cabinet_face, { w: 120, h: 240, p: 2, form: "บานเลื่อน", material: m, glassType: "ใส 5มม." });
  const q = (r, re) => ((r.lines || []).find((l) => re.test(l.name || "")) || {}).qty;
  const blk = ft("สีดำ"), gold = ft("สีทอง");
  // 2 บาน กว้างบานละ 60 สูง 240 → เฟรม (2×60+240)×2 = 720 ซม. · มือจับ 240×2 = 480 ซม.
  ok("สีดำ เฟรม = 720 ÷ 600 = 1.2 เส้น (6 ม.)", Math.abs(q(blk, /เฟรม.*อบขาว/) - 1.2) < 0.01, String(q(blk, /เฟรม.*อบขาว/)));
  ok("สีดำ มือจับ = 480 ÷ 600 = 0.8 เส้น (6 ม.)", Math.abs(q(blk, /มือจับ อบขาว/) - 0.8) < 0.01, String(q(blk, /มือจับ อบขาว/)));
  ok("สีชุบ เฟรม = 720 ÷ 300 = 2.4 เส้น (3 ม.)", Math.abs(q(gold, /เฟรม.*ชุบ/) - 2.4) < 0.01, String(q(gold, /เฟรม.*ชุบ/)));
  ok("สีชุบ มือจับ = 480 ÷ 300 = 1.6 เส้น (3 ม.)", Math.abs(q(gold, /มือจับ สีชุบ/) - 1.6) < 0.01, String(q(gold, /มือจับ สีชุบ/)));
}

// ── ระแนงบังตา เลือก "ระแนงสลับ" ได้ทุกรูปแบบ (เจ้าของ 28 ต.ค.69 "ระแนงต้องใส่สลับได้ทุกอัน") ──
//   ติดตาย แนวตั้ง = รุ่นระแนงสลับเป๊ะ (ของ/ค่าแรง/ราคาขาย) · ไม่เลือกสลับ = ราคาเดิมไม่ขยับ
console.log("\n═══ ระแนงบังตา + ระแนงสลับ ═══");
{
  const sl = { rnBox: "1.6x4", rnFace: "10.16", rnGap: "2.5", rnFrame: "ไม่รวมโครง", panelform: "ติดตาย", gslat: "ระแนงสลับ", gboxB: "1x1.6", gfaceB: "4.5", gaRun: "3", gbRun: "5" };
  for (const [w, h] of [[200, 200], [400, 200], [600, 250]]) {
    const a = computeCost(PB, PRODUCTS.louver, { w, h, p: 1, form: "ตั้ง", color: "white", colorKey: "white", spec: sl });
    const b = computeCost(PB, PRODUCTS.louver_slip, { w, h, p: 1, form: "นอน", color: "white", colorKey: "white",
      spec: { boxA: "1.6x4", showA: "10.16", cntA: "3", boxB: "1x1.6", showB: "4.5", cntB: "5", rnGap: "2.5", rnFrame: "ไม่รวมโครง" } });
    ok(`${w}×${h} ระแนงบังตา-สลับ = ระแนงสลับ (ขาย ${b.sell.withInstall})`,
      a.sell.withInstall === b.sell.withInstall && Math.abs(a.cost.total - b.cost.total) < 0.5 && Math.abs(a.labor.install - b.labor.install) < 0.5,
      `${a.sell.withInstall} vs ${b.sell.withInstall}`);
  }
  const plain = computeCost(PB, PRODUCTS.louver, { w: 200, h: 240, p: 1, form: "นอน", color: "white", colorKey: "white", spec: { rnBox: "1.6x4", rnFace: "4.5", rnGap: "5", rnFrame: "ไม่รวมโครง", panelform: "ติดตาย" } });
  ok("ระแนงบังตาปกติ 200×240 ไม่ขยับ (ทุน 10,980)", Math.abs(plain.cost.total - 10980) < 1, String(plain.cost.total));
  const ns = computeCost(PB, PRODUCTS.louver, { w: 400, h: 200, p: 1, form: "นอน", color: "white", colorKey: "white", spec: sl });
  ok("สลับ แนวนอน มีใบ B (สลับได้ทั้งนอน/ตั้ง)", (ns.lines || []).some((l) => /ใบระแนง B/.test(l.name) && l.qty > 0), "");
}

// ── กันสาด/จั่วหลายด้าน มีหลังคาผสม (วัสดุที่ 2) เหมือนหลังคาปกติ (เจ้าของทัก 29 ต.ค.69) ──
console.log("\n═══ หลายด้าน + หลังคาผสม ═══");
{
  const mix = { roof_2nd: { mat: "โพลีตัน", len: 4, proj: 1.5, rate: 1200 } };   // 4×1.5 = 6 ตร.ม. × 1,200 = 7,200
  for (const id of ["roof", "roof_gable", "roof_multi", "gable_multi"]) {
    ok(`${PRODUCTS[id].name} มีให้เลือกหลังคาผสม`, PRODUCTS[id].addons.includes("roof_2nd"));
    const base = C(id, { w: 400, h: 200, p: 1 });
    const r = C(id, { w: 400, h: 200, p: 1, addons: mix });
    ok(`${PRODUCTS[id].name} หลังคาผสม 6 ตร.ม. × 1,200 = 7,200 ขึ้นในรายการ`, addonSell(r, /หลังคาผสม/) === 7200 && r.sell.withInstall > base.sell.withInstall, `${addonSell(r, /หลังคาผสม/)}`);
  }
  ok("กลาสเฮ้าส์หลายด้าน ไม่ได้เพิ่ม (ไม่ได้สั่ง)", !PRODUCTS.glasshouse_multi.addons.includes("roof_2nd"));
}

// ── บานโซลิด เส้นคาดตาราง เลือกฝั่ง/ลายได้ (เจ้าของสั่ง 29 ต.ค.69) ──
//   150×200 1 บาน: เต็มบาน = trunc((150−18)÷3.8) = 34 เส้น/ฝั่ง · 2 ฝั่ง = 68 · ฝั่งเดียว = 34 · ระบุ 3 แถบ 2 ฝั่ง = 6
console.log("\n═══ บานโซลิด เส้นคาดตาราง ═══");
{
  // นับ "ชิ้น" (pieces) ไม่ใช่ "เส้นสต็อก 6 ม." (qty)
  const grid = (r) => r.lines.filter((l) => /เส้นคาดตาราง/.test(l.name)).reduce((s, l) => s + (Number(l.pieces) || 0), 0);
  const run = (spec) => C("bansolid", { w: 150, h: 200, p: 1, form: "มีธรณี", spec: { solidLayer: "โซลิด 2 ชั้น", ...spec } });
  const base = run({});
  ok("ค่าตั้งต้น (เต็มบาน 2 ฝั่ง) = 68 เส้น (สูตรเดิม)", grid(base) === 68, String(grid(base)));
  const one = run({ gridSide: "ฝั่งนอก" });
  ok("ฝั่งนอก อย่างเดียว = 34 เส้น · ทุนถูกลง", grid(one) === 34 && one.cost.total < base.cost.total, `${grid(one)} / ${one.cost.total}`);
  const inn = run({ gridSide: "ฝั่งใน" });
  ok("ฝั่งใน = ฝั่งนอก ราคาเท่ากัน", grid(inn) === 34 && inn.cost.total === one.cost.total, `${inn.cost.total} vs ${one.cost.total}`);
  const n3 = run({ gridPat: "ระบุจำนวนแถบ", gridN: "3" });
  ok("ระบุ 3 แถบ 2 ฝั่ง = 6 เส้น", grid(n3) === 6, String(grid(n3)));
  const n5one = run({ gridPat: "ระบุจำนวนแถบ", gridN: "5", gridSide: "ฝั่งใน" });
  ok("ระบุ 5 แถบ ฝั่งเดียว = 5 เส้น", grid(n5one) === 5, String(grid(n5one)));
  const l1 = run({ solidLayer: "โซลิด 1 ชั้น", gridPat: "ระบุจำนวนแถบ", gridN: "2", gridSide: "ฝั่งนอก" });
  ok("โซลิด 1 ชั้น ก็เลือกได้ (2 แถบ ฝั่งนอก = 2 เส้น)", grid(l1) === 2, String(grid(l1)));
  const two = run({ p: 2 });
  const n3p2 = C("bansolid", { w: 150, h: 200, p: 2, form: "มีธรณี", spec: { gridPat: "ระบุจำนวนแถบ", gridN: "3" } });
  ok("2 บาน ระบุ 3 แถบ 2 ฝั่ง = 3×2×2 = 12 เส้น", grid(n3p2) === 12, String(grid(n3p2)));
  // ช่องจำนวนแถบ ล็อกไว้จนกว่าจะเลือก "ระบุจำนวนแถบ"
  const gn = PRODUCTS.bansolid.specOpts.find((o) => o.key === "gridN");
  ok("ช่องจำนวนแถบ ผูกกับ ลายคาดตาราง=ระบุจำนวนแถบ", gn && gn.showIf && gn.showIf.key === "gridPat" && gn.showIf.val === "ระบุจำนวนแถบ");
  void two;
}

// ── QA 30 ต.ค.69 (เทสก่อนใช้จริง): ม่านซิป มอเตอร์/รีโมท จาก addons · ห้องกระจกไม่คิดสีซ้ำ · ลูกฟูกในรุ่นขายเหมายังเหมา ──
console.log("\n═══ QA 30 ต.ค.69 ═══");
{
  const Z = (addons) => computeCost(PB, PRODUCTS.zipscreen, { w: 300, h: 240, p: 1, form: PRODUCTS.zipscreen.defForm, color: "white", colorKey: "white", spec: {}, addons });
  const zb = Z({}), zs = Z({ zip_motor: "solar" }), zn = Z({ zip_noremote: "yes" });
  ok("ม่านซิป เลือกมอเตอร์โซลาร์ (addons.zip_motor) ราคาขึ้น", zs.sell.withInstall > zb.sell.withInstall, `${zb.sell.withInstall} → ${zs.sell.withInstall}`);
  ok("ม่านซิป ไม่เอารีโมท (addons.zip_noremote) ราคาลง", zn.sell.withInstall < zb.sell.withInstall, `${zb.sell.withInstall} → ${zn.sell.withInstall}`);
  const { panePrice } = await import("../src/lib/calculator40/pane-calc.ts");
  for (const [id, w, h] of [["louver", 2, 2.4], ["gate", 4, 2], ["louver_slip", 2, 2.4]]) {
    const g1 = computeCost(PB, PRODUCTS[id], { w: w * 100, h: h * 100, p: 1, form: PRODUCTS[id].defForm, color: "woodSpecial", colorKey: "wood_fuji_oak", stockColor: "ลายไม้อบพิเศษ", spec: {}, addons: {}, profitPct: 100, installProfitPct: 100 });
    const g6 = panePrice({ key: 0, typeKey: id, w, h, n: 1, addons: {} }, PB, "wood_fuji_oak", "", 100);
    ok(`ห้องกระจก ${PRODUCTS[id].name} ลายไม้ Fuji Oak = หน้า G1 (ไม่บวกสีโครงซ้ำ)`, !g6.r.lines.some((l) => /สีโครงพิเศษ/.test(l.name)) && Math.abs(g6.amount - g1.sell.withInstall) <= 100, `${g6.amount} vs ${g1.sell.withInstall}`);
  }
  const AW = { ...PRODUCTS.aluwave, addons: [...(PRODUCTS.aluwave.addons || []), "solid_panel"] };
  const a0 = computeCost(PB, AW, { w: 300, h: 240, p: 1, form: AW.defForm, color: "white", colorKey: "white", spec: {}, addons: {} });
  const a1 = computeCost(PB, AW, { w: 300, h: 240, p: 1, form: AW.defForm, color: "white", colorKey: "white", spec: {}, addons: { solid_panel: { type: "look", w: 3, h: 0.8 } } });
  ok("รุ่นขายเหมา (aluwave) เลือกลูกฟูก → ราคาขึ้นแบบเหมา 3,500/ตร.ม. (ไม่ใช่ทุนขึ้นแต่ขายนิ่ง)", Math.abs((a1.sell.withInstall - a0.sell.withInstall) - 3 * 0.8 * 3500) < 1, `${a0.sell.withInstall} → ${a1.sell.withInstall}`);
  const cw = computeCost(PB, PRODUCTS.ceil_wood, { w: 300, h: 300, p: 1, form: PRODUCTS.ceil_wood.defForm, material: "วัสดุที่ไม่มีแล้ว", color: "white", colorKey: "white", spec: {}, addons: {} });
  ok("ฝ้าไม้เทียม วัสดุที่ไฟล์ไม่มีแล้ว → ไม่เป็น NaN + มีคำเตือน", Number.isFinite(cw.sell.withInstall) && cw.sell.withInstall > 0 && (cw.hwMissing || []).some((m) => /ไม่มีในไฟล์/.test(m.name)), String(cw.sell.withInstall));
}

// ── บานโซลิด Digital door lock (เจ้าของสั่ง 29 ต.ค.69) — ราคามือจับดิจิตอล + ตัดชุดล็อคมาตรฐาน 4 ชิ้น ──
console.log("\n═══ บานโซลิด Digital door lock ═══");
{
  const LOCK = /มือจับ ล็อค\+กุญแจ \(คิงโบ\)|ตลับกุญแจไฮด้า|ไส้กุญแจ|แผ่นรับล็อค/;
  const lockQty = (r) => r.lines.filter((l) => l.cat !== "addon" && LOCK.test(l.name)).reduce((s, l) => s + (Number(l.qty) || 0), 0);
  const base = C("bansolid", { w: 150, h: 200, p: 1, form: "มีธรณี" });
  const dg = C("bansolid", { w: 150, h: 200, p: 1, form: "มีธรณี", addons: { handleType: "digihandle", digihandle: "10000" } });
  ok("บานโซลิด มี Digital door lock ให้เลือก", PRODUCTS.bansolid.addons.includes("digihandle"));
  ok("ไม่เลือก = ชุดล็อคมาตรฐานครบ 4 ชิ้น", lockQty(base) === 4, String(lockQty(base)));
  ok("เลือกดิจิตอล = ชุดล็อคมาตรฐาน 0 ชิ้น", lockQty(dg) === 0, String(lockQty(dg)));
  ok("ขึ้นบรรทัด มือจับดิจิตอล 10,000", addonSell(dg, /มือจับดิจิตอล/) === 10000, String(addonSell(dg, /มือจับดิจิตอล/)));
  // ทุนชุดล็อคมาตรฐาน 1,059 (330+285+429+15) หายไป · ส่วนทุนรวมจะบวกทุนดิจิตอล (R3.9 ทุน≈ขาย÷2) แทน
  const lockAmt = (r) => r.lines.filter((l) => l.cat !== "addon" && LOCK.test(l.name)).reduce((s, l) => s + (Number(l.amount) || 0), 0);
  ok("ทุนชุดล็อคมาตรฐาน 1,059 → 0", Math.abs(lockAmt(base) - 1059) < 0.5 && lockAmt(dg) === 0, `${lockAmt(base)} → ${lockAmt(dg)}`);
  ok("ทุนรวม = ของเดิม − 1,059 + ทุนดิจิตอล 5,000", Math.abs((dg.cost.total - base.cost.total) - (5000 - 1059)) < 0.5, String(dg.cost.total - base.cost.total));
}

// ── 🏠 งานกั้นห้อง (G6): ราคา "ผลิตอย่างเดียว" แยกจาก "ผลิต+ติดตั้ง" (เจ้าของสั่ง 5 พ.ย.69) ──
//   ทุกชิ้นที่คิดผ่าน engine มี sell.mfgOnlyNet อยู่แล้ว → RoomComposer คิดคู่ ส่ง mfgTotal ให้หน้าหลัก
//   หน้าหลักใช้ laborMode ตัวเดียวกับรุ่นปกติ (การ์ดกดสลับ · ราคาที่ขึ้นใบ · บรรทัด "ไม่รวมค่าติดตั้ง" · recipe)
console.log(NL + "═══ 🏠 ห้องกระจก G6 — ราคาผลิตอย่างเดียว แยกติดตั้ง ═══");
{
  const rc = fs.readFileSync("src/components/calculator40/RoomComposer.tsx", "utf8");
  const cc = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  const has = (t, re) => re.test(t);
  ok("RoomComposer: sellOf ใช้ sell.mfgOnlyNet ของ engine · sideTotal/ceilPrice คิดโหมด mfg ด้วย",
    has(rc, /mode === "mfg" \? \(Number\(r\.sell\.mfgOnlyNet\)/) && has(rc, /sideTotal\(.*, "mfg"\)/) && has(rc, /ceilPrice\(.*, "mfg"\)/));
  ok("RoomComposer: ส่ง mfgTotal/sidesMfg/roofMfg/ceilMfg ให้หน้าหลัก",
    has(rc, /mfgTotal: roomTotalMfg, sidesMfg: sideTotalsMfg, roofMfg: roofTotalMfg, ceilMfg: ceilTotalMfg/));
  ok("ราคาผลิตอย่างเดียว ไม่รวมรื้อ/ป้องกันหน้างาน (svcTotal)",
    has(rc, /roomTotalMfg = useMemo[\s\S]*?floorTotalMfg \+ fanTotal \+ servicesTotal;\s*return ceil100/));   // 14 พ.ย.69 พื้นไม้เทียม WPC มีค่าติดตั้งแยก → โหมดผลิตใช้ floorTotalMfg
  {
    // 14 พ.ย.69: memo ที่คิดราคาด้วย profitOpt ต้องมี profitKey ใน deps ทุกตัว (ไม่งั้นปรับกำไรค่าผลิต/ค่าติดตั้งแล้วยอดห้องค้าง)
    //   ตัดซอร์สทีละก้อน useMemo( … แล้วหา deps ตัวแรกของก้อนนั้น (รูป "}, [..]);" หรือ "[..]" ขึ้นบรรทัดแล้ว ");")
    const memos = rc.replace(/\r\n/g, "\n").split("useMemo(").slice(1)
      .map((c) => { const m = c.match(/\n\s*(?:\}, )?\[([^\]\n]*)\]\s*\);/); return m ? [c.slice(0, m.index), m[1]] : null; })
      .filter((m) => m && /profitOpt/.test(m[0]));
    const bad = memos.filter((m) => !/\bprofitKey\b/.test(m[1]));
    ok("RoomComposer: memo ที่ใช้กำไร 3 ก้อน (profitOpt) มี profitKey ใน deps ครบ", memos.length >= 7 && bad.length === 0, memos.length + " memo · ขาด " + bad.length);
    ok("RoomComposer: ส่วนลดพื้นเรตเหมา บีบ 0–100% (กรอกเกิน/ติดลบ ราคาไม่ติดลบ/ไม่เพิ่ม)",
      has(rc, /function floorPrice\([\s\S]{0,400}?Math\.min\(100, Math\.max\(0, Number\(discOvr\) \|\| 0\)\) : \(a >= 20 \? 10 : 0\)/));
  }
  ok("RoomComposer: พื้นไม้เทียม WPC คิดจากรุ่น floor_wpc (สูตรไฟล์ถอดทุน)", has(rc, /function floorWpcPrice\(/) && has(rc, /\(PRODUCTS as any\)\.floor_wpc/) && has(rc, /floorMat === "wpc"\) return floorWpcPrice\(/));
  {
    // ราคาพื้นไม้เทียมในห้องกระจก = การ์ด G3 ค่าตั้งต้น (3×4 ม. Entrée สูง 30 ปิดขอบ 2/2 = 99,900 ตามไฟล์) — อินพุตแบบเดียวกับที่ห้องกระจกส่ง (ไม่ส่ง profitPct ของห้อง)
    const fw = computeCost(PB, PRODUCTS.floor_wpc, { w: 300, h: 400, p: 1, form: PRODUCTS.floor_wpc.defForm, material: "Entrée", addons: {}, spec: { wpcH: "30", wpcEdgeW: "2", wpcEdgeL: "2" } });
    // 16 พ.ย.69 ไฟล์ล่าสุด: ค่าแรงตามแถวพื้นสมาร์ทบอร์ด (ติดตั้ง = ผลิต) + เป้ากำไรสุทธิ 30% → 105,500 / 97,300 (Excel จริง B32/B31 · verify-file-calc)
    ok("พื้นไม้เทียม 3×4 ม. (อินพุตแบบห้องกระจก) = 105,500 ตามไฟล์ · ผลิตอย่างเดียว 97,300", fw.sell.withInstall === 105500 && fw.sell.mfgOnly === 97300, fw.sell.withInstall + "/" + fw.sell.mfgOnly);
  }
  ok("อลูลูกฟูกทึบตัวเก่า (aluwave) ซ่อนจากการ์ด/ตัวเลือกบานแล้ว แต่ยังคิดราคาใบเก่าได้", PRODUCTS.aluwave.pickerHide === true && computeCost(PB, PRODUCTS.aluwave, { w: 200, h: 240, p: 1 }).sell.withInstall > 0);
  ok("การ์ดล่าง 2 ใบ กดสลับโหมดได้ (onLaborMode mfg/all)",
    rc.split('onLaborMode?.("mfg")').length - 1 === 1 && rc.split('onLaborMode?.("all")').length - 1 === 1);
  ok("หน้าหลัก: sell.mfgOnlyNet ของห้อง = mfgTotal (ไม่ใช่ราคารวมติดตั้ง)",
    has(cc, /mfgOnly: roomMfg, mfgOnlyNet: roomMfg, withInstall: roomTotals\.total/));
  ok("หน้าหลัก: ส่ง laborMode + onLaborMode ให้ RoomComposer",
    has(cc, /<RoomComposer[\s\S]*?laborMode=\{laborMode\}\s*onLaborMode=\{setLaborMode\}/));
  ok("ขึ้นใบ: ห้องโหมดผลิตอย่างเดียว ใช้ mfgTotal + เขียน 'ไม่รวมค่าติดตั้ง'",
    has(cc, /const totalP = mfg \? \(Number\(rt\.mfgTotal\) > 0/) && has(cc, /if \(mfg\) lines\.push\("- ราคานี้ไม่รวมค่าติดตั้ง \(ส่งของอย่างเดียว\)"\)/));
  ok("สูตรห้อง (recipe kind room) เก็บ laborMode", has(cc, /kind: "room"[\s\S]*?\n\s*laborMode,\s*\/\/ ผลิตอย่างเดียว/));
  // engine: บานติดตาย 150×200 → ผลิตอย่างเดียวต้องถูกกว่ารวมติดตั้ง (ค่าติดตั้งหาย + ลดขายส่งถ้ามี)
  const r = computeCost(PB, PRODUCTS.fixed, { w: 150, h: 200, p: 1, glassType: "เขียว 6มม." });
  ok("engine: บานติดตาย mfgOnlyNet < withInstall", r.sell.mfgOnlyNet < r.sell.withInstall, r.sell.mfgOnlyNet + " vs " + r.sell.withInstall);
}

// ── 📏 นับเส้นอลู "รวมรหัสเดียวกัน" (เจ้าของเจอ 5 พ.ย.69: ติดตาย 140×35 กล่องตั้ง 1 + นอน 1 = 2 เส้น ทั้งที่ใช้เส้นเดียว) ──
//   8 รุ่นที่เคยนับแยกบรรทัด: ติดตาย/หมุน/โซลิด/ครอบวงกบเมืองทอง → packBars (จัดชิ้นลงเส้นจริง)
//   กันสาดหลายด้าน/กลาสเฮ้าส์/กลาสเฮ้าส์หลายด้าน/จั่วหลายด้าน (เส้นจากใบตัด) → poolBars (= ใบตัด barsByCode)
//   รุ่นเผื่อเศษ ×1.3 ไม่แตะ (ไม่มีการปัดขึ้นรายบรรทัดอยู่แล้ว)
console.log(NL + "═══ 📏 นับเส้นอลูรวมรหัสเดียวกัน (5 พ.ย.69) ═══");
{
  const bars = (r, code) => Math.round(r.lines.filter((l) => l.cat === "alu" && l.code === code).reduce((s, l) => s + (Number(l.qty) || 0), 0) * 100) / 100;
  const fx = C("fixed", { w: 140, h: 35, p: 1, form: "กระจกล้วน", glassType: "เขียว 6มม." });
  // 14 พ.ย.69 ไฟล์ถอดทุน (บันทึกการแก้ไข ข้อ 1-2 · 9 พ.ย.69) เปลี่ยนติดตายเป็น "ตัดเท่าไหร่คิดเท่านั้น × เผื่อเศษ 1.3" (เส้น 6 ม.) — เลิก packBars ของรุ่นนี้
  //   กล่อง = (2×กว้างรวม + (ช่อง+1)×สูง) ÷ 600 × 1.3 · 9014 = (2×กว้างรวม + 2×ช่อง×สูง) ÷ 600 × 1.3  (คิดทุน ติดตาย B13/B14)
  const fileBox = (w, h, n) => Math.round((2 * w + (n + 1) * h) / 600 * 1.3 * 100) / 100, file9014 = (w, h, n) => Math.round((2 * w + 2 * n * h) / 600 * 1.3 * 100) / 100;
  ok("ติดตาย 140×35: กล่อง/9014 ตามสูตรไฟล์ = 0.76 เส้น (ไม่ถึง 1 เส้น · เดิมนับ 2+2 → 1+1)", bars(fx, 'กล่อง 1.6"x3"') === fileBox(140, 35, 1) && bars(fx, "9014") === file9014(140, 35, 1), bars(fx, 'กล่อง 1.6"x3"') + "/" + bars(fx, "9014"));
  ok("ติดตาย: ทุกบรรทัดอลูเป็นโหมดเผื่อเศษ (ตัดจริง × 1.3)", fx.lines.filter((l) => l.cat === "alu").every((l) => l.count?.mode === "waste"));
  const fx2 = C("fixed", { w: 600, h: 250, p: 4, form: "กระจกล้วน", glassType: "เขียว 6มม." });
  ok("ติดตาย 600×250×4: กล่อง " + fileBox(600, 250, 4) + " เส้น · 9014 " + file9014(600, 250, 4) + " เส้น ตามสูตรไฟล์", bars(fx2, 'กล่อง 1.6"x3"') === fileBox(600, 250, 4) && bars(fx2, "9014") === file9014(600, 250, 4), bars(fx2, 'กล่อง 1.6"x3"') + "/" + bars(fx2, "9014"));
  {
    const PBoff = { ...PB, ALU_BRAND_ON: false };
    const tot = (w, h, n) => Math.round(computeCost(PBoff, PRODUCTS.fixed, { w, h, p: n, form: "กระจกล้วน", glassType: "เขียว 6มม.", color: "white", colorKey: "white", spec: {}, addons: {} }).cost.total);
    ok("ติดตาย ทุนสีขาว = ไฟล์ (ผลกระทบข้อ 1-2): 50×50 = 898 · 150×200 = 3,519 · 300×250×2 = 7,394", tot(50, 50, 1) === 898 && tot(150, 200, 1) === 3519 && tot(300, 250, 2) === 7394, tot(50, 50, 1) + "/" + tot(150, 200, 1) + "/" + tot(300, 250, 2));
  }
  const wj = C("woodjamb", { w: 130, h: 210, p: 2 });
  ok("ครอบวงกบเมืองทอง 130×210×2: กรอบบาน JR03131 ตั้ง+นอนบาน1+นอนบาน2 รวม 1 เส้น (เดิม 3) · กล่องเรียบ JR01985 รวม 1 (เดิม 2)", bars(wj, "JR03131") === 1 && bars(wj, "JR01985") === 1, bars(wj, "JR03131") + "/" + bars(wj, "JR01985"));
  const pv = C("pivot", { w: 150, h: 200, p: 1 });
  ok("บานหมุน: กรอบประตู F7864 ยาวรวม 7 ม. (lenTotal) → แตกเป็น 6.4 + 0.6 = 2 เส้น (ไม่ใช่ 'ชิ้นยาวเกินเส้น' 1 เส้น)", bars(pv, "F7864") === 2, bars(pv, "F7864"));
  ok("บานหมุน 150×200 ทุนไม่ขยับ (ไม่มีรหัสซ้ำบรรทัด)", Math.round(pv.cost.total) === 11433, Math.round(pv.cost.total));
  for (const id of ["pivot", "bansolid", "woodjamb"]) ok(`${id}: packBars เปิด`, PRODUCTS[id].packBars === true && !PRODUCTS[id].aluWaste);
  ok("fixed: เผื่อเศษ ×1.3 ตามไฟล์ (ไม่ใช่ packBars แล้ว)", PRODUCTS.fixed.aluWaste === true && !PRODUCTS.fixed.packBars);
  for (const id of ["roof_multi", "glasshouse", "glasshouse_multi", "gable_multi"]) ok(`${id}: poolBars เปิด (ตรงใบตัด barsByCode)`, PRODUCTS[id].poolBars === true && !PRODUCTS[id].aluWaste);
  // เส้นจากใบตัด: จำนวนเส้นรวมต่อรหัสในคิดราคา = สรุปเส้นต่อรหัสของใบตัดตัวเดียวกัน
  const { cutAluLines, ALU_FROM_CUTLIST } = await import("../src/lib/calculator40/alu-from-cutlist.ts");
  const { computeCutList } = await import("../src/lib/cutlist/engine.ts");
  const { CUT_SPEC_BY_ID } = await import("../src/lib/cutlist/products.ts");
  for (const id of ["roof_multi", "glasshouse", "glasshouse_multi", "gable_multi"]) {
    const spec = CUT_SPEC_BY_ID[ALU_FROM_CUTLIST[id]];
    const cut = computeCutList(spec, { ...spec.defaults }, 1);
    const al = cutAluLines({ prodId: id, cutInput: {} });
    const d = PRODUCTS[id].defaults || {};
    const r = computeCost(PB, PRODUCTS[id], { w: d.w || 400, h: d.h || 200, p: d.p || 1, form: PRODUCTS[id].defForm, color: "white", colorKey: "white", spec: {}, addons: {}, aluLines: al });
    const bad = cut.barsByCode.filter((b) => r.lines.some((l) => l.cat === "alu" && l.code === b.code) && bars(r, b.code) !== b.bars).map((b) => `${b.code} คิดราคา ${bars(r, b.code)} ≠ ใบตัด ${b.bars}`);
    ok(`${id} ค่าตั้งต้น: เส้นต่อรหัสในคิดราคา = ใบตัด (${cut.barsByCode.length} รหัส)`, bad.length === 0, bad.join(" · "));
  }
  // หน้าเว็บ: ตารางค่าของ ขึ้น "(รหัสนี้รวม N เส้น)" ให้บรรทัด pool
  const cc = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  ok("หน้าคิดราคา: บรรทัดเส้นโหมด pool โชว์ยอดรวมต่อรหัส", cc.includes("รหัสนี้รวม {r2(poolTot)} เส้น"));
}

// ── 🦟 มุ้งเฟรมเล็ก/ใหญ่ คิดราคาตามสีกรอบ เหมือนบานเลื่อน (เจ้าของเจอ 6 พ.ย.69: เปลี่ยนสีแล้วราคาเท่าเดิม) ──
//   เดิมเส้นกรอบอยู่หมวด "ของสิ้นเปลือง" ซึ่งไม่คิดสี → ย้ายเข้าเส้นอลู ผูกรหัสจากใบตัด (เล็ก B30006 · ใหญ่ B20051) นับยาวจริง ÷ 6 ม.
console.log(NL + "═══ 🦟 มุ้งเฟรมเล็ก/ใหญ่ ราคาตามสีกรอบ (6 พ.ย.69) ═══");
{
  const sw = (id, ck) => C(id, { w: 200, h: 200, p: 2, material: "ไฟเบอร์", color: ck, colorKey: ck }).sell.withInstall;
  for (const id of ["screen", "screen_big"]) {
    const w = sw(id, "white"), s = sw(id, "sahara"), wd = sw(id, "wood_teak"), sp = sw(id, "special");
    ok(`${id} 200×200×2: ขาว < เทา/ซาฮาร่า < ลายไม้ (${w} / ${s} / ${wd} / พิเศษ ${sp})`, w < s && s < wd && w < sp, [w, s, wd, sp].join("/"));
    const alu = PRODUCTS[id].alu || [];
    ok(`${id}: เส้นกรอบอยู่หมวดอลู มีรหัส นับยาวจริง (fracBars)`, alu.length === 2 && alu.every((a) => a.code && a.fracBars), alu.map((a) => a.code).join(","));
    ok(`${id}: ไม่มีเส้นกรอบค้างในของสิ้นเปลือง (กันนับซ้ำ)`, !(PRODUCTS[id].consum || []).some((c) => /เสา|ขวาง/.test(c.name)));
    ok(`${id}: ถอดปุ่ม "สีมุ้ง" เหมา (สีตามกรอบจริงแล้ว)`, !(PRODUCTS[id].addons || []).includes("ms_color"));
  }
  ok("มุ้งเฟรมเล็ก ขาว 200×200×2 = 6,000 (เส้น 625 เท่าเดิม)", sw("screen", "white") === 6000, sw("screen", "white"));
  const fr = C("screen", { w: 200, h: 200, p: 2, material: "ไฟเบอร์" }).lines.filter((l) => l.cat === "alu");
  ok("มุ้งเฟรมเล็ก 200×200×2: เส้นเสา 4×2ม.÷6 = 1.33 เส้น (ไม่ปัดขึ้น ไม่เผื่อเศษ)", fr.some((l) => Math.abs(l.qty - 4 * 2 / 6) < 0.01), fr.map((l) => l.qty).join("/"));
  const { computeMosquitoR4 } = await import("../src/lib/calculator40/mosquito.mjs");
  const mq = (ck) => computeMosquitoR4(PRODUCTS, { mosquito: "small" }, { wCm: 200, hCm: 200, movePanes: 2, form: "2 บาน", colorOpt: { color: ck, colorKey: ck } }, PB).amount;
  ok(`มุ้งเสริมบนบาน: กรอบตามสีบาน (ขาว ${mq("white")} < ลายไม้ ${mq("wood_teak")})`, mq("white") < mq("wood_teak"));
  for (const f2 of ["src/components/Calculator40Client.tsx", "src/lib/calculator40/pane-calc.ts"]) ok(`${f2}: ส่งสีบานให้มุ้ง (colorOpt)`, /computeMosquitoR4\([\s\S]{0,400}colorOpt/.test(fs.readFileSync(f2, "utf8")));
}

// ── 🦟 มุ้งนิรภัย การ์ดของตัวเองในหมวดมุ้ง (เจ้าของสั่ง 23 ธ.ค.69) — สูตรชีตราคามุ้ง แถว 15/21 + คิดทุนแถว 47–52 ──
console.log(NL + "═══ 🦟 มุ้งนิรภัย (23 ธ.ค.69) ═══");
{
  const p = PRODUCTS.screen_safety;
  ok("มุ้งนิรภัย: อยู่หมวดมุ้ง โชว์ในตัวเลือก ชื่อ 'มุ้งนิรภัย'", !!p && p.group === 5 && !p.pickerHide && p.name === "มุ้งนิรภัย");
  ok("มุ้งนิรภัย: ค่าแรงใช้แถว 'มุ้งนิรภัย' ของไฟล์ (ผลิต 176 · ติดตั้ง 110 ต่อใบ)", p.laborKey === "มุ้งนิรภัย" && PB.LABOR["มุ้งนิรภัย"].pBase === 176 && PB.LABOR["มุ้งนิรภัย"].iBase === 110);
  for (const [w, h, n] of [[200, 200, 2], [600, 300, 3], [100, 200, 1]]) {
    const r = C("screen_safety", { w, h, p: n, color: "white", colorKey: "white" });
    const L = (re) => r.lines.filter((l) => re.test(l.name || ""));
    const sw = w / n / 100, H = h / 100;
    const post = L(/^เสา/)[0], cross = L(/^ขวาง/)[0], rub = L(/ยางอัด/)[0], fab = L(/นิรภัย 304/)[0];
    ok(`มุ้งนิรภัย ${w}×${h}×${n}: เสา N×2×สูง÷6 · ขวาง N×2×กว้างบาน÷6 (ไม่ปัด)`, Math.abs(post.qty - n * 2 * H / 6) < 0.01 && Math.abs(cross.qty - n * 2 * sw / 6) < 0.01, post.qty + " / " + cross.qty);
    ok(`มุ้งนิรภัย ${w}×${h}×${n}: ยางอัด N×2×(กว้างบาน+สูง) × 5 · ผ้านิรภัย พื้นที่ × 650`, Math.abs(rub.qty - n * 2 * (sw + H)) < 0.01 && rub.unitPrice === 5 && Math.abs(fab.qty - w * h / 1e4) < 0.01 && fab.unitPrice === 650, rub.qty + "×" + rub.unitPrice + " / " + fab.qty + "×" + fab.unitPrice);
    const big = C("screen_big", { w, h, p: n, material: "ไฟเบอร์", color: "white", colorKey: "white" }).sell.withInstall;
    ok(`มุ้งนิรภัย ${w}×${h}×${n}: มีราคา และแพงกว่ามุ้งเฟรมใหญ่ผ้าไฟเบอร์ (${r.sell.withInstall} > ${big})`, r.sell.withInstall > big && big > 0);
  }
  const sw2 = (ck) => C("screen_safety", { w: 200, h: 200, p: 2, color: ck, colorKey: ck }).sell.withInstall;
  ok(`มุ้งนิรภัย: ราคาตามสีกรอบ ขาว < เทา < ลายไม้ (${sw2("white")} / ${sw2("sahara")} / ${sw2("wood_teak")})`, sw2("white") < sw2("sahara") && sw2("sahara") < sw2("wood_teak"));
  ok("มุ้งเฟรมใหญ่ยังเลือกผ้านิรภัยได้ (ใบเก่าเปิดได้ ราคาเดิม)", PRODUCTS.screen_big.materials.includes("นิรภัยสแตน 304"));
}

// ── ⚡ งานไฟส่องสว่าง กันสาด/ราวกันตก/กลาสเฮ้าส์ (เจ้าของสั่ง 6 พ.ย.69) ──
console.log(NL + "═══ ⚡ งานไฟ: ไฟเส้น LED / ดาวน์ไลท์ / ปลั๊ก / สวิตซ์ / โคม (6 พ.ย.69) ═══");
{
  const { elecRows, ELEC_RATES, ELEC_LIGHT_PRODS, ELEC_LAMPS } = await import("../src/lib/calculator40/engine.mjs");
  const sum = (s, a) => elecRows(s, a).reduce((x, r) => x + r.amount, 0);
  ok("ไฟเส้น LED ภายใน 600/ตร.ม. × พื้นที่งาน 10", sum({ led: "in" }, 10) === 6000, sum({ led: "in" }, 10));
  ok("ไฟเส้น LED ภายนอก IP65 900/ตร.ม. · กรอกพื้นที่เองทับพื้นที่งาน", sum({ led: "out", ledArea: 4 }, 10) === 3600, sum({ led: "out", ledArea: 4 }, 10));
  ok("ป้าย LED บอก รวมรางไฟ/พ่วงปลั๊ก · ไม่รวมเดินไฟเข้าตู้เมน", /รางไฟ/.test(elecRows({ led: "in" }, 1)[0].label) && /ไม่รวมเดินไฟเข้าตู้เมน/.test(elecRows({ led: "in" }, 1)[0].label));
  ok("ดาวน์ไลท์ 1-2 ดวง = 3,000 เหมา", sum({ dl: 1 }, 0) === 3000 && sum({ dl: 2 }, 0) === 3000);
  ok("ดาวน์ไลท์ 5 ดวง = 3,000 + 3×1,000 = 6,000", sum({ dl: 5 }, 0) === 6000, sum({ dl: 5 }, 0));
  ok("ปลั๊กธรรมดา 1,000 · มีฝาครอบ 2,000 · สวิตซ์ 1,000 (เดิม 500)", sum({ plug: 2, plugCover: 1, sw: 1 }, 0) === 5000 && ELEC_RATES.sw === 1000);
  ok("ชุดโคม 6 แบบ (กระบอก/ซาลาเปา/ฝังฝ้ากลม × ขาว/ดำ) จุดละ 500", ELEC_LAMPS.length === 6 && sum(Object.fromEntries(ELEC_LAMPS.map(([k]) => [k, 1])), 0) === 3000);
  ok("พัดลม/ฝาครอบเดิมยังอยู่ (3,000/1,000)", sum({ fan8: 1, fan10: 1, cover: 1 }, 0) === 7000);
  ok("รุ่นที่โชว์ไฟส่องสว่าง: กันสาด/หลังคาทุกทรง + ราวกันตก + กลาสเฮ้าส์", ["roof", "roof_multi", "roof_slide", "roof_gable", "gable_multi", "glasshouse", "glasshouse_multi", "handrail"].every((id) => ELEC_LIGHT_PRODS.includes(id) && PRODUCTS[id]));
  const { withUniversalAddons } = await import("../src/lib/calculator40/universal-addons.ts");
  const rp = withUniversalAddons(PRODUCTS.roof);
  const o = { w: 400, h: 200, p: 1, form: rp.defForm, color: "white", colorKey: "white", spec: {} };
  const d0 = computeCost(PB, rp, { ...o, addons: {} }).sell.withInstall, d1 = computeCost(PB, rp, { ...o, addons: { elec: { led: "in", dl: 3, sw: 1 } } }).sell.withInstall;
  ok("กันสาด 4×2 ม. + LED ภายใน + ดาวน์ไลท์ 3 + สวิตซ์ 1 = +9,800 (4,800 + 4,000 + 1,000)", d1 - d0 === 9800, d1 - d0);
  const ui = fs.readFileSync("src/components/calculator40/AddonsSection.tsx", "utf8");
  ok("หน้าจอ: ราคางานไฟอ่านจาก ELEC_RATES/elecRows ใน engine ที่เดียว (ไม่พิมพ์เลขซ้ำ)", ui.includes("elecRows(e, area)") && ui.includes("ELEC_LIGHT_PRODS.includes(prod?.id)") && !/n\("sw"\) \* 500/.test(ui));
}

// ── 🦟 มุ้งนิรภัย = ชิปของตัวเอง (เจ้าของสั่ง 9 พ.ย.69) ──
console.log(NL + "═══ 🦟 มุ้งนิรภัย ชิปแยก + รุ่นตั้งต้นตามกว้าง/สี (9 พ.ย.69) ═══");
{
  const { MOSQ_CHIPS, MOSQ_TYPE_LABEL, mosqVariants, mosqSafetyDefault, computeMosquitoR4 } = await import("../src/lib/calculator40/mosquito.mjs");
  ok("ชิปมุ้งบวกบานมี 'มุ้งนิรภัย' (safety) ต่อท้าย", MOSQ_CHIPS.some((c) => c.val === "safety" && c.label === "มุ้งนิรภัย") && MOSQ_TYPE_LABEL.safety);
  ok("รุ่นนิรภัย 6 รุ่น (≤3/>3 ม. × ขาว/ดำ·ซาฮาร่า·สักทอง) จาก G5 จริง", mosqVariants(PRODUCTS, "safety").length === 6);
  ok("รุ่นตั้งต้น: กว้าง ≤300 ซม. = ≤3ม. · >300 = >3ม. · สีซาฮาร่า→ซาฮาร่า · ลายไม้→สักทอง · อื่น→ขาว/ดำ",
    mosqSafetyDefault(300, "white") === "มุ้งจีบนิรภัย ≤3ม. ขาว/ดำ" && mosqSafetyDefault(301, "sahara") === "มุ้งจีบนิรภัย >3ม. ซาฮาร่า" && mosqSafetyDefault(200, "wood_teak") === "มุ้งจีบนิรภัย ≤3ม. สักทอง");
  const mq = (w, ck, extra = {}) => computeMosquitoR4(PRODUCTS, { mosquito: "safety", ...extra }, { wCm: w, hCm: 220, movePanes: 2, form: "อิสระ", colorOpt: { colorKey: ck, color: "white" } }, PB);
  ok("บานเลื่อน 250×220 2 บาน + มุ้งนิรภัย ขาว = 2,750/ตร.ม. + ติดตั้ง 180 → 16,200", mq(250, "white").amount === 16200 && /≤3ม\. ขาว/.test(mq(250, "white").label), mq(250, "white").amount + " " + mq(250, "white").label);
  ok("กว้าง 350 ซาฮาร่า → รุ่น >3ม. ซาฮาร่า (4,450/ตร.ม.)", /＞3ม\.|>3ม\. ซาฮาร่า/.test(mq(350, "sahara").label) && mq(350, "sahara").amount > mq(250, "white").amount);
  ok("กรอกขนาดเอง 3.5 ม. → ใช้รุ่น >3ม. ตามขนาดที่กรอก", />3ม\./.test(mq(200, "white", { mqSize: "custom", mqW: 3.5, mqH: 2 }).label));
  ok("เลือกรุ่นเองทับค่าตั้งต้นได้", /สักทอง/.test(mq(200, "white", { mqVariant: "มุ้งจีบนิรภัย ≤3ม. สักทอง" }).label));
  const ui = fs.readFileSync("src/components/calculator40/AddonsSection.tsx", "utf8");
  ok("หน้าจอ: รุ่นตั้งต้นนิรภัยใช้ mosqSafetyDefault ตัวเดียวกับ engine", ui.includes("mosqSafetyDefault(") && ui.includes("A.mqVariant || varDef"));
}

// ── 🚪 บานโซลิดแบบเลื่อน ยูโร/SMS (เจ้าของเคาะ 9 พ.ย.69: เส้นบานเลื่อนทั้งชุด · กระจก→ลูกฟูก 1/2 ชั้น + เส้นคาด ยาวเท่าสูงบาน · ค่าแรง/กำไรเท่าโซลิด) ──
console.log(NL + "═══ 🚪 บานโซลิดแบบเลื่อน ยูโร/SMS (9 พ.ย.69) ═══");
{
  const { r41Key } = await import("../src/lib/calculator40/engine.mjs");
  const { PANE_TYPES } = await import("../src/lib/calculator40/pane-calc.ts");
  const { SUB_GROUPS } = await import("../src/lib/calculator40/sub-pane.ts");
  const { cutHardwareLines } = await import("../src/lib/calculator40/hardware-from-cutlist.ts");
  const SP = (o = {}) => ({ bottomrail: "รางกันน้ำ", solidLayer: "โซลิด 2 ชั้น", gridSide: "2 ฝั่ง (นอก+ใน)", gridPat: "เต็มบาน", gridN: "3", ...o });
  const S = (id, o = {}) => computeCost(PB, PRODUCTS[id], { w: 240, h: 220, p: 2, form: "อิสระ", color: "white", colorKey: "white", spec: SP(o.spec), addons: {}, ...(o.opt || {}) });
  for (const [id, base] of [["solid_slide_sms", "sms_slide"], ["solid_slide_euro", "euro_slide"]]) {
    const p = PRODUCTS[id], b = PRODUCTS[base];
    ok(`${id}: มีรุ่น · เส้น = ${base} ทั้งชุด + ลูกฟูก (ตั้ง + นอน/เฉียง 4 ธ.ค.69) + เส้นคาด (${p.alu.length} = ${b.alu.length}+3) · ไม่มีกระจก`, p && p.alu.length === b.alu.length + 3 && p.glass == null && p.alu.slice(0, b.alu.length).every((a, i) => a.code === b.alu[i].code));
    ok(`${id}: รูปแบบ/ราง/ของเสริม เหมือนบานเลื่อน + แบบโซลิด/เส้นคาด เหมือนบานโซลิด · ไม่มีปุ่มคาดตารางซ้ำ`, JSON.stringify(p.forms) === JSON.stringify(b.forms) && p.specOpts.some((s) => s.key === "bottomrail") && ["solidLayer", "gridSide", "gridPat", "gridN"].every((k) => p.specOpts.some((s) => s.key === k)) && !p.addons.includes("grid") && p.addons.includes("mosquito"));
    const r = S(id);
    ok(`${id} 240×220×2: ค่าแรงตาราง "บานโซลิด" + กำไร R4.1 ของโซลิด (r41Key→bansolid)`, r.laborCalc.key === "บานโซลิด" && r41Key(id) === "bansolid" && r.labor.prod === S("bansolid", { opt: { w: 240, h: 220, p: 2, form: "มีธรณี" } }).labor.prod, r.laborCalc.key + " " + r.labor.prod);
    const lk = r.lines.find((l) => /ลูกฟูก/.test(l.name)), gd = r.lines.find((l) => /เส้นคาด/.test(l.name));
    ok(`${id}: ลูกฟูก 12 แผ่น/บาน × 2 บาน × 2 ชั้น = 48 ชิ้น ยาว 2.2 (เท่าสูงบาน ไม่หักกรอบ) · เส้นคาด 26/ฝั่ง/บาน × 2 × 2 = 104 ชิ้น ยาว 2.2`, lk && lk.count.pieces === 48 && Math.abs(lk.count.seg - 2.2) < 1e-9 && gd && gd.count.pieces === 104 && Math.abs(gd.count.seg - 2.2) < 1e-9, `${lk?.count.pieces}/${lk?.count.seg} · ${gd?.count.pieces}/${gd?.count.seg}`);
    ok(`${id}: ไม่มีบรรทัดกระจก · ราคาสูงกว่าบานเลื่อนกระจกรุ่นเดียวกัน`, !r.lines.some((l) => l.cat === "glass") && r.sell.withInstall > computeCost(PB, b, { w: 240, h: 220, p: 2, form: "อิสระ", color: "white", colorKey: "white", spec: SP(), addons: {} }).sell.withInstall);
    const one = S(id, { spec: { solidLayer: "โซลิด 1 ชั้น" } }), out = S(id, { spec: { gridSide: "ฝั่งนอก" } }), n2 = S(id, { spec: { gridPat: "ระบุจำนวนแถบ", gridN: "2" } });
    ok(`${id}: 1 ชั้น < 2 ชั้น · เส้นคาดฝั่งเดียว < 2 ฝั่ง · ระบุ 2 แถบ < เต็มบาน`, one.sell.withInstall < r.sell.withInstall && out.sell.withInstall < r.sell.withInstall && n2.sell.withInstall < r.sell.withInstall, [one.sell.withInstall, out.sell.withInstall, n2.sell.withInstall, r.sell.withInstall].join("/"));
    const sa = S(id, { opt: { color: "sahara", colorKey: "sahara" } }).sell.withInstall, wd = S(id, { opt: { color: "wood_teak", colorKey: "wood_teak" } }).sell.withInstall;
    ok(`${id}: ราคาตามสี ขาว < ซาฮาร่า < ลายไม้ (${r.sell.withInstall} / ${sa} / ${wd})`, r.sell.withInstall < sa && sa < wd);
    const hw1 = cutHardwareLines({ prodId: id, w: 240, h: 220, p: 2, form: "อิสระ", spec: SP() }), hw2 = cutHardwareLines({ prodId: base, w: 240, h: 220, p: 2, form: "อิสระ", spec: SP() });
    ok(`${id}: อุปกรณ์จากใบตัด = ของ ${base} (HW_ALIAS)`, hw1 && hw2 && JSON.stringify(hw1) === JSON.stringify(hw2));
    ok(`${id}: ห้องกระจกเลือกได้ (PANE_TYPES) · ผสมบานมีปุ่ม (SUB_GROUPS) · ไม่ขึ้นการ์ดแยกใน G1 (listHide)`, PANE_TYPES.some((t) => t.key === id) && SUB_GROUPS.some((g) => g.items.some((it) => it[0] === id)) && p.listHide === true && !p.pickerHide);
  }
  ok("ยูโรโซลิดเลื่อน: อยู่ในรายชื่อสีพิเศษยูโร (SPECIAL_COLOR_PRODUCTS) เหมือน euro_slide", PRODUCTS.solid_slide_euro.euroColors === true);
  const cc = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  ok("หน้า G1: แถบ ชนิดบาน (SOLID_KINDS) ในหน้าบานโซลิด · การ์ดกรอง listHide", cc.includes("prod.solidFamily && (") && cc.includes("SOLID_KINDS as [string, string][]") && cc.includes("!x.pickerHide && !x.listHide"));
  ok("บานโซลิด (เปิด) ติดธง solidFamily — แถบชนิดบานโผล่", PRODUCTS.bansolid.solidFamily === true && PRODUCTS.bansolid.glass == null);
}

// ── 🪟 บานเปิด: กระจกช่องแสงเลือกแยก (เจ้าของ 13 พ.ย.69 "บานเปิดทึบที่มีช่องแสง อยากให้แอดกระจกได้ว่าใช้กระจกอะไร") ──
console.log(NL + "═══ 🪟 บานเปิด กระจกช่องแสงแยก (13 พ.ย.69) ═══");
{
  const OD = PRODUCTS.open_door;
  const C = (glassType, spec = {}) => computeCost(PB, OD, { w: 150, h: 220, p: 1, form: "มีธรณี", color: "white", colorKey: "white", glassType, spec: { odsiden: "1", odside: "15", odbot: "0", ...spec }, addons: {} });
  const CLEAR = Object.keys(PB.GLASS).find((k) => /ใส/.test(k) && /6/.test(k)) || Object.keys(PB.GLASS)[0];
  ok("มีช่อง 'กระจกช่องแสง' (type glass) · ค่าตั้งต้นว่าง = ตามบาน · สูตรพื้นที่ช่องแสง", OD.specOpts.some((s) => s.key === "odlitglass" && s.type === "glass" && s.def === "") && OD.litGlass && OD.litGlassKey === "odlitglass");
  const base = C("แผ่นลูกฟูก"), same = C("แผ่นลูกฟูก", { odlitglass: "" });
  ok("ไม่เลือก = ราคาเท่าเดิมทุกบาท", base.sell.withInstall === same.sell.withInstall && !base.lines.some((l) => l.litType));
  const lit = C("แผ่นลูกฟูก", { odlitglass: CLEAR });
  const ll = lit.lines.find((l) => l.litType);
  ok(`ทึบลูกฟูก + ช่องแสงข้าง 15 ซม. กระจก ${CLEAR}: บรรทัดกระจกช่องแสง 0.15×2.2 = 0.33 ตร.ม.`, ll && Math.abs(ll.qty - 0.33) < 1e-9 && ll.unitPrice === PB.GLASS[CLEAR], ll && ll.qty + " @" + ll.unitPrice);
  const lk = (r) => r.lines.filter((l) => /ลูกฟูก2ทาง \(แทนกระจก\)/.test(l.name)).reduce((a, l) => a + l.count.pieces, 0);
  ok("ลูกฟูกของบานลดลงตามพื้นที่ช่องแสงที่หักออก", lk(lit) < lk(base), lk(base) + " → " + lk(lit));
  ok("ราคาเปลี่ยนจริง (ไม่เท่าตอนไม่เลือก)", lit.sell.withInstall !== base.sell.withInstall, base.sell.withInstall + " → " + lit.sell.withInstall);
  const g = C(CLEAR), gl = C(CLEAR, { odlitglass: CLEAR });
  ok("เลือกกระจกช่องแสงชนิดเดียวกับบาน = ไม่แยกบรรทัด ราคาเท่าเดิม", g.sell.withInstall === gl.sell.withInstall && !gl.lines.some((l) => l.litType));
  const tint = Object.keys(PB.GLASS).find((k) => k !== CLEAR && PB.GLASS[k] > PB.GLASS[CLEAR]);
  const gt = C(CLEAR, { odlitglass: tint });
  const area = (r) => r.lines.filter((l) => l.cat === "glass").reduce((a, l) => a + l.qty, 0);
  ok(`บานกระจก ${CLEAR} + ช่องแสง ${tint}: พื้นที่กระจกรวมเท่าเดิม แต่แยก 2 บรรทัด · แพงขึ้น`, Math.abs(area(gt) - area(g)) < 0.011 && gt.lines.filter((l) => l.cat === "glass").length === 2 && gt.sell.withInstall > g.sell.withInstall, area(g) + " / " + area(gt));
  const none = C("แผ่นลูกฟูก", { odsiden: "0", odside: "0", odlitglass: CLEAR });
  ok("ไม่มีช่องแสง (0 ข้าง / ไม่กรอกกว้าง) = เลือกกระจกช่องแสงไว้ก็ไม่คิด", none.sell.withInstall === C("แผ่นลูกฟูก", { odsiden: "0", odside: "0" }).sell.withInstall && !none.lines.some((l) => l.litType));
  const bot = C("แผ่นลูกฟูก", { odsiden: "0", odside: "0", odbot: "40", odlitglass: CLEAR });
  const bl = bot.lines.find((l) => l.litType);
  ok("ช่องแสงล่าง 40 ซม. (ไม่มีข้าง) → กระจกช่องแสง 0.4 × กว้าง 1.5 = 0.6 ตร.ม.", bl && Math.abs(bl.qty - 0.6) < 1e-9, bl && bl.qty);
  ok("แผ่นแทนกระจก (ลูกฟูก/คอมโพสิต) เลือกเป็นกระจกช่องแสงไม่ได้ — engine ไม่รับ", !C(CLEAR, { odlitglass: "แผ่นคอมโพสิต" }).lines.some((l) => l.litType));
  ok("น้ำหนักกระจกนับช่องแสงด้วย", lit.weight.glass > 0, lit.weight.glass);
  const cc = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8"), rc = fs.readFileSync("src/components/calculator40/RoomComposer.tsx", "utf8");
  ok("หน้าจอ G1 + ห้องกระจก มีช่องเลือก type glass · ใบเสนอขึ้น '- ช่องแสง: …'", cc.includes("if (o.type === 'glass')") && rc.includes('if (o.type === "glass")') && cc.includes('"- ช่องแสง: " + glassLine(litLn.litType)'));
}
// ── 🚪 บานเลื่อนเดี่ยว (1 บาน · เลื่อนซ้อนผนัง) — เจ้าของสั่ง 19 พ.ย.69 "บานเลื่อนทุกรุ่นทุกแบบต้องคิด 1 บานได้ · รางยาวกว่าปกติ คิดเผื่อด้วย" ──
//   กว้างที่กรอก = กว้างบาน (ช่องเปิด) · ยาวราง (RW) ตั้งต้น 2 × กว้างบาน · กรอกเองได้ (spec.railLen ซม.) · ไม่สั้นกว่าบาน · ≥ 2 บาน ไม่กระทบ
console.log("\n═══ 🚪 บานเลื่อนเดี่ยว (1 บาน เลื่อนซ้อนผนัง) ═══");
{
  const IDS = ["sms_slide", "euro_slide", "slimlux", "topslide", "eseries", "bar_slide", "solid_slide_sms", "solid_slide_euro"];
  for (const id of IDS) {
    const p = PRODUCTS[id];
    ok(id + ": เลือก 1 บานได้ (minP 1) + มีธง singleSlide", p.minP === 1 && !!p.singleSlide, "minP " + p.minP);
    const mk = (o) => computeCost(PB, p, { w: 120, h: 200, p: 1, form: p.defForm, material: p.defMaterial, color: "white", colorKey: "white", spec: {}, addons: {}, ...o });
    const a = mk({}), b = mk({ spec: { railLen: "240" } }), c = mk({ spec: { railLen: "360" } }), d = mk({ spec: { railLen: "120" } }), e = mk({ spec: { railLen: "50" } });
    ok(id + ": รางตั้งต้น = 2 เท่าของบาน (2.4 ม.) · บาน 1.2 ม.", a.rail && a.rail.lenM === 2.4 && a.rail.panelM === 1.2 && a.rail.auto === true, JSON.stringify(a.rail));
    ok(id + ": กรอกราง 240 = ราคาเท่าค่าตั้งต้น", a.sell.withInstall === b.sell.withInstall && a.cost.total === b.cost.total);
    ok(id + ": รางยาวขึ้น (360) แพงขึ้น · รางเท่าบาน (120) ถูกลง", c.cost.total > a.cost.total && d.cost.total < a.cost.total, d.cost.total + " < " + a.cost.total + " < " + c.cost.total);
    ok(id + ": รางสั้นกว่าบาน (50) → คิดเท่าความกว้างบาน + ขึ้นธงเตือน", e.cost.total === d.cost.total && e.rail.clamped === true, e.cost.total + " / " + d.cost.total);
    ok(id + ": กระจก/พื้นที่/ค่าแรง คิดตามขนาดบาน ไม่ใช่ยาวราง", a.input.area === c.input.area && a.labor.prod === c.labor.prod && a.labor.install === c.labor.install && a.glassArea === c.glassArea);
    // รูปแบบ (ลากจูง/เปิดคู่กลาง) ไม่มีความหมายกับบานเดียว → ราคาต้องเท่ากันทุกรูปแบบ (เดิม ลากจูง 1 บาน = ล้อ 0 ตัว)
    const key = p.singleSlide.key, opts = key === "material" ? (p.materials || []) : (p.forms || []);
    const tot = opts.map((v) => mk({ [key]: v }).sell.withInstall);
    ok(id + ": 1 บาน ราคาเท่ากันทุกรูปแบบการเลื่อน", tot.every((x) => x === tot[0]) && tot[0] > 0, tot.join("/"));
    const wheels = (a.lines || []).filter((l) => /ล้อ/.test(l.name || "") && !/ล้อลูกฟูก/.test(l.name || "")).reduce((s, l) => s + (Number(l.qty) || 0), 0);
    ok(id + ": มีล้อ/ชุดล้อของบาน (ไม่เป็น 0)", wheels > 0, String(wheels));
    // ≥ 2 บาน: ไม่มี rail · กรอก railLen ก็ไม่มีผล
    const two = computeCost(PB, p, { w: 240, h: 200, p: 2, form: p.defForm, material: p.defMaterial, color: "white", colorKey: "white", spec: {}, addons: {} });
    const two2 = computeCost(PB, p, { w: 240, h: 200, p: 2, form: p.defForm, material: p.defMaterial, color: "white", colorKey: "white", spec: { railLen: "999" }, addons: {} });
    ok(id + ": 2 บานขึ้นไป ไม่ใช้ยาวราง (ราคาเท่าเดิม)", two.rail == null && two.cost.total === two2.cost.total);
    ok(id + ": บานเดี่ยว 120 (ราง 240) ถูกกว่า 2 บาน กว้างรวม 240", a.sell.withInstall < two.sell.withInstall, a.sell.withInstall + " < " + two.sell.withInstall);
  }
  const src = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  ok("หน้าจอ: ช่อง 'ยาวราง' + คำอธิบายบานเลื่อนเดี่ยว ขึ้นเมื่อเลือก 1 บาน", /prod\.singleSlide && Number\(p === "" \? prod\.defaults\?\.p : p\) === 1/.test(src) && /ยาวราง \(ซม\.\)/.test(src) && /railLen: v/.test(src));
  ok("ใบเสนอ: เขียนบอกบานกว้าง/รางยาวของบานเลื่อนเดี่ยว", /บานเลื่อนเดี่ยว เลื่อนซ้อนผนัง · บานกว้าง/.test(src));
}

// ── 🧱 ผนังไอโซวอล ขายราคาเท่าผนังสมาร์ทบอร์ด (เจ้าของสั่ง 24 พ.ย.69 "ราคา Isowall ขายเท่า SMB เลย") ──
//   ยึดสมาร์ทบอร์ดแบบใส่ฉนวน (ค่าตั้งต้น) ขนาดเดียวกัน · ทุนไอโซวอลยังเป็นของจริง · ค่าทาสีเพิ่ม/ออปชั่นของไอโซวอลยังบวกทับ
console.log("\n═══ 🧱 ไอโซวอลขายเท่าสมาร์ทบอร์ด ═══");
{
  for (const [w, h] of [[300, 270], [400, 260], [600, 280], [120, 100], [250, 240]]) {
    const o = { w, h, p: 1, color: "white", colorKey: "white", spec: {}, addons: {} };
    const smb = computeCost(PB, PRODUCTS.wall_smartboard, { ...o, form: 'ใส่ฉนวน 3"' }), iso = computeCost(PB, PRODUCTS.wall_isowall, { ...o, form: "มาตรฐาน" });
    ok("ไอโซวอล " + w + "×" + h + ": ขายรวมติดตั้ง/ผลิตอย่างเดียว/ขายส่ง = สมาร์ทบอร์ดใส่ฉนวน", iso.sell.withInstall === smb.sell.withInstall && iso.sell.mfgOnly === smb.sell.mfgOnly && iso.sell.mfgOnlyNet === smb.sell.mfgOnlyNet && iso.sell.withInstall > 0, iso.sell.withInstall + " / " + smb.sell.withInstall);
    ok("ไอโซวอล " + w + "×" + h + ": ทุนยังเป็นของไอโซวอลเอง (ไม่ใช่ทุนสมาร์ทบอร์ด)", iso.cost.total !== smb.cost.total && iso.lines.some((l) => /ไอโซวอล/.test(l.name || "")) && iso.sellAs && iso.sellAs.id === "wall_smartboard");
  }
  const o = { w: 300, h: 270, p: 1, form: "มาตรฐาน", color: "white", colorKey: "white", addons: {} };
  const base = computeCost(PB, PRODUCTS.wall_isowall, { ...o, spec: {} }), paint = computeCost(PB, PRODUCTS.wall_isowall, { ...o, spec: { wallpaintprice: "2000" } });
  ok("ไอโซวอล: ค่าทาสีผนังเพิ่มเติมยังบวกทับ (+2,000)", paint.sell.withInstall === base.sell.withInstall + 2000, paint.sell.withInstall + " / " + base.sell.withInstall);
  ok("สมาร์ทบอร์ดเองไม่ถูกแตะ (ไม่มี sellAs)", computeCost(PB, PRODUCTS.wall_smartboard, { ...o, form: 'ใส่ฉนวน 3"', spec: {} }).sellAs == null);
}

// ── 🧱 ผนังยิปซั่ม งานกั้นห้อง (เจ้าของสั่ง 17 ธ.ค.69) — ต่างจากสมาร์ทบอร์ดแค่แผ่น ──
console.log("\n═══ 🧱 ผนังยิปซั่ม ═══");
{
  for (const form of ['ใส่ฉนวน 3"', "ไม่ใส่ฉนวน"]) for (const [w, h] of [[300, 260], [300, 270], [120, 100], [600, 300]]) {
    const o = { w, h, p: 1, form, color: "white", colorKey: "white", spec: {}, addons: {} };
    const g = computeCost(PB, PRODUCTS.wall_gypsum, o), s = computeCost(PB, PRODUCTS.wall_smartboard, o);
    const sheets = Math.ceil(w * h / 1e4 * 2 * 1.1 / 2.88);
    ok("ยิปซั่ม " + w + "×" + h + " " + form + ": ทุนต่างสมาร์ทบอร์ด = แผ่น × (500−284) พอดี", Math.abs(s.cost.total - g.cost.total - sheets * 216) < 0.01, s.cost.total + " / " + g.cost.total);
    ok("ยิปซั่ม " + w + "×" + h + " " + form + ": ขายถูกกว่าสมาร์ทบอร์ด และมีราคา", g.sell.withInstall > 0 && g.sell.withInstall < s.sell.withInstall, g.sell.withInstall + " / " + s.sell.withInstall);
  }
  const rc = fs.readFileSync(new URL("../src/components/calculator40/RoomComposer.tsx", import.meta.url), "utf8");
  ok("งานกั้นห้อง: มีปุ่มผนังยิปซั่ม และชี้รุ่น wall_gypsum", /key: "gypsum", label: "ยิปซั่ม/.test(rc) && /gypsum: "wall_gypsum"/.test(rc));
  const cc = fs.readFileSync(new URL("../src/components/Calculator40Client.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const nameOf = (id) => (cc.split('prod.id === "' + id + '")')[1] || "").match(/itemName = `([^$]*)/)?.[1];
  ok("ใบเสนอ: ผนังยิปซั่ม ≠ ฝ้ายิปซั่ม (คนละแบบ คนละชื่อ)", nameOf("wall_gypsum") === "ผนังยิปซั่ม" && nameOf("ceil_gypsum") === "ฝ้ายิปซั่ม", nameOf("wall_gypsum") + " / " + nameOf("ceil_gypsum"));
  ok("ใบเสนอห้องกระจก: ชื่อผนังไม่มีป้ายหลังบ้าน (R3.9)/(R4.0)", /`\$\{wallQuoteName\(s\.wallType\)\}/.test(rc) && /wallQuoteName[^\n]*replace\(\/\\s\*\\\(R/.test(rc));
}

// ── 🔐 มือจับดิจิตอล JR Prime ไม่บังคับโช้ค (เจ้าของท้วง 26 พ.ย.69 "ไม่เคยพูดนะว่าบังคับใส่") ──
//   เดิมยกกฎจากเครื่องคิดราคาเก่า: รุ่นที่ติดธง nc บนบานเปิดยูโร บวกโช้ค 5,000 ให้เอง · JR Prime เอาธงออกแล้ว
console.log("\n═══ 🔐 JR Prime ไม่บังคับโช้ค ═══");
{
  const jr = (R39DATA.DIGI || []).find((d) => d.n === "JR Prime");
  ok("ตารางมือจับดิจิตอล: JR Prime 24,900 ไม่ติดธงบังคับโช้ค", !!jr && jr.p === 24900 && !jr.nc && jr.jr === 1, JSON.stringify(jr));
  const old = fs.readFileSync("public/calculator/index.html", "utf8");
  ok("เครื่องคิดราคาเก่า: JR Prime ไม่ติดธงบังคับโช้คเหมือนกัน", /\{n:'JR Prime',p:24900,jr:1\}/.test(old) && !/n:'JR Prime',p:24900,nc:1/.test(old));
  const o = { w: 90, h: 220, p: 1, color: "white", colorKey: "white", spec: {}, handleQty: 1 };
  const base = computeCost(PB, PRODUCTS.open_door, { ...o, addons: {} });
  const withJr = computeCost(PB, PRODUCTS.open_door, { ...o, addons: { digihandle: "24900" } });
  const line = (withJr.lines || []).find((l) => /มือจับดิจิตอล/.test(l.name || ""));
  ok("บานเปิดยูโร + JR Prime: บรรทัดมือจับ = 24,900 ไม่มีคำว่าโช้ค", !!line && line.amount === 24900 && !/โช้ค/.test(line.name), line ? line.name + " " + line.amount : "ไม่เจอบรรทัด");
  // เจ้าของสั่งต่อ 26 พ.ย.69 "เอาออกทั้ง 4 รุ่นเลย ให้กดเพิ่มเอาเอง" (S3 · S4 · L600 · X2) → ไม่มีมือจับดิจิตอลรุ่นไหนบวกโช้คเองแล้ว
  ok("มือจับดิจิตอลทุกรุ่น (" + (R39DATA.DIGI || []).length + ") ไม่ติดธงบังคับโช้ค", (R39DATA.DIGI || []).length === 11 && (R39DATA.DIGI || []).every((d) => !d.nc), (R39DATA.DIGI || []).filter((d) => d.nc).map((d) => d.n).join(","));
  ok("เครื่องคิดราคาเก่า: ไม่เหลือรุ่นที่ติดธงบังคับโช้ค", !/const DIGI=\[[^\]]*nc:1/.test(old));
  for (const d of R39DATA.DIGI || []) {
    const r = computeCost(PB, PRODUCTS.open_door, { ...o, addons: { digihandle: String(d.p) } });
    const ln = (r.lines || []).find((l) => /มือจับดิจิตอล/.test(l.name || ""));
    ok("บานเปิดยูโร + " + d.n + ": มือจับ = " + d.p + " ไม่มีโช้คพ่วง", !!ln && ln.amount === d.p && !/โช้ค/.test(ln.name) && r.sell.withInstall - base.sell.withInstall <= d.p, ln ? ln.name + " " + ln.amount : "ไม่เจอบรรทัด");
  }
  // อยากได้โช้คต้องเลือกเอง = บวก 5,000 แยกบรรทัด
  const withCloser = computeCost(PB, PRODUCTS.open_door, { ...o, addons: { digihandle: "24900", closer: "arm" } });
  ok("เลือกโช้คเองที่ช่องโช้คอัพประตู = แพงขึ้น 5,000 พอดี", withCloser.sell.withInstall - withJr.sell.withInstall === 5000 && withJr.sell.withInstall > base.sell.withInstall, (withCloser.sell.withInstall - withJr.sell.withInstall) + "");
}

console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail ? 1 : 0);
