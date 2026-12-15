/**
 * ตรวจเครื่องคิดราคางานพื้น — รันทุกครั้งที่แก้ src/lib/floor-calc/engine.ts
 *   node scripts/verify-floor.mjs
 *
 * หมุดที่ใช้ตรวจ (ของจริงทั้งหมด ไม่ได้แต่งเอง):
 *   ① ใบตรวจขนาดทดสอบ 10 เคส — "ตรวจขนาดทดสอบ_เสาเข็ม_JR.pdf"
 *      เคส 1 (1.0×5.0) คำตอบเปลี่ยนโดยตั้งใจ: เจ้าของเคาะ 6 ส.ค.69 ว่าด้านแคบ ≤1 ม. ลง 2 แถว
 *   ② กติการะยะห่างเข็ม: 1.0 ≤ ระยะ ≤ 4.0 ม. และเข็มต้องอยู่ในพื้น — กวาดทุกขนาด 0.5–20.0 ม.
 *   ③ ราคาส่วนโครงสร้าง เทียบใบเสนอจริง "คุณพิทยารัตน์ (Rev03)" — เข็ม 6 ต้น
 *   ④ ค่าเริ่มต้นงานเหมา ต้องไล่ระดับถูกทาง (พื้นที่เล็ก = แพงกว่าต่อ ตร.ม.)
 */
import {
  planFloor, layoutAxis, RATE, pileType, suggest, draftItems, sumItems, groupItems,
  quoteFileName, groupNames, addItemToGroup, isExistingPile, PILE_TYPES,
  MIN_SPAN, MAX_SPAN, demoPrice, DEMO_WORKS, DEMO_BANDS,
  demoItem, parseNum, lineTotalOf, netTotal,
} from "../src/lib/floor-calc/engine.mjs";
import { fixThai, changeKey } from "../src/lib/floor-calc/thai-fix.ts";
import { registerHooks } from "node:module";
// ไฟล์ .ts ฝั่งเว็บ import กันแบบไม่ใส่นามสกุล — ให้ node หาเจอ
registerHooks({ resolve: (s, c, n) => n(/^\.\/[\w-]+$/.test(s) ? s + ".ts" : s, c) });
const { buildQuoteXlsx, OWN_MARK } = await import("../src/lib/floor-calc/quote-xlsx.ts");
const { importQuoteXlsx } = await import("../src/lib/floor-calc/import-quote.ts");
const { readXlsx } = await import("../src/lib/floor-calc/xlsx-read.ts");
const { writeXlsx } = await import("../src/lib/floor-calc/xlsx-write.ts");

let failed = 0;
const bad = (msg) => { failed++; console.log("  ❌ " + msg); };
const ok  = (msg) => console.log("  ✅ " + msg);

// ═══ ① ใบตรวจขนาดทดสอบ 10 เคส ═══
console.log("═══ ① ใบตรวจขนาดทดสอบ 10 เคส (ตรวจขนาดทดสอบ_เสาเข็ม_JR.pdf) ═══");
const CASES = [
  // piles/rows/beam = คำตอบในใบทดสอบ · newPiles/newBeam = คำตอบหลังกฎ "ด้านแคบ 2 แถว"
  { w: 1.0, l: 5.0, piles: 2, rows: "1 × 2", beam: 7.0, newPiles: 4, newBeam: 12.0, changed: true },
  { w: 1.2, l: 8.0, piles: 6, rows: "2 × 3", beam: 19.6 },
  { w: 1.5, l: 9.0, piles: 6, rows: "2 × 3", beam: 22.5 },
  { w: 1.8, l: 10.0, piles: 8, rows: "2 × 4", beam: 27.2 },
  { w: 4.0, l: 5.0, piles: 4, rows: "2 × 2", beam: 18.0 },
  { w: 3.0, l: 10.0, piles: 8, rows: "2 × 4", beam: 32.0 },
  { w: 3.0, l: 3.0, piles: 4, rows: "2 × 2", beam: 12.0 },
  { w: 2.0, l: 3.0, piles: 4, rows: "2 × 2", beam: 10.0 },
  { w: 2.5, l: 5.0, piles: 4, rows: "2 × 2", beam: 15.0 },
  { w: 2.0, l: 15.0, piles: 10, rows: "2 × 5", beam: 40.0 },
];
for (const [i, c] of CASES.entries()) {
  const p = planFloor(c.w, c.l);
  const wantPiles = c.newPiles ?? c.piles;
  const wantBeam = c.newBeam ?? c.beam;
  const okPiles = p.piles === wantPiles;
  const okBeam = Math.abs(p.beamLen - wantBeam) < 0.005;
  const okArea = Math.abs(p.area - c.w * c.l) < 0.005;
  const tag = c.changed ? "🔄" : "✅";
  if (okPiles && okBeam && okArea) {
    console.log(`  ${tag} #${String(i + 1).padStart(2)} ${String(c.w).padStart(4)}×${String(c.l).padEnd(5)} เข็ม ${String(p.piles).padStart(2)} · คาน ${p.beamLen.toFixed(1).padStart(5)} ม. · ห่าง ${p.spanW.toFixed(2)}/${p.spanL.toFixed(2)}${c.changed ? `   (ใบทดสอบเดิม ${c.piles} ต้น — เปลี่ยนตามกฎด้านแคบ)` : ""}`);
  } else {
    bad(`#${i + 1} ${c.w}×${c.l} → เข็ม ${p.piles} (ต้องได้ ${wantPiles}) · คาน ${p.beamLen} (ต้องได้ ${wantBeam})`);
  }
}

// ═══ ② กติการะยะห่าง — กวาดทุกขนาด ═══
console.log("\n═══ ② ระยะห่างเข็ม 1.0–4.0 ม. และเข็มอยู่ในพื้น (กวาด 0.5–20.0 ม.) ═══");
let swept = 0, tight = 0;
for (let d = 0.5; d <= 20.001; d += 0.1) {
  const side = Math.round(d * 10) / 10;
  const a = layoutAxis(side);
  swept++;
  const inside = a.inset >= -1e-9 && a.inset + a.span * (a.rows - 1) <= side + 1e-9;
  if (!inside) bad(`ด้าน ${side} → เข็มล้นออกนอกพื้น (ร่น ${a.inset.toFixed(2)} ระยะ ${a.span.toFixed(2)})`);
  if (a.span > MAX_SPAN + 1e-9) bad(`ด้าน ${side} → ระยะ ${a.span.toFixed(2)} เกิน ${MAX_SPAN} ม.`);
  if (a.span < MIN_SPAN - 1e-9) {
    if (side >= 1.0) bad(`ด้าน ${side} → ระยะ ${a.span.toFixed(2)} ต่ำกว่า ${MIN_SPAN} ม.`);
    else tight++; // ด้าน < 1 ม. ทำระยะ 1 ม. ไม่ได้จริง ๆ — ยอมรับได้ (UI เตือน)
  }
}
console.log(`  ✅ กวาด ${swept} ขนาด — ระยะอยู่ในกรอบทุกค่า · ด้าน <1 ม. ที่ทำระยะขั้นต่ำไม่ได้ ${tight} ค่า (ตามคาด)`);

