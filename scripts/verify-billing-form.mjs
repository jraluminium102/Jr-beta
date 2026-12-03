// verify-billing-form.mjs — ด่านกัน "นามออกบิล บุคคลธรรมดา / นิติบุคคล ทับกัน" ในทะเบียนลูกค้า
// รัน:  node scripts/verify-billing-form.mjs
// ─────────────────────────────────────────────────────────────────────────────
// เจ้าของ 3 ธ.ค.69: "ทะเบียนลูกค้าที่กรอก นิติบุคคล / บุคคลธรรมดา ต้องแยกข้อมูลกันได้ ไม่รวมกัน"
//   เคสจริงในรูป: เปิดแก้ "คุณนัท" (บุคคล) → กดนิติบุคคล → พิมพ์ชื่อบริษัท → บันทึก = นามคุณนัทถูกทับ
//   ต้องได้: นามบริษัทเป็นแถวใหม่ · นามคุณนัทไม่ถูกส่งแก้อะไรเลย
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  openDrafts, planSave, isDirty, canMoveKind, moveKind, copyContactFrom, blankDraft, bodyOf, draftOf,
} from "../src/lib/customers/billing-form.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8").replace(/\r\n/g, "\n");
let pass = 0, fail = 0;
const ok = (label, cond, got = "") => { cond ? pass++ : fail++; console.log(`  ${cond ? "✅" : "❌"} ${label}${cond || got === "" ? "" : `  (${typeof got === "string" ? got : JSON.stringify(got)})`}`); };

const NAT = { id: 11, kind: "INDIVIDUAL", bill_name: "คุณนัท", tax_id: "", branch: "สำนักงานใหญ่", postal_code: "10240", address: "เลขที่ 195/5 ถนนราษฎร์พัฒนา", ship_address: "", contact_person: "", phone: "088-641-6656", is_default: true };
const CO = { id: 12, kind: "COMPANY", bill_name: "บริษัท เอพิล อาร์คิเทคส์ จำกัด", tax_id: "0105562077662", branch: "สำนักงานใหญ่", postal_code: "10240", address: "ที่อยู่บริษัท", ship_address: "", contact_person: "", phone: "", is_default: false };
const CID = 7;

console.log("═══ ① เคสในรูป: แก้นามบุคคล แล้วกดแท็บนิติบุคคล ═══");
{
  const rows = [NAT];
  const o = openDrafts(rows, NAT);
  ok("เปิดที่แท็บบุคคลธรรมดา พร้อมข้อมูลคุณนัท", o.tab === "INDIVIDUAL" && o.drafts.INDIVIDUAL.id === 11 && o.drafts.INDIVIDUAL.bill_name === "คุณนัท");
  ok("แท็บนิติบุคคล = ช่องว่างทั้งหมด (ชื่อ/ที่อยู่/เบอร์ของคุณนัทไม่ตามมา)", !o.drafts.COMPANY.id && o.drafts.COMPANY.bill_name === "" && o.drafts.COMPANY.address === "" && o.drafts.COMPANY.phone === "" && o.drafts.COMPANY.postal_code === "", o.drafts.COMPANY);
  const d = { ...o.drafts, COMPANY: { ...o.drafts.COMPANY, bill_name: "บริษัท เอพิล อาร์คิเทคส์ จำกัด", tax_id: "0105562077662", address: "เลขที่ 195/5" } };
  const p = planSave(d, rows, "COMPANY", CID);
  ok("บันทึก = เพิ่มนามบริษัท 1 แถวใหม่ (POST) เท่านั้น", !p.error && p.ops.length === 1 && p.ops[0].method === "POST" && p.ops[0].body.kind === "COMPANY" && p.ops[0].body.customer_id === CID, p);
  ok("ไม่มีคำสั่งแก้นามคุณนัทเลย", !p.ops.some((x) => x.url.endsWith("/11")));
  ok("ไม่ส่ง is_default (เพิ่ม/แก้ข้อมูลต้องไม่สลับนามหลัก)", p.ops.every((x) => !("is_default" in x.body)));
}

