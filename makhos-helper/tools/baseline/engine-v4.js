/* ===== Makhos engine v4 : ใช้ได้ทั้งในหน้าเว็บและใน Web Worker ===== */
/* geometry */
const SQ_RC=new Array(33), RC_SQ=new Int8Array(64);
for(let n=1;n<=32;n++){const row=(n-1)>>2,idx=(n-1)%4;
  const col=row%2===0?6-2*idx:7-2*idx; SQ_RC[n]=[row,col]; RC_SQ[row*8+col]=n;}
const ROWOF=new Int8Array(33), COLOF=new Int8Array(33);
for(let n=1;n<=32;n++){ROWOF[n]=SQ_RC[n][0];COLOF[n]=SQ_RC[n][1];}
const DIRS=[[1,1],[1,-1],[-1,1],[-1,-1]], ALL4=[0,1,2,3];
const RAY=new Array(33), RF=new Int8Array(33*32), RL=new Int8Array(33*4);
for(let s=1;s<=32;s++){RAY[s]=[];const[r0,c0]=SQ_RC[s];
  for(let d=0;d<4;d++){const a=[];let r=r0+DIRS[d][0],c=c0+DIRS[d][1];
    while(r>=0&&r<8&&c>=0&&c<8){a.push(RC_SQ[r*8+c]);r+=DIRS[d][0];c+=DIRS[d][1];}
    RAY[s][d]=a;RL[s*4+d]=a.length;for(let k=0;k<a.length;k++)RF[(s*4+d)*8+k]=a[k];}}
const FWD={1:[0,1],"-1":[2,3]};
const bit=s=>1<<(s-1);
const sideOf=p=>p>0?1:(p<0?-1:0);
const isKing=p=>p===2||p===-2;
const EMPTYA=[];
const TUNE={lmrMinDepth:3,lmrMinIdx:3,stopFrac:0.6,stableNeed:4,gapNeed:150,threatExt:1};
/* removeImmediately: หมากที่ถูกกินหายจากกระดานทันทีระหว่างกินต่อ (กติกาหมากฮอสไทย) ฮอสจึงกินย้อนทางผ่านช่องที่เพิ่งว่างได้ */
const RULES={menCaptureBackward:false,flyingKing:true,kingLandsBehind:true,
             maxCaptureForced:false,removeImmediately:true,contempt:110,noProgressPlies:50};
const CONE=[new Int32Array(33),new Int32Array(33)];
for(let s=1;s<=32;s++){const r=ROWOF[s],c=COLOF[s];let m1=0,m2=0;
  for(let t=1;t<=32;t++){const r2=ROWOF[t],c2=COLOF[t];
    if(r2>r&&Math.abs(c2-c)<=(r2-r))m1|=bit(t);
    if(r2<r&&Math.abs(c2-c)<=(r-r2))m2|=bit(t);}
  CONE[0][s]=m1;CONE[1][s]=m2;}

/* ---- Zobrist แบบค่าคงที่ (ความจำข้ามเกมใช้ได้หลังเปิดหน้าใหม่) ---- */
let ZS=0x2545F491;
function rnd32(){ZS^=ZS<<13;ZS^=ZS>>>17;ZS^=ZS<<5;return ZS|0}
const ZLO=new Int32Array(4*33), ZHI=new Int32Array(4*33);
for(let i=0;i<4*33;i++){ZLO[i]=rnd32();ZHI[i]=rnd32();}
const ZSL=rnd32(),ZSH=rnd32();
let hLo=0,hHi=0;
function xorP(p,s){const i=(p>0?p-1:1-p)*33+s;hLo^=ZLO[i];hHi^=ZHI[i]}
function setHash(b,side){hLo=0;hHi=0;
  for(let s=1;s<=32;s++){const p=b[s];if(p!==0)xorP(p,s);}
  if(side<0){hLo^=ZSL;hHi^=ZSH;}}
function hashOf(b,side){setHash(b,side);return hLo}
/* บิตบอร์ดตำแหน่งหมากแต่ละฝ่าย อัปเดตทีละตา ให้วนเฉพาะช่องที่มีหมาก */
let OW=0,OB=0;
function setOcc(b){OW=0;OB=0;for(let s=1;s<=32;s++){const p=b[s];if(p>0)OW|=1<<(s-1);else if(p<0)OB|=1<<(s-1);}}

/* ---- ตัวสร้างตาเดินแบบมีเส้นทาง (ใช้กับหน้าจอและราก) ---- */
const PB=new Int8Array(26), CB=new Int8Array(26);
function capDirs(p,side){if(isKing(p)||RULES.menCaptureBackward)return ALL4;
  return side===1?[0,1]:[2,3]}
