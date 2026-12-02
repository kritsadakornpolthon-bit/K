#!/usr/bin/env node
/* สร้างตำแหน่งเปิดสำหรับจับคู่แข่ง: เดินสุ่ม 4–8 ตาจากตำแหน่งเริ่ม แล้วคัดเฉพาะตำแหน่งที่ยังสูสีพอ (ไม่ใช่แพ้ชนะไปแล้ว)
   node tools/mkopenings.js [จำนวน] [seed] > tools/openings.json */
const path = require("path");
const { loadEngine, startBoard, rng, fen } = require("./load.js");
const E = loadEngine(path.join(__dirname, "baseline", "engine-v4.js"), { tb: path.join(__dirname, "baseline", "tb-v4.bin") });
const want = +(process.argv[2] || 300), R = rng(+(process.argv[3] || 20261202));
const out = [], seen = new Set();
let tries = 0;
while (out.length < want && tries++ < want * 200) {
  let b = startBoard(), side = 1, ok = true;
  const plies = 4 + Math.floor(R() * 5);
  for (let i = 0; i < plies; i++) {
    const mv = E.genMoves(b, side); if (!mv.length) { ok = false; break; }
    b = E.applyMove(b, mv[Math.floor(R() * mv.length)], side); side = -side;
  }
  if (!ok) continue;
  const k = fen(b, side); if (seen.has(k)) continue; seen.add(k);
  if (E.genCaptures(b, side).length) continue;            // เริ่มจากตำแหน่งนิ่ง
  E.ttNuke();
  const r = E.think(b, side, { nodes: 150000 }, []);
  if (!r.moves.length || Math.abs(r.moves[0].sc) > 130) continue;
  out.push(k);
}
process.stdout.write(JSON.stringify(out, null, 0).replace(/","/g, '",\n"') + "\n");
console.error("openings:", out.length, "tries:", tries);
