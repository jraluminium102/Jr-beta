// verify-queue-oldcust.mjs — ฟอร์มคิว "ลูกค้าเก่า / หน้างานเดิม": ค่าที่กรอกเองไม่หาย ค่าของลูกค้าคนก่อนไม่ค้าง
//   รัน: node scripts/verify-queue-oldcust.mjs
//   ตรวจ src/lib/queue-form-memory.mjs (ตัวจำ "กรอกเอง vs ระบบเติม") ตามโฟลว์ที่เจ้าของเจอ 14 ธ.ค.69
import { sysFill, backToOwn, markAuto, findSiteJob, normSiteAddr, MEM_FIELDS, emptyMem } from "../src/lib/queue-form-memory.mjs";

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++;
  else { fail++; console.log("FAIL", name, "\n   got :", a, "\n   want:", b); }
};
const blank = (o = {}) => ({
  customer_name: "", tel: "", address: "", location_url: "", line_contact: "", contact_channel: "LINE",
  custMode: "new", oldCustomerMode: "", mem: emptyMem(), ...o,
});
const pick = (s) => Object.fromEntries(MEM_FIELDS.map((k) => [k, s[k]]));
const frz = (o) => { Object.freeze(o); if (o.mem) { Object.freeze(o.mem); Object.freeze(o.mem.own); Object.freeze(o.mem.auto); } return o; };

const CUST_A = { customer_name: "คุณเอ", tel: "081-111-1111", address: "บ้านเอ ทะเบียน", line_contact: "a-line" };
const SITE_A1 = { customer_name: "คุณเอ", tel: "081-111-1111", address: "ไซต์เอ 1 บางนา", location_url: "https://maps.app.goo.gl/a1", line_contact: "a-line", contact_channel: "LINE" };
const SITE_A2 = { customer_name: "คุณเอ", tel: "081-111-1111", address: "ไซต์เอ 2 พัทยา", location_url: "https://maps.app.goo.gl/a2", line_contact: "a-line", contact_channel: "LINE" };
const CUST_B = { customer_name: "คุณบี", tel: null, address: null, line_contact: null };

// ───────────── 1) pure: ไม่แก้ของเดิม + เรียกซ้ำได้ผลเท่าเดิม (React เรียก updater ซ้ำได้) ─────────────
{
  const s0 = frz(blank({ customer_name: "คุณพิมพ์เอง", address: "ที่อยู่วางเอง" }));
  const s1 = sysFill(s0, CUST_A);
  const s1b = sysFill(s0, CUST_A);
  eq("pure: sysFill ไม่แก้ของเดิม", s0.customer_name, "คุณพิมพ์เอง");
  eq("pure: sysFill เรียกซ้ำผลเท่าเดิม", s1, s1b);
  frz(s1);
  eq("pure: backToOwn เรียกซ้ำผลเท่าเดิม", backToOwn(s1), backToOwn(s1));
  eq("pure: backToOwn ไม่แก้ของเดิม", s1.customer_name, "คุณเอ");
}

