/**
 * ตรวจ "เตือนก่อนปิดแท็บ" หน้าคิดราคา + พิมพ์ใบเสนอราคา ด้วยเบราว์เซอร์จริง (เจ้าของสั่ง 15 ธ.ค.69)
 *   เปิดดูเฉย ๆ = ไม่เตือน · พิมพ์/คิดค้างไว้ = เตือน · กดออกใบเสนอ/บันทึกสำเร็จ = ห้ามเตือน (เคยบล็อกปุ่มมาแล้ว 25 ส.ค.69)
 * วิธีใช้: npx next dev -p 3111  แล้ว  BASE_URL=http://localhost:3111 node scripts/verify-unsaved-close.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
if (!(await fetch(BASE, { method: "HEAD" }).then(() => true).catch(() => false))) {
  console.log("⏭  ข้าม verify-unsaved-close — ยังไม่มีเซิร์ฟเวอร์ที่ " + BASE);
  process.exit(0);
}
let failed = 0;
const browser = await chromium.launch();

/** เปิดหน้า ทำตาม act แล้วสั่งปิดแท็บ — คืนว่ามีกล่องเตือนไหม */
async function closing(p, act, before) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.type()); d.accept().catch(() => {}); });
  if (before) await before(page);
  await page.goto(`${BASE}/dev-unsaved-test?p=${p}`, { waitUntil: "networkidle" });
  await page.mouse.click(5, 5);   // เบราว์เซอร์ไม่ขึ้นกล่องถ้าผู้ใช้ยังไม่เคยคลิก/พิมพ์ในหน้าเลย
  const r = await act(page);
  // ออกจากหน้าด้วยการเปิด about:blank — เหตุการณ์ beforeunload ตัวเดียวกับปิดแท็บ (playwright ไม่ส่งกล่องมาให้ตอน close ในโหมดไม่มีจอ)
  if (r !== "left") await page.goto("about:blank").catch(() => {});
  await page.close();
  return dialogs.includes("beforeunload");
}
async function check(name, p, act, want, before) {
  let got;
  try { got = await closing(p, act, before); } catch (e) { got = String(e.message).split("\n")[0]; }
  if (got !== want) failed++;
  console.log(`${got === want ? "✅" : "❌"} ${name} → ${got === true ? "เตือน" : got === false ? "ไม่เตือน" : got}`);
}

const addItem = async (page) => {
  const inputs = page.locator('input[inputmode="decimal"]:visible, input[type="number"]:visible');
  await inputs.nth(0).fill("300"); await inputs.nth(1).fill("250");
  await page.locator("button", { hasText: /เพิ่ม.*(ใบเสนอ|รายการ)/ }).last().click();
};
/** ทำให้ router.push กลายเป็นโหลดหน้าใหม่ทั้งหน้า (เหมือนเว็บเพิ่งอัปเดต) — จุดที่เคยพัง */
const hardNav = (page) => page.route(/_rsc=/, (r) => r.abort());

await check("คิดราคา 4.0: เปิดดู คลิกเปล่า ๆ", "calc", (p) => p.mouse.click(5, 5), false);
await check("คิดราคา 4.0: พิมพ์ขนาดค้างไว้", "calc", async (p) => { await p.locator('input[inputmode="decimal"]:visible, input[type="number"]:visible').nth(0).fill("333"); }, true);
await check("คิดราคา 4.0: มีรายการยังไม่ออกใบเสนอ", "calc", addItem, true);
await check("คิดราคา 4.0: กดออกใบเสนอราคา (เว็บเพิ่งอัปเดต)", "calc", async (p) => {
  await addItem(p); await hardNav(p);
  await p.locator("button", { hasText: "ออกใบเสนอราคา" }).last().click();
  await p.waitForURL((u) => !u.pathname.includes("dev-unsaved"), { timeout: 30000 });
  return "left";
}, false);
await check("คิดราคา 4.0: ออกไปหน้าใบเสนอ พิมพ์ต่อ แล้วปิดทันที", "calc", async (p) => {
  await addItem(p); await p.getByText("ไปหน้าใบเสนอ").click();
  await p.waitForURL(/p=form/); await p.getByRole("button", { name: "บันทึกใบเสนอราคา" }).waitFor();
  await p.locator("textarea:visible").first().fill("ทดสอบ");
}, true);
// แก้ใบเดิมในเครื่องคิด (?edit=) — ใบมีส่วนลด/VAT 0/หัก 3% อยู่แล้ว เปิดดูเฉย ๆ ต้องไม่เตือน
const oldQuote = (p) => p.route("**/api/quotations/7", (r) => r.request().method() === "GET"
  ? r.fulfill({ json: { data: { id: 7, code: "QT7", status: "draft", vat_rate: 0, wht_rate: 3, discount_amt: 500, discount_label: "ลด", quotation_items: [{ name: "ก", qty: 1, unit_price: 9000, sort_order: 0 }] } } })
  : r.fulfill({ json: { data: { id: 7 } } }));
