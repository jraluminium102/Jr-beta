import { z } from "zod";
import { requirePermission } from "@/lib/bff/context";
import { withRoute, audit } from "@/lib/bff/handler";
import { ok, err, notFound } from "@/lib/bff/response";
import { getTaxLockBefore } from "@/lib/doc-cutoff";
import { nextDocumentCode } from "@/lib/doc-code";
import { receiptRegrossFix } from "@/lib/money";

// POST /api/receipts/[id]/reissue — ออกใบเสร็จใหม่ "แทนใบเดิม" เมื่อยอดบนใบเดิมไม่ตรงใบวางบิล
//   (เจ้าของสั่ง 10 ธ.ค.69 · เคส INV2569120008: ติ๊กหัก ณ ที่จ่ายแล้วระบบคิดย้อนขึ้นผิด → รวมทั้งสิ้นเกินยอดงวด)
//
//   หลักการ: "เงินไม่ขยับ เปลี่ยนแค่เอกสาร"
//     · ใบเดิม → ยกเลิก (เก็บเป็นหลักฐาน · รายงานภาษีขายขึ้น "ยกเลิก")
//     · ใบใหม่ → เลขใหม่ วันที่เดิม ยอดคิดจากเงินที่รับจริงของงวด (สูตรเดียวกับออกใบเสร็จปกติ) + หมายเหตุออกแทนเลขที่เดิม
//     · รายการรับเงิน (finance_entries) ย้ายมาผูกใบใหม่ — ไม่ void ไม่สร้างใหม่ · งวดยังชำระแล้วเหมือนเดิม
//       (ต่างจากปุ่ม "ยกเลิกใบเสร็จ" ที่คืนงวดเป็นรอชำระ + void เงิน → ต้องบันทึกชำระใหม่ เสี่ยงวันที่/ยอดเพี้ยน)
//   รับเฉพาะใบที่เข้าเคสคิดย้อนขึ้นผิดจริง (receiptRegrossFix) — ใบอื่นใช้ปุ่มแก้ยอด/ยกเลิกตามเดิม
const Schema = z.object({
  wht_rate: z.coerce.number().optional(),   // ไม่ส่ง = อัตราเดิมของใบ · 0 = ลูกค้าโอนเต็มไม่หัก
  dry_run: z.boolean().optional(),
});

const AMT_KEYS = ["amount", "base_amt", "vat_rate", "vat_amt", "wht_rate", "wht_amt", "net"] as const;

