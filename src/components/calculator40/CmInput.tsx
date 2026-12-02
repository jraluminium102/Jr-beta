"use client";

import { useEffect, useState } from "react";
import { mToCm, cmToM, cmText } from "@/lib/calculator40/cm";

/**
 * ช่องกรอกหน่วย "ซม." ที่ผูกกับค่าที่เก็บเป็น "เมตร" (เจ้าของ 2 ธ.ค.69: "แก้หน่วยให้เป็น ซม. ทั้งหมด ตอนนี้บางอันเมตร บางอันเซน")
 *
 *   หลายช่องในคิดราคา 4.0 (ห้องกระจก · ผสมบาน · ของเสริมหลังคา · ความลึกตู้ ฯลฯ) เก็บค่าเป็นเมตรมาตลอด
 *   และสูตร/ใบเสนอเก่า (calc_recipe) ก็จำเป็นเมตร → **ไม่เปลี่ยนค่าที่เก็บ** เปลี่ยนแค่ที่ตาเห็น: โชว์ ×100 · พิมพ์แล้ว ÷100
 *   ราคาจึงเท่าเดิมทุกบาท ใบเก่าเปิดกลับมาแก้ได้เหมือนเดิม
 *
 *   คนที่ชินกรอกเมตร (พิมพ์ 4 ตั้งใจ 4 เมตร) จะได้ 4 ซม. → ขึ้นป้ายเหลืองใต้ช่อง กดทีเดียวแก้เป็น 400 ให้
 *   (ต่ำกว่า warnBelow ซม. ถือว่าน่าสงสัย · ช่องที่ของจริงเล็กได้ เช่น กว้างห่อคาน ให้ส่ง warnBelow ต่ำลง)
 */
export { mToCm, cmToM, cmText };

export default function CmInput({ m, onM, placeholder, className, warnBelow = 30, block = false, disabled, ariaLabel }: {
  /** ค่าที่เก็บ (เมตร) — ตัวเลขหรือข้อความ · 0 / ว่าง = ช่องว่าง */
  m: number | string | null | undefined;
  /** ส่งค่ากลับเป็นเมตร (0 = ผู้ใช้ล้างช่อง) */
  onM: (m: number) => void;
  placeholder?: string;
  className?: string;
  /** ต่ำกว่านี้ (ซม.) = น่าจะกรอกเป็นเมตร → ขึ้นป้ายช่วยแก้ · 0 = ไม่เตือน */
  warnBelow?: number;
  /** ช่องกว้างเต็มแถว (w-full) */
  block?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const ext = mToCm(m);   // ค่าจากภายนอก (ซม.)
  // เก็บข้อความที่กำลังพิมพ์ไว้เอง (พิมพ์ "45." ค้างได้) · ค่าภายนอกเปลี่ยนจากที่อื่น (โหลดสูตร/สลับรุ่น) ค่อยทับ
  const [txt, setTxt] = useState(ext > 0 ? String(ext) : "");
  useEffect(() => {
    // เทียบแบบ "สิ่งที่พิมพ์อยู่ แปลงไป-กลับแล้วได้ค่าภายนอกนี้ไหม" — พิมพ์ละเอียดกว่า 1 ตำแหน่ง (45.55) ช่องต้องไม่เด้งเป็น 45.6 ระหว่างพิมพ์
    setTxt((prev) => (mToCm(cmToM(prev)) === ext ? prev : ext > 0 ? String(ext) : ""));
  }, [ext]);
  const cm = Number(txt) || 0;
  const suspicious = !disabled && warnBelow > 0 && cm > 0 && cm < warnBelow;
  return (
    <span className={block ? "relative block" : "relative inline-block"}>
      <input
        type="number" inputMode="decimal" min={0} step="any" value={txt} placeholder={placeholder} aria-label={ariaLabel} disabled={disabled}
        onChange={(e) => { setTxt(e.target.value); onM(cmToM(e.target.value)); }}
        className={className}
      />
      {suspicious && (
        <button
          type="button"
          onClick={() => { const n = Math.round(cm * 1000) / 10; setTxt(String(n)); onM(cmToM(n)); }}
          className="absolute left-0 top-full z-20 mt-1 whitespace-nowrap rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 shadow"
        >
          ⚠ {cm} ซม. น้อยไปไหม? ถ้าหมายถึง {cm} เมตร กดตรงนี้ = {(Math.round(cm * 1000) / 10).toLocaleString("th-TH")} ซม.
        </button>
      )}
    </span>
  );
}
