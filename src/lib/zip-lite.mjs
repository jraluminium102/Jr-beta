// zip-lite.mjs — เขียนไฟล์ .zip เองแบบเล็ก ๆ (ไม่มีไลบรารี) ใช้ได้ทั้งเบราว์เซอร์และ node
//   ใช้กับ: สำรองข้อมูล (src/lib/backup.mjs) · ไฟล์ .xlsx ข้างในก็คือ zip เหมือนกัน
//   บีบอัดด้วย CompressionStream("deflate-raw") ถ้ามี · ไม่มี = เก็บดิบ (ไฟล์ยังเปิดได้ แค่ใหญ่กว่า)
//   ชื่อไฟล์ภาษาไทย: ตั้งธง UTF-8 (bit 11) · ไม่รองรับ zip64 (เกิน 4GB / 65,535 ไฟล์ = โยน error ไม่เขียนไฟล์เสีย)

const CRC_T = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
/** CRC-32 แบบต่อเนื่อง: ส่งค่าเดิมกลับเข้ามาเพื่อคิดต่อทีละก้อน */
export function crc32(u8, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

const enc = new TextEncoder();
export const utf8 = (s) => enc.encode(s);
const MAX32 = 0xffffffff;

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

export class ZipWriter {
  /** @param {{ compress?: boolean, date?: Date }} [o] */
  constructor(o = {}) {
    this.parts = [];
    this.offset = 0;
    this.central = [];
    this.stamp = dosTime(o.date ?? new Date());
    this.canDeflate = o.compress !== false && typeof CompressionStream !== "undefined";
    this.done = false;
  }

  /**
   * เพิ่มไฟล์ทีละก้อน (ไม่ต้องถือทั้งไฟล์ไว้ในความจำ): await zw.add("a.json", async (write) => { await write(u8); })
   * @param {string} name @param {(write: (chunk: Uint8Array) => Promise<void>) => Promise<void>} fill
   */
  async add(name, fill) {
    if (this.done) throw new Error("zip ปิดไปแล้ว");
    if (this.central.some((c) => c.name === name)) throw new Error(`ชื่อไฟล์ซ้ำใน zip: ${name}`);
    let crc = 0, size = 0;
    let out = [];
    let method = 0;
    let cs = null;
    if (this.canDeflate) { try { cs = new CompressionStream("deflate-raw"); } catch { cs = null; this.canDeflate = false; } }
    if (cs) {
      method = 8;
      const w = cs.writable.getWriter();
      const reading = (async () => { const r = cs.readable.getReader(); const got = []; for (;;) { const { done, value } = await r.read(); if (done) break; got.push(value); } return got; })();
      await fill(async (chunk) => { if (!chunk.length) return; crc = crc32(chunk, crc); size += chunk.length; await w.write(chunk); });
      await w.close();
      out = await reading;
    } else {
      await fill(async (chunk) => { if (!chunk.length) return; crc = crc32(chunk, crc); size += chunk.length; out.push(chunk.slice()); });
    }
    const csize = out.reduce((s, c) => s + c.length, 0);
    if (size > MAX32 || csize > MAX32 || this.offset > MAX32) throw new Error("ไฟล์สำรองใหญ่เกิน 4GB — ต้องแบ่งสำรองเป็นหลายก้อน");
    const nm = utf8(name);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true);
    h.setUint16(10, this.stamp.time, true); h.setUint16(12, this.stamp.date, true);
    h.setUint32(14, crc, true); h.setUint32(18, csize, true); h.setUint32(22, size, true);
    h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
    this.central.push({ name, nm, crc, csize, size, method, offset: this.offset });
    this.parts.push(new Uint8Array(h.buffer), nm, ...out);
    this.offset += 30 + nm.length + csize;
    return { name, size, csize };
  }

  /** เพิ่มไฟล์จากข้อความ/ไบต์ก้อนเดียว */
  addBytes(name, data) {
    const u8 = typeof data === "string" ? utf8(data) : data;
    return this.add(name, async (write) => { await write(u8); });
  }

  /** ปิดไฟล์: คืนก้อนไบต์ทั้งหมด (เอาไปทำ Blob หรือ Buffer.concat) */
  finish() {
    if (this.done) throw new Error("zip ปิดไปแล้ว");
    this.done = true;
    if (this.central.length > 0xffff) throw new Error("ไฟล์ใน zip เกิน 65,535 ไฟล์");
    const start = this.offset;
    let cdSize = 0;
    for (const c of this.central) {
      const h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); h.setUint16(6, 20, true); h.setUint16(8, 0x0800, true); h.setUint16(10, c.method, true);
      h.setUint16(12, this.stamp.time, true); h.setUint16(14, this.stamp.date, true);
      h.setUint32(16, c.crc, true); h.setUint32(20, c.csize, true); h.setUint32(24, c.size, true);
      h.setUint16(28, c.nm.length, true); h.setUint32(42, c.offset, true);
      this.parts.push(new Uint8Array(h.buffer), c.nm);
      cdSize += 46 + c.nm.length;
    }
    if (start + cdSize > MAX32) throw new Error("ไฟล์สำรองใหญ่เกิน 4GB — ต้องแบ่งสำรองเป็นหลายก้อน");
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, this.central.length, true); e.setUint16(10, this.central.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, start, true);
    this.parts.push(new Uint8Array(e.buffer));
    this.offset = start + cdSize + 22;
    return this.parts;
  }
}

/** รวมก้อนไบต์เป็นก้อนเดียว (ไฟล์เล็ก เช่น .xlsx ที่จะเอาไปใส่ใน zip อีกชั้น) */
export function concatBytes(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
