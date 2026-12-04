import { requirePermission } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { getClipTeamToken } from "@/lib/clips-server";

export const dynamic = "force-dynamic";

// GET /api/clips/link — ลิงก์ทีมตัด (/clip-team/<token>) ไว้คัดลอกส่งให้คนตัดคลิป
export const GET = withRoute(async (req: Request) => {
  await requirePermission("clips", "write");
  const token = await getClipTeamToken();
  if (!token) return err("ยังไม่มีลิงก์ทีมตัด — ต้องรันไฟล์ 0177_clip_jobs.sql ก่อน", 404);
  return ok({ url: new URL(`/clip-team/${token}`, req.url).toString() });
});