// ═══ ③ ราคาโครงสร้าง เทียบใบจริง ═══
console.log("\n═══ ③ ราคาส่วนโครงสร้าง เทียบใบเสนอจริง คุณพิทยารัตน์ (Rev03) ═══");
const P6 = 6; // ใบจริงตอกเข็ม I18 6 ต้น
const i18 = pileType("i18").price;
const checks = [
  ["เข็ม I18 /ต้น", i18, 11000],
  ["ขุด /หลุม", RATE.dig, 2000],
  ["ฟุตติ้ง /หลุม", RATE.footing, 2500],
  ["เข็ม 6 ต้น", P6 * i18, 66000],
  ["ขุด 6 หลุม", P6 * RATE.dig, 12000],
  ["ฟุตติ้ง 6 หลุม", P6 * RATE.footing, 15000],
];
for (const [label, got, want] of checks) {
  if (got === want) console.log(`  ✅ ${label.padEnd(16)} ${got.toLocaleString().padStart(8)}`);
  else bad(`${label} → ${got.toLocaleString()} (ใบจริง ${want.toLocaleString()})`);
}
console.log(`  ℹ️  คาน: ระบบใช้ ${RATE.beam.toLocaleString()}/ม. = วัสดุ ${RATE.beam_material.toLocaleString()} + แรง ${RATE.beam_labor.toLocaleString()} (เจ้าของแยกวัสดุ/แรง 18 ส.ค.69 · ตรงใบจริงคุณพิทยารัตน์ที่ใช้ 2,200)`);

// ═══ ④ ค่าแนะนำงานเหมา — "ราคาตัวเดียว" ตรงชีตเปรียบเทียบ 5 งาน (18 ส.ค.69) ═══
console.log("\n═══ ④ ค่าแนะนำ (ราคาผู้รับเหมา ค่าแรง · ราคาตัวเดียว) ตรงชีตเปรียบเทียบ ═══");
// รายการต่อ ตร.ม./จุด — ต้องนิ่ง ไม่ขึ้นกับพื้นที่ (เจ้าของเคาะเลิกไล่ระดับ 18 ส.ค.69)
const flatRates = [
  ["กระเบื้อง (ค่าแรง)", (a) => suggest.tile(a), 850, "/ตร.ม."],
  ["ฝ้าเพดาน", (a) => suggest.ceiling(a), 1100, "/ตร.ม."],
  ["ก่ออิฐฉาบ", () => suggest.wall(), 1100, "/ตร.ม."],
  ["เทพื้น 10 ซม.", () => suggest.floor(), 1500, "/ตร.ม."],
  ["ทรายถม (เหมา)", (a) => suggest.sand(a), 10000, "/งาน"],
  ["ไฟฟ้า", () => suggest.electric(), 1200, "/จุด"],
];
for (const [label, fn, want, unit] of flatRates) {
  const vals = [fn(6.3), fn(20), fn(50)]; // กวาด 3 พื้นที่ — ต้องได้ค่าเดียวกันทุกครั้ง
  if (vals.every((v) => v === want)) console.log(`  ✅ ${label.padEnd(18)} ${want.toLocaleString().padStart(6)} ${unit} (นิ่งทุกพื้นที่)`);
  else bad(`${label} = ${vals.join("/")} (ต้อง ${want.toLocaleString()} คงที่ทุกพื้นที่)`);
}

// ═══ ④c งานรื้อ 5 ประเภท (ไฟล์ ผรม. 5 ต.ค.69) — ราคา = max(ขั้นต่ำ, พื้นที่×เรตช่วง) ═══
// เจ้าของเคาะ 12 ต.ค.69: รื้อหลังคา(รวมฝ้า) ขั้นต่ำ 12,000 · เกิน 30 ตร.ม. เตือนรีเช็ค
console.log("\n═══ ④c งานรื้อ 5 ประเภท (ตามไฟล์ ผรม.) ═══");
{
  // (1) เรตต่อช่วง + ขั้นต่ำ ต้องตรงไฟล์เป๊ะ
  const RATE_TABLE = {
    floorNoStruct:   { min: 9000,  rates: [700, 800, 900, 900, 900] },
    floorWithStruct: { min: 16500, rates: [1500, 1700, 1850, 1850, 1850] },
    wall:            { min: 7500,  rates: [500, 500, 500, 500, 500] },
    roofNoCeil:      { min: 9000,  rates: [650, 650, 650, 650, 650] },
    roofWithCeil:    { min: 12000, rates: [750, 750, 750, 750, 750] },
  };
  let rateBad = 0;
  for (const d of DEMO_WORKS) {
    const want = RATE_TABLE[d.key];
    if (!want) { bad(`ไม่มีเรตอ้างอิงของ ${d.key}`); continue; }
    if (d.min !== want.min) bad(`${d.label} ขั้นต่ำ ${d.min.toLocaleString()} (ต้อง ${want.min.toLocaleString()})`), rateBad++;
    if (JSON.stringify(d.rates) !== JSON.stringify(want.rates)) bad(`${d.label} เรตช่วง ${d.rates.join("/")} (ต้อง ${want.rates.join("/")})`), rateBad++;
  }
  if (!rateBad) ok(`เรต+ขั้นต่ำ ตรงไฟล์ครบ 5 ประเภท`);

  // (2) คิดราคา = max(ขั้นต่ำ, พื้นที่×เรตช่วง) ตามตัวอย่างคำนวณมือ
  const CASES = [
    // รื้อผนังปูน 10 ตร.ม. = 10×500=5,000 < ขั้นต่ำ 7,500 → 7,500
    ["wall", 10, 7500],
    // รื้อพื้นไม่รวมโครงสร้าง 18 ตร.ม. (ช่วง 0–20 เรต 800) = 14,400
    ["floorNoStruct", 18, 14400],
    // รื้อพื้นรวมโครงสร้าง 25 ตร.ม. (ช่วง 0–30 เรต 1,850) = 46,250
    ["floorWithStruct", 25, 46250],
    // รื้อพื้นไม่รวมโครงสร้าง 10 ตร.ม. (เรต 700=7,000) < ขั้นต่ำ 9,000 → 9,000
    ["floorNoStruct", 10, 9000],
    // รื้อหลังคา(รวมฝ้า) 5 ตร.ม. (5×750=3,750) < ขั้นต่ำ 12,000 → 12,000
    ["roofWithCeil", 5, 12000],
    // รื้อหลังคา(ไม่รวมฝ้า) 40 ตร.ม. (เรต 650) = 26,000 (เกิน 30 → warn)
    ["roofNoCeil", 40, 26000],
  ];
  let calcBad = 0;
  for (const [key, area, want] of CASES) {
    const q = demoPrice(key, area);
    if (!q || q.price !== want) { bad(`${key} ${area} ตร.ม. ได้ ${q?.price?.toLocaleString()} (ต้อง ${want.toLocaleString()})`); calcBad++; }
  }
  if (!calcBad) ok(`คิดราคา 6 เคส ตรงตัวอย่างมือ (รวมเคสติดขั้นต่ำ + เกินช่วง)`);

  // (3) เตือนเมื่อเกิน 30 ตร.ม. · ไม่เตือนเมื่อ ≤ 30
  if (demoPrice("wall", 31).warn && !demoPrice("wall", 30).warn) ok(`เตือน "เกิน 30 ตร.ม. รีเช็ค" ถูกช่วง (31 เตือน · 30 ไม่เตือน)`);
  else bad(`ธงเตือนเกิน 30 ตร.ม. ผิด`);

  // (4) เรตไม่เด้งลงเมื่อพื้นที่โตขึ้น (ราคารวมต้องไม่ลดลง — รื้อยิ่งใหญ่ยิ่งแพง)
  let dip = "";
  for (const d of DEMO_WORKS) {
    let prev = -1;
    for (let a = 1; a <= 60; a += 1) {
      const v = demoPrice(d.key, a).price;
      if (v < prev) { dip = `${d.label} ${a} ตร.ม.=${v} < ${a - 1} ตร.ม.=${prev}`; break; }
      prev = v;
    }
    if (dip) break;
  }
  if (dip) bad(`ราคารื้อเด้งลง: ${dip}`);
  else ok(`ราคารื้อ ใหญ่ขึ้น=แพงขึ้น ไม่เด้งลง (ทั้ง 5 ประเภท 1–60 ตร.ม.)`);
}

