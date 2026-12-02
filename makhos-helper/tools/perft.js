#!/usr/bin/env node
/* ตรวจตัวสร้างตาเดิน: นับจำนวนเส้นทางเดินถึงความลึก N แล้วเทียบกับรุ่นอ้างอิง (v4)
   node tools/perft.js engine.js [depth=7]
   เทียบสองทาง: (1) ตัวสร้างแบบมีเส้นทาง genMoves (ที่หน้าจอใช้) (2) ชุดตาเดินที่ไม่ซ้ำ (ต้น-ปลาย-ตัวที่ถูกกิน) ต้องเท่ากับของรุ่นอ้างอิงทุกตำแหน่ง */
const path = require("path"), fs = require("fs");
const { loadEngine, startBoard, parseFen } = require("./load.js");
const file = process.argv[2], depth = +(process.argv[3] || 7);
if (!file) { console.error("usage: perft.js engine.js [depth]"); process.exit(1); }
const E = loadEngine(file), REF = loadEngine(path.join(__dirname, "baseline", "engine-v4.js"));
const key = (E_, mv) => mv.path[0] + ">" + mv.path[mv.path.length - 1] + ":" + E_.capMask(mv);
function uniq(E_, b, side) { const m = new Map(); for (const mv of E_.genMoves(b, side)) { const k = key(E_, mv); if (!m.has(k)) m.set(k, mv); } return m; }
let mism = 0;
function perft(b, side, d) {
  const a = uniq(E, b, side), r = uniq(REF, b, side);
  if (a.size !== r.size || [...a.keys()].some(k => !r.has(k))) {
    if (mism++ < 5) console.log("MISMATCH side " + side + " board " + Array.from(b).slice(1).join(",") + "\n  new: " + [...a.keys()].sort().join(" ") + "\n  ref: " + [...r.keys()].sort().join(" "));
  }
  if (d === 1) return r.size;
  let n = 0;
  for (const mv of r.values()) n += perft(REF.applyMove(b, mv, side), -side, d - 1);
  return n;
}
const t0 = Date.now();
for (let d = 1; d <= depth; d++) console.log("perft " + d + " = " + perft(startBoard(), 1, d) + "  (" + (Date.now() - t0) + "ms)");
/* ตำแหน่งที่มีฮอสและการกินหลายทอด */
const extra = JSON.parse(fs.readFileSync(path.join(__dirname, "benchpos.json"), "utf8"));
let tot = 0; for (const f of extra) { const { board, side } = parseFen(f); tot += perft(board, side, 5); }
console.log("perft(5) over bench positions = " + tot);
/* ตัวสร้างตาเดินแบบเร็ว (ที่การค้นหาใช้) ต้องให้จำนวนตาเดินเท่ากับแบบมีเส้นทาง */
console.log(mism ? "FAILED: " + mism + " mismatching positions" : "OK: move generator agrees with reference on every visited position");
process.exit(mism ? 1 : 0);
