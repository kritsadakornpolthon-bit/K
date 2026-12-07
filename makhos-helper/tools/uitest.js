#!/usr/bin/env node
/* ทดสอบหน้าเว็บจริงใน Chromium (Playwright): node tools/uitest.js [makhos-helper.html]
   เดินเกมผ่านหน้าจอเหมือนผู้ใช้: ให้คิด → เดินตาม → ใส่ตาคู่ต่อสู้ → คิดอัตโนมัติ → ย้อนกลับ → แก้กระดาน → ทบทวนเกม → เปิดใหม่แล้วข้อมูลยังอยู่ */
const path = require("path"), fs = require("fs");
const { chromium } = require("playwright");
const file = path.resolve(process.argv[2] || path.join(__dirname, "..", "makhos-helper.html"));
let fails = 0;
const ok = (c, t) => { console.log((c ? "ok   " : "FAIL ") + t); if (!c) fails++; };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => { if (m.type() === "error" && !/fonts\.g|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort());
  await page.goto("file://" + file);
  await page.waitForFunction(() => document.querySelectorAll("#board .cell.play").length === 32);
  ok(await page.locator("#board .cap.us").count() === 8 && await page.locator("#board .cap.them").count() === 8, "start position: 8 men each");
  await page.waitForFunction(() => /พร้อมใช้|ใช้ไม่ได้|ปิดอยู่/.test(document.getElementById("tbInfo").textContent), null, { timeout: 15000 });
  ok(/พร้อมใช้/.test(await page.locator("#tbInfo").textContent()), "tablebase loaded: " + (await page.locator("#tbInfo").textContent()));
  ok(await page.evaluate(() => !ENG.local), "engine runs in a Web Worker");
  ok(/สมดุล: แรงที่สุด/.test(await page.locator("#styleHint").textContent()), "style hint explains which style is strongest");
  await page.click('#segStyle button[data-v="press"]');
  ok(/กดดัน/.test(await page.locator("#styleHint").textContent()), "style hint follows the selected style");
  await page.click('#segStyle button[data-v="bal"]');

  const think = async (label) => {
    const t0 = Date.now();
    await page.waitForFunction(() => { const g = document.getElementById("btnGo"); return g.classList.contains("apply") && !/ยังคิดต่ออยู่/.test(g.textContent) && document.querySelector("#result .headline") && !document.getElementById("result").dataset.live; }, null, { timeout: 20000 });
    const mv = (await page.locator("#result .headline").first().textContent()).trim();
    ok(/^\d+[-×]\d+/.test(mv), label + " → " + mv + " (" + (Date.now() - t0) + "ms)");
    return mv;
  };
  // 1) ให้คิดตาแรก แล้วเดินตาม
  await page.click("#btnGo");
  const m1 = await think("first analysis");
  await page.waitForFunction(() => { const p = document.getElementById("planLine"); return !p || !p.classList.contains("wait"); }, null, { timeout: 10000 });
  ok(await page.locator("#planLine span").count() >= 2, "plan line shown: " + (await page.locator("#planLine").textContent().catch(() => "")));
  await page.click("#btnGo");                                  // เดินตามนี้
  await page.waitForFunction(() => document.querySelector('#segTurn button[data-v="them"]').getAttribute("aria-pressed") === "true");
  ok(true, "applied our move, turn passed to the opponent");
  // 2) ใส่ตาคู่ต่อสู้ด้วยการแตะ: เลือกตาแรกที่ถูกกติกา
  const oppMove = await page.evaluate(() => { const m = genMoves(board, toMove())[0]; return [m.path[0], m.path[m.path.length - 1]]; });
  await page.click('#board .cell[data-sq="' + oppMove[0] + '"]');
  ok(await page.locator("#board .cell.dest").count() >= 1, "tapping an opponent man shows destinations");
  await page.click('#board .cell[data-sq="' + oppMove[1] + '"]');
  await think("auto analysis after opponent's move");
  ok(await page.locator("#result .notes li").count() >= 1, "explanatory notes shown");
  // 3) เดินต่ออีกหลายตา (เราเดินตามเครื่อง เขาเดินตาแรกที่ถูกกติกา) เพื่อให้มีเกมไว้ทบทวน
  for (let i = 0; i < 5; i++) {
    await page.click("#btnGo");
    await page.waitForFunction(() => !turnIsUs || genMoves(board, toMove()).length === 0);
    const over = await page.evaluate(() => genMoves(board, toMove()).length === 0);
    if (over) break;
    const om = await page.evaluate(() => { const L = genMoves(board, toMove()); const m = L[Math.floor(L.length / 2)]; doMove(m, toMove()); return m.path.join("-"); });
    if (await page.evaluate(() => genMoves(board, toMove()).length === 0)) break;
    await think("move " + (i + 2) + " after opponent " + om);
  }
  const moveNo = await page.evaluate(() => moveNo);
  ok(moveNo >= 6, "played " + moveNo + " plies through the UI");
  // 4) ย้อนกลับ
  await page.click("#btnUndo");
  ok(await page.evaluate(() => moveNo) === moveNo - 1, "undo takes back one ply");
  // 5) เปิดใหม่ เกมยังอยู่
  const snap = await page.evaluate(() => Array.from(board).join(","));
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll("#board .cell.play").length === 32);
  ok(await page.evaluate(() => Array.from(board).join(",")) === snap, "game restored after reload");
  // 6) ทบทวนเกม
  await page.click("#btnReview");
  await page.waitForFunction(() => /ทบทวนเกม/.test(document.getElementById("result").textContent), null, { timeout: 5000 });
  const tR = Date.now();
  await page.waitForFunction(() => review && review.done, null, { timeout: 120000 });
  ok(true, "review finished in " + ((Date.now() - tR) / 1000).toFixed(1) + "s: " + (await page.locator("#result .sub").last().textContent()).trim());
  ok(await page.locator("#result .evgraph svg").count() === 1, "advantage graph drawn");
  const rows = page.locator("#result .revrow[data-i]");
  if (await rows.count()) { await page.evaluate(() => document.querySelector("#result details.allmoves").open = true); await rows.first().click();
    ok(!(await page.locator("#viewBar").isHidden()), "viewing a reviewed position"); await page.click("#btnViewBack"); ok(await page.locator("#viewBar").isHidden(), "back to the current game"); }
  // 7) ระหว่างทบทวน สั่งคิดตาเดินแทรก ต้องตอบได้ทันที (ไม่รอคิวทบทวน)
  await page.click("#btnReview");
  await page.waitForTimeout(300);
  const tA = Date.now();
  await page.evaluate(() => runAnalysis());
  await page.waitForFunction(() => document.getElementById("btnGo").classList.contains("apply"), null, { timeout: 20000 });
  ok(Date.now() - tA < 1500, "analysis requested during a review shows a first move in " + (Date.now() - tA) + "ms");
  await think("analysis during review completes");
  // 8) แก้กระดาน: ล้าง วางฮอส แล้วคิด (ท้ายเกมจากตาราง)
  await page.click('#segMode button[data-v="edit"]');
  await page.click("#btnClear");
  const put = async (brush, sq) => { await page.click('#brushes button[data-v="' + brush + '"]'); await page.click('#board .cell[data-sq="' + sq + '"]'); };
  await put(2, 14); await put(2, 19); await put(-2, 32);
  await page.click('#segMode button[data-v="play"]');
  await page.click('#segTurn button[data-v="us"]');
  await page.click("#btnGo");
  await think("2 kings vs 1 king");
  const txt = await page.locator("#result").textContent();
  ok(/ชนะ/.test(txt), "endgame verdict mentions a win: " + txt.replace(/\s+/g, " ").slice(0, 110));
  // 8b) ท้ายเกมที่มีเบี้ย: ตารางแบบเต็มต้องยืนยันผลได้ (เบี้ย 2 ต่อ เบี้ย 1)
  await page.click('#segMode button[data-v="edit"]');
  await page.click("#btnClear");
  await put(1, 10); await put(1, 11); await put(-1, 27);
  await page.click('#segMode button[data-v="play"]');
  await page.click('#segTurn button[data-v="us"]');
  await page.click("#btnGo");
  await think("2 men vs 1 man");
  const txt2 = (await page.locator("#result").textContent()).replace(/\s+/g, " ");
  ok(/ตารางท้ายเกมยืนยันผล/.test(txt2), "men endgame answered from the full tablebase: " + txt2.slice(0, 90));
  // 8c) ระดับความคิดสูงสุด (ขุนศึก) เลือกได้และจำค่าไว้
  await page.evaluate(() => { const r = document.getElementById("rLevel"); r.value = "4"; r.dispatchEvent(new Event("input")); });
  ok(/ขุนศึก/.test(await page.locator("#lvLabel").textContent()), "top thinking level selectable: " + (await page.locator("#lvLabel").textContent()));
  await page.evaluate(() => { const r = document.getElementById("rLevel"); r.value = "2"; r.dispatchEvent(new Event("input")); });
  // 8d) ทางเลือกอื่นต้องแสดงคะแนนจริง: ตาที่เสียหมากเมื่อคิดลึก ต้องไม่ถูกเรียกว่าปลอดภัย/ได้เปรียบ
  const setPos = async (f, us) => page.evaluate(([f, us]) => { board = new Int8Array(33); for (let i = 0; i < 32; i++) board[i + 1] = ({ ".": 0, w: 1, W: 2, b: -1, B: -2 })[f[i]];
    turnIsUs = us; history = []; gameKeys = []; moveNo = 20; clearAnalysis(); syncTurn(); render(); }, [f, us]);
  await setPos("..w..ww..w....w.b..w...b.bb.b..b", true);
  await page.click("#btnGo");
  await think("position with losing alternatives");
  await page.waitForFunction(() => { const r = [...document.querySelectorAll("#result .altrow .sc")]; return r.length > 0 && r.every(x => !/กำลังตรวจ/.test(x.textContent)); }, null, { timeout: 15000 });
  const altTxt = await page.evaluate(() => [...document.querySelectorAll("#result .altrow")].map(r => r.innerText.replace(/\s+/g, " ")));
  const bad = altTxt.filter(t => /^(15-18|6-9)\b/.test(t));
  ok(bad.length > 0 && bad.every(t => /เสียเปรียบ|แย่กว่าตาแรก/.test(t) && !/ปลอดภัย/.test(t)), "losing alternatives are no longer labelled safe: " + altTxt.join(" | "));
  // 8e) บันทึกกับดัก: บอกว่าตาตอบไหนของเขาทำให้เสียหมาก
  await setPos("w..wwwww....wb....b.....bb..b.bb", true);
  await page.click("#btnGo");
  await think("position with traps");
  await page.waitForSelector("#result .trapnote", { timeout: 20000 });
  ok(true, "trap note shown: " + (await page.locator("#result .trapnote").textContent()));
  // 8f) เสมอแน่นอนจากตาราง ต้องเรียกว่าเสมอ ไม่ใช่ได้เปรียบ และไม่ทิ้งฮอส
  await setPos("......B........B.....W..........", true);
  await page.click("#btnGo");
  await think("certain draw while behind");
  const dsub = (await page.locator("#result .sub").first().textContent()).trim();
  ok(/เสมอ/.test(dsub) && !/ได้เปรียบ|เสียเปรียบ/.test(dsub), "table draw is called a draw: " + dsub);
  // 9) ตั้งต้นใหม่ + กลับด้านกระดาน + สลับฝั่ง
  await page.click("#btnNew");
  ok(await page.evaluate(() => isStartBoard() && moveNo === 0), "new game resets the board");
  await page.click("#btnFlip"); await page.click('#segSide button[data-v="high"]');
  ok(await page.evaluate(() => !usIsLow && US() === -1), "switching sides works");
  await page.click('#segSide button[data-v="low"]');
  // 10) มือถือแนวนอน: กระดานอยู่ซ้าย คำแนะนำอยู่ขวา เห็นได้โดยไม่ต้องเลื่อน และแตะเดินหมากได้
  await page.setViewportSize({ width: 844, height: 390 });
  await page.click("#btnNew");
  await page.evaluate(() => window.scrollTo(0, 0));
  const geo = async () => page.evaluate(() => { const r = e => document.querySelector(e).getBoundingClientRect(); const b = r(".boardbox"), g = r("#btnGo"), t = r("#turnField");
    return { bl: b.left, bt: b.top, bb: b.bottom, bw: b.width, gl: g.left, gt: g.top, gb: g.bottom, tl: t.left, ih: innerHeight, sw: document.documentElement.scrollWidth, iw: innerWidth }; });
  let g = await geo();
  ok(g.bt >= 0 && g.bb <= g.ih && g.bw > 300, "landscape: whole board visible at the left (" + Math.round(g.bw) + "px of " + g.ih + "px height)");
  ok(g.gl > g.bl + g.bw && g.tl > g.bl + g.bw && g.gt >= 0 && g.gb <= g.ih, "landscape: turn selector and action button sit to the right, visible without scrolling");
  ok(g.sw <= g.iw, "landscape: no horizontal scrolling");
  await page.click("#btnGo");
  await think("landscape analysis");
  const rr = await page.evaluate(() => { const r = document.querySelector("#result .headline").getBoundingClientRect(); return { top: r.top, bottom: r.bottom, ih: innerHeight }; });
  ok(rr.top >= 0 && rr.bottom <= rr.ih, "landscape: suggested move visible without scrolling");
  await page.evaluate(() => window.scrollTo(0, 600));
  g = await geo();
  ok(g.bt >= 0 && g.bb <= g.ih, "landscape: board stays in place while the right side scrolls");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click("#btnGo");
  await page.waitForFunction(() => !turnIsUs);
  const om2 = await page.evaluate(() => { const m = genMoves(board, toMove())[0]; return [m.path[0], m.path[m.path.length - 1]]; });
  await page.click('#board .cell[data-sq="' + om2[0] + '"]'); await page.click('#board .cell[data-sq="' + om2[1] + '"]');
  ok(await page.evaluate(() => turnIsUs && moveNo === 2), "landscape: tapping pieces on the fixed board makes moves");
  await page.setViewportSize({ width: 390, height: 844 });
  ok(await page.evaluate(() => getComputedStyle(document.querySelector(".boardbox")).position) === "relative", "portrait layout restored after rotating back");
  ok(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
  await page.screenshot({ path: path.join(__dirname, "..", "work", "uitest.png"), fullPage: true }).catch(() => {});
  await browser.close();
  console.log(fails ? "FAILED " + fails : "ALL OK");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
