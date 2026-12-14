// engine.mjs — เครื่องคิดทุน/ราคา JR R4.0 (cost engine กลางตัวเดียว ทุกรุ่นเรียกร่วม)
// ──────────────────────────────────────────────────────────────────────────────
// กฎ (ตรงไฟล์ทุน xlsx):
//   • อลูเท่านั้น × ราคา/กก. (ผ่านตัวคูณ mult = ราคาปัจจุบัน/ตั้งต้น) — แก้ราคาอลูที่เดียว ทุกบานขยับ
//   • สีพิเศษ: + (ค่าอบ ฿/กก. × น้ำหนักอลูรวม) [+ ค่าเปิดตู้อบ 2000 ถ้าอบพิเศษ/ลายไม้อบพิเศษ]
//   • กระจก = พื้นที่กระจก × ฿/ตร.ม. (คงที่)  • อุปกรณ์/วัสดุสิ้นเปลือง = คงที่ต่อหน่วย
//   • อลูตัดจากเส้น stock 6.4 ม. (bar-nesting)  • ค่าแรง = ฐาน + เรต × ตร.ม. (ผลิต/ติดตั้งแยก)
//   • ขายผลิตอย่างเดียว = ceil100((ทุน+ค่าแรงผลิต)×(1+กำไร%))
//   • ขายผลิต+ติดตั้ง   = ขายผลิต + ceil100(ค่าแรงติดตั้ง×(1+กำไรติดตั้ง%))
// ──────────────────────────────────────────────────────────────────────────────

/**
 * ความหนากระจกจริง (มม.) จากชื่อชนิด — ใช้คิดน้ำหนักบาน
 *   ลามิเนต "5+5" = กระจก 10 มม. (ฟิล์ม PVB บางกว่า 1 มม. ตัดทิ้ง)
 *   อินซูเลท "6+6+6" = กระจก 6 + อากาศ 6 + กระจก 6 → เนื้อกระจก 12 มม.
 *   อ่านไม่ออก = 0 (ให้ขึ้นเตือน ดีกว่าเดาแล้วน้ำหนักเพี้ยน)
 */
export function glassMM(type) {
  const t = String(type || '');
  if (/อินซูเลท/.test(t)) {
    const m = t.match(/(\d+)\s*\+\s*(\d+)\s*\+\s*(\d+)/); if (m) return +m[1] + +m[3];
    // ชื่อแบบใหม่ "อินซูเลทใส 6 มม. + A18 + กระจกใส 6 มม." → รวมทุกตัวเลขที่มี "มม." (ช่องอากาศ A18/Air12 ไม่นับ)
    const mm = [...t.matchAll(/(\d+(?:\.\d+)?)\s*มม/g)].map((x) => +x[1]);
    return mm.length ? mm.reduce((s, v) => s + v, 0) : 0;
  }
  const p = t.match(/(\d+)\s*\+\s*(\d+)/);
  if (p) return +p[1] + +p[2];
  const m = t.match(/(\d+(?:\.\d+)?)\s*มม/);
  return m ? +m[1] : 0;
}
/** กระจกหนัก 2.5 กก. ต่อ 1 ตร.ม. ต่อความหนา 1 มม. (ความหนาแน่นกระจก 2,500 กก./ลบ.ม.) */
export const GLASS_KG_PER_M2_MM = 2.5;

export const STOCK_LEN = 6.4; // ความยาวเส้นอลู stock มาตรฐาน (ม.) — บางรุ่นใช้ 6.0 (ตั้ง prod.stockLen)
// ชื่อโชว์กระจก (ลิสต์เจ้าของ 4 พ.ย.69) → คีย์ราคาใน PB.GLASS
import { glassPriceKey, glassDisplayName, roofGlassChoice, roofGlassMaterialFor, GLASS_EXTRA, isRoofSheetGlass, roofSheetCostPerSqm, roofSheetKgPerSqm } from './glass-catalog.mjs';
import { FILE_CALC } from './file-calc.mjs';

export function ceil100(x) { return Math.ceil(x / 100) * 100; }
// ค่าสีสต็อก (ลายไม้สต็อก/ซาฮาร่า ฯลฯ) ที่เพิ่มจากสีขาว ขาย = ทุนสีที่เพิ่ม × 1.6 (เจ้าของเคาะ 15 ต.ค.69 · สีอบพิเศษไม่ใช้)
export const STOCK_COLOR_SELL_MULT = 1.6;
export function roundUp1000(x) { return Math.ceil(x / 1000) * 1000; }  // R3.9 ปัดขึ้นหลักพัน

// เลือกเรตขาย R3.9 ตามช่วงพื้นที่ (tier [lo,hi,rate]) — x<lo→เรตแรก · lo≤x<hi→เรตนั้น · เกิน→เรตสุดท้าย
export function rateOf(x, tiers) {
  if (!tiers || !tiers.length) return 0;
  if (x < tiers[0][0]) return tiers[0][2];
  for (const t of tiers) if (x >= t[0] && x < t[1]) return t[2];
  return tiers[tiers.length - 1][2];
}

// เศษอลู — ไฟล์ถอดทุนบวกเศษ 30% ให้เส้นที่ตัดจากความยาว (เจ้าของเคาะ 20 ส.ค.69)
export const WASTE_FACTOR = 1.3;

// จำนวนเส้น stock ที่ต้องใช้ — segLen=ความยาวชิ้น(ม.), count=จำนวนชิ้น
//
// มี 2 วิธี เพราะไฟล์ถอดทุนเองก็ใช้ 2 วิธี (ไล่เทียบทุกชีตแล้ว 20 ส.ค.69):
//   waste=true  "ใช้กี่เมตรรวม ÷ ความยาวเส้น + เศษ 30%" — เศษที่เหลือเอาไปใช้งานอื่นต่อได้
//               ใช้กับเส้นโปรไฟล์ Fuji/SMS (ชีต SMS · ยูโร · บานเปิด · กระทุ้ง · E-series · PC Door · Velora)
//   waste=false "ซื้อเต็มเส้น" (ปัดขึ้น) — ของเดิม · ยังใช้กับรุ่นที่ยังไม่ได้ไล่เทียบทีละเส้นกับชีต
//
// ⚠ เปิด waste ให้รุ่นไหน ต้องไล่เทียบจำนวนทุกเส้นกับชีตของรุ่นนั้นก่อน (scripts/verify-alu-qty.mjs)
//   บางชีตยังเขียนจำนวนเป็นเลขเต็มแบบเก่าอยู่ (เช่น "คิดทุน บานหมุน") — เปิดมั่วจะได้ราคาผิด
//   เส้นที่สูตรเขียน seg = ความยาวเส้นเต็มพอดี = ไฟล์นับเป็น "จำนวนเส้น" มาแล้ว → ไม่คูณเศษซ้ำ
/**
 * จำนวนเส้นที่ต้องซื้อ — จัดชิ้นลงเส้นจริง (First-Fit Decreasing)
 * ⚠ สูตรเดียวกับ packBars() ใน cutlist/engine.ts — แก้ต้องแก้ทั้งคู่ แล้วรัน scripts/verify-gate.mjs
 *   "รวมยาว ÷ ความยาวเส้น" ใช้ไม่ได้กับชิ้นยาว: ใบระแนงนอน 19 ใบ × 3.296 ม. รวม 62.6 ม. ÷ 6 = 11 เส้น
 *   แต่ของจริงตัดได้เส้นละใบ (เศษ 2.7 ม. ทำใบที่ 2 ไม่ได้) = ต้อง 19 เส้น
 */
export function packBars(lengths, stockLen) {
  const items = lengths.filter((L) => L > 0).sort((a, b) => b - a);
  const bins = [];
  for (const L of items) {
    if (L > stockLen + 1e-9) { bins.push(L); continue; }   // ชิ้นยาวเกินเส้น = ต้องต่อ นับเป็นเส้นของมันเอง
    const i = bins.findIndex((used) => used + L <= stockLen + 1e-9);
    if (i < 0) bins.push(L); else bins[i] += L;
  }
  return bins.length;
}

// alwaysWaste = ไฟล์คูณเผื่อ 1.3 เสมอแม้ท่อนยาวเท่าเส้นพอดี (หลังคา ฉาก/แซด กว้าง 600 — Excel ยืนยัน 13 ต.ค.69 เดิมเว็บต่ำกว่าไฟล์ 232)
export function barsNeeded(segLen, count, stockLen = STOCK_LEN, waste = false, alwaysWaste = false) {
  if (!(segLen > 0) || !(count > 0)) return 0;
  if (waste) {
    // 30 ต.ค.69 เจ้าของเคาะ: ท่อนยาวเท่าเส้นพอดี (6.40 ม.) ก็เผื่อเศษ 1.3 เหมือนขนาดอื่น ("เอากฎเหมือนบานส่วนมาก")
    //   เดิมยกเว้นไม่คูณ → กว้าง 6.40 ถูกกว่า 6.39 (E-series −9%) · alwaysWaste คงไว้เพื่อความเข้ากันได้ (ผลเท่ากันแล้ว)
    void alwaysWaste;
    return (segLen * count / stockLen) * WASTE_FACTOR;
  }
  const fit = Math.floor(stockLen / segLen);
  if (fit >= 1) return Math.ceil(count / fit);
  return Math.ceil(segLen / stockLen) * count;
}

// ── สร้าง evaluator ของ expression strings ในสเปกสินค้า ──────────────────────
function buildEvaluator(extraVarNames) {
  // TBL = ตารางค่าคงที่ของรุ่น (prod.tables) — เช่น จำนวนเสา/บังใบ ต่อ config พับ ที่ลอกมาจากใบตัด
  // ADD = ออปชั่นเสริมที่เลือก (opt.addons) — สูตร BOM อ้างได้ เช่น บานโซลิดเลือก Digital lock แล้วตัดชุดล็อคมาตรฐาน (29 ต.ค.69)
  // FN = สูตรยาวจากไฟล์ถอดทุน (file-calc.mjs) · BAKE = เรตอบสี บาท/กก. (PB.BAKE) — สินค้าที่ชีตคิดสีเองในสูตร (อลูทึบ · 14 พ.ย.69)
  // RW = ยาวราง/เฟรมบน-ล่าง (ม.) — เท่า W เสมอ ยกเว้นบานเลื่อนเดี่ยว (ดู singleSlide ใน computeCost)
  // SCOL = สีวัสดุมุงหลังคา (opt.sheetColor) — ไวนิล เทา/น้ำตาล คนละราคา/หน้ากว้าง/ยาวแผ่น กับไวนิลขาว (ไฟล์ 26 พ.ย.69)
  const base = ['W', 'H', 'P', 'form', 'area', 'color', 'material', 'ROW', 'spec', 'mult', 'GMM', 'CKEY', 'TBL', 'ADD', 'FN', 'BAKE', 'RW', 'SCOL'];
  const names = [...base, ...extraVarNames];
  const cache = new Map();
  const compile = (expr) => {
    if (typeof expr === 'number') return () => expr;
    if (cache.has(expr)) return cache.get(expr);
    // eslint-disable-next-line no-new-func
    const fn = new Function(...names, 'Math', 'return (' + expr + ')');
    const wrapped = (scope) => fn(...names.map(n => scope[n]), Math);
    cache.set(expr, wrapped);
    return wrapped;
  };
  return { names, compile };
}

