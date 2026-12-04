// verify-photo-queue.mjs — ทดสอบคิวถ่ายผลงาน (ไม่ต่อฐานข้อมูล/เน็ต)
//   รัน: node scripts/verify-photo-queue.mjs
//   ครอบคลุม: วางข้อความลูกค้า → เติมช่อง (ตัวอย่างจริงของเจ้าของ 4 ธ.ค.69) · สถานะ รอคอนเฟิม/คอนเฟิม ↔ ค่าที่เก็บ
//             ค่าที่ส่งตอนบันทึก (ไม่แตะสถานะถ้าไม่ได้เปลี่ยน) · จิ้มผูกงานหลังวาง = ไม่ทับข้อมูลที่วาง · ข้อความก๊อปส่งไลน์ · ประวัติ
//   วิธี: แปลง .ts → .mjs ชั่วคราว (typescript.transpileModule) เหมือน verify-lead-source.mjs
//   ⚠ แก้ src/lib/photo-queue.ts หรือ src/lib/queue-paste.ts ต้องรันไฟล์นี้
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vpq-"));
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const transpile = (src) =>
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const emit = (name, rel) =>
  fs.writeFileSync(path.join(tmp, name + ".mjs"), transpile(read(rel)).replace(/from "\.\/([\w-]+)"/g, 'from "./$1.mjs"'));
emit("queue", "src/lib/queue.ts");
emit("phone", "src/lib/phone.ts");
emit("queue-paste", "src/lib/queue-paste.ts");
emit("photo-queue", "src/lib/photo-queue.ts");
const P = await import(pathToFileURL(path.join(tmp, "photo-queue.mjs")).href);

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { pass++; } else { fail++; console.log(`✗ ${name}\n    ได้    ${a}\n    ควรเป็น ${b}`); }
};
const ok = (name, cond) => eq(name, !!cond, true);

