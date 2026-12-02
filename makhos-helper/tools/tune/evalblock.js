/* ---- evaluation v5: ตารางตำแหน่งตามช่วงเกม + แพตเทิร์นเบี้ยสองแถว + โครงสร้าง จูนจากเกมเล่นเอง (วิธีและข้อมูลอยู่ใน work/eval) ---- */
const STYLE={usSide:1,keep:0,squeeze:1};
/*EVALW<*/
/*>EVALW*/
/* เลื่อนบิตบอร์ดไปช่องทแยงติดกัน (แถวคู่/คี่เลื่อนไม่เท่ากัน) */
function shNE(x){return((x&0x0F0F0F0F)<<4)|((x&0xE0E0E0E0)<<3)}
function shNW(x){return((x&0x07070707)<<5)|((x&0xF0F0F0F0)<<4)}
function shSE(x){return((x&0x0F0F0F0F)>>>4)|((x&0xE0E0E0E0)>>>5)}
function shSW(x){return((x&0x07070707)>>>3)|((x&0xF0F0F0F0)>>>4)}
const DIAGM=0x11224488;   // เส้นทแยงใหญ่ (ช่อง 4,8,11,15,18,22,25,29)
/* แพตเทิร์นเบี้ยสองแถวติดกัน: 7 คู่แถว x 3^8 แบบ (ช่องละ ว่าง/เบี้ยฝ่าย 1/เบี้ยฝ่าย -1) รู้จักรูปหมากที่คุ้มกันกัน รูโหว่ แถวหลัง
   PATD เก็บเฉพาะค่าที่ไม่เป็นศูนย์แบบ [ระยะห่างดัชนี, ค่า] ; อีกครึ่งได้จากสมมาตร (กลับด้าน+สลับสี = ค่าติดลบ) */
const T3=new Int16Array(256);for(let x=0;x<256;x++){let v=0;for(let i=0,q=1;i<8;i++,q*=3)if(x>>i&1)v+=q;T3[x]=v}
const PATV=new Int8Array(7*6561);   // ค่าอยู่ในช่วง -127..127 (ตารางเล็ก อยู่ในแคชได้)
{let id=0;for(let i=0;i<PATD.length;i+=2){id+=PATD[i];const v=PATD[i+1],p=(id/6561)|0;let c=id%6561,mc=0;
  for(let k=0,q=2187;k<8;k++,q/=3){const dg=c%3;c=(c-dg)/3;mc+=(dg===0?0:3-dg)*q}
  PATV[id]=v;PATV[(6-p)*6561+mc]=-v}}