// ───────────── 2) วางข้อความก่อน → เลือกลูกค้าเก่า → หน้างานใหม่ : ที่อยู่ที่วางไว้ต้องกลับมา ─────────────
{
  let s = blank({ customer_name: "คุณเอ (วาง)", tel: "089-999-9999", address: "ไซต์ใหม่ที่วางมา", location_url: "https://maps.app.goo.gl/new" });
  s = sysFill(s, CUST_A);                                   // เลือกลูกค้า
  eq("วาง→เลือกลูกค้า: ชื่อเป็นของทะเบียน", s.customer_name, "คุณเอ");
  eq("วาง→เลือกลูกค้า: ที่อยู่เป็นของทะเบียน", s.address, "บ้านเอ ทะเบียน");
  const ns = backToOwn(s, ["address", "location_url"]);     // หน้างานใหม่
  eq("หน้างานใหม่: ที่อยู่ที่วางไว้กลับมา", ns.address, "ไซต์ใหม่ที่วางมา");
  eq("หน้างานใหม่: ลิงก์ที่วางไว้ยังอยู่", ns.location_url, "https://maps.app.goo.gl/new");
  eq("หน้างานใหม่: ชื่อ/เบอร์ยังเป็นของลูกค้าเดิม", [ns.customer_name, ns.tel], ["คุณเอ", "081-111-1111"]);

  // หน้างานเดิม → เลือกไซต์ 2 → เปลี่ยนใจเป็นหน้างานใหม่ : ยังได้ที่อยู่ที่วางไว้ ไม่ใช่ของไซต์เก่า
  let e = sysFill(s, SITE_A1);
  e = sysFill(e, SITE_A2);
  eq("หน้างานเดิม ไซต์ 2: ที่อยู่ไซต์ 2", e.address, "ไซต์เอ 2 พัทยา");
  const back = backToOwn(e, ["address", "location_url"]);
  eq("ไซต์เดิม→หน้างานใหม่: ที่อยู่ที่วางไว้กลับมา", back.address, "ไซต์ใหม่ที่วางมา");
  eq("ไซต์เดิม→หน้างานใหม่: ลิงก์ที่วางไว้กลับมา", back.location_url, "https://maps.app.goo.gl/new");
}

// ───────────── 3) ไม่ได้กรอกอะไรก่อน → หน้างานใหม่ = ที่อยู่ว่าง (ไม่เอาที่อยู่ไซต์เก่า) ─────────────
{
  let s = sysFill(blank(), CUST_A);
  s = sysFill(s, SITE_A1);
  const ns = backToOwn(s, ["address", "location_url"]);
  eq("ไม่มีของกรอกเอง: หน้างานใหม่ที่อยู่ว่าง", [ns.address, ns.location_url], ["", ""]);
  eq("ไม่มีของกรอกเอง: ชื่อยังอยู่", ns.customer_name, "คุณเอ");
}

// ───────────── 4) เลือกลูกค้าแล้วพิมพ์ที่อยู่ไซต์ใหม่เอง → กดหน้างานใหม่ : ของที่พิมพ์ต้องไม่หาย ─────────────
{
  let s = sysFill(blank(), CUST_A);
  s = { ...s, address: "พิมพ์ไซต์ใหม่เอง" };
  const ns = backToOwn(s, ["address", "location_url"]);
  eq("พิมพ์หลังเลือกลูกค้า: หน้างานใหม่ไม่ล้าง", ns.address, "พิมพ์ไซต์ใหม่เอง");
  // กดหน้างานเดิมผิด → ระบบเติมไซต์ทับ → กดหน้างานใหม่ : ได้ที่พิมพ์คืน
  let e = sysFill(s, SITE_A1);
  eq("กดหน้างานเดิมผิด: ถูกทับด้วยไซต์", e.address, "ไซต์เอ 1 บางนา");
  eq("กดหน้างานเดิมผิด→หน้างานใหม่: ที่พิมพ์กลับมา", backToOwn(e, ["address", "location_url"]).address, "พิมพ์ไซต์ใหม่เอง");
}

// ───────────── 5) เปลี่ยนลูกค้า [เปลี่ยน] : ของคนเก่าไม่ค้าง ของที่กรอกเองกลับมา ─────────────
{
  let s = blank({ customer_name: "คุณพิมพ์", tel: "089-000-0000" });
  s = sysFill(s, CUST_A);
  s = sysFill(s, SITE_A1);
  const c = backToOwn(s);
  eq("เปลี่ยนลูกค้า: กลับเป็นของที่กรอกเอง", pick(c), { customer_name: "คุณพิมพ์", tel: "089-000-0000", address: "", location_url: "", line_contact: "", contact_channel: "LINE" });
  eq("เปลี่ยนลูกค้า: ไม่มีค่าที่ระบบเติมค้าง", c.mem.auto, {});
  // เลือกลูกค้า B ที่ไม่มีเบอร์/ที่อยู่ในทะเบียน → เบอร์/ไลน์/ที่อยู่ของ A ต้องไม่ติดมา
  const b = sysFill(c, CUST_B);
  eq("ลูกค้า B: ชื่อ B", b.customer_name, "คุณบี");
  eq("ลูกค้า B: ไม่มีที่อยู่/ไลน์ของ A ติดมา", [b.address, b.line_contact, b.location_url], ["", "", ""]);
  eq("ลูกค้า B: เบอร์ = ที่ผู้ใช้กรอกเอง (ไม่ใช่ของ A)", b.tel, "089-000-0000");
}

