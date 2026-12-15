import { writeXlsx, Q as S, type Row, type SheetSpec } from "./xlsx-write";
import { DEFAULT_FOOTER_NOTES, lineTotalOf, sumItems, netTotal } from "./engine.mjs";

/**
 * ประกอบ "ใบเสนอราคางานพื้น" เป็นไฟล์ Excel ตามฟอร์มช่าง
 * โครงเดียวกับหน้าพิมพ์ (FloorQuoteSheet) เป๊ะ — คนละสื่อ แต่ต้องออกมาเหมือนกัน (สี ลำดับ เส้น ลายเซ็น)
 *
 * ⚠ ไฟล์นี้อัปกลับเข้าเว็บได้ (ตรวจคำผิดใหม่ / ช่างแก้แล้วส่งคืน) — ตัวอ่านคือ parseOwnForm ใน import-quote.ts
 *   ย้ายคอลัมน์ / เปลี่ยนหัวตาราง / เปลี่ยนป้ายยอดรวม ต้องแก้ตัวอ่านคู่กัน · ด่าน: verify-floor ชุด ⑬
 * ยอดเป็นสูตรจริง — แก้ปริมาณ/ราคาใน Excel แล้วยอดขยับเอง
 */

export type XlsxItem = {
  group_label?: string;
  name: string;
  qty: number;
  unit: string;
  material_price?: number | null;
  labor_price?: number | null;
  unit_price: number;
  line_total: number;
  remark?: string;
};

export type XlsxQuote = {
  customer: { name: string; address?: string; phone?: string };
  issueDate: string;
  revLabel?: string;
  items: XlsxItem[];
  contractor?: { name?: string; phone?: string; bank_name?: string; bank_acc?: string };
  note?: string;
  /** ส่วนลดเป็นบาท (0146) — มีค่า = เพิ่มแถว รวมเป็นเงิน / ส่วนลด ก่อนยอดสุทธิ เหมือนหน้าพิมพ์ */
  discount?: number;
  /** งวดเงิน — ถ้ามีจะเพิ่มชีต "ใบเบิกงวด" */
  installments?: { label: string; amount: number; work_items?: string; is_final?: boolean }[];
};

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** จัดรายการเป็นหมวด (คงลำดับเดิม) */
function group(items: XlsxItem[]) {
  const order: string[] = [];
  const map = new Map<string, XlsxItem[]>();
  for (const it of items) {
    const g = String(it.group_label ?? "").trim();
    if (!map.has(g)) { map.set(g, []); order.push(g); }
    map.get(g)!.push(it);
  }
  return order.map((label) => {
    const list = map.get(label)!;
    return { label, items: list, subtotal: sumItems(list) };
  });
}

const COLS = 9; // A ลำดับ · B รายการ · C ปริมาณ · D หน่วย · E ค่าวัสดุ · F ค่าแรง · G ราคางาน · H รวมสุทธิ · I หมายเหตุ
const WIDTHS = [6, 40, 9, 8, 11, 11, 12, 14, 11];
const baht = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** ประมาณจำนวนบรรทัดของข้อความที่ตัดคำในช่อง (ช่องที่ผสานเซลล์ Excel ไม่ขยายความสูงให้เอง) — สระบน/ล่าง/วรรณยุกต์ไม่กินที่ */
const linesOf = (text: string, perLine: number) =>
  String(text).split("\n").reduce((a, ln) => a + Math.max(1, Math.ceil(ln.replace(/[ัิ-ฺ็-๎]/g, "").length / perLine)), 0);

