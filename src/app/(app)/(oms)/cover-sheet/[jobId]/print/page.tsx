import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getProfile } from "@/lib/auth";
import { can } from "@/lib/rbac";
import Icon from "@/components/Icon";
import PrintButton from "./PrintButton";
import { EMPTY_CONTENT, effectiveHl, type CoverColor, type CoverContent, type CoverLine } from "@/lib/cover-sheet/types";
import { HIGHLIGHT_HEX } from "@/lib/highlight-colors";
import { buildSalesResolver } from "@/lib/sales-resolve";
import { PREP_CHECKLIST } from "@/lib/cover-sheet/generate.mjs";

// เช็คของเตรียม — หัว 1 บรรทัด + ข้อละบรรทัด อยู่บนสุดของช่องกลางทุกใบ (โน้ตแจ้งช่างต่อท้าย)
const PREP: string[] = PREP_CHECKLIST as string[];
const PREP_ROWS = PREP.length + 1;
const tickBox: React.CSSProperties = {
  display: "inline-grid", placeItems: "center", width: "4mm", height: "4mm", border: "1.3px solid #000",
  marginRight: 6, verticalAlign: "-0.8mm", fontSize: 13, fontWeight: 700, lineHeight: 1, color: "#000",
};

export const dynamic = "force-dynamic";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySb = { from: (t: string) => any };

const COLOR_HEX: Record<CoverColor, string> = { "": "#000", red: "#c00000", blue: "#1a56db", green: "#15803d" };
const RED = "#c00000";

// ฟอร์มเส้นบรรทัด (แบบใบจริง): เส้นสีเทาบาง ต่อเนื่องเต็มหน้า · ไม่ตีกรอบทึบ · เผื่อเขียนมือด้วยดินสอ
const RULE = "0.7px solid #9a9a9a";
const ROW_H = "7.2mm";       // ความสูงบรรทัด (ให้เต็ม A4)
const MIN_ROWS = 34;         // จำนวนบรรทัดขั้นต่ำ (เติมเส้นว่างจนเต็มหน้า)
const thRuled: React.CSSProperties = {
  borderBottom: "1.4px solid #000", borderRight: RULE, verticalAlign: "bottom", padding: "4px 6px 6px",
  textAlign: "center", fontWeight: 700, textDecoration: "underline", fontSize: 14,
};
const cellBase: React.CSSProperties = { borderBottom: RULE, borderRight: RULE, verticalAlign: "top", padding: "2px 7px", height: ROW_H, fontSize: 14, lineHeight: 1.3, overflow: "hidden" };
const numBadge: React.CSSProperties = {
  display: "inline-grid", placeItems: "center", width: 19, height: 19,
  border: "1.6px solid " + RED, color: RED, borderRadius: "50%", fontSize: 12, fontWeight: 700,
  marginRight: 6, verticalAlign: "middle",
};

// เรนเดอร์ 1 บรรทัดในเซลล์ — group=หัวข้อตัวหนา+เลข · spec=บุลเลท (สี/ไฮไลต์) · ว่าง=เส้นเปล่า
function LineCell({ line, defaultColor = "#000" }: { line?: CoverLine; defaultColor?: string }) {
  if (!line) return <>&nbsp;</>;
  if (line.kind === "group") return <span style={{ fontWeight: 700 }}><span style={numBadge}>{line.n}</span>{line.text}</span>;
  const hl = effectiveHl(line);
  return <span style={{ color: line.color ? COLOR_HEX[line.color] : defaultColor, background: hl ? HIGHLIGHT_HEX[hl] : undefined }}>- {line.text}</span>;
}

