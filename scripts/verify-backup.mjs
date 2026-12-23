// verify-backup.mjs — ด่านของ "สำรองข้อมูล" (src/lib/backup.mjs · zip-lite.mjs · api/backup · หน้า /backup)
//   รัน: node scripts/verify-backup.mjs            ตรวจ
//        node scripts/verify-backup.mjs --write    สร้าง src/lib/backup-tables.mjs ใหม่จากไฟล์ migration (หลังเพิ่มตาราง)
//   เจ้าของ 22 ธ.ค.69: "ถ้าเกิดปัญหา อยากให้เอาข้อมูลก้อนนี้ไปเริ่มต้นในเว็บใหม่ v2 ได้"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ZipWriter, crc32, concatBytes, utf8 } from "../src/lib/zip-lite.mjs";
import * as B from "../src/lib/backup.mjs";
import { KNOWN_TABLES } from "../src/lib/backup-tables.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

function migrationTables() {
  const names = new Set();
  for (const f of fs.readdirSync(path.join(root, "supabase/migrations"))) {
    for (const m of read("supabase/migrations/" + f).matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?([a-z][a-z0-9_]*)/gi)) names.add(m[1].toLowerCase());
  }
  return [...names].sort();
}
if (process.argv.includes("--write")) {
  const list = migrationTables();
  fs.writeFileSync(path.join(root, "src/lib/backup-tables.mjs"), "// รายชื่อตารางที่รู้จากไฟล์ migration — สร้างด้วย: node scripts/verify-backup.mjs --write (ห้ามแก้มือ)\n//   ใช้เป็นตัวกันพลาดตอนอ่านรายการตารางจากฐานข้อมูลไม่ได้ · ตารางใหม่ที่ยังไม่อยู่ในนี้ก็ยังถูกสำรอง (อ่านจากฐานข้อมูลจริงเป็นหลัก)\nexport const KNOWN_TABLES = " + JSON.stringify(list).replace(/,/g, ", ") + ";\n");
  console.log(`เขียน backup-tables.mjs แล้ว ${list.length} ตาราง`);
  process.exit(0);
}

let pass = 0, fail = 0;
const eq = (n, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log(`✗ ${n}\n    ได้ ${JSON.stringify(a)}\n    ควรเป็น ${JSON.stringify(b)}`); } };
const ok = (n, c) => eq(n, !!c, true);

// ── ตัวอ่าน zip สำหรับทดสอบ (คนละชุดกับตัวเขียน) ──
async function unzip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  if (dv.getUint32(eocd, true) !== 0x06054b50) throw new Error("ไม่เจอท้ายไฟล์ zip");
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("สารบัญ zip เสีย");
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true), crc = dv.getUint32(p + 16, true), csize = dv.getUint32(p + 20, true), size = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    if (dv.getUint32(off, true) !== 0x04034b50) throw new Error("หัวไฟล์ใน zip เสีย: " + name);
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = bytes.subarray(start, start + csize);
    let data = raw;
    if (method === 8) data = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    else if (method !== 0) throw new Error("วิธีบีบอัดไม่รู้จัก");
    if (data.length !== size || crc32(data) !== crc) throw new Error("ข้อมูลใน zip ไม่ตรงผลรวมตรวจสอบ: " + name);
    out.set(name, { data, method, utf8: !!(flags & 0x0800) });
    p += 46 + nl + el + cl;
  }
  return out;
}
const text = (u8) => new TextDecoder().decode(u8);

