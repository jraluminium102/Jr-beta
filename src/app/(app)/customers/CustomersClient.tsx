"use client";

import { useEffect, useState } from "react";
import { Card, Badge } from "@/components/ui";
import Icon from "@/components/Icon";
import JobSummary from "./JobSummary";
import { photoHistoryLabel, type PhotoHistoryItem } from "@/lib/photo-queue";
import { BillingProfiles } from "@/components/customers/BillingProfiles";
import type { Customer } from "@/lib/types";

// หน้างานของลูกค้า (จาก /api/jobs/search?customer_id=)
type CustJob = {
  id: string; job_code: string | null; customer_area: string | null;
  status: string; current_stage: number; design_state: string;
};

const EMPTY = { name: "", job: "", address: "", tax_id: "", line_id: "", line_id_prev: "", phone: "", contact_person: "" };
// นามออกบิลเริ่มต้น (นามหลัก) — กรอกได้ตั้งแต่ตอนสร้างลูกค้าใหม่ (นิติบุคคล/สาขา/ที่อยู่จัดส่ง)
//   3 ธ.ค.69 (เจ้าของ: "นิติบุคคล / บุคคลธรรมดา ต้องแยกข้อมูลกันได้ ไม่รวมกัน") — ชื่อแยกช่องตามประเภท สลับแท็บแล้วชื่อไม่ตามไปทับกัน
type BillingDraft = { kind: "INDIVIDUAL" | "COMPANY"; names: { INDIVIDUAL: string; COMPANY: string }; branch: string; ship_address: string };
const EMPTY_BILLING: BillingDraft = { kind: "INDIVIDUAL", names: { INDIVIDUAL: "", COMPANY: "" }, branch: "สำนักงานใหญ่", ship_address: "" };
// นามหลักของลูกค้าใหม่เป็นประเภทไหน: กรอกชื่อแท็บเดียว = แท็บที่มีชื่อ (ไม่ขึ้นกับว่าตอนกดบันทึกเปิดแท็บไหนค้างอยู่) · กรอก 2 แท็บ หรือไม่กรอกเลย = แท็บที่เปิดอยู่
function billingMainKind(b: BillingDraft): "INDIVIDUAL" | "COMPANY" {
  const other = b.kind === "COMPANY" ? "INDIVIDUAL" : "COMPANY";
  return !b.names[b.kind].trim() && b.names[other].trim() ? other : b.kind;
}