// ───────────── 6) สลับ ลูกค้าเก่า → ลูกค้าใหม่ → กลับลูกค้าเก่า : ได้ของเดิมคืน ─────────────
{
  let s = blank({ customer_name: "คุณพิมพ์" });
  s = sysFill(s, CUST_A);
  s = sysFill(s, SITE_A2);
  const stash = { fields: pick(s), autoKeys: Object.keys(s.mem.auto) };
  const asNew = backToOwn(s);
  eq("ออกจากลูกค้าเก่า: ชื่อที่พิมพ์เองกลับมา", asNew.customer_name, "คุณพิมพ์");
  eq("ออกจากลูกค้าเก่า: ที่อยู่ไซต์เก่าไม่ค้าง", asNew.address, "");
  const typed = { ...asNew, tel: "090-123-4567" };           // พิมพ์เบอร์ตอนอยู่โหมดลูกค้าใหม่
  const fill = Object.fromEntries(stash.autoKeys.map((k) => [k, stash.fields[k]]));
  const again = sysFill(typed, fill);
  eq("กลับลูกค้าเก่า: ช่องกลับเป็นของไซต์ที่เลือกไว้", pick(again), pick(s));
  eq("กลับลูกค้าเก่า→ออกอีกรอบ: เบอร์ที่พิมพ์ไม่หาย", backToOwn(again).tel, "090-123-4567");
}

// ───────────── 7) เปิดคิวเดิม (markAuto) ─────────────
{
  const saved = blank({ ...SITE_A1, custMode: "old", oldCustomerMode: "existing_site" });
  const m = markAuto(saved);                                 // หน้างานเดิม: ทุกช่องเป็นของลูกค้า/ไซต์
  eq("เปิดคิวเดิม: ค่าไม่เปลี่ยน", pick(m), pick(saved));
  const c = backToOwn(m);
  eq("เปิดคิวเดิม→เปลี่ยนลูกค้า: ล้างของคนเก่า", pick(c), { customer_name: "", tel: "", address: "", location_url: "", line_contact: "", contact_channel: "LINE" });
  eq("เปิดคิวเดิม→ลูกค้า B ไม่มีเบอร์: เบอร์ A ไม่ติด", sysFill(c, CUST_B).tel, "");
  eq("เปิดคิวเดิม→หน้างานใหม่: ล้างเฉพาะที่อยู่/ลิงก์", pick(backToOwn(m, ["address", "location_url"])), { ...pick(saved), address: "", location_url: "" });

  // หน้างานใหม่: ที่อยู่เป็นของผู้ใช้ → ไม่นับเป็นของระบบ
  const savedNew = blank({ ...CUST_A, address: "ไซต์ใหม่กรอกเอง", location_url: "13.7,100.5", custMode: "old", oldCustomerMode: "new_site" });
  const mn = markAuto(savedNew, ["customer_name", "tel", "line_contact", "contact_channel"]);
  const toSite = sysFill(mn, SITE_A1);                       // กดหน้างานเดิม
  eq("คิวหน้างานใหม่→หน้างานเดิม: ทับด้วยไซต์", toSite.address, "ไซต์เอ 1 บางนา");
  const backNew = backToOwn(toSite, ["address", "location_url"]);
  eq("…กลับหน้างานใหม่: ที่อยู่ที่บันทึกไว้กลับมา", [backNew.address, backNew.location_url], ["ไซต์ใหม่กรอกเอง", "13.7,100.5"]);

  // แก้ชื่อเองหลังเปิดคิว → เป็นของผู้ใช้ ไม่ถูกล้างตอนถอน
  const edited = { ...m, customer_name: "คุณเอ (แก้สะกด)" };
  eq("แก้ชื่อเองแล้วเปลี่ยนลูกค้า: ชื่อที่แก้ไม่ถูกล้าง", backToOwn(edited).customer_name, "คุณเอ (แก้สะกด)");
  eq("markAuto ซ้ำ: ไม่ทับ own เดิม", markAuto(markAuto(saved)), markAuto(saved));
}

