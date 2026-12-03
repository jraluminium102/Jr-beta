// verify-glass-catalog.mjs — ด่านกัน "ชื่อกระจกในดรอปดาวน์/ใบเสนอ ไม่ตรงลิสต์เจ้าของ 4 พ.ย.69"
// รัน:  node scripts/verify-glass-catalog.mjs
// ─────────────────────────────────────────────────────────────────────────────
//   ① ทุกชื่อในลิสต์ชี้คีย์ราคาที่มีอยู่จริงใน PB.GLASS (ราคา > 0) · ชื่อโชว์ไม่ซ้ำ
//   ② ดรอปดาวน์เรียงตามลิสต์ก่อน แล้วค่อยต่อท้ายคีย์ที่เหลือ (ครบทุกคีย์ ไม่ซ้ำ) แล้วแทนกระจก
//   ③ engine คิดราคาด้วย "ชื่อโชว์" = คิดด้วย "คีย์ราคาเดิม" ทุกตัว (ใบเก่ายังถูก)
//   ④ ความหนา (มม.) อ่านจากชื่อโชว์ได้ (ลามิเนต 4+4 = 8) → น้ำหนัก/ใบตัดไม่เพี้ยน
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GLASS_NAMED, GLASS_NO_PRICE, GLASS_EXTRA, glassPriceKey, glassDisplayName, glassCanonical, glassOptionGroups, glassOptionValues, glassGroupsOnly, glassGroupsRealOnly, ROOF_SHEETS, ROOF_SHEET_CAT, ROOF_SHEET_BUF, isRoofSheetGlass, roofSheetOf, roofSheetSheetPerSqm, roofSheetCostPerSqm, filterGlassGroups, ROOF_GLASS_STD, roofMaterialLabel, roofMaterialOptions, roofMaterialSelectValue } from "../src/lib/calculator40/glass-catalog.mjs";
import { PRODUCTS, ROOF_BUF } from "../src/lib/calculator40/products.mjs";
import { computeCost, glassMM } from "../src/lib/calculator40/engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PB = JSON.parse(fs.readFileSync(path.join(__dirname, "../src/lib/calculator40/pricebook.json"), "utf8"));
let pass = 0, fail = 0;
const ok = (label, cond, got = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✅" : "❌"} ${label}${cond || got === "" ? "" : `  (${got})`}`); };

console.log("═══ ① ลิสต์เจ้าของ ↔ คีย์ราคา ═══");
const names = GLASS_NAMED.map(([n]) => n);
ok(`ชื่อโชว์ไม่ซ้ำ (${names.length} ชื่อ)`, new Set(names).size === names.length);
const badKey = GLASS_NAMED.filter(([, k]) => !(PB.GLASS[k] > 0));
ok("ทุกชื่อชี้คีย์ราคาที่มีจริง (ราคา > 0)", badKey.length === 0, badKey.map(([n, k]) => `${n} → ${k}`).join(" · "));
ok("ชื่อที่ไม่มีราคา (GLASS_NO_PRICE) ไม่ซ้ำกับชื่อที่มี", !GLASS_NO_PRICE.some((n) => names.includes(n)));
ok("ลำดับต้น: เขียว 6 · ใส 6 · เขียว 8 · ใส 8 · เขียว 10 · ใส 10 (ตามลิสต์)",
  names.slice(0, 6).join("|") === ["เขียว หนา 6 มม.", "ใส หนา 6 มม.", "เขียว หนา 8 มม.", "ใส หนา 8 มม.", "เขียว หนา 10 มม.", "ใส หนา 10 มม."].join("|"));

console.log("\n═══ ② ดรอปดาวน์ ═══");
const groups = glassOptionGroups(PB);
const values = glassOptionValues(PB);
ok("ไม่มีค่าซ้ำในดรอปดาวน์", new Set(values).size === values.length);
ok("กลุ่มแรก = รายการหลักตามลิสต์ครบ", groups[0].cat === "รายการหลัก" && groups[0].items.map((i) => i.value).join("|") === names.join("|"));
const restKeys = groups.find((g) => g.cat.startsWith("อื่น"))?.items.map((i) => i.value) ?? [];
const namedKeys = new Set(GLASS_NAMED.map(([, k]) => k));
const allKeys = Object.keys(PB.GLASS);
ok(`คีย์ที่เหลือต่อท้ายครบ (${restKeys.length} = ${allKeys.length} − ${namedKeys.size} ที่ตั้งชื่อแล้ว)`, restKeys.length === allKeys.length - namedKeys.size && restKeys.every((k) => !namedKeys.has(k)));
ok("กลุ่มท้าย = แทนกระจก (คอมโพสิต/ลูกฟูก/เกล็ด Z)", groups[groups.length - 1].items.map((i) => i.value).join("|") === GLASS_EXTRA.join("|"));
ok("ชื่อที่ต่อท้ายแปลงเป็น 'หนา N มม.' (เช่น ชาดา 3มม. → ชาดา หนา 3 มม.)", glassDisplayName("ชาดา 3มม.") === "ชาดา หนา 3 มม." && glassDisplayName("ลามิเนต ใส6+6 1.52") === "ลามิเนต ใส6+6 1.52");

console.log("\n═══ ③ ราคาเท่าเดิมทุกตัว (ชื่อโชว์ = คีย์เดิม) ═══");
let same = 0, diff = [];
for (const [name, key] of GLASS_NAMED) {
  const a = computeCost(PB, PRODUCTS.fixed, { w: 150, h: 200, p: 1, form: "กระจกล้วน", glassType: name, color: "white", colorKey: "white", spec: {}, addons: {} });
  const b = computeCost(PB, PRODUCTS.fixed, { w: 150, h: 200, p: 1, form: "กระจกล้วน", glassType: key, color: "white", colorKey: "white", spec: {}, addons: {} });
  if (a.sell.withInstall === b.sell.withInstall && Math.abs(a.cost.total - b.cost.total) < 0.01) same++; else diff.push(`${name}: ${a.sell.withInstall} vs ${b.sell.withInstall}`);
}
ok(`บานติดตาย 150×200 ราคาเท่ากัน ${same}/${GLASS_NAMED.length}`, diff.length === 0, diff.slice(0, 3).join(" · "));
ok("glassPriceKey(ชื่อโชว์) = คีย์ · glassPriceKey(คีย์) = คีย์", glassPriceKey("เขียว หนา 6 มม.") === "เขียว 6มม." && glassPriceKey("เขียว 6มม.") === "เขียว 6มม.");
ok("glassCanonical(คีย์เดิม) = ชื่อโชว์ · glassDisplayName(คีย์เดิม) = ชื่อโชว์ (ใบเก่า)", glassCanonical("เขียว 6มม.") === "เขียว หนา 6 มม." && glassDisplayName("ใส 10มม.") === "ใส หนา 10 มม.");

console.log("\n═══ ④ ความหนา ═══");
ok("ลามิเนตใส ฟิล์มใส 0.38 หนา 4+4 มม. = 8 มม.", glassMM("ลามิเนตใส ฟิล์มใส 0.38 หนา 4+4 มม.") === 8);
ok("เทมเปอร์ใส หนา 10 มม. = 10 มม.", glassMM("เทมเปอร์ใส หนา 10 มม.") === 10);
// ชื่อที่ไม่มีตัวเลขความหนาเลย (เงาทอง · ฝ้า ร้าน TYK) อ่านไม่ได้เป็นธรรมดา → น้ำหนักกระจก 0 (มีเตือนบนจอ)
const NO_MM = new Set(["เงาทอง", "ฝ้า (ร้าน TYK)"]);
ok("ชื่อโชว์ทุกตัวอ่านความหนาได้ (ยกเว้นชื่อที่ไม่มีตัวเลข)", GLASS_NAMED.every(([n]) => NO_MM.has(n) || glassMM(n) > 0), GLASS_NAMED.filter(([n]) => !NO_MM.has(n) && !(glassMM(n) > 0)).map(([n]) => n).join(" · "));
ok("อินซูเลทชื่อใหม่อ่านความหนารวม 12 มม.", glassMM("อินซูเลทใส 6 มม. + A18 + กระจกใส 6 มม.") === 12 && glassMM("อินซูเลทใส 6 มม. + Air12 + 6 มม.") === 12);
ok("ราคาใหม่ 5 พ.ย.69 เข้าครบ (GLASS_NO_PRICE ว่าง · ยูโรบรอนซ์ 10 = ทุน 2,363)", GLASS_NO_PRICE.length === 0 && PB.GLASS["ยูโรบรอนซ์ หนา 10 มม."] === 2363);
// เจ้าของเคาะ "เอาราคาตามที่บอกใหม่" (5 พ.ย.69) → 3 ตัวที่ไฟล์เคยมีราคาต่าง ทับด้วย ขาย ÷ 2.708: 5,700 / 5,100 / 6,000
ok("ทับราคาไฟล์ 3 ตัวตามเจ้าของ (เทมเปอร์ใสพิเศษ 8 = 2,105 · ลามิเนตใส 5+5 กันเสียง = 1,883 · เทมเปอร์ลามิเนต 6+6 PVB = 2,215)",
  PB.GLASS["เทมเปอร์ใสพิเศษ 8มม."] === 2105 && PB.GLASS["ลามิเนตใส 5+5 กันเสียง 0.76"] === 1883 && PB.GLASS["เทมเปอร์ลามิเนต 6+6 PVB 1.52"] === 2215,
  [PB.GLASS["เทมเปอร์ใสพิเศษ 8มม."], PB.GLASS["ลามิเนตใส 5+5 กันเสียง 0.76"], PB.GLASS["เทมเปอร์ลามิเนต 6+6 PVB 1.52"]].join("/"));

// ── 24 พ.ย.69 เจ้าของเพิ่ม ลามิเนตใส ฟิล์มยูโรเกรย์ 4+4 / 5+5 / 6+6 = ขาย 2,200 / 2,500 / 3,300 บาทต่อ ตร.ม. (ทุน = ขาย ÷ 2.708) ──
console.log("\n═══ ลามิเนตใส ฟิล์มยูโรเกรย์ (24 พ.ย.69) ═══");
{
  const EG = [["ลามิเนตใส ฟิล์มยูโรเกรย์ หนา 4+4 มม.", 2200, 8], ["ลามิเนตใส ฟิล์มยูโรเกรย์ หนา 5+5 มม.", 2500, 10], ["ลามิเนตใส ฟิล์มยูโรเกรย์ หนา 6+6 มม.", 3300, 12]];
  const DIV = 1 / (1 - 30 / 130 - 0.40);
  for (const [n, sell, mm] of EG) {
    ok(n + ": ทุน = ขาย " + sell + " ÷ 2.708 · อยู่ในรายการหลัก · หนา " + mm + " มม.", PB.GLASS[n] === Math.round(sell / DIV) && names.includes(n) && glassMM(n) === mm, String(PB.GLASS[n]));
  }
  const idx = EG.map(([n]) => names.indexOf(n));
  ok("เรียงติดกัน บางไปหนา (4+4 → 5+5 → 6+6)", idx[1] === idx[0] + 1 && idx[2] === idx[1] + 1);
  // กระจกล้วน 1 ตร.ม. ในบานกำไรสุทธิ 40% → ส่วนต่างราคาขายระหว่างรุ่น ≈ ส่วนต่างราคาที่เจ้าของให้ (ทุนต่าง × 2.708)
  const one = (g) => computeCost(PB, PRODUCTS.fixed, { w: 100, h: 100, p: 1, form: "กระจกล้วน", glassType: g, color: "white", colorKey: "white", spec: {}, addons: {} });
  const [a, b, c] = EG.map(([n]) => one(n));
  ok("ราคาไล่ตามความหนา 4+4 < 5+5 < 6+6", a.sell.withInstall < b.sell.withInstall && b.sell.withInstall < c.sell.withInstall, [a, b, c].map((r) => r.sell.withInstall).join(" / "));
}

// ── ช่องเลือกกระจกค้นหาได้ (เจ้าของ 13 พ.ย.69 "ดรอปดาวกระจก อยากให้เสิร์ชได้ มันเยอะแล้ว") ──
console.log("\n═══ 🔎 ค้นหากระจก (GlassPicker) ═══");
{
  const { filterGlassGroups, glassOptionGroups: _gog } = await import("../src/lib/calculator40/glass-catalog.mjs");
  const groups = _gog(PB);
  const flat = (gs) => gs.flatMap((g) => g.items);
  const total = flat(groups).length;
  ok("ไม่พิมพ์ = เห็นครบทุกตัว (" + total + ")", flat(filterGlassGroups(groups, "")).length === total && flat(filterGlassGroups(groups, "   ")).length === total);
  const r1 = flat(filterGlassGroups(groups, "เทมเปอร์"));
  ok("พิมพ์ 'เทมเปอร์' = เหลือแต่เทมเปอร์ (" + r1.length + " ตัว)", r1.length > 0 && r1.length < total && r1.every((i) => /เทมเปอร์/.test(i.label + i.value)));
  const r2 = flat(filterGlassGroups(groups, "เทมเปอร์ 10"));
  // 13 พ.ย.69 บั๊กจริงบนเว็บ: regex \\s หาย (กลายเป็น /[s.]/) → "เทมเปอร์ 10" เจอแค่ 1 ตัว · ตรวจจำนวนให้ตรงกับนับมือ
  const want2 = flat(groups).filter((i) => { const h = (i.label + "|" + i.value).replace(/[\s.]/g, ""); return h.includes("เทมเปอร์") && h.includes("10"); }).length;
  ok("หลายคำ 'เทมเปอร์ 10' = ต้องมีครบทุกคำ · ได้ครบทุกตัว (" + r2.length + "/" + want2 + ")", r2.length === want2 && want2 >= 5 && r2.some((i) => i.label === "เทมเปอร์ใส หนา 10 มม." || /เทมเปอร์ใส/.test(i.label)));
  const rs = flat(filterGlassGroups(groups, "ลามิเนต ใส"));
  ok("'ลามิเนต ใส' เจอหลายตัว (" + rs.length + ")", rs.length >= 2 && rs.every((i) => /ลามิเนต/.test(i.label + i.value) && /ใส/.test(i.label + i.value)));
  const r3 = flat(filterGlassGroups(groups, "ใส6"));
  ok("ไม่สนช่องว่าง: 'ใส6' เจอกระจกใส 6 มม.", r3.length > 0 && r3.every((i) => /ใส/.test(i.label + i.value) && /6/.test(i.label + i.value)));
  ok("ไม่เจอ = รายการว่าง (หน้าจอขึ้น 'ไม่เจอกระจก')", flat(filterGlassGroups(groups, "zzzไม่มีแน่")).length === 0);
  ok("กลุ่มที่ไม่มีตัวเหลือ ถูกซ่อน", filterGlassGroups(groups, "ลูกฟูก").every((g) => g.items.length > 0) && filterGlassGroups(groups, "ลูกฟูก").length === 1);
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const files = ["src/components/Calculator40Client.tsx", "src/components/calculator40/RoomComposer.tsx", "src/components/calculator40/SubPanesSection.tsx"];
  const cnt = files.map((f) => (read(f).match(/<GlassPicker\b/g) || []).length);
  // 26 พ.ย.69 ห้องกระจกมีช่อง "ชนิดกระจกหลังคา" เพิ่ม 1 จุด (หน้าคิดราคาใช้ช่อง type glass ตัวเดิม)
  ok("ช่องกระจกทั้ง 7 จุดใช้ตัวค้นหา (หน้าคิดราคา 2 · ห้องกระจก 4 · ผสมบาน 1) = " + cnt.join("/"), cnt[0] === 2 && cnt[1] === 4 && cnt[2] === 1);

  // ── หลังคากระจก เลือกชนิดกระจกลามิเนต (เจ้าของ 26 พ.ย.69) ──
  const lam = flat(glassGroupsOnly(groups, "ลามิเนต"));
  ok("กระจกหลังคา: มีแต่ลามิเนต ไม่มีแผ่นแทนกระจก (" + lam.length + " รายการ)", lam.length >= 30 && lam.every((i) => (i.label + i.value).includes("ลามิเนต")));
  ok("กระจกหลังคา: ทุกตัวมีราคาในตารางกระจก", lam.every((i) => PB.GLASS[glassPriceKey(i.value)] > 0));
  // กระจกมาตรฐานของวัสดุมุง ต้องราคาเท่าตารางหลังคา — ไม่งั้น "ไม่เลือก" กับ "เลือกตัวมาตรฐานเอง" ราคาไม่เท่ากัน
  ok("กระจกมาตรฐานหลังคา ราคาตรงตารางหลังคา (4+4 · 5+5)", Object.entries(ROOF_GLASS_STD).every(([m, g]) => PB.GLASS[glassPriceKey(g)] === PB.ROOFMAT[m]));
  ok("ชื่อวัสดุมุง: เลือกกระจกเอง = กระจก + ชื่อ · ไม่เลือก = ตัวมาตรฐานชื่อเต็ม · ไม่ใช่กระจก = ชื่อเดิม",
    roofMaterialLabel("กระจก 4+4", { roofglass: lam[0].value }) === "กระจก" + lam[0].label && roofMaterialLabel("กระจก 4+4", {}) === "กระจกลามิเนตใส ฟิล์มใส 0.38 หนา 4+4 มม."
    && roofMaterialLabel("กระจก 5+5", {}) === "กระจกลามิเนตใส ฟิล์มใส 0.38 หนา 5+5 มม." && roofMaterialLabel("ไวนิล", { roofglass: lam[0].value }) === "ไวนิล");
  // เจ้าของท้วงรอบ 2: 4+4 / 5+5 ก็คือกระจกลามิเนต ไม่แยก → ช่องวัสดุมุงมีกระจกตัวเดียว
  {
    const mats = PRODUCTS.roof.materials, shown = roofMaterialOptions(mats);
    ok("ช่องวัสดุมุง: กระจกเหลือตัวเลือกเดียว (" + shown.filter((m) => m.startsWith("กระจก")).join(",") + ")", shown.filter((m) => m.startsWith("กระจก")).length === 1 && shown.length === mats.length - 1);
    ok("ใบเก่าที่เก็บ กระจก 5+5 → ช่องวัสดุมุงโชว์ตัวเลือกกระจกตัวเดียวกัน", roofMaterialSelectValue("กระจก 5+5", mats) === "กระจก 4+4" && roofMaterialSelectValue("ไวนิล", mats) === "ไวนิล");
    ok("รุ่นที่ไม่มีกระจก: รายการวัสดุไม่ถูกแตะ", roofMaterialOptions(PRODUCTS.wall_roofsheet.materials).length === PRODUCTS.wall_roofsheet.materials.length);
    // เลือกตัวมาตรฐาน 5+5 จากรายการ (วัสดุมุงภายในยังเป็น 4+4) = ราคาเท่าใบเก่าที่เก็บ "กระจก 5+5" ทุกบาท ทั้งทุนและขาย
    for (const id of ["roof", "roof_gable", "roof_slide"]) {
      const P = PRODUCTS[id], o = { w: 400, h: 300, p: P.defaults?.p ?? 1, form: P.defForm, profitPct: 30, installProfitPct: 30, addons: {} };
      const old55 = computeCost(PB, P, { ...o, material: "กระจก 5+5" });
      const new55 = computeCost(PB, P, { ...o, material: "กระจก 4+4", spec: { roofglass: ROOF_GLASS_STD["กระจก 5+5"] } });
      ok(id + ": เลือก 5+5 มาตรฐานจากรายการ = ใบเก่า กระจก 5+5 (ทุน " + Math.round(old55.cost.total) + " · ขาย " + Math.round(old55.sell.withInstall) + ")",
        Math.abs(old55.cost.total - new55.cost.total) < 0.01 && Math.abs(old55.sell.withInstall - new55.sell.withInstall) < 0.01 && Math.abs(old55.sell.mfgOnly - new55.sell.mfgOnly) < 0.01);
      const old44 = computeCost(PB, P, { ...o, material: "กระจก 4+4" });
      const new44 = computeCost(PB, P, { ...o, material: "กระจก 5+5", spec: { roofglass: ROOF_GLASS_STD["กระจก 4+4"] } });
      ok(id + ": ใบเก่า 5+5 เปลี่ยนเป็น 4+4 มาตรฐานจากรายการ = ราคา กระจก 4+4", Math.abs(old44.cost.total - new44.cost.total) < 0.01 && Math.abs(old44.sell.withInstall - new44.sell.withInstall) < 0.01);
    }
  }
  // ราคา: หลังคา 4×3 ม. เลือกกระจกเอง → ทุนต่างจากมาตรฐาน = พื้นที่ × เผื่อเศษ 1.2 × ส่วนต่างราคากระจก
  {
    const P = PRODUCTS.roof, pick = "ลามิเนตใส ฟิล์มเขียว 0.76 หนา 5+5 มม.";
    const o = { w: 400, h: 300, p: 1, form: P.defForm, material: "กระจก 4+4", profitPct: 30, installProfitPct: 30, addons: {} };
    const r0 = computeCost(PB, P, o), r1 = computeCost(PB, P, { ...o, spec: { roofglass: pick } }), r2 = computeCost(PB, P, { ...o, spec: { roofglass: ROOF_GLASS_STD["กระจก 4+4"] } });
    const g1 = r1.lines.filter((l) => l.roofGlass);
    const area = g1.reduce((x, l) => x + l.qty, 0);
    ok("หลังคากระจก: เลือกเอง ทุนต่าง = พื้นที่ × 1.2 × ส่วนต่างราคา", g1.length > 0 && Math.abs((r1.cost.total - r0.cost.total) - area * 1.2 * (PB.GLASS[glassPriceKey(pick)] - PB.ROOFMAT["กระจก 4+4"])) < 1);
    ok("หลังคากระจก: เลือกตัวมาตรฐานเอง = ราคาเท่าไม่เลือก", Math.abs(r2.cost.total - r0.cost.total) < 0.01 && Math.abs(r2.sell.withInstall - r0.sell.withInstall) < 0.01);
    ok("หลังคาไวนิล: ค่ากระจกที่ค้างอยู่ไม่มีผล", computeCost(PB, P, { ...o, material: "ไวนิล", spec: { roofglass: pick } }).cost.total === computeCost(PB, P, { ...o, material: "ไวนิล" }).cost.total);
  }
  ok("ทุกรุ่นที่มุงกระจกได้ มีช่องชนิดกระจกหลังคา", Object.values(PRODUCTS).filter((p) => (p.materials || []).some((m) => String(m).startsWith("กระจก"))).every((p) => (p.specOpts || []).some((x) => x.key === "roofglass" && x.type === "glass")));
  ok("ไม่เหลือ <select> กระจกแบบเก่า (optgroup รายการกระจก)", files.every((f) => !/<optgroup key=\{(g|gp)\.cat\}/.test(read(f))));
}
// ── แผ่นหลังคาแทนกระจก (เจ้าของ 3 ธ.ค.69: "เพิ่มแผ่นหลังคาเข้าไปในดรอปดาวกระจกของทุก ๆ บาน · ทำหมวดให้อยู่ด้วยกัน") ──
console.log("\n═══ แผ่นหลังคาแทนกระจก ═══");
{
  const gs = glassOptionGroups(PB);
  const grp = gs.find((g) => g.cat === ROOF_SHEET_CAT);
  ok(`มีหมวด "แผ่นหลังคา" ในดรอปดาวน์กระจก (${grp?.items.length ?? 0} แผ่น) อยู่รวมกันหมวดเดียว`, !!grp && grp.items.length === ROOF_SHEETS.length && gs.filter((g) => g.items.some((i) => isRoofSheetGlass(i.value))).length === 1);
  ok("ทุกแผ่นมีราคาในตารางแผ่นหลังคาเดียวกับงานหลังคา (PB.ROOFMAT)", ROOF_SHEETS.every(([, key]) => PB.ROOFMAT[key] > 0), ROOF_SHEETS.filter(([, key]) => !(PB.ROOFMAT[key] > 0)).map((x) => x[1]).join(","));
  ok("ค่าที่เก็บไม่ชนกับคีย์/ชื่อกระจก", grp.items.every((i) => !(PB.GLASS[i.value] > 0) && glassPriceKey(i.value) === i.value && !GLASS_EXTRA.includes(i.value)));
  ok("ชื่อในหมวดไม่ซ้ำ", new Set(grp.items.map((i) => i.label)).size === grp.items.length);
  ok("เผื่อเศษแผ่นเท่ากับงานหลังคา (×" + ROOF_BUF + ")", ROOF_SHEET_BUF === ROOF_BUF);
  const V = (k) => "แผ่นหลังคา " + k;
  // ราคาแผ่น/ตร.ม. — แผ่นที่ตารางคิดเป็น แผ่น/เมตร ต้องแปลงด้วยพื้นที่ที่ปูได้
  ok("ราคา/ตร.ม.: ชินโคร์ Shade = ราคาตารางตรง ๆ", roofSheetSheetPerSqm(PB, V("ชินโคร์ Shade 4มม")) === PB.ROOFMAT["ชินโคร์ Shade 4มม"]);
  ok("ราคา/ตร.ม.: ไวนิลขาว = ราคาแผ่น ÷ 1.75 (0.25 × 7 ม.)", roofSheetSheetPerSqm(PB, V("ไวนิล")) === Math.round(PB.ROOFMAT["ไวนิล"] / 1.75 * 100) / 100, roofSheetSheetPerSqm(PB, V("ไวนิล")));
  ok("ราคา/ตร.ม.: ไวนิล เทา/น้ำตาล = ราคาแผ่น ÷ 2.052 (0.342 × 6 ม.)", roofSheetSheetPerSqm(PB, V("ไวนิล สี")) === Math.round(PB.ROOFMAT["ไวนิล สี"] / 2.052 * 100) / 100);
  ok("ราคา/ตร.ม.: ดีไลท์ ÷ 2.4 · โพลีตัน ÷ 1.22", roofSheetSheetPerSqm(PB, V("ดีไลท์")) === Math.round(PB.ROOFMAT["ดีไลท์"] / 2.4 * 100) / 100 && roofSheetSheetPerSqm(PB, V("โพลีตัน")) === Math.round(PB.ROOFMAT["โพลีตัน"] / 1.22 * 100) / 100);
  // ตัวแปลงต้องตรงกับผนังแผ่นหลังคา (wall_roofsheet) — แก้ที่เดียวแล้วอีกที่ไม่ตาม = ราคาแผ่นเดียวกัน 2 ราคา
  const wall = PRODUCTS.wall_roofsheet.consum.filter((c) => String(c.ref || "").startsWith("ROOFMAT."));
  const mism = [];
  for (const [, key, cover] of ROOF_SHEETS) {
    const c = wall.find((x) => x.ref === "ROOFMAT." + key);
    if (!c) continue;   // ไวนิล สี ยังไม่มีในผนัง
    const m = /area\/([0-9.]+)/.exec(String(c.count));
    const wc = m ? Number(m[1]) : 1;
    if (wc !== cover) mism.push(`${key}: บาน ${cover} ≠ ผนัง ${wc}`);
  }
  ok("ตัวแปลงเป็น ตร.ม. ตรงกับผนังแผ่นหลังคา", mism.length === 0, mism.join(" · "));
  ok('ชื่อที่โชว์/พิมพ์ = "แผ่นหลังคา …" (ไม่ถูกแปลงเป็นชื่อกระจก)', glassDisplayName(V("โพลีตัน")) === "แผ่นหลังคา โพลีตัน" && glassDisplayName(V("ชินโคร์ Prime 10มม")) === "แผ่นหลังคา ชินโคร์ Prime 10 มม." && glassCanonical(V("โพลีตัน")) === V("โพลีตัน"));
  ok("ช่องกระจกจริง (ช่องแสง · กระจกหลังคา) ไม่มีแผ่นหลังคา", !glassGroupsRealOnly(gs).some((g) => g.cat === ROOF_SHEET_CAT || g.cat === "แทนกระจก") && !glassGroupsOnly(gs, "").some((g) => g.items.some((i) => isRoofSheetGlass(i.value))));
  ok('พิมพ์ค้น "หลังคา" / "ชินโคร์" เจอ', filterGlassGroups(gs, "หลังคา").some((g) => g.cat === ROOF_SHEET_CAT) && filterGlassGroups(gs, "ชินโคร์").flatMap((g) => g.items).length === 5);
  ok("ไม่ใช่แผ่นหลังคา = null", roofSheetOf("เขียว 6มม.") === null && roofSheetOf("") === null && !isRoofSheetGlass("แผ่นคอมโพสิต") && roofSheetCostPerSqm(PB, "ใส 6มม.") === 0);

  // ทุกรุ่นที่มีกระจก: เลือกแผ่นหลังคาแล้ว "ค่ากระจก" ถูกแทนด้วย พื้นที่ × ราคาแผ่น/ตร.ม. × 1.2 — ส่วนอื่นของบานไม่ขยับ
  const ids = Object.keys(PRODUCTS).filter((id) => PRODUCTS[id].glass);
  const bad = []; let n = 0;
  for (const id of ids) {
    const P = PRODUCTS[id];
    const o = { w: P.defaults?.w, h: P.defaults?.h, p: P.defaults?.p, color: "white" };
    for (const [, key] of [ROOF_SHEETS[0], ROOF_SHEETS[4], ROOF_SHEETS[9]]) {
      const a = computeCost(PB, P, o), b = computeCost(PB, P, { ...o, glassType: V(key) });
      const la = a.lines.filter((l) => l.cat === "glass" && !l.litType), lb = b.lines.filter((l) => l.cat === "glass" && !l.litType);
      const areaA = la.reduce((x, l) => x + l.qty, 0);
      if (!(areaA > 0)) continue;
      const amtA = la.reduce((x, l) => x + l.amount, 0), amtB = lb.reduce((x, l) => x + l.amount, 0);
      const unit = roofSheetCostPerSqm(PB, V(key));
      if (lb.length !== 1 || !lb[0].roofSheet || lb[0].unitPrice !== unit) { bad.push(`${id}/${key}: ไม่มีบรรทัดแผ่น`); continue; }
      if (Math.abs(lb[0].qty - areaA) > 0.011) bad.push(`${id}/${key}: พื้นที่ ${lb[0].qty} ≠ ${areaA}`);
      // พื้นที่ในบรรทัดปัด 2 ตำแหน่ง → ยอมคลาดได้เท่าการปัดนั้น (± 0.005 ตร.ม. × ราคา) + ปัดบาทของรุ่นที่ปัดค่ากระจก
      const exp = lb[0].qty * unit;
      if (Math.abs(amtB - exp) > unit * 0.0051 + (P.glassRound ? 0.51 : 0.02)) bad.push(`${id}/${key}: ค่าแผ่น ${amtB} ≠ ${exp.toFixed(2)}`);
      if (Math.abs((b.cost.total - a.cost.total) - (amtB - amtA)) > 1.01) bad.push(`${id}/${key}: ทุนต่าง ${(b.cost.total - a.cost.total).toFixed(2)} ≠ ค่าแผ่นต่าง ${(amtB - amtA).toFixed(2)}`);
      if ((b.hwMissing || []).some((m) => /แผ่นหลังคา|กระจก/.test(m.name || ""))) bad.push(`${id}/${key}: ขึ้นเตือนไม่มีราคา`);
      if ((b.weight?.missing || []).some((m) => /อ่านความหนา/.test(m))) bad.push(`${id}/${key}: เตือนอ่านความหนากระจก`);
      n++;
    }
  }
  ok(`ทุกรุ่นที่มีกระจก (${ids.length} รุ่น × 3 แผ่น = ${n} เคส): ค่ากระจกถูกแทนด้วยค่าแผ่น ส่วนอื่นไม่ขยับ`, bad.length === 0 && n >= ids.length * 2, bad.slice(0, 6).join(" | "));
  const P0 = PRODUCTS.sms_slide, o0 = { w: 300, h: 200, p: 2, color: "white" };
  const g0 = computeCost(PB, P0, o0), s0 = computeCost(PB, P0, { ...o0, glassType: V("โพลีตัน") }), m0 = computeCost(PB, P0, { ...o0, glassType: V("เมทัลชีท EPS 1 นิ้ว PVC") });
  ok("น้ำหนักบาน: โพลีตันใช้ กก./ตร.ม. ของแผ่น (เบากว่ากระจก)", s0.weight.glass > 0 && s0.weight.glass < g0.weight.glass && Math.abs(s0.weight.glass - s0.glassArea * PB.ROOFMAT_KG["โพลีตัน"]) < 0.02, s0.weight.glass);
  ok("น้ำหนักบาน: แผ่นที่ยังไม่มีเลขน้ำหนัก (เมทัลชีท) = เตือน ไม่เดา", m0.weight.glass === 0 && m0.weight.missing.some((x) => /เมทัลชีท/.test(x)));
  const stale = { ...PB, ROOFMAT: { ...PB.ROOFMAT, "โพลีตัน": 0 } };
  ok("แผ่นไม่มีราคา = ไม่โชว์ในดรอปดาวน์ + ใบเก่าที่เลือกไว้ขึ้นเตือน (ไม่คิด 0 เงียบ ๆ)", !glassOptionGroups(stale).flatMap((g) => g.items).some((i) => i.value === V("โพลีตัน")) && computeCost(stale, P0, { ...o0, glassType: V("โพลีตัน") }).hwMissing.some((m) => /แผ่นหลังคา โพลีตัน/.test(m.name)));
  const up = { ...PB, ROOFMAT: { ...PB.ROOFMAT, "โพลีตัน": PB.ROOFMAT["โพลีตัน"] + 122 } };
  ok("แก้ราคาแผ่นในตารางแผ่นหลังคา → ราคาในบานขยับตาม", Math.abs(roofSheetCostPerSqm(up, V("โพลีตัน")) - roofSheetCostPerSqm(PB, V("โพลีตัน")) - 120) < 0.011);
  const cl = fs.readFileSync(path.join(__dirname, "../src/components/Calculator40Client.tsx"), "utf8");
  ok('ใบเสนอ: "- แผ่นหลังคา … แทนกระจก" (ไม่ขึ้นคำว่ากระจกนำหน้า)', /if \(isRoofSheetGlass\(s\)\) return "- " \+ glassDisplayName\(s\) \+ " แทนกระจก"/.test(cl));
}
console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail ? 1 : 0);
