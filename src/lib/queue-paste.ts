// วางข้อความลูกค้า → เติมฟอร์มคิวอัตโนมัติ (ย้ายออกจาก QueueModal.tsx 20 พ.ย.69 ให้ทดสอบได้ด้วย scripts/verify-lead-source.mjs)
//   ⚠ แก้ไฟล์นี้ต้องรัน: node scripts/verify-lead-source.mjs  และ  node scripts/verify-phones.mjs
import { parseLeadCode, stripLeadCode } from "./queue";
import { parsePhones, formatPhoneList, type PhoneEntry } from "./phone";

// แยกข้อมูลจาก "ข้อความที่วางมา" → ชื่อ/เบอร์/ที่อยู่/ลิงก์แมพ/ช่องทาง (heuristic · เว้นวันนัดให้กรอกเอง)
export type ParsedContact = { customer_name?: string; tel?: string; address?: string; location_url?: string; contact_channel?: string; line_contact?: string; lead_source?: string; lead_source_code?: string };
// บรรทัดที่เป็น "ข้อความทักจากแอด" (ไม่ใช่ชื่อลูกค้า) เช่น "สนใจหน้าต่างบานยกครับ" — ใช้ตอนตัดรหัสแอดออกแล้วเหลือข้อความ
const AD_GREETING_RE = /สนใจ|สอบถาม|ขอราคา|ขอทราบ|รายละเอียด|ครับ|ค่ะ|คะ\s*$|คับ\s*$|จ้า\s*$|hello|interested/i;
// ป้ายที่คนชอบพิมพ์นำ/ตามชื่อ ไม่ใช่ส่วนของชื่อ (4 ธ.ค.69): "คุณสมชาย โทร 081…" → "คุณสมชาย" · "ชื่อ สมชาย" → "สมชาย" · "โทร: 081…" → ว่าง (ไปหาชื่อบรรทัดอื่น)
const TEL_LABEL_RE = /(^|[\s,·|])(เบอร์โทรศัพท์|เบอร์โทร|เบอร์ติดต่อ|เบอร์มือถือ|โทรศัพท์|มือถือ|เบอร์|โทร|tel|phone|mobile)[\s.:：]*$/i;
const NAME_LABEL_RE = /^(ชื่อลูกค้า|ชื่อ-สกุล|ชื่อ - สกุล|ชื่อ|name)(\s*[:：]\s*|\s+)/i;
const TRIM_RE = /^[·|,\-–\s]+|[·|,\-–\s]+$/g;
const cleanName = (raw: string) => raw.replace(TRIM_RE, "").replace(TEL_LABEL_RE, "").replace(TRIM_RE, "").replace(NAME_LABEL_RE, "").replace(TRIM_RE, "").trim();
const ADDR_RE = /(เลขที่|หมู่ ?\d|หมู่บ้าน|ซอย|ถ\.|ถนน|ตำบล|ต\.|อำเภอ|อ\.|จังหวัด|จ\.|แขวง|เขต|กรุงเทพ|\d{5})/;
export function parseContactBlob(text: string): ParsedContact {
  const out: ParsedContact = {};
  const urlRe = /(https?:\/\/[^\s]+)/i;
  let lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return out;

  // (0175) รหัสแอดในวงเล็บท้ายบรรทัด เช่น "สนใจหน้าต่างบานยกครับ (A12)" → รหัส + เดาที่มาจากตัวอักษรนำ (A/T/Y/G)
  //   ไม่เจอ = ไม่เติมอะไร (ห้ามเดา) · ข้ามบรรทัดที่อยู่ (กัน "คอนโด … (A2)" ถูกอ่านเป็นรหัส)
  //   เจอแล้วตัดรหัสออกจากบรรทัดนั้น — ถ้าที่เหลือเป็นข้อความทัก ("สนใจ…ครับ") ทิ้งทั้งบรรทัด ไม่ให้กลายเป็นชื่อลูกค้า
  //   ⚠ ตัดเบอร์โทรออกก่อนเช็คว่าเป็นบรรทัดที่อยู่ — เบอร์ไม่มีขีด (0812345678) มีเลข 5 หลักติดกัน จะถูกมองเป็นรหัสไปรษณีย์
  const lead = parseLeadCode(lines.join("\n"), (l) => ADDR_RE.test(l.replace(/0\d[\d\s\-]{7,11}\d/g, " ")));
  if (lead) {
    out.lead_source_code = lead.code;
    out.lead_source = lead.source;
    const rest = stripLeadCode(lines[lead.line]);
    //   (บรรทัดนั้นมีเบอร์โทรอยู่ด้วย → เก็บไว้ ไม่ให้เบอร์หาย)
    const keep = !!rest && (!AD_GREETING_RE.test(rest) || /0\d[\d\s\-]{7,11}\d/.test(rest));
    lines = lines.flatMap((l, i) => (i !== lead.line ? [l] : keep ? [rest] : []));
    if (!lines.length) return out;
  }

  // ลิงก์แมพ (เอาลิงก์แรก · ถ้าเป็นลิงก์แมพยิ่งชัวร์)
  let mapUrl = "";
  for (const l of lines) { const m = l.match(urlRe); if (m) { mapUrl = m[1]; if (/goo\.gl|maps|map/i.test(m[1])) break; } }
  if (mapUrl) out.location_url = mapUrl;

  // เบอร์โทร (0xx-xxx-xxxx / 0xxxxxxxxx) — ข้ามบรรทัดที่เป็นลิงก์
  const phoneRe = /0\d[\d\s\-]{7,11}\d/;
  let phone = "";
  for (const l of lines) { if (urlRe.test(l)) continue; const m = l.match(phoneRe); if (m) { phone = m[0].trim(); break; } }
  // หลายเบอร์ (เจ้าของสั่ง 14 ธ.ค.69 — เดิมเอาแค่เบอร์แรก เบอร์ที่เหลือไหลไปอยู่ช่องชื่อ):
  //   "เบอร์1, เบอร์2" · "เบอร์1/เบอร์2/เบอร์3" · "เบอร์1, เบอร์2 (ชื่อเจ้าของเบอร์2)" · "เบอร์1/เบอร์2(ชื่อ)" · เว้นวรรคอิสระ · เบอร์อยู่คนละบรรทัดก็ได้
  //   เจอ ≥ 2 เบอร์ → เติมช่องเบอร์เป็น "081-…, 082-… (ชื่อ)" · ชื่อลูกค้า = ข้อความที่เหลือบนบรรทัดเบอร์ · ที่อยู่บนบรรทัดเบอร์ยังเข้าช่องที่อยู่
  //   เบอร์เดียวธรรมดา → ทางเดิมทุกอย่าง (ผลเท่าเดิม)
  const multi: PhoneEntry[] = [];
  const phoneRest = new Map<number, string>();
  lines.forEach((l, i) => {
    if (urlRe.test(l)) return;
    const r = parsePhones(l, { looseNotes: false });
    if (!r.phones.length) return;
    phoneRest.set(i, r.rest);
    for (const p of r.phones) {
      const ex = multi.find((x) => x.digits === p.digits);
      if (!ex) multi.push({ ...p });
      else if (p.note && !ex.note) ex.note = p.note;
    }
  });
  const isMulti = multi.length >= 2;
  if (isMulti) out.tel = formatPhoneList(multi);
  else if (phone) out.tel = phone;
  const onPhoneLine = (l: string, i: number) => (isMulti ? phoneRest.has(i) : !!phone && l.includes(phone));

  // ช่องทาง + ชื่อ/handle (FB / Line / IG) — คิวรองรับ LINE/FB (IG เก็บชื่อไว้ ไม่เปลี่ยนช่อง)
  const chanRe = /^(fb|facebook|เฟส\S*|เฟซ\S*|line|ไลน์|ig|instagram|อินสตา\S*)\b[\s:：]*(.*)$/i;
  for (const l of lines) {
    const m = l.match(chanRe); if (!m) continue;
    const key = m[1].toLowerCase();
    if (/fb|face|เฟส|เฟซ/.test(key)) out.contact_channel = "FB";
    else if (/line|ไลน์/.test(key)) out.contact_channel = "LINE";
    const handle = (m[2] ?? "").trim();
    if (handle) out.line_contact = handle;
    break;
  }

  // ที่อยู่ — บรรทัดที่มีคำบอกที่อยู่ (ไม่ใช่ลิงก์/ช่องทาง/บรรทัดเบอร์)
  const addrRe = ADDR_RE;
  const addrLines = lines.flatMap((l, i) => {
    if (urlRe.test(l) || chanRe.test(l)) return [];
    if (!onPhoneLine(l, i)) return addrRe.test(l) ? [l] : [];
    if (!isMulti) return [];
    //   (หลายเบอร์) บรรทัดที่อยู่ที่มีเบอร์ปนอยู่ เช่น "99/1 ซอย 5 โทร 02-…" → ตัดเบอร์ออก ที่เหลือยังเป็นที่อยู่
    const r = (phoneRest.get(i) ?? "").replace(TEL_LABEL_RE, "").trim();
    return r && addrRe.test(r) ? [r] : [];
  });
  if (addrLines.length) out.address = addrLines.join(" ");

  // ชื่อลูกค้า — บรรทัดที่มีเบอร์ (ตัดเบอร์ออก) หรือบรรทัดแรกที่ไม่ใช่ที่อยู่/ลิงก์/ช่องทาง
  let name = "";
  if (isMulti) {
    //   ข้อความที่เหลือบนบรรทัดเบอร์ (ตัดเบอร์ + ชื่อเจ้าของเบอร์ออกแล้ว) — ข้ามถ้าเป็นที่อยู่
    for (const r of phoneRest.values()) { if (addrRe.test(r)) continue; name = cleanName(r.replace(/[·|,]/g, " ")); if (name) break; }
  } else if (phone) { const pl = lines.find((l) => l.includes(phone)); if (pl) name = cleanName(pl.replace(phone, "").replace(/[·|,]/g, " ")); }
  //   บรรทัดเบอร์เหลือแค่ป้าย ("โทร: 081…") → ชื่ออยู่บรรทัดอื่น
  if (!name) name = cleanName(lines.find((l, i) => !urlRe.test(l) && !chanRe.test(l) && !addrRe.test(l) && !onPhoneLine(l, i)) ?? "");
  if (name) out.customer_name = name;

  return out;
}