// ── ① วางข้อความ: ตัวอย่างจริงของเจ้าของ (ชื่อ+เบอร์บรรทัดแรก · ชื่อร้าน+ที่อยู่บรรทัดเดียว · บรรทัดว่าง · ลิงก์แผนที่) ──
const OWNER = [
  "คุณศิรินาถ กิจสกุล 089-053-4340",
  "ร้าน MALILA ซักอบรีด&คาเฟ่ เลขที่ 111 39 ตำบล บางขะแยง อำเภอเมืองปทุมธานี ปทุมธานี 12000",
  "",
  "https://maps.app.goo.gl/5caVf4mHqVVJEiGb8",
].join("\n");
{
  const p = P.photoPaste(OWNER);
  eq("① ชื่อ", p.fields.customer_name, "คุณศิรินาถ กิจสกุล");
  eq("① เบอร์ (ใส่ขีดให้)", p.fields.tel, "089-053-4340");
  eq("① ที่อยู่ (ชื่อร้านอยู่ด้วย คนไปถ่ายหาเจอ)", p.fields.address, "ร้าน MALILA ซักอบรีด&คาเฟ่ เลขที่ 111 39 ตำบล บางขะแยง อำเภอเมืองปทุมธานี ปทุมธานี 12000");
  eq("① ลิงก์แผนที่", p.fields.location_url, "https://maps.app.goo.gl/5caVf4mHqVVJEiGb8");
  eq("① บอกว่าเติมอะไรให้", p.got, ["ชื่อ", "เบอร์", "ที่อยู่", "ลิงก์แผนที่"]);
  eq("① คำเช็คในระบบ: เบอร์ (มีขีด — ตัวค้นงานขยายเป็นเลขล้วนเอง) ก่อน แล้วชื่อไม่มีคำนำหน้า", p.searchKeys, [{ q: "089-053-4340", by: "tel" }, { q: "ศิรินาถ", by: "name" }]);
}
// วางแบบ Windows (\r\n) / เบอร์ไม่มีขีด / ลำดับสลับ
{
  const p = P.photoPaste("https://maps.app.goo.gl/abc\r\n99/1 หมู่บ้านสุขใจ ซอย 5 เขตบางนา กรุงเทพ 10260\r\nพี่ต้น 0812345678");
  eq("② ชื่อ (ตัดเบอร์ออก)", p.fields.customer_name, "พี่ต้น");
  eq("② เบอร์", p.fields.tel, "081-234-5678");
  eq("② ที่อยู่", p.fields.address, "99/1 หมู่บ้านสุขใจ ซอย 5 เขตบางนา กรุงเทพ 10260");
  eq("② ลิงก์", p.fields.location_url, "https://maps.app.goo.gl/abc");
  eq("② คำเช็ค", p.searchKeys, [{ q: "081-234-5678", by: "tel" }, { q: "ต้น", by: "name" }]);
}
// มีแค่บางช่อง → ช่องที่อ่านไม่ออกต้องไม่มี key (ฟอร์มคงค่าที่กรอกไว้ ไม่โดนล้าง)
{
  const p = P.photoPaste("คุณเอ 02-123-4567");
  eq("③ ชื่อ", p.fields.customer_name, "คุณเอ");
  eq("③ เบอร์บ้าน 9 หลัก", p.fields.tel, "02-123-4567");
  ok("③ ไม่มีที่อยู่ = ไม่มี key", !("address" in p.fields));
  ok("③ ไม่มีลิงก์ = ไม่มี key", !("location_url" in p.fields));
  eq("③ got", p.got, ["ชื่อ", "เบอร์"]);
  const form = { customer_name: "เดิม", tel: "", address: "ที่อยู่เดิม", location_url: "ลิงก์เดิม" };
  eq("③ เติมทับเฉพาะช่องที่อ่านออก", { ...form, ...p.fields }, { customer_name: "คุณเอ", tel: "02-123-4567", address: "ที่อยู่เดิม", location_url: "ลิงก์เดิม" });
}
// ไม่มีเบอร์ → เช็คในระบบด้วยชื่ออย่างเดียว · ชื่อ 1 ตัวอักษร ไม่เอาไปค้น (เจอมั่ว)
eq("④ ไม่มีเบอร์", P.photoPaste("K.Avinash\nตำบลกะทู้ อำเภอกะทู้ ภูเก็ต 83120").searchKeys, [{ q: "Avinash", by: "name" }]);
eq("④ ชื่อสั้นเกิน ไม่เอาไปค้น", [P.photoPaste("คุณ ก").searchKeys, P.photoPaste("คุณเอ").searchKeys], [[], []]);
eq("④ ชื่อขึ้นต้น K ไม่โดนตัดตัวแรก", P.photoPaste("Kanya Smith").searchKeys, [{ q: "Kanya", by: "name" }]);
// ชื่อร้าน: ห้ามเอาคำว่า "ร้าน/บริษัท" ไปค้น (ตรงกับทุกร้านในระบบ)
eq("④ ร้าน → ค้นด้วยชื่อร้าน", P.photoPaste("ร้าน MALILA ซักอบรีด&คาเฟ่ 089-053-4340").searchKeys, [{ q: "089-053-4340", by: "tel" }, { q: "MALILA", by: "name" }]);
eq("④ บริษัท", P.photoPaste("บริษัท สยามกลาส จำกัด").searchKeys, [{ q: "สยามกลาส", by: "name" }]);
eq("④ คุณ + ร้าน ซ้อนกัน", P.photoPaste("คุณ ร้าน กาแฟดี").searchKeys, [{ q: "กาแฟดี", by: "name" }]);
// ตัวค้นงานต้องขยายเบอร์มีขีด → เลขล้วนเอง (ถ้าโค้ดส่วนนี้หาย คำเช็คต้องส่ง 2 แบบ)
ok("④ ตัวค้นงานค้นเบอร์ทั้งมีขีดและเลขล้วน", /qDigits && qDigits !== q/.test(read("src/app/api/jobs/search/route.ts")));
// ป้าย "โทร / เบอร์ / ชื่อ" ที่ติดมากับชื่อ (ตัวแกะข้อความร่วมกับคิวประเมิน)
eq("④ ชื่อ + โทร", P.photoPaste("คุณสมชาย ใจดี โทร 081-234-5678").fields, { customer_name: "คุณสมชาย ใจดี", tel: "081-234-5678" });
eq("④ ชื่อ + เบอร์โทร:", P.photoPaste("คุณสมชาย ใจดี เบอร์โทร: 0812345678").fields.customer_name, "คุณสมชาย ใจดี");
eq("④ ชื่อ / โทร คนละบรรทัด", P.photoPaste(["ชื่อ สมชาย ใจดี", "โทร: 081-234-5678"].join("\n")).fields, { customer_name: "สมชาย ใจดี", tel: "081-234-5678" });
eq("④ ชื่อ: ติดกัน", P.photoPaste(["ชื่อ:สมชาย", "Tel. 0812345678"].join("\n")).fields, { customer_name: "สมชาย", tel: "081-234-5678" });
eq("④ มีแต่เบอร์ ไม่มีชื่อ = ไม่เดาชื่อ", P.photoPaste("โทร 081-234-5678").fields, { tel: "081-234-5678" });
eq("④ ชื่อที่มีคำว่าโทรอยู่กลางคำ ไม่โดนตัด", P.photoPaste("คุณโทรทัศน์ 081-234-5678").fields.customer_name, "คุณโทรทัศน์");
// วางว่าง / อ่านไม่ออก
eq("⑤ ว่าง", P.photoPaste(""), { fields: {}, got: [], searchKeys: [] });
eq("⑤ ช่องว่างล้วน", P.photoPaste("  \n \n").got, []);
eq("⑤ null", P.photoPaste(null).got, []);

