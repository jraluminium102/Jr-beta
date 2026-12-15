// verify-line-notify.mjs — ทดสอบตรรกะ "แจ้งเตือนลูกค้าทางไลน์ก่อนวันนัด" (0180 · เจ้าของสั่ง 14 ธ.ค.69) แบบไม่ต่อฐานข้อมูล/ไม่ต่อไลน์
//   รัน: node scripts/verify-line-notify.mjs
//   ครอบคลุม: นัดไหนส่ง/ไม่ส่ง (ประเมิน · วัดจริง · ติดตั้ง) · จับคู่ผู้รับ (เบอร์แรก / รหัสลูกค้า) · ข้อความ · กันส่งซ้ำ · ช่วงเวลาตั้งเวลา · ค่าตั้งเสีย
//   ⚠ แก้ src/lib/line-notify.ts หรือ src/lib/phone.ts ต้องรันไฟล์นี้
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vln-"));
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const transpile = (src) =>
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const emit = (name, rel) =>
  fs.writeFileSync(path.join(tmp, name + ".mjs"), transpile(read(rel)).replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
emit("phone", "src/lib/phone.ts");
emit("line-notify", "src/lib/line-notify.ts");
const L = await import(pathToFileURL(path.join(tmp, "line-notify.mjs")).href);

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++; else { fail++; console.log(`✗ ${name}\n    ได้   ${a}\n    ควร  ${b}`); }
};
const ok = (name, cond) => eq(name, !!cond, true);

// ── วันที่ / เวลา ──
eq("thaiToday ข้ามวันตอน 17:00Z", L.thaiToday(new Date("2026-12-14T17:00:00Z")), "2026-12-15");
eq("thaiToday ก่อน 17:00Z", L.thaiToday(new Date("2026-12-14T16:59:59Z")), "2026-12-14");
eq("thaiHour 10:00Z = 17 น.", L.thaiHour(new Date("2026-12-14T10:00:00Z")), 17);
eq("addDays ข้ามปี", L.addDays("2026-12-31", 1), "2027-01-01");
eq("thaiDateLong", L.thaiDateLong("2026-12-16"), "วันพุธที่ 16 ธ.ค.");
eq("thaiDateLong ค่าเสีย", L.thaiDateLong("16/12"), "");
eq("fmtTime 10.00", L.fmtTime("10.00"), "10:00");
eq("fmtTime 9:30:00", L.fmtTime("9:30:00"), "09:30");
eq("fmtTime 14:00", L.fmtTime("14:00"), "14:00");
eq("fmtTime ว่าง", L.fmtTime(null), "");
eq("fmtTime มั่ว", L.fmtTime("บ่าย"), "");
eq("fmtTime เกิน 24", L.fmtTime("25:00"), "");

// ── เบอร์ที่ใช้เป็นกุญแจ ──
eq("phoneKey เบอร์เดียว", L.phoneKey("081-234-5678"), "0812345678");
eq("phoneKey หลายเบอร์ = เบอร์แรก", L.phoneKey("081-234-5678, 082-345-6789 (แม่บ้าน)"), "0812345678");
eq("phoneKey บ้าน 9 หลัก", L.phoneKey("02-123-4567"), "021234567");
eq("phoneKey ว่าง", L.phoneKey(""), "");
eq("phoneKey สั้นไป", L.phoneKey("12345"), "");
eq("phoneKey null", L.phoneKey(null), "");

