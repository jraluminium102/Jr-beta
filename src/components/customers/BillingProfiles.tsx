"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "@/components/Icon";
import {
  BILL_KINDS, kindLabel, otherKind, openDrafts, isDirty, planSave, canMoveKind, moveKind, copyContactFrom, hasContactInfo, draftOf, blankDraft,
  type BillKind, type BillDraft, type BillDrafts, type BillingProfile,
} from "@/lib/customers/billing-form";

export type { BillingProfile };

// จัดการ "นามออกบิล" ของลูกค้า 1 คน → ออกเอกสารได้หลายนาม (บุคคล/บริษัท)
//   3 ธ.ค.69 (เจ้าของ: "นิติบุคคล / บุคคลธรรมดา ต้องแยกข้อมูลกันได้ ไม่รวมกัน")
//   ฟอร์ม = 2 แท็บ 2 ชุดข้อมูล · สลับแท็บไม่พาข้อมูลข้ามไป · บันทึกแท็บหนึ่งไม่ทับอีกแท็บ (ตรรกะอยู่ lib/customers/billing-form.ts)
export function BillingProfiles({ customerId, canWrite }: { customerId: number; canWrite: boolean }) {
  const [rows, setRows] = useState<BillingProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<BillDrafts | null>(null);   // null = ฟอร์มปิด
  const [tab, setTab] = useState<BillKind>("INDIVIDUAL");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // กันข้อมูลข้ามลูกค้า: คำตอบที่มาช้า (ของลูกค้าคนก่อน / ของรอบโหลดก่อนหน้า) ต้องไม่ถูกเขียนลงจอ
  //   จุดเรียกใส่ key={ลูกค้า} ให้ตัวนี้เริ่มใหม่ทุกครั้งที่เปลี่ยนลูกค้าอยู่แล้ว — ตรงนี้กันอีกชั้น
  const alive = useRef(true);
  const loadSeq = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const r = await fetch(`/api/billing-profiles?customer_id=${customerId}`);
      const j = await r.json().catch(() => null);
      if (alive.current && seq === loadSeq.current) setRows(j?.data ?? []);
    } finally { if (alive.current && seq === loadSeq.current) setLoading(false); }
  }, [customerId]);
  useEffect(() => { load(); return () => { loadSeq.current++; }; }, [load]);
  // เปลี่ยนลูกค้าระหว่างฟอร์มเปิดค้าง → ปิดฟอร์ม (กันบันทึกข้อมูลของคนก่อนลงลูกค้าคนใหม่)
  useEffect(() => { setDrafts(null); setErr(""); }, [customerId]);

  function open(target: BillingProfile | null) {
    const o = openDrafts(rows, target);
    setDrafts(o.drafts); setTab(o.tab); setErr("");
  }
  const form = drafts ? drafts[tab] : null;
  const setField = (patch: Partial<BillDraft>) => {
    setDrafts((d) => (d ? { ...d, [tab]: { ...d[tab], ...patch } } : d));
  };

  async function save() {
    if (!drafts || busy) return;
    const plan = planSave(drafts, rows, tab, customerId);
    if (plan.error) { if (plan.errorTab) setTab(plan.errorTab); setErr(plan.error); return; }
    if (plan.ops.length === 0) { setDrafts(null); return; }
    setBusy(true); setErr("");
    let cur = drafts;
    let savedRows = rows;
    try {
      for (const op of plan.ops) {
        if (!alive.current) return;   // เปลี่ยนลูกค้า/ปิดหน้าไปแล้ว → ไม่ส่งคำสั่งที่เหลือ
        const r = await fetch(op.url, { method: op.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(op.body) });
        const j = await r.json().catch(() => null);
        if (!alive.current) return;
        if (!r.ok) {
          // บันทึกไม่ผ่าน → ค้างฟอร์มไว้ที่แท็บนั้น · แท็บที่ผ่านไปแล้วจำ id ไว้ กดซ้ำไม่สร้างนามซ้ำ
          setDrafts(cur); setRows(savedRows); setTab(op.kind);
          setErr(`บันทึกนาม${kindLabel(op.kind)}ไม่สำเร็จ: ${j?.error ?? "ลองใหม่อีกครั้ง"}`);
          load();
          return;
        }
        const row = j?.data as BillingProfile | undefined;
        if (row?.id) {
          cur = { ...cur, [op.kind]: draftOf(row) };
          savedRows = savedRows.some((x) => x.id === row.id) ? savedRows.map((x) => (x.id === row.id ? row : x)) : [...savedRows, row];
        }
      }
      setRows(savedRows); setDrafts(null); load();
    } catch {
      if (!alive.current) return;
      setDrafts(cur); setRows(savedRows);
      setErr("บันทึกไม่สำเร็จ — เน็ตอาจหลุด ลองกดบันทึกอีกครั้ง");
      load();
    } finally { if (alive.current) setBusy(false); }
  }
  async function del(id: number) {
    if (!confirm("ลบนามออกบิลนี้?")) return;
    const r = await fetch(`/api/billing-profiles/${id}`, { method: "DELETE" });
    if (!r.ok) { const j = await r.json().catch(() => null); alert(j?.error ?? "ลบไม่ได้"); return; }
    load();
  }
  async function setDefault(id: number) {
    const r = await fetch(`/api/billing-profiles/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_default: true }),
    });
    if (r.ok) load();
  }

  const inp = "w-full glass-soft rounded-lg px-3 py-2 text-sm outline-none";
  const other = otherKind(tab);
  const otherDraft = drafts ? drafts[other] : null;
  const nDirty = drafts ? BILL_KINDS.filter((k) => isDirty(drafts[k], rows)).length : 0;
  const savedName = (d: BillDraft | null) => (d?.id ? rows.find((r) => r.id === d.id)?.bill_name ?? d.bill_name : "");
  // แยกรายการเป็น 2 กลุ่มให้เห็นชัดว่าเป็นข้อมูลคนละชุด
  const groups = BILL_KINDS.map((k) => ({ kind: k, list: rows.filter((p) => (p.kind === "COMPANY" ? "COMPANY" : "INDIVIDUAL") === k) })).filter((g) => g.list.length > 0);

  return (
    <div className="mt-5">
      <div className="flex items-center justify-between mb-2">
        <div className="text-sm font-semibold text-brand-dark flex items-center gap-1.5">
          <Icon name="receipt" size={15} /> นามออกบิล ({rows.length})
        </div>
        {canWrite && !drafts && (
          <button onClick={() => open(null)}
            className="press inline-flex items-center gap-1 text-xs font-semibold text-brand-dark glass-soft rounded-lg px-2.5 py-1.5">
            <Icon name="plus" size={13} /> เพิ่มนาม
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-ink-3">กำลังโหลด…</p>
      ) : (
        <div className="space-y-2">
          {groups.map((g) => (
            <div key={g.kind} className="space-y-2">
              {groups.length > 1 && <div className="text-[11px] font-semibold text-ink-3 pt-1">{kindLabel(g.kind)}</div>}
              {g.list.map((p) => (
                <div key={p.id} className="glass-soft rounded-lg px-3 py-2.5 flex items-start gap-2.5">
                  <Icon name={p.kind === "COMPANY" ? "building" : "user"} size={16} className="text-ink-3 mt-0.5 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium flex items-center gap-1.5 flex-wrap">
                      {p.bill_name}
                      {p.is_default && <span className="text-[10px] text-brand-dark bg-brand/10 rounded px-1.5 py-0.5">นามหลัก</span>}
                    </div>
                    <div className="text-xs text-ink-3 mt-0.5">
                      {p.kind === "COMPANY" ? "นิติบุคคล" : "บุคคลธรรมดา"}
                      {p.tax_id ? ` · เลขภาษี ${p.tax_id}` : " · ยังไม่ใส่เลขภาษี"}
                      {p.kind === "COMPANY" && p.branch ? ` · ${p.branch}` : ""}
                    </div>
                    {p.address && <div className="text-xs text-ink-3 mt-0.5 truncate">{p.address}</div>}
                  </div>
                  {canWrite && !drafts && (
                    <div className="flex items-center gap-1 shrink-0">
                      {!p.is_default && (
                        <button onClick={() => setDefault(p.id)} title="ตั้งเป็นนามหลัก"
                          className="press text-[11px] text-ink-3 hover:text-brand-dark px-1.5 py-1">ตั้งหลัก</button>
                      )}
                      <button onClick={() => open(p)} title="แก้ไข" className="press text-ink-3 hover:text-brand-dark p-1"><Icon name="pencil" size={14} /></button>
                      <button onClick={() => del(p.id)} title="ลบ" className="press text-ink-3 hover:text-red-600 p-1"><Icon name="trash" size={14} /></button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
          {rows.length === 0 && <p className="text-sm text-ink-3 glass-soft rounded-lg px-3 py-2">ยังไม่มีนามออกบิล</p>}
        </div>
      )}

      {drafts && form && (
        <div className="mt-2 rounded-xl border border-brand/20 bg-brand/5 p-3 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 text-sm">
              {BILL_KINDS.map((k) => (
                <button key={k} type="button" onClick={() => { setTab(k); setErr(""); }}
                  className={`px-3 py-1.5 ${tab === k ? "bg-brand text-white" : "text-ink-2"}`}>
                  {kindLabel(k)}{isDirty(drafts[k], rows) ? " •" : ""}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-ink-3">2 แท็บเก็บข้อมูลแยกกัน ไม่ทับกัน · บันทึกเฉพาะแท็บที่มีจุด •</span>
          </div>

          {/* บอกให้ชัดว่าแท็บนี้กำลังแก้นามไหน / เป็นนามใหม่ · และนามของอีกประเภทไม่ถูกแตะ */}
          <div className="text-xs rounded-lg bg-white/70 px-2.5 py-1.5 text-ink-2">
            {form.id ? (
              <>
                กำลังแก้นาม{kindLabel(tab)}: <b>{savedName(form)}</b>
                {rows.some((r) => r.id === form.id && (r.kind === "COMPANY" ? "COMPANY" : "INDIVIDUAL") !== tab) && (
                  <span className="text-amber-700"> · บันทึกแล้วนามนี้จะเปลี่ยนประเภทจาก{kindLabel(other)}เป็น{kindLabel(tab)}</span>
                )}
              </>
            ) : (
              <>
                เพิ่มนาม{kindLabel(tab)}ใหม่
                {otherDraft?.id ? <> · นาม{kindLabel(other)} &ldquo;{savedName(otherDraft)}&rdquo; ยังอยู่เหมือนเดิม ไม่ถูกแก้</> : null}
              </>
            )}
          </div>

          <input value={form.bill_name} onChange={(e) => setField({ bill_name: e.target.value })}
            placeholder={tab === "COMPANY" ? "ชื่อบริษัท" : "ชื่อ-สกุล"} className={inp} />
          <input value={form.tax_id} onChange={(e) => setField({ tax_id: e.target.value })}
            placeholder={tab === "COMPANY" ? "เลขผู้เสียภาษี 13 หลัก" : "เลขบัตรประชาชน/ผู้เสียภาษี (ถ้ามี)"} className={inp} />
          {tab === "COMPANY" && (
            <div className="flex items-center gap-3 text-sm flex-wrap">
              <label className="flex items-center gap-1.5"><input type="radio" checked={!form.branch.startsWith("สาขา")} onChange={() => setField({ branch: "สำนักงานใหญ่" })} /> สำนักงานใหญ่</label>
              <label className="flex items-center gap-1.5"><input type="radio" checked={form.branch.startsWith("สาขา")} onChange={() => setField({ branch: "สาขาที่ " })} /> สาขา</label>
              {form.branch.startsWith("สาขา") && (
                <input value={form.branch.replace(/\D/g, "")} onChange={(e) => setField({ branch: "สาขาที่ " + e.target.value.replace(/\D/g, "") })}
                  placeholder="รหัสสาขา เช่น 00001" className={`${inp} max-w-[170px]`} />
              )}
            </div>
          )}
          <textarea value={form.address} onChange={(e) => setField({ address: e.target.value })} rows={2}
            placeholder="ที่อยู่ออกบิล (ตามภาษี — ขึ้นหัวเอกสาร)" className={`${inp} resize-none`} />
          <input value={form.postal_code} onChange={(e) => setField({ postal_code: e.target.value.replace(/\D/g, "").slice(0, 5) })}
            placeholder="รหัสไปรษณีย์" inputMode="numeric" className={`${inp} max-w-[180px]`} />
          <textarea value={form.ship_address} onChange={(e) => setField({ ship_address: e.target.value })} rows={2}
            placeholder="ที่อยู่จัดส่ง/หน้างาน (ถ้าต่างจากที่อยู่บิล — ไม่บังคับ)" className={`${inp} resize-none`} />
          <div className="grid grid-cols-2 gap-2">
            <input value={form.contact_person} onChange={(e) => setField({ contact_person: e.target.value })} placeholder="ผู้ติดต่อ" className={inp} />
            <input value={form.phone} onChange={(e) => setField({ phone: e.target.value })} placeholder="เบอร์โทร" className={inp} />
          </div>

          {/* ตัวช่วย (กดเองเท่านั้น — ไม่มีอะไรย้ายข้ามแท็บอัตโนมัติ) */}
          <div className="flex items-center gap-x-4 gap-y-1 flex-wrap text-[11px]">
            {!form.id && otherDraft && hasContactInfo(otherDraft) && !hasContactInfo(form) && (
              <button type="button" onClick={() => setField(copyContactFrom(form, otherDraft))} className="press text-brand-dark underline underline-offset-2">
                ใช้ที่อยู่/เบอร์ เดียวกับนาม{kindLabel(other)}
              </button>
            )}
            {!form.id && isDirty(form, rows) && (
              <button type="button" onClick={() => { setDrafts({ ...drafts, [tab]: blankDraft(tab) }); setErr(""); }} className="press text-ink-3 underline underline-offset-2">
                ล้างแท็บนี้ (ไม่เพิ่มนาม{kindLabel(tab)})
              </button>
            )}
            {canMoveKind(drafts, rows, tab) && (
              <button type="button" title={`ใช้เมื่อนามนี้กรอกผิดประเภทมาตั้งแต่แรก — ย้ายทั้งชุดไปเป็น${kindLabel(other)} (ไม่ได้สร้างนามใหม่)`}
                onClick={() => { const m = moveKind(drafts, tab); setDrafts(m.drafts); setTab(m.tab); setErr(""); }}
                className="press text-ink-3 underline underline-offset-2">
                นามนี้กรอกผิดประเภท? ย้ายทั้งชุดไปเป็น{kindLabel(other)}
              </button>
            )}
          </div>

          {err && <p className="text-xs text-red-600">{err}</p>}
          <div className="flex gap-2">
            <button onClick={save} disabled={busy} className="press rounded-lg px-4 py-2 text-sm font-semibold text-white bg-brand disabled:opacity-60">
              {busy ? "กำลังบันทึก…" : nDirty > 1 ? "บันทึกทั้ง 2 นาม" : "บันทึกนาม"}
            </button>
            <button onClick={() => { setDrafts(null); setErr(""); }} disabled={busy} className="press glass-soft rounded-lg px-4 py-2 text-sm text-ink-2">ยกเลิก</button>
          </div>
        </div>
      )}
    </div>
  );
}
