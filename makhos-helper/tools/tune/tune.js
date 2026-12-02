#!/usr/bin/env node
/* จูนน้ำหนักฟังก์ชันประเมินแบบ Texel: ลด cross-entropy ของ sigmoid(eval/S) เทียบกับเป้า
   เป้า = lambda*ผลเกม + (1-lambda)*sigmoid(คะแนนค้นหา/S)
   ใช้: node tune.js [--files a,b] [--lambda 0.5] [--epochs 400] [--l2 2e-5] [--drop F1,F2] [--out weights.json] [--max N] [--quietonly] */
const fs = require("fs"), path = require("path");
const F = require("./feat.js");
const T = path.join(__dirname, "..", "..", "tools");
const { loadEngine, parseFen } = require(path.join(T, "load.js"));
const o = {}; { const a = process.argv.slice(2); for (let i = 0; i < a.length; i++) if (a[i].startsWith("--")) o[a[i].slice(2)] = (i + 1 < a.length && !a[i + 1].startsWith("--")) ? a[++i] : true; }
const files = (o.files || "data/g1.txt,data/g2.txt").split(",").map(f => path.resolve(__dirname, f));
const lambda = o.lambda !== undefined ? +o.lambda : 0.5, epochs = +(o.epochs || 400), l2 = o.l2 !== undefined ? +o.l2 : 2e-5;
const drop = new Set((o.drop || "").split(",").filter(Boolean));
const NFB = F.NF, USEPAT = !!o.pat, USETALL = !!o.tall, PATPH = !!o.patph, NPA = USEPAT ? 7 * F.NPAT : 0, NPT = USETALL ? F.NTW * F.NT : 0, NP = NPA + NPT;
const NF = NFB + NP * (PATPH ? 2 : 1), l2p = o.l2p !== undefined ? +o.l2p : 1e-6;
const BASE = loadEngine(path.join(T, "baseline", "engine-v4.js"));
const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";

/* 1) อ่านข้อมูล รวมตำแหน่งซ้ำ */
const pos = new Map();
let lines = 0;
for (const f of files) { if (!fs.existsSync(f)) continue;
  const txt = fs.readFileSync(f, "utf8").split("\n");
  for (const ln of txt) { if (!ln) continue; const p = ln.split(" "); if (p.length < 7) continue; lines++;
    if (o.quietonly && p[3] === "1") continue;
    const key = p[0] + " " + p[1]; let e = pos.get(key);
    if (!e) { e = { n: 0, r: 0, sc: 0, g: +p[4] }; pos.set(key, e); }
    e.n++; e.r += +p[6]; e.sc += Math.max(-1500, Math.min(1500, +p[2])); } }
let keys = Array.from(pos.keys());
if (o.max && keys.length > +o.max) keys = keys.slice(0, +o.max);
const n = keys.length;
console.log("lines " + lines + " unique " + pos.size + " used " + n + " " + el());

/* 2) ฟีเจอร์แบบ sparse */
let cap = n * 64, fi = new Uint32Array(cap), fv = new Float32Array(cap); const rs = new Int32Array(n + 1);
const yR = new Float32Array(n), scW = new Float32Array(n), base = new Float32Array(n), isVal = new Uint8Array(n);
const acc = new Float64Array(NFB); let nz = 0, skipped = 0;
for (let i = 0; i < n; i++) { const k = keys[i], e = pos.get(k), { board, side } = parseFen(k);
  acc.fill(0); F.features(board, side, acc);
  rs[i] = nz;
  if (nz + NFB + 64 > cap) { cap = Math.floor(cap * 1.5) + NFB + 8; const a = new Uint32Array(cap); a.set(fi); fi = a; const c = new Float32Array(cap); c.set(fv); fv = c; }
  for (let j = 0; j < NFB; j++) if (acc[j] !== 0) { fi[nz] = j; fv[nz] = acc[j]; nz++; }
  { let pl = USEPAT ? F.patterns(board) : []; if (USETALL) { const tl = F.tallPatterns(board); for (let j = 0; j < tl.length; j += 2) pl.push(NPA + tl[j], tl[j + 1]); }
    let N = 0; for (let s = 1; s <= 32; s++) if (board[s] !== 0) N++; const tm = N / 16;
    for (let j = 0; j < pl.length; j += 2) { if (PATPH) { fi[nz] = NFB + pl[j]; fv[nz] = pl[j + 1] * tm; nz++; fi[nz] = NFB + NP + pl[j]; fv[nz] = pl[j + 1] * (1 - tm); nz++; } else { fi[nz] = NFB + pl[j]; fv[nz] = pl[j + 1]; nz++; } } }
  yR[i] = e.r / e.n; scW[i] = side * e.sc / e.n; base[i] = BASE.evaluate(board); isVal[i] = (e.g % 10 === 0) ? 1 : 0; }
