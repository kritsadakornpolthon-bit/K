#!/usr/bin/env node
/* สร้างข้อมูลฝึก: ให้เอนจินฐาน (v4) เล่นกับตัวเองแบบจำกัดโหนด เก็บทุกตำแหน่งที่ฝ่ายเดินไม่มีตากิน
   บรรทัด: fen side | คะแนนค้นหา (มุมฝ่ายเดิน) | เขามีตากินค้างไหม | เกม | ply | ผลเกม (มุมฝ่าย 1: 1 / 0.5 / 0)
   ใช้: node gen.js <seed> <games> <outfile> */
const path = require("path"), fs = require("fs");
const T = path.join(__dirname, "..", "..", "tools");
const { loadEngine, startBoard, rng, fen, parseFen } = require(path.join(T, "load.js"));
const E = loadEngine(process.argv[5] ? path.resolve(process.argv[5]) : path.join(T, "baseline", "engine-v4.js"), { tb: path.join(T, "baseline", "tb-v4.bin") });   // argv[5] = เอนจินที่ใช้เล่น (ค่าตั้งต้น: รุ่นฐาน)
const seed = +(process.argv[2] || 1), games = +(process.argv[3] || 1000), outFile = process.argv[4] || path.join(__dirname, "data", "g" + seed + ".txt");
const R = rng(seed * 7919 + 13), OPS = JSON.parse(fs.readFileSync(path.join(T, "openings.json"), "utf8"));
const NODES = [1200, 2000, 3500];
fs.writeFileSync(outFile, "");
function play(gid) {
  let board, side;
  if (R() < 0.35) { const o = parseFen(OPS[Math.floor(R() * OPS.length)]); board = o.board; side = o.side; }
  else { board = startBoard(); side = 1; }
  /* สุ่มเดินช่วงต้นให้ตำแหน่งหลากหลาย (รวมทั้งเสียเปรียบหมาก) */
  const rp = Math.floor(R() * 13);
  for (let i = 0; i < rp; i++) { const l = E.genMoves(board, side); if (!l.length) break; board = E.applyMove(board, l[Math.floor(R() * l.length)], side); side = -side; }
  const nd = { 1: NODES[Math.floor(R() * 3)], "-1": NODES[Math.floor(R() * 3)] };
  E.ttNuke();
  const keys = [], seen = new Map(), rec = [];
  let noProg = 0, res = 0.5;
  for (let ply = 0; ply < 220; ply++) {
    const legal = E.genMoves(board, side);
    if (!legal.length) { res = side === 1 ? 0 : 1; break; }
    const k = fen(board, side), c = (seen.get(k) || 0) + 1; seen.set(k, c);
    if (c >= 3 || noProg >= 60) { res = 0.5; break; }
    if (E.tbProbe(board, side) === 0) { res = 0.5; break; }
    const r = E.think(board, side, { nodes: nd[side] }, keys.slice());
    if (!r.moves.length) { res = side === 1 ? 0 : 1; break; }
    const sc = r.moves[0].sc, mv = r.moves[0].mv;
    if (Math.abs(sc) > E.MATE / 2) { res = (sc > 0) === (side === 1) ? 1 : 0;
      if (!legal[0].n) rec.push(k + " " + (sc > 0 ? 3000 : -3000) + " " + (E.genCaptures(board, -side).length ? 1 : 0) + " " + gid + " " + ply);
      break; }
    if (!legal[0].n) rec.push(k + " " + Math.max(-3000, Math.min(3000, sc)) + " " + (E.genCaptures(board, -side).length ? 1 : 0) + " " + gid + " " + ply);
    const isMan = Math.abs(board[mv.path[0]]) === 1;
    keys.push(E.hashOf(board, side));
    board = E.applyMove(board, mv, side);
    if (mv.n || isMan) { keys.length = 0; noProg = 0; seen.clear(); } else noProg++;
    side = -side;
  }
  if (rec.length) fs.appendFileSync(outFile, rec.map(l => l + " " + res).join("\n") + "\n");
  return res;
}
const t0 = Date.now(); let w = 0, d = 0, l = 0;
for (let g = 0; g < games; g++) { const r = play(seed * 1000000 + g); if (r === 1) w++; else if (r === 0) l++; else d++;
  if ((g + 1) % 200 === 0) console.log("seed " + seed + " games " + (g + 1) + " +" + w + " =" + d + " -" + l + " " + ((Date.now() - t0) / 1000).toFixed(0) + "s"); }