// ───────────── 7b) เปิดคิวเดิม: พิมพ์แก้ระหว่างรอโหลด = ของผู้ใช้ · สลับไซต์ที่ไม่มีลิงก์แผนที่ ─────────────
{
  const saved = blank({ ...SITE_A1, custMode: "old", oldCustomerMode: "existing_site" });
  const typing = { ...saved, tel: "090-555-5555" };          // ผู้ใช้แก้เบอร์ก่อนโหลดลูกค้าเสร็จ
  const m = markAuto(typing, MEM_FIELDS, saved);
  eq("พิมพ์ระหว่างรอโหลด: ค่าที่พิมพ์ยังอยู่", m.tel, "090-555-5555");
  eq("พิมพ์ระหว่างรอโหลด→เปลี่ยนลูกค้า: เบอร์ที่พิมพ์ไม่ถูกล้าง", backToOwn(m).tel, "090-555-5555");
  eq("พิมพ์ระหว่างรอโหลด→เปลี่ยนลูกค้า: ช่องอื่นของคนเก่าถูกล้าง", backToOwn(m).address, "");
  // ไซต์ 1 มีลิงก์แผนที่ → สลับไปไซต์ที่ไม่มีลิงก์/ที่อยู่ : ของไซต์ 1 ต้องไม่ค้าง (ฟอร์มทำ backToOwn ช่องที่ไซต์ใหม่ไม่มี แล้วค่อย sysFill)
  let s = sysFill(blank({ location_url: "https://own.link" }), CUST_A);
  s = sysFill(s, SITE_A1);
  const patch = { customer_name: "คุณเอ", address: "ไซต์ 3 ไม่มีลิงก์", location_url: null };
  const drop = ["address", "location_url"].filter((k) => patch[k] == null);
  const n = sysFill(backToOwn(s, drop), patch);
  eq("สลับไปไซต์ไม่มีลิงก์: ลิงก์ไซต์ 1 ไม่ค้าง (กลับเป็นของที่กรอกเอง)", n.location_url, "https://own.link");
  eq("สลับไปไซต์ไม่มีลิงก์: ที่อยู่เป็นของไซต์ใหม่", n.address, "ไซต์ 3 ไม่มีลิงก์");
  const n2 = sysFill(backToOwn(sysFill(sysFill(blank(), CUST_A), SITE_A1), ["address", "location_url"]), { customer_name: "คุณเอ" });
  eq("ไซต์ใหม่ไม่มีทั้งที่อยู่/ลิงก์ + ไม่เคยกรอกเอง: ว่าง", [n2.address, n2.location_url], ["", ""]);
}

// ───────────── 8) patch ค่า null = ไม่เติม ─────────────
{
  const s = sysFill(blank({ tel: "081-000-0000", address: "เดิม" }), { customer_name: "คุณซี", tel: null, address: undefined });
  eq("null ไม่เติม: เบอร์/ที่อยู่คงเดิม", [s.tel, s.address], ["081-000-0000", "เดิม"]);
  eq("null ไม่เติม: ไม่ถูกนับเป็นค่าระบบ", Object.keys(s.mem.auto), ["customer_name"]);
  eq("ค่าว่าง '' = เติม (ไซต์ไม่มีที่อยู่)", sysFill(blank({ address: "เดิม" }), { address: "" }).address, "");
  eq("ไม่มี mem (ฟอร์มเก่า) ไม่พัง", sysFill({ customer_name: "x" }, { customer_name: "y" }).customer_name, "y");
  eq("backToOwn ไม่มี mem ไม่พัง", backToOwn({ customer_name: "x" }).customer_name, "x");
}