console.log("═══ ② ลูกค้ามีครบ 2 ประเภท ═══");
{
  const rows = [NAT, CO];
  const o = openDrafts(rows, NAT);
  ok("อีกแท็บโหลดนามบริษัทเดิมมาให้ (ไม่ใช่ช่องว่าง)", o.drafts.COMPANY.id === 12 && o.drafts.COMPANY.bill_name === CO.bill_name);
  ok("ยังไม่แก้อะไร = ไม่มีอะไรต้องบันทึก", !isDirty(o.drafts.INDIVIDUAL, rows) && !isDirty(o.drafts.COMPANY, rows) && planSave(o.drafts, rows, "INDIVIDUAL", CID).ops.length === 0 && !planSave(o.drafts, rows, "INDIVIDUAL", CID).error);
  const d1 = { ...o.drafts, COMPANY: { ...o.drafts.COMPANY, address: "ที่อยู่บริษัทใหม่" } };
  const p1 = planSave(d1, rows, "COMPANY", CID);
  ok("แก้ที่อยู่บริษัท = ส่งแก้เฉพาะแถวบริษัท", p1.ops.length === 1 && p1.ops[0].method === "PATCH" && p1.ops[0].url === "/api/billing-profiles/12" && p1.ops[0].body.address === "ที่อยู่บริษัทใหม่", p1);
  ok("…และประเภทของแถวบริษัทยังเป็นนิติบุคคล", p1.ops[0].body.kind === "COMPANY");
  const d2 = { INDIVIDUAL: { ...o.drafts.INDIVIDUAL, phone: "02-000-0000" }, COMPANY: { ...o.drafts.COMPANY, tax_id: "0105500000000" } };
  const p2 = planSave(d2, rows, "COMPANY", CID);
  ok("แก้ทั้ง 2 แท็บ = ส่ง 2 คำสั่ง คนละแถว ข้อมูลไม่ข้ามกัน", p2.ops.length === 2 && p2.ops[0].url.endsWith("/12") && p2.ops[1].url.endsWith("/11") && p2.ops[1].body.kind === "INDIVIDUAL" && p2.ops[1].body.tax_id === "" && p2.ops[0].body.phone === "", p2);
  const o2 = openDrafts([NAT, CO, { ...CO, id: 13, bill_name: "บริษัท สอง จำกัด" }], { ...CO, id: 13, bill_name: "บริษัท สอง จำกัด" });
  ok("กดดินสอนามบริษัทตัวที่ 2 = แก้ตัวที่กด ไม่ใช่ตัวแรก", o2.tab === "COMPANY" && o2.drafts.COMPANY.id === 13 && o2.drafts.INDIVIDUAL.id === 11);
}

console.log("═══ ③ กด \"เพิ่มนาม\" ═══");
{
  const o = openDrafts([NAT], null);
  ok("มีนามบุคคลแล้ว ยังไม่มีบริษัท → เปิดแท็บนิติบุคคล", o.tab === "COMPANY" && !o.drafts.COMPANY.id && !o.drafts.INDIVIDUAL.id);
  ok("ยังไม่มีนามเลย → เปิดแท็บบุคคลธรรมดา", openDrafts([], null).tab === "INDIVIDUAL");
  const p0 = planSave(o.drafts, [NAT], "COMPANY", CID);
  ok("กดบันทึกทั้งที่ยังไม่กรอก = เตือนให้ใส่ชื่อ ไม่ส่งอะไร", !!p0.error && p0.ops.length === 0);
  const d = { ...o.drafts, INDIVIDUAL: { ...o.drafts.INDIVIDUAL, address: "กรอกที่อยู่ แต่ลืมชื่อ" }, COMPANY: { ...o.drafts.COMPANY, bill_name: "บริษัท ก จำกัด" } };
  const p = planSave(d, [NAT], "COMPANY", CID);
  ok("อีกแท็บกรอกค้างแต่ไม่มีชื่อ = เตือน + พากลับไปแท็บนั้น (ไม่ทิ้งข้อมูลเงียบ ๆ)", !!p.error && p.errorTab === "INDIVIDUAL" && p.ops.length === 0, p);
  const dupD = { ...o.drafts, INDIVIDUAL: { ...draftOf(NAT), id: undefined } };
  const pd = planSave(dupD, [NAT], "INDIVIDUAL", CID);
  ok("เพิ่มนามที่เหมือนของเดิมทุกช่อง (กดซ้ำ/เน็ตหลุด) = ไม่สร้างแถวซ้ำ", !!pd.error && pd.ops.length === 0, pd);
  const diffAddr = { ...o.drafts, INDIVIDUAL: { ...draftOf(NAT), id: undefined, address: "บ้านอีกหลัง" } };
  ok("ชื่อเดิมแต่ที่อยู่ต่าง = เพิ่มได้ (คนเดียวออกบิล 2 ที่อยู่)", planSave(diffAddr, [NAT], "INDIVIDUAL", CID).ops.length === 1);
}

