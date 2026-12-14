/**
 * Thai phone number utilities (0044)
 *
 * formatThaiPhone — รับ raw string, คืน formatted:
 *   10 หลัก → XXX-XXX-XXXX
 *   9  หลัก → XX-XXX-XXXX
 *   อื่นๆ   → เลขล้วน (ไม่ใส่ขีด)
 *   หลายเบอร์ (14 ธ.ค.69) → "081-234-5678, 082-345-6789 (ชื่อเจ้าของเบอร์)"
 *
 * normalizePhone — ตัดทุกอักขระที่ไม่ใช่ตัวเลข
 *   ใช้ฝั่ง server/dedup
 *
 * หลายเบอร์ในช่องเดียว (เจ้าของสั่ง 14 ธ.ค.69 — คิว 22 ธ.ค. ใส่ 2 เบอร์แล้วเลขติดกันเป็นก้อน 20 หลัก):
 *   รับได้ทุกแบบ เว้นวรรคอิสระ:  เบอร์1, เบอร์2  ·  เบอร์1/เบอร์2/เบอร์3
 *                                 เบอร์1, เบอร์2 (ชื่อ)  ·  เบอร์1/เบอร์2(ชื่อ)
 *                                 เบอร์ติดกันไม่มีตัวคั่น (08123456780823456789) ก็แยกให้
 *   เก็บเป็นรูปเดียวเสมอ: คั่นด้วย ", " · ชื่อเจ้าของเบอร์อยู่ในวงเล็บหลังเบอร์
 *   ⚠ เบอร์แรก = เบอร์หลัก (ปุ่มโทร / จับคู่ลูกค้าเก่าตอนประเมินเสร็จ ใช้เบอร์แรก · ดู 0178)
 *   ⚠ แก้ไฟล์นี้ต้องรัน: node scripts/verify-phones.mjs  และ  node scripts/verify-lead-source.mjs
 */

export function normalizePhone(raw: string | null | undefined): string {
  return (raw ?? "").replace(/[^0-9]/g, "");
}

export type PhoneEntry = { digits: string; note: string };

function fmtDigits(digits: string): string {
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 9) return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  return digits;
}

const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";
const isDigit = (c: string) => c >= "0" && c <= "9";
// ตัวคั่น "ในเบอร์เดียวกัน" (081-234-5678 / 081 234 5678) — ไม่รวมจุด (กัน "0.9 2.1" ในข้อความวางถูกอ่านเป็นเบอร์)
const INNER_SEP = " \t -–";
// ตัวคั่น "ระหว่างเบอร์"
const HARD_SEP = ",/;|\n\r";
const JOIN_WORDS = ["และ", "หรือ", "กับ", "and", "or"];
const HAS_LETTER = /[A-Za-zก-ฺเ-๎]/;
// ป้ายนำหน้าที่ไม่ใช่ชื่อเจ้าของเบอร์: "โทร", "เบอร์ที่ 2:", "Tel."
const NOTE_LABEL_RE = /^(?:\d{1,2}\s*)?(เบอร์โทรศัพท์|เบอร์โทร|เบอร์ติดต่อ|เบอร์มือถือ|โทรศัพท์|มือถือ|เบอร์|โทร|tel|phone|mobile)\.?\s*(ที่)?\s*\d{0,2}\s*[:：.)\-]*\s*/i;
const NOTE_TRIM_RE = /^[\s:：\-–·.,()[\]]+|[\s:：\-–·.,()[\]]+$/g;

function cleanNote(raw: string): string {
  let s = raw.replace(/[()[\]]/g, " ").replace(/\s+/g, " ").replace(NOTE_TRIM_RE, "");
  for (let i = 0; i < 3; i++) {
    const next = s.replace(NOTE_LABEL_RE, "").replace(NOTE_TRIM_RE, "");
    if (next === s) break;
    s = next;
  }
  if (HAS_LETTER.test(s)) return s.slice(0, 60);
  //   ไม่มีตัวหนังสือ: เลข ≥ 2 หลัก (พิมพ์เบอร์ที่ 2 ค้างครึ่งทาง / เลขต่อภายใน) → เก็บไว้ให้เห็น ไม่ตัดทิ้งเงียบ ๆ · เลขตัวเดียว ("1.", "…5678-9") ทิ้ง
  const d = s.replace(/[^0-9]/g, "");
  return d.length >= 2 ? d : "";
}

