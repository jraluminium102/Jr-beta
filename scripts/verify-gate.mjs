#!/usr/bin/env node
/**
 * verify-gate — ประตูรั้วบานเลื่อน ต้องตรง "JR_ประตูรั้ว.xlsx" ทุกบรรทัด ทุกรูปแบบ
 * ─────────────────────────────────────────────────────────────────────────────
 * เจ้าของสั่ง 24 ส.ค.69 "คิดใหม่ทำใหม่ ยึดไฟล์ · เช็คให้ครบทุกรูปแบบ มันทำได้หลายรูปแบบมาก"
 *   รูปแบบ = แบบประกอบ 2 × แนวระแนง 2 × ชนิดใบ 2 × กล่อง 7 × ด้านโชว์ 6 × ช่องห่าง
 *   ล็อกไว้ 3 ชั้น: ① ตัวเลขตรงตัวอย่างในไฟล์ ② ใบตัด=คิดราคา ทุกคอมบิเนชัน ③ กฎที่ต้องไม่พัง
 *
 *   node scripts/verify-gate.mjs
 */
import fs from "node:fs";
import { computeCutList } from "../src/lib/cutlist/engine.ts";
import { CUT_SPEC_BY_ID } from "../src/lib/cutlist/products.ts";
import { cutInputFromRecipe } from "../src/lib/cutlist/from-recipe.ts";
import { compareCut } from "../src/lib/calculator40/compare-cut.ts";
import { computeCost } from "../src/lib/calculator40/engine.mjs";
import { PRODUCTS } from "../src/lib/calculator40/products.mjs";

