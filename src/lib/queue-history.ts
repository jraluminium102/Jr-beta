/**
 * ประวัติคิวงาน — ย้ายวันเวลา / ลบคิว + เอากลับมา (เจ้าของสั่ง 17 ธ.ค.69)
 *
 * เก็บใน audit_logs (ตารางเดิม ไม่มี migration):
 *   QUEUE_MOVED           old/new = { queue_date, queue_time, sales_id } · new มี customer_name, job_type, address
 *   QUEUE_REMOVED         old = { row: คิวทั้งแถว, customer: ลูกค้าที่อาจถูกลบตามไป, profiles: นามออกบิลของลูกค้านั้น } = ของที่ใช้กู้คืน
 *   QUEUE_CANCELLED_KEPT  เหมือนข้างบน แต่แถวคิวยังอยู่ (มีงานผูก) แค่ตั้งเป็น "ยกเลิก"
 *   QUEUE_RESTORED        new = { from_audit: เลข audit ที่เอากลับ }
 * ⚠ ต้องเก็บสำเนาให้ได้ก่อนถึงจะลบ — เก็บไม่ได้ = ไม่ลบ
 * ⚠ แถวที่ลบก่อน 17 ธ.ค.69 ไม่มีสำเนา (old_value ว่าง) → ไม่แสดง เอากลับไม่ได้
 *
 * sb = client ของคนที่ล็อกอิน (RLS คุม: เซลล์แตะได้เฉพาะคิวตัวเอง) · svc = service role (audit_logs / ทะเบียนลูกค้า)
 * ไฟล์นี้ห้าม import อะไร — scripts/verify-queue-history.mjs รันกับฐานข้อมูลจำลอง
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { from: (t: string) => any };
type Row = Record<string, any>;

export class QueueHistoryError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) { super(message); this.status = status; this.details = details; }
}

export type QueueSlot = { date: string | null; time: string | null; sales: string | null };
export type QueueHistoryItem = {
  id: number; kind: "move" | "delete"; at: string; by: string;
  queue_id: string; customer_name: string; job_type: string; address: string;
  from: QueueSlot; to: QueueSlot | null;
  /** can = กดเอากลับได้ · done = อยู่ที่เดิมแล้ว/เอากลับแล้ว · blocked = ทำไม่ได้ (ดู note) */
  state: "can" | "done" | "blocked"; note: string;
};

const DELETE_ACTIONS = ["QUEUE_REMOVED", "QUEUE_CANCELLED_KEPT"];
const OPEN = ["PENDING", "PROPOSED", "CONFIRMED"];