// ── ⑥ สถานะ รอคอนเฟิม / คอนเฟิม ↔ ค่าที่เก็บ (ช่อง status เดิม ไม่มี migration) ──
eq("⑥ ป้าย", [P.PHOTO_CONFIRM_LABEL.WAIT, P.PHOTO_CONFIRM_LABEL.OK], ["รอคอนเฟิม", "คอนเฟิม"]);
eq("⑥ ค่าที่เก็บ", [P.PHOTO_CONFIRM_STATUS.WAIT, P.PHOTO_CONFIRM_STATUS.OK], ["PROPOSED", "CONFIRMED"]);
eq("⑥ ลำดับตัวเลือก", P.PHOTO_CONFIRMS, ["WAIT", "OK"]);
eq("⑥ อ่านกลับ", ["PROPOSED", "PENDING", "CONFIRMED", "DONE", "CANCELLED", null, undefined, ""].map(P.photoConfirmOf),
  ["WAIT", "WAIT", "OK", null, null, null, null, null]);
// ค่า status ต้องอยู่ในชุดที่ API/ฐานข้อมูลรับ
{
  const api = read("src/app/api/queue/route.ts") + read("src/app/api/queue/[id]/route.ts");
  for (const v of Object.values(P.PHOTO_CONFIRM_STATUS)) ok(`⑥ API รับ ${v}`, api.includes(`"${v}"`));
  ok("⑥ enum ฐานข้อมูลมี PROPOSED", /queue_status_t as enum \([^)]*'PROPOSED'/.test(read("supabase/migrations/0010_queue.sql")));
  // เลยวันแล้วระบบปิดให้ทั้งรอคอนเฟิมและคอนเฟิม
  ok("⑥ ตัวปิดคิวเลยวันครอบ PROPOSED + CONFIRMED", /status in \('PENDING','PROPOSED','CONFIRMED'\)/.test(read("supabase/migrations/0173_auto_complete_other_queue.sql")));
}

