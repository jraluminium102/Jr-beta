// backup.mjs — สำรองข้อมูลทั้งระบบเป็น "ก้อนข้อมูลกลาง" (เจ้าของ 22 ธ.ค.69)
//   โจทย์: "ถ้าเกิดปัญหา อยากให้เอาข้อมูลก้อนนี้ไปเริ่มต้นในเว็บใหม่ v2 ได้" · ใบเสนอราคา PDF ไม่ต้อง (เซฟไว้ทุกงานอยู่แล้ว)
//   → ไฟล์ zip เดียว ไม่ผูกกับเว็บตัวนี้: ข้อมูลดิบครบทุกตารางทุกช่อง (JSON) + โครงสร้างตาราง + ไฟล์ Excel ไว้เปิดดูเอง + ใบอธิบาย
//   pure function ทั้งไฟล์ — ใช้ร่วมกัน: หน้า /backup · api/backup · scripts/verify-backup.mjs
import { ZipWriter, concatBytes, utf8 } from "./zip-lite.mjs";

export const BACKUP_FORMAT = "jr-backup/1";
export const BACKUP_LAST_KEY = "backup_last";
/** เตือนให้สำรองทุกกี่วัน (เจ้าของ: "ทุก ๆ 3 เดือน") */
export const BACKUP_REMIND_DAYS = 90;
export const REDACTED = "(ไม่สำรอง — เป็นรหัสลับ ตั้งใหม่ได้ในเว็บ)";

/** ถึงรอบสำรองหรือยัง · ไม่เคยสำรอง = ถึงรอบ */
export function backupDue(lastAt, nowMs, days = BACKUP_REMIND_DAYS) {
  const t = lastAt ? Date.parse(lastAt) : NaN;
  if (!Number.isFinite(t)) return { due: true, never: true, daysSince: null, daysLeft: 0 };
  const since = Math.floor((nowMs - t) / 86400000);
  return { due: since >= days, never: false, daysSince: Math.max(0, since), daysLeft: Math.max(0, days - since) };
}

// ── รหัสลับที่ไม่เอาออกไปกับไฟล์สำรอง ──
//   app_config เก็บรหัสเชื่อมไลน์ร้าน / โทเคนลิงก์ช่าง-เซลล์-ทีมตัด / PIN ใบเสนอ — ไฟล์สำรองไปอยู่ในกล่องเก็บข้อมูลที่หลายคนเปิดได้
//   เว็บใหม่ตั้งค่าพวกนี้ใหม่ได้ในไม่กี่นาที จึงเก็บแค่ "ชื่อ" ว่าเคยมี
const SECRET_KEY_RE = /(token|secret|password|passwd|(^|_)pin(_|$)|api_?key)/i;
export const isSecretKey = (key) => SECRET_KEY_RE.test(String(key ?? ""));
/** คืน { rows, redacted } — ไม่แก้ของเดิม */
export function redactRows(table, rows) {
  if (table !== "app_config") return { rows, redacted: [] };
  const redacted = [];
  const out = rows.map((r) => {
    if (!isSecretKey(r?.key)) return r;
    redacted.push(`app_config.${r.key}`);
    return { ...r, value: REDACTED };
  });
  return { rows: out, redacted };
}

// ── ชื่อ/ชนิดตาราง ──
export const safeTableName = (n) => /^[a-z][a-z0-9_]{0,62}$/.test(String(n ?? ""));

/**
 * อ่านรายการตารางจากใบอธิบายของฐานข้อมูล (PostgREST OpenAPI) → [{ name, columns:[{name,type,pk,fk}], pk:[...] }]
 * @param {any} spec
 */
export function tablesFromSpec(spec) {
  const defs = spec?.definitions ?? {};
  const out = [];
  for (const name of Object.keys(defs).sort()) {
    if (!safeTableName(name)) continue;
    const props = defs[name]?.properties ?? {};
    const req = new Set(Array.isArray(defs[name]?.required) ? defs[name].required : []);
    const columns = Object.keys(props).map((c) => {
      const p = props[c] ?? {};
      const desc = String(p.description ?? "");
      const fk = desc.match(/<fk table='([^']+)' column='([^']+)'\/>/);
      return {
        name: c, type: String(p.format ?? p.type ?? ""), pk: /<pk\/>/.test(desc), required: req.has(c),
        ...(fk ? { fk: `${fk[1]}.${fk[2]}` } : {}),
        ...(Array.isArray(p.enum) ? { enum: p.enum.map(String) } : {}),
        ...(p.default != null ? { default: String(p.default) } : {}),
        ...(Number.isFinite(p.maxLength) ? { max: p.maxLength } : {}),
      };
    });
    out.push({ name, columns, pk: columns.filter((c) => c.pk).map((c) => c.name) });
  }
  return out;
}

