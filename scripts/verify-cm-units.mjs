// verify-cm-units.mjs — ด่านกัน "หน้าคิดราคา 4.0 มีช่องกรอกหน่วยเมตรปนกับ ซม." (เว็บหลัก + หน้าเซลล์ /quote ใช้ตัวเดียวกัน)
// รัน:  node scripts/verify-cm-units.mjs
// ─────────────────────────────────────────────────────────────────────────────
// เจ้าของ 2 ธ.ค.69: "ทั้งเว็บหลัก รอง แก้หน่วยให้เป็น ซม. ทั้งหมด ตอนนี้บางอันเมตร บางอันเซน"
//   หลักการ: ค่าที่เก็บ/ส่งเข้าสูตร "ไม่เปลี่ยน" (หลายช่องเก็บเป็นเมตร · ใบเสนอเก่าจำเป็นเมตร) — แปลงเฉพาะหน้าจอด้วย CmInput
//   ① ตัวแปลง เมตร↔ซม. ไม่มีเศษลอย · ไป-กลับได้ค่าเดิม
//   ② ไม่มีช่องกรอก/ป้ายช่องที่เขียนหน่วย (ม.) เหลืออยู่ (เรตราคา "/ม." "ตร.ม." "กม." ไม่นับ — เป็นหน่วยของราคา ไม่ใช่ช่องกรอกขนาด)
//   ③ ช่องที่เคยกรอกเมตร มีตัวกันคนพิมพ์เมตรตามความเคยชิน
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { mToCm, cmToM, cmText } from "../src/lib/calculator40/cm.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
let pass = 0, fail = 0;
const ok = (label, cond, got = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✅" : "❌"} ${label}${cond || got === "" ? "" : `  (${got})`}`); };

console.log("═══ ① ตัวแปลง เมตร ↔ ซม. ═══");
ok("0.6 ม. = 60 ซม. (ไม่มีเศษลอย)", mToCm(0.6) === 60 && mToCm(2.55) === 255 && mToCm(0.07) === 7, `${mToCm(0.6)} ${mToCm(2.55)} ${mToCm(0.07)}`);
ok('ค่าเป็นข้อความ "4" = 400 ซม. · ว่าง/ไม่ใช่เลข = 0', mToCm("4") === 400 && mToCm("") === 0 && mToCm(undefined) === 0 && mToCm("abc") === 0);
ok("255 ซม. = 2.55 ม. · 33.3 ซม. = 0.333 ม. · 7 ซม. = 0.07 ม.", cmToM(255) === 2.55 && cmToM(33.3) === 0.333 && cmToM("7") === 0.07, `${cmToM(255)} ${cmToM(33.3)} ${cmToM("7")}`);
ok("ช่องว่าง/ติดลบ = 0", cmToM("") === 0 && cmToM(-50) === 0 && cmToM("x") === 0);
let bad = [];
for (let i = 1; i <= 3000; i++) { const m = i / 1000; if (cmToM(mToCm(m)) !== m) bad.push(m); }   // 1 มม. ถึง 3 ม. ทุก 1 มม.
ok("ไป-กลับได้ค่าเดิมทุกค่า 0.001–3.000 ม. (ใบเสนอเก่าเปิดมาแก้ ค่าไม่เพี้ยน)", bad.length === 0, bad.slice(0, 5).join(","));
bad = [];
for (let c = 1; c <= 5000; c++) { if (mToCm(cmToM(c)) !== c) bad.push(c); if (mToCm(cmToM(c + 0.5)) !== c + 0.5) bad.push(c + 0.5); }
ok("พิมพ์ ซม. อะไรไป (1–5,000 ทีละ 0.5) จอโชว์ค่านั้นกลับมา", bad.length === 0, bad.slice(0, 5).join(","));
ok("ข้อความ ซม. มีคอมมา", cmText(12.5) === "1,250" && cmText(0.455) === "45.5", `${cmText(12.5)} ${cmText(0.455)}`);

console.log("═══ ② ไม่มีช่องกรอกหน่วยเมตรเหลือ ═══");
const FILES = [
  "src/components/Calculator40Client.tsx", "src/components/calculator40/AddonsSection.tsx", "src/components/calculator40/RoomComposer.tsx",
  "src/components/calculator40/SubPanesSection.tsx", "src/components/calculator40/RoofSidesEditor.tsx",
];
for (const f of FILES) {
  const src = read(f).replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
  const hits = [];
  src.split("\n").forEach((l, i) => {
    if (/^\s*(\/\/|\*)/.test(l)) return;
    const code = l.replace(/\s\/\/ .*$/, "");
    // ช่องกรอก: placeholder / ป้าย label ที่ระบุหน่วยเมตร เช่น "กว้าง(ม.)" "ยาว (ม.)" "(ม. · เว้น=…)"
    if (/placeholder="[^"]*\(ม\.[^"]*"/.test(code) || /label="[^"]*\(ม\.[ )·][^"]*"/.test(code) || /\(ม\. · เว้น/.test(code)) hits.push(`${i + 1}: ${code.trim().slice(0, 70)}`);
  });
  ok(`${f.split("/").pop()} — ไม่มีช่องกรอกที่เขียนหน่วย (ม.)`, hits.length === 0, hits.join(" | "));
}
const calc = read("src/components/Calculator40Client.tsx");
ok("เลิกใช้ช่องกรอกเมตรของหลังคา (MetersField)", !/MetersField/.test(calc));
ok('หลังคา/กลาสเฮ้าส์: ป้าย "ความกว้าง (ซม.)" "ยื่น (ซม.)"', /<Field label="ความกว้าง \(ซม\.\)" value=\{w\}/.test(calc) && /<Field label="ยื่น \(ซม\.\)" value=\{h\}/.test(calc));
const products = read("src/lib/calculator40/products.mjs");
const labelHits = [...products.matchAll(/label: '([^']*\(ม\.[^']*)'/g)].map((m) => m[1]);
ok("สเปครุ่น: ไม่มีป้ายช่องที่เป็น (ม.)", labelHits.length === 0, labelHits.join(" | "));
ok("พื้นไม้เทียม: ป้ายกว้าง/ยาวเป็น ซม.", /dimLabels: \{ w: 'กว้างพื้น \(ซม\.\)', h: 'ยาวพื้น \(ซม\.\)'/.test(products));
ok("ช่องสเปคที่เก็บเป็นเมตร (unitM) ใช้ช่อง ซม. ทั้งหน้าปกติและห้องกระจก", /unitM: true/.test(products) && /\{o\.unitM \? \(\s*<CmInput/.test(calc) && /\{o\.unitM \? \(\s*<CmInput/.test(read("src/components/calculator40/RoomComposer.tsx")));
ok("ช่องที่เก็บเป็นเมตรทุกช่องผ่าน CmInput (ไม่แปลงเองกระจัดกระจาย)", (calc.match(/<CmInput/g) || []).length >= 4 && (read("src/components/calculator40/RoomComposer.tsx").match(/<CmInput/g) || []).length >= 14 && (read("src/components/calculator40/AddonsSection.tsx").match(/<CmNumberInput/g) || []).length >= 18 && (read("src/components/calculator40/SubPanesSection.tsx").match(/<CmInput/g) || []).length === 2);

console.log("═══ ③ กันคนพิมพ์เมตรตามความเคยชิน ═══");
ok("หลังคา/กลาสเฮ้าส์/พื้นไม้เทียม: กว้างหรือยื่นต่ำกว่า 30 ซม. = ไม่คิดราคา + บอกให้กรอก ซม.", /if \(prod\.roofShape \|\| prod\.spanMeters \|\| prod\.dimLabels\?\.meters\) \{\s*\n\s*if \(nw != null && nw < 30\) return/.test(calc) && /4 เมตร = 400/.test(calc));
const cmInput = read("src/components/calculator40/CmInput.tsx");
ok("ช่อง ซม. ทุกช่อง: เลขน้อยผิดปกติขึ้นป้ายช่วยแก้ ×100", /const suspicious = !disabled && warnBelow > 0 && cm > 0 && cm < warnBelow/.test(cmInput) && /ถ้าหมายถึง \{cm\} เมตร กดตรงนี้/.test(cmInput));
ok("ช่อง ซม. ส่งค่ากลับเป็นเมตร (สูตร/ใบเก่าไม่กระทบ)", /onM\(cmToM\(e\.target\.value\)\)/.test(cmInput));

console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail === 0 ? 0 : 1);