// ── คิวประเมิน ──
const cfg = L.defaultConfig();
const Q = (o) => ({ id: "q1", status: "CONFIRMED", queue_date: "2026-12-16", queue_time: "10.00", job_type: "ประเมินหน้างาน", customer_name: " คุณเอ ", tel: "0812345678", line_contact: "A-line", target_customer_id: null, sales: { name: "แม็ก" }, ...o });
const a1 = L.apptFromQueue(Q({}), cfg);
eq("คิวยืนยัน = นัด", [a1.kind, a1.ref_id, a1.date, a1.time, a1.customer_name, a1.phone_key, a1.who, a1.line_hint, a1.blocked], ["ASSESS", "q1", "2026-12-16", "10:00", "คุณเอ", "0812345678", "แม็ก", "A-line", ""]);
ok("คิวเสนอ = ไม่ส่ง", L.apptFromQueue(Q({ status: "PROPOSED" }), cfg).blocked);
ok("คิวรอ = ไม่ส่ง (ค่าเริ่มต้น)", L.apptFromQueue(Q({ status: "PENDING" }), cfg).blocked);
eq("คิวรอ + เปิดส่งคิวรอ = ส่ง", L.apptFromQueue(Q({ status: "PENDING" }), { include_pending: true }).blocked, "");
ok("เปิดส่งคิวรอ แล้วคิวเสนอก็ยังไม่ส่ง", L.apptFromQueue(Q({ status: "PROPOSED" }), { include_pending: true }).blocked);
eq("คิวยกเลิก = ไม่เป็นนัด", L.apptFromQueue(Q({ status: "CANCELLED" }), cfg), null);
eq("คิวเสร็จ = ไม่เป็นนัด", L.apptFromQueue(Q({ status: "DONE" }), cfg), null);
eq("เคลียร์แบบ = ไม่เป็นนัด", L.apptFromQueue(Q({ job_type: "เคลียร์แบบ" }), cfg), null);
eq("โชว์รูม = ไม่เป็นนัด", L.apptFromQueue(Q({ job_type: "โชว์รูม" }), cfg), null);
eq("ถ่ายผลงาน = ไม่เป็นนัด", L.apptFromQueue(Q({ job_type: "ถ่ายผลงาน" }), cfg), null);
ok("ประเภทว่าง = ประเมิน", L.apptFromQueue(Q({ job_type: null }), cfg));
eq("ไม่มีวัน = ไม่เป็นนัด", L.apptFromQueue(Q({ queue_date: null }), cfg), null);
eq("ลูกค้าเก่า = ได้รหัสลูกค้า", L.apptFromQueue(Q({ target_customer_id: 52 }), cfg).customer_id, 52);
ok("สถานะแปลก = ไม่ส่ง", L.apptFromQueue(Q({ status: "WHAT" }), cfg).blocked);
eq("ไม่มีเบอร์ = กุญแจว่าง", L.apptFromQueue(Q({ tel: null }), cfg).phone_key, "");

// ── วัดจริง ──
const M = (o) => ({ id: "p1", job_id: "j1", status: "PENDING_MEASURE", measure_scheduled: "2026-12-16", measure_time: "14:00", measurer_name: "ช่างบี", job: { job_code: "JR2026-001", customer_name: "คุณบี", customer_tel: "", customer_id: 7, status: "DEPOSITED" }, ...o });
const m1 = L.apptFromMeasure(M({}), { id: 7, phone: "089-111-2222", line_id: "bee" });
eq("นัดวัด: เบอร์จากทะเบียนเมื่องานไม่มีเบอร์", [m1.kind, m1.ref_id, m1.time, m1.phone_key, m1.customer_id, m1.line_hint, m1.code], ["MEASURE", "p1", "14:00", "0891112222", 7, "bee", "JR2026-001"]);
eq("นัดวัด: เบอร์บนงานมาก่อน", L.apptFromMeasure(M({ job: { customer_tel: "0800000001", customer_id: 7 } }), { id: 7, phone: "0891112222" }).phone_key, "0800000001");
eq("วัดแล้ว = ไม่เป็นนัด", L.apptFromMeasure(M({ status: "MEASURED" })), null);
eq("ยังไม่ตั้งวันวัด = ไม่เป็นนัด", L.apptFromMeasure(M({ measure_scheduled: null })), null);
eq("งานยกเลิก = ไม่เป็นนัด", L.apptFromMeasure(M({ job: { status: "CANCELLED" } })), null);