// ── ⑦ ค่าที่ส่งตอนบันทึก ──
eq("⑦ คิวใหม่ รอคอนเฟิม", P.photoStatusToSave(null, "WAIT", false), "PROPOSED");
eq("⑦ คิวใหม่ คอนเฟิม", P.photoStatusToSave(null, "OK", false), "CONFIRMED");
eq("⑦ คิวใหม่ (undefined)", P.photoStatusToSave(undefined, "WAIT", false), "PROPOSED");
eq("⑦ ไม่เปลี่ยน = ไม่ส่ง (คอนเฟิม)", P.photoStatusToSave("CONFIRMED", "OK", false), undefined);
eq("⑦ ไม่เปลี่ยน = ไม่ส่ง (รอ)", P.photoStatusToSave("PROPOSED", "WAIT", false), undefined);
eq("⑦ PENDING ที่เลือกรอ = ไม่แตะ", P.photoStatusToSave("PENDING", "WAIT", false), undefined);
eq("⑦ รอ → คอนเฟิม", P.photoStatusToSave("PROPOSED", "OK", false), "CONFIRMED");
eq("⑦ คอนเฟิม → รอ", P.photoStatusToSave("CONFIRMED", "WAIT", false), "PROPOSED");
eq("⑦ ปิดแล้ว ไม่เลื่อนวัน = ไม่แตะ", P.photoStatusToSave("DONE", "WAIT", false), undefined);
eq("⑦ ปิดแล้ว เลื่อนวันไปข้างหน้า = เปิดกลับตามที่เลือก", [P.photoStatusToSave("DONE", "OK", true), P.photoStatusToSave("DONE", "WAIT", true)], ["CONFIRMED", "PROPOSED"]);
eq("⑦ ยกเลิกแล้ว = ไม่แตะ แม้เลื่อนวัน", P.photoStatusToSave("CANCELLED", "OK", true), undefined);

// ── ⑧ จิ้มผูกงานในระบบ: วางไว้ก่อน = ไม่ทับ · ไม่ได้วาง = ใช้ของงาน ──
eq("⑧ วางไว้ → ยึดที่วาง", P.photoPickValue("ที่อยู่ใหม่", "ที่อยู่เดิมในระบบ"), "ที่อยู่ใหม่");
eq("⑧ ช่องที่วางว่าง → เติมจากงาน", P.photoPickValue("", "ที่อยู่เดิมในระบบ"), "ที่อยู่เดิมในระบบ");
eq("⑧ ช่องว่างล้วน = ว่าง", P.photoPickValue("   ", "A"), "A");
eq("⑧ งานไม่มีข้อมูล → ค่าสำรอง", P.photoPickValue("", null, "ค่าเดิมในฟอร์ม"), "ค่าเดิมในฟอร์ม");
eq("⑧ ไม่มีอะไรเลย", P.photoPickValue(null, undefined), "");

// ── ⑨ ป้าย/ประวัติ/ข้อความก๊อป ──
const T = "2026-12-04";
eq("⑨ ป้ายคิวข้างหน้า", [
  P.photoStateLabel({ status: "PROPOSED", queue_date: "2026-12-10" }, T),
  P.photoStateLabel({ status: "CONFIRMED", queue_date: "2026-12-10" }, T),
  P.photoStateLabel({ status: "DONE", queue_date: "2026-12-10" }, T),
], ["รอคอนเฟิม", "คอนเฟิม", "ถ่ายแล้ว"]);
eq("⑨ วันนี้ยังไม่ถือว่าถ่ายแล้ว", P.photoStateLabel({ status: "PROPOSED", queue_date: T }, T), "รอคอนเฟิม");
eq("⑨ เลยวันแล้ว = ถ่ายแล้ว (ระบบปิดให้)", P.photoStateLabel({ status: "PROPOSED", queue_date: "2026-12-01" }, T), "ถ่ายแล้ว");
eq("⑨ รออยู่ไหม", [
  P.photoIsWaiting({ status: "PROPOSED", queue_date: "2026-12-10" }, T),
  P.photoIsWaiting({ status: "CONFIRMED", queue_date: "2026-12-10" }, T),
  P.photoIsWaiting({ status: "PROPOSED", queue_date: "2026-12-01" }, T),
], [true, false, false]);
eq("⑨ ประวัติ รอคอนเฟิม", P.photoHistoryLabel({ status: "PROPOSED", queue_date: "2026-12-10", crew: ["เป"] }, T), "นัดถ่าย 10/12/69 (รอคอนเฟิม) · เป");
eq("⑨ ประวัติ คอนเฟิม (เหมือนเดิม)", P.photoHistoryLabel({ status: "CONFIRMED", queue_date: "2026-12-10", crew: ["เป", "ส้ม"] }, T), "นัดถ่าย 10/12/69 · เป, ส้ม");
eq("⑨ ประวัติ ถ่ายแล้ว (เหมือนเดิม)", P.photoHistoryLabel({ status: "DONE", queue_date: "2026-11-27", crew: [] }, T), "ถ่ายแล้ว 27/11/69");
{
  const base = { job_type: P.PHOTO_JOB_TYPE, queue_time: "10:00", customer_name: "คุณศิรินาถ กิจสกุล", tel: "089-053-4340", address: "ร้าน MALILA", location_url: "https://maps.app.goo.gl/x", note_ai: "เป, ส้ม" };
  const wait = P.buildPhotoCopy({ ...base, status: "PROPOSED" }, "พฤ. 10 ธ.ค.").split("\n");
  const conf = P.buildPhotoCopy({ ...base, status: "CONFIRMED" }, "พฤ. 10 ธ.ค.").split("\n");
  eq("⑨ ข้อความก๊อป รอคอนเฟิม บอกไว้ที่หัว", wait[0], "คิวถ่ายผลงาน พฤ. 10 ธ.ค. เวลา 10.00 น. (รอคอนเฟิม)");
  eq("⑨ ข้อความก๊อป คอนเฟิม = เหมือนเดิม", conf[0], "คิวถ่ายผลงาน พฤ. 10 ธ.ค. เวลา 10.00 น.");
  eq("⑨ ส่วนที่เหลือเท่ากัน", wait.slice(1), conf.slice(1));
  eq("⑨ ไม่ส่งสถานะมา = เหมือนเดิม", P.buildPhotoCopy(base, "พฤ. 10 ธ.ค.").split("\n")[0], conf[0]);
}

