// verify-sales-quote.mjs — ด่านกันหน้าคิดราคาของเซลล์ (/quote) "หลุดจากเว็บหลัก" หรือ "ทุน/กำไรรั่ว"
// รัน:  node scripts/verify-sales-quote.mjs
// ─────────────────────────────────────────────────────────────────────────────
// เจ้าของ 2 ธ.ค.69: "เปลี่ยนหน้านี้เป็นคิดราคา 4.0 · ระวังเรื่องอัพเดทเว็บหลักแล้วเว็บนี้ไม่อัพเดทตาม
//   ทำไงก็ได้ให้มันอัพเดทตามกันตลอด · คนใช้คือเซลล์ ใช้กดคิดราคาไว ๆ ไม่ผูกลูกค้าเข้าระบบ"
//   ① หน้า /quote ต้องใช้ตัวคิดราคาตัวเดียวกับเว็บหลัก (ไม่มีสูตร/ตารางราคา/คำสั่งดึงราคาของตัวเอง)
//   ② โหมดเซลล์ต้องไม่โชว์ทุน/กำไร/ตัวแก้ราคา/ผูกลูกค้า/บันทึกเข้าระบบ
//   ③ ป้าย/คำอธิบายของเสริมที่มีตัวเลขทุน ต้องถูกตัดในโหมดเซลล์
//   ④ รายการที่จำในเครื่อง + ข้อความคัดลอก ถูกต้อง
//   ⑤ ประตูรหัส: คุกกี้ httpOnly · เช็คสิทธิ์ทุกจุด · ดูรหัสได้เฉพาะคนมีสิทธิ์ตั้งค่า
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { scrubCostText } from "../src/lib/calculator40/sales-mode.ts";
import { buildSalesCopy, sanitizeSalesList, loadSalesList, saveSalesList, clearSalesList } from "../src/lib/calculator40/sales-list.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
const exists = (p) => fs.existsSync(path.join(__dirname, "..", p));