// เบอร์ไทยที่ "ถูกรูป": ขึ้นต้น 0 ตามด้วย 2–9 · มือถือ (06/08/09) 10 หลัก · เบอร์บ้าน 9 หลัก
const isThaiPhone = (d: string) => (d.length === 9 || d.length === 10) && d[0] === "0" && d[1] >= "2" && d[1] <= "9";

type Tok =
  | { k: "phone"; digits: string; valid: boolean }
  | { k: "paren"; text: string }
  | { k: "sep"; text: string }
  | { k: "text"; text: string };

// แยกก้อนตัวเลข (เลข + ตัวคั่นในเบอร์) เป็นรายการ "เบอร์ / เลขอื่น" — gap[i] = มีตัวคั่นก่อนเลขตัวที่ i
//   เดินทีละเบอร์: มือถือ (06/08/09) 10 หลัก · เบอร์บ้าน 9 หลัก
//   ตัดเบอร์ได้เมื่อ "จบพอดี / มีตัวคั่นกั้น / ตัวถัดไปขึ้นเบอร์ใหม่ได้" — ขึ้นเบอร์ไม่ได้ = เก็บเลขช่วงนั้นไว้ทั้งก้อน
//   (ยาว ≥ 7 = เบอร์แปลกรูป คงเลขล้วนเหมือนเดิม · สั้น = เลขอื่น เช่น "ต่อ 5") จนถึงจุดที่ขึ้นเบอร์ใหม่ได้ — ไม่ตัดเลขทิ้งเงียบ ๆ
type RunItem = { digits: string; phone: boolean };
function scanRun(d: string, gap: boolean[]): RunItem[] {
  const startsAt = (p: number) => p + 1 < d.length && d[p] === "0" && d[p + 1] >= "2";
  // เบอร์ที่ขึ้นตรงตำแหน่ง p จบที่ไหน (-1 = ขึ้นไม่ได้)
  const phoneEnd = (p: number): number => {
    if (!startsAt(p)) return -1;
    const end = p + ("689".includes(d[p + 1]) ? 10 : 9);
    if (end > d.length) return -1;
    if (end === d.length || gap[end]) return end;
    return end + 9 <= d.length && startsAt(end) ? end : -1;   // เลขติดกันไม่มีตัวคั่น: ตัวถัดไปต้องขึ้นเบอร์ใหม่ได้
  };
  const out: RunItem[] = [];
  let at = 0;
  while (at < d.length) {
    const end = phoneEnd(at);
    if (end > 0) { out.push({ digits: d.slice(at, end), phone: true }); at = end; continue; }
    let stop = at + 1;
    while (stop < d.length && !(gap[stop] && phoneEnd(stop) > 0)) stop++;
    const g = d.slice(at, stop);
    out.push({ digits: g, phone: g.length >= 7 });
    at = stop;
  }
  return out;
}