console.log("═══ ④ ตัวช่วยที่ต้องกดเอง ═══");
{
  const rows = [NAT];
  const o = openDrafts(rows, NAT);
  ok("นามกรอกผิดประเภท: ย้ายทั้งชุดได้เมื่ออีกแท็บว่าง", canMoveKind(o.drafts, rows, "INDIVIDUAL"));
  const m = moveKind(o.drafts, "INDIVIDUAL");
  const pm = planSave(m.drafts, rows, m.tab, CID);
  ok("ย้ายแล้วบันทึก = แก้แถวเดิม (id เดิม) เป็นนิติบุคคล ไม่ได้สร้างแถวใหม่", m.tab === "COMPANY" && pm.ops.length === 1 && pm.ops[0].method === "PATCH" && pm.ops[0].url.endsWith("/11") && pm.ops[0].body.kind === "COMPANY" && pm.ops[0].body.bill_name === "คุณนัท", pm);
  const back = moveKind(m.drafts, "COMPANY");
  ok("ย้ายกลับ = เหมือนไม่ได้แก้", !isDirty(back.drafts.INDIVIDUAL, rows) && planSave(back.drafts, rows, "INDIVIDUAL", CID).ops.length === 0);
  ok("อีกแท็บมีนามอยู่แล้ว/กรอกค้าง = ย้ายไม่ได้ (กันทับ)", !canMoveKind(openDrafts([NAT, CO], NAT).drafts, [NAT, CO], "INDIVIDUAL") && !canMoveKind({ ...o.drafts, COMPANY: { ...o.drafts.COMPANY, bill_name: "x" } }, rows, "INDIVIDUAL"));
  const c = copyContactFrom({ ...blankDraft("COMPANY"), bill_name: "บริษัท ก", tax_id: "123" }, draftOf(NAT));
  ok("ปุ่มใช้ที่อยู่/เบอร์เดียวกัน: ได้ที่อยู่ ไปรษณีย์ เบอร์ · ชื่อ/เลขภาษีไม่ถูกแตะ", c.address === NAT.address && c.postal_code === "10240" && c.phone === NAT.phone && c.bill_name === "บริษัท ก" && c.tax_id === "123" && c.kind === "COMPANY");
  ok("บุคคลธรรมดาไม่ส่งรหัสสาขาค้าง", bodyOf({ ...blankDraft("INDIVIDUAL"), bill_name: "ก", branch: "สาขาที่ 00001" }).branch === "สำนักงานใหญ่");
  ok("ล้างชื่อของนามเดิมแล้วบันทึก = ไม่ให้ผ่าน", !!planSave({ ...o.drafts, INDIVIDUAL: { ...o.drafts.INDIVIDUAL, bill_name: "  " } }, rows, "INDIVIDUAL", CID).error);
}