function capDFS(b,sq,piece,side,mask,plen,clen,out){
  let ext=false; const dirs=capDirs(piece,side), king=isKing(piece);
  const rem=RULES.removeImmediately, blk=rem?0:mask;   // เอาออกทันที: ช่องที่กินแล้วว่างจริง ไม่ขวางทาง
  for(let di=0;di<dirs.length;di++){
    const ray=RAY[sq][dirs[di]];
    if(king&&RULES.flyingKing){
      let k=0; while(k<ray.length&&b[ray[k]]===0&&!(blk&bit(ray[k])))k++;
      if(k>=ray.length)continue;
      const v=ray[k];
      if((blk&bit(v))||sideOf(b[v])!==-side)continue;
      if(k+1>=ray.length)continue;
      const first=ray[k+1];
      if(b[first]!==0||(blk&bit(first)))continue;
      let last=k+1;
      if(!RULES.kingLandsBehind){let j=k+2;
        while(j<ray.length&&b[ray[j]]===0&&!(blk&bit(ray[j]))){last=j;j++}}
      const cv=b[v]; if(rem)b[v]=0;
      for(let li=k+1;li<=last;li++){
        ext=true; const L=ray[li];
        PB[plen]=L; CB[clen]=v;
        capDFS(b,L,piece,side,mask|bit(v),plen+1,clen+1,out);
      }
      b[v]=cv;
    }else{
      if(ray.length<2)continue;
      const v=ray[0],L=ray[1];
      if((blk&bit(v))||sideOf(b[v])!==-side)continue;
      if(b[L]!==0||(blk&bit(L)))continue;
      ext=true; PB[plen]=L; CB[clen]=v;
      const cv=b[v]; if(rem)b[v]=0;
      capDFS(b,L,piece,side,mask|bit(v),plen+1,clen+1,out);
      b[v]=cv;
    }
  }
  if(!ext&&plen>1){
    const path=new Array(plen),caps=new Array(clen);
    for(let i=0;i<plen;i++)path[i]=PB[i];
    for(let i=0;i<clen;i++)caps[i]=CB[i];
    out.push({path,caps,n:clen,mask,s:0});
  }
}
function genCaptures(b,side){
  const out=[];
  for(let s=1;s<=32;s++){const p=b[s];if(p===0||sideOf(p)!==side)continue;
    b[s]=0;PB[0]=s;capDFS(b,s,p,side,0,1,0,out);b[s]=p;}
  if(out.length>1&&RULES.maxCaptureForced){let best=0;
    for(let i=0;i<out.length;i++)if(out[i].n>best)best=out[i].n;
    return out.filter(m=>m.n===best);}
  return out;
}
function genQuiet(b,side){
  const out=[];
  for(let s=1;s<=32;s++){const p=b[s];if(p===0||sideOf(p)!==side)continue;
    const king=isKing(p),dirs=king?ALL4:FWD[side];
    for(let di=0;di<dirs.length;di++){const ray=RAY[s][dirs[di]];
      for(let k=0;k<ray.length;k++){if(b[ray[k]]!==0)break;
        out.push({path:[s,ray[k]],caps:EMPTYA,n:0,mask:0,s:0});
        if(!king||!RULES.flyingKing)break;}}}
  return out;
}
function genMoves(b,side){const c=genCaptures(b,side);return c.length?c:genQuiet(b,side)}
function mobility(b,side){let n=0;
  for(let s=1;s<=32;s++){const p=b[s];if(p===0||sideOf(p)!==side)continue;
    const king=isKing(p),dirs=king?ALL4:FWD[side];
    for(let di=0;di<dirs.length;di++){const ray=RAY[s][dirs[di]];
      for(let k=0;k<ray.length;k++){if(b[ray[k]]!==0)break;n++;if(!king)break}}}
  return n}

/* ---- ตัวสร้างตาเดินแบบเร็ว ไม่จองหน่วยความจำ (ใช้ในการค้นหา) ---- */
const MAXPLY=128, MAXM=128;
const M_SRC=new Int8Array(MAXPLY*MAXM), M_DST=new Int8Array(MAXPLY*MAXM),
      M_N=new Int8Array(MAXPLY*MAXM), M_CAP=new Int32Array(MAXPLY*MAXM), M_SC=new Int32Array(MAXPLY*MAXM);
