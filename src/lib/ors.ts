// OpenRouteService — เวลาขับรถจริง (server-only, ใช้ ORS_API_KEY)
// ⚠ 7 ธ.ค.69: ที่อยู่เดิม api.openrouteservice.org ปิดถาวร 24 พ.ย.69 (ตอบ 410) → ย้ายมา api.heigit.org/openrouteservice (คีย์เดิมใช้ได้)
// คืน null ถ้าไม่มี key / call พัง → ผู้เรียก fallback เป็น haversine
// สาเหตุที่เรียกครั้งล่าสุดไม่สำเร็จ (null = สำเร็จ) — ไว้บอกในกล่องเสนอคิว ไม่ให้พังเงียบ (7 ธ.ค.69 เจอว่าไม่ตอบมาพักหนึ่งโดยไม่มีใครรู้)
let lastError: string | null = null;
export const orsLastError = () => lastError;

export async function drivingMinutes(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): Promise<number | null> {
  const key = process.env.ORS_API_KEY;
  if (!key) { lastError = "ยังไม่ได้ตั้งคีย์"; return null; }
  try {
    const res = await fetch("https://api.heigit.org/openrouteservice/v2/matrix/driving-car", {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      // ORS รับพิกัดเป็น [lng, lat]
      body: JSON.stringify({ locations: [[a.lng, a.lat], [b.lng, b.lat]], metrics: ["duration"] }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      lastError = `ตอบรหัส ${res.status}${txt ? " " + txt.replace(/\s+/g, " ").slice(0, 120) : ""}`;
      return null;
    }
    const j = (await res.json()) as { durations?: (number | null)[][] };
    const sec = j?.durations?.[0]?.[1];
    if (typeof sec === "number") { lastError = null; return sec / 60; }
    lastError = "หาเส้นทางระหว่าง 2 จุดนี้ไม่ได้";
    return null;
  } catch (e) {
    lastError = e instanceof Error && e.name === "TimeoutError" ? "ตอบช้าเกิน 6 วินาที" : "ต่อไม่ติด";
    return null;
  }
}
