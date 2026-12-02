#!/usr/bin/env node
/* ใส่น้ำหนักจาก weights.json ลงใน engine.js (ระหว่าง EVALW< และ >EVALW) ; ครั้งแรกจะแทนที่บล็อก evaluation เดิมด้วย evalblock.js
   ใช้: node build.js weights.json [engine.js] [evalblock.js] */
const fs = require("fs"), path = require("path"), F = require("./feat.js");
const wf = process.argv[2] || "weights.json", ef = path.resolve(__dirname, process.argv[3] || "engine.js");
const W = JSON.parse(fs.readFileSync(path.resolve(__dirname, wf), "utf8")).w, r = n => Math.round(W[n] || 0);
/* เริ่มจากเอนจินฐานทุกครั้ง: แทนที่บล็อก evaluation เดิมด้วย evalblock.js แล้วส่งฝ่ายเดินให้ evalOcc */
let src = fs.readFileSync(path.join(__dirname, "..", "..", "tools", "baseline", "engine-v4.js"), "utf8");
{ const a = src.indexOf("/* ---- evaluation"), b = src.indexOf("function materialSign");
  if (a < 0 || b < 0) throw new Error("eval block not found");
  src = src.slice(0, a) + fs.readFileSync(path.join(__dirname, process.argv[4] || "evalblock.js"), "utf8") + src.slice(b);
  if (src.split("side*evalOcc(b)").length !== 4) throw new Error("expected 3 evalOcc call sites");
  src = src.split("side*evalOcc(b)").join("side*evalOcc(b,side)"); }
const J = JSON.parse(fs.readFileSync(path.resolve(__dirname, wf), "utf8"));
const USED2 = F.SC2.filter(n => src.includes(n + "_M")), USED1 = F.SC1.filter(n => new RegExp("\\b" + n + "\\b").test(src));
for (const n of F.SC2) if (!USED2.includes(n) && (r(n + "_MG") || r(n + "_EG"))) throw new Error("weight for unused feature " + n);
for (const n of F.SC1) if (!USED1.includes(n) && r(n)) throw new Error("weight for unused feature " + n);
let patd = []; if (J.pat) { for (const v of J.pat) if (Math.abs(v) > 127) throw new Error("pattern weight out of Int8 range"); let last = 0; for (let i = 0; i < J.pat.length; i++) if (J.pat[i]) { patd.push(i - last, J.pat[i]); last = i; } }
const arr = (nm, n) => { const a = [0]; for (let s = 1; s <= 32; s++) a.push(s <= n ? r(nm + "[" + s + "]") : 0); return "new Int16Array([" + a.join(",") + "])"; };
let blk = "/*EVALW<*/\nconst PM_MG=" + arr("MAN_MG", 28) + ",\n      PM_EG=" + arr("MAN_EG", 28) + ",\n      PK=" + arr("KING", 32) + ";\nconst " +
  USED2.map(n => n + "_M=" + r(n + "_MG") + "," + n + "_E=" + r(n + "_EG")).join(",") + ";\nconst " + USED1.map(n => n + "=" + r(n)).join(",") + ";\n" +
  (src.includes("PATD") ? "const PATD=[" + patd.join(",") + "];\n" : "") + "/*>EVALW*/";
src = src.replace(/\/\*EVALW<\*\/[\s\S]*?\/\*>EVALW\*\//, blk);
fs.writeFileSync(ef, src);
console.log("built " + ef + " from " + wf + "  (" + src.length + " bytes, pattern entries " + patd.length / 2 + ")");