let gBase=0,gCnt=0,gSrc=0,gSide=0,gKing=false,gD0=0,gD1=0,G_CAP=false;
function capF(b,sq,mask,n){
  let ext=false;
  const rem=RULES.removeImmediately,blk=rem?0:mask;
  for(let d=gD0;d<gD1;d++){
    const ri=sq*4+d,len=RL[ri],off=ri*8;
    if(gKing&&RULES.flyingKing){
      let k=0,v=0;
      for(;k<len;k++){v=RF[off+k];if(b[v]!==0||(blk&(1<<(v-1)))!==0)break;}
      if(k>=len-1)continue;
      if((blk&(1<<(v-1)))!==0||b[v]*gSide>=0)continue;
      const f=RF[off+k+1];
      if(b[f]!==0||(blk&(1<<(f-1)))!==0)continue;
      const nm=mask|(1<<(v-1)),cv=b[v];
      if(rem)b[v]=0;
      ext=true; capF(b,f,nm,n+1);
      if(!RULES.kingLandsBehind)
        for(let j=k+2;j<len;j++){const q=RF[off+j];if(b[q]!==0||(blk&(1<<(q-1)))!==0)break;capF(b,q,nm,n+1);}
      b[v]=cv;
    }else{
      if(len<2)continue;
      const v=RF[off],L=RF[off+1];
      if(b[v]*gSide>=0||(blk&(1<<(v-1)))!==0)continue;
      if(b[L]!==0||(blk&(1<<(L-1)))!==0)continue;
      const cv=b[v];if(rem)b[v]=0;
      ext=true; capF(b,L,mask|(1<<(v-1)),n+1);
      b[v]=cv;
    }
  }
  if(!ext&&n>0){
    const end=gBase+gCnt;
    for(let i=gBase;i<end;i++)if(M_CAP[i]===mask&&M_DST[i]===sq&&M_SRC[i]===gSrc)return;
    if(gCnt>=MAXM)return;
    M_SRC[end]=gSrc;M_DST[end]=sq;M_CAP[end]=mask;M_N[end]=n;gCnt++;
  }
}
function genF(b,side,ply){
  gBase=ply*MAXM;gCnt=0;gSide=side;
  const back=RULES.menCaptureBackward,fly=RULES.flyingKing;
  const own=side===1?OW:OB;
  let m=own;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;
    const p=b[s];gSrc=s;gKing=(p===2||p===-2);
    if(gKing||back){gD0=0;gD1=4}else if(side===1){gD0=0;gD1=2}else{gD0=2;gD1=4}
    if(!gKing||!fly){let any=false;
      for(let d=gD0;d<gD1;d++){const ri=s*4+d;
        if(RL[ri]>=2&&b[RF[ri*8]]*side<0&&b[RF[ri*8+1]]===0){any=true;break}}
      if(!any)continue;}
    b[s]=0;capF(b,s,0,0);b[s]=p;}
  if(gCnt>0){
    if(RULES.maxCaptureForced&&gCnt>1){let best=0;
      for(let i=gBase;i<gBase+gCnt;i++)if(M_N[i]>best)best=M_N[i];
      let w=gBase;
      for(let i=gBase;i<gBase+gCnt;i++)if(M_N[i]===best){
        M_SRC[w]=M_SRC[i];M_DST[w]=M_DST[i];M_CAP[w]=M_CAP[i];M_N[w]=M_N[i];w++;}
      gCnt=w-gBase;}
    G_CAP=true;return gCnt;}
  G_CAP=false;
  m=own;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;
    const p=b[s],king=(p===2||p===-2);
    const d0=king?0:(side===1?0:2),d1=king?4:(side===1?2:4);
    for(let d=d0;d<d1;d++){const ri=s*4+d,len=RL[ri],off=ri*8;
      for(let k=0;k<len;k++){const q=RF[off+k];if(b[q]!==0)break;
        if(gCnt<MAXM){const i=gBase+gCnt++;M_SRC[i]=s;M_DST[i]=q;M_N[i]=0;M_CAP[i]=0;}
        if(!king||!fly)break;}}}
  return gCnt;
}
function hasCap(b,side){
  const back=RULES.menCaptureBackward,fly=RULES.flyingKing;
  let mm=side===1?OW:OB;
  while(mm!==0){const low=mm&-mm,s=32-Math.clz32(low);mm^=low;const p=b[s];
    const king=(p===2||p===-2);
    const d0=(king||back)?0:(side===1?0:2),d1=(king||back)?4:(side===1?2:4);
    for(let d=d0;d<d1;d++){const ri=s*4+d,len=RL[ri],off=ri*8;
      if(king&&fly){let k=0;while(k<len&&b[RF[off+k]]===0)k++;
        if(k<len-1&&b[RF[off+k]]*side<0&&b[RF[off+k+1]]===0)return true;}
      else if(len>=2&&b[RF[off]]*side<0&&b[RF[off+1]]===0)return true;}}
  return false;
}

/* ---- make / unmake ด้วยมาสก์ตัวที่ถูกกิน ---- */
const U_P=new Int8Array(MAXPLY),U_NP=new Int8Array(MAXPLY),U_CP=new Int8Array(MAXPLY*16);
function makeM(b,src,dst,mask,ply){
  const p=b[src];b[src]=0;xorP(p,src);
  if(p>0){OW=(OW&~(1<<(src-1)))|(1<<(dst-1));OB&=~mask}else{OB=(OB&~(1<<(src-1)))|(1<<(dst-1));OW&=~mask}
  let m=mask,k=ply*16;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low),cp=b[s];U_CP[k++]=cp;b[s]=0;xorP(cp,s);m^=low;}
  let np=p;
  if((p===1&&ROWOF[dst]===7)||(p===-1&&ROWOF[dst]===0))np=p*2;
  b[dst]=np;xorP(np,dst);hLo^=ZSL;hHi^=ZSH;
  U_P[ply]=p;U_NP[ply]=np;
  return np!==p;
}
function unmakeM(b,src,dst,mask,ply){
  hLo^=ZSL;hHi^=ZSH;
  const np=U_NP[ply];xorP(np,dst);b[dst]=0;
  let m=mask,k=ply*16;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low),cp=U_CP[k++];b[s]=cp;xorP(cp,s);m^=low;}
  const p=U_P[ply];b[src]=p;xorP(p,src);
  if(p>0){OW=(OW&~(1<<(dst-1)))|(1<<(src-1));OB|=mask}else{OB=(OB&~(1<<(dst-1)))|(1<<(src-1));OW|=mask}
}
function capMask(mv){let m=0;for(let i=0;i<mv.caps.length;i++)m|=1<<(mv.caps[i]-1);return m}
function applyMove(b,mv,side){const nb=Int8Array.from(b);const sl=hLo,sh=hHi,ow=OW,ob=OB;
  makeM(nb,mv.path[0],mv.path[mv.path.length-1],capMask(mv),MAXPLY-1);
  hLo=sl;hHi=sh;OW=ow;OB=ob;return nb}