// ── zip ──
eq("crc32 ค่ามาตรฐาน", crc32(utf8("123456789")).toString(16), "cbf43926");
eq("crc32 คิดต่อทีละก้อนได้ค่าเดียวกัน", crc32(utf8("6789"), crc32(utf8("12345"))), crc32(utf8("123456789")));
for (const compress of [true, false]) {
  const zw = new ZipWriter({ compress });
  const big = "ลูกค้า ".repeat(50000);
  await zw.addBytes("1-อ่านก่อน.txt", "สวัสดี");
  await zw.add("data/big.json", async (w) => { for (let i = 0; i < 5; i++) await w(utf8(big)); await w(new Uint8Array(0)); });
  await zw.addBytes("empty.txt", "");
  const bytes = concatBytes(zw.finish());
  const z = await unzip(bytes);
  const tag = compress ? "บีบอัด" : "เก็บดิบ";
  eq(`zip (${tag}): ครบ 3 ไฟล์ ชื่อไทยอ่านได้`, [...z.keys()], ["1-อ่านก่อน.txt", "data/big.json", "empty.txt"]);
  ok(`zip (${tag}): เนื้อหาตรงทุกไบต์`, text(z.get("1-อ่านก่อน.txt").data) === "สวัสดี" && text(z.get("data/big.json").data) === big.repeat(5) && z.get("empty.txt").data.length === 0);
  ok(`zip (${tag}): ตั้งธงชื่อไฟล์ UTF-8`, [...z.values()].every((f) => f.utf8));
  if (compress) ok("zip: บีบแล้วเล็กลงจริง", bytes.length < utf8(big).length);
}
{
  const zw = new ZipWriter();
  await zw.addBytes("a.txt", "1");
  let dup = ""; try { await zw.addBytes("a.txt", "2"); } catch (e) { dup = e.message; }
  ok("zip: ชื่อไฟล์ซ้ำ = ไม่ยอม", dup.includes("ซ้ำ"));
  zw.finish();
  let late = ""; try { await zw.addBytes("b.txt", "2"); } catch (e) { late = e.message; }
  ok("zip: ปิดแล้วเพิ่มไฟล์ไม่ได้", !!late);
}

// ── รอบเตือน ──
const NOW = Date.parse("2026-12-22T03:00:00Z");
eq("ไม่เคยสำรอง = ถึงรอบ", B.backupDue(null, NOW), { due: true, never: true, daysSince: null, daysLeft: 0 });
eq("ค่าเสีย = ถึงรอบ", B.backupDue("xx", NOW).due, true);
eq("สำรองเมื่อวาน = ยังไม่ถึง เหลือ 89 วัน", B.backupDue("2026-12-21T03:00:00Z", NOW), { due: false, never: false, daysSince: 1, daysLeft: 89 });
eq("ครบ 90 วันพอดี = ถึงรอบ", B.backupDue("2026-09-23T03:00:00Z", NOW).due, true);
eq("89 วัน = ยังไม่ถึง", B.backupDue("2026-09-24T03:00:01Z", NOW).due, false);
eq("เตือนทุก 90 วัน (เจ้าของ: ทุก 3 เดือน)", B.BACKUP_REMIND_DAYS, 90);

// ── รหัสลับ ──
{
  const rows = [
    { key: "line_channel_secret", value: "s3cr3t" }, { key: "line_channel_token", value: "tok" }, { key: "clip_team_token", value: "c" },
    { key: "chang_link_token", value: "x" }, { key: "sales_link_token", value: "y" }, { key: "quote_pin", value: "1234" },
    { key: "line_channel_id", value: "165" }, { key: "stats_goal_monthly", value: "500000" }, { key: "line_notify", value: "{\"mode\":\"TEST\"}" }, { key: "shipping_note", value: "ok" },
  ];
  const r = B.redactRows("app_config", rows);
  eq("รหัสลับ 6 ตัวถูกปิดค่า", r.redacted, ["app_config.line_channel_secret", "app_config.line_channel_token", "app_config.clip_team_token", "app_config.chang_link_token", "app_config.sales_link_token", "app_config.quote_pin"]);
  ok("ค่าที่ปิดไม่หลุดออกไป", !JSON.stringify(r.rows).match(/s3cr3t|"tok"|1234/) && r.rows[0].value === B.REDACTED);
  eq("ค่าตั้งทั่วไปยังอยู่ครบ (รวมคำว่า shipping ที่มี pin อยู่กลางคำ)", r.rows.slice(6).map((x) => x.value), ["165", "500000", "{\"mode\":\"TEST\"}", "ok"]);
  ok("ไม่แก้ของเดิม", rows[0].value === "s3cr3t");
  ok("ตารางอื่นไม่ถูกแตะ", B.redactRows("customers", [{ key: "x_token", value: "v" }]).rows[0].value === "v");
}

