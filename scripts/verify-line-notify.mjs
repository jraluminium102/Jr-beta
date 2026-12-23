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
emit("queue-confirm", "src/lib/queue-confirm.ts");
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
// ── คิวเคลียร์แบบ (เจ้าของ 23 ธ.ค.69: "บางอันเป็นลักษณะเคลียร์แบบ แพทเทิร์นต้องอีกแบบ เหมือนที่เมม copy ไว้ เลือกส่งตามประเภทการเข้า") ──
const aC = L.apptFromQueue(Q({ job_type: "เคลียร์แบบ" }), cfg);
eq("เคลียร์แบบ = เป็นนัดแบบของตัวเอง", [aC.kind, aC.ref_id, aC.blocked], ["CLEAR", "q1", ""]);
eq("เคลียร์แบบ: กติกาเดียวกับประเมิน (รอคอนเฟิม/รอ = ไม่ส่ง · FB = ส่งเอง)", [!!L.apptFromQueue(Q({ job_type: "เคลียร์แบบ", status: "PROPOSED" }), cfg).blocked, !!L.apptFromQueue(Q({ job_type: "เคลียร์แบบ", status: "PENDING" }), cfg).blocked, L.apptFromQueue(Q({ job_type: "เคลียร์แบบ", contact_channel: "FB" }), cfg).manual, L.apptFromQueue(Q({ job_type: "เคลียร์แบบ", status: "DONE" }), cfg)], [true, true, true, null]);
eq("เคลียร์แบบ: ลูกค้ามาจากงานเดิมที่ผูกไว้ (ไลน์ที่ผูกตอนประเมินใช้ต่อได้)", L.apptFromQueue(Q({ job_type: "เคลียร์แบบ", target_customer_id: null, job: { customer_id: 77, job_code: "J-9" } }), cfg, { id: 77, phone: "0899999999" }).customer_id, 77);
eq("แยกประเภทคิว: ประเมิน (รวมคิวเก่าที่ไม่ได้ระบุประเภท) / เคลียร์แบบ / อื่น ๆ ไม่ส่ง", ["", null, "ประเมินหน้างาน", "ประเมิน", " เคลียร์แบบ ", " โชว์รูม ", "ถ่ายผลงาน", "อะไรก็ได้", "โชว์รูม2"].map(L.queueKind), ["ASSESS", "ASSESS", "ASSESS", "ASSESS", "CLEAR", "SHOWROOM", null, null, null]);
const msgC = L.renderMessage(L.DEFAULT_TEMPLATES.CLEAR, { date: "2026-12-16", time: "10:00", customer_name: "คุณเอ" });
eq("เคลียร์แบบ: ข้อความสั้นแบบปุ่มคอนเฟิร์มของคิวเคลียร์แบบ", msgC, "สวัสดีค่ะ ทางลูกค้ามีนัดวันพรุ่งนี้ เวลาประมาณ 10.00 น. นะคะ");
ok("เคลียร์แบบ: ไม่ใช้ข้อความของคิวประเมิน", !msgC.includes("ประเมินหน้างาน") && !msgC.includes("ตัวอย่างวัสดุ"));
eq("เคลียร์แบบไม่มีเวลา = ไม่เหลือช่องว่างซ้อน", L.renderMessage(L.DEFAULT_TEMPLATES.CLEAR, { date: "2026-12-16", time: "", customer_name: "" }), "สวัสดีค่ะ ทางลูกค้ามีนัดวันพรุ่งนี้ นะคะ");
{
  const QC = await import(pathToFileURL(path.join(tmp, "queue-confirm.mjs")).href);
  eq("ปุ่มคอนเฟิร์มในหน้าคิว กับ ไลน์ ใช้ข้อความจากที่เดียวกัน", L.DEFAULT_TEMPLATES.CLEAR, QC.otherConfirmText("วันพรุ่งนี้", "{เวลาประมาณ}"));
  eq("ปุ่มคอนเฟิร์มเคลียร์แบบ: ข้อความเดิมทุกตัวอักษร", QC.otherConfirmText("วันพรุ่งนี้", "เวลาประมาณ 10.00 น."), "สวัสดีค่ะ ทางลูกค้ามีนัดวันพรุ่งนี้ เวลาประมาณ 10.00 น. นะคะ");
  const qp = read("src/app/(app)/queue/page.tsx");
  ok("หน้าคิวงาน: ปุ่มคอนเฟิร์มเรียกข้อความจากไฟล์กลาง ทั้ง 2 แบบ", qp.includes("return assessConfirmText(day,") && qp.includes("return otherConfirmText(day,"));
}
eq("ตั้งค่าเดิมที่บันทึกไว้ (ยังไม่มีเคลียร์แบบ) → เคลียร์แบบเปิด + ใช้ข้อความตั้งต้น · ของเดิมไม่ถูกแตะ", (() => { const c = L.normConfig({ mode: "TEST", kinds: { ASSESS: true, MEASURE: true, INSTALL: false }, templates: { ASSESS: "ก", MEASURE: "ข", INSTALL: "ค" } }); return [c.kinds.CLEAR, c.templates.CLEAR, c.templates.ASSESS, c.kinds.INSTALL, c.mode]; })(), [true, L.DEFAULT_TEMPLATES.CLEAR, "ก", false, "TEST"]);
eq("ปิดเตือนเคลียร์แบบได้ + แก้ข้อความเองได้", (() => { const c = L.normConfig({ kinds: { CLEAR: false }, templates: { CLEAR: "นัดเคลียร์แบบ {วัน}" } }); return [c.kinds.CLEAR, c.templates.CLEAR]; })(), [false, "นัดเคลียร์แบบ {วัน}"]);
eq("เรียงนัด: ประเมิน → เคลียร์แบบ → วัดจริง → ติดตั้ง", L.sortAppts(["INSTALL", "MEASURE", "CLEAR", "ASSESS"].map((kind) => ({ kind, date: "2026-12-16", time: "10:00", customer_name: "ก" }))).map((a) => a.kind), ["ASSESS", "CLEAR", "MEASURE", "INSTALL"]);
{
  const sv = read("src/lib/line-server.ts"), nr = read("src/app/api/line/notify/route.ts"), sr = read("src/app/api/line/send/route.ts"), pg = read("src/app/(app)/(calm)/line-notify/page.tsx");
  ok("เซิร์ฟเวอร์: อ่านงานเดิมของคิวเคลียร์แบบ + อ่านไม่ได้ก็ไม่หยุดส่ง", sv.includes("target_job_id, sales:sales_id(name)") && sv.includes("อ่านงานของคิวเคลียร์แบบไม่ได้") && sv.includes("custById.get(queueCustId(q))"));
  ok("ตั้งค่า/ส่งตัวอย่าง/ไม่ต้องส่ง รับประเภทเคลียร์แบบ", nr.includes("CLEAR: z.boolean()") && nr.includes("CLEAR: tpl") && nr.includes("SHOWROOM: z.boolean()") && nr.includes("SHOWROOM: tpl") && sr.includes('z.enum(["ASSESS", "CLEAR", "SHOWROOM", "MEASURE", "INSTALL"])'));
  ok("หน้าเว็บ: มีสีป้ายของเคลียร์แบบ", /CLEAR: "bg-/.test(pg));
}

// ── กดส่งเองแล้ว รอบอัตโนมัติต้องไม่ส่งซ้ำ (เจ้าของ 23 ธ.ค.69: "ถ้ากดไปแล้ว ระบบออโต้ถึงเวลาไม่ควรส่งซ้ำอีก") ──
{
  const sv = read("src/lib/line-server.ts"), sr = read("src/app/api/line/send/route.ts"), cr = read("src/app/api/line/cron/route.ts"), mg = read("supabase/migrations/0180_line_notify.sql");
  ok("ปุ่มส่งเอง กับ รอบอัตโนมัติ เรียกตัวส่งตัวเดียวกัน ด้วยวันนัดเดียวกัน (พรุ่งนี้)", sr.includes('runReminders({ date: addDays(thaiToday(), 1), by: ctx.profile.full_name') && cr.includes('runReminders({ date: addDays(thaiToday(), 1), by: "ระบบอัตโนมัติ" })') && (sv.match(/export async function runReminders/g) ?? []).length === 1);
  ok("ตัวส่ง: อ่านประวัติของวันนัดก่อนส่ง แล้วข้ามรายที่ส่งแล้ว", /const existing = sameApptKinds\(a\.kind\)\.map\(\(k\) => logByKey\.get\(logKey\(k, a\.ref_id, a\.date, t\.logUser\)\)\)\.find\(Boolean\);\s*\n\s*const decision = sendDecision\(existing, Date\.now\(\)\);\s*\n\s*if \(decision === "skip"\) \{ res\.already\+\+; continue; \}/.test(sv) && sv.includes('.eq("appt_date", opts.date).limit(5000)'));
  ok("ฐานข้อมูล: นัดเดียวกัน วันเดียวกัน ผู้รับคนเดียวกัน มีประวัติได้แถวเดียว (กดพร้อมรอบอัตโนมัติก็ไม่ซ้ำ)", /create unique index if not exists uq_line_notify_once\s+on public\.line_notify_log \(kind, ref_id, appt_date, line_user_id\)/.test(mg) && sv.includes('if (error.code === "23505") res.already++'));
  // จำลอง: กดส่งเอง 14:00 สำเร็จ → รอบเก็บตก 17:00 และรอบเช้าวันถัดไปเจอประวัตินี้
  const sent = { id: "r", kind: "ASSESS", ref_id: "q1", appt_date: "2026-12-16", line_user_id: "Ua", status: "SENT", created_at: "2026-12-15T07:00:00Z" };
  const logs = new Map([[L.logKey(sent.kind, sent.ref_id, sent.appt_date, sent.line_user_id), sent]]);
  const later = Date.parse("2026-12-15T10:00:00Z");
  eq("ส่งเองแล้ว → รอบอัตโนมัติ: คนเดิมนัดเดิม = ข้าม", L.sendDecision(logs.get(L.logKey("ASSESS", "q1", "2026-12-16", "Ua")), later), "skip");
  eq("ส่งเองแล้ว → ลูกค้าคนอื่น / นัดอื่น / นัดที่เลื่อนไปวันใหม่ ยังส่งตามปกติ", [L.sendDecision(logs.get(L.logKey("ASSESS", "q1", "2026-12-16", "Ub")), later), L.sendDecision(logs.get(L.logKey("ASSESS", "q2", "2026-12-16", "Ua")), later), L.sendDecision(logs.get(L.logKey("ASSESS", "q1", "2026-12-17", "Ua")), later)], ["send-new", "send-new", "send-new"]);
  // คิวใบเดิมถูกแก้ประเภท ประเมิน ↔ เคลียร์แบบ หลังส่ง / หลังตั้งไม่ต้องส่ง = นัดเดิม ห้ามส่งรอบสอง
  eq("ประเมิน / เคลียร์แบบ / โชว์รูม นับเป็นนัดเดียวกันในประวัติ (แบบปัจจุบันมาก่อน) · วัดจริง/ติดตั้ง แยกของตัวเอง", [L.sameApptKinds("ASSESS"), L.sameApptKinds("CLEAR"), L.sameApptKinds("SHOWROOM"), L.sameApptKinds("MEASURE"), L.sameApptKinds("INSTALL")], [["ASSESS", "CLEAR", "SHOWROOM"], ["CLEAR", "ASSESS", "SHOWROOM"], ["SHOWROOM", "ASSESS", "CLEAR"], ["MEASURE"], ["INSTALL"]]);
  eq("ส่งแบบประเมินไปแล้ว → แก้คิวเป็นโชว์รูม → ไม่ส่งซ้ำ", L.sendDecision(L.sameApptKinds("SHOWROOM").map((k) => logs.get(L.logKey(k, "q1", "2026-12-16", "Ua"))).find(Boolean), later), "skip");
  const find = (kind) => L.sameApptKinds(kind).map((k) => logs.get(L.logKey(k, "q1", "2026-12-16", "Ua"))).find(Boolean);
  eq("ส่งแบบประเมินไปแล้ว → แก้คิวเป็นเคลียร์แบบ → ไม่ส่งซ้ำ", L.sendDecision(find("CLEAR"), later), "skip");
  eq("ตั้งไม่ต้องส่งไว้ตอนเป็นประเมิน → แก้เป็นเคลียร์แบบ → ยังไม่ส่ง (และกลับกัน)", [L.isSkipped({ kind: "CLEAR", ref_id: "q1", date: "2026-12-16" }, [{ kind: "ASSESS", ref_id: "q1", appt_date: "2026-12-16", line_user_id: L.SKIP_USER, status: "SKIPPED" }]), L.isSkipped({ kind: "ASSESS", ref_id: "q1", date: "2026-12-16" }, [{ kind: "CLEAR", ref_id: "q1", appt_date: "2026-12-16", line_user_id: L.SKIP_USER, status: "SKIPPED" }]), L.isSkipped({ kind: "MEASURE", ref_id: "q1", date: "2026-12-16" }, [{ kind: "ASSESS", ref_id: "q1", appt_date: "2026-12-16", line_user_id: L.SKIP_USER, status: "SKIPPED" }])], [true, true, false]);
  ok("ตัวส่ง + หน้าเว็บ + ปุ่มกลับมาส่ง: ดูประวัติทั้ง 2 แบบของคิวเดียวกัน", sv.includes("const existing = sameApptKinds(a.kind).map((k) => logByKey.get(logKey(k, a.ref_id, a.date, t.logUser))).find(Boolean);") && sv.includes('.in("kind", sameApptKinds(a.kind)).eq("ref_id", a.ref_id)') && sv.includes("sameApptKinds(a.kind).includes(l.kind) && l.ref_id === a.ref_id") && sr.includes('.in("kind", sameApptKinds(b.kind))'));
  // เคลียร์แบบ: เบอร์บนคิวไม่ใช่เบอร์ของลูกค้าเจ้าของงาน (ผู้รับเหมา/ดีไซเนอร์) → ผูกไลน์ใหม่ด้วยเบอร์อย่างเดียว
  const cQ = (o, cust) => L.apptFromQueue(Q({ job_type: "เคลียร์แบบ", target_customer_id: null, job: { customer_id: 77 }, ...o }), cfg, cust);
  eq("เคลียร์แบบ: เบอร์ตรงกับลูกค้า = ผูกติดรหัสลูกค้าได้ · เบอร์คนอื่น/ไม่รู้ทะเบียน = เบอร์อย่างเดียว · ประเมินไม่เปลี่ยน", [cQ({ tel: "0812345678" }, { id: 77, phone: "0812345678" }).phone_only_link, cQ({ tel: "0812345678" }, { id: 77, phone: "0899999999" }).phone_only_link, cQ({ tel: "0812345678" }, null).phone_only_link, L.apptFromQueue(Q({ target_customer_id: 77 }), cfg, { id: 77, phone: "0899999999" }).phone_only_link], [undefined, true, true, undefined]);
  const stranger = cQ({ tel: "0812345678" }, { id: 77, phone: "0899999999" });
  eq("ผูกให้เองจากเบอร์ที่พิมพ์มา: เบอร์คนอื่น = ไม่ติดรหัสลูกค้า (ไม่ลามไปนัดวัดจริง/ติดตั้งของลูกค้า)", L.autoLinkPlan([stranger], [{ line_user_id: "Ux", phones: "0812345678", following: true }], []).map((x) => [x.phone_key, x.customer_id]), [["0812345678", null]]);
  eq("ผูกให้เอง: เบอร์ของลูกค้าเอง = ติดรหัสลูกค้าเหมือนเดิม", L.autoLinkPlan([cQ({ tel: "0812345678" }, { id: 77, phone: "0812345678" })], [{ line_user_id: "Ux", phones: "0812345678", following: true }], []).map((x) => [x.phone_key, x.customer_id]), [["0812345678", 77]]);
  {
    const pg = read("src/app/(app)/(calm)/line-notify/page.tsx"), qm = read("src/components/queue/QueueModal.tsx"), mr = read("src/app/api/line/match/route.ts");
    ok("หน้าแจ้งเตือน: กดผูกเอง 2 จุด ใช้กติกาเดียวกัน", (pg.match(/phone_only_link \? null : /g) ?? []).length === 2);
    ok("ฟอร์มคิว: เปลี่ยนประเภทคิว/เปลี่ยนงานเดิม = ล้างไลน์ที่เลือกค้าง (กันผูกไลน์ของงานก่อนหน้าให้งานใหม่)", qm.includes("resetKey={`${jobCat}|${f.target_job_id ?? \"\"}|${f.custMode}|"));
    ok("ฟอร์มคิวเคลียร์แบบ: หาไลน์ที่ผูกไว้จากงานเดิม (ดูอย่างเดียว) · ต้องมีสิทธิ์จัดคิว", qm.includes('jobId={jobCat === "เคลียร์แบบ" ? f.target_job_id : null}') && mr.includes("job_id: z.string().uuid().nullish()") && mr.indexOf('requirePermission("queue", "write")') < mr.indexOf("customerOfJob(sb"));
  }
  eq("กดส่งตอนโหมดทดสอบ (เข้าไลน์ผู้ทดสอบ) ไม่นับว่าส่งถึงลูกค้าแล้ว", L.sendDecision(new Map([[L.logKey("ASSESS", "q1", "2026-12-16", L.TEST_USER_PREFIX + "Ut"), sent]]).get(L.logKey("ASSESS", "q1", "2026-12-16", "Ua")), later), "send-new");
}
// ── คิวโชว์รูม (เจ้าของ 23 ธ.ค.69: "อยากให้ส่งให้หมด โชว์รูมเอาประโยคคุณแต่งเลย ขอแนว ๆ เดียวกัน ส่วนอื่น ๆ ไม่ต้อง") ──
const aS = L.apptFromQueue(Q({ job_type: "โชว์รูม" }), cfg);
eq("โชว์รูม = เป็นนัดแบบของตัวเอง", [aS.kind, aS.ref_id, aS.blocked, aS.phone_only_link], ["SHOWROOM", "q1", "", undefined]);
eq("โชว์รูม: กติกาเดียวกับประเมิน (รอคอนเฟิม/รอ = ไม่ส่ง · FB = ส่งเอง · เสร็จ/ยกเลิก = ไม่เป็นนัด)", [!!L.apptFromQueue(Q({ job_type: "โชว์รูม", status: "PROPOSED" }), cfg).blocked, !!L.apptFromQueue(Q({ job_type: "โชว์รูม", status: "PENDING" }), cfg).blocked, L.apptFromQueue(Q({ job_type: "โชว์รูม", contact_channel: "FB" }), cfg).manual, L.apptFromQueue(Q({ job_type: "โชว์รูม", status: "DONE" }), cfg), L.apptFromQueue(Q({ job_type: "โชว์รูม", status: "CANCELLED" }), cfg)], [true, true, true, null, null]);
eq("คิวประเภทอื่น ๆ = ไม่เป็นนัด (เจ้าของ: ส่วนอื่น ๆ ไม่ต้อง)", [L.apptFromQueue(Q({ job_type: "ถ่ายผลงาน" }), cfg), L.apptFromQueue(Q({ job_type: "ส่งของ" }), cfg), L.apptFromQueue(Q({ job_type: "ประชุม" }), cfg)], [null, null, null]);
const msgS = L.renderMessage(L.DEFAULT_TEMPLATES.SHOWROOM, { date: "2026-12-16", time: "13:30", customer_name: "คุณเอ" });
eq("โชว์รูม: ข้อความโทนเดียวกับนัดประเมิน", msgS, "สวัสดีค่ะ ทางลูกค้ามีนัดเข้าชมโชว์รูมวันพรุ่งนี้ เวลาประมาณ 13.30 น. ไม่ทราบว่าทางลูกค้าสนใจดูสินค้าแบบไหน หรือ\nต้องการดูตัวอย่างวัสดุไหนเป็นพิเศษหรือป่าวคะ😊\n\nทางร้านจะได้เตรียมไว้ให้ค่ะ แล้วเจอกันที่โชว์รูมนะคะ");
ok("โชว์รูม: ไม่มีประโยคของนัดประเมิน (อยู่หน้างาน/เซลล์) + อีโมจิเป็นอีโมจิจริง + ไม่เกินความยาว", !/หน้างาน|เซลล์/.test(msgS) && msgS.includes("😊") && !/\\u[0-9a-fA-F]{4}/.test(msgS) && L.DEFAULT_TEMPLATES.SHOWROOM.length < L.TEMPLATE_MAX);
ok("โชว์รูมไม่มีเวลา = ไม่เหลือคำว่าเวลาประมาณ/ช่องว่างซ้อน", (() => { const t = L.renderMessage(L.DEFAULT_TEMPLATES.SHOWROOM, { date: "2026-12-16", time: "", customer_name: "" }); return !t.includes("เวลาประมาณ") && !/ {2}/.test(t) && t.includes("โชว์รูมวันพรุ่งนี้ ไม่ทราบ"); })());
{
  const QC = await import(pathToFileURL(path.join(tmp, "queue-confirm.mjs")).href);
  eq("โชว์รูม: ปุ่มคอนเฟิร์มในหน้าคิว กับ ไลน์ ใช้ข้อความจากที่เดียวกัน", L.DEFAULT_TEMPLATES.SHOWROOM, QC.showroomConfirmText("วันพรุ่งนี้", "{เวลาประมาณ}"));
  const qp = read("src/app/(app)/queue/page.tsx"), qm = read("src/components/queue/QueueModal.tsx"), pg = read("src/app/(app)/(calm)/line-notify/page.tsx");
  ok("หน้าคิวงาน: ปุ่มคอนเฟิร์มของคิวโชว์รูมใช้ข้อความโชว์รูม · เคลียร์แบบ/อื่น ๆ ใช้ข้อความสั้นเดิม", qp.indexOf('=== "โชว์รูม") return showroomConfirmText(day,') > 0 && qp.indexOf('=== "โชว์รูม") return showroomConfirmText(day,') < qp.indexOf("return otherConfirmText(day,"));
  ok("ฟอร์มคิว: ผูกไลน์ได้ทุกประเภทที่ระบบส่ง (ประเมิน เคลียร์แบบ โชว์รูม) · อื่น ๆ ไม่ขึ้น", (qm.match(/!readOnly && jobCat !== "อื่นๆ" && f\.contact_channel/g) ?? []).length === 2);
  ok("หน้าเว็บ: มีสีป้ายของโชว์รูม", /SHOWROOM: "bg-/.test(pg));
}
eq("ตั้งค่าเดิมที่บันทึกไว้ (ยังไม่มีโชว์รูม) → โชว์รูมเปิด + ข้อความตั้งต้น · ติดตั้งยังปิดตามเดิม", (() => { const c = L.normConfig({ mode: "TEST", kinds: { ASSESS: true, CLEAR: true, MEASURE: true, INSTALL: false }, templates: { CLEAR: "ก" } }); return [c.kinds.SHOWROOM, c.templates.SHOWROOM, c.templates.CLEAR, c.kinds.INSTALL]; })(), [true, L.DEFAULT_TEMPLATES.SHOWROOM, "ก", false]);
// ── ป้าย (ข้อความอัตโนมัติ) ท้ายทุกข้อความที่ระบบส่งเอง (เจ้าของ 23 ธ.ค.69: "ขอเพิ่มทุกอันว่า (ข้อความอัตโนมัติ)") ──
{
  const A = { date: "2026-12-16", time: "10:00", customer_name: "คุณเอ" };
  eq("ทุกแบบ: ข้อความที่ส่งเอง = ข้อความเดิม + เว้นบรรทัด + (ข้อความอัตโนมัติ)", L.NOTIFY_KINDS.map((k) => L.autoMessage(L.DEFAULT_TEMPLATES[k], A)), L.NOTIFY_KINDS.map((k) => L.renderMessage(L.DEFAULT_TEMPLATES[k], A) + "\n\n(ข้อความอัตโนมัติ)"));
  eq("ข้อความที่เจ้าของแก้เองก็ได้ป้าย", L.autoMessage("นัดพรุ่งนี้ {เวลา} ค่ะ", A), "นัดพรุ่งนี้ เวลา 10:00 น. ค่ะ\n\n(ข้อความอัตโนมัติ)");
  eq("พิมพ์ป้ายไว้ในข้อความเองแล้ว = ไม่เติมซ้ำ", L.autoMessage("(ข้อความอัตโนมัติ) นัดพรุ่งนี้ค่ะ", A), "(ข้อความอัตโนมัติ) นัดพรุ่งนี้ค่ะ");
  eq("ข้อความว่าง = ยังว่าง (ตัวส่งนับเป็นส่งไม่ได้ ไม่ส่งป้ายเปล่า ๆ)", L.autoMessage("   ", A), "");
  const pg = read("src/app/(app)/(calm)/line-notify/page.tsx");
  const svA = read("src/lib/line-server.ts");
  ok("ตัวส่งจริง + ส่งตัวอย่าง + ตัวอย่างบนหน้าเว็บ ใช้ข้อความแบบมีป้าย", svA.includes("const text = autoMessage(cfg.templates[a.kind], a);") && svA.includes('──────────\\n" + autoMessage(cfg.templates[kind],') && pg.includes("{autoMessage(tpl[k], {"));
  ok("ปุ่มก๊อปไปส่งเอง (คนส่ง) ไม่มีป้าย", pg.includes("const text = renderMessage(data.config.templates[a.kind], a);"));
  ok("ข้อความตั้งต้น/ปุ่มคอนเฟิร์มในหน้าคิวงาน ไม่มีป้ายฝังอยู่", L.NOTIFY_KINDS.every((k) => !L.DEFAULT_TEMPLATES[k].includes("ข้อความอัตโนมัติ")));
}
eq("เรียงนัด 5 แบบ", L.sortAppts(["INSTALL", "MEASURE", "SHOWROOM", "CLEAR", "ASSESS"].map((kind) => ({ kind, date: "2026-12-16", time: "10:00", customer_name: "ก" }))).map((a) => a.kind), ["ASSESS", "CLEAR", "SHOWROOM", "MEASURE", "INSTALL"]);
eq("ทุกแบบมีป้ายชื่อ ข้อความตั้งต้น และค่าเปิด/ปิด ครบ", L.NOTIFY_KINDS.map((k) => [typeof L.KIND_LABEL[k], typeof L.DEFAULT_TEMPLATES[k], typeof L.defaultConfig().kinds[k]].join()), L.NOTIFY_KINDS.map(() => "string,string,boolean"));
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
// ── ผูกไลน์ให้เองจากเบอร์ที่พิมพ์มา (เจ้าของ 15 ธ.ค.69: ต้องคอยมากดผูกเอง ทำงานช้า) ──
const AP = (o) => ({ phone_key: "0812345678", phone_all: ["0812345678"], customer_id: null, customer_name: "คุณเอ", ...o });
const C1 = { line_user_id: "Ua", phones: "0812345678", following: true };
const C2 = { line_user_id: "Ub", phones: "0891112222 0812345678", following: true };
const C3 = { line_user_id: "Uc", phones: "0800000009", following: true };
eq("ผูกเอง: เบอร์ตรงคนเดียว", L.autoLinkPlan([AP({})], [C1, C3], []), [{ line_user_id: "Ua", phone_key: "0812345678", customer_id: null, label: "คุณเอ" }]);
eq("ผูกเอง: 2 คนพิมพ์เบอร์เดียวกัน = ไม่ผูก", L.autoLinkPlan([AP({})], [C1, C2], []), []);
eq("ผูกเอง: ไม่มีใครพิมพ์เบอร์นี้ = ไม่ผูก", L.autoLinkPlan([AP({})], [C3], []), []);
eq("ผูกเอง: นัดมีไลน์ผูกอยู่แล้ว (คนละคน) = ไม่แตะ", L.autoLinkPlan([AP({})], [C1], [{ id: "x", line_user_id: "Uz", phone_key: "0812345678", customer_id: null }]), []);
eq("ผูกเอง: ผูกผ่านรหัสลูกค้าอยู่แล้ว = ไม่แตะ", L.autoLinkPlan([AP({ customer_id: 52 })], [C1], [{ id: "x", line_user_id: "Uz", phone_key: null, customer_id: 52 }]), []);
eq("ผูกเอง: คนที่บล็อกร้านไม่นับ", L.autoLinkPlan([AP({})], [{ ...C1, following: false }], []), []);
eq("ผูกเอง: คนบล็อกร้านไม่ทำให้นับเป็น 2 คน", L.autoLinkPlan([AP({})], [C1, { ...C2, following: false }], []).map((p) => p.line_user_id), ["Ua"]);
eq("ผูกเอง: ตรงด้วยเบอร์รอง + นัดไม่มีรหัสลูกค้า = ไม่ผูก (กันเบอร์แรกร่วม)", L.autoLinkPlan([AP({ phone_all: ["0812345678", "0800000009"] })], [C3], []), []);
eq("ผูกเอง: ตรงด้วยเบอร์รอง + มีรหัสลูกค้า = ผูกด้วยรหัสลูกค้าอย่างเดียว", L.autoLinkPlan([AP({ customer_id: 52, phone_all: ["0812345678", "0800000009"] })], [C3], []), [{ line_user_id: "Uc", phone_key: null, customer_id: 52, label: "คุณเอ" }]);
{
  // นัด A [X,Y] กับนัด B [X,Z] ใช้เบอร์แรก X ร่วมกัน: คนที่พิมพ์ Y ต้องไม่ได้ข้อความของ B
  const A = AP({ customer_id: 1, phone_all: ["0812345678", "0800000009"] }), B = AP({ customer_id: 2, phone_all: ["0812345678", "0800000008"] });
  const plan = L.autoLinkPlan([A, B], [C3], []).map((p, i) => ({ id: "n" + i, ...p }));
  eq("ผูกเอง: เบอร์แรกร่วม — คนพิมพ์เบอร์รองของ A ได้เฉพาะนัด A", [L.recipientIds(A, plan), L.recipientIds(B, plan)], [["Uc"], []]);
}
eq("ผูกเอง: 2 เบอร์ของนัด ตรงกันคนละคน = 2 คน ไม่ผูก", L.autoLinkPlan([AP({ phone_all: ["0812345678", "0800000009"] })], [C1, C3], []), []);
eq("ผูกเอง: นัดไม่มีเบอร์ = ไม่ผูก", L.autoLinkPlan([AP({ phone_key: "", phone_all: [], customer_id: 7 })], [C1, { line_user_id: "Ud", phones: "" }], []), []);
eq("ผูกเอง: นัดไม่มีกุญแจผูก = ไม่ผูก", L.autoLinkPlan([AP({ phone_key: "", customer_id: null })], [C1], []), []);
eq("ผูกเอง: 2 นัดของลูกค้าคนเดียว = ผูกครั้งเดียว", L.autoLinkPlan([AP({}), AP({})], [C1], []).length, 1);
eq("ผูกเอง: มีรหัสลูกค้า ผูกทั้งเบอร์+รหัส", L.autoLinkPlan([AP({ customer_id: 52 })], [C1], []), [{ line_user_id: "Ua", phone_key: "0812345678", customer_id: 52, label: "คุณเอ" }]);
eq("ผูกเอง: คู่ที่คนเลิกผูก (เบอร์เดียวกัน) ไม่ผูกกลับ", L.autoLinkPlan([AP({})], [C1], [], [L.linkPairKey("Ua", "0812345678", null)]), []);
eq("ผูกเอง: เลิกผูกตอนยังไม่มีรหัสลูกค้า ภายหลังมีรหัส ก็ไม่ผูกกลับ", L.autoLinkPlan([AP({ customer_id: 52 })], [C1], [], [L.linkPairKey("Ua", "0812345678", null)]), []);
eq("ผูกเอง: เลิกผูกด้วยรหัสลูกค้า เบอร์เปลี่ยน ก็ไม่ผูกกลับ", L.autoLinkPlan([AP({ customer_id: 52, phone_key: "0800000009", phone_all: ["0800000009", "0812345678"] })], [C1], [], [L.linkPairKey("Ua", "0812345678", 52)]), []);
eq("ผูกเอง: คู่ที่เลิกผูกเป็นของไลน์อื่น ไม่เกี่ยว", L.autoLinkPlan([AP({})], [C1], [], [L.linkPairKey("Uz", "0812345678", null)]).length, 1);
eq("ผูกเอง: คู่ที่เลิกผูกเป็นของเบอร์อื่น ไม่เกี่ยว", L.autoLinkPlan([AP({})], [C1], [], [L.linkPairKey("Ua", "0800000001", 9)]).length, 1);
eq("ผูกเอง: รายการว่าง/ค่าเสีย ไม่ล้ม", [L.autoLinkPlan([], [C1], []), L.autoLinkPlan(null, null, []), L.pairDenied("Ua", AP({}), ["", "x", null])], [[], [], false]);
eq("ค่าตั้ง: ผูกเองเปิดเป็นค่าเริ่มต้น · ค่าที่เก็บไว้เดิม (ไม่มีช่องนี้) = เปิด · ปิดได้", [L.defaultConfig().auto_link_phone, L.normConfig({ mode: "TEST" }).auto_link_phone, L.normConfig({ auto_link_phone: false }).auto_link_phone, L.normConfig("{bad").auto_link_phone], [true, true, false, true]);
// สุ่ม: ทุกคู่ที่ระบบจะผูก ต้องเป็นคนที่พิมพ์เบอร์ของนัดนั้นจริง และเป็นคนเดียว
{
  let badAuto = 0; let sd = 7;
  const rnd = (n) => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd % n; };
  const ph = (i) => "08" + String(10000000 + i).slice(0, 8);
  for (let t = 0; t < 5000; t++) {
    const cs2 = Array.from({ length: 1 + rnd(5) }, (_, i) => ({ line_user_id: "U" + i, following: rnd(5) > 0, phones: Array.from({ length: rnd(3) }, () => ph(rnd(6))).join(" ") }));
    const aps = Array.from({ length: 1 + rnd(3) }, () => { const all = Array.from({ length: rnd(3) }, () => ph(rnd(6))); return { phone_key: all[0] ?? "", phone_all: [...new Set(all)], customer_id: rnd(3) ? null : 1 + rnd(3), customer_name: "x" }; });
    const lk = rnd(3) ? [] : [{ id: "l", line_user_id: "U9", phone_key: ph(rnd(6)), customer_id: null }];
    for (const p of L.autoLinkPlan(aps, cs2, lk)) {
      const who = cs2.find((c) => c.line_user_id === p.line_user_id);
      const okOne = aps.some((a) => a.customer_id === p.customer_id && !L.linksFor(a, lk).length &&
        (p.phone_key === null ? a.customer_id != null : a.phone_key === p.phone_key && who.phones.split(" ").includes(p.phone_key)) &&
        cs2.filter((c) => c.following && c.phones.split(" ").some((x) => x && a.phone_all.includes(x))).map((c) => c.line_user_id).join() === p.line_user_id);
      // ผูกแล้ว ทุกนัดที่ได้คนนี้เป็นผู้รับ ต้องเป็นนัดที่เขาพิมพ์เบอร์มาจริง หรือเป็นลูกค้ารหัสเดียวกัน
      const leak = aps.some((a) => L.linksFor(a, [{ id: "n", ...p }]).length && !(who.phones.split(" ").some((x) => x && a.phone_all.includes(x)) || (p.customer_id != null && a.customer_id === p.customer_id)));
      if (leak) badAuto++;
      if (!okOne) badAuto++;
    }
  }
  eq("สุ่ม 5,000 ชุด: ระบบผูกเองเฉพาะคนเดียวที่พิมพ์เบอร์ของนัดนั้นจริง", badAuto, 0);
}
eq("ทุกเบอร์ของนัด", L.phoneKeys("081-234-5678, 082-345-6789 (แม่บ้าน)"), ["0812345678", "0823456789"]);
eq("ทุกเบอร์ของนัด: งาน + ทะเบียน ไม่ซ้ำ", L.phoneKeys("0812345678", "081-234-5678", "0891112222"), ["0812345678", "0891112222"]);
eq("ทุกเบอร์ของนัด: ว่าง", L.phoneKeys(null, ""), []);
eq("นัดประเมิน: phone_all ครบทุกเบอร์ · phone_key ยังเป็นเบอร์แรก", [L.apptFromQueue(Q({ tel: "081-234-5678, 082-345-6789" }), cfg).phone_key, L.apptFromQueue(Q({ tel: "081-234-5678, 082-345-6789" }), cfg).phone_all], ["0812345678", ["0812345678", "0823456789"]]);
eq("นัดวัด: phone_all รวมเบอร์งาน + ทะเบียน", L.apptFromMeasure(M({ job: { customer_tel: "0800000001", customer_id: 7 } }), { id: 7, phone: "0891112222" }).phone_all, ["0800000001", "0891112222"]);
eq("ไม่ตรงเลย", L.suggestContacts("คุณหญิง", cs), []);

// ── ลูกค้า FB = ส่งเอง · ผูกครั้งเดียวใช้ยาวถึงติดตั้ง (17 ธ.ค.69) ──
{
  const fb = L.apptFromQueue(Q({ contact_channel: "FB" }), cfg);
  ok("คิว FB = ไม่ส่ง + เป็นงานส่งเอง", fb.manual === true && fb.blocked.includes("FB"));
  ok("คิว FB ที่ยังไม่คอนเฟิม = บอกเหตุผลสถานะก่อน", L.apptFromQueue(Q({ contact_channel: "FB", status: "PROPOSED" }), cfg).blocked === "ยังรอลูกค้าคอนเฟิมวัน");
  eq("คิว LINE / ไม่ระบุ / OTHER = ส่งปกติ", ["LINE", null, "OTHER"].map((c) => L.apptFromQueue(Q({ contact_channel: c }), cfg).blocked), ["", "", ""]);
  ok("วัดจริงของลูกค้า FB = ส่งเอง", L.apptFromMeasure(M({}), { id: 7, phone: "0891112222", contact_channel: "FB" }).manual === true);
  eq("ลูกค้า FB เบอร์ตรง = ไม่ผูกให้เอง", L.autoLinkPlan([{ ...fb, phone_key: "0812345678", phone_all: ["0812345678"] }], [{ line_user_id: "Ua", phones: "0812345678" }], []), []);
  const LK = [{ id: "q", line_user_id: "Uq", phone_key: "0811111111", customer_id: null }, { id: "z", line_user_id: "Uz", phone_key: "0822222222", customer_id: null }];
  const mz = L.apptFromMeasure(M({ job: { customer_tel: "0899999999", customer_id: 7 } }), { id: 7, phone: "0899999999", queue_phones: ["0811111111"] });
  eq("ผูกตอนประเมิน → เบอร์บนงานถูกแก้แล้ว วัดจริงยังตามไลน์เดิมได้", L.recipientIds(mz, LK), ["Uq"]);
  eq("มีไลน์ผูกตรงเบอร์ของนัดอยู่แล้ว = ใช้ตัวนั้น ไม่ดึงไลน์เก่ามาเพิ่ม", L.recipientIds({ ...mz, phone_key: "0822222222" }, LK), ["Uz"]);
  const iz = L.installAppts([{ id: "p", job_id: "j", status: "READY", planned_install_date: "2026-12-20", job: { customer_tel: "", customer_id: 7 } }], [], "2026-12-20", "2026-12-20", new Map([[7, { id: 7, phone: "", queue_phones: ["0811111111"] }]]));
  eq("ติดตั้งก็ตามไลน์เดิมได้", L.recipientIds(iz[0], LK), ["Uq"]);
  eq("ลูกค้าเดิมลงคิวใหม่ด้วยเบอร์ใหม่ = ใช้ไลน์ที่ผูกไว้เดิม", L.recipientIds(L.apptFromQueue(Q({ tel: "0877777777", target_customer_id: 7 }), cfg, { id: 7, phone: "", queue_phones: ["0811111111"] }), LK), ["Uq"]);
  eq("เบอร์ร่วม: ไลน์ที่ระบุเป็นของลูกค้ารายอื่น ห้ามหยิบมา", L.recipientIds(mz, [{ id: "o", line_user_id: "Uo", phone_key: "0811111111", customer_id: 99 }]), []);
  ok("คู่ที่เลิกผูกไว้กับเบอร์คิวเดิม = ไม่เลือกให้อีก", L.pairDenied("Uq", mz, [L.linkPairKey("Uq", "0811111111", null)]));
}

// ── เลือกไลน์ในฟอร์มคิว (17 ธ.ค.69) ──
{
  const NOW = Date.parse("2026-12-17T08:00:00Z"), d = (n) => new Date(NOW - n * 86400000).toISOString();
  const K = (id, name, days = 0, x = {}) => ({ line_user_id: id, display_name: name, following: true, last_seen_at: d(days), ...x });
  const P = (hint, phones, cs, ex) => L.preselectLine(hint, phones, cs, NOW, ex);
  eq("ชื่อตรงคนเดียว + เพิ่งทัก = เลือกให้", P("Neil(คุณเฉลิมพงษ์)", [], [K("a", "Neil"), K("b", "Oat")]), "a");
  eq("ชื่อซ้ำ 2 คน (New / New.🐇) = ไม่เลือก", P("New (คุณนิว)", [], [K("a", "New"), K("b", "New.🐇")]), null);
  eq("ชื่อแค่คล้าย = ไม่เลือก", P("Madame (คุณวรณิช)", [], [K("a", "MadameBeaugy:)")]), null);
  eq("ชื่อตรง คุยเมื่อ 29 วันก่อน = เลือก", P("Neil", [], [K("a", "Neil", 29)]), "a");
  eq("ชื่อตรงแต่คุยเกิน 30 วัน = ไม่เลือก", P("Neil", [], [K("a", "Neil", 31)]), null);
  eq("ชื่อซ้ำ แต่อีกคนคุยเกิน 30 วัน = เลือกคนที่เพิ่งคุย", P("Neil", [], [K("a", "Neil", 40), K("b", "Neil", 1)]), "b");
  eq("ไม่มีเวลาทัก = ไม่เลือก", P("Neil", [], [K("a", "Neil", 0, { last_seen_at: null })]), null);
  eq("บล็อกร้าน = ไม่เลือก", P("Neil", [], [K("a", "Neil", 0, { following: false })]), null);
  eq("เบอร์ตรงคนเดียว = เลือก แม้ทักนานแล้ว", P("", ["0812345678"], [K("a", "x", 30, { phones: "0812345678" })]), "a");
  eq("เบอร์ตรง 2 คน = ไม่เลือก แม้ชื่อตรง", P("Neil", ["0812345678"], [K("a", "Neil", 0, { phones: "0812345678" }), K("b", "y", 0, { phones: "0812345678" })]), null);
  eq("เบอร์ชี้คนหนึ่ง ชื่อชี้อีกคน = ไม่เลือก", P("Neil", ["0812345678"], [K("a", "Neil"), K("b", "y", 0, { phones: "0812345678" })]), null);
  eq("ผูกกับลูกค้าอื่นอยู่ = ไม่เลือก", P("Neil", [], [K("a", "Neil")], new Set(["a"])), null);
  eq("ไม่ได้กรอกอะไร = ไม่เลือก", P("", [], [K("a", "Neil")]), null);
  eq("คนเดียวกันซ้ำในรายการ = นับคนเดียว", P("Neil", [], [K("a", "Neil"), K("a", "Neil")]), "a");
  const qm = read("src/components/queue/QueueModal.tsx").replace(/\r\n/g, "\n");
  ok("ใช้ไลน์ที่เลือกตอนกดบันทึก (จับก่อนส่งคิว)", qm.indexOf("const linePlan = linePlanRef.current;") > 0 && qm.indexOf("const linePlan = linePlanRef.current;") < qm.indexOf('api.post<{ id: string }>("/queue", payload)'));
  ok("คิวเดิม: ชื่อตรงอย่างเดียวไม่เลือกให้เอง", read("src/components/queue/LineLinkPicker.tsx").includes('(!editing || pre.by === "phone")'));
  ok("ผูกไลน์หลังบันทึกคิวสำเร็จเท่านั้น", qm.indexOf("await commitLine(linePlan,") > qm.indexOf('api.post<{ id: string }>("/queue", payload)'));
  ok("เลือกไลน์แล้วไม่แตะชื่อไลน์ที่เมม (ก๊อปคิวใช้ชื่อที่เมม)", !/onPickName|line_contact/.test(read("src/components/queue/LineLinkPicker.tsx").replace(/\/\*[\s\S]*?\*\//, "")) && !qm.includes("onPickName") && read("src/app/(app)/queue/page.tsx").includes('${e.line_contact?.trim() || "-"} )'));
  const mt = read("src/app/api/line/match/route.ts");
  ok("หาไลน์ในฟอร์มคิว: ต้องมีสิทธิ์เขียนคิว + ไม่เขียนอะไร", mt.includes('requirePermission("queue", "write")') && !/insert|update|delete/.test(mt));
}

// ── ข้อความ ──
const msg = L.renderMessage(L.DEFAULT_TEMPLATES.ASSESS, { date: "2026-12-16", time: "10:00", customer_name: "คุณเอ" });
// ประเมิน = ข้อความเดียวกับปุ่ม "คอนเฟิร์ม" หน้าคิวงาน ทุกตัวอักษร (เจ้าของ 17 ธ.ค.69)
const COPY = "สวัสดีค่ะ ทางลูกค้ามีนัดประเมินหน้างานวันพรุ่งนี้ เวลาประมาณ 10.00 น. ไม่ทราบว่าทางลูกค้ามีให้เซลล์ดูส่วนไหนเพิ่มเติม หรือ\nต้องการดูตัวอย่างวัสดุไหนเป็นพิเศษหรือป่าวคะ😊\n\n** รบกวนคุณลูกค้าอยู่หน้างานเพื่อเจอเซลล์ด้วยนะคะ **\nเพื่อทำการสรุปแบบ ราคา และทราบวันเวลาการเข้าทำงานค่ะ";
eq("ข้อความประเมิน = ปุ่มคอนเฟิร์มหน้าคิวงาน", msg, COPY);
ok("หน้าคิวงานใช้ข้อความจากแหล่งเดียวกัน", read("src/app/(app)/queue/page.tsx").includes("return assessConfirmText(day, `เวลาประมาณ ${time} น.`)"));
const noT = L.renderMessage(L.DEFAULT_TEMPLATES.ASSESS, { date: "2026-12-16", time: "", customer_name: "" });
ok("ประเมินไม่มีเวลา = ไม่เหลือคำว่าเวลาประมาณ/ช่องว่างซ้อน", !noT.includes("เวลาประมาณ") && !/ {2}/.test(noT) && noT.includes("วันพรุ่งนี้ ไม่ทราบ"));
const msgM = L.renderMessage(L.DEFAULT_TEMPLATES.MEASURE, { date: "2026-12-16", time: "10:00", customer_name: "คุณเอ" });
eq("วัดจริง: สั้น โทนค่ะ ไม่มีบรรทัดเลื่อนนัด", msgM, "สวัสดีค่ะ แจ้งเตือนนัดวัดขนาดหน้างานจริงนะคะ 📏\n📅 พรุ่งนี้ วันพุธที่ 16 ธ.ค. เวลาประมาณ 10.00 น.\nแล้วเจอกันนะคะ 😊");
const OLD_M = "สวัสดีครับ JR Aluminium ขอแจ้งเตือนนัดวัดขนาดหน้างานจริงครับ 📏\n📅 พรุ่งนี้ {วัน} {เวลา}\nหากไม่สะดวกหรือต้องการเลื่อนนัด แจ้งในแชทนี้ได้เลยครับ 🙏";
eq("วัดจริง: ตั้งต้นรุ่นเก่าที่บันทึกค้าง → รุ่นใหม่", L.normConfig({ templates: { MEASURE: OLD_M } }).templates.MEASURE, L.DEFAULT_TEMPLATES.MEASURE);
eq("อีโมจิที่หลุดเป็นตัวหนังสือ → กลับเป็นอีโมจิ", L.renderMessage("ป่าวคะ\\uD83D\\uDE0A {วัน}", { date: "2026-12-16", time: "", customer_name: "" }), "ป่าวคะ😊 วันพุธที่ 16 ธ.ค.");
ok("queue-confirm ห้ามใช้ข้อความแบบ ${} (อีโมจิเพี้ยนตอน build)", !/\$\{/.test(read("src/lib/queue-confirm.ts").replace(/\/\*[\s\S]*?\*\//g, "")));
const OLD_A = "สวัสดีครับ JR Aluminium ขอแจ้งเตือนนัดประเมินหน้างานครับ 😊\n📅 พรุ่งนี้ {วัน} {เวลา}\nหากไม่สะดวกหรือต้องการเลื่อนนัด แจ้งในแชทนี้ได้เลยครับ 🙏";
eq("ตั้งต้นรุ่นเก่าที่บันทึกค้าง → เลื่อนเป็นรุ่นใหม่", L.normConfig({ templates: { ASSESS: OLD_A } }).templates.ASSESS, L.DEFAULT_TEMPLATES.ASSESS);
eq("ข้อความที่คนแก้เอง ไม่ถูกทับ", L.normConfig({ templates: { ASSESS: OLD_A + " x" } }).templates.ASSESS, OLD_A + " x");
ok("ทดสอบนัดที่ยังไม่ผูก บอกชัดว่ายังไม่ผูก", L.testWrap("x", { customer_name: "คุณเอ", kind: "ASSESS" }, "").includes("ยังไม่ได้ผูกไลน์"));
ok("ใช้จริง: นัดไม่มีไลน์ผูก ต้องข้าม", read("src/lib/line-server.ts").includes("if (!real.length && !isTest) continue;"));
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
eq("อ่าน JSON ได้", L.normConfig(JSON.stringify({ mode: "LIVE", kinds: { INSTALL: false }, include_pending: true })), { ...L.defaultConfig(), mode: "LIVE", kinds: { ASSESS: true, CLEAR: true, SHOWROOM: true, MEASURE: true, INSTALL: false }, include_pending: true });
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
eq("ค่าเริ่มต้น: ติดตั้งยังไม่ส่ง", L.defaultConfig().kinds, { ASSESS: true, CLEAR: true, SHOWROOM: true, MEASURE: true, INSTALL: false });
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
