// ตรรกะฟอร์ม "นามออกบิล" ในทะเบียนลูกค้า — แยกข้อมูล บุคคลธรรมดา / นิติบุคคล ไม่ให้ทับกัน
// ─────────────────────────────────────────────────────────────────────────────
// เจ้าของ 3 ธ.ค.69: "ทะเบียนลูกค้าที่กรอก นิติบุคคล / บุคคลธรรมดา ต้องแยกข้อมูลกันได้ ไม่รวมกัน"
//   เดิม: ฟอร์มมีข้อมูลชุดเดียว ปุ่ม บุคคลธรรมดา/นิติบุคคล แค่เปลี่ยน "ประเภท" ของชุดนั้น
//         → เปิดแก้ "คุณนัท" (บุคคล) แล้วกดนิติบุคคล พิมพ์ชื่อบริษัท บันทึก = นามคุณนัทถูกทับเป็นบริษัท (ข้อมูลบุคคลหาย)
//   ใหม่: 2 แท็บ = 2 ชุดข้อมูล (2 แถวใน billing_profiles) · สลับแท็บไม่ย้ายข้อมูลข้ามกัน · บันทึกแท็บหนึ่งไม่แตะอีกแท็บ
//   ไฟล์นี้เป็นตรรกะล้วน (ไม่มี React) เพื่อให้ scripts/verify-billing-form.mjs เรียกตรวจได้

export type BillKind = "INDIVIDUAL" | "COMPANY";

export type BillingProfile = {
  id: number;
  kind: BillKind;
  bill_name: string;
  tax_id: string;
  branch: string;
  postal_code: string;
  address: string;
  ship_address: string;
  contact_person: string;
  phone: string;
  is_default: boolean;
};

/** ชุดข้อมูลที่กำลังกรอกในแท็บหนึ่ง — มี id = แก้นามเดิม · ไม่มี id = นามใหม่ที่ยังไม่เคยบันทึก */
export type BillDraft = Omit<BillingProfile, "id" | "is_default"> & { id?: number };
export type BillDrafts = Record<BillKind, BillDraft>;

export const BILL_KINDS: BillKind[] = ["INDIVIDUAL", "COMPANY"];
export const kindLabel = (k: BillKind) => (k === "COMPANY" ? "นิติบุคคล" : "บุคคลธรรมดา");
export const otherKind = (k: BillKind): BillKind => (k === "COMPANY" ? "INDIVIDUAL" : "COMPANY");

const DEF_BRANCH = "สำนักงานใหญ่";
/** ช่องที่ผู้ใช้กรอก (ไม่รวม kind/id) */
export const BILL_FIELDS = ["bill_name", "tax_id", "branch", "postal_code", "address", "ship_address", "contact_person", "phone"] as const;
type BillField = (typeof BILL_FIELDS)[number];

const S = (v: unknown) => String(v ?? "");
const normKind = (k: unknown): BillKind => (k === "COMPANY" ? "COMPANY" : "INDIVIDUAL");

export function blankDraft(kind: BillKind): BillDraft {
  return { kind, bill_name: "", tax_id: "", branch: DEF_BRANCH, postal_code: "", address: "", ship_address: "", contact_person: "", phone: "" };
}

/** แถวจากฐานข้อมูล → ชุดข้อมูลในฟอร์ม (ช่องว่าง/null = "") */
export function draftOf(p: BillingProfile): BillDraft {
  return {
    id: p.id, kind: normKind(p.kind), bill_name: S(p.bill_name), tax_id: S(p.tax_id), branch: S(p.branch) || DEF_BRANCH,
    postal_code: S(p.postal_code), address: S(p.address), ship_address: S(p.ship_address), contact_person: S(p.contact_person), phone: S(p.phone),
  };
}

/**
 * เปิดฟอร์ม
 *   target = นามที่กดดินสอ → แท็บของนามนั้น · อีกแท็บ = นามเดิมของอีกประเภท (ถ้ามี) ไม่งั้นเป็นช่องว่างรอกรอกใหม่
 *   target = null (กด "เพิ่มนาม") → 2 แท็บว่าง · เปิดแท็บประเภทที่ลูกค้ายังไม่มี
 */
export function openDrafts(rows: BillingProfile[], target: BillingProfile | null): { tab: BillKind; drafts: BillDrafts } {
  if (!target) {
    const hasInd = rows.some((r) => normKind(r.kind) === "INDIVIDUAL");
    const hasCom = rows.some((r) => normKind(r.kind) === "COMPANY");
    return { tab: hasInd && !hasCom ? "COMPANY" : "INDIVIDUAL", drafts: { INDIVIDUAL: blankDraft("INDIVIDUAL"), COMPANY: blankDraft("COMPANY") } };
  }
  const tab = normKind(target.kind);
  const other = otherKind(tab);
  const otherRow = rows.find((r) => r.id !== target.id && normKind(r.kind) === other);   // rows เรียงนามหลักก่อนแล้ว
  const drafts = { [tab]: draftOf(target), [other]: otherRow ? draftOf(otherRow) : blankDraft(other) } as BillDrafts;
  return { tab, drafts };
}

/** นามใหม่: มีอะไรกรอกไว้ไหม */
function hasContent(d: BillDraft): boolean {
  return BILL_FIELDS.some((f: BillField) => (f === "branch" ? S(d.branch).trim().startsWith("สาขา") : S(d[f]).trim() !== ""));
}

/** ชุดนี้มีของต้องบันทึกไหม (นามเดิม = ต่างจากที่เก็บ · นามใหม่ = มีอะไรกรอก) */
export function isDirty(d: BillDraft, rows: BillingProfile[]): boolean {
  if (!d.id) return hasContent(d);
  const saved = rows.find((r) => r.id === d.id);
  if (!saved) return true;
  const s = draftOf(saved);
  return s.kind !== d.kind || BILL_FIELDS.some((f: BillField) => S(s[f]) !== S(d[f]));
}

