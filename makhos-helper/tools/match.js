#!/usr/bin/env node
/* จับคู่แข่งเอนจินสองรุ่น: node tools/match.js --a engine.js --b tools/baseline/engine-v4.js --nodes 30000 --games 200
   ตัวเลือก:
     --a, --b        ไฟล์เอนจิน (A = รุ่นที่ทดสอบ, B = รุ่นอ้างอิง)
     --tba, --tbb    ไฟล์ตารางท้ายเกมของแต่ละรุ่น (ค่าตั้งต้น: tools/baseline/tb-v4.bin ถ้ารุ่นนั้นรับได้), "none" = ไม่ใช้
     --nodes N       จำกัดตำแหน่งต่อตา (ผลซ้ำได้ ไม่ขึ้นกับภาระเครื่อง)  หรือ --ms T จำกัดเวลาต่อตา  หรือ --depth D
     --nodesb/--msb  ให้ B ใช้ขีดจำกัดต่างจาก A (เช่นวัดว่าเร็วขึ้นเท่ากับกี่เท่า)
     --games N       จำนวนเกม (คู่ละ 2 เกม สลับฝั่ง ใช้ตำแหน่งเปิดเดียวกัน)
     --threads N     จำนวนเธรด (ค่าตั้งต้น 2)
     --openings F    ไฟล์ตำแหน่งเปิด (ค่าตั้งต้น tools/openings.json)   --offset K  เริ่มจากตำแหน่งเปิดที่ K
     --opta/--optb   JSON ของ opt ที่ส่งให้ searchStart (เช่น '{"margin":26}')
     --varya/--varyb N  สุ่มเลือกในกลุ่มตาที่ near และคะแนนห่างตาดีสุดไม่เกิน N (จำลอง "สลับแนวเล่น"; ใช้คู่กับ margin)
     --varyplies K   สุ่มเฉพาะ K ตาแรกของเกม (นับจากตำแหน่งเปิด)
     --stylea/--styleb JSON  สไตล์การเล่นของหน้าเว็บ เช่น '{"squeeze":2.6}' (กดดัน) หรือ '{"keep":22}' (ไม่เสียหมาก)
     --pgn F         บันทึกตาเดินทุกเกมลงไฟล์ (JSON lines)  */
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");
const path = require("path"), fs = require("fs");
const { loadEngine, parseFen, fen } = require("./load.js");

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) if (a[i].startsWith("--")) { const k = a[i].slice(2); o[k] = (i + 1 < a.length && !a[i + 1].startsWith("--")) ? a[++i] : true; }
  return o;
}
const DEF_TB = path.join(__dirname, "baseline", "tb-v4.bin");
function tbFor(file, given) {
  if (given === "none") return null;
  if (given) return given;
  return DEF_TB;                                   // ลองใส่ตารางเดิม ถ้าเอนจินไม่รับจะโหลดแบบไม่มีตาราง
}
function load(file, tb, name) {
  if (tb) { try { return loadEngine(file, { tb, name }); } catch (e) { if (!/tablebase rejected/.test(e.message)) throw e; } }
  return loadEngine(file, { name });
}