function tokenize(input: string): Tok[] {
  const s = input.replace(/[๐-๙]/g, (c) => String(THAI_DIGITS.indexOf(c)))
    // วงเล็บที่ข้างในเป็นเลขล้วน = ส่วนของเบอร์ เช่น "(02) 123-4567" · "(081) 234-5678" → ถอดวงเล็บ (ไม่งั้นรหัสพื้นที่หาย)
    .replace(/[(（]\s*([0-9][0-9 \t\u00A0\-–]*)[)）]/g, " $1 ");
  const toks: Tok[] = [];
  let buf = "";
  const flush = () => {
    if (!buf.trim()) { buf = ""; return; }   // ช่องว่างล้วน = ไม่นับเป็นข้อความ
    const t = buf.trim().toLowerCase();
    toks.push(JOIN_WORDS.includes(t) ? { k: "sep", text: buf } : { k: "text", text: buf });
    buf = "";
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (isDigit(c)) {
      // เก็บก้อนตัวเลข (ข้ามตัวคั่นในเบอร์ได้ ถ้าหลังตัวคั่นยังเป็นเลข)
      let digits = "";
      const gap: boolean[] = [];
      let j = i;
      let sawSep = false;
      while (j < s.length) {
        if (isDigit(s[j])) { gap.push(sawSep); digits += s[j]; sawSep = false; j++; continue; }
        let k = j;
        while (k < s.length && INNER_SEP.includes(s[k])) k++;
        if (k > j && k < s.length && isDigit(s[k])) { sawSep = true; j = k; continue; }
        break;
      }
      // +66 81 234 5678 → 081 234 5678
      const plus = buf.trimEnd().endsWith("+");
      if (plus && digits.startsWith("66") && digits.length >= 10) {
        //   "+66 (0) 81 …" มี 0 ตามมาอยู่แล้ว → ไม่เติมซ้ำ
        if (digits[2] === "0") { digits = digits.slice(2); gap.splice(0, 2); }
        else { digits = "0" + digits.slice(2); gap.splice(0, 2, false); }
        buf = buf.trimEnd().slice(0, -1);
      }
      for (const it of scanRun(digits, gap)) {
        if (it.phone) { flush(); toks.push({ k: "phone", digits: it.digits, valid: isThaiPhone(it.digits) }); }
        else buf += (digits.length < 7 ? s.slice(i, j) : ` ${it.digits} `);   // เลขสั้น ๆ ("ต่อ 12", "เบอร์ 2") = ข้อความ
      }
      i = j;
      continue;
    }
    if (c === "(" || c === "（") {
      flush();
      let j = i + 1;
      while (j < s.length && s[j] !== ")" && s[j] !== "）") j++;
      toks.push({ k: "paren", text: s.slice(i + 1, j) });
      i = Math.min(s.length, j + 1);
      continue;
    }
    if (HARD_SEP.includes(c)) { flush(); toks.push({ k: "sep", text: c }); i++; continue; }
    buf += c;
    i++;
  }
  flush();
  return toks;
}

/**
 * แยกเบอร์โทรออกจากข้อความ
 *   looseNotes = true (ค่าเริ่ม · ใช้กับ "ช่องเบอร์โทร"): ข้อความที่ไม่ใช่เบอร์ = ชื่อเจ้าของเบอร์ (ในวงเล็บหรือไม่ก็ได้)
 *   looseNotes = false (ใช้กับ "ข้อความที่วางทั้งก้อน"): เฉพาะวงเล็บที่ตามหลังเบอร์ = ชื่อเจ้าของเบอร์ ·
 *     ข้อความอื่นคืนใน rest (เช่น ชื่อลูกค้าที่อยู่บรรทัดเดียวกับเบอร์) · รับเฉพาะเบอร์ที่ถูกรูป (กันเลขอื่นในข้อความ)
 */
