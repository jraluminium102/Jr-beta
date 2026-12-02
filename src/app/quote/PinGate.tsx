"use client";

import { useEffect, useState } from "react";

// รหัสที่เครื่องนี้เคยจำไว้ตอนหน้าเก่า (เครื่องคิดราคา 3.9) — ลองใช้ให้อัตโนมัติครั้งเดียว เซลล์จะได้ไม่ต้องใส่ใหม่
const LS_OLD_PIN = "qq.calcpin.v1";

async function tryUnlock(pin: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/quick-quote/unlock", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin }),
    });
    if (res.ok) return { ok: true };
    const j = await res.json().catch(() => null);
    return { ok: false, error: j?.error || "เข้าไม่ได้ ลองอีกครั้ง" };
  } catch {
    return { ok: false, error: "เชื่อมต่อไม่ได้ — เช็คอินเทอร์เน็ตแล้วลองอีกครั้ง" };
  }
}

export default function PinGate() {
  const [pin, setPin] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let old = "";
    try { old = localStorage.getItem(LS_OLD_PIN) || ""; } catch { /* โหมดส่วนตัว */ }
    if (!old) { setReady(true); return; }
    tryUnlock(old).then((r) => {
      try { localStorage.removeItem(LS_OLD_PIN); } catch { /* ignore */ }   // ใช้ได้หรือไม่ได้ก็ไม่เก็บตัวรหัสไว้ในเครื่องแล้ว
      if (r.ok) window.location.reload();
      else setReady(true);
    });
  }, []);

  const submit = async () => {
    if (busy || pin.trim().length < 3) return;
    setErr(null); setBusy(true);
    const r = await tryUnlock(pin.trim());
    if (r.ok) { window.location.reload(); return; }
    setErr(r.error ?? "เข้าไม่ได้"); setBusy(false);
  };

  if (!ready) {
    return <div className="min-h-[100dvh] grid place-items-center bg-[#7d0f15] text-white/70 text-sm">กำลังโหลด…</div>;
  }
  return (
    <div className="min-h-[100dvh] grid place-items-center px-6 py-10 text-white"
      style={{ background: "linear-gradient(160deg,#b3151d 0%,#7d0f15 55%,#4a090d 100%)" }}>
      <div className="w-full max-w-sm">
        <div className="text-center mb-7">
          <div className="text-3xl font-bold tracking-tight">JR Aluminium</div>
          <div className="mt-1 text-sm text-white/75">คิดราคา 4.0 · สำหรับเซลล์</div>
        </div>
        <div className="rounded-2xl bg-white/10 border border-white/15 p-5 backdrop-blur">
          <label htmlFor="qq-pin" className="block text-[13px] text-white/85 mb-2">รหัสผ่าน</label>
          <div className="relative">
            <input
              id="qq-pin" type={show ? "text" : "password"} autoFocus value={pin}
              autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
              className="w-full rounded-xl border border-white/25 bg-white text-[#1f2127] pl-4 pr-16 py-3 text-lg tracking-wider outline-none focus:ring-2 focus:ring-white/60"
            />
            <button type="button" onClick={() => setShow((v) => !v)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg px-2.5 py-2 text-xs font-semibold text-[#7d0f15]">
              {show ? "ซ่อน" : "ดูรหัส"}
            </button>
          </div>
          {err && <div role="alert" className="mt-2 text-sm text-amber-200">{err}</div>}
          <button
            onClick={submit} disabled={busy || pin.trim().length < 3}
            className="press mt-4 w-full min-h-[48px] rounded-xl bg-white text-[#7d0f15] font-bold text-base disabled:opacity-40">
            {busy ? "กำลังตรวจ…" : "เข้าใช้งาน"}
          </button>
        </div>
        <p className="mt-4 text-center text-xs text-white/60">ใส่ครั้งเดียว เครื่องนี้จะจำไว้ · ไม่รู้รหัสถามเจ้าของ/แอดมิน</p>
      </div>
    </div>
  );
}