/* ---- evaluation (เหมือนเดิม) ---- */
const STYLE={usSide:1,keep:0,squeeze:1};
const MANV=100,KINGV=310,ADV=10,BACK=14,CTR=5,EDGEK=14,MOB=3,BLOCKED=16,DEADK=60,RUNAWAY=48,DEFEND=8;
function evaluate(b){const ow=OW,ob=OB;setOcc(b);const v=evalOcc(b);OW=ow;OB=ob;return v}
function evalOcc(b){
  let sc=0,wm=0,wk=0,bm=0,bk=0;
  const wOcc=OW,bOcc=OB;
  let wMob=0,bMob=0,wBl=0,bBl=0;
  for(let side=1;side>=-1;side-=2){
    let m=side===1?wOcc:bOcc;const foe=side===1?bOcc:wOcc;
    while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;
      const p=b[s],r=ROWOF[s],c=COLOF[s],king=(p===2||p===-2);
      if(p===1){wm++;sc+=MANV+ADV*r+(r===0?BACK:0)+(c>=2&&c<=5?CTR:0)}
      else if(p===-1){bm++;sc-=MANV+ADV*(7-r)+(r===7?BACK:0)+(c>=2&&c<=5?CTR:0)}
      else{const edge=(c===0||c===7||r===0||r===7);
        if(p===2){wk++;sc+=KINGV-(edge?EDGEK:0)}else{bk++;sc-=KINGV-(edge?EDGEK:0)}}
      const d0=king?0:(side===1?0:2),d1=king?4:(side===1?2:4);
      let cnt=0;
      for(let d=d0;d<d1;d++){const ri=s*4+d,len=RL[ri],off=ri*8;
        for(let k=0;k<len;k++){if(b[RF[off+k]]!==0)break;cnt++;if(!king)break}}
      if(side===1){wMob+=cnt;if(cnt===0)wBl+=king?3:1}else{bMob+=cnt;if(cnt===0)bBl+=king?3:1}
      if(!king&&(CONE[side===1?0:1][s]&foe)===0){
        const dist=side===1?(7-r):r;
        sc+=side*(RUNAWAY+(6-dist)*10);}}}
  sc+=MOB*STYLE.squeeze*(wMob-bMob)-BLOCKED*STYLE.squeeze*(wBl-bBl);
  if(bMob<=3)sc+=(4-bMob)*24*STYLE.squeeze;
  if(wMob<=3)sc-=(4-wMob)*24*STYLE.squeeze;
  if(STYLE.keep)sc+=(STYLE.usSide===1?STYLE.keep*(wm+wk):-STYLE.keep*(bm+bk));
  for(let s=29;s<=32;s++)if(b[s]<0)sc-=DEFEND;
  for(let s=1;s<=4;s++)if(b[s]>0)sc+=DEFEND;
  const mine=wm+wk,his=bm+bk;
  if(mine!==his)sc+=7*(mine-his)*(12-Math.min(mine,his));
  if(wk>bk&&bm+bk<=3)sc+=DEADK*(wk-bk);
  if(bk>wk&&wm+wk<=3)sc-=DEADK*(bk-wk);
  return Math.round(sc);
}
function materialSign(b){let m=0;
  for(let s=1;s<=32;s++){const p=b[s];
    if(p===1)m+=100;else if(p===2)m+=300;else if(p===-1)m-=100;else if(p===-2)m-=300}
  return m}

/* ---- transposition table (จองเมื่อเริ่มค้นหาครั้งแรก) ---- */
const TT_BITS=20,TT_SIZE=1<<TT_BITS,TT_MASK=TT_SIZE-1;
let ttHi=null,ttSc=null,ttDp=null,ttFl=null,ttMv=null,ttAg=null,GEN=1;
function ttInit(){if(ttHi)return;
  ttHi=new Int32Array(TT_SIZE);ttSc=new Int32Array(TT_SIZE);ttDp=new Int8Array(TT_SIZE);
  ttFl=new Int8Array(TT_SIZE);ttMv=new Int16Array(TT_SIZE);ttAg=new Int8Array(TT_SIZE);ttNuke();}
function ttNuke(){if(!ttHi)return;ttDp.fill(-128);ttAg.fill(0);GEN=1}