/** รวมรายการตารางจากฐานข้อมูลจริง + รายการที่รู้จากไฟล์ migration (กันอ่านใบอธิบายไม่ได้แล้วตารางหาย) */
export function mergeTables(fromSpec, known) {
  const map = new Map(fromSpec.map((t) => [t.name, t]));
  for (const n of known) if (safeTableName(n) && !map.has(n)) map.set(n, { name: n, columns: [], pk: [] });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ── Excel (.xlsx) ไว้เปิดดูเอง — ทุกช่องเป็นข้อความ (เบอร์โทรไม่โดนตัดเลข 0 · ไม่มีสูตรแอบรัน) ยกเว้นตัวเลขจริง ──
const xmlEsc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colRef = (i) => { let s = ""; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const CELL_MAX = 32000;
export function cellText(v) {
  if (v == null) return "";
  if (typeof v === "boolean") return v ? "ใช่" : "ไม่";
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > CELL_MAX ? s.slice(0, CELL_MAX) + "… (ตัด ดูฉบับเต็มในโฟลเดอร์ data)" : s;
}
function sheetXml(header, rows, widths) {
  const row = (cells, r, bold) => `<row r="${r}">${cells.map((v, i) => {
    const ref = `${colRef(i)}${r}`;
    if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
    const t = cellText(v);
    return t === "" ? "" : `<c r="${ref}" t="inlineStr"${bold ? ' s="1"' : ""}><is><t xml:space="preserve">${xmlEsc(t)}</t></is></c>`;
  }).join("")}</row>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
    + `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
    + `<sheetData>${row(header, 1, true)}${rows.map((r, i) => row(r, i + 2, false)).join("")}</sheetData></worksheet>`;
}
/**
 * สร้างไฟล์ .xlsx จากหลายแผ่น
 * @param {{ name: string, header: string[], rows: any[][], widths?: number[] }[]} sheets
 * @returns {Promise<Uint8Array>}
 */
export async function buildXlsx(sheets, opts = {}) {
  const zw = new ZipWriter(opts);
  const names = sheets.map((s, i) => xmlEsc(String(s.name).replace(/[\\/?*\[\]:]/g, " ").slice(0, 31) || `Sheet${i + 1}`));
  const H = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;
  await zw.addBytes("[Content_Types].xml", H + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`);
  await zw.addBytes("_rels/.rels", H + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  await zw.addBytes("xl/workbook.xml", H + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`);
  await zw.addBytes("xl/_rels/workbook.xml.rels", H + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  await zw.addBytes("xl/styles.xml", H + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`);
  for (let i = 0; i < sheets.length; i++) {
    const s = sheets[i];
    await zw.addBytes(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.header, s.rows, s.widths ?? s.header.map(() => 18)));
  }
  return concatBytes(zw.finish());
}

// ── แผ่น Excel 4 แผ่น: ลูกค้า · คิวงาน · ใบเสนอราคา · รายการในใบเสนอราคา ──
const day = (v) => String(v ?? "").slice(0, 10);
const num = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? "" : Number(v));
const QUEUE_STATUS_TH = { CONFIRMED: "คอนเฟิร์มแล้ว", PROPOSED: "รอลูกค้าคอนเฟิร์ม", PENDING: "รอจัดคิว", DONE: "เสร็จแล้ว", CANCELLED: "ยกเลิก" };
/** @param {Record<string, any[]>} t ตารางที่โหลดมา (ตารางไหนไม่มี = แผ่นว่าง) */
export function excelSheets(t) {
  const customers = t.customers ?? [], queue = t.queue_entries ?? [], quotes = t.quotations ?? [], items = t.quotation_items ?? [];
  const salesName = new Map((t.queue_sales ?? []).map((s) => [s.id, s.name]));
  const custName = new Map(customers.map((c) => [String(c.id), c.name]));
  const quoteCode = new Map(quotes.map((q) => [q.id, q.code]));
  const byStr = (f) => (a, b) => String(f(a) ?? "").localeCompare(String(f(b) ?? ""));
  return [
    {
      name: "ลูกค้า", widths: [8, 30, 16, 22, 10, 18, 50, 18, 24, 12, 10],
      header: ["รหัส", "ชื่อลูกค้า", "เบอร์โทร", "ไลน์", "ช่องทาง", "ผู้ติดต่อ", "ที่อยู่", "เลขผู้เสียภาษี", "งาน", "วันที่สร้าง", "ยังใช้อยู่"],
      rows: [...customers].sort((a, b) => Number(a.id) - Number(b.id)).map((c) => [String(c.id ?? ""), c.name, c.phone, c.line_id, c.contact_channel, c.contact_person, c.address, c.tax_id, c.job, day(c.created_at), c.is_active]),
    },
    {
      name: "คิวงาน", widths: [12, 8, 18, 18, 10, 28, 16, 22, 8, 50, 30, 12, 18, 10, 40, 12],
      header: ["วันคิว", "เวลา", "สถานะ", "ประเภทงาน", "เซลล์", "ชื่อลูกค้า", "เบอร์โทร", "ชื่อไลน์", "ช่องทาง", "ที่อยู่", "ลิงก์แผนที่", "ค่าประเมิน", "ชำระ", "จ่ายแล้ว", "โน้ต", "วันที่ลงคิว"],
      rows: [...queue].sort(byStr((q) => `${q.queue_date ?? "9999"} ${q.queue_time ?? ""}`)).map((q) => [day(q.queue_date), q.queue_time, QUEUE_STATUS_TH[q.status] ?? q.status, q.job_type, salesName.get(q.sales_id) ?? "", q.customer_name, q.tel, q.line_contact, q.contact_channel, q.address, q.location_url, num(q.assess_fee), q.payment, q.fee_paid, q.note_admin, day(q.created_at)]),
    },
    {
      name: "ใบเสนอราคา", widths: [18, 12, 30, 14, 10, 14, 12, 12, 14, 14, 40, 12],
      header: ["เลขที่", "วันที่", "ลูกค้า", "สถานะ", "ฉบับแก้", "ยอดก่อนส่วนลด", "ส่วนลด", "ภาษี", "ยอดรวม", "ยอดสุทธิ", "หมายเหตุ", "วันที่สร้าง"],
      rows: [...quotes].sort(byStr((q) => `${q.issue_date ?? ""} ${q.code ?? ""}`)).map((q) => [q.code, day(q.issue_date), q.customer_snapshot?.name ?? custName.get(String(q.customer_id)) ?? "", q.status, q.revision_label ?? (q.revision_no ? `Rev.${q.revision_no}` : ""), num(q.subtotal), num(q.discount_amt), num(q.vat_amt), num(q.total), num(q.net), q.note, day(q.created_at)]),
    },
    {
      name: "รายการในใบเสนอราคา", widths: [18, 6, 40, 60, 8, 14, 14, 16],
      header: ["เลขที่ใบเสนอ", "ลำดับ", "รายการ", "รายละเอียด", "จำนวน", "ราคาต่อหน่วย", "รวม", "หมวด"],
      rows: [...items].sort(byStr((i) => `${quoteCode.get(i.quotation_id) ?? ""} ${String(i.sort_order ?? 0).padStart(6, "0")}`)).map((i) => [quoteCode.get(i.quotation_id) ?? "", num(i.sort_order), i.name, i.detail, num(i.qty), num(i.unit_price), num(i.line_total), i.category]),
    },
  ];
}
/**
 * ตารางที่มีคนบันทึกงานระหว่างสำรอง: จำนวนตอนเริ่ม ≠ ตอนจบ หรือ ≠ ที่อ่านได้ (ไม่นับตารางบันทึกประวัติ — เปลี่ยนตลอดอยู่แล้ว)
 * @param {{ name: string, rows: number, expected: number|null }[]} summary @param {Record<string, number>} endCounts
 */
export function changedTables(summary, endCounts) {
  return summary.filter((s) => s.name !== "audit_logs" && (s.expected !== s.rows || (endCounts[s.name] != null && endCounts[s.name] !== s.rows))).map((s) => s.name);
}

/** ตารางที่ต้องถือไว้ในความจำเพื่อทำไฟล์ Excel (ตารางอื่นเขียนลง zip แล้วทิ้ง) */
export const EXCEL_TABLES = ["customers", "queue_entries", "queue_sales", "quotations", "quotation_items"];

// ── ชื่อไฟล์ + ใบอธิบาย ──
export const backupFileName = (iso) => `JR-สำรองข้อมูล-${String(iso).slice(0, 10)}.zip`;
export const FILE_README = "1-อ่านก่อน.txt";
export const FILE_EXCEL = "2-เปิดดูด้วย-Excel.xlsx";
export const FILE_MANIFEST = "manifest.json";
export const FILE_SCHEMA = "schema/schema.json";
export const FILE_SCHEMA_TXT = "schema/ตารางและช่อง.txt";
export const dataFile = (table) => `data/${table}.json`;

export const NOT_INCLUDED = [
  "ไฟล์แนบและรูป (แบบงาน PDF รูปสินค้าสโตร์) — เก็บอยู่อีกที่หนึ่ง ไม่ได้อยู่ในก้อนนี้",
  "รหัสผ่านเข้าเว็บของแต่ละบัญชี — เว็บใหม่ต้องตั้งรหัสใหม่ (รายชื่อบัญชีและสิทธิ์ยังอยู่ในตาราง profiles)",
  "รหัสลับที่ใช้เชื่อมต่อ เช่น ไลน์ร้าน ลิงก์ช่าง ลิงก์เซลล์ — ตั้งใหม่ได้ในเว็บ",
];

/** @param {{ made_at: string, made_by?: string, source?: string, tables: { name: string, rows: number, expected: number|null }[], redacted?: string[], changed?: string[] }} m */
export function readmeText(m) {
  const total = m.tables.reduce((s, t) => s + t.rows, 0);
  const diff = m.tables.filter((t) => t.expected != null && t.expected !== t.rows);
  const L = [
    "ไฟล์สำรองข้อมูลระบบ JR Aluminium",
    `สำรองเมื่อ ${m.made_at}${m.made_by ? ` โดย ${m.made_by}` : ""}${m.source ? ` จาก ${m.source}` : ""}`,
    `รวม ${m.tables.length} ตาราง ${total.toLocaleString("en-US")} แถว`,
    "",
    "ในไฟล์นี้มีอะไร",
    `- ${FILE_EXCEL}  เปิดด้วย Excel ดูได้เลย มี 4 แผ่น: ลูกค้า คิวงาน ใบเสนอราคา รายการในใบเสนอราคา`,
    "- โฟลเดอร์ data  ข้อมูลดิบครบทุกตาราง ทุกช่อง ตารางละ 1 ไฟล์ (.json) ใช้ตั้งต้นเว็บใหม่หรือกู้ข้อมูล",
    "- โฟลเดอร์ schema  โครงสร้างของแต่ละตาราง ว่ามีช่องอะไร ชนิดอะไร ช่องไหนโยงไปตารางไหน",
    `- ${FILE_MANIFEST}  สารบัญสำหรับโปรแกรม (จำนวนแถวของแต่ละตาราง)`,
    "",
    "วิธีเก็บ",
    "- เก็บไฟล์นี้ทั้งก้อน ไม่ต้องแตกไฟล์ ไม่ต้องเปลี่ยนชื่อ",
    "- เก็บแยกโฟลเดอร์ตามรอบ ไม่เขียนทับของรอบก่อน",
    "- ในไฟล์มีข้อมูลส่วนตัวลูกค้า เก็บในที่ที่เปิดได้เฉพาะคนที่เกี่ยวข้อง",
    "",
    "ถ้าต้องเอาไปตั้งต้นเว็บใหม่ (v2) หรือกู้ข้อมูล",
    "- ส่งไฟล์นี้ทั้งก้อนให้คนทำเว็บ ข้อมูลในโฟลเดอร์ data เป็นรูปแบบกลาง (JSON) ระบบไหนก็อ่านได้",
    "- ไฟล์ในโฟลเดอร์ schema บอกโครงสร้างเดิม ใช้จับคู่ช่องเข้ากับระบบใหม่",
    "- เลขอ้างอิงระหว่างตาราง (เช่น ใบเสนอราคาใบไหนของลูกค้าคนไหน) อยู่ครบ ใส่กลับแล้วโยงกันได้",
    "- บัญชีเข้าเว็บต้องสร้างใหม่ในเว็บใหม่ (ในไฟล์มีรายชื่อและสิทธิ์ ไม่มีรหัสผ่าน)",
    "",
    "หมายเหตุสำหรับคนทำเว็บ",
    "- data/<ตาราง>.json = รายการแถวทั้งตาราง เรียงตามรหัสหลัก ค่าเป็นแบบที่ฐานข้อมูลตอบ (วันเวลาเป็นข้อความ ISO ช่อง json เป็นข้อมูลซ้อน)",
    "- schema/schema.json = ช่อง ชนิด รหัสหลัก ช่องที่โยงตารางอื่น ค่าที่เลือกได้ ค่าตั้งต้น ช่องบังคับ (ไม่มี index trigger สิทธิ์การเข้าถึง — ดูได้จากไฟล์ supabase/migrations ในโค้ดของเว็บเดิม)",
    "- บัญชีเข้าเว็บ (auth.users) ไม่อยู่ในไฟล์ ช่อง profiles.id และช่อง created_by ต่าง ๆ อ้างเลขบัญชีเดิม ต้องสร้างบัญชีใหม่แล้วจับคู่เลขเอง",
    "- ช่องเลขรันอัตโนมัติ ใส่ค่าเดิมกลับแล้วต้องตั้งเลขรันถัดไปใหม่",
    "- แถวใน app_config ที่ value เป็น " + JSON.stringify(REDACTED) + " คือรหัสลับที่ไม่ได้สำรอง ห้ามนำเข้า ให้ตั้งค่าใหม่ (รายชื่ออยู่ใน manifest.json ช่อง redacted)",
    "- ถ้าตอนสำรองมีคนบันทึกงานอยู่ ข้อมูลที่บันทึกในช่วงนั้นอาจมาไม่ครบชุด (เช่น มีใบเสนอราคาแต่รายการยังไม่มา) ดู manifest.json ช่อง changed_during_backup",
    "",
    "ที่ไม่ได้อยู่ในไฟล์นี้",
    ...NOT_INCLUDED.map((s) => `- ${s}`),
  ];
  if (m.redacted?.length) L.push("", "ช่องที่ปิดค่าไว้ (เป็นรหัสลับ)", ...m.redacted.map((s) => `- ${s}`));
  if (diff.length) L.push("", "ตารางที่จำนวนแถวต่างจากที่นับไว้ตอนเริ่ม (มีคนบันทึกงานระหว่างที่สำรอง)", ...diff.map((t) => `- ${t.name}: นับไว้ ${t.expected} ได้มา ${t.rows}`));
  if (m.changed?.length) L.push("", "ตารางที่มีคนบันทึกงานระหว่างที่สำรอง", ...m.changed.map((s) => `- ${s}`));
  return L.join("\r\n") + "\r\n";
}

export function schemaText(tables) {
  return tables.map((t) => [`[${t.name}]`, ...(t.columns.length ? t.columns.map((c) => `  ${c.name}  ${c.type}${c.pk ? "  (รหัสหลัก)" : ""}${c.required && !c.pk ? "  (บังคับ)" : ""}${c.fk ? `  -> ${c.fk}` : ""}${c.enum ? `  [${c.enum.join(" | ")}]` : ""}${c.default != null ? `  ตั้งต้น ${c.default}` : ""}`) : ["  (อ่านโครงสร้างไม่ได้ — ดูชื่อช่องจากไฟล์ข้อมูล)"])].join("\r\n")).join("\r\n\r\n") + "\r\n";
}

/** เขียน 1 ตารางลง zip เป็น JSON array ทีละหน้า (ไม่ถือทั้งตารางเป็นข้อความก้อนเดียว) — pages = async iterable ของแถว */
export async function writeTableJson(zw, table, pages) {
  let n = 0;
  await zw.add(dataFile(table), async (write) => {
    await write(utf8("["));
    for await (const rows of pages) {
      for (const r of rows) { await write(utf8((n ? ",\n" : "\n") + JSON.stringify(r))); n++; }
    }
    await write(utf8(n ? "\n]\n" : "]\n"));
  });
  return n;
}
