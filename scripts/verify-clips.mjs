// verify-clips.mjs — ทดสอบตรรกะระบบตัดคลิป src/lib/clips.ts (ไม่ต่อฐานข้อมูล/เน็ต)
//   รัน: node scripts/verify-clips.mjs
//   ครอบคลุม: วันทำการ (ข้ามอาทิตย์) · ป้ายกำหนดส่ง · ทางเดินสถานะ + ข้อห้าม · สั่งแก้ (โน้ต/วันส่ง/นับรอบ/เตือนเกิน)
//             พักไว้→กลับมาทำต่อ ไปขั้นที่ถูก · claim ชื่อคนตัด · สรุปรายคน · แผนโพสต์ · เสี่ยงไม่ทันโพสต์ · เรียงการ์ด
//   ⚠ แก้ src/lib/clips.ts ต้องรันไฟล์นี้
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vclip-"));
const src = fs.readFileSync(path.join(root, "src/lib/clips.ts"), "utf8");
const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
fs.writeFileSync(path.join(tmp, "clips.mjs"), out);
const C = await import(pathToFileURL(path.join(tmp, "clips.mjs")).href);

let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) pass++; else { fail++; console.log(`✗ ${name}\n    ได้    ${a}\n    ควรเป็น ${b}`); }
};
const ok = (name, cond) => eq(name, !!cond, true);

// 4 ธ.ค.69 (2026-12-04) = ศุกร์ · 6 ธ.ค. = อาทิตย์
const TODAY = "2026-12-04";
const NOW = "2026-12-04T09:00:00.000Z";

// ── ① วันที่ ──
eq("isSunday 6 ธ.ค.", C.isSunday("2026-12-06"), true);
eq("isSunday 4 ธ.ค.", C.isSunday("2026-12-04"), false);
eq("ศุกร์ +2 วันทำการ = จันทร์ (ข้ามอาทิตย์)", C.addWorkdays("2026-12-04", 2), "2026-12-07");
eq("เสาร์ +1 วันทำการ = จันทร์", C.addWorkdays("2026-12-05", 1), "2026-12-07");
eq("อาทิตย์ +0 = จันทร์", C.addWorkdays("2026-12-06", 0), "2026-12-07");
eq("จันทร์ +2 = พุธ", C.addWorkdays("2026-12-07", 2), "2026-12-09");
eq("ข้ามเดือน/ปี", C.addWorkdays("2026-12-31", 1), "2027-01-01");
eq("diffDays", C.diffDays("2026-12-07", "2026-12-04"), 3);
eq("thaiDay", C.thaiDay("2026-12-10"), "พฤ. 10 ธ.ค.");
eq("thaiDay ว่าง", C.thaiDay(null), "—");
eq("thaiToday เวลาไทยข้ามเที่ยงคืน", C.thaiToday(new Date("2026-12-04T18:30:00Z")), "2026-12-05");
eq("clipCode", C.clipCode(7), "C007");
eq("clipCode 1234", C.clipCode(1234), "C1234");
eq("ค่าตั้งต้นคลิปใหม่", C.newClipDefaults(TODAY), { ordered_at: TODAY, due_date: "2026-12-07", status: "todo" });

// ── ② ป้ายกำหนดส่ง ──
eq("เลยกำหนด", C.dueInfo({ status: "editing", due_date: "2026-12-02" }, TODAY), { tone: "late", text: "เลยกำหนด 2 วัน" });
eq("วันนี้", C.dueInfo({ status: "todo", due_date: TODAY }, TODAY).tone, "today");
eq("พรุ่งนี้", C.dueInfo({ status: "revise", due_date: "2026-12-05" }, TODAY).tone, "soon");
eq("ยังไม่ถึง", C.dueInfo({ status: "todo", due_date: "2026-12-10" }, TODAY), { tone: "ok", text: "ส่งภายใน พฤ. 10 ธ.ค." });
eq("รอตรวจ ไม่นับกำหนดส่ง (อยู่ที่เจ้าของ)", C.dueInfo({ status: "review", due_date: "2026-12-01" }, TODAY).tone, "none");
eq("ไม่มีวัน", C.dueInfo({ status: "todo", due_date: null }, TODAY).tone, "none");
eq("รอตรวจมา 2 วัน", C.waitingReviewDays({ status: "review", submitted_at: "2026-12-02T03:00:00Z" }, TODAY), 2);
eq("ส่งตอนดึก (ไทยข้ามวัน) นับวันไทย", C.waitingReviewDays({ status: "review", submitted_at: "2026-12-03T18:00:00Z" }, TODAY), 0);

