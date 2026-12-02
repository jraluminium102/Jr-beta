import { createHash } from "node:crypto";
import { unstable_noStore as noStore } from "next/cache";
import { createServiceClient } from "@/lib/supabase/admin";
import { fetchAllPaged } from "@/lib/supabase/fetch-all";
import { buildPriceOverride, type StockRow, type PriceOverride } from "@/lib/calculator40/stock-link";
import { CALC_OVERRIDE_SELECT, CALC_OVERRIDE_SELECT_LEGACY, type OverrideRow } from "@/lib/calculator40/link-rows";
import type { LineOverride } from "@/lib/calculator40/line-overrides";

/**
 * ข้อมูลราคาของหน้าคิดราคาเซลล์ (/quote) — ชุดเดียวกับหน้า คิดราคา 4.0 ของเว็บหลักทุกอย่าง
 *   (src/app/(app)/calculator40/page.tsx): ราคาจากสโตร์ทับตารางราคา + ตัวแก้สูตรจากหน้าลิงก์
 *   เจ้าของ 2 ธ.ค.69 "ระวังเรื่องอัพเดทเว็บหลักแล้วเว็บนี้ไม่อัพเดทตาม" → ห้ามมีสูตร/ราคาแยกของหน้านี้เอง
 *   ต่างกันอย่างเดียว: หน้านี้ไม่มีคนล็อกอิน จึงอ่านด้วย service client (หลังผ่านรหัสแล้วเท่านั้น)
 *
 * stamp = ลายนิ้วมือของ "โค้ดคิดราคา (สูตร/ตารางราคา) + ราคาสโตร์ + ตัวแก้สูตร" — หน้าเว็บที่เปิดค้างไว้เอาไปเทียบ
 *   ถ้าเปลี่ยน = ราคาอาจเปลี่ยน ให้โหลดใหม่ (กันเซลล์เปิดค้างทั้งวันแล้วคิดด้วยราคาเก่า)
 *   ไม่ผูกกับเลข deploy — แก้เรื่องอื่นของเว็บไม่ทำให้หน้าเซลล์โหลดใหม่/ขึ้นป้าย "ราคาเก่า" (CALC_SRC_HASH · next.config.mjs)
 */
export type SalesCalcData = { priceOverride: PriceOverride; lineOverrides: LineOverride[]; stamp: string };

/** ตัวแก้สูตรที่ส่งลงหน้า public — เฉพาะช่องที่ตัวคิดราคาใช้ (ไม่ส่งโน้ต/คนแก้/เวลา) */
function publicOverride(r: OverrideRow): LineOverride {
  return {
    product_id: r.product_id, scope: r.scope, match_key: r.match_key, match_name: r.match_name ?? null,
    set_kg: r.set_kg ?? null, set_sku: r.set_sku ?? null, set_qty: r.set_qty ?? null, set_len: r.set_len ?? null,
    set_price: r.set_price ?? null, is_added: !!r.is_added, item_name: r.item_name ?? null, unit: r.unit ?? null, disabled: !!r.disabled,
  };
}

export async function loadSalesCalcData(): Promise<SalesCalcData> {
  noStore();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createServiceClient() as unknown as { from: (t: string) => any };
  let stockErr: unknown = null;
  const [stock, ovRes] = await Promise.all([
    fetchAllPaged<StockRow>(
      (f, t) =>
        db.from("stock_items")
          .select("name, sku, color, supplier, is_weight_based, unit_cost, price_per_kg")
          .eq("is_active", true)
          .order("id", { ascending: true })
          .range(f, t),
      1000,
      (e) => { stockErr = e ?? new Error("stock"); },
    ),
    (async () => {
      const r = await db.from("calc_line_overrides").select(CALC_OVERRIDE_SELECT).eq("scope", "calc");
      if (!r.error) return r;
      return db.from("calc_line_overrides").select(CALC_OVERRIDE_SELECT_LEGACY).eq("scope", "calc");
    })() as Promise<{ data: OverrideRow[] | null; error: unknown }>,
  ]);
  // ⚠ ดึงสโตร์ไม่ครบ = ห้ามปล่อยให้คิดราคาต่อ — ไม่งั้นได้ราคาตารางเก่าเงียบ ๆ แล้วเซลล์เอาไปบอกลูกค้า
  if (stockErr || stock.length === 0) throw new Error("โหลดราคาจากสโตร์ไม่สำเร็จ");
  // ตัวแก้สูตรอ่านไม่ได้ = ไม่ใช้ (พฤติกรรมเดียวกับหน้าเว็บหลัก — สองหน้าต้องได้ราคาเท่ากันเสมอ)
  const priceOverride = buildPriceOverride(stock);
  const lineOverrides = (ovRes.data ?? []).slice().sort((a, b) => Number(a.id) - Number(b.id)).map(publicOverride);
  const calcSrc = process.env.CALC_SRC_HASH || "dev";
  const stamp = createHash("sha1").update(JSON.stringify([calcSrc, priceOverride, lineOverrides])).digest("hex").slice(0, 16);
  return { priceOverride, lineOverrides, stamp };
}