export default async function CoverSheetPrintPage({ params }: { params: { jobId: string } }) {
  // ⚠ Server Component ไม่ผ่านชั้น BFF → ต้องเช็คสิทธิ์เอง (บทเรียน crew-teams print)
  const profile = await getProfile();
  if (!profile || !can(profile.role, "production", "read")) redirect("/");

  const jobId = params.jobId;
  const sb = createClient() as unknown as AnySb;
  const [jobR, coverR] = await Promise.all([
    sb.from("jobs").select("id, job_code, customer_name, floor_work, floor_note, queue_entry_id, estimator:estimator_id(full_name)").eq("id", jobId).maybeSingle(),
    sb.from("cover_sheets").select("content").eq("job_id", jobId).maybeSingle(),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const job = jobR.data as any as { id: string; job_code: string; customer_name: string; floor_work: string | null; queue_entry_id: string | null; estimator: { full_name: string } | null } | null;
  const cover = coverR.data as { content: CoverContent } | null;
  const content: CoverContent = cover?.content ?? EMPTY_CONTENT;

  // เซลล์ที่ดูแลงาน — โชว์ในวงเล็บหลังชื่อลูกค้า (estimator → คิว · ตัวเดียวกับหน้าเช็คลิสต์/เขียนแบบ)
  let salesName: string | null = null;
  if (job) {
    const salesOf = await buildSalesResolver(sb);
    salesName = salesOf({ id: job.id, queue_entry_id: job.queue_entry_id, customer_name: job.customer_name, estimator_name: job.estimator?.full_name ?? null });
  }

  return (
    <div className="min-h-dvh bg-gray-100 print:bg-white">
      <div className="no-print sticky top-0 z-10 bg-white border-b px-4 py-3 flex items-center justify-between">
        <Link href={job ? `/cover-sheet/${jobId}` : "/production"} className="press inline-flex items-center gap-1.5 text-sm text-ink-2">
          <Icon name="arrowLeft" size={16} /> กลับ
        </Link>
        <PrintButton />
      </div>

      {!job ? (
        <div className="no-print mx-auto mt-8 max-w-[210mm] text-center text-sm text-gray-500 px-4">ไม่พบงานนี้</div>
      ) : !cover ? (
        <div className="no-print mx-auto mt-8 max-w-[210mm] text-center text-sm text-gray-500 px-4">งานนี้ยังไม่มีใบปะหน้า — กลับไปสร้าง/บันทึกก่อนพิมพ์</div>
      ) : (
        (() => {
          const flat = (arr?: CoverLine[]) => (arr ?? []).filter((l) => (l.text ?? "").trim() || l.kind === "group");
          const lf = flat(content.left), mf = flat(content.mid), rf = flat(content.right);
          const rows = Math.max(lf.length, PREP_ROWS + mf.length, rf.length, MIN_ROWS);
          const done = new Set(content.prepDone ?? []);
          const midCell = (i: number) => {
            if (i === 0) return <span style={{ fontWeight: 700, color: "#000", whiteSpace: "nowrap", fontSize: 13 }}>เช็คของเตรียม (✓ = เตรียมแล้ว)</span>;
            if (i < PREP_ROWS) return <span style={{ color: "#000", whiteSpace: "nowrap" }}><span style={tickBox}>{done.has(PREP[i - 1]) ? "✓" : ""}</span>{PREP[i - 1]}</span>;
            return <LineCell line={mf[i - PREP_ROWS]} defaultColor={RED} />;
          };
          const warns = (content.warnings ?? []).filter((w) => w.trim());
          const firstCell = { ...cellBase, borderLeft: RULE };
          return (
        <div className="mx-auto my-6 bg-white shadow-lg print:shadow-none print:my-0" style={{ width: "210mm", minHeight: "277mm", padding: "10mm", boxSizing: "border-box" }}>
          {/* หัว: grid 3 ช่อง (ซ้าย/ขวา 1fr เท่ากัน → ชื่อลูกค้า auto อยู่กลางหน้าจริง · หัวสูงขยายตามคำเตือน ไม่ล้นทับตาราง) */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "start", columnGap: 12, marginBottom: 8 }}>
            {/* ซ้าย: คำเตือน */}
            <div style={{ color: RED, fontWeight: 700, lineHeight: 1.3, justifySelf: "start" }}>
              {warns.length > 0 && (
                <>
                  <div style={{ fontSize: 14 }}>*ระวัง อลูฯ / กระจก / มุ้ง ผิด*</div>
                  {warns.map((w, i) => <div key={i} style={{ fontSize: 13 }}>⚠ {w}</div>)}
                </>
              )}
            </div>
            {/* กลาง: ชื่อลูกค้า (ตามด้วยชื่อเซลล์ในวงเล็บ ถ้ามี) */}
            <div style={{ fontSize: 20, textAlign: "center", whiteSpace: "nowrap", paddingTop: 4 }}>
              <span style={{ fontWeight: 700 }}>ชื่อลูกค้า</span>{" "}
              <span style={{ fontWeight: 700 }}>{String((content as { headerName?: string } | null)?.headerName ?? "").trim() || job.customer_name || "—"}</span>
              {salesName && <span style={{ fontWeight: 400, fontSize: 16 }}>{" "}({salesName})</span>}
            </div>
            {/* ขวา: งานพื้น (โชว์เมื่อกรอกไว้) */}
            <div style={{ color: RED, fontWeight: 700, fontSize: 15, textAlign: "right", justifySelf: "end", paddingTop: 4, whiteSpace: "pre-wrap", maxWidth: 240 }}>
              {content.floorNote?.trim() ? `งานพื้น ${content.floorNote.trim()}` : ""}
            </div>
          </div>

          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", borderTop: RULE }}>
            <colgroup>
              <col style={{ width: "44%" }} />
              <col style={{ width: "28%" }} />
              <col style={{ width: "28%" }} />
            </colgroup>
            <thead>
              <tr>
                <th style={{ ...thRuled, borderLeft: RULE, color: "#000" }}>รายละเอียด สั่งของเตรียมผลิต</th>
                <th style={{ ...thRuled, color: RED }}>รายละเอียด แจ้งช่างตอนติดตั้ง</th>
                <th style={{ ...thRuled, color: RED }}>รายละเอียดแจ้งลูกค้า + เตรียมของติดตั้ง</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }).map((_, i) => (
                <tr key={i}>
                  <td style={firstCell}><LineCell line={lf[i]} /></td>
                  <td style={cellBase}>{midCell(i)}</td>
                  <td style={cellBase}><LineCell line={rf[i]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          );
        })()
      )}
    </div>
  );
}