function playGame(A, B, REF, op, aSide, lim, limB, optA, optB, maxPlies) {
  /* aSide = ฝั่งที่ A เล่น (1 หรือ -1) คืนผลจากมุม A: 1 ชนะ, 0 เสมอ, -1 แพ้ */
  let board = Int8Array.from(op.board), side = op.side;
  A.ttNuke(); B.ttNuke();
  /* สไตล์การเล่นของหน้าเว็บ (สมดุล/ไม่เสียหมาก/กดดัน): usSide = ฝั่งที่เอนจินนั้นเล่น */
  if (A.STYLE) Object.assign(A.STYLE, { keep: 0, squeeze: 1 }, VARY.styleA || {}, { usSide: aSide });
  if (B.STYLE) Object.assign(B.STYLE, { keep: 0, squeeze: 1 }, VARY.styleB || {}, { usSide: -aSide });
  const keysA = [], keysB = [], seen = new Map(), moves = [];
  let noProg = 0, nodesA = 0, nodesB = 0, depA = 0, depB = 0, nA = 0, nB = 0;
  for (let ply = 0; ply < maxPlies; ply++) {
    const legal = REF.genMoves(board, side);
    if (!legal.length) return { r: side === aSide ? -1 : 1, why: "nomove", ply, moves, nodesA, nodesB, depA, depB, nA, nB };
    const k = fen(board, side), c = (seen.get(k) || 0) + 1; seen.set(k, c);
    if (c >= 3) return { r: 0, why: "rep", ply, moves, nodesA, nodesB, depA, depB, nA, nB };
    if (noProg >= 60) return { r: 0, why: "noprog", ply, moves, nodesA, nodesB, depA, depB, nA, nB };
    if (REF.tbProbe && REF.tbProbe(board, side) === 0) return { r: 0, why: "tbdraw", ply, moves, nodesA, nodesB, depA, depB, nA, nB };
    const me = side === aSide ? A : B, keys = side === aSide ? keysA : keysB;
    const res = me.think(board, side, side === aSide ? lim : limB, keys.slice(), side === aSide ? optA : optB);
    if (!res.moves.length) return { r: side === aSide ? -1 : 1, why: "nomove", ply, moves, nodesA, nodesB, depA, depB, nA, nB };
    let mv = res.moves[0].mv;
    /* จำลองตัวเลือก "สลับแนวเล่น" ของหน้าเว็บ: สุ่มในกลุ่มตาที่พิสูจน์แล้วว่าดีใกล้เคียงตาดีสุด (ต้องใช้คู่กับ margin) */
    const vary = side === aSide ? VARY.a : VARY.b;
    if (vary > 0 && ply < VARY.plies && res.moves.length > 1 && Math.abs(res.moves[0].sc) < 1e7) {
      const top = res.moves[0].sc, c = res.moves.filter((m, i) => i === 0 || (m.near && m.sc > top - vary));
      mv = c[Math.floor(VARY.rnd() * c.length)].mv;
    }
    /* ตรวจว่าตาที่เอนจินเลือกถูกกติกาจริง (เทียบกับตัวสร้างตาเดินของรุ่นอ้างอิง) */
    if (!legal.some(m => REF.sameMove(m, mv))) return { r: side === aSide ? -1 : 1, why: "ILLEGAL " + me.name + " " + mv.path.join("-") + " @ " + k, ply, moves, nodesA, nodesB, depA, depB, nA, nB };
    if (side === aSide) { nodesA += res.nodes; depA += res.depth; nA++; } else { nodesB += res.nodes; depB += res.depth; nB++; }
    const isMan = Math.abs(board[mv.path[0]]) === 1;
    keysA.push(A.hashOf(board, side)); keysB.push(B.hashOf(board, side));
    board = REF.applyMove(board, mv, side);
    moves.push(mv.path.join(mv.n ? "x" : "-"));
    if (mv.n || isMan) { keysA.length = 0; keysB.length = 0; noProg = 0; seen.clear(); } else noProg++;
    side = -side;
  }
  return { r: 0, why: "maxply", ply: maxPlies, moves, nodesA, nodesB, depA, depB, nA, nB };
}