export default function CustomersClient({ initial, canWrite }: { initial: Customer[]; canWrite: boolean }) {
  const [list, setList] = useState<Customer[]>(initial);
  const [sel, setSel] = useState<Customer | null>(initial[0] ?? null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [billing, setBilling] = useState<BillingDraft>(EMPTY_BILLING);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // หน้างานของลูกค้าที่เลือก
  const [custJobs, setCustJobs] = useState<CustJob[]>([]);
  const [jobsBusy, setJobsBusy] = useState(false);
  // ประวัติถ่ายผลงานของลูกค้าคนนี้ (27 พ.ย.69) — มาจากคิวถ่ายผลงานที่ผูกกับงานในระบบ · โหลดไม่ได้ = ไม่โชว์ป้าย (ไม่ทำให้หน้าพัง)
  const [photoHist, setPhotoHist] = useState<PhotoHistoryItem[]>([]);
  const todayIso = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; })();
  useEffect(() => {
    if (!sel) { setPhotoHist([]); return; }
    let cancelled = false;
    setPhotoHist([]);
    fetch(`/api/queue/photo-history?customer_id=${sel.id}`, { headers: { accept: "application/json" } })
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setPhotoHist(j?.success ? ((j.data ?? []) as PhotoHistoryItem[]) : []); })
      .catch(() => { if (!cancelled) setPhotoHist([]); });
    return () => { cancelled = true; };
  }, [sel]);
  // แก้ "ที่อยู่หน้างาน" ต่อหน้างาน (jobs.customer_area) — คนละก้อนกับ "ที่อยู่ออกบิล" ของลูกค้าด้านบน
  // ไม่ใช่ snapshot เอกสาร → แก้ที่นี่ไม่กระทบใบเสนอ/ใบวางบิล/ใบเสร็จที่ออกไปแล้ว
  const [editAreaJobId, setEditAreaJobId] = useState<string | null>(null);
  const [openSummary, setOpenSummary] = useState<string | null>(null);
  const [areaDraft, setAreaDraft] = useState("");
  const [areaSaving, setAreaSaving] = useState(false);
  const [areaErr, setAreaErr] = useState("");
  // รวมลูกค้าซ้ำ (0171 merge_customers) — เลือก "ตัวที่เก็บ" แล้วย้ายงาน/คิว/ใบเสนอของตัวที่เลือกอยู่ไปใต้ตัวนั้น
  const [merging, setMerging] = useState(false);
  const [mergeQ, setMergeQ] = useState("");
  const [mergeBusy, setMergeBusy] = useState(false);
  const [mergeErr, setMergeErr] = useState("");

  useEffect(() => {
    if (!sel) { setCustJobs([]); return; }
    let cancelled = false;
    setJobsBusy(true);
    fetch(`/api/jobs/search?customer_id=${sel.id}`, { headers: { accept: "application/json" } })
      .then((r) => r.json())
      .then((j) => { if (!cancelled) setCustJobs((j.data ?? []) as CustJob[]); })
      .catch(() => { if (!cancelled) setCustJobs([]); })
      .finally(() => { if (!cancelled) setJobsBusy(false); });
    return () => { cancelled = true; };
  }, [sel]);

  const filtered = list.filter((c) =>
    [c.name, c.job, c.phone, c.line_id, c.line_id_prev ?? ""].join(" ").toLowerCase().includes(q.toLowerCase())
  );

  // ชื่อซ้ำในทะเบียน (ตัด "คุณ"/ช่องว่าง) → ติดป้ายให้เห็น + ปุ่มรวม (เคสคุณป้อ 4 พ.ย.69: 2 แถว คนเดียวกัน)
  const normName = (s: string) => String(s ?? "").replace(/^คุณ\s*/, "").replace(/\s+/g, "").toLowerCase();
  //   ชื่อเล่นซ้ำกันคนละคนมีเยอะ (คุณเอ/คุณเล็ก) → ติดป้ายเฉพาะคู่ที่ "เบอร์ไม่ขัดกัน" (เบอร์ตรงกัน หรือฝั่งหนึ่งไม่มีเบอร์)
  const digits = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");
  const dupIds = (() => {
    const groups = new Map<string, Customer[]>();
    for (const c of list) { const k = normName(c.name); if (!k) continue; const g = groups.get(k) ?? []; g.push(c); groups.set(k, g); }
    const ids = new Set<number>();
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      for (const a of g) {
        if (g.some((b) => b !== a && (!digits(a.phone) || !digits(b.phone) || digits(a.phone) === digits(b.phone)))) ids.add(a.id);
      }
    }
    return ids;
  })();
  const isDup = (c: Customer) => dupIds.has(c.id);
  const mergeCandidates = sel
    ? list.filter((c) => c.id !== sel.id && (
        mergeQ.trim()
          ? [c.name, c.phone, c.line_id, String(c.id)].join(" ").toLowerCase().includes(mergeQ.trim().toLowerCase())
          : normName(c.name) === normName(sel.name)
      )).slice(0, 8)
    : [];

  async function doMerge(target: Customer) {
    if (!sel) return;
    const okGo = window.confirm(
      `รวม "${sel.name}" (#${sel.id}) เข้ากับ "${target.name}" (#${target.id})?\n\n` +
      `• งาน/คิว/ใบเสนอ/นามออกบิลทั้งหมดของ "${sel.name}" จะย้ายไปอยู่ใต้ "${target.name}"\n` +
      `• ชื่อในผลิต/คิวของงานที่ย้ายจะเป็น "${target.name}" (เอกสารที่ออกแล้วคงชื่อเดิมต่อใบ)\n` +
      `• "${sel.name}" (#${sel.id}) จะถูกลบออกจากทะเบียน — ย้อนกลับไม่ได้`,
    );
    if (!okGo) return;
    setMergeBusy(true); setMergeErr("");
    const res = await fetch(`/api/customers/${sel.id}/merge`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ into: target.id }),
    });
    const json = await res.json().catch(() => null);
    setMergeBusy(false);
    if (!res.ok) { setMergeErr(json?.error ?? "รวมไม่สำเร็จ"); return; }
    // ดึงตัวที่เก็บมาใหม่ (ช่องว่างถูกเติมจากตัวที่ลบ) แล้วเอาตัวที่ลบออกจากรายการ
    const fresh = await fetch(`/api/customers/${target.id}`).then((r) => r.json()).catch(() => null);
    const kept: Customer = (fresh?.data as Customer) ?? target;
    const removedId = sel.id;
    setList((ls) => ls.filter((c) => c.id !== removedId).map((c) => (c.id === kept.id ? kept : c)));
    setSel(kept); setMerging(false); setMergeQ("");
    const r = (json?.data ?? {}) as { jobs?: number; queues?: number; quotations?: number };
    window.alert(`รวมแล้ว — ย้ายงาน ${r.jobs ?? 0} · คิว ${r.queues ?? 0} · ใบเสนอ ${r.quotations ?? 0} ไปใต้ "${kept.name}"`);
  }

  function startAdd() { setForm(EMPTY); setBilling(EMPTY_BILLING); setEditId(null); setAdding(true); setSel(null); setErr(""); }
  function startEdit(c: Customer) {
    setForm({ name: c.name, job: c.job, address: c.address, tax_id: c.tax_id, line_id: c.line_id, line_id_prev: c.line_id_prev ?? "", phone: c.phone, contact_person: c.contact_person });
    setEditId(c.id); setAdding(true); setErr("");
  }
  function cancelForm() { setAdding(false); setEditId(null); setErr(""); }

  function startEditArea(j: CustJob) {
    setEditAreaJobId(j.id); setAreaDraft(j.customer_area ?? ""); setAreaErr("");
  }
  async function saveJobArea(jobId: string) {
    setAreaSaving(true); setAreaErr("");
    const res = await fetch(`/api/jobs/${jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customer_area: areaDraft }),
    });
    const json = await res.json().catch(() => null);
    setAreaSaving(false);
    if (!res.ok) { setAreaErr(json?.error ?? "บันทึกไม่สำเร็จ"); return; }
    setCustJobs(custJobs.map((j) => (j.id === jobId ? { ...j, customer_area: areaDraft } : j)));
    setEditAreaJobId(null);
  }

  async function save() {
    if (!form.name.trim()) { setErr("ต้องระบุชื่อลูกค้า"); return; }
    setBusy(true); setErr("");
    const editing = editId != null;
    const res = await fetch(editing ? `/api/customers/${editId}` : "/api/customers", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
    });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(json.error ?? "บันทึกไม่สำเร็จ"); return; }
    if (editing) {
      setList(list.map((c) => (c.id === editId ? json.data : c)));
      setSel(json.data);
    } else {
      // ลูกค้าใหม่ — trigger สร้าง "นามหลัก" ให้แล้ว · อัปเดตด้วยข้อมูลนิติบุคคล/สาขา/ที่อยู่จัดส่งที่กรอก
      const newC = json.data;
      const billOk = await syncDefaultBilling(newC?.id);
      setList([newC, ...list]);
      setSel(newC);
      // ลูกค้าบันทึกแล้ว แต่นามออกบิลลงไม่ครบ → บอกให้รู้ (เดิมเงียบ) · แก้ต่อได้ที่ "นามออกบิล" ด้านล่างของลูกค้าคนนี้
      if (!billOk) window.alert("บันทึกลูกค้าแล้ว แต่นามออกบิลบันทึกไม่ครบ\nเลื่อนลงดูหัวข้อ \"นามออกบิล\" ของลูกค้าคนนี้ แล้วกรอกส่วนที่ขาดอีกครั้ง");
    }
    setAdding(false); setEditId(null); setForm(EMPTY); setBilling(EMPTY_BILLING);
  }

  // อัปเดต "นามหลัก" ที่ trigger สร้างให้ตอนสร้างลูกค้าใหม่ ด้วยข้อมูลนิติบุคคล/สาขา/ที่อยู่จัดส่ง
  // เลขภาษี/ที่อยู่บิล/ผู้ติดต่อ/เบอร์ ใช้จากฟอร์มลูกค้าด้านบน
  async function syncDefaultBilling(customerId?: number): Promise<boolean> {
    if (!customerId) return true;
    const mainKind = billingMainKind(billing);
    const bbody = {
      kind: mainKind,
      bill_name: billing.names[mainKind].trim() || form.name.trim(),
      tax_id: form.tax_id,
      branch: mainKind === "COMPANY" ? (billing.branch.trim() || "สำนักงานใหญ่") : "สำนักงานใหญ่",
      address: form.address,
      ship_address: billing.ship_address,
      contact_person: form.contact_person,
      phone: form.phone,
    };
    try {
      const r = await fetch(`/api/billing-profiles?customer_id=${customerId}`);
      const j = await r.json().catch(() => null);
      const rows = (j?.data ?? []) as { id: number; is_default: boolean }[];
      const def = rows.find((p) => p.is_default) ?? rows[0];
      let allOk = r.ok;
      if (def) {
        const r1 = await fetch(`/api/billing-profiles/${def.id}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bbody),
        });
        if (!r1.ok) allOk = false;
      } else {
        // เผื่อ trigger ยังไม่ถูกติดตั้ง — สร้างนามหลักเอง
        const r1 = await fetch(`/api/billing-profiles`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...bbody, customer_id: customerId, is_default: true }),
        });
        if (!r1.ok) allOk = false;
      }
      // กรอกชื่อไว้ทั้ง 2 แท็บ → อีกประเภทเก็บเป็นนามแยกอีก 1 นาม (ไม่ใช่นามหลัก · ที่อยู่/เลขภาษีของนามนั้นเติมทีหลังได้)
      const otherKind = mainKind === "COMPANY" ? "INDIVIDUAL" : "COMPANY";
      const otherName = billing.names[otherKind].trim();
      if (otherName && otherName !== bbody.bill_name) {
        const r2 = await fetch(`/api/billing-profiles`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customer_id: customerId, kind: otherKind, bill_name: otherName, contact_person: form.contact_person, phone: form.phone }),
        });
        if (!r2.ok) allOk = false;
      }
      return allOk;
    } catch { return false; }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-xl font-bold text-brand-dark flex items-center gap-2.5">
          <span className="text-white rounded-xl w-9 h-9 inline-flex items-center justify-center bg-brand shadow-brand">
            <Icon name="users" size={18} />
          </span>
          ทะเบียนลูกค้า
        </h1>
        {canWrite && (
          <button onClick={startAdd} className="press inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold text-white bg-brand shadow-brand">
            <Icon name="plus" size={16} /> เพิ่มลูกค้าใหม่
          </button>
        )}
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-4 lg:col-span-1">
          <label className="relative block mb-3">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"><Icon name="search" size={16} /></span>
            <input aria-label="ค้นหาลูกค้า" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหา ชื่อ / เบอร์ / Line"
              className="w-full glass-soft rounded-xl pl-9 pr-3 py-2.5 text-sm outline-none" />
          </label>
          <div className="space-y-2 max-h-[60vh] overflow-y-auto">
            {filtered.map((c) => (
              <button key={c.id} onClick={() => { setSel(c); setAdding(false); }} aria-current={sel?.id === c.id}
                className={`press w-full text-left rounded-xl px-3 py-2.5 ${sel?.id === c.id ? "text-white bg-brand shadow-brand" : "glass-soft hover:bg-white/70"}`}>
                <div className="font-semibold text-sm flex items-center gap-1.5">
                  <span className="truncate">{c.name}</span>
                  {isDup(c) && (
                    <span className={`shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold ${sel?.id === c.id ? "bg-white/25 text-white" : "bg-amber-100 text-amber-800"}`} title="มีชื่อซ้ำในทะเบียน — เปิดดูแล้วกด 'รวมลูกค้าซ้ำ' ถ้าเป็นคนเดียวกัน">ชื่อซ้ำ</span>
                  )}
                </div>
                <div className={`text-xs ${sel?.id === c.id ? "text-red-50" : "text-ink-3"}`}>{c.job || "—"}</div>
                {c.address && (
                  <div className={`text-[11px] truncate ${sel?.id === c.id ? "text-red-50/80" : "text-ink-3"}`}>📍 {c.address}</div>
                )}
              </button>
            ))}
            {filtered.length === 0 && <p className="text-sm text-ink-3 text-center py-4">ไม่พบลูกค้า</p>}
          </div>
        </Card>

        <Card className="p-6 lg:col-span-2">
          {adding ? (
            <div>
              <h3 className="text-lg font-bold text-brand-dark mb-4">{editId != null ? "แก้ไขข้อมูลลูกค้า" : "เพิ่มลูกค้าใหม่"}</h3>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <FormField label="ชื่อลูกค้า/งาน *" value={form.name} onChange={(v) => setForm({ ...form, name: v })} wide />
                <FormField label="ชื่องาน/โปรเจกต์" value={form.job} onChange={(v) => setForm({ ...form, job: v })} wide />
                <FormField label="ที่อยู่ออกบิล" value={form.address} onChange={(v) => setForm({ ...form, address: v })} wide />
                <FormField label="เลขผู้เสียภาษี" value={form.tax_id} onChange={(v) => setForm({ ...form, tax_id: v })} />
                <FormField label="ผู้ติดต่อ" value={form.contact_person} onChange={(v) => setForm({ ...form, contact_person: v })} />
                <FormField label="Line (ปัจจุบัน)" value={form.line_id} onChange={(v) => setForm({ ...form, line_id: v })} />
                <FormField label="Line เดิมที่เคยใช้ (หลายอันคั่นด้วย / )" value={form.line_id_prev} onChange={(v) => setForm({ ...form, line_id_prev: v })} />
                <FormField label="เบอร์โทร" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
              </div>

              {/* นามออกบิล (นามหลัก) — กรอกได้ตั้งแต่สร้างลูกค้าใหม่ · เพิ่มนามอื่นภายหลังในรายละเอียดลูกค้า */}
              {editId == null && (
                <div className="mt-4 rounded-xl border border-brand/20 bg-brand/5 p-3.5 space-y-2.5">
                  <div className="text-sm font-semibold text-brand-dark flex items-center gap-1.5">
                    <Icon name="receipt" size={15} /> นามออกบิล (นามหลัก)
                  </div>
                  <div className="inline-flex rounded-lg overflow-hidden border border-gray-300 text-sm">
                    {(["INDIVIDUAL", "COMPANY"] as const).map((k) => (
                      <button key={k} type="button" onClick={() => setBilling({ ...billing, kind: k })}
                        className={`px-3 py-1.5 ${billing.kind === k ? "bg-brand text-white" : "text-ink-2"}`}>
                        {k === "INDIVIDUAL" ? "บุคคลธรรมดา" : "นิติบุคคล"}
                      </button>
                    ))}
                  </div>
                  <label className="block">
                    <span className="text-xs font-medium text-ink-3">{billing.kind === "COMPANY" ? "ชื่อบริษัท" : "ชื่อที่ออกบิล"} {billing.names[billing.kind].trim() ? "" : "(เว้นว่าง = ใช้ชื่อลูกค้า)"}</span>
                    <input value={billing.names[billing.kind]} onChange={(e) => setBilling({ ...billing, names: { ...billing.names, [billing.kind]: e.target.value } })}
                      placeholder={billing.kind === "COMPANY" ? "ชื่อบริษัท" : "ชื่อ-สกุล"}
                      className="w-full glass-soft rounded-lg px-3 py-2 mt-1 outline-none text-sm" />
                  </label>
                  {billing.kind === "COMPANY" && (
                    <div className="flex items-center gap-3 text-sm flex-wrap">
                      <label className="flex items-center gap-1.5"><input type="radio" checked={!billing.branch.startsWith("สาขา")} onChange={() => setBilling({ ...billing, branch: "สำนักงานใหญ่" })} /> สำนักงานใหญ่</label>
                      <label className="flex items-center gap-1.5"><input type="radio" checked={billing.branch.startsWith("สาขา")} onChange={() => setBilling({ ...billing, branch: "สาขาที่ " })} /> สาขา</label>
                      {billing.branch.startsWith("สาขา") && (
                        <input value={billing.branch.replace(/\D/g, "")} onChange={(e) => setBilling({ ...billing, branch: "สาขาที่ " + e.target.value.replace(/\D/g, "") })}
                          placeholder="รหัสสาขา เช่น 00001" className="glass-soft rounded-lg px-3 py-2 outline-none text-sm max-w-[170px]" />
                      )}
                    </div>
                  )}
                  <label className="block">
                    <span className="text-xs font-medium text-ink-3">ที่อยู่จัดส่ง/หน้างาน (ถ้าต่างจากที่อยู่บิล — ไม่บังคับ)</span>
                    <textarea value={billing.ship_address} onChange={(e) => setBilling({ ...billing, ship_address: e.target.value })} rows={2}
                      className="w-full glass-soft rounded-lg px-3 py-2 mt-1 outline-none text-sm resize-none" />
                  </label>
                  {(() => {
                    const mk = billingMainKind(billing);
                    const ok = mk === "COMPANY" ? "INDIVIDUAL" : "COMPANY";
                    const on = billing.names[ok].trim();
                    const lb = (k: string) => (k === "COMPANY" ? "นิติบุคคล" : "บุคคลธรรมดา");
                    if (mk !== billing.kind) return (
                      <p className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">
                        แท็บนี้ยังไม่ได้ใส่ชื่อ — จะบันทึกนามหลักเป็น{lb(mk)} &ldquo;{billing.names[mk].trim()}&rdquo; ที่กรอกไว้ในอีกแท็บ (ไม่สร้างนาม{lb(billing.kind)})
                      </p>
                    );
                    return on ? (
                      <p className="text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2.5 py-1.5">
                        จะบันทึกเป็น 2 นามแยกกัน: {lb(mk)} = นามหลัก เพราะเป็นแท็บที่เปิดอยู่ (ใช้เลขภาษี/ที่อยู่จากช่องด้านบน) + {lb(ok)} &ldquo;{on}&rdquo; (ที่อยู่/เลขภาษีของนามนี้เติมทีหลังได้) · อยากให้อีกนามเป็นนามหลัก ให้กดเปิดแท็บนั้นก่อนบันทึก · ไม่ต้องการนาม{lb(ok)} ให้ลบชื่อในแท็บนั้นออก
                      </p>
                    ) : null;
                  })()}
                  <p className="text-[11px] text-ink-3">เลขภาษี/ที่อยู่บิล/ผู้ติดต่อ ใช้จากช่องด้านบน · เพิ่มนามออกบิลอื่นได้ภายหลังในรายละเอียดลูกค้า</p>
                </div>
              )}

              {err && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2 mt-3">{err}</p>}
              <div className="flex gap-2 mt-4">
                <button onClick={save} disabled={busy} className="press rounded-xl px-5 py-2.5 text-sm font-semibold text-white bg-brand shadow-brand disabled:opacity-60">
                  {busy ? "กำลังบันทึก…" : "บันทึก"}
                </button>
                <button onClick={cancelForm} className="press glass-soft rounded-xl px-5 py-2.5 text-sm text-ink-2">ยกเลิก</button>
              </div>
            </div>
          ) : sel ? (
            <div>
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-lg font-bold text-brand-dark">{sel.name}</h3>
                  <p className="text-sm text-ink-3">{sel.job || "—"}</p>
                </div>
                <div className="flex items-center gap-2">
                  {canWrite && (
                    <button onClick={() => startEdit(sel)} className="press inline-flex items-center gap-1.5 glass-soft rounded-lg px-3 py-1.5 text-sm text-brand-dark font-semibold">
                      <Icon name="file" size={14} /> แก้ไข
                    </button>
                  )}
                  {canWrite && (
                    <button onClick={() => { setMerging((v) => !v); setMergeQ(""); setMergeErr(""); }}
                      className={`press inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold ${isDup(sel) ? "bg-amber-100 text-amber-900" : "glass-soft text-ink-2"}`}
                      title="ลูกค้าคนเดียวกันมี 2 แถว → ย้ายทุกอย่างของแถวนี้ไปรวมกับอีกแถว แล้วลบแถวนี้">
                      <Icon name="refresh" size={14} /> รวมลูกค้าซ้ำ
                    </button>
                  )}
                  <Badge tone="violet">ลูกค้า #{String(sel.id).padStart(4, "0")}</Badge>
                </div>
              </div>

              {merging && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm">
                  <div className="font-semibold text-amber-900">รวม &ldquo;{sel.name}&rdquo; (#{sel.id}) เข้ากับลูกค้าอีกแถว</div>
                  <p className="text-xs text-amber-800 mt-1">
                    เลือก &ldquo;แถวที่จะเก็บไว้&rdquo; — งาน/คิว/ใบเสนอ/นามออกบิลของแถวนี้จะย้ายไปอยู่ใต้แถวนั้น ชื่อในผลิต/คิวจะเป็นชื่อแถวที่เก็บ แล้วแถวนี้ถูกลบ · เอกสารที่ออกไปแล้วไม่เปลี่ยนชื่อ
                  </p>
                  <input value={mergeQ} onChange={(e) => setMergeQ(e.target.value)} placeholder="ค้นหาแถวที่จะเก็บ (ชื่อ / เบอร์ / รหัส) — ว่าง = โชว์ชื่อซ้ำ"
                    className="mt-2 w-full glass-soft rounded-lg px-3 py-2 text-sm outline-none border border-amber-200" />
                  <div className="mt-2 space-y-1.5 max-h-56 overflow-y-auto">
                    {mergeCandidates.length === 0 && (
                      <p className="text-xs text-ink-3">{mergeQ.trim() ? "ไม่พบ" : "ไม่มีชื่อซ้ำ — พิมพ์ค้นหาแถวที่จะเก็บ"}</p>
                    )}
                    {mergeCandidates.map((c) => (
                      <div key={c.id} className="flex items-center gap-2 rounded-lg bg-white/80 px-3 py-2">
                        <div className="flex-1 min-w-0">
                          <div className="font-semibold text-brand-dark truncate">{c.name} <span className="text-ink-3 font-normal text-xs">#{c.id}</span></div>
                          <div className="text-[11px] text-ink-3 truncate">{[c.phone, c.line_id, c.address].filter(Boolean).join(" · ") || "—"}</div>
                        </div>
                        <button type="button" disabled={mergeBusy} onClick={() => doMerge(c)}
                          className="press shrink-0 rounded-lg bg-amber-600 text-white px-3 py-1.5 text-xs font-semibold disabled:opacity-60">
                          {mergeBusy ? "…" : "เก็บแถวนี้ → รวม"}
                        </button>
                      </div>
                    ))}
                  </div>
                  {mergeErr && <p role="alert" className="text-xs text-red-700 mt-2">{mergeErr}</p>}
                </div>
              )}
              <div className="grid grid-cols-2 gap-4 mt-5 text-sm">
                <Detail label="ที่อยู่ออกบิล" val={sel.address} wide />
                <Detail label="เลขผู้เสียภาษี" val={sel.tax_id} />
                <Detail label="ผู้ติดต่อ" val={sel.contact_person} />
                <Detail label="Line (ปัจจุบัน)" val={sel.line_id} />
                {!!sel.line_id_prev && <Detail label="Line เดิมที่เคยใช้" val={sel.line_id_prev} />}
                <Detail label="เบอร์โทร" val={sel.phone} />
              </div>
              <div className="mt-5 glass-soft rounded-xl p-3.5 text-sm flex gap-2 text-ink-2">
                <span className="shrink-0 mt-0.5 text-sky-700"><Icon name="info" size={16} /></span>
                <span>เมื่อสร้างใบเสนอราคา ข้อมูลชุดนี้จะถูกคัดลอกไปฝัง (snapshot) ในเอกสาร — แก้ทะเบียนทีหลังไม่กระทบเอกสารเก่า</span>
              </div>

              {/* นามออกบิล — ออกเอกสารได้หลายนาม (บุคคล/บริษัท) */}
              <BillingProfiles key={sel.id} customerId={sel.id} canWrite={canWrite} />

              {/* หน้างานของลูกค้า — เห็นว่ามีหลายหน้างานใต้ชื่อเดียว (ลูกค้าเก่า หน้างานใหม่) */}
              <div className="mt-5">
                <div className="text-sm font-semibold text-brand-dark mb-1 flex items-center gap-1.5">
                  <Icon name="building" size={15} /> หน้างานของลูกค้า ({custJobs.length})
                </div>
                <p className="text-[11px] text-ink-3 mb-2">
                  ที่อยู่หน้างาน (ไปวัด/ติดตั้ง) ต่องาน — คนละก้อนกับ &ldquo;ที่อยู่ออกบิล&rdquo; ด้านบน · แก้ที่นี่ไม่กระทบใบเสนอ/ใบวางบิล/ใบเสร็จที่ออกไปแล้ว
                </p>
                {jobsBusy ? (
                  <p className="text-sm text-ink-3">กำลังโหลด…</p>
                ) : custJobs.length === 0 ? (
                  <p className="text-sm text-ink-3 glass-soft rounded-lg px-3 py-2">ยังไม่มีหน้างาน</p>
                ) : (
                  <div className="space-y-2">
                    {custJobs.map((j) =>
                      editAreaJobId === j.id ? (
                        <div key={j.id} className="glass-soft rounded-lg px-3 py-2.5 text-sm border border-brand/25">
                          <div className="font-semibold text-brand-dark tnum mb-1.5">{j.job_code || "—"}</div>
                          <textarea
                            value={areaDraft}
                            onChange={(e) => setAreaDraft(e.target.value)}
                            rows={2}
                            autoFocus
                            placeholder="ที่อยู่หน้างาน"
                            className="w-full glass-soft rounded-lg px-3 py-2 outline-none text-sm resize-none border border-gray-200"
                          />
                          {areaErr && <p role="alert" className="text-xs text-red-700 mt-1">{areaErr}</p>}
                          <div className="flex gap-2 mt-2">
                            <button onClick={() => { setEditAreaJobId(null); setAreaErr(""); }} disabled={areaSaving}
                              className="press flex-1 border border-gray-200 rounded-lg py-2 text-xs text-gray-700 min-h-[36px]">
                              ยกเลิก
                            </button>
                            <button onClick={() => saveJobArea(j.id)} disabled={areaSaving}
                              className="press flex-1 bg-brand text-white rounded-lg py-2 text-xs font-semibold disabled:opacity-50 min-h-[36px]">
                              {areaSaving ? "กำลังบันทึก…" : "บันทึก"}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div key={j.id}>
                          <div className="flex items-center justify-between gap-2 glass-soft rounded-lg px-3 py-2.5 text-sm hover:bg-white/60">
                            <a href={`/jobs?open=${j.id}`} className="press min-w-0 flex-1">
                              <div className="font-semibold text-brand-dark tnum">{j.job_code || "—"}</div>
                              <div className="text-xs text-ink-3 truncate">{j.customer_area || "ไม่ระบุพื้นที่"}</div>
                              {/* ประวัติถ่ายผลงานของงานนี้ */}
                              {photoHist.filter((h) => h.target_job_id === j.id).map((h) => (
                                <div key={h.id} className="mt-1">
                                  <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 text-sky-800 px-1.5 py-0.5 text-[11px] font-semibold">
                                    <Icon name="camera" size={11} /> {photoHistoryLabel(h, todayIso)}
                                  </span>
                                </div>
                              ))}
                            </a>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Badge tone="sky">ขั้น {j.current_stage}</Badge>
                              <button
                                onClick={() => setOpenSummary(openSummary === j.id ? null : j.id)}
                                title="สรุปงาน (ใบเสนอ · มัดจำ · ติดตั้ง · ของที่ใช้)"
                                className="press inline-flex items-center justify-center h-9 px-2.5 rounded-lg text-xs font-semibold text-brand-dark border border-brand/25 hover:bg-white/80"
                              >
                                {openSummary === j.id ? "▲ ปิด" : "📋 สรุปงาน"}
                              </button>
                              {canWrite && (
                                <button
                                  onClick={() => startEditArea(j)}
                                  aria-label="แก้ที่อยู่หน้างาน"
                                  title="แก้ที่อยู่หน้างาน"
                                  className="press inline-flex items-center justify-center w-9 h-9 rounded-lg text-ink-3 hover:bg-white/80 hover:text-brand-dark"
                                >
                                  <Icon name="pencil" size={14} />
                                </button>
                              )}
                            </div>
                          </div>
                          {openSummary === j.id && <JobSummary jobId={j.id} />}
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-ink-3 text-center py-10">เลือกลูกค้าทางซ้าย หรือเพิ่มใหม่</p>
          )}
        </Card>
      </div>
    </div>
  );
}

function FormField({ label, value, onChange, wide }: { label: string; value: string; onChange: (v: string) => void; wide?: boolean }) {
  return (
    <label className={`block ${wide ? "col-span-2" : ""}`}>
      <span className="text-xs font-medium text-ink-3">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} className="w-full glass-soft rounded-lg px-3 py-2 mt-1 outline-none" />
    </label>
  );
}

function Detail({ label, val, wide }: { label: string; val: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <div className="text-xs font-medium text-ink-3">{label}</div>
      <div className="glass-soft rounded-lg px-3 py-2 mt-1">{val || "—"}</div>
    </div>
  );
}