// ── ติดตั้ง ──
const J = (o) => ({ job_code: "JR2026-009", customer_name: "คุณซี", customer_tel: "0822222222", customer_id: 9, status: "DEPOSITED", ...o });
const P = (o) => ({ id: "pp", job_id: "j9", status: "MANUFACTURING", planned_install_date: "2026-12-16", job: J({}), ...o });
let ins = L.installAppts([P({})], [], "2026-12-16", "2026-12-16");
eq("ติดตั้งจากหน้าผลิต", ins.map((x) => [x.kind, x.ref_id, x.date, x.phone_key, x.blocked]), [["INSTALL", "j9", "2026-12-16", "0822222222", ""]]);
ok("งานติดปัญหา = ขึ้นแต่ไม่ส่ง", L.installAppts([P({ status: "ISSUE" })], [], "2026-12-16", "2026-12-16")[0].blocked);
eq("สถานะรอวัด = ไม่นับ", L.installAppts([P({ status: "PENDING_MEASURE" })], [], "2026-12-16", "2026-12-16").length, 0);
eq("นอกช่วงวัน = ไม่นับ", L.installAppts([P({ planned_install_date: "2026-12-17" })], [], "2026-12-16", "2026-12-16").length, 0);
eq("งานยกเลิก = ไม่นับ", L.installAppts([P({ job: J({ status: "CANCELLED" }) })], [], "2026-12-16", "2026-12-16").length, 0);
eq("งานถูกซ่อน = ไม่นับ", L.installAppts([P({ job: J({ hidden_from_production: true }) })], [], "2026-12-16", "2026-12-16").length, 0);
const A = (d, job = "j9") => ({ job_id: job, date: d, job: J({}) });
eq("คิวช่าง 3 วันติด = เตือนวันแรกวันเดียว", L.installAppts([], [A("2026-12-16"), A("2026-12-17"), A("2026-12-18")], "2026-12-16", "2026-12-18").map((x) => x.date), ["2026-12-16"]);
eq("คิวช่างเว้นวัน = เตือนทุกช่วง", L.installAppts([], [A("2026-12-16"), A("2026-12-18")], "2026-12-16", "2026-12-18").map((x) => x.date).sort(), ["2026-12-16", "2026-12-18"]);
eq("เมื่อวานก็ติดตั้ง (นอกช่วงที่ถาม) = วันนี้ไม่เตือน", L.installAppts([], [A("2026-12-15"), A("2026-12-16")], "2026-12-16", "2026-12-16").length, 0);
eq("หน้าผลิต + คิวช่างวันเดียวกัน = นัดเดียว", L.installAppts([P({})], [A("2026-12-16")], "2026-12-16", "2026-12-16").length, 1);
eq("สองทีมวันเดียวกัน = นัดเดียว", L.installAppts([], [A("2026-12-16"), A("2026-12-16")], "2026-12-16", "2026-12-16").length, 1);
eq("คิวช่างงานนอกระบบ (ไม่มีงาน) = ไม่นับ", L.installAppts([], [{ job_id: null, date: "2026-12-16" }], "2026-12-16", "2026-12-16").length, 0);
eq("วันหน้าผลิตไม่ตรงคิวช่าง = ยึดคิวช่างวันเดียว (ไม่บอกลูกค้า 2 วัน)", L.installAppts([P({ planned_install_date: "2026-12-16" })], [A("2026-12-18")], "2026-12-16", "2026-12-18").map((x) => x.date), ["2026-12-18"]);
eq("วันหน้าผลิตอยู่ในช่วง แต่คิวช่างอยู่ถัดไปนอกช่วง = ยังไม่เตือน", L.installAppts([P({})], [{ job_id: "j9", date: "2026-12-20", job: null }], "2026-12-16", "2026-12-16").length, 0);
eq("งานปิดแล้ว (คิวช่าง) = ไม่นับ", L.installAppts([], [{ job_id: "j9", date: "2026-12-16", job: J({ status: "COMPLETED" }) }], "2026-12-16", "2026-12-16").length, 0);
eq("งานปิดแล้ว (หน้าผลิต) = ไม่นับ", L.installAppts([P({ job: J({ status: "COMPLETED" }) })], [], "2026-12-16", "2026-12-16").length, 0);
ok("คิวช่าง + งานผลิตติดปัญหา = ไม่ส่ง", L.installAppts([], [A("2026-12-16")], "2026-12-16", "2026-12-16", new Map(), new Map([["j9", "ISSUE"]]))[0].blocked);
ok("คิวช่าง + งานผลิตยังรอวัด = ไม่ส่ง", L.installAppts([], [A("2026-12-16")], "2026-12-16", "2026-12-16", new Map(), new Map([["j9", "PENDING_MEASURE"]]))[0].blocked);
eq("คิวช่าง + งานผลิตพร้อม = ส่ง", L.installAppts([], [A("2026-12-16")], "2026-12-16", "2026-12-16", new Map(), new Map([["j9", "READY"]]))[0].blocked, "");
eq("นัดวัด: งานถูกซ่อน = ไม่เป็นนัด", L.apptFromMeasure(M({ job: { status: "DEPOSITED", hidden_from_production: true } })), null);
eq("นัดวัด: งานปิดแล้ว = ไม่เป็นนัด", L.apptFromMeasure(M({ job: { status: "COMPLETED" } })), null);
eq("เรียง: วัน → เวลา → ประเภท", L.sortAppts([ins[0], m1, a1]).map((x) => x.kind), ["ASSESS", "MEASURE", "INSTALL"]);

