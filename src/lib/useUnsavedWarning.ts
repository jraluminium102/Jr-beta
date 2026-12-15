"use client";

import { useEffect } from "react";

// เตือน "มีของยังไม่บันทึก" ก่อนเปลี่ยนหน้าในแอป (เจ้าของสั่ง 25 ส.ค.69 — คิดราคา4.0/ใบปะหน้า/แบบช่าง)
//   ① ดักคลิกลิงก์ในแอป (เมนู <a>) → ถาม confirm ภาษาไทยก่อนพาออก
//     ปุ่มบันทึก/ออกใบเสนอ เป็น <button>+router.push (ไม่ใช่ <a>) → ไม่โดนดัก = บันทึกได้ปกติ
//   ② closeTab = true → ปิดแท็บ/ปิดหน้าต่าง/รีเฟรช ถามก่อนด้วย (เจ้าของสั่ง 15 ธ.ค.69 — หน้าคิดราคา + พิมพ์ใบเสนอ)
//     กล่องนี้เป็นของเบราว์เซอร์ (beforeunload) ข้อความเปลี่ยนไม่ได้ · เบราว์เซอร์ไม่ยอมให้เว็บใช้กล่องของตัวเองตอนปิดแท็บ
//     ⚠ 25 ส.ค.69 เคยใส่แล้วไปเด้งตอนกด "ออกใบเสนอราคา": เว็บเพิ่งอัปเดต → router.push กลายเป็นโหลดหน้าใหม่ทั้งหน้า
//       → ทุกจุดที่บันทึกแล้วเปลี่ยนหน้าเอง ต้องเรียก allowLeave() ก่อน router.push เสมอ (ด่าน verify-unsaved-close)
// ใช้: useUnsavedWarning(isDirty, closeTab?) — isDirty=true เมื่อมีของที่แก้แล้วยังไม่บันทึก
let leaveOkUntil = 0;
/** เว็บพาไปเองหลังบันทึก / ผู้ใช้ตอบตกลงแล้ว → ไม่ต้องถามซ้ำ */
export const allowLeave = () => { leaveOkUntil = Date.now() + 15000; };

export function useUnsavedWarning(isDirty: boolean, closeTab = false) {
  // เข้าหน้าใหม่แล้ว → เลิกใช้ใบอนุญาตของหน้าก่อน (ไม่งั้นกดออกใบเสนอแล้วปิดแท็บใน 15 วิ = ไม่เตือน)
  useEffect(() => { leaveOkUntil = 0; }, []);

  useEffect(() => {
    if (!closeTab) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (Date.now() < leaveOkUntil) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [closeTab]);

  useEffect(() => {
    if (!isDirty) return;

    // ดักคลิกลิงก์ในแอป (capture phase — ก่อน router จะพาไป)
    const onClickCapture = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a");
      if (!a) return;
      const href = a.getAttribute("href");
      if (!href || href.startsWith("#") || a.target === "_blank" || a.hasAttribute("download")) return;
      // ลิงก์ออกนอกเว็บ (http/mailto/tel) — ไม่ดัก (ปล่อยไปตามปกติ)
      if (/^(https?:|mailto:|tel:)/i.test(href)) return;
      if (!window.confirm("มีข้อมูลที่ยังไม่บันทึก — ออกจากหน้านี้เลยไหม?\nที่ทำไว้จะหายนะ")) {
        e.preventDefault();
        e.stopPropagation();
      } else allowLeave();
    };
    document.addEventListener("click", onClickCapture, true);

    return () => {
      document.removeEventListener("click", onClickCapture, true);
    };
  }, [isDirty]);
}