// ── รายการตาราง ──
{
  const spec = { definitions: {
    customers: { required: ["id", "name"], properties: { id: { type: "integer", format: "bigint", description: "Note:\nThis is a Primary Key.<pk/>" }, name: { type: "string", format: "text", maxLength: 200 }, status: { type: "string", format: "public.cust_status", enum: ["A", "B"], default: "A" } } },
    quotations: { properties: { id: { format: "uuid", description: "Note:\nThis is a Primary Key.<pk/>" }, customer_id: { format: "bigint", description: "Note:\nThis is a Foreign Key to `customers.id`.<fk table='customers' column='id'/>" } } },
    "bad name;drop": { properties: {} },
  } };
  const t = B.tablesFromSpec(spec);
  eq("อ่านตาราง + รหัสหลัก + ช่องที่โยงตารางอื่น + ช่องบังคับ + ค่าที่เลือกได้ + ค่าตั้งต้น", t, [
    { name: "customers", columns: [{ name: "id", type: "bigint", pk: true, required: true }, { name: "name", type: "text", pk: false, required: true, max: 200 }, { name: "status", type: "public.cust_status", pk: false, required: false, enum: ["A", "B"], default: "A" }], pk: ["id"] },
    { name: "quotations", columns: [{ name: "id", type: "uuid", pk: true, required: false }, { name: "customer_id", type: "bigint", pk: false, required: false, fk: "customers.id" }], pk: ["id"] },
  ]);
  eq("อ่านโครงสร้างไม่ได้ = ยังได้รายชื่อจาก migration", B.mergeTables([], ["jobs", "customers"]).map((x) => x.name), ["customers", "jobs"]);
  eq("ตารางใหม่ในฐานข้อมูลที่ไม่อยู่ในรายชื่อ ก็ถูกสำรอง", B.mergeTables(t, ["jobs"]).map((x) => x.name), ["customers", "jobs", "quotations"]);
  eq("ใบอธิบายว่าง/เสีย = ไม่พัง", [B.tablesFromSpec(null), B.tablesFromSpec({})], [[], []]);
  eq("ชื่อตาราง: ยอมเฉพาะตัวเล็ก ตัวเลข ขีดล่าง", ["customers", "a1_b", "Customers", "a-b", "a;b", "", "1a", "a b"].map(B.safeTableName), [true, true, false, false, false, false, false, false]);
  eq("รายชื่อตารางในโค้ดตรงกับไฟล์ migration (เพิ่มตารางแล้วรัน --write)", KNOWN_TABLES, migrationTables());
  ok("ตารางหลักอยู่ครบ", ["customers", "queue_entries", "quotations", "quotation_items", "jobs", "receipts", "billing_notes", "stock_items", "profiles", "app_config"].every((n) => KNOWN_TABLES.includes(n)));
}

// ── ไฟล์ข้อมูลดิบ ──
{
  const zw = new ZipWriter();
  async function* pages() { yield [{ id: 1, name: "คุณเอ \"อ้าง\"", note: "บรรทัด1\nบรรทัด2", meta: { a: [1, 2] }, n: null }]; yield []; yield [{ id: 2, name: "B" }]; }
  const n = await B.writeTableJson(zw, "customers", pages());
  async function* none() {}
  const z0 = await B.writeTableJson(zw, "empty_table", none());
  const z = await unzip(concatBytes(zw.finish()));
  eq("นับแถวที่เขียน", [n, z0], [2, 0]);
  eq("อ่านกลับเป็นข้อมูลเดิมครบทุกช่อง (ไทย · ขึ้นบรรทัด · ข้อมูลซ้อน · ค่าว่าง)", JSON.parse(text(z.get("data/customers.json").data)), [{ id: 1, name: "คุณเอ \"อ้าง\"", note: "บรรทัด1\nบรรทัด2", meta: { a: [1, 2] }, n: null }, { id: 2, name: "B" }]);
  eq("ตารางว่าง = รายการว่าง", JSON.parse(text(z.get("data/empty_table.json").data)), []);
}

