"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Calculator40Client from "@/components/Calculator40Client";
import type { PriceOverride } from "@/lib/calculator40/stock-link";
import type { LineOverride } from "@/lib/calculator40/line-overrides";
import { clearSalesList } from "@/lib/calculator40/sales-list";

/**
 * หน้าคิดราคาของเซลล์ (/quote · เจ้าของ 2 ธ.ค.69)
 *   เนื้อใน = <Calculator40Client salesMode> ตัวเดียวกับหน้า คิดราคา 4.0 ของเว็บหลัก — แก้เว็บหลักแล้วหน้านี้ได้ตามทันที
 *   ไฟล์นี้มีแค่ "กรอบ" ของหน้าเซลล์: หัวหน้า · เช็คว่ามีอัปเดตแล้วโหลดใหม่ · ออกจากเครื่องนี้
 *   ห้ามเพิ่มสูตร/ราคา/ตัวเลือกสินค้าที่นี่ — ใส่ใน Calculator40Client ที่เดียว
 */
const RELOAD_KEY = "qq.reloadAt";
const CHECK_EVERY_MS = 10 * 60_000;   // เปิดหน้าค้างไว้ ถามทุก 10 นาที
const AWAY_MS = 60_000;               // สลับไปแอปอื่นเกิน 1 นาทีแล้วกลับมา = ถามทันที

export default function SalesCalc({ priceOverride, lineOverrides, stamp, viaLogin }: {
  priceOverride: PriceOverride; lineOverrides: LineOverride[]; stamp: string;
  /** เข้ามาด้วยการล็อกอินเว็บหลัก (ไม่ได้ใช้รหัส) */
  viaLogin: boolean;
}) {
  const [stale, setStale] = useState(false);
  // กำลังกรอกขนาด/แก้ข้อค้างอยู่ไหม (ตัวคิดราคาบอกขึ้นมา) — ค้างอยู่ = ห้ามโหลดหน้าทับ ของที่ยังไม่กดเพิ่มจะหาย
  const busyRef = useRef(false);
  const onBusy = useCallback((b: boolean) => { busyRef.current = b; }, []);

  useEffect(() => {
    let last = Date.now(), busy = false, dead = false;
    const check = async (cameBack: boolean) => {
      if (busy || dead) return;
      busy = true;
      try {
        const r = await fetch("/api/quick-quote/version", { cache: "no-store" });
        if (r.status === 401) { window.location.reload(); return; }   // รหัสถูกเปลี่ยน → กลับไปหน้าใส่รหัส
        if (!r.ok) return;                                            // ตรวจไม่ได้ชั่วคราว = ยังไม่ทำอะไร
        const j = (await r.json()) as { stamp?: string };
        if (!j.stamp || j.stamp === stamp) return;
        // มีอัปเดต: เพิ่งกลับมาที่หน้า และไม่ได้กรอกอะไรค้าง = โหลดใหม่เลย · กำลังใช้/กรอกค้างอยู่ = ขึ้นแถบให้กดเอง
        //   รายการที่คิดไว้จำอยู่ในเครื่อง โหลดใหม่แล้วไม่หาย · กันโหลดวนด้วยการจำเวลาโหลดล่าสุด
        let recent = false;
        try { recent = Date.now() - Number(sessionStorage.getItem(RELOAD_KEY) || 0) < 5 * 60_000; } catch { /* ignore */ }
        if (cameBack && !recent && !busyRef.current) {
          try { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); } catch { /* ignore */ }
          window.location.reload();
        } else setStale(true);
      } catch { /* เน็ตหลุด — รอบหน้าค่อยถามใหม่ */ } finally { busy = false; last = Date.now(); }
    };
    const onVis = () => { if (document.visibilityState === "visible" && Date.now() - last > AWAY_MS) check(true); };
    const iv = window.setInterval(() => { if (document.visibilityState === "visible") check(false); }, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVis);
    return () => { dead = true; window.clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, [stamp]);

  async function signOut() {
    if (!window.confirm("ออกจากเครื่องนี้? รายการที่คิดไว้จะถูกล้าง และครั้งหน้าต้องใส่รหัสใหม่")) return;
    clearSalesList();   // คนถัดไปที่ใช้เครื่องนี้ต้องไม่เห็นรายการเดิม
    try { await fetch("/api/quick-quote/unlock", { method: "DELETE" }); } catch { /* ignore */ }
    window.location.reload();
  }

  return (
    <div className="bgwrap qq-sales min-h-[100dvh]">
      {/* มือถือ: ช่องกรอกต้อง ≥16px ไม่งั้น iPhone ซูมหน้าเองทุกครั้งที่แตะช่อง */}
      <style dangerouslySetInnerHTML={{ __html: `
        @media (max-width: 640px) {
          .qq-sales input, .qq-sales select, .qq-sales textarea { font-size: 16px !important; }
          .qq-sales .qq-list button { min-width: 40px; min-height: 40px; font-size: 15px; }
        }
      ` }} />
      <header className="sticky top-0 z-30 border-b border-black/5 bg-white/85 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-[1500px] items-center gap-2 px-3 py-2.5 sm:px-5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-sm font-bold text-white shadow-brand">JR</span>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[15px] font-bold text-brand-dark">คิดราคา 4.0</div>
            <div className="truncate text-[11px] text-ink-3">สำหรับเซลล์ · ราคาชุดเดียวกับเว็บหลัก</div>
          </div>
          {viaLogin
            ? <a href="/calculator40" className="press ml-auto shrink-0 rounded-lg px-2.5 py-2 text-xs font-semibold text-ink-2 glass-soft">ไปเว็บหลัก</a>
            : <button type="button" onClick={signOut} className="press ml-auto shrink-0 rounded-lg px-2.5 py-2 text-xs text-ink-3 hover:text-red-600">ออกจากเครื่องนี้</button>}
        </div>
        {stale && (
          <button type="button" onClick={() => window.location.reload()}
            className="block w-full bg-amber-400 px-3 py-2 text-center text-sm font-semibold text-amber-950">
            ราคามีการอัปเดต — กดเพิ่มข้อที่กรอกค้างลงรายการก่อน แล้วแตะตรงนี้เพื่อโหลดใหม่ (รายการที่เพิ่มแล้วไม่หาย)
          </button>
        )}
      </header>
      <main className="mx-auto max-w-[1500px] px-3 py-4 sm:px-5">
        <Calculator40Client salesMode salesStamp={stamp} onSalesBusy={onBusy} customers={[]} priceOverride={priceOverride} lineOverrides={lineOverrides} />
      </main>
    </div>
  );
}
