// verify-queue-history.mjs — ประวัติคิว: ย้ายวันเวลา / ลบคิว + เอากลับมา (ฐานข้อมูลจำลอง ไม่ต่อของจริง)
//   รัน: node scripts/verify-queue-history.mjs
//   ⚠ แก้ src/lib/queue-history.ts หรือ /api/queue/[id] (ย้าย/ลบ) ต้องรันไฟล์นี้
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vqh-"));
const src = fs.readFileSync(path.join(root, "src/lib/queue-history.ts"), "utf8");
fs.writeFileSync(path.join(tmp, "m.mjs"), ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
const H = await import(pathToFileURL(path.join(tmp, "m.mjs")).href);

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++; else { fail++; console.log(`❌ ${name}\n    ได้    ${a}\n    ควรเป็น ${b}`); }
};

// ── ฐานข้อมูลจำลอง: พฤติกรรมที่ใช้จริง (กรอง/เรียง/เพิ่ม/แก้/ลบ · งานอ้างถึงคิว = ลบไม่ได้ · เลขลูกค้าระบบออกเอง) ──
function makeDb(seed = {}) {
  const t = { queue_entries: [], customers: [], billing_profiles: [], jobs: [], audit_logs: [], profiles: [{ id: "u1", full_name: "แอดมินเอ" }], queue_sales: [{ id: "s1", name: "เซลล์หนึ่ง" }, { id: "s2", name: "เซลล์สอง" }], sales_availability: [], ...structuredClone(seed) };
  const failOn = {};   // failOn["audit_logs.insert"] = true → จำลองฐานข้อมูลล่ม
  let seq = 1000;
  const from = (name) => {
    let op = "select", payload = null, head = false, one = null, lim = null, ord = null;
    const f = [];
    const api = {
      select(_c, o) { if (o?.head) head = true; return api; },
      insert(p) { op = "insert"; payload = p; return api; },
      update(p) { op = "update"; payload = p; return api; },
      delete() { op = "delete"; return api; },
      eq(k, v) { f.push((r) => r[k] === v); return api; },
      in(k, v) { f.push((r) => v.includes(r[k])); return api; },
      not(k, _o, v) { f.push((r) => (r[k] ?? null) !== v); return api; },
      lt(k, v) { f.push((r) => r[k] < v); return api; },
      gt(k, v) { f.push((r) => r[k] > v); return api; },
      order(k, o) { ord = [k, o?.ascending !== false]; return api; },
      limit(n) { lim = n; return api; },
      maybeSingle() { one = "maybe"; return api; },
      single() { one = "single"; return api; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    const run = () => {
      if (failOn[`${name}.${op}`]) return { data: null, error: { message: "จำลองล่ม" } };
      let rows;
      if (op === "insert") {
        rows = (Array.isArray(payload) ? payload : [payload]).map((p) => ({ ...structuredClone(p) }));
        for (const r of rows) {
          if (name === "customers" && "id" in r) return { data: null, error: { code: "428C9", message: "id generated always" } };
          if (r.id == null) r.id = name === "audit_logs" || name === "customers" ? ++seq : `new${++seq}`;
          if (t[name].some((x) => x.id === r.id)) return { data: null, error: { code: "23505", message: "dup" } };
          if (name === "audit_logs") r.created_at = new Date(1.79e12 + seq * 1000).toISOString();
          t[name].push(r);
        }
      } else {
        rows = t[name].filter((r) => f.every((g) => g(r)));
        if (op === "update") rows.forEach((r) => Object.assign(r, structuredClone(payload)));
        if (op === "delete") {
          if (name === "queue_entries" && rows.some((r) => t.jobs.some((j) => j.queue_entry_id === r.id))) return { data: null, error: { code: "23503", message: "fk" } };
          t[name] = t[name].filter((r) => !rows.includes(r));
          if (name === "customers") t.billing_profiles = t.billing_profiles.filter((p) => !rows.some((r) => r.id === p.customer_id));
        }
      }
      if (ord) rows = [...rows].sort((a, b) => (a[ord[0]] < b[ord[0]] ? -1 : 1) * (ord[1] ? 1 : -1));
      if (lim) rows = rows.slice(0, lim);
      if (head) return { data: null, count: rows.length, error: null };
      const data = structuredClone(rows);
      if (one) return data.length ? { data: data[0], error: null } : { data: null, error: one === "single" ? { message: "no rows" } : null };
      return { data, error: null };
    };
    return api;
  };
  return { from, t, failOn };
}
const Q = (o = {}) => ({ id: "q1", status: "CONFIRMED", queue_date: "2026-12-20", queue_time: "10:00", sales_id: "s1", job_type: "ประเมินหน้างาน", customer_name: "คุณเอ", tel: "081", address: "บางนา", assess_fee: 2000, note_admin: "โน้ต", customer_id: null, target_customer_id: null, job_id: null, created_at: "2026-12-01T00:00:00Z", ...o });
const TODAY = "2026-12-17";
const opt = (o = {}) => ({ today: TODAY, ...o });
const errOf = async (p) => { try { await p; return null; } catch (e) { return [e.status, e.message, !!e.details?.needs_confirm]; } };
/** เหมือน PATCH จริง: อ่านก่อน → แก้ → จด */
async function move(db, patch, id = "q1") {
  const before = structuredClone(db.t.queue_entries.find((q) => q.id === id));
  const r = await db.from("queue_entries").update(patch).eq("id", id).select("*").maybeSingle();
  await H.logQueueMove(db, "u1", before, r.data);
}
const list = async (db, o) => (await H.listQueueHistory(db, o)).items;

// ① ย้ายวันเวลา
{
  const db = makeDb({ queue_entries: [Q()] });
  await move(db, { note_admin: "แก้โน้ต", queue_time: "10.00" });
  eq("แก้อย่างอื่น / เวลาเดิมคนละรูปแบบ = ไม่จด", db.t.audit_logs.length, 0);
  await move(db, { queue_date: "2026-12-22", queue_time: "13:30" });
  let [i] = await list(db);
  eq("จดจากวันไหนไปวันไหน ใครทำ", [i.kind, i.customer_name, i.by, i.from, i.to, i.state], ["move", "คุณเอ", "แอดมินเอ", { date: "2026-12-20", time: "10:00", sales: "เซลล์หนึ่ง" }, { date: "2026-12-22", time: "13:30", sales: "เซลล์หนึ่ง" }, "can"]);
  db.t.queue_entries[0].note_admin = "โน้ตใหม่";
  await H.restoreQueue(db, db, "u1", i.id, opt());
  const q = db.t.queue_entries[0];
  eq("ย้ายกลับ: วันเวลากลับ ช่องอื่นไม่ย้อน", [q.queue_date, q.queue_time, q.note_admin], ["2026-12-20", "10:00", "โน้ตใหม่"]);
  const l = await list(db);
  eq("ย้ายกลับก็จดไว้ ย้ายคืนได้อีก", l.map((x) => [x.from.date, x.state]), [["2026-12-22", "can"], ["2026-12-20", "done"]]);
  eq("กดซ้ำ = บอกว่าอยู่ที่เดิมแล้ว", await errOf(H.restoreQueue(db, db, "u1", i.id, opt())), [409, "ตอนนี้อยู่วันเวลานี้แล้ว", false]);
}
{
  const db = makeDb({ queue_entries: [Q({ queue_date: null, queue_time: null })] });
  await move(db, { queue_date: "2026-12-22" });
  const [i] = await list(db);
  await H.restoreQueue(db, db, "u1", i.id, opt());
  eq("คิวรอจัดที่เพิ่งลงวัน → ย้ายกลับเป็นยังไม่ลงวัน", db.t.queue_entries[0].queue_date, null);
}
{
  const db = makeDb({ queue_entries: [Q()] });
  await move(db, { sales_id: "s2" });
  eq("เปลี่ยนเซลล์ก็จด", (await list(db))[0].to.sales, "เซลล์สอง");
  db.failOn["audit_logs.insert"] = true;
  const ce = console.error; console.error = () => {};
  await move(db, { queue_date: "2026-12-25" });
  console.error = ce;
  eq("จดประวัติไม่ได้ ไม่ล้มการบันทึกคิว", db.t.queue_entries[0].queue_date, "2026-12-25");
}
for (const [status, note] of [["DONE", "คิวนี้เสร็จแล้ว"], ["CANCELLED", "คิวนี้ยกเลิกแล้ว"]]) {
  const db = makeDb({ queue_entries: [Q()] });
  await move(db, { queue_date: "2026-12-22" });
  db.t.queue_entries[0].status = status;
  const [i] = await list(db);
  eq(`ย้ายกลับคิว ${status} ไม่ได้`, [i.state, i.note, await errOf(H.restoreQueue(db, db, "u1", i.id, opt({ force: true })))], ["blocked", note, [409, note, false]]);
}

// ② เตือนก่อนเอากลับ
{
  const db = makeDb({ queue_entries: [Q(), Q({ id: "q2", customer_name: "คุณบี", queue_date: "2026-12-22" })] });
  await move(db, { queue_date: "2026-12-23" });
  db.t.queue_entries[1].queue_date = "2026-12-20"; db.t.queue_entries[1].queue_time = "10.00";
  db.t.sales_availability.push({ id: "a", sales_id: "s1", date: "2026-12-20", kind: "LEAVE_FULL" });
  const [i] = await list(db);
  const e = await errOf(H.restoreQueue(db, db, "u1", i.id, opt()));
  eq("เวลาชน + เซลล์ลา = ถามก่อน", [e[0], e[2], /คุณบี/.test(e[1]), /วันลา/.test(e[1])], [409, true, true, true]);
  eq("ยังไม่ยืนยัน = ยังไม่ย้าย", db.t.queue_entries[0].queue_date, "2026-12-23");
  await H.restoreQueue(db, db, "u1", i.id, opt({ force: true }));
  eq("ยืนยันแล้วย้ายได้", db.t.queue_entries[0].queue_date, "2026-12-20");
}

// ③ ลบคิว → เอากลับ
{
  const db = makeDb({ queue_entries: [Q()] });
  const orig = structuredClone(db.t.queue_entries[0]);
  eq("ลบคิวธรรมดา", await H.removeQueue(db, db, "u1", "q1"), { soft: false, removedCustomerId: null });
  eq("คิวหายจริง", db.t.queue_entries.length, 0);
  const [i] = await list(db);
  eq("ประวัติลบมีชื่อ+วัน", [i.kind, i.customer_name, i.from.date, i.from.time, i.from.sales, i.state], ["delete", "คุณเอ", "2026-12-20", "10:00", "เซลล์หนึ่ง", "can"]);
  await H.restoreQueue(db, db, "u1", i.id, opt());
  eq("เอากลับมาเหมือนเดิมทุกช่อง", db.t.queue_entries[0], orig);
  eq("ขึ้นว่าเอากลับแล้ว", (await list(db))[0].state, "done");
  eq("กดซ้ำ", (await errOf(H.restoreQueue(db, db, "u1", i.id, opt({ force: true }))))[1], "คิวนี้กลับมาแล้ว");
  await H.removeQueue(db, db, "u1", "q1");
  eq("ลบรอบสอง: รอบใหม่กดได้ รอบเก่ากดไม่ได้", (await list(db)).map((x) => x.state), ["can", "done"]);
}
{
  const db = makeDb({ queue_entries: [Q()] });
  db.failOn["audit_logs.insert"] = true;
  const ce = console.error; console.error = () => {};
  const e = await errOf(H.removeQueue(db, db, "u1", "q1"));
  console.error = ce;
  eq("เก็บสำเนาไม่ได้ = ไม่ลบ", [e[0], db.t.queue_entries.length], [503, 1]);
}
{
  const db = makeDb({ queue_entries: [Q()] });
  db.failOn["queue_entries.delete"] = true;
  const e = await errOf(H.removeQueue(db, db, "u1", "q1"));
  eq("ลบไม่สำเร็จ = แจ้ง + ไม่มีประวัติปลอม", [e[0], db.t.queue_entries.length, db.t.audit_logs.length], [400, 1, 0]);
}
{
  const db = makeDb({ queue_entries: [Q({ queue_date: "2026-12-10" })] });
  await H.removeQueue(db, db, "u1", "q1");
  const [i] = await list(db);
  const e = await errOf(H.restoreQueue(db, db, "u1", i.id, opt()));
  eq("วันผ่านไปแล้ว = เตือนว่าระบบจะปิดให้เอง", [e[2], /ผ่านไปแล้ว/.test(e[1]), /สร้างงาน/.test(e[1])], [true, true, true]);
}

// ④ คิวที่มีงานแล้ว
{
  const keepIfJob = true;
  const db = makeDb({ queue_entries: [Q({ status: "DONE", job_id: "j1", customer_id: 5 })], jobs: [{ id: "j1", queue_entry_id: "q1", customer_id: 5 }], customers: [{ id: 5, name: "คุณเอ" }] });
  const r = await H.removeQueue(db, db, "u1", "q1", { keepIfJob });
  eq("มีงานผูก: ตั้งเป็นยกเลิก งาน/ลูกค้าอยู่ครบ", [r.soft, db.t.queue_entries[0].status, db.t.jobs.length, db.t.customers.length], [true, "CANCELLED", 1, 1]);
  await H.removeQueue(db, db, "u1", "q1", { keepIfJob });
  eq("กดลบซ้ำคิวที่ยกเลิกแล้ว ไม่จดซ้ำ", db.t.audit_logs.length, 1);
  const [i] = await list(db);
  await H.restoreQueue(db, db, "u1", i.id, opt());
  eq("เอากลับ: สถานะเดิม", [db.t.queue_entries[0].status, (await list(db))[0].state], ["DONE", "done"]);
}

{
  const db = makeDb({ queue_entries: [Q({ status: "DONE", job_id: "j1" })], jobs: [{ id: "j1", queue_entry_id: "q1" }] });
  const e = await errOf(H.removeQueue(db, db, "u1", "q1"));
  eq("มีงานผูก กดลบ = ไม่ลบ ไม่แตะสถานะ (ค่าประเมินไม่หลุด) บอกเหตุผล ไม่มีประวัติปลอม", [e[0], /มีงานในระบบแล้ว/.test(e[1]), db.t.queue_entries[0].status, db.t.audit_logs.length], [409, true, "DONE", 0]);
}

// ⑤ ลูกค้าใหม่ที่ถูกลบตามคิว / ลูกค้าที่มีคิวอื่น / ลิงก์ที่หายไป
{
  const db = makeDb({ queue_entries: [Q({ customer_id: 7 })], customers: [{ id: 7, name: "คุณเอ", phone: "081" }], billing_profiles: [{ id: 70, customer_id: 7, bill_name: "บจก.เอ", is_default: true }] });
  eq("ลูกค้าใหม่ไม่มีอย่างอื่น ลบตาม", (await H.removeQueue(db, db, "u1", "q1")).removedCustomerId, 7);
  const [i] = await list(db);
  const r = await H.restoreQueue(db, db, "u1", i.id, opt());
  const c = db.t.customers[0];
  eq("เอากลับ: ลูกค้า+นามออกบิลกลับมา ผูกกับคิว", [c.name, c.phone, db.t.queue_entries[0].customer_id === c.id, db.t.billing_profiles.map((p) => [p.bill_name, p.customer_id === c.id]), r.notes], ["คุณเอ", "081", true, [["บจก.เอ", true]], []]);
}
{
  const db = makeDb({ queue_entries: [Q({ customer_id: 7 }), Q({ id: "q2", customer_id: 7 })], customers: [{ id: 7, name: "คุณเอ" }] });
  eq("ลูกค้ามีคิวอื่น ไม่ลบลูกค้า", [(await H.removeQueue(db, db, "u1", "q1")).removedCustomerId, db.t.customers.length], [null, 1]);
}
{
  const db = makeDb({ queue_entries: [Q({ target_customer_id: 9, customer_id: 9, target_job_id: "j9" })], customers: [{ id: 9, name: "คุณเก่า" }], jobs: [{ id: "j9", customer_id: 9 }] });
  eq("ลูกค้าเก่า ไม่แตะทะเบียน", (await H.removeQueue(db, db, "u1", "q1")).removedCustomerId, null);
  db.t.customers = []; db.t.jobs = [];
  const [i] = await list(db);
  const r = await H.restoreQueue(db, db, "u1", i.id, opt());
  const q = db.t.queue_entries[0];
  eq("ของที่เคยผูกหายไปแล้ว คิวยังกลับมาได้ + บอก", [q.customer_name, q.target_customer_id, q.target_job_id, q.customer_id, r.notes.length], ["คุณเอ", null, null, null, 3]);
}

// ⑥ สิทธิ์เซลล์ + ของเก่าก่อนมีระบบนี้
{
  const db = makeDb({ queue_entries: [Q(), Q({ id: "q2", sales_id: "s2", customer_name: "คุณบี" })] });
  await H.removeQueue(db, db, "u1", "q1"); await H.removeQueue(db, db, "u1", "q2");
  eq("เซลล์เห็นเฉพาะคิวตัวเอง", (await list(db, { mySales: ["s2"] })).map((x) => x.customer_name), ["คุณบี"]);
  eq("เซลล์ไม่ได้ผูกบัญชี = ไม่เห็นอะไร", await list(db, { mySales: [] }), []);
  const a1 = db.t.audit_logs.find((a) => a.record_id === "q1").id;
  eq("เซลล์เอาคิวคนอื่นกลับไม่ได้", (await errOf(H.restoreQueue(db, db, "u1", a1, opt({ mySales: ["s2"] }))))[0], 403);
  db.t.audit_logs.push({ id: 1, action: "QUEUE_REMOVED", record_id: "old", old_value: null, new_value: {}, created_at: "2026-01-01" });
  eq("คิวที่ลบก่อนมีระบบนี้ ไม่โชว์", (await list(db)).some((x) => x.queue_id === "old"), false);
  eq("เลขประวัติมั่ว", (await errOf(H.restoreQueue(db, db, "u1", 1, opt())))[0], 404);
}
// ⑦ แบ่งหน้า
{
  const db = makeDb({ queue_entries: [Q()] });
  for (let i = 0; i < 130; i++) await move(db, { queue_time: i % 2 ? "10:00" : "11:00" });
  const p1 = await H.listQueueHistory(db); const p2 = await H.listQueueHistory(db, { before: p1.next });
  eq("130 ครั้ง = 100 + 30 ไม่ซ้ำ", [p1.items.length, p2.items.length, p2.next, new Set([...p1.items, ...p2.items].map((x) => x.id)).size], [100, 30, null, 130]);
}

console.log(fail ? `❌ ไม่ผ่าน ${fail} · ผ่าน ${pass}` : `✅ ผ่านทั้งหมด ${pass} ข้อ`);
process.exit(fail ? 1 : 0);