/* ---- ตารางท้ายเกม: ฮอสล้วน รวมไม่เกิน 4 ตัว (ผลแน่นอน ชนะ/เสมอ/แพ้ และระยะ) ---- */
const BIN=[];for(let n=0;n<=32;n++){BIN.push(new Int32Array(5));for(let k=0;k<=4;k++){let r=1;
  if(k>n)r=0;else for(let i=1;i<=k;i++)r=r*(n-k+i)/i;BIN[n][k]=Math.round(r);}}
const TB_SIGS=[[1,1],[2,1],[1,2],[3,1],[1,3],[2,2]],TB_OFF=new Int32Array(25).fill(-1);
let TB_TOTAL=0;for(const[a,b]of TB_SIGS){TB_OFF[a*5+b]=TB_TOTAL;TB_TOTAL+=BIN[32][a]*BIN[32][b];}
let TB=null;
function tbSet(bytes){if(bytes&&bytes.length===TB_TOTAL){TB=bytes;return true}return false}
function tbRulesOk(){return RULES.flyingKing&&RULES.kingLandsBehind&&!RULES.maxCaptureForced&&RULES.removeImmediately}
function popc(x){x=x-((x>>>1)&0x55555555);x=(x&0x33333333)+((x>>>2)&0x33333333);
  return(((x+(x>>>4))&0x0F0F0F0F)*0x01010101)>>>24}
/* คืนค่า -1 ถ้าไม่อยู่ในตาราง, 0 = เสมอ, d+1 = จบใน d ตาครึ่ง (d คี่ = ฝ่ายที่เดินชนะ) ใช้ OW/OB ปัจจุบัน */
function tbProbeOcc(b,side){
  const mine=side===1?OW:OB,his=side===1?OB:OW;
  const a=popc(mine),c=popc(his);
  if(a===0||c===0||a+c>4)return -1;
  let iw=0,k=1,m=mine;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;if(b[s]!==2&&b[s]!==-2)return -1;iw+=BIN[s-1][k];k++}
  let ib=0;k=1;m=his;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;if(b[s]!==2&&b[s]!==-2)return -1;ib+=BIN[s-1][k];k++}
  const off=TB_OFF[a*5+c];if(off<0)return -1;
  return TB[off+iw*BIN[32][c]+ib];
}
function tbProbe(b,side){if(!TB||!tbRulesOk())return -1;const ow=OW,ob=OB;setOcc(b);const v=tbProbeOcc(b,side);OW=ow;OB=ob;return v}

/* ---- search ---- */
const INF=1e9,MATE=1e8,MATEB=MATE-1000,TBWIN=MATE/2+1000000;
let TB_LIVE=false;
let NODES=0,DEADLINE=0,ABORT=false,SELDEPTH=0;
const PATH=new Int32Array(MAXPLY+8);
const KILL=new Int32Array(MAXPLY*2),HIST=new Int32Array(33*33);
let ROOTSET=new Set();
function drawScore(b,side){const s=side*materialSign(b);
  if(s>60)return -RULES.contempt;
  if(s<-60)return Math.floor(RULES.contempt/2);
  return 0}