await check("แก้ใบเดิมในเครื่องคิด: เปิดดูเฉย ๆ", "calc&edit=7", (p) => p.waitForTimeout(500), false, oldQuote);
await check("แก้ใบเดิมในเครื่องคิด: เพิ่มรายการค้างไว้", "calc&edit=7", addItem, true, oldQuote);
await check("แก้ใบเดิมในเครื่องคิด: บันทึกกลับ (เว็บเพิ่งอัปเดต)", "calc&edit=7", async (p) => {
  await addItem(p); await hardNav(p);
  await p.locator("button", { hasText: /บันทึก.*(QT7|ใบเดิม|กลับ)/ }).last().click();
  await p.getByRole("button", { name: "บันทึก", exact: true }).click();
  await p.waitForURL((u) => !u.pathname.includes("dev-unsaved"), { timeout: 30000 });
  return "left";
}, false, oldQuote);
const pickRoom = async (p) => {
  await p.locator("button", { hasText: /^G6|ห้องกระจก/ }).first().click();
  await p.locator("button", { hasText: "ห้องกระจก (ประกอบ)" }).first().click(); await p.waitForTimeout(400);
};
await check("คิดราคา 4.0: เลือกห้องกระจกเฉย ๆ", "calc", pickRoom, false);
await check("คิดราคา 4.0: พิมพ์ขนาดในห้องกระจก", "calc", async (p) => {
  await pickRoom(p);
  await p.locator('[data-room] input:visible').first().fill("3.5");
}, true);
await check("แก้หัวลูกค้า: สลับเป็นบริษัท", "edit", async (p) => {
  await p.getByRole("button", { name: /แก้หัวเอกสาร/ }).click(); await p.getByRole("button", { name: "นิติบุคคล" }).click();
}, true);
await check("คิดราคา R3.9: เปิดดู", "r39", (p) => p.mouse.click(5, 5), false);
await check("คิดราคา R3.9: พิมพ์ในเครื่องคิด", "r39", async (p) => {
  const f = p.frameLocator("iframe"); const i = f.locator('input[type="number"]:visible, input[type="text"]:visible').first();
  await i.click(); await p.keyboard.type("250");
}, true);
await check("ใบเสนอ: เปิดดู", "form", (p) => p.mouse.click(5, 5), false);
await check("ใบเสนอ: พิมพ์หมายเหตุ", "form", async (p) => { await p.locator("textarea:visible").first().fill("ทดสอบ"); }, true);
const fillForm = async (p) => {
  await p.getByText("พิมพ์ชื่อใหม่ (นอกระบบ)").click();
  await p.getByPlaceholder("ชื่อลูกค้า (จะบันทึกเข้าทะเบียน", { exact: false }).fill("คุณทดสอบ");
  await p.getByPlaceholder(/ชื่อรายการ|รายการ/).first().fill("บานเลื่อน");
};
await check("ใบเสนอ: บันทึกไม่สำเร็จ ยังต้องเตือน", "form", async (p) => {
  await p.route("**/api/quotations", (r) => r.fulfill({ status: 500, json: { error: "ทดสอบ" } }));
  await fillForm(p); await p.getByRole("button", { name: "บันทึกใบเสนอราคา" }).click(); await p.waitForTimeout(500);
}, true);
await check("ใบเสนอ: บันทึกสำเร็จ (เว็บเพิ่งอัปเดต)", "form", async (p) => {
  await p.route("**/api/quotations", (r) => r.fulfill({ status: 200, json: { data: { id: 1 } } }));
  await fillForm(p); await hardNav(p);
  await p.getByRole("button", { name: "บันทึกใบเสนอราคา" }).click();
  await p.waitForURL((u) => !u.pathname.includes("dev-unsaved"), { timeout: 30000 });
  return "left";
}, false);
const openEdit = (p) => p.getByRole("button", { name: "แก้ไขใบเสนอราคา" }).click();
await check("แก้ใบเดิม: เปิดดูเฉย ๆ", "edit", openEdit, false);
await check("แก้ใบเดิม: แก้ชื่อรายการค้างไว้", "edit", async (p) => { await openEdit(p); await p.getByPlaceholder("ชื่อรายการ *").fill("ใหม่"); }, true);
await check("แก้ใบเดิม: บันทึกแล้ว", "edit", async (p) => {
  await p.route("**/api/quotations/1", (r) => r.fulfill({ status: 200, json: { data: {} } }));
  await openEdit(p); await p.getByPlaceholder("ชื่อรายการ *").fill("ใหม่");
  await p.locator('form button[type="submit"]').click(); await p.waitForTimeout(800);
}, false);
await check("แก้หัวลูกค้า: พิมพ์ค้างไว้", "edit", async (p) => {
  await p.getByRole("button", { name: /แก้หัวเอกสาร/ }).click(); await p.locator("form input[type=text]").first().fill("คุณบี");
}, true);

await browser.close();
console.log(failed ? `❌ ไม่ผ่าน ${failed} ข้อ` : "✅ ผ่านทั้งหมด");
process.exit(failed ? 1 : 0);