const PB = JSON.parse(fs.readFileSync("src/lib/calculator40/pricebook.json", "utf8"));
// ⑦ ใช้หน้าเทียบ: สภาพแวดล้อมเทสไม่มีราคาสโตร์ → engine ถอยไปสูตรเก่า+ติดป้าย "รอเติมราคา" (โปรดักชันมีราคา)
//   จำลองว่าสโตร์มีราคาทุกรหัส เหมือน sweep-compare (3 ก.ย.69)
PB.SKUPRICE = new Proxy(PB.SKUPRICE ?? {}, { get: (t, k) => (typeof k === "string" && k ? (t[k] ?? 1) : t[k]) });
const SPEC = CUT_SPEC_BY_ID.gate_slide;
let pass = 0, fail = 0;
const ok = (label, cond, got = "") => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "✅" : "❌"} ${label}${cond || got === "" ? "" : `  (${got})`}`);
};
const cut = (o) => computeCutList(SPEC, { ...SPEC.defaults, ...o }, 1);
const row = (r, name) => r.rows.find((x) => x.name === name);
const barsOf = (r, code) => r.barsByCode.find((b) => b.code === code)?.bars ?? 0;

// ── ① ตัวอย่างในไฟล์: 350×180 · ยัดใน · ตั้ง · ระแนง · กล่อง 1×1.6 · โชว์ 1.6" · ห่าง 5 ──
console.log('\n═══ ① ตรงตัวอย่างในไฟล์ (350×180 ยัดใน ตั้ง ระแนง กล่อง 1×1.6 โชว์1.6" ห่าง5) ═══');
{
  const r = cut({});
  const want = [
    ["เสาตั้งข้าง (2×4)", 164.5, 2],
    ["เสานอนบน (2×4, รวมหาง)", 380, 1],
    ["เสานอนล่าง (2×4, รวมหาง)", 380, 1],
    ["เสาตั้งท้ายหาง (2×4)", 164.5, 1],
    ["เส้นทแยงค้ำมุมบน (2×4)", 39.1, 1],
    ["ใบระแนง A", 144.1, 37],   // 24 พ.ย.69 โชว์ 1.6 = 4.5 ซม. (เดิม 4.06 → 39 ใบ)
    ["ใบระแนง B (สลับ)", 0, 0],
    ['ฉากข้อต่อ 2" (เฉพาะแปะนอก)', 350, 0],
    ["เสารับไกด์ (4×4) — เสาแยก", 180, 1],
    ['ราง ฉากเหล็ก 1.5"+เพลา 4หุน', 650, 1],
  ];
  for (const [name, len, qty] of want) {
    const x = row(r, name);
    ok(`${name}: ยาว ${len} × ${qty}`, x && Math.abs(x.len - len) < 0.05 && x.qty === qty, `${x?.len} × ${x?.qty}`);
  }
  // ④ สรุปจำนวนเส้น (ท่อน 6 ม.) ในไฟล์
  ok('④ กล่อง 2×4 = 3 เส้น', barsOf(r, 'กล่อง 2"x4"') === 3, String(barsOf(r, 'กล่อง 2"x4"')));
  ok("④ ใบระแนง A = 10 เส้น", barsOf(r, 'กล่อง 1"x1.6"') === 10, String(barsOf(r, 'กล่อง 1"x1.6"')));
  ok("④ เสารับไกด์ 4×4 = 1 เส้น", barsOf(r, 'กล่อง 4"x4"') === 1, String(barsOf(r, 'กล่อง 4"x4"')));
}

// ── ② ระแนงสลับ: A3:B5 โชว์เท่ากัน 1.6 = 4.5 ซม. → รวม 37 = A 15 + B 22 (ไฟล์ลง 4.06 ไว้ได้ 39 = 15+24 — ผิด เจ้าของท้วง 24 พ.ย.69) ──
console.log("\n═══ ② ระแนงสลับ A3:B5 (รวม 37 = A 15 + B 22) ═══");
{
  const r = cut({ slatType: "ระแนงสลับ" });
  const a = row(r, "ใบระแนง A")?.qty, b = row(r, "ใบระแนง B (สลับ)")?.qty;
  ok("A = 15", a === 15, String(a));
  ok("B = 22", b === 22, String(b));
  ok("A+B = 37 เท่าเดี่ยว", a + b === 37, String(a + b));
  ok("ใบสลับยาวเท่าใบ A", row(r, "ใบระแนง B (สลับ)")?.len === row(r, "ใบระแนง A")?.len);
}

// ── ③ แปะนอก: เสาตั้งหักลึกกว่า · ใบระแนงบวก 5 · มีฉากข้อ 2" · เสารับไกด์ +5 ──
console.log("\n═══ ③ แปะนอก (⑥ แผงแก้ค่า) ═══");
{
  const inn = cut({}), out = cut({ fit: "แปะนอก" });
  ok("เสาตั้ง ยัดใน H−15.5 · แปะนอก H−17.5",
    row(inn, "เสาตั้งข้าง (2×4)").len === 164.5 && row(out, "เสาตั้งข้าง (2×4)").len === 162.5,
    `${row(inn, "เสาตั้งข้าง (2×4)").len} / ${row(out, "เสาตั้งข้าง (2×4)").len}`);
  ok("ใบระแนง ยัดใน −20.4 · แปะนอก +5",
    row(inn, "ใบระแนง A").len === 144.1 && row(out, "ใบระแนง A").len === 167.5,
    `${row(inn, "ใบระแนง A").len} / ${row(out, "ใบระแนง A").len}`);
  ok('ฉากข้อ 2" มีเฉพาะแปะนอก (ยาว = W)',
    row(inn, 'ฉากข้อต่อ 2" (เฉพาะแปะนอก)').qty === 0 && row(out, 'ฉากข้อต่อ 2" (เฉพาะแปะนอก)').qty === 1 && row(out, 'ฉากข้อต่อ 2" (เฉพาะแปะนอก)').len === 350);
  ok("เสารับไกด์ ยัดใน H · แปะนอก H+5",
    row(inn, "เสารับไกด์ (4×4) — เสาแยก").len === 180 && row(out, "เสารับไกด์ (4×4) — เสาแยก").len === 185);
}

// ── ④ แนวระแนง: ตั้ง กระจายบนเสานอน(W) · นอน กระจายบนเสาตั้ง ──
console.log("\n═══ ④ แนวระแนง — ช่วงกระจายสลับด้าน (ตรงไฟล์ ② คำนวณ) ═══");
{
  const v = cut({ slatDir: "ตั้ง" }), h = cut({ slatDir: "นอน" });
  ok("ตั้ง: ใบยาว = เสาตั้ง−20.4 = 144.1 · จำนวนจาก W", row(v, "ใบระแนง A").len === 144.1 && row(v, "ใบระแนง A").qty === 37);
  // นอน: ช่วง = เสาตั้ง 164.5 · โชว์ 4.5 + ห่าง 5 = 9.5 → 18 ใบ (เดิมโชว์ 4.06 ได้ 19) · ใบยาว = W−20.4 = 329.6
  ok("นอน: ใบยาว = W−20.4 = 329.6 · จำนวน 18 (ช่วง=เสาตั้ง)",
    row(h, "ใบระแนง A").len === 329.6 && row(h, "ใบระแนง A").qty === 18,
    `${row(h, "ใบระแนง A").len} × ${row(h, "ใบระแนง A").qty}`);
}

// ── ⑤ กวาดทุกคอมบิเนชัน: ใบตัด vs คิดราคา ต้องได้ "จำนวนเส้นต่อรหัส" เท่ากันเป๊ะ ──
console.log("\n═══ ⑤ กวาดทุกรูปแบบ — ใบตัด = คิดราคา (จำนวนเส้นต่อรหัส) ═══");
{
  const BOX = ["1x1", "1x1.5", "1x1.6", "1x4", "1x5", "1.6x1.6", "1.6x4"];
  const FACE = ["1", "5", "2.54", "3.81", "4.5", "10.16"];
  let n = 0; const bad = [];
  for (const gfit of ["ยัดใน", "แปะนอก"])
    for (const form of ["ตั้ง", "นอน"])
      for (const gslat of ["ระแนง", "ระแนงสลับ"])
        for (const material of BOX)
          for (const rnFace of FACE)
            for (const rnGap of [2, 5, 15])
              for (const [w, h] of [[350, 180], [600, 240], [200, 120]]) {
                n++;
                const spec = { gfit, gslat, rnFace, rnGap: String(rnGap), gboxB: material, gfaceB: rnFace, gaRun: "3", gbRun: "5" };
                const calc = computeCost(PB, PRODUCTS.gate, { w, h, p: 1, form, material, color: "white", colorKey: "white", spec, addons: {} });
                const map = cutInputFromRecipe({ kind: "std", prodId: "gate", w, h, p: 1, form, material, spec });
                const c = computeCutList(SPEC, map.input, 1);
                // รวมเส้นต่อรหัสฝั่งคิดราคา (poolBars ให้เศษเส้น → รวมแล้วปัดขึ้น = จำนวนเส้นจริง)
                const byCode = new Map();
                for (const l of calc.lines) if (l.cat === "alu" && l.code) byCode.set(l.code, (byCode.get(l.code) ?? 0) + (Number(l.qty) || 0));
                for (const b of c.barsByCode) {
                  const got = Math.round(byCode.get(b.code) ?? 0);
                  if (got !== b.bars) bad.push(`${gfit}/${form}/${gslat}/${material}/โชว์${rnFace}/ห่าง${rnGap}/${w}×${h} ${b.code}: คิดราคา ${got} ≠ ใบตัด ${b.bars}`);
                }
              }
  ok(`${n} คอมบิเนชัน — จำนวนเส้นตรงกันทุกเคส`, bad.length === 0, bad.slice(0, 4).join(" · ") + (bad.length > 4 ? ` …อีก ${bad.length - 4}` : ""));
}

// ── ⑥ กฎที่ต้องไม่พัง ──
console.log("\n═══ ⑥ กฎที่ต้องไม่พัง ═══");
{
  ok("ทุกเส้นอลูผูกรหัสสโตร์ (ยกเว้นรางเหล็ก ที่ยังไม่มีในสโตร์)",
    PRODUCTS.gate.alu.filter((a) => !a.code).every((a) => /ราง/.test(a.name)),
    PRODUCTS.gate.alu.filter((a) => !a.code).map((a) => a.name).join(","));
  // ฉากข้อต่อ ผูกด้วย sku ตรง (JR02944) ไม่ใช่ชื่อกล่อง · รางเหล็กไม่มีในสโตร์
  ok("ทุกเส้นมี box ผูกชื่อกล่อง (ยกเว้น ฉากข้อต่อ ที่ผูก sku ตรง กับ ราง ที่ไม่มีในสโตร์)",
    PRODUCTS.gate.alu.filter((a) => !a.box).every((a) => /ราง|ฉากข้อต่อ/.test(a.name)),
    PRODUCTS.gate.alu.filter((a) => !a.box).map((a) => a.name).join(","));
  const r = cut({});
  // เจ้าของให้รหัส 26 ส.ค.69: ล้อ 2 ตัวมีในสโตร์ หักสต็อกจริง · มอเตอร์/รีโมท ของสั่งตามงาน ไม่ผูก
  const hwSku = (n) => r.hardware.find((h) => h.name.includes(n));
  ok('ล้อวิ่ง 3" → JR02942 (หักสต็อก)', hwSku("ล้อวิ่ง")?.sku === "JR02942" && !hwSku("ล้อวิ่ง")?.noStock, String(hwSku("ล้อวิ่ง")?.sku));
  ok("ล้อไกด์ประคองหลัง → JR02943 (หักสต็อก)", hwSku("ล้อไกด์")?.sku === "JR02943" && !hwSku("ล้อไกด์")?.noStock, String(hwSku("ล้อไกด์")?.sku));
  ok("มอเตอร์/รีโมท = ของสั่งตามงาน ไม่ผูก sku ไม่หักสต็อก",
    r.hardware.filter((h) => /มอเตอร์|รีโมท/.test(h.name)).every((h) => !h.sku && h.noStock));
  ok("ฉากข้อต่อ 2\" ผูก JR02944", PRODUCTS.gate.alu.some((a) => a.code === "JR02944"));
  ok("กล่อง 1×5 ผูกชื่อจริงในสโตร์ \"กล่อง 1x5\" (เซนติเมตร ไม่ใช่นิ้ว)",
    PRODUCTS.gate.alu.some((a) => a.code === "กล่อง 1x5"));
  // ช่องห่างมาก = ใบน้อยลง = ถูกลง · ถี่ = แพงขึ้น (กันสูตรกลับด้าน)
  const cheap = computeCost(PB, PRODUCTS.gate, { w: 350, h: 180, p: 1, form: "ตั้ง", material: "1x1.6", color: "white", colorKey: "white", spec: { rnGap: "15" }, addons: {} });
  const dear = computeCost(PB, PRODUCTS.gate, { w: 350, h: 180, p: 1, form: "ตั้ง", material: "1x1.6", color: "white", colorKey: "white", spec: { rnGap: "2" }, addons: {} });
  ok("ห่าง 15 ถูกกว่า ห่าง 2", cheap.cost.total < dear.cost.total, `${Math.round(cheap.cost.total)} < ${Math.round(dear.cost.total)}`);
  // มือผลัก = ตัดมอเตอร์ 16,000
  const push = computeCost(PB, PRODUCTS.gate, { w: 350, h: 180, p: 1, form: "ตั้ง", material: "1x1.6", color: "white", colorKey: "white", spec: { drive: "มือผลัก (ไม่มีมอเตอร์)" }, addons: {} });
  const moto = computeCost(PB, PRODUCTS.gate, { w: 350, h: 180, p: 1, form: "ตั้ง", material: "1x1.6", color: "white", colorKey: "white", spec: {}, addons: {} });
  // v20.1 (3 ก.ย.69): ชีตราคาออโต้ มอเตอร์ประตูรั้ว = 10,000 (เว็บเคยค้าง 16,000)
  // 26 พ.ย.69 (ไฟล์ #42): มีมอเตอร์ = รีโมทแถม 1 ตัว (ทุน 500) ติดมาด้วย → มือผลักตัดทั้งมอเตอร์ 10,000 + รีโมท 500
  ok("มือผลัก = ตัดมอเตอร์ 10,000 + รีโมทแถม 500", Math.round(moto.cost.total - push.cost.total) === 10500, String(Math.round(moto.cost.total - push.cost.total)));
  // รีโมท 2 ตัว = +1,000
  const rem = computeCost(PB, PRODUCTS.gate, { w: 350, h: 180, p: 1, form: "ตั้ง", material: "1x1.6", color: "white", colorKey: "white", spec: { gremote: "2" }, addons: {} });
  // ตั้งต้น 1 ตัว (แถม) → 2 ตัว = ทุนเพิ่ม 500 · ขายเพิ่ม 1,000 ฟิก (ตัวที่ 2 ขึ้นไป)
  ok("รีโมท 2 ตัว = ทุน +500 · ขาย +1,000 (แถมตัวแรก)", Math.round(rem.cost.total - moto.cost.total) === 500 && Math.round(rem.sell.withInstall - moto.sell.withInstall) === 1000, Math.round(rem.cost.total - moto.cost.total) + " / " + Math.round(rem.sell.withInstall - moto.sell.withInstall));
}

// ── ⑦ ของสั่งตามงาน ต้องขึ้นเขียว "ไม่สต็อก สั่งใหม่" ไม่ใช่เทา "ไม่มีรหัส" (เจ้าของสั่ง 26 ส.ค.69) ──
console.log('\n═══ ⑦ ของสั่งตามงาน — หน้าเทียบต้องขึ้นเขียว ไม่ใช่ของตกหล่น ═══');
{
  const r = compareCut(PB, { prodId: "gate", w: 350, h: 180, p: 1, form: "ตั้ง", color: "white", spec: { gfit: "แปะนอก", gremote: "2" } });
  const all = [...(r.alu ?? []), ...(r.hardware ?? [])];
  const find = (n) => all.find((x) => x.name.includes(n));
  for (const n of ["ราง ฉากเหล็ก", "เหล็กยัดเสา", "มอเตอร์", "รีโมท"])
    ok(`${n} → "ไม่สต็อก สั่งใหม่"`, find(n)?.status === "ไม่สต็อก สั่งใหม่", String(find(n)?.status));
  ok("ไม่เหลือสถานะเทา/แดง/เหลืองสักบรรทัด",
    all.every((x) => x.status === "ตรง" || x.status === "ไม่สต็อก สั่งใหม่"),
    all.filter((x) => x.status !== "ตรง" && x.status !== "ไม่สต็อก สั่งใหม่").map((x) => `${x.name}:${x.status}`).join(" · "));
}

// ── ช่อง "[สลับ]" + หน่วยกล่อง (เจ้าของท้วง 27 ส.ค.69 "มั่วมาก") ──
console.log("\n═══ ⑦ ช่องระแนงสลับ ต้องล็อก + กล่องต้องโชว์หน่วย ═══");
{
  const G = PRODUCTS.gate;
  const ALT_KEYS = ["gboxB", "gfaceB", "gaRun", "gbRun"];
  ok("ฟิลด์เฉพาะระแนงสลับ ติดป้าย [สลับ] ครบ (หน้าเว็บใช้ป้ายนี้ล็อกช่อง)",
    ALT_KEYS.every((k) => String(G.specOpts.find((o) => o.key === k)?.label ?? "").startsWith("[สลับ]")),
    ALT_KEYS.filter((k) => !String(G.specOpts.find((o) => o.key === k)?.label ?? "").startsWith("[สลับ]")).join(","));

  // เลือกกล่อง B ตอนชนิดใบ = ระแนง ต้องไม่กระทบราคา (สูตรต้องเมิน ไม่ใช่แค่ UI ล็อก)
  const C = (spec) => computeCost(PB, G, { w: 350, h: 180, p: 1, form: "นอน", material: "1.6x4", color: "white", colorKey: "white", spec, addons: {} }).cost.total;
  ok("ระแนง (ไม่สลับ) → เปลี่ยนกล่อง B ราคาไม่ขยับ",
    C({ gslat: "ระแนง", gboxB: "1x1" }) === C({ gslat: "ระแนง", gboxB: "1.6x4" }));
  ok("ระแนงสลับ → เปลี่ยนกล่อง B ราคาต้องขยับ",
    C({ gslat: "ระแนงสลับ", gboxB: "1x1" }) !== C({ gslat: "ระแนงสลับ", gboxB: "1.6x4" }));

  // หน่วย: นิ้วตามกล่อง ยกเว้น 1×5 ที่เป็นเซนติเมตร — ต้องมีป้ายครบทั้งกล่อง A และ B
  const bl = G.specOpts.find((o) => o.key === "gboxB")?.labels ?? {};
  ok("กล่อง A มีป้ายหน่วยครบทุกขนาด", G.materials.every((m) => !!G.materialLabels?.[m]));
  ok("กล่อง B มีป้ายหน่วยครบทุกขนาด", G.specOpts.find((o) => o.key === "gboxB")?.opts.every((m) => !!bl[m]));
  ok('กล่องนิ้วโชว์เครื่องหมายนิ้ว (1×1.6″)', /″/.test(G.materialLabels["1x1.6"]) && /″/.test(bl["1x1.6"]));
  ok("กล่อง 1×5 โชว์เป็น ซม. ไม่ใช่นิ้ว",
    /ซม\./.test(G.materialLabels["1x5"]) && !/″/.test(G.materialLabels["1x5"]) && /ซม\./.test(bl["1x5"]) && !/″/.test(bl["1x5"]));

  // หน้าเทียบ + ใบเสนอ ต้องใช้ป้ายเดียวกัน ไม่โชว์คีย์ดิบ
  const cc = fs.readFileSync("src/app/(app)/calculator40/compare/CompareClient.tsx", "utf8");
  ok("หน้าเทียบส่งป้ายกล่อง A (materialLabels) ไปด้วย", cc.includes("prod.materialLabels"));
  ok("หน้าเทียบส่งป้าย specOpts (o.labels) ไปด้วย", cc.includes("o.opts ?? [], o.labels"));
  ok("หน้าเทียบล็อกช่อง [สลับ] เหมือนหน้าคิดราคา", cc.includes('o.label.startsWith("[สลับ]")'));
  const cl = fs.readFileSync("src/components/Calculator40Client.tsx", "utf8");
  ok("ใบเสนอพิมพ์ค่าตามป้าย ไม่ใช่คีย์ดิบ", cl.includes("o.labels?.[v] ?? v"));
  ok("ใบเสนอไม่พิมพ์ช่อง [สลับ] ตอนไม่ใช่ระแนงสลับ", cl.includes('if (isAlt && spec.gslat !== "ระแนงสลับ") return;'));
  ok("ใบเสนอไม่พิมพ์ป้าย [สลับ] ให้ลูกค้าเห็น", cl.includes('replace(/^\\[สลับ\\]\\s*/, "")'));
}
{
  // ⑩ พื้นที่คิดค่าแรง = ขนาดที่ปัดตามกฎชีต (ห่างมาตรฐานไม่เกิน 20 ซม. → ใช้ขนาดมาตรฐาน)
  //    เคย์ 220 ซม. เคยพลาดเพราะ 2.2×100 = 220.00000000000003 ทำให้กฎ "ไม่เกิน 20" ไม่ทำงาน (แก้ 22 ก.ย.69)
  const areaOf = (w, h) => computeCost(PB, PRODUCTS.gate, { w, h, p: 1, form: "ตั้ง", material: "1.6x4",
    spec: { gslat: "ระแนง", rnFace: "10.16", rnGap: "2" }, color: "white", colorKey: "white" }).laborCalc.area;
  ok("⑩ สูง 220 → คิดค่าแรงที่ 200 (ห่าง 20 พอดี)", areaOf(600, 220) === 12, String(areaOf(600, 220)));
  ok("⑩ สูง 180 → คิดค่าแรงที่ 200", areaOf(300, 180) === 6, String(areaOf(300, 180)));
  ok("⑩ สูง 250 → ไม่ปัด (ห่างเกิน 20 ทั้งสองทาง)", areaOf(400, 250) === 10, String(areaOf(400, 250)));
  ok("⑩ ค่าแรงประตูรั้ว 600×220 ตรงตาราง R4.1 (3,145 / 11,918)", (() => {
    const c = computeCost(PB, PRODUCTS.gate, { w: 600, h: 220, p: 1, form: "ตั้ง", material: "1.6x4",
      spec: { gslat: "ระแนง", rnFace: "10.16", rnGap: "2" }, color: "white", colorKey: "white" });
    return Math.round(c.labor.prod) === 3145 && Math.round(c.labor.install) === 11918;
  })());
}


console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail ? 1 : 0);