function isRepeat(lo,ply,rev){
  if(rev>=ply&&ROOTSET.size!==0&&ROOTSET.has(lo))return true;
  for(let i=ply-4,lim=ply-rev;i>=lim&&i>=0;i-=2)if(PATH[i]===lo)return true;
  return false;
}
function search(b,side,depth,alpha,beta,ply,noProg,ext){
  if((++NODES&2047)===0&&Date.now()>DEADLINE){ABORT=true;return 0}
  if(ply>SELDEPTH)SELDEPTH=ply;
  const lo=hLo,hi=hHi;
  if(isRepeat(lo,ply,noProg))return drawScore(b,side);
  if(noProg>=RULES.noProgressPlies)return drawScore(b,side);
  PATH[ply]=lo;
  if(TB_LIVE&&popc(OW|OB)<=4){const t=tbProbeOcc(b,side);
    if(t>=0){if(t===0)return drawScore(b,side);const d=t-1;return(d&1)?TBWIN-d:-(TBWIN-d);}}
  if(ply>=MAXPLY-3)return side*evalOcc(b);
  const ti=lo&TT_MASK;let ttm=-1;
  if(ttHi[ti]===hi&&ttDp[ti]!==-128){ttm=ttMv[ti];
    if(ttDp[ti]>=depth){let v=ttSc[ti];if(v>MATEB)v-=ply;else if(v<-MATEB)v+=ply;
      const f=ttFl[ti];if(f===0)return v;if(f===1&&v>=beta)return v;if(f===2&&v<=alpha)return v;}}
  const n=genF(b,side,ply);
  if(n===0)return -(MATE-ply);
  if(!G_CAP){
    if(depth<=0){
      /* ขอบการค้นหา: ถ้าเขามีทางกินเราอยู่ ให้ดูต่ออีกตาเดียว ไม่ประเมินทั้งที่หมากค้างอยู่ */
      if(ext<TUNE.threatExt&&hasCap(b,-side)){depth=1;ext++}
      else return side*evalOcc(b);
    }
  }else if(depth<-10)return side*evalOcc(b);
  if(n===1&&depth>0&&ply<70)depth++;
  const base=ply*MAXM,end=base+n;
  const k1=KILL[ply*2],k2=KILL[ply*2+1],promRow=side===1?7:0,man=side;
  for(let i=base;i<end;i++){const s=M_SRC[i],d=M_DST[i],e=s|(d<<6);
    M_SC[i]=e===ttm?10000000:M_N[i]?1000000+M_N[i]*1000:e===k1?900000:e===k2?800000
      :(b[s]===man&&ROWOF[d]===promRow)?700000:HIST[s*33+d];}
  let best=-INF,bestE=0,flag=2;
  for(let j=base;j<end;j++){
    let bi=j;for(let t=j+1;t<end;t++)if(M_SC[t]>M_SC[bi])bi=t;
    if(bi!==j){let x=M_SRC[j];M_SRC[j]=M_SRC[bi];M_SRC[bi]=x;x=M_DST[j];M_DST[j]=M_DST[bi];M_DST[bi]=x;
      x=M_N[j];M_N[j]=M_N[bi];M_N[bi]=x;x=M_CAP[j];M_CAP[j]=M_CAP[bi];M_CAP[bi]=x;
      x=M_SC[j];M_SC[j]=M_SC[bi];M_SC[bi]=x;}
    const src=M_SRC[j],dst=M_DST[j],cap=M_CAP[j],mn=M_N[j];
    const promo=makeM(b,src,dst,cap,ply);
    const pm=U_P[ply],np=(mn||promo||pm===1||pm===-1)?0:noProg+1;
    let v;
    if(j===base){
      v=-search(b,-side,depth-1,-beta,-alpha,ply+1,np,ext);
    }else{
      let R=0;
      if(depth>=TUNE.lmrMinDepth&&j-base>=TUNE.lmrMinIdx&&mn===0&&!promo)R=1;
      v=-search(b,-side,depth-1-R,-alpha-1,-alpha,ply+1,np,ext);
      if(!ABORT&&R&&v>alpha)v=-search(b,-side,depth-1,-alpha-1,-alpha,ply+1,np,ext);
      if(!ABORT&&v>alpha&&v<beta)v=-search(b,-side,depth-1,-beta,-alpha,ply+1,np,ext);
    }
    unmakeM(b,src,dst,cap,ply);
    if(ABORT)return 0;
    if(v>best){best=v;bestE=src|(dst<<6)}
    if(best>alpha){alpha=best;flag=0}
    if(alpha>=beta){flag=1;
      if(!mn){if(KILL[ply*2]!==bestE){KILL[ply*2+1]=KILL[ply*2];KILL[ply*2]=bestE}
        const hi2=src*33+dst;HIST[hi2]=Math.min(600000,HIST[hi2]+depth*depth);}
      break;}
  }
  if(depth>=0&&(ttAg[ti]!==GEN||depth>=ttDp[ti])){
    let s=best;if(s>MATEB)s+=ply;else if(s<-MATEB)s-=ply;
    ttHi[ti]=hi;ttSc[ti]=s;ttDp[ti]=depth>127?127:depth;ttFl[ti]=flag;ttMv[ti]=bestE;ttAg[ti]=GEN;}
  return best;
}

