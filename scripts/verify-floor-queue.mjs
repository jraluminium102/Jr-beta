// verify-floor-queue.mjs — golden test ข้อความ "คัดลอกไปไลน์" ของหน้าจัดคิวงานพื้น
//   รัน: node scripts/verify-floor-queue.mjs
import { buildLineExport, fmtQueueTime } from "../src/lib/floor-queue/line-export.mjs";
import { rangeDays, rangeLabel, rangeEnd, isMultiDay, addDaysIso, diffDays, RANGE_MAX_DAYS } from "../src/lib/floor-queue/range.mjs";
import { matchesName, searchKey, hasQuery } from "../src/lib/floor-queue/search.mjs";

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  if (got === want) { pass++; return; }
  fail++;
  console.log(`✗ ${name}`);
  console.log(`  got : ${JSON.stringify(got)}`);
  console.log(`  want: ${JSON.stringify(want)}`);
};

// ── ค้นหาชื่อลูกค้า (หน้าคิวงานพื้น + ปฏิทินนัด · 11 ธ.ค.69) ──
eq("ค้น: พิมพ์ชื่อเปล่า เจอชื่อที่มี คุณ + ช่องว่าง + วงเล็บ", matchesName("คุณ สมชาย (บางนา)", "สมชาย"), true);
eq("ค้น: พิมพ์ คุณ นำหน้า เจอชื่อที่ไม่มี คุณ", matchesName("สมชาย ใจดี", "คุณสมชาย"), true);
eq("ค้น: เว้นวรรคไม่ตรงกันก็เจอ", matchesName("สมชาย ใจดี", "สมชายใจ"), true);
eq("ค้น: อังกฤษไม่สนตัวพิมพ์", matchesName("Mr. John", "john"), true);
eq("ค้น: ชื่อที่ขึ้นต้นด้วย คุณ จริง (คุณากร) พิมพ์กลางคำก็เจอ", matchesName("คุณากร", "ณากร"), true);
eq("ค้น: คนละชื่อไม่เจอ", matchesName("คุณสมศรี", "สมชาย"), false);
eq("ค้น: คำค้นว่าง = ไม่ตรงใคร", matchesName("คุณสมชาย", "   "), false);
eq("ค้น: พิมพ์แค่ คุณ = ยังไม่ค้น", hasQuery("คุณ"), false);
eq("ค้น: ชื่อว่าง/null ไม่พัง", matchesName(null, "สมชาย"), false);
eq("ค้น: searchKey ตัด คุณ + ช่องว่าง", searchKey(" คุณ สม ชาย "), "สมชาย");

// ── helper ──
eq("fmtQueueTime ตัดศูนย์นำหน้าชั่วโมง", fmtQueueTime("09:00"), "9.00");
eq("fmtQueueTime ชั่วโมง 2 หลัก", fmtQueueTime("14:30"), "14.30");