// ── Excel ──
const T = {
  customers: [{ id: 2, name: "คุณบี & <ลูก>", phone: "0812345678", line_id: "=cmd()", is_active: true, created_at: "2026-12-01T03:00:00Z" }, { id: 1, name: "คุณเอ", phone: "02-123-4567", is_active: false }],
  queue_sales: [{ id: "s1", name: "ไล้" }],
  queue_entries: [{ queue_date: "2026-12-17", queue_time: "14:00", status: "DONE", sales_id: "s1", customer_name: "คุณชยา", tel: "0899999999", assess_fee: 500, fee_paid: false }],
  quotations: [{ id: "q1", code: "QT-0001", issue_date: "2026-12-10", customer_id: 1, total: 107000.5, net: 107000.5, customer_snapshot: null }, { id: "q2", code: "QT-0002", customer_snapshot: { name: "ชื่อตอนออกใบ" }, customer_id: 2 }],
  quotation_items: [{ quotation_id: "q1", sort_order: 2, name: "บานเลื่อน", qty: 2, unit_price: 5000, line_total: 10000 }, { quotation_id: "q1", sort_order: 1, name: "ช่องแสง", detail: "x".repeat(40000) }],
};
const sheets = B.excelSheets(T);
eq("4 แผ่น", sheets.map((s) => s.name), ["ลูกค้า", "คิวงาน", "ใบเสนอราคา", "รายการในใบเสนอราคา"]);
ok("ทุกแถวมีจำนวนช่องเท่าหัวตาราง + ความกว้างครบ", sheets.every((s) => s.widths.length === s.header.length && s.rows.every((r) => r.length === s.header.length)));
eq("ลูกค้าเรียงตามรหัส", sheets[0].rows.map((r) => r[0]), ["1", "2"]);
eq("คิว: ชื่อเซลล์ + สถานะไทย + ค่าประเมินเป็นตัวเลข", [sheets[1].rows[0][4], sheets[1].rows[0][2], sheets[1].rows[0][11]], ["ไล้", "เสร็จแล้ว", 500]);
eq("ใบเสนอ: ชื่อลูกค้าจากทะเบียน / จากชื่อตอนออกใบ", sheets[2].rows.map((r) => r[2]).sort(), ["คุณเอ", "ชื่อตอนออกใบ"]);
eq("รายการ: โยงเลขที่ใบเสนอ + เรียงตามลำดับ", sheets[3].rows.map((r) => [r[0], r[1]]), [["QT-0001", 1], ["QT-0001", 2]]);
ok("ไม่มีตาราง = แผ่นว่าง ไม่พัง", B.excelSheets({}).every((s) => s.rows.length === 0));
ok("ช่องยาวเกิน = ตัด + บอกว่าดูฉบับเต็มที่ไหน", B.cellText("x".repeat(40000)).length < 32100 && B.cellText("x".repeat(40000)).includes("data"));
eq("ค่าว่าง / ใช่-ไม่ / ข้อมูลซ้อน", [B.cellText(null), B.cellText(true), B.cellText(false), B.cellText({ a: 1 })], ["", "ใช่", "ไม่", "{\"a\":1}"]);
const xlsx = await B.buildXlsx(sheets);
const xz = await unzip(xlsx);
eq("ไฟล์ Excel: ส่วนประกอบครบ", [...xz.keys()], ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml", "xl/worksheets/sheet3.xml", "xl/worksheets/sheet4.xml"]);
const s1 = text(xz.get("xl/worksheets/sheet1.xml").data);
ok("เบอร์โทรเป็นข้อความ (เลข 0 หน้าไม่หาย)", s1.includes('t="inlineStr"><is><t xml:space="preserve">0812345678</t>'));
ok("ข้อความที่ขึ้นต้นด้วย = ไม่กลายเป็นสูตร", s1.includes('<t xml:space="preserve">=cmd()</t>') && !s1.includes("<f>"));
ok("อักขระพิเศษถูกแปลง", s1.includes("คุณบี &amp; &lt;ลูก&gt;"));
ok("ยอดเงินเป็นตัวเลข", text(xz.get("xl/worksheets/sheet3.xml").data).includes("<v>107000.5</v>"));
// ทุกไฟล์ XML ต้องอ่านได้ด้วยตัวอ่าน XML จริง (ของ Windows) + เปิดด้วย Excel จริงถ้าเครื่องมี
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vbak-"));
  const f = path.join(dir, "t.xlsx"), zf = path.join(dir, "t.zip");
  fs.writeFileSync(f, xlsx);
  const zw = new ZipWriter();
  await zw.addBytes("1-อ่านก่อน.txt", "ทดสอบ"); await zw.addBytes("data/a.json", "[]"); await zw.addBytes(B.FILE_EXCEL, xlsx);
  fs.writeFileSync(zf, concatBytes(zw.finish()));
  const ps = (cmd) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; " + cmd], { encoding: "utf8", timeout: 120000 }).trim();
  try {
    const xmlOk = ps(`Add-Type -A System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${f}'); $n=0; foreach($e in $z.Entries){ $r=New-Object IO.StreamReader($e.Open()); $x=New-Object xml; $x.LoadXml($r.ReadToEnd()); $r.Close(); $n++ }; $z.Dispose(); $n`);
    eq("ไฟล์ Excel: ตัวอ่าน XML ของ Windows อ่านได้ครบ 9 ส่วน", xmlOk, "9");
    const names = ps(`Add-Type -A System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${zf}'); ($z.Entries | % { $_.FullName + ':' + $_.Length }) -join '|'; $z.Dispose()`);
    ok("ไฟล์ zip: ตัวแตกไฟล์ของ Windows อ่านได้ (นับไฟล์ + ขนาดตรง)", names.split("|").length === 3 && names.includes("data/a.json:2") && names.includes(`:${xlsx.length}`));
  } catch (e) { fail++; console.log("✗ ตรวจด้วยตัวอ่านของ Windows ไม่ได้:", String(e.message).slice(0, 300)); }
  if (!process.argv.includes("--no-excel")) {
    try {
      const r = ps(`$ErrorActionPreference='Stop'; $x=New-Object -ComObject Excel.Application; $x.Visible=$false; $x.DisplayAlerts=$false; try { $w=$x.Workbooks.Open('${f}',0,$true); $o=($w.Sheets | % { $_.Name + ':' + $_.UsedRange.Rows.Count }) -join '|'; $p=$w.Sheets.Item(1).Range('C2').Text; $w.Close($false); "$o|$p" } finally { $x.Quit() }`);
      eq("เปิดด้วย Excel จริง: 4 แผ่น จำนวนแถวตรง เบอร์โทรไม่โดนตัดเลข 0", r, "ลูกค้า:3|คิวงาน:2|ใบเสนอราคา:3|รายการในใบเสนอราคา:3|02-123-4567");
    } catch (e) { console.log("  (ข้าม: เครื่องนี้เปิด Excel อัตโนมัติไม่ได้ —", String(e.message).split("\n")[0].slice(0, 120), ")"); }
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

// ── ใบอธิบาย ──
{
  const txt = B.readmeText({ made_at: "22 ธ.ค. 2569", made_by: "แอดมิน", source: "x", tables: [{ name: "customers", rows: 10, expected: 10 }, { name: "jobs", rows: 5, expected: 4 }], redacted: ["app_config.quote_pin"] });
  ok("ใบอธิบาย: จำนวนรวม + วิธีใช้กับเว็บใหม่ + ของที่ไม่อยู่ในไฟล์ + ช่องที่ปิด + ตารางที่จำนวนต่าง", txt.includes("2 ตาราง 15 แถว") && txt.includes("v2") && txt.includes("ไฟล์แนบและรูป") && txt.includes("app_config.quote_pin") && txt.includes("jobs: นับไว้ 4 ได้มา 5"));
  ok("ใบอธิบาย: ไม่มีรหัสลับหลุด", !/service_role|eyJ|s3cr3t/i.test(txt));
  const st = B.schemaText([{ name: "q", columns: [{ name: "id", type: "uuid", pk: true, required: true }, { name: "customer_id", type: "bigint", pk: false, required: true, fk: "customers.id" }, { name: "status", type: "text", pk: false, required: false, enum: ["A", "B"], default: "A" }] }]);
  ok("โครงสร้าง: บอกรหัสหลัก ช่องบังคับ ช่องที่โยง ค่าที่เลือกได้ ค่าตั้งต้น", st.includes("id  uuid  (รหัสหลัก)") && st.includes("customer_id  bigint  (บังคับ)  -> customers.id") && st.includes("status  text  [A | B]  ตั้งต้น A"));
  ok("ใบอธิบาย: บอกตรง ๆ ว่าบัญชีเข้าเว็บต้องสร้างใหม่ + รหัสลับห้ามนำเข้า + ตารางที่มีคนบันทึกระหว่างสำรอง", txt.includes("บัญชีเข้าเว็บต้องสร้างใหม่") && txt.includes("ห้ามนำเข้า") && B.readmeText({ made_at: "x", tables: [], changed: ["quotations"] }).includes("- quotations"));
  const sm = [{ name: "customers", rows: 10, expected: 10 }, { name: "quotations", rows: 5, expected: 5 }, { name: "jobs", rows: 7, expected: 6 }, { name: "audit_logs", rows: 99, expected: 90 }];
  eq("มีคนบันทึกงานระหว่างสำรอง: จับได้ทั้งตอนอ่าน (jobs) และหลังอ่าน (quotations) · ไม่นับตารางประวัติ", B.changedTables(sm, { customers: 10, quotations: 6, jobs: 7, audit_logs: 120 }), ["quotations", "jobs"]);
  eq("ไม่มีใครบันทึก = ว่าง", B.changedTables(sm.slice(0, 2), { customers: 10, quotations: 5 }), []);
  eq("ชื่อไฟล์มีวันที่", B.backupFileName("2026-12-22T10:00:00Z"), "JR-สำรองข้อมูล-2026-12-22.zip");
}

// ── โค้ดฝั่งเซิร์ฟเวอร์ / หน้าเว็บ ──
{
  const r1 = read("src/app/api/backup/route.ts"), r2 = read("src/app/api/backup/table/route.ts"), sv = read("src/lib/backup-server.ts"), pg = read("src/app/(app)/(calm)/backup/page.tsx"), sh = read("src/components/Shell.tsx"), bn = read("src/components/BackupReminder.tsx");
  const firstAwait = (src) => [...src.matchAll(/withRoute\(async \([^)]*\) => \{\s*\n\s*(.+)/g)].map((m) => m[1].trim());
  ok("ทุกทางเข้าเช็คแอดมินเป็นอย่างแรก", [...firstAwait(r1), ...firstAwait(r2)].length === 3 && [...firstAwait(r1), ...firstAwait(r2)].every((l) => /requireBackupAdmin\(\)/.test(l)));
  ok("แอดมินเท่านั้น (ไม่ใช่แค่มีสิทธิ์ตั้งค่า)", /ctx\.role !== "ADMIN"\) throw Http\.forbidden\(\)/.test(sv));
  ok("อ่านตาราง: ตรวจชื่อตาราง + ชื่อช่องเรียง ก่อนใช้", r2.indexOf("safeTableName(name)") < r2.indexOf(".from(name)") && /order\.some\(\(c\) => !safeTableName\(c\)\)/.test(r2));
  ok("อ่านตาราง: ไม่มีคำสั่งเขียน/ลบ", !/\.(insert|update|upsert|delete|rpc)\(/.test(r2));
  ok("อ่านตาราง: ปิดรหัสลับก่อนส่ง + ใหญ่เกินให้ขอหน้าเล็กลง", r2.includes("redactRows(name") && r2.includes("413"));
  ok("นับแถวไม่ได้ = บอก error ไม่นับเป็น 0", /throw new HttpError\(500, `นับแถวตาราง/.test(sv) && sv.includes('if (typeof count !== "number") throw new HttpError'));
  ok("นับแถวใช้ GET (HEAD ที่พลาดแยกไม่ออกว่าตารางไม่มีหรือพัง)", sv.includes('.select("*", { count: "exact" }).range(0, 0)') && !/head:\s*true/.test(sv));
  ok("อ่านวันที่สำรองล่าสุดไม่ได้ = error ไม่ใช่ 'ไม่เคยสำรอง'", sv.includes("อ่านวันที่สำรองล่าสุดไม่ได้"));
  ok("อ่านตาราง: ไม่มีช่องให้เรียง = ไม่ยอม (ทั้งเซิร์ฟเวอร์และหน้าเว็บ)", r2.includes("if (!order.length || order.some(") && pg.includes("if (!order.length) throw new Error("));
  ok("หน้าเว็บ: อ่านโครงสร้างตารางไม่ได้ = ไม่สำรอง", pg.includes("if (!fresh.spec_ok) throw new Error(") && pg.includes("disabled={busy || !info.spec_ok}"));
  ok("หน้าเว็บ: ออกจากหน้ากลางทาง = หยุด", pg.includes("useEffect(() => () => { stop.current = true; }, []);"));
  ok("หน้าเว็บ: ได้ไฟล์แล้วจดว่าสำรองแล้วเอง ไม่ต้องกดยืนยันอีกปุ่ม (เจ้าของ 23 ธ.ค.69) · จดหลังสั่งดาวน์โหลดเท่านั้น · จดพลาดมีปุ่มกดซ้ำ", (pg.match(/api\.post</g) ?? []).length === 1 && /async function record\(d: Done\) \{[\s\S]{0,260}api\.post<Partial<Info>>\("\/backup"/.test(pg) && pg.indexOf("a.click(); a.remove();") > 0 && pg.indexOf("a.click(); a.remove();") < pg.indexOf("void record(d);") && pg.indexOf("void record(d);") < pg.indexOf("} catch (e) {\n      setErr(errMsg(e));".replace(/\n/g, pg.includes("\r\n") ? "\r\n" : "\n")) && pg.includes("onClick={() => record(done)}") && !pg.includes("confirmSaved"));
  ok("อ่านตาราง: รหัสหลักช่องเดียวไล่ต่อจากค่าล่าสุด (ไม่ข้าม/ไม่ซ้ำเมื่อมีคนบันทึกงานระหว่างสำรอง)", r2.includes("q.gt(order[0], after)") && pg.includes("&after=${encodeURIComponent(after)}"));
  ok("หน้าเว็บ: จำนวนแถวหลุดช่วงที่ควรเป็น = หยุด ไม่ออกไฟล์", /if \(n < Math\.min\(t\.rows, now\) \|\| n > Math\.max\(t\.rows, now\)\) throw new Error/.test(pg));
  ok("หน้าเว็บ: อ่านพลาด = โยน error ไม่ออกไฟล์ที่ขาด", pg.includes("throw new Error(`อ่านตาราง ${t.name} ไม่ได้") && !/catch \{\s*continue;?\s*\}/.test(pg));
  ok("เมนู + แถบเตือน: แอดมินเท่านั้น", sh.includes('if (n.href === "/backup")                 return role === "ADMIN"') && sh.includes("<BackupReminder role={role} />") && /role !== "ADMIN" \|\| !st\?\.due/.test(bn));
  ok("แถบเตือนไม่มีปุ่มปิด (หายเมื่อสำรองเสร็จเท่านั้น)", !/dismiss|onClick=\{\(\) => set/.test(bn) && bn.includes("jr-backup-done"));
}

console.log(`verify-backup: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
process.exit(fail ? 1 : 0);