/* ---- ราก: คิดทีละช่วงสั้น ๆ ต่อจากเดิมได้ ไม่ทิ้งงานที่คิดไปแล้ว ---- */
function rootMoves(b,side){
  const list=genMoves(b,side),seen=new Set(),out=[];
  for(const mv of list){const m=capMask(mv),src=mv.path[0],dst=mv.path[mv.path.length-1];
    const key=src+","+dst+","+m;if(seen.has(key))continue;seen.add(key);
    out.push({mv,src,dst,cap:m,n:mv.n});}
  return out;
}
function searchStart(b,side,ms,hist,opt){
  ttInit();
  const root=rootMoves(b,side),now=Date.now();
  ms=(typeof ms==="number"&&isFinite(ms)&&ms>0)?ms:1500;
  const st={root,side,ms,t0:now,hardEnd:now+ms,d:1,i:0,alpha:-INF,res:[],
    depth:0,seldepth:0,nodes:0,stable:0,prevBest:null,done:false,
    forced:root.length===1,work:Int8Array.from(b),order:root.slice(),
    scored:root.map(r=>({mv:r.mv,sc:0,r})),rootset:new Set(hist||[]),
    ponder:!!(opt&&opt.ponder),maxDepth:(opt&&opt.maxDepth)||64,exact:!!(opt&&opt.exact),
    margin:(opt&&opt.margin>0)?opt.margin:0};
  GEN=(GEN+1)&127;if(GEN===0)GEN=1;
  for(let i=0;i<HIST.length;i++)HIST[i]>>=3;
  KILL.fill(0);NODES=0;
  if(!root.length)st.done=true;
  return st;
}
function finishPartial(st){
  if(!st.res.length||!st.scored.length)return;
  let b=st.res[0];for(const x of st.res)if(x.sc>b.sc)b=x;
  if(b.r!==st.scored[0].r){st.scored=[b].concat(st.scored.filter(x=>x.r!==b.r));
    for(const x of st.scored)x.near=(x===b);}
}
function searchSlice(st,sliceMs){
  if(st.done)return st;
  ttInit();
  const side=st.side,work=st.work;
  DEADLINE=Math.min(st.hardEnd,Date.now()+sliceMs);
  ABORT=false;ROOTSET=st.rootset;TB_LIVE=!!TB&&tbRulesOk();
  setHash(work,side);setOcc(work);PATH[0]=hLo;
  for(;;){
    const d=st.d;
    if(st.i===0){st.alpha=-INF;st.res=[];SELDEPTH=0}
    while(st.i<st.order.length){
      const it=st.order[st.i];
      makeM(work,it.src,it.dst,it.cap,0);
      const pm=U_P[0],np=(it.n||pm===1||pm===-1)?0:1;
      let v;
      /* margin > 0: ทดสอบที่ alpha-margin เพื่อพิสูจน์ว่าตาไหนดีใกล้เคียงตาที่ดีที่สุดจริง (ไม่ใช่แค่ขอบบน) */
      let lb=true;
      if(st.i===0||st.exact)v=-search(work,-side,d-1,-INF,INF,1,np,0);
      else{const a0=st.alpha-st.margin;
        v=-search(work,-side,d-1,-a0-1,-a0,1,np,0);lb=v>a0;
        if(!ABORT&&v>st.alpha)v=-search(work,-side,d-1,-INF,-st.alpha,1,np,0);}
      unmakeM(work,it.src,it.dst,it.cap,0);
      if(ABORT)break;
      st.res.push({mv:it.mv,sc:v,r:it,lb});
      if(v>st.alpha)st.alpha=v;
      st.i++;
    }
    if(ABORT){
      if(Date.now()>=st.hardEnd){if(!st.ponder)finishPartial(st);st.done=true}
      break;
    }
    const res=st.res.sort((x,y)=>y.sc-x.sc);
    for(const x of res)x.near=(x===res[0])||(x.lb&&st.margin>0&&x.sc>=res[0].sc-st.margin);
    st.scored=res;st.order=res.map(x=>x.r);st.depth=d;
    st.seldepth=Math.max(st.seldepth,SELDEPTH);
    st.i=0;st.d=d+1;st.res=[];
    const bm=res[0].r;st.stable=(bm===st.prevBest)?st.stable+1:0;st.prevBest=bm;
    const el=Date.now()-st.t0,gap=res.length>1?res[0].sc-res[1].sc:9999;
    if(Math.abs(res[0].sc)>MATE/2)st.done=true;
    else if(d>=st.maxDepth)st.done=true;
    else if(!st.ponder){
      if(el>st.ms)st.done=true;
      else if(el>Math.max(40,st.ms*0.12)&&d>=8&&st.stable>=TUNE.stableNeed&&gap>=TUNE.gapNeed)st.done=true;
      else if(el>st.ms*TUNE.stopFrac)st.done=true;
    }
    if(st.done||Date.now()>=DEADLINE)break;
  }
  st.nodes=NODES;
  return st;
}
function analyse(b,side,ms,hist,opt){
  const st=searchStart(b,side,ms,hist,opt);
  while(!st.done)searchSlice(st,1e9);
  return{moves:st.scored,depth:st.depth,seldepth:st.seldepth,nodes:st.nodes,
         forced:st.forced,ms:Date.now()-st.t0};
}
function buildPlan(b,side,steps,msPer){
  const plan=[];let work=Int8Array.from(b),s=side;const seen=new Set();
  for(let i=0;i<steps;i++){
    const mvs=genMoves(work,s);
    if(!mvs.length){plan.push({end:true});break}
    let mv=mvs[0];
    if(mvs.length>1){const r=analyse(work,s,msPer,[]);if(!r.moves.length)break;mv=r.moves[0].mv}
    plan.push({mv:{path:mv.path,caps:mv.caps,n:mv.n},side:s});
    work=applyMove(work,mv,s);s=-s;
    const k=hashOf(work,s);if(seen.has(k))break;seen.add(k);
  }
  return plan;
}
const moveText=mv=>mv.path.join(mv.n?"×":"-");