export function buildQuoteXlsx(q: XlsxQuote): Buffer {
  const groups = group(q.items);
  const multi = groups.length > 1;
  const total = sumItems(q.items);
  const discount = Math.min(Math.max(0, Number(q.discount) || 0), total);
  const rows: Row[] = [];
  const merges: string[] = [];
  const heights: Record<number, number> = {};

  const blank = (n: number, s?: number): Row => Array.from({ length: n }, () => ({ v: "", s }));
  const push = (r: Row, h?: number) => { rows.push(r); if (h) heights[rows.length] = h; return rows.length; }; // คืนเลขแถว 1-based
  const gap = (h: number) => push(blank(COLS), h);

  // ── หัวเอกสาร ──
  let rn = push([{ v: `เอกสารแสดงปริมาณและราคางานสถาปัตย์${q.revLabel ?? ""}`, s: S.title }, ...blank(COLS - 1)], 28);
  merges.push(`A${rn}:I${rn}`);
  gap(8);
  // ชื่อกับที่อยู่คั่นด้วยเว้นวรรค 3 ช่อง → ตอนอัปกลับแยกคืนได้ตรงตัว
  const addr = [q.customer.name, q.customer.address].map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).join("   ");
  rn = push([{ lead: "รายการงาน  ", v: addr, s: S.info }, ...blank(COLS - 1)], 18 * linesOf("รายการงาน  " + addr, 105));
  merges.push(`A${rn}:I${rn}`);
  rn = push([
    { v: `วันที่ ${q.issueDate}`, s: S.info }, ...blank(4),
    { v: q.contractor?.phone ? `${q.contractor.phone}` : "", s: S.infoR }, ...blank(3),
  ], 18);
  merges.push(`A${rn}:E${rn}`, `F${rn}:I${rn}`);
  gap(8);

  // ── หัวตาราง (2 ชั้น: ราคา/หน่วย คร่อม 3 ช่อง) ──
  const th = (v: string) => ({ v, s: S.th });
  const h1 = push([
    th("ลำดับ"), th("รายการ"), th("ปริมาณ"), th("หน่วย"), th("ราคา/หน่วย/บาท"), th(""), th(""),
    th("ราคารวมสุทธิ\n(บาท)"), th("หมายเหตุ"),
  ], 18);
  const h2 = push([th(""), th(""), th(""), th(""), th("ค่าวัสดุ"), th("ค่าแรง"), th("ราคางาน"), th(""), th("")], 18);
  for (const c of ["A", "B", "C", "D", "H", "I"]) merges.push(`${c}${h1}:${c}${h2}`);
  merges.push(`E${h1}:G${h1}`);

  // ── รายการ ──
  const money = (v: number | null | undefined) => (v == null ? { v: "-", s: S.dash } : { v: Number(v) || 0, s: S.num });
  const sumRefs: string[] = []; // ช่วงแถวของแต่ละหมวด — ใช้ทำสูตรยอดรวม
  const subRow: number[] = [];
  let tableLines = 2;
  for (const g of groups) {
    if (g.label) {
      const gr = push([{ v: g.label, s: S.group }, ...blank(COLS - 1, S.group)], 18 * linesOf(g.label, 110));
      merges.push(`A${gr}:I${gr}`);
      tableLines++;
    }
    const first = rows.length + 1;
    g.items.forEach((it, i) => {
      const r = rows.length + 1;
      const n = Math.max(linesOf(it.name, 44), linesOf(it.remark ?? "", 11), linesOf(it.unit || "", 8));
      tableLines += n;
      push([
        { v: i + 1, s: S.tdC },
        { v: String(it.name ?? ""), s: S.td },
        { v: Number(it.qty) || 0, s: S.num },
        { v: it.unit || "", s: S.tdC },
        money(it.material_price),
        money(it.labor_price),
        { v: Number(it.unit_price) || 0, s: S.num },
        { v: lineTotalOf(it), s: S.num, f: `ROUND(ROUND(C${r},2)*G${r},2)` },
        { v: it.remark ?? "", s: S.remark },
      ], 4 + 14.5 * n);
    });
    sumRefs.push(`H${first}:H${rows.length}`);
    if (multi) {
      const sr = push([
        { v: `ยอดโดยรวม ${g.label || "(ไม่มีหมวด)"}`, s: S.subLbl }, ...blank(6, S.subLbl),
        { v: g.subtotal, s: S.subNum, f: `SUM(${sumRefs[sumRefs.length - 1]})` }, { v: "", s: S.subNum },
      ], 18);
      merges.push(`A${sr}:G${sr}`);
      subRow.push(sr);
      tableLines++;
    }
  }

  // ── หมายเหตุ ──
  gap(8);
  const extra = String(q.note ?? "").trim();
  for (const [i, n] of [...DEFAULT_FOOTER_NOTES, ...(extra ? [extra] : [])].entries()) {
    const t = (i === 0 ? "หมายเหตุ: " : "") + n;
    const nr = push([{ v: t, s: S.note }, ...blank(COLS - 1)], 2 + 13.5 * linesOf(t, 125));
    merges.push(`A${nr}:I${nr}`);
  }

  // ── ยอดรวม (ชิดขวาใต้หมายเหตุ เหมือนหน้าพิมพ์) ──
  gap(8);
  const sumRow = (label: string, v: number, f: string, sl: number, sn: number, h = 18) => {
    const r = push([...blank(3), { v: label, s: sl }, ...blank(3, sl), { v, s: sn, f }, { v: "", s: sn }], h);
    merges.push(`D${r}:G${r}`, `H${r}:I${r}`);
    return r;
  };
  if (multi) groups.forEach((g, i) => sumRow(`ยอดรวม ${g.label || "(ไม่มีหมวด)"}`, g.subtotal, `H${subRow[i]}`, S.sumLbl, S.sumNum, 18 * linesOf(g.label, 34)));
  const all = sumRefs.length ? `SUM(${sumRefs.join(",")})` : "0";
  if (discount > 0) {
    const t = sumRow("รวมเป็นเงิน", total, all, S.sumLbl, S.sumNum);
    const r = push([...blank(3), { v: "ส่วนลด", s: S.sumLbl }, ...blank(3, S.sumLbl), { v: -discount, s: S.discNum }, { v: "", s: S.discNum }], 18);
    merges.push(`D${r}:G${r}`, `H${r}:I${r}`);
    sumRow("ยอดโดยรวมสุทธิ", netTotal(total, discount), `H${t}+H${r}`, S.grandLbl, S.grandNum, 24);
  } else sumRow("ยอดโดยรวมสุทธิ", netTotal(total, 0), all, S.grandLbl, S.grandNum, 24);

  // ── ลายเซ็น (ชื่อ → ช่องเซ็น → เส้น → ตำแหน่ง → วันที่) ──
  gap(40);
  const sign = (l: string, r: string, s: number, h: number) => {
    const n = push([{ v: l, s }, { v: "", s }, ...blank(2), { v: r, s }, ...blank(3, s), { v: "" }], h);
    merges.push(`A${n}:B${n}`, `E${n}:H${n}`);
  };
  sign(q.contractor?.name || "ผู้รับจ้าง", q.customer.name || "ลูกค้า", S.sig, 18);
  gap(38);
  sign("ผู้รับจ้าง", "ผู้ว่าจ้าง", S.sigLine, 20);
  sign("วันที่ ........./........./.........", "วันที่ ........./........./.........", S.sigDate, 16);

  const sheets: SheetSpec[] = [{
    name: "ใบเสนอราคา", rows, widths: WIDTHS, merges, heights, paper: true,
    ...(tableLines > 42 ? { repeatRows: [h1, h2] as [number, number] } : {}), // ตารางยาวเกินหน้า → หัวตารางซ้ำหน้าถัดไป
  }];

  // ── ชีตใบเบิกงวด (ถ้ามี) — ตามหน้าพิมพ์ installments/print ──
  if (q.installments?.length) {
    const ir: Row[] = [];
    const im: string[] = [];
    const ih: Record<number, number> = {};
    const iblank = (n: number, s?: number): Row => Array.from({ length: n }, () => ({ v: "", s }));
    const ipush = (r: Row, h?: number) => { ir.push(r); if (h) ih[ir.length] = h; return ir.length; };
    // แถวเต็มความกว้าง · indent = เว้นคอลัมน์ A ไว้
    const line = (text: string, s: number, indent = false) => {
      const n = ipush(indent ? [{ v: "" }, { v: text, s }, ...iblank(3)] : [{ v: text, s }, ...iblank(4)], 19 * linesOf(text, indent ? 88 : 95));
      im.push(`${indent ? "B" : "A"}${n}:E${n}`);
      return n;
    };

    ih[line(`ใบเบิกงวดงานพื้น ${q.customer.name}${q.revLabel ?? ""}`, S.title)] = 28;
    ipush(iblank(5), 14);
    for (const inst of q.installments) {
      const lines = String(inst.work_items ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
      if (lines.length) {
        line(`${inst.label} มีรายการดังนี้`, S.infoB);
        lines.forEach((ln, i) => line(`${i + 1}. ${ln}`, S.info, true));
        line(inst.is_final
          ? `งานแล้วเสร็จตามรายการดังกล่าว จึงขอส่งงาน และเก็บเงินส่วนที่เหลือ งวดสุดท้าย ${baht(inst.amount)} บาท`
          : `งานแล้วเสร็จตามรายการดังกล่าว จึงขอเบิก${inst.label} เป็นเงิน ${baht(inst.amount)} บาท`, S.info);
      } else line(`${inst.label}  ${baht(inst.amount)} บาท`, S.infoB);
      ipush(iblank(5), 12);
    }

    const sum = r2(q.installments.reduce((a, i) => a + (Number(i.amount) || 0), 0));
    let n = ipush([...iblank(2), { v: "รวมทุกงวด", s: S.grandLbl }, { v: sum, s: S.grandNum }, { v: "", s: S.grandNum }], 24);
    im.push(`D${n}:E${n}`);
    ipush(iblank(5), 16);
    line("ชำระโดย", S.infoB);
    line(`ชื่อบัญชี ${q.contractor?.name ?? "—"}`, S.info);
    line(`เลขบัญชี ${q.contractor?.bank_acc ?? "—"} ${q.contractor?.bank_name ?? ""}`, S.info);
    if (q.contractor?.phone) line(`เบอร์โทร ${q.contractor.phone}`, S.info);
    ipush(iblank(5), 40);
    const isign = (l: string, r: string, s: number, h: number) => {
      n = ipush([{ v: l, s }, { v: "", s }, { v: "" }, { v: r, s }, { v: "", s }], h);
      im.push(`A${n}:B${n}`, `D${n}:E${n}`);
    };
    isign(q.contractor?.name || "..............................", "..............................", S.sig, 18);
    isign(q.issueDate, q.issueDate, S.sigDate, 16);
    isign("ผู้รับจ้าง", "ผู้ว่าจ้าง", S.sigLine, 20);

    sheets.push({ name: "ใบเบิกงวด", rows: ir, widths: [5, 44, 16, 24, 20], merges: im, heights: ih, paper: true });
  }

  return writeXlsx(sheets);
}
