/* นิยามฟีเจอร์ของฟังก์ชันประเมิน (ใช้ร่วมกันระหว่างตัวจูน tune.js และตัวตรวจ check.js)
   ฟีเจอร์ทุกตัวคิดจากมุม "ฝ่ายบวกเดินขึ้น" แล้วหักด้วยค่าของกระดานกลับด้าน-สลับสี => ประเมินสมมาตรโดยโครงสร้าง */
const SQ_RC = new Array(33), RC_SQ = new Int8Array(64), ROWOF = new Int8Array(33), COLOF = new Int8Array(33);
for (let n = 1; n <= 32; n++) { const row = (n - 1) >> 2, idx = (n - 1) % 4, col = row % 2 === 0 ? 6 - 2 * idx : 7 - 2 * idx;
  SQ_RC[n] = [row, col]; RC_SQ[row * 8 + col] = n; ROWOF[n] = row; COLOF[n] = col; }
const DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const NB = new Array(33), RAY = new Array(33);
for (let s = 1; s <= 32; s++) { NB[s] = [0, 0, 0, 0]; RAY[s] = [];
  for (let d = 0; d < 4; d++) { const a = []; let r = ROWOF[s] + DIRS[d][0], c = COLOF[s] + DIRS[d][1];
    while (r >= 0 && r < 8 && c >= 0 && c < 8) { a.push(RC_SQ[r * 8 + c]); r += DIRS[d][0]; c += DIRS[d][1]; }
    RAY[s][d] = a; NB[s][d] = a.length ? a[0] : 0; } }
const CONE = new Array(33);            // ช่องข้างหน้าในกรวย (ฝ่ายเดินขึ้น)
for (let s = 1; s <= 32; s++) { CONE[s] = [];
  for (let t = 1; t <= 32; t++) if (ROWOF[t] > ROWOF[s] && Math.abs(COLOF[t] - COLOF[s]) <= ROWOF[t] - ROWOF[s]) CONE[s].push(t); }

const NAMES = [];
const IDX = {};
function def(name, n) { IDX[name] = NAMES.length; for (let i = 0; i < (n || 1); i++) NAMES.push(n ? name + "[" + (i + 1) + "]" : name); }
def("MAN_MG", 28); def("MAN_EG", 28); def("KING", 32);
/* สเกลาร์: ชื่อที่ลงท้าย _MG/_EG ถูกถ่วงด้วยจำนวนหมากรวม N/16 และ (16-N)/16 */
const SC2 = ["SUPP", "HOLE", "PHAL", "MMOB", "MBLK", "RUN", "RUNA", "TEMPO", "OPPO", "THR1", "THR2", "KMOB", "SUPP2", "LONE", "GUARD2", "OPPOK"];
for (const n of SC2) { def(n + "_MG"); def(n + "_EG"); }
const SC1 = ["KPH", "KTRAP", "ONLYK", "ONLYKM", "DEADK", "TRADE", "SQZ", "KDIAG"];
for (const n of SC1) def(n);
const NF = NAMES.length;

function mirror(b) { const m = new Int8Array(33); for (let s = 1; s <= 32; s++) m[s] = -b[33 - s]; return m; }
function totalMob(b, side) { let n = 0;
  for (let s = 1; s <= 32; s++) { const p = b[s]; if (p * side <= 0) continue;
    if (p === 2 || p === -2) { for (let d = 0; d < 4; d++) { const ray = RAY[s][d]; for (let k = 0; k < ray.length; k++) { if (b[ray[k]] !== 0) break; n++; } } }
    else { const d0 = side === 1 ? 0 : 2; for (let d = d0; d < d0 + 2; d++) { const q = NB[s][d]; if (q && b[q] === 0) n++; } } }
  return n; }
/* หมากฝ่ายบวกที่ถูกฝ่ายลบกินได้ทันที (เบี้ยลบเดินลง กินไปข้างหน้าเท่านั้น, ฮอสบิน ลงหลังตัวที่กิน) */
function attacked(b) { const hit = new Set();
  for (let s = 1; s <= 32; s++) { const p = b[s]; if (p >= 0) continue;
    if (p === -1) { for (let d = 2; d < 4; d++) { const v = NB[s][d]; if (!v || b[v] <= 0) continue; const L = NB[v][d]; if (L && b[L] === 0) hit.add(v); } }
    else { for (let d = 0; d < 4; d++) { const ray = RAY[s][d]; let k = 0; while (k < ray.length && b[ray[k]] === 0) k++;
      if (k < ray.length - 1 && b[ray[k]] > 0 && b[ray[k + 1]] === 0) hit.add(ray[k]); } } }
  return hit.size; }