/* ---- ตัวรับคำสั่ง ใช้ได้ทั้งใน worker และบนหน้าเว็บ (สำรอง) ---- */
function sameMove(a,b){return a.path[0]===b.path[0]&&a.path[a.path.length-1]===b.path[b.path.length-1]&&capMask(a)===capMask(b)}
/* ตรวจตาที่เดิน: เทียบกับตาที่ดีที่สุด (คะแนนจากมุมของฝ่ายที่เดิน) */
function judgeMove(b,side,mv,ms,hist){
  const r1=analyse(b,side,ms,hist);
  if(!r1.moves.length)return null;
  const best=r1.moves[0];
  let playedSc,line=null;
  if(sameMove(best.mv,mv))playedSc=best.sc;
  else{const after=applyMove(b,mv,side);const r2=analyse(after,-side,ms,hist);
    playedSc=r2.moves.length?-r2.moves[0].sc:MATE-1;
    /* ตาที่เสียเยอะ: เก็บแนวที่เขาจะลงโทษ ไว้อธิบายว่าโดนหลุมแบบไหน */
    const clip=x=>Math.max(-1500,Math.min(1500,x));
    if(r2.moves.length&&clip(best.sc)-clip(playedSc)>60)line=buildPlan(after,-side,4,60);}
  return{best:{path:best.mv.path,caps:best.mv.caps,n:best.mv.n},bestSc:best.sc,playedSc,depth:r1.depth,line};
}
/* เลือกตาตามระดับ: temp > 0 = สุ่มตามคะแนน ยิ่งมากยิ่งเล่นหลวม */
function pickByLevel(moves,temp){
  if(!temp||moves.length<2)return moves[0];
  const top=moves[0].sc;if(Math.abs(top)>MATE/2)return moves[0];
  const c=moves.filter(x=>x.sc>top-4*temp);let sum=0;const w=c.map(x=>{const v=Math.exp((x.sc-top)/temp);sum+=v;return v});
  let r=Math.random()*sum;for(let i=0;i<c.length;i++){r-=w[i];if(r<=0)return c[i]}
  return c[0];
}
function engineHost(post){
  let cur=null,timer=0,rev=null,revTimer=0;
  const pack=x=>({path:x.mv.path,caps:x.mv.caps,n:x.mv.n,sc:x.sc,near:!!x.near});
  function revLoop(){
    revTimer=0;if(!rev)return;
    const R=rev,it=R.items[R.i];
    if(R.kind==="eval"){                         // ประเมินทุกตำแหน่งในเกม เพื่อวาดเส้นความได้เปรียบ
      const r=analyse(Int8Array.from(it.board),it.side,R.ms,[]);
      if(rev!==R)return;
      post({type:"evalItem",id:R.id,i:R.i,sc:r.moves.length?r.moves[0].sc:-MATE,best:r.moves.length?pack(r.moves[0]):null});
    }else{
      const j=judgeMove(Int8Array.from(it.board),it.side,it.mv,R.ms,[]);
      if(rev!==R)return;
      post({type:"reviewItem",id:R.id,i:R.i,res:j});
    }
    R.i++;
    if(R.i>=R.items.length){rev=null;post({type:"reviewDone",id:R.id});return}
    revTimer=setTimeout(revLoop,0);
  }
  function loop(){
    timer=0;if(!cur)return;
    const c=cur,st=c.st,before=st.depth;
    searchSlice(st,c.slice);
    if(cur!==c)return;
    if(st.depth!==before&&!st.done&&st.scored.length)
      post({type:"progress",id:c.id,depth:st.depth,best:pack(st.scored[0]),nodes:st.nodes,ms:Date.now()-st.t0});
    if(st.done){cur=null;
      post({type:"done",id:c.id,moves:st.scored.map(pack),depth:st.depth,seldepth:st.seldepth,
            nodes:st.nodes,ms:Date.now()-st.t0,forced:st.forced});
      return}
    timer=setTimeout(loop,0);
  }
  return function(m){
    if(m.cmd==="config"){Object.assign(RULES,m.rules||{});Object.assign(STYLE,m.style||{});ttNuke();return}
    if(m.cmd==="stop"){
      if(m.what!=="review"){cur=null;if(timer){clearTimeout(timer);timer=0}}
      if(m.what==="review"||m.what==="all"){rev=null;if(revTimer){clearTimeout(revTimer);revTimer=0}}
      return}
    if(m.cmd==="tb"){tbSet(m.data);post({type:"tb",ok:!!TB});return}
    if(m.cmd==="reply"){cur=null;if(timer){clearTimeout(timer);timer=0}
      const L=m.level||{};
      const r=analyse(Int8Array.from(m.board),m.side,L.ms||800,m.hist,{maxDepth:L.maxDepth,exact:!!L.temp});
      const pick=r.moves.length?pickByLevel(r.moves,L.temp):null;
      post({type:"reply",id:m.id,mv:pick?pack(pick):null,sc:pick?pick.sc:0,depth:r.depth});return}
    if(m.cmd==="judge"){
      const j=judgeMove(Int8Array.from(m.board),m.side,m.mv,m.ms||250,m.hist);
      post({type:"judge",id:m.id,res:j});return}
    if(m.cmd==="review"){cur=null;if(timer){clearTimeout(timer);timer=0}
      rev={id:m.id,items:m.items||[],i:0,ms:m.ms||220,kind:m.kind==="eval"?"eval":"judge"};
      if(!rev.items.length){rev=null;post({type:"reviewDone",id:m.id});return}
      if(revTimer)clearTimeout(revTimer);revTimer=setTimeout(revLoop,0);return}
    if(m.cmd==="analyse"){
      const st=searchStart(Int8Array.from(m.board),m.side,m.ms,m.hist,{ponder:!!m.ponder,margin:m.margin||0});
      cur={st,id:m.id,slice:m.slice||120};
      if(timer)clearTimeout(timer);
      timer=setTimeout(loop,0);return}
    if(m.cmd==="plan"){
      const line=buildPlan(Int8Array.from(m.board),m.side,m.steps||4,m.per||100);
      post({type:"plan",id:m.id,line});return}
  };
}
