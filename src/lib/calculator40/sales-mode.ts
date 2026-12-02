"use client";

import { createContext, useContext } from "react";

/**
 * โหมดเซลล์ของเครื่องคิดราคา 4.0 (หน้า /quote · เจ้าของ 2 ธ.ค.69)
 *   หน้าเซลล์ใช้ "ตัวคิดราคา 4.0 ตัวเดียวกับเว็บหลัก" (Calculator40Client) เพื่อให้อัปเดตตามกันเสมอ
 *   ต่างกันแค่การแสดงผล: ไม่โชว์ทุน/กำไร/วิธีคิด ไม่มีแก้ราคา ไม่ผูกลูกค้า ไม่บันทึกเข้าระบบ
 *   ลูก ๆ (ของเสริม ฯลฯ) อ่านโหมดจาก context นี้ — ไม่ต้องส่ง prop ผ่านทุกชั้น
 *
 * ⚠ เพิ่มข้อความที่มีตัวเลขทุน/กำไรในหน้าคิดราคา = ต้องซ่อนในโหมดเซลล์ด้วย (scripts/verify-sales-quote.mjs เฝ้าอยู่)
 */
export const SalesModeContext = createContext(false);
export const useSalesMode = () => useContext(SalesModeContext);

const COST_WORD = /(ทุน|กำไร)/;

/**
 * ตัดข้อความเรื่องทุน/กำไรออกจากป้าย/คำอธิบาย
 *   "ยก 80 กก. (ทุน 6,200)" → "ยก 80 กก."   ·   "มี (+1,100 ทุน)" → "มี"
 *   "(ทุน 6,800/บาน + ค่าส่ง 1,700 …)" → ""   ·   ข้อความนอกวงเล็บยังมีคำว่าทุน/กำไร → ตัดทิ้งทั้งก้อน
 */
export function scrubCostText(s: string | null | undefined): string {
  const src = String(s ?? "");
  if (!COST_WORD.test(src)) return src;
  const t = src.replace(/\s*\([^()]*(?:ทุน|กำไร)[^()]*\)/g, "").trim();
  return COST_WORD.test(t) ? "" : t;
}