// ═══ ④b เคสตัวอย่าง 1.8×3.5 — ยอดต้องนิ่ง (คุม regression · ราคาใหม่ 18 ส.ค.69) ═══
//   ประวัติราคา: เดิม 108,930 (คาน 2,400 · กระเบื้อง 800 · ทราย 7,000)
//   18 ส.ค.69 อัพราคาตามชีตเปรียบเทียบ 5 งาน: คาน 2,200 · กระเบื้อง 850 · ทราย 10,000 (เหมา)
//   คำนวณใหม่: เข็ม 44,000 + ขุด 8,000 + ฟุตติ้ง 10,000 + คาน 10.6×2,200=23,320
//              + ทราย 10,000 + พื้น 6.3×1,500=9,450 + กระเบื้อง 6.3×850=5,355 = 110,125
console.log("\n═══ ④b เคสตัวอย่าง 1.8×3.5 = 110,125 (ราคาใหม่ 18 ส.ค.69) ═══");
{
  const items = draftItems(planFloor(1.8, 3.5), "i18", { tile: true, sand: true, floor: true });
  const got = Math.round(sumItems(items));
  const WANT = 110125;
  if (got === WANT) console.log(`  ✅ ยอดรวมนิ่งตามราคาใหม่ = ${got.toLocaleString()} (เดิม 108,930 ก่อนอัพราคา)`);
  else bad(`ยอดเคสตัวอย่าง = ${got.toLocaleString()} (ต้อง ${WANT.toLocaleString()} — ต่าง ${(got - WANT).toLocaleString()})`);
  const wall = got + Math.round(1100 * 6.3); // ก่ออิฐฉาบใหม่ 1,100/ตร.ม.
  if (wall === WANT + 6930) console.log(`  ✅ กรณีมีผนังปูน (+1,100/ตร.ม.) = ${wall.toLocaleString()}`);
  else bad(`กรณีมีผนังปูน = ${wall.toLocaleString()} (ต้อง ${(WANT + 6930).toLocaleString()})`);
}

// ═══ ⑤ รายการตั้งต้น + ผลรวม + หมวด ═══
console.log("\n═══ ⑤ รายการตั้งต้นบนใบเสนอ ═══");
{
  const plan = planFloor(1.8, 3.5);
  const items = draftItems(plan, "i18");
  // ส่วนโครงสร้าง (source=auto) ต้องมี 4 บรรทัดเสมอ: เข็ม/ขุด/ฟุตติ้ง/คาน
  const autos = items.filter((i) => i.source === "auto");
  if (autos.length === 4) console.log("  ✅ ส่วนโครงสร้าง 4 บรรทัด (เข็ม/ขุด/ฟุตติ้ง/คาน)");
  else bad(`ส่วนโครงสร้างได้ ${autos.length} บรรทัด (ต้องได้ 4)`);

  // line_total ทุกบรรทัดต้อง = qty × unit_price
  for (const it of items) {
    const want = Math.round((it.qty * it.unit_price + Number.EPSILON) * 100) / 100;
    if (Math.abs(it.line_total - want) > 0.005) bad(`line_total เพี้ยน: ${it.name.slice(0, 30)} → ${it.line_total} (ต้อง ${want})`);
  }
  // ยอดโครงสร้างต้องตรงกับสูตรตรง ๆ
  const wantStruct = plan.piles * (pileType("i18").price + RATE.dig + RATE.footing) + plan.beamLen * RATE.beam;
  const gotStruct = sumItems(autos);
  if (Math.abs(gotStruct - wantStruct) < 0.005) console.log(`  ✅ ยอดโครงสร้าง 1.8×3.5 = ${gotStruct.toLocaleString()}`);
  else bad(`ยอดโครงสร้าง ${gotStruct.toLocaleString()} (ต้อง ${wantStruct.toLocaleString()})`);

  // ผลรวมทั้งใบ = ผลบวกทุกบรรทัด (ไม่มี VAT — ตามฟอร์มช่าง)
  const manual = sumItems(items);
  const byHand = items.reduce((a, i) => a + i.line_total, 0);
  if (Math.abs(manual - byHand) < 0.005) console.log(`  ✅ ยอดรวมใบ = ผลบวกรายการตรง ๆ ไม่มี VAT (${manual.toLocaleString()})`);
  else bad("sumItems ไม่ตรงผลบวกมือ");

  // แบ่งหมวด: ยอดรวมทุกหมวดต้องเท่ายอดทั้งใบ
  const tagged = items.map((it, i) => ({ ...it, group_label: i < 4 ? "งานโครงสร้าง" : "งานพื้นผิว", sort_order: i }));
  const groups = groupItems(tagged);
  const gsum = groups.reduce((a, g) => a + g.subtotal, 0);
  if (groups.length === 2 && Math.abs(gsum - manual) < 0.005) {
    console.log(`  ✅ แบ่งหมวด ${groups.length} หมวด · ผลรวมหมวด = ยอดทั้งใบ (${groups.map((g) => `${g.label} ${g.subtotal.toLocaleString()}`).join(" + ")})`);
  } else bad(`แบ่งหมวดเพี้ยน: ${groups.length} หมวด ผลรวม ${gsum} (ต้อง ${manual})`);
}

