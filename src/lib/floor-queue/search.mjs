// search.mjs — ค้นหาชื่อลูกค้าในคิวงานพื้น / ปฏิทินนัด (เจ้าของ 11 ธ.ค.69)
//   pure JS ไม่มี type — ใช้ร่วมกัน: หน้าคิวงานพื้น · ปฏิทินนัด · API หาเดือนอื่น · scripts/verify-floor-queue.mjs
//   เทียบแบบไม่สนช่องว่าง / ตัวพิมพ์ / คำว่า "คุณ" นำหน้า — พิมพ์ "สมชาย" เจอ "คุณ สมชาย (บางนา)"

const raw = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, "");

/** คำค้นแบบเทียบกันได้ — ตัดช่องว่าง · ตัวพิมพ์เล็ก · "คุณ" นำหน้า */
export function searchKey(s) {
  return raw(s).replace(/^คุณ/, "");
}

/** มีคำค้นจริงไหม (พิมพ์แค่ "คุณ" หรือช่องว่าง = ยังไม่ค้น) */
export function hasQuery(q) {
  return searchKey(q).length > 0;
}

/** ชื่อนี้ตรงกับคำค้นไหม — เทียบทั้งแบบตัด "คุณ" และแบบเต็ม (กันชื่อที่ขึ้นต้นด้วย "คุณ" จริง เช่น คุณากร) */
export function matchesName(name, q) {
  const k = searchKey(q);
  if (!k) return false;
  return searchKey(name).includes(k) || raw(name).includes(raw(q));
}