// ── ผู้รับ ──
const links = [
  { id: "l1", line_user_id: "Ua", phone_key: "0812345678", customer_id: null },
  { id: "l2", line_user_id: "Ub", phone_key: null, customer_id: 52 },
  { id: "l3", line_user_id: "Ua", phone_key: null, customer_id: 52 },
  { id: "l4", line_user_id: "Uc", phone_key: "0899999999", customer_id: 7 },
];
eq("ตรงด้วยเบอร์", L.recipientIds({ phone_key: "0812345678", customer_id: null }, links), ["Ua"]);
eq("ตรงด้วยรหัสลูกค้า (2 ไลน์)", L.recipientIds({ phone_key: "", customer_id: 52 }, links).sort(), ["Ua", "Ub"]);
eq("ตรงทั้งคู่ ไม่ซ้ำคน", L.recipientIds({ phone_key: "0812345678", customer_id: 52 }, links).sort(), ["Ua", "Ub"]);
eq("ไม่ตรงใคร", L.recipientIds({ phone_key: "0800000000", customer_id: 1 }, links), []);
eq("เบอร์ว่าง ไม่ไปตรงกับลิงก์ที่เบอร์ว่าง", L.recipientIds({ phone_key: "", customer_id: null }, links), []);
eq("รหัสลูกค้าเป็นข้อความในฐานข้อมูลก็ตรง", L.recipientIds({ phone_key: "", customer_id: 7 }, [{ id: "x", line_user_id: "Ud", phone_key: null, customer_id: "7" }]), ["Ud"]);

// ── แนะนำชื่อไลน์ ──
const cs = [{ display_name: "Mint 🌿" }, { display_name: "มิ้นท์" }, { display_name: "Somchai K." }, { display_name: "A" }];
eq("ชื่อตรง (ไม่สนอีโมจิ/ตัวพิมพ์)", L.suggestContacts("mint", cs).map((c) => c.display_name), ["Mint 🌿"]);
eq("ชื่อมีอยู่ในกัน", L.suggestContacts("Somchai", cs).map((c) => c.display_name), ["Somchai K."]);
eq("ชื่อที่จดปนชื่อลูกค้าในวงเล็บ", L.hintNames("Mine (คุณติมา)"), ["mine", "mineคุณติมา"]);
eq("วงเล็บติดชื่อ", L.hintNames("Pla-Whale(คุณภวรร)")[0], "plawhale");
eq("ต่อท้ายด้วยคุณ ไม่มีวงเล็บ", L.hintNames("puisitangคุณสิตางศุ์")[0], "puisitang");
eq("ชื่อไลน์ขึ้นต้นด้วยคุณ = ใช้ทั้งชื่อ", L.hintNames("คุณpan"), ["คุณpan"]);
eq("ช่องว่าง = ไม่มีชื่อ", L.hintNames("  "), []);
eq("จดปนชื่อลูกค้า → เจอไลน์ตรงชื่อ ขึ้นก่อนชื่อคล้าย", L.suggestContacts("Mine (คุณติมา)", [{ display_name: "Mineral" }, { display_name: "mine" }, { display_name: "Somchai" }]).map((c) => c.display_name), ["mine", "Mineral"]);
eq("ชื่อไลน์สั้น 2 ตัว ตรงเป๊ะก็แนะนำ", L.suggestContacts("Jo (คุณโจ)", [{ display_name: "JO" }, { display_name: "John" }]).map((c) => c.display_name), ["JO"]);
eq("คำใบ้สั้นไป = ไม่แนะนำ", L.suggestContacts("a", cs), []);
eq("คำใบ้ว่าง", L.suggestContacts("", cs), []);
const sy = [{ display_name: "^^" }, { display_name: "^^ " }, { display_name: "^_^" }, { display_name: "Somchai" }, { display_name: "" }];
eq("ชื่อไลน์เป็นสัญลักษณ์ล้วน จดปนชื่อลูกค้า", L.suggestContacts("^^ (คุณชยา)", sy).map((c) => c.display_name), ["^^", "^^ "]);
eq("สัญลักษณ์ล้วน ก่อนคำว่าคุณ", L.suggestContacts("^^คุณชยา", sy).map((c) => c.display_name), ["^^", "^^ "]);
eq("สัญลักษณ์ตัวเดียว ไม่แนะนำ", L.suggestContacts(". (คุณเอ)", [{ display_name: "." }]), []);
eq("ชื่อว่างไม่ไปตรงกับคำใบ้ว่าง", L.suggestContacts("(คุณชยา)", sy), []);
eq("คำใบ้มีตัวหนังสือ ไม่ไปจับชื่อสัญลักษณ์", L.suggestContacts("Mine (คุณติมา)", sy), []);

