#!/usr/bin/env node
/* วัดความเร็วและความลึก: node tools/bench.js engine.js [--depth 14 | --ms 1500 | --nodes N] [--n 12] [--tb file|none]
   ใช้ตำแหน่งชุดเดียวกันทุกครั้ง (ต้นเกม กลางเกม ท้ายเกม) รายงาน โหนด/วินาที และความลึกที่ไปถึง */
const path = require("path"), fs = require("fs");
const { loadEngine, parseFen, startBoard, fen } = require("./load.js");
const a = process.argv.slice(2), file = a[0];
const o = {}; for (let i = 1; i < a.length; i++) if (a[i].startsWith("--")) o[a[i].slice(2)] = a[i + 1] && !a[i + 1].startsWith("--") ? a[++i] : true;
if (!file) { console.error("usage: bench.js engine.js [--depth D | --ms T | --nodes N] [--n count]"); process.exit(1); }
const tb = o.tb === "none" ? null : (o.tb || path.join(__dirname, "baseline", "tb-v4.bin"));
let E; try { E = loadEngine(file, tb ? { tb } : {}); } catch (e) { E = loadEngine(file); }
const POS = JSON.parse(fs.readFileSync(path.join(__dirname, "benchpos.json"), "utf8"));
const n = Math.min(+(o.n || POS.length), POS.length);
const lim = o.depth ? { depth: +o.depth } : o.nodes ? { nodes: +o.nodes } : { ms: +(o.ms || 1000) };
let tn = 0, tms = 0, td = 0;
for (let i = 0; i < n; i++) {
  const { board, side } = parseFen(POS[i]);
  E.ttNuke();
  const t0 = process.hrtime.bigint();
  const r = E.think(board, side, lim, []);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  tn += r.nodes; tms += ms; td += r.depth;
  if (!o.quiet) console.log(String(i).padStart(2) + " d" + String(r.depth).padStart(2) + "/" + String(r.seldepth).padStart(2) + " nodes " + String(r.nodes).padStart(9) + " " + ms.toFixed(0).padStart(6) + "ms  " +
    (r.moves.length ? r.moves[0].mv.path.join(r.moves[0].mv.n ? "x" : "-") + " sc " + r.moves[0].sc : "-") + "   " + POS[i]);
}
console.log("TOTAL " + path.basename(file) + " positions " + n + " nodes " + tn + " ms " + tms.toFixed(0) + " nps " + Math.round(tn / tms * 1000) + " avgDepth " + (td / n).toFixed(2));