/* สะสมฟีเจอร์ของฝ่ายบวกบนกระดาน b ลง acc ด้วยเครื่องหมาย sg ; stm = 1 ถ้าฝ่ายบวกเป็นฝ่ายเดิน, 0 = ไม่รู้ */
function sideFeats(b, stm, sg, acc, N) {
  const tm = N / 16, te = 1 - tm, I = IDX;
  const add2 = (name, v) => { if (v) { acc[I[name + "_MG"]] += sg * v * tm; acc[I[name + "_EG"]] += sg * v * te; } };
  let ownMen = 0, ownK = 0, foeMen = 0, foeK = 0, rowSum = 0;
  let supp = 0, hole = 0, phal = 0, mmob = 0, mblk = 0, run = 0, runa = 0, kmob = 0, ktrap = 0, supp2 = 0, lone = 0, kdiag = 0;
  for (let s = 1; s <= 32; s++) { const p = b[s]; if (p === 0) continue;
    if (p === -1) { foeMen++; rowSum += ROWOF[s]; continue; }
    if (p === -2) { foeK++; continue; }
    if (p === 1) { ownMen++; rowSum += ROWOF[s];
      acc[I.MAN_MG + s - 1] += sg * tm; acc[I.MAN_EG + s - 1] += sg * te;
      let sp = 0, hl = 0;
      for (let d = 2; d < 4; d++) { const q = NB[s][d]; if (q) { if (b[q] > 0) sp++; else if (b[q] === 0) hl++; } }
      supp += sp; hole += hl; if (sp === 2) supp2++;
      if ((s - 1) % 4 !== 3 && b[s + 1] === 1) phal++;
      let cnt = 0; for (let d = 0; d < 2; d++) { const q = NB[s][d]; if (q && b[q] === 0) cnt++; }
      mmob += cnt; if (cnt === 0) mblk++;
      let free = true; for (const t of CONE[s]) if (b[t] < 0) { free = false; break; }
      if (free) { run++; runa += ROWOF[s] - 1; }
      /* เบี้ยโดดเดี่ยว: ไม่มีพวกในช่องทแยงติดกันทั้งสี่ */
      let fr = 0; for (let d = 0; d < 4; d++) { const q = NB[s][d]; if (q && b[q] > 0) fr++; }
      if (fr === 0) lone++;
    } else { ownK++; acc[I.KING + s - 1] += sg;
      let cnt = 0; for (let d = 0; d < 4; d++) { const ray = RAY[s][d]; for (let k = 0; k < ray.length; k++) { if (b[ray[k]] !== 0) break; cnt++; } }
      kmob += cnt; if (cnt === 0) ktrap++;
      if (ROWOF[s] === COLOF[s]) kdiag++; } }
  const own = ownMen + ownK, foe = foeMen + foeK;
  add2("SUPP", supp); add2("HOLE", hole); add2("PHAL", phal); add2("MMOB", mmob); add2("MBLK", mblk);
  add2("RUN", run); add2("RUNA", runa); add2("KMOB", kmob); add2("SUPP2", supp2); add2("LONE", lone);
  /* แถวหลังเฝ้าคู่: ช่อง 1+3 หรือ 2+4 (กันเข้าฮอสได้สองช่องติด) */
  let g2 = 0; if (foeMen > 0) { if (b[1] === 1 && b[3] === 1) g2++; if (b[2] === 1 && b[4] === 1) g2++; if (b[2] === 1 && b[3] === 1) g2++; }
  add2("GUARD2", g2);
  acc[I.KPH] += sg * ownK * tm; acc[I.KTRAP] += sg * ktrap; acc[I.KDIAG] += sg * kdiag * (foeK === 0 ? 1 : 0);
  if (ownK > 0 && foeK === 0) { acc[I.ONLYK] += sg; acc[I.ONLYKM] += sg * foeMen; }
  if (ownK > foeK && foe <= 3) acc[I.DEADK] += sg * (ownK - foeK);
  if (own > foe) acc[I.TRADE] += sg * (own - foe) * (12 - foe);
  const fm = totalMob(b, -1); if (fm <= 3) acc[I.SQZ] += sg * (4 - fm);
  if (stm !== 0) {
    if (stm === 1) { add2("TEMPO", 1); const a = attacked(b); if (a >= 1) add2("THR1", 1); if (a >= 2) add2("THR2", 1); }
    const par = (rowSum + foeMen + (stm === 1 ? 1 : 0)) & 1;
    if (par) add2(ownK + foeK === 0 ? "OPPO" : "OPPOK", 1);
  }
}
/* เวกเตอร์ฟีเจอร์เต็ม (มุมฝ่าย 1) ของตำแหน่ง (b, side) ; side = 0 คือไม่ใช้ข้อมูลฝ่ายเดิน */
function features(b, side, acc) {
  acc = acc || new Float64Array(NF); let N = 0; for (let s = 1; s <= 32; s++) if (b[s] !== 0) N++;
  sideFeats(b, side === 0 ? 0 : (side === 1 ? 1 : -1), 1, acc, N);
  sideFeats(mirror(b), side === 0 ? 0 : (side === -1 ? 1 : -1), -1, acc, N);
  return acc;
}
/* ---- แพตเทิร์นเบี้ยสองแถวติดกัน (8 ช่อง, ช่องละ ว่าง/เบี้ยเรา/เบี้ยเขา = 3^8 แบบ) x 7 คู่แถว ----
   สมมาตร: V[p][cfg] = -V[6-p][กลับลำดับ+สลับสี] จึงใช้ตัวแทนตัวเดียวต่อคู่ พร้อมเครื่องหมาย */
