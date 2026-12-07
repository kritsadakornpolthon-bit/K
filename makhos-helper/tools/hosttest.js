#!/usr/bin/env node
/* ทดสอบตัวรับคำสั่งของเอนจิน (engineHost) แบบเดียวกับที่หน้าเว็บใช้: node tools/hosttest.js engine.js
   ตรวจว่า: คิด/ตอบ/ตรวจตา/แนวเกม/ทบทวน ได้ผลครบ, คำสั่งหยุดมีผลเร็ว, งานที่ผู้ใช้รอไม่ถูกงานเบื้องหลังบัง */
const path = require("path");
const { loadEngine, startBoard, parseFen } = require("./load.js");
const file = process.argv[2] || path.join(__dirname, "..", "engine.js");
const E = loadEngine(file, { tb: path.join(__dirname, "baseline", "tb-v4.bin") });
const out = [], t0 = Date.now();
const host = E.engineHost(m => out.push(Object.assign({ at: Date.now() - t0 }, m)));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (pred, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const m = out.find(pred); if (m) return m; await sleep(5); } return null; };
let fails = 0;
const ok = (c, t) => { console.log((c ? "ok   " : "FAIL ") + t); if (!c) fails++; };
(async () => {
  const b = Array.from(startBoard());
  const mid = parseFen("w.ww.w...ww.bww....b.bb.....bbbb w");
  // 1) analyse: มี progress และ done, ตาที่ได้ถูกกติกา
  host({ cmd: "analyse", id: 1, board: b, side: 1, ms: 400, hist: [], slice: 50, margin: 26 });
  let d = await waitFor(m => m.type === "done" && m.id === 1, 3000);
  ok(!!d && d.moves.length === 7 && d.depth >= 6, "analyse → done (" + (d ? "depth " + d.depth + ", " + d.at + "ms" : "none") + ")");
  ok(out.some(m => m.type === "progress" && m.id === 1), "analyse → progress messages");
  ok(!!d && d.at <= 560, "analyse respects its time limit (" + (d && d.at) + "ms; budget 400, at most +30% after a score drop)");
  // 2) plan มาเร็ว (ใช้ตาที่คิดไว้แล้ว)
  let t = Date.now(); const after = Array.from(E.applyMove(Int8Array.from(b), d.moves[0], 1));
  host({ cmd: "plan", id: 7, board: after, side: -1, steps: 4, per: 150 });
  let p = await waitFor(m => m.type === "plan" && m.id === 7, 3000);
  ok(!!p && p.line.length >= 3, "plan → line of " + (p ? p.line.length : 0) + " moves in " + (Date.now() - t) + "ms");
  // 3) judge: ตาที่ดีที่สุดได้เกรดเท่ากัน, ตาที่แย่ได้คะแนนต่ำกว่า
  host({ cmd: "judge", id: 11, board: Array.from(mid.board), side: 1, mv: null, ms: 200, hist: [] });
  await sleep(10);
  const r = E.analyse(mid.board, 1, 300, []);
  const bestMv = r.moves[0].mv, worst = r.moves[r.moves.length - 1].mv;
  host({ cmd: "judge", id: 12, board: Array.from(mid.board), side: 1, mv: { path: worst.path, caps: worst.caps, n: worst.n }, ms: 300, hist: [] });
  let j = await waitFor(m => m.type === "judge" && m.id === 12, 4000);
  ok(!!j && j.res && j.res.playedSc <= j.res.bestSc, "judge → playedSc ≤ bestSc (" + (j && j.res ? j.res.playedSc + " vs " + j.res.bestSc : "none") + ")");
  ok(!out.some(m => m.type === "judge" && m.id === 11 && m.res), "older judge with same tag was dropped or returned null");
  host({ cmd: "judge", id: 13, board: Array.from(mid.board), side: 1, mv: { path: bestMv.path, caps: bestMv.caps, n: bestMv.n }, ms: 300, hist: [] });
  j = await waitFor(m => m.type === "judge" && m.id === 13, 4000);
  ok(!!j && j.res && j.res.bestSc - j.res.playedSc <= 15, "judge of the engine's own best move grades as best (drop " + (j && j.res ? j.res.bestSc - j.res.playedSc : "?") + ")");
  // 4) review ระหว่างทำงาน สั่ง analyse แทรกได้ทันที และ stop review ได้ผลเร็ว
  const items = []; for (let i = 0; i < 12; i++) items.push({ board: b, side: 1 });
  host({ cmd: "review", kind: "eval", id: 20, items, ms: 300 });
  await sleep(150);
  t = Date.now();
  host({ cmd: "analyse", id: 21, board: Array.from(mid.board), side: 1, ms: 300, hist: [], slice: 50 });
  d = await waitFor(m => m.type === "done" && m.id === 21, 3000);
  ok(!!d && Date.now() - t < 600, "analyse during a running review answers on time (" + (Date.now() - t) + "ms)");
  t = Date.now(); host({ cmd: "stop", what: "review" });
  const n0 = out.filter(m => m.type === "evalItem").length;
  await sleep(700);
  const n1 = out.filter(m => m.type === "evalItem").length;
  ok(n1 === n0, "stop review takes effect immediately (" + n0 + " items before, " + n1 + " after)");
  // 5) review เต็มรูป: ครบทุกรายการ แล้วจบ
  host({ cmd: "review", kind: "eval", id: 30, items: items.slice(0, 4), ms: 60 });
  const done = await waitFor(m => m.type === "reviewDone" && m.id === 30, 4000);
  ok(!!done && out.filter(m => m.type === "evalItem" && m.id === 30).length === 4, "review → 4 evalItem + reviewDone");
  // 6) reply (โหมดซ้อม) และ stop ระหว่าง ponder
  host({ cmd: "reply", id: 40, board: b, side: 1, level: { ms: 200, maxDepth: 5, temp: 30 }, hist: [] });
  const rp = await waitFor(m => m.type === "reply" && m.id === 40, 3000);
  ok(!!rp && rp.mv && rp.mv.path.length >= 2, "reply → move " + (rp && rp.mv ? rp.mv.path.join("-") : "none"));
  host({ cmd: "analyse", id: 50, board: b, side: 1, ms: 30000, hist: [], ponder: true, slice: 50 });
  await sleep(200); host({ cmd: "stop" });
  const cnt = out.length; await sleep(250);
  ok(out.length === cnt && !out.some(m => m.id === 50 && m.type === "done"), "stop cancels pondering");
  // 7) ตำแหน่งที่ไม่มีตาเดิน และตาบังคับ
  const empty = new Array(33).fill(0); empty[1] = 1;
  host({ cmd: "analyse", id: 60, board: empty, side: -1, ms: 200, hist: [] });
  d = await waitFor(m => m.type === "done" && m.id === 60, 2000);
  ok(!!d && d.moves.length === 0, "no legal move → done with empty list");
  // 8) คะแนนจริงของตาทางเลือก และบันทึกกับดัก (คำสั่งใหม่ของ v7)
  if (/cmd==="alts"/.test(require("fs").readFileSync(file, "utf8"))) {
    const pos = parseFen("w..wwwww....wb....b.....bb..b.bb w");
    host({ cmd: "analyse", id: 70, board: Array.from(pos.board), side: 1, ms: 500, hist: [], slice: 50 });
    d = await waitFor(m => m.type === "done" && m.id === 70, 4000);
    const mvs = d.moves.slice(1, 4).map(m => ({ path: m.path, caps: m.caps, n: m.n }));
    host({ cmd: "alts", id: 71, board: Array.from(pos.board), side: 1, hist: [], depth: d.depth, per: 200, moves: mvs });
    host({ cmd: "traps", id: 72, board: Array.from(pos.board), side: 1, mv: { path: d.moves[0].path, caps: d.moves[0].caps, n: d.moves[0].n }, sc: d.moves[0].sc, depth: d.depth, per: 150 });
    const ad = await waitFor(m => m.type === "altsDone" && m.id === 71, 6000);
    const alts = out.filter(m => m.type === "alt" && m.id === 71);
    ok(!!ad && alts.length === mvs.length && alts.every(a => typeof a.sc === "number" && a.sc <= d.moves[0].sc + 40), "alts → exact score for each of " + mvs.length + " alternatives (" + alts.map(a => a.sc).join(", ") + " vs best " + d.moves[0].sc + ")");
    const tr = await waitFor(m => m.type === "traps" && m.id === 72, 8000);
    ok(!!tr && tr.n > 1 && Array.isArray(tr.items) && tr.items.every(x => x.gain >= 90 && x.path.length >= 2), "traps → " + (tr ? tr.items.length + " losing replies of " + tr.n : "none"));
    // 9) ข้อความผิดรูปต้องได้คำตอบ ไม่ทำให้ตัวรับคำสั่งพัง
    host({ cmd: "reply", id: 80, board: null, side: 1 });
    host({ cmd: "traps", id: 81, board: b, side: 1, mv: null, sc: 0, depth: 8 });
    host({ cmd: "alts", id: 82, board: b, side: 1, hist: [], depth: 6, per: 60, moves: [{ path: [5, 9], caps: [], n: 0 }, null, { path: [6, 10], caps: [], n: 0 }] });
    const r80 = await waitFor(m => m.type === "reply" && m.id === 80, 1000), r81 = await waitFor(m => m.type === "traps" && m.id === 81, 1000);
    const r82 = await waitFor(m => m.type === "altsDone" && m.id === 82, 4000);
    ok(!!r80 && r80.mv === null && !!r81 && r81.items.length === 0, "malformed reply/traps messages are answered");
    ok(!!r82 && out.filter(m => m.type === "alt" && m.id === 82).length === 2, "one bad entry does not abort the rest of an alts batch");
    host({ cmd: "analyse", id: 83, board: b, side: 1, ms: 150, hist: [], slice: 50 });
    ok(!!(await waitFor(m => m.type === "done" && m.id === 83 && m.moves.length === 7, 3000)), "host still works after malformed messages");
  }
  console.log(fails ? "FAILED " + fails : "ALL OK");
  process.exit(fails ? 1 : 0);
})();