// ── ③ เสี่ยงไม่ทันโพสต์ ──
eq("เหลือ 2 วัน ยังไม่ผ่าน = เสี่ยง", C.postRisk({ status: "editing", post_date: "2026-12-06" }, TODAY).risk, true);
eq("เหลือ 3 วัน = ยังไม่เสี่ยง", C.postRisk({ status: "editing", post_date: "2026-12-07" }, TODAY).risk, false);
eq("ผ่านแล้ว ไม่เสี่ยง", C.postRisk({ status: "approved", post_date: "2026-12-04" }, TODAY).risk, false);
eq("เลยวันโพสต์", C.postRisk({ status: "review", post_date: "2026-12-03" }, TODAY).text, "เลยวันโพสต์ 1 วัน ยังไม่ผ่าน");
eq("โพสต์วันนี้", C.postRisk({ status: "revise", post_date: TODAY }, TODAY).text, "โพสต์วันนี้ แต่ยังไม่ผ่าน");

// ── ④ ทางเดินสถานะ ──
const base = (o = {}) => ({
  id: "x", clip_no: 1, title: "ทดสอบ", brief: null, raw_link: null, editor: null, status: "todo",
  ordered_at: TODAY, due_date: "2026-12-07", post_date: null, draft_link: null, revise_note: null,
  revise_count: 0, owner_note: null, submitted_at: null, posted_at: null, history: [], ...o,
});
let r = C.applyAction(base(), { action: "start", by: "เบนซ์" }, NOW, TODAY);
eq("เริ่มตัด → กำลังตัด + รับงาน (ชื่อคนตัด)", [r.patch.status, r.patch.editor, r.patch.history.length], ["editing", "เบนซ์", 1]);
r = C.applyAction(base({ editor: "เวฟ" }), { action: "start", by: "เบนซ์" }, NOW, TODAY);
eq("มีคนตัดอยู่แล้ว ไม่ทับชื่อ", "editor" in r.patch, false);
r = C.applyAction(base(), { action: "start", by: "เจ้าของ", claim: false }, NOW, TODAY);
eq("ออฟฟิศกดแทน (claim:false) ไม่ใส่ชื่อตัวเองเป็นคนตัด", "editor" in r.patch, false);
r = C.applyAction(base({ status: "editing" }), { action: "start", by: "เบนซ์" }, NOW, TODAY);
ok("กำลังตัดอยู่ กดเริ่มซ้ำ = error", r.error && !r.patch);

r = C.applyAction(base({ status: "editing", editor: "เบนซ์" }), { action: "submit", by: "เบนซ์" }, NOW, TODAY);
ok("ส่งตรวจไม่มีลิงก์ = error", r.error);
r = C.applyAction(base({ status: "editing", editor: "เบนซ์" }), { action: "submit", by: "เบนซ์", link: "drive.google.com/x" }, NOW, TODAY);
ok("ลิงก์ไม่ขึ้นต้น https = error", r.error);
r = C.applyAction(base({ status: "editing", editor: "เบนซ์" }), { action: "submit", by: "เบนซ์", link: " https://drive.google.com/x ", note: "ลองดูครับ" }, NOW, TODAY);
eq("ส่งตรวจ → รอตรวจ · เก็บลิงก์ · เวลาส่ง · ล้างกำหนดส่ง",
  [r.patch.status, r.patch.draft_link, r.patch.submitted_at, r.patch.due_date, r.patch.history[0].link, r.patch.history[0].note],
  ["review", "https://drive.google.com/x", NOW, null, "https://drive.google.com/x", "ลองดูครับ"]);