// ── เคส 1: มีวัน + สถานะรอ CF ──
{
  const entries = [
    { customer_name: "กนกวรรณ(ลพบุรี)", work_desc: "ต่องานฝ้า,ไฟ", extra_note: "", duration_note: "",
      scheduled_date: "2026-08-07", start_time: "09:00", status: "wait_cf", bucket: "scheduled", kind: "work", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนสิงหาคม 🌤️✨",
    "",
    "🔴 วันที่ 7 สิงหาคม 2569 , 9.00 น.",
    "- คุณกนกวรรณ(ลพบุรี) : ต่องานฝ้า,ไฟ (รอCF)",
  ].join("\n");
  eq("เคส 1: วันที่ + (รอCF)", buildLineExport(entries), want);
}

// ── เคส 2: kind assess (ประเมิน/คุยงาน) ──
{
  const entries = [
    { customer_name: "ธัญญาภรณ์", work_desc: "เข้าคุยเรื่องเก็บงาน", extra_note: "", duration_note: "คุยอย่างเดียวยังไม่ให้แก้งาน",
      scheduled_date: "2026-08-01", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "assess", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนสิงหาคม 🌤️✨",
    "",
    "🟣 วันที่ 1 สิงหาคม 2569 , 9.00 น.",
    "- คุณธัญญาภรณ์ : เข้าคุยเรื่องเก็บงาน (คุยอย่างเดียวยังไม่ให้แก้งาน)",
  ].join("\n");
  eq("เคส 2: kind assess ใช้ 🟣 ไม่มี (รอCF) เพราะ confirmed", buildLineExport(entries), want);
}

// ── เคส 3: 2 ถังท้าย (ไม่มีวัน) ──
{
  const entries = [
    { customer_name: "เจนจิรา", work_desc: "ต่องานเฟส2", extra_note: "", bucket: "after_jr", kind: "work", sort_order: 0 },
    { customer_name: "อ้อ", work_desc: "ติดดาวน์ไลท์+ทาสีผนัง", extra_note: "", bucket: "after_jr", kind: "work", sort_order: 1 },
    { customer_name: "ณัฐวดี", work_desc: "", extra_note: "รอลูกค้าคอนเฟิร์มทำงาน", bucket: "deposit_wait", kind: "work", sort_order: 0 },
    { customer_name: "ฐิตาภัสร์", work_desc: "", extra_note: "รอJRติดตั้งเสร็จ", bucket: "deposit_wait", kind: "work", sort_order: 1 },
  ];
  const want = [
    "งานที่รอต่อหลังJRเสร็จ",
    "- คุณเจนจิรา : ต่องานเฟส2",
    "- คุณอ้อ : ติดดาวน์ไลท์+ทาสีผนัง",
    "",
    "",
    "ลูกค้ามัดจำมาแล้ว รอลงคิว",
    "- คุณณัฐวดี (รอลูกค้าคอนเฟิร์มทำงาน)",
    "- คุณฐิตาภัสร์ (รอJRติดตั้งเสร็จ)",
  ].join("\n");
  eq("เคส 3: 2 ถังท้าย ไม่มีวัน คั่นกัน 2 บรรทัดว่าง", buildLineExport(entries), want);
}

// ── เคส 4 (เสริม): ทุกอย่างรวมกัน — หลายวัน + ถัง (ล็อกลำดับ + การคั่นทั้งชุด) ──
{
  const entries = [
    { customer_name: "รชต", work_desc: "เริ่มงาน(เลขที่185/716ชั้น14)", extra_note: "", duration_note: "ทำ3วัน",
      scheduled_date: "2026-08-04", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
    { customer_name: "กนกวรรณ(ลพบุรี)", work_desc: "ต่องานฝ้า,ไฟ", extra_note: "", duration_note: "",
      scheduled_date: "2026-08-07", start_time: "09:00", status: "wait_cf", bucket: "scheduled", kind: "work", sort_order: 0 },
    { customer_name: "ธัญญาภรณ์", work_desc: "เข้าคุยเรื่องเก็บงาน", extra_note: "", duration_note: "คุยอย่างเดียวยังไม่ให้แก้งาน",
      scheduled_date: "2026-08-01", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "assess", sort_order: 0 },
    { customer_name: "เจนจิรา", work_desc: "ต่องานเฟส2", extra_note: "", bucket: "after_jr", kind: "work", sort_order: 0 },
    { customer_name: "อ้อ", work_desc: "ติดดาวน์ไลท์+ทาสีผนัง", extra_note: "", bucket: "after_jr", kind: "work", sort_order: 1 },
    { customer_name: "ณัฐวดี", work_desc: "", extra_note: "รอลูกค้าคอนเฟิร์มทำงาน", bucket: "deposit_wait", kind: "work", sort_order: 0 },
    { customer_name: "ฐิตาภัสร์", work_desc: "", extra_note: "รอJRติดตั้งเสร็จ", bucket: "deposit_wait", kind: "work", sort_order: 1 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนสิงหาคม 🌤️✨",
    "",
    "🟣 วันที่ 1 สิงหาคม 2569 , 9.00 น.",
    "- คุณธัญญาภรณ์ : เข้าคุยเรื่องเก็บงาน (คุยอย่างเดียวยังไม่ให้แก้งาน)",
    "",
    "🔴 วันที่ 4 สิงหาคม 2569 , 9.00 น.",
    "- คุณรชต : เริ่มงาน(เลขที่185/716ชั้น14) (ทำ3วัน)",
    "",
    "🔴 วันที่ 7 สิงหาคม 2569 , 9.00 น.",
    "- คุณกนกวรรณ(ลพบุรี) : ต่องานฝ้า,ไฟ (รอCF)",
    "",
    "",
    "งานที่รอต่อหลังJRเสร็จ",
    "- คุณเจนจิรา : ต่องานเฟส2",
    "- คุณอ้อ : ติดดาวน์ไลท์+ทาสีผนัง",
    "",
    "",
    "ลูกค้ามัดจำมาแล้ว รอลงคิว",
    "- คุณณัฐวดี (รอลูกค้าคอนเฟิร์มทำงาน)",
    "- คุณฐิตาภัสร์ (รอJRติดตั้งเสร็จ)",
  ].join("\n");
  eq("เคส 4: รวมทุกส่วน — เรียงวันน้อย→มาก (ข้ามชนิด) + คั่นบล็อก/ถังถูกต้อง", buildLineExport(entries), want);
}

// ── เคส 5: ไม่มีข้อมูลเลย → string ว่าง ไม่ throw ──
eq("เคส 5: entries ว่าง → \"\"", buildLineExport([]), "");

// ── เคส 6: ชื่อมี "คุณ" นำหน้ามาแล้ว (ดึงจากงาน JR) → ไม่ซ้ำ "คุณคุณ" ──
{
  const entries = [
    { customer_name: "คุณสมชาย", work_desc: "เริ่มงาน", extra_note: "", duration_note: "",
      scheduled_date: "2026-08-10", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
    { customer_name: "คุณฐิตาภัสร์", work_desc: "", extra_note: "รอJRติดตั้งเสร็จ", bucket: "deposit_wait", kind: "work", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนสิงหาคม 🌤️✨",
    "",
    "🔴 วันที่ 10 สิงหาคม 2569 , 9.00 น.",
    "- คุณสมชาย : เริ่มงาน",
    "",
    "",
    "ลูกค้ามัดจำมาแล้ว รอลงคิว",
    "- คุณฐิตาภัสร์ (รอJRติดตั้งเสร็จ)",
  ].join("\n");
  eq("เคส 6: ชื่อมี 'คุณ' มาแล้ว → ไม่ซ้ำ", buildLineExport(entries), want);
}

// ── เคส 7: คิวลงวันแล้วแต่ยังไม่กรอกงาน → ไม่มี " : " ลอย ──
{
  const entries = [
    { customer_name: "ภวพร", work_desc: "", extra_note: "", duration_note: "",
      scheduled_date: "2026-08-10", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนสิงหาคม 🌤️✨",
    "",
    "🔴 วันที่ 10 สิงหาคม 2569 , 9.00 น.",
    "- คุณภวพร",
  ].join("\n");
  eq("เคส 7: ไม่มีงาน → ไม่ขึ้น ' : ' ลอย", buildLineExport(entries), want);
}

// ── เคส 8: หลายคนวันเดียวกัน (เวลา/สถานะ/kind เดียว) รวมหัวเดียว เรียงตาม sort_order ──
{
  const entries = [
    { customer_name: "ลีฟ", work_desc: "ประเมินหน้างาน", scheduled_date: "2026-07-30", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 1 },
    { customer_name: "พิทยารัตน์", work_desc: "ต่องานสี,ไฟ", scheduled_date: "2026-07-30", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนกรกฎาคม 🌤️✨",
    "",
    "🔴 วันที่ 30 กรกฎาคม 2569 , 9.00 น.",
    "- คุณพิทยารัตน์ : ต่องานสี,ไฟ",
    "- คุณลีฟ : ประเมินหน้างาน",
  ].join("\n");
  eq("เคส 8: หลายคนวันเดียว หัวเดียว เรียง sort_order", buildLineExport(entries), want);
}

// ── เคส 10: scheduled มี extra_note → โชว์ในวงเล็บ ตามด้วยสถานะ ──
{
  const entries = [
    { customer_name: "ศุภธัช", work_desc: "ต่องานเฟส2ก่อนJRเข้า", extra_note: "มี3เฟส", duration_note: "",
      scheduled_date: "2026-09-01", start_time: "09:00", status: "wait_cf_jr", bucket: "scheduled", kind: "work", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนกันยายน 🌤️✨",
    "",
    "🔴 วันที่ 1 กันยายน 2569 , 9.00 น.",
    "- คุณศุภธัช : ต่องานเฟส2ก่อนJRเข้า (มี3เฟส) (รอCFJR)",
  ].join("\n");
  eq("เคส 10: scheduled extra_note + สถานะ", buildLineExport(entries), want);
}

// ── เคส 9: วันเดียวกัน สถานะต่างกัน (confirmed + รอCF) → หัวเดียว สถานะต่อท้ายรายคน ──
{
  const entries = [
    { customer_name: "ภวพร", work_desc: "เริ่มงาน", scheduled_date: "2026-08-10", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
    { customer_name: "สุคุณลิม", work_desc: "แก้งาน", scheduled_date: "2026-08-10", start_time: "09:00", status: "wait_cf", bucket: "scheduled", kind: "work", sort_order: 1 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนสิงหาคม 🌤️✨",
    "",
    "🔴 วันที่ 10 สิงหาคม 2569 , 9.00 น.",
    "- คุณภวพร : เริ่มงาน",
    "- คุณสุคุณลิม : แก้งาน (รอCF)",
  ].join("\n");
  eq("เคส 9: วันเดียวสถานะต่างกัน หัวเดียว สถานะต่อท้ายคน", buildLineExport(entries), want);
}

// ── ทำหลายวัน: วันเริ่ม → วันเสร็จงาน (0176 · เจ้าของ 1 ธ.ค.69) ──
{
  const j = (o) => JSON.stringify(o);
  const one = { scheduled_date: "2026-12-04" };
  const week = { scheduled_date: "2026-12-04", end_date: "2026-12-10" };
  const cross = { scheduled_date: "2026-12-28", end_date: "2027-01-03" };
  eq("ทำวันเดียว: มีวันเดียว", j(rangeDays(one)), j(["2026-12-04"]));
  eq("ทำวันเดียว: ไม่มีป้ายช่วง", rangeLabel(one), "");
  eq("ทำ 7 วัน: กางครบทุกวัน", j(rangeDays(week)), j(["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]));
  eq("ทำ 7 วัน: ป้าย", rangeLabel(week), "4 - 10 ธ.ค.");
  eq("ข้ามเดือน/ข้ามปี: ป้าย", rangeLabel(cross), "28 ธ.ค. - 3 ม.ค.");
  eq("ข้ามเดือน: 7 วัน วันสุดท้ายถูก", j([rangeDays(cross).length, rangeDays(cross)[6]]), j([7, "2027-01-03"]));
  eq("วันเสร็จก่อนวันเริ่ม (ข้อมูลเพี้ยน) = ถือว่าทำวันเดียว", j([isMultiDay({ scheduled_date: "2026-12-10", end_date: "2026-12-04" }), rangeEnd({ scheduled_date: "2026-12-10", end_date: "2026-12-04" })]), j([false, "2026-12-10"]));
  eq("วันเสร็จ = วันเริ่ม = ทำวันเดียว", isMultiDay({ scheduled_date: "2026-12-10", end_date: "2026-12-10" }), false);
  eq("ยังไม่ลงวัน (อยู่ในถัง) = ไม่มีวัน", j(rangeDays({ scheduled_date: null, end_date: "2026-12-10" })), j([]));
  eq("ช่วงยาวผิดปกติ ตัดที่เพดาน", rangeDays({ scheduled_date: "2026-01-01", end_date: "2029-01-01" }).length, RANGE_MAX_DAYS);
  eq("เลื่อนวัน ข้ามเดือน", addDaysIso("2026-12-30", 3), "2027-01-02");
  eq("ห่างกี่วัน", diffDays("2026-12-04", "2026-12-10"), 6);

  // ข้อความคัดลอกไปไลน์: ขึ้นครั้งเดียวใต้วันเริ่ม + "ชื่อ วันที่ - วันที่"
  const entries = [
    { customer_name: "สมชาย", work_desc: "ปูกระเบื้อง", extra_note: "", duration_note: "", scheduled_date: "2026-12-04", end_date: "2026-12-10", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
    { customer_name: "คุณนัท", work_desc: "เริ่มงาน", extra_note: "", duration_note: "ทำ3วัน", scheduled_date: "2026-12-04", start_time: "09:00", status: "wait_cf", bucket: "scheduled", kind: "work", sort_order: 1 },
    { customer_name: "ฝน", work_desc: "ต่องานเฟส2", extra_note: "", duration_note: "", scheduled_date: "2026-12-28", end_date: "2027-01-03", start_time: "09:00", status: "confirmed", bucket: "scheduled", kind: "work", sort_order: 0 },
  ];
  const want = [
    "☀️🌤️ อัพเดทคิวเดือนธันวาคม 🌤️✨",
    "",
    "🔴 วันที่ 4 ธันวาคม 2569 , 9.00 น.",
    "- คุณสมชาย 4 - 10 ธ.ค. : ปูกระเบื้อง",
    "- คุณนัท : เริ่มงาน (ทำ3วัน) (รอCF)",
    "",
    "🔴 วันที่ 28 ธันวาคม 2569 , 9.00 น.",
    "- คุณฝน 28 ธ.ค. - 3 ม.ค. : ต่องานเฟส2",
  ].join("\n");
  eq("คัดลอกไปไลน์: ทำหลายวันขึ้น 'ชื่อ วันที่ - วันที่' ครั้งเดียวใต้วันเริ่ม · ไม่ขึ้นซ้ำเดือนถัดไป", buildLineExport(entries), want);
}

console.log(`\n${fail === 0 ? "✓ PASS" : "✗ FAIL"}  ${pass}/${pass + fail}`);
process.exit(fail === 0 ? 0 : 1);