export const POST = withRoute(async (req: Request, { params }: { params: { id: string } }) => {
  const ctx = await requirePermission("finance", "void");
  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return err(parsed.error.errors[0].message, 400);
  const whtOverride = parsed.data.wht_rate;
  if (whtOverride !== undefined && ![0, 1, 2, 3, 5].includes(whtOverride)) return err("อัตราหัก ณ ที่จ่ายไม่ถูกต้อง", 400);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = ctx.supabase as any;
  const { data: rc, error: rcErr } = await sb.from("receipts").select("*").eq("id", params.id).maybeSingle();
  if (rcErr || !rc) return notFound("ไม่พบใบเสร็จ");
  if (rc.is_voided) return err("ใบเสร็จนี้ถูกยกเลิกแล้ว", 409);
  if (!rc.billing_note_id) return err("ใบเสร็จนี้ไม่ได้ออกจากใบวางบิล — ใช้ปุ่มแก้ยอดแทน", 400);

  const lockBefore = await getTaxLockBefore();
  if (lockBefore && String(rc.issue_date) < lockBefore) {
    return err(`ใบนี้อยู่ในเดือนที่ยื่นภาษีปิดแล้ว (ก่อน ${lockBefore}) — ออกใหม่แทนไม่ได้ ต้องปรึกษาผู้สอบบัญชี`, 409);
  }

  const { data: bn } = await sb.from("billing_notes").select("id, code, wht_rate, status").eq("id", rc.billing_note_id).maybeSingle();
  if (!bn) return err("ไม่พบใบวางบิลของใบเสร็จนี้", 409);
  let inst = null;
  if (rc.installment_id) {
    ({ data: inst } = await sb.from("billing_installments").select("*").eq("id", rc.installment_id).maybeSingle());
    if (!inst) return err("ไม่พบงวดของใบเสร็จนี้", 409);
  }

  // เงินที่รับจริงของใบนี้ = รายการรับเงินที่ผูกใบเสร็จ (อ่านไม่ได้ = หยุด ไม่เดา · ไม่มีรายการ = ใช้ยอดที่ลงรับบนใบ)
  const { data: fes, error: feErr } = await sb.from("finance_entries").select("id, amount")
    .eq("receipt_id", rc.id).eq("is_voided", false);
  if (feErr) return err("อ่านรายการรับเงินไม่สำเร็จ: " + feErr.message, 500);
  const feRows = (fes ?? []) as { id: string; amount: number }[];
  if (feRows.length > 1) return err("ใบเสร็จนี้ผูกรายการรับเงินมากกว่า 1 รายการ — ออกใหม่อัตโนมัติไม่ได้", 409);
  const settled = feRows.length === 1 ? Number(feRows[0].amount) || 0 : Number(rc.amount) || 0;

  const next = receiptRegrossFix(rc, bn, inst, settled, whtOverride);
  if (!next) return err("ยอดบนใบเสร็จนี้ไม่เข้าเคสที่ออกใหม่อัตโนมัติได้ (ยอดรวมไม่เกินยอดที่รับ / เป็นบิลที่หัก ณ ที่จ่ายระดับใบ / งวดบิลค่าแรง)", 409);

  const oldVals: Record<string, unknown> = {};
  for (const k of AMT_KEYS) oldVals[k] = rc[k];
  if (parsed.data.dry_run) return ok({ dry_run: true, code: rc.code, old: oldVals, next });

  // 1) ออกเลขใหม่ (เดือนตามวันที่เดิมของใบ) + สร้างใบใหม่ก่อน — พังตรงนี้ = ยังไม่มีอะไรเปลี่ยน
  const { code, error: codeErr } = await nextDocumentCode(ctx.supabase, "INV", String(rc.issue_date));
  if (!code) return err("ออกรหัสไม่สำเร็จ: " + (codeErr ?? ""), 500);
  // ป.86/2542: ใบใหม่ลงวันที่เดิม + หมายเหตุว่าออกแทนฉบับเดิมเลขที่ใด พร้อมเหตุที่ยกเลิก (นักบัญชี 10 ธ.ค.69)
  const replaceNote = `เป็นการยกเลิกและออกใบกำกับภาษีฉบับใหม่แทนฉบับเดิมเลขที่ ${rc.code} เนื่องจากคำนวณมูลค่าและภาษีมูลค่าเพิ่มไม่ถูกต้อง`;
  const oldNote = String(rc.note ?? "").trim();
  const row: Record<string, unknown> = {
    code,
    billing_note_id: rc.billing_note_id,
    installment_id: rc.installment_id ?? null,
    customer_snapshot: rc.customer_snapshot,
    issue_date: rc.issue_date,
    payment_method: rc.payment_method,
    note: oldNote ? `${oldNote}\n${replaceNote}` : replaceNote,
    item_desc: rc.item_desc ?? "",
    created_by: ctx.user.id,
    ...next,
  };
  // คอลัมน์เสริม (migration หลัง ๆ) — คัดลอกเฉพาะที่ใบเดิมมีจริง กัน insert พังถ้า migration ยังไม่รัน
  for (const k of ["doc_kind", "source_revision_no", "ack_revision_no"]) {
    if (k in rc && rc[k] != null) row[k] = rc[k];
  }
  const { data: created, error: insErr } = await sb.from("receipts").insert(row).select("id, code").single();
  if (insErr || !created) return err("สร้างใบเสร็จใหม่ไม่สำเร็จ: " + (insErr?.message ?? ""), 500);

  // 2) ยกเลิกใบเดิม (เฉพาะเอกสาร — ไม่แตะงวด/เงิน) · พลาด = ลบใบใหม่ทิ้ง กันมีใบเสร็จ 2 ใบต่องวด
  const { data: voided, error: vErr } = await sb.from("receipts").update({
    is_voided: true,
    void_reason: `ออกใหม่แทนเป็นเลขที่ ${created.code} (ยอดเดิมไม่ตรงใบวางบิล)`,
    voided_at: new Date().toISOString(),
    voided_by: ctx.user.id,
  }).eq("id", rc.id).eq("is_voided", false).select("id");
  if (vErr || !voided || voided.length === 0) {
    const { data: gone, error: dErr } = await sb.from("receipts").delete().eq("id", created.id).select("id");
    if (dErr || !gone || gone.length === 0) {
      // ถอยกลับไม่สำเร็จ = มีใบเสร็จ 2 ใบในงวดเดียว (VAT นับซ้ำ) → บอกเลขทั้งสองให้ชัด + ลง audit ให้ตามแก้ได้
      await audit({
        userId: ctx.user.id, action: "REISSUE_RECEIPT_ROLLBACK_FAILED", table: "receipts", recordId: String(rc.id),
        newValue: { old_code: rc.code, new_id: created.id, new_code: created.code },
      });
      return err(`ออกใหม่ไม่สำเร็จ และลบใบใหม่ ${created.code} ไม่ได้ — ตอนนี้งวดนี้มีใบเสร็จ 2 ใบ (${rc.code} และ ${created.code}) ให้ยกเลิกใบ ${created.code} ด้วยมือ หรือแจ้งผู้ดูแลระบบ`, 500);
    }
    return err("ยกเลิกใบเดิมไม่สำเร็จ — ยังไม่มีอะไรเปลี่ยน ลองใหม่อีกครั้ง" + (vErr ? ": " + vErr.message : ""), vErr ? 500 : 409);
  }

  // 3) ย้ายรายการรับเงินมาผูกใบใหม่ (ยอด/วันที่/สถานะเงินไม่เปลี่ยน)
  let moveWarn = "";
  if (feRows.length === 1) {
    const { data: moved, error: mErr } = await sb.from("finance_entries").update({ receipt_id: created.id }).eq("id", feRows[0].id).select("id");
    if (mErr || !moved || moved.length === 0) {
      moveWarn = "ออกใบใหม่แล้ว แต่ย้ายรายการรับเงินมาผูกใบใหม่ไม่สำเร็จ — แจ้งผู้ดูแลระบบ" + (mErr ? " (" + mErr.message + ")" : "");
    }
  }

  await audit({
    userId: ctx.user.id, action: "REISSUE_RECEIPT", table: "receipts", recordId: String(rc.id),
    oldValue: { code: rc.code, ...oldVals },
    newValue: { new_id: created.id, new_code: created.code, ...next, finance_entry_moved: feRows.length === 1 && !moveWarn },
  });

  return ok({ id: created.id, code: created.code, old_code: rc.code, ...(moveWarn ? { notice: moveWarn } : {}) });
});