function evaluate(b,side){const ow=OW,ob=OB;setOcc(b);const v=evalOcc(b,side||0);OW=ow;OB=ob;return v}
/* side = ฝ่ายที่กำลังจะเดิน (1/-1) ใช้กับจังหวะและหมากที่ค้างให้กิน; 0 = ไม่ทราบ (ข้ามพจน์พวกนี้) คืนค่าจากมุมฝ่าย 1 */
function evalOcc(b,side){
  const W=OW,B=OB,emp=~(W|B);
  let mg=0,eg=0,sc=0,WM=0,BM=0,wk=0,bk=0,wKm=0,bKm=0,wkt=0,bkt=0,rw=0,rb=0,raw=0,rab=0;
  let m=W;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;
    if(b[s]===1){WM|=low;mg+=PM_MG[s];eg+=PM_EG[s];
      if((CONE[0][s]&B)===0){rw++;raw+=ROWOF[s]-1}}
    else{wk++;sc+=PK[s];let c=0;
      for(let d=0;d<4;d++){const ri=s*4+d,len=RL[ri],off=ri*8;
        for(let k=0;k<len;k++){if(b[RF[off+k]]!==0)break;c++}}
      wKm+=c;if(c===0)wkt++}}
  m=B;
  while(m!==0){const low=m&-m,s=32-Math.clz32(low);m^=low;
    if(b[s]===-1){BM|=low;mg-=PM_MG[33-s];eg-=PM_EG[33-s];
      if((CONE[1][s]&W)===0){rb++;rab+=6-ROWOF[s]}}
    else{bk++;sc-=PK[33-s];let c=0;
      for(let d=0;d<4;d++){const ri=s*4+d,len=RL[ri],off=ri*8;
        for(let k=0;k<len;k++){if(b[RF[off+k]]!==0)break;c++}}
      bKm+=c;if(c===0)bkt++}}
  const nwm=popc(WM),nbm=popc(BM),nw=nwm+wk,nb=nbm+bk,N=nw+nb;
  const eNE=shNE(emp),eNW=shNW(emp),eSE=shSE(emp),eSW=shSW(emp);
  const wNE=shNE(W),wNW=shNW(W),bSE=shSE(B),bSW=shSW(B);
  let d;
  for(let p=0,sh=0;p<45927;p+=6561,sh+=4)sc+=PATV[p+T3[(WM>>>sh)&255]+2*T3[(BM>>>sh)&255]];
  /* เบี้ยมีพวกหนุนหลัง / มีรูข้างหลังให้เขากระโดดลง (น้ำหนักเปลี่ยนตามช่วงเกม ส่วนที่เหลือแพตเทิร์นรู้แล้ว) */
  d=popc(WM&wNE)+popc(WM&wNW)-popc(BM&bSW)-popc(BM&bSE);mg+=SUPP_M*d;eg+=SUPP_E*d;
  d=popc(WM&eNE)+popc(WM&eNW)-popc(BM&eSW)-popc(BM&eSE);mg+=HOLE_M*d;eg+=HOLE_E*d;
  d=rw-rb;mg+=RUN_M*d;eg+=RUN_E*d;d=raw-rab;mg+=RUNA_M*d;eg+=RUNA_E*d;
  /* ความคล่องตัว */
  const wmm=popc(WM&eSW)+popc(WM&eSE),bmm=popc(BM&eNE)+popc(BM&eNW);
  const wMob=wmm+wKm,bMob=bmm+bKm;
  d=wmm-bmm;mg+=MMOB_M*d;eg+=MMOB_E*d;
  d=wKm-bKm;mg+=KMOB_M*d;eg+=KMOB_E*d;
  if(bMob<=3)sc+=SQZ*(4-bMob);
  if(wMob<=3)sc-=SQZ*(4-wMob);
  /* ฮอส */
  mg+=KPH*(wk-bk);
  if(wk>0&&bk===0)sc+=ONLYK+KDIAG*popc((W^WM)&DIAGM);
  else if(bk>0&&wk===0)sc-=ONLYK+KDIAG*popc((B^BM)&DIAGM);
  if(nw!==nb)sc+=TRADE*(nw-nb)*(12-Math.min(nw,nb));
  if(side!==0){
    mg+=side*TEMPO_M;eg+=side*TEMPO_E;
    /* จังหวะ (opposition): ผลรวมแถวของเบี้ยทั้งหมดคู่/คี่ ไม่เปลี่ยนเมื่อเดินเบี้ยธรรมดา บอกว่าใครต้องเดินตอนหมากชนกัน */
    const par=((popc((WM|BM)&0xF0F0F0F0)+nbm+(side===1?1:0))&1)?1:-1;
    if(wk+bk===0){mg+=par*OPPO_M;eg+=par*OPPO_E}
    /* หมากของฝ่ายที่จะเดินที่ค้างให้เขากินอยู่ (ตอนประเมิน ฝ่ายเดินไม่มีตากินเสมอ) */
    let att,km;
    if(side===1){att=W&((shSE(BM)&eNW)|(shSW(BM)&eNE));
      if(RULES.menCaptureBackward)att|=W&((shNE(BM)&eSW)|(shNW(BM)&eSE));km=B^BM}
    else{att=B&((shNE(WM)&eSW)|(shNW(WM)&eSE));
      if(RULES.menCaptureBackward)att|=B&((shSE(WM)&eNW)|(shSW(WM)&eNE));km=W^WM}
    while(km!==0){const low=km&-km,s=32-Math.clz32(low);km^=low;
      for(let dd=0;dd<4;dd++){const ri=s*4+dd,len=RL[ri],off=ri*8;let k=0;
        while(k<len&&b[RF[off+k]]===0)k++;
        if(k<len-1&&b[RF[off+k]]*side>0&&b[RF[off+k+1]]===0)att|=1<<(RF[off+k]-1)}}
    if(att!==0){mg+=side*THR1_M;eg+=side*THR1_E}
  }
  let v=sc+(mg*N+eg*(16-N))/16;
  /* สไตล์ "กดดัน": เพิ่มโบนัสบีบความคล่องตัวแบบเดียวกับรุ่นเดิม (ไม่คูณน้ำหนักที่จูนไว้) */
  if(STYLE.squeeze!==1){const q=STYLE.squeeze-1,wbl=popc(WM&~(eSW|eSE)),bbl=popc(BM&~(eNE|eNW));
    v+=q*(3*(wMob-bMob)-16*(wbl+3*wkt-bbl-3*bkt)+(bMob<=3?(4-bMob)*24:0)-(wMob<=3?(4-wMob)*24:0))}
  if(STYLE.keep)v+=(STYLE.usSide===1?STYLE.keep*nw:-STYLE.keep*nb);
  return v|0;
}