// ── 0181: หาคนจากสิ่งที่พิมพ์มาในแชท (ไลน์ไม่ส่งชื่อที่ร้านตั้งให้ลูกค้าออกมา) ──
eq("เบอร์ในแชท: มีขีด", L.phonesInText("ชื่อ ชยา เบอร์ 081-234-5678 ค่ะ"), ["0812345678"]);
eq("เบอร์ในแชท: เว้นวรรค", L.phonesInText("โทร 081 234 5678"), ["0812345678"]);
eq("เบอร์ในแชท: ติดกัน + ติดตัวหนังสือ", L.phonesInText("เบอร์0891112222นะคะ"), ["0891112222"]);
eq("เบอร์ในแชท: +66", L.phonesInText("+66 81 234 5678"), ["0812345678"]);
eq("เบอร์ในแชท: เลขไทย", L.phonesInText("๐๘๑-๒๓๔-๕๖๗๘"), ["0812345678"]);
eq("เบอร์ในแชท: 2 เบอร์คั่นด้วยเว้นวรรค", L.phonesInText("0812345678 0891112222"), ["0812345678", "0891112222"]);
eq("เบอร์ในแชท: 2 เบอร์คั่นด้วย /", L.phonesInText("081-234-5678/089-111-2222"), ["0812345678", "0891112222"]);
eq("เบอร์ในแชท: ซ้ำนับครั้งเดียว", L.phonesInText("0812345678 หรือ 081-234-5678"), ["0812345678"]);
eq("เบอร์ในแชท: เลข 11 หลักไม่ใช่เบอร์", L.phonesInText("08123456789"), []);
eq("เบอร์ในแชท: เลขบัตร 13 หลักไม่นับ", L.phonesInText("1103700812345"), []);
eq("เบอร์ในแชท: เบอร์บ้านไม่นับ", L.phonesInText("02-123-4567"), []);
eq("เบอร์ในแชท: ขนาด/ราคาไม่นับ", L.phonesInText("กว้าง 0.9 สูง 2.1 งบ 85000 บ้านเลขที่ 99/123"), []);
eq("เบอร์ในแชท: ข้อความว่าง", [L.phonesInText(""), L.phonesInText(null)], [[], []]);
eq("รวมเบอร์: ใหม่อยู่หน้า ไม่ซ้ำ", L.mergePhones("0812345678 0891112222", ["0891112222", "0900000001"]), "0891112222 0900000001 0812345678");
eq("รวมเบอร์: ไม่เกิน 5", L.mergePhones("0800000001 0800000002 0800000003 0800000004 0800000005", ["0800000006"]).split(" ").length, 5);
eq("รวมเบอร์: ของเดิมว่าง/เสีย", L.mergePhones(null, ["0812345678", "abc"]), "0812345678");
eq("ข้อความล่าสุด: บรรทัดเดียว", L.textSnippet({ type: "text", text: "  สวัสดีค่ะ\n\nสนใจ   บานเลื่อน " }), "สวัสดีค่ะ สนใจ บานเลื่อน");
eq("ข้อความล่าสุด: ตัดยาว", L.textSnippet({ type: "text", text: "ก".repeat(300) }).length, L.LAST_TEXT_MAX);
eq("ข้อความล่าสุด: รูป/สติกเกอร์", [L.textSnippet({ type: "image" }), L.textSnippet({ type: "sticker" })], ["(ส่งรูป)", "(ส่งสติกเกอร์)"]);
eq("ข้อความล่าสุด: ชนิดไม่รู้จัก/ว่าง", [L.textSnippet({ type: "xyz" }), L.textSnippet(null)], ["", ""]);
const pc = [{ id: 1, phones: "0812345678 0891112222" }, { id: 2, phones: "" }, { id: 3, phones: "0891112222" }, { id: 4 }];
eq("แนะนำจากเบอร์: ตรงเบอร์เดียว", L.suggestByPhone(["0812345678"], pc).map((c) => c.id), [1]);
eq("แนะนำจากเบอร์: เบอร์ที่สองของนัดก็ตรง", L.suggestByPhone(["0800000000", "0891112222"], pc).map((c) => c.id), [1, 3]);
eq("แนะนำจากเบอร์: ไม่ตรงใคร", L.suggestByPhone(["0800000000"], pc), []);
eq("แนะนำจากเบอร์: นัดไม่มีเบอร์ ไม่ไปตรงกับคนที่เบอร์ว่าง", L.suggestByPhone([], pc), []);
eq("แนะนำจากเบอร์: เบอร์บางส่วนไม่ตรง", L.suggestByPhone(["081234567"], pc), []);
eq("ทุกเบอร์ของนัด", L.phoneKeys("081-234-5678, 082-345-6789 (แม่บ้าน)"), ["0812345678", "0823456789"]);
eq("ทุกเบอร์ของนัด: งาน + ทะเบียน ไม่ซ้ำ", L.phoneKeys("0812345678", "081-234-5678", "0891112222"), ["0812345678", "0891112222"]);
eq("ทุกเบอร์ของนัด: ว่าง", L.phoneKeys(null, ""), []);
eq("นัดประเมิน: phone_all ครบทุกเบอร์ · phone_key ยังเป็นเบอร์แรก", [L.apptFromQueue(Q({ tel: "081-234-5678, 082-345-6789" }), cfg).phone_key, L.apptFromQueue(Q({ tel: "081-234-5678, 082-345-6789" }), cfg).phone_all], ["0812345678", ["0812345678", "0823456789"]]);
eq("นัดวัด: phone_all รวมเบอร์งาน + ทะเบียน", L.apptFromMeasure(M({ job: { customer_tel: "0800000001", customer_id: 7 } }), { id: 7, phone: "0891112222" }).phone_all, ["0800000001", "0891112222"]);
eq("ไม่ตรงเลย", L.suggestContacts("คุณหญิง", cs), []);

