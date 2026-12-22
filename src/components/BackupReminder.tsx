"use client";

/**
 * แถบเตือน "ถึงรอบสำรองข้อมูลแล้ว" (เจ้าของ 22 ธ.ค.69 "ทำไงให้ไม่ลืมแบคอัพตามเวลา")
 *   เห็นเฉพาะแอดมิน · ขึ้นเมื่อไม่เคยสำรอง หรือเลยรอบ (BACKUP_REMIND_DAYS) · หายเมื่อสำรองเสร็จเท่านั้น (ไม่มีปุ่มปิด)
 *   เช็คไม่ได้ = ไม่ขึ้น (ไม่กวนหน้าอื่น)
 */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { api } from "@/lib/api";

type Status = { due: boolean; never: boolean; daysSince: number | null };

export default function BackupReminder({ role }: { role: string }) {
  const path = usePathname();
  const [st, setSt] = useState<Status | null>(null);
  const checked = useRef(0);
  useEffect(() => {
    if (role !== "ADMIN") return;
    let off = false;
    const load = () => api.get<Status>("/backup?status=1").then((r) => { if (!off) setSt(r.data); }).catch(() => {});
    const fresh = () => { if (Date.now() - checked.current > 30 * 60000) { checked.current = Date.now(); load(); } };
    fresh();
    const done = () => { checked.current = Date.now(); load(); };
    window.addEventListener("jr-backup-done", done);
    return () => { off = true; window.removeEventListener("jr-backup-done", done); };
  }, [role, path]);
  if (role !== "ADMIN" || !st?.due || path === "/backup") return null;
  return (
    <div className="no-print mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm text-rose-900" role="status">
      <span className="font-semibold">{st.never ? "ยังไม่เคยสำรองข้อมูลระบบ" : `ถึงรอบสำรองข้อมูลแล้ว (ครั้งล่าสุด ${st.daysSince} วันก่อน)`}</span>
      <Link href="/backup" className="ml-auto inline-flex items-center rounded-lg bg-rose-700 px-3 py-1.5 font-semibold text-white hover:bg-rose-800">ไปสำรองข้อมูล</Link>
    </div>
  );
}