const VARY = { a: 0, b: 0, plies: 1e9, rnd: Math.random };
if (!isMainThread) {
  const w = workerData;
  VARY.a = w.varyA || 0; VARY.b = w.varyB || 0; VARY.plies = w.varyPlies || 1e9; VARY.styleA = w.styleA; VARY.styleB = w.styleB; VARY.rnd = require("./load.js").rng(w.seed || 1);
  const A = load(w.a, w.tba, "A"), B = load(w.b, w.tbb, "B");
  const REF = loadEngine(path.join(__dirname, "baseline", "engine-v4.js"), { tb: DEF_TB, name: "ref" });
  parentPort.on("message", job => {
    if (job === null) process.exit(0);
    const op = parseFen(job.fen);
    const g = playGame(A, B, REF, op, job.aSide, w.lim, w.limB, w.optA, w.optB, w.maxPlies);
    parentPort.postMessage({ id: job.id, fen: job.fen, aSide: job.aSide, g });
  });
  parentPort.postMessage({ ready: true });
} else {
  const o = args();
  if (!o.a || !o.b) { console.error("usage: match.js --a engineA.js --b engineB.js [--nodes N | --ms T | --depth D] [--games N] [--threads N]"); process.exit(1); }
  const lim = o.depth ? { depth: +o.depth, nodes: o.nodes ? +o.nodes : undefined } : o.ms ? { ms: +o.ms } : { nodes: +(o.nodes || 30000) };
  const limB = o.nodesb ? { nodes: +o.nodesb } : o.msb ? { ms: +o.msb } : o.depthb ? { depth: +o.depthb } : lim;
  const games = +(o.games || 200), threads = +(o.threads || 2);
  const ops = JSON.parse(fs.readFileSync(o.openings || path.join(__dirname, "openings.json"), "utf8"));
  const offset = +(o.offset || 0);
  const jobs = [];
  for (let i = 0; i < games; i++) jobs.push({ id: i, fen: ops[(offset + (i >> 1)) % ops.length], aSide: i % 2 === 0 ? 1 : -1 });
  const wd = { a: path.resolve(o.a), b: path.resolve(o.b), tba: tbFor(o.a, o.tba), tbb: tbFor(o.b, o.tbb), lim, limB,
    optA: o.opta ? JSON.parse(o.opta) : undefined, optB: o.optb ? JSON.parse(o.optb) : undefined, maxPlies: +(o.maxplies || 300),
    varyA: +(o.varya || 0), varyB: +(o.varyb || 0), varyPlies: +(o.varyplies || 0), seed: +(o.seed || 1),
    styleA: o.stylea ? JSON.parse(o.stylea) : undefined, styleB: o.styleb ? JSON.parse(o.styleb) : undefined };
  let next = 0, done = 0, W = 0, D = 0, L = 0, nodesA = 0, nodesB = 0, depA = 0, depB = 0, nA = 0, nB = 0, illegal = 0;
  const why = {}, t0 = Date.now(), pairs = new Map(), log = o.pgn ? fs.createWriteStream(o.pgn) : null;
  const quiet = !!o.quiet;
  function report(final) {
    const n = W + D + L; if (!n) return;
    const s = (W + D / 2) / n, v = (W * (1 - s) ** 2 + D * (0.5 - s) ** 2 + L * s ** 2) / n, se = Math.sqrt(v / n);
    const elo = x => x <= 0 ? -999 : x >= 1 ? 999 : -400 * Math.log10(1 / x - 1);
    const line = (final ? "RESULT " : "  ... ") + "A " + path.basename(o.a) + " vs B " + path.basename(o.b) + " | games " + n + "  +" + W + " =" + D + " -" + L +
      "  score " + (100 * s).toFixed(1) + "%  elo " + elo(s).toFixed(0) + " [" + elo(s - 1.96 * se).toFixed(0) + "," + elo(s + 1.96 * se).toFixed(0) + "]" +
      "  avgDepth A " + (depA / Math.max(1, nA)).toFixed(1) + " B " + (depB / Math.max(1, nB)).toFixed(1) +
      "  avgNodes A " + Math.round(nodesA / Math.max(1, nA)) + " B " + Math.round(nodesB / Math.max(1, nB)) + "  " + ((Date.now() - t0) / 1000).toFixed(0) + "s";
    console.log(line);
    if (final) {
      let ww = 0, wd2 = 0, wl = 0, dd = 0, dl = 0, ll = 0;
      for (const p of pairs.values()) if (p.length === 2) { const t = p[0] + p[1];
        if (t === 2) ww++; else if (t === 1) wd2++; else if (t === -1) dl++; else if (t === -2) ll++; else if (p[0] === 0) dd++; else wl++; }
      console.log("pairs (A view): WW " + ww + " WD " + wd2 + " WL " + wl + " DD " + dd + " DL " + dl + " LL " + ll + "   endings: " + JSON.stringify(why) + (illegal ? "   ILLEGAL MOVES: " + illegal : ""));
    }
  }
  let alive = threads;
  for (let t = 0; t < threads; t++) {
    const w = new Worker(__filename, { workerData: Object.assign({}, wd, { seed: wd.seed * 1000 + t }) });
    const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else { w.postMessage(null); } };
    w.on("message", m => {
      if (m.ready) { feed(); return; }
      const g = m.g; done++;
      if (g.r > 0) W++; else if (g.r < 0) L++; else D++;
      why[g.why.split(" ")[0]] = (why[g.why.split(" ")[0]] || 0) + 1;
      if (g.why.startsWith("ILLEGAL")) { illegal++; console.log("!! " + g.why); }
      nodesA += g.nodesA; nodesB += g.nodesB; depA += g.depA; depB += g.depB; nA += g.nA; nB += g.nB;
      const pid = m.id >> 1; if (!pairs.has(pid)) pairs.set(pid, []); pairs.get(pid).push(g.r);
      if (log) log.write(JSON.stringify({ id: m.id, fen: m.fen, aSide: m.aSide, r: g.r, why: g.why, moves: g.moves }) + "\n");
      if (!quiet && done % Math.max(10, Math.floor(games / 10)) === 0 && done < games) report(false);
      feed();
    });
    w.on("error", e => { console.error("worker error", e); process.exit(2); });
    w.on("exit", () => { if (--alive === 0) { report(true); if (log) log.end(); } });
  }
}
