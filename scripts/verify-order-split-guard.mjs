/**
 * verify-order-split-guard — ตัวกัน "จ่ายมัดจำแล้วไม่เด้งเข้าผลิต" เพราะใบเสนอ/ใบวางบิลไปผูกงานของออเดอร์อื่น
 * รัน: node --experimental-strip-types scripts/verify-order-split-guard.mjs
 *
 * เคสจริง (9 ธ.ค.69): คุณสิตา BL2569120011 (ออเดอร์ 2) ผูกงาน JR2026-539 ที่ออเดอร์ 1 ผลิตเสร็จแล้ว
 * ใช้ฐานข้อมูลจำลองในหน่วยความจำ แล้วเรียกฟังก์ชันจริงใน src/lib/billing.ts (ไม่ลอกสูตรมาเทส)
 */
import { jobTakenByOtherOrder, jobHasUnlinkedMoney, splitOrderIfJobTaken, applyInstallmentPayment, promoteJobToProductionIfPending } from "../src/lib/billing.ts";

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log(`${cond ? "✅" : "❌"} ${name}${cond ? "" : "  " + extra}`); };

/** ฐานข้อมูลจำลอง: tables = { ชื่อตาราง: [แถว] } · รองรับ filter ที่ billing.ts ใช้ · จด rpc ที่ถูกเรียก */
function fakeDb(tables, rpcImpl) {
  const rpcCalls = [];
  let autoId = 0;
  const from = (table) => {
    const rows = () => tables[table] ?? (tables[table] = []);
    const st = { filters: [], limit: null, op: "select", payload: null };
    const match = (r) => st.filters.every((f) => f(r));
    const run = () => {
      if (st.op === "insert") { const add = Array.isArray(st.payload) ? st.payload : [st.payload]; rows().push(...add.map((x) => ({ id: "auto" + (++autoId), ...x }))); /* ฐานข้อมูลจริงออก id ให้เอง */ return { data: add, error: null }; }
      if (st.op === "update") { const hit = rows().filter(match); hit.forEach((r) => Object.assign(r, st.payload)); return { data: hit, error: null }; }
      let out = rows().filter(match).map((r) => ({ ...r }));   // คืนสำเนา เหมือนฐานข้อมูลจริง (ไม่งั้นค่าที่อ่านไว้ก่อนจะเปลี่ยนตามตอน update)
      if (st.limit != null) out = out.slice(0, st.limit);
      // embed billing_installments ให้ billing_notes (applyInstallmentPayment ใช้)
      if (table === "billing_notes") out = out.map((r) => ({ ...r, billing_installments: (tables.billing_installments ?? []).filter((i) => i.billing_note_id === r.id) }));
      return { data: out, error: null };
    };
    const chain = {
      select: () => chain,
      insert: (p) => { st.op = "insert"; st.payload = p; return chain; },
      update: (p) => { st.op = "update"; st.payload = p; return chain; },
      eq: (k, v) => { st.filters.push((r) => String(r[k]) === String(v)); return chain; },
      neq: (k, v) => { st.filters.push((r) => r[k] !== v); return chain; },
      in: (k, arr) => { st.filters.push((r) => arr.map(String).includes(String(r[k]))); return chain; },
      gt: (k, v) => { st.filters.push((r) => Number(r[k]) > v); return chain; },
      is: (k, v) => { st.filters.push((r) => (r[k] ?? null) === v); return chain; },
      not: (k, _op, v) => { st.filters.push((r) => (r[k] ?? null) !== v); return chain; },
      order: () => chain,
      limit: (n) => { st.limit = n; return chain; },
      single: async () => { const r = run(); return { data: r.data[0] ?? null, error: r.data[0] ? null : { message: "not found" } }; },
      maybeSingle: async () => { const r = run(); return { data: r.data[0] ?? null, error: null }; },
      then: (res, rej) => Promise.resolve(run()).then(res, rej),
    };
    return chain;
  };
  const rpc = async (fn, args) => { rpcCalls.push({ fn, args }); return rpcImpl ? rpcImpl(fn, args, tables) : { data: null, error: { message: "no rpc" } }; };
  return { client: { from, rpc }, tables, rpcCalls };
}