r = C.applyAction(base({ status: "todo" }), { action: "submit", by: "เวฟ", link: "https://a.b/c" }, NOW, TODAY);
eq("ส่งตรวจจากรอตัดได้เลย (ข้ามเริ่มตัด) + รับงาน", [r.patch.status, r.patch.editor], ["review", "เวฟ"]);
r = C.applyAction(base({ status: "review" }), { action: "submit", by: "เวฟ", link: "https://a.b/c" }, NOW, TODAY);
ok("รอตรวจอยู่ ส่งซ้ำไม่ได้", r.error);

// สั่งแก้
const rev = base({ status: "review", editor: "เบนซ์", draft_link: "https://a.b/1" });
r = C.applyAction(rev, { action: "revise", by: "เจ้าของ", note: "" }, NOW, TODAY);
ok("สั่งแก้ไม่มีโน้ต = error", r.error);
r = C.applyAction(rev, { action: "revise", by: "เจ้าของ", note: "0:05 ตัดช่วงเงียบ" }, NOW, TODAY);
eq("สั่งแก้ → รอแก้ · กำหนดส่งตั้งต้น +1 วันทำการ (ศุกร์→เสาร์) · รอบ 1 · ไม่เตือน",
  [r.patch.status, r.patch.due_date, r.patch.revise_count, r.patch.revise_note, r.warn], ["revise", "2026-12-05", 1, "0:05 ตัดช่วงเงียบ", undefined]);
r = C.applyAction(rev, { action: "revise", by: "เจ้าของ", note: "x", due: "2026-12-03" }, NOW, TODAY);
ok("วันส่งงานแก้เป็นอดีต = error", r.error);
r = C.applyAction(rev, { action: "revise", by: "เจ้าของ", note: "x", due: "2026-13-40" }, NOW, TODAY);
ok("วันส่งไม่ถูกต้อง = error", r.error);
r = C.applyAction(base({ status: "review", revise_count: 2 }), { action: "revise", by: "เจ้าของ", note: "x", due: "2026-12-08" }, NOW, TODAY);
eq("รอบที่ 3 = บันทึกได้ แต่เตือน", [r.patch.revise_count, r.patch.due_date, !!r.warn], [3, "2026-12-08", true]);
r = C.applyAction(base({ status: "revise", editor: "เบนซ์" }), { action: "submit", by: "เบนซ์", link: "https://a.b/2" }, NOW, TODAY);
eq("รอแก้ → ส่งตรวจใหม่", r.patch.status, "review");