// ── ⑩ ของเดิมต้องไม่พัง ──
ok("⑩ ประเภทคิว", P.isPhotoQueue({ job_type: "ถ่ายผลงาน" }) && !P.isPhotoQueue({ job_type: "" }) && !P.isPhotoQueue(null));
eq("⑩ คนไปถ่าย", P.photoCrew({ note_ai: "เป, ส้ม ,  , บี, ดี" }), ["เป", "ส้ม", "บี"]);
eq("⑩ ช่องคนไปถ่าย", P.photoCrewField(["เป", " เป ", "ส้ม,บี", ""]), "เป, ส้ม บี");

// ── ⑪ หน้าจอ: ฟอร์มกับหน้าคิวต้องใช้ตัวช่วยชุดเดียวกัน (กันเขียนค่า status ตรง ๆ แล้วหลุด) ──
{
  const modal = read("src/components/queue/PhotoQueueModal.tsx");
  const page = read("src/app/(app)/queue/page.tsx");
  ok("⑪ ฟอร์มใช้ photoStatusToSave", modal.includes("photoStatusToSave(entry ? entry.status : null, f.confirm, reopening)"));
  ok("⑪ ฟอร์มไม่เขียน CONFIRMED/PROPOSED ตรง ๆ", !/status: "(CONFIRMED|PROPOSED)"/.test(modal));
  ok("⑪ ฟอร์มใช้ photoPaste", modal.includes("photoPaste(pasteText)"));
  ok("⑪ ฟอร์มยังส่งประเภทคิวเสมอ", modal.includes("job_type: PHOTO_JOB_TYPE"));
  ok("⑪ ผลเช็คกลับมาช้า ต้องเช็คโหมด/การผูกปัจจุบันก่อนทับ", modal.includes('if (modeRef.current !== "system" || linkRef.current)'));
  ok("⑪ หน้าคิวเปลี่ยนสถานะผ่าน PHOTO_CONFIRM_STATUS", page.includes("PHOTO_CONFIRM_STATUS[c]"));
  ok("⑪ หน้าคิวเปลี่ยนได้เฉพาะคิวถ่ายผลงานที่ยังเปิด", page.includes("!isPhotoQueue(e) || photoConfirmOf(prev) == null"));
}

