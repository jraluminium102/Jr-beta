// queue-form-memory.mjs — ฟอร์มคิว: แยก "ค่าที่ผู้ใช้กรอกเอง" ออกจาก "ค่าที่ระบบเติมให้" (เจ้าของ 14 ธ.ค.69)
//
//   ปัญหาเดิม: เลือกลูกค้าเก่า / หน้างานเดิม แล้วระบบเติมชื่อ-เบอร์-ที่อยู่-โลเคชั่นทับช่องที่กรอกไว้
//   พอสลับปุ่ม (ลูกค้าใหม่ ↔ ลูกค้าเก่า · หน้างานเดิม ↔ หน้างานใหม่ · เปลี่ยนลูกค้า) ฟอร์มล้างช่องทิ้งหมด
//   → ต้องกรอก/เลือกใหม่ตั้งแต่ต้น
//
//   วิธีใหม่: ทุกช่องจำ 2 อย่างไว้ใน s.mem
//     auto[k] = ค่าที่ระบบเติมล่าสุด (ถ้าช่องยังเท่าค่านี้ = ผู้ใช้ยังไม่ได้แก้)
//     own[k]  = ค่าที่ผู้ใช้กรอกเองล่าสุดก่อนระบบเติมทับ
//   ระบบเติม → sysFill()  ·  ถอนค่าที่ระบบเติมออก → backToOwn() ได้ของผู้ใช้คืน (ช่องที่ผู้ใช้แก้ทับแล้ว ไม่แตะ)
//
//   pure function ทุกตัว (ไม่แก้ของเดิม คืนของใหม่) — ใช้ใน setState updater ได้ปลอดภัย
//   ใช้ร่วมกัน: src/components/queue/QueueModal.tsx · scripts/verify-queue-oldcust.mjs

export const MEM_FIELDS = ["customer_name", "tel", "address", "location_url", "line_contact", "contact_channel"];

const v = (x) => String(x ?? "");

export function emptyMem() {
  return { own: {}, auto: {} };
}

const memOf = (s) => ({ own: { ...(s?.mem?.own ?? {}) }, auto: { ...(s?.mem?.auto ?? {}) } });

/**
 * ระบบเติมค่าให้ (จากลูกค้าเดิม/ไซต์เดิม) — ค่าที่ผู้ใช้กรอกอยู่ถูกจำไว้ก่อน
 * ค่าใน patch ที่เป็น null/undefined = ไม่เติมช่องนั้น (คงของเดิม)
 */
export function sysFill(s, patch) {
  const keys = Object.keys(patch ?? {}).filter((k) => patch[k] != null);
  const mem = memOf(s);
  const out = { ...s };
  for (const k of keys) {
    // ช่องนี้เป็นของผู้ใช้อยู่ (ระบบไม่เคยเติม หรือเติมแล้วผู้ใช้แก้ทับ) → จำไว้ก่อนทับ
    if (!(k in mem.auto) || v(s[k]) !== mem.auto[k]) mem.own[k] = v(s[k]);
    out[k] = v(patch[k]);
    mem.auto[k] = v(patch[k]);
  }
  out.mem = mem;
  return out;
}

/**
 * ถอนค่าที่ระบบเติม — ช่องที่ยังเป็นค่าที่ระบบเติม (ผู้ใช้ไม่ได้แก้) กลับเป็นของผู้ใช้
 * ช่องที่ผู้ใช้แก้ทับไปแล้ว = ของผู้ใช้ คงไว้ตามนั้น
 */
export function backToOwn(s, fields = MEM_FIELDS) {
  const mem = memOf(s);
  const out = { ...s };
  for (const k of fields) {
    if (!(k in mem.auto)) continue;
    if (v(s[k]) === mem.auto[k]) out[k] = mem.own[k] ?? "";
    else mem.own[k] = v(s[k]);
    delete mem.auto[k];
  }
  out.mem = mem;
  return out;
}

/**
 * เปิดคิวเดิมที่ผูกลูกค้าเก่า: ค่าที่บันทึกไว้เป็นของลูกค้า/ไซต์ที่ผูกอยู่ → ถือเป็นค่าที่ระบบเติม
 * (เปลี่ยนลูกค้าแล้วเบอร์/ไลน์ของคนเก่าไม่ค้างไปติดคนใหม่)
 */
export function markAuto(s, fields = MEM_FIELDS, from = s) {
  const mem = memOf(s);
  for (const k of fields) {
    if (k in mem.auto) continue;
    // from = ค่าที่บันทึกไว้ตอนเปิดคิว — ช่องที่ผู้ใช้พิมพ์แก้ไปแล้ว (s ≠ from) จะถูกนับเป็นของผู้ใช้เอง
    mem.auto[k] = v((from ?? s)[k]);
    mem.own[k] = k === "contact_channel" ? "LINE" : "";
  }
  return { ...s, mem };
}

/** ที่อยู่แบบเทียบกันได้ — ช่องว่างซ้ำ/รหัสไปรษณีย์ท้าย ไม่นับ */
export const normSiteAddr = (a) => String(a ?? "").replace(/\s+/g, " ").replace(/\s*\d{5}\s*$/, "").trim();

/**
 * คิวที่เปิดมาแก้ อ้างหน้างานเดิม (งาน) ตัวไหน
 *   1) site_ref_job_id ที่บันทึกไว้ (0179) — ตรงตัว
 *   2) คิวเก่าก่อน 0179: ที่อยู่ของคิวตรงกับที่อยู่ของงานเดิมตัวใดตัวหนึ่ง
 *   ไม่เจอ = null (ไม่เดา)
 */
export function findSiteJob(entry, jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  const ref = entry?.site_ref_job_id;
  if (ref) {
    const hit = list.find((j) => j && j.id === ref);
    if (hit) return hit;
  }
  const addr = normSiteAddr(entry?.address);
  if (!addr) return null;
  // ที่อยู่หน้างานจริงของงาน (site_address จากคิวประเมิน) ก่อน แล้วค่อยที่อยู่บนตัวงาน
  return list.find((j) => j && normSiteAddr(j.site_address) === addr)
    ?? list.find((j) => j && normSiteAddr(j.customer_area) === addr)
    ?? null;
}
