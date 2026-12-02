"use client";

import { useEffect, useLayoutEffect, useState } from "react";

/**
 * ย่อทั้งก้อนให้พอดีความกว้างที่มี (เจ้าของ 1 ธ.ค.69: "เวลาย่อจอ แบ่ง 2 จอในเบราว์เซอร์ อยากให้สเกลมันย่อตาม")
 *   วางเนื้อหาที่ความกว้างออกแบบ (designWidth) แล้วย่อด้วย CSS zoom = ที่ว่าง ÷ designWidth
 *   → หน้าตาเหมือนตอนเต็มจอทุกอย่าง แค่เล็กลง ไม่ต้องเลื่อนซ้ายขวา ไม่โดนตัดคำ
 *   · ที่ว่าง ≥ designWidth = ไม่ย่อ (ทำงานแบบเดิม)
 *   · ย่อแล้วจะเล็กกว่า minScale (จอมือถือ) = ไม่ย่อ ปล่อยให้จัดเรียงแบบจอแคบตามเดิม (ตัวหนังสือเล็กเกินอ่านไม่ออก)
 *   ใช้ zoom ไม่ใช้ transform: zoom ย่อ "ขนาดที่กินพื้นที่" ด้วย หน้าจึงไม่เหลือที่ว่างค้าง
 */
const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useFitScale(designWidth: number, minScale = 0.6, enabled = true) {
  // callback ref (เก็บ element ใน state) — กล่องอาจถูกวาดทีหลัง (หน้าที่มีสถานะ "กำลังโหลด" คืนก่อน) ต้องเริ่มวัดตอนกล่องโผล่
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [avail, setAvail] = useState<number | null>(null);
  useIsoLayoutEffect(() => {
    if (!el) return;
    const read = () => setAvail(el.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") { window.addEventListener("resize", read); return () => window.removeEventListener("resize", read); }
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const raw = avail == null || avail <= 0 ? 1 : avail / designWidth;
  /** จอแคบกว่าขนาดออกแบบ (ไม่ว่าจะย่อได้หรือไม่) */
  const narrow = raw < 1;
  /** กำลังย่ออยู่จริง */
  const fit = enabled && narrow && raw >= minScale;
  return { ref: setEl, fit, narrow, canFit: narrow && raw >= minScale, scale: fit ? raw : 1, style: fit ? ({ width: designWidth, zoom: raw } as React.CSSProperties) : undefined };
}

/** ตัวห่อสำเร็จรูป — ใช้เมื่อไม่ต้องรู้สถานะ fit ข้างใน */
export default function FitScale({ designWidth, minScale = 0.6, children, fallbackClassName = "" }: {
  designWidth: number; minScale?: number; children: React.ReactNode;
  /** class ของกล่องในตอน "ไม่ย่อ" (เช่น overflow-x-auto ให้เลื่อนได้บนจอมือถือ) */
  fallbackClassName?: string;
}) {
  const { ref, fit, style } = useFitScale(designWidth, minScale);
  return (
    <div ref={ref} className={fit ? "" : fallbackClassName}>
      <div style={style}>{children}</div>
    </div>
  );
}