rs[n] = nz;
console.log("features " + NF + " nnz/pos " + (nz / n).toFixed(1) + " " + el());

/* 3) หา S ที่เข้ากับ eval เดิม (คงสเกลคะแนน: เบี้ย ~100) */
const sig = x => 1 / (1 + Math.exp(-x));
function ce(y, p) { p = Math.min(1 - 1e-9, Math.max(1e-9, p)); return -(y * Math.log(p) + (1 - y) * Math.log(1 - p)); }
function lossOf(evalArr, S, yArr, val) { let s = 0, c = 0; for (let i = 0; i < n; i++) if (isVal[i] === val) { s += ce(yArr[i], sig(evalArr[i] / S)); c++; } return s / Math.max(1, c); }
let S = +(o.S || 0);
if (!S) { let best = 1e9; for (let s = 60; s <= 600; s += 10) { const l = lossOf(base, s, yR, 0); if (l < best) { best = l; S = s; } } }
const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = lambda * yR[i] + (1 - lambda) * sig(scW[i] / S);
console.log("S " + S + "  baseline loss(result) train " + lossOf(base, S, yR, 0).toFixed(5) + " val " + lossOf(base, S, yR, 1).toFixed(5) +
  "  baseline loss(target) train " + lossOf(base, S, y, 0).toFixed(5) + " val " + lossOf(base, S, y, 1).toFixed(5) +
  "  search-score loss(result) val " + lossOf(scW, S, yR, 1).toFixed(5));

/* 4) Adam */
const w = new Float64Array(NF), prior = new Float64Array(NF), active = new Uint8Array(NF).fill(1);
for (let s = 1; s <= 28; s++) { const v = 100 + 10 * F.ROWOF[s]; w[F.IDX.MAN_MG + s - 1] = v; w[F.IDX.MAN_EG + s - 1] = v; }
for (let s = 1; s <= 32; s++) w[F.IDX.KING + s - 1] = 310;

