import { baht } from "@/lib/money";

/**
 * กระดาษใบเบิกงวดงานพื้น — ทั้งใบเป็นตารางเดียว (.fdoc ใน globals.css · แบบเดียวกับ FloorQuoteSheet)
 *   หัวใบอยู่ใน <thead> → ซ้ำทุกหน้า ขอบบนเท่าหน้าแรก (เจ้าของสั่ง 15 ธ.ค.69)
 *   1 งวด = 1 <tbody> · รายการงานบรรทัดละแถว → งวดยาวตัดข้ามหน้าได้สวย ไม่ดันทั้งก้อน
 */
export type InstallmentRow = { id?: number | string; seq?: number; label: string; amount: number | string; work_items?: string | null; is_final?: boolean };

const P = "fdoc-plain";
const keep = { breakInside: "avoid" } as const;

export default function FloorInstallmentSheet({ customerName, revLabel, rows, contractor, date }: {
  customerName: string; revLabel: string; date: string;
  rows: InstallmentRow[];
  contractor: { name?: string; phone?: string; bank_acc?: string; bank_name?: string };
}) {
  const sum = rows.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const amt = (r: InstallmentRow) => <b>{baht(Number(r.amount) || 0)} บาท</b>;
  return (
    <div className="floor-sheet mx-auto my-6 bg-white shadow-lg print:shadow-none print:my-0"
      style={{ width: "210mm", minHeight: "297mm", padding: "14mm 18mm", boxSizing: "border-box" }}>
      <table className="fdoc w-full border-collapse" style={{ fontSize: 13, lineHeight: 1.9, tableLayout: "fixed", overflowWrap: "anywhere" }}>
        <thead>
          <tr><td className={`${P} fdoc-head`}>
            <div className="text-center font-bold" style={{ fontSize: 17 }}>ใบเบิกงวดงานพื้น {customerName}{revLabel}</div>
            <div style={{ height: 20 }} />
          </td></tr>
        </thead>
        {rows.length === 0 && (
          <tbody><tr><td className={P}><div className="text-center text-gray-500 py-10">ยังไม่ได้แบ่งงวด</div></td></tr></tbody>
        )}
        {rows.map((r, k) => {
          const lines = String(r.work_items ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
          return (
            <tbody key={r.id ?? r.seq ?? k} style={lines.length <= 14 ? keep : undefined}>
              {lines.length > 0 ? (
                <>
                  <tr style={{ ...keep, breakAfter: "avoid" }}><td className={P}><div className="font-semibold">{r.label} มีรายการดังนี้</div></td></tr>
                  {lines.map((ln, i) => (
                    <tr key={i} style={keep}><td className={P}><div className="ml-5">{i + 1}. {ln}</div></td></tr>
                  ))}
                  <tr style={{ ...keep, breakBefore: "avoid" }}><td className={P}>
                    <div className="mt-1 mb-4">
                      {r.is_final
                        ? <>งานแล้วเสร็จตามรายการดังกล่าว จึงขอส่งงาน และเก็บเงินส่วนที่เหลือ งวดสุดท้าย {amt(r)}</>
                        : <>งานแล้วเสร็จตามรายการดังกล่าว จึงขอเบิก{r.label} เป็นเงิน {amt(r)}</>}
                    </div>
                  </td></tr>
                </>
              ) : (
                <tr style={keep}><td className={P}><div className="mb-4"><span className="font-semibold">{r.label}</span> {amt(r)}</div></td></tr>
              )}
            </tbody>
          );
        })}
        {/* รวมทุกงวด + บัญชีรับเงิน + ลายเซ็น ไปด้วยกันทั้งก้อน */}
        <tbody><tr style={keep}><td className={P}>
          {rows.length > 0 && (
            <div className="flex justify-end">
              <table style={{ fontSize: 13 }}>
                <tbody>
                  <tr className="font-bold" style={{ color: "#a8425a", fontSize: 15 }}>
                    <td className="pr-8 py-1 text-right border-t">รวมทุกงวด</td>
                    <td className="text-right tabular-nums border-t">{baht(sum)} บาท</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-8" style={{ fontSize: 13, lineHeight: 1.8 }}>
            <div className="font-semibold">ชำระโดย</div>
            <div>ชื่อบัญชี {contractor.name ?? "—"}</div>
            <div>เลขบัญชี {contractor.bank_acc ?? "—"} {contractor.bank_name ?? ""}</div>
            {contractor.phone && <div>เบอร์โทร {contractor.phone}</div>}
          </div>
          <div className="mt-12 flex gap-10 justify-between" style={{ fontSize: 13, lineHeight: 1.5 }}>
            {[{ name: contractor.name ?? "", role: "ผู้รับจ้าง" }, { name: "", role: "ผู้ว่าจ้าง" }].map((h, i) => (
              <div key={i} className="flex-1 text-center">
                <div className="mb-2">{h.name || ".............................."}</div>
                <div style={{ color: "#6b7280", fontSize: 12 }}>{date}</div>
                <div style={{ borderTop: "1px solid #9ca3af", paddingTop: 4, marginTop: 6 }}>{h.role}</div>
              </div>
            ))}
          </div>
        </td></tr></tbody>
        <tfoot><tr><td className={`${P} fdoc-foot`} /></tr></tfoot>
      </table>
    </div>
  );
}