// ── ข้อความ ──
const msg = L.renderMessage(L.DEFAULT_TEMPLATES.ASSESS, { date: "2026-12-16", time: "10:00", customer_name: "คุณเอ" });
ok("ข้อความมีวัน", msg.includes("วันพุธที่ 16 ธ.ค."));
ok("ข้อความมีเวลา", msg.includes("เวลา 10:00 น."));
ok("ข้อความตั้งต้นไม่ใส่ชื่อลูกค้า (กันชื่อเล่นภายในหลุด)", !msg.includes("คุณเอ"));
ok("ไม่เหลือ { }", !/[{}]/.test(msg));
const noTime = L.renderMessage(L.DEFAULT_TEMPLATES.INSTALL, { date: "2026-12-16", time: "", customer_name: "" });
ok("ไม่มีเวลา = ไม่เหลือคำว่าเวลา/ช่องว่างท้ายบรรทัด", !noTime.includes("เวลา") && !/[ \t]\n/.test(noTime) && !/ {2}/.test(noTime));
eq("ใส่ {ชื่อ} เองได้", L.renderMessage("สวัสดี {ชื่อ} นัด {วัน}", { date: "2026-12-16", time: "", customer_name: "คุณเอ" }), "สวัสดี คุณเอ นัด วันพุธที่ 16 ธ.ค.");
eq("ตัวแปรไม่รู้จักคงไว้", L.renderMessage("{อื่น} {วัน}", { date: "2026-12-16", time: "", customer_name: "" }), "{อื่น} วันพุธที่ 16 ธ.ค.");
for (const k of L.NOTIFY_KINDS) ok(`ข้อความตั้งต้น ${k} ไม่ว่าง + ไม่เกินเพดาน`, L.DEFAULT_TEMPLATES[k].length > 20 && L.DEFAULT_TEMPLATES[k].length <= L.TEMPLATE_MAX);
ok("หัวข้อความทดสอบบอกผู้รับจริง", L.testWrap("x", { customer_name: "คุณเอ", kind: "ASSESS" }, "Mint").includes("Mint"));