/** งานเดียว 2 ออเดอร์ — ออเดอร์ 1 (ใบเสนอ 422) วางบิล+มัดจำแล้ว · ออเดอร์ 2 (ใบเสนอ 423) = ตัวที่กำลังทดสอบ */
function sitaCase({ o1Paid = 26964, o2Billed = true, o2Paid = 0, jobStatus = "DEPOSITED", sets = [{ job_id: "J1", quotation_id: 422 }] } = {}) {
  return {
    jobs: [{ id: "J1", job_code: "JR2026-539", status: jobStatus }],
    quotations: [{ id: 422, job_id: "J1", status: "approved" }, { id: 423, job_id: "J1", status: "approved" }],
    billing_notes: [
      { id: 10, job_id: "J1", quotation_id: 422, status: "partial", total: 38520 },
      ...(o2Billed ? [{ id: 11, job_id: "J1", quotation_id: 423, status: "unpaid", total: 98440 }] : []),
    ],
    billing_installments: [
      { id: 101, billing_note_id: 10, seq: 1, amount: 26964, paid_amount: o1Paid },
      { id: 102, billing_note_id: 10, seq: 2, amount: 11556, paid_amount: 0 },
      ...(o2Billed ? [
        { id: 111, billing_note_id: 11, seq: 1, amount: 68908, paid_amount: o2Paid },
        { id: 112, billing_note_id: 11, seq: 2, amount: 29532, paid_amount: 0 },
      ] : []),
    ],
    production_sets: sets,
    finance_entries: [],
  };
}
const rpcOk = (_fn, args, tables) => {
  // เลียนผล RPC 0129: ย้ายใบเสนอ+บิลไปงานใหม่
  tables.jobs.push({ id: "J2", job_code: "JR2026-723", status: "DEPOSITED" });
  tables.quotations.find((q) => q.id === args.p_quotation_id).job_id = "J2";
  tables.billing_notes.filter((b) => b.quotation_id === args.p_quotation_id).forEach((b) => { b.job_id = "J2"; });
  return { data: { new_job_id: "J2", new_job_after: { job_code: "JR2026-723" }, dry_run: false }, error: null };
};

