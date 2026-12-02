/* โหลดเอนจิน (ไฟล์ไหนก็ได้) เข้า vm แยกกัน เพื่อเทียบสองรุ่นในโปรเซสเดียว
   ใช้ได้กับ engine v4 (ของเดิม) และรุ่นใหม่ที่รองรับ opt.maxNodes เอง */
const fs = require("fs"), path = require("path");

const EXPORTS = ["genMoves", "genCaptures", "applyMove", "hashOf", "evaluate", "analyse",
  "searchStart", "searchSlice", "finishPartial", "ttNuke", "ttInit", "tbSet", "tbProbe", "tbRulesOk",
  "RULES", "STYLE", "TUNE", "MATE", "moveText", "capMask", "sameMove", "buildPlan", "judgeMove",
  "engineHost", "mobility", "setHash", "setOcc", "genF", "makeM", "unmakeM", "pickByLevel"];

function loadEngine(file, opt) {
  opt = opt || {};
  let src = fs.readFileSync(file, "utf8");
  const native = /maxNodes/.test(src);          // รุ่นใหม่จำกัดจำนวนโหนดได้เอง
  if (!native) {
    const needle = "Date.now()>DEADLINE";
    if (!src.includes(needle)) throw new Error("cannot patch node limit into " + file);
    src = src.replace(needle, "(Date.now()>DEADLINE||NODES>=__NODE_LIMIT)");
    src += "\nlet __NODE_LIMIT=Infinity;";
  }
  const ex = EXPORTS.map(n => n + ":typeof " + n + "!=='undefined'?" + n + ":undefined").join(",");
  src += "\n;({" + ex + ",__nodes:()=>NODES" + (native ? "" : ",__setLimit:n=>{__NODE_LIMIT=n}") + "})";
  /* ห่อเป็นฟังก์ชัน: ตัวแปรของเอนจินเป็นตัวแปรภายใน เร็วเท่ากับตอนรันใน Web Worker (vm context ช้ากว่าจริงมาก) */
  const body = src.slice(0, src.lastIndexOf("\n;({")) + "\nreturn " + src.slice(src.lastIndexOf("\n;({") + 2).replace(/\)\s*$/, ")") + ";";
  const E = new Function(body)();
  E.file = file; E.native = native; E.name = opt.name || path.basename(file);
  if (opt.tb) {
    const bytes = new Uint8Array(fs.readFileSync(opt.tb));
    if (!E.tbSet || !E.tbSet(bytes)) throw new Error("tablebase rejected by " + file + " (" + opt.tb + ")");
  }
  /* คิดหนึ่งตา: {ms} = จำกัดเวลา, {nodes} = จำกัดจำนวนตำแหน่ง (ผลซ้ำได้ ไม่ขึ้นกับความเร็วเครื่อง), {depth} */
  E.think = function (board, side, lim, hist, extra) {
    const o = Object.assign({}, extra || {});
    if (lim.depth) o.maxDepth = lim.depth;
    let st;
    if (lim.nodes) {
      if (native) {
        o.maxNodes = lim.nodes;
        st = E.searchStart(board, side, 1e9, hist || [], o);
        while (!st.done) E.searchSlice(st, 1e9);
      } else {
        E.__setLimit(lim.nodes);
        st = E.searchStart(board, side, 1e9, hist || [], o);
        while (!st.done) {
          E.searchSlice(st, 1e9);
          if (!st.done && E.__nodes() >= lim.nodes) { E.finishPartial(st); st.done = true; }
        }
        E.__setLimit(Infinity);
      }
    } else {
      st = E.searchStart(board, side, lim.ms || 1e9, hist || [], o);
      while (!st.done) E.searchSlice(st, 1e9);
    }
    return { moves: st.scored, depth: st.depth, seldepth: st.seldepth, nodes: st.nodes, ms: Date.now() - st.t0, forced: st.forced };
  };
  return E;
}

function startBoard() {
  const b = new Int8Array(33);
  for (let s = 1; s <= 8; s++) b[s] = 1;
  for (let s = 25; s <= 32; s++) b[s] = -1;
  return b;
}
/* ตัวสุ่มแบบมี seed ให้ผลทดสอบซ้ำได้ */
function rng(seed) {
  let a = seed >>> 0 || 1;
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function boardStr(b) {
  let o = "";
  for (let r = 7; r >= 0; r--) {
    let line = "";
    for (let c = 0; c < 8; c++) {
      let sq = 0;
      if ((r + c) % 2 === 0) { for (let n = 1; n <= 32; n++) { const row = (n - 1) >> 2, idx = (n - 1) % 4, col = row % 2 === 0 ? 6 - 2 * idx : 7 - 2 * idx; if (row === r && col === c) sq = n; } }
      line += sq ? ({ 0: ".", 1: "w", 2: "W", "-1": "b", "-2": "B" })[b[sq]] : " ";
    }
    o += line + "\n";
  }
  return o;
}
const fen = (b, side) => Array.from(b).slice(1).map(p => ({ 0: ".", 1: "w", 2: "W", "-1": "b", "-2": "B" })[p]).join("") + (side === 1 ? " w" : " b");
function parseFen(s) {
  const [pcs, sd] = s.trim().split(/\s+/); const b = new Int8Array(33);
  for (let i = 0; i < 32; i++) b[i + 1] = ({ ".": 0, w: 1, W: 2, b: -1, B: -2 })[pcs[i]];
  return { board: b, side: sd === "b" ? -1 : 1 };
}
module.exports = { loadEngine, startBoard, rng, boardStr, fen, parseFen };
