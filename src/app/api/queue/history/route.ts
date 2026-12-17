import { z } from "zod";
import { requirePermission, type Ctx } from "@/lib/bff/context";
import { withRoute } from "@/lib/bff/handler";
import { ok, err } from "@/lib/bff/response";
import { createServiceClient } from "@/lib/supabase/admin";
import { listQueueHistory, restoreQueue, QueueHistoryError } from "@/lib/queue-history";

export const dynamic = "force-dynamic";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };
const bkkToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

/** แอดมินเห็นทุกคิว (null) · เซลล์เห็น/เอากลับได้เฉพาะคิวตัวเอง */
async function mySales(ctx: Ctx, svc: Db): Promise<string[] | null> {
  if (ctx.role === "ADMIN") return null;
  const { data } = await svc.from("queue_sales").select("id").eq("profile_id", ctx.user.id);
  return ((data ?? []) as { id: string }[]).map((s) => s.id);
}

// GET /api/queue/history?before=<id> — ประวัติย้ายวันเวลา / ลบคิว
export const GET = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "write");
  const svc = createServiceClient() as unknown as Db;
  try {
    const before = Number(new URL(req.url).searchParams.get("before")) || null;
    const r = await listQueueHistory(svc, { before, mySales: await mySales(ctx, svc) });
    return ok(r.items, { next: r.next });
  } catch (e) {
    if (e instanceof QueueHistoryError) return err(e.message, e.status, e.details);
    throw e;
  }
});

const bodySchema = z.object({ id: z.number().int().positive(), force: z.boolean().optional() });

// POST /api/queue/history { id, force? } — เอากลับมา
export const POST = withRoute(async (req: Request) => {
  const ctx = await requirePermission("queue", "write");
  const body = bodySchema.parse(await req.json());
  const svc = createServiceClient() as unknown as Db;
  try {
    return ok(await restoreQueue(ctx.supabase as unknown as Db, svc, ctx.user.id, body.id, {
      force: body.force, today: bkkToday(), mySales: await mySales(ctx, svc),
    }));
  } catch (e) {
    if (e instanceof QueueHistoryError) return err(e.message, e.status, e.details);
    throw e;
  }
});