console.log("═══ ① jobTakenByOtherOrder — งานเป็นของออเดอร์อื่นหรือยัง ═══");
{
  let db = fakeDb(sitaCase({ o2Billed: false }));
  ok("เคสคุณสิตา: ออเดอร์ 1 มัดจำแล้ว → ใบเสนอ 423 = taken", await jobTakenByOtherOrder(db.client, "J1", 423) === "taken");
  ok("มองจากออเดอร์ 1 เอง (ยังไม่มีบิลออเดอร์อื่น) → no", await jobTakenByOtherOrder(db.client, "J1", 422) === "no");

  db = fakeDb(sitaCase({ o1Paid: 0, o2Billed: false, sets: [], jobStatus: "QUOTE_SENT" }));
  ok("ออเดอร์อื่นวางบิลแต่ยังไม่จ่าย + ไม่มีชุดผลิต → no (ยังไม่เริ่มจริง)", await jobTakenByOtherOrder(db.client, "J1", 423) === "no");

  db = fakeDb(sitaCase({ o1Paid: 0, o2Billed: false }));
  ok("ออเดอร์อื่นยังไม่จ่ายงวด 1 แต่ชุดผลิตดึงจากใบนั้นแล้ว → taken", await jobTakenByOtherOrder(db.client, "J1", 423) === "taken");

  db = fakeDb(sitaCase({ o2Billed: false, sets: [{ job_id: "J1", quotation_id: 422 }, { job_id: "J1", quotation_id: 423 }] }));
  ok("ชุดผลิตอ้างใบเสนอนี้ด้วย → unsure (ไม่ย้ายเอง)", await jobTakenByOtherOrder(db.client, "J1", 423) === "unsure");

  const one = { jobs: [{ id: "J9", status: "DEPOSITED" }], billing_notes: [{ id: 1, job_id: "J9", quotation_id: 5, status: "partial" }], billing_installments: [{ id: 1, billing_note_id: 1, seq: 1, amount: 100, paid_amount: 100 }], production_sets: [] };
  db = fakeDb(one);
  ok("งานออเดอร์เดียว (บิลของใบเสนอนี้เอง) → no", await jobTakenByOtherOrder(db.client, "J9", 5) === "no");

  const cancelled = sitaCase({ o2Billed: false });
  cancelled.billing_notes[0].status = "cancelled";
  cancelled.production_sets = [];
  db = fakeDb(cancelled);
  ok("บิลของออเดอร์อื่นถูกยกเลิกแล้ว → no", await jobTakenByOtherOrder(db.client, "J1", 423) === "no");

  const replaced = sitaCase({ o2Billed: false });
  replaced.quotations[0].status = "cancelled";
  db = fakeDb(replaced);
  ok("ใบเสนอของออเดอร์อื่นถูกยกเลิก (ออกใบใหม่มาแทน) แต่บิลยังอยู่ → no (ออเดอร์เดียวกัน ไม่ย้าย)", await jobTakenByOtherOrder(db.client, "J1", 423) === "no");

  db = fakeDb(sitaCase({ o2Billed: false, sets: [{ job_id: "J1", quotation_id: null }] }));
  ok("มีชุดผลิตแต่เป็นชุดเพิ่มมือ (ไม่รู้ว่าของใบไหน) → unsure", await jobTakenByOtherOrder(db.client, "J1", 423) === "unsure");

  db = fakeDb(sitaCase({ o2Billed: false, sets: [{ job_id: "J1", quotation_id: 422 }, { job_id: "J1", quotation_id: null }] }));
  ok("ชุดผลิตของออเดอร์อื่น + ชุดเพิ่มมือ → taken", await jobTakenByOtherOrder(db.client, "J1", 423) === "taken");

  db = fakeDb(sitaCase({ o2Billed: false, sets: [] }));
  ok("ออเดอร์อื่นมัดจำแล้ว ยังไม่มีชุดผลิตเลย → taken", await jobTakenByOtherOrder(db.client, "J1", 423) === "taken");

  db = fakeDb({ finance_entries: [{ id: "f1", job_id: "J1", is_voided: false, billing_installment_id: null }, { id: "f2", job_id: "J2", is_voided: false, billing_installment_id: 5 }, { id: "f3", job_id: "J3", is_voided: true, billing_installment_id: null }] });
  ok("jobHasUnlinkedMoney: มีเงินไม่ผูกงวด → true · ผูกงวดแล้ว/void แล้ว → false", await jobHasUnlinkedMoney(db.client, "J1") === true && await jobHasUnlinkedMoney(db.client, "J2") === false && await jobHasUnlinkedMoney(db.client, "J3") === false);

  const ext = sitaCase({ o2Billed: false });
  ext.billing_notes[0].quotation_id = null; ext.production_sets = [];
  db = fakeDb(ext);
  ok("บิลนอกระบบ (ไม่ผูกใบเสนอ) ไม่นับเป็นออเดอร์อื่น → no", await jobTakenByOtherOrder(db.client, "J1", 423) === "no");
}

console.log("═══ ② promoteJobToProductionIfPending — ค่าที่คืน ═══");
{
  let db = fakeDb({ jobs: [{ id: "A", status: "QUOTE_SENT" }] });
  ok("งานก่อนมัดจำ → promoted + สถานะ DEPOSITED", await promoteJobToProductionIfPending(db.client, "A", "2026-12-09") === "promoted" && db.tables.jobs[0].status === "DEPOSITED" && db.tables.jobs[0].deposit_date === "2026-12-09");
  db = fakeDb({ jobs: [{ id: "A", status: "DEPOSITED" }] });
  ok("งานมัดจำอยู่แล้ว → already (ไม่แตะ)", await promoteJobToProductionIfPending(db.client, "A", "2026-12-09") === "already" && !db.tables.jobs[0].deposit_date);
  db = fakeDb({ jobs: [{ id: "A", status: "CANCELLED" }] });
  ok("งานยกเลิก → none", await promoteJobToProductionIfPending(db.client, "A", "2026-12-09") === "none");
  ok("ไม่มีงาน → none", await promoteJobToProductionIfPending(db.client, null, "2026-12-09") === "none");
}

