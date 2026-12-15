import { notFound } from "next/navigation";
import FloorInstallmentSheet from "@/components/floor/FloorInstallmentSheet";
import Harness from "./Harness";

/**
 * หน้าทดสอบหน้าตาใบเสนอราคางานพื้น (dev เท่านั้น — production คืน 404)
 *   ?edit=1  = โหมดแก้ไข · ไม่ใส่ = โหมดพิมพ์ · ?n=40 = จำนวนบรรทัด (ตรวจหลายหน้า · verify-floor-print)
 * ใช้ตรวจว่า 2 โหมดหน้าตาตรงกัน (คอมโพเนนต์ตัวเดียวกัน ต่างแค่ editable)
 */
export const dynamic = "force-dynamic";

const RAW: [string, string, number][] = [
  ["งานส่วนชั้น2 (ระเบียง ห้องเสื้อผ้า)", "งานรื้อราวกันตก-รื้อไม้ระแนง-รื้อคิ้วปูน-รื้อบัว และเก็บงานปูนพร้อมขนทิ้ง", 13500],
  ["งานส่วนชั้น2 (ระเบียง ห้องเสื้อผ้า)", "งานเทปูนปรับพื้น", 10500],
  ["งานส่วนชั้น2 (ระเบียง ห้องเสื้อผ้า)", "งานปูกระเบื้องพื้นพร้อมปูนทราย (ไม่รวมกระเบื้อง)", 9500],
  ["งานส่วนชั้น2 (ระเบียง ห้องเสื้อผ้า)", 'งานเดินท่อร้อยสายไฟดาวน์ไลท์ 3 จุด สวิตช์ 1 จุด ดาวน์ไลท์ 6" สีขาว สวิตช์พานาโซนิคสีขาว', 8500],
  ["งานส่วนห้องเก็บของ", 'งานทำฝ้าฉาบเรียบ 9 มม. ใส่ฉนวนกันร้อน 3"', 9500],
  ["งานส่วนห้องเก็บของ", "งานทาสีผนังตัวบ้านและผนังสมาร์ทบอร์ด JR ภายใน", 12500],
];

const ITEMS = RAW.map(([group_label, name, p], i) => ({
  group_label, name, qty: 1, unit: "งาน",
  material_price: null, labor_price: p, unit_price: p, line_total: p,
  remark: i === 5 ? "งานเพิ่ม" : "", sort_order: i,
}));

export default function DevFloorTest({ searchParams }: { searchParams: { edit?: string; n?: string; inst?: string } }) {
  if (process.env.NODE_ENV === "production") notFound();
  // ?inst=8 = ใบเบิกงวด 8 งวด
  const inst = Number(searchParams.inst) || 0;
  if (inst) {
    let line = 0;
    return (
      <div className="min-h-dvh bg-gray-100 print:bg-white">
        <FloorInstallmentSheet customerName="คุณกาญจนา 089-035-8526" revLabel=" (Rev02)" date="2026-12-15"
          contractor={{ name: "นายเพยาว์", phone: "081", bank_acc: "000-0-00000-0", bank_name: "กสิกรไทย" }}
          rows={Array.from({ length: inst }, (_, i) => ({
            id: i, label: i === inst - 1 ? "งวดสุดท้าย" : `งวด ${i + 1}`, amount: 1000, is_final: i === inst - 1,
            work_items: Array.from({ length: i === 2 ? 45 : 5 }, () => `#${++line}# งานผูกเหล็กเทฟุตติ้ง`).join("\n"),
          }))} />
      </div>
    );
  }
  const n = Number(searchParams.n) || 0;
  const items = n ? Array.from({ length: n }, (_, i) => ({
    ...ITEMS[i % 6], group_label: i < n / 2 ? ITEMS[0].group_label : ITEMS[5].group_label, sort_order: i,
    name: `#${i + 1}# ${ITEMS[i % 6].name}${i % 7 === 2 ? "\n-รวมค่าปูนและค่าแรงเท\n-ไม่รวมขนดินทิ้งนอกหมู่บ้าน" : ""}`,
  })) : ITEMS;
  return (
    <div className="min-h-dvh bg-gray-100 p-4 print:p-0 print:bg-white">
      <Harness initial={items} discount={n ? 500 : 0} editable={searchParams.edit === "1"} />
    </div>
  );
}
