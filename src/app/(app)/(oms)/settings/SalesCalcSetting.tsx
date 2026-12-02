"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/**
 * หน้าคิดราคาของเซลล์ (/quote) — ลิงก์ + รหัสผ่าน (เจ้าของ 2 ธ.ค.69 "จำ Pin ไม่ได้")
 *   ดูรหัสปัจจุบัน · เปลี่ยนรหัส (ทุกเครื่องที่เคยใส่รหัสเก่าต้องใส่ใหม่) · คัดลอกลิงก์ส่งให้เซลล์
 */
type PinInfo = { pin: string; source: "env" | "db" | "none" };

export default function SalesCalcSetting() {
  const [info, setInfo] = useState<PinInfo | null>(null);
  const [denied, setDenied] = useState(false);
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [link, setLink] = useState("/quote");

  useEffect(() => {
    setLink(`${window.location.origin}/quote`);
    api.get<PinInfo>("/settings/quote-pin")
      .then((r) => setInfo(r.data))
      .catch(() => setDenied(true));
  }, []);

  async function copy(text: string, done: string) {
    try { await navigator.clipboard.writeText(text); setMsg(done); }
    catch { setMsg("คัดลอกไม่ได้ — ลากเลือกข้อความแล้วคัดลอกเอง"); }
  }

  async function save() {
    const pin = next.trim();
    if (!/^[A-Za-z0-9_-]{6,32}$/.test(pin)) { setMsg("รหัสต้องเป็นตัวอักษรอังกฤษ/ตัวเลข 6–32 ตัว (ไม่มีเว้นวรรค)"); return; }
    if (!window.confirm(`เปลี่ยนรหัสเป็น "${pin}" ?\nทุกเครื่องที่เคยใส่รหัสเก่าจะต้องใส่รหัสใหม่`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.post<PinInfo>("/settings/quote-pin", { pin });
      setInfo(r.data); setNext(""); setMsg("เปลี่ยนรหัสแล้ว ✓ ส่งรหัสใหม่ให้เซลล์ด้วย");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally { setBusy(false); }
  }

  if (denied) return null;   // ไม่มีสิทธิ์ตั้งค่า = ไม่ต้องเห็นกล่องนี้
  const box = { background: "rgba(255,255,255,.08)", border: "0.5px solid rgba(255,255,255,.16)", color: "#fff" } as const;

  return (
    <div className="glass-card rounded-2xl p-4 max-w-xl">
      <div className="text-white font-semibold mb-1">หน้าคิดราคาของเซลล์ (คิดราคา 4.0)</div>
      <p className="text-[13px] mb-3" style={{ color: "var(--t-low)" }}>
        ลิงก์แยกให้เซลล์คิดราคาเร็ว ๆ ทั้งหน้างานและออฟฟิศ — ไม่ต้องล็อกอิน ใส่รหัสครั้งเดียว เครื่องจำไว้ ·
        ใช้ตัวคิดราคาและราคาสโตร์ชุดเดียวกับเมนู คิดราคา 4.0 (แก้ที่เว็บหลักแล้วหน้านี้เปลี่ยนตามเอง) · ไม่โชว์ทุน/กำไร
      </p>
      {!info ? (
        <div className="text-[13px]" style={{ color: "var(--t-low)" }}>กำลังโหลด…</div>
      ) : (
        <div className="space-y-3">
          <div>
            <div className="text-[12px] mb-1" style={{ color: "var(--t-low)" }}>ลิงก์</div>
            <div className="flex items-center gap-2 flex-wrap">
              <code className="rounded-lg px-3 py-2 text-sm break-all" style={box}>{link}</code>
              <button onClick={() => copy(link, "คัดลอกลิงก์แล้ว ✓")} className="px-3 py-2 rounded-xl text-sm bg-white/8 text-white/80">คัดลอกลิงก์</button>
              <a href="/quote" target="_blank" rel="noreferrer" className="px-3 py-2 rounded-xl text-sm bg-white/8 text-white/80">เปิดดู</a>
            </div>
          </div>
          <div>
            <div className="text-[12px] mb-1" style={{ color: "var(--t-low)" }}>รหัสผ่านตอนนี้</div>
            <div className="flex items-center gap-2 flex-wrap">
              <code className="rounded-lg px-3 py-2 text-base font-semibold tracking-wider" style={box}>{info.pin || "ยังไม่ได้ตั้ง"}</code>
              {info.pin && <button onClick={() => copy(info.pin, "คัดลอกรหัสแล้ว ✓")} className="px-3 py-2 rounded-xl text-sm bg-white/8 text-white/80">คัดลอกรหัส</button>}
            </div>
            {info.source === "none" && <p className="text-[12.5px] mt-1.5 text-amber-200">ยังไม่มีรหัส — หน้าเซลล์ยังเข้าไม่ได้ ตั้งรหัสด้านล่างก่อน</p>}
          </div>
          {info.source === "env" ? (
            <p className="text-[12.5px]" style={{ color: "var(--t-mid)" }}>รหัสนี้ตั้งไว้ที่ระบบโฮสต์ (Vercel) เปลี่ยนจากหน้านี้ไม่ได้</p>
          ) : (
            <div>
              <div className="text-[12px] mb-1" style={{ color: "var(--t-low)" }}>เปลี่ยนรหัส (ตัวอักษรอังกฤษ/ตัวเลข 6–32 ตัว)</div>
              <div className="flex items-center gap-2 flex-wrap">
                <input value={next} onChange={(e) => setNext(e.target.value)} placeholder="รหัสใหม่" autoComplete="off" autoCapitalize="none" spellCheck={false}
                  className="rounded-lg px-3 py-2 text-sm outline-none w-44" style={box} />
                <button disabled={busy || !next.trim()} onClick={save}
                  className="px-3.5 py-2 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: "#2f6bd8" }}>
                  เปลี่ยนรหัส
                </button>
              </div>
              <p className="text-[12px] mt-1.5" style={{ color: "var(--t-low)" }}>เปลี่ยนแล้วทุกเครื่องที่เคยเข้าไว้จะหลุด ต้องใส่รหัสใหม่ (ใช้ตอนเซลล์ลาออก/รหัสหลุด)</p>
            </div>
          )}
          {msg && <div className="text-[12.5px]" style={{ color: "var(--t-mid)" }}>{msg}</div>}
        </div>
      )}
    </div>
  );
}