// ผ่าน / ตั้งเวลา / โพสต์ / ดึงกลับ
r = C.applyAction(base({ status: "review" }), { action: "approve", by: "เจ้าของ" }, NOW, TODAY);
eq("ผ่าน", r.patch.status, "approved");
r = C.applyAction(base({ status: "editing" }), { action: "approve", by: "เจ้าของ" }, NOW, TODAY);
ok("ยังไม่ส่ง กดผ่านไม่ได้", r.error);
eq("ติ๊กลงเวลาได้โดยไม่มีวันโพสต์ (จิ้มสถานะตรง)", C.setStatus(base({ status: "approved", post_date: null }), "scheduled", { by: "ก" }, NOW, TODAY).patch?.status, "scheduled");
eq("ติ๊กลงเวลาได้โดยไม่มีวันโพสต์ (คำสั่ง)", C.applyAction(base({ status: "approved", post_date: null }), { action: "schedule", by: "ก" }, NOW, TODAY).patch?.status, "scheduled");
{
  const pg = (await import("node:fs")).readFileSync("src/app/(app)/(calm)/clips/page.tsx", "utf8");
  ok("หน้าเว็บ: ช่องติ๊กลงเวลาไม่ล็อกเพราะไม่มีวันโพสต์", !/disabled=\{busy \|\| (noDate|!c\.post_date)\}/.test(pg) && !pg.includes("ใส่วันก่อนติ๊ก") && !pg.includes("ใส่วันโพสต์ก่อน"));
}
eq("ตั้งเวลา", C.applyAction(base({ status: "approved" }), { action: "schedule", by: "ก" }, NOW, TODAY).patch.status, "scheduled");
r = C.applyAction(base({ status: "scheduled" }), { action: "post", by: "ก" }, NOW, TODAY);
eq("โพสต์แล้ว + เวลาโพสต์", [r.patch.status, r.patch.posted_at], ["posted", NOW]);
ok("ผ่านแล้ว โพสต์ตรงได้", C.applyAction(base({ status: "approved" }), { action: "post", by: "ก" }, NOW, TODAY).patch);
r = C.applyAction(base({ status: "posted", posted_at: NOW }), { action: "reopen", by: "ก" }, NOW, TODAY);
eq("ดึงกลับไปตรวจ ล้างเวลาโพสต์", [r.patch.status, r.patch.posted_at], ["review", null]);
ok("โพสต์แล้ว พักไม่ได้", C.applyAction(base({ status: "posted" }), { action: "hold", by: "ก" }, NOW, TODAY).error);
ok("ไม่รู้จักคำสั่ง", C.applyAction(base(), { action: "zzz", by: "ก" }, NOW, TODAY).error);