// ชื่อกล่อง/ฉาก/แซด แบบเทียบกันได้ — 'กล่อง|1X4' = 'กล่อง 1"x4"' · 'ตัวZ|4' = 'แซด 4"' · 'ฉาก|6หุน' = 'ฉาก 6 หุน'
export function normBox(s) { return String(s || '').replace(/แซด/g, 'ตัวz').replace(/["'\s|]/g, '').toLowerCase(); }
// ดัชนี น้ำหนัก/แบรนด์ ของกล่องตามชื่อที่ normBox แล้ว (แคชต่อ pricebook)
const BOX_IDX = new WeakMap();
function boxIdxOf(PB) {
  let ix = BOX_IDX.get(PB);
  if (ix) return ix;
  const kg = {}, brand = {};
  // น้ำหนัก: BOX_KG (เก่า) → ALUWEIGHT → ALU_KG (บล็อกท้ายไฟล์ = ตัวตั้ง) ตัวหลังทับตัวหน้า
  for (const t of [PB.BOX_KG, PB.ALUWEIGHT, PB.ALU_KG]) for (const [k, v] of Object.entries(t || {})) if (Number(v) > 0) kg[normBox(k)] = Number(v);
  for (const [k, v] of Object.entries(PB.ALU_BRAND_OF || {})) brand[normBox(k)] = v;
  ix = { kg, brand };
  BOX_IDX.set(PB, ix);
  return ix;
}

/**
 * คิดราคากลาง — ทุกรุ่นเรียกฟังก์ชันนี้
 * @param {object} PB   pricebook { ALU, ALU_BASE, BAKE, BAKE_OPEN_OVEN, GLASS, LABOR }
 * @param {object} prod สเปกสินค้า (จาก products)
 * @param {object} opt  { w, h(cm), p(จำนวนบาน), form, color, glassType, profitPct, installProfitPct }
 * @returns {object} ผลคิดราคาแบบละเอียด
 */
export function computeCost(PB, prod, opt) {
  // prod.noStore = รุ่นที่ไม่สต็อกในสโตร์ (สั่งตามงาน) → ราคาจากไฟล์ถอดทุนเท่านั้น · ตัดตารางราคาที่มาจากสโตร์ทิ้งทั้งชุด
  //   E-series (เจ้าของ 11 ก.ย.69 "ไม่ได้มีของในสโตร์ ไม่สต็อค สั่งใหม่ เอามาแค่ข้อมูลวัสดุ ราคาตามไฟล์")
  //   ALU = เรตต่อโลจากสโตร์ (ตัวคูณแบรนด์) → ตรึงเท่าเรตตั้งต้นในไฟล์ ไม่งั้นแก้ราคาอลู SMS ในสโตร์แล้ว E-series ขยับตาม (QA จับ 11 ก.ย.69)
  if (prod && prod.noStore) PB = { ...PB, SKUPRICE: {}, ALUCODE: {}, ALUCODE_FROM_STOCK: {}, ALUCOLOR_STOCK: {}, BOXPRICE: {}, BOXSKU: {}, ALU: { ...(PB.ALU || {}), ...(PB.ALU_BASE || {}) } };
  // Aztec gray / มะฮอกกานี / ไวท์โอ๊ค มีแค่ บานเปิดยูโร · บานเลื่อนยูโร · บานโซลิด · PC Door (prod.euroColors — เจ้าของ 11 ก.ย.69)
  //   รุ่นอื่นเอาตัวเลือกออกแล้ว · ใบเสนอเก่าที่เคยเลือกไว้ → Aztec คิดเป็น "สีอบพิเศษ" · มะฮอกกานี/ไวท์โอ๊ค คิดเป็น "ลายไม้อบพิเศษ"
  if (prod && !prod.euroColors) {
    //   prod.woodStockColors = เปิดมะฮอกกานี/ไวท์โอ๊คแบบสีสต็อก (บานโซลิด · เจ้าของ 12 ต.ค.69) — Aztec ยังเป็นสีอบพิเศษ
    if ((opt.colorKey === 'wood_maho' || opt.colorKey === 'wood_whiteoak') && !prod.woodStockColors) opt = { ...opt, colorKey: 'wood_special', color: 'woodSpecial', stockColor: '' };
    else if (opt.colorKey === 'aztec') opt = { ...opt, colorKey: 'special', color: 'special', stockColor: '' };
  }
  // specOpts[].alias = ค่าตัวเลือกเก่า → ค่าใหม่ · ต้องแปลงตรงนี้ด้วย ไม่ใช่แค่ที่หน้าจอ — ใบเสนอเก่า/หน้าเทียบ/ผสมบาน เรียกเข้ามาตรง ๆ
  //   24 พ.ย.69 ด้านโชว์ 1.6 = นิ้ว 6 หุน = 4.5 ซม. (เดิมเก็บ '4.06' = คิดเป็นทศนิยมนิ้ว ผิด) → ใบเก่าที่เก็บ '4.06' ต้องคิดเป็น 4.5
  if (prod && prod.specOpts && opt.spec) {
    let sp = null;
    for (const o of prod.specOpts) {
      const nv = o.alias && o.alias[opt.spec[o.key]];
      if (nv != null) { sp = sp || { ...opt.spec }; sp[o.key] = nv; }
    }
    if (sp) opt = { ...opt, spec: sp };
  }
  const W = (opt.w ?? prod.defaults.w) / 100;   // ม.
  const H = (opt.h ?? prod.defaults.h) / 100;   // ม.
  const P = opt.p ?? prod.defaults.p ?? 1;
  // ── บานเลื่อนเดี่ยว (1 บาน · เลื่อนซ้อนผนัง) — เจ้าของสั่ง 19 พ.ย.69 "บานเลื่อนทุกรุ่นต้องคิด 1 บานได้ · รางยาวกว่าปกติ คิดเผื่อด้วย" ──
  //   prod.singleSlide = { key: 'form' | 'material', as: รูปแบบที่ใช้คิดตอน 1 บาน } · P = 1 → รูปแบบ (ลากจูง/เปิดคู่กลาง) ไม่มีความหมาย ล็อกเป็นรูปแบบเดียว
  //   กว้างที่กรอก = กว้างบาน (ช่องเปิด) · RW = ยาวราง/เฟรมบน-ล่าง = spec.railLen (ซม.) ถ้ากรอก · ไม่กรอก = 2 × กว้างบาน · ไม่สั้นกว่าบาน
  //   P ≥ 2 → RW = W เสมอ (สูตรทุกรุ่นเท่าเดิม)
  const singleSlide = (prod.singleSlide && P === 1) ? prod.singleSlide : null;
  const railLenIn = singleSlide ? (Number((opt.spec || {}).railLen) || 0) / 100 : 0;
  const RW = singleSlide ? Math.max(W, railLenIn > 0 ? railLenIn : 2 * W) : W;
  const form = (singleSlide && singleSlide.key === 'form') ? singleSlide.as : (opt.form ?? prod.defForm ?? 'std');
  let area = W * H;   // let — หลังคาหลายด้านทับด้วย opt.areaOverride ด้านล่าง (พื้นที่ = ผลรวมทุกด้าน)
  // Aztec gray = สีสต็อกของโปรไฟล์ยูโร (ชีตราคาสี v20.1 คอลัมน์ "แอทแทคเกรย์" ≈ เทา × 1.02) — ไม่ใช่สีอบพิเศษ
  //   เจ้าของ 11 ก.ย.69: ขาว=ดำ ถูกสุด < เทา=ดำซาฮาร่า ≤ แอทแทค < ลายไม้สักทอง
  //   → เส้นที่ไม่มีราคาสี คิดค่าอบเรตเทา · ไม่เปิดตู้อบ · ใบเสนอเก่าส่ง color 'special' มากับ colorKey 'aztec' → แปลงที่นี่ที่เดียว
  const color = (opt.colorKey === 'aztec' && (opt.color ?? 'special') === 'special') ? 'sahara' : (opt.color ?? 'white');
  const colorDisp = opt.colorName || colorLabel(color);      // ชื่อสีเฉพาะ (display) — ราคามาจาก bake key เท่านั้น
  // วัสดุมุงหลังคา (รุ่นที่มีตัวเลือก)
  //   prod.materialAlias = ชื่อเก่า → ชื่อใหม่ (ไฟล์ถอดทุน v20.1 จัดกลุ่มเมทัลชีทใหม่ 3 ก.ย.69)
  //   ใบเสนอเก่าที่บันทึก material ชื่อเดิมไว้ ต้องยังคิดราคาได้ ไม่ใช่ตกไปเป็น 0 เงียบ ๆ
  const materialRaw = opt.material ?? prod.defMaterial ?? null;
  const material0 = (materialRaw && prod.materialAlias && prod.materialAlias[materialRaw]) ? prod.materialAlias[materialRaw] : materialRaw;
  let material = (singleSlide && singleSlide.key === 'material') ? singleSlide.as : material0;   // ระแนงเลื่อน: รูปแบบการเลื่อนอยู่ในช่อง material
  // หลังคากระจก (26 พ.ย.69): หน้าจอมีวัสดุมุง "กระจกลามิเนต" ตัวเดียว ชนิด/ความหนาอยู่ที่ spec.roofglass
  //   ตารางราคา/ค่าแรงยังแยกแถว "กระจก 4+4" กับ "กระจก 5+5" → เลือกแถวตามความหนาของกระจกที่เลือกเอง
  {
    const rg0 = roofGlassChoice(material, opt.spec);
    if (rg0 && Array.isArray(prod.materials)) {
      const want = roofGlassMaterialFor(glassMM(glassPriceKey(rg0)) || glassMM(rg0));
      if (prod.materials.includes(want)) material = want;
    }
  }
  const glassType = opt.glassType ?? prod.defGlass ?? 'เขียว 6มม.';
  // ── กำไรแยก 3 ส่วน (ไฟล์ถอดทุน v9 บล็อก "⚙ ตั้งค่ากำไร" ท้ายชีตคิดทุนทุกใบ) ──
  //   ค่าวัสดุ · ค่าผลิต · ค่าติดตั้ง ตั้ง % แยกกันได้ · ค่าตั้งต้นต่อรุ่นอยู่ใน PB.PROFIT
  //   สูตรในชีต (ตรวจตรงเป๊ะกับ SMS/ยูโร): ปัดร้อย "ทีละก้อน" ไม่ใช่ปัดทีเดียวตอนท้าย
  //     ขายวัสดุ         = ปัดร้อย( ทุนวัสดุ × (1 + กำไรวัสดุ%) )
  //     ขายผลิตอย่างเดียว = ขายวัสดุ + ปัดร้อย( ค่าแรงผลิต × (1 + กำไรผลิต%) )
  //     ขายผลิต+ติดตั้ง   = ขายผลิตอย่างเดียว + ปัดร้อย( ค่าแรงติดตั้ง × (1 + กำไรติดตั้ง%) )
  const DEFP = (PB.PROFIT && (PB.PROFIT[prod.id] || PB.PROFIT.__default)) || { mat: 100, prod: 100, inst: 200 };
  const pctMat = opt.profitMat ?? opt.profitPct ?? DEFP.mat;
  const pctProd = opt.profitProd ?? opt.profitPct ?? DEFP.prod;
  const pctInst = opt.profitInst ?? opt.installProfitPct ?? opt.profitPct ?? DEFP.inst;
  // ชื่อเดิม — สูตรเก่าหลายที่ยังอ้างอยู่ (ระแนง/R3.9/ม่านซิป) ให้ชี้ไปกำไรค่าวัสดุ
  const profitPct = pctMat;
  const installProfitPct = pctInst;

  const brand = prod.brand;
  const mult = (PB.ALU[brand] ?? 1) / (PB.ALU_BASE[brand] ?? PB.ALU[brand] ?? 1);
  // rawAlu = รุ่นที่ซื้อ "อลูดิบ" มาอบสีเอง (Velora — ชีตคิดทุนขึ้นหัวว่า "อลูดิบ+อบสีแยก")
  //   ต่างจากรุ่นทั่วไปที่ราคาเส้นรวมอบขาว/ดำมาแล้ว → ขาว/ดำ ต้องจ่ายค่าอบด้วย เรตเดียวกับเทา
  //   ตรงสูตรชีต: IF(สี="อบขาว/ดำ/เทา", rate_grey, ...) — ไม่มีเคสค่าอบ 0
  let bakeRate = PB.BAKE[color] ?? 0;
  if (prod.rawAlu && bakeRate <= 0) bakeRate = PB.BAKE.sahara ?? 0;
  // prod.bakeByKey = เรตค่าอบตาม "สีที่เลือก" แบบชีตคิดทุนของรุ่นนั้น (E-series: ขาว/ดำ คิดเป็นเทา · สีอื่นนอกเทา/อบพิเศษ = เรตลายไม้อบพิเศษ)
  //   มีคีย์สีจริง (opt.colorKey) ใช้คีย์นั้นก่อน — หมวดค่าอบของแอทแทค (special) ไม่ตรงชีต
  if (prod.bakeByKey) {
    const bm = prod.bakeByKey, ck = String(opt.colorKey || '');
    const bk = ck ? (bm[ck] ?? bm._default) : (bm[color] ?? bm._default);
    if (bk != null && PB.BAKE[bk] != null) bakeRate = PB.BAKE[bk];
  }
  // ── หาราคาสี: สีที่ "ราคาเท่ากัน" (เจ้าของ 11 ก.ย.69) ── ดำ = อบขาว · ดำซาฮาร่า = เทาซาฮาร่า (ไฟล์คอลัมน์ "ขาว/ดำ" ราคาเดียว)
  //   ใช้เฉพาะตอนหาราคาเส้น/กล่อง · รหัสสโตร์ที่หักสต็อก ยังใช้สีจริง (opt.stockColor / CKEY เดิม)
  //   prod.greyRatio = รุ่นซื้อเส้นมิวมาอบเอง (SlimLux/Velora/E-series) — ชีตคิดค่าอบ ขาว/ดำ/เทา เรตเดียวกัน = ราคาเท่ากัน
  //     เจ้าของ: "เทาต้องแพงกว่าขาว" + เลือก "สัดส่วนเทา÷ขาว แบบเส้นอื่น" → เทาคิดแบบขาวทั้งหมด แล้วบวกส่วนต่างท้ายกองอลู
  const greyUp = !!(prod.greyRatio && (opt.colorKey === 'sahara' || opt.colorKey === 'sahara_black'));
  const priceKey = greyUp ? 'white' : (({ black: 'white', sahara_black: 'sahara' })[opt.colorKey] ?? opt.colorKey);
  const priceStock = greyUp ? 'อบขาว' : (({ 'ดำ': 'อบขาว', 'ดำซาฮาร่า': 'เทาซาฮาร่า' })[opt.stockColor] ?? opt.stockColor);
  const priceColor = greyUp ? 'white' : color;   // หมวดสีสำหรับตารางราคาสีเดิม (PB.ALUCOLOR) + ตัวคูณสีกล่อง
  // ตัวคูณสีกล่อง/ฉาก (อลูเมืองทอง ไม่มีรหัสโปรไฟล์) — ชีตประตูรั้ว/ระแนง/ระแนงหมุน/รางบน: mult + rate_สี/192
  //   PB.BOX_CF = ค่าตั้งต้น (เลขเดียวกับ CF_EXPR ในสูตร) · prod.boxCF / it.cf = ชีตรุ่นนั้นเขียนเลขเอง (ติดตาย เทา 1612/1240)
  const cfOf = (it, k) => { const f = Number(({ ...(PB.BOX_CF || {}), ...(prod.boxCF || {}), ...(it.cf || {}) })[k]); return f > 0 ? f : 1; };
  const boxCF = (it) => cfOf(it, priceColor);
  // ราคาในสูตรที่เป็น "ตัวเลขล้วน" ของกล่อง/ฉาก = ราคาขาวในชีต → ไม่มีราคาสโตร์ ก็คูณสีตามไฟล์เหมือนกัน
  //   (ไม่งั้นเครื่องที่ไม่มีสโตร์/หน้าทดสอบ ประตูรั้ว/หลังคา/ราวกันตก ทุกสีราคาเท่ากัน)
  //   สูตรที่เป็นนิพจน์ (CF*905 / BOXP) คิดสีมาในตัวแล้ว ห้ามคูณซ้ำ · รุ่นอบเอง (bakeByKey) และเส้นที่มีน้ำหนัก ใช้ค่าอบ×กก.
  const formulaCF = (it) => (priceColor !== 'white' && !prod.bakeByKey && !((Number(it.kg) || 0) > 0)
    && (it.cf || (it.box && typeof it.price === 'number'))) ? boxCF(it) : 1;

  // เตรียม scope + evaluator
  const varDefs = prod.vars || {};
  const ev = buildEvaluator(Object.keys(varDefs));
  // ROW = แถวข้อมูลจาก LUT ต่อรุ่น (cascade เช่น ฝ้าไม้เทียม) เลือกด้วย material เป็น key
  // mult ฉีดเข้า scope → สูตรราคา consum (โครงเมืองทอง roof/ระแนง) อ้าง mult ได้ → ขยับตามราคาอลู/กก. (ตั้งต้น mult=1 ไม่กระทบ anchor)
  // GMM = ความหนากระจก (มม.) จากชื่อกระจก — สูตรบางรุ่นเลือกคิ้วตามความหนา (F7919 6-13 · F7917 13-15)
  const GMM = Number((/(\d+)\s*มม/.exec(String(glassType)) || [])[1]) || 6;
  const scope = { W, H, P, form, area, color, material, ROW: prod.lut ? (prod.lut[material] || prod.lut[prod.defMaterial] || {}) : {}, spec: opt.spec || {}, ADD: opt.addons || {}, mult, GMM, CKEY: String(opt.colorKey ?? ''), TBL: prod.tables || {}, FN: FILE_CALC, BAKE: PB.BAKE || {}, RW, SCOL: String(opt.sheetColor || '') };
  for (const [k, expr] of Object.entries(varDefs)) {
    scope[k] = ev.compile(expr)(scope);
  }
  // opt.areaOverride — รุ่นที่ "พื้นที่ ≠ กว้าง×สูง" (หลังคาหลายด้าน = ผลรวมทุกด้าน)
  //   ผู้เรียกคิดมาให้เป็นตัวเลข ไม่ใช่สูตร เพราะขนาดรายด้านอยู่ในอินพุตใบตัด (มีค่าตั้งต้นครบ) ไม่ใช่ spec
  //   ค่าแรง/ราคาต่อ ตร.ม. ใช้ area ตัวนี้ต่อทั้งหมด
  // prod.areaExpr — รุ่นที่พื้นที่คิดเอง จากตัวแปรของรุ่น (หลังคาเลื่อน = ติดตาย + เลื่อน×บาน)
  if (prod.areaExpr) { const a2 = Number(ev.compile(prod.areaExpr)(scope)); if (Number.isFinite(a2) && a2 >= 0) { area = a2; scope.area = a2; } }
  //   ⚠ ต้องรับค่า 0 ด้วย — ยังไม่กรอกด้าน = พื้นที่ 0 ถ้าตกไปใช้ กว้าง×สูง จะได้ค่าแรงจากเลขที่ค้างในช่องที่ซ่อนอยู่
  if (Number.isFinite(Number(opt.areaOverride)) && Number(opt.areaOverride) >= 0) {
    area = Number(opt.areaOverride); scope.area = area;
  }
  const val = (expr) => ev.compile(expr)(scope);

  // ตารางสูตรราคาขายของรุ่นนี้ (มาจากไฟล์ถอดทุน — ดู scripts/extract-sell-model.mjs)
  //   opt.profitManual = true → ผู้ใช้กดปรับกำไรเอง ให้ใช้ % ที่กรอก (ของเดิม) ไม่ใช้เป้าจากไฟล์
  // prod.r41IdIf = ใช้ตาราง R4.1 ของรุ่นอื่นตามตัวเลือก (ระแนงบังตา เลือกสลับ → กำไร/ค่าแรงขายของ "ระแนงสลับ" · 28 ต.ค.69)
  const r41Id = (prod.r41IdIf && val(prod.r41IdIf.when)) ? prod.r41IdIf.id : prod.id;
  const SELL_RAW = (PB.SELL && PB.SELL.products && PB.SELL.products[r41Id]) || null;
  // ── R4.1 (เจ้าของเคาะ 10 ก.ย.69) — รุ่นที่มีใน ★ ตารางราคาขาย R4.1 ใช้โมเดลนี้แทนสูตรเป้ากำไร ──
  //   ค่าผลิต/ค่าติดตั้ง (ขาย) = ช่อง "ขาย" ในตาราง R4.1 เป๊ะ · ขนาดที่ไม่มีในตาราง = ตัวคูณของขนาดใกล้สุด
  //   ค่าของ (ขาย) = ทุน × (1 + % ตั้งต้นของรุ่น) · % ตั้งต้นจูนให้ยอดรวมชน "ราคาขาย รวมทั้งชุด"
  //   ยอดรวมปัดขึ้นหลักร้อย — เศษปัดลงที่ค่าของ (ค่าแรงห้ามขยับ)
  //   กด +/- ทีละก้อน (opt.profitEdit) → เฉพาะก้อนนั้นใช้ % ที่กรอก · ก้อนที่ไม่ได้แตะคงตามตาราง
  //   % ทุกช่อง = ตัวที่เอาทุนคูณแล้วได้ราคาขายที่เห็นจริง (รวมค่าดำเนินการแล้ว ไม่มีชั้นซ่อน)
  //     🐞 เดิมโชว์ 47% แต่ราคา 2,500 จากทุน 1,273 (เจ้าของจับได้ 10 ก.ย.69 "คูณกำไรผิด งง")
  const R41N = r41Nodes(PB, r41Id);
  const r41Edit = opt.profitEdit
    ? { mat: !!opt.profitEdit.mat, prod: !!opt.profitEdit.prod, inst: !!opt.profitEdit.inst }
    : (opt.profitManual ? { mat: true, prod: true, inst: true } : { mat: false, prod: false, inst: false });
  const r41AnyEdit = r41Edit.mat || r41Edit.prod || r41Edit.inst;
  let r41Info = null;
  // ล็อกกำไรสุทธิตามตาราง R4.1 แล้ว → ราคาตายตัวไซซ์เล็ก (ยูโร 100×100 = 18,000 ได้กำไรแค่ 25%) ต้องไม่ทับ
  //   เจ้าของ 14 ต.ค.69 "เป้าคือ 30% ดึงค่าของ×กำไรให้เข้า 30% เลย ทุกบาน"
  let r41NetLock = false;
  let colourExtraInfo = null;   // ค่าสีสต็อกที่เพิ่มจากสีขาว {cost, sell, mult} — หน้าจอ/หน้าตรวจเอาไปโชว์
  const SELLM = (R41N || opt.profitManual) ? null : SELL_RAW;
  let sellPct = null, sellAdj = null, sellTarget = null;
  // 3 ก้อนราคาขายสำหรับ "แสดงผล" — ค่าแรงตรงสูตรเป๊ะ · ค่าของรับเศษปัดร้อย (กฎเจ้าของ 9 ก.ย.69)
  let sellParts_ = null;
  const stockLen = prod.stockLen ?? STOCK_LEN;
  const lines = [];
  // ⚠ กันคิดต่ำกว่าจริงเงียบ ๆ — เก็บทุกบรรทัดที่ราคาออกมา 0 (สโตร์ยังไม่ตั้งราคา + สูตรไม่มีราคาสำรอง)
  //   ใช้ทั้งฝั่งอลูและฝั่งอุปกรณ์ · หน้าจอเอาไปขึ้นเตือนว่าต้องไปตั้งราคารหัสไหนบ้าง
  const hwMissing = [];
  // วัสดุที่ไฟล์ไม่มีแล้ว (ใบเก่า) — ROW ถอยไปใช้วัสดุตั้งต้น + เตือน แทนที่จะคิดออกมาเป็น NaN (QA 30 ต.ค.69: ceil_wood)
  if (prod.lut && material && !prod.lut[material]) hwMissing.push({ sku: '', name: `วัสดุ "${material}" ไม่มีในไฟล์ถอดทุนแล้ว — คิดด้วย "${prod.defMaterial}" ไปก่อน เลือกวัสดุใหม่` });
  // วัสดุมุงที่บันทึกไว้ในใบเสนอเก่า แต่ไฟล์ถอดทุนล่าสุดไม่มีแล้ว (และไม่ใช่แค่เปลี่ยนชื่อ ดู materialAlias)
  //   บรรทัดแผ่นทุกบรรทัดจะไม่เข้าเงื่อนไข → ทุนแผ่นหายทั้งก้อนแบบเงียบ ๆ (เคยเจอจริง −54,442)
  //   → ขึ้นเตือนบนหน้าจอให้เลือกวัสดุใหม่ (3 ก.ย.69 ตัด Nature/Grand + เมทัล PU ตามไฟล์ v20.1)
  if (material && Array.isArray(prod.materials) && prod.materials.length && !prod.materials.includes(material))
    hwMissing.push({ sku: '', name: `วัสดุ "${materialRaw}" ไม่มีในไฟล์ถอดทุนล่าสุดแล้ว — เลือกวัสดุใหม่` });
  const noteMissing = (it, count) => {
    if (!(count > 0) || !it.sku) return;
    const sku = String(it.sku).toUpperCase();
    if ((PB.SKUPRICE && PB.SKUPRICE[sku] > 0) || (Number(it.price) || 0) > 0) return;
    if (filePrice(sku) !== undefined) return;   // ไฟล์มีราคา (รวมตั้ง 0 = ยังไม่คิดเงิน) = ไม่ขาด
    if (hwMissing.some((m) => m.sku === sku)) return;
    hwMissing.push({ sku, name: it.name });
  };
  // อุปกรณ์ผูก "รหัสสโตร์" ได้ตรง ๆ — it.sku เป็นข้อความ หรือสูตร (เลือกรหัสตามสี/รูปแบบ) ก็ได้
  //   ราคาจากสโตร์ชนะราคาฝังในสูตรเสมอ (เจ้าของ 19 ส.ค.69: สโตร์เป็นตัวตั้ง)
  const skuOf = (it) => {
    // ไม่มีรหัสในสูตร แต่ผูกตารางราคากลางไว้ → ใช้รหัสสโตร์ของตารางนั้น (PB.REFSKU สร้างจากสโตร์)
    //   ทำให้แผ่นมุง/เหล็ก/มอเตอร์/กระจก มีรหัสติดบรรทัดครบ โดยไม่ต้องไล่ใส่ทีละรุ่น
    if (!it.sku && it.ref && PB.REFSKU && PB.REFSKU[it.ref]) return String(PB.REFSKU[it.ref]).trim().toUpperCase();
    // ผูกด้วย "ชนิด+ขนาด" (กล่อง/ฉาก/แซด) — ไม่มีรหัสโปรไฟล์ แต่สโตร์มีรหัส JR ของมันอยู่
    //   ไม่ติดรหัสให้ = หน้าเทียบใบตัดขึ้น "ยังไม่มีรหัสสโตร์" ทั้งที่ผูกราคาอยู่ (เจ้าของท้วง 31 ส.ค.69)
    if (!it.sku && it.box && PB.BOXSKU) {
      const bk = boxOf(it);
      const bt = bk ? PB.BOXSKU[bk] : null;
      // สีที่เลือกก่อน → มิว/อบขาว → สีไหนก็ได้ (บางกลุ่มใช้รหัสเดียวทุกสี) — หลักเดียวกับ boxPriceOf
      const bc = String(opt.stockColor || "").replace(/s+/g, "");
      const bs = bt ? (bt[bc] || bt["มิว"] || bt["อบขาว"] || bt[Object.keys(bt)[0]] || "") : "";
      if (bs) return String(bs).trim().toUpperCase();
    }
    if (!it.sku) return '';
    const v = String(it.sku).includes('?') ? val(it.sku) : it.sku;
    return String(v ?? '').trim().toUpperCase();
  };
  const skuPrice = (sku) => (sku && PB.SKUPRICE && PB.SKUPRICE[sku] > 0) ? PB.SKUPRICE[sku] : null;
  // กล่อง/ฉาก อลูเมืองทอง — ไม่มีรหัสโปรไฟล์ ผูกด้วย "ชนิด|ขนาด" แล้วเลือกราคาตามสีที่ลูกค้าเลือก
  //   it.box = คีย์ เช่น 'กล่อง|1.6X3' · ไม่เจอในสโตร์ = ใช้ราคาในสูตรเหมือนเดิม (ห้ามหล่นเป็น 0)
  // boxColorDone = จับคู่ "สีที่ลูกค้าเลือก" ได้เป๊ะ → ราคานั้นรวมค่าอบมาแล้ว (ห้ามบวกค่าอบซ้ำ)
  //   หลักเดียวกับเส้นอลูที่มีราคาสี (②) · ตกมาใช้ มิว = สีดิบ ยังต้องอบ → เข้ากองค่าอบตามปกติ
  let boxColorDone = false;
  // boxFromMill = ราคากล่องที่ได้มาเป็นราคา "มิว" (สโตร์ไม่มีขาว) — สีตาม กก. ต้องบวกส่วนต่าง มิว→ขาว ด้วย
  let boxFromMill = false;
  // it.box เป็นสูตรได้ (เลือกกล่องตามที่ลูกค้าเลือก เช่น ระแนง) — หลักเดียวกับ skuOf
  //   ไม่งั้นระแนงต้องฝังราคากล่องไว้ในสูตร → แก้ราคากล่องในสโตร์แล้วราคาไม่ขยับ (ผิดเป้า "ผูกสโตร์")
  const boxOf = (it) => {
    if (!it.box) return "";
    const raw = String(it.box);
    const v = /[?+()]/.test(raw) ? val(raw) : it.box;   // มีตัวดำเนินการ = เป็นสูตร · คีย์ปกติเป็นข้อความล้วน
    return String(v ?? "").trim();
  };
  const boxPrice = (it) => {
    boxColorDone = false; boxFromMill = false;
    const key = boxOf(it);
    if (!key || !PB.BOXPRICE) return null;
    const b = PB.BOXPRICE[key];
    if (!b) return null;
    const white = b['อบขาว'] > 0 ? b['อบขาว'] : null, mill = b['มิว'] > 0 ? b['มิว'] : null;
    // รุ่นซื้อเส้นมิวมาอบเอง (bakeByKey) → กล่องก็ ราคาดิบ + ค่าอบ×กก. ตามชีต (ไม่ใช้ราคาสีสำเร็จ)
    if (prod.bakeByKey) return mill ?? white;
    if (priceColor === 'white') { if (white != null) { boxColorDone = true; return white; } return mill; }
    const base = white ?? mill;
    // ราคาสีในสโตร์ใช้ได้เมื่อ "แพงกว่าขาว" เท่านั้น — สโตร์ตั้งกล่องทุกสีเท่าราคาขาวไว้ (กล่อง 1×4 = 905 ทุกสี)
    //   หยิบมาตรง ๆ = เทาเท่าขาว ผิดลำดับราคาที่เจ้าของกำหนด (11 ก.ย.69)
    const c = priceStock || '';
    // ลายไม้ต้องแพงกว่าเทาด้วย — สโตร์ตั้งกล่องลายไม้ไว้ ×1.14 (1.6×4 = 1,394) แต่ชีตคิดเทา ×1.52 → หยิบของสโตร์ = ลายไม้ถูกกว่าเทา
    const floor = (priceColor === 'woodStock' && base != null)
      ? Math.max(base, b['เทาซาฮาร่า'] > base + 0.5 ? b['เทาซาฮาร่า'] : base * cfOf(it, 'sahara')) : base;
    if (c && b[c] > 0 && (floor == null || b[c] > floor + 0.5)) { boxColorDone = true; return b[c]; }
    if (base == null) return null;
    // ไม่มีราคาสีจริง → ราคาขาว (ไม่มีขาว = มิว) แล้วให้ boxColour บวกสีตาม กก. (15 ต.ค.69)
    const bc0 = boxColour(it, it.unit || 'เส้น');
    if (bc0 && !bc0.cf) { boxFromMill = white == null; return base; }
    // ยังไม่รู้น้ำหนักกล่อง: มี kg ในสูตร → ราคาดิบ + ค่าอบ×กก. (ทางเดิม) · ไม่มี → ราคาขาว × ตัวคูณสีเดิม
    if ((Number(it.kg) || 0) > 0) return mill ?? white;
    boxColorDone = true;
    return round2(base * boxCF(it));
  };

  // ── สีกล่อง/ฉาก/แซด คิดตาม "กก." เหมือนเส้นอื่น (เจ้าของ 15 ต.ค.69) ──
  //   "สีอบพิเศษ ลายไม้อบพิเศษ x1.90 / 1.99 จริงหรอ … ต้องเปลี่ยนเป็นคิดค่าอบตาม กก. เหมือนเส้นอื่นสิ · เช็คให้ครบทุกหมวดทุกบาน"
  //   เดิม: ราคาขาว × ตัวคูณสี R3.9 (เทา 1.52 · ลายไม้ 1.59 · อบพิเศษ 1.90 · ลายไม้อบพิเศษ 1.99)
  //   ตอนนี้: ราคาขาวตามไฟล์ + สีตามน้ำหนักกล่อง
  //     สีอบพิเศษ/ลายไม้อบพิเศษ → เข้ากองค่าอบ (เรต × กก.) + ค่าเปิดตู้อบ — เหมือนเส้นที่มีรหัส
  //     สีสต็อก → แบรนด์ของกล่อง (ฟูจิ/ตลาด · PB.ALU_BRAND_OF) มีสีนั้นขาย = บวก กก. × (เรตสีนั้น − เรตขาว)
  //       (16 ต.ค.69 เจ้าของเคาะ "อยากให้มันเหมือน ๆ กัน" — สีสต็อกของกล่องคิดตาม กก. เหมือนเส้นที่มีรหัสด้วย ไม่ใช่ ×1.52/×1.59)
  //               แบรนด์ไม่มีสีนั้น = ซื้อขาวมาอบเอง (เรตอบพิเศษ ไม่เปิดตู้) · ไม่รู้แบรนด์ = ค่าอบตามหมวดสี
  //   กก./เส้น: PB.ALU_KG (บล็อกท้ายไฟล์) → PB.ALUWEIGHT → PB.BOX_KG — จับคู่ด้วยชื่อ+ขนาด (กล่อง|1X4 = กล่อง 1"x4")
  //   ยังไม่รู้น้ำหนัก / ไม่ได้ขายเป็นเส้น → { cf: true } = ใช้ตัวคูณเดิมไปก่อน (ขึ้นรายการ colourByCF ให้เห็น ห้ามเงียบ)
  //   คืน null = บรรทัดนี้ไม่ต้องคิดสีแบบกล่อง (ไม่ใช่กล่อง · สีขาว · รุ่นอบเอง bakeByKey · รุ่นเทาคิดสัดส่วน greyUp)
  function boxColour(it, unit) {
    if (prod.bakeByKey || greyUp) return null;
    const key = String(it.colourBox || boxOf(it) || '');
    if (!key && !it.cf) return null;
    const ck = String(opt.colorKey || (color === 'white' ? 'white' : ''));
    // 1 ธ.ค.69 เจ้าของสั่ง "ดำต้องราคาเท่าขาว" ทุกรุ่น (เดิมกล่อง/แซดยี่ห้อตลาด ดำ 203 > ขาว 188 บาท/กก. → ดำแพงกว่า 100–1,000 บาท ใน 8 รุ่น)
    //   PB.BLACK_AS_WHITE = false → กลับไปคิดดำตามเรตจริงของยี่ห้อ
    if (priceColor === 'white' && (ck !== 'black' || PB.BLACK_AS_WHITE !== false)) return null;
    const isBar = !unit || /เส้น/.test(String(unit));
    const kg = isBar && key ? Number(boxIdxOf(PB).kg[normBox(key)]) || 0 : 0;
    if (!(kg > 0)) return priceColor === 'white' ? null : { cf: true };
    if (color === 'special' || color === 'woodSpecial') return { kg, bake: true };
    const colName = (PB.ALU_COLOR_NAME || {})[ck];
    const b0 = boxIdxOf(PB).brand[normBox(key)] || null;
    const bFb = b0 && colName && PB.ALU_BRAND_FALLBACK ? (PB.ALU_BRAND_FALLBACK[b0] || {})[colName] : null;
    const br = bFb || b0;
    const rates = br && PB.ALU_BRAND ? PB.ALU_BRAND[br] : null;
    if (rates && colName && rates[colName] > 0 && rates['อบขาว'] > 0)
      return { kg, perKg: rates[colName] - rates['อบขาว'], millGap: rates['อบขาว'] - (rates['มิว'] > 0 ? rates['มิว'] : rates['อบขาว']), brand: br };
    if (priceColor === 'white') return null;   // ดำ + ไม่รู้แบรนด์ = ราคาขาว
    if (rates && colName) return { kg, bake: true, noStock: true };
    return { kg, bake: true };
  }

  // น้ำหนักเส้น: ยึด "กก./เมตร" จากแคตตาล็อกผู้ผลิต (PB.ALUWEIGHT_KGM · โฟลเดอร์ อลู) เป็นแหล่งเดียว — เจ้าของสั่ง 12 ก.ย.69
  //   กก./เส้น = กก./ม. × ความยาวเส้นของบรรทัดนั้น (6.4 ม. ปกติ · Velora/เมืองทอง 6 ม. · มือจับ X-J 2.8 ม.)
  //   รหัสที่แคตตาล็อกไม่มี (E-series/Velora/SlimLux/กล่องเมืองทอง) → ใช้ กก. ที่ฝังในสูตรเหมือนเดิม
  const kgOfLine = (it, code, barLen) => {
    // it.kgFile = น้ำหนัก/เส้นที่ "ชีตคิดทุนของรุ่นนั้น" ใช้คิดค่าอบ (ไฟล์ v1 ชนะแคตตาล็อก) — ใช้เมื่อรหัสเดียวกันมีน้ำหนักต่างกันตามชีต
    //   13 ต.ค.69: ครอบวงกบบานเปิด JR01985/84 ชีตใช้ 6.978 กก. (น้ำหนักโปรไฟล์ C293) แต่ตารางกลางเป็น 5.3 (กล่องเรียบ)
    if (Number(it.kgFile) > 0) return Number(it.kgFile);
    const km = (PB.ALUWEIGHT_KGM || {})[code];
    if (km > 0) return Math.round(km * (barLen || STOCK_LEN) * 1000) / 1000;
    if (Number(it.kg) > 0) return Number(it.kg);
    // กล่อง/ฉากเมืองทอง: น้ำหนักอยู่ใน PB.BOX_KG (กก./เส้น 6 ม.) — ใส่ kg ในสูตรตรง ๆ ไม่ได้
    //   เพราะ boxPrice() ใช้ it.kg เป็นตัวสลับ "ราคาสี → ราคาดิบ+ค่าอบ" → ราคาจะเพี้ยน (21 ก.ย.69)
    //   อ่านจาก BOX_KG แทน = ได้น้ำหนักไว้เลือกมอเตอร์/ล้อ/ราง โดยเงินไม่ขยับ
    const bkg = (PB.BOX_KG || {})[boxOf(it)];
    if (bkg > 0) return Math.round((bkg / 6) * (barLen || STOCK_LEN) * 1000) / 1000;
    return 0;
  };
  // it.colorIn = ราคาในไฟล์รวมค่าสีมาแล้ว (Velora/ครอบวงกบไม้) → ใส่น้ำหนักไว้ชั่งบานได้ แต่ห้ามบวกค่าอบซ้ำ
  // น้ำหนักที่ใช้ "คิดค่าอบสี" — กล่อง/ฉากไม่นับ เพราะราคากล่องคิดสีมาในตัวแล้ว
  //   (รุ่นที่ซื้อเส้นมิวมาอบเอง เช่น SlimLux ก็ยังไม่นับ — ชีตคิดทุนไม่บวกค่าอบให้กล่อง)
  const kgForBake = (it, code, barLen) => {
    // 12 ต.ค.69 กลับลำดับ: ตารางน้ำหนัก (ชีต "น้ำหนักโปรไฟล์" = ไฟล์เป็นตัวตั้ง) มาก่อน kg ที่ฝังในสูตร
    //   เดิม (21 ก.ย.) ยึด it.kg ก่อน เพราะกลัวเศษสตางค์ขยับ — แต่ไล่เช็ค (audit-alu-bar-length) แล้วเจอว่า
    //   kg ที่ฝังในสูตรเป็นค่าเก่าจากชีตคิดทุน ต่างจากตารางถึง 54 บรรทัด (B20019 +36% · E-series +74%
    //   · B28015 −83% · กล่อง 1"x1.5" −40%) → ค่าอบคิดจากน้ำหนักผิดโดยที่ตารางถูกแล้ว
    //   ⚠ it.kg ยังต้องคงไว้ในสูตร — ที่อื่นใช้ it.kg > 0 เป็น "ตัวสลับ" (formulaCF / boxPrice) ห้ามลบ
    //   กก./ม. × ความยาวเส้นของบรรทัดนั้น (it.stockLen → prod.stockLen → 6.4) — ไฟล์เก็บ กก./เส้น ÷ ยาวจริงไว้แล้ว
    const km = it.kgFile > 0 ? it.kgFile / (barLen || STOCK_LEN) : (PB.ALUWEIGHT_KGM || {})[code];
    if (km > 0) return Math.round(km * (barLen || STOCK_LEN) * 1000) / 1000;
    if (Number(it.kg) > 0) return Number(it.kg);
    return 0;
  };
  let aluCost = 0, aluKg = 0, aluBarsAll = 0;
  // กก. ของเส้นที่ "แบรนด์นั้นไม่มีสีนี้ขาย" → ซื้อเส้นขาวมาอบเอง = คิดเรตสีอบพิเศษ + เปิดตู้อบ
  //   เจ้าของสั่ง 10 ต.ค.69 "PC Door ถ้ามีเส้นอื่นปน ก็ต้องคิดอบสีเส้นที่ไม่มีสีสต็อค คิดเรตสีอบพิเศษ เปิดตู้เลย"
  //   (เส้นที่แบรนด์มีสีนั้นขายอยู่แล้ว ยังคิดเรตเดิมของสีนั้น)
  let aluKgNoStockColor = 0;
  // น้ำหนักอลูจริง = ความยาวที่ตัดจริง × (กก./เส้น ÷ ความยาวเส้น) — ไม่ใช่ aluKg ข้างบน
  //   (aluKg ใช้คิดค่าอบสี นับเฉพาะเส้นที่ยังไม่รวมราคาสี และนับเป็น "เส้นที่ซื้อ" = มากกว่าของจริง)
  let aluKgReal = 0; const kgMissing = [];

  // ราคาต่อชิ้นจาก PB.PARTS (เฉพาะสินค้าติดธง partsLinked = รุ่นถอดทุนใหม่ · แก้ราคาที่ stock แล้วเปลี่ยนตาม)
  // ตั้งต้น PARTS = ราคาเดิมใน BOM → behavior-preserving (verify 63/63 คงเดิม) · รุ่นเดิม (ไม่ติดธง) ใช้ it.price ปกติ
  const pPrice = (name, base) => (prod.partsLinked && PB.PARTS && name in PB.PARTS) ? PB.PARTS[name] : base;

  // ── ไฟล์เป็นตัวตั้ง (เจ้าของสั่ง 18 ก.ย.69 "ตีให้ในเว็บเท่าไฟล์เด๊ะ ๆ · แก้ราคาของให้เท่า") ──
  //   เดิม: สโตร์ชนะไฟล์เสมอ (19 ส.ค.69) → ราคาบนเว็บจริงไม่เท่าชีตคิดทุน เพราะสโตร์ตั้งราคาไม่ตรงไฟล์
  //   ตอนนี้: ราคาในไฟล์มาก่อน · สโตร์ใช้เติมเฉพาะรายการที่ไฟล์ไม่มีราคา
  //   PB.PRICE_SOURCE = "store" = ย้อนกลับเป็นแบบเดิม (สวิตช์เดียว ไม่ต้องแก้โค้ด)
  const FILE_FIRST = PB.PRICE_SOURCE !== 'store';
  // ราคาอุปกรณ์ตามไฟล์ของรหัสนั้น — undefined = ไฟล์ไม่มีราคา (ให้แหล่งอื่นเติม)
  //   ① ราคาเฉพาะรุ่น (ชีตคิดทุนรุ่นนั้นใช้ราคาไม่ตรง "ราคา ERP" เช่น SlimLux ใช้ JR01931 = 483)
  //   ② ไฟล์ตั้ง 0 = "ยังไม่คิดเงิน" (ราคา ERP สถานะ ⚠ ไม่มีราคา) → คิด 0 จริง ไม่ใช่ขาดราคา
  //   ③ ราคา ERP (PB.HWPRICE)
  const filePrice = (sku) => {
    if (!FILE_FIRST || !sku) return undefined;
    const bp = PB.HWPRICE_BY_PROD && PB.HWPRICE_BY_PROD[prod.id];
    if (bp && typeof bp[sku] === 'number') return bp[sku];
    if (Array.isArray(PB.HWPRICE_ZERO) && PB.HWPRICE_ZERO.includes(sku)) return 0;
    if (PB.HWPRICE && PB.HWPRICE[sku] > 0) return PB.HWPRICE[sku];
    return undefined;
  };

  // prod.poolBars = นับเส้นแบบ "รวมทุกท่อนที่ใช้รหัสเดียวกันก่อน แล้วค่อยหารเส้น" — วิธีเดียวกับหน้าใบตัด
  //   (cutlist/engine barsByCode) · เศษเส้นเอาไปตัดท่อนอื่นของรหัสเดียวกันต่อได้จริงในโรงงาน
  //   ไม่เปิด = นับทีละบรรทัด (เส้นละบรรทัด ปัดขึ้นทุกบรรทัด) เหมือนเดิมทุกรุ่น
  //   จำนวนเส้นรวมของรหัส = ceil(Σยาว/เส้น) แล้วเฉลี่ยกลับเข้าแต่ละบรรทัดตามสัดส่วนความยาว
  //   → บรรทัดละเศษเส้น แต่รวมทั้งรหัสเท่าใบตัดเป๊ะ (ไม่มีบรรทัด ฿0 ให้งง)
  // opt.aluLines = บรรทัดอลูที่ผู้เรียกคิดมาจาก 'ใบตัด' แล้ว (หลังคาหลายด้าน — ดู alu-from-cutlist.ts)
  //   รูปแบบเดียวกับ prod.alu แต่ seg/count เป็นตัวเลขสำเร็จ ไม่ใช่สูตร → ทางเดินราคา/สี/นับเส้น ใช้ของเดิมทั้งหมด
  // ── อลูลูกฟูก = ของจริง (เจ้าของสั่ง 29 ต.ค.69 "อลูลูกฟูกที่เป็นออปชั่น ก็ต้องคิดเป็นของ") ──
  //   เดิม ทึบล่างลูกฟูก (solid_panel look) และ แผ่นลูกฟูกแทนกระจก คิดเหมา R3.9 3,500/ตร.ม. (+ค่าสี) ทุน=ขาย÷2
  //   ตอนนี้ = เส้นลูกฟูก 2 หน้า JR01994 (กว้างแผ่น 10 ซม. · เส้น 6 ม. · ราคาตามสีจากชีตราคาสี) เหมือนบานโซลิด
  //   จำนวนเส้น = ceil(กว้างแผ่น ÷ 10 ซม.) · ยาว = สูงแผ่น · เข้ากองอลู → ค่าของ × กำไร ตามปกติ · หักกระจกส่วนที่ไม่ใช้
  //   คอมโพสิต / เกล็ด Z ยังเหมาแบบเดิม (ยังไม่มีทุนของจริงในไฟล์)
  const LOOK_LINE = { code: 'JR01994', price: 432, kg: 0, stockLen: 6.0, lookPanel: true };
  // รุ่นที่ "ขายเหมา" (R3.9 สำรอง / ขายตรง / ตู้ / ม่านซิป) ไม่เอาทุนมาคิดราคา → ของจริงในกองอลูจะเพิ่มแต่ทุน ขายไม่ขยับ
  //   (QA 30 ต.ค.69: aluwave/r39_* เลือกลูกฟูกแล้วราคาเท่าเดิม) → รุ่นพวกนี้ยังใช้บรรทัดเหมา 3,500/ตร.ม. เดิม
  const lookReal = !(prod.sellR39 || prod.sellDirect || prod.sellCabinet || prod.sellZip);
  const _spSel = (opt.addons || {}).solid_panel || {};
  const lookLow = lookReal && _spSel.type === 'look' && (+_spSel.h || 0) > 0
    ? { w: (+_spSel.w > 0 ? +_spSel.w : W), h: +_spSel.h } : null;
  // ── กระจกช่องแสงแยก (บานเปิดช่องแสงข้าง/ล่าง · เจ้าของ 13 พ.ย.69) ──
  //   prod.litGlass = สูตรพื้นที่ช่องแสง · prod.litGlassKey = คีย์ spec ที่เก็บชนิดกระจก ('' = ตามบาน)
  //   เลือกแล้ว → หักพื้นที่ช่องแสงออกจากกระจก/ลูกฟูกของบาน + คิดกระจกช่องแสงเป็นบรรทัดแยก · รับเฉพาะกระจกจริง (แผ่นแทนกระจกไม่รับ)
  const _litSel = prod.litGlass && prod.litGlassKey ? String((opt.spec || {})[prod.litGlassKey] || '') : '';
  const litGlassType = _litSel && _litSel !== glassType && !GLASS_EXTRA.includes(_litSel) && !isRoofSheetGlass(_litSel) ? _litSel : '';
  const litArea = litGlassType && prod.glass ? Math.max(0, Math.min(Number(val(prod.litGlass)) || 0, Number(val(prod.glass)) || 0)) : 0;
  const lookGlass = lookReal && glassType === 'แผ่นลูกฟูก' && prod.glass ? Math.max(0, (Number(val(prod.glass)) || 0) - litArea) : 0;
  const lookLines = [];
  if (lookLow) lookLines.push({ ...LOOK_LINE, name: 'ลูกฟูก2ทาง (ทึบล่าง)', seg: lookLow.h, count: Math.ceil(lookLow.w * 100 / 10 - 1e-9) });
  if (lookGlass > 0 && H > 0) lookLines.push({ ...LOOK_LINE, name: 'ลูกฟูก2ทาง (แทนกระจก)', seg: H, count: Math.ceil(lookGlass / (H * 0.1) - 1e-9) });
  // ── คาดตาราง = ของจริง (เจ้าของเคาะ 30 ต.ค.69 "ถอดจริง") — เส้นกลาง (รหัสกลาง 'เส้นกลาง' · ราคาตามสี JR01677-84) ติด 2 ฝั่ง (ใน/นอก)
  //   เดิมเหมา R3.9 ฿/ม. ตามสี (200–350) · จำนวนเส้นนอน/ตั้ง + ความยาว กรอกเหมือนเดิม · เส้นโค้งยังเหมา 3,000/เส้น (computeAddon grid)
  //   รุ่นขายเหมา (lookLump) คงเหมาเดิมทั้งหมด
  const _gA = (opt.addons || {}).grid || {};
  if (lookReal && ((_gA.nh | 0) > 0 || (_gA.nv | 0) > 0)) {
    const gh = +_gA.hLen > 0 ? +_gA.hLen : W, gv = +_gA.vLen > 0 ? +_gA.vLen : H;
    const GRID_LINE = { code: 'เส้นกลาง', priceCode: 'JR01679', price: 140, kg: 0, stockLen: 6.0, gridLine: true };
    if ((_gA.nh | 0) > 0 && gh > 0) lookLines.push({ ...GRID_LINE, name: 'เส้นคาดตาราง แนวนอน (2 ฝั่ง)', seg: gh, count: (_gA.nh | 0) * 2 });
    if ((_gA.nv | 0) > 0 && gv > 0) lookLines.push({ ...GRID_LINE, name: 'เส้นคาดตาราง แนวตั้ง (2 ฝั่ง)', seg: gv, count: (_gA.nv | 0) * 2 });
  }
  const ALU = [...((opt.aluLines && opt.aluLines.length) ? opt.aluLines : (prod.alu || [])), ...lookLines];
  const poolShare = new Map();
  if (prod.poolBars || prod.packBars) {
    const sum = new Map();
    for (const it of ALU) {
      const seg = typeof it.seg === 'number' ? it.seg : val(it.seg);
      const count = val(it.count);
      const key = (it.code && String(it.code).includes('?')) ? String(val(it.code) ?? '') : it.code;
      if (!key || !(seg > 0) || !(count > 0)) continue;
      const e = sum.get(key) || { len: 0, stock: Number(it.stockLen) || stockLen, lens: [] };
      e.len += seg * count;
      // it.lenTotal = บรรทัดเขียนเป็น "ความยาวรวมทุกท่อน" (วงกบ 3 ด้าน = W+2H · กรอบบาน = รอบบาน) ไม่ใช่ชิ้นเดียวยาว 7 ม.
      //   จัดลงเส้นจริง (packBars) ต้องแตกเป็น เต็มเส้น × n + เศษ ก่อน — ไม่งั้นท่อน 7 ม. ถูกนับ "เส้นของมันเอง" = 1 เส้น (ขาด)
      if (it.lenTotal) {
        let left = seg * count;
        while (left > e.stock + 1e-9) { e.lens.push(e.stock); left -= e.stock; }
        if (left > 1e-9) e.lens.push(left);
      } else for (let i = 0; i < Math.round(count); i++) e.lens.push(seg);
      sum.set(key, e);
    }
    for (const [key, e] of sum) {
      // packBars = จัดชิ้นลงเส้นจริง (ตรงใบตัด) · ไม่เปิด = รวมยาวหารเส้น (พฤติกรรมเดิม)
      const bars = prod.packBars ? packBars(e.lens, e.stock) : Math.ceil(e.len / e.stock - 1e-9);
      poolShare.set(key, { bars, len: e.len });
    }
  }

  // (1) อลู — bar-nesting × ราคาเส้น × mult  (+bake×kg ถ้าสีพิเศษ)
  // ราคาเส้นผูก "รหัส" (B####/F####) กับสต็อก: PB.ALUCODE[code] มาก่อน → PARTS(ชื่อ) → ราคาเดิมใน BOM
  // ไม่มีราคาสต็อก = ราคาเดิมเป๊ะ (behavior-preserving · verify 63/63 คงเดิม)
  for (const it of ALU) {
    const seg = typeof it.seg === 'number' ? it.seg : val(it.seg);
    const count = typeof it.count === 'number' ? it.count : val(it.count);
    // ราคาเส้น "ตามสี" (PB.ALUCOLOR) มาก่อน — ชีต "ราคาสี" มีคอลัมน์ เทาซาฮาร่า/ลายไม้สต็อค เป็นราคาเส้นสำเร็จ
    //   สูตรในชีตคิดทุนใช้คอลัมน์นั้นตรง ๆ (ไม่ใช่ ขาว + ค่าอบ×กก.) → เส้นที่คิดราคาสีแล้ว ห้ามบวกค่าอบซ้ำ
    //   เหลือแค่ สีอบพิเศษ/ลายไม้อบพิเศษ ที่ยังเป็น ขาว + เรต×กก. (+ค่าเปิดตู้อบ) ตามสูตรชีต
    // ALUCODE_ALIAS = รหัสในสูตรเขียนผิด → ชี้ไปรหัสที่ใช้จริง (ตอนนี้ว่าง — เจ้าของยืนยันว่าสูตรถูกแล้ว)
    // it.code เป็นข้อความ หรือสูตรก็ได้ (เลือกรหัสตามเงื่อนไข เช่น คิ้วกระจกเลือกตามความหนา)
    const rawCode = (it.code && String(it.code).includes('?')) ? String(val(it.code) ?? '') : it.code;
    const code = (rawCode && PB.ALUCODE_ALIAS && PB.ALUCODE_ALIAS[rawCode]) || rawCode;
    // it.stockLen = ความยาวเส้นเฉพาะบรรทัดนี้ (เช่น มือจับ X-J ขายเป็นท่อน 2.8 ม. ไม่ใช่ 6 ม.)
    const pool = poolShare.get(rawCode);
    // it.fracBars = นับ "ยาวที่ใช้ ÷ ความยาวเส้น" ตรง ๆ ไม่ปัด ไม่เผื่อเศษ (กรอบมุ้งผลิตเอง ชีตราคามุ้งคิดแบบนี้ · 6 พ.ย.69)
    const bars = it.fracBars && seg > 0 && count > 0
      ? seg * count / (Number(it.stockLen) || stockLen)
      : pool && pool.len > 0
      ? pool.bars * (seg * count) / pool.len
      : barsNeeded(seg, count, Number(it.stockLen) || stockLen, !!prod.aluWaste && !it.noWaste, !!it.alwaysWaste);
    if (bars <= 0) continue;
    // ALUCODE_NOCOLOR = เส้นสีเงิน/ผิวเดิม ไม่มีการอบสี → ราคาเดียวทุกสี ห้ามบวกค่าอบ
    //   (เจ้าของยืนยัน 8 ส.ค.69: F7994 ตบรางล้อ เป็นสีเงิน ใช้กับทุกสีราคาเดียว)
    const noColor = !!(code && (PB.ALUCODE_NOCOLOR || []).includes(code));
    // it.priceCode = ชีตคิดทุนคิดราคาบรรทัดนี้ด้วยรหัสอื่น (เช่น SlimLux ฝาปิดล่างใหญ่ ชีตรวมเป็น WM-K20 = ราคาตัวเล็ก)
    //   ใช้เฉพาะตอนหาราคา — รหัสบนบรรทัด/หักสต็อกยังเป็นรหัสจริง (18 ก.ย.69 ไฟล์เป็นตัวตั้ง)
    const pcode = (FILE_FIRST && it.priceCode) ? String(it.priceCode) : code;
    // ลำดับราคาเส้น: ① สีจริงจากสโตร์ (สโตร์เป็นตัวตั้ง — เจ้าของสั่ง 8 ส.ค.69)
    //                ② ตารางราคาสีในไฟล์  ③ ราคาขาว + ค่าอบ×กก. (ทางสุดท้าย)
    //   opt.stockColor = ชื่อสีในสโตร์ของสีที่ลูกค้าเลือก (แอปส่งมาให้ · "" = สีนั้นไม่มีในสโตร์)
    //   it.colorByBake = ชีตคิดสีเป็น "ราคาขาว + เรตสี × กก." เสมอ ไม่ดูตารางราคาสี/สโตร์ (ครอบวงกบบานเปิด ชีต C19 · 13 ต.ค.69) → ข้ามตารางสีทุกแหล่ง
    const sColor = (k) => (!noColor && !it.colorByBake && code && k && PB.ALUCOLOR_STOCK && PB.ALUCOLOR_STOCK[k]) ? PB.ALUCOLOR_STOCK[k][pcode] : null;
    // ราคาขาวของเส้นนี้ (หลังคูณ mult) — ใช้ตัดสินว่า "ราคาสี" ใช้ได้ไหม
    // it.filePrice = ราคาเฉพาะรุ่นที่ชีตคิดทุนรุ่นนั้นใช้ (ไม่ตรงราคากลางของรหัส) — ไฟล์เป็นตัวตั้ง 18 ก.ย.69
    //   เช่น SlimLux บังใบ 4 หุน สีขาว/เทา ชีตใช้ ราคาสี E191 (200) ส่วนบานเปิดใช้ D191 (170)
    // ── ราคาเส้นแบบใหม่: น้ำหนัก/เส้น × เรต(แบรนด์, สี) — เจ้าของสั่ง 8 ต.ค.69 "3 แบรนด์จบ" ──
    //   แก้ราคาที่ PB.ALU_BRAND ที่เดียว ไม่ต้องไล่แก้รายรหัสอีก (scripts/gen-alu-brand-table.mjs)
    //   ใช้เฉพาะรหัสที่รู้ทั้งแบรนด์และน้ำหนัก · brand=fixed (ซื้อเป็นเส้น) หรือยังไม่มีน้ำหนัก = เดินทางเดิมทุกอย่าง
    //   สีที่แบรนด์นั้นไม่มีขาย = ไม่มีเรต → ตกไปทาง "ขาว + ค่าอบสีพิเศษ" ตามเดิม (ถูกต้องตามที่เจ้าของอธิบาย)
    //   ⚠ ใช้ opt.colorKey ตรง ๆ ไม่ใช่ priceKey เพราะตลาด ดำ 203 ≠ อบขาว 188 (priceKey ยุบ ดำ→ขาว)
    const brandOn = PB.ALU_BRAND_ON !== false;
    //   PB.ALU_BRAND_ALT = เส้นที่สีบางสีต้องไปซื้อยี่ห้ออื่น (เส้นกลาง สีแอทแทค/มะฮอก/ไวท์โอ๊ค = ฟูจิ)
    //   1 ธ.ค.69 เจ้าของสั่ง "ดำต้องราคาเท่าขาว" → สีดำหาเรตด้วยชื่อ อบขาว (PB.BLACK_AS_WHITE = false = กลับไปใช้เรตดำจริง)
    const bColName0 = (PB.ALU_COLOR_NAME || {})[greyUp || (opt.colorKey === 'black' && PB.BLACK_AS_WHITE !== false) ? 'white' : (opt.colorKey || color)];
    const bAlt = brandOn && code && PB.ALU_BRAND_ALT ? (PB.ALU_BRAND_ALT[code] || {})[bColName0] : null;
    const bBrand0 = bAlt || (brandOn && code && PB.ALU_BRAND_OF ? PB.ALU_BRAND_OF[code] : null);
    //   PB.ALU_BRAND_FALLBACK = แบรนด์ที่ไม่มีสีนี้ทั้งแบรนด์ → โยนไปแบรนด์อื่น (ตลาด ลายไม้สักทอง → SMS · 12 ต.ค.69)
    const bFb = bBrand0 && bColName0 && PB.ALU_BRAND_FALLBACK ? (PB.ALU_BRAND_FALLBACK[bBrand0] || {})[bColName0] : null;
    const bBrand = bFb || bBrand0;
    const bRates = bBrand && PB.ALU_BRAND ? PB.ALU_BRAND[bBrand] : null;
    const bKg = brandOn && code && PB.ALU_KG ? Number(PB.ALU_KG[code]) || 0 : 0;
    const bColName = bColName0;
    const brandWhite = (bRates && bKg > 0 && bRates['อบขาว'] > 0) ? Math.round(bKg * bRates['อบขาว']) : 0;
    const brandColor = (!noColor && bRates && bKg > 0 && bColName && bRates[bColName] > 0) ? Math.round(bKg * bRates[bColName]) : 0;
    // สีที่แบรนด์นั้น "ไม่มีขาย" (รู้แบรนด์+น้ำหนัก แต่ตารางไม่มีเรตสีนี้) = ต้องซื้อเส้นขาวมาอบเอง
    //   → ห้ามหยิบราคาสีจากไฟล์/ตารางเดิม/สโตร์มาใช้ ให้ตกไปทาง "ราคาขาว + ค่าอบสี (+ค่าเปิดตู้อบ)"
    //   เจ้าของสั่ง 9 ต.ค.69 "ถ้าใช้กล่องดังกล่าวในสีพิเศษ ให้ตีว่าเป็นคิดอบสีเฉพาะกล่องที่ไม่มี"
    //   เคสจริง: ตัว Z / กล่องไซส์นอกลิสต์ (แบรนด์ตลาด) สั่งสีลายไม้·Aztec·มะฮอก·ไวท์โอ๊ค — ตลาดไม่ขายสีพวกนี้
    const brandNoColor = !noColor && !!bRates && bKg > 0 && !!bColName && !(bRates[bColName] > 0);

    const fixP = (FILE_FIRST && it.filePrice != null) ? Number(typeof it.filePrice === 'string' ? val(it.filePrice) : it.filePrice) : NaN;
    const basePrice = (FILE_FIRST && it.priceLocked && Number(it.price) > 0) ? Number(it.price) : fixP > 0 ? fixP
      : brandWhite > 0 ? brandWhite
      : (pcode && PB.ALUCODE && PB.ALUCODE[pcode] > 0) ? PB.ALUCODE[pcode] : pPrice(it.name, it.price);
    const baseFromStock = !!(code && PB.ALUCODE_FROM_STOCK && PB.ALUCODE_FROM_STOCK[code] && PB.ALUCODE[code] > 0);
    const whiteStock = sColor('อบขาว');
    const whiteRef = whiteStock > 0 ? whiteStock : (Number(basePrice) || 0) * (baseFromStock ? 1 : mult);
    // ราคาสี (ที่ไม่ใช่ขาว) ต้อง "แพงกว่าขาว" ถึงจะใช้ ไม่งั้นข้ามไปแหล่งถัดไป (เจ้าของ 11 ก.ย.69 ลำดับราคาสี)
    //   เคสจริง: ไฟล์ F7855 ลายไม้ 1,190 < ขาว 1,300 · สโตร์ตั้งราคาสีเท่าขาวไว้หลายแถว
    const isWhite = priceColor === 'white';
    const okColor = (p, m) => p > 0 && (isWhite || p * m > whiteRef + 0.5);
    const stockColorPrice0 = sColor(priceStock);
    const stockColorPrice = okColor(stockColorPrice0, 1) ? stockColorPrice0 : null;
    // ② ราคาแยก "สีจริง" จากไฟล์ถอดทุน (ALUCOLOR_KEY[คีย์สี][รหัส]) — ชีตราคาสี v20.1 (อัปเดต 11 ก.ย.69 · เดิม v9)
    //    ไฟล์แยก 6 สีจริง (เทาซาฮาร่า/ดำซาฮาร่า/แอทแทคเกรย์/ลายไม้สักทอง/มะฮอกกานี/ไวท์โอ๊ค)
    //    ละเอียดกว่าตารางเดิมที่แยกแค่ "หมวดค่าอบ" → ลายไม้ 3 สี เคยใช้ราคาเดียวกันหมด
    const fileColorPrice0 = (!noColor && !it.colorByBake && code && priceKey && PB.ALUCOLOR_KEY && PB.ALUCOLOR_KEY[priceKey])
      ? (fixP > 0 ? null : PB.ALUCOLOR_KEY[priceKey][pcode]) : null;   // ราคาเฉพาะรุ่น (filePrice) = ราคาสุดท้ายแล้ว
    const fileColorPrice = okColor(fileColorPrice0, mult) ? fileColorPrice0 : null;
    const legacyColorPrice = (!noColor && !it.colorByBake && code && PB.ALUCOLOR && PB.ALUCOLOR[priceColor] && !(fixP > 0)) ? PB.ALUCOLOR[priceColor][pcode] : null;
    // 18 ก.ย.69 ไฟล์มาก่อน: ราคาสีในไฟล์ → ตารางสีเดิม → สโตร์ (สโตร์เติมเฉพาะสีที่ไฟล์ไม่มี)
    const legacyOk = okColor(legacyColorPrice, mult) ? legacyColorPrice : null;
    const colorPrice = brandColor > 0 ? brandColor : brandNoColor ? null : FILE_FIRST
      ? (fileColorPrice > 0 ? fileColorPrice : legacyOk > 0 ? legacyOk : stockColorPrice > 0 ? stockColorPrice : null)
      : (stockColorPrice > 0 ? stockColorPrice : fileColorPrice > 0 ? fileColorPrice : legacyOk);
    const colorFromStock = colorPrice > 0 && colorPrice === stockColorPrice && !(FILE_FIRST && (fileColorPrice > 0 || legacyOk > 0));
    // กล่อง/ฉาก — ไฟล์มาก่อน: มีราคาในสูตร (พอร์ตจากชีตคิดทุน) = ราคาสูตร × ตัวคูณสีในไฟล์ ไม่ให้สโตร์ทับ
    let bxp;
    if (FILE_FIRST && Number(basePrice) > 0) { boxColorDone = false; bxp = null; }   // ต้องรีเซ็ต ไม่งั้นค้างค่าบรรทัดก่อน
    else bxp = boxPrice(it);   // กล่อง/ฉาก ผูกด้วยชื่อ+ขนาด+สี (สโตร์เป็นตัวตั้ง)
    // สีตามชีตรุ่นนั้น (prod.boxCF / it.cf) — ใช้เมื่อไม่มีราคาสโตร์และไม่มีราคาสี (ติดตาย: สโตร์กล่อง 1.6×3 ราคา 0 · 9014 ไม่มีในสโตร์)
    // กล่อง/ฉากที่ระบบเรตแบรนด์ไม่ครอบ (ไม่มีรหัส / แบรนด์ fixed) และไฟล์ไม่มีราคาสี → สีตาม กก. (boxColour · 15 ต.ค.69)
    const colorInSkip = !!it.colorIn && (isWhite || !!it.colorInAlways || !!prod.colorInAlways);
    const bcA = (!(colorPrice > 0) && !(bRates && bKg > 0) && !noColor && !colorInSkip && (it.box || it.cf)
      && !(bxp != null && boxColorDone)) ? boxColour(it, 'เส้น') : null;
    const bcOn = !!(bcA && !bcA.cf);
    const kgA = bcOn ? (kgForBake(it, code, Number(it.stockLen) || stockLen) || bcA.kg) : 0;
    const cfPrice = (!bcOn && bxp == null && !(colorPrice > 0) && !brandNoColor && formulaCF(it) !== 1)
      ? Math.round((Number(basePrice) || 0) * formulaCF(it)) : null;
    const price = bxp != null ? bxp + (bcOn && !bcA.bake ? round2(kgA * (bcA.perKg + (boxFromMill ? bcA.millGap : 0))) : 0)
      : colorPrice > 0 ? colorPrice
      : cfPrice != null ? cfPrice
      : bcOn && bcA.perKg ? round2((Number(basePrice) || 0) + kgA * bcA.perKg)
      : basePrice;
    // ⚠ ห้ามคูณ mult ทับ "ราคาที่มาจากสโตร์" — สโตร์คิด ราคา/เส้น = น้ำหนัก × เรตต่อโล ปัจจุบัน ให้แล้ว
    //   mult (= เรตต่อโลปัจจุบัน ÷ เรตตั้งต้น) มีไว้ขยับ "ราคาฝังในไฟล์" ที่ยังผูกสโตร์ไม่ได้เท่านั้น
    //   ถ้าคูณทั้งคู่ = ขึ้นเรตต่อโล 7% แล้วราคาเด้ง 14% (คิดซ้ำสองต่อ)
    const fromStock = !!(bxp != null || colorFromStock
      || (!(colorPrice > 0) && code && PB.ALUCODE_FROM_STOCK && PB.ALUCODE_FROM_STOCK[code] && PB.ALUCODE[code] > 0));
    // เรตแบรนด์เป็นราคา ณ ปัจจุบันอยู่แล้ว → ห้ามคูณ mult ซ้ำ (เหมือนราคาที่มาจากสโตร์)
    const m = (fromStock || brandColor > 0 || brandWhite > 0) ? 1 : mult;
    // เส้นที่ราคาออกมาเป็น 0 (สโตร์ยังไม่ตั้งราคา + สูตรไม่มีราคาสำรอง) → เตือนบนหน้าจอ
    //   ไม่งั้นค่าของหายเงียบ ๆ เหมือนเคสอุปกรณ์ (เจ้าของเจอมาแล้ว)
    if (!(price > 0)) noteMissing({ sku: code || it.box || it.name, name: it.name, price: 0 }, bars);
    const amount = bars * price * m;
    aluCost += amount;
    // เส้นที่ราคารวมสีแล้ว หรือเป็นเส้นสีเงินไม่อบสี → ไม่เข้ากองคิดค่าอบ
    const kgBar = kgOfLine(it, code, Number(it.stockLen) || stockLen);
    // it.colorIn = ราคาไฟล์ "รวมสีแล้ว" → ไม่อบซ้ำ — แต่ใช้ได้เฉพาะสีที่ไฟล์มีราคาสีให้ (หรือสีขาว/ดำ)
    //   สีที่ไฟล์ไม่มีราคา (สีอบพิเศษ/ลายไม้อบพิเศษ) = ต้องซื้อเส้นขาวมาอบเอง → เข้ากองค่าอบตามกฎ "เส้นไม่มีสีสต็อก คิดอบสีพิเศษ"
    //   เดิมข้ามทุกสี = คิดสีฟรี (เจอ 12 ต.ค.69: SMS ขวาง B20054 + Velora ลูกฟูก ตอนสีพิเศษ คิดราคาขาวไม่มีค่าอบ)
    //   colorInAlways (ต่อเส้น/ทั้งรุ่น) = ไม่อบตามสีงานทุกสี: ไส้เสาบาน (อยู่ข้างใน) · Velora ออโต้ (ราคารวมค่าอบแล้ว) · ครอบวงกบไม้ (กล่องเลือกได้แค่ ดำ/อบขาว)
    if (bcOn) {
      if (bcA.bake) { const kb = bars * kgA; aluKg += kb; if (bcA.noStock) aluKgNoStockColor += kb; }
    } else if (!(colorPrice > 0) && cfPrice == null && !boxColorDone && !noColor && !colorInSkip) {
      const kgBake = bars * kgForBake(it, code, Number(it.stockLen) || stockLen);
      aluKg += kgBake;
      if (brandNoColor) aluKgNoStockColor += kgBake;   // แบรนด์นี้ไม่มีสีนี้ขาย → อบเอง
    }
    // น้ำหนักจริงของท่อนที่ตัด (ไว้เลือกมอเตอร์ตามน้ำหนักบาน)
    const barLen = Number(it.stockLen) || stockLen;
    const kgPerM = kgBar > 0 && barLen > 0 ? (kgBar / barLen) : 0;
    const kgLine = kgPerM * seg * count;
    // it.fixed = โครงที่อยู่กับที่ (คาน/เสารับราง/ฉากปิดราง) — ไม่ใช่น้ำหนักที่ล้อ/มอเตอร์ต้องลาก
    //   ชีตคิดทุนก็ไม่นับรวมใน "น้ำหนักบาน" เหมือนกัน (เช่น บานเลื่อนรางบน = กรอบบาน+เสากุญแจ+กระจก)
    if (it.fixed) { /* ข้าม — ไม่เข้าน้ำหนักบาน */ }
    else if (kgPerM > 0) aluKgReal += kgLine; else if (seg * count > 0) kgMissing.push(it.name);
    aluBarsAll += bars;   // นับทุกเส้น (รวมเส้นที่ราคารวมสีมาแล้ว) — ใช้ตัดสินค่าเปิดตู้อบ
    // code/kg ติดมากับบรรทัดด้วย — หน้าเทียบ "คิดราคา ↔ ใบตัด" ใช้จับคู่รหัส + คิด ฿/กก. (ไม่กระทบตัวเลขใด ๆ)
    // เวฟ 7: พ่วงรหัสสโตร์ให้บรรทัดเส้นอลูด้วย — เส้นที่ผูกด้วย "ชนิด|ขนาด" (กล่อง/ฉาก/แซด)
    //   จะได้ไม่หลุดรหัสเวลาย้ายบรรทัดจากของสิ้นเปลืองมาอยู่กองเส้นอลู · การจับคู่ยังใช้ code เหมือนเดิม
    lines.push({ cat: 'alu', name: it.name + (colorPrice > 0 || cfPrice != null || (bcOn && bcA.perKg) ? ' (' + colorDisp + ')' : ''), code: code || '', sku: skuOf(it) || '', kg: kgBar || 0, kgLine: round2(kgLine),
      ...(bcOn ? { boxColour: { kg: kgA, perKg: bcA.perKg || 0, bake: !!bcA.bake, brand: bcA.brand || '' } } : bcA && bcA.cf && cfPrice != null ? { boxColour: { cf: formulaCF(it) } } : {}),
      qty: bars, unit: 'เส้น', unitPrice: round2(price * m), amount: round2(amount),
      // ความยาวที่ต้องตัดจริง + จำนวนชิ้น — หน้าเทียบ "คิดราคา ↔ ใบตัด" ใช้ตัวนี้เทียบ
      //   (เทียบ "จำนวนเส้น" ตรง ๆ ไม่ได้แล้ว: คิดราคานับแบบไฟล์ ÷6.4+เศษ · ใบตัดนับเส้นเต็ม)
      lenM: round2(seg * count), pieces: count, orderOnly: !!it.orderOnly,
      // ไฟล์ถอดทุนเขียนบางบรรทัดเป็น "จำนวนเส้นเต็ม" ไม่ใช่จำนวนชิ้น (seg = ความยาวเส้นพอดี)
      //   บรรทัดพวกนี้เอาไปเทียบ "ชิ้น" กับใบตัดไม่ได้ — หน้าเทียบจะขึ้นว่า 'นับคนละหน่วย'
      //   it.lenTotal = ไฟล์เขียนบรรทัดนี้เป็น "ความยาวรวมทุกท่อน" (เช่น วงกบ 3 ด้าน = W+2H) count = 1
      //     ใบตัดแตกเป็นหลายท่อน → เทียบ "ชิ้น" ไม่ได้ ต้องเทียบจำนวนเส้น (เงินเท่ากัน)
      barCounted: Math.abs(seg - stockLen) < 1e-9 || !!it.lenTotal,
      // วิธีนับเส้นของบรรทัดนี้ — เจ้าของ 14 ต.ค.69 "เอาแบบไม่ซ่อน เขียนให้รู้ จะได้ตรวจได้" (หน้าตรวจราคาเอาไปเขียนสูตรโชว์)
      //   seg = ยาวต่อชิ้น (ม.) · pieces = จำนวนชิ้น · stock = ยาวเส้นที่ซื้อ · mode: waste = ÷เส้น×1.3 · full = จัดชิ้นลงเส้นเต็ม · exact = ตัดพอดีเต็มเส้น ไม่เผื่อ · pool = รวมทุกบรรทัดรหัสเดียวกันแล้วแบ่ง
      count: { seg: round2(seg), pieces: count, stock: Number(it.stockLen) || stockLen,
        mode: pool && pool.len > 0 ? 'pool' : (!!prod.aluWaste && !it.noWaste) ? ((!it.alwaysWaste && Math.abs(seg - (Number(it.stockLen) || stockLen)) < 1e-9) ? 'exact' : 'waste') : 'full',
        waste: WASTE_FACTOR },
      // กล่อง/ฉากเมืองทอง: ราคาคิดสีมาในตัวแล้ว → ไม่เข้ากองค่าอบ (น้ำหนักยังมีไว้ชั่งบาน)
      ...(it.box ? { box: boxOf(it) } : {}),
      ...(kgBar > 0 && !(kgForBake(it, code, Number(it.stockLen) || stockLen) > 0) ? { kgBox: true } : {}) });
  }
  // (2) กระจก = พื้นที่กระจก × ฿/ตร.ม.
  //   #1 (เจ้าของ 17ก.ค.69): เลือก "แผ่นคอมโพสิต/ลูกฟูก แทนกระจก" → ไม่คิดกระจก · คิดแผ่นแบบ sell-based (เท่า solid_panel 3300/3500)
  let glassCost = 0, glassArea = 0, panelSell = 0;
  //   เกล็ด Z แทนกระจก (21ก.ค.69): ราคาตามขนาด+สีอลูหลัก (zRate) · sell-based เหมือนแผ่นคอมโพสิต · ไม่คิดกระจก
  const zGlassSize = glassType === 'เกล็ด Z 1"' ? '1' : glassType === 'เกล็ด Z 1.6"' ? '1.6' : null;
  const isPanelGlass = glassType === 'แผ่นคอมโพสิต' || glassType === 'แผ่นลูกฟูก' || !!zGlassSize;
  // แผ่นหลังคาแทนกระจก (เจ้าของ 3 ธ.ค.69) — คิดเป็น "ทุน" แทนค่ากระจก: พื้นที่ × ราคาแผ่น/ตร.ม. จากตารางแผ่นหลังคา (รวมเผื่อเศษ 20%) แล้วเข้าสูตรกำไรตามปกติ
  const isRoofSheet = isRoofSheetGlass(glassType);
  if (prod.glass) {
    glassArea = Math.max(0, val(prod.glass) - litArea);   // ช่องแสงที่เลือกกระจกแยก คิดข้างล่าง (13 พ.ย.69)
    // ทึบล่างลูกฟูก (ของจริง) แทนกระจกช่วงล่าง → หักพื้นที่กระจกส่วนนั้นออก (29 ต.ค.69)
    if (lookLow && !isPanelGlass) glassArea = Math.max(0, glassArea - lookLow.w * lookLow.h);
    if (isPanelGlass) {
      //   13 ต.ค.69 (Excel/R3.9): คอมโพสิต 3,300 · เกล็ด Z ตามสี — เหมาราคาขาย
      //   29 ต.ค.69: แผ่นลูกฟูก = เส้นจริงในกองอลู (lookLines) → ไม่เหมาแล้ว (panelSell 0)
      const rate = glassType === 'แผ่นลูกฟูก' ? (lookReal ? 0 : 3500 + corrugatedFinRate(color, opt.colorKey)) : zGlassSize ? zRate(zGlassSize, color) : 3300;
      panelSell = round2(glassArea * rate);   // บวกเข้ายอดขายทีหลัง (sell-based) · ไม่คิดกระจก (glassCost=0)
      // ไม่ push บรรทัดกระจก — คำอธิบายไปอยู่ที่ "รายละเอียดงาน" (glassLine) · ราคาแฝงในราคาสินค้า (เหมือนกระจก)
    } else {
      // glassType อาจเป็น "ชื่อโชว์" ตามลิสต์เจ้าของ (4 พ.ย.69) → แปลงเป็นคีย์ราคาก่อน (คีย์เดิมผ่านตรง)
      const gp = isRoofSheet ? roofSheetCostPerSqm(PB, glassType) : (PB.GLASS[glassPriceKey(glassType)] ?? 0);
      // กระจกที่ไฟล์ถอดทุนล่าสุดไม่มีแล้ว (ใบเสนอเก่าเลือกไว้) → เตือน ไม่ใช่คิดเป็น 0 เงียบ ๆ
      if (!(gp > 0) && glassArea > 0) hwMissing.push({ sku: '', name: isRoofSheet ? `${glassDisplayName(glassType)} ยังไม่มีราคาในตารางแผ่นหลังคา — เลือกแผ่น/กระจกใหม่` : `กระจก "${glassType}" ไม่มีในไฟล์ถอดทุนล่าสุดแล้ว — เลือกกระจกใหม่` });
      glassCost = glassArea * gp;
      // prod.glassRound = ชีตคิดทุนปัดค่ากระจกเป็นบาทเต็ม ROUND(พื้นที่×ราคา,0) (เช่น เปิดดัดโค้ง D15) — 18 ก.ย.69 ตามไฟล์
      if (prod.glassRound) glassCost = Math.round(glassCost);
      lines.push({ cat: 'glass', name: isRoofSheet ? glassDisplayName(glassType) + ' แทนกระจก (รวมเผื่อเศษแผ่น 20%)' : 'กระจก ' + glassType, ...(isRoofSheet ? { roofSheet: true } : {}), qty: round2(glassArea), unit: 'ตร.ม.', unitPrice: gp, amount: round2(glassCost) });
    }
    if (litArea > 0) {
      const lgp = PB.GLASS[glassPriceKey(litGlassType)] ?? 0;
      if (!(lgp > 0)) hwMissing.push({ sku: '', name: `กระจกช่องแสง "${litGlassType}" ไม่มีในไฟล์ถอดทุนล่าสุดแล้ว — เลือกกระจกใหม่` });
      let lc = litArea * lgp;
      if (prod.glassRound) lc = Math.round(lc);
      glassCost += lc;
      lines.push({ cat: 'glass', name: 'กระจกช่องแสง ' + litGlassType, litType: litGlassType, qty: round2(litArea), unit: 'ตร.ม.', unitPrice: lgp, amount: round2(lc) });
    }
  }

  // (3) อุปกรณ์ + วัสดุสิ้นเปลือง (คงที่)
  //   opt.hardwareLines = รายการอุปกรณ์ "จากใบตัด" (ชื่อ/รหัสสโตร์/จำนวน ตรงกับที่ช่างเบิกจริง)
  //     ส่งมาเมื่อไร → ใช้แทน prod.hardware+prod.consum ทั้งชุด (กันคิดซ้ำ)
  //     ราคา: รหัสในสโตร์ก่อน (PB.SKUPRICE) → ราคาสำรองที่ส่งมากับบรรทัด
  //     เจ้าของสั่ง 19 ส.ค.69: อุปกรณ์ในใบตัด 15 บรรทัด ต้องเข้า "ค่าของ" ในคิดราคาด้วย
  const rawHwLines = (Array.isArray(opt.hardwareLines) && opt.hardwareLines.length) ? opt.hardwareLines : null;
  // ราคาต่อบรรทัด: รหัสสโตร์ก่อน (÷ per ถ้าสโตร์ขายเป็นแพ็ค) → ราคาสำรองที่ส่งมากับบรรทัด
  //   PB.HWPRICE = ราคาสำรองจากไฟล์ถอดทุน (ชีต "คิดทุน …") สำหรับรหัสที่สโตร์ยังไม่ตั้งราคา
  //   ราคาสโตร์ชนะเสมอ — พอเจ้าของตั้งราคาในสโตร์ ระบบสลับไปใช้ของสโตร์เอง
  const hwPrice = (it) => {
    const sku = String(it.sku || '').toUpperCase();
    const fp = filePrice(sku);   // 18 ก.ย.69 ไฟล์มาก่อน (ราคาไฟล์ = ต่อหน่วยย่อยอยู่แล้ว ไม่หาร per)
    if (fp !== undefined) return fp;
    if (sku && PB.SKUPRICE && PB.SKUPRICE[sku] > 0) return PB.SKUPRICE[sku] / (Number(it.per) || 1);
    if (sku && PB.HWPRICE && PB.HWPRICE[sku] > 0) return PB.HWPRICE[sku];
    return Number(it.price) || 0;
  };
  const hwFromFile = (it) => {
    const sku = String(it.sku || '').toUpperCase();
    if (filePrice(sku) !== undefined) return true;
    return !!(sku && !(PB.SKUPRICE && PB.SKUPRICE[sku] > 0) && PB.HWPRICE && PB.HWPRICE[sku] > 0);
  };
  // ⚠ กันคิดต่ำกว่าจริงเงียบ ๆ — รหัสไหนยังไม่ตั้งราคาในสโตร์ ค่าของบรรทัดนั้นจะเป็น 0
  //   ถ้ามีแม้แต่ตัวเดียว → ไม่ใช้รายการจากใบตัดทั้งชุด กลับไปใช้ราคาเดิมในสูตร (ราคาไม่ตก)
  //   แล้วรายงาน hwMissing ให้หน้าจอเตือนว่าต้องไปตั้งราคารหัสไหนบ้าง
  // ราคาตามสูตรของรุ่น (ราคาตั้ง → PARTS override → ตารางกลาง PB.ref → ตัวคูณอลู)
  const formulaHwPrice = (it) => {
    let price = pPrice(it.name, typeof it.price === 'number' ? it.price : val(it.price));
    if (it.ref) { const rp = refPrice(PB, it.ref); if (rp != null) price = rp; }
    if (it.mult) price *= mult;
    return price;
  };
  // ของสั่งตามงานในใบตัด (noStock + ไม่มีรหัสสโตร์ เช่น มอเตอร์/รีโมท ประตูรั้ว) ไม่มีราคาสโตร์โดยธรรมชาติ
  //   ราคาอยู่ในสูตรของรุ่น (orderOnly บรรทัดชื่อเดียวกัน) → ดึงจากตรงนั้น ไม่นับเป็น "ขาดราคา"
  //   ⚠ เดิมนับเป็นขาดราคา → engine ถอยไปสูตรเก่าทั้งชุดตลอด = ประตูรั้วไม่เคยใช้ใบตัดจริงเลย (verify-gate ⑦ จับได้ 3 ก.ย.69)
  const orderOnlyFormula = (it) => (it.noStock && !it.sku) ? (prod.hardware || []).find((h) => h.orderOnly && h.name === it.name) : null;
  const cutHwPrice = (it) => { const f = orderOnlyFormula(it); return f ? formulaHwPrice(f) : hwPrice(it); };
  for (const it of (rawHwLines || [])) {
    // ไฟล์ตั้ง 0 ("ยังไม่คิดเงิน") = มีราคาแล้ว ไม่ใช่ขาดราคา — เดิมนับเป็นขาด แล้วถอยไปสูตรเก่าทั้งชุด
    //   (เจอจริง: SMS/ยูโร JR00589 ยางรูน้ำลง ไฟล์ 0 → ทั้งชุดอุปกรณ์ไม่ตรงชีต)
    if ((Number(it.qty) || 0) > 0 && !(cutHwPrice(it) > 0) && filePrice(String(it.sku || '').toUpperCase()) !== 0) hwMissing.push({ sku: String(it.sku || ''), name: it.name });
  }
  const hwLines = rawHwLines && !hwMissing.length ? rawHwLines : null;
  let hwCost = 0;
  // มอเตอร์ที่ฝังอยู่ในสูตรบาน (ประตูรั้ว 1 ตัวในชุด · ระแนงหมุน) — ขายฟิกตามชีตราคาออโต้
  //   เจ้าของเคาะ 5 ก.ย.69 "ตัวแรกให้ขาย 25,000 ฟิก · ระแนงหมุน 12,000"
  //   ทำแบบเดียวกับมอเตอร์ที่เป็นออปชั่น: ทุนยังเข้าทุนรวม แต่ไม่เข้าฐานคิดกำไร
  let bomFixSell = 0, bomFixCost = 0;
  for (const it of (hwLines || [])) {
    const count = Number(it.qty) || 0;
    if (count <= 0) continue;
    const price = cutHwPrice(it);
    const amount = count * price;
    // มอเตอร์/รีโมทประตูรั้วที่มาจากใบตัด (ของสั่งตามงาน) — ขายฟิกตามชีตราคาออโต้ เหมือนบรรทัดในสูตรของรุ่น (motorSellKey / fixFree)
    //   26 พ.ย.69 (ไฟล์ #39 #42): มอเตอร์ 25,000 ฟิก นอกฐานกำไร · รีโมทแถม 1 ตัว ตัวที่ 2+ ตัวละ 1,000 — เดิมทางใบตัดเอาทุนมอเตอร์ไปผ่านกำไรของงาน
    const fxF = orderOnlyFormula(it);
    const fxSell = fxF && fxF.motorSellKey ? motorFixSell(PB, fxF.motorSellKey, 0) : 0;
    if (fxSell > 0) {
      const sellQty = Math.max(0, count - (Number(fxF.fixFree) || 0));
      bomFixSell += fxSell * sellQty; bomFixCost += amount;
      lines.push({ cat: 'hardware', name: it.name + (fxF.fixFree ? ' (แถม ' + fxF.fixFree + ')' : ''), sku: String(it.sku || '').toUpperCase(), qty: round2(count), unit: it.unit || 'ชิ้น',
        unitPrice: round2(price), amount: round2(amount), cost: round2(amount), sellFixed: round2(fxSell * sellQty), fixedSell: true, orderOnly: true });
      continue;
    }
    hwCost += amount;
    lines.push({ cat: 'hardware', name: it.name, sku: String(it.sku || '').toUpperCase(),
      qty: round2(count), unit: it.unit || 'ชิ้น', unitPrice: round2(price), amount: round2(amount),
      fromFile: hwFromFile(it), orderOnly: !!orderOnlyFormula(it) });
  }
  // โหมดใบตัด: ของสั่งตามงาน (orderOnly) ที่ใบตัดไม่มีแถวชื่อเดียวกัน ต้องยังคิดเงินตามสูตร (กฎเจ้าของ 2 ก.ย.69
  //   "ไม่มีในไฟล์ตัดประกอบ มีในคิดราคา = ก็ขึ้น") — เช่น เหล็กยัดเสา 4"×4" ประตูรั้ว · ที่ชื่อตรงกับใบตัดคิดไปแล้วข้างบน
  const hwFormulaSrc = hwLines
    ? (prod.hardware || []).filter((h) => h.orderOnly && !hwLines.some((c) => c.name === h.name))
    : (prod.hardware || []);
  for (const it of hwFormulaSrc) {
    const count = val(it.count);
    if (count <= 0) continue;
    let price = formulaHwPrice(it);   // ราคาตั้ง (สูตร/PARTS override) → ตารางกลาง PB.ref → ตัวคูณอลู (mult)
    const hwSku = skuOf(it);
    // per = สโตร์ตั้งราคาเป็นแพ็ค แต่สูตรนับเป็นหน่วยย่อย (เช่น สักหลาดม้วนละ 250 ม.)
    const hfp = it.priceLocked ? undefined : filePrice(hwSku);   // ราคาที่แอดมินแก้เอง (line override) ชนะราคาไฟล์
    // กล่อง/ฉาก (เฟรมบานเกล็ด ฯลฯ) → ราคาขาว + สีตาม กก. · ไม่รู้น้ำหนัก = ตัวคูณเดิม (ดู boxColour)
    const bcH = hfp === undefined ? boxColour(it, it.unit) : null;
    const cfH = bcH ? (bcH.cf ? boxCF(it) : 1) : formulaCF(it);
    let bcHon = !!(bcH && !bcH.cf), millH = false;
    if (hfp !== undefined) price = hfp;   // 18 ก.ย.69 ไฟล์มาก่อน: ราคา ERP / ราคาเฉพาะรุ่นในชีตคิดทุน
    else if (FILE_FIRST && price > 0) {
      // ราคาในสูตร = พอร์ตมาจากชีตคิดทุน → ใช้ตามไฟล์ ไม่ให้สโตร์ทับ
      if (cfH !== 1) price = round2(price * cfH);
    } else {
      const spRaw = skuPrice(hwSku);
      const sp = spRaw != null ? spRaw / (Number(it.per) || 1) : boxPrice(it);
      if (spRaw == null && sp != null && boxColorDone) bcHon = false;   // สโตร์มีราคาสีนั้นจริง = รวมสีแล้ว
      millH = spRaw == null && sp != null && boxFromMill;
      if (sp != null) price = sp;   // ไฟล์ไม่มีราคา → สโตร์เติม
      else if (cfH !== 1) price = round2(price * cfH);
    }
    if (bcHon && price > 0) {
      if (!bcH.bake) price = round2(price + bcH.kg * (bcH.perKg + (millH ? bcH.millGap : 0)));
      else if (bcH.bake) { const kb = count * bcH.kg; aluKg += kb; if (bcH.noStock) aluKgNoStockColor += kb; }
    }
    noteMissing({ ...it, sku: hwSku }, count);
    // ราคาออกมา 0 ทั้งที่ไม่ได้ตั้งใจ (ตารางราคากลางยังว่าง) → ต้องเตือน ไม่ใช่คิดเป็นศูนย์เงียบ ๆ
    if (!(price > 0) && hfp !== 0 && !it.orderOnly && !it.labor) noteMissing({ sku: hwSku || it.ref || it.name, name: it.name, price: 0 }, count);
    const amount = count * price;
    // มอเตอร์ขายฟิก: ทุนไม่เข้า hwCost (= ไม่เข้าฐานคิดกำไร) แต่ไปเข้าทุนรวมทางช่อง fixedSellCost
    //   it.fixFree = จำนวนที่แถม (ไม่คิดเงินขาย แต่ทุนยังเข้าทุนรวม) — รีโมทประตูรั้ว แถม 1 ตัว ตัวที่ 2 ขึ้นไปตัวละ 1,000 (ไฟล์ 26 พ.ย.69 #42)
    const mSell = it.motorSellKey ? motorFixSell(PB, it.motorSellKey, 0) : 0;
    if (mSell > 0 && count > 0) {
      const sellQty = Math.max(0, count - (Number(it.fixFree) || 0));
      bomFixSell += mSell * sellQty; bomFixCost += amount;
      lines.push({ cat: 'hardware', name: it.name + (it.fixFree ? ' (แถม ' + it.fixFree + ')' : ''), sku: hwSku, qty: round2(count), unit: it.unit || 'ชิ้น', unitPrice: price, amount: round2(amount), cost: round2(amount), sellFixed: round2(mSell * sellQty), fixedSell: true, orderOnly: !!it.orderOnly });
      continue;
    }
    hwCost += amount;
    lines.push({ cat: 'hardware', name: it.name, sku: hwSku, qty: round2(count), unit: it.unit || 'ชิ้น', unitPrice: price, amount: round2(amount), orderOnly: !!it.orderOnly,
      ...(bcHon ? { boxColour: { kg: bcH.kg, perKg: bcH.perKg || 0, bake: !!bcH.bake, brand: bcH.brand || '' } } : bcH && bcH.cf && cfH !== 1 ? { boxColour: { cf: cfH } } : {}) });
  }
  let consumCost = 0;
  // altCost = ทุนของบรรทัด it.alt — ก้อนที่ชีตขายด้วยกำไรคนละ % กับค่าของหลัก (อลูทึบ: เส้นคาด+ค่าแปะ กำไร 50% · prod.altSell)
  // ovenLine = ค่าเปิดตู้อบที่สูตรรุ่นนั้นคิดเอง (it.oven) — รุ่นที่ไม่มีเส้นในกองอลูให้เอนจินตัดสิน (อลูทึบ B21)
  let altCost = 0, ovenLine = 0;
  const sheetNoKg = [];   // ของที่ยังไม่รู้น้ำหนัก (ไฟล์มีแต่ราคา ไม่มี กก.)
  let boxKgAll = 0, boxKgMoving = 0;   // น้ำหนักโครงกล่อง/ฉาก/แซด/เหล็ก (แยกส่วนที่เคลื่อนที่)
  // opt.consumLines = แผ่นมุง/เหล็ก/ราง ที่ผู้เรียกคิดมาจากใบตัดแล้ว (หลังคาหลายด้าน) — ทับ prod.consum
  const CONSUM = (opt.consumLines && opt.consumLines.length) ? opt.consumLines : (hwLines ? [] : prod.consum || []);
  // หลังคากระจก เลือกชนิดกระจกเอง (26 พ.ย.69) — '' = กระจกมาตรฐานของวัสดุมุง (ราคาเดิมจากตารางหลังคา)
  const roofGlassSel = roofGlassChoice(material, opt.spec);
  let roofGlassWarned = false;
  for (const it of CONSUM) {
    const count = typeof it.count === 'number' ? it.count : val(it.count);
    if (count <= 0) continue;
    // บรรทัดแผ่นกระจกของหลังคา (ref ROOFMAT.กระจก …) + เลือกกระจกเอง → ใช้ราคา/ชื่อ/รหัสของกระจกตัวนั้นแทน
    const rgOn = !!roofGlassSel && String(it.ref || '').startsWith('ROOFMAT.กระจก');
    const rgPrice = rgOn ? Number(PB.GLASS[glassPriceKey(roofGlassSel)]) || 0 : 0;
    if (rgOn && !(rgPrice > 0) && !roofGlassWarned) {
      roofGlassWarned = true;
      hwMissing.push({ sku: '', name: `กระจกหลังคา "${roofGlassSel}" ไม่มีในไฟล์ถอดทุนล่าสุดแล้ว — เลือกกระจกใหม่` });
    }
    let unitPrice = pPrice(it.name, typeof it.price === 'number' ? it.price : val(it.price));  // ราคา expression + PARTS override (partsLinked)
    if (it.ref) { const rp = refPrice(PB, it.ref); if (rp != null) unitPrice = rp; }   // ราคาจาก PB (แอดมินแก้ได้ · ไม่มี=ใช้ price เดิม)
    if (it.mult) unitPrice *= mult;   // กล่องอลูเมืองทอง (ระแนงสลับ/หมุน) → ขยับตามราคาอลู/กก.
    const cSku = skuOf(it);
    const cfp = it.priceLocked ? undefined : filePrice(cSku);
    // กล่อง/ฉาก (ใบระแนง/โครงดาม/รางน้ำ/จันทันเลื่อน ฯลฯ) → ราคาขาว + สีตาม กก. · ไม่รู้น้ำหนัก = ตัวคูณเดิม (ดู boxColour)
    const bcC = cfp === undefined && !it.labor ? boxColour(it, it.unit) : null;
    const cfC = bcC ? (bcC.cf ? boxCF(it) : 1) : formulaCF(it);
    let bcCon = !!(bcC && !bcC.cf), millC = false;
    if (cfp !== undefined) unitPrice = cfp;   // 18 ก.ย.69 ไฟล์มาก่อน
    else if (FILE_FIRST && unitPrice > 0) {
      if (cfC !== 1) unitPrice = round2(unitPrice * cfC);   // ราคาสูตร (มาจากชีตคิดทุน) ไม่ให้สโตร์ทับ
    } else {
      const cspRaw = skuPrice(cSku);
      const csp = cspRaw != null ? cspRaw / (Number(it.per) || 1) : boxPrice(it);
      if (cspRaw == null && csp != null && boxColorDone) bcCon = false;   // สโตร์มีราคาสีนั้นจริง = รวมสีแล้ว
      millC = cspRaw == null && csp != null && boxFromMill;
      if (csp != null) unitPrice = csp;   // ไฟล์ไม่มีราคา → สโตร์เติม (÷ per ถ้าสโตร์ขายเป็นแพ็ค)
      else if (cfC !== 1) unitPrice = round2(unitPrice * cfC);
    }
    if (bcCon && unitPrice > 0) {
      if (!bcC.bake) unitPrice = round2(unitPrice + bcC.kg * (bcC.perKg + (millC ? bcC.millGap : 0)));
      else if (bcC.bake) { const kb = count * bcC.kg; aluKg += kb; if (bcC.noStock) aluKgNoStockColor += kb; }
    }
    // it.buf = ตัวคูณเผื่อเศษ (แผ่นหลังคา 1.2 = buf_roof ในไฟล์ถอดทุน "เผื่อเศษแผ่นหลังคา ตัดเสีย/ซ้อนแผ่น 20%")
    //   ชีต E8 คูณ buf_roof ทับราคาแผ่น (รวมราคาจากสโตร์ด้วย) → ต้องคูณหลังจากทับราคาสโตร์แล้ว
    //   ⚠ เว็บไม่เคยคูณตัวนี้เลย (v20 ก็มี) → ทุนแผ่นทุกหลังคาขาด 20% มาตลอด (เจ้าของสั่งอิง v20.1 3 ก.ย.69)
    if (rgOn) unitPrice = rgPrice;   // ราคากระจกจากตารางกระจก (ตัวเดียวกับประตู/หน้าต่าง) · ไม่ใช้ราคา/รหัสสโตร์ของแผ่นมาตรฐาน
    if (it.buf > 0) unitPrice *= it.buf;
    if (rgOn) {
      const amountRg = count * unitPrice;
      consumCost += amountRg;
      const tail = (String(it.name || '').match(/\s*\([^)]*\)\s*$/) || [''])[0];   // คง "(2 ด้าน)" "(ติดตาย)" "(เลื่อน)" ไว้
      lines.push({ cat: 'consum', name: 'กระจก' + glassDisplayName(roofGlassSel) + tail, sku: '', qty: round2(count), unit: it.unit || '', unitPrice: round2(unitPrice), amount: round2(amountRg), roofGlass: roofGlassSel });
      continue;
    }
    noteMissing({ ...it, sku: cSku }, count);
    if (!(unitPrice > 0) && cfp !== 0 && !it.orderOnly && !it.labor) noteMissing({ sku: cSku || it.ref || it.name, name: it.name, price: 0 }, count);
    // it.roundAmt = ชีตปัดทุนทีละบรรทัดเป็นบาท E = ROUND(จำนวน × ราคา, 0) (พื้นไม้เทียม · อลูทึบ)
    const amount = it.roundAmt ? FILE_CALC.xround(count * unitPrice, 0) : count * unitPrice;
    // มอเตอร์ขายฟิก (ระแนงหมุน) — ทุนไม่เข้า consumCost = ไม่เข้าฐานคิดกำไร แต่ยังเข้าทุนรวมทาง fixedSellCost
    const cSell = it.motorSellKey ? motorFixSell(PB, it.motorSellKey, 0) : 0;
    if (cSell > 0 && count > 0) {
      bomFixSell += cSell * count; bomFixCost += amount;
      lines.push({ cat: 'consum', name: it.name, sku: cSku, qty: round2(count), unit: it.unit || '', unitPrice: round2(unitPrice), amount: round2(amount), cost: round2(amount), sellFixed: round2(cSell * count), fixedSell: true, ...(it.box ? { box: it.box } : {}) });
      continue;
    }
    if (it.oven) {   // ค่าเปิดตู้อบตามสูตรรุ่น — ใบเสนอคิดครั้งเดียวต่อใบแล้ว (opt.noOven) = ไม่คิดซ้ำ
      if (!opt.noOven) ovenLine += amount;
      continue;
    }
    consumCost += amount;
    if (it.alt) altCost += amount;
    // โครงกล่อง/ฉาก/แซด/เหล็ก — น้ำหนักต่อเส้นอยู่ใน PB.BOX_KG (ยังไม่มีข้อมูล = เตือน ห้ามเดา)
    //   แผ่นมุงไม่คิดตรงนี้ (หน่วยเป็น แผ่น/เส้น/ม. คนละอย่าง) — คิดจากพื้นที่ปูจริงที่ prod.weightSpec แทน
    // ⚠ นับเฉพาะรุ่นที่ประกาศ weightSpec ไว้ (ตอนนี้ = หลังคาเลื่อน) — ไม่ใช่ทุกรุ่นที่มีบรรทัดกล่อง
    //   ถ้าไม่ล็อกไว้ พอเจ้าของเติม BOX_KG วันหน้า น้ำหนักจะแอบไปโผล่ที่ roof/roof_gable/glasshouse
    //   (เช่น "รางน้ำอลู" ใช้ box 'กล่อง|4' เหมือนกัน) แล้วเลือกมอเตอร์เพี้ยนเงียบ ๆ — QA จับ 8 ก.ย.69
    //   ราง (2 ฝั่ง) ของหลังคาเลื่อนไม่นับเป็นน้ำหนักที่มอเตอร์ลาก เพราะรางยึดติดกับโครง ไม่ได้เลื่อนไปด้วย
    const bxKey = prod.weightSpec ? (it.box || (String(it.ref || '').startsWith('STEEL.') ? it.ref : '')) : '';
    if (bxKey && !String(it.ref || '').startsWith('ROOFMAT.')) {
      const bkg = (PB.BOX_KG || {})[bxKey];
      if (bkg > 0) {
        // BOX_KG = กก./เส้น 6 ม. · มี kgLen (ยาวตัดจริง ม.) ให้คิดตามยาวจริง ไม่ใช่ตามเส้นที่ซื้อ
        //   ไม่งั้นจันทันบานเลื่อนยาว 1.5 ม. จะถูกนับเป็น 6 ม. → หนักเกินจริง 4 เท่า
        const bLen = it.kgLen ? (val(it.kgLen) || 0) : 0;
        const bWeight = bLen > 0 ? (bkg / 6) * bLen : bkg * count;
        boxKgAll += bWeight;
        if (prod.weightSpec && prod.weightSpec.movingConsum && String(it.name || '').includes(prod.weightSpec.movingConsum)) boxKgMoving += bWeight;
      } else {
        const tag = 'โครง "' + bxKey + '" ยังไม่มีน้ำหนัก/เส้น';
        if (!sheetNoKg.includes(tag)) sheetNoKg.push(tag);
      }
    }
    lines.push({ cat: 'consum', name: it.name, sku: cSku, qty: round2(count), unit: it.unit || '', unitPrice: round2(unitPrice), amount: round2(amount),
      ...(bcCon ? { boxColour: { kg: bcC.kg, perKg: bcC.perKg || 0, bake: !!bcC.bake, brand: bcC.brand || '' } } : bcC && bcC.cf && cfC !== 1 ? { boxColour: { cf: cfC } } : {}),
      // box = คีย์กล่องอลูในสโตร์ (เช่น "กล่อง|4" = กล่องเปิด 4" รางน้ำอลูมิเนียม) — หน้าเทียบใช้หารหัสจริงต่อสี
      ...(it.box ? { box: it.box } : {}) });
  }

  // ค่าอบสี — อลู + กล่อง/ฉากในอุปกรณ์/ของสิ้นเปลือง (boxColour)
  //   ย้ายมาคิดหลังกองของสิ้นเปลือง (15 ต.ค.69) เพราะใบระแนง/โครงดาม/รางน้ำ ฯลฯ เติม กก. เข้ากองค่าอบด้วย
  let bakeCost = 0, openOven = 0;
  // เส้นที่แบรนด์ไม่มีสีนั้นขาย = ซื้อขาวมาอบเอง → เรต "สีอบพิเศษ" (ลายไม้ใช้เรตลายไม้อบพิเศษ)
  //   ส่วนเส้นที่แบรนด์มีสีนั้นขายอยู่แล้ว (แค่ยังไม่มีราคาสีในตาราง) คิดเรตของสีนั้นตามเดิม
  const woodish = color === 'woodStock' || color === 'woodSpecial' || /^wood_/.test(String(opt.colorKey || ''));
  const specialRate = Number(woodish ? PB.BAKE.woodSpecial : PB.BAKE.special) || 0;
  //   ถ้าเรตของสีนั้นแพงกว่าเรตอบพิเศษอยู่แล้ว (เช่นลายไม้อบพิเศษ) ก็ใช้ตัวที่แพงกว่า ไม่ลดให้
  const noStockRate = Math.max(specialRate, bakeRate);
  const kgSpecial = Math.min(aluKgNoStockColor, aluKg);
  const kgNormal = Math.max(0, aluKg - kgSpecial);
  if (bakeRate > 0 && kgNormal > 0) {
    bakeCost += bakeRate * kgNormal;
    lines.push({ cat: 'bake', name: 'ค่าอบสี (' + colorDisp + ' ' + bakeRate + '/กก. × ' + round2(kgNormal) + 'กก.)', qty: round2(kgNormal), unit: 'กก.', unitPrice: bakeRate, amount: round2(bakeCost) });
  }
  if (noStockRate > 0 && kgSpecial > 0) {
    const c2 = noStockRate * kgSpecial;
    bakeCost += c2;
    lines.push({ cat: 'bake', name: 'ค่าอบสีพิเศษ — เส้นที่แบรนด์ไม่มีสี ' + colorDisp + ' ขาย (' + noStockRate + '/กก. × ' + round2(kgSpecial) + 'กก.)', qty: round2(kgSpecial), unit: 'กก.', unitPrice: noStockRate, amount: round2(c2) });
  }
  // ส่วนต่างสีเทา รุ่นซื้อเส้นมิวมาอบเอง (prod.greyRatio) — ชีตคิดทุนคิด ขาว/ดำ/เทา เรตอบเดียวกัน = ราคาเท่ากัน
  //   เจ้าของ 11 ก.ย.69 "เทาต้องแพงกว่าขาว" → เลือกสัดส่วน เทา÷ขาว เฉลี่ยของเส้นรหัส B/F ในชีตราคาสี v20.1 (PB.GREY_RATIO)
  //   คิดบน ค่าเส้น+ค่าอบ ของงานนี้ · ไม่รวมค่าเปิดตู้อบ (คงที่ทุกสีอยู่แล้ว)
  const greyRatio = Number(PB.GREY_RATIO && PB.GREY_RATIO.ratio) || 0;
  if (greyUp && greyRatio > 1 && aluCost + bakeCost > 0) {
    const greyCost = (aluCost + bakeCost) * (greyRatio - 1);
    bakeCost += greyCost;
    lines.push({ cat: 'bake', name: 'ส่วนต่างสีเทา (ค่าเส้น+ค่าอบ × ' + round2((greyRatio - 1) * 100) + '% ตามสัดส่วนเทา÷ขาว ไฟล์ v20.1)', qty: 1, unit: 'งาน', unitPrice: round2(greyCost), amount: round2(greyCost) });
  }
  // ค่าเปิดตู้อบ = คงที่ต่องาน "ไม่ขึ้นตาม กก." (ไฟล์ถอดทุน ชีต อัปเดตราคาอลู)
  //   ⚠ ต้องคิดแม้ทุกเส้นได้ราคารวมสีจากไฟล์/สโตร์มาแล้ว (aluKg = 0) ไม่งั้นตกค่าเปิดตู้อบ 2,000 เงียบ ๆ
  //   prod.millBar = ซื้อเส้นมาเป็น "สีมิว" → สีอบขาว/ดำ ก็ต้องเข้าตู้อบเหมือนกัน
  //     (เจ้าของเคาะ 10 ก.ย.69 "ค่าเปิดตู้อบบวกสีขาวดำด้วย เฉพาะ SlimLux Velora เพราะเราซื้อมาเป็นสีมิว")
  //     รุ่นอื่นซื้อเส้นอบขาวมาเลย ไม่ต้องเปิดตู้
  // prod.ovenAlways = ชีตคิดทุนคิดค่าเปิดตู้อบทุกงานทุกสี (E-series B28 = 1)
  //   aluKgNoStockColor > 0 = มีเส้นที่ต้องซื้อขาวมาอบเอง → ต้องเปิดตู้อบด้วย (เจ้าของสั่ง 10 ต.ค.69)
  // 15 ต.ค.69 เจ้าของย้ำ: สีสต็อก (ลายไม้สักทอง/มะฮอกกานี/ไวท์โอ๊ค/ซาฮาร่า ฯลฯ) ไม่คิดค่าเปิดตู้อบ — คิดเฉพาะงานอบสีพิเศษ
  //   (เดิม 10 ต.ค. เส้นที่แบรนด์ไม่มีสีสต็อกนั้นขายก็เปิดตู้ → ยกเลิกสำหรับสีสต็อก · ค่าอบต่อกก. ของเส้นนั้นยังคิดอยู่)
  //   opt.noOven = ใบเสนอคิดค่าเปิดตู้อบครั้งเดียวต่อใบแล้ว (เจ้าของเคาะ 15 ต.ค.69) → ชุดนี้ไม่คิดซ้ำ
  const stockColour = !!opt.colorKey && opt.colorKey !== 'white' && color !== 'special' && color !== 'woodSpecial';
  if (!opt.noOven && (prod.ovenAlways || color === 'special' || color === 'woodSpecial' || (aluKgNoStockColor > 0 && !stockColour)
    || (prod.millBar && color === 'white')) && aluBarsAll > 0) {
    openOven = PB.BAKE_OPEN_OVEN || 0;
    if (openOven) lines.push({ cat: 'bake', name: 'ค่าเปิดตู้อบ', qty: 1, unit: 'งาน', unitPrice: openOven, amount: openOven });
  }
  if (!openOven && ovenLine > 0) {
    openOven = ovenLine;
    lines.push({ cat: 'bake', name: 'ค่าเปิดตู้อบ', qty: 1, unit: 'งาน', unitPrice: openOven, amount: openOven });
  }

  // สีโครงพิเศษ — ค่าสีเพิ่ม/ตร.ม. (per-item · เฉพาะรุ่น showColor เช่น หลังคา · X รอราคา · ไม่ sync ทั้งใบ)
  let frameColorCost = 0;
  if (prod.showColor && (opt.frameColorRate || 0) > 0) {
    frameColorCost = opt.frameColorRate * area;
    lines.push({ cat: 'bake', name: 'สีโครงพิเศษ (' + colorDisp + ' ' + opt.frameColorRate + '/ตร.ม.)', qty: round2(area), unit: 'ตร.ม.', unitPrice: opt.frameColorRate, amount: round2(frameColorCost) });
  }
  const costTotal = aluCost + bakeCost + openOven + glassCost + hwCost + consumCost + frameColorCost;

  // (4) ค่าแรง = ฐาน + เรต × ตร.ม.  (บางรุ่นคิดต่อบาน → ×จำนวนบาน)
  // พื้นที่ 0 = ยังไม่กรอกขนาด (หลังคาหลายด้านที่ยังไม่ใส่ด้าน) → ค่าแรงต้องเป็น 0
  //   ตาราง v20.1 มี "ค่าแรงฐาน" ทุกรุ่น ถ้าไม่กัน จะโชว์ค่าแรงลอย ๆ ทั้งที่ยังไม่มีงาน (QA 27 ส.ค.69)
  // prod.laborKeyIf = เปลี่ยนตารางค่าแรงตามตัวเลือก (ระแนงบังตา เลือกสลับ → ค่าแรง "ระแนงสลับ" · 28 ต.ค.69)
  const laborKey = (prod.laborKeyIf && val(prod.laborKeyIf.when)) ? prod.laborKeyIf.key : prod.laborKey;
  const L = (area > 0 ? PB.LABOR[laborKey] : null) || { pBase: 0, pRate: 0, iBase: 0, iRate: 0 };
  let laborProd, laborInstall;
  // laborShow = ตัวเลขดิบของสูตรค่าแรง — หน้าจอเอาไปกาง "วิธีคิด" ให้ผู้ใช้เห็น (ไม่ได้ใช้คำนวณ)
  let laborShow = { mode: 'rate', mult: 1, pBase: 0, pRate: 0, iBase: 0, iRate: 0 };
  if (prod.laborPerLeaf) {
    // ค่าแรง "ต่อใบ": ฐาน×จำนวนใบ + เรต×พื้นที่รวม (เช่น มุ้ง — ชีต "ราคามุ้ง" L–O)
    const leaves = val(prod.laborLeaves);
    laborProd = Math.max(0, L.pBase * leaves + L.pRate * area);
    laborInstall = Math.max(0, L.iBase * leaves + L.iRate * area);
    laborShow = { mode: 'perLeaf', mult: leaves, pBase: L.pBase, pRate: L.pRate, iBase: L.iBase, iRate: L.iRate };
  } else {
    const lp = prod.laborPerPanel ? P : 1;  // บางรุ่นคิดต่อบาน → ×จำนวนบาน
    // laborNoRate = ชีตคิดทุนของรุ่นนั้นใช้ "ฐานอย่างเดียว" ไม่บวกเรตต่อ ตร.ม.
    //   บานเฟี้ยม sms : D64 = ฐานผลิต × จำนวนบาน            (ไม่มีเทอม /ตร.ม.)
    //   บานเฟี้ยมยูโร : E46 = ฐานผลิต เฉย ๆ                   (ไม่ ×บาน ไม่มี /ตร.ม.)
    const rp = prod.laborNoRate ? 0 : L.pRate;
    const ri = prod.laborNoRate ? 0 : L.iRate;
    laborProd = Math.max(0, L.pBase + rp * area) * lp;
    laborInstall = Math.max(0, L.iBase + ri * area) * lp;
    // prod.laborInstExtra = ค่าติดตั้งบวกเพิ่มตามสูตรชีต (Shower: มีบานเปิด/เลื่อน +1 ชม. = ค่าแรง!I · ไฟล์รวม v1 E39)
    const instExtra = (area > 0 && prod.laborInstExtra) ? (Number(val(prod.laborInstExtra)) || 0) : 0;
    laborInstall += instExtra;
    // prod.laborFactor = ตัวคูณค่าแรงตามตัวเลือกของรุ่น — คูณทั้งผลิตและติดตั้ง (ไฟล์ถอดทุน บันทึกการแก้ไข ข้อ 24 · 11 พ.ย.69)
    //   บานโซลิด รุ่น 1 (ลูกฟูกฝั่งเดียว) ค่าแรง −25%: คิดทุน บานโซลิด D36/D37 = (ฐาน + เรต × ตร.ม.) × IF(รุ่น="โซลิด 1",0.75,1)
    const laborF = (area > 0 && prod.laborFactor) ? (Number(val(prod.laborFactor.expr)) || 1) : 1;
    if (laborF !== 1) { laborProd *= laborF; laborInstall *= laborF; }
    // prod.laborRound = ชีตปัดค่าแรงแต่ละก้อนเป็นบาท ROUND(…,0) (พื้นไม้เทียม E24/E25)
    if (prod.laborRound) { laborProd = FILE_CALC.xround(laborProd, 0); laborInstall = FILE_CALC.xround(laborInstall, 0); }
    laborShow = { mode: prod.laborNoRate ? 'baseOnly' : 'rate', mult: lp, pBase: L.pBase, pRate: rp, iBase: L.iBase, iRate: ri, ...(instExtra ? { iExtra: instExtra } : {}), ...(laborF !== 1 ? { factor: laborF, factorNote: prod.laborFactor.note || '' } : {}) };
  }

  // (5) ราคาขาย
  let sellBeforeLabor, sellMfgOnly, sellWithInstall;
  let sellCostOverride = null;  // รุ่นซื้อมาขายไป (ม่านซิป) — โชว์ทุนจริง = ขาย÷ตัวคูณ
  if (prod.sellR39) {
    const RR = (prod.cascade && scope.ROW) ? scope.ROW : null;
    if (RR && RR.boxP) {
      // ── ระแนง R4.0: ทุนจริง box/โชว์/ช่องห่าง/โครง (ชีต "คิดทุน ระแนง") → ขาย = ทุน×(1+กำไร%) ──
      const Wc = W * 100, Hc = H * 100;                          // ซม.
      const pitch = RR.showCm + RR.spacing;
      const strands = Math.floor(Hc / pitch) + 1;                // จำนวนเส้นใบ
      const perBar = Math.max(Math.floor(600 / Wc), 1);          // ใบ/ท่อน 6 ม. (bar-nest)
      const bars = Math.ceil(strands / perBar);
      const leaf = bars * RR.boxP;
      const frm = RR.frame ? Math.ceil((Hc <= 250 ? 2 : 3) / Math.max(Math.floor(600 / RR.spacing), 1)) * (Math.round(485 * RR.showCm / 5) * 5) : 0;
      const lab = area * 900;                                    // ค่าแรง ผลิต 300 + ติดตั้ง 600 /ตร.ม.
      // สีอบ (fin) ต่อ SKU — R3.9 +เรต/ตร.ม. (sell) → ถอดทุนตาม markup กลาง ÷(1+กำไร%) (เดิม ÷2 ผูก 100% · แก้ 1ก.ค.) · ฐานอบขาว/ดำ ฟรี
      const finRate = (RR.finMap && opt.ranaeFin) ? (RR.finMap[opt.ranaeFin] || 0) : 0;
      const finCost = finRate * area / (1 + (profitPct || 100) / 100);
      const cost = leaf + frm + lab + finCost;
      sellCostOverride = round2(cost);
      sellBeforeLabor = sellMfgOnly = sellWithInstall = ceil100(cost * (1 + profitPct / 100));
      lines.length = 0;
      lines.push({ cat: 'consum', name: 'ใบระแนง ' + RR.box + ' · ' + strands + ' เส้น (' + bars + ' ท่อน)', qty: bars, unit: 'ท่อน', unitPrice: RR.boxP, amount: round2(leaf) });
      if (frm > 0) lines.push({ cat: 'consum', name: 'โครงดาม', qty: 1, unit: 'ชุด', unitPrice: round2(frm), amount: round2(frm) });
      lines.push({ cat: 'labor', name: 'ค่าแรง (ผลิต+ติดตั้ง)', qty: round2(area), unit: 'ตร.ม.', unitPrice: 900, amount: round2(lab) });
      if (finCost > 0) lines.push({ cat: 'consum', name: 'สีอบ ' + opt.ranaeFin + ' (' + finRate + '/ตร.ม.)', qty: round2(area), unit: 'ตร.ม.', unitPrice: round2(finRate / 2), amount: round2(finCost) });
    } else {
      // fallback ราคาขาย R3.9 (รุ่นที่ยังไม่มีต้นทุน) — ตรงสูตร R3.9: max(min, พื้นที่×เรต) ปัดพัน · รวมติดตั้งแล้ว
      const r39k = (scope.ROW && scope.ROW.r39key) || prod.r39key;   // cascade เลือกตารางเรตต่อแบบ (เช่น ราวบันได imp1-6)
      const tiers = (PB.R39RATES && r39k) ? PB.R39RATES[r39k] : null;
      const lenOrArea = prod.r39method === 'per_length_tier' ? W : area;  // ราวบันได = ความยาว(กว้าง)
      let raw;
      if (prod.r39method === 'per_sqm') {
        const rr = (prod.cascade && scope.ROW && scope.ROW.rate) ? scope.ROW.rate : (prod.r39rate || 0);
        // สีอบ (fin) ต่อ SKU — เลือกสี → +เรต/ตร.ม. (R3.9 ซาฮาร่า/อบพิเศษ/ลายไม้ · ฐานอบขาว/ดำ ฟรี)
        const rf = (prod.cascade && scope.ROW && scope.ROW.finMap && opt.ranaeFin) ? (scope.ROW.finMap[opt.ranaeFin] || 0)
          : ((prod.cascade && scope.ROW && scope.ROW.fin) ? scope.ROW.fin : (prod.r39fin || 0));
        raw = area * (rr + rf);
      }
      else if (prod.r39method === 'per_length_tier') raw = lenOrArea * rateOf(lenOrArea, tiers);
      else if (prod.r39method === 'fold_flat') raw = Math.max(prod.r39min || 0, area * (prod.r39unitRate || 0));  // เฟี้ยม X-series: max(min, พื้นที่×เรต/บาน)
      else if (prod.r39method === 'area_rate_addon') {   // เลื่อนภายในรางล่าง: พื้นที่×tier + เพิ่มตามจำนวนบาน
        const am = (prod.r39addon && prod.r39addon.amounts) ? (prod.r39addon.amounts[Math.min(4, Math.max(1, P))] || 0) : 0;
        raw = area * rateOf(area, tiers) + am;
      }
      else raw = area * rateOf(area, tiers);  // bucket / area_rate
      const goods = roundUp1000(Math.max(prod.r39min || 0, raw));
      sellBeforeLabor = sellMfgOnly = sellWithInstall = goods;
      lines.length = 0;
      lines.push({ cat: 'consum', name: (prod.name || 'รายการ') + ' · ราคา R3.9', qty: round2(area), unit: prod.r39method === 'per_length_tier' ? 'ม.' : 'ตร.ม.', unitPrice: round2(area > 0 ? goods / area : goods), amount: goods });
    }
  } else if (prod.sellCabinet) {
    // ตู้อลู Future Tech (G4) — ทุนจริงจาก บานตู้.xlsx (ตารางต่อชนิดบาน×ขนาด×สี) → ขาย = ทุน×(1+กำไร%)
    // ทุนบาน = เส้น/อุปกรณ์(ตาราง ถอดของ) + กระจก(พื้นที่/บาน×300) + วัสดุ1000 + ผลิต1400 + ติดตั้ง700 + ค่ารถ1000
    const dtype = /เปิด/.test(form || '') ? 'เปิด' : 'เลื่อน';
    const dcolor = /ทอง/.test(material || '') ? 'ทอง' : 'ดำ';
    // FT_FRAME = ทุนเส้น+อุปกรณ์/บาน (ถอดของ จริง) · big=สูง>1.5ม. · ทอง-เปิด-เล็ก ประมาณ (เช็คซ้ำ)
    const FT_FRAME = {
      'ดำ': { 'เลื่อน': { big: 2078, small: 1590 }, 'เปิด': { big: 1830, small: 1111 } },
      'ทอง': { 'เลื่อน': { big: 3117, small: 2242 }, 'เปิด': { big: 2869, small: 1742 } },
    };
    const FLAT = 1000 + 1400 + 700 + 1000;        // วัสดุ+ค่าแรงผลิต+ติดตั้ง+ค่ารถ (ต่อบาน · ชีต H/I/J/K)
    const nDoors = P;
    const aPerDoor = (W * H) / nDoors;
    const band = H > 1.5 ? 'big' : 'small';
    const frameHW = FT_FRAME[dcolor][dtype][band];
    // กระจกหน้าบาน ฝ้า/ชาดำ — R3.9 +500/ตร.ม. (sell) → ทุน 250 (×กำไร100% = +500 ตรง R3.9 · ftglasscolor)
    const FACE_GLASS_ADD = { clear: 0, frost: 250, black: 250 };
    const fgAdd = FACE_GLASS_ADD[opt.faceGlass] || 0;
    const fgLbl = { clear: ' · กระจกใส', frost: ' · กระจกฝ้า', black: ' · กระจกชาดำ' }[opt.faceGlass] || '';
    // สีหน้าบานพิเศษ — R3.9 FT_COLOR_PLUS ต่อบาน ตามพื้นที่/บาน (1,500-3,500 sell) → ทุน ÷2
    const FT_COLOR_TIER = [[1.0, 1500], [1.5, 2000], [2.0, 2500], [2.5, 3000], [3.0, 3500]];
    const ftColorSell = a => { for (const [hi, v] of FT_COLOR_TIER) if (a <= hi) return v; return FT_COLOR_TIER[FT_COLOR_TIER.length - 1][1]; };
    const fcAddDoor = (opt.faceColor === 'special') ? ftColorSell(aPerDoor) / 2 : 0;   // ทุน/บาน
    const fcLbl = (opt.faceColor === 'special') ? (' · สีหน้าบานพิเศษ' + (opt.faceColorCode ? ' (รหัส ' + opt.faceColorCode + ')' : '')) : '';
    const costDoor = frameHW + aPerDoor * (300 + fgAdd) + fcAddDoor + FLAT;   // กระจก 300/ตร.ม. + ฝ้า/ชาดำ + สีพิเศษ/บาน
    let cabCost = costDoor * nDoors;
    lines.length = 0;
    lines.push({ cat: 'consum', name: 'บานหน้า Future Tech · ' + dtype + ' · สี' + dcolor + fgLbl + fcLbl + ' · ' + nDoors + ' บาน', qty: nDoors, unit: 'บาน', unitPrice: round2(costDoor), amount: round2(cabCost) });
    if (!prod.faceOnly) {
      const isShoe = opt.kind === 'shoe';                    // ตู้รองเท้า — ชั้นถี่ (R3.9 spacing 0.2) + ลึก 0.4
      const D = opt.depth || (isShoe ? 0.4 : (prod.defDepth || 0.6));
      const spacing = isShoe ? 0.2 : 0.4;
      let nsh = opt.shelves; if (!(nsh >= 1)) nsh = Math.max(2, Math.round(H / spacing));
      // ผนัง/กั้นด้านตู้ — ติ๊กต่อด้าน ซ้าย/ขวา/หลัง + วัสดุ (R3.9 _calcCabinet · min 1 ตร.ม./ด้าน) · default ซ้าย+ขวา อลู (=เดิม)
      const WMAT = { alu: 1383, glass: (opt.wallGlassRate || 1383), smart: (opt.wallSmartRate || 1383) }; // อลูทุนจริง 1383 · กระจก/สมาร์ท: เรตอลูชั่วคราวจนกว่าจะกรอก
      const WLBL = { alu: 'อลูทึบ', glass: 'กระจก', smart: 'สมาร์ทบอร์ด' };
      const sides = opt.cabSides || { left: { on: true, mat: 'alu' }, right: { on: true, mat: 'alu' }, back: { on: false, mat: 'alu' } };
      const wgcAdd = (opt.wallGlassColor === 'frost' || opt.wallGlassColor === 'black') ? 250 : 0;  // สีกระจกผนัง ฝ้า/ชาดำ R3.9 +500/ตร.ม. → ทุน 250 (×กำไร100%)
      const wgcLbl = opt.wallGlassColor === 'frost' ? ' ฝ้า' : (opt.wallGlassColor === 'black' ? ' ชาดำ' : '');
      let wallCost = 0;
      [['left', 'ซ้าย', D * H], ['right', 'ขวา', D * H], ['back', 'หลัง', W * H]].forEach(([k, lbl, autoA]) => {
        const s = sides[k]; if (!s || !s.on) return;
        const a = Math.max(1, (s.w > 0 && s.h > 0) ? s.w * s.h : autoA);
        const mat = s.mat || 'alu', rate = WMAT[mat] || 1383;
        const wc = a * rate + (mat === 'glass' ? wgcAdd * a : 0);   // กระจกผนัง + ส่วนเพิ่มสีฝ้า/ชาดำ
        const pend = mat !== 'alu' && !((mat === 'glass' ? opt.wallGlassRate : opt.wallSmartRate) > 0);
        wallCost += wc;
        lines.push({ cat: 'consum', name: 'ผนังตู้ ' + lbl + ' (' + WLBL[mat] + (mat === 'glass' ? wgcLbl : '') + ')' + (pend ? ' (รอราคาจริง)' : ''), qty: round2(a), unit: 'ตร.ม.', unitPrice: round2(rate + (mat === 'glass' ? wgcAdd : 0)), amount: round2(wc) });
      });
      const glassShelf = opt.shelfMat === 'glass';
      const glassPending = glassShelf && !(opt.glassShelfRate > 0);
      // อัปเกรดกระจกชั้น 6 ระดับ — R3.9 sell: ใส8/10 +1,200 · เทมเปอร์6/8/10 +600/+1,300/+2,100 → ทุน ÷2 (×กำไร100% = ตรง R3.9 · o-shelfglass)
      const GLASS_GRADE_ADD = { clear6: 0, clear8: 600, clear10: 600, temper6: 300, temper8: 650, temper10: 1050, temper: 300 };
      const gradeAdd = glassShelf ? (GLASS_GRADE_ADD[opt.glassGrade] || 0) : 0;
      const shelfRate = (glassShelf ? (opt.glassShelfRate || 1416) : 1416) + gradeAdd;  // ชั้นอลู 1416 (จริง) · ชั้นกระจก: เรตอลูชั่วคราว + อัปเกรดเกรด (X)
      const aShelf = nsh * D * W, shelfCost = aShelf * shelfRate;
      lines.push({ cat: 'consum', name: 'ชั้นวาง ' + (glassShelf ? 'กระจก' : 'อลู') + ' ' + nsh + ' ชั้น' + (glassPending ? ' (กระจก·รอราคาจริง)' : '') + ' (ลึก ' + D + '×กว้าง ' + round2(W) + ' ม.)', qty: round2(aShelf), unit: 'ตร.ม.', unitPrice: round2(shelfRate), amount: round2(shelfCost) });
      cabCost += wallCost + shelfCost;
    }
    sellCostOverride = round2(cabCost);
    sellBeforeLabor = sellMfgOnly = sellWithInstall = ceil100(cabCost * (1 + profitPct / 100));
  } else if (prod.sellZip) {
    // ม่านซิป R4.0 — ซื้อสำเร็จจากจีน (¥×เรต = ทุน) → ×ตัวคูณ (กำไร 100%) = ขาย
    // ขาย = พื้นที่ × ราคาขายผ้า+โครง/ตร.ม.(ตาม series+ผ้า) + มอเตอร์ + รีโมท (แยกราคา)
    const Z = prod.zip;
    const fab = (material != null) ? material : '5';
    let ser = ({ 'อัตโนมัติ': 'auto', 'Z100': 'Z100', 'Z120': 'Z120', 'Double 2 ชั้น': 'Z200D', 'Ultra Wide': 'Z120W', 'Skylight 100': 'Z100S', 'Skylight 120': 'Z120S' })[form] || 'auto';
    if (ser === 'auto') ser = W > 5 ? 'Z120W' : (H > 3 ? 'Z120' : 'Z100');
    const S = Z.series[ser] || Z.series.Z100;
    const Hc = Math.max(H, S.minH || 1.5);                 // สูงต่ำสุดบังคับ (Hunan)
    const a = Math.max(W * Hc, S.minA || 3);                // พื้นที่ขั้นต่ำ
    const fabMissing = S.fab[fab] == null;
    let fabRate = S.fab[fab]; if (fabRate == null) fabRate = S.fab['5'] || S.fab['0'] || Object.values(S.fab)[0];
    const fabSell = a * fabRate;
    // เตือนเซล (R3.9 msgsZ) — cat:'warn' ไม่โผล่ใน BOM breakdown · UI โชว์ใต้ราคา
    const zWarn = [];
    if (S.maxW && W > S.maxW) zWarn.push('⚠️ กว้างเกินรุ่น ' + ser + ' (สูงสุด ' + S.maxW + ' ม.)');
    if (S.maxH && H > S.maxH) zWarn.push('⚠️ สูงเกินรุ่น ' + ser + ' (สูงสุด ' + S.maxH + ' ม.)');
    if (fabMissing) zWarn.push('⚠️ รุ่น ' + ser + ' ไม่มีผ้า ' + fab + ' — คิดเรตผ้า 5% แทน');
    if (W * H > 0 && W * H < (S.minA || 3)) zWarn.push('ℹ️ คิดพื้นที่ขั้นต่ำ ' + (S.minA || 3) + ' ตร.ม. (กรอก ' + round2(W * H) + ')');
    if (H > 0 && H < (S.minH || 1.5)) zWarn.push('ℹ️ สูงต่ำสุด ' + (S.minH || 1.5) + ' ม. (คิดที่ขั้นต่ำ)');
    // มอเตอร์/รีโมท ม่านซิป: หน้าคิดราคาเก็บไว้ใน addons.zip_motor / addons.zip_noremote (AddonsSection) — ต้องอ่านจากตรงนั้นด้วย
    //   🐞 QA 30 ต.ค.69: เดิมอ่านแค่ opt.motor/opt.noRemote ซึ่งหน้าเว็บไม่เคยส่ง → เลือกโซลาร์/ไม่เอารีโมท ราคาไม่ขยับ
    const zA = opt.addons || {};
    const zipMotorSel = opt.motor || (zA.zip_motor && zA.zip_motor !== 'none' ? zA.zip_motor : '');
    const zipNoRemote = !!opt.noRemote || zA.zip_noremote === 'yes';
    let motorKey = zipMotorSel || (ser === 'Z120W' ? (W > 15 ? 'uwdual' : 'uw') : ((ser === 'Z100S' || ser === 'Z120S') ? 'sky' : 'dooya'));
    const motorSell = Z.motor[motorKey] || 0;
    const remoteSell = zipNoRemote ? 0 : (Z.acc.remote1 || 0);
    const sell = Math.round(fabSell + motorSell + remoteSell);
    sellBeforeLabor = sellMfgOnly = sellWithInstall = sell;
    sellCostOverride = sell / (Z.mult || 2);                // ทุนนำเข้า = ขาย ÷ ตัวคูณ
    lines.length = 0;
    lines.push({ cat: 'consum', name: 'ผ้า+โครง ' + ser + ' · ผ้า ' + fab + ' (' + round2(a) + ' ตร.ม.)', qty: round2(a), unit: 'ตร.ม.', unitPrice: fabRate, amount: round2(fabSell) });
    lines.push({ cat: 'hardware', name: 'มอเตอร์ ' + (Z.motorLabel[motorKey] || motorKey), qty: 1, unit: 'ชุด', unitPrice: motorSell, amount: motorSell });
    if (remoteSell > 0) lines.push({ cat: 'hardware', name: 'รีโมท 1 ตัว', qty: 1, unit: 'ตัว', unitPrice: remoteSell, amount: remoteSell });
    zWarn.forEach(w => lines.push({ cat: 'warn', name: w, amount: 0 }));
  } else if (prod.sellCostMult) {
    // ราคาขาย = ทุน × ตัวคูณ เทียบ "ขายขั้นต่ำ" แล้วใช้ตัวที่สูงกว่า (ชีต "คิดทุน มอเตอร์ Velora" D26/D27/D28)
    //   ชีตไม่มีค่าแรง → ผลิตอย่างเดียว = ผลิต+ติดตั้ง · ปัดแบบ ROUND ตามสูตรในชีต (ไม่ปัดร้อย)
    const scm = typeof prod.sellCostMult === 'number' ? prod.sellCostMult : Number(val(prod.sellCostMult)) || 0;
    const scmMin = prod.sellMinFix == null ? 0 : (typeof prod.sellMinFix === 'number' ? prod.sellMinFix : Number(val(prod.sellMinFix)) || 0);
    sellBeforeLabor = sellMfgOnly = sellWithInstall = Math.max(Math.round(costTotal * scm), scmMin);
  } else if (prod.sellDirect) {
    // ของซื้อสำเร็จ — ราคาขาย = พื้นที่ × เรต/ตร.ม. (B เป็นราคาขายแล้ว ไม่ ×กำไร) + ค่าแรงติดตั้ง/ตร.ม.
    let aSell = area, hNote = '';
    if (prod.heightRound && H > 0 && H <= 3.0) {   // ลูกฟูก/ระแนง: ปัดสูงตามแผ่นสต็อก (R3.9 ranaeHeight [1/1.2/1.5/2/3] · ซื้อเต็มแผ่น=ทุนจริง)
      for (const v of [1.0, 1.2, 1.5, 2.0, 3.0]) { if (H <= v + 1e-9) { if (Math.abs(v - H) > 1e-9) { aSell = W * v; hNote = ' (ปัดสูง ' + round2(H) + '→' + v + 'ม.)'; } break; } }
    }
    const rate = val(prod.sellRate);
    const irate = prod.sellInstallRate ? val(prod.sellInstallRate) : 0;
    const minSell = prod.sellMin ? val(prod.sellMin) : 0;       // ราคาขายขั้นต่ำต่อชนิด (รังผึ้ง/ม้วนเตะ ฯลฯ)
    let matBase = aSell * rate; const minHit = (minSell > 0 && matBase < minSell); if (minHit) matBase = minSell;
    if (prod.sellAdd) matBase += val(prod.sellAdd);   // บวกค่าคงที่หลัง min (เช่น บานเปลือยสวิง/เลื่อน +8,000/บาน · R3.9 ref_plus_panel)
    let rnDisc = 0;
    if (prod.ranaeDisc) { const d = area > 30 ? 0.15 : area > 20 ? 0.11 : area > 15 ? 0.08 : area > 10 ? 0.05 : 0; if (d > 0) { rnDisc = ceil100(matBase) - ceil100(matBase * (1 - d)); } }
    sellBeforeLabor = sellMfgOnly = ceil100(matBase) - rnDisc;
    // prod.sellCost = ทุนจริงตามชีตคิดทุน (ของซื้อสำเร็จที่ไฟล์มีทุน เช่น YKK ใบราคา+ค่าส่ง) — เดิมทุนขึ้น 0 (18 ก.ย.69)
    if (prod.sellCost) { const sc = Number(val(prod.sellCost)); if (Number.isFinite(sc) && sc > 0) sellCostOverride = round2(sc); }
    sellWithInstall = sellMfgOnly + ceil100(aSell * irate);
    lines.length = 0;
    const sdName = (prod.name || 'รายการ');   // เลิกคำ "สำเร็จ" (R3.9 ไม่มี · พี่สั่ง 1ก.ค.) — ใช้ชื่อรุ่นจริง
    lines.push({ cat: 'consum', name: sdName + (material ? ' ' + material : '') + hNote + (minHit ? ' (ขั้นต่ำ)' : ''), qty: round2(aSell), unit: 'ตร.ม.', unitPrice: rate, amount: round2(matBase) });
    if (rnDisc > 0) lines.push({ cat: 'discount', name: 'ส่วนลดปริมาณ ' + Math.round((area > 30 ? 15 : area > 20 ? 11 : area > 15 ? 8 : 5)) + '% (พื้นที่ ' + round2(area) + ' ตร.ม.)', qty: 1, unit: '', unitPrice: -rnDisc, amount: -rnDisc });
    if (irate > 0) lines.push({ cat: 'labor', name: 'ค่าแรงติดตั้ง', qty: round2(aSell), unit: 'ตร.ม.', unitPrice: irate, amount: round2(aSell * irate) });
    // ⚠️ รุ่นที่ให้กรอกราคาเอง (ระแนงบานเกล็ด/ระแนงหมุน R3.9 ข้อ 38.1/38.3) ถ้ายังไม่กรอก ราคาจะเป็น 0 เงียบ ๆ
    //   เจ้าของเจอ 5 ต.ค.69 ว่ามีของเข้าไปในราคาเป็น 0 โดยไม่มีใครเตือน → ขึ้นคำเตือนให้เห็นที่หน้าคิดราคา
    //   14 ธ.ค.69: เตือนเฉพาะตอนราคาออกเป็น 0 จริง — บานสำเร็จ YKK ไม่มีราคาต่อ ตร.ม. (ขายเป็นราคาต่อชุด sellAdd) เดิมขึ้นเตือนทั้งที่ราคาออกครบ
    if (!(rate > 0) && !(matBase > 0)) lines.push({ cat: 'warn', name: '⚠️ ยังไม่ได้กรอกราคาขาย/ตร.ม. ของรุ่นนี้ — ราคาจะออกเป็น 0', amount: 0 });
  } else if (R41N) {
    const vk = r41VariantKey(r41Id === prod.id ? prod : { ...prod, id: r41Id }, material, opt.spec || {}, form);
    const small = !r41AnyEdit && !!(SELL_RAW && SELL_RAW.small && area > 0 && area < SELL_RAW.small.maxArea);
    const nP = r41Pick(R41N, vk, small, 'cP', laborProd, area, P), nI = r41Pick(R41N, vk, small, 'cI', laborInstall, area, P);
    const eff = (sell, cost) => (cost > 0 ? Math.round((sell / cost - 1) * 100) : 0);
    // ก้อนที่ตารางไม่มีจุดอ้างอิง (ตาราง "—" แต่เว็บมีทุน) — ห้ามเดาเงียบ ใช้ % ที่ช่องบอก + ขึ้นเตือน
    const noNode = (cost, node) => cost > 0 && !node;
    const labP = (r41Edit.prod || noNode(laborProd, nP)) ? Math.round(laborProd * (1 + pctProd / 100)) : r41Sell(nP, 'cP', 'sP', laborProd);
    const labI = (r41Edit.inst || noNode(laborInstall, nI)) ? Math.round(laborInstall * (1 + pctInst / 100)) : r41Sell(nI, 'cI', 'sI', laborInstall);
    if (!r41Edit.prod && noNode(laborProd, nP)) lines.push({ cat: 'warn', name: '⚠️ ค่าผลิตรุ่นนี้ไม่มีในตาราง R4.1 — ใช้กำไร ' + pctProd + '% แทน', amount: 0 });
    if (!r41Edit.inst && noNode(laborInstall, nI)) lines.push({ cat: 'warn', name: '⚠️ ค่าติดตั้งรุ่นนี้ไม่มีในตาราง R4.1 — ใช้กำไร ' + pctInst + '% แทน', amount: 0 });
    // ── กำไรสุทธิตามตาราง R4.1 เป็นตัวตัดสิน (เจ้าของเคาะ 13 ต.ค.69 "ยึดกำไรสุทธิให้ตรงตามไฟล์เป๊ะ ๆ") ──
    //   ขายรวม = ทุนรวม (ของ+ผลิต+ติดตั้ง) ÷ (1 − ค่าดำเนินการ 30/130 − กำไรสุทธิ) · ค่าแรงขาย 2 ก้อน = ตาราง (ห้ามขยับ)
    //   → ค่าของขาย = ขายรวม − ค่าแรงขาย · % ค่าของที่โชว์ = ตัวที่เอาทุนคูณแล้วได้ราคานั้นจริง
    //   ฐานใช้ค่าแรงขาย "ตามตาราง" เสมอ — กด +/- ก้อนค่าแรงเอง ราคาก้อนนั้นต้องขยับจริง ไม่ให้ค่าของดูดกลับ
    //   มอเตอร์ที่ฝังในสูตรบาน (ระแนงหมุน/ประตูรั้ว — ตารางคิดผ่านกำไรสุทธิ) → ทุนเข้าฐาน แล้วหักราคาขายฟิกที่บวกทีหลังออก
    //     ยอดรวมจึงได้กำไรสุทธิเท่าตารางทั้งชุด · มอเตอร์ที่เป็นออปชั่น (หลังคาเลื่อน: ตาราง = ตัวหลังคา 25% + มอเตอร์ 35,000) อยู่นอกฐาน
    const netT = r41Edit.mat ? null : r41Net(PB, r41Id, vk);
    const netDiv = netT != null ? 1 - 30 / 130 - netT / 100 : 0;
    let mPct;
    let netMatBase = null;   // ฐานค่าของขาย (ยังไม่ปัด) ตามสูตรกำไรสุทธิ — ใช้ปัดรอบเดียวที่ยอดรวม (30 ต.ค.69)
    if (netDiv > 0 && costTotal > 0) {
      r41NetLock = true;
      const baseLab = r41Sell(nP, 'cP', 'sP', laborProd) + r41Sell(nI, 'cI', 'sI', laborInstall);
      const labDef = (noNode(laborProd, nP) ? Math.round(laborProd * (1 + pctProd / 100)) : 0) + (noNode(laborInstall, nI) ? Math.round(laborInstall * (1 + pctInst / 100)) : 0);
      // ── สีสต็อก (ลายไม้สักทอง/มะฮอกกานี/ไวท์โอ๊ค/ซาฮาร่า ฯลฯ): ค่าสีที่เพิ่มจากสีขาว ขาย × 1.6 เท่า (เจ้าของเคาะ 15 ต.ค.69) ──
      //   ไม่ผ่านกำไรสุทธิเหมือนค่าของอื่น (เดิม ÷ 0.369 = ×2.7 สำหรับ SMS ทำให้ค่าสีแพงกว่า R3.9 มาก) · สีอบพิเศษ/ลายไม้อบพิเศษ ยังผ่านกำไรสุทธิเต็ม
      //   ค่าสีที่เพิ่ม = ทุนค่าของทั้งหมด สีนี้ − สีขาว (คิดสีขาวซ้ำในตัว 1 รอบ · _inner กันวนซ้ำ)
      //   ⚠ ใช้ทุนรวม ไม่ใช่แค่ อลู+อบ — หลังคาเลื่อนเก็บเส้นส่วนเลื่อนเป็นบรรทัด "วัสดุอื่น" ที่ราคาตามสี (เจอ 15 ต.ค.69 เทา +6,792 แต่นับ ×1.6 แค่ 430)
      let colourExtra = 0;
      if (stockColour && !opt._inner) {
        // stockColor 'อบขาว' = แบบเดียวกับที่หน้าจอส่งตอนเลือกสีขาว (ไม่งั้นบางเส้นได้ราคาขาวคนละแหล่ง ทุนสีเพี้ยน · PC Door 15 ต.ค.69)
        const wh = computeCost(PB, prod, { ...opt, color: 'white', colorName: undefined, stockColor: opt.stockColor != null ? 'อบขาว' : undefined, colorKey: 'white', _inner: true });
        colourExtra = Math.max(0, round2(costTotal - (wh._costCore || 0)));
      }
      colourExtraInfo = colourExtra > 0 ? { cost: colourExtra, sell: round2(colourExtra * STOCK_COLOR_SELL_MULT), mult: STOCK_COLOR_SELL_MULT } : null;
      // ปัดขึ้นทีละ 0.1% — % ที่โชว์ × ทุน = ราคาจริงเป๊ะ และกำไรสุทธิไม่ต่ำกว่าเป้าจากการปัด
      // 26 พ.ย.69 (ไฟล์ #39 · โน้ตข้อ 8): ชุดออโต้/มอเตอร์ทุกรุ่น "ขายราคาตายตัว บวกเข้าราคาขายตรง ๆ" — ทุนมอเตอร์ไม่เข้าฐานกำไรสุทธิแล้ว
      //   เดิม (13 ต.ค.69) มอเตอร์ที่ฝังในสูตรบาน (ระแนงหมุน/ประตูรั้ว) เอาทุนเข้าฐานแล้วหักราคาขายฟิกออก = มอเตอร์ผ่านกำไรสุทธิ
      //   ตอนนี้ = ตัวบานได้กำไรสุทธิตามเป้า แล้วบวกราคามอเตอร์ฟิก (ระแนงหมุน +8,500~8,600 · ประตูรั้ว +600~1,600 ตามตาราง R4.1 ใหม่)
      netMatBase = (costTotal - colourExtra + laborProd + laborInstall) / netDiv - baseLab - labDef + colourExtra * STOCK_COLOR_SELL_MULT;
      mPct = Math.ceil((netMatBase / costTotal - 1) * 1000 - 1e-9) / 10;
    } else mPct = r41Edit.mat ? pctMat : r41MatPct(PB, r41Id, vk, area, P);
    // 30 ต.ค.69 เจ้าของเคาะ "ปัดรอบเดียว": ฐานค่าของขายใช้ค่าเป๊ะจากสูตรกำไรสุทธิ (ไม่ปัด % ขึ้น 0.1 ก่อน)
    //   แล้วปัดร้อยครั้งเดียวที่ยอดรวม → ขายรวม = ceil100(ทุนรวม ÷ ตัวหาร) (เดิมปัดซ้อน แพงเกินสูตร 100 บางเคส)
    //   % ค่าของที่โชว์ = ถอยจากฐานจริง (ทศนิยม 1 ตำแหน่ง · ไว้ดู ไม่ใช่ตัวกำหนดราคา) · แก้ % ค่าแรงเอง ค่าของยังนิ่ง
    const matRaw = netMatBase != null ? netMatBase : costTotal * (1 + mPct / 100);
    if (netMatBase != null && costTotal > 0) mPct = Math.round((matRaw / costTotal - 1) * 1000) / 10;
    sellBeforeLabor = ceil100(matRaw);
    sellMfgOnly = ceil100(matRaw + labP);
    sellWithInstall = ceil100(matRaw + labP + labI);
    sellParts_ = { mat: 0, prod: labP, inst: labI };   // ค่าของเติมทีหลัง = ยอดรวม − ค่าแรง 2 ก้อน
    sellPct = { mat: mPct, prod: r41Edit.prod ? pctProd : eff(labP, laborProd), inst: r41Edit.inst ? pctInst : eff(labI, laborInstall) };
    const ref = (n, c, sk) => (n ? { w: n.w, h: n.h, p: n.p, vk: n.vk, cost: n[c], sell: n[sk] } : null);
    r41Info = { vk, small: small && !r41NetLock, matPct: mPct, net: netT, parts: r41Parts(PB, r41Id, vk), colourExtra: colourExtraInfo, edit: r41Edit,refProd: r41Edit.prod ? null : ref(nP, 'cP', 'sP'), refInst: r41Edit.inst ? null : ref(nI, 'cI', 'sI') };
  } else if (SELLM && SELLM.shape === 'two') {
    // ── ระบบกำไรของไฟล์ แบบ 2 ก้อน (คิดทุน อลูทึบ · 14 พ.ย.69): ก้อนไส้ (รวมค่าแรงผลิต) + ก้อนเส้นคาด/ค่าแปะ (บรรทัด it.alt) ──
    //   ตัวปรับ B50 = ((ไส้+คาด) ÷ (100/130 − เป้า%)) ÷ ((ไส้×สัดส่วน1 + คาด×สัดส่วน2) × 1.3) · กำไรก้อน % = ROUND((สัดส่วน × ตัวปรับ − 1) × 100)
    //   ขายก้อน = ปัดร้อย( ปัดร้อย(ทุนก้อน × (1+กำไร%)) × 1.3 ) · ขายรวม B31 = สองก้อนบวกกัน · ไม่มีค่าแรงติดตั้ง
    const oh2 = Number(SELLM.overheadPct) || 0, r1 = Number(SELLM.ratios[0]) || 1, r2 = Number(SELLM.ratios[1]) || 1;
    const c1 = costTotal - altCost, c2 = altCost;
    const div2 = 100 / (100 + oh2) - (Number(SELLM.target) || 0) / 100, den2 = (c1 * r1 + c2 * r2) * (1 + oh2 / 100);
    const adj2 = (div2 > 0 && den2 > 0) ? ((c1 + c2) / div2) / den2 : 1;
    const p1 = FILE_CALC.xround((r1 * adj2 - 1) * 100, 0), p2 = FILE_CALC.xround((r2 * adj2 - 1) * 100, 0);
    const s1 = c1 > 0 ? ceil100(ceil100(c1 * (1 + p1 / 100)) * (1 + oh2 / 100)) : 0;
    const s2 = c2 > 0 ? ceil100(ceil100(c2 * (1 + p2 / 100)) * (1 + oh2 / 100)) : 0;
    sellBeforeLabor = sellMfgOnly = sellWithInstall = s1 + s2;
    sellPct = { mat: p1, prod: 0, inst: 0, alt: p2 }; sellAdj = adj2; sellTarget = Number(SELLM.target) || 0;
  } else if (SELLM) {
    // ── สูตรราคาขายตามไฟล์ถอดทุน v20.1 (เป้ากำไรสุทธิ + ค่าดำเนินการ 30%) ──
    //   เจ้าของสั่ง 3 ก.ย.69 "เอาตามไฟล์ ทำทั้งหมด" · ยันด้วยชุด ส่งต่อ-เว็บ (tests.json)
    const target = SELLM.shape === 'single' ? roofTargetOf(SELLM, material, prod.id) : SELLM.target;
    const ratios = (SELLM.shape === 'single' && /^กระจก/.test(String(material || '')) && SELLM.ratioMaterialGlass)
      ? [SELLM.ratioMaterialGlass, SELLM.ratios[1], SELLM.ratios[2]] : SELLM.ratios;
    // perLeaf = ชีตคิดราคา "ต่อบาน" (หารก่อนปัดร้อย) แล้วค่อยคูณจำนวนบานเป็นราคารวม — บานตู้ Futuretech
    const nLeaf = SELLM.perLeaf ? Math.max(1, P) : 1;
    const S = sellFromTarget({
      mat: costTotal / nLeaf, labProd: laborProd / nLeaf, labInst: laborInstall / nLeaf,
      target, ratios, overheadPct: SELLM.overheadPct, shape: SELLM.shape, matAdjPct: SELLM.matAdjPct,
    });
    sellBeforeLabor = S.beforeLabor * nLeaf; sellMfgOnly = S.mfgOnly * nLeaf; sellWithInstall = S.withInstall * nLeaf;
    sellPct = S.pct; sellAdj = S.adj; sellTarget = target;
    if (S.parts) sellParts_ = { mat: round2(S.parts.mat * nLeaf), prod: round2(S.parts.prod * nLeaf), inst: round2(S.parts.inst * nLeaf) };
  } else {
    // prod.altSell = ก้อนที่ขายด้วยกำไรของตัวเอง ปัดร้อยแยกก้อน (อลูทึบ B29/B30: ไส้ ทุน×(1+กำไร%) + เส้นคาด/ค่าแปะ ทุน×1.5)
    const altPct = (prod.altSell && altCost > 0) ? (Number(prod.altSell.pct) || 0) : null;
    sellBeforeLabor = altPct != null
      ? ceil100((costTotal - altCost) * (1 + pctMat / 100)) + ceil100(altCost * (1 + altPct / 100))
      : ceil100(costTotal * (1 + pctMat / 100));
    sellMfgOnly = sellBeforeLabor + ceil100(laborProd * (1 + pctProd / 100));
    sellWithInstall = sellMfgOnly + ceil100(laborInstall * (1 + pctInst / 100));
    sellParts_ = { mat: sellBeforeLabor, prod: sellMfgOnly - sellBeforeLabor, inst: sellWithInstall - sellMfgOnly };
    // ค่าดำเนินการ % — ไฟล์ถอดทุน v20 บวกทับราคาขายอีกชั้น (ช่อง "ค่าดำเนินการ %" ท้ายชีต)
    //   สูตรในไฟล์: ขายผลิต = ปัดร้อย( (ขายวัสดุ + ขายค่าแรงผลิต) × (1+op%) )
    //               ขาย+ติดตั้ง = ขายผลิต + ปัดร้อย( ขายค่าแรงติดตั้ง × (1+op%) )
    //   เปิดทีละรุ่นด้วย prod.opCostPct — รุ่นที่ไม่ตั้งไว้ ราคาไม่ขยับ (เจ้าของสั่งพอร์ตเฉพาะบานยก 31 ส.ค.69)
    const opPct = Number(prod.opCostPct) || 0;
    if (opPct > 0) {
      const instSell = sellWithInstall - sellMfgOnly;
      sellMfgOnly = ceil100(sellMfgOnly * (1 + opPct / 100));
      sellBeforeLabor = ceil100(sellBeforeLabor * (1 + opPct / 100));
      sellWithInstall = sellMfgOnly + ceil100(instSell * (1 + opPct / 100));
    }
    // ส่วนลดปริมาณระแนง/รั้ว (R3.9 ranaeDisc) — ลดเฉพาะค่าของ(งานผลิต) ไม่ลดค่าติดตั้ง
    if (prod.ranaeDisc) {
      const d = area > 30 ? 0.15 : area > 20 ? 0.11 : area > 15 ? 0.08 : area > 10 ? 0.05 : 0;
      if (d > 0) {
        const inst = sellWithInstall - sellMfgOnly;          // ค่าติดตั้ง (ไม่ลด)
        const before = sellMfgOnly;
        sellBeforeLabor = ceil100(sellBeforeLabor * (1 - d));
        sellMfgOnly = ceil100(sellMfgOnly * (1 - d));
        sellWithInstall = sellMfgOnly + inst;
        lines.push({ cat: 'discount', name: 'ส่วนลดปริมาณ ' + Math.round(d * 100) + '% (พื้นที่ ' + round2(area) + ' ตร.ม.)', qty: 1, unit: '', unitPrice: round2(-(before - sellMfgOnly)), amount: round2(-(before - sellMfgOnly)) });
      }
    }
  }

  // prod.sellAs = "ขายราคาเดียวกับอีกรุ่น" ที่ขนาดเท่ากัน — ทุนยังคิดจากของจริงของรุ่นนี้ (กำไรที่โชว์จึงเป็นของจริง)
  //   ผนังไอโซวอล ขายเท่าผนังสมาร์ทบอร์ด (เจ้าของสั่ง 24 พ.ย.69 "ราคา Isowall ขายเท่า SMB เลย") · ออปชั่น/ค่าทาสีเพิ่มของรุ่นนี้ยังบวกทับตามปกติ
  let sellAsInfo = null;
  if (prod.sellAs && prod.sellAs.prod && !opt._inner) {
    const ref = computeCost(PB, prod.sellAs.prod, { ...opt, form: prod.sellAs.form, material: undefined, glassType: undefined, spec: {}, addons: {}, _inner: true });
    if (ref && ref.sell && ref.sell.withInstall > 0) {
      sellBeforeLabor = ref.sell.beforeLabor; sellMfgOnly = ref.sell.mfgOnly; sellWithInstall = ref.sell.withInstall;
      sellParts_ = { mat: sellBeforeLabor, prod: sellMfgOnly - sellBeforeLabor, inst: sellWithInstall - sellMfgOnly };
      sellAsInfo = { id: prod.sellAs.prod.id, name: prod.sellAs.prod.name, form: prod.sellAs.form || '' };
    }
  }

  // (6) ออปชั่นเสริม (add-on) — แต่ละตัวเป็นบรรทัดราคาแยก บวกเข้ายอดขาย (ราคา R3.9 ยังไม่ถอดทุน · flag)
  // computeAddon คืน object เดียว หรือ array (มอเตอร์ = หลายบรรทัด: ตัวมอเตอร์+ฟันเฟือง+เซนเซอร์)
  // r.cost (ถ้ามี) = ทุนจริง (มอเตอร์/ออโต้ ถอดจาก "ราคาออโต้") → ไม่ใช่ ÷2 · ไม่มี = R3.9 ทุน≈ขาย÷2
  let selAddons = opt.addons || {};
  let addonTotal = 0, addonCostExplicit = 0, addonSellImplicit = 0;
  let fixedSellTotal = bomFixSell, fixedSellCost = bomFixCost;   // มอเตอร์ขายฟิก (ไม่ผ่านสูตรกำไร) — เริ่มจากตัวที่ฝังในสูตรบาน
  //   ctx ก้อนเดียวตลอดลูป — ออปชั่นทีหลังต้องรู้ว่าออปชั่นก่อนหน้าขึ้นบรรทัดจริงไปแล้วหรือยัง
  // ── น้ำหนักบาน (ไว้ให้มอเตอร์เลือกขนาดเองตามน้ำหนัก) ──────────────────
  //   อลู = ความยาวตัดจริง × กก./ม. (จากคอลัมน์ กก./เส้น ในไฟล์ถอดทุน)
  //   กระจก = พื้นที่ × ความหนา × 2.5 กก./ตร.ม./มม.
  //   ⚠ แผ่นมุงหลังคา (ชินโคร์/ไวนิล/โพลี/เมทัลชีท) ไฟล์ยังไม่มีน้ำหนัก → ยังไม่นับ ต้องเตือน
  const gMM = isPanelGlass || isRoofSheet ? 0 : glassMM(glassType);
  //   แผ่นหลังคาแทนกระจก: น้ำหนัก = พื้นที่ × กก./ตร.ม. ของแผ่น (ตารางเดียวกับหลังคา) · แผ่นที่ยังไม่มีเลข = เตือน
  const rsKgM2 = isRoofSheet ? roofSheetKgPerSqm(PB, glassType) : 0;
  const glassKg = (gMM > 0 ? glassArea * gMM * GLASS_KG_PER_M2_MM : 0) + (rsKgM2 > 0 ? glassArea * rsKgM2 : 0) + (litArea > 0 ? litArea * glassMM(litGlassType) * GLASS_KG_PER_M2_MM : 0);
  // แผ่นมุงหลังคา — พื้นที่ที่ปูจริง × กก./ตร.ม. (เจ้าของให้เลข 8 ก.ย.69 · เมทัลชีทยังไม่ให้ = ไม่คิด เตือนแทน)
  const WS = prod.weightSpec || null;
  let sheetKg = 0, sheetKgMoving = 0;
  if (WS) {
    const rgMM = roofGlassSel ? glassMM(glassPriceKey(roofGlassSel)) || glassMM(roofGlassSel) : 0;
    const kgm2 = rgMM > 0 ? rgMM * GLASS_KG_PER_M2_MM : (PB.ROOFMAT_KG || {})[material];
    if (kgm2 > 0) {
      sheetKg = (val(WS.sheetArea) || 0) * kgm2;
      sheetKgMoving = WS.movingSheetArea ? (val(WS.movingSheetArea) || 0) * kgm2 : sheetKg;
    } else if (material) {
      sheetNoKg.unshift('แผ่นมุง "' + material + '" ยังไม่มีน้ำหนัก/ตร.ม. ในไฟล์');
    }
  }
  const weightTotal = aluKgReal + glassKg + sheetKg + boxKgAll;
  const weight = {
    alu: round2(aluKgReal), glass: round2(glassKg), glassMM: gMM, sheet: round2(sheetKg), box: round2(boxKgAll),
    total: round2(weightTotal), panels: P || 1, perPanel: round2(weightTotal / Math.max(1, P || 1)),
    // น้ำหนักที่มอเตอร์ต้องลากจริง (หลังคาเลื่อน = เฉพาะส่วนเลื่อน ไม่ใช่ทั้งผืน) · รุ่นอื่น = ทั้งชุด
    load: WS ? round2(sheetKgMoving + boxKgMoving) : round2(weightTotal),
    // เผื่อความปลอดภัย — ใช้ได้ไม่เกิน % นี้ของพิกัดมอเตอร์ (เจ้าของสั่ง 8 ก.ย.69 "เผื่อ")
    loadPct: Number(PB.MOTOR_LOAD_PCT) > 0 ? Number(PB.MOTOR_LOAD_PCT) : 80,
    // สิ่งที่ยังไม่ได้นับ — หน้าจอต้องบอกให้เห็น ไม่ใช่เงียบ
    missing: [
      ...(gMM === 0 && glassArea > 0 && !isPanelGlass && !isRoofSheet ? ['กระจก "' + glassType + '" อ่านความหนาไม่ออก'] : []),
      ...(isRoofSheet && glassArea > 0 && !(rsKgM2 > 0) ? [glassDisplayName(glassType) + ' ยังไม่มีน้ำหนัก/ตร.ม. ในไฟล์'] : []),
      // แผ่นแทนกระจก (คอมโพสิต/ลูกฟูก/เกล็ด Z) — ไฟล์ถอดทุนมีแต่ราคา ไม่มีน้ำหนัก/ตร.ม. เหมือนแผ่นมุงหลังคา
      //   29 ต.ค.69: แผ่นลูกฟูก = เส้น JR01994 ในกองอลู มีน้ำหนักแล้ว → ไม่ต้องเตือน
      ...(isPanelGlass && glassArea > 0 && glassType !== 'แผ่นลูกฟูก' ? ['แผ่น "' + glassType + '" ยังไม่มีน้ำหนัก/ตร.ม. ในไฟล์'] : []),
      ...sheetNoKg,   // ข้อความเต็มมาแล้วจากจุดที่เจอ (แผ่นมุง / โครงกล่อง / เหล็ก)
      ...(kgMissing.length ? ['เส้นอลูไม่มี กก./เส้น ' + kgMissing.length + ' บรรทัด'] : []),
    ],
  };
  const addonCtx = { W, H, P, area, opt, PB, prodId: prod.id, prodAddons: prod.addons || [], motorAdded: false, weight, lookLump: !lookReal };
  // prod.noAddons = ปุ่มที่เอาออกจากรุ่นนี้แล้ว (ขายซ้ำกับตัวเลือกที่เป็นวัสดุจริงในรุ่น เช่น ครอบวงกบอลูเหมา R3.9 ใน บานเปิด/ครอบวงกบไม้)
  //   ใบเสนอเก่าที่เลือกไว้ "ยังคิดราคาเดิม" (ไม่ให้ราคาใบเก่าหายเงียบตอนเปิดแก้) — UI ไม่ให้กดใหม่
  // 1 ธ.ค.69 เจ้าของสั่ง: SlimLux ช่องสเปค "ราง = ซ่อนราง" / "คานซัพพอร์ท = เสริมคาน" ต้องบวกเงินเอง
  //   เดิมช่องสเปคแค่เปลี่ยนข้อความในใบเสนอ (2 ต.ค.69 "ใส่ราคาเองไปก่อน") ส่วนปุ่มของเสริมชื่อเดียวกันบวกเงิน → เซลล์เลือกช่องบนแล้วไม่ถูกคิดเงิน
  //   เลือกช่องสเปค = เท่ากับกดปุ่ม (ซ่อนราง 5,000 · เสริมคาน 4,000 +500/ม.ที่เกิน 3 ม.) · กดทั้งสองที่ = คิดครั้งเดียว
  if ((prod.specOpts || []).some((o) => o.key === 'slxrail') && (opt.spec || {}).slxrail === 'ซ่อนราง' && (prod.addons || []).includes('inner_track')) selAddons = { ...selAddons, inner_track: 'yes' };
  if ((prod.specOpts || []).some((o) => o.key === 'slxbeam') && (opt.spec || {}).slxbeam === 'เสริมคานซัพพอร์ท' && (prod.addons || []).includes('beam_support')) selAddons = { ...selAddons, beam_support: 'yes' };
  const addonIds = [...(prod.addons || []), ...(prod.noAddons || []).filter((a) => selAddons[a] && selAddons[a] !== 'none' && !(prod.addons || []).includes(a))];
  for (const ad of addonIds) {
    const rr = computeAddon(ad, selAddons[ad], addonCtx);
    if (!rr) continue;
    if (MOTOR_ADDON_IDS.includes(ad) && (Array.isArray(rr) ? rr : [rr]).some((r) => r && r.cat !== 'warn' && r.amount > 0))
      addonCtx.motorAdded = true;
    for (const r of (Array.isArray(rr) ? rr : [rr])) {
      if (!r) continue;
      if (r.cat === 'warn') { lines.push({ cat: 'warn', name: r.label, amount: 0 }); continue; }   // คำเตือน (เช่น มอเตอร์เกินพื้นที่) — โชว์ ไม่บวกเงิน
      if (r.amount > 0) {
        // fixedSell = ชีตเขียน "ขายฟิก ไม่ผ่านกำไร" (มอเตอร์หลังคาเลื่อน / ประตูรั้ว / เดินไฟ)
        //   ทุนเข้า "ทุนรวม" ตามปกติ แต่ไม่เข้าฐานคิดกำไร · ราคาขายบวกทับตอนท้าย
        if (r.fixedSell) { fixedSellTotal += r.amount; fixedSellCost += (r.cost || 0); lines.push({ cat: 'addon', name: r.label, qty: r.qty || 1, unit: r.unit || '', unitPrice: r.unitPrice || r.amount, amount: round2(r.amount), ...(r.cost != null ? { cost: round2(r.cost) } : {}), fixedSell: true }); continue; }
        addonTotal += r.amount;
        if (r.cost != null) addonCostExplicit += r.cost;     // ทุนจริง (มอเตอร์ ฯลฯ)
        else addonSellImplicit += r.amount;                  // R3.9 → ÷2
        // cost = ทุนจริงของชุดออโต้ (ชีตราคาออโต้) — ติดไปกับบรรทัดด้วย ให้หน้าจอ/เทสตรวจได้ว่าตรงไฟล์
        //   ไม่มีทุนจริง (เหมา R3.9) → cost = ขาย ÷ 2 + est:true — ตาราง "ค่าของ" ต้องแจกแจงให้เห็น (เจ้าของสั่ง 29 ต.ค.69)
        lines.push({ cat: 'addon', name: r.label, qty: r.qty || 1, unit: r.unit || '', unitPrice: r.unitPrice || r.amount, amount: round2(r.amount), ...(r.cost != null ? { cost: round2(r.cost) } : { cost: round2(r.amount / 2), est: true }) });
      }
    }
  }
  // (6b) ค่าทาสีผนังเพิ่มเติม (R3.9 wallpaintprice · กรอกมือ · sell-based · default 0 = ไม่มีผล) — ผนัง G3
  const _wpp = +((opt.spec || {}).wallpaintprice) || 0;
  if (_wpp > 0) { lines.push({ cat: 'addon', name: 'ค่าทาสีผนังเพิ่มเติม (R3.9)', qty: 1, unit: 'งาน', unitPrice: _wpp, amount: _wpp, cost: round2(_wpp / 2), est: true }); addonTotal += _wpp; addonSellImplicit += _wpp; }
  // ผนังอลูลูกฟูก (prod.sheetBakeFin): คิดค่าอบสีเฉพาะ "สีที่ต้องอบ" (สีอบพิเศษ/ลายไม้อบพิเศษ) ด้วยเรต R3.9 ค่าสีลูกฟูก/ตร.ม. · คอมโพสิตไม่คิด
  //   เจ้าของเคาะ 30 ต.ค.69 "ลูกฟูกคิดค่าอบสีถ้ามีอบ ส่วนคอมโพสิตไม่คิด" — ใช้ทั้งหน้าหลักและห้องกระจก (G6 เลิกบวก frameColorRate ให้สองรุ่นนี้)
  //   cat 'panel' = อยู่ในตารางค่าของ แต่ไม่ขึ้นเป็นรายการบนใบเสนอ (สีขึ้นที่ "อลูมิเนียม สี…" อยู่แล้ว)
  if (prod.sheetBakeFin && (color === 'special' || color === 'woodSpecial') && area > 0) {
    const fin = corrugatedFinRate(color, opt.colorKey);
    if (fin > 0) {
      const amt = round2(fin * area);
      lines.push({ cat: 'panel', name: 'ค่าอบสีแผ่นลูกฟูก ' + colorDisp + ' (เหมา R3.9)', qty: round2(area), unit: 'ตร.ม.', unitPrice: fin, amount: amt, cost: round2(amt / 2), est: true });
      addonTotal += amt; addonSellImplicit += amt;
    }
  }
  // #1 แผ่นคอมโพสิต/เกล็ด Z แทนกระจก (sell-based) — บวกเข้ายอดขาย + ถอดทุนที่ markup กลาง (เหมือน add-on R3.9)
  //   29 ต.ค.69: ต้องมีบรรทัดในตาราง "ค่าของ" (cat 'panel' ไม่ใช่ 'addon' → ไม่ไปโผล่เป็นรายการบนใบเสนอ · ราคาแฝงในราคาสินค้าเหมือนเดิม)
  if (panelSell > 0) {
    addonTotal += panelSell; addonSellImplicit += panelSell;
    lines.push({ cat: 'panel', name: glassType + ' แทนกระจก (เหมา R3.9)', qty: round2(glassArea), unit: 'ตร.ม.', unitPrice: round2(panelSell / Math.max(glassArea, 1e-9)), amount: round2(panelSell), cost: round2(panelSell / 2), est: true });
  }
  //   รุ่นที่มี "ขายขั้นต่ำ/ชุด" (Shower) → บวกออปชั่นหลังเช็คขั้นต่ำ (R3.9) ไม่ให้ขั้นต่ำ 14,000 ดูดส่วนของออปชั่น (เข้ามุม +3,000 / อุปกรณ์ดำ +4,000)
  //   13 ต.ค.69 ตาม R3.9: เดิมบวกก่อนเช็คขั้นต่ำ → บานตาย 80×200 เลือกเข้ามุมได้ขายเพิ่มแค่ 2,000
  const addonAfterFloor = !!((R41N ? (r41AnyEdit ? null : SELL_RAW) : SELLM) || {}).floor;
  if (addonTotal > 0 && !addonAfterFloor) { sellBeforeLabor += addonTotal; sellMfgOnly += addonTotal; sellWithInstall += addonTotal; }
  // ราคาตายตัวไซซ์เล็ก (ชีตเขียน "ราคาขาย/ชุด — ถ้าพื้นที่ < N ตร.ม.") — ทับราคาที่คำนวณได้
  const SMF = R41N ? (r41AnyEdit ? null : SELL_RAW) : SELLM;
  if (SMF && SMF.small && !r41NetLock && area > 0 && area < SMF.small.maxArea && sellWithInstall > 0) {
    const k = SMF.small.price / sellWithInstall;
    sellWithInstall = SMF.small.price;
    sellMfgOnly = ceil100(sellMfgOnly * k); sellBeforeLabor = ceil100(sellBeforeLabor * k);
  }
  // ราคาขายขั้นต่ำ/ชุด (ชีต Shower แถว 54) — บานตาย 14,000 · มีบานเปิด/เลื่อน 15,000
  if (SMF && SMF.floor) {
    const min = /บานเปิด|บานเลื่อน/.test(String(form || '')) ? SMF.floor.withDoor : SMF.floor.base;
    if (sellWithInstall < min) { sellMfgOnly = ceil100(sellMfgOnly * (min / Math.max(1, sellWithInstall))); sellWithInstall = min; }
  }
  if (addonAfterFloor && addonTotal > 0) { sellBeforeLabor += addonTotal; sellMfgOnly += addonTotal; sellWithInstall += addonTotal; }
  // ── ราคาขายมอเตอร์แก้มือ (เจ้าของ 12 ก.ย.69 "ยังไม่มีช่องแก้ราคามอเตอร์แยก แบบเพิ่มกำไรมอเตอร์") ──
  //   opt.motorSell = ราคาขายมอเตอร์ทั้งก้อน (บาท) · opt.motorPct = % กำไรจาก "ทุนมอเตอร์" (ปัดร้อยเหมือนสูตรไฟล์)
  //   กรอกบาทชนะ % · ไม่กรอกทั้งคู่ = ราคาตามไฟล์ (ชีตราคาออโต้ ช่องขายขั้นต่ำ) เหมือนเดิมเป๊ะ
  //   ⚠ มอเตอร์ยังอยู่นอกฐานกำไรค่าของเสมอ — กด +/- % กำไรทุน ราคามอเตอร์ต้องไม่ขยับ
  const fixedSellBase = fixedSellTotal;   // ราคามอเตอร์ตามไฟล์ (ก่อนแก้มือ) — หน้าจอโชว์เทียบให้เห็น
  const mSellManual = Number(opt.motorSell) > 0 ? Number(opt.motorSell) : null;
  const mPctRaw = opt.motorPct;
  const mPct = (mPctRaw !== '' && mPctRaw != null && Number.isFinite(Number(mPctRaw))) ? Number(mPctRaw) : null;
  //   % ที่ทำให้ราคาติดลบ (เช่น −150%) = ไม่รับ · ต้องไม่ติดธง "แก้ราคาเอง" ด้วย ไม่งั้นจอขึ้นว่าแก้แล้วทั้งที่ราคาเท่าไฟล์ (QA 12 ก.ย.69)
  const motorTargetRaw = mSellManual != null ? mSellManual
    : (mPct != null && fixedSellCost > 0 ? ceil100(fixedSellCost * (1 + mPct / 100)) : null);
  const motorTarget = (motorTargetRaw != null && motorTargetRaw >= 0 && fixedSellTotal > 0) ? motorTargetRaw : null;
  if (motorTarget != null) {
    const k = motorTarget / fixedSellTotal;
    const fx = lines.filter((l) => l.fixedSell);
    let acc = 0;
    for (const l of fx) {
      if (l.sellFixed != null) { l.sellFixed = round2(l.sellFixed * k); acc += l.sellFixed; }   // มอเตอร์ที่ฝังในสูตรบาน (บรรทัดโชว์ทุนใน amount)
      else { l.amount = round2(l.amount * k); l.unitPrice = round2((l.unitPrice || 0) * k); acc += l.amount; }
    }
    // เศษปัดสตางค์ลงบรรทัดสุดท้าย — ผลรวมรายบรรทัดต้องเท่ายอดที่กรอกเป๊ะ (คนบวกเลขในใบเสนอตรวจได้)
    const diff = round2(motorTarget - acc);
    if (Math.abs(diff) >= 0.01 && fx.length) {
      const last = fx[fx.length - 1];
      if (last.sellFixed != null) last.sellFixed = round2(last.sellFixed + diff);
      else { last.amount = round2(last.amount + diff); last.unitPrice = round2(last.amount / Math.max(1, last.qty || 1)); }
    }
    fixedSellTotal = motorTarget;
  }
  // มอเตอร์ขายฟิก — บวกท้ายสุด ไม่ผ่านกำไร (ชีต "★ ราคาขาย ... + IF(เลื่อน, ค่ามอเตอร์ขาย, 0)")
  if (fixedSellTotal > 0) { sellMfgOnly += fixedSellTotal; sellWithInstall += fixedSellTotal; }
  // ก้อนแสดงผล: ทุกอย่างที่มาทีหลัง (ของเสริม/ราคาตายตัว/ขั้นต่ำ/มอเตอร์) ลงที่ก้อน "ค่าของ"
  //   ค่าแรง 2 ก้อนต้องนิ่งตามสูตรไฟล์เสมอ — ยอดรวม 3 ก้อนยังเท่าราคาขายจริงทุกบาท
  if (sellParts_) sellParts_ = { ...sellParts_, mat: round2(sellWithInstall - sellParts_.prod - sellParts_.inst) };
  // ราคาขายส่ง (ผลิตอย่างเดียว ไม่ไปติดตั้ง) — ลดจากยอดรวมอีก % ตามนโยบายขายส่ง (เจ้าของสั่ง 7 ส.ค.69)
  //   คิดจากยอด "ขายผลิตอย่างเดียว" ที่รวมของเสริมแล้ว → ราคาที่ลูกค้าเห็น = ราคาผลิต − 10%
  //   ⚠ sellMfgOnly ตัวเดิมต้องคงไว้เป็นค่าตามชีตคิดทุน (ด่าน verify-r40 เทียบตัวนี้) — ส่วนลดเป็นชั้นนโยบาย แยกกัน
  const wsPct = PB.WHOLESALE_DISCOUNT_PCT != null ? Number(PB.WHOLESALE_DISCOUNT_PCT) : 0;
  //   30 ต.ค.69 เจ้าของเคาะ: ส่วนลดขายส่ง "ยกเว้นมอเตอร์" — ก้อนมอเตอร์ขายฟิก (fixedSellTotal) ไม่โดนลด
  const sellMfgOnlyNet = wsPct > 0 ? ceil100((sellMfgOnly - fixedSellTotal) * (1 - wsPct / 100)) + fixedSellTotal : sellMfgOnly;
  // ทุนออปชั่น = ทุนจริง(มอเตอร์) + ถอดทุนจากราคาขาย R3.9 ตาม markup กลาง (÷(1+กำไร%) · เดิม ÷2 ตายตัว=ผูก 100% · แก้ 1ก.ค. ให้ขยับ markup ไม่เพี้ยน) · ที่ 100% = เท่าเดิม
  //   13 ต.ค.69 (ออดิตออปชั่น): กลับไป ÷2 ตายตัวทุกรุ่น — ตั้งแต่ขายด้วยตาราง R4.1 แล้ว PB.PROFIT.mat ไม่ใช่กำไรค่าของจริงอีก
  //   (ของจริงอยู่ที่ R41.matPct) ทำให้ "ทุน" ของออปชั่นเหมาตัวเดียวกันต่างกันตามรุ่น (ยูโร ÷1.8 · SlimLux ÷2.2 · SMS ÷2) ทั้งที่เป็นของชิ้นเดียวกัน
  //   ÷2 = สมมติฐาน R3.9 (ราคาขาย R3.9 ≈ ทุน×2) · ไม่กระทบราคาขาย กระทบแค่ "ทุนในระบบ/กำไร" ที่โชว์
  const addonCost = round2(addonCostExplicit + fixedSellCost + addonSellImplicit / 2);
  const costBase = sellCostOverride != null ? sellCostOverride : costTotal;
  const costTotalOut = round2(costBase + addonCost);
  return {
    input: { W, H, P, form, area: round2(area), color, colorName: colorDisp, material, glassType, brand, mult: round3(mult), profitPct, installProfitPct, sheetColor: opt.sheetColor || '', roofMat: !!opt.roofMat },
    cost: {
      alu: round2(aluCost), bake: round2(bakeCost), openOven, glass: round2(glassCost),
      hardware: round2(hwCost), consum: round2(consumCost + addonCost), total: costTotalOut,
    },
    profit: round2(sellWithInstall - costTotalOut),  // กำไร (ขาย − ทุน)
    // บานเลื่อนเดี่ยว: หน้าจอ/ใบเสนอเอาไปเขียนบอก "บานกว้างเท่าไหร่ · รางยาวเท่าไหร่" (null = ไม่ใช่บานเดี่ยว)
    rail: singleSlide ? { panelM: round2(W), lenM: round2(RW), auto: !(railLenIn > 0), clamped: railLenIn > 0 && railLenIn < W } : null,
    sellAs: sellAsInfo,   // ขายราคาเดียวกับรุ่นไหน (null = คิดราคาขายของตัวเอง)
    _costCore: round2(costTotal),   // ทุนค่าของก่อนออปชั่น — ใช้เทียบค่าสีสต็อกกับสีขาว (colourExtra)
    glassArea: round2(glassArea), aluKg: round2(aluKg), weight,
    profit3: sellPct || { mat: pctMat, prod: pctProd, inst: pctInst },   // % ที่ใช้จริง (หน้าจอเอาไปโชว์/แก้)
    // ก้อนมอเตอร์ (ขายฟิก ไม่ผ่านกำไรค่าของ) — หน้าจอโชว์ ทุน/ขาย/กำไร + ช่องแก้ราคา (เจ้าของ 12 ก.ย.69)
    motor: fixedSellTotal > 0 || fixedSellCost > 0
      ? { sell: round2(fixedSellTotal), cost: round2(fixedSellCost), profit: round2(fixedSellTotal - fixedSellCost),
          pct: fixedSellCost > 0 ? round2((fixedSellTotal / fixedSellCost - 1) * 100) : null,
          edited: motorTarget != null, fileSell: round2(motorTarget != null ? fixedSellBase : fixedSellTotal) }
      : null,
    // สูตรราคาขายตามไฟล์: เป้ากำไรสุทธิ + ตัวปรับอัตโนมัติ + ค่าดำเนินการ (null = รุ่นที่ยังใช้สูตรเดิม)
    sellModel: r41Info ? { r41: true, ...r41Info, small: (SELL_RAW && SELL_RAW.small) || null, fixedSell: fixedSellTotal || 0 }
      : SELLM ? { target: sellTarget, adj: sellAdj, overheadPct: SELLM.overheadPct, shape: SELLM.shape, small: SELLM.small || null, fixedSell: fixedSellTotal || 0 } : null,
    // อุปกรณ์จากใบตัด: ใช้จริงไหม + รหัสไหนยังไม่ตั้งราคาในสโตร์ (หน้าจอเอาไปเตือน)
    hwFromCutlist: !!hwLines, hwMissing,
    aluFromCutlist: !!(opt.aluLines && opt.aluLines.length),
    // รหัสที่ยังใช้ "ราคาจากไฟล์ถอดทุน" (สโตร์ยังไม่ตั้งราคา) — หน้าจอเตือนให้ไปตั้งในสโตร์
    hwFileFallback: (hwLines || []).filter((it) => (Number(it.qty) || 0) > 0 && hwFromFile(it))
      .map((it) => ({ sku: String(it.sku || '').toUpperCase(), name: it.name })),
    costPerSqm: area > 0 ? round2(costTotal / area) : 0,
    labor: { prod: round2(laborProd), install: round2(laborInstall) },
    laborCalc: { ...laborShow, key: laborKey || '', area: round2(area), panels: P },
    // mfgOnly = ตามสูตรชีตคิดทุน (อย่าเอาไปโชว์/ขึ้นใบตรง ๆ) · mfgOnlyNet = ราคาขายส่งจริงหลังลด wholesalePct
    sell: { beforeLabor: sellBeforeLabor, mfgOnly: sellMfgOnly, mfgOnlyNet: sellMfgOnlyNet, withInstall: sellWithInstall, wholesalePct: wsPct,
      // 3 ก้อนสำหรับแสดงผล — ค่าแรงตรงสูตรเป๊ะ · ค่าของรับเศษปัดร้อย (ดู sellParts)
      parts: sellParts_ },
    lines,
  };
}

// ราคาจาก PB section (แอดมินแก้ได้) — ref="STEEL.box1" → PB.STEEL.box1 · ไม่มี = null (ใช้ price เดิม fallback)
function refPrice(PB, ref) { const i = ref.indexOf('.'); if (i < 0) return null; const sec = PB[ref.slice(0, i)]; if (!sec) return null; const v = sec[ref.slice(i + 1)]; return (typeof v === 'number') ? v : null; }
// ราคาขายมอเตอร์/ออโต้ — ขาย = max(ceil100(ทุน×2.5), floor) · ตัวมอเตอร์ floor=6,000 (เซอร์วิสแพง) · อะไหล่ floor=0 (พี่เคาะ 30มิ.ย.)
// ⚠ เลิกใช้กับชุดออโต้แล้ว (เหลือไว้เผื่อของเก่า) — ชีตถอดทุนเขียนกำกับหัวบล็อกว่า
//   "— ชุด auto (ออปชั่น) — บวกเข้าทุน × กำไร%" คือ เอาทุนบวกเข้าค่าของ แล้วคูณกำไร% ปกติ
//   ไม่ใช่ ×2.5 ขั้นต่ำ 6,000 (กติกาเก่า R3.9) — เจ้าของยืนยัน 3 ก.ย.69 "ราคาเป็นราคาทุน ใส่ไปเลย ค่าของสุดท้ายเรา ×2"
function motorSell(cost, floor = 6000) { return Math.max(ceil100((+cost || 0) * 2.5), floor); }
/** ราคาขายชุดออโต้/มอเตอร์ = ทุน × (1 + กำไร%) ตามชีต "— ชุด auto (ออปชั่น) — บวกเข้าทุน × กำไร%" */
function autoSell(cost, ctx) {
  const pct = Number(ctx && ctx.opt && ctx.opt.profitPct);
  return ceil100((+cost || 0) * (1 + (Number.isFinite(pct) ? pct : 100) / 100));
}
/**
 * ราคาขายตามไฟล์ถอดทุน v20.1 — บล็อกท้ายชีตคิดทุนทุกรุ่น
 * ─────────────────────────────────────────────────────────────────────────────
 *   🎯 กำไรสุทธิที่ต้องการ %  = เป้าหมาย (หลังหักค่าดำเนินการแล้ว)
 *   สัดส่วนกำไร วัสดุ·ผลิต·ติดตั้ง = ratio ล็อกไว้ต่อรุ่น
 *   ตัวปรับอัตโนมัติ (adj) = แก้ย้อนจากเป้าหมาย → กำไร 3 ก้อนเปลี่ยนตามขนาดงาน (ตรึงเป็นค่าคงที่ไม่ได้)
 *   ค่าดำเนินการ % (30) = บวกทับราคาขาย · ในไฟล์เขียน "ราคาขาย × 30 ÷ 130"
 *
 * 2 ทรงสูตร
 *   bucket = ชีตบาน — ปัดร้อยทีละก้อน (วัสดุ+ผลิต) → ×(1+ค่าดำเนินการ) · ติดตั้งคิดแยกแล้วบวก
 *   single = ชีตหลังคา — รวมก้อนเดียวแล้วค่อย ×(1+ค่าดำเนินการ) · วัสดุใช้ adj ตรง ๆ ไม่ปัด %
 */
/**
 * matAdjPct = "ปรับกำไรค่าของ %" ต่อรุ่น — ชั้นบาง ๆ ทับเฉพาะฝั่งวัสดุ (ค่าแรงไม่ขยับ)
 *   เจ้าของสั่ง 9 ก.ย.69 หลังเทียบกับ ★ ตารางราคาขาย R4.1 ว่า "ทุนใกล้แล้ว แต่ราคาขายยังไม่ใกล้
 *   ให้ปรับ % กำไรค่าของ" · เก็บใน PB.SELL.products[id].matAdjPct
 *   ⚠ ไม่แตะสูตร v20.1 เดิม — verify-sell เรียก sellFromTarget ตรง ๆ ไม่ส่งค่านี้ จึงยังคุมสูตรฐานอยู่
 */
/**
 * แยกราคาขายเป็น 3 ก้อนสำหรับ "แสดงผล" — ค่าแรงคิดด้วยสูตรของตัวเองเป๊ะ ค่าของรับเศษ
 *   กฎเจ้าของ: ปรับกำไรได้เฉพาะค่าของ · ค่าแรงต้องตรงไฟล์ · ใช้สูตรเดียวกันทุกก้อน
 *   (สูตรในไฟล์ปัดร้อย "ก้อนวัสดุ+ผลิต" รวมกันก่อนคูณค่าดำเนินการ → เอามาลบกันตรง ๆ
 *    จะได้ค่าแรงเพี้ยนจาก % ของตัวเอง 100-300 บาท · เจ้าของเจอเอง 9 ก.ย.69)
 *   ทั้ง 3 ก้อนยังบวกกันได้เท่าราคาขายจริงเสมอ
 */
function sellParts(total, labProd, labInst, pP, pI, oh) {
  const prod = ceil100(ceil100(labProd * (1 + pP / 100)) * (1 + oh / 100));
  const inst = ceil100(ceil100(labInst * (1 + pI / 100)) * (1 + oh / 100));
  return { mat: round2(total - prod - inst), prod, inst };
}

// ── ตาราง R4.1 ──────────────────────────────────────────────────────────────
//   ข้อมูลอยู่ใน PB.R41 (สร้างด้วย scripts/gen-r41-table.mjs จาก PDF ของเจ้าของ)
//   หลังคาหลายด้าน/กลาสเฮ้าส์ = โครงเดียวกับหลังคาเพิง/จั่ว → ใช้จุดอ้างอิงของรุ่นแม่
// woodjamb (ครอบวงกบไม้ · รุ่นใหม่ v1) ใช้เรตค่าแรง "บานเปิด (ยูโร)" ตามชีตคิดทุน → ยืมแถว R4.1 ของบานเปิดมาใช้
const R41_ALIAS = { roof_multi: 'roof', glasshouse: 'roof', glasshouse_multi: 'roof', gable_multi: 'roof_gable',
  solid_slide_euro: 'bansolid', solid_slide_sms: 'bansolid' };   // โซลิดแบบเลื่อน: ค่าแรง/กำไร "คิดเท่าโซลิด" (เจ้าของเคาะ 9 พ.ย.69)
export function r41Key(id) { return R41_ALIAS[id] || id; }
// ยืมแถวค่าแรงของรุ่นอื่น (ไม่ยืม % ค่าของ): ครอบวงกบไม้ = บานเปิด (ยูโร) — 16 ก.ย.69 เคยใส่ใน R41_ALIAS แล้วหลุดตอน merge
//   ⚠ ถ้าไม่มี → sellModel ว่าง ค่าแรงขาย = ทุน (กำไร 0%) เจ้าของเจอ 13 ต.ค.69
const R41_LABOR_ALIAS = { woodjamb: 'open_door' };
export function r41Nodes(PB, id) {
  const L = PB && PB.R41 && PB.R41.labor;
  const n = L && L[R41_LABOR_ALIAS[id] || r41Key(id)];
  return n && n.length ? n : null;
}
/** ตัวแยกแบบย่อยในตาราง — แบบที่ค่าแรงขาย/กำไรค่าของต่างกันจริงในตาราง */
export function r41VariantKey(prod, material, spec, form) {
  const id = r41Key(prod.id);
  if (id === 'roof' || id === 'roof_gable' || id === 'roof_slide' || id === 'frameless_door') return String(material || '');
  if (id === 'louver') return String((spec && spec.rnBox) || '');
  if (id === 'gate') return String((spec && spec.gslat) || 'ระแนง');
  if (id === 'shower') return String(form || '');
  if (id === 'bansolid') return String((spec && spec.solidLayer) || 'โซลิด 2 ชั้น');
  return '';
}
/**
 * จุดอ้างอิงที่ใกล้สุด — แบบย่อยเดียวกันก่อน · ไซซ์เล็ก (ราคาตายตัว) แยกกอง
 *   เทียบด้วยทุนค่าแรงก้อนนั้น · ทุนเท่ากัน (ค่าแรงเหมาต่อชุด เช่น บานเปลือยติดตั้ง 3,675 ทุกขนาด)
 *   → เลือกแถวที่พื้นที่ใกล้สุด แล้วค่อยจำนวนบาน (ตารางขายไม่เท่ากันแม้ทุนเท่ากัน)
 */
function r41Pick(nodes, vk, small, cKey, cost, area, panels) {
  if (!(cost > 0)) return null;
  let pool = nodes.filter((n) => (n[cKey] || 0) > 0);
  if (!pool.length) return null;
  const sameVk = pool.filter((n) => (n.vk || '') === vk); if (sameVk.length) pool = sameVk;
  const sameSmall = pool.filter((n) => !!n.small === !!small); if (sameSmall.length) pool = sameSmall;
  const key = (n) => [Math.abs(n[cKey] - cost) > 1 ? Math.abs(n[cKey] - cost) : 0,
    Math.abs((n.w * n.h) / 10000 - (Number(area) || 0)), Math.abs((n.p || 1) - (Number(panels) || 1))];
  let best = pool[0], bk = key(best);
  for (const n of pool) {
    const k = key(n);
    if (k[0] < bk[0] || (k[0] === bk[0] && (k[1] < bk[1] - 1e-9 || (Math.abs(k[1] - bk[1]) <= 1e-9 && k[2] < bk[2])))) { best = n; bk = k; }
  }
  return best;
}
/** ขนาดตรงตาราง (ทุนต่างไม่เกิน 1 บาท) = เลขในตารางเป๊ะ · ไม่ตรง = ทุน × ตัวคูณของจุดอ้างอิง */
function r41Sell(node, cKey, sKey, cost) {
  if (!(cost > 0) || !node) return 0;
  if (Math.abs(node[cKey] - cost) <= 1) return node[sKey];
  return Math.round(cost * node[sKey] / node[cKey]);
}
/** % กำไรค่าของตั้งต้น — ตั้งต่อรุ่น ("_") และแยกแบบย่อยได้ (หลังคาแต่ละวัสดุ)
 *  PB.R41.matPctBySize[รุ่น][แบบย่อย|"_"] = [[พื้นที่ ตร.ม., %], …] — รุ่นที่ % เดียวคุมทุกขนาดไม่ได้
 *    (เจ้าของเคาะ 12 ต.ค.69 "ตั้ง % แยกตามช่วงขนาด") → ไล่ค่าเส้นตรงระหว่างจุด · นอกช่วง = ค่าปลาย · ปัดเป็น % เต็ม
 *    จุด = % ที่ทำให้ยอดรวมชนตาราง R4.1 ที่ขนาดนั้น (scripts/fit-r41-matpct.mjs) */
export function r41MatPct(PB, id, vk, area, panels) {
  const S = PB && PB.R41 && PB.R41.matPctBySize && PB.R41.matPctBySize[r41Key(id)];
  let pts = S && ((vk && S[vk]) || S._);
  // แยกตามจำนวนบานด้วย ({ p2: [...], p3: [...] }) — ตาราง R4.1 บานเลื่อนมี 2/3/4 บานสลับกัน % คนละชุด
  //   จำนวนบานที่ตารางไม่มี → ใช้ชุดของจำนวนบานที่ใกล้สุด
  if (pts && !Array.isArray(pts) && typeof pts === 'object') {
    const ks = Object.keys(pts).map((k) => Number(k.slice(1))).filter(Number.isFinite);
    const want = Number(panels) || 1;
    const near = ks.sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b)[0];
    pts = near != null ? pts['p' + near] : null;
  }
  if (Array.isArray(pts) && pts.length && area > 0) {
    if (area <= pts[0][0]) return pts[0][1];
    const last = pts[pts.length - 1];
    if (area >= last[0]) return last[1];
    for (let i = 1; i < pts.length; i++) {
      const [a1, p1] = pts[i - 1], [a2, p2] = pts[i];
      if (area <= a2) return Math.round(p1 + (p2 - p1) * (area - a1) / (a2 - a1));
    }
  }
  const M = PB && PB.R41 && PB.R41.matPct && PB.R41.matPct[r41Key(id)];
  if (M == null) return 100;
  if (typeof M === 'number') return M;
  if (vk && M[vk] != null) return M[vk];
  return M._ != null ? M._ : 100;
}
/** กำไรสุทธิเป้า (%) ของรุ่น/แบบย่อย จาก ★ ตารางราคาขาย R4.1 — PB.R41.net (scripts/set-r41-net.mjs) · ไม่มี = null (ใช้ % ค่าของเดิม) */
export function r41Net(PB, id, vk) {
  const N = PB && PB.R41 && PB.R41.net && PB.R41.net[r41Key(id)];
  if (N == null) return null;
  if (typeof N === 'number') return N;
  if (vk && N[vk] != null) return N[vk];
  return N._ != null ? N._ : null;
}
/** เป้ากำไรแยก ของ/ผลิต/ติดตั้ง (%) จากหัวตาราง R4.1 "ตั้ง 63/65/62%" — PB.R41.parts (set-r41-net.mjs) · ไว้โชว์เทียบ ไม่ใช้คิดราคา */
export function r41Parts(PB, id, vk) {
  const N = PB && PB.R41 && PB.R41.parts && PB.R41.parts[r41Key(id)];
  if (!N) return null;
  if (Array.isArray(N)) return N;
  return (vk && N[vk]) || N._ || null;
}
export function sellFromTarget({ mat, labProd, labInst, target, ratios, overheadPct = 30, shape = 'bucket', matAdjPct = 0 }) {
  const mk = 1 + (Number(matAdjPct) || 0) / 100;
  const oh = Number(overheadPct) || 0, BASE = 100 / (100 + oh);
  const [rM, rP, rI] = ratios;
  const total = mat + labProd + labInst;
  const denom = (mat * rM + labProd * rP + labInst * rI) * (1 + oh / 100);
  const div = BASE - (Number(target) || 0) / 100;
  //  เป้ากำไรสูงกว่าเพดาน (BASE) = สูตรระเบิด → กันไว้ ใช้ adj = 1 (เท่ากับ ratio ล้วน)
  const adj = (div > 0 && denom > 0) ? (total / div) / denom : 1;
  const pP = Math.round((rP * adj - 1) * 100), pI = Math.round((rI * adj - 1) * 100);
  // กำไรค่าของที่ใช้จริง = ตัวคูณจากไฟล์ × ตัวปรับของรุ่น (matAdjPct) — ปัดเป็น % เต็มแล้วใช้ตัวนี้คิดเงิน
  //   ต้องเป็นตัวเดียวกับที่โชว์บนหน้าจอ ไม่งั้นเลขที่เห็นกับราคาที่ได้ไม่ตรงกัน
  const pM = Math.round(((1 + (rM * adj - 1)) * mk - 1) * 100);
  if (shape === 'single') {
    // ชีตหลังคา D25: ROUNDUP(ROUNDUP(วัสดุ×ratio×adj + ผลิต×(1+%) + ติดตั้ง×(1+%)) × (1+ค่าดำเนินการ))
    const inner = ceil100(mat * rM * adj * mk + labProd * (1 + pP / 100) + labInst * (1 + pI / 100));
    const mfg = ceil100(ceil100(mat * rM * adj * mk + labProd * (1 + pP / 100)) * (1 + oh / 100));
    const allS = ceil100(inner * (1 + oh / 100));
    return { beforeLabor: ceil100(ceil100(mat * rM * adj * mk) * (1 + oh / 100)), mfgOnly: mfg, withInstall: allS,
      parts: sellParts(allS, labProd, labInst, pP, pI, oh), pct: { mat: pM, prod: pP, inst: pI }, adj };
  }
  const matSell = ceil100(mat * (1 + pM / 100));
  const makePart = ceil100(matSell + ceil100(labProd * (1 + pP / 100)));
  const withOverhead = ceil100(makePart * (1 + oh / 100));
  const installPart = ceil100(ceil100(labInst * (1 + pI / 100)) * (1 + oh / 100));
  const all = withOverhead + installPart;
  return { beforeLabor: ceil100(matSell * (1 + oh / 100)), mfgOnly: withOverhead, withInstall: all,
    parts: sellParts(all, labProd, labInst, pP, pI, oh), pct: { mat: pM, prod: pP, inst: pI }, adj };
}

/** เป้ากำไรหลังคา — เลือกตามวัสดุก่อน แล้วค่อยทรง (ชีต B63-B67 · E66/E67 สำหรับทรงเลื่อน) */
export function roofTargetOf(SM, material, prodId) {
  const t = SM.targets || {};
  const m = String(material || '');
  const sliding = prodId === 'roof_slide';
  const gable = prodId === 'roof_gable' || prodId === 'gable_multi';
  if (/^กระจก/.test(m)) return sliding ? t.glassSlide : t.glass;
  if (m.startsWith('เมทัลชีท')) return sliding ? t.metalSlide : t.metal;
  if (sliding) return t.slide;
  return gable ? t.gable : t.lean;
}

/**
 * รุ่นนี้ "มีมอเตอร์อยู่จริง" หรือยัง — ใช้ตัดสินว่าโชว์/คิดเงินของต่อพ่วงมอเตอร์ได้ไหม
 * ต้องตรงกับ motorPicked() ใน AddonsSection.tsx (แก้ที่ไหนต้องแก้คู่กัน)
 *   ประตูรั้ว/ม่านซิป = มอเตอร์อยู่ในชุดเสมอ (gate_motor = ตัวเพิ่ม · zip_motor = เลือกรุ่นมอเตอร์)
 */
export const MOTOR_ADDON_IDS = ['motor', 'slide_motor', 'slide_auto', 'awn_auto', 'banklet_motor', 'gate_motor', 'zip_motor', 'velora_motor'];
export function motorPicked(ctx) {
  const ads = ctx.prodAddons || [], A = (ctx.opt && ctx.opt.addons) || {}, spec = (ctx.opt && ctx.opt.spec) || {};
  // ประตูรั้ว: มอเตอร์อยู่ในชุดเสมอ "ยกเว้นเลือกแบบมือผลัก" (BOM ตัดมอเตอร์ออกเมื่อ drive = มือผลัก)
  if (ads.includes('gate_motor')) return !String(spec.drive || '').includes('มือผลัก');
  // ม่านซิป: มอเตอร์อยู่ในชุดเสมอ ยกเว้นเลือก "มือดึงล้วน" (manual)
  if (ads.includes('zip_motor')) return String((ctx.opt && ctx.opt.motor) || A.zip_motor || '') !== 'manual';
  // ⚠ ต้องเป็น "ขึ้นบรรทัดมอเตอร์จริงแล้ว" ไม่ใช่แค่ผู้ใช้ติ๊กไว้
  //   เช่น ถอดมอเตอร์ออกทีหลังแต่เซนเซอร์ยังติ๊กค้าง → ของต่อพ่วงต้องหายตามไปด้วย
  // 17 ก.ย.69 เจ้าของสั่ง: เลือกรุ่นที่ไม่ตรงเงื่อนไข ให้คิดราคาได้ (ติดคำเตือนที่ชื่อบรรทัดแทน)
  //   ⇒ เคส "เกินพิกัด" ขึ้นบรรทัดมอเตอร์จริงแล้ว เซนเซอร์กันฝนจึงไม่หายอีก
  //   (ทำได้เพราะ addons ของทุกรุ่นเรียง "มอเตอร์ก่อน ของต่อพ่วงทีหลัง" เสมอ — ดู products.mjs)
  return !!ctx.motorAdded;
}
function motorCost(PB, key, fallback) { const v = PB && PB.MOTOR && PB.MOTOR[key]; return (typeof v === 'number') ? v : fallback; }
/**
 * ราคาขายมอเตอร์ — ชีต "ราคาออโต้" คอลัมน์ "ขายขั้นต่ำ" (เจ้าของเติมเอง 5 ก.ย.69)
 *   เจ้าของสั่ง: "มอเตอร์คิดแยกกับการคูณกำไรรวม เป็นราคาขายเลย — แต่อยากให้แสดงราคาทุนด้วย แค่ไม่เอามาคิด"
 *   ⇒ ทุกบรรทัดมอเตอร์เป็น fixedSell: ทุนยังโชว์และเข้า "ทุนรวม" แต่ไม่เข้าฐานคิดกำไร
 *     ราคาขาย = เลขในตารางตรง ๆ (ช่างแซก/SlimLux = สูตรตัวคูณ) กด +/- กำไร ราคามอเตอร์นิ่ง
 */
/**
 * เลือกขนาดมอเตอร์ตามน้ำหนักที่ต้องยก — 80/300/1500 ในไฟล์คือ "น้ำหนักที่รับได้ (กก.)"
 *   ยึดน้ำหนัก "ทั้งชุด" ไม่ใช่ต่อบาน เพราะมอเตอร์ยกทั้งชุดพร้อมกัน (เฟี้ยมยกพับซ้อนแล้วยกทีเดียว)
 *   เทียบกับกฎเดิมในเว็บ "80 กก. ใช้ได้ ≤3.5 ตร.ม." → กระจก 6 มม. 3.5 ตร.ม. = 52.5 กก. + อลู ≈ 70 กก. (สอดคล้องกัน)
 * คืน { kw, kg } · เลือกไม่ได้คืน { warn } — ห้ามเดาเมื่อน้ำหนักยังไม่ครบ
 */
export function pickMotorByWeight(weightOrCtx, sizes) {
  const w = (weightOrCtx && (weightOrCtx.weight || (weightOrCtx.total != null ? weightOrCtx : null))) || null;
  if (!w) return { warn: '⚠️ เลือกมอเตอร์อัตโนมัติไม่ได้ — ยังไม่มีข้อมูลน้ำหนัก' };
  if (w.missing && w.missing.length) return { warn: '⚠️ เลือกมอเตอร์อัตโนมัติไม่ได้ — น้ำหนักยังไม่ครบ: ' + w.missing.join(' · ') };
  const kg = w.load != null ? w.load : w.total;
  if (!(kg > 0)) return { warn: '⚠️ เลือกมอเตอร์อัตโนมัติไม่ได้ — คำนวณน้ำหนักได้ 0 กก.' };
  // เผื่อความปลอดภัย — เจ้าของสั่ง 8 ก.ย.69 "เผื่อ" · ใช้ได้ไม่เกิน MOTOR_LOAD_PCT% ของพิกัด
  const pct = (w.loadPct > 0 ? w.loadPct : 80) / 100;
  for (const sz of sizes) if (kg <= Number(sz) * pct) return { kw: String(sz), kg: round2(kg), pct: Math.round(pct * 100) };
  return { warn: '⚠️ น้ำหนักที่ต้องยก ' + round2(kg) + ' กก. เกินมอเตอร์ตัวใหญ่สุด (' + sizes[sizes.length - 1] + ' กก. × เผื่อ ' + Math.round(pct * 100) + '% = ' + round2(sizes[sizes.length - 1] * pct) + ' กก.) — แบ่งบานหรือเลือกมอเตอร์เอง' };
}
/**
 * รุ่นนี้ "ได้มอเตอร์จริง" ไหม เมื่อเลือกขนาดเป็น sel — ใช้ร่วมกัน UI กับ engine (ห้ามเขียนซ้ำ)
 *   auto = คิดน้ำหนักได้ครบและมีขนาดที่รับไหว · เลือกเอง = น้ำหนัก (ถ้ารู้) ต้องไม่เกินพิกัด
 *   ⚠ ถ้า UI กับ engine เห็นไม่ตรงกัน = เซนเซอร์กันฝนโผล่ให้ติ๊ก แต่ราคาหายเงียบ (QA จับได้ 8 ก.ย.69)
 */
/**
 * มอเตอร์บานกระทุ้ง — เลือกรุ่นตาม "กว้าง × ยื่น" ต่อ 1 บาน (เจ้าของให้ตาราง 9 ก.ย.69)
 *   กว้าง/บาน = กว้างรวม ÷ จำนวนบาน · ยื่น = ความสูงบาน (ระยะที่โช้ค/โซ่ต้องดัน)
 *   sel = 'auto' → ไล่ตาม PB.AWN_MOTOR_ORDER เลือกตัวแรกที่ขนาดเข้าเกณฑ์
 *   ขนาดไม่เข้าเกณฑ์ = คืน warn พร้อมบอกว่ารุ่นไหนใช้ได้ (ห้ามคิดเงินให้เงียบ ๆ)
 *   คืน { key, model, pw, ph, auto } · ไม่ได้เลือก = {} · เลือกไม่ได้ = { warn }
 */
export function awnMotorPick(sel, W, H, P, PB) {
  const s = String(sel || '');
  if (!s || s === 'none') return {};
  const T = (PB && PB.AWN_MOTOR) || {};
  const order = (PB && PB.AWN_MOTOR_ORDER) || Object.keys(T);
  const pw = round2((Number(W) || 0) * 100 / Math.max(1, Number(P) || 1));
  const ph = round2((Number(H) || 0) * 100);
  const fits = (m) => m && pw >= m.min[0] && pw <= m.max[0] && ph >= m.min[1] && ph <= m.max[1];
  const sizeTxt = (m) => m.min[0] + '×' + m.min[1] + ' ถึง ' + m.max[0] + '×' + m.max[1] + ' ซม.';
  if (s === 'auto') {
    for (const k of order) if (fits(T[k])) return { key: k, model: T[k], pw, ph, auto: true };
    return { warn: '⚠️ บาน ' + pw + '×' + ph + ' ซม. (กว้าง×ยื่น ต่อบาน) ไม่มีรุ่นไหนทำได้ — '
      + order.map((k) => T[k] && T[k].label + ' ' + sizeTxt(T[k])).filter(Boolean).join(' · ') };
  }
  const m = T[s];
  if (!m) return {};
  if (!fits(m)) {
    // 17 ก.ย.69 เจ้าของสั่ง "อยากให้เลือกได้ แม้ไม่ตรงเงื่อนไข ตอนนี้ล็อกไม่ให้คิดราคา"
    //   เดิมคืน warn เปล่า = ไม่มี key → เอนจินไม่คิดเงิน และออปชั่นร่วม (เซนเซอร์กันฝน) หายตามไปด้วย
    //   ตอนนี้คืนรุ่นที่เลือกตามปกติ แต่แนบ over ไว้ให้ติดคำเตือนที่ชื่อบรรทัด/ป้ายใต้ปุ่ม
    const okList = order.filter((k) => fits(T[k])).map((k) => T[k].label);
    const over = '⚠️ ' + m.label + ' ทำได้ ' + sizeTxt(m) + ' — บานนี้ ' + pw + '×' + ph + ' ซม. (กว้าง×ยื่น ต่อบาน)'
      + (okList.length ? ' · ใช้ได้: ' + okList.join(', ') : ' · ไม่มีรุ่นไหนทำได้ ต้องแบ่งบาน');
    return { key: s, model: m, pw, ph, auto: false, over };
  }
  return { key: s, model: m, pw, ph, auto: false };
}

export function motorSizeOk(sel, weight, sizes) {
  const s = String(sel || '');
  if (!s || s === 'none') return false;
  if (s === 'auto') return !pickMotorByWeight(weight, sizes).warn;
  const w = weight && !(weight.missing || []).length ? (weight.load != null ? weight.load : weight.total) : 0;
  const pct = (weight && weight.loadPct > 0 ? weight.loadPct : 80) / 100;
  return !(w > 0 && w > Number(s) * pct);
}

function motorFixSell(PB, key, fallback) { const v = PB && PB.MOTORSELL && PB.MOTORSELL[key]; return (typeof v === 'number') ? v : fallback; }
/**
 * มอเตอร์ / ชุดออโต้ ที่แต่ละรุ่นเลือกได้ — ตรงกับชีต "ราคาออโต้" ในไฟล์ถอดทุน (หมวดใครหมวดมัน)
 * ใช้โชว์บนหน้าเทียบ เพื่อตรวจว่า "ขึ้นตามประเภทบาน ไม่ขึ้นมั่ว" (เจ้าของสั่ง 3 ก.ย.69)
 * ⚠ ราคาทุกตัว = ทุน (ตามชีต) · ราคาขาย = ทุน × กำไร% เหมือนค่าของอื่น
 */
export function autoSetsFor(PB, prod) {
  if (!prod) return [];
  const C = (k, fb) => motorCost(PB, k, fb);
  const ads = prod.addons || [], out = [];
  const row = (group, label, cost, note) => out.push({ group, label, cost: round2(cost), note: note || '' });
  if (ads.includes('motor')) {
    const ship = C('บานยก ค่าส่ง', 1700);
    row('บานยก / เฟี้ยมยก', 'ยก 80 กก.', C('บานยก ยก80', 4500) + ship, 'รวมค่าส่ง 1,700');
    row('บานยก / เฟี้ยมยก', 'ยก 300 กก.', C('บานยก ยก300', 12500) + ship, 'รวมค่าส่ง 1,700');
  }
  if (ads.includes('slide_motor')) {
    const ship = C('หลังคาเลื่อน ค่าส่ง', 1700);
    for (const [k, key, fb] of [['80', 'หลังคาเลื่อน ยก80', 4500], ['300', 'หลังคาเลื่อน ยก300', 12500], ['1500', 'หลังคาเลื่อน ยก1500', 13325]])
      row('หลังคาเลื่อน', 'ยก ' + k + ' กก.', C(key, fb) + ship, 'รวมค่าส่ง 1,700' + (k === '1500' ? ' · รวมฟันเฟือง+เซนเซอร์อัตโนมัติ' : ''));
    row('หลังคาเลื่อน', 'ฟันเฟือง (เฉพาะ 1500)', C('ฟันเฟือง/ม.', 340), 'บาท/ม. × ระยะเลื่อน');
    row('หลังคาเลื่อน', 'เซนเซอร์กันฝน', C('เซนเซอร์กันฝน', 1100), 'เลือก มี/ไม่มี ได้ทุกรุ่น');
  }
  if (ads.includes('rain_sensor')) row('ออปชั่นร่วม', 'เซนเซอร์กันฝน', C('เซนเซอร์กันฝน', 1100), 'เลือกได้ทุกมอเตอร์ (ยกเว้น SlimLux)');
  if (ads.includes('banklet_motor')) row('บานเกล็ด 38.1', 'มอเตอร์บานเกล็ด', C('บานเกล็ด', 1800), 'ไม่มีค่าส่ง');
  if (ads.includes('velora_motor')) {
    row('Velora บานเปิดสลิม', 'มอเตอร์ Kuangdi', C('Velora Kuangdi', 6800), 'บาท/บาน + ค่าส่ง 1,700 ครั้งเดียว · ขาย 20,000/บาน');
    row('Velora บานเปิดสลิม', 'สแกนหน้า (ระบบสั่งงาน)', C('Velora สแกนหน้า', 2750), 'เลือก 1 ใน 2');
    row('Velora บานเปิดสลิม', 'Touch Switch (ระบบสั่งงาน)', C('Velora Touch', 100), 'เลือก 1 ใน 2');
  }
  if (ads.includes('awn_auto')) {
    for (const [l, k, fb] of [['โช็ค เปิด 50', 'กระทุ้ง โช้ค50', 3575], ['โช็ค เปิด 80', 'กระทุ้ง โช้ค80', 3725], ['โซ่เดี่ยว 50', 'กระทุ้ง โซ่เดี่ยว50', 1900], ['โซ่คู่ 50', 'กระทุ้ง โซ่คู่50', 2600]])
      row('บานกระทุ้ง', l, C(k, fb), '× จำนวนบาน + ค่าส่ง 1,700 ครั้งเดียว');
    row('บานกระทุ้ง', 'อุปกรณ์พิเศษ (โช็ค 2 ตัว)', C('กระทุ้ง อุปกรณ์พิเศษ', 600), 'บวกเมื่อใช้โช็ค ≥ 2 บาน');
  }
  if (ads.includes('slide_auto')) {
    const br = Array.isArray(prod.autoBrands) ? prod.autoBrands : ['evecca', 'changsaek', 'slimlux'];
    if (br.includes('evecca')) {
      row('เลื่อน SMS/ยูโร', 'Evecca (จีน)', C('เลื่อน Evecca', 13480) + C('เลื่อน Evecca ค่าส่ง', 1700), 'รวมค่าส่ง 1,700 · 1 บาน');
      row('เลื่อน SMS/ยูโร', 'สายพาน Evecca', C('เลื่อน Evecca สายพาน/ม.', 75), 'บาท/ม. = กว้าง×2');
      row('เลื่อน SMS/ยูโร', 'ออป Smart lock', C('เลื่อน Evecca Smart lock', 6500), 'ออปชั่น');
    }
    if (br.includes('changsaek')) {
      row('เลื่อน SMS/ยูโร', 'ช่างแซก', C('เลื่อน ช่างแซก', 8000), 'ไม่มีค่าส่ง · ทั้งก้อน × จำนวนบาน สูงสุด 3');
      row('เลื่อน SMS/ยูโร', 'เซฟตี้ตาแมว', C('เลื่อน ช่างแซก ตาแมว', 1000), 'บังคับคู่ช่างแซก');
      row('เลื่อน SMS/ยูโร', 'ราง ช่างแซก', C('เลื่อน ช่างแซก ราง/ม.', 950), 'บาท/ม. = กว้างช่อง');
      row('เลื่อน SMS/ยูโร', 'ออป Touch Switch', C('เลื่อน ช่างแซก Touch', 1000), 'ออปชั่น');
      row('เลื่อน SMS/ยูโร', 'ออป Infrared', C('เลื่อน ช่างแซก Infrared', 9000), 'ออปชั่น');
    }
    if (br.includes('slimlux')) {
      row('SlimLux', 'ชุด SlimLux (บานแรก)', C('เลื่อน SlimLux ชุดแรก', 6900) + C('เลื่อน SlimLux ค่าส่ง', 1700), 'รวมค่าส่ง 1,700 (ไฟล์ v1 สูตร D57)');
      row('SlimLux', 'บานเพิ่ม', C('เลื่อน SlimLux บานเพิ่ม', 2250), 'บาท/บานเพิ่ม');
      row('SlimLux', 'ราง SlimLux', C('เลื่อน SlimLux ราง/ม.', 1100), 'บาท/ม. = กว้าง × จำนวนบาน');
      row('SlimLux', 'ออป สแกนหน้า', C('เลื่อน SlimLux สแกนหน้า', 2750), 'บังคับเลือก 1 ใน 2');
      row('SlimLux', 'ออป Touch Switch', C('เลื่อน SlimLux Touch', 100), 'บังคับเลือก 1 ใน 2');
    }
  }
  if (ads.includes('gate_motor')) {
    row('ประตูรั้ว', 'มอเตอร์ประตูรั้ว', C('ประตูรั้ว', 10000), '1 ตัวรวมในชุดแล้ว · เลือกเพิ่มได้');
    row('ประตูรั้ว', 'รีโมทประตูรั้ว', 500, 'บาท/ตัว — กรอกจำนวนในช่องรีโมท');
    row('ประตูรั้ว', 'เดินไฟ (เหมา)', C('ประตูรั้ว เดินไฟ', 2000), 'บาท/ชุด — เลือกในช่อง "เดินไฟ"');
  }
  if ((prod.consum || []).some((c) => c.name === 'มอเตอร์ระแนงหมุน'))
    row('ระแนงหมุน', 'มอเตอร์ระแนงหมุน', C('ระแนงหมุน', 1800), 'รวมส่งแล้ว · ปิดได้ที่ช่อง "ชุดมอเตอร์"');
  return out;
}

// ตารางราคามือจับ (แหล่งเดียว · ใช้ทั้ง engine คิดเงิน + UI โชว์ป้าย · แก้ที่เดียวตรงกัน)
export const CMECH_TIERS = {
  embed_door_normal: { p: 1050, l: 'ฝัง ประตู สีปกติ' }, embed_door_special: { p: 1470, l: 'ฝัง ประตู ชุบพิเศษ' },
  embed_window_normal: { p: 350, l: 'ฝัง หน้าต่าง สีปกติ' }, embed_window_special: { p: 490, l: 'ฝัง หน้าต่าง ชุบพิเศษ' },
  metro_door_normal: { p: 1000, l: 'เมโทร ประตู สีปกติ' }, metro_door_special: { p: 1400, l: 'เมโทร ประตู ชุบพิเศษ' },
  metro_window_normal: { p: 600, l: 'เมโทร หน้าต่าง สีปกติ' }, metro_window_special: { p: 840, l: 'เมโทร หน้าต่าง ชุบพิเศษ' },
  awn_normal: { p: 600, l: 'หลบมุ้ง สีปกติ' }, awn_special: { p: 840, l: 'หลบมุ้ง ชุบพิเศษ' },
};
export const STAINLESS_TIERS = { '30': { p: 1500, l: '30.5 ซม.' }, '45': { p: 2000, l: '45 ซม.' }, '60': { p: 2000, l: '60 ซม.' }, '80': { p: 2500, l: '80 ซม.' }, '100': { p: 3000, l: '100 ซม.' }, '120': { p: 3200, l: '120 ซม.' } };
// เรตออปชั่นราคาคงที่ (แหล่งเดียว · ใช้ทั้ง engine คิดเงิน + ป้ายปุ่ม UI) — แก้ที่นี่ที่เดียว ป้าย+ราคาขยับตรงกัน (ป้องกันป้ายโกหก)
// ── งานไฟ (ปุ่ม elec) — ราคาขายตรง (sell-based · ทุน = ขาย ÷ 2 แบบปุ่มเสริม R3.9) · แหล่งเดียวทั้ง engine + หน้าจอ ──
//   17 ก.ค.69 พัดลม/ฝาครอบ/สวิตซ์ (ทุกรุ่น) · 6 พ.ย.69 เจ้าของเพิ่ม ไฟเส้น LED / ดาวน์ไลท์ / ปลั๊ก / ชุดโคม (กันสาด ราวกันตก กลาสเฮ้าส์)
//   + สวิตซ์ไฟ 500 → 1,000/จุด ตามราคาใหม่ของเจ้าของ
export const ELEC_RATES = { fan8: 3000, fan10: 3000, cover: 1000, sw: 1000, ledIn: 600, ledOut: 900, dlBase: 3000, dlBaseN: 2, dlExtra: 1000, plug: 1000, plugCover: 2000, lamp: 500 };
export const ELEC_LAMPS = [
  ['lampTubeW', 'ชุดดวงโคมกระบอก สีขาว'], ['lampTubeB', 'ชุดดวงโคมกระบอก สีดำ'],
  ['lampBunW', 'ชุดดวงโคมซาลาเปา สีขาว'], ['lampBunB', 'ชุดดวงโคมซาลาเปา สีดำ'],
  ['lampRecW', 'ชุดดวงโคมฝังฝ้ากลม สีขาว'], ['lampRecB', 'ชุดดวงโคมฝังฝ้ากลม สีดำ'],
];
// รุ่นที่โชว์ช่องไฟส่องสว่าง (LED/ดาวน์ไลท์/ปลั๊ก/โคม) — กันสาด/หลังคาทุกทรง · ราวกันตก · กลาสเฮ้าส์
export const ELEC_LIGHT_PRODS = ['roof', 'roof_multi', 'roof_slide', 'roof_gable', 'gable_multi', 'glasshouse', 'glasshouse_multi', 'handrail'];
export const LED_NOTE = 'รวมรางไฟ + พ่วงปลั๊กไฟใกล้เคียง · ไม่รวมเดินไฟเข้าตู้เมน';
/** แถวงานไฟจากค่าที่กรอก (sel = { fan8, fan10, cover, sw, led:'in'|'out', ledArea, dl, plug, plugCover, lamp*… }) · area = พื้นที่งาน (ตร.ม.) */
export function elecRows(sel, area) {
  const s = sel || {}, R = ELEC_RATES, n = (k) => Math.max(0, Math.round(Number(s[k]) || 0));
  const rows = [
    { q: n('fan8'), label: 'พัดลมดูดอากาศ 8"', price: R.fan8, unit: 'ตัว' },
    { q: n('fan10'), label: 'พัดลมดูดอากาศ 10"', price: R.fan10, unit: 'ตัว' },
    { q: n('cover'), label: 'ฝาครอบกันแมลง 8"/10"', price: R.cover, unit: 'ตัว' },
  ];
  if (s.led === 'in' || s.led === 'out') {
    const a = Number(s.ledArea) > 0 ? Number(s.ledArea) : Number(area) || 0;
    rows.push({ q: Math.round(a * 100) / 100, label: (s.led === 'out' ? 'ไฟเส้น LED ภายนอก กันน้ำ IP65' : 'ไฟเส้น LED ภายใน') + ' (' + LED_NOTE + ')', price: s.led === 'out' ? R.ledOut : R.ledIn, unit: 'ตร.ม.' });
  }
  const dl = n('dl');
  if (dl > 0) {
    rows.push({ q: 1, label: 'เดินไฟดาวน์ไลท์ ' + Math.min(dl, R.dlBaseN) + ' ดวง (ใช้สวิตซ์ไฟเดิม)', price: R.dlBase, unit: 'ชุด' });
    if (dl > R.dlBaseN) rows.push({ q: dl - R.dlBaseN, label: 'เดินไฟดาวน์ไลท์เพิ่ม ' + (dl - R.dlBaseN) + ' จุด', price: R.dlExtra, unit: 'จุด' });
  }
  rows.push({ q: n('plug'), label: 'ปลั๊กไฟ แบบธรรมดา (ไม่มีฝาครอบ) ' + n('plug') + ' จุด', price: R.plug, unit: 'จุด' });
  rows.push({ q: n('plugCover'), label: 'ปลั๊กไฟ แบบมีฝาครอบ ' + n('plugCover') + ' จุด', price: R.plugCover, unit: 'จุด' });
  rows.push({ q: n('sw'), label: 'สวิตซ์ไฟ', price: R.sw, unit: 'จุด' });
  for (const [k, lbl] of ELEC_LAMPS) rows.push({ q: n(k), label: lbl + ' ' + n(k) + ' จุด', price: R.lamp, unit: 'จุด' });
  return rows.filter((x) => x.q > 0).map((x) => ({ ...x, amount: Math.round(x.q * x.price * 100) / 100 }));
}

export const ADDON_FLAT = { soft_close: 4000, sling: 2000, hide_beam: 4000, u_track: 4000, beam_support: 4000, hide_track: 4000, gate_curve: 4000, shower_black: 4000, shower_gold: 6000 };
// เรตฝ้าใต้หลังคา/ฝ้าในห้อง ฿/ตร.ม. ตามชนิด (R3.9 · +ฉนวน 600) — แหล่งเดียว ใช้ทั้ง engine (ceil_under) + app (G3/G6) · global หลัง deModule
export const CEIL_RATE = { 'ฉาบเรียบ': 480, 'อลูตัวซี': 2100, 'อลูไทยทิพย์': 2100, 'ไม้เทียม remood': 2600, 'ระแนงอลู 1×5': 3300, 'ระแนงอลู เว้นร่อง': 3700 };
// เกล็ด Z (บานเกล็ด) — ใช้ "แทนกระจก" หรือ "แผ่นทึบล่าง" · ราคา "ขาย"/ตร.ม. ตามขนาด + สีตามอลูหลัก (เจ้าของเคาะ 21ก.ค.69)
//   ฐาน = อบขาว/ดำ (white) · เปลี่ยนสี = +surcharge/ตร.ม. ตามหมวดค่าอบ (sell-based เหมือนแผ่นคอมโพสิต) · แหล่งเดียว ใช้ทั้งแทนกระจก+แผ่นทึบล่าง
export const Z_LOUVRE = {
  '1':   { base: 3600, label: 'เกล็ด Z 1"',   sur: { white: 0, sahara: 300, woodStock: 1000, special: 1500, woodSpecial: 2200 } },
  '1.6': { base: 4900, label: 'เกล็ด Z 1.6"', sur: { white: 0, sahara: 500, woodStock: 1600, special: 2200, woodSpecial: 3100 } },
};
export function zRate(size, color) {
  const z = Z_LOUVRE[size]; if (!z) return 0;
  return z.base + (z.sur[color] ?? 0);
}
function round2(x) { return Math.round((x + Number.EPSILON) * 100) / 100; }
function round3(x) { return Math.round((x + Number.EPSILON) * 1000) / 1000; }
function colorLabel(c) {
  return ({ white: 'อบขาว/ดำ', sahara: 'เทาซาฮาร่า', special: 'สีอบพิเศษ', woodSpecial: 'ลายไม้อบพิเศษ', woodStock: 'ลายไม้สต็อค' })[c] || c;
}

// ── ออปชั่นเสริม (add-on) — คืน {label,qty,unit,unitPrice,amount} หรือ null ถ้าไม่เลือก ──
// ราคาอ้างอิง R3.9 (ยังไม่ถอดทุน R4.0 · ติดป้าย "(R3.9)") — W,H เป็นเมตร
// เรตคาดตาราง (฿/ม.) ตามเกรดสีเฟรม — R3.9 GRID_RATE_BY_BAKE · UI (AddonsSection) import ตัวนี้ ห้ามก๊อปตารางไปไว้ที่อื่น
export const GRID_RATE_BY_BAKE = { white: 200, sahara: 200, woodStock: 250, special: 300, woodSpecial: 350 };
// ลายไม้ Fuji (Oak/Makha) = เรต "อบสีพิเศษ/Fuji" 300 ตาม R3.9 grid_bars (ไม่ใช่ 350 ของลายไม้อบพิเศษ ระบุรหัส) — 13 ต.ค.69 ตรวจกับ R3.9
//   ต้องส่ง colorKey มาด้วย เพราะ bake ของ Fuji = woodSpecial เหมือน "ลายไม้อบพิเศษ (ระบุรหัส)" แยกไม่ออกจากหมวดอย่างเดียว
export const GRID_RATE_BY_COLORKEY = { wood_fuji_oak: 300, wood_fuji_makha: 300 };
export function gridRateFor(bake, colorKey) { return (colorKey && GRID_RATE_BY_COLORKEY[colorKey]) || GRID_RATE_BY_BAKE[bake] || 200; }
// ค่าสีลูกฟูก ฿/ตร.ม. ตามสีอลูหลัก — R3.9 rn90FinRate (ci 2-3 ซาฮาร่า 400 · 4 Aztec 950 · 5-7 ลายไม้สต็อก 1,500 · 8/9/11 ลายไม้อบพิเศษ 2,200 · 10/12 อบพิเศษ/ชุบ 1,600)
//   ใช้กับ "ทึบล่างอลูลูกฟูก" (solid_panel) และ "แผ่นลูกฟูกแทนกระจก" — คอมโพสิตไม่คิดสี · UI import ตัวนี้ (แหล่งเดียว)
//   13 ต.ค.69 ตาม R3.9 (เดิม 3,500 ทุกสี = สีพิเศษขาด 400-2,200 ฿/ตร.ม.)
export const CORRUGATED_FIN_BY_COLORKEY = { sahara: 400, sahara_black: 400, aztec: 950, wood_teak: 1500, wood_maho: 1500, wood_whiteoak: 1500,
  special: 1600, plated: 1600, wood_special: 2200, wood_fuji_oak: 2200, wood_fuji_makha: 2200 };
export const CORRUGATED_FIN_BY_BAKE = { white: 0, sahara: 400, woodStock: 1500, special: 1600, woodSpecial: 2200 };
export function corrugatedFinRate(bake, colorKey) {
  if (colorKey && CORRUGATED_FIN_BY_COLORKEY[colorKey] != null) return CORRUGATED_FIN_BY_COLORKEY[colorKey];
  if (colorKey === 'white' || colorKey === 'black') return 0;
  return CORRUGATED_FIN_BY_BAKE[bake] || 0;
}
// ราวกันตกแบบที่ BOM มีราวจับบนอยู่แล้ว (เสาตั้ง+ราวจับอลู) — ปุ่ม "ราวจับด้านบน" ต้องซ่อน/ไม่คิดซ้ำ (UI import ตัวนี้ แหล่งเดียว)
export function handrailHasGrip(material) { return String(material || '').includes('เสาตั้ง'); }
export function computeAddon(id, sel, ctx) {
  if (sel == null || sel === 'none' || sel === false || sel === '') return null;
  const W = ctx.W, H = ctx.H;
  if (id === 'frame_wrap') {            // ครอบวงกบอลู (รอบวงกบ × เรตตามเกรดสี · Excel มด: 700/800/1,200/1,300)
    const sides = (sel === '4') ? 4 : 3;
    const perim = sides === 4 ? 2 * (W + H) : (2 * H + W);   // 3 ด้าน = บน+ข้าง 2 · 4 ด้าน = รอบ
    const bake = (ctx.opt && ctx.opt.color) || 'white';      // เกรดสีตามสีโครงหลัก
    const rate = ({ white: 700, sahara: 700, woodStock: 800, special: 1200, woodSpecial: 1300 })[bake] || 700;
    return { label: 'ครอบวงกบอลู ' + sides + ' ด้าน', qty: round2(perim), unit: 'ม.', unitPrice: rate, amount: perim * rate };
  }
  if (id === 'handrail_grip') {         // ราวจับด้านบน (R3.9: ยู 5หุน 500/ม. · กล่อง 1"×2" 600/ม. · W=ความยาว)
    const rate = sel === 'u5' ? 500 : sel === 'box' ? 600 : 0;
    if (rate <= 0) return null;
    // 13 ต.ค.69 (Excel ชีต "คิดทุน ราวกันตก"): แบบ "เสาตั้ง+ราวจับอลู" มีราวจับบน (กล่อง 1×1.6) อยู่ใน BOM แล้ว → ไม่คิดราวจับซ้ำ
    if (handrailHasGrip(ctx.opt && ctx.opt.material)) return null;
    return { label: 'ราวจับด้านบน (' + (sel === 'u5' ? 'ยู 5 หุน' : 'กล่อง 1"×2"') + ')', qty: round2(W), unit: 'ม.', unitPrice: rate, amount: round2(rate * W) };
  }
  if (id === 'closer') {                // โช้คอัพประตู (ทุกชนิด +5,000 · ชนิดพิมพ์ลงใบ · R3.9)
    const CL = { arm: 'โช้คแขนยื่น', slide: 'โช้ครางเลื่อน', fold: 'บานพับโช้ค', yes: 'โช้คอัพประตู' };
    const nm = CL[sel] || 'โช้คอัพประตู';
    return { label: nm + ' (R3.9)', qty: 1, unit: 'ชุด', unitPrice: 5000, amount: 5000 };
  }
  if (id === 'thresh') {                // ธรณี — หลังเต่า+Drop Seal +1,000 · หลังเต่า+สักหลาด/ไม่มีธรณี ฟรี (R3.9)
    if (sel === 'turtle') return { label: 'ธรณีหลังเต่า + Drop Seal (R3.9)', qty: 1, unit: 'ชุด', unitPrice: 1000, amount: 1000 };
    return null;   // turtle_felt (สักหลาด) / none (ไม่มีธรณี) / std (กันน้ำมาตรฐาน) = ฟรี +0
  }
  if (id === 'grid') {                  // คาดตาราง (เส้นนอน/ตั้ง × ความยาว × เรตสี + เส้นโค้ง × 3,000)
    // เรตตามสีเฟรมอัตโนมัติ จนกว่าผู้ใช้กดเลือกเอง (rateTouched) — บั๊กเดิม 13 ต.ค.69: UI โชว์ 300 สีพิเศษ แต่ engine คิด 200 เสมอ
    //   (UI ส่ง rate มาเฉพาะตอนกดเลือก · engine เลย fallback 200 ทุกสี) → ตารางเรตย้ายมาอยู่ที่นี่แหล่งเดียว UI import ไปใช้
    const nh = (sel.nh | 0), nv = (sel.nv | 0), nc = (sel.nc | 0);
    // 30 ต.ค.69: เส้นนอน/ตั้ง = ของจริงในกองอลู (gridLines ใน computeCost) → ตรงนี้เหลือแค่เส้นโค้ง (เหมา 3,000) · รุ่นขายเหมายังเหมาทั้งชุด
    if (!ctx.lookLump) {
      if (nc <= 0) return null;
      return { label: 'คาดตาราง เส้นโค้ง ' + nc + ' เส้น (R3.9)', qty: nc, unit: 'เส้น', unitPrice: 3000, amount: nc * 3000 };
    }
    const rate = sel.rateTouched && sel.rate > 0 ? +sel.rate : gridRateFor((ctx.opt && ctx.opt.color) || 'white', ctx.opt && ctx.opt.colorKey);
    // custom ความยาวเส้น (ม.) — เจ้าของเคาะ 17ก.ค.69: ตั้งขนาดเองได้ · ไม่ตั้ง = อัตโนมัติตามกว้าง/สูงบาน (พฤติกรรมเดิม · parity)
    const hLen = +sel.hLen > 0 ? +sel.hLen : W;
    const vLen = +sel.vLen > 0 ? +sel.vLen : H;
    const custom = (+sel.hLen > 0 || +sel.vLen > 0);
    const len = nh * hLen + nv * vLen, curveC = nc * 3000;
    if (len <= 0 && curveC <= 0) return null;
    return { label: 'คาดตาราง ' + nh + 'นอน+' + nv + 'ตั้ง' + (nc ? '+โค้ง ' + nc + 'เส้น' : '') + (custom ? ' (กำหนดขนาดเอง)' : '') + ' (R3.9)', qty: round2(len), unit: 'ม.', unitPrice: rate, amount: round2(len * rate + curveC) };
  }
  if (id === 'digihandle') {            // มือจับดิจิตอล (sel = ราคา จาก DIGI) · nc + บานเปิดยูโร → +โช้ค 5,000 (R3.9)
    const pr = +sel || 0;
    if (pr <= 0) return null;
    const ncAdd = (ctx.opt && ctx.opt.digiNc) ? 5000 : 0;
    const n = (ctx.opt && ctx.opt.handleQty > 0) ? Math.round(ctx.opt.handleQty) : 1;   // จำนวนชุด (เจ้าของเคาะ 24ส.ค.69) — default 1 = พฤติกรรมเดิม
    const unitPrice = pr + ncAdd;
    return { label: 'มือจับดิจิตอล' + (ncAdd ? ' +โช้ค 1 ตัว (บานหลัก)' : '') + (n > 1 ? ' × ' + n + ' ชุด' : '') + ' (R3.9)', qty: n, unit: 'ชุด', unitPrice, amount: unitPrice * n };
  }
  if (id === 'mosquito') {              // มุ้งบวกบาน — ใช้ราคา R4.0 จาก cost-engine มุ้ง (app คำนวณส่งมาทาง opt.mosquitoR4)
    const r4 = ctx.opt && ctx.opt.mosquitoR4;
    if (r4 && r4.amount > 0) return { label: r4.label + ' (R4.0)', qty: round2(ctx.area), unit: 'ตร.ม.', unitPrice: round2(r4.amount / (ctx.area || 1)), amount: r4.amount };
    // fallback (ถ้า app ไม่ส่ง R4.0 มา) — ราคา R3.9 ประมาณ
    const M = { small: { rate: 1700, min: 2400, label: 'มุ้งเฟรมเล็ก' }, big: { rate: 1500, min: 7200, label: 'มุ้งเฟรมใหญ่' }, safety: { rate: 5000, min: 5000, label: 'มุ้งนิรภัย' } };
    const m = M[sel]; if (!m) return null;
    return { label: m.label + ' (R3.9)', qty: round2(ctx.area), unit: 'ตร.ม.', unitPrice: m.rate, amount: Math.max(m.min, ctx.area * m.rate) };
  }
  // ── ออปชั่น R4.0 (ทุนจีน×2 · ไม่ติดป้าย R3.9) ──
  if (id === 'zip_smart') {             // ม่านซิป Smart Module (Wi-Fi/Voice/App) — ทุนจีน ¥80×5×2
    return { label: 'Smart Module (Wi-Fi/Voice/App)', qty: 1, unit: 'ชิ้น', unitPrice: 800, amount: 800 };
  }
  if (id === 'zip_remote') {            // ม่านซิป รีโมทเพิ่ม (Multi Frequency)
    const n = +sel || 0;
    return n > 0 ? { label: 'รีโมทเพิ่ม ' + n + ' ตัว (Multi)', qty: n, unit: 'ตัว', unitPrice: 400, amount: n * 400 } : null;
  }
  if (id === 'pullrod') {               // ก้านดึงมือ (มือดึงสำรองไฟดับ) 250/ชุด
    const n = +sel || 0;
    return n > 0 ? { label: 'ก้านดึงมือ (สำรองไฟดับ) ' + n + ' ชุด', qty: n, unit: 'ชุด', unitPrice: 250, amount: n * 250 } : null;
  }
  if (id === 'roof_zip') {              // ม่านซิปบนหลังคา (Skylight 100/120) — app คิดผ่าน computeCost(zipscreen) จริง ส่งเข้า opt.roofZipR4 (แบบ mosquito)
    const r4 = ctx.opt && ctx.opt.roofZipR4;
    if (!r4 || !(r4.amount > 0)) return null;
    return { label: r4.label, qty: 1, unit: 'ชุด', unitPrice: r4.amount, amount: r4.amount, cost: r4.cost };
  }
  if (id === 'door_zip') {              // ม่านซิปประตู (Z100/Z120) — app คิดผ่าน computeCost(zipscreen) จริง ส่งเข้า opt.doorZipR4 (แบบ roof_zip)
    const r4 = ctx.opt && ctx.opt.doorZipR4;
    if (!r4 || !(r4.amount > 0)) return null;
    return { label: r4.label, qty: 1, unit: 'ชุด', unitPrice: r4.amount, amount: r4.amount, cost: r4.cost };
  }
  // ── ออปชั่นเฟส 2 ② (ราคา R3.9 จาก audit · ติดป้าย R3.9) ──
  if (id === 'cmech') {                 // มือจับ Cmech (ตาราง CMECH_TIERS — แหล่งเดียวกับ UI)
    const t = CMECH_TIERS[sel]; if (!t) return null;
    const n = (ctx.opt && ctx.opt.handleQty > 0) ? Math.round(ctx.opt.handleQty) : 1;   // จำนวนชุด (เจ้าของเคาะ 24ส.ค.69) — default 1 = พฤติกรรมเดิม
    return { label: 'มือจับ Cmech ' + t.l + (n > 1 ? ' × ' + n + ' ชุด' : '') + ' (R3.9)', qty: n, unit: 'ชุด', unitPrice: t.p, amount: t.p * n };
  }
  if (id === 'stainless') {             // มือจับสแตนเลสอร่าม (ตาราง STAINLESS_TIERS — แหล่งเดียวกับ UI)
    const t = STAINLESS_TIERS[sel]; if (!t) return null;
    const n = (ctx.opt && ctx.opt.handleQty > 0) ? Math.round(ctx.opt.handleQty) : 1;   // จำนวนชุด (เจ้าของเคาะ 24ส.ค.69) — default 1 = พฤติกรรมเดิม
    return { label: 'มือจับสแตนเลส ' + t.l + (n > 1 ? ' × ' + n + ' ชุด' : '') + ' (R3.9)', qty: n, unit: 'ชุด', unitPrice: t.p, amount: t.p * n };
  }
  if (id === 'motor') {                 // มอเตอร์บานยก / เฟี้ยมยก — ชีต "คิดทุน บานยก" D51 = ราคา + ค่าส่ง
    //   ยก 80 กก. = 4,500 + 1,700 = 6,200 · ยก 300 กก. = 12,500 + 1,700 = 14,200 (เจ้าของยืนยันเลข 3 ก.ย.69)
    const ship = motorCost(ctx.PB, 'บานยก ค่าส่ง', 1700);
    const cmap = { '80': motorCost(ctx.PB, 'บานยก ยก80', 4500) + ship, '300': motorCost(ctx.PB, 'บานยก ยก300', 12500) + ship };
    // "auto" = เว็บคิดน้ำหนักบานแล้วเลือกขนาดให้เอง (เจ้าของสั่ง 8 ก.ย.69)
    let autoKg = 0;
    if (sel === 'auto') {
      const pick = pickMotorByWeight(ctx, [80, 300]);
      if (pick.warn) return { cat: 'warn', label: pick.warn, amount: 0 };
      sel = pick.kw; autoKg = pick.kg;
    }
    const cost = cmap[sel]; if (cost == null) return null;
    // เลือกเองแล้วน้ำหนักเกินพิกัด = ต้องเตือน (ใช้น้ำหนักจริงถ้าคิดได้ · คิดไม่ได้ถอยไปใช้พื้นที่แบบเดิม)
    const wKg = ctx.weight && !(ctx.weight.missing || []).length ? (ctx.weight.load != null ? ctx.weight.load : ctx.weight.total) : 0;
    // 17 ก.ย.69 เจ้าของสั่ง "เลือกได้แม้ไม่ตรงเงื่อนไข ตอนนี้ล็อกไม่ให้คิดราคา"
    //   เดิม return warn แทนราคา = ไม่คิดเงิน และออปชั่นร่วม (เซนเซอร์กันฝน) หายตามไปด้วย
    const overKg = (!autoKg && !motorSizeOk(sel, ctx.weight, [80, 300]) && wKg > 0)
      ? ' ⚠️ เกินพิกัด — น้ำหนักที่ต้องยก ' + round2(wKg) + ' กก.' : '';
    const overArea = (!autoKg && !(wKg > 0) && sel === '80' && ctx.area > 3.5)
      ? ' ⚠️ 80 กก. เหมาะกับ ≤3.5 ตร.ม. (พื้นที่ ' + round2(ctx.area) + ' ตร.ม.)' : '';
    const sell = motorFixSell(ctx.PB, 'บานยก ยก' + sel, autoSell(cost, ctx));   // ยก80 = 25,000 · ยก300 = 35,000
    return { label: 'ชุดออโต้บานยก ' + sel + ' กก. (รวมค่าส่ง)' + (autoKg ? ' · เลือกอัตโนมัติจากน้ำหนักบาน ' + autoKg + ' กก.' : '') + overKg + overArea, qty: 1, unit: 'ชุด', unitPrice: sell, amount: sell, cost, fixedSell: true };
  }
  if (id === 'slide_motor') {           // มอเตอร์หลังคาเลื่อน — ชีต "คิดทุน หลังคาเลื่อน" แถว 44-52
    // 💲 ราคาขายมอเตอร์/เซนเซอร์ = "ราคาขายตรง ไม่ผ่านกำไร" (ชีตแถว 49-51 + หมายเหตุแถว 60)
    //   ทุนยังเข้า "ทุนรวม" ตามปกติ แต่ไม่เข้าฐานคิดกำไร → กด +/- กำไร ราคามอเตอร์ต้องนิ่ง
    //   (เจ้าของท้วง 4 ก.ย.69 "คูณกำไรมันไม่ล็อคต้นทุน กด +- กำไรแล้วราคาทุนดิ้น")
    //   ตัวแรก 35,000 · ตัวถัดไป 25,000/ตัว · เซนเซอร์ 2,000 — ราคาเดียวทุกขนาดยก
    const s = (sel && typeof sel === 'object') ? sel : (sel ? { kw: String(sel) } : {});
    //   ไม่เลือก = ไม่มีมอเตอร์ (computeAddon กันไว้ตั้งแต่ต้นทางแล้วว่า sel ว่าง = null)
    let kw = String(s.kw || 'none');
    if (kw === 'none') return null;
    let autoKg = 0;
    if (kw === 'auto') {
      const pick = pickMotorByWeight(ctx, [80, 300, 1500]);
      if (pick.warn) return { cat: 'warn', label: pick.warn, amount: 0 };
      kw = pick.kw; autoKg = pick.kg;
    }
    // 26 พ.ย.69 (ไฟล์ #40): "ใช้มอเตอร์ตัวเดียวเสมอ" — ยกเลิกช่องจำนวนมอเตอร์ + ราคา "ตัวถัดไป 25,000" (H19 = 1)
    //   ใบเก่าที่เคยกรอกหลายตัว (s.count) = คิด 1 ตัว
    const n = 1;
    const cmap = { '80': motorCost(ctx.PB, 'หลังคาเลื่อน ยก80', 4500), '300': motorCost(ctx.PB, 'หลังคาเลื่อน ยก300', 12500), '1500': motorCost(ctx.PB, 'หลังคาเลื่อน ยก1500', 13325) };
    // ทุนมอเตอร์ = ราคา + ค่าส่ง (ชีตถอดทุน D13 บวก 2 คอลัมน์ · เจ้าของเคาะ 27 ส.ค.69)
    const ship = motorCost(ctx.PB, 'หลังคาเลื่อน ค่าส่ง', 1700);
    const mcost = cmap[kw] == null ? null : cmap[kw] + ship;
    if (mcost == null) return null;
    // ราคาขายตัวแรกแยกตามขนาดยก (ชีตราคาออโต้: 80 = 30,000 · 300 = 40,000 · 1500 = 45,000)
    //   ตัวถัดไปคิดเรตเดียว 25,000 (ชีต "คิดทุน หลังคาเลื่อน")
    const MS = { sensor: motorFixSell(ctx.PB, 'เซนเซอร์กันฝน', 2000) };
    const mSell = motorFixSell(ctx.PB, 'หลังคาเลื่อน ' + kw, 35000);   // 80 / 300 / 1500 กก. = 30,000 / 40,000 / 50,000
    const out = [{
      label: 'มอเตอร์หลังคาเลื่อน ' + kw + ' กก. (รวมค่าส่ง · ระบบสั่งงาน: รีโมท)' + (n > 1 ? ' ×' + n + ' ตัว' : '') + (autoKg ? ' · เลือกอัตโนมัติจากน้ำหนัก ' + autoKg + ' กก.' : ''),
      qty: n, unit: 'ชุด', unitPrice: round2(mSell / n), amount: mSell, cost: round2(mcost * n), fixedSell: true,
    }];
    if (kw === '1500') {                 // ฟันเฟือง เฉพาะ 1500 กก. (ทุนปกติ ผ่านกำไร — ชีตแถว 52)
      const gl = +s.gearLen || 0;
      if (gl > 0) { const gc = motorCost(ctx.PB, 'ฟันเฟือง/ม.', 340) * gl; const gs = autoSell(gc, ctx); out.push({ label: 'ฟันเฟือง (ระยะยื่น ' + gl + ' ม.)', qty: gl, unit: 'ม.', unitPrice: round2(gs / gl), amount: gs, cost: gc }); }
    }
    // เซนเซอร์กันฝน — เจ้าของสั่ง 4 ก.ย.69 "เป็นออปชั่นให้เลือก" (เดิมบังคับติดกับ 1500 กก.)
    //   ยังติ๊กไว้ให้เองเมื่อเลือก 1500 กก. ตามที่ไฟล์ v20.1 เขียน แต่เอาออกได้
    //   26 พ.ย.69 (ไฟล์ #40 · H20 = ตาม F13): "เซนเซอร์มี/ไม่มี เลือกเองตลอด" ทุกรุ่น — 1500 กก. ไม่บังคับ/ไม่ติ๊กให้เองแล้ว
    //   และทุนเซนเซอร์คิดเฉพาะตอนเลือก (D13 = มอเตอร์ + เซนเซอร์ที่เลือก) — เลิกกฎ 13 ต.ค.69 ที่บวกทุนเซนเซอร์กับชุด 1500 เสมอ
    //   ใบเก่าที่เลือก 1500 กก. ไว้ก่อนวันนี้ (ไม่มีค่า sensor เก็บไว้) = ตอนนั้นติ๊กเซนเซอร์ให้เอง → คงไว้ ราคาใบเก่าไม่หาย
    //   เลือกใหม่จากหน้าจอ = หน้าจอเขียน sensor: false ลงมาเสมอ (AddonsSection) → ไม่ติ๊กให้เองแล้ว
    const wantSensor = (s.sensor === undefined || s.sensor === null) ? (kw === '1500') : !!s.sensor;
    if (wantSensor) {
      const sc = motorCost(ctx.PB, 'เซนเซอร์กันฝน', 1100);
      out.push({ label: 'เซนเซอร์กันฝน (ออโต้)', qty: 1, unit: 'ชุด', unitPrice: MS.sensor, amount: MS.sensor, cost: sc, fixedSell: true });
    }
    return out;
  }
  // เซนเซอร์กันฝน — ออปชั่นแยกของรุ่นที่มอเตอร์ไม่ใช่ชุดหลังคาเลื่อน (เจ้าของสั่ง 4 ก.ย.69
  //   "เพิ่มเซนเซอร์กันฝนเป็นออปชั่นให้เลือก ทุกมอเตอร์ ยกเว้น SlimLux")
  if (id === 'rain_sensor') {
    if (sel !== 'yes') return null;
    // ⚠ เซนเซอร์เป็นของต่อพ่วงมอเตอร์ — ไม่มีมอเตอร์ = ไม่มีเซนเซอร์
    //   กันเคส "เคยติ๊กเซนเซอร์ไว้ แล้วมาถอดมอเตอร์ทีหลัง" → ค่าเซนเซอร์ค้างอยู่ในใบเสนอเงียบ ๆ
    if (!motorPicked(ctx)) return null;
    const cost = motorCost(ctx.PB, 'เซนเซอร์กันฝน', 1100);
    const sell = motorFixSell(ctx.PB, 'เซนเซอร์กันฝน', autoSell(cost, ctx));
    return { label: 'เซนเซอร์กันฝน (ออโต้)', qty: 1, unit: 'ชุด', unitPrice: sell, amount: sell, cost, fixedSell: true };
  }
  if (id === 'banklet_motor') {         // มอเตอร์บานเกล็ด 38.1 — ชีตราคาออโต้ 1,800 "ไม่มีค่าส่ง"
    if (sel !== 'yes') return null;
    const cost = motorCost(ctx.PB, 'บานเกล็ด', 1800);
    const sell = motorFixSell(ctx.PB, 'บานเกล็ด', autoSell(cost, ctx));           // ขายขั้นต่ำ 12,000
    return { label: 'มอเตอร์บานเกล็ด', qty: 1, unit: 'ชุด', unitPrice: sell, amount: sell, cost, fixedSell: true };
  }
  if (id === 'velora_motor') {          // มอเตอร์ Velora บานเปิดสลิม (Kuangdi) — ชีตราคาออโต้ แถว 34-36
    //   ทุน 6,800 บาท/บาน + ค่าส่ง 1,700 ครั้งเดียวต่องาน (แบบเดียวกับชุดออโต้กระทุ้ง)
    //   ขาย: 1 บาน 24,000 · คู่ (2 บาน) 28,000 — เจ้าของสั่ง 12 ก.ย.69 (แก้ไฟล์ v20.1 ชีตราคาออโต้ F34 ด้วย)
    const s = (sel && typeof sel === 'object') ? sel : (sel === 'yes' ? {} : null);
    if (!s) return null;
    const n = Math.max(1, ctx.P || 1);
    const cost = motorCost(ctx.PB, 'Velora Kuangdi', 6800) * n + motorCost(ctx.PB, 'Velora ค่าส่ง', 1700);
    const each = motorFixSell(ctx.PB, 'Velora บานเปิดสลิม', 0);
    const pair = motorFixSell(ctx.PB, 'Velora บานเปิดสลิม คู่', 0);
    // คู่ = ราคาชุดคู่ (ถูกกว่า 2 ตัวแยก) · เกิน 2 บาน (ยังไม่มีในไฟล์) = คู่ + ตัวละ 24,000
    const sell = each > 0 ? (n >= 2 && pair > 0 ? pair + each * (n - 2) : each * n) : autoSell(cost, ctx);
    const out = [{
      label: 'ชุดออโต้ Velora (Kuangdi)' + (n > 1 ? ' ×' + n + ' บาน' : '') + ' (รวมค่าส่ง)',
      qty: n, unit: 'ชุด', unitPrice: round2(sell / n), amount: sell, cost, fixedSell: each > 0,
    }];
    // ระบบสั่งงาน: ไฟล์เขียน "บังคับเลือก 1" — เจ้าของยืนยัน 10 ก.ย.69 (ชุดเดียวกับ SlimLux)
    //   26 พ.ย.69 (ไฟล์ #38 · D55): ระบบสั่งงานขายฟิก สแกนหน้า 6,900 / Touch 300 (ราคาออโต้ F35:F36) — เดิมคูณกำไรค่าของของบาน (12 ก.ย.69)
    const acc = (label, c, key, fb) => { const fs = motorFixSell(ctx.PB, key, 0); const sl = fs > 0 ? fs : autoSell(c, ctx) || fb; out.push({ label, qty: 1, unit: 'ชุด', unitPrice: sl, amount: sl, cost: c, ...(fs > 0 ? { fixedSell: true } : {}) }); };
    if (s.scan) acc('สแกนหน้า (ระบบสั่งงาน)', motorCost(ctx.PB, 'Velora สแกนหน้า', 2750), 'Velora สแกนหน้า', 6900);
    else acc('Touch Switch (ระบบสั่งงาน)', motorCost(ctx.PB, 'Velora Touch', 100), 'Velora Touch', 300);
    return out;
  }
  if (id === 'awn_auto') {              // ชุดออโต้บานกระทุ้ง — เจ้าของอัปเดตรุ่น/ขนาดที่ทำได้ 9 ก.ย.69
    const p = awnMotorPick(sel, ctx.W, ctx.H, ctx.P, ctx.PB);
    if (p.warn) return { cat: 'warn', label: p.warn, amount: 0 };
    if (!p.key) return null;
    const M = p.model;
    const each = motorCost(ctx.PB, M.costKey, 0);
    const n = ctx.P || 1;
    // ค่าส่งคิดครั้งเดียวต่องาน (ไม่ใช่ต่อบาน) ตามสูตร D54 — เดิมเว็บตกค่าส่งไปทั้งก้อน
    const cost = each * n + motorCost(ctx.PB, 'กระทุ้ง ค่าส่ง', 1700);
    // ขายขั้นต่ำต่อ 1 ชุด × จำนวนบาน (ฟิกตามไฟล์ ไม่ผ่านกำไร)
    const eachSell = Number(M.sell) > 0 ? Number(M.sell) : 0;
    const sell = eachSell > 0 ? eachSell * n : autoSell(cost, ctx);
    const out = [{
      label: 'ชุดออโต้กระทุ้ง ' + M.label + (n > 1 ? ' ×' + n + ' บาน' : '') + ' (รวมค่าส่ง · ระบบสั่งงาน: รีโมท)'
        + (p.auto ? ' · เลือกอัตโนมัติจากขนาดบาน ' + p.pw + '×' + p.ph + ' ซม.' : '')
        + (p.over ? ' ' + p.over : ''),
      qty: n, unit: 'ชุด', unitPrice: round2(sell / n), amount: sell, cost, fixedSell: eachSell > 0,
    }];
    // ทุนยังไม่มีในไฟล์ (รุ่นใหม่ที่ชีตราคาออโต้ยังไม่ได้เติม) — ราคาขายฟิกอยู่แล้ว แต่ทุนรวมจะขาด ต้องเตือน
    //   ⓘ โช้ค 30: เจ้าของเคาะ 9 ก.ย.69 "ตั้งทุนเท่า 50" (3,575) → ไม่เข้าเงื่อนไขนี้แล้ว
    //     เป็นทุนที่เจ้าของสั่งให้ใช้ ไม่ใช่ค่าที่ระบบยืมมาเอง
    if (!(each > 0)) out.push({ cat: 'warn', label: '⚠️ ' + M.label + ' — ยังไม่มีราคาทุนในไฟล์ (ชีตราคาออโต้) · ราคาขายถูกต้อง แต่ "ทุนรวม" จะขาดไป', amount: 0 });
    // "2 ตัว→+อุปกรณ์พิเศษ" — เฉพาะโช็ค (โซ่ไม่มี) ตามสูตรในชีต
    if (n >= 2 && String(p.key).startsWith('choke')) {
      const xc = motorCost(ctx.PB, 'กระทุ้ง อุปกรณ์พิเศษ', 600), xs = autoSell(xc, ctx);
      out.push({ label: 'อุปกรณ์พิเศษ (โช็ค 2 ตัว)', qty: 1, unit: 'ชุด', unitPrice: xs, amount: xs, cost: xc });
    }
    return out;
  }
  if (id === 'slide_auto') {            // ชุดออโต้บานเลื่อน — Evecca / ช่างแซก / SlimLux (ชีต "คิดทุน SMS" D57 · "คิดทุน SlimLux" D58)
    const s = (sel && typeof sel === 'object') ? sel : null;
    const brand = s && s.brand; if (!brand || brand === 'none') return null;
    const W = ctx.W || 0, P = ctx.P || 1, out = [];
    const C = (k, fb) => motorCost(ctx.PB, k, fb);
    // ตัวคูณราคาขาย (ชีตราคาออโต้ ช่อง "ขายขั้นต่ำ": ช่างแซก "คูณ 2" · SlimLux "คูณ 2.5 + ส่ง 2,500")
    //   ทุกบรรทัดของยี่ห้อที่มีตัวคูณ = fixedSell (ขาย = ทุน × ตัวคูณ ไม่ผ่านกำไรรวมอีกชั้น)
    const mul = brand === 'changsaek' ? motorFixSell(ctx.PB, 'เลื่อน ช่างแซก ตัวคูณ', 0) : 0;
    // fix(label, ทุน, ราคาขายฟิก) — ชิ้นที่ชีตราคาออโต้ คอลัมน์ F ตั้งราคาขายตายตัว (ไม่ผ่านกำไร)
    const fix = (label, cost, sell, qty, unit) => out.push({ label, qty: qty || 1, unit: unit || 'ชุด', unitPrice: round2(sell / (qty || 1)), amount: sell, cost, fixedSell: true });
    const mulSell = (c) => ceil100((+c || 0) * mul);
    const acc = (label, cost, qty, unit) => {
      const sl = mul > 0 ? mulSell(cost) : autoSell(cost, ctx);
      out.push({ label, qty: qty || 1, unit: unit || 'ชุด', unitPrice: round2(sl / (qty || 1)), amount: sl, cost, ...(mul > 0 ? { fixedSell: true } : {}) });
    };
    // ช่างแซก: สูตร D57 คูณทั้งก้อน × MIN(จำนวนบาน, 3) · รูปแบบ "เปิดคู่กลาง" = 1 ชุด
    //   13 ต.ค.69 (Excel ยืนยัน): บานระแนงเลื่อนเก็บโหมดไว้ใน material ไม่ใช่ form → เดิมเปิดคู่กลางคิด ×3 (38,400 แทน 12,800)
    const csMul = (String(((ctx.opt && ctx.opt.form) || '') + ' ' + ((ctx.opt && ctx.opt.material) || '')).includes('เปิดคู่กลาง')) ? 1 : Math.max(1, Math.min(P, 3));
    const csTag = csMul > 1 ? ' ×' + csMul + ' ชุด' : '';
    if (brand === 'evecca') {
      // Evecca: ทุน = ตัวชุด + สายพาน(กว้าง×2 ม.) + ค่าส่ง + Smart lock(ถ้าเลือก) — สูตร D57 ในชีต
      const mc = C('เลื่อน Evecca', 13480) + C('เลื่อน Evecca ค่าส่ง', 1700);
      const evSell = motorFixSell(ctx.PB, 'เลื่อน Evecca', autoSell(mc, ctx));       // ขายขั้นต่ำ 36,000
      out.push({ label: 'ชุดออโต้เลื่อน Evecca (จีน · รวมค่าส่ง) · ระบบสั่งงาน: รีโมท + จอควบคุม + สมาร์ทโฮม', qty: 1, unit: 'ชุด', unitPrice: evSell, amount: evSell, cost: mc, fixedSell: true });
      const beltLen = W * 2; if (beltLen > 0) acc('สายพาน Evecca (' + round2(beltLen) + ' ม.)', C('เลื่อน Evecca สายพาน/ม.', 75) * beltLen, round2(beltLen), 'ม.');
      if (s.smartlock) { const lc = C('เลื่อน Evecca Smart lock', 6500), ls = motorFixSell(ctx.PB, 'เลื่อน Evecca Smart lock', autoSell(lc, ctx)); out.push({ label: 'Smart lock', qty: 1, unit: 'ชุด', unitPrice: ls, amount: ls, cost: lc, fixedSell: true }); }
    } else if (brand === 'changsaek') {
      // ช่างแซก: ทั้งก้อน (ชุด+ตาแมว+ราง+ออป) × จำนวนบาน สูงสุด 3 · "เปิดคู่กลาง" = 1 ชุด (สูตร D57)
      const mc = C('เลื่อน ช่างแซก', 8000) * csMul;
      const csSell = mul > 0 ? mulSell(mc) : autoSell(mc, ctx);
      out.push({ label: 'ชุดออโต้เลื่อน ช่างแซก' + csTag, qty: csMul, unit: 'ชุด', unitPrice: round2(csSell / csMul), amount: csSell, cost: mc, ...(mul > 0 ? { fixedSell: true } : {}) });
      acc('เซฟตี้ตาแมว (บังคับ)' + csTag, C('เลื่อน ช่างแซก ตาแมว', 1000) * csMul, csMul);
      if (W > 0) acc('ราง ช่างแซก (' + round2(W) + ' ม.)' + csTag, C('เลื่อน ช่างแซก ราง/ม.', 950) * W * csMul, round2(W * csMul), 'ม.');
      if (s.touch) acc('Touch Switch' + csTag, C('เลื่อน ช่างแซก Touch', 1000) * csMul, csMul);
      if (s.infrared) acc('Infrared' + csTag, C('เลื่อน ช่างแซก Infrared', 9000) * csMul, csMul);
    } else if (brand === 'slimlux') {
      // ⚠ ชีตราคาออโต้มีค่าส่ง SlimLux 1,700 แต่สูตร D58 ในชีต "คิดทุน SlimLux" ไม่บวก — ยึดสูตร (แจ้งเจ้าของแล้ว)
      // ×2.5 + ค่าส่งฝั่งขาย 2,500 (บวกครั้งเดียวที่บานแรก)
      //   13 ต.ค.69: ไฟล์ v1 สูตร D57 บวกค่าส่ง (ราคาออโต้ คอลัมน์ D แถวชุด SlimLux) แล้ว → ทุน + ค่าส่ง 1,700 (Excel ยืนยัน)
      // 26 พ.ย.69 (ไฟล์ #38 · I57): ขายฟิกรายชิ้นตามชีตราคาออโต้ F25:F29 — ชุดแรก 24,000 · บานเพิ่ม 5,700/บาน · ราง 2,750/ม. (กว้าง × จำนวนบาน)
      //   เดิม = ทุน × 2.5 ปัดร้อยทีละบรรทัด (+ ค่าส่งขาย 2,500) → 2 บานได้เลขเดียวกัน แต่ 3 บานขึ้นไปเพี้ยนจากไฟล์ (บานเพิ่ม 3 บาน 16,900 ≠ 17,100)
      const mc = C('เลื่อน SlimLux ชุดแรก', 6900) + C('เลื่อน SlimLux ค่าส่ง', 1700);
      const SF = (k, fb) => motorFixSell(ctx.PB, k, fb);
      fix('ชุดออโต้เลื่อน SlimLux (บานแรก)', mc, SF('เลื่อน SlimLux ชุดแรก', 24000));
      if (P > 1) fix('SlimLux บานเพิ่ม ×' + (P - 1), C('เลื่อน SlimLux บานเพิ่ม', 2250) * (P - 1), SF('เลื่อน SlimLux บานเพิ่ม', 5700) * (P - 1), P - 1, 'บาน');
      if (W > 0) fix('ราง SlimLux (' + round2(W * P) + ' ม.)', C('เลื่อน SlimLux ราง/ม.', 1100) * W * P, Math.round(SF('เลื่อน SlimLux ราง/ม.', 2750) * W * P), round2(W * P), 'ม.');
      // ระบบสั่งงาน: ไฟล์เขียน "บังคับเลือก 1" — เจ้าของยืนยัน 10 ก.ย.69
      //   (กลับคำสั่ง 4 ก.ย.69 ที่เคยให้เลือกได้ทั้งสอง — กลับมาตามไฟล์)
      //   ใบเก่าที่ติ๊กไว้ทั้งคู่ → สแกนหน้าชนะ (ตัวที่แพงกว่า = ของที่ตั้งใจเลือก)
      if (s.scan) fix('สแกนหน้า (ระบบสั่งงาน)', C('เลื่อน SlimLux สแกนหน้า', 2750), SF('เลื่อน SlimLux สแกนหน้า', 6900));
      else fix('Touch Switch (ระบบสั่งงาน)', C('เลื่อน SlimLux Touch', 100), SF('เลื่อน SlimLux Touch', 300));
    } else return null;
    return out;
  }
  if (id === 'awn_tt') {                // บานกระทุ้ง tilt & turn (×บาน)
    if (sel !== 'yes') return null;
    const n = ctx.P || 1;
    return { label: 'บานกระทุ้ง Tilt & Turn (R3.9)', qty: n, unit: 'บาน', unitPrice: 5000, amount: 5000 * n };
  }
  if (id === 'awn_brace') {             // เสริมแขนค้ำ (บานกระทุ้ง)
    return sel === 'yes' ? { label: 'เสริมแขนค้ำกระทุ้ง (R3.9)', qty: 1, unit: 'ชุด', unitPrice: 500, amount: 500 } : null;
  }
  if (id === 'hide_track') {            // ซ่อนราง (เฟี้ยม · ฟรี ≤3ม. +500/ม.) — ฐานจาก ADDON_FLAT.hide_track
    if (sel !== 'yes') return null;
    const amt = ADDON_FLAT.hide_track + Math.max(0, W - 3) * 500;
    return { label: 'ซ่อนราง (R3.9)', qty: 1, unit: 'ชุด', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'inner_track') {           // เลื่อนภายในรางบน — ซ่อนราง +5,000 (R3.9 index.html:2000 · เฉพาะรางบน)
    if (sel !== 'yes') return null;
    return { label: 'ซ่อนราง (รางบน · R3.9)', qty: 1, unit: 'ชุด', unitPrice: 5000, amount: 5000 };
  }
  // ── ออปหลังคา (R3.9 · ราคาขายตรง/ม.,ตร.ม.) ──
  if (id === 'gutter') {                // รางน้ำ ฿/ม. × ยาว (ว่าง=กว้างหลังคา) · อลู1000/M2000/สแตนเลส3000
    const g = sel || {}; const rate = +g.rate || 0; if (!rate) return null;
    const len = (+g.len > 0) ? +g.len : W;
    return { label: (rate >= 3000 ? 'รางน้ำสแตนเลส' : 'รางน้ำอลูมิเนียม') + ' (R3.9)', qty: round2(len), unit: 'ม.', unitPrice: rate, amount: round2(rate * len) };
  }
  if (id === 'chain_drain') {           // โซ่รางน้ำ 3,000/เส้น × จำนวนเส้น (R3.9)
    const n = +sel || 0; if (n <= 0) return null;
    return { label: 'โซ่รางน้ำ (R3.9)', qty: n, unit: 'เส้น', unitPrice: 3000, amount: n * 3000 };
  }
  if (id === 'pipe_cover') {            // ครอบท่อ PVC 1,500/1.5ม. → ปัดขึ้นต่อท่อน 1.5ม. (R3.9)
    const len = +sel || 0; if (len <= 0) return null;
    const seg = Math.ceil(len / 1.5 - 1e-9);
    return { label: 'ครอบท่อ PVC (R3.9)', qty: seg, unit: 'ท่อน(1.5ม.)', unitPrice: 1500, amount: seg * 1500 };
  }
  if (id === 'gutter_cover') {          // ปิดซ่อนรางน้ำ (ลูกฟูก ×0.7) · (กว้างม.+สูงม.)×ยาว×3500×0.7
    const g = sel || {}; const gw = (+g.gw || 0) / 100, gh = (+g.gh || 0) / 100, gll = +g.gll || 0;
    if (!((gw + gh) > 0 && gll > 0)) return null;
    const amt = (gw + gh) * gll * 3500 * 0.7;
    return { label: 'ปิดซ่อนรางน้ำ ลูกฟูก (R3.9)', qty: round2(gll), unit: 'ม.', unitPrice: round2(amt / (gll || 1)), amount: round2(amt) };
  }
  if (id === 'hide_slope') {            // ซ่อนสโลป คอมโพสิต3500 / สมาร์ทบอร์ด4000 · พื้นที่ต่างตามชนิด
    const g = sel || {}; const h = +g.h || 0, l = +g.l || 0, n = +g.n || 1;
    if (!(h > 0 && l > 0)) return null;
    const comp = g.type !== 'smart';
    const area = comp ? (2 * h + 0.1) * n * l : h * n * l;
    const rate = comp ? 3500 : 4000;
    return { label: 'ซ่อนสโลป ' + (comp ? 'คอมโพสิต 3มม.' : 'สมาร์ทบอร์ด 6มม.') + ' (R3.9)', qty: round2(area), unit: 'ตร.ม.', unitPrice: rate, amount: round2(area * rate) };
  }
  if (id === 'gate_curve') {            // ประตูรั้วบานโค้ง — ค่าทำบานโค้ง 4,000/บาน (R3.9 leafC · leaves=ceil(กว้าง/0.75))
    // ⚠️ ค่าดัดรางโค้ง: R3.9 = ราง 2×กว้าง × (โค้ง2500−ตรง1500)=+1,000/ม. · แต่ matrix (=cost×2) โค้งบวกน้อยกว่า (Δ 15,200-54,500 ตามขนาด · ไม่คงที่)
    // → R3.9 vs matrix ขัดกัน · รอพี่เคาะ target (log CSV) · ตอนนี้คงบานโค้ง 4,000 เดิม ไม่บวกรางโค้งเพิ่ม (กันราคากระโดดเกิน matrix)
    if (sel !== 'yes') return null;
    const leaves = Math.ceil(W / 0.75);
    return { label: 'บานโค้ง (R3.9 ' + ADDON_FLAT.gate_curve.toLocaleString() + '/บาน · รางโค้งรอเคาะ R3.9/matrix)', qty: leaves, unit: 'บาน', unitPrice: ADDON_FLAT.gate_curve, amount: ADDON_FLAT.gate_curve * leaves };
  }
  if (id === 'gate_motor') {            // มอเตอร์ประตูรั้ว เพิ่ม (นอกเหนือ 1 ตัวในชุด) — ชีตราคาออโต้ 10,000/ชุด ไม่มีค่าส่ง
    const n = +sel || 0; if (n <= 0) return null;
    // ประตูรั้วแบบมือผลัก = ไม่มีมอเตอร์ในชุดอยู่แล้ว (BOM ตัดออก) → "มอเตอร์เพิ่ม" ก็ไม่ควรมี
    if (String((ctx.opt && ctx.opt.spec && ctx.opt.spec.drive) || '').includes('มือผลัก')) return null;
    const cost = motorCost(ctx.PB, 'ประตูรั้ว', 10000);   // ชีตราคาออโต้ = 10,000 (เว็บเคยค้าง 16,000)
    const each = motorFixSell(ctx.PB, 'ประตูรั้ว', autoSell(cost, ctx));           // ขายขั้นต่ำ 25,000/ตัว
    return { label: 'มอเตอร์ประตูรั้ว เพิ่ม', qty: n, unit: 'ตัว', unitPrice: each, amount: n * each, cost: n * cost, fixedSell: true };
  }
  if (id === 'gate_wire') {             // ค่าเดินสายไฟ/ระบบไฟ ประตูรั้ว · กรอกราคาเอง (X)
    const amt = +sel || 0; if (!amt) return null;
    return { label: 'เดินสายไฟ/ระบบไฟ ประตูรั้ว', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'louver_door') {            // ระแนงทำเป็นบาน (เลื่อน/เฟี้ยม/เปิด) — ใช้โครงบาน G1 เหมือน R3.9 (พี่สั่ง 1ก.ค.)
    const type = sel;
    if (!type || type === 'ติดตาย') return null;
    const sp = (ctx.opt && ctx.opt.spec) || {};
    const pn = Math.max(1, +sp.rnPanels || 1);
    const A = W * H;
    const ovr = +sp.rnDoorPrice || 0;
    // ออปชั่นบานระแนง R3.9 (มีราคาจริง · sell-based · index.html:2143-2147) — flat add ตามชนิดบาน
    const optLines = [];
    if (type === 'บานเลื่อน' && sp.rnRail === 'low7') optLines.push({ label: 'รางเตี้ย 7มม. (R3.9)', qty: 1, unit: 'ชุด', unitPrice: 500, amount: 500 });
    if (type === 'บานเปิด') {
      const cl = +sp.rnCloser || 0; if (cl > 0) optLines.push({ label: 'โช้คอัดประตู (R3.9)', qty: 1, unit: 'ตัว', unitPrice: cl, amount: cl });
      if (sp.rnThresh === 'turtle') optLines.push({ label: 'ธรณีหลังเต่า + Drop Seal (R3.9)', qty: 1, unit: 'ชุด', unitPrice: 1000, amount: 1000 });
      if (sp.rnSwingHandle === 'lux') { const sz = parseFloat(sp.rnSwingHandleSz) || 1500; optLines.push({ label: 'มือจับสแตนเลสอร่าม (R3.9)', qty: 1, unit: 'ชุด', unitPrice: sz, amount: sz }); }
    }
    if (ovr > 0) { const b = { label: 'ทำเป็น' + type + ' (กำหนดราคาเอง · ' + pn + ' บาน)', qty: pn, unit: 'บาน', unitPrice: round2(ovr / pn), amount: round2(ovr) }; return optLines.length ? [b, ...optLines] : b; }
    // R3.9 bar_slide: ระแนงทำเป็นบาน = doorStructBase (โครงบาน G1 จริง · เลื่อน=SMS/เปิด=OPEN) + ค่ากลไกเลื่อน max(3000,A×1000)
    // ใบระแนง(corrugate) = BOM louver แล้ว → addon นี้บวกเฉพาะ "โครงบาน+กลไก" (ไม่ double-count) · ใช้เรตบาน R3.9 จริง (ห้ามเดา) · พี่ทัก "ใช้บานเหมือน G1"
    const SMS = [[2, 2.3, 6500], [2.3, 3.5, 6000], [3.5, 4.5, 5700], [4.5, 5, 5000], [5, 7, 4700], [7, 9, 4400], [9, 12, 4200], [12, 9999, 4000]];
    const EURO = [[2, 2.3, 7200], [2.3, 3.5, 6600], [3.5, 4.5, 6300], [4.5, 5, 5500], [5, 7, 5200], [7, 9, 4900], [9, 12, 4700], [12, 9999, 4400]];
    const OPEN = [[2, 2.4, 7500], [2.4, 3, 7000], [3, 3.5, 7000], [3.5, 4, 6500], [4, 5, 6000], [5, 6, 5500], [6, 9999, 5000]];
    // เลือกเรตตามรุ่นบาน G1 ที่อ้างอิง (R3.9 bsDoor) · fallback ตามชนิด (เปิด=OPEN · เลื่อน/เฟี้ยม=SMS)
    const RATE_BY_MODEL = { sliding_sms: SMS, sliding_euro: EURO, folding: SMS, folding_xseries: EURO, casement_euro: OPEN, casement_dseries: OPEN };
    const tiers = RATE_BY_MODEL[sp.rnDoorModel] || ((type === 'บานเปิด') ? OPEN : SMS);
    const rOf = (a, t) => { if (a < t[0][0]) return t[0][2]; for (const r of t) if (a >= r[0] && a < r[1]) return r[2]; return t[t.length - 1][2]; };
    const mono = (a, t) => { let v = a * rOf(a, t); for (const r of t) if (r[1] <= a) { const e = r[1] * r[2]; if (e > v) v = e; } return v; };   // R3.9 monoRate
    let doorStruct = mono(A, tiers);
    if (pn > 1) { const per = mono(A / pn, tiers); const floor = per * (1 + 0.67 * (pn - 1)); if (floor > doorStruct) doorStruct = floor; }   // R3.9 floor ต่อบาน
    const mechC = (type === 'บานเปิด') ? 0 : Math.max(3000, A * 1000);   // เลื่อน/เฟี้ยม = ค่ากลไกเลื่อน (R3.9 slideCost) · เปิด=บานพับรวมในโครง
    const amt = ceil100(doorStruct + mechC);
    const b = { label: 'ทำเป็น' + type + ' — โครงบาน G1 (R3.9) ' + pn + ' บาน' + (mechC > 0 ? ' +กลไกเลื่อน' : ''), qty: pn, unit: 'บาน', unitPrice: round2(amt / pn), amount: amt };
    return optLines.length ? [b, ...optLines] : b;
  }
  if (id === 'shower_corner') {         // shower เข้ามุม (L-shape) +3,000 คงที่ (R3.9 corner)
    if (sel !== 'yes') return null;
    return { label: 'เข้ามุม (L-shape)', qty: 1, unit: 'งาน', unitPrice: 3000, amount: 3000 };
  }
  if (id === 'shower_hw') {             // shower อุปกรณ์ราวสี (R3.9 showerhw) เงิน 0 / ดำ +4,000 / ทอง +6,000
    const amt = ({ black: ADDON_FLAT.shower_black, gold: ADDON_FLAT.shower_gold })[sel] || 0; if (!amt) return null;
    return { label: 'อุปกรณ์ราวสี' + ({ black: 'ดำ', gold: 'ทอง' })[sel], qty: 1, unit: 'ชุด', unitPrice: amt, amount: amt };
  }
  if (id === 'ms_color') {              // สีกรอบมุ้ง — ค่าทำสี ×0.5 (R3.9 mscolor) · เรตรอกรอก (0=รอราคา · สูตรพร้อม)
    if (!sel || sel === 'none') return null;
    const rate = ctx.opt && ctx.opt.msColorRate ? ctx.opt.msColorRate : 0;   // ฿/ตร.ม. (×0.5 คิดที่ฝั่ง rate แล้ว)
    return { label: 'สีกรอบมุ้ง ' + sel + (rate ? '' : ' (รอราคา)'), qty: round2(ctx.area), unit: 'ตร.ม.', unitPrice: round2(rate), amount: round2(ctx.area * rate) };
  }
  // ── อุปกรณ์เสริมบาน (R3.9 COMMON_OPTS index.html:1357 + แผ่นทึบ rn89-92) ──
  if (id === 'solid_panel') {           // แผ่นทึบล่าง คอมโพสิต 3,300 / ลูกฟูก 3,500 / เกล็ด Z (ตามสีอลูหลัก) ฿/ตร.ม. × กว้าง×สูงแผ่น
    const g = sel || {}; const t = g.type; if (!t || t === 'none') return null;
    // ลูกฟูก (look) = ของจริงในกองอลู (lookLines ใน computeCost · 29 ต.ค.69) — ไม่ใช่บรรทัดเหมาตรงนี้แล้ว
    //   ยกเว้นรุ่นขายเหมา (ctx.lookLump) ที่ทุนไม่มีผลต่อราคา → คงเหมา 3,500 + ค่าสี เหมือนเดิม
    if (t === 'look' && !ctx.lookLump) return null;
    const sw = +g.w > 0 ? +g.w : W, sh = +g.h || 0; if (!(sh > 0)) return null;
    const zsz = t === 'z1' ? '1' : t === 'z16' ? '1.6' : null;   // เกล็ด Z ล่างทึบ — ราคาตามสีอลูหลัก (21ก.ค.69)
    const fin = t === 'look' ? corrugatedFinRate((ctx.opt || {}).color || 'white', (ctx.opt || {}).colorKey) : 0;
    const rate = zsz ? zRate(zsz, (ctx.opt || {}).color || 'white') : t === 'look' ? 3500 + fin : 3300;   // คอมโพสิตไม่คิดสี
    const lbl = zsz ? Z_LOUVRE[zsz].label : t === 'look' ? ('อลูลูกฟูก' + (fin > 0 ? ' +สี ' + fin : '') + ' (R3.9)') : 'คอมโพสิต (R3.9)';
    return { label: 'แผ่นทึบล่าง ' + lbl, qty: round2(sw * sh), unit: 'ตร.ม.', unitPrice: rate, amount: round2(sw * sh * rate) };
  }
  if (id === 'elec') {                   // งานไฟ พัดลม+หน้ากาก+สวิตซ์ (เจ้าของเคาะ 17ก.ค.69 · ราคา "ขาย" ตรง ๆ · sell-based เหมือน add-on R3.9)
    const rows = elecRows(sel, ctx.area);   // แหล่งเดียวกับหน้าจอ (ELEC_RATES)
    if (!rows.length) return null;
    return rows.map((x) => ({ label: x.label + ' (งานไฟ)', qty: x.q, unit: x.unit, unitPrice: x.price, amount: x.amount }));
  }
  if (id === 'u_track') {               // ฝังรางยู U-Track · ฟรี ≤2ม. + 500/ม.เกิน
    if (sel !== 'yes') return null;
    const amt = ADDON_FLAT.u_track + Math.max(0, W - 2) * 500;
    return { label: 'ฝังรางยู U-Track (R3.9)', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'beam_support') {          // เสริมคานซัพพอร์ท · ฟรี ≤3ม. + 500/ม.เกิน
    if (sel !== 'yes') return null;
    const amt = ADDON_FLAT.beam_support + Math.max(0, W - 3) * 500;
    return { label: 'เสริมคานซัพพอร์ท (R3.9)', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'hide_beam') {             // ซ่อนคาน · ฟรี ≤3ม. + 500/ม.เกิน
    if (sel !== 'yes') return null;
    const amt = ADDON_FLAT.hide_beam + Math.max(0, W - 3) * 500;
    return { label: 'ซ่อนคาน (R3.9)', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'soft_close') {            // Soft Close สลักหน่วงบาน
    return sel === 'yes' ? { label: 'Soft Close หน่วงบาน (R3.9)', qty: 1, unit: 'ชุด', unitPrice: ADDON_FLAT.soft_close, amount: ADDON_FLAT.soft_close } : null;
  }
  if (id === 'sling') {                 // สลิงเปิดซ้อน × บาน
    if (sel !== 'yes') return null;
    const n = ctx.P || 1;
    return { label: 'สลิงเปิดซ้อน (R3.9)', qty: n, unit: 'บาน', unitPrice: ADDON_FLAT.sling, amount: ADDON_FLAT.sling * n };
  }
  if (id === 'demolish') {              // รื้อของเดิม · กรอกราคาเอง
    const amt = +sel || 0; if (!amt) return null;
    return { label: 'รื้อ/รื้อถอนของเดิม', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'drop_floor') {            // ดรอปพื้น (ปรับระดับพื้น) · กรอกราคาเอง (X)
    const amt = +sel || 0; if (!amt) return null;
    return { label: 'ดรอปพื้น (ปรับระดับ)', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  if (id === 'screen_demo') {           // รื้อมุ้งเดิม 1,000 (R3.9)
    if (sel !== 'yes') return null;
    return { label: 'รื้อมุ้งเดิม (R3.9)', qty: 1, unit: 'งาน', unitPrice: 1000, amount: 1000 };
  }
  if (id === 'screen_existing') {       // ติดบานเดิม (เสริมกล่อง/ราง) · กรอกราคาเอง (X)
    const amt = +sel || 0; if (!amt) return null;
    return { label: 'ติดบานเดิม (เสริมกล่อง/ราง)', qty: 1, unit: 'งาน', unitPrice: round2(amt), amount: round2(amt) };
  }
  // ── ออปหลังคาเพิ่ม (R3.9 index.html:2090 · ขายตรง) ──
  if (id === 'roof_pole') {             // เสา แผง4,000 / 4"×8" 2,000 / กลม 1,500 ฿/ต้น
    const g = sel || {}; const pp = +g.polep || 0, p4 = +g.pole4 || 0, p15 = +g.pole15 || 0;
    const amt = pp * 4000 + p4 * 2000 + p15 * 1500; if (!amt) return null;
    const parts = []; if (pp) parts.push('แผง×' + pp); if (p4) parts.push('4"×8"×' + p4); if (p15) parts.push('กลม×' + p15);
    const n = pp + p4 + p15;
    return { label: 'เสา ' + parts.join(' · ') + ' (R3.9)', qty: n, unit: 'ต้น', unitPrice: round2(amt / Math.max(1, n)), amount: round2(amt) };
  }
  if (id === 'truss_beam') {            // คานเหล็กถัก รุ่น1 2,400 / รุ่น2 3,600 / รุ่น3 4,400 ฿/ม. × ยาว
    const g = sel || {}; const rate = +g.rate || 0, len = +g.len || 0; if (!(rate > 0 && len > 0)) return null;
    return { label: 'คานเหล็กถัก (R3.9)', qty: round2(len), unit: 'ม.', unitPrice: rate, amount: round2(rate * len) };
  }
  if (id === 'roof_eave') {             // ปิดปลายหลังคากันน้ำ 1,000/ม. (ว่าง=ด้านยาวหลังคา)
    const g = sel || {}; if (!g.on) return null;
    const len = (+g.len > 0) ? +g.len : W;
    return { label: 'ปิดปลายหลังคากันน้ำ (R3.9)', qty: round2(len), unit: 'ม.', unitPrice: 1000, amount: round2(len * 1000) };
  }
  if (id === 'beam_cover') {            // ครอบคาน ลูกฟูก 1 หน้า ลด 40% · 3500×0.6×กว้างห่อ×ยาวคาน
    const g = sel || {}; const bcw = +g.bcw || 0, bcl = +g.bcl || 0; if (!(bcw > 0 && bcl > 0)) return null;
    return { label: 'ครอบคาน ลูกฟูก (R3.9)', qty: round2(bcw * bcl), unit: 'ตร.ม.', unitPrice: round2(3500 * 0.6), amount: round2(3500 * 0.6 * bcw * bcl) };
  }
  if (id === 'roof_sealer') {           // วัสดุปิดรอยต่อแผ่นหลังคา · ขั้นต่ำ 5,000 + 800/ม.
    const g = sel || {}; if (!g.on) return null;
    const len = +g.len || 0;
    const amt = Math.max(5000, 800 * len);
    return { label: 'วัสดุปิดรอยต่อหลังคา (R3.9)', qty: round2(len), unit: 'ม.', unitPrice: 800, amount: round2(amt) };
  }
  if (id === 'roof_film') {             // ฟิล์ม/ลามิเนตหลังคา (กันร้อน/UV) — กรอก ฿/ตร.ม. เอง × พื้นที่หลังคา
    const rate = +sel || 0; if (rate <= 0) return null;
    return { label: 'ฟิล์ม/ลามิเนตหลังคา (กันร้อน/UV)', qty: round2(ctx.area), unit: 'ตร.ม.', unitPrice: round2(rate), amount: round2(ctx.area * rate) };
  }
  if (id === 'roof_2nd') {              // หลังคาผสม วัสดุที่ 2 (ต่อปลาย) — ยาว × ยื่น × ฿/ตร.ม. (กรอกเอง)
    const g = sel || {}; const len = +g.len || 0, proj = +g.proj || 0, rate = +g.rate || 0;
    if (!(len > 0 && proj > 0 && rate > 0)) return null;
    const a = len * proj;
    return { label: 'หลังคาผสม วัสดุที่ 2' + (g.mat ? ' (' + g.mat + ')' : ''), qty: round2(a), unit: 'ตร.ม.', unitPrice: round2(rate), amount: round2(a * rate) };
  }
  if (id === 'ceil_under') {            // ฝ้าใต้หลังคา (R3.9 ceilmode · ฝ้าในชุดหลังคา) — เรตตามชนิด + ฉนวน · ว่าง=พื้นที่หลังคา
    const g = sel || {}; if (!g.on) return null;
    const rate = (CEIL_RATE[g.type] || 480) + (g.insul ? 600 : 0);
    const a = (+g.area > 0) ? +g.area : ctx.area;
    return { label: 'ฝ้าใต้หลังคา ' + (g.type || 'ฉาบเรียบ') + (g.insul ? ' +ฉนวน' : '') + (g.pos ? ' (' + g.pos + ')' : ''), qty: round2(a), unit: 'ตร.ม.', unitPrice: rate, amount: round2(a * rate) };
  }
  return null;
}