const P3 = [1, 3, 9, 27, 81, 243, 729, 2187], NPAT = 6561, PCAN = new Int32Array(7 * NPAT), PSGN = new Int8Array(7 * NPAT);
for (let p = 0; p < 7; p++) for (let c = 0; c < NPAT; c++) { let x = c, mc = 0;
  for (let i = 0; i < 8; i++) { const d = x % 3; x = (x - d) / 3; mc += (d === 0 ? 0 : 3 - d) * P3[7 - i]; }
  const id = p * NPAT + c, id2 = (6 - p) * NPAT + mc;
  if (c === 0 || id === id2) { PCAN[id] = -1; PSGN[id] = 0; } else if (id < id2) { PCAN[id] = id; PSGN[id] = 1; } else { PCAN[id] = id2; PSGN[id] = -1; } }
/* คืนรายการ [ดัชนีตัวแทน, เครื่องหมาย] ของแพตเทิร์นในตำแหน่งนี้ */
function patterns(b) { const out = [];
  for (let p = 0; p < 7; p++) { let c = 0; for (let i = 0; i < 8; i++) { const v = b[4 * p + 1 + i]; if (v === 1) c += P3[i]; else if (v === -1) c += 2 * P3[i]; }
    const id = p * NPAT + c; if (PCAN[id] >= 0) out.push(PCAN[id], PSGN[id]); }
  return out; }
/* ---- แพตเทิร์นแนวตั้ง: 3 แถวติดกัน x หน้าต่างกว้าง 2 ช่อง (6 ช่อง = 3^6 แบบ) มี 6 x 3 = 18 ตำแหน่ง เห็นแนวกิน (ตัวกิน-เหยื่อ-ช่องลง) ---- */
const NT = 729, NTW = 18, TCAN = new Int32Array(NTW * NT), TSGN = new Int8Array(NTW * NT);
for (let w = 0; w < NTW; w++) for (let c = 0; c < NT; c++) { let x = c, mc = 0;
  for (let i = 0; i < 6; i++) { const d = x % 3; x = (x - d) / 3; mc += (d === 0 ? 0 : 3 - d) * P3[5 - i]; }
  const r = Math.floor(w / 3), j = w % 3, id = w * NT + c, id2 = ((5 - r) * 3 + (2 - j)) * NT + mc;
  if (c === 0 || id === id2) { TCAN[id] = -1; TSGN[id] = 0; } else if (id < id2) { TCAN[id] = id; TSGN[id] = 1; } else { TCAN[id] = id2; TSGN[id] = -1; } }
const TSQ = [0, 1, 4, 5, 8, 9];
function tallPatterns(b) { const out = [];
  for (let w = 0; w < NTW; w++) { const r = Math.floor(w / 3), j = w % 3, s0 = 4 * r + 1 + j; let c = 0;
    for (let i = 0; i < 6; i++) { const v = b[s0 + TSQ[i]]; if (v === 1) c += P3[i]; else if (v === -1) c += 2 * P3[i]; }
    const id = w * NT + c; if (TCAN[id] >= 0) out.push(TCAN[id], TSGN[id]); }
  return out; }
module.exports = { NAMES, IDX, NF, SC1, SC2, features, mirror, ROWOF, COLOF, NB, RAY, patterns, NPAT, PCAN, PSGN, P3, tallPatterns, NT, NTW, TCAN, TSGN };