// ═══ ⑥ ยิงใบจริงเข้าโครงข้อมูล — ใบคุณภวพร Rev01 (2 หมวด) ═══
// พิสูจน์ว่าโครง "แบ่งหมวด + ยอดรวมต่อหมวด + ยอดโดยรวมสุทธิ" ให้ตัวเลขตรงใบจริงเป๊ะ
console.log("\n═══ ⑥ ยิงใบจริงเข้าโครงข้อมูล — คุณภวพร (Rev01) 2 หมวด ═══");
{
  const real = [
    ["งานส่วนหน้าบ้าน", "งานรื้อประตูวงกบเดิมออกและตัดปูนทำซุ้มโค้งจับเซี้ยม แบบปูน", 13500],
    ["งานส่วนหน้าบ้าน", "งานรื้อกระเบื้องเดิมออกและเทปรับพื้นบันได", 9500],
    ["งานส่วนหน้าบ้าน", "งานผูกเหล็กหล่อบันได", 6500],
    ["งานส่วนหน้าบ้าน", "งานปูกระเบื้องพื้นและบันได พร้อมปูนทราย", 15000],
    ["งานส่วนหน้าบ้าน", "งานทาสีภายในห้องใหม่พร้อมสี", 9500],
    ["งานส่วนห้องเก็บของ", "งานสกัดพื้นเดิมออก และเทปรับ", 4500],
    ["งานส่วนห้องเก็บของ", "งานปูกระเบื้องพื้น พร้อมปูนทราย", 7500],
  ].map(([group_label, name, price], i) => ({
    group_label, name, qty: 1, unit: "งาน",
    material_price: null, labor_price: price, unit_price: price, line_total: price,
    remark: "", source: "manual", sort_order: i,
  }));

  const groups = groupItems(real);
  const want = { "งานส่วนหน้าบ้าน": 54000, "งานส่วนห้องเก็บของ": 12000 };
  for (const g of groups) {
    if (g.subtotal === want[g.label]) console.log(`  ✅ ยอดรวม ${g.label.padEnd(20)} ${g.subtotal.toLocaleString().padStart(7)}`);
    else bad(`ยอดรวม ${g.label} = ${g.subtotal.toLocaleString()} (ใบจริง ${want[g.label]?.toLocaleString()})`);
  }
  const net = sumItems(real);
  if (net === 66000) console.log(`  ✅ ยอดโดยรวมสุทธิ           ${net.toLocaleString().padStart(7)}   (ใบจริง 66,000)`);
  else bad(`ยอดโดยรวมสุทธิ = ${net.toLocaleString()} (ใบจริง 66,000)`);
  if (groups.length === 2) console.log("  ✅ แบ่งได้ 2 หมวด · เลขข้อเริ่ม 1 ใหม่ทุกหมวด (หน้าพิมพ์ใช้ index ในหมวด)");
  else bad(`แบ่งได้ ${groups.length} หมวด (ต้องได้ 2)`);
}

// ═══ ⑦ ใบเบิกงวด — ส่วนต่างกับใบเสนอ (บทเรียนจากใบจริง) ═══
console.log("\n═══ ⑦ ใบเบิกงวด vs ใบเสนอ — คุณพิทยารัตน์ (Rev03) ═══");
{
  const inst = [50000, 100000, 100000, 37612];
  const quote = 305612;
  const sum = inst.reduce((a, b) => a + b, 0);
  const diff = quote - sum;
  if (sum === 287612 && diff === 18000) {
    console.log(`  ✅ รวมงวด ${sum.toLocaleString()} · ใบเสนอ ${quote.toLocaleString()} · ต่าง ${diff.toLocaleString()}`);
    console.log("     (= กระเบื้องนอก 6,000 + ทาสี 12,000 · ทั้งคู่ติดป้าย \"งานเพิ่ม\" → หน้าจอต้องเตือนเคสนี้)");
  } else bad(`คำนวณส่วนต่างเพี้ยน: รวม ${sum} ต่าง ${diff}`);
}

