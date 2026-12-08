// verify-queue-suggest.mjs — ทดสอบตัวเสนอคิวประเมิน (src/lib/queue-suggest.ts) แบบไม่ต่อฐานข้อมูล/เน็ต
//   รัน: node scripts/verify-queue-suggest.mjs
//   วิธี: แปลง .ts → .mjs ชั่วคราว (typescript.transpileModule) · แทน geocode/ORS/ฐานข้อมูลด้วยของปลอมที่กำหนดเองได้
//   ⚠ แก้ queue-suggest.ts ทุกครั้งต้องรันไฟล์นี้ (เจ้าของ: "ระวังเรื่องนี้ให้ดี")
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vqs-"));

const transpile = (src) =>
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const emit = (name, code) => fs.writeFileSync(path.join(tmp, name), code);

emit("queue.mjs", transpile(fs.readFileSync(path.join(root, "src/lib/queue.ts"), "utf8")));
emit("field-stats.mjs", transpile(fs.readFileSync(path.join(root, "src/lib/field-stats.ts"), "utf8")).replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
emit("context.mjs", "export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }\n");
emit("db-error.mjs", "export const dbError = (e) => new Error(String(e?.message ?? e));\n");
emit("queue-geo.mjs", "export const resolveMapLink = async () => null;\nexport const geocodeAddress = async (a) => globalThis.__geo?.(a) ?? null;\n");
// คิวถ่ายผลงาน (ตัวเสนอคิวนับคิวถ่ายผลงานของเซลล์ด้วย — 4 ธ.ค.69) + ไฟล์ที่มันเรียกต่อ
const rel = (code) => code.replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"');
emit("phone.mjs", transpile(fs.readFileSync(path.join(root, "src/lib/phone.ts"), "utf8")));
emit("queue-paste.mjs", rel(transpile(fs.readFileSync(path.join(root, "src/lib/queue-paste.ts"), "utf8"))));
emit("photo-queue.mjs", rel(transpile(fs.readFileSync(path.join(root, "src/lib/photo-queue.ts"), "utf8"))));
emit("ors.mjs","export const drivingMinutes = async (a, b) => globalThis.__ors?.(a, b) ?? null;\nexport const orsLastError = () => globalThis.__orsErr ?? null;\n");
const engine = transpile(fs.readFileSync(path.join(root, "src/lib/queue-suggest.ts"), "utf8"))
  .replace(/"@\/lib\/bff\/context"/, '"./context.mjs"')
  .replace(/"@\/lib\/bff\/db-error"/, '"./db-error.mjs"')
  .replace(/"@\/lib\/queue-geo"/, '"./queue-geo.mjs"')
  .replace(/"@\/lib\/field-stats"/, '"./field-stats.mjs"')
  .replace(/"@\/lib\/queue"/, '"./queue.mjs"')
  .replace(/"@\/lib\/ors"/, '"./ors.mjs"')
  .replace(/"@\/lib\/photo-queue"/, '"./photo-queue.mjs"');
if (/@\/lib\//.test(engine)) throw new Error("ยังมี import @/lib ที่ไม่ได้แทน — เพิ่ม stub ในไฟล์นี้");
emit("queue-suggest.mjs", engine);
const { computeSuggestion } = await import(pathToFileURL(path.join(tmp, "queue-suggest.mjs")).href);
const { haversineKm } = await import(pathToFileURL(path.join(tmp, "queue.mjs")).href);

// ── ฐานข้อมูลปลอม: from(table) → chain อะไรก็ได้ → คืนข้อมูลของ table ──
const fakeSb = (tables) => ({
  from: (t) => {
    const out = { data: tables[t] ?? [], error: null };
    const single = { data: (tables[t] ?? [])[0] ?? null, error: null };
    const chain = new Proxy(() => {}, {
      get: (_, k) => {
        if (k === "then") return (res) => res(out);
        if (k === "maybeSingle" || k === "single") return async () => single;
        return () => chain;
      },
    });
    return chain;
  },
});

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { if (cond) { pass++; } else { fail++; console.log(`✗ ${name} ${extra}`); } };

// ── ข้อมูลตั้งต้น ──
const addDays = (n) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return new Date(d.getTime() + n * 86400000); };
const isoOf = (d) => d.toISOString().slice(0, 10);
/** วันทำงาน (ไม่ใช่อาทิตย์) ลำดับที่ k นับจากพรุ่งนี้ */
const workday = (k) => { let n = 0; for (let i = 1; i < 40; i++) { const d = addDays(i); if (d.getUTCDay() !== 0) { n++; if (n === k) return isoOf(d); } } };
const D1 = workday(1), D2 = workday(2), D3 = workday(3);

const LAI = { id: "s-lai", name: "ไล้", code: "lai", role: "MAIN", team: "BKK", active: true, office_slots: [], office_overrides: [] };
const MAC = { id: "s-mac", name: "แม็ก", code: "mac", role: "MAIN", team: "BKK", active: true, office_slots: [], office_overrides: [] };
const SETTINGS = [{ id: 1, max_pair_min: 45, avg_speed_kmh: 40, detour_factor: 1.3, max_pair_km: 8, traffic_factor: 1.5, field_streak_warn: 6 }];

// จุดอ้างอิง (พิกัดจริงโดยประมาณ)
const BANGBUATHONG = { lat: 13.9345514, lng: 100.414914 };   // คุณปองพล
const SALAKLANG = { lat: 13.8135053, lng: 100.3568058 };     // คุณศาริณี (พิกัดประมาณจากที่อยู่)
const NEAR_BBT = { lat: 13.95, lng: 100.43 };                // ห่างบางบัวทอง ~2.4 กม.
const SATHORN = { lat: 13.7200, lng: 100.5290 };
const NONTHABURI = { lat: 13.8190, lng: 100.5040 };          // → สาทร ~11.3 กม.
const RAM24 = { lat: 13.7560, lng: 100.6300 };
const ROMKLAO = { lat: 13.7500, lng: 100.7420 };             // → ราม 24 ~12 กม.
const entry = (id, sales, date, time, co, extra = {}) => ({
  id, sales_id: sales.id, queue_date: date, queue_time: time, status: "CONFIRMED",
  lat: co?.lat ?? null, lng: co?.lng ?? null, customer_name: "คุณ" + id, address: null, job_type: "ประเมินหน้างาน", job_size: null, ...extra,
});
const run = (entries, params, sales = [LAI, MAC]) =>
  computeSuggestion(fakeSb({ queue_settings: SETTINGS, queue_sales: sales, queue_entries: entries, sales_availability: [] }), params);

// ORS ปลอม: เวลาถนนโล่ง (นาที) = ระยะเส้นตรง × ตัวคูณ (ตั้งต่อเคส)
const setOrs = (minPerKm) => { globalThis.__ors = (a, b) => haversineKm(a, b) * minPerKm; };
globalThis.__geo = () => null;

// ① ไม่มีคิวเลย → วันทำงานแรก 10:00
setOrs(1.5);
{
  const r = await run([], { lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
  ok("① ว่างทั้งระบบ → วันทำงานแรก 10:00", r.queue_date === D1 && r.queue_time === "10:00", JSON.stringify(r));
  ok("① reason บอกว่างเร็วสุด", r.reason.includes("ว่างเร็วสุด"));
}

// ② งานใหม่ไม่มีพิกัด → ไม่จับคู่ ไปวันว่างทั้งวัน (กติกาเดิม)
{
  const ents = [entry("a", LAI, D1, "10:00", NEAR_BBT), entry("b", MAC, D1, "10:00", NEAR_BBT)];
  const r = await run(ents, { address: "ที่ไหนสักแห่ง" });
  ok("② ไม่มีพิกัด → ข้ามวันที่มีคิว", r.queue_date === D2, JSON.stringify([r.queue_date, r.reason]));
  ok("② มีข้อความบอกไม่มีพิกัด", r.day_notes.some((n) => n.includes("ไม่มีพิกัดหน้างาน")));
}

// ③ คิวใกล้กันอยู่ "วันถัดไป" (ไม่ใช่วันว่างเร็วสุด) → ต้องเสนอวันเดียวกับคิวใกล้ (หัวใจของเคส 16 พ.ย.69)
{
  // D1: ไล้ว่างทั้งวัน · D2: แม็กมีคิวเช้า ใกล้งานใหม่ 2.4 กม.
  const ents = [entry("m1", MAC, D1, "10:00", SATHORN), entry("m1b", MAC, D1, "14:00", SATHORN), entry("near", MAC, D2, "10:00", NEAR_BBT)];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("③ เลือกวันเดียวกับคิวใกล้ (D2 บ่าย แม็ก)", r.queue_date === D2 && r.queue_time === "14:00" && r.sales_name === "แม็ก", JSON.stringify([r.queue_date, r.queue_time, r.sales_name, r.reason]));
  ok("③ reason บอกลงวันเดียวกับคิวใกล้กัน + ระยะ", r.reason.includes("ลงวันเดียวกับคิวที่อยู่ใกล้กัน") && r.reason.includes("กม."));
  ok("③ บอกวันว่างเร็วสุดจริงไว้ด้วย", r.day_notes.some((n) => n.includes("วันว่างเร็วสุดจริงคือ") && n.includes(D1)));
  ok("③ day_plan มีคิวเดิมพร้อมระยะ", r.day_plan.length === 1 && r.day_plan[0].km != null);
}

// ④ คิวใกล้กันอยู่ไกลเกินช่วงมองต่อ (เกิน 3 วันจากวันว่างเร็วสุด) → ไม่รอ เสนอวันว่างเร็วสุด
{
  const far = isoOf(addDays(12));
  const farOk = new Date(far + "T00:00:00Z").getUTCDay() === 0 ? isoOf(addDays(13)) : far;
  const ents = [entry("near", MAC, farOk, "10:00", NEAR_BBT)];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("④ คิวใกล้อยู่อีก 12 วัน → ไม่รอ ได้วันแรก", r.queue_date === D1, JSON.stringify([r.queue_date, r.reason]));
}

// ⑤ วันเดียวกัน เซลล์ 2 คน: คนงานน้อยกว่าว่างทั้งวัน อีกคนมีคิวใกล้ → เลือกคนที่มีคิวใกล้
{
  const ents = [entry("near", MAC, D1, "10:00", NEAR_BBT), entry("x1", MAC, D3, "10:00", SATHORN)];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("⑤ วันเดียวกัน → เลือกแม็ก (มีคิวใกล้) บ่าย", r.queue_date === D1 && r.sales_name === "แม็ก" && r.queue_time === "14:00", JSON.stringify([r.queue_date, r.sales_name, r.queue_time]));
  ok("⑤ บอกว่าไล้ก็ว่าง", r.day_notes.some((n) => n.includes("ไล้ ก็ว่างวันนี้")));
}

// ⑥ คิวเดิมไม่มีพิกัด มีแต่ที่อยู่ → หาพิกัดประมาณแล้วจับคู่ได้ (เคสคุณศาริณีลงแต่ที่อยู่)
{
  globalThis.__geo = (a) => (String(a).includes("ใกล้บางบัวทอง") ? { ...NEAR_BBT, label: "ทดสอบ", approx: true } : null);
  const ents = [entry("l1", LAI, D1, "10:00", SATHORN), entry("l2", LAI, D1, "14:00", SATHORN), entry("noco", MAC, D1, "10:00", null, { address: "ใกล้บางบัวทอง" })];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("⑥ คิวเดิมมีแต่ที่อยู่ → จับคู่ได้", r.queue_date === D1 && r.sales_name === "แม็ก" && r.queue_time === "14:00", JSON.stringify([r.queue_date, r.sales_name, r.reason]));
  ok("⑥ บอกว่าพิกัดคิวเดิมเป็นค่าประมาณ", r.reason.includes("ประมาณจากที่อยู่"));
  // หาพิกัดไม่เจอ → ไม่จับคู่ (ไม่เดา)
  const ents2 = [entry("l1", LAI, D1, "10:00", SATHORN), entry("l2", LAI, D1, "14:00", SATHORN), entry("noco", MAC, D1, "10:00", null, { address: "ไม่รู้จัก" })];
  const r2 = await run(ents2, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("⑥ หาพิกัดคิวเดิมไม่เจอ → ไม่จับคู่วันนั้น", r2.queue_date === D2, JSON.stringify([r2.queue_date, r2.reason]));
  globalThis.__geo = () => null;
}

// ⑦ เคสที่เจ้าของเคยเคาะ — ต้องคงเดิม
{
  // นนทบุรี → สาทร 11 กม. ORS 30 นาที → ห้ามจับคู่
  globalThis.__ors = () => 30;
  const ents = [entry("sat", LAI, D1, "10:00", SATHORN), entry("m", MAC, D1, "10:00", SATHORN), entry("m2", MAC, D1, "14:00", SATHORN)];
  const r = await run(ents, { ...NONTHABURI, address: "เมืองนนทบุรี" });
  ok("⑦ นนทบุรี→สาทร 11 กม. ขับ 30 นาที → ไม่จับคู่", r.queue_date !== D1, JSON.stringify([r.queue_date, r.reason]));
  ok("⑦ บอกเหตุที่ไม่จับคู่พร้อมตัวเลข", [...r.day_notes, ...r.skipped].some((n) => n.includes("กม.") && n.includes("นาที")), JSON.stringify([r.day_notes, r.skipped]));
  // รามคำแหง 24 → ร่มเกล้า 12 กม. ORS 16 นาที → ต้องจับคู่
  globalThis.__ors = () => 16;
  const ents2 = [entry("ram", LAI, D1, "10:00", RAM24), entry("m", MAC, D1, "10:00", SATHORN), entry("m2", MAC, D1, "14:00", SATHORN)];
  const r2 = await run(ents2, { ...ROMKLAO, address: "ร่มเกล้า กรุงเทพ" });
  ok("⑦ ราม 24→ร่มเกล้า 12 กม. ขับ 16 นาที → จับคู่", r2.queue_date === D1 && r2.sales_name === "ไล้" && r2.queue_time === "14:00", JSON.stringify([r2.queue_date, r2.reason]));
  // เกิน 16 กม. → ไม่จับคู่แม้ถนนเร็ว
  globalThis.__ors = () => 10;
  const ents3 = [entry("far", LAI, D1, "10:00", { lat: 13.60, lng: 100.75 }), entry("m", MAC, D1, "10:00", SATHORN), entry("m2", MAC, D1, "14:00", SATHORN)];
  const r3 = await run(ents3, { ...BANGBUATHONG, address: "บางบัวทอง" });
  ok("⑦ ห่างเกิน 16 กม. → ไม่จับคู่", r3.queue_date !== D1);
}

// ⑧ ช่องครึ่งวัน: คิวเดิม 09:30 กันช่องเช้า · 15:00 กันช่องบ่าย (บั๊ก 3 พ.ย.69 ห้ามกลับมา)
setOrs(1.5);
{
  const ents = [entry("a", LAI, D1, "09:30", NEAR_BBT), entry("b", LAI, D1, "15:00", NEAR_BBT)];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง" }, [LAI]);
  ok("⑧ เต็ม 2 ครึ่งวัน (09:30 + 15:00) → ไม่เสนอวันนั้น", r.queue_date !== D1, JSON.stringify([r.queue_date, r.queue_time]));
}

// ⑨ exclude_id: แก้คิวเดิมแล้วกดเสนอ → ไม่นับตัวเอง
{
  const ents = [entry("self", LAI, D1, "10:00", BANGBUATHONG)];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง", exclude_id: "self" }, [LAI]);
  ok("⑨ exclude_id → ได้ช่องเช้าวันเดิม ไม่จับคู่กับตัวเอง", r.queue_date === D1 && r.queue_time === "10:00" && r.day_plan.length === 0, JSON.stringify([r.queue_date, r.queue_time, r.reason]));
}

// ⑩ ล็อกเวลา / งานหลายจุด / เต็มวัน ยังทำงานตามเดิม
{
  const r = await run([], { ...BANGBUATHONG, address: "บางบัวทอง", fixed_time: "14:00" });
  ok("⑩ ล็อกเวลา 14:00", r.queue_time === "14:00");
  const r2 = await run([], { ...BANGBUATHONG, address: "บางบัวทอง", job_size: "MULTI" });
  ok("⑩ งานหลายจุด → บ่ายก่อน", r2.queue_time === "14:00");
  const r3 = await run([entry("a", LAI, D1, "10:00", NEAR_BBT), entry("b", MAC, D1, "14:00", NEAR_BBT)], { ...BANGBUATHONG, address: "บางบัวทอง", job_size: "FULLDAY" });
  ok("⑩ เต็มวัน → ต้องว่างทั้งวัน", r3.queue_date === D2 && r3.queue_time === "10:00", JSON.stringify([r3.queue_date]));
}

// ⑪ เคสจริง 16 พ.ย.69: บางบัวทอง (ปองพล) ↔ ศาลากลาง บางกรวย (ศาริณี) 14.8 กม. — เจ้าของถือว่า "ใกล้กัน" ต้องลงวันเดียวกันได้
{
  const km = haversineKm(BANGBUATHONG, SALAKLANG);
  ok("⑪ ระยะเส้นตรง ~14.8 กม.", Math.abs(km - 14.8) < 0.3, String(km));
  globalThis.__ors = () => globalThis.__case11Ors;
  globalThis.__geo = (a) => (String(a).includes("ศาลากลาง") ? { ...SALAKLANG, label: "ศาลากลาง", approx: true } : null);
  globalThis.__case11Ors = Number(process.env.CASE11_ORS || 25);
  const ents = [
    entry("l1", LAI, D1, "10:00", SATHORN), entry("l2", LAI, D1, "14:00", SATHORN),
    entry("sarinee", MAC, D2, "10:00", null, { address: "ถนนสำเร็จพัฒนา ตำบลศาลากลาง อำเภอบางกรวย นนทบุรี" }),
    entry("m1", MAC, D1, "10:00", SATHORN), entry("m1b", MAC, D1, "14:00", SATHORN),
  ];
  const r = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("⑪ ปองพล → ลงวันเดียวกับศาริณี (บ่าย แม็ก)", r.queue_date === D2 && r.sales_name === "แม็ก" && r.queue_time === "14:00", JSON.stringify([r.queue_date, r.sales_name, r.queue_time, r.reason, r.day_notes]));
  ok("⑪ reason บอกชานเมือง ถนนเร็ว", r.reason.includes("ชานเมือง"), r.reason);
  // ชานเมืองแต่ขับนานจริง (ORS 40 นาที ×1.2 = 48 > 45) → ไม่จับคู่
  globalThis.__case11Ors = 40;
  const r2 = await run(ents, { ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
  ok("⑪ ชานเมืองแต่ขับ 40 นาที → ไม่จับคู่", !(r2.queue_date === D2 && r2.sales_name === "แม็ก"), JSON.stringify([r2.queue_date, r2.sales_name]));
  globalThis.__geo = () => null;
}

// ⑫ ในเมือง ระยะเท่ากัน (11 กม.) ขับ 25 นาที → ยังไม่จับคู่ (25×1.5 = 37.5 > 30) — กติกาในเมืองไม่ถูกผ่อน
{
  globalThis.__ors = () => 25;
  const ents = [entry("sat", LAI, D1, "10:00", SATHORN), entry("m", MAC, D1, "10:00", SATHORN), entry("m2", MAC, D1, "14:00", SATHORN)];
  const r = await run(ents, { ...NONTHABURI, address: "เมืองนนทบุรี" });
  ok("⑫ ในเมือง 11 กม. ขับ 25 นาที → ไม่จับคู่", r.queue_date !== D1, JSON.stringify([r.queue_date, r.reason]));
}

// ⑮ คิวถ่ายผลงานที่เซลล์ไปถ่าย = ช่องนั้นของเซลล์ไม่ว่าง (เจ้าของ 4 ธ.ค.69 "กันไม่ให้เสนอคิวไล้ซ้ำวัน")
{
  const photo = (id, crew, date, time, co, extra = {}) => ({ ...entry(id, { id: null }, date, time, co), job_type: "ถ่ายผลงาน", note_ai: crew, ...extra });
  // ไล้คนเดียว: D1 เช้าไปถ่ายผลงาน → เสนอ D1 บ่าย (ไม่ใช่ D1 เช้า)
  {
    const r = await run([photo("p1", "ไล้, เวฟ", D1, "10:30", SATHORN)], { sales_id: LAI.id, lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
    ok("⑮ ไล้ไปถ่ายเช้า → ไม่เสนอเช้าวันนั้น", !(r.queue_date === D1 && r.queue_time === "10:00"), JSON.stringify([r.queue_date, r.queue_time, r.reason]));
  }
  // ไปถ่ายทั้งวัน (ไม่ใส่เวลา) → ไม่เสนอวันนั้นเลย
  {
    const r = await run([photo("p2", "ไล้", D1, null, SATHORN)], { sales_id: LAI.id, lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
    ok("⑮ ไปถ่ายไม่ระบุเวลา → ข้ามทั้งวัน", r.queue_date !== D1, JSON.stringify([r.queue_date, r.queue_time]));
  }
  // เช้า + บ่าย ไปถ่ายทั้งคู่ → วันนั้นเต็ม
  {
    const r = await run([photo("p3", "ไล้", D1, "10:00", SATHORN), photo("p4", "ไล้", D1, "14:00", SATHORN)], { sales_id: LAI.id, lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
    ok("⑮ ไปถ่าย 2 ช่วง → วันนั้นเต็ม", r.queue_date !== D1, JSON.stringify([r.queue_date, r.queue_time]));
  }
  // คนไปถ่ายไม่ใช่ไล้ (ช่างภาพอย่างเดียว) → ไล้ยังว่าง ได้ D1 เช้า
  {
    const r = await run([photo("p5", "เวฟ, บี", D1, "10:00", SATHORN)], { sales_id: LAI.id, lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
    ok("⑮ ช่างภาพไปอย่างเดียว ไม่กันไล้", r.queue_date === D1 && r.queue_time === "10:00", JSON.stringify([r.queue_date, r.queue_time]));
  }
  // แม็กไปถ่าย → ไม่กันไล้
  {
    const r = await run([photo("p6", "แม็ก", D1, "10:00", SATHORN)], { sales_id: LAI.id, lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
    ok("⑮ แม็กไปถ่าย ไม่กันไล้", r.queue_date === D1 && r.queue_time === "10:00", JSON.stringify([r.queue_date, r.queue_time]));
  }
  // เสนออัตโนมัติ (ไม่ระบุเซลล์): ไล้ไปถ่ายทั้ง 2 ช่วงวัน D1 → ถ้าได้ D1 ต้องเป็นแม็ก
  {
    const r = await run([photo("p7", "ไล้", D1, "10:00", SATHORN), photo("p8", "ไล้", D1, "14:00", SATHORN)], { lat: 13.75, lng: 100.5, address: "กรุงเทพ" });
    ok("⑮ อัตโนมัติ: วันที่ไล้ไปถ่ายเต็ม ไม่เสนอไล้", !(r.queue_date === D1 && r.sales_name === "ไล้"), JSON.stringify([r.queue_date, r.sales_name]));
  }
  // จับคู่ระยะทาง: งานใหม่ใกล้ที่ถ่ายผลงานเช้า → เสนอบ่ายวันเดียวกัน (เหมือนคิวหน้างาน)
  {
    const r = await run([entry("m1", LAI, D1, "10:00", SATHORN), entry("m1b", LAI, D1, "14:00", SATHORN), photo("p9", "ไล้", D2, "10:00", NEAR_BBT)],
      { sales_id: LAI.id, ...BANGBUATHONG, address: "บางบัวทอง นนทบุรี" });
    ok("⑮ ใกล้ที่ไปถ่าย → ลงบ่ายวันเดียวกัน", r.queue_date === D2 && r.queue_time === "14:00", JSON.stringify([r.queue_date, r.queue_time, r.reason]));
  }
}

// ⑯ บอกเหตุผลของวันที่ข้าม (เจ้าของ 7 ธ.ค.69 "พุธ 9 ธ.ค. ไล้ยังไม่มีคิวเลย ทำไมข้ามวันนี้ไป")
{
  setOrs(1.5);
  // เคสจริง: งานใหม่สาทร · ไล้ D1 บ่ายมีคิวไกล (บางบัวทอง ~26 กม.) → ข้าม D1 ไป D2 พร้อมบอกเหตุ
  {
    const r = await run([entry("far", LAI, D1, "14:00", BANGBUATHONG)], { sales_id: LAI.id, ...SATHORN, address: "สาทร กรุงเทพ" });
    ok("⑯ คิวเดิมไกล → ข้ามไปวันถัดไป", r.queue_date === D2, JSON.stringify([r.queue_date, r.reason]));
    ok("⑯ บอกว่าวันแรกเช้าว่างแต่คิวบ่ายไกล", r.skipped.length === 1 && r.skipped[0].includes("ไล้") && r.skipped[0].includes("เช้าว่าง") && r.skipped[0].includes("คุณfar") && r.skipped[0].includes("กม."), JSON.stringify(r.skipped));
    ok("⑯ ไม่บอกซ้ำในโน้ต", !r.day_notes.some((n) => n.includes("มีคิวใกล้ ๆ")), JSON.stringify(r.day_notes));
  }
  // คิวเต็ม + ลา + ไม่มีพิกัด
  {
    const sb = fakeSb({ queue_settings: SETTINGS, queue_sales: [LAI, MAC], sales_availability: [{ sales_id: MAC.id, date: D1, kind: "LEAVE_FULL", half: null }],
      queue_entries: [entry("a", LAI, D1, "10:00", SATHORN), entry("b", LAI, D1, "14:00", SATHORN)] });
    const r = await computeSuggestion(sb, { ...SATHORN, address: "สาทร กรุงเทพ" });
    ok("⑯ ไล้เต็ม + แม็กลา → วันถัดไป", r.queue_date === D2, JSON.stringify([r.queue_date, r.sales_name]));
    ok("⑯ บอกเหตุทั้ง 2 คนในบรรทัดเดียว", r.skipped.length === 1 && r.skipped[0].includes("ไล้: คิวเต็ม") && r.skipped[0].includes("แม็ก: ลาทั้งวัน"), JSON.stringify(r.skipped));
  }
  {
    const r = await run([entry("x", LAI, D1, "14:00", SATHORN)], { sales_id: LAI.id });
    ok("⑯ งานใหม่ไม่มีพิกัด → บอกว่าเทียบระยะไม่ได้", r.queue_date === D2 && r.skipped.some((n) => n.includes("ไม่มีพิกัด")), JSON.stringify([r.queue_date, r.skipped]));
  }
  // ตัวหาเวลาขับจริงไม่ตอบ → ต้องบอกในโน้ต (ไม่พังเงียบ)
  {
    const keep = globalThis.__ors; globalThis.__ors = () => null; globalThis.__orsErr = "ตอบรหัส 403";
    const r = await run([entry("z", LAI, D1, "14:00", SATHORN)], { sales_id: LAI.id, lat: SATHORN.lat + 0.02, lng: SATHORN.lng, address: "สาทร กรุงเทพ" });
    ok("⑯ ตัวหาเวลาขับไม่ตอบ → ยังจับคู่ใกล้ได้ด้วยค่าประมาณ", r.queue_date === D1, JSON.stringify([r.queue_date, r.reason]));
    ok("⑯ ตัวหาเวลาขับไม่ตอบ → มีคำเตือนพร้อมสาเหตุ", r.day_notes.some((n) => n.includes("ตัวหาเวลาขับรถจริงใช้ไม่ได้") && n.includes("403")), JSON.stringify(r.day_notes));
    globalThis.__ors = keep; globalThis.__orsErr = null;
    const r2 = await run([entry("z", LAI, D1, "14:00", SATHORN)], { sales_id: LAI.id, lat: SATHORN.lat + 0.02, lng: SATHORN.lng, address: "สาทร กรุงเทพ" });
    ok("⑯ ตัวหาเวลาขับปกติ → ไม่มีคำเตือน", !r2.day_notes.some((n) => n.includes("ตัวหาเวลาขับรถจริงใช้ไม่ได้")), JSON.stringify(r2.day_notes));
  }
  // ได้วันแรกเลย → ไม่มีรายการวันที่ข้าม
  {
    const r = await run([], { sales_id: LAI.id, ...SATHORN, address: "สาทร กรุงเทพ" });
    ok("⑯ ได้วันแรก → รายการว่าง", r.queue_date === D1 && Array.isArray(r.skipped) && r.skipped.length === 0, JSON.stringify(r.skipped));
  }
  // งานเต็มวัน
  {
    const r = await run([entry("y", LAI, D1, "14:00", SATHORN)], { sales_id: LAI.id, job_size: "FULLDAY", ...SATHORN, address: "สาทร กรุงเทพ" });
    ok("⑯ งานเต็มวัน → บอกว่าวันนั้นมีคิวแล้ว", r.queue_date === D2 && r.skipped.length === 1 && r.skipped[0].includes("งานเต็มวัน"), JSON.stringify([r.queue_date, r.skipped]));
  }
}

// ⑰ ลูกค้าไม่สะดวก → เสนอตัวเลือกที่ 2, 3 … ไม่ซ้ำกับที่เสนอไปแล้ว (เจ้าของ 8 ธ.ค.69)
{
  setOrs(1.5);
  const P = { ...SATHORN, address: "สาทร กรุงเทพ" };
  const key = (r) => r.queue_date + " " + r.queue_time;
  {
    const r1 = await run([], { sales_id: LAI.id, ...P });
    ok("⑰ รอบแรก = วันแรกเช้า", key(r1) === D1 + " 10:00", key(r1));
    const r2 = await run([], { sales_id: LAI.id, ...P, exclude_slots: [{ date: D1, time: "10:00" }] });
    ok("⑰ ไม่สะดวกเช้า → ตัวเลือก 2 = บ่ายวันเดียวกัน", key(r2) === D1 + " 14:00", key(r2));
    ok("⑰ ข้อความบอกว่าเป็นตัวเลือกถัดไป", r2.reason.includes("ว่างถัดไป") && !r2.reason.includes("ว่างเร็วสุด"), r2.reason);
    const r3 = await run([], { sales_id: LAI.id, ...P, exclude_slots: [{ date: D1, time: "10:00" }, { date: D1, time: "14:00" }] });
    ok("⑰ ไม่สะดวกทั้งเช้าและบ่าย → ตัวเลือก 3 = วันถัดไป", key(r3) === D2 + " 10:00", key(r3));
    ok("⑰ บอกในรายการวันที่ข้ามว่าลูกค้าไม่สะดวก", r3.skipped.length === 1 && r3.skipped[0].includes("ลูกค้า: ไม่สะดวกวันนี้"), JSON.stringify(r3.skipped));
    const r4 = await run([], { sales_id: LAI.id, ...P, exclude_slots: [{ date: D1, time: null }] });
    ok("⑰ ไม่สะดวกทั้งวัน (ไม่ระบุช่วง) → วันถัดไป", key(r4) === D2 + " 10:00", key(r4));
    const r5 = await run([], { sales_id: LAI.id, ...P, exclude_slots: [{ date: D1 }, { date: D2, time: "10:00" }, { date: D2, time: "14:00" }, { date: D3, time: "10:00" }] });
    ok("⑰ กดต่อหลายรอบ → ไล่ไปเรื่อย ๆ ไม่ซ้ำ", key(r5) === D3 + " 14:00", key(r5));
  }
  // เสนออัตโนมัติ 2 เซลล์: ลูกค้าไม่สะดวกเช้าวันแรก → ห้ามเสนอเช้าวันแรกของอีกคน
  {
    const r = await run([], { ...P, exclude_slots: [{ date: D1, time: "10:00" }] });
    ok("⑰ ไม่เสนอช่วงเดิมด้วยเซลล์อีกคน", key(r) === D1 + " 14:00", key(r) + " " + r.sales_name);
  }
  // เลือกเวลาเช้าไว้เอง + ไม่สะดวกเช้าวันแรก → เช้าวันถัดไป
  {
    const r = await run([], { sales_id: LAI.id, ...P, fixed_time: "10:00", exclude_slots: [{ date: D1, time: "10:00" }] });
    ok("⑰ ล็อกเวลาเช้า → ข้ามไปเช้าวันถัดไป", key(r) === D2 + " 10:00", key(r));
    ok("⑰ บอกเหตุ เช้าลูกค้าไม่สะดวก", r.skipped.some((n) => n.includes("เช้าลูกค้าไม่สะดวก")), JSON.stringify(r.skipped));
  }
  // บ่ายมีคิวอยู่แล้ว (ใกล้กัน) + ลูกค้าไม่สะดวกเช้า → วันนั้นหมดช่อง ไปวันถัดไป
  {
    const r = await run([entry("nb", LAI, D1, "14:00", SATHORN)], { sales_id: LAI.id, lat: SATHORN.lat + 0.02, lng: SATHORN.lng, address: "สาทร กรุงเทพ", exclude_slots: [{ date: D1, time: "10:00" }] });
    ok("⑰ ช่องที่เหลือมีคิวแล้ว → วันถัดไป", r.queue_date === D2, key(r));
    ok("⑰ บอกเหตุครบทั้ง 2 ช่วง", r.skipped.some((n) => n.includes("เช้าลูกค้าไม่สะดวก") && n.includes("บ่ายมีคิวแล้ว")), JSON.stringify(r.skipped));
  }
  // งานเต็มวัน: ไม่สะดวกแค่ครึ่งวันก็ต้องข้ามทั้งวัน
  {
    const r = await run([], { sales_id: LAI.id, job_size: "FULLDAY", ...P, exclude_slots: [{ date: D1, time: "14:00" }] });
    ok("⑰ งานเต็มวัน → ข้ามวันที่ลูกค้าไม่สะดวก", r.queue_date === D2, key(r));
  }
  // ไม่ส่งรายการ = เหมือนเดิมทุกอย่าง
  {
    const r = await run([], { sales_id: LAI.id, ...P, exclude_slots: [] });
    ok("⑰ รายการว่าง = กติกาเดิม", key(r) === D1 + " 10:00" && r.reason.includes("ว่างเร็วสุด"), key(r) + " " + r.reason);
  }
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nverify-queue-suggest: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
