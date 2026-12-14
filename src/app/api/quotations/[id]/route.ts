import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err, notFound } from "@/lib/bff/response";
import { computeTotals, sumDiscountLines } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { fail, UNAUTHORIZED } from "@/lib/bff";
import { regenSetsFromQuotation, currentAutoQuotations } from "@/lib/production/regen-sets";
import { createServiceClient } from "@/lib/supabase/admin";
import { diffQuotationItems, type DiffItem } from "@/lib/quotation-diff";
import { autoSyncCoverSheet } from "@/lib/cover-sheet/auto-sync";
import { createRevReview, AFTER_DEPOSIT, IN_PROGRESS } from "@/lib/production/rev-review";
import { purgeJobDrawings } from "@/lib/job-drawings/purge";

// บันทึกใบเสนอ = ~10 query ต่อกัน + ขึ้น Rev + สร้างชุดผลิตใหม่ (regen) — ค่าเริ่มต้นของ Vercel สั้น
//   เคยโดนตัดกลางทางแล้วหน้าจอค้าง (เจ้าของแจ้ง 18 ก.ย.69) → ขยายเป็น 60 วินาที (เท่า backfill-geo)
export const maxDuration = 60;

// GET /api/quotations/[id]  → ใบเสนอ + รายการ
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const profile = await getProfile();
  if (!profile) return UNAUTHORIZED();

  const supabase = createClient();
  const { data, error } = await supabase
    .from("quotations")
    .select("*, quotation_items(*)")
    .eq("id", params.id)
    .order("sort_order", { foreignTable: "quotation_items", ascending: true })
    .single();
  if (error) return fail(error.message, 404);
  return ok(data);
}

const ItemSchema = z.object({
  name: z.string().min(1),
  detail: z.string().default(""),
  qty: z.number().positive(),
  unit_price: z.number().min(0),
  sort_order: z.number().int().default(0),
  category: z.string().optional(),        // หมวดสินค้า → สถิติ (คงไว้ตอนแก้จากเครื่องคิด)
  product_id: z.string().optional(),
  group_label: z.string().optional(),     // หัวข้อชุด (0076 เช่น "ห้องนอน 1") — เดิม PATCH ทำหาย (QA HIGH-3)
  calc_recipe: z.any().optional(),        // สูตรคิดราคา 4.0 ต่อข้อ (0093) — โหลดกลับเข้าเครื่องคิดได้
});

const PatchSchema = z.object({
  items: z.array(ItemSchema).min(1, "ต้องมีอย่างน้อย 1 รายการ"),
  vat_rate: z.number().min(0).max(100).default(7),
  discount_pct: z.number().min(0).max(100).default(0),
  discount_amt: z.number().min(0).optional(),   // โหมดบาท — ส่งมา = ใช้ตรง ๆ (ชนะ %)
  discount_label: z.string().max(120).optional(), // หัวข้อส่วนลด (ข้อเดียว)
  discounts: z.array(z.object({ label: z.string().max(120).optional(), pct: z.number().optional(), amt: z.number().optional() })).max(20).optional(), // ส่วนลดหลายรายการ (0105)
  wht_rate: z.number().min(0).max(100).default(0),
  note: z.string().optional(),
  // ระบบ Rev (0093): none=บันทึกทับเฉยๆ · rev=ขึ้น Rev ใหม่ (ทับ) · rev_keep=ขึ้น Rev ใหม่ + เก็บฉบับเดิมเป็นประวัติ
  revision_action: z.enum(["none", "rev", "rev_keep"]).optional(),
  revision_label: z.string().max(40).optional(), // ป้าย Rev พิมพ์เอง (เว้น = auto RevXX)
});

