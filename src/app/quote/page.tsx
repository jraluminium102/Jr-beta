import type { Metadata } from "next";
import { salesAccess } from "@/lib/quick-quote/access";
import { loadSalesCalcData, type SalesCalcData } from "@/lib/quick-quote/sales-data";
import PinGate from "./PinGate";
import SalesCalc from "./SalesCalc";

/**
 * /quote — หน้าคิดราคาของเซลล์ (หน้างาน + ออฟฟิศ) · คิดราคา 4.0 ตัวเดียวกับเว็บหลัก (เจ้าของ 2 ธ.ค.69 · เดิมเป็นเครื่องคิด 3.9)
 *   · public (นอกกลุ่ม (app)) ไม่ต้องล็อกอิน — ล็อกด้วยรหัส (app_config quote_pin · ดู/เปลี่ยนที่หน้า ตั้งค่า) · คนที่ล็อกอินเว็บหลักอยู่เข้าได้เลย
 *   · ผ่านรหัสแล้วเซิร์ฟเวอร์ค่อยดึงราคาสโตร์ + ตัวแก้สูตร ชุดเดียวกับ /calculator40 ส่งลงมา — ไม่มีสูตร/ราคาแยกของหน้านี้
 *   · โหมดเซลล์: ไม่โชว์ทุน/กำไร ไม่ผูกลูกค้า ไม่บันทึกเข้าระบบ · คิดเร็ว รวมหลายชุด คัดลอกสรุปไปวางในไลน์
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "คิดราคา 4.0 — JR Aluminium",
  robots: { index: false, follow: false },
};

export default async function QuotePage() {
  const access = await salesAccess();
  if (!access) return <PinGate />;

  let data: SalesCalcData;
  try {
    data = await loadSalesCalcData();
  } catch {
    // โหลดราคาสโตร์ไม่ได้ = ไม่ให้คิดราคา (กันได้ราคาตารางเก่าเงียบ ๆ)
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-[#fef4f1] px-6 text-center">
        <div className="max-w-sm">
          <div className="text-lg font-bold text-brand-dark">โหลดราคาไม่สำเร็จ</div>
          <p className="mt-2 text-sm text-ink-2">ระบบดึงราคาล่าสุดจากสโตร์ไม่ได้ จึงยังไม่เปิดให้คิดราคา (กันราคาผิด) — เช็คอินเทอร์เน็ตแล้วลองใหม่</p>
          <a href="/quote" className="press mt-4 inline-block rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white shadow-brand">ลองใหม่</a>
        </div>
      </div>
    );
  }
  return (
    <SalesCalc
      priceOverride={data.priceOverride}
      lineOverrides={data.lineOverrides}
      stamp={data.stamp}
      viaLogin={access === "login"}
    />
  );
}