let pass = 0, fail = 0;
const ok = (label, cond, got = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✅" : "❌"} ${label}${cond || got === "" ? "" : `  (${got})`}`); };
const COST = /(ทุน|กำไร)/;

console.log("═══ ① หน้า /quote = ตัวคิดราคาตัวเดียวกับเว็บหลัก ═══");
const salesCalc = read("src/app/quote/SalesCalc.tsx");
const quotePage = read("src/app/quote/page.tsx");
const mainPage = read("src/app/(app)/calculator40/page.tsx");
const salesData = read("src/lib/quick-quote/sales-data.ts");
ok("หน้าเซลล์วาง <Calculator40Client salesMode …> ตัวเดียวกับเว็บหลัก", /<Calculator40Client\s+salesMode\b/.test(salesCalc) && /from "@\/components\/Calculator40Client"/.test(salesCalc));
for (const f of fs.readdirSync(path.join(__dirname, "../src/app/quote"))) {
  const src = read("src/app/quote/" + f);
  ok(`src/app/quote/${f} ไม่มีสูตร/ตารางราคาของตัวเอง`, !/engine\.mjs|products\.mjs|pricebook|computeCost|public\/calculator/.test(src));
}
ok("ไฟล์เครื่องคิด 3.9 ของหน้าเซลล์ถูกถอดออกแล้ว (ไม่มีสองระบบคู่กัน)",
  !exists("src/app/quote/SellCalcApp.tsx") && !exists("src/app/api/quick-quote/calc/route.ts") && !exists("src/lib/quick-quote/pricebook.json") && !exists("src/lib/quick-quote/engine.ts"));
// คำสั่งดึงราคาสโตร์ต้องเป็นชุดคอลัมน์/เงื่อนไขเดียวกับหน้าเว็บหลัก — ต่างกัน = สองหน้าได้ราคาไม่เท่ากัน
const stockSel = (s) => (s.match(/from\("stock_items"\)\s*\.select\("([^"]+)"\)/) || [])[1];
ok("คอลัมน์ราคาสโตร์ที่ดึง = ชุดเดียวกับเว็บหลัก", !!stockSel(salesData) && stockSel(salesData) === stockSel(mainPage), `${stockSel(salesData)} ≠ ${stockSel(mainPage)}`);
for (const frag of ['.eq("is_active", true)', '.order("id", { ascending: true })', "buildPriceOverride(stock)", 'CALC_OVERRIDE_SELECT', '.eq("scope", "calc")']) {
  ok(`ทั้งสองหน้ามี ${frag}`, salesData.includes(frag) && mainPage.includes(frag));
}
ok("ดึงสโตร์แบบแบ่งหน้า (กันเพดาน 1,000 แถว)", /fetchAllPaged</.test(salesData));
ok("ดึงสโตร์ไม่ครบ = ไม่ให้คิดราคา (ไม่ปล่อยราคาตารางเก่าเงียบ ๆ)", /stockErr \|\| stock\.length === 0\) throw/.test(salesData) && /catch\s*\{[\s\S]*โหลดราคาไม่สำเร็จ/.test(quotePage));
ok("มีลายนิ้วมือราคา (stamp) จาก โค้ดคิดราคา + ราคาสโตร์ + ตัวแก้สูตร", /JSON\.stringify\(\[calcSrc, priceOverride, lineOverrides\]\)/.test(salesData) && /process\.env\.CALC_SRC_HASH/.test(salesData));
const nextCfg = read("next.config.mjs");
ok("ลายนิ้วมือโค้ดคิดราคาคิดตอน build ครอบ สูตร/ตารางราคา/ใบตัด/หน้าจอคิดราคา",
  /env: \{ CALC_SRC_HASH: calcSrcHash\(\) \}/.test(nextCfg) && ["src/lib/calculator40", "src/lib/cutlist", "src/components/calculator40", "src/components/Calculator40Client.tsx"].every((p) => nextCfg.includes(`"${p}"`)));
ok("ลายนิ้วมือไม่ผูกเลข deploy (แก้เรื่องอื่นของเว็บ หน้าเซลล์ไม่โหลดใหม่/ไม่ขึ้นราคาเก่า)", !/VERCEL_GIT_COMMIT_SHA/.test(salesData));
const pubOv = (salesData.match(/function publicOverride[\s\S]*?\n\}/) || [""])[0];
ok("ตัวแก้สูตรที่ส่งลงหน้า public ไม่มีโน้ต/คนแก้/เวลา", pubOv.length > 0 && !/note|created_by|reviewed|updated_at|created_at/.test(pubOv) && /\.map\(publicOverride\)/.test(salesData));
ok("กำลังกรอกค้าง = ไม่โหลดหน้าทับ", /cameBack && !recent && !busyRef\.current/.test(salesCalc) && /onSalesBusy=\{onBusy\}/.test(salesCalc) && /onSalesBusy\?\.\(salesBusy\)/.test(read("src/components/Calculator40Client.tsx")));
ok("หน้าที่เปิดค้างถามหาอัปเดตเอง แล้วโหลดใหม่", /\/api\/quick-quote\/version/.test(salesCalc) && /visibilitychange/.test(salesCalc) && /setInterval/.test(salesCalc));

console.log("═══ ② โหมดเซลล์ไม่โชว์ทุน/กำไร/หลังบ้าน ═══");
const calc = read("src/components/Calculator40Client.tsx");
const at = calc.indexOf("<SalesModeContext.Provider");
ok("ครอบทั้งหน้าด้วย SalesModeContext (ลูก ๆ รู้โหมด)", at > 0 && /<SalesModeContext\.Provider value=\{salesMode\}>/.test(calc));
let render = calc.slice(at);
ok("บล็อกที่ปิดในโหมดเซลล์ เปิด-ปิดครบคู่", render.split("{!salesMode && (<>").length === render.split("</>)}").length);
const gatedHas = (needle) => [...render.matchAll(/\{!salesMode && \(<>[\s\S]*?<\/>\)\}/g)].some((m) => m[0].includes(needle));
for (const [label, needle] of [
  ["ปุ่ม ดูทุน/กำไร", "setShowCost((v) => !v)"], ["ปุ่ม แก้ราคา", "setAdminOpen((v) => !v)"], ["ลิงก์ สโตร์/ใบตัด", "/calculator40/compare"],
  ["ช่องผูกลูกค้า", "ผูกลูกค้า (พิมพ์ชื่อ/เบอร์/พื้นที่)"], ["กล่องแยก 3 ก้อน + ปรับกำไร", "แยกเป็น 3 ก้อน"], ["ตารางวิธีคิด ค่าของ", "ราคาทุนจากสโตร์"],
  ["กล่อง ค่าแรง (ทุน)", "ค่าแรง (ทุน)"],
]) ok(`${label} อยู่ในบล็อกที่ปิดสำหรับเซลล์`, gatedHas(needle));
// ที่เหลือนอกบล็อกใหญ่: ทุกบรรทัดที่มีคำว่า ทุน/กำไร ต้องมี !salesMode กำกับ (บรรทัดเดียวกัน หรือบรรทัดเปิดบล็อกเหนือขึ้นไปไม่เกิน 30 บรรทัด)
const rest = render.replace(/\{!salesMode && \(<>[\s\S]*?<\/>\)\}/g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").split("\n");
// ตารางสรุปเก่าที่ปิดถาวร ({false && …}) ไม่ถูกวาดอยู่แล้ว
const deadFrom = rest.findIndex((l) => l.includes("{false && quote.length > 0 && ("));
const leaks = [];
rest.forEach((l, i) => {
  if (!COST.test(l) || /^\s*\/\//.test(l)) return;
  if (deadFrom >= 0 && i > deadFrom && i < deadFrom + 120) return;
  const win = rest.slice(Math.max(0, i - 30), i + 1).join("\n");
  if (!/!salesMode/.test(win)) leaks.push(`${i}: ${l.trim().slice(0, 90)}`);
});
ok("ไม่มีข้อความทุน/กำไรหลุดนอกเงื่อนไข !salesMode", leaks.length === 0, leaks.join(" | "));
for (const [label, re] of [
  ["แผงแก้ราคา", /adminOpen && !salesMode/], ["ช่องแก้ราคามอเตอร์", /\(result as any\)\.motor && !salesMode/],
  ["กำไรห้องกระจก", /prod\.composite && !salesMode &&/], ["เตือนราคาสโตร์ขาด", /!salesMode && \(result as any\)\?\.hwMissing/],
  ["ปุ่มออกใบเสนอราคา/พิมพ์ฟอร์ม", /\{!salesMode && \(\n\s*<div className="flex items-center gap-2 flex-wrap no-print">/],
  ["ฟอร์ม A4", /\{!salesMode && \(\n\s*<div className="qfp-scale/], ["หน้าต่างบันทึกกลับใบเดิม", /saveOpen && editingQ && !salesMode/],
  ["ทุนบานย่อย", /showCost=\{showCost && !salesMode\}/],
]) ok(`${label} ปิดในโหมดเซลล์`, re.test(calc));
ok("ไม่โหลดใบเสนอ/ลูกค้าจากระบบ (?edit / ?restore / ส่งต่อจากเช็คลิสต์)", (calc.match(/if \(salesMode\) return;|\|\| salesMode\) return;/g) || []).length >= 3);
ok("มีข้อราคาเก่า = เตือนที่ปุ่มคัดลอก", /oldN > 0 && \(\s*<p role="alert"/.test(calc) && /ยังมีราคาเก่า/.test(calc));
ok("รายการของเซลล์ไม่เก็บทุน + ติดลายนิ้วมือราคา", /salesMode \? \{ \.\.\.itemIn, cost: 0, stamp: salesStamp \}/.test(calc));

console.log("═══ ③ ป้ายของเสริม: ตัดตัวเลขทุนออก ═══");
ok('"ยก 80 กก. (ทุน 6,200)" → "ยก 80 กก."', scrubCostText("ยก 80 กก. (ทุน 6,200)") === "ยก 80 กก.", scrubCostText("ยก 80 กก. (ทุน 6,200)"));
ok('"มี (+1,100 ทุน)" → "มี"', scrubCostText("มี (+1,100 ทุน)") === "มี");
ok("คำอธิบายที่เป็นเรื่องทุนทั้งก้อน → ว่าง", scrubCostText("(ทุน 6,800/บาน + ค่าส่ง 1,700 ครั้งเดียว · ขาย 20,000/บาน ตามไฟล์)") === "");
ok("ราคาขายนอกวงเล็บยังอยู่", scrubCostText("· ตัวแรก 35,000 · ตัวถัดไป 25,000/ตัว (ราคาขายตายตัว ไม่คูณกำไร)") === "· ตัวแรก 35,000 · ตัวถัดไป 25,000/ตัว");
ok("ข้อความปกติไม่ถูกแตะ", scrubCostText("⚖️ อัตโนมัติ (ตามน้ำหนักบาน)") === "⚖️ อัตโนมัติ (ตามน้ำหนักบาน)" && scrubCostText(undefined) === "");
const addons = read("src/components/calculator40/AddonsSection.tsx");
ok("ป้ายตัวเลือก (Chip) + คำอธิบาย (Field) ผ่านตัวตัดในโหมดเซลล์", /const label = sales \? \(scrubCostText\(rawLabel\)/.test(addons) && /const hint = sales \? scrubCostText\(rawHint\)/.test(addons));
const aLines = addons.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").split("\n");
const aLeaks = [];
aLines.forEach((l0, i) => {
  const l = l0.replace(/\s\/\/ .*$/, "");   // ไม่นับคอมเมนต์ท้ายบรรทัด
  if (!COST.test(l) || /^\s*(\/\/|\*|\/\*)/.test(l)) return;
  const strs = [...l.matchAll(/(?:hint=|label:\s*)"([^"]*)"/g)].map((m) => m[1]);
  const viaScrub = strs.length > 0 && strs.every((t) => !COST.test(scrubCostText(t))) && !COST.test(l.replace(/(?:hint=|label:\s*)"[^"]*"/g, ""));
  const gated = /!sales\b/.test(aLines.slice(Math.max(0, i - 2), i + 1).join("\n"));
  if (!viaScrub && !gated) aLeaks.push(`${i + 1}: ${l.trim().slice(0, 80)}`);
});
ok("ของเสริม: ไม่มีข้อความทุน/กำไรที่ตัวตัดเอื้อมไม่ถึง", aLeaks.length === 0, aLeaks.join(" | "));

console.log("═══ ④ รายการในเครื่อง + ข้อความคัดลอก ═══");
const mem = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), size: () => m.size }; })();
saveSalesList({ quote: [
  { key: 7, name: "บานเลื่อน 2 บาน", desc: "รายละเอียดงาน\n- อลูมิเนียม สีขาว", qty: 2, perUnit: 12500, cost: 9999, recipe: { prodId: "sms_slide" }, stamp: "abc" },
  { key: 9, name: "", desc: "", qty: 1, perUnit: 100, cost: 5 },
  { key: 10, name: "ของเสีย", desc: "", qty: 0, perUnit: 100, cost: 5 },
], vat: 7, discounts: [{ label: "ลด", amt: 500 }] }, mem);
const back = loadSalesList(mem);
ok("เก็บ/อ่านกลับได้ · ตัดแถวเสีย · เรียงเลขข้อใหม่", back?.quote.length === 1 && back.quote[0].key === 1 && back.quote[0].perUnit === 12500 && back.quote[0].qty === 2);
ok("ไม่เก็บตัวเลขทุนลงเครื่อง", back?.quote[0].cost === 0 && !JSON.stringify([...Array(1)].map(() => mem.getItem("qq.list.v1"))).includes("9999"));
ok("จำสูตรของข้อ (กด ✏️ กลับมาแก้ได้) + ลายนิ้วมือราคา", back?.quote[0].recipe?.prodId === "sms_slide" && back.quote[0].stamp === "abc");
ok("จำ VAT / ส่วนลด", back?.vat === 7 && back.discounts?.length === 1);
saveSalesList({ quote: [] }, mem);
ok("ล้างรายการ = ลบออกจากเครื่อง", loadSalesList(mem) === null && mem.size() === 0);
const bad = sanitizeSalesList({ quote: [], discounts: [null, "x", { label: 5, amt: "abc", pct: -3 }, { label: "ลด", amt: "500" }] });
ok("ส่วนลดเพี้ยนในเครื่องถูกกรอง", bad?.discounts?.length === 2 && bad.discounts[0].amt === undefined && bad.discounts[0].pct === undefined && bad.discounts[1].amt === 500, JSON.stringify(bad?.discounts));
mem.setItem("qq.list.v1", "{}"); clearSalesList(mem);
ok("ออกจากเครื่อง = ล้างรายการที่จำไว้", mem.size() === 0 && /clearSalesList\(\);/.test(salesCalc));
ok("ข้อมูลเพี้ยนในเครื่องไม่ทำหน้าพัง", sanitizeSalesList("x") === null && sanitizeSalesList({ quote: "no" }) === null && loadSalesList({ getItem: () => "{bad", setItem() {}, removeItem() {} }) === null);
const txt = buildSalesCopy({
  items: [{ name: "บานเลื่อน 2 บาน", desc: "รายละเอียดงาน\n- อลูมิเนียม สีขาว", qty: 2, perUnit: 12500 }, { name: "บานติดตาย", qty: 1, perUnit: 4000 }],
  services: [{ name: "ค่าเดินทาง", amount: 5000 }, { name: "นั่งร้าน", amount: 0 }],
  discount: 1000, vatRate: 7, today: new Date(Date.UTC(2026, 11, 2)),
});
ok("หัวข้อ + วันที่ไทย", txt.startsWith("สรุปราคาประเมิน JR Aluminium (2 ธ.ค. 69)"), txt.split("\n")[0]);
ok("ข้อ 1: จำนวน × ราคาต่อชุด = รวม", txt.includes("1. บานเลื่อน 2 บาน × 2 ชุด (ชุดละ 12,500 บาท) = 25,000 บาท"));
ok("ข้อ 2 ชุดเดียว ไม่ต้องเขียนจำนวน", txt.includes("2. บานติดตาย = 4,000 บาท"));
ok("ค่าบริการที่มียอดเท่านั้น", txt.includes("+ ค่าเดินทาง = 5,000 บาท") && !txt.includes("นั่งร้าน"));
ok("รวม 34,000 · ส่วนลด 1,000 · VAT 2,310 · รวมทั้งสิ้น 35,310", txt.includes("รวม 34,000 บาท") && txt.includes("ส่วนลด 1,000 บาท") && txt.includes("ภาษีมูลค่าเพิ่ม 7% = 2,310 บาท") && txt.includes("รวมทั้งสิ้น 35,310 บาท"), txt);
ok("ไม่ใส่รายละเอียดงานถ้าไม่ติ๊ก · ติ๊กแล้วมี", !txt.includes("อลูมิเนียม สีขาว") && buildSalesCopy({ items: [{ name: "ก", desc: "- อลูมิเนียม สีขาว", qty: 1, perUnit: 1 }], withDetail: true }).includes("   - อลูมิเนียม สีขาว"));
const one = buildSalesCopy({ items: [{ name: "บานเดียว", qty: 1, perUnit: 9900 }], vatRate: 0 });
ok("ข้อเดียว ไม่คิด VAT: ไม่มีบรรทัดรวมซ้ำ + บอกว่ายังไม่รวมภาษี", !/\nรวม 9,900 บาท/.test(one) && one.includes("รวมทั้งสิ้น 9,900 บาท (ยังไม่รวมภาษีมูลค่าเพิ่ม)"), one);
ok("ใช้คำว่า บาท ไม่ใช้สัญลักษณ์เงิน", !txt.includes("฿") && !one.includes("฿"));
ok("ไม่มีคำว่าทุน/กำไรในข้อความถึงลูกค้า", !COST.test(txt));

console.log("═══ ⑤ ประตูรหัส ═══");
const unlock = read("src/app/api/quick-quote/unlock/route.ts");
const version = read("src/app/api/quick-quote/version/route.ts");
const access = read("src/lib/quick-quote/access.ts");
const pin = read("src/lib/quick-quote/pin.ts");
const pinApi = read("src/app/api/settings/quote-pin/route.ts");
ok("คุกกี้ httpOnly + เก็บลายเซ็น ไม่เก็บตัวรหัส", /httpOnly: true/.test(unlock) && /cookies\(\)\.set\(QQ_COOKIE, pinToken\(expected\)/.test(unlock) && /createHmac\("sha256"/.test(pin));
ok("เปลี่ยนรหัส = เครื่องเก่าหลุด (เทียบลายเซ็นกับรหัสปัจจุบันทุกครั้ง)", /safeEqual\(token, pinToken\(pin\)\)/.test(access) && /noStore\(\)/.test(pin));
ok("ใส่ผิดซ้ำ ๆ ถูกพัก (นับก่อนรอข้อมูล กันยิงขนาน)", /status: 429/.test(unlock) && unlock.indexOf("tries.set(who, cur)") > 0 && unlock.indexOf("tries.set(who, cur)") < unlock.indexOf("await getQuotePin()"));
ok("กันเดารวมทุกเครื่อง (นับในฐานข้อมูล) + เทียบรหัสแบบเวลาคงที่", /await pinGuardLocked\(\)/.test(unlock) && /await pinGuardBump\(\)/.test(unlock) && /!safeEqual\(pin, expected\)/.test(unlock) && /GUARD_MAX/.test(pin));
ok("รหัสใหม่ต้องยาวอย่างน้อย 6 ตัว", /QUOTE_PIN_RE = \/\^\[A-Za-z0-9_-\]\{6,32\}\$\//.test(pin));
ok("หน้า /quote เช็คสิทธิ์ก่อนส่งราคาลงมา", /const access = await salesAccess\(\);\n\s*if \(!access\) return <PinGate \/>;/.test(quotePage) && quotePage.indexOf("salesAccess()") < quotePage.indexOf("loadSalesCalcData()"));
ok("ตัวถามอัปเดตเช็คสิทธิ์", /if \(!\(await salesAccess\(\)\)\) return Response\.json\(\{[^}]*\}, \{ status: 401 \}\)/.test(version));
ok("คนที่ล็อกอินเว็บหลัก (บัญชียังเปิด) เข้าได้เลย", /is_active !== false\) return "login"/.test(access));
ok("ดู/เปลี่ยนรหัส ต้องมีสิทธิ์ตั้งค่า", (pinApi.match(/requirePermission\("settings", "write"\)/g) || []).length === 2);
ok("ไม่บันทึกตัวรหัสลงประวัติ", /newValue: \{ changed: true \}/.test(pinApi) && !/newValue: \{[^}]*pin/.test(pinApi));
ok("หน้าใส่รหัสไม่เก็บตัวรหัสในเครื่อง (ลบของเก่าทิ้ง)", /localStorage\.removeItem\(LS_OLD_PIN\)/.test(read("src/app/quote/PinGate.tsx")) && !/localStorage\.setItem/.test(read("src/app/quote/PinGate.tsx")));
ok("/quote ยังเป็นหน้า public ใน middleware", /PUBLIC_PATHS = \[[^\]]*"\/quote"/.test(read("src/lib/supabase/middleware.ts")));

console.log(`\n${fail === 0 ? "✅ ผ่านหมด" : "❌ มีข้อไม่ผ่าน"} — ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
process.exit(fail === 0 ? 0 : 1);
