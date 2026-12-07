#!/usr/bin/env node
/* ตารางท้ายเกมแบบเต็ม: ทุกตำแหน่งที่หมากรวมไม่เกิน N ตัว (ค่าตั้งต้น 4) ทั้งเบี้ยและฮอส ภายใต้กติกาตั้งต้น
   มองจากฝ่ายที่กำลังจะเดินเสมอ (ถ้าฝ่ายบนเดิน หมุนกระดาน 180° ช่อง s -> 33-s แล้วสลับสี) เพราะเบี้ยเดินทางเดียว
   ค่า 1 ไบต์ต่อตำแหน่ง: 0 = เสมอ/ตำแหน่งที่เป็นไปไม่ได้, d+1 = จบเกมใน d ตาครึ่ง (d คี่ = ฝ่ายเดินชนะ, d คู่ = ฝ่ายเดินแพ้)
   ลำดับ: ลายเซ็น (เบี้ยเรา, ฮอสเรา, เบี้ยเขา, ฮอสเขา) เรียงตามจำนวนหมากรวม แล้วตาม wm,wk,bm,bk
   ดัชนีในลายเซ็น = ((อันดับเบี้ยเรา*C(32,wk)+อันดับฮอสเรา)*C(32,bm)+อันดับเบี้ยเขา)*C(32,bk)+อันดับฮอสเขา  (อันดับแบบ colex)
   ใช้: node tbgen2.js [N=4] [ไฟล์ออก=tb2.bin] */
