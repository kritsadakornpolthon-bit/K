#!/usr/bin/env node
/* ประกอบไฟล์เดียวจบ makhos-helper.html จาก shell.html + ตารางท้ายเกม + engine.js + ui.js
   ใช้: node build.js            (สร้างตารางท้ายเกมใหม่ด้วย tbgen2.js ถ้ายังไม่มี tb2.bin)
        node build.js --check    (ตรวจว่าไฟล์ที่ประกอบไว้ตรงกับซอร์สปัจจุบัน ไม่เขียนทับ) */
const fs = require("fs"), path = require("path"), zlib = require("zlib"), cp = require("child_process");
const dir = __dirname, f = n => path.join(dir, n);
const check = process.argv.includes("--check");
/* ตารางท้ายเกมแบบเต็ม (เบี้ย+ฮอส รวมไม่เกิน 4 ตัว) สร้างครั้งเดียวราวครึ่งนาที ใช้หน่วยความจำราว 1 GB */
if (!fs.existsSync(f("tb2.bin"))) {
  console.log("สร้างตารางท้ายเกม (tbgen2.js)…");
  cp.execFileSync(process.execPath, ["--max-old-space-size=4000", f("tbgen2.js"), "4", f("tb2.bin")], { cwd: dir, stdio: "inherit" });
}
const tb = fs.readFileSync(f("tb2.bin"));
const b64 = zlib.gzipSync(tb, { level: 9 }).toString("base64");
const engine = fs.readFileSync(f("engine.js"), "utf8"), ui = fs.readFileSync(f("ui.js"), "utf8");
for (const [name, src] of [["engine.js", engine], ["ui.js", ui]])
  if (/<\/script/i.test(src)) throw new Error(name + " มีข้อความ </script ซึ่งจะทำให้หน้าเว็บพัง");
const html = fs.readFileSync(f("shell.html"), "utf8")
  .replace("__ICON__", () => fs.readFileSync(f("apple-touch-icon.png")).toString("base64"))
  .replace("__TBDATA__", () => b64).replace("__ENGINE__", () => engine).replace("__UI__", () => ui);
if (check) {
  const cur = fs.existsSync(f("makhos-helper.html")) ? fs.readFileSync(f("makhos-helper.html"), "utf8") : "";
  if (cur !== html) { console.error("makhos-helper.html ไม่ตรงกับซอร์ส ให้รัน node build.js"); process.exit(1); }
  console.log("makhos-helper.html ตรงกับซอร์สแล้ว"); process.exit(0);
}
fs.writeFileSync(f("makhos-helper.html"), html);
console.log("เขียน makhos-helper.html " + (html.length / 1024).toFixed(0) + " KB (ตารางท้ายเกม " + tb.length + " ไบต์ → " + (b64.length / 1024).toFixed(0) + " KB)");