export function parsePhones(raw: string | null | undefined, opts: { looseNotes?: boolean } = {}): { phones: PhoneEntry[]; rest: string } {
  const loose = opts.looseNotes !== false;
  const src = String(raw ?? "");
  let toks = tokenize(src);
  if (!loose) toks = toks.map((t) => (t.k === "phone" && !t.valid ? { k: "text", text: t.digits } as Tok : t));
  const phones: PhoneEntry[] = [];
  const addNote = (p: PhoneEntry, n: string) => { if (n && !p.note.split(" · ").includes(n)) p.note = p.note ? `${p.note} · ${n}` : n; };
  const restParts: string[] = [];
  let pending = "";
  let last: PhoneEntry | null = null;
  let sepSince = true;        // มีตัวคั่นตั้งแต่เบอร์ล่าสุดไหม (เริ่มต้น = ยังไม่มีเบอร์)
  let textSince = false;      // (โหมดวาง) มีข้อความคั่นระหว่างเบอร์กับวงเล็บไหม
  for (let idx = 0; idx < toks.length; idx++) {
    const t = toks[idx];
    if (t.k === "phone") {
      let e = phones.find((p) => p.digits === t.digits);
      if (!e) { e = { digits: t.digits, note: "" }; phones.push(e); }
      if (pending) { addNote(e, pending); pending = ""; }
      last = e; sepSince = false; textSince = false;
      restParts.push(" ");   // ตำแหน่งที่ตัดเบอร์ออก = ช่องว่าง (ข้อความสองฝั่งไม่ติดกัน)
      continue;
    }
    if (t.k === "sep") {
      sepSince = true;
      if (!loose) {
        // เก็บตัวคั่นไว้เฉพาะที่อยู่ "ระหว่างข้อความกับข้อความ" (เช่น "คุณเอ/คุณบี") — ตัวคั่นระหว่างเบอร์ทิ้ง
        const prev = toks.slice(0, idx).reverse().find((x) => x.k !== "sep");
        const next = toks.slice(idx + 1).find((x) => x.k !== "sep");
        if (prev && next && prev.k !== "phone" && next.k !== "phone") restParts.push(t.text);
      }
      continue;
    }
    if (loose) {
      const n = cleanNote(t.text);
      if (!n) continue;
      if (last && !sepSince) addNote(last, n);
      else pending = pending ? `${pending} ${n}` : n;
      continue;
    }
    // โหมดวาง: วงเล็บที่ตามหลังเบอร์ทันที = ชื่อเจ้าของเบอร์ · อย่างอื่น = ข้อความที่เหลือ
    //   เฉพาะที่หน้าตาเป็นชื่อ (สั้น · ไม่มี : หรือ /) — "(ad:FB01)" / "(ที่อยู่ 99/1 …)" ไม่ใช่ชื่อ ปล่อยเป็นข้อความ
    if (t.k === "paren" && last && !sepSince && !textSince && t.text.trim().length <= 30 && !/[:：/]/.test(t.text)) { addNote(last, cleanNote(t.text)); continue; }
    if (t.text.trim()) textSince = true;
    restParts.push(t.k === "paren" ? `(${t.text})` : t.text);
  }
  if (loose && pending && last) addNote(last, pending);   // "081…, แม่" → ชื่อค้างท้าย = ของเบอร์สุดท้าย
  const rest = phones.length ? (loose ? "" : restParts.join("").replace(/\s+/g, " ").trim()) : src;
  return { phones, rest };
}

export function formatPhoneList(phones: PhoneEntry[]): string {
  return phones.map((p) => fmtDigits(p.digits) + (p.note ? ` (${p.note})` : "")).join(", ");
}

export function formatThaiPhone(raw: string | null | undefined): string {
  const { phones } = parsePhones(raw);
  if (!phones.length) return fmtDigits(normalizePhone(raw));
  return formatPhoneList(phones);
}

/** แตกเป็นบรรทัดละเบอร์ (ไว้โชว์ในตาราง) — อ่านไม่ออก = คืนข้อความเดิมบรรทัดเดียว */
export function phoneLines(raw: string | null | undefined): string[] {
  const { phones } = parsePhones(raw);
  if (phones.length) return phones.map((p) => formatPhoneList([p]));
  const t = String(raw ?? "").trim();
  return t ? [t] : [];
}

/** เบอร์หลัก (เบอร์แรก) เป็นเลขล้วน — ใช้ทำลิงก์โทร / ค้นหา · ไม่มีเบอร์ = "" */
export function primaryPhoneDigits(raw: string | null | undefined): string {
  const { phones } = parsePhones(raw);
  return phones.length ? phones[0].digits : normalizePhone(raw);
}

/** รายการเบอร์สำหรับปุ่มโทร (เบอร์ละปุ่ม) */
export function phoneDialList(raw: string | null | undefined): { digits: string; label: string; note: string }[] {
  const { phones } = parsePhones(raw);
  if (phones.length) return phones.map((p) => ({ digits: p.digits, label: fmtDigits(p.digits), note: p.note }));
  const d = normalizePhone(raw);
  return d ? [{ digits: d, label: fmtDigits(d), note: "" }] : [];
}