prior.set(w);
for (let i = 0; i < NFB; i++) { const nm = F.NAMES[i].replace(/\[.*|_MG$|_EG$/g, ""); if (drop.has(nm) || drop.has(F.NAMES[i])) { active[i] = 0; w[i] = 0; prior[i] = 0; } }
const cnt = new Float64Array(NF); for (let k = 0; k < nz; k++) cnt[fi[k]]++;
const MINC = +(o.minc || 0); if (NP && MINC > 0) for (let j = NFB; j < NF; j++) if (cnt[j] < MINC) active[j] = 0;   // แพตเทิร์นที่เจอน้อยเกินไป: ไม่ให้มีน้ำหนัก (กันจำข้อมูล)
const m1 = new Float64Array(NF), m2 = new Float64Array(NF), g = new Float64Array(NF), ev = new Float32Array(n);
let nTrain = 0; for (let i = 0; i < n; i++) if (!isVal[i]) nTrain++;
function evalAll() { for (let i = 0; i < n; i++) { let e = 0; for (let k = rs[i], ke = rs[i + 1]; k < ke; k++) e += w[fi[k]] * fv[k]; ev[i] = e; } }
for (let ep = 1; ep <= epochs; ep++) {
  g.fill(0);
  for (let i = 0; i < n; i++) { if (isVal[i]) continue; let e = 0; const k0 = rs[i], k1 = rs[i + 1];
    for (let k = k0; k < k1; k++) e += w[fi[k]] * fv[k];
    const d = (sig(e / S) - y[i]) / S; for (let k = k0; k < k1; k++) g[fi[k]] += d * fv[k]; }
  const lr = ep < epochs * 0.5 ? 2 : ep < epochs * 0.8 ? 0.7 : 0.2;
  for (let j = 0; j < NF; j++) { if (!active[j]) continue; const gj = g[j] / nTrain + (j < NFB ? l2 : l2p) * (w[j] - prior[j]);
    m1[j] = 0.9 * m1[j] + 0.1 * gj; m2[j] = 0.999 * m2[j] + 0.001 * gj * gj;
    w[j] -= lr * (m1[j] / (1 - Math.pow(0.9, ep))) / (Math.sqrt(m2[j] / (1 - Math.pow(0.999, ep))) + 1e-9); }
  if (ep % 50 === 0 || ep === epochs) { evalAll(); console.log("ep " + ep + " loss(target) train " + lossOf(ev, S, y, 0).toFixed(5) + " val " + lossOf(ev, S, y, 1).toFixed(5) + "  loss(result) val " + lossOf(ev, S, yR, 1).toFixed(5) + " " + el()); }
}
/* 5) ผลลัพธ์ */
const out = { S, lambda, n, w: {}, cnt: {} };
if (NP) { const minc = +(o.minc || 0), CL = +(o.clampp || 127); let used = 0; const grab = (from, len) => { const a = []; for (let j = from; j < from + len; j++) { const v = cnt[j] >= minc ? Math.max(-CL, Math.min(CL, Math.round(w[j]))) : 0; a.push(v); if (v) used++; } return a; };
  out.pat = grab(NFB, NPA); out.patc = Array.from(cnt.slice(NFB, NFB + NPA)); if (NPT) out.tall = grab(NFB + NPA, NPT);
  if (PATPH) { out.patE = grab(NFB + NP, NPA); if (NPT) out.tallE = grab(NFB + NP + NPA, NPT); }
  console.log("pattern weights nonzero " + used + " of " + (NF - NFB)); }
for (let j = 0; j < NFB; j++) { out.w[F.NAMES[j]] = Math.round(w[j] * 100) / 100; out.cnt[F.NAMES[j]] = cnt[j]; }
fs.writeFileSync(path.resolve(__dirname, o.out || "weights.json"), JSON.stringify(out, null, 0));
const R = x => String(Math.round(x)).padStart(5);
const show = (nm) => { let s = nm.padEnd(8); for (let r = 6; r >= 0; r--) { s += "\n   r" + r + ":"; for (let c = 0; c < 8; c++) { let sq = 0; for (let t = 1; t <= 28; t++) if (F.ROWOF[t] === r && F.COLOF[t] === c) sq = t; s += sq ? R(w[F.IDX[nm] + sq - 1]) : "     "; } } console.log(s); };
show("MAN_MG"); show("MAN_EG");
{ let s = "KING"; for (let r = 7; r >= 0; r--) { s += "\n   r" + r + ":"; for (let c = 0; c < 8; c++) { let sq = 0; for (let t = 1; t <= 32; t++) if (F.ROWOF[t] === r && F.COLOF[t] === c) sq = t; s += sq ? R(w[F.IDX.KING + sq - 1]) : "     "; } } console.log(s); }
for (const nm of F.SC2) console.log(nm.padEnd(8) + " mg " + w[F.IDX[nm + "_MG"]].toFixed(1).padStart(7) + "  eg " + w[F.IDX[nm + "_EG"]].toFixed(1).padStart(7) + "   (n=" + cnt[F.IDX[nm + "_MG"]] + ")");
for (const nm of F.SC1) console.log(nm.padEnd(8) + "    " + w[F.IDX[nm]].toFixed(1).padStart(7) + "   (n=" + cnt[F.IDX[nm]] + ")");