// PATCH /api/quotations/[id] — แก้ items/vat/discount/wht → คำนวณใหม่ด้วย computeTotals
// บล็อกถ้ามี billing_note active (status != cancelled)
export const PATCH = withRoute(async (req: Request, { params }: { params: { id: string } }) => {
  const ctx = await requirePermission("jobs", "write");

  const body = await req.json().catch(() => ({}));
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) return err(parsed.error.errors[0].message, 400);
  const { items, vat_rate, discount_pct, discount_amt, discount_label, discounts, wht_rate, note, revision_action, revision_label } = parsed.data;

  const qId = params.id;

  // 1) ดึงใบเสนอเดิม (รวม rev ปัจจุบัน — คอลัมน์อาจยังไม่มีถ้า 0093 ยังไม่รัน → fallback)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = null;
  {
    const r1 = await ctx.supabase
      .from("quotations")
      .select("id, status, revision_no, revision_label")
      .eq("id", qId)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .single<any>();
    if (r1.error && /revision_/i.test(r1.error.message ?? "")) {
      const r2 = await ctx.supabase.from("quotations").select("id, status").eq("id", qId)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .single<any>();
      q = r2.data;
    } else q = r1.data;
  }
  if (!q) return notFound("ไม่พบใบเสนอราคา");

  // 2) ใบวางบิลที่ออกไปแล้ว — ไม่บล็อกอีกต่อไป (เจ้าของสั่ง 1 ก.ย.69 · 0133)
  //   เดิม: มีบิล active → 409 ให้ไปยกเลิกบิลก่อน = ต้องรื้อเอกสารทั้งชุดทุกครั้งที่แก้ราคา
  //   ตอนนี้: แก้ได้เลย · ใบวางบิลเก็บยอดของตัวเอง (billing_notes.total + งวด) ไม่ได้ดึงสดจากใบเสนอ
  //           → ยอดในบิลไม่ขยับตาม การแก้จึงไม่ทำเอกสารที่ออกไปแล้วเพี้ยน
  //   แทนที่ด้วย: บิลที่อ้าง Rev เก่ากว่าปัจจุบันจะขึ้นป้าย "เช็คยอดใหม่" ให้คนตัดสินใจเอง
  //   ⚠ ห้ามใส่ guard บล็อกกลับเข้ามาโดยไม่ถามเจ้าของ — นี่เป็นมติที่เคาะแล้ว
  const { data: activeBn } = await ctx.supabase
    .from("billing_notes")
    .select("id, code")
    .eq("quotation_id", qId)
    .neq("status", "cancelled");
  const affectedBn = (activeBn ?? []) as { id: number; code: string }[];

  // 2.5) ระบบ Rev (0093) — snapshot ฉบับปัจจุบัน (หัว+รายการ+สูตร) เก็บเป็นประวัติก่อนทับ
  // บัญชีสั่ง: ใบที่ "ส่งลูกค้าแล้ว" (sent/approved) ต้อง snapshot เสมอ ไม่ว่าผู้ใช้เลือกโหมดไหน
  // — ตัวเลขที่เคยยื่นให้ลูกค้าต้องกู้กลับได้เสมอ (audit trail)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: fullQ } = await ctx.supabase
    .from("quotations").select("*, quotation_items(*)").eq("id", qId)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .single<any>();
  const mustSnapshot = revision_action === "rev_keep" || ["sent", "approved"].includes(String(q.status));
  if (mustSnapshot && fullQ) {
    const { error: snapErr } = await ctx.supabase.from("quotation_revisions").insert({
      quotation_id: Number(qId),
      revision_no: Number(q.revision_no) || 0,
      label: String(q.revision_label ?? ""),
      snapshot: fullQ,
      created_by: ctx.user.id,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any);
    if (snapErr) {
      // แยกสาเหตุด้วย Postgres error code (QA MEDIUM): 42P01 = ตารางไม่มี (0093 ยังไม่รัน) · 42501/RLS = ติดสิทธิ์
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pgCode = String((snapErr as any).code ?? "");
      const tableMissing = pgCode === "42P01" || /relation .*quotation_revisions.* does not exist/i.test(snapErr.message ?? "");
      // ผู้ใช้ตั้งใจเก็บประวัติ (rev_keep) → ห้ามเงียบ · ส่วน sent/approved ที่บังคับเอง → non-fatal (log)
      if (revision_action === "rev_keep") {
        if (tableMissing) {
          return err("ยังไม่ได้รัน migration 0093 (ประวัติ Rev) — รันก่อนใช้ 'Rev ใหม่ (เก็บของเดิม)' หรือเลือกแบบไม่เก็บประวัติ", 400);
        }
        if (pgCode === "42501" || /row-level security/i.test(snapErr.message ?? "")) {
          return err("สิทธิ์ไม่พอสำหรับเก็บประวัติ Rev (ต้อง ADMIN/SALES/ACCOUNTING)", 403);
        }
        return err("เก็บประวัติฉบับเดิมไม่สำเร็จ: " + snapErr.message, 500);
      }
      console.warn("[quotations PATCH] forced snapshot (sent/approved) failed (non-fatal):", snapErr.message);
    }
  }

  // ส่วนลดหลายรายการ (0105) — sanitize + รวมยอดฝั่ง server (authoritative · กันเชื่อเลขจาก client)
  const discountLines = (discounts ?? []).map((d) => ({ label: String(d.label ?? "").slice(0, 120), pct: Math.max(0, Number(d.pct) || 0), amt: Math.max(0, Number(d.amt) || 0) }));
  const subtotalCalc = items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.unit_price) || 0), 0);
  // มีส่วนลดหลายข้อ → รวมเป็น discount_amt เดียวป้อน computeTotals · ไม่มี → โหมดเดิม (บาท/%)
  const discount_amt_use = discountLines.length ? sumDiscountLines(subtotalCalc, discountLines) : discount_amt;

  // 3) คำนวณยอดใหม่ทั้งหมดด้วย computeTotals (ส่งบาทมา = ใช้ตรง ๆ · ไม่งั้นคิดจาก %)
  const money = computeTotals({ items, vat_rate, discount_pct, wht_rate, ...(discount_amt_use != null ? { discount_amt: discount_amt_use } : {}) });

  let revUpdate: Record<string, unknown> = {};
  // แก้ใบที่ "วางบิลไปแล้ว" แล้ว "ยอดเงินเปลี่ยน" → บังคับขึ้น Rev แม้ผู้ใช้เลือกโหมด "ทับ" (0133)
  //   ถ้าไม่บังคับ เลข Rev ไม่ขยับ → ใบวางบิลที่ออกไปแล้วจะไม่รู้ตัวว่ายอดต้นทางเปลี่ยน
  //   = ป้าย "เช็คยอดใหม่" ไม่ขึ้น ซึ่งอันตรายกว่าการบล็อกเดิมอีก
  //   ⚠ บังคับเฉพาะเมื่อยอดเปลี่ยนจริง (เจ้าของแจ้ง 11 ธ.ค.69 "เลือกบันทึกทับเฉยๆ แต่ Rev ขึ้นทุกครั้งที่กด"):
  //     เดิมบังคับทุกครั้งที่กดบันทึก → แก้คำผิด/กดบันทึกเฉย ๆ ก็ขึ้น Rev + ลบแบบลูกค้า + ดึงชุดผลิตใหม่ + ป้ายเตือนบนบิล ทั้งที่ยอดเท่าเดิม
  //     ยอดเท่าเดิมทุกช่อง = ใบวางบิลยังถูกอยู่ ไม่มีอะไรต้องเตือน → เคารพที่ผู้ใช้เลือก "ทับเฉยๆ"
  //     อ่านยอดเดิมไม่ได้ (fullQ ว่าง) = ถือว่าเปลี่ยน (ทางปลอดภัย = พฤติกรรมเดิม)
  const MONEY_KEYS = ["subtotal", "discount_amt", "vat_amt", "total", "wht_amt", "net"] as const;
  const moneyChanged = !fullQ || MONEY_KEYS.some((k) => Math.abs((Number(fullQ[k]) || 0) - (Number(money[k]) || 0)) > 0.005);
  const forceRev = affectedBn.length > 0 && moneyChanged && revision_action !== "rev" && revision_action !== "rev_keep";
  if (forceRev || revision_action === "rev" || revision_action === "rev_keep") {
    const curNo = Number(q.revision_no) || 0;
    const nextNo = curNo + 1;
    const label = (revision_label ?? "").trim() || `Rev${String(nextNo).padStart(2, "0")}`;
    revUpdate = { revision_no: nextNo, revision_label: label };
  } else if (revision_label !== undefined) {
    // แก้เฉพาะป้าย Rev (ไม่นับเลขเพิ่ม) — เช่น พิมพ์ป้ายเอง/ลบป้าย
    revUpdate = { revision_label: revision_label.trim() };
  }
  // discount_pct ที่เก็บ = derived จากยอดจริง (โหมดบาท) เพื่อโชว์ให้ตรง · amt เป็นตัวตั้ง
  const storedPct = discount_amt_use != null
    ? (money.subtotal > 0 ? Math.round((money.discount_amt / money.subtotal) * 10000) / 100 : 0)
    : discount_pct;
  // หัวข้อส่วนลดบน header: มีข้อเดียว = ใช้หัวข้อข้อนั้น · หลายข้อ = เว้น (โชว์ breakdown แทน) · ไม่มี discounts = ใช้ค่าเดิม
  const headerLabel = discountLines.length ? (discountLines.length === 1 ? discountLines[0].label : "") : discount_label;

  // 4) update quotations header
  const updateData: Record<string, unknown> = {
    vat_rate,
    discount_pct: storedPct,
    wht_rate,
    subtotal: money.subtotal,
    discount_amt: money.discount_amt,
    vat_amt: money.vat_amt,
    total: money.total,
    wht_amt: money.wht_amt,
    net: money.net,
  };
  if (headerLabel !== undefined) updateData.discount_label = headerLabel;
  if (discounts !== undefined) updateData.discounts = discountLines;  // breakdown (0105)
  if (note !== undefined) updateData.note = note;
  Object.assign(updateData, revUpdate);

  let { error: uErr } = await ctx.supabase
    .from("quotations")
    .update(updateData)
    .eq("id", qId);
  // กันพัง: 0093 (revision_*) หรือ 0105 (discounts) ยังไม่รัน → update ซ้ำแบบตัดคอลัมน์ใหม่ออก (ยอดยังถูก)
  if (uErr && /revision_|discounts/i.test(uErr.message ?? "")) {
    const { revision_no: _rn, revision_label: _rl, discounts: _ds, ...noNew } = updateData as Record<string, unknown>;
    ({ error: uErr } = await ctx.supabase.from("quotations").update(noNew).eq("id", qId));
  }
  if (uErr) throw new Error(uErr.message);

  // 5) replace quotation_items — atomic ผ่าน RPC (0093 · delete+insert ใน txn เดียว กันหัวใบมียอดแต่ไม่มีรายการ)
  const lineItems = items.map((it) => ({
    quotation_id: Number(qId),
    name: it.name,
    detail: it.detail,
    qty: it.qty,
    unit_price: it.unit_price,
    line_total: Math.round((it.qty * it.unit_price + Number.EPSILON) * 100) / 100,
    sort_order: it.sort_order,
    category: String(it.category ?? ""),
    product_id: String(it.product_id ?? ""),
    group_label: String(it.group_label ?? ""), // หัวข้อชุด (0076) — เดิมหายตอน PATCH (QA HIGH-3)
    calc_recipe: it.calc_recipe ?? null,   // สูตรคิดราคา 4.0 (0093) — null = ข้อพิมพ์มือ/ค่าบริการ
  }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sbRpc = ctx.supabase as any;
  const { error: rpcErr } = await sbRpc.rpc("replace_quotation_items", {
    p_q_id: Number(qId),
    p_items: lineItems,
  });
  if (rpcErr) {
    // RPC ยังไม่มี (0093 ยังไม่รัน) → fallback ทางเดิม (delete→insert · ไม่ atomic แต่ใช้งานได้)
    if (!/replace_quotation_items|function/i.test(rpcErr.message ?? "")) {
      throw new Error("บันทึกรายการใหม่ไม่สำเร็จ: " + rpcErr.message);
    }
    const { error: delErr } = await ctx.supabase
      .from("quotation_items")
      .delete()
      .eq("quotation_id", qId);
    if (delErr) throw new Error("ลบรายการเดิมไม่สำเร็จ: " + delErr.message);
    let { error: insErr } = await ctx.supabase
      .from("quotation_items")
      .insert(lineItems);
    // กันพัง: 0093 (calc_recipe) / 0076 (group_label) ยังไม่รัน → insert ซ้ำแบบตัดคอลัมน์นั้นออก
    if (insErr && /calc_recipe|group_label/i.test(insErr.message ?? "")) {
      const noRecipe = lineItems.map(({ calc_recipe: _cr, group_label: _gl, ...r }) => r);
      ({ error: insErr } = await ctx.supabase.from("quotation_items").insert(noRecipe));
    }
    if (insErr) throw new Error("บันทึกรายการใหม่ไม่สำเร็จ: " + insErr.message);
  }

  // 5.5) Rev หลังมัดจำ → ดึงใบเสนอใหม่ทั้งหมดเข้าผลิต/ติดตั้งอัตโนมัติ (เจ้าของเคาะ: auto ทุกครั้งที่ Rev แทนที่ทั้งหมด)
  //   เฉพาะเมื่อ "ขึ้น Rev จริง" (revision_no ขยับ) + งานเคยดึงชุดจากใบเสนอเข้าผลิตแล้ว (อยู่ในผลิต)
  //   replace = ลบชุด auto แล้วดึงใหม่จาก Rev ล่าสุด (คงชุดที่เพิ่มมือ) · best-effort ไม่ให้ล้ม Rev
  const bumpedRev = (revUpdate as { revision_no?: number }).revision_no != null;
  const jobIdForSets = (fullQ as { job_id?: string | null } | null)?.job_id ?? null;
  let revReviewCreated = false;
  if (bumpedRev && jobIdForSets) {
    // ── Rev. หลังมัดจำ (0169 · เจ้าของ 3 พ.ย.69): งานมัดจำแล้ว → ต้องให้ฝ่ายผลิตตรวจทุกครั้ง ──
    //   1) ชุดผลิต: ยังไม่ลงมือ (เฟสออฟฟิศ) = ดึงใหม่ให้เลยเหมือนเดิม · ลงมือแล้ว (QUEUED ขึ้นไป) = "รอฝ่ายผลิตตัดสิน"
    //      (เดิม replace ลบทุกชุด auto → ความคืบหน้าช่าง/วัสดุ/QC หายเงียบ ๆ กลางคัน — อันตราย)
    //   2) ใบปะหน้า: ไม่มีใครแก้มือ = อัปเดตตาม Rev ให้เอง · แก้มือแล้ว = ปล่อยป้ายเตือน (rev_stale) ให้คนดู
    //   3) บันทึก job_rev_reviews = ป้าย "⚠ Rev รอตรวจ" บนหน้าผลิต/ตารางช่าง จนกว่าฝ่ายผลิตกดรับทราบ
    //   4) แบบลูกค้า (job_drawings): ลบทิ้งทั้งหมดทุกครั้งที่ขึ้น Rev (เจ้าของ 3 พ.ย.69) — แบบเก่าค้างทำให้คนทำลืม ต้องสแตมป์ใหม่จาก Rev ล่าสุด
    try {
      const svcPurge = createServiceClient() as unknown as { from: (t: string) => any; storage?: any };
      const purged = await purgeJobDrawings(svcPurge, jobIdForSets);
      if (purged.count > 0) {
        await audit({ jobId: jobIdForSets, userId: ctx.user.id, action: "JOB_DRAWINGS_PURGED_ON_REV", table: "job_drawings", recordId: jobIdForSets,
          newValue: { rev_no: (revUpdate as { revision_no?: number }).revision_no ?? null, removed: purged.count, names: purged.names } });
      }
    } catch (e) { console.error("[rev-purge-drawings]", e); }
    try {
      const { data: jobRow } = await ctx.supabase.from("jobs").select("status").eq("id", jobIdForSets).maybeSingle<{ status: string }>();
      const { data: prodRow } = await ctx.supabase.from("productions").select("status").eq("job_id", jobIdForSets).maybeSingle<{ status: string }>();
      const afterDeposit = AFTER_DEPOSIT.has(String(jobRow?.status ?? ""));
      const prodStatus = String(prodRow?.status ?? "");

      let setsRegen = "none";
      // 16 ต.ค.69 (QA R1/N2): regen เฉพาะเมื่อชุดปัจจุบันมาจาก "ใบที่กำลัง Rev ใบเดียว" และดึงใบนี้ตรง ๆ (ไม่ให้ pickJobQuotation เลือกใบอื่น)
      //   Rev ใบ B ขณะชุดมาจากใบ A → ไม่แตะ (กันสลับออเดอร์) · ชุดปนหลายใบ (A+B) → ไม่แตะ (replace จะลบของ B เงียบ ๆ — ให้เคลียร์ที่หน้าผลิตก่อน)
      //   regen พัง/ดึงไม่ได้ (QA HIGH-2/3) → ห้ามกลืนทั้งก้อน ต้องบันทึกรีวิวต่อเสมอ (ไม่งั้น "งานหลุด" เหมือนเดิม)
      try {
        const cur = await currentAutoQuotations(sbRpc, jobIdForSets);
        if (cur.length === 1 && cur[0].id === Number(qId)) {
          if (afterDeposit && IN_PROGRESS.has(prodStatus)) {
            setsRegen = "deferred";
          } else {
            const res = await regenSetsFromQuotation(sbRpc, jobIdForSets, ctx.user.id, { replace: true, quotationId: Number(qId) });
            setsRegen = res.reason ? "deferred" : "auto";   // ดึงไม่ได้ (เช่น Rev ตัดสเปคหมด) → ให้ฝ่ายผลิตตัดสินเอง
          }
        } else if (cur.length > 0) {
          setsRegen = "skipped";
          console.warn("[rev-regen-sets] skip: ชุดผลิตของงานมาจากใบอื่น", { job: jobIdForSets, rev: qId, current: cur.map((c) => c.code) });
        }
      } catch (e) { setsRegen = "error"; console.error("[rev-regen-sets]", e); }

      if (afterDeposit) {
        const svc = createServiceClient() as unknown as { from: (t: string) => any };
        // เรียงทั้งสองฝั่งก่อนเทียบ (QA MED-8): embed ไม่การันตีลำดับ · ชื่อซ้ำ 2 ชุดจะจับคู่ผิดถ้าไม่เรียง
        const bySort = (a: DiffItem & { id?: number }, b: DiffItem & { id?: number }) => (Number(a.sort_order) - Number(b.sort_order)) || (Number(a.id ?? 0) - Number(b.id ?? 0));
        const oldItems = ([...((fullQ as { quotation_items?: unknown[] } | null)?.quotation_items ?? [])] as (DiffItem & { id?: number })[]).sort(bySort);
        const newItems = ([...lineItems] as unknown as (DiffItem & { id?: number })[]).sort(bySort);
        const summary = diffQuotationItems(oldItems, newItems);
        const newRevNo = Number((revUpdate as { revision_no?: number }).revision_no);
        const coverSync = await autoSyncCoverSheet(svc, { jobId: jobIdForSets, quotationId: Number(qId), newRevNo, oldItems, newItems, userId: ctx.user.id }).catch(() => "manual" as const);
        revReviewCreated = await createRevReview(svc, {
          job_id: jobIdForSets, quotation_id: Number(qId), rev_no: newRevNo,
          rev_label: String((revUpdate as { revision_label?: string }).revision_label ?? ""),
          from_status: prodStatus, job_status: String(jobRow?.status ?? ""), summary,
          sets_regen: setsRegen, cover_sync: coverSync,
          created_by: ctx.user.id, created_by_name: ctx.profile.full_name ?? "",
        });
        await audit({ jobId: jobIdForSets, userId: ctx.user.id, action: "QUOTE_REV_AFTER_DEPOSIT", table: "quotations", recordId: qId,
          newValue: { rev_no: newRevNo, from_status: prodStatus, sets_regen: setsRegen, cover_sync: coverSync, changes: summary.length } });
      }
    } catch (e) { console.error("[rev-after-deposit]", e); }
  }

  // 6) audit — เก็บ oldValue (ยอดเดิม) ด้วย เพื่อตรวจย้อนหลังได้แม้ไม่ได้ snapshot (บัญชีสั่ง)
  await audit({
    userId: ctx.user.id,
    action: "PATCH_QUOTATION",
    table: "quotations",
    recordId: qId,
    oldValue: fullQ
      ? { subtotal: fullQ.subtotal, discount_amt: fullQ.discount_amt, vat_amt: fullQ.vat_amt, total: fullQ.total, net: fullQ.net, item_count: (fullQ.quotation_items ?? []).length, revision_label: fullQ.revision_label ?? "" }
      : undefined,
    newValue: { ...money, vat_rate, discount_pct: storedPct, discount_label: discount_label ?? "", wht_rate, item_count: items.length, ...(revUpdate.revision_label ? { revision_label: revUpdate.revision_label } : {}) },
  });

  // บอกหน้าจอว่ามีใบวางบิลใบไหนบ้างที่เพิ่งกลายเป็น "อ้าง Rev เก่า" — จะได้เตือนคนแก้ทันที
  return ok({
    id: Number(qId), ...money,
    // ใบวางบิลจะ "อ้าง Rev เก่า" ก็ต่อเมื่อครั้งนี้ขึ้น Rev จริง (เดิมส่งทุกใบแม้ Rev ไม่ขยับ)
    staleBillingNotes: bumpedRev ? affectedBn.map((b) => b.code) : [],
    revForced: forceRev,   // true = ผู้ใช้เลือก "ทับเฉยๆ" แต่ระบบขึ้น Rev ให้เอง (วางบิลแล้ว + ยอดเปลี่ยน) → หน้าจอบอกเหตุผล
    revisionLabel: (revUpdate as { revision_label?: string }).revision_label ?? null,
    revReview: revReviewCreated,   // true = ส่งเข้า "Rev. หลังมัดจำ" ให้ฝ่ายผลิตตรวจแล้ว
  });
});