console.log("═══ ③ splitOrderIfJobTaken — แตกออเดอร์อัตโนมัติ ═══");
{
  let db = fakeDb(sitaCase(), rpcOk);
  let r = await splitOrderIfJobTaken(db.client, 11);
  ok("taken → เรียก RPC แตกออเดอร์ใบเสนอ 423 แบบทำจริง", db.rpcCalls.length === 1 && db.rpcCalls[0].fn === "split_order_to_new_job" && db.rpcCalls[0].args.p_quotation_id === 423 && db.rpcCalls[0].args.p_dry_run === false);
  ok("คืนข้อความบอกงานเดิม+งานใหม่", !!r.notice && r.notice.includes("JR2026-539") && r.notice.includes("JR2026-723") && r.notice.includes("เข้าผลิต"));
  ok("คืนข้อมูล split ไว้ลง audit", r.split?.oldJobId === "J1" && r.split?.newJobId === "J2" && r.split?.quotationId === 423);

  db = fakeDb(sitaCase(), () => ({ data: null, error: { message: "forbidden: เฉพาะแอดมินแตกออเดอร์ได้" } }));
  r = await splitOrderIfJobTaken(db.client, 11);
  ok("ไม่ใช่แอดมิน → ไม่แตก · บอกวิธีแตกมือ", !r.split && !!r.notice && r.notice.includes("ยังไม่เข้าผลิต") && r.notice.includes("ไม่ใช่แอดมิน") && r.notice.includes("แตกออเดอร์"));

  db = fakeDb(sitaCase(), () => ({ data: null, error: { message: "AMBIGUOUS_DEPOSIT: มีรายการรับเงิน" } }));
  r = await splitOrderIfJobTaken(db.client, 11);
  ok("RPC ปฏิเสธ (เงินกำกวม) → ไม่แตก · บอกเหตุผล", !r.split && r.notice.includes("ยังไม่ผูกงวด"));

  db = fakeDb(sitaCase({ sets: [{ job_id: "J1", quotation_id: 422 }, { job_id: "J1", quotation_id: 423 }] }), rpcOk);
  r = await splitOrderIfJobTaken(db.client, 11);
  ok("unsure → ไม่เรียก RPC · แจ้งให้ตรวจ", db.rpcCalls.length === 0 && !r.split && !!r.notice);

  db = fakeDb({ ...sitaCase(), billing_notes: [{ id: 11, job_id: "J1", quotation_id: 423, status: "unpaid" }] }, rpcOk);
  r = await splitOrderIfJobTaken(db.client, 11);
  ok("งานออเดอร์เดียว → ไม่ทำอะไร ไม่มีข้อความ", db.rpcCalls.length === 0 && !r.notice && !r.split);

  db = fakeDb(sitaCase(), () => ({ data: null, error: { message: "Could not find the function public.split_order_to_new_job in the schema cache" } }));
  r = await splitOrderIfJobTaken(db.client, 11);
  ok("ยังไม่มี RPC (ไม่ได้รัน 0129) → ไม่แตก · ยังมีข้อความบอกวิธีแตกมือ", !r.split && !!r.notice && r.notice.includes("ยังไม่เข้าผลิต"));

  db = fakeDb(sitaCase(), () => { throw new Error("boom"); });
  r = await splitOrderIfJobTaken(db.client, 11);
  ok("RPC พังกลางทาง → ไม่ throw (การรับชำระต้องไม่ล้ม)", !r.split);
}

