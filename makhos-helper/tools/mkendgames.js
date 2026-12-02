#!/usr/bin/env node
/* สร้างตำแหน่งเปิดช่วงท้ายเกม (หมาก 5–7 ตัว มีเบี้ย) ที่ยังสูสี ไว้วัดผลของตารางท้ายเกม
   node tools/mkendgames.js [จำนวน] [seed] > tools/endgames.json */
const path = require("path");
const { loadEngine, rng, fen } = require("./load.js");
const E = loadEngine(path.join(__dirname, "..", "engine.js"), { tb: path.join(__dirname, "baseline", "tb-v4.bin") });
const want = +(process.argv[2] || 300), R = rng(+(process.argv[3] || 77));
const out = [], seen = new Set(); let tries = 0;
while (out.length < want && tries++ < want * 400) {
  const b = new Int8Array(33), N = 5 + Math.floor(R() * 3), nw = Math.floor(N / 2) + (N % 2 && R() < 0.5 ? 1 : 0);
  for (let i = 0; i < N; i++) { let s; do { s = 1 + Math.floor(R() * 32); } while (b[s]);
    const side = i < nw ? 1 : -1, row = (s - 1) >> 2; let k = R() < 0.2;
    if (!k && ((side === 1 && row === 7) || (side === -1 && row === 0))) k = true; b[s] = side * (k ? 2 : 1); }
  const side = R() < 0.5 ? 1 : -1, k = fen(b, side);
  if (seen.has(k)) continue; seen.add(k);
  if (E.genCaptures(b, side).length || E.genCaptures(b, -side).length || !E.genMoves(b, side).length) continue;
  E.ttNuke(); const r = E.think(b, side, { nodes: 100000 }, []);
  if (!r.moves.length || Math.abs(r.moves[0].sc) > 150) continue;
  out.push(k);
}
process.stdout.write(JSON.stringify(out, null, 0).replace(/","/g, '",\n"') + "\n");
console.error("endgame openings:", out.length, "tries:", tries);