/** ตัวข้อมูลที่ส่งบันทึก — ส่งเฉพาะช่องของนาม (ไม่ส่ง is_default: การแก้ข้อมูลต้องไม่ไปสลับนามหลัก) */
export function bodyOf(d: BillDraft): Record<string, string> {
  return {
    kind: d.kind,
    bill_name: S(d.bill_name).trim(),
    tax_id: S(d.tax_id).trim(),
    branch: d.kind === "COMPANY" ? S(d.branch).trim() || DEF_BRANCH : DEF_BRANCH,
    postal_code: S(d.postal_code).trim(),
    address: S(d.address),
    ship_address: S(d.ship_address),
    contact_person: S(d.contact_person),
    phone: S(d.phone),
  };
}

export type SaveOp = { kind: BillKind; method: "POST" | "PATCH"; url: string; body: Record<string, unknown> };

/**
 * วางแผนบันทึก — บันทึก "เฉพาะแท็บที่มีการแก้" (แท็บที่เปิดอยู่ก่อน) · แท็บที่ไม่ได้แตะ ไม่ถูกส่งไปไหน
 *   คืน error + แท็บที่ต้องกลับไปแก้ ถ้ายังบันทึกไม่ได้
 */
export function planSave(drafts: BillDrafts, rows: BillingProfile[], tab: BillKind, customerId: number): { error?: string; errorTab?: BillKind; ops: SaveOp[] } {
  const order: BillKind[] = [tab, otherKind(tab)];
  const dirty = order.filter((k) => isDirty(drafts[k], rows));
  if (dirty.length === 0) {
    if (!drafts[tab].id) return { error: tab === "COMPANY" ? "ใส่ชื่อบริษัท" : "ใส่ชื่อที่ออกบิล", errorTab: tab, ops: [] };
    return { ops: [] };   // นามเดิม ไม่ได้แก้อะไร → ปิดฟอร์มเฉย ๆ
  }
  for (const k of dirty) {
    if (!S(drafts[k].bill_name).trim()) {
      return { error: `แท็บ${kindLabel(k)}ยังไม่ได้ใส่${k === "COMPANY" ? "ชื่อบริษัท" : "ชื่อ-สกุล"}`, errorTab: k, ops: [] };
    }
  }
  // นามใหม่ที่เหมือนนามที่มีอยู่แล้วทุกช่อง = กดซ้ำ/เน็ตหลุดแล้วกดใหม่ → ไม่สร้างแถวซ้ำ
  for (const k of dirty) {
    const d = drafts[k];
    if (d.id) continue;
    const b = bodyOf(d);
    const dup = rows.some((r) => { const rb = bodyOf(draftOf(r)); return Object.keys(b).every((f) => rb[f] === b[f]); });
    if (dup) return { error: `มีนาม${kindLabel(k)} "${b.bill_name}" ข้อมูลเดียวกันนี้อยู่แล้ว — ไม่ต้องเพิ่มซ้ำ`, errorTab: k, ops: [] };
  }
  const ops: SaveOp[] = dirty.map((k) => {
    const d = drafts[k];
    return d.id
      ? { kind: k, method: "PATCH", url: `/api/billing-profiles/${d.id}`, body: { ...bodyOf(d), customer_id: customerId } }   // customer_id = ให้เซิร์ฟเวอร์ตรวจว่าเป็นนามของลูกค้าคนนี้จริง
      : { kind: k, method: "POST", url: "/api/billing-profiles", body: { ...bodyOf(d), customer_id: customerId } };
  });
  return { ops };
}

/**
 * "นามนี้กรอกผิดประเภท" — ย้ายนามเดิม (แถวเดียวกัน id เดิม) ไปอีกแท็บ = เปลี่ยนประเภทของนามนั้น ไม่ได้สร้างนามใหม่
 *   ทำได้เฉพาะเมื่ออีกแท็บยังว่าง (ไม่งั้นจะทับของที่กรอกไว้) · ยังไม่ลงฐานข้อมูลจนกดบันทึก
 */
export function canMoveKind(drafts: BillDrafts, rows: BillingProfile[], tab: BillKind): boolean {
  const o = drafts[otherKind(tab)];
  return !!drafts[tab].id && !o.id && !isDirty(o, rows);
}
export function moveKind(drafts: BillDrafts, tab: BillKind): { tab: BillKind; drafts: BillDrafts } {
  const other = otherKind(tab);
  const moved: BillDraft = { ...drafts[tab], kind: other, branch: other === "COMPANY" ? drafts[tab].branch || DEF_BRANCH : DEF_BRANCH };
  return { tab: other, drafts: { [tab]: blankDraft(tab), [other]: moved } as BillDrafts };
}

/** คัดลอก ที่อยู่/ไปรษณีย์/ที่อยู่จัดส่ง/ผู้ติดต่อ/เบอร์ จากอีกแท็บ (ผู้ใช้กดเอง — ไม่คัดลอกอัตโนมัติ) · ไม่แตะชื่อ/เลขภาษี/สาขา */
export function copyContactFrom(to: BillDraft, from: BillDraft): BillDraft {
  return { ...to, address: from.address, postal_code: from.postal_code, ship_address: from.ship_address, contact_person: from.contact_person, phone: from.phone };
}
export function hasContactInfo(d: BillDraft): boolean {
  return [d.address, d.postal_code, d.ship_address, d.contact_person, d.phone].some((v) => S(v).trim() !== "");
}
