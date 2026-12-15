// ด่าน: ห้ามมี <label> ครอบปุ่ม (ฟอร์มคิว + คิดราคา 4.0) — เจ้าของแจ้ง 15 ธ.ค.69
//   <label> ส่งการกดตรงไหนก็ได้ในกล่องไปที่ปุ่ม/ช่องแรกข้างใน → กดการ์ด "ไซต์อ้างอิง" แล้วเด้งไป "ลูกค้าใหม่"
// รัน: node scripts/verify-label-buttons.mjs
import ts from "typescript";
import fs from "node:fs";
import path from "node:path";

const files = [];
const walk = (p) => fs.statSync(p).isDirectory() ? fs.readdirSync(p).forEach((n) => walk(path.join(p, n))) : /\.tsx$/.test(p) && files.push(p);
["src/components/queue", "src/components/calculator40", "src/components/Calculator40Client.tsx"].forEach(walk);

const BUTTONY = /^(button|ChipRow|Chip|[A-Z]\w*(Button|Chips|Picker|Toggle))$/;
const tagOf = (n) => ts.isJsxElement(n) ? n.openingElement.tagName.getText() : ts.isJsxSelfClosingElement(n) ? n.tagName.getText() : null;
const bad = [];
for (const f of files) {
  const sf = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  // component ในไฟล์ที่ครอบ children ด้วย <label> (เช่น Field) — ใช้แบบ group = เป็น <div> แล้ว ไม่นับ
  const wraps = new Set();
  (function v(n) {
    if (ts.isFunctionDeclaration(n) && n.name && /children/.test(n.parameters.map((p) => p.getText()).join()) && /<label|"label"/.test((n.body?.getText() ?? "").replace(/\/\/.*$/gm, "")) && n.body.getText().length < 1500) wraps.add(n.name.text);
    ts.forEachChild(n, v);
  })(sf);
  (function v(n) {
    const t = tagOf(n);
    const hasGroup = t && wraps.has(t) && /\bgroup\b/.test(n.openingElement?.attributes.properties.map((p) => p.name?.getText()).join(" ") ?? "");
    if (ts.isJsxElement(n) && (t === "label" || (wraps.has(t) && !hasGroup))) {
      (function k(m) { const x = tagOf(m); if (m !== n && x && BUTTONY.test(x)) bad.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} <${t}> ครอบ <${x}>`); ts.forEachChild(m, k); })(n);
    }
    ts.forEachChild(n, v);
  })(sf);
}
[...new Set(bad)].forEach((b) => console.log("FAIL " + b));
console.log(`verify-label-buttons: ตรวจ ${files.length} ไฟล์ · FAIL ${new Set(bad).size}`);
process.exit(bad.length ? 1 : 0);