// ═══ ⑧ ชื่อไฟล์เอกสาร (เจ้าของสั่ง 6 ส.ค.69: "ใบเสนอราคางานพื้น คุณ… rev<n>") ═══
console.log("\n═══ ⑧ ชื่อไฟล์ Excel/PDF ═══");
{
  const cases = [
    ["คุณกาญจนา", 0, "ใบเสนอราคางานพื้น คุณกาญจนา"],
    ["คุณกาญจนา", 1, "ใบเสนอราคางานพื้น คุณกาญจนา rev1"],
    ["คุณนฤมิตร", 12, "ใบเสนอราคางานพื้น คุณนฤมิตร rev12"],
    ["บจก. เอ/บี : ซี", 2, "ใบเสนอราคางานพื้น บจก. เอ บี ซี rev2"], // อักขระตั้งชื่อไฟล์ไม่ได้ → เว้นวรรค
    ["  คุณ ก  ", 0, "ใบเสนอราคางานพื้น คุณ ก"],                     // ช่องไฟหัวท้าย/ซ้ำ → ยุบ
    ["", 1, "ใบเสนอราคางานพื้น rev1"],                               // ไม่มีชื่อ → ห้ามมีเว้นวรรคซ้อน
    [null, 0, "ใบเสนอราคางานพื้น"],
  ];
  for (const [name, rev, want] of cases) {
    const got = quoteFileName(name, rev);
    if (got === want) console.log(`  ✅ ${JSON.stringify(name)} rev=${rev} → “${got}”`);
    else bad(`ชื่อไฟล์ ${JSON.stringify(name)} rev=${rev} → “${got}” (ต้องได้ “${want}”)`);
  }
  if (/[\\/:*?"<>|]/.test(quoteFileName('a/b\\c:d*e?f"g<h>i|j', 1))) bad("ยังมีอักขระที่ตั้งชื่อไฟล์ไม่ได้หลุดออกมา");
  else console.log("  ✅ ไม่มีอักขระต้องห้ามในชื่อไฟล์ (\\ / : * ? \" < > |)");
}

// ═══ ⑨ เพิ่มรายการต้องลง "หมวดที่เลือก" (บั๊กจริง 6 ส.ค.69: กดปุ่มลัดแล้วไปโผล่ผิดหมวด) ═══
console.log("\n═══ ⑨ เพิ่มรายการลงหมวดที่เลือก ═══");
{
  const mk = (g, n) => ({ group_label: g, name: n, qty: 1, unit: "งาน", unit_price: 0, line_total: 0 });
  const base = [mk("หมวด A", "a1"), mk("หมวด A", "a2"), mk("หมวด B", "b1")];

  const gs = groupNames(base);
  if (gs.length === 2 && gs[0] === "หมวด A" && gs[1] === "หมวด B") console.log(`  ✅ อ่านชื่อหมวดได้ ${gs.length} หมวด ตามลำดับบนใบ`);
  else bad(`groupNames ได้ ${JSON.stringify(gs)}`);

  // แทรกกลางใบ (ท้ายหมวด A) ไม่ใช่ท้ายใบ
  const r1 = addItemToGroup(base, mk("", "ใหม่"), "หมวด A");
  if (r1.length === 4 && r1[2].name === "ใหม่" && r1[2].group_label === "หมวด A" && r1[3].name === "b1") {
    console.log("  ✅ เพิ่มลงหมวด A → แทรกท้ายหมวด A (ตำแหน่ง 2) ไม่ไปต่อท้ายใบ");
  } else bad(`แทรกผิดตำแหน่ง: ${r1.map((x) => `${x.group_label}/${x.name}`).join(" · ")}`);

  // หมวดท้ายสุด → ต่อท้ายใบตามปกติ
  const r2 = addItemToGroup(base, mk("", "ใหม่"), "หมวด B");
  if (r2.length === 4 && r2[3].name === "ใหม่" && r2[3].group_label === "หมวด B") console.log("  ✅ เพิ่มลงหมวด B → ต่อท้ายใบ");
  else bad("แทรกหมวดท้ายผิด");

  // หมวดใหม่ที่ยังไม่มีรายการ → ต่อท้ายใบ พร้อมติดชื่อหมวดให้
  const r3 = addItemToGroup(base, mk("", "ใหม่"), "หมวด C");
  if (r3.length === 4 && r3[3].group_label === "หมวด C") console.log("  ✅ หมวดที่ยังไม่มีรายการ → ต่อท้ายใบ + ติดชื่อหมวดให้");
  else bad("หมวดใหม่ที่ยังว่างแทรกผิด");

  // ห้ามแก้ array เดิม (React state ต้องเป็นชุดใหม่เสมอ)
  if (base.length === 3) console.log("  ✅ ไม่แก้ array เดิม (คืนชุดใหม่)");
  else bad("addItemToGroup ไปแก้ array เดิม");
}

// ═══ ⑩ เคส "ลูกค้าลงเข็มไว้แล้ว" (เจ้าของสั่ง 6 ส.ค.69) ═══
//    ไม่คิดค่าตอกเข็ม · เหลือค่าตัดหัวเข็ม 2,000/ต้น · ที่เหลือ (ฟุตติ้ง/คาน/พื้น) เหมือนเดิมเป๊ะ
console.log("\n═══ ⑩ ใช้เข็มเดิมของลูกค้า — ไม่ตอกเพิ่ม มีแต่ค่าตัดหัวเข็ม ═══");
{
  const plan = planFloor(3, 6);           // 3×6 ม. → เข็ม 4 ต้น
  const normal = draftItems(plan, "i18");
  const reuse = draftItems(plan, "existing");

  if (isExistingPile("existing") && !isExistingPile("i18")) ok("แยกเคสเข็มเดิมออกจากเข็มปกติได้");
  else bad("isExistingPile ไม่ถูก");

  // ต้องไม่มีบรรทัดค่าตอกเข็ม
  const hasDrive = reuse.some((it) => /งานตอกเข็ม/.test(it.name));
  if (!hasDrive) ok("ไม่มีบรรทัด “งานตอกเข็ม” บนใบ");
  else bad("ยังมีบรรทัดตอกเข็มอยู่");
  if (normal.some((it) => /งานตอกเข็ม/.test(it.name))) ok("เคสปกติยังมีบรรทัดตอกเข็มเหมือนเดิม");
  else bad("เคสปกติบรรทัดตอกเข็มหาย");

  // ค่าตัดหัวเข็ม = 2,000 × จำนวนเข็ม
  const cut = reuse.find((it) => /ตัดหัวเข็ม/.test(it.name));
  const wantCut = plan.piles * RATE.dig;
  if (cut && cut.line_total === wantCut && RATE.dig === 2000) {
    ok(`ค่าตัดหัวเข็ม ${plan.piles} ต้น × 2,000 = ${wantCut.toLocaleString()}`);
  } else bad(`ค่าตัดหัวเข็มเพี้ยน: ${cut?.line_total} (ต้อง ${wantCut})`);
  if (/ลูกค้าลงเข็มไว้แล้ว/.test(cut?.name ?? "")) ok("ชื่อรายการบอกชัดว่าเป็นเข็มเดิม");
  else bad("ชื่อรายการไม่ได้ระบุว่าเป็นเข็มเดิม");

  // ที่เหลือต้องเท่าเคสปกติทุกบาท
  const rest = (list) => list.filter((it) => !/งานตอกเข็ม|ตัดหัวเข็ม/.test(it.name));
  const sameCount = rest(normal).length === rest(reuse).length;
  const sameSum = sumItems(rest(normal)) === sumItems(rest(reuse));
  if (sameCount && sameSum) ok(`ฟุตติ้ง/คาน/ทราย/พื้น/กระเบื้อง เท่าเดิมทุกบาท (${sumItems(rest(reuse)).toLocaleString()})`);
  else bad(`ส่วนที่เหลือไม่ตรง: ${rest(normal).length}/${rest(reuse).length} รายการ · ${sumItems(rest(normal))} vs ${sumItems(rest(reuse))}`);

  // ส่วนต่างทั้งใบ = ค่าตอกเข็มที่หายไปพอดี
  const diff = sumItems(normal) - sumItems(reuse);
  const wantDiff = plan.piles * pileType("i18").price;
  if (diff === wantDiff) ok(`ถูกกว่าเคสตอกใหม่ ${diff.toLocaleString()} = ค่าตอกเข็ม ${plan.piles} × 11,000 พอดี`);
  else bad(`ส่วนต่างเพี้ยน: ${diff} (ต้อง ${wantDiff})`);

  // ต้องมีในลิสต์ให้เลือก
  if (PILE_TYPES.some((p) => p.key === "existing")) ok("โผล่ในตัวเลือกชนิดเข็ม");
  else bad("ไม่มีในตัวเลือกชนิดเข็ม");
}

// ═══ ⑪ ยอดบนจอ = ยอดที่บันทึก (บั๊ก "รวมยอดผิด / เซฟแล้วยอดเปลี่ยน" 13 พ.ย.69) ═══
console.log("\n═══ ⑪ ยอดบนจอ = ยอดที่บันทึก · ตัวเลขมีลูกน้ำ · ส่วนลด ═══");
{
  const cases = [["1,200", 1200], [" 2,500.50 ", 2500.5], ["3000 บาท", 3000], [1200, 1200], ["", 0], ["abc", 0], [null, 0]];
  const wrong = cases.filter(([v, want]) => parseNum(v) !== want);
  if (!wrong.length) ok("อ่านตัวเลขมีลูกน้ำ/ช่องว่าง/คำว่าบาท ได้ถูก (1,200 = 1200)");
  else bad("อ่านตัวเลขผิด: " + wrong.map(([v, w]) => `${JSON.stringify(v)}→${parseNum(v)} (ต้อง ${w})`).join(", "));

  const stale = [{ qty: 2, unit_price: 1000, line_total: 9999 }, { qty: 1, unit_price: 0, line_total: 5 }];
  if (sumItems(stale) === 2000) ok("ยอดรวมไม่เชื่อ line_total ค้าง (คิด 2 × 1,000 = 2,000)");
  else bad(`ยอดรวมยังเชื่อ line_total ค้าง: ${sumItems(stale)}`);

  if (lineTotalOf({ qty: 18.600000000000001, unit_price: 1500 }) === 27900) ok("ปริมาณทศนิยมยาวปัดก่อนคูณ = ตรงฝั่งบันทึก");
  else bad("ปริมาณทศนิยมยาวคูณไม่ตรง: " + lineTotalOf({ qty: 18.600000000000001, unit_price: 1500 }));

  const probs = [];
  for (const d of DEMO_WORKS) for (const a of [0, 3, 12.5, 25, 45]) {
    const it = demoItem(d.key, a);
    if (!it) continue;
    if (lineTotalOf(it) !== it.line_total) probs.push(`${d.label} ${a} ตร.ม.: บรรทัด ${it.line_total} แต่ ปริมาณ×ราคา = ${lineTotalOf(it)}`);
    if (it.labor_price != null && it.labor_price !== it.unit_price) probs.push(`${d.label} ${a} ตร.ม.: ค่าแรง ${it.labor_price} ≠ ราคางาน ${it.unit_price}`);
  }
  if (!probs.length) ok("งานรื้อทุกแบบ: ยอดบรรทัด = ปริมาณ × ราคางาน · ค่าแรงเป็นต่อหน่วย");
  else probs.slice(0, 5).forEach(bad);

  const dr = draftItems(planFloor(3.1, 6.3), "i18");
  const off = dr.filter((it) => lineTotalOf(it) !== it.line_total);
  if (!off.length) ok(`รายการตั้งต้นจากผัง ${dr.length} บรรทัด ยอดตรง ปริมาณ × ราคา ทุกบรรทัด`);
  else bad("รายการตั้งต้นยอดไม่ตรง: " + off.map((it) => `${it.name.slice(0, 20)} ${it.line_total}≠${lineTotalOf(it)}`).join(", "));

  const nt = [[100000, 5000, 95000], [100000, 0, 100000], [100000, "5,000", 95000], [1000, 5000, 0], [1000, -50, 1000]];
  const ntBad = nt.filter(([t, dc, w]) => netTotal(t, dc) !== w);
  if (!ntBad.length) ok("ยอดสุทธิหักส่วนลดถูก (ส่วนลดเกินยอด = 0 · ติดลบ = ไม่หัก)");
  else bad("ยอดสุทธิผิด: " + ntBad.map(([t, dc]) => `${t}-${dc}=${netTotal(t, dc)}`).join(", "));
}

// ═══ ⑫ แก้คำผิด ไมโครไพล์ / ฟุตติ้ง (เจ้าของสั่ง 15 ธ.ค.69) ═══
console.log("\n═══ ⑫ แก้คำผิด ไมโครไพล์ / ฟุตติ้ง ═══");
{
  // * = เจ้าของส่งมา / เจอจริงในใบ · ที่เหลือ = คาดเดา
  const MP = ("ไมร์โคร์ไฟย์ ไมร์โคร์ไพล์ ไมรโคร์ไพล์ ไมร์โคร์ไพย์ " +
    "ไมโครไฟล์ ไมโครไฟย์ ไมโครไพย์ ไมโครไพน์ ไมโครไพว์ ไมโครไพส์ ไมโครไพร์ ไมโครไพท์ ไมโครไผล์ ไมโครไภล์ ไมโครไพล ไมโครไพย ไมโครไพน ไมโครไฟล ไมโครไพ ไมโครไฟ " +
    "ไมโคไพล์ ไมโคไฟล์ ไมโคลไพล์ ไมโคลไฟล์ ไมโคร์ไพล์ ไมโคร์ไฟล์ ไมร์โครไพล์ ไมร์โครไฟล์ ไมรโครไพล์ ไมรโครไฟล์ ไมล์โครไพล์ ไมค์โครไพล์ ไมค์โคไพล์ ไมโครร์ไพล์ " +
    "ใมโครไพล์ ใมโครใพล์ ไมโครใพล์ ไมโครใฟล์ ไมโดรไพล์ ไมโตรไพล์ ไมโกรไพล์ ไมครไพล์ ไมคโรไพล์ ไมโรคไพล์ ไมโค้รไพล์ ไม่โครไพล์ ไม้โครไพล์ มโครไพล์ แมโครไพล์ ไมโครไพ้ล์ ไมโครไพล์์ ไมโครไพล์ล์ " +
    "ไมโครพาย ไมโครฟาย ไมโครพายล์ ไมโครพาล์ ไมโครพล์ ไมโครเพล์ ไมโครโพล์ ไมโครไพย์ล์").split(" ").concat(["ไมโคร ไพล์", "ไมโคร ไฟล์", "ไมโคร-ไพล์", "ไมร์โคร์ ไฟย์", "ไมร์ โคร์ไพล์"]);
  const FT = ("ฟรุตติ้ง ฟรตติ้ง " +
    "ฟรุ๊ตติ้ง ฟรุ้ตติ้ง ฟรุตติง ฟรุตติ่ง ฟรุตตี้ง ฟรุตติ้น ฟรุตติ้ ฟรุตตี้ ฟรุตทิ้ง ฟรุตดิ้ง ฟรุทติ้ง ฟรุดติ้ง ฟรุดดิ้ง ฟรุติ้ง ฟรูตติ้ง ฟรุตตั้ง ฟรัตติ้ง ฟรึตติ้ง ฟรุตติ้งค์ ฟรุ๊ตติ๊ง ฟรุ๊ตตี้ง ฟรุสติ้ง " +
    "ฟุตติง ฟุตติ่ง ฟุตติ๊ง ฟุตตี้ง ฟุตตึ้ง ฟุตติ้น ฟุตติ้ ฟุ๊ตติ้ง ฟุ้ตติ้ง ฟุ๊ตติง ฟูตติ้ง ฟุทติ้ง ฟุดติ้ง ฟุดดิ้ง ฟุตดิ้ง ฟุธติ้ง ฟุติ้ง ฟูติ้ง ฟุตคิ้ง ฟุคติ้ง ฟุตต้ิง ฟุตติ้งค์ ฟุตติ้งส์ ฟลุตติ้ง ฟลุ๊ตติ้ง ฟุรตติ้ง ฝุตติ้ง ฝรุตติ้ง พุตติ้ง พรุตติ้ง ผุตติ้ง").split(" ").concat(["ฟุต ติ้ง", "ฟรุต ติ้ง", "ฟรุ๊ต ติ้ง"]);
  const wrap = [(w) => w, (w) => `งานผูกเหล็กเท${w} 6 หลุม`, (w) => `(${w})`, (w) => `งาน${w}/คาน`];
  const miss = [];
  for (const [list, want] of [[MP, "ไมโครไพล์"], [FT, "ฟุตติ้ง"]])
    for (const w of list) for (const f of wrap) { const g = fixThai(f(w)).text; if (g !== f(want)) miss.push(`${f(w)} → ${g}`); }
  if (!miss.length) ok(`พิมพ์ผิด ${MP.length} + ${FT.length} แบบ แก้ถูกทุกแบบ (โดด ๆ / กลางประโยค / ในวงเล็บ / ติดเครื่องหมาย)`);
  else miss.forEach((m) => bad("แก้ไม่ถูก: " + m));

  // ห้ามแตะ: คำที่ถูกอยู่แล้ว + คำจริงที่หน้าตาคล้าย
  const KEEP = ["งานตอกเข็มไมโครไพล์ I18 ยาว 6 ม.", "ตอกเข็มไมโครไพล์ลงดิน", "งานผูกเหล็กเทฟุตติ้งขนาด 0.60×0.60", "งานฟุตติ้งงานคาน", "ข้อต่อฟิตติ้ง PVC", "ฟิตติ้งท่อประปา",
    "สูง 3 ฟุตติดตั้งราว", "ยกสูง 2 ฟุตตั้งเสา", "ตัดท่อ 2 ฟุตทิ้ง", "ลึก 2 ฟุตดินเดิม", "ระแนงฟลูติ้ง", "พุตตี้อุดรอย", "โป๊วพุตตี้", "ไมโครเวฟ", "ผ้าไมโครไฟเบอร์", "ไมโครซีเมนต์", "ไมโครโฟน", "งานลิฟต์ติ้ง", "ลิฟท์ติ้ง",
    "พื้นไม้โครงเหล็ก", "ไม้โครงไพน์", "รื้อไม้ครอบไฟ", "งานฟรีติดตั้ง", "ไฟล์แบบ", "พาย", "เข็มไอ", "ฟุตบาททางเท้า", "ฟุตพุ่งขึ้น"];
  const hit = KEEP.map((t) => [t, fixThai(t)]).filter(([t, r]) => r.text !== t || r.changes.some((c) => c.sure));
  if (!hit.length) ok(`คำที่ถูกอยู่แล้ว/คำคล้าย ${KEEP.length} แบบ ไม่ถูกแตะ`);
  else hit.forEach(([t, r]) => bad(`แก้เกิน: ${t} → ${r.text}`));

  // คำติดกันต้องไม่ถูกกิน · ป้าย "แก้อะไร" ไม่ปนคำที่ถูก · ตัวอักษรเกินหน้าไมโครไพล์ (ใบจริง)
  const T = [["งานตอกเข็มไมโครไพยาว 6 ม.", "งานตอกเข็มไมโครไพล์ยาว 6 ม."], ["เข็มไมโครไฟลงดิน", "เข็มไมโครไพล์ลงดิน"], ["งานตอกเข็มรไมโครไพล์", "งานตอกเข็มไมโครไพล์"], ["เข็มมโครไพล์", "เข็มไมโครไพล์"], ["เทฟตติ้ง", "เทฟุตติ้ง"], ["งานฟรุตติ้งงานคาน", "งานฟุตติ้งงานคาน"]]
    .map(([i, w]) => [i, w, fixThai(i).text]).filter(([, w, g]) => g !== w);
  const c = fixThai("ไมโครไพล์ กับ ไมร์โคร์ไฟย์").changes;
  if (!T.length && c.length === 1 && c[0].from === "ไมร์โคร์ไฟย์" && c[0].to === "ไมโครไพล์") ok("คำติดกันไม่ถูกกิน · ป้ายแก้คำโชว์เฉพาะคำที่ผิด");
  else bad("คำติดกัน/ป้าย: " + JSON.stringify([T, c]));
}

// ═══ ⑬ เซฟเป็น Excel → อัปกลับเข้าเว็บ ต้องได้ของเดิมครบ (เจ้าของสั่ง 15 ธ.ค.69) ═══
console.log("\n═══ ⑬ เซฟเป็น Excel → อัปกลับ ═══");
{
  const it = (g, name, qty, unit, m, l, p, remark = "") => ({ group_label: g, name, qty, unit, material_price: m, labor_price: l, unit_price: p, remark, line_total: lineTotalOf({ qty, unit_price: p }) });
  const base = { customer: { name: "คุณทดสอบ ใจดี", address: "55/147 ซ.2/3 หมู่บ้านพฤกษ์ลดา 1 จ.ปทุมธานี 12150" }, issueDate: "2026-12-15", revLabel: " (Rev02)", contractor: { name: "ช่าง", phone: "081-234-5678" } };
  const A = "งานโครงสร้างหลังบ้าน", B = "งานพื้นและผนัง";
  const full = [
    it(A, "งานตอกเข็มไมโครไพล์ I18 ยาว 6 ม.", 6, "ต้น", null, null, 11000),
    it(A, "งานผูกเหล็กเทฟุตติ้ง 50x50x50 เหล็ก DB12\n-รวมค่าแรงเท\n-ไม่รวมขนดิน", 6, "หลุม", 1500, 1000, 2500, "งานเพิ่ม"),
    it(A, "คาน 0.20×0.40 <A&B> \"ก\"", 27.25, "ม.", 1200, 1000, 2200),
    it(B, "งานปูกระเบื้อง", 18.5, "ตร.ม.", 0, 850, 850), it(B, "แถมเก็บงานสี", 1, "งาน", null, null, 0, "แถม"),
  ];
  const CASES = {
    "2 หมวด + ส่วนลด + หมายเหตุ + งวด": { ...base, items: full, discount: 5000, note: "เข้าหน้างานได้เฉพาะวันธรรมดา", installments: [{ label: "มัดจำ", amount: 50000 }, { label: "งวด 1", amount: 1000, work_items: "ตอกเข็ม\nเทฟุตติ้ง" }] },
    "หมวดเดียวไม่มีชื่อ": { ...base, items: full.slice(0, 3).map((x) => ({ ...x, group_label: "" })) },
    "หมวดเดียวมีชื่อ": { ...base, items: full.slice(3), discount: 100 },
    "หมวดแรกไม่มีชื่อ + ไม่มีที่อยู่": { ...base, customer: { name: "คุณเอ" }, items: [{ ...full[0], group_label: "" }, full[3]] },
    "ใบยาว 60 บรรทัด": { ...base, items: Array.from({ length: 60 }, (_, i) => it(i < 30 ? A : B, `งานที่ ${i + 1}`, i + 0.5, "งาน", null, 99.99, 99.99)) },
  };
  const F = ["group_label", "name", "qty", "unit", "material_price", "labor_price", "unit_price", "remark", "line_total"];
  const only = (x) => JSON.stringify(x.map((i) => F.map((k) => i[k])));
  for (const [label, q] of Object.entries(CASES)) {
    const r = importQuoteXlsx(buildQuoteXlsx(q));
    const errs = [];
    if (!r.ownForm) errs.push("ไม่รู้ว่าเป็นไฟล์ของเว็บ");
    if (only(r.items) !== only(q.items)) errs.push("รายการไม่ตรง " + only(r.items).slice(0, 300));
    if (r.customer.name !== q.customer.name || r.customer.address !== (q.customer.address ?? "")) errs.push("ลูกค้า " + JSON.stringify(r.customer));
    if (r.customer.phone) errs.push("เอาเบอร์ช่างมาเป็นเบอร์ลูกค้า");
    if (r.discount !== (q.discount ?? 0) || r.note !== (q.note ?? "")) errs.push(`ส่วนลด/หมายเหตุ ${r.discount} ${r.note}`);
    if (r.statedTotal !== sumItems(q.items)) errs.push(`ยอดในไฟล์ ${r.statedTotal} ≠ ${sumItems(q.items)}`);
    if (r.warnings.length || r.changes.length) errs.push("เตือนเกิน: " + [...r.warnings, ...r.changes.map(changeKey)].join(" / "));
    if (errs.length) bad(`${label}: ${errs.join(" · ")}`); else ok(`${label} — ${q.items.length} บรรทัด ได้ครบเท่าเดิม`);
  }

  // ใบเก่าที่มีคำผิด → เซฟ → อัปกลับ = ตรวจเจอ · ติ๊กออก = คงคำเดิม
  const typo = { ...base, items: [it(A, "งานตอกเข็มไมร์โคร์ไฟย์", 2, "ต้น", null, null, 100), it(A, "งานผูกเหล็กเทฟรุตติง", 1, "หลุม", null, null, 50)] };
  const r = importQuoteXlsx(buildQuoteXlsx(typo));
  const keep = fixThai(r.items[0].raw.name, (c) => changeKey(c) !== "ไมร์โคร์ไฟย์→ไมโครไพล์").text;
  if (r.items[0].name === "งานตอกเข็มไมโครไพล์" && r.items[1].name === "งานผูกเหล็กเทฟุตติ้ง" && r.changes.length === 2 && keep === "งานตอกเข็มไมร์โคร์ไฟย์") ok("ใบเก่ามีคำผิด อัปกลับแล้วแก้ให้ · ติ๊กออกแล้วไม่แก้");
  else bad("ตรวจคำผิดตอนอัปกลับ: " + JSON.stringify([r.items.map((x) => x.name), r.changes, keep]));

  // ปัดเศษต้องเท่า ROUND ของ Excel (สูตรในไฟล์คิดเอง) — เทียบกับเลขจำนวนเต็ม ไม่พึ่งทศนิยมในเครื่อง
  {
    let wrong = 0;
    for (let q100 = 1; q100 <= 3000; q100 += 7) for (const p100 of [1, 33, 999, 1234, 9999, 110050, 1234567]) {
      const exact = Number((BigInt(q100) * BigInt(p100) + 50n) / 100n) / 100;
      if (lineTotalOf({ qty: q100 / 100, unit_price: p100 / 100 }) !== exact) wrong++;
    }
    if (wrong || lineTotalOf({ qty: 1.5, unit_price: 99.99 }) !== 149.99 || lineTotalOf({ qty: -1.5, unit_price: 99.99 }) !== -149.99) bad(`ปัดเศษไม่ตรง Excel ${wrong} คู่`);
    else ok("ปัดเศษสตางค์ตรงกับสูตรใน Excel");
  }

  // คนลบ/แทรกคอลัมน์ใน Excel แล้วอัปกลับ — ต้องอ่านถูก หรือบอกตรง ๆ ว่าอ่านไม่ได้ ห้ามได้ชื่องานเป็นเลขลำดับ
  {
    const src = { ...CASES["2 หมวด + ส่วนลด + หมายเหตุ + งวด"], installments: undefined };
    const grid = readXlsx(buildQuoteXlsx(src))[0].rows;
    const cut = (fn) => importQuoteXlsx(writeXlsx([{ name: "ใบเสนอราคา", mark: OWN_MARK, rows: grid.map((row) => fn(Array.from({ length: 9 }, (_, c) => row[c] ?? "")).map((v) => ({ v }))) }]));
    const drop = (i) => (row) => { const r = row.slice(); if (r[i] && !r[i + 1]) r[i + 1] = r[i]; r.splice(i, 1); return r; }; // ช่องผสานถูกลบคอลัมน์แรก ค่าเลื่อนไปช่องถัดไป
    const key = (x) => JSON.stringify(x.map((i) => [i.group_label, i.name, i.qty, i.unit_price, i.line_total]));
    const errs = [];
    for (const [label, fn] of [["ลบลำดับ", drop(0)], ["ลบค่าวัสดุ", (r) => drop(4)(r)], ["ลบค่าแรง", drop(5)], ["ลบหมายเหตุ", (r) => r.slice(0, 8)], ["แทรกคอลัมน์ว่าง", (r) => [...r.slice(0, 2), "", ...r.slice(2)]]]) {
      const r = cut(fn);
      if (key(r.items) !== key(src.items) || r.discount !== 5000 || r.note !== src.note || r.statedTotal !== sumItems(src.items)) errs.push(`${label}: ${key(r.items).slice(0, 160)} ส่วนลด ${r.discount} ยอด ${r.statedTotal}`);
    }
    let msg = ""; try { cut((r) => r.filter((_, c) => c !== 6)); } catch (e) { msg = e.message; }
    if (!msg.includes("ราคางาน")) errs.push("ลบราคางาน ต้องไม่ยอมอ่าน");
    if (errs.length) bad(errs.join(" · ")); else ok("ลบ/แทรกคอลัมน์ ยังอ่านถูก · ลบช่องราคางาน = แจ้งว่าอ่านไม่ได้");
  }

  // ชื่อหมวดหน้าตาเหมือนหมายเหตุ · หมวดว่างต่อท้ายหมวดมีชื่อ · ชื่อบริษัทมีเลขทับ ไม่มีที่อยู่
  {
    const q = { ...base, customer: { name: "บริษัท เอ 2/2 จำกัด" }, items: [it("หมายเหตุ: พิเศษ", "งานหนึ่ง", 1, "งาน", null, null, 100), it("", "งานสอง", 2, "งาน", null, null, 50)] };
    const r = importQuoteXlsx(buildQuoteXlsx(q));
    if (only(r.items) === only(q.items) && r.customer.name === q.customer.name && !r.note) ok("ชื่อหมวด/ชื่อลูกค้าแปลก ๆ ไม่ทำให้รายการหาย");
    else bad("ชื่อแปลก: " + only(r.items) + JSON.stringify(r.customer) + r.note);
  }

  // ใบช่าง (หัวตารางไม่ใช่ของเว็บ) ยังเข้าตัวอ่านเดิม
  const C = (rows) => writeXlsx([{ name: "ใบ", rows: rows.map((x) => x.map((v) => ({ v }))) }]);
  const ch = importQuoteXlsx(C([["เอกสารแสดงปริมาณ"], ["รายการงาน คุณเอ เลขที่ 1/2"], ["ลำดับ", "รายการ", "ปริมาณ", "หน่วย", "ค่าวัสดุ", "ค่าแรง", "ราคางาน", "ราคารวม"], [""], ["1", "งานตอกเข็มฟรุตติ้ง", 4, "ต้น", 1000, 500, 1500, 6000], ["2", "งานเทพื้น", 2, "งาน", 100, 50, 150, 300]]));
  if (!ch.ownForm && ch.items.length === 2 && ch.items[0].name === "งานตอกเข็มฟุตติ้ง" && ch.items[0].raw.name === "งานตอกเข็มฟรุตติ้ง" && ch.discount === undefined) ok("ใบช่างยังอ่านแบบเดิม ไม่แตะส่วนลด/หมายเหตุ");
  else bad("ใบช่าง: " + JSON.stringify(ch).slice(0, 300));
}

console.log(`\n═══ สรุป: ${failed === 0 ? "✅ ผ่านทั้งหมด" : `❌ ไม่ผ่าน ${failed} ข้อ`} ═══`);
process.exit(failed === 0 ? 0 : 1);