console.log("═══ ⑤ หน้าจอใช้ตรรกะชุดนี้จริง ═══");
{
  const ui = read("src/components/customers/BillingProfiles.tsx");
  ok("ฟอร์มนามออกบิลเรียก planSave / openDrafts", /planSave\(drafts, rows, tab, customerId\)/.test(ui) && /openDrafts\(rows, target\)/.test(ui));
  ok("ปุ่มแท็บ = สลับแท็บเท่านั้น ไม่เปลี่ยนประเภทของข้อมูลที่กรอกอยู่", /onClick=\{\(\) => \{ setTab\(k\); setErr\(""\); \}\}/.test(ui) && !/setForm\(\{ \.\.\.form, kind: k \}\)/.test(ui));
  ok("เปลี่ยนลูกค้าระหว่างฟอร์มเปิด = ปิดฟอร์ม", /useEffect\(\(\) => \{ setDrafts\(null\); setErr\(""\); \}, \[customerId\]\)/.test(ui));
  ok("บันทึกไม่ผ่านกลางทาง: จำ id ของแท็บที่ผ่านแล้ว (กดซ้ำไม่สร้างซ้ำ)", /cur = \{ \.\.\.cur, \[op\.kind\]: draftOf\(row\) \}/.test(ui));
  const cc = read("src/app/(app)/customers/CustomersClient.tsx");
  ok("เพิ่มลูกค้าใหม่: ชื่อแยกช่องตามประเภท", /names: \{ INDIVIDUAL: string; COMPANY: string \}/.test(cc) && /value=\{billing\.names\[billing\.kind\]\}/.test(cc) && !/billing\.bill_name/.test(cc));
  ok("เพิ่มลูกค้าใหม่: กรอก 2 แท็บ = บอกก่อนว่าจะได้ 2 นาม", /จะบันทึกเป็น 2 นามแยกกัน/.test(cc));
  ok("เพิ่มลูกค้าใหม่: กรอกชื่อแท็บเดียว = นามหลักเป็นแท็บที่มีชื่อ ไม่ขึ้นกับแท็บที่เปิดค้าง", /function billingMainKind/.test(cc) && /const mainKind = billingMainKind\(billing\)/.test(cc) && /kind: mainKind,/.test(cc));
  ok("เพิ่มลูกค้าใหม่: นามออกบิลลงไม่ครบ = แจ้ง ไม่เงียบ", /if \(!billOk\) window\.alert/.test(cc));
  // ── กันข้อมูลข้ามลูกค้า (ผู้ตรวจเจอ 3 ธ.ค.69) ──
  ok("เปลี่ยนลูกค้า = ฟอร์มนามออกบิลเริ่มใหม่ทั้งตัว (key ตามลูกค้า)", /<BillingProfiles key=\{sel\.id\} customerId=\{sel\.id\}/.test(cc));
  ok("คำตอบที่มาช้าของลูกค้าคนก่อน ไม่ถูกเขียนลงจอ", /if \(alive\.current && seq === loadSeq\.current\) setRows/.test(ui) && /if \(!alive\.current\) return;/.test(ui));
  const p = planSave({ INDIVIDUAL: { ...draftOf(NAT), phone: "1" }, COMPANY: blankDraft("COMPANY") }, [NAT], "INDIVIDUAL", CID);
  const api = read("src/app/api/billing-profiles/[id]/route.ts");
  ok("แก้นามเดิมแนบรหัสลูกค้า + เซิร์ฟเวอร์ไม่ยอมถ้าไม่ใช่นามของลูกค้าคนนั้น", p.ops[0].body.customer_id === CID && /Number\(body\.customer_id\) !== Number\(\(cur as \{ customer_id: number \}\)\.customer_id\)/.test(api));
  ok("บันทึกสำเร็จ = รายการอัปเดตทันที (กันเพิ่มซ้ำระหว่างรอโหลด)", /setRows\(savedRows\); setDrafts\(null\); load\(\);/.test(ui));
  ok("ฟอร์มเปิดอยู่ = ซ่อนปุ่ม ดินสอ/ลบ/ตั้งหลัก ของรายการ", /\{canWrite && !drafts && \(\s*<div className="flex items-center gap-1 shrink-0">/.test(ui));
}

console.log(`\n═══ สรุป: ✅ ${pass} ผ่าน · ❌ ${fail} ไม่ผ่าน ═══`);
process.exit(fail === 0 ? 0 : 1);