console.log("═══ ④ applyInstallmentPayment — แตกเฉพาะ 'เงินก้อนแรกของงวด 1' ═══");
{
  let db = fakeDb(sitaCase(), rpcOk);
  let r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidAmount: 68908, paidDate: "2026-12-09" });
  ok("เคสคุณสิตา: จ่ายงวด 1 ออเดอร์ 2 → แตกเป็นงานใหม่เอง + มีข้อความ", !r.error && db.rpcCalls.length === 1 && !!r.notice && r.split?.newJobId === "J2");
  ok("เงินถูกบันทึกก่อนแตก (งวด paid + มี finance_entry)", db.tables.billing_installments.find((i) => i.id === 111).paid_amount === 68908 && db.tables.finance_entries.length === 1);

  db = fakeDb(sitaCase({ o2Paid: 30000 }), rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidAmount: 38908, paidDate: "2026-12-09" });
  ok("จ่ายงวด 1 เพิ่ม (เคยจ่ายแล้ว) → ไม่แตกซ้ำ", !r.error && db.rpcCalls.length === 0 && !r.notice);

  db = fakeDb(sitaCase({ o2Paid: 68908 }), rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidDate: "2026-12-09", receiptId: 9 });
  ok("ออกใบเสร็จให้งวด 1 ที่จ่ายไปแล้ว (งานเก่าที่ปน) → ไม่แตก", !r.error && db.rpcCalls.length === 0 && !r.notice);

  db = fakeDb(sitaCase(), rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 112, billingNoteId: "11", paidAmount: 29532, paidDate: "2026-12-09" });
  ok("จ่ายงวด 2 → ไม่เกี่ยว ไม่แตก", !r.error && db.rpcCalls.length === 0 && !r.notice);

  // นักบัญชี HIGH: มัดจำออเดอร์ 1 ลงมือไว้ (auto · ยังไม่ผูกงวด) · บิลออเดอร์ 1 ยังไม่บันทึกงวด 1 · ชุดผลิตเป็นของออเดอร์ 1
  const manualDep = sitaCase({ o1Paid: 0 });
  manualDep.finance_entries = [{ id: "dep1", job_id: "J1", type: "DEPOSIT", is_auto_created: true, is_voided: false, billing_installment_id: null, amount: 26964 }];
  db = fakeDb(manualDep, rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidAmount: 68908, paidDate: "2026-12-09" });
  {
    const dep = db.tables.finance_entries.find((x) => x.id === "dep1");
    const mine = db.tables.finance_entries.filter((x) => String(x.billing_installment_id) === "111");
    ok("มัดจำของออเดอร์อื่นค้างบนงาน → ไม่ถามยืนยัน ไม่บล็อก", !r.error && !r.needsConfirm);
    ok("มัดจำออเดอร์อื่นไม่ถูกแตะ (ยอด 26,964 เท่าเดิม · ยังไม่ผูกงวด)", dep.amount === 26964 && dep.billing_installment_id == null);
    ok("เงินออเดอร์นี้ลงเป็นรายการใหม่ของงวดตัวเอง 68,908", mine.length === 1 && mine[0].amount === 68908 && mine[0].job_id === "J1");
    ok("มีเงินไม่ผูกงวดค้าง → ไม่แตกเอง (ไม่เรียก RPC) · มีข้อความบอก", db.rpcCalls.length === 0 && !r.split && !!r.notice && r.notice.includes("ยังไม่ผูกงวด"));
  }

  // ต่อจากเคสบน (ระบบไม่ยอมแตกงาน · มัดจำออเดอร์อื่นยังค้างไม่ผูกงวด) → ออกใบเสร็จ / รับเพิ่ม ต้องไม่โดน guard มัดจำบล็อก
  r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidDate: "2026-12-10", receiptId: 9 });
  {
    const dep = db.tables.finance_entries.find((x) => x.id === "dep1");
    const mine = db.tables.finance_entries.filter((x) => String(x.billing_installment_id) === "111");
    ok("ออกใบเสร็จหลังระบบไม่ยอมแตกงาน → ผ่าน ไม่ถามยืนยัน", !r.error && !r.needsConfirm);
    ok("ใบเสร็จผูกกับรายการเงินของงวดนี้เอง · มัดจำออเดอร์อื่นยังไม่ถูกแตะ", mine.length === 1 && mine[0].receipt_id === 9 && mine[0].amount === 68908 && dep.amount === 26964 && dep.billing_installment_id == null && dep.receipt_id == null);
    ok("ออกใบเสร็จไม่ทำให้แตกงาน", db.rpcCalls.length === 0);
  }
  const partial = sitaCase({ o1Paid: 0 });
  partial.finance_entries = [{ id: "dep1", job_id: "J1", type: "DEPOSIT", is_auto_created: true, is_voided: false, billing_installment_id: null, amount: 26964 }];
  db = fakeDb(partial, rpcOk);
  await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidAmount: 30000, paidDate: "2026-12-09" });
  r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidAmount: 38908, paidDate: "2026-12-10" });
  {
    const dep = db.tables.finance_entries.find((x) => x.id === "dep1");
    const mine = db.tables.finance_entries.filter((x) => String(x.billing_installment_id) === "111");
    ok("รับงวด 1 ก้อนที่สอง (งานปน · มัดจำอื่นค้าง) → ไม่ถามยืนยัน ยอดสะสม 68,908 · มัดจำอื่นเท่าเดิม", !r.error && !r.needsConfirm && mine.length === 1 && mine[0].amount === 68908 && dep.amount === 26964 && dep.billing_installment_id == null);
  }

  const pre = sitaCase();
  pre.finance_entries = [{ id: "old", job_id: "J1", type: "DEPOSIT", is_auto_created: false, is_voided: false, billing_installment_id: 111, amount: 68908 }];
  db = fakeDb(pre, rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 111, billingNoteId: "11", paidAmount: 68908, paidDate: "2026-12-09" });
  ok("งวดนี้เคยมีรายการเงินผูกอยู่แล้ว (ยอดงวดยัง 0) → ไม่แตก", !r.error && db.rpcCalls.length === 0 && !r.split);

  // งานออเดอร์เดียวที่ลงมัดจำมือไว้ก่อน (token) → ทางเดิมต้องไม่เปลี่ยน: ผูกมัดจำเดิมเข้างวด 1 ไม่ลงซ้ำ
  const tok = { jobs: [{ id: "T2", job_code: "JR2026-802", status: "DEPOSITED" }], billing_notes: [{ id: 40, job_id: "T2", quotation_id: 700, status: "unpaid", total: 1000 }], billing_installments: [{ id: 401, billing_note_id: 40, seq: 1, amount: 500, paid_amount: 0 }], production_sets: [], finance_entries: [{ id: "tk", job_id: "T2", type: "DEPOSIT", is_auto_created: true, is_voided: false, billing_installment_id: null, amount: 500 }] };
  db = fakeDb(tok, rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 401, billingNoteId: "40", paidAmount: 500, paidDate: "2026-12-09" });
  ok("งานออเดอร์เดียว + มัดจำมือ → ผูกมัดจำเดิมเข้างวด (ไม่ลงเงินซ้ำ) เหมือนเดิม", !r.error && db.tables.finance_entries.length === 1 && String(db.tables.finance_entries[0].billing_installment_id) === "401" && db.rpcCalls.length === 0);

  const normal = { jobs: [{ id: "N1", job_code: "JR2026-800", status: "QUOTE_SENT" }], billing_notes: [{ id: 20, job_id: "N1", quotation_id: 500, status: "unpaid", total: 1000 }], billing_installments: [{ id: 201, billing_note_id: 20, seq: 1, amount: 500, paid_amount: 0 }], production_sets: [], finance_entries: [] };
  db = fakeDb(normal, rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 201, billingNoteId: "20", paidAmount: 500, paidDate: "2026-12-09" });
  ok("งานปกติ (ออเดอร์เดียว ก่อนมัดจำ) → ดันเข้าผลิตทางเดิม ไม่เรียก RPC", !r.error && db.rpcCalls.length === 0 && db.tables.jobs[0].status === "DEPOSITED" && !r.notice);

  const token = { jobs: [{ id: "T1", job_code: "JR2026-801", status: "DEPOSITED" }], billing_notes: [{ id: 30, job_id: "T1", quotation_id: 600, status: "unpaid", total: 1000 }], billing_installments: [{ id: 301, billing_note_id: 30, seq: 1, amount: 500, paid_amount: 0 }], production_sets: [], finance_entries: [] };
  db = fakeDb(token, rpcOk);
  r = await applyInstallmentPayment(db.client, { installmentId: 301, billingNoteId: "30", paidAmount: 500, paidDate: "2026-12-09" });
  ok("งานลงมัดจำมือไว้ก่อนแล้วค่อยวางบิล (ออเดอร์เดียว) → ไม่แตก", !r.error && db.rpcCalls.length === 0 && !r.notice);
}

console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail ? 1 : 0);