// พักไว้ → กลับมาทำต่อ
const H = (evs, o = {}) => base({ status: "hold", history: evs.map((a) => ({ at: NOW, by: "x", action: a })), ...o });
eq("พักตอนยังไม่เริ่ม → รอตัด + กำหนดส่งใหม่ 2 วันทำการ", (() => { const p = C.applyAction(H(["create", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch; return [p.status, p.due_date]; })(), ["todo", "2026-12-07"]);
eq("พักตอนกำลังตัด → กำลังตัด", C.applyAction(H(["create", "start", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch.status, "editing");
eq("พักตอนรอตรวจ → รอตรวจ (ไม่มีกำหนดส่ง)", (() => { const p = C.applyAction(H(["create", "start", "submit", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch; return [p.status, "due_date" in p]; })(), ["review", false]);
eq("พักตอนรอแก้ → รอแก้ +1 วันทำการ", (() => { const p = C.applyAction(H(["create", "submit", "revise", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch; return [p.status, p.due_date]; })(), ["revise", "2026-12-05"]);
eq("พักตอนผ่านแล้ว → ผ่าน", C.applyAction(H(["create", "submit", "approve", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch.status, "approved");
eq("ผ่าน → ดึงกลับไปตรวจ → พัก → ทำต่อ = รอตรวจ (ไม่เด้งเป็นผ่าน)", C.applyAction(H(["create", "submit", "approve", "reopen", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch.status, "review");
eq("กลับมาทำต่อ เลือกวันส่งเองได้", C.applyAction(H(["create", "hold"]), { action: "resume", by: "ก", due: "2026-12-10" }, NOW, TODAY).patch.due_date, "2026-12-10");
ok("ประวัติเดิมไม่หาย + เพิ่ม 1", C.applyAction(H(["create", "hold"]), { action: "resume", by: "ก" }, NOW, TODAY).patch.history.length === 3);
eq("ชื่อว่าง → ไม่ระบุชื่อ", C.applyAction(base(), { action: "hold", by: "  " }, NOW, TODAY).patch.history[0].by, "ไม่ระบุชื่อ");

// ปุ่มที่กดได้
eq("ปุ่มคนตัด ตอนรอตัด", C.actionsFor("todo", "editor"), ["start", "submit"]);
eq("ปุ่มคนตัด ตอนรอตรวจ = ไม่มี", C.actionsFor("review", "editor"), []);
eq("ปุ่มเจ้าของ ตอนรอตรวจ", C.actionsFor("review", "owner"), ["approve", "revise", "hold"]);
eq("ปุ่มเจ้าของ ตอนพัก", C.actionsFor("hold", "owner"), ["resume"]);

// ── ⑤ สรุปรายคน · แผนโพสต์ · เรียง ──
const L = [
  base({ id: "a", clip_no: 1, editor: "เบนซ์", status: "editing", due_date: "2026-12-02" }),
  base({ id: "b", clip_no: 2, editor: "เบนซ์", status: "todo", due_date: TODAY }),
  base({ id: "c", clip_no: 3, editor: "เวฟ", status: "review", due_date: null }),
  base({ id: "d", clip_no: 4, editor: "น้องใหม่", status: "revise", due_date: "2026-12-09" }),
  base({ id: "e", clip_no: 5, editor: null, status: "todo", due_date: "2026-12-07" }),
];
const loads = C.editorLoads(L, TODAY);
eq("สรุปเบนซ์", loads.find((x) => x.name === "เบนซ์"), { name: "เบนซ์", inHand: 2, late: 1, dueToday: 1, reviewing: 0 });
eq("สรุปเวฟ", loads.find((x) => x.name === "เวฟ"), { name: "เวฟ", inHand: 0, late: 0, dueToday: 0, reviewing: 1 });
ok("ชื่อใหม่ที่เคยใส่ขึ้นในสรุป", loads.some((x) => x.name === "น้องใหม่"));
eq("รายชื่อคนตัด", C.editorNames(L), ["เบนซ์", "เวฟ", "น้องใหม่"]);
eq("เรียงการ์ด: เลยกำหนด → วันนี้ → ใกล้ก่อน", [...L].sort(C.clipSort(TODAY)).map((c) => c.id), ["a", "b", "e", "d", "c"]);

const P = C.postPlan([
  base({ id: "p1", post_date: TODAY, status: "approved" }),
  base({ id: "p2", post_date: "2026-12-06", status: "editing" }),
  base({ id: "p3", post_date: "2026-12-06", status: "hold" }),
  base({ id: "p4", post_date: "2026-12-30", status: "todo" }),
], TODAY, 14);
eq("แผนโพสต์ 14 แถว เริ่มวันนี้", [P.length, P[0].date, P[13].date], [14, TODAY, "2026-12-17"]);
eq("วันนี้มี 1 · อาทิตย์มี 1 (พักไว้ไม่นับ) · วันว่าง", [P[0].clips.length, P[2].clips.map((c) => c.id), P[1].clips.length], [1, ["p2"], 0]);
ok("เกิน 14 วันไม่โผล่", !P.some((d) => d.clips.some((c) => c.id === "p4")));
ok("กติกา 8 ข้อ", C.CLIP_RULES.length === 8);

// ── ⑥ จิ้มเปลี่ยนสถานะตรง ๆ (เจ้าของ 4 ธ.ค.69) ──
const S = (c, to, x = {}) => C.setStatus(c, to, { by: "เจ้าของ", ...x }, NOW, TODAY);
r = S(base({ status: "todo", due_date: "2026-12-07" }), "approved");
eq("รอตัด → ผ่าน (ข้ามขั้นได้) · ล้างกำหนดส่ง · ประวัติ set", [r.patch.status, r.patch.due_date, r.patch.history[0].action, r.patch.history[0].to, r.patch.history[0].note], ["approved", null, "set", "approved", "รอตัด → ผ่าน"]);
r = S(base({ status: "editing", due_date: "2026-12-07" }), "review");
eq("กำลังตัด → รอตรวจ · เวลาส่ง = ตอนนี้ · ล้างกำหนดส่ง", [r.patch.status, r.patch.submitted_at, r.patch.due_date], ["review", NOW, null]);
r = S(base({ status: "review", due_date: null }), "editing");
eq("รอตรวจ → กำลังตัด = กำหนดส่งใหม่ 2 วันทำการ", [r.patch.status, r.patch.due_date], ["editing", "2026-12-07"]);
r = S(base({ status: "todo", due_date: "2026-12-10" }), "editing");
eq("รอตัด → กำลังตัด = ใช้กำหนดส่งเดิม (ยังไม่เลย)", r.patch.due_date, "2026-12-10");
r = S(base({ status: "todo", due_date: "2026-12-01" }), "editing");
eq("กำหนดเดิมเลยแล้ว → นับใหม่", r.patch.due_date, "2026-12-07");
r = S(base({ status: "editing" }), "revise");
ok("ไป รอแก้ ไม่มีโน้ต = error", r.error);
r = S(base({ status: "editing", revise_count: 1 }), "revise", { note: "เพิ่มซับ", due: "2026-12-08" });
eq("กำลังตัด → รอแก้ (มีโน้ต+วัน) · นับรอบ", [r.patch.status, r.patch.revise_note, r.patch.due_date, r.patch.revise_count], ["revise", "เพิ่มซับ", "2026-12-08", 2]);
ok("ไป รอแก้ ไม่มีวันส่ง = error", S(base({ status: "editing" }), "revise", { note: "x" }).error);
r = S(base({ status: "posted", posted_at: NOW }), "revise", { note: "x", due: "2026-12-08" });
eq("โพสต์แล้ว → รอแก้ = ล้างเวลาโพสต์", [r.patch.status, r.patch.posted_at], ["revise", null]);
ok("ไป กำลังตัด กำหนดส่งย้อนหลัง = error", S(base({ status: "review" }), "editing", { due: "2026-12-01" }).error);
ok("รอแก้ → รอแก้ = error", S(base({ status: "revise" }), "revise", { note: "x" }).error);
ok("สถานะเดิม = error", S(base({ status: "approved" }), "approved").error);
ok("สถานะแปลก = error", S(base(), "zzz").error);
r = S(base({ status: "approved" }), "posted");
eq("ผ่าน → โพสต์แล้ว", [r.patch.status, r.patch.posted_at], ["posted", NOW]);
r = S(base({ status: "posted", posted_at: NOW }), "approved");
eq("โพสต์แล้ว → ผ่าน = ล้างเวลาโพสต์", r.patch.posted_at, null);
r = S(base({ status: "posted", posted_at: NOW }), "hold");
eq("โพสต์แล้ว → พักไว้ (จิ้มได้)", r.patch.status, "hold");
eq("พักหลังจิ้ม ผ่าน → ทำต่อ = ผ่าน", C.applyAction(H(["create"]).history ? base({ status: "hold", history: [{ at: NOW, by: "x", action: "set", to: "approved" }, { at: NOW, by: "x", action: "set", to: "hold" }] }) : null, { action: "resume", by: "ก" }, NOW, TODAY).patch.status, "approved");
eq("statusBeforeHold ไม่มีอะไร = รอตัด", C.statusBeforeHold([]), "todo");
eq("statusBeforeHold ตั้งเวลาแล้ว", C.statusBeforeHold([{ action: "schedule" }, { action: "hold" }]), "scheduled");

// ── คนดูแลคลิป (นาว) ไม่ใช่คนตัด + โต๊ะงาน (เจ้าของ 7 ธ.ค.69) ──
{
  const mk = (clip_no, status, extra = {}) => ({ clip_no, title: "t" + clip_no, status, editor: "เบนซ์", due_date: null, post_date: null, submitted_at: null, revise_count: 0, revise_note: null, ...extra });
  const list = [
    mk(1, "hold", { editor: "นาว" }),
    mk(2, "review", { submitted_at: "2026-12-04T02:00:00.000Z" }),                 // ส่งวันนี้
    mk(3, "review", { submitted_at: "2026-12-01T02:00:00.000Z", editor: "เวฟ" }),   // ค้าง 3 วัน
    mk(4, "revise", { due_date: "2026-12-03", revise_count: 1, revise_note: "0:12 ตัดช่วงเงียบ" }),   // เลยกำหนด
    mk(5, "revise", { due_date: "2026-12-07", revise_count: 2 }),
    mk(6, "approved", { post_date: "2026-12-04" }),   // ถึงวันแล้ว ยังไม่ลงเวลา
    mk(7, "approved"),                                // ยังไม่มีวันโพสต์
    mk(8, "approved", { post_date: "2026-12-10" }),
    mk(9, "scheduled", { post_date: "2026-12-03" }),  // ถึงวันแล้ว ยังไม่กดโพสต์แล้ว
    mk(10, "scheduled", { post_date: "2026-12-09" }),
    mk(11, "editing"), mk(12, "posted"),
  ];
  eq("นาว ไม่อยู่ในรายชื่อคนตัด", C.editorNames(list), ["เบนซ์", "เวฟ"]);
  eq("นาว ไม่อยู่ในสรุปงานในมือ", C.editorLoads(list, TODAY).map((l) => l.name), ["เบนซ์", "เวฟ"]);
  ok("isReviewer", C.isReviewer(" นาว ") && !C.isReviewer("เบนซ์") && !C.isReviewer(null));
  const d = C.reviewerDesk(list, TODAY);
  eq("โต๊ะงาน: รอตรวจ ค้างนานขึ้นก่อน", d.review.map((c) => c.clip_no), [3, 2]);
  eq("โต๊ะงาน: รอแก้ กำหนดใกล้ก่อน", d.revise.map((c) => c.clip_no), [4, 5]);
  // เจ้าของ 26 ธ.ค.69: "ตรวจผ่านไม่ต้องไปสเตจลงเวลาโพสต์แล้ว … เอาแค่ให้เห็นคลิปตรวจแล้วพอ" → ผ่าน = จบ
  eq("โต๊ะงาน: ตรวจผ่านแล้ว = ผ่าน + คลิปเก่าที่เคยกดตั้งเวลา/โพสต์แล้ว รวมช่องเดียว", [...d.passed.map((c) => c.clip_no)].sort((a, b) => a - b), [6, 7, 8, 9, 10, 12]);
  ok("โต๊ะงาน: ไม่มีช่อง รอลงเวลาโพสต์ / รอขึ้นโพสต์ แล้ว", !("toSchedule" in d) && !("scheduled" in d) && !("scheduleDue" in d.counts) && !("postDue" in d.counts));
  eq("โต๊ะงาน: ตัวนับ (งานรอนาว = รอตรวจเท่านั้น · ผ่านแล้วไม่นับเป็นงานค้าง)", d.counts, { review: 2, reviewSlow: 1, revise: 2, reviseLate: 1, passed: 6, waiting: 2, urgent: 2 });
  {
    const ev = (at, action, extra = {}) => ({ at, by: "ก", action, ...extra });
    const p = (clip_no, status, history, extra = {}) => mk(clip_no, status, { history, ...extra });
    const pl = [
      p(21, "approved", [ev("2026-12-01T03:00:00.000Z", "submit"), ev("2026-12-02T03:00:00.000Z", "approve")]),
      p(22, "approved", [ev("2026-12-03T03:00:00.000Z", "set", { to: "approved" })]),
      p(23, "posted", [ev("2026-11-20T03:00:00.000Z", "approve"), ev("2026-11-25T03:00:00.000Z", "schedule"), ev("2026-11-28T03:00:00.000Z", "post")]),
      p(24, "approved", [ev("2026-11-10T03:00:00.000Z", "approve"), ev("2026-11-12T03:00:00.000Z", "reopen"), ev("2026-12-04T01:00:00.000Z", "approve")]),
      p(25, "approved", [], { updated_at: "2026-11-30T03:00:00.000Z" }),
      p(26, "review", [ev("2026-12-04T02:00:00.000Z", "approve"), ev("2026-12-04T02:30:00.000Z", "reopen")]),
      p(27, "approved", [ev("2026-12-01T05:00:00.000Z", "approve"), ev("2026-12-02T05:00:00.000Z", "hold"), ev("2026-12-03T05:00:00.000Z", "resume")]),
    ];
    eq("ผ่านเมื่อ: กดผ่าน / จิ้มสถานะ / คลิปเก่าที่ตั้งเวลา-โพสต์ต่อ ใช้วันที่ผ่านครั้งแรก / ดึงกลับแล้วผ่านใหม่ ใช้ครั้งล่าสุด / ไม่มีประวัติ ใช้เวลาแก้ล่าสุด / ยังไม่ผ่าน = ไม่มี / พักแล้วกลับมา ใช้วันที่กลับมา",
      pl.map((c) => C.passedAt(c)), ["2026-12-02T03:00:00.000Z", "2026-12-03T03:00:00.000Z", "2026-11-20T03:00:00.000Z", "2026-12-04T01:00:00.000Z", "2026-11-30T03:00:00.000Z", null, "2026-12-03T05:00:00.000Z"]);
    eq("ตรวจผ่านแล้ว: ผ่านล่าสุดขึ้นก่อน", C.reviewerDesk(pl, TODAY).passed.map((c) => c.clip_no), [24, 27, 22, 21, 25, 23]);
  }
  eq("isPassed", ["todo", "editing", "review", "revise", "approved", "scheduled", "posted", "hold"].map(C.isPassed), [false, false, false, false, true, true, true, false]);
  eq("ปุ่มในคลิปที่ผ่านแล้ว = ดึงกลับไปตรวจใหม่ / พัก เท่านั้น (ไม่มี ตั้งเวลา / โพสต์แล้ว)", C.actionsFor("approved", "owner"), ["reopen", "hold"]);
  {
    const pg = fs.readFileSync(new URL("../src/app/(app)/(calm)/clips/page.tsx", import.meta.url), "utf8");
    ok("หน้าเว็บ: ไม่มีแท็บเช็คลิสต์โพสต์ ไม่มีช่องติ๊กลงเวลาโพสต์ ไม่มีปุ่มโพสต์แล้ว", !pg.includes("PostChecklist") && !pg.includes("PostRow") && !pg.includes('"scheduled"') && !pg.includes('"posted"') && !/\["post",/.test(pg));
    ok("หน้าเว็บ: ปุ่มเลือกสถานะจบที่ ผ่าน", pg.includes('const PICK_ORDER: ClipStatus[] = ["todo", "editing", "review", "revise", "approved", "hold"];'));
    ok("หน้าเว็บ: มีช่อง ตรวจผ่านแล้ว (ดูอย่างเดียว)", pg.includes('<PostGroup title="ตรวจผ่านแล้ว"') && pg.includes("function PassedRow(") && !/function PassedRow[\s\S]{0,1400}type="checkbox"/.test(pg));
  }
  eq("โต๊ะงาน: ไม่มีคลิป", C.reviewerDesk([], TODAY).counts.waiting + C.reviewerDesk([], TODAY).counts.urgent, 0);
  const msg = C.reviseMessage(list[3]);
  ok("ข้อความส่งแก้ มีเลขคลิป วันส่ง จุดที่แก้ ชื่อคนตัด", msg.startsWith("เบนซ์ งานแก้ C004 t4 (แก้รอบ 1)") && msg.includes("ส่งภายใน: พฤ. 3 ธ.ค.") && msg.includes("จุดที่แก้: 0:12 ตัดช่วงเงียบ"));
  eq("หน้าคนตัดเห็นแค่ รอตัด/กำลังตัด/รอตรวจ/รอแก้ (ผ่านแล้ว = จบงานคนตัด)", C.CLIP_STATUSES.filter(C.inEditorView), ["todo", "editing", "review", "revise"]);
  ok("กติกา: คนตรวจ = นาว", C.CLIP_RULES.some((r) => r.startsWith("นาวตรวจรวดเดียว")));
}

console.log(`\nverify-clips: ผ่าน ${pass} · ไม่ผ่าน ${fail}`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