// ── ⑫ ผูกคิวถ่ายผลงานกับคิวเซลล์ (4 ธ.ค.69 "ลงไล้ไปถ่ายผลงาน อยากให้ผูกไปกับคิวไล้ด้วย") ──
{
  const S = [{ id: "s-lai", name: "ไล้" }, { id: "s-mak", name: "แม็ก" }, { id: "s-cookie", name: "พี่คุกกี้" }, { id: "s-som", name: "ส้ม" }];
  const ph = (crew, extra = {}) => ({ job_type: "ถ่ายผลงาน", note_ai: crew, ...extra });
  eq("⑫ ไล้ + ช่างภาพ → ผูกไล้", P.photoSalesOf(ph("ไล้, เวฟ"), S).map((s) => s.id), ["s-lai"]);
  eq("⑫ ไม่มีเซลล์ไป → ไม่ผูก", P.photoSalesOf(ph("เวฟ, บี"), S), []);
  eq("⑫ เซลล์ 2 คน → ผูกทั้งคู่ ตามลำดับที่กรอก", P.photoSalesOf(ph("แม็ก, ไล้"), S).map((s) => s.id), ["s-mak", "s-lai"]);
  eq("⑫ ช่องว่าง/คำนำหน้า ไม่สน", P.photoSalesOf(ph(" ไล้ , คุกกี้"), S).map((s) => s.id), ["s-lai", "s-cookie"]);
  eq("⑫ พี่ไล้ = ไล้", P.photoSalesOf(ph("พี่ไล้"), S).map((s) => s.id), ["s-lai"]);
  eq("⑫ ชื่อคล้ายแต่ไม่ใช่ ไม่ผูก (ไล้ ≠ ไล้ท์)", P.photoSalesOf(ph("ไล้ท์"), S), []);
  eq("⑫ ชื่อซ้ำในคนไปถ่าย ผูกครั้งเดียว", P.photoSalesOf(ph("ไล้, พี่ไล้"), S).map((s) => s.id), ["s-lai"]);
  eq("⑫ คิวประเมิน ไม่ใช้ตัวนี้", P.photoSalesOf({ job_type: "ประเมินหน้างาน", note_ai: "ไล้" }, S), []);
  eq("⑫ คำว่า พี่ อย่างเดียว ไม่ถูกตัดจนว่าง", P.photoCrewIsSales("พี่", "พี่"), true);
  // คิวนี้ของเซลล์ไหม
  ok("⑫ คิวปกติดู sales_id", P.queueOfSales({ job_type: "ประเมินหน้างาน", sales_id: "s-lai", note_ai: "แม็ก" }, "s-lai", "ไล้"));
  ok("⑫ คิวปกติของคนอื่น ไม่ใช่", !P.queueOfSales({ job_type: "", sales_id: "s-mak" }, "s-lai", "ไล้"));
  ok("⑫ คิวถ่ายผลงานที่ไล้ไป = ของไล้", P.queueOfSales(ph("ไล้, เวฟ", { sales_id: null }), "s-lai", "ไล้"));
  ok("⑫ คิวถ่ายผลงานที่ไล้ไม่ได้ไป ≠ ของไล้", !P.queueOfSales(ph("แม็ก"), "s-lai", "ไล้"));
  ok("⑫ คิวถ่ายผลงานดูชื่อ ไม่ดู sales_id (ปฏิทินใส่ sales_id ให้สำเนา)", !P.queueOfSales(ph("แม็ก", { sales_id: "s-lai" }), "s-lai", "ไล้"));
  ok("⑫ ไม่มีคิว", !P.queueOfSales(null, "s-lai", "ไล้"));
  // ช่วงเวลา (กติกาเดียวกับตัวเสนอคิว)
  eq("⑫ ช่วงเวลา", ["10:00", "12:59", "13:00", "14:00", "9.30", "", null].map(P.queueHalf), ["AM", "AM", "PM", "PM", "AM", "FULL", "FULL"]);
  // ข้อความคัดลอก
  const blk = P.photoCopyBlock({ job_type: "ถ่ายผลงาน", queue_time: "10:00", customer_name: "คุณวุฒิวัชร จิตรเกษมสุข", tel: "086-810-6303", address: "เลขที่ 99/237  ซ.1", location_url: "https://maps.app.goo.gl/x", note_ai: "ไล้, เวฟ", status: "CONFIRMED" }).split("\n");
  eq("⑫ ก๊อป: หัวบล็อก", blk[0], "10.00 น. เข้าถ่ายผลงานคุณวุฒิวัชร จิตรเกษมสุข");
  eq("⑫ ก๊อป: คนไปถ่าย", blk[2], "( คนไปถ่าย: ไล้, เวฟ )");
  eq("⑫ ก๊อป: ชื่อ+เบอร์ ที่อยู่ ลิงก์", [blk[4], blk[5], blk[7]], ["คุณวุฒิวัชร จิตรเกษมสุข 086-810-6303", "เลขที่ 99/237 ซ.1", "https://maps.app.goo.gl/x"]);
  eq("⑫ ก๊อป: ไม่มีโน้ต = ไม่มีบรรทัดหมายเหตุ", blk.length, 8);
  eq("⑫ ก๊อป: รอคอนเฟิม", P.photoCopyBlock({ queue_time: "14:30", customer_name: "ก", note_ai: "ไล้", status: "PROPOSED" }).split("\n")[0], "14.30 น. เข้าถ่ายผลงานก (รอคอนเฟิม)");
  eq("⑫ ก๊อป: ไม่มีเวลา/เบอร์/ที่อยู่", P.photoCopyBlock({ customer_name: "ก", note_ai: "", note_admin: "โทรก่อน" }).split("\n"), ["- น. เข้าถ่ายผลงานก", "", "( คนไปถ่าย: - )", "", "ก -", "-", "", "-", "", "หมายเหตุ: โทรก่อน"]);

  // จุดที่ต้องใช้ตัวผูกนี้ (กันมีคนแก้แล้วหลุด)
  const page = read("src/app/(app)/queue/page.tsx");
  const sug = read("src/lib/queue-suggest.ts");
  const qm = read("src/components/queue/QueueModal.tsx");
  const apiq = read("src/app/api/queue/route.ts");
  ok("⑫ หน้าคิว: เรียงตามเจ้าของคิว (คิวถ่ายผลงาน = เซลล์ที่ไปถ่าย)", page.includes("makeQueueCmp(salesRank, ownerOf)") && page.includes("rankOf(ownerOf(e)?.id ?? null)"));
  ok("⑫ หน้าคิว: ปุ่มคัดลอกเอาคิวถ่ายผลงานไปด้วย", page.includes("photoSalesOf(e, sales).forEach((s) => add(s.id, s.name, e))") && page.includes("if (isPhotoQueue(e)) return photoCopyBlock(e);"));
  ok("⑫ หน้าคิว: แถวอยู่ออฟฟิศหลบให้คิวถ่ายผลงาน", page.includes("photoSalesOf(e, sales).map((s) => s.id)"));
  ok("⑫ ตัวเสนอคิว: นับคิวถ่ายผลงานเป็นคิวของเซลล์", sug.includes("queueOfSales(e, s.id, s.name)") && /note_ai/.test(sug.match(/\.from\("queue_entries"\)\s*\.select\("([^"]+)"/)?.[1] ?? ""));
  ok("⑫ ตัวเสนอคิว: ไม่นับเข้าภาระงาน/สายออกหน้างาน (ใช้ sales_id เดิม)", /if \(e\.sales_id && e\.queue_date >= today\) load/.test(sug));
  ok("⑫ ฟอร์มคิวประเมิน: เตือนชนคิวถ่ายผลงาน", qm.includes("queueOfSales(e, f.sales_id, selName)") && qm.includes("ไปถ่ายผลงาน:"));
  ok("⑫ API ?sales= แถมคิวถ่ายผลงาน (เฉพาะแอดมิน)", apiq.includes("r.sales_id === salesKeep || isPhotoQueue(r)") && /canWrite && salesParam\)[\s\S]{0,300}salesKeep = salesParam/.test(apiq));
  ok("⑫ ไม่เขียน sales_id ลงคิวถ่ายผลงาน", !/sales_id: (?!null)/.test(read("src/components/queue/PhotoQueueModal.tsx").match(/const payload = \{[\s\S]*?\};/)?.[0] ?? "x"));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nverify-photo-queue: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