const fs = require("fs"), path = require("path");
const MAXN = +(process.argv[2] || 4), OUT = process.argv[3] || path.join(__dirname, "tb2.bin");
const src = fs.readFileSync(path.join(__dirname, "engine.js"), "utf8");
const E = new Function(src + "\nreturn {genMoves,RULES,ROWOF};")();
const C = (n, k) => { if (k < 0 || k > n) return 0; let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); };
const BIN = []; for (let n = 0; n <= 32; n++) { BIN.push(new Int32Array(5)); for (let k = 0; k <= 4; k++) BIN[n][k] = C(n, k); }
/* ลายเซ็นทั้งหมด */
const SIGS = [], OFF = new Int32Array(256).fill(-1), SIZE = new Int32Array(256);
let total = 0;
for (let N = 2; N <= MAXN; N++) for (let wm = 0; wm <= N; wm++) for (let wk = 0; wm + wk <= N; wk++) for (let bm = 0; wm + wk + bm <= N; bm++) {
  const bk = N - wm - wk - bm; if (wm + wk === 0 || bm + bk === 0) continue;
  const key = ((wm * 4 + wk) * 4 + bm) * 4 + bk, size = BIN[32][wm] * BIN[32][wk] * BIN[32][bm] * BIN[32][bk];
  SIGS.push({ N, wm, wk, bm, bk, key, off: total, size }); OFF[key] = total; SIZE[key] = size; total += size;
}
console.log("signatures", SIGS.length, "entries", total);
const rank = (sq, k) => { let r = 0; for (let i = 0; i < k; i++) r += BIN[sq[i] - 1][i + 1]; return r; };          // sq เรียงน้อยไปมาก
function unrank(r, k, out) { for (let i = k; i >= 1; i--) { let s = i; while (s < 32 && BIN[s][i] <= r) s++; out[i - 1] = s; r -= BIN[s - 1][i]; } }
/* ดัชนีของกระดาน (ฝ่าย side กำลังจะเดิน) หลังหมุนให้ฝ่ายเดินเป็นฝ่ายล่าง ; -1 = ฝ่ายใดฝ่ายหนึ่งไม่มีหมาก */
const tm = [0, 0, 0, 0], tk = [0, 0, 0, 0], om = [0, 0, 0, 0], ok = [0, 0, 0, 0];
function indexOf(b, side) {
  let wm = 0, wk = 0, bm = 0, bk = 0;
  if (side === 1) { for (let s = 1; s <= 32; s++) { const p = b[s]; if (p === 1) tm[wm++] = s; else if (p === 2) tk[wk++] = s; else if (p === -1) om[bm++] = s; else if (p === -2) ok[bk++] = s; } }
  else { for (let s = 32; s >= 1; s--) { const p = b[s], t = 33 - s; if (p === -1) tm[wm++] = t; else if (p === -2) tk[wk++] = t; else if (p === 1) om[bm++] = t; else if (p === 2) ok[bk++] = t; } }
  if (wm + wk === 0 || bm + bk === 0) return -1;
  const off = OFF[((wm * 4 + wk) * 4 + bm) * 4 + bk];
  return off + ((rank(tm, wm) * BIN[32][wk] + rank(tk, wk)) * BIN[32][bm] + rank(om, bm)) * BIN[32][bk] + rank(ok, bk);
}
const DIST = new Int16Array(total).fill(-1), VALID = new Uint8Array(total);
const t0 = Date.now();
for (let N = 2; N <= MAXN; N++) {
  const sigs = SIGS.filter(s => s.N === N), g0 = sigs[0].off, g1 = sigs[sigs.length - 1].off + sigs[sigs.length - 1].size;
  /* 1) สร้างรายการตำแหน่งลูกของทุกตำแหน่งในกลุ่ม (CSR) ; WIN_NOW = เดินแล้วเขาหมดหมาก */
  const start = new Int32Array(g1 - g0 + 1); let ch = new Int32Array(1 << 22), nch = 0;
  const a = [0, 0, 0, 0], k2 = [0, 0, 0, 0], c = [0, 0, 0, 0], d = [0, 0, 0, 0], bd = new Int8Array(33);
  for (const S of sigs) {
    const nk = BIN[32][S.wk], nbm = BIN[32][S.bm], nbk = BIN[32][S.bk];
    for (let i = 0; i < S.size; i++) {
      const id = S.off + i; start[id - g0] = nch;
      let r = i; const ibk = r % nbk; r = (r - ibk) / nbk; const ibm = r % nbm; r = (r - ibm) / nbm; const iwk = r % nk, iwm = (r - iwk) / nk;
      unrank(iwm, S.wm, a); unrank(iwk, S.wk, k2); unrank(ibm, S.bm, c); unrank(ibk, S.bk, d);
      bd.fill(0); let okp = true;
      for (let j = 0; j < S.wm; j++) { if (a[j] > 28) okp = false; bd[a[j]] = 1; }                       // เบี้ยอยู่แถวสุดท้ายไม่ได้ (เป็นฮอสไปแล้ว)
      for (let j = 0; j < S.wk; j++) { if (bd[k2[j]]) okp = false; bd[k2[j]] = 2; }
      for (let j = 0; j < S.bm; j++) { if (bd[c[j]] || c[j] < 5) okp = false; bd[c[j]] = -1; }
      for (let j = 0; j < S.bk; j++) { if (bd[d[j]]) okp = false; bd[d[j]] = -2; }
      if (!okp) continue;
      VALID[id] = 1;
      for (const mv of E.genMoves(bd, 1)) {
        const src2 = mv.path[0], dst = mv.path[mv.path.length - 1], p = bd[src2];
        const saved = mv.caps.map(v => bd[v]);
        bd[src2] = 0; for (const v of mv.caps) bd[v] = 0; bd[dst] = (p === 1 && dst > 28) ? 2 : p;
        const ci = indexOf(bd, -1);
        if (nch + 1 > ch.length) { const n2 = new Int32Array(ch.length * 2); n2.set(ch); ch = n2; }
        ch[nch++] = ci;                                                                                   // -1 = เขาหมดหมาก (ชนะทันที)
        bd[dst] = 0; bd[src2] = p; mv.caps.forEach((v, j) => bd[v] = saved[j]);
      }
    }
  }
  start[g1 - g0] = nch;
  console.log("N", N, "positions", g1 - g0, "children", nch, ((Date.now() - t0) / 1000).toFixed(0) + "s");
  /* 2) ไล่ระยะ n = 0,1,2,... : ชนะใน n ถ้ามีลูกที่แพ้ใน n-1 ; แพ้ใน n ถ้าลูกทุกตัวชนะ และตัวที่ยืดได้นานสุดคือ n-1 */
  let unresolved = []; for (let id = g0; id < g1; id++) if (VALID[id]) unresolved.push(id);
  const nvalid = unresolved.length; let quiet = 0, maxSmall = 0;
  for (let i = 0; i < g0; i++) if (DIST[i] > maxSmall) maxSmall = DIST[i];
  for (let n = 0; n <= 2000; n++) {
    const next = []; let changed = 0; const done = [];
    for (const id of unresolved) {
      const s = start[id - g0], e = start[id - g0 + 1]; let res = false;
      if (n & 1) { for (let j = s; j < e; j++) { const cc = ch[j]; if (cc < 0) { if (n === 1) { res = true; break; } continue; } const dd = DIST[cc]; if (dd === n - 1) { res = true; break; } } }
      else if (e === s) res = (n === 0);
      else { let all = true, mx = -1; for (let j = s; j < e; j++) { const cc = ch[j]; if (cc < 0) { all = false; break; } const dd = DIST[cc]; if (dd < 0 || (dd & 1) === 0) { all = false; break; } if (dd > mx) mx = dd; } res = all && mx === n - 1; }
      if (res) { done.push(id); changed++; } else next.push(id);
    }
    for (const id of done) DIST[id] = n;            // เขียนหลังจบรอบ (ค่าที่ระยะ n ขึ้นกับระยะ n-1 เท่านั้น)
    unresolved = next;
    if (changed === 0) quiet++; else quiet = 0;
    if (n > maxSmall + 2 && quiet >= 2) break;
  }
  let mx = 0; for (let id = g0; id < g1; id++) if (DIST[id] > mx) mx = DIST[id];
  console.log("N", N, "solved: draws", unresolved.length, "of", nvalid, "longest", mx, "plies", ((Date.now() - t0) / 1000).toFixed(0) + "s");
}
const V = new Uint8Array(total); let capped = 0;
for (let i = 0; i < total; i++) { const dd = DIST[i]; if (dd < 0) continue; if (dd > 252) { capped++; V[i] = (dd & 1) ? 254 : 255; } else V[i] = dd + 1; }   // เกินเพดาน: เก็บแค่ว่าชนะ/แพ้ ให้คู่คี่ตรงกับการถอด (254 = ชนะ d=253, 255 = แพ้ d=254)
if (capped) console.log("distances capped:", capped);
for (const S of SIGS) { let w = 0, l = 0, dr = 0, mx = 0;
  for (let i = 0; i < S.size; i++) { if (!VALID[S.off + i]) continue; const v = V[S.off + i]; if (!v) dr++; else if ((v - 1) & 1) { w++; if (v - 1 > mx) mx = v - 1; } else l++; }
  console.log(`เบี้ย${S.wm} ฮอส${S.wk} ต่อ เบี้ย${S.bm} ฮอส${S.bk} (ฝ่ายเดิน): ชนะ ${w} เสมอ ${dr} แพ้ ${l} ชนะนานสุด ${mx} ตาครึ่ง`); }
fs.writeFileSync(OUT, Buffer.from(V));
console.log("wrote", OUT, total, "bytes", ((Date.now() - t0) / 1000).toFixed(0) + "s");