// ───────────── 9) findSiteJob ─────────────
{
  const jobs = [
    { id: "j3", customer_area: "เลขที่ 389/62 หมู่บ้านศุภาลัย  ถนนอุทยาน กรุงเทพมหานคร 10170" },
    { id: "j2", customer_area: "A331 Artra Interior i'mpark 332 ถ. เจริญเมือง กรุงเทพมหานคร 10330" },
    { id: "j1", customer_area: "กรุงเทพ-กลาง" },
    { id: "j0", customer_area: null },
  ];
  eq("ref ตรงตัว", findSiteJob({ site_ref_job_id: "j2", address: "อะไรก็ได้" }, jobs)?.id, "j2");
  eq("ref หาไม่เจอ → เทียบที่อยู่", findSiteJob({ site_ref_job_id: "gone", address: "กรุงเทพ-กลาง" }, jobs)?.id, "j1");
  eq("ไม่มี ref: ที่อยู่ตรง (ช่องว่าง/รหัส ปณ. ไม่นับ)", findSiteJob({ address: "เลขที่ 389/62 หมู่บ้านศุภาลัย ถนนอุทยาน กรุงเทพมหานคร" }, jobs)?.id, "j3");
  eq("ไม่มี ref: ที่อยู่ไม่ตรง = ไม่เดา", findSiteJob({ address: "ที่อื่น" }, jobs), null);
  eq("ที่อยู่ว่าง ไม่จับคู่กับงานที่ไม่มีที่อยู่", findSiteJob({ address: "" }, jobs), null);
  eq("jobs ไม่ใช่ array ไม่พัง", findSiteJob({ address: "x" }, null), null);
  eq("entry null ไม่พัง", findSiteJob(null, jobs), null);
  eq("normSiteAddr", normSiteAddr("  ก  ข   10110 "), "ก ข");
  // ที่อยู่หน้างานจริง (site_address) มาก่อนที่อยู่บนตัวงาน — งาน j1 หน้างานจริงคือ "A331…", งาน j2 บนตัวงานเขียน "A331…" แต่หน้างานจริงคือที่อื่น
  const real = [
    { id: "j2", customer_area: "A331 Artra", site_address: "เลขที่ 999/88 บางนา" },
    { id: "j1", customer_area: "กรุงเทพ-กลาง", site_address: "A331 Artra" },
  ];
  eq("site_address มาก่อน customer_area", findSiteJob({ address: "A331 Artra" }, real)?.id, "j1");
  eq("site_address ตรง", findSiteJob({ address: "เลขที่ 999/88 บางนา 10260" }, real)?.id, "j2");
}

// ───────────── 10) สุ่มลำดับการกด: ของที่ผู้ใช้กรอกเองล่าสุดต้องกู้คืนได้เสมอ ─────────────
{
  let seed = 20261214;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const SYS = [CUST_A, SITE_A1, SITE_A2, CUST_B, { address: "", location_url: null }];
  let bad = 0;
  for (let run = 0; run < 3000; run++) {
    let s = blank();
    const mine = pick(s);                 // ค่าที่ "ผู้ใช้" กรอกเองล่าสุดต่อช่อง
    for (let step = 0; step < 12; step++) {
      const r = rnd();
      if (r < 0.35) {                     // ผู้ใช้พิมพ์
        const k = MEM_FIELDS[Math.floor(rnd() * MEM_FIELDS.length)];
        const val = "u" + run + "_" + step;
        s = { ...s, [k]: val }; mine[k] = val;
      } else if (r < 0.8) {               // ระบบเติม
        s = sysFill(s, SYS[Math.floor(rnd() * SYS.length)]);
      } else {                            // ถอนบางช่อง
        const fs = MEM_FIELDS.filter(() => rnd() < 0.5);
        s = backToOwn(s, fs);
      }
    }
    const end = backToOwn(s);
    if (JSON.stringify(pick(end)) !== JSON.stringify(mine) || Object.keys(end.mem.auto).length) bad++;
  }
  eq("สุ่ม 3,000 ลำดับ: ถอนทั้งหมดแล้วได้ของที่กรอกเองคืนครบทุกช่อง", bad, 0);
}

console.log(`\nverify-queue-oldcust: PASS ${pass} · FAIL ${fail}`);
process.exit(fail ? 1 : 0);