// ── ค่าตั้ง ──
eq("ค่าตั้งเริ่มต้น = ปิด", L.defaultConfig().mode, "OFF");
eq("ค่าตั้งเสีย = ปิด", L.normConfig("{not json").mode, "OFF");
eq("โหมดแปลก = ปิด", L.normConfig({ mode: "ON" }).mode, "OFF");
eq("อ่าน JSON ได้", L.normConfig(JSON.stringify({ mode: "LIVE", kinds: { INSTALL: false }, include_pending: true })), { ...L.defaultConfig(), mode: "LIVE", kinds: { ASSESS: true, MEASURE: true, INSTALL: false }, include_pending: true });
eq("ข้อความว่าง = ใช้ตั้งต้น", L.normConfig({ templates: { ASSESS: "   " } }).templates.ASSESS, L.DEFAULT_TEMPLATES.ASSESS);
eq("ข้อความยาวเกินถูกตัด", L.normConfig({ templates: { ASSESS: "ก".repeat(5000) } }).templates.ASSESS.length, L.TEMPLATE_MAX);
eq("include_pending ต้องเป็น true จริง", L.normConfig({ include_pending: "yes" }).include_pending, false);

// ── กันส่งซ้ำ ──
const now = Date.parse("2026-12-15T10:00:00Z");
const row = (o) => ({ id: "r", kind: "ASSESS", ref_id: "q1", appt_date: "2026-12-16", line_user_id: "Ua", status: "SENT", created_at: "2026-12-15T09:59:00Z", ...o });
eq("ยังไม่เคยส่ง", L.sendDecision(undefined, now), "send-new");
eq("ส่งแล้ว = ข้าม", L.sendDecision(row({}), now), "skip");
eq("กำลังส่งเมื่อครู่ = ข้าม", L.sendDecision(row({ status: "SENDING" }), now), "skip");
eq("ค้างกำลังส่งนาน = ลองใหม่กุญแจเดิม", L.sendDecision(row({ status: "SENDING", created_at: "2026-12-15T09:50:00Z" }), now), "retry-same");
eq("พังเครือข่าย = ลองใหม่กุญแจเดิม", L.sendDecision(row({ status: "FAILED", http_status: 0 }), now), "retry-same");
eq("ไลน์ล่ม 500 = ลองใหม่กุญแจเดิม", L.sendDecision(row({ status: "FAILED", http_status: 500 }), now), "retry-same");
eq("โควตาหมด 429 = ลองใหม่กุญแจใหม่", L.sendDecision(row({ status: "FAILED", http_status: 429 }), now), "retry-new");
eq("แถวไม่ต้องส่ง = ข้าม", L.sendDecision(row({ status: "SKIPPED" }), now), "skip");
const logs = [row({ line_user_id: L.SKIP_USER, status: "SKIPPED" })];
ok("ตั้งไม่ต้องส่ง", L.isSkipped({ kind: "ASSESS", ref_id: "q1", date: "2026-12-16" }, logs));
ok("คนละวัน = ไม่ถือว่าข้าม (เลื่อนนัดแล้วกลับมาส่ง)", !L.isSkipped({ kind: "ASSESS", ref_id: "q1", date: "2026-12-17" }, logs));
ok("คนละประเภท = ไม่ข้าม", !L.isSkipped({ kind: "INSTALL", ref_id: "q1", date: "2026-12-16" }, logs));
ok("แถวส่งแล้วธรรมดา ไม่ใช่แถวข้าม", !L.isSkipped({ kind: "ASSESS", ref_id: "q1", date: "2026-12-16" }, [row({})]));

