import { salesAccess } from "@/lib/quick-quote/access";
import { loadSalesCalcData } from "@/lib/quick-quote/sales-data";

export const dynamic = "force-dynamic";

/**
 * GET /api/quick-quote/version → { stamp }
 *   หน้า /quote ที่เปิดค้างไว้ถามเป็นระยะว่า "รุ่นโค้ด/ราคาสโตร์/ตัวแก้สูตร" เปลี่ยนไหม — เปลี่ยน = โหลดใหม่
 *   401 = รหัสถูกเปลี่ยนแล้ว (เครื่องนี้หลุด) → หน้าเว็บโหลดใหม่ไปหน้าใส่รหัส
 */
export async function GET() {
  if (!(await salesAccess())) return Response.json({ error: "ยังไม่ได้ใส่รหัส" }, { status: 401 });
  try {
    const { stamp } = await loadSalesCalcData();
    return Response.json({ stamp }, { headers: { "cache-control": "no-store" } });
  } catch {
    // โหลดราคาไม่ได้ชั่วคราว — ไม่ใช่ "มีอัปเดต" อย่าสั่งให้หน้าเว็บโหลดใหม่
    return Response.json({ error: "ตรวจอัปเดตไม่สำเร็จ" }, { status: 503 });
  }
}
