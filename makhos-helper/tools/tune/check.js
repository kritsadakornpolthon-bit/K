#!/usr/bin/env node
/* ตรวจว่า evalOcc ในเอนจินตรงกับแบบจำลองฟีเจอร์ (น้ำหนักปัดเป็นจำนวนเต็ม) และสมมาตร: กระดานกลับด้านสลับสี สลับฝ่ายเดิน => คะแนนกลับเครื่องหมาย
   ใช้: node check.js weights.json [engine.js] [จำนวนตำแหน่ง] */
const fs = require("fs"), path = require("path"), F = require("./feat.js");
const T = path.join(__dirname, "..", "..", "tools"), { loadEngine, rng, parseFen } = require(path.join(T, "load.js"));
const W = JSON.parse(fs.readFileSync(path.resolve(__dirname, process.argv[2] || "weights.json"), "utf8")).w;
const E = loadEngine(path.resolve(__dirname, process.argv[3] || "engine.js")), NPOS = +(process.argv[4] || 20000), R = rng(4242);
const wv = F.NAMES.map(n => Math.round(W[n] || 0)), PAT = JSON.parse(fs.readFileSync(path.resolve(__dirname, process.argv[2] || "weights.json"), "utf8")).pat || null;
function randPos() { const b = new Int8Array(33); const mode = R();
  const nw = 1 + Math.floor(R() * 8), nb = 1 + Math.floor(R() * 8), pk = mode < 0.5 ? 0 : mode < 0.8 ? 0.25 : 0.7;
  const put = (side, n) => { for (let i = 0; i < n; i++) { for (let t = 0; t < 50; t++) { const s = 1 + Math.floor(R() * 32); if (b[s]) continue;
    let king = R() < pk; if (!king && ((side === 1 && F.ROWOF[s] === 7) || (side === -1 && F.ROWOF[s] === 0))) king = true; b[s] = side * (king ? 2 : 1); break; } } };
  put(1, nw); put(-1, nb); return b; }
let bad = 0, asym = 0, maxd = 0, n = 0, quiet = 0;
const data = fs.existsSync(path.join(__dirname, "data", "g1.txt")) ? fs.readFileSync(path.join(__dirname, "data", "g1.txt"), "utf8").split("\n").slice(0, NPOS) : [];
for (let i = 0; i < NPOS * 2; i++) {
  let b, sides = [1, -1, 0];
  if (i < NPOS) b = randPos(); else { const ln = data[i - NPOS]; if (!ln) continue; const p = ln.split(" "); b = parseFen(p[0] + " " + p[1]).board; }
  for (const side of sides) {
    /* แบบจำลองนับหมากค้างให้กินเฉพาะตอนฝ่ายเดินไม่มีตากิน (เหมือนตอนค้นหา) จึงเทียบเฉพาะกรณีนั้น ; ความสมมาตรตรวจทุกกรณี */
    const ev = E.evaluate(b, side), mv = E.evaluate(F.mirror(b), -side);
    if (ev !== -mv) { asym++; if (asym < 4) console.log("ASYM", Array.from(b).join(","), side, ev, mv); }
    if (side !== 0 && E.genCaptures(b, side).length) continue;
    const f = F.features(b, side); let m = 0; for (let j = 0; j < F.NF; j++) m += wv[j] * f[j];
    if (PAT) { const pl = F.patterns(b); for (let j = 0; j < pl.length; j += 2) m += PAT[pl[j]] * pl[j + 1]; }
    const d = Math.abs(ev - m); if (d > maxd) maxd = d; n++; if (side !== 0) quiet++;
    if (d >= 1.001) { bad++; if (bad < 6) console.log("MISMATCH side " + side + " engine " + ev + " model " + m.toFixed(2) + " b=" + Array.from(b).slice(1).join(",")); }
  }
}
console.log("checked " + n + " evals (" + quiet + " side-aware quiet) : mismatches " + bad + " maxdiff " + maxd.toFixed(3) + " ; symmetry violations " + asym);