// ── ช่วงเวลาตั้งเวลา ──
ok("17:00 ไทย อยู่ในช่วง", L.inCronWindow(new Date("2026-12-14T10:00:00Z")));
ok("17:59 ไทย อยู่ในช่วง", L.inCronWindow(new Date("2026-12-14T10:59:00Z")));
ok("09:30 ไทย อยู่ในช่วง", L.inCronWindow(new Date("2026-12-14T02:30:00Z")));
ok("08:59 ไทย นอกช่วง", !L.inCronWindow(new Date("2026-12-14T01:59:00Z")));
ok("19:00 ไทย นอกช่วง", !L.inCronWindow(new Date("2026-12-14T12:00:00Z")));
eq("ค่าเริ่มต้น: ติดตั้งยังไม่ส่ง", L.defaultConfig().kinds, { ASSESS: true, MEASURE: true, INSTALL: false });
eq("ค่าที่บันทึกไม่มีช่องประเภท = ติดตั้งยังไม่ส่ง", L.normConfig({ mode: "LIVE" }).kinds.INSTALL, false);
ok("03:00 ไทย นอกช่วง", !L.inCronWindow(new Date("2026-12-14T20:00:00Z")));
ok("21:00 ไทย นอกช่วง", !L.inCronWindow(new Date("2026-12-14T14:00:00Z")));
ok("11:59 ไทย อยู่ในช่วง", L.inCronWindow(new Date("2026-12-14T04:59:00Z")));

// ── ตัวตั้งเวลาใน vercel.json ต้องตกในช่วงที่ส่งได้ ──
const vj = JSON.parse(read("vercel.json"));
const crons = (vj.crons ?? []).filter((c) => String(c.path).split("?")[0] === "/api/line/cron");
ok("vercel.json มีตัวตั้งเวลา /api/line/cron", crons.length >= 1);
for (const cron of crons) {
  const [mi, h, dom, mon, dow] = cron.schedule.split(" ");
  ok("ตั้งเวลาวันละครั้ง (ชั่วโมง/นาทีเป็นเลขตัวเดียว)", /^\d+$/.test(mi) && /^\d+$/.test(h) && dom === "*" && mon === "*" && dow === "*");
  const at = new Date(Date.UTC(2026, 11, 14, Number(h), Number(mi)));
  ok("เวลาที่ตั้ง อยู่ในช่วงที่ส่งได้ (รวมคลาดได้ ±59 นาทีในชั่วโมงนั้น)", L.inCronWindow(at) && L.inCronWindow(new Date(at.getTime() + 59 * 60000)) && L.inCronWindow(new Date(Date.UTC(2026, 11, 14, Number(h), 0))));
}

// ── สุ่ม: ผู้รับต้องมาจากลิงก์ที่กุญแจตรงจริงเท่านั้น ──
let seed = 12345;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
let bad = 0;
for (let i = 0; i < 20000; i++) {
  const phones = ["0811111111", "0822222222", "0833333333", ""];
  const ls = Array.from({ length: rnd(6) }, (_, k) => ({ id: "l" + k, line_user_id: "U" + rnd(4), phone_key: rnd(3) ? phones[rnd(3)] : null, customer_id: rnd(3) ? 1 + rnd(3) : null }));
  const ap = { phone_key: phones[rnd(4)], customer_id: rnd(2) ? 1 + rnd(3) : null };
  const got = L.recipientIds(ap, ls);
  const want = [...new Set(ls.filter((l) => (ap.customer_id != null && l.customer_id === ap.customer_id) || (ap.phone_key && l.phone_key === ap.phone_key)).map((l) => l.line_user_id))];
  if (JSON.stringify(got) !== JSON.stringify(want) || new Set(got).size !== got.length) bad++;
}
eq("สุ่ม 20,000 ชุด: ผู้รับตรงกุญแจ ไม่ซ้ำ ไม่หลุดไปคนอื่น", bad, 0);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nverify-line-notify: PASS ${pass} / FAIL ${fail}`);
process.exit(fail ? 1 : 0);