/** "10.00" / "9:30:00" → "HH:MM" · ว่าง → null */
export function hhmm(v: unknown): string | null {
  const s = String(v ?? "").trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[:.](\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : s;
}
const day = (v: unknown): string | null => String(v ?? "").slice(0, 10) || null;
const slotOf = (r: Row) => ({ queue_date: day(r.queue_date), queue_time: hhmm(r.queue_time), sales_id: (r.sales_id ?? null) as string | null });
const sameSlot = (a: Row, b: Row) => {
  const x = slotOf(a), y = slotOf(b);
  return x.queue_date === y.queue_date && x.queue_time === y.queue_time && x.sales_id === y.sales_id;
};

async function addAudit(svc: Db, e: { userId: string; action: string; queueId: string; old?: unknown; new?: unknown }): Promise<number> {
  const { data, error } = await svc.from("audit_logs").insert({
    user_id: e.userId, action: e.action, table_name: "queue_entries", record_id: e.queueId,
    old_value: e.old ?? null, new_value: e.new ?? null,
  }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "audit insert failed");
  return data.id;
}

/** เรียกหลังบันทึกคิว — วัน/เวลา/เซลล์เปลี่ยน = จดไว้ (จดไม่ได้ ไม่ล้มการบันทึกคิว) */
export async function logQueueMove(svc: Db, userId: string, before: Row | null, after: Row, undoOf?: number): Promise<void> {
  if (!before || sameSlot(before, after)) return;
  try {
    await addAudit(svc, {
      userId, action: "QUEUE_MOVED", queueId: after.id, old: slotOf(before),
      new: {
        ...slotOf(after), customer_name: after.customer_name ?? "", job_type: after.job_type ?? "", address: after.address ?? "",
        ...(undoOf ? { undo_of: undoOf } : {}),
      },
    });
  } catch (e) { console.error("[queue move history]", e instanceof Error ? e.message : e); }
}

/**
 * ลบคิว — เก็บสำเนาก่อน แล้วค่อยลบ + เก็บกวาดลูกค้า "ใหม่" ที่ผูกเฉพาะคิวนี้
 *   - มีงานผูก + เลือกสถานะ "ยกเลิก" (keepIfJob) → เก็บแถวไว้ ตั้งเป็น "ยกเลิก"
 *   - มีงานผูก + กดลบ → ไม่ให้ลบ บอกเหตุผล (เดิมเงียบ: บอกว่าลบแล้วแต่คิวยังอยู่)
 *     ห้ามแอบตั้งเป็นยกเลิกให้ — ค่าประเมินที่ยังไม่จ่ายจะหลุดจาก "เช็คค่าประเมิน" และสถิติจะลด
 *   - ลูกค้าเก่า (target_customer_id / มีงานหรือคิวอื่น) → ไม่แตะทะเบียน
 */
export async function removeQueue(sb: Db, svc: Db, userId: string, queueId: string, opts: { keepIfJob?: boolean } = {}):
  Promise<{ soft: boolean; removedCustomerId: number | null }> {
  const { data: row, error } = await sb.from("queue_entries").select("*").eq("id", queueId).maybeSingle();
  if (error) throw new QueueHistoryError(400, `อ่านคิวไม่สำเร็จ: ${error.message}`);
  if (!row) throw new QueueHistoryError(404, "ไม่พบคิวนี้ (อาจถูกลบไปแล้ว)");

  const cid: number | null = row.customer_id != null && row.customer_id !== row.target_customer_id ? row.customer_id : null;
  let cust: Row | null = null, profs: Row[] = [];
  if (cid != null) {
    const [c, p] = await Promise.all([
      svc.from("customers").select("*").eq("id", cid).maybeSingle(),
      svc.from("billing_profiles").select("*").eq("customer_id", cid),
    ]);
    if (!c.error && !p.error) { cust = c.data ?? null; profs = p.data ?? []; }   // อ่านสำเนาไม่ครบ = ไม่ลบลูกค้า
  }

  const soft = !!(opts.keepIfJob && row.job_id);
  if (soft && row.status === "CANCELLED") return { soft: true, removedCustomerId: null };

  let auditId: number;
  try {
    auditId = await addAudit(svc, {
      userId, action: soft ? "QUEUE_CANCELLED_KEPT" : "QUEUE_REMOVED", queueId,
      old: { row, customer: cust, profiles: profs }, new: { soft, removed_customer_id: null },
    });
  } catch (e) {
    console.error("[queue delete history]", e instanceof Error ? e.message : e);
    throw new QueueHistoryError(503, "เก็บประวัติไม่สำเร็จ เลยยังไม่ได้ลบคิว — ลองอีกครั้ง");
  }
  const dropAudit = () => svc.from("audit_logs").delete().eq("id", auditId);

  if (!soft) {
    const del = await sb.from("queue_entries").delete().eq("id", queueId).select("id");
    if (del.error || !del.data?.length) {
      await dropAudit();
      if (del.error?.code === "23503") throw new QueueHistoryError(409, 'คิวนี้มีงานในระบบแล้ว ลบไม่ได้ — ถ้าไม่เอาคิวนี้แล้ว ให้เปลี่ยนสถานะเป็น "ยกเลิก" แล้วกดบันทึกแทน');
      throw new QueueHistoryError(400, `ลบคิวไม่สำเร็จ${del.error ? `: ${del.error.message}` : " (บัญชีนี้ลบคิวนี้ไม่ได้)"}`);
    }
  }
  if (soft) {
    const up = await sb.from("queue_entries").update({ status: "CANCELLED" }).eq("id", queueId).select("id");
    if (up.error || !up.data?.length) {
      await dropAudit();
      throw new QueueHistoryError(400, `ยกเลิกคิวไม่สำเร็จ${up.error ? `: ${up.error.message}` : ""}`);
    }
    return { soft: true, removedCustomerId: null };
  }

  let removedCustomerId: number | null = null;
  if (cust) {
    const [j, q] = await Promise.all([
      sb.from("jobs").select("id", { count: "exact", head: true }).eq("customer_id", cid),
      sb.from("queue_entries").select("id", { count: "exact", head: true }).eq("customer_id", cid),
    ]);
    if (!j.error && !q.error && (j.count ?? 0) === 0 && (q.count ?? 0) === 0) {
      const d = await sb.from("customers").delete().eq("id", cid).select("id");   // เอกสารอื่นอ้างถึง → ลบไม่ได้ เก็บไว้
      if (!d.error && d.data?.length) {
        removedCustomerId = cid;
        await svc.from("audit_logs").update({ new_value: { soft: false, removed_customer_id: cid } }).eq("id", auditId);
      }
    }
  }
  return { soft: false, removedCustomerId };
}

const PAGE = 100;
/** รายการประวัติ ใหม่สุดก่อน · mySales ≠ null = เห็นเฉพาะคิวของเซลล์คนนั้น */
export async function listQueueHistory(svc: Db, opts: { before?: number | null; mySales?: string[] | null } = {}):
  Promise<{ items: QueueHistoryItem[]; next: number | null }> {
  let query = svc.from("audit_logs").select("id, user_id, action, record_id, old_value, new_value, created_at")
    .in("action", ["QUEUE_MOVED", ...DELETE_ACTIONS]).not("old_value", "is", null)
    .order("id", { ascending: false }).limit(PAGE);
  if (opts.before) query = query.lt("id", opts.before);
  const { data, error } = await query;
  if (error) throw new QueueHistoryError(400, `โหลดประวัติไม่สำเร็จ: ${error.message}`);
  const page = (data ?? []) as Row[];
  const mine = opts.mySales ?? null;
  const rows = mine
    ? page.filter((r) => [r.old_value?.sales_id, r.new_value?.sales_id, r.old_value?.row?.sales_id].some((s) => s && mine.includes(s)))
    : page;
  const next: number | null = page.length === PAGE ? page[page.length - 1].id : null;
  if (!rows.length) return { items: [], next };

  const uniq = (a: unknown[]) => Array.from(new Set(a.filter(Boolean)));
  const [profs, sales, now, rest] = await Promise.all([
    svc.from("profiles").select("id, full_name").in("id", uniq(rows.map((r) => r.user_id))),
    svc.from("queue_sales").select("id, name"),
    svc.from("queue_entries").select("id, status, queue_date, queue_time, sales_id").in("id", uniq(rows.map((r) => r.record_id))),
    svc.from("audit_logs").select("id, new_value").eq("action", "QUEUE_RESTORED").gt("id", rows[rows.length - 1].id).limit(1000),
  ]);
  if (now.error || rest.error) throw new QueueHistoryError(400, `โหลดประวัติไม่สำเร็จ: ${(now.error ?? rest.error).message}`);
  const nameOf = new Map<string, string>((profs.data ?? []).map((p: Row) => [p.id, p.full_name]));
  const salesOf = new Map<string, string>((sales.data ?? []).map((s: Row) => [s.id, s.name]));
  const cur = new Map<string, Row>((now.data ?? []).map((q: Row) => [q.id, q]));
  const restored = new Set<number>((rest.data ?? []).map((r: Row) => Number(r.new_value?.from_audit)));
  const slot = (r: Row): QueueSlot => ({ date: day(r.queue_date), time: hhmm(r.queue_time), sales: r.sales_id ? salesOf.get(r.sales_id) ?? "—" : null });

  const items = rows.map((r): QueueHistoryItem => {
    const q = cur.get(r.record_id);
    const base = { id: r.id as number, at: r.created_at as string, by: nameOf.get(r.user_id) ?? "—", queue_id: r.record_id as string };
    if (r.action === "QUEUE_MOVED") {
      const n = r.new_value ?? {};
      return {
        ...base, kind: "move", customer_name: n.customer_name || "—", job_type: n.job_type || "ประเมินหน้างาน", address: n.address ?? "",
        from: slot(r.old_value), to: slot(n), ...moveState(r.old_value, q),
      };
    }
    const row = r.old_value?.row ?? {};
    const back = restored.has(r.id) || (!!q && (r.action === "QUEUE_REMOVED" || q.status !== "CANCELLED"));
    return {
      ...base, kind: "delete", customer_name: row.customer_name || "—", job_type: row.job_type || "ประเมินหน้างาน", address: row.address ?? "",
      from: slot(row), to: null, state: back ? "done" : "can", note: back ? "เอากลับมาแล้ว" : "",
    };
  });
  return { items, next };
}

function moveState(old: Row, q: Row | null | undefined): { state: QueueHistoryItem["state"]; note: string } {
  if (!q) return { state: "blocked", note: "คิวนี้ถูกลบไปแล้ว ต้องเอาคิวกลับมาก่อน" };
  if (sameSlot(old, q)) return { state: "done", note: "ตอนนี้อยู่วันเวลานี้แล้ว" };
  if (q.status === "DONE") return { state: "blocked", note: "คิวนี้เสร็จแล้ว" };
  if (q.status === "CANCELLED") return { state: "blocked", note: "คิวนี้ยกเลิกแล้ว" };
  return { state: "can", note: "" };
}

/** เรื่องที่ต้องเตือนก่อนเอากลับไปวันเวลาเดิม */
async function slotWarnings(svc: Db, queueId: string, target: Row, status: string, jobType: string, hasJob: boolean, today: string): Promise<string[]> {
  const out: string[] = [];
  const s = slotOf(target);
  if (!OPEN.includes(status) || !s.queue_date) return out;
  if (s.queue_date < today && !hasJob) {
    const assess = ["", "ประเมินหน้างาน", "ประเมิน"].includes(jobType.trim());
    out.push(`วันนัดเดิมผ่านไปแล้ว ระบบจะปิดเป็น "เสร็จ" ให้เอง${assess ? " และสร้างงานให้ด้วย" : ""} ถ้ายังไม่ได้ไป เอากลับมาแล้วให้เปลี่ยนวันนัดใหม่ทันที`);
  }
  if (s.sales_id) {
    const [same, leave] = await Promise.all([
      svc.from("queue_entries").select("id, customer_name, queue_time").eq("sales_id", s.sales_id).eq("queue_date", s.queue_date).in("status", [...OPEN, "DONE"]),
      svc.from("sales_availability").select("kind").eq("sales_id", s.sales_id).eq("date", s.queue_date),
    ]);
    for (const o of (same.data ?? []) as Row[]) {
      if (o.id !== queueId && s.queue_time && hhmm(o.queue_time) === s.queue_time) out.push(`เวลานั้นเซลล์คนนี้มีคิว "${o.customer_name}" อยู่แล้ว`);
    }
    if (((leave.data ?? []) as Row[]).some((l) => ["LEAVE_FULL", "LEAVE_HALF", "HOLIDAY"].includes(l.kind))) out.push("เซลล์คนนี้ลงวันลา/วันหยุดไว้ในวันนั้น");
  }
  return out;
}

/** เอากลับมา: ย้ายคิวกลับวันเวลาเดิม / กู้คิวที่ลบ · มีเรื่องต้องเตือนและยังไม่ยืนยัน → 409 { needs_confirm } */
export async function restoreQueue(sb: Db, svc: Db, userId: string, auditId: number, opts: { force?: boolean; today: string; mySales?: string[] | null }):
  Promise<{ queue_id: string; queue_date: string | null; notes: string[] }> {
  const { data: a, error } = await svc.from("audit_logs").select("id, action, record_id, old_value, new_value").eq("id", auditId).maybeSingle();
  if (error) throw new QueueHistoryError(400, `อ่านประวัติไม่สำเร็จ: ${error.message}`);
  if (!a?.old_value || !["QUEUE_MOVED", ...DELETE_ACTIONS].includes(a.action)) throw new QueueHistoryError(404, "ไม่พบประวัตินี้");
  const isMove = a.action === "QUEUE_MOVED";
  const src: Row = isMove ? a.old_value : a.old_value.row;
  if (opts.mySales && !(src.sales_id && opts.mySales.includes(src.sales_id))) throw new QueueHistoryError(403, "เอากลับได้เฉพาะคิวของตัวเอง");

  // แถวที่มีอยู่จริงอ่านด้วย svc (RLS ของเซลล์อาจมองไม่เห็นคิวที่ย้ายไปเป็นของคนอื่น) · การเขียนยังผ่าน sb
  const { data: cur, error: cErr } = await svc.from("queue_entries").select("*").eq("id", a.record_id).maybeSingle();
  if (cErr) throw new QueueHistoryError(400, `อ่านคิวไม่สำเร็จ: ${cErr.message}`);

  const ask = async (status: string, jobType: string, hasJob: boolean) => {
    if (opts.force) return;
    const w = await slotWarnings(svc, a.record_id, src, status, jobType, hasJob, opts.today);
    if (w.length) throw new QueueHistoryError(409, w.join("\n"), { needs_confirm: true });
  };

  if (isMove) {
    const st = moveState(src, cur);
    if (st.state !== "can") throw new QueueHistoryError(409, st.note);
    await ask(cur.status, cur.job_type ?? "", !!cur.job_id);
    const { data, error: e } = await sb.from("queue_entries").update(slotOf(src)).eq("id", cur.id).select("*").maybeSingle();
    if (e || !data) throw new QueueHistoryError(400, `ย้ายกลับไม่สำเร็จ${e ? `: ${e.message}` : " (บัญชีนี้แก้คิวนี้ไม่ได้)"}`);
    await logQueueMove(svc, userId, cur, data, a.id);
    return { queue_id: data.id, queue_date: day(data.queue_date), notes: [] };
  }

  const notes: string[] = [];
  if (a.action === "QUEUE_CANCELLED_KEPT") {
    if (!cur) throw new QueueHistoryError(409, "ไม่พบคิวนี้แล้ว");
    if (cur.status !== "CANCELLED") throw new QueueHistoryError(409, "คิวนี้กลับมาแล้ว");
    await ask(src.status, src.job_type ?? "", !!cur.job_id);
    const { data, error: e } = await sb.from("queue_entries").update({ status: src.status }).eq("id", cur.id).select("id, queue_date").maybeSingle();
    if (e || !data) throw new QueueHistoryError(400, `เอาคิวกลับไม่สำเร็จ${e ? `: ${e.message}` : ""}`);
    await markRestored(svc, userId, a);
    return { queue_id: data.id, queue_date: day(data.queue_date), notes };
  }

  if (cur) throw new QueueHistoryError(409, "คิวนี้กลับมาแล้ว");
  await ask(src.status, src.job_type ?? "", !!src.job_id);

  // ของที่คิวเคยชี้ไป อาจหายไปแล้ว (ลบงาน / รวมลูกค้าซ้ำ) → ปลดลิงก์นั้น คิวยังกลับมาได้
  const row: Row = { ...src };
  const exists = async (t: string, id: unknown) => {
    const r = await svc.from(t).select("id").eq("id", id).maybeSingle();
    if (r.error) throw new QueueHistoryError(400, `ตรวจข้อมูลที่ผูกไว้ไม่สำเร็จ: ${r.error.message}`);   // อ่านไม่ได้ ≠ ไม่มี
    return !!r.data;
  };
  const links = [["job_id", "jobs", "งาน"], ["target_job_id", "jobs", "งานเดิม"], ["site_ref_job_id", "jobs", "ไซต์เดิม"], ["target_customer_id", "customers", "ลูกค้าเดิมในทะเบียน"]] as const;
  for (const [col, t, label] of links) {
    if (row[col] != null && !(await exists(t, row[col]))) { row[col] = null; notes.push(`${label}ที่เคยผูกไว้ไม่มีแล้ว`); }
  }
  let newCustomer: number | null = null;
  if (row.customer_id != null && !(await exists("customers", row.customer_id))) {
    row.customer_id = null;
    const c = a.old_value.customer as Row | null;
    if (c && a.new_value?.removed_customer_id === c.id) {   // ลูกค้าถูกลบตามคิว → สร้างกลับ (ได้เลขใหม่)
      const rest = { ...c }; delete rest.id;
      const r = await svc.from("customers").insert(rest).select("id").single();
      if (r.data) {
        newCustomer = row.customer_id = r.data.id;
        const ps = ((a.old_value.profiles ?? []) as Row[]).map((p) => { const x: Row = { ...p, customer_id: r.data.id }; delete x.id; return x; });
        if (ps.length && (await svc.from("billing_profiles").insert(ps)).error) notes.push("นามออกบิลของลูกค้าไม่ได้กลับมาด้วย ต้องกรอกใหม่");
      }
    }
    if (row.customer_id == null) notes.push("ลูกค้าในทะเบียนที่เคยผูกไว้ไม่มีแล้ว");
  }
  const { data, error: e } = await sb.from("queue_entries").insert(row).select("id, queue_date").single();
  if (e || !data) {
    if (newCustomer != null) await svc.from("customers").delete().eq("id", newCustomer);
    if (e?.code === "23505" && (await exists("queue_entries", a.record_id))) throw new QueueHistoryError(409, "คิวนี้กลับมาแล้ว");
    throw new QueueHistoryError(400, `เอาคิวกลับไม่สำเร็จ${e ? `: ${e.message}` : ""}`);
  }
  await markRestored(svc, userId, a);
  return { queue_id: data.id, queue_date: day(data.queue_date), notes };
}

async function markRestored(svc: Db, userId: string, a: Row) {
  try { await addAudit(svc, { userId, action: "QUEUE_RESTORED", queueId: a.record_id, new: { from_audit: a.id } }); }
  catch (e) { console.error("[queue restore history]", e instanceof Error ? e.message : e); }
}
