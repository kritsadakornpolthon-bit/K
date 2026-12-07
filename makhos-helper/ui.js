/* ================= STATE ================= */
let board=new Int8Array(33);
let usIsLow=true, turnIsUs=true, mode="play", brush=1, flip=false;
let sel=null, destMap=new Map(), shown=null, history=[], gameKeys=[], moveNo=0;
let BOOK={}, ourKeys=[], learnOn=true, varyOn=true, ponderOn=true, autoThink=true;
let styleV="bal";
const LEVELS=[250,700,1500,3000,6000];
const LVNAME=["ไวมาก · ไม่เกิน 0.25 วินาที","เร็ว · ไม่เกิน 0.7 วินาที",
              "แรง · ไม่เกิน 1.5 วินาที","สูงสุด · ไม่เกิน 3 วินาที","ขุนศึก · ไม่เกิน 6 วินาที"];
let lvIdx=2;
let ENG=null, job=null, reqId=0, planId=0, pendingMove=null, pendingSide=1;
/* โหมดซ้อม */
const SPAR=[{name:"ฝึกหัด",ms:400,maxDepth:2,temp:90},{name:"กลาง",ms:600,maxDepth:5,temp:30},
            {name:"เก่ง",ms:900},{name:"เซียน",ms:2500}];
let sparLv=2, spar=newSparState(), drill=null;
const JUDGE_MS=250, REVIEW_MS=220;
const DRILLS={kk_kk:{a:2,b:2,min:5,max:17,name:"ฮอส 2 ต่อ 2"},
              kk_k:{a:2,b:1,min:5,max:13,name:"ฮอส 2 ต่อ 1"},
              kkk_k:{a:3,b:1,min:5,max:9,name:"ฮอส 3 ต่อ 1"}};
let review=null, viewing=null, viewArrows=null, TB_READY=false, TB_STATE="loading";
let clockSec=0, clock=null, turnStartTs=0, dangerSet=new Set();
function newSparState(){return{replyId:0,judgeId:0,last:null,coach:null,reply:null,waiting:false,over:null,t0:0}}

const US=()=>usIsLow?1:-1, THEM=()=>usIsLow?-1:1, toMove=()=>turnIsUs?US():THEM();
const $=id=>document.getElementById(id);
function curKey(){return hashOf(board,toMove())}
const pk=mv=>({path:mv.path,caps:mv.caps,n:mv.n});

/* ---- เก็บข้อมูลในเครื่อง (ถ้าเบราว์เซอร์อนุญาต) ---- */
const LS=(()=>{try{const k="__mk";localStorage.setItem(k,"1");localStorage.removeItem(k);return localStorage}catch(e){return null}})();
function lsGet(k){try{const v=LS&&LS.getItem(k);return v?JSON.parse(v):null}catch(e){return null}}
function lsSet(k,v){try{if(LS)LS.setItem(k,JSON.stringify(v))}catch(e){}}
function saveGame(){if(viewing)return;
  lsSet("makhos_game_v2",{b:Array.from(board),t:turnIsUs,k:gameKeys,o:ourKeys,low:usIsLow,n:moveNo,
    h:history.slice(-120).map(x=>({b:Array.from(x.b),t:x.t,k:x.k,o:x.o,n:x.n,mv:x.mv||null,s:x.s||0}))})}
function okMv(m){return m&&Array.isArray(m.path)&&m.path.length>=2&&Array.isArray(m.caps)}
function loadGame(){const g=lsGet("makhos_game_v2");
  if(!g||!Array.isArray(g.b)||g.b.length!==33||g.low!==usIsLow)return false;
  const clean=a=>Int8Array.from(a.map(x=>(x===1||x===2||x===-1||x===-2)?x:0));
  board=clean(g.b);
  turnIsUs=!!g.t;gameKeys=Array.isArray(g.k)?g.k.filter(x=>typeof x==="number"):[];
  ourKeys=Array.isArray(g.o)?g.o.map(String):[];moveNo=+g.n||0;
  history=Array.isArray(g.h)?g.h.filter(x=>x&&Array.isArray(x.b)&&x.b.length===33).map(x=>({b:clean(x.b),t:!!x.t,
    k:Array.isArray(x.k)?x.k:[],o:+x.o||0,n:+x.n||0,mv:okMv(x.mv)?x.mv:null,s:(x.s===1||x.s===-1)?x.s:0})):[];
  return true}

function isStartBoard(){for(let s=1;s<=32;s++){const want=s<=8?1:s>=25?-1:0;if(board[s]!==want)return false}return true}
function startPos(){
  if(viewing)exitView();
  board=new Int8Array(33);
  for(let s=1;s<=8;s++)board[s]=1;      // ฝั่งเลขน้อยเดินขึ้นเสมอ
  for(let s=25;s<=32;s++)board[s]=-1;  // ฝั่งเลขมากเดินลงเสมอ
  history=[];gameKeys=[];ourKeys=[];moveNo=0;turnIsUs=true;
  spar=newSparState();drill=null;clock=null;turnStartTs=Date.now();updateClocks();
  clearAnalysis();syncTurn();render();saveGame();
}

/* ================= RENDER ================= */
const boardEl=$("board"), cells=new Map();
function buildBoard(){
  boardEl.innerHTML="";cells.clear();
  for(let i=0;i<8;i++)for(let j=0;j<8;j++){
    const r=flip?i:7-i,c=flip?7-j:j;
    const div=document.createElement("div");div.className="cell";
    const sq=(r+c)%2===0?RC_SQ[r*8+c]:0;
    if(sq){div.classList.add("play");div.dataset.sq=sq;
      div.innerHTML='<span class="num">'+sq+'</span>';
      div.addEventListener("click",()=>tap(sq));cells.set(sq,div);}
    boardEl.appendChild(div);
  }
}
function render(animate){
  if(animate===undefined)animate=true;
  for(const[sq,el]of cells){
    el.className="cell play";
    el.innerHTML='<span class="num">'+sq+'</span>';
    const p=board[sq];
    if(p!==0){const cap=document.createElement("div");
      cap.className="cap "+(sideOf(p)===US()?"us":"them");
      if(isKing(p))cap.textContent="ฮ";
      el.appendChild(cap);}
  }
  if(mode!=="edit"&&!viewing){
    const hang=new Set();
    for(const m of genCaptures(board,THEM()))for(const v of m.caps)hang.add(v);
    for(const s of hang)if(cells.has(s)&&sideOf(board[s])===US())cells.get(s).classList.add("hang");
  }
  if(sel!==null&&cells.has(sel))cells.get(sel).classList.add("sel");
  for(const sq of destMap.keys())if(cells.has(sq)){cells.get(sq).classList.add("dest");if(dangerSet.has(sq))cells.get(sq).classList.add("danger")}
  if(shown)paintMove(shown,animate);
  if(viewArrows&&viewArrows.best)paintMove(viewArrows.best,false);
  updateStats();drawArrows();
}
function sqXY(sq){const r=ROWOF[sq],c=COLOF[sq];
  return [(flip?7-c:c)+0.5,(flip?r:7-r)+0.5]}
function arrowSeg(a,b,color,marker,dash){
  const[x1,y1]=sqXY(a),[x2,y2]=sqXY(b);
  const dx=x2-x1,dy=y2-y1,L=Math.hypot(dx,dy)||1,ux=dx/L,uy=dy/L,t=0.36;
  return '<line x1="'+(x1+ux*t).toFixed(3)+'" y1="'+(y1+uy*t).toFixed(3)+
    '" x2="'+(x2-ux*t).toFixed(3)+'" y2="'+(y2-uy*t).toFixed(3)+
    '" stroke="'+color+'" stroke-width="0.1" stroke-linecap="round"'+
    (dash?' stroke-dasharray="0.2 0.15"':'')+' marker-end="url(#'+marker+')"/>';
}
function pathArrows(mv,color,marker,dash){let o="";for(let i=0;i<mv.path.length-1;i++)o+=arrowSeg(mv.path[i],mv.path[i+1],color,marker,dash);return o}
function drawArrows(){
  const svg=$("arrows");if(!svg)return;
  let out='<defs>'+
    '<marker id="ahG" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="#F2C14E"/></marker>'+
    '<marker id="ahR" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="#D65A4E"/></marker>'+
    '</defs>';
  if(viewArrows){
    if(!viewArrows.best||!sameMove(viewArrows.best,viewArrows.played))out+=pathArrows(viewArrows.played,"#D65A4E","ahR",false);
    if(viewArrows.best)out+=pathArrows(viewArrows.best,"#F2C14E","ahG",false);
  }else if(mode!=="edit"){
    /* แสดงทุกเส้นทางที่เขากินได้ ไม่ใช่แค่ทางที่กินมากสุด เพราะกติกาไม่บังคับให้กินมากสุด */
    const seen=new Set();
    threatRoutes().slice(0,8).forEach(t=>{const k=t.path.join("-");if(seen.has(k))return;seen.add(k);
      out+=pathArrows(t,"#D65A4E","ahR",true)});
  }
  if(shown)out+=pathArrows(shown,"#F2C14E","ahG",false);
  svg.innerHTML=out;
}
function threatRoutes(){
  const m=new Map();
  for(const t of genCaptures(board,THEM())){const k=t.path[0]+">"+t.path[t.path.length-1]+":"+t.caps.slice().sort((a,b)=>a-b).join(",");if(!m.has(k))m.set(k,t)}
  return [...m.values()].sort((a,b)=>b.n-a.n);
}
function paintMove(mv,animate){
  mv.path.forEach((sq,i)=>{
    const el=cells.get(sq);if(!el)return;
    el.classList.add("path");
    if(animate)setTimeout(()=>el.classList.add("lit"),i*70);
    if(mv.path.length>2&&i>0){const s=document.createElement("span");
      s.className="step";s.textContent=i;el.appendChild(s);}
  });
  for(const v of mv.caps){const el=cells.get(v);if(el)el.classList.add("victim")}
}
function setStat(id,txt,dir){
  const el=$(id);
  el.className="stat"+(dir>0?" up":dir<0?" down":"");
  el.querySelector("b").textContent=txt;
}
function updateStats(){
  let a=0,b2=0;
  for(let s=1;s<=32;s++){const p=board[s];if(p===0)continue;sideOf(p)===US()?a++:b2++}
  setStat("stMat",a+" : "+b2,a-b2);
  const mu=mobility(board,US()),mt=mobility(board,THEM());
  setStat("stMob",mu+" : "+mt,mu-mt);
  const e=evaluate(board,toMove())*US();
  setStat("stEval",e>90?"เรา":e<-90?"เขา":"สูสี",e>90?1:e<-90?-1:0);
  if(viewing)return;
  const k=curKey(),n=gameKeys.filter(x=>x===k).length;
  const tr=mode!=="edit"&&!turnIsUs?threatRoutes():[];
  $("repInfo").textContent =
    n>=1 ? "ตำแหน่งนี้เคยเกิดแล้ว "+(n+1)+" ครั้ง ระวังเสมอ" :
    tr.length>1 ? "เขามีทางกิน "+tr.length+" แบบ (ลูกศรแดงทุกเส้น)" :
    (moveNo?"เดินมาแล้ว "+moveNo+" ตา":"เริ่มเกมใหม่");
}

/* ================= INTERACTION ================= */
function tap(sq){
  if(viewing){exitView();return}
  if(mode==="edit"){
    let v=brush===1?US():brush===2?US()*2:brush===-1?THEM():brush===-2?THEM()*2:0;
    if(v===1&&ROWOF[sq]===7)v=2; if(v===-1&&ROWOF[sq]===0)v=-2;   // วางถึงแถวสุดท้ายเป็นฮอสเลย
    board[sq]=v;gameKeys=[];clearAnalysis();render();saveGame();return;
  }
  if(mode==="spar"&&(!turnIsUs||spar.over))return;          // ตาเครื่อง หรือจบเกมแล้ว
  const side=toMove();
  if(destMap.has(sq)){const list=destMap.get(sq);
    if(list.length===1){doMove(list[0],side);return}
    chooseRoute(list,side);return}
  if(board[sq]!==0&&sideOf(board[sq])===side){
    sel=sq;destMap=new Map();
    for(const mv of genMoves(board,side)){
      if(mv.path[0]!==sq)continue;
      const d=mv.path[mv.path.length-1],list=destMap.get(d)||[];
      if(!list.some(x=>capMask(x)===capMask(mv)))list.push(mv);
      destMap.set(d,list);
    }
    dangerSet=new Set();
    if(showDanger()&&side===US())for(const[d,list]of destMap)if(list.every(m=>riskOf(m,side)))dangerSet.add(d);
    shown=null;render();return;
  }
  sel=null;destMap=new Map();render();
}
/* จุดแดง: เดินไปช่องนี้แล้วเสี่ยงเสียหมาก (โดนกินทันทีโดยกินคืนได้น้อยกว่า หรือโดนส่งหมากล่อแล้วกินคืนรวด) */
function showDanger(){return mode==="spar"&&!clock&&!drill}
function maxCap(b,side){let m=0;for(const c of genCaptures(b,side))if(c.n>m)m=c.n;return m}
function riskOf(mv,side){
  const after=applyMove(board,mv,side),foe=-side;
  const theirs=genCaptures(after,foe);
  if(theirs.length){for(const c of theirs){if(maxCap(applyMove(after,c,foe),side)<c.n)return true}return false}
  for(const m1 of genMoves(after,foe)){
    const a2=applyMove(after,m1,foe),ours=genCaptures(a2,side);
    if(!ours.length)continue;
    if(ours.every(o=>maxCap(applyMove(a2,o,side),foe)>o.n))return true;
  }
  return false;
}
function chooseRoute(list,side){
  const r=$("result");r.className="result";delete r.dataset.live;
  r.innerHTML='<p class="sub">ไปช่องนี้ได้หลายเส้นทาง เลือกให้ตรงกับที่เดินจริง</p>';
  list.sort((a,b)=>b.n-a.n).forEach(mv=>{const b=document.createElement("button");b.className="altrow";
    b.innerHTML='<span class="mv">'+moveText(mv)+'</span><span class="sc">กิน '+mv.n+' ตัว · ช่อง '+mv.caps.join(", ")+'</span>';
    b.onmouseenter=b.onfocus=()=>{shown=mv;render(false)};
    b.onclick=()=>doMove(mv,side);r.appendChild(b)});
}
function endCheck(){
  const side=toMove();
  if(genMoves(board,side).length)return false;
  const weLost=(side===US());
  if(mode==="spar"){
    if(drill)sparFinish(weLost?-1:1,weLost?"ยังไม่ผ่าน":"ผ่านโจทย์!",weLost?"เราเดินต่อไม่ได้แล้ว":"เขาเดินต่อไม่ได้แล้ว เก่งมากครับ");
    else sparFinish(weLost?-1:1,weLost?"แพ้":"ชนะ!",weLost?"เราเดินต่อไม่ได้แล้ว":"เครื่องเดินต่อไม่ได้แล้ว");
    return true;
  }
  recordResult(weLost?-1:1);
  const r=$("result");
  r.className="result empty";
  r.innerHTML=weLost?'<span style="color:var(--bad)">จบเกม เราเดินต่อไม่ได้ แพ้ครับ · จำไว้แล้ว</span>'
                    :'<span style="color:var(--good)">จบเกม เขาเดินต่อไม่ได้ เราชนะ · จำไว้แล้ว</span>';
  return true;
}
function doMove(mv,side){
  if(viewing)exitView();
  const before=Int8Array.from(board);
  const tm=(mode==="spar"&&side===US()&&turnStartTs)?Date.now()-turnStartTs:0;
  history.push({b:before,t:turnIsUs,k:gameKeys.slice(),o:ourKeys.length,n:moveNo,mv:pk(mv),s:side,tm});
  if(history.length>400)history.shift();
  const isMan=Math.abs(board[mv.path[0]])===1;
  gameKeys.push(curKey());
  board=applyMove(board,mv,side);moveNo++;
  if(mv.n||isMan)gameKeys=[];          // กินหรือเดินหมากธรรมดา ตำแหน่งเดิมกลับมาไม่ได้อีก
  if(side===US()&&mode!=="spar")ourKeys.push(String(hashOf(board,-side)));
  turnIsUs=!turnIsUs;
  if(mode==="spar"){
    if(side===US()){spar.last=pk(mv);spar.coach=null;spar.reply=null;spar.waiting=true;spar.t0=Date.now();clockSwitch("them")}
    else{spar.reply=pk(mv);spar.waiting=false;clockSwitch("us");turnStartTs=Date.now()}
  }
  syncTurn();clearAnalysis();render();saveGame();
  if(endCheck())return;
  if(mode==="spar"){
    if(side===US()&&drill&&drillCheck())return;
    if(sparDrawCheck())return;
    if(side===US())sparRequest(before,mv);else startPonder();
    renderSparPanel();render(false);
    return;
  }
  if(autoThink&&mode==="play"&&turnIsUs)runAnalysis();
  else startPonder();
}
function clearAnalysis(){
  stopPonder();stopThinking();
  if(review){if(!review.done)send({cmd:"stop",what:"review"});review=null}
  sel=null;destMap=new Map();shown=null;dangerSet=new Set();
  const r=$("result");delete r.dataset.live;
  if(mode==="spar"){renderSparPanel();return}
  r.className="result empty";
  r.textContent=mode==="edit"?"แตะช่องเพื่อวางหรือลบหมาก แล้วเลือกโหมดวิเคราะห์หรือซ้อม"
    :"แตะหมากเพื่อดูตาเดิน หรือกดปุ่มด้านบนให้คำนวณให้";
}

/* ================= ความจำข้ามเกม ================= */
function loadBook(){const v=lsGet("makhos_book_v2");BOOK=(v&&typeof v==="object")?v:{};updateBookInfo()}
function saveBook(){
  const ks=Object.keys(BOOK);
  if(ks.length>30000)for(const k of ks.slice(0,ks.length-25000))delete BOOK[k];
  lsSet("makhos_book_v2",BOOK);updateBookInfo();
}
function updateBookInfo(){
  const el=$("bookInfo");
  if(el)el.textContent="จำตำแหน่งไว้ "+Object.keys(BOOK).length+" แบบ"+(LS?"":" (เฉพาะรอบนี้)");
}
function recordResult(r){
  if(r!==0)for(const k of ourKeys){const e=BOOK[k]||(BOOK[k]=[0,0]);r>0?e[0]++:e[1]++}
  ourKeys=[];saveBook();saveGame();
}
/* ปรับลำดับด้วยความจำและการสลับแนว "เฉพาะในกลุ่มตาที่พิสูจน์แล้วว่าดีใกล้เคียงตาดีสุด" เท่านั้น
   ตาที่อยู่นอกกลุ่มนี้ไม่มีวันถูกดันขึ้นมาแทน (ของเดิมหักคะแนนตาดีสุดได้ถึง 90 จนไปหยิบตาที่แย่กว่าเกือบหนึ่งตัวมาเล่น)
   การสุ่มสลับแนวทำเฉพาะช่วงเปิดเกม: ทดสอบแล้วว่าสุ่มทั้งเกมเสียความแรงมาก ส่วนเปิดเกมต่างกันก็พาไปเกมที่ต่างกันอยู่แล้ว */
const NEAR_SPAN=10,VARY_SPAN=6,VARY_PLIES=10;
function wantVary(){return varyOn&&moveNo<VARY_PLIES}
function wantLearn(){return learnOn&&mode==="play"&&Object.keys(BOOK).length>0}
function bookAdjust(scored,side){
  if(side!==US())return scored;
  const top=scored[0].sc;
  if(Math.abs(top)>MATE/2)return scored;
  const near=[],rest=[];
  for(const it of scored)((it===scored[0]||it.near)?near:rest).push(it);
  if(near.length<2)return scored;
  const vary=wantVary(),learn=wantLearn();
  for(const it of near){
    let key=it.sc;
    if(learn){
      const e=BOOK[String(hashOf(applyMove(board,it.mv,side),-side))];
      if(e)key+=Math.max(-90,Math.min(90,(e[0]-e[1])*30));          // แนวที่เคยแพ้ถอยไปท้ายกลุ่ม แนวที่เคยชนะขึ้นหน้า
    }
    if(vary&&it.sc>=top-VARY_SPAN)key+=Math.random()*VARY_SPAN;      // ตาที่คะแนนแทบเท่ากัน สุ่มสลับ ไม่เปิดเกมซ้ำแบบเดิมทุกครั้ง
    it.key=key;
  }
  near.sort((a,b)=>b.key-a.key);
  return near.concat(rest);
}

/* ================= ENGINE (คิดใน Web Worker หน้าจอไม่ค้าง) ================= */
function localEngine(){
  const h=engineHost(m=>setTimeout(()=>onEngine(m),0));
  return {send:m=>setTimeout(()=>h(m),0),local:true};
}
function makeEngine(){
  try{
    const src=$("engineSrc").textContent+
      "\n;const __h=engineHost(m=>postMessage(m));onmessage=e=>__h(e.data);";
    const url=URL.createObjectURL(new Blob([src],{type:"text/javascript"}));
    const w=new Worker(url);
    w.onmessage=e=>onEngine(e.data);
    w.onerror=ev=>{if(ev&&ev.preventDefault)ev.preventDefault();
      try{w.terminate()}catch(_){}
      ENG=localEngine();sendConfig();
      if(job){if(job.kind==="ponder")job=null;else send(job.msg)}};
    return {send:m=>w.postMessage(m),local:false};
  }catch(e){return localEngine()}
}
function send(m){if(!ENG)ENG=makeEngine();ENG.send(m)}
function sendConfig(){send({cmd:"config",rules:Object.assign({},RULES),style:Object.assign({},STYLE)})}
function onEngine(m){
  if(m.type==="plan"){if(m.id===planId)showPlan(m.line);return}
  if(m.type==="traps"){if(m.id===trapId)showTraps(m);return}
  if(m.type==="alt"){if(altCtx&&m.id===altCtx.id&&altCtx.map)paintAlt(altCtx.map[m.i],m.sc);return}
  if(m.type==="altsDone"){if(altCtx&&m.id===altCtx.id&&altCtx.map)for(const i of altCtx.map){          // ตรวจไม่ทัน: บอกเท่าที่รู้จริง
      const t=$("result").querySelector('.altrow[data-alt="'+i+'"] .sc');if(t&&/กำลังตรวจ/.test(t.textContent))t.textContent="ไม่ดีกว่าตาแรก"}return}
  if(m.type==="tb")return;
  if(m.type==="reply"){onReply(m);return}
  if(m.type==="judge"){if(review&&m.id===review.deepId)onDeep(m);else onJudge(m);return}
  if(m.type==="evalItem"||m.type==="reviewItem"||m.type==="reviewDone"){onReview(m);return}
  if(!job||m.id!==job.id)return;
  if(job.kind==="ponder"){if(m.type==="done")job=null;return}
  if(m.type==="progress")showLive(m,job.side);
  else if(m.type==="done")finish(m,job.side);
}
/* ตารางท้ายเกม: ถอดจาก base64+gzip ในหน้า แล้วส่งให้ worker */
async function loadTB(){
  try{
    const el=$("tbData");
    if(!el||typeof DecompressionStream==="undefined"){TB_STATE="unsupported";updateTBInfo();return}
    const bin=atob(el.textContent.trim()),u=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);
    const ds=new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"));
    const buf=new Uint8Array(await new Response(ds).arrayBuffer());
    if(!tbSet(buf)){TB_STATE="unsupported";updateTBInfo();return}
    TB_READY=true;TB_STATE="ready";
    send({cmd:"tb",data:buf.slice()});
  }catch(e){TB_STATE="unsupported"}
  updateTBInfo();
}
function updateTBInfo(){const el=$("tbInfo");if(!el)return;
  el.textContent=TB_STATE==="loading"?"กำลังโหลด…":TB_STATE==="unsupported"?"เบราว์เซอร์นี้ใช้ไม่ได้":
    (tbFull()?"พร้อมใช้ · รู้ผลแน่นอนเมื่อเหลือหมากรวมไม่เกิน 4 ตัว (ทั้งเบี้ยและฮอส)":
     tbRulesOk()&&tbKings(1,1,0)>=0?"พร้อมใช้เฉพาะฮอสล้วน เพราะกติกาเบี้ยไม่ตรงกับค่าตั้งต้น":"ปิดอยู่ เพราะกติกาไม่ตรงกับค่าตั้งต้น")}

/* ================= ANALYSIS ================= */
function verdict(s){
  /* เสมอจากการเดินซ้ำถูกรายงานเป็น ±contempt: ต้องไม่ไปตกในช่วง "ได้เปรียบ/เสียเปรียบ" */
  const band=Math.max(100,RULES.contempt);
  if(s>MATE/2)return["ชนะแน่ ถ้าเดินตามนี้","win"];
  if(s<-MATE/2)return["ตำแหน่งนี้แพ้ ถ้าเขาเล่นถูก","lose"];
  if(s>300)return["เราได้เปรียบมาก","win"];
  if(s>band)return["เราได้เปรียบ","win"];
  if(s>=-band)return["สูสี",""];
  if(s>-300)return["เราเสียเปรียบ","lose"];
  return["เราเสียเปรียบมาก","lose"];
}
function stopPonder(){if(job&&job.kind==="ponder"){send({cmd:"stop"});job=null}}
function startPonder(){
  if(!ponderOn||mode==="edit"||job||review||viewing)return;
  if(mode==="spar"&&(spar.over||!turnIsUs||spar.replyId))return;
  if(!ENG)ENG=makeEngine();
  if(ENG.local)return;                       // ไม่มี worker ไม่คิดล่วงหน้า เพื่อไม่ให้หน้าจอหน่วง
  const side=toMove();if(!genMoves(board,side).length)return;
  const id=++reqId;
  const msg={cmd:"analyse",id,board:Array.from(board),side,ms:30000,hist:gameKeys.slice(),ponder:true,slice:100};
  job={id,kind:"ponder",side,msg};send(msg);
}
function stopThinking(){
  if(job&&job.kind==="think"){send({cmd:"stop"});job=null}
  pendingMove=null;
  const g=$("btnGo");if(g)g.classList.remove("apply");
  syncTurn();
}
function runAnalysis(){
  if(viewing)exitView();
  const side=toMove();
  stopPonder();stopThinking();
  if(review){if(!review.done)send({cmd:"stop",what:"review"});review=null}
  if(!genMoves(board,side).length){showFinal({moves:[],depth:0},side);return}
  if(!ENG)ENG=makeEngine();
  const id=++reqId;
  const msg={cmd:"analyse",id,board:Array.from(board),side,ms:LEVELS[lvIdx],
             hist:gameKeys.slice(),slice:ENG.local?50:120,
             margin:(side===US()&&(wantVary()||wantLearn()))?NEAR_SPAN:0};
  job={id,kind:"think",side,msg};
  $("btnGo").textContent="กำลังคิด…";
  send(msg);
}
function finish(m,side){
  job=null;
  let scored=m.moves.map(x=>({mv:{path:x.path,caps:x.caps,n:x.n},sc:x.sc,near:!!x.near}));
  if(scored.length>1)scored=bookAdjust(scored,side);
  showFinal({moves:scored,depth:m.depth,seldepth:m.seldepth,forced:m.forced,nodes:m.nodes},side);
  if(scored.length){setPending(scored[0].mv,side,false);requestPlan(scored[0].mv,side);requestAlts(scored,side,m.depth);
    requestTraps(scored[0].mv,side,scored[0].sc,m.depth)}
  else syncTurn();
}
function requestPlan(mv,side){
  const after=applyMove(board,mv,side);
  const per=Math.min(200,Math.max(40,Math.round(LEVELS[lvIdx]/10)));
  planId++;
  send({cmd:"plan",id:planId,board:Array.from(after),side:-side,steps:4,per:ENG&&ENG.local?Math.min(per,60):per});
}
function showPlan(line){
  const box=$("planLine");if(!box)return;
  if(!line.length){box.parentElement.remove();return}
  box.classList.remove("wait");
  box.innerHTML=line.map(x=>x.end?'<span class="me">อีกฝ่ายเดินต่อไม่ได้</span>'
      :'<span class="'+(x.side===US()?"me":"op")+'">'+moveText(x.mv)+'</span>')
    .join(' <span style="color:var(--muted)">›</span> ');
  const t=comboNote(line);
  if(t){const ul=$("result").querySelector("ul.notes");
    if(ul&&!ul.querySelector(".combo")){const li=document.createElement("li");li.className="ok combo";li.textContent=t;ul.insertBefore(li,ul.firstChild);
      /* การที่เขากินได้ทันทีเป็นส่วนหนึ่งของแผน ไม่ใช่เรื่องต้องระวัง */
      if(/^จังหวะล่อกิน/.test(t))for(const w of ul.querySelectorAll("li.warn"))if(/^ระวัง เขากินกลับได้ทันที/.test(w.textContent))w.remove()}}
}
/* อ่านแนวเกมหลังตาที่แนะนำ: ถ้าเป็นจังหวะล่อกิน (ยอมให้กินก่อนแล้วกินคืนมากกว่า) หรือได้กินฟรี บอกให้เห็นแผน */
function comboNote(line){
  const mv=pendingMove;if(!mv||pendingSide!==US()||!line.length||line[0].end||!line[0].mv)return "";
  const a=line[0].mv,b=line[1]&&line[1].mv,c=line[2]&&line[2].mv,d=line[3]&&line[3].mv;
  if(!mv.n&&a.n>0&&b&&b.n>a.n)return "จังหวะล่อกิน: เขาถูกบังคับกิน "+a.n+" ตัว แล้วเรากินคืน "+b.n+" ตัว";
  if(mv.n&&a.n>0&&b&&b.n>0&&mv.n+b.n>a.n+(c&&c.n?c.n:0))return "แลกแล้วได้กำไร: เรากินรวม "+(mv.n+b.n)+" ตัว เขากินได้ "+(a.n+(c&&c.n?c.n:0))+" ตัว";
  if(!mv.n&&!a.n&&b&&b.n>=2)return "วางกับดัก: ถ้าเขาเดิน "+moveText(a)+" เรากินได้ "+b.n+" ตัว";
  if(!mv.n&&!a.n&&b&&!b.n&&c&&c.n>0&&d&&d.n>c.n)return "เตรียมจังหวะล่อกินในอีกสองตา: ได้คืน "+d.n+" ต่อ "+c.n;
  return "";
}
function setPending(mv,side,live){
  pendingMove=mv;pendingSide=side;
  const g=$("btnGo");
  g.classList.add("apply");g.disabled=false;g.hidden=false;
  g.innerHTML='<span class="mv">'+(side===US()?"เดินตามนี้ · ":"ให้เขาเดิน · ")+moveText(mv)+'</span>'+
    (live?'<small>ยังคิดต่ออยู่ กดได้เลยถ้ารีบ</small>':'');
}
/* ---- แสดงคำตอบระหว่างคิด ---- */
function showLive(m,side){
  const r=$("result");
  const mv={path:m.best.path,caps:m.best.caps,n:m.best.n};
  if(!r.dataset.live){
    r.className="result";r.dataset.live="1";
    r.innerHTML='<p class="headline" id="lvMove"></p><p class="sub" id="lvSub"></p>';
  }
  $("lvMove").textContent=moveText(mv);
  $("lvSub").textContent='กำลังคิด… ตอนนี้ดูที่ '+m.depth+' ตาล่วงหน้า · กดใช้ได้เลยถ้ารีบ';
  setPending(mv,side,true);
  shown=mv;sel=null;destMap=new Map();render(false);
}
/* แถวทางเลือก: sc = คะแนนจริงจากมุมฝ่ายที่เดิน หรือ null ถ้ายังรู้แค่ว่าไม่ดีกว่าตาแรก */
let altCtx=null, altId=0;
function paintAlt(i,sc){
  const row=$("result").querySelector('.altrow[data-alt="'+i+'"]');if(!row||!altCtx)return;
  const risk=row.querySelector(".risk"),txt=row.querySelector(".sc"),lost=+row.dataset.lost;
  if(sc===null){risk.className="risk "+(lost?"bad":"");risk.textContent=lost?"เสีย "+lost:"";
    txt.textContent="ไม่ดีกว่าตาแรก · กำลังตรวจ…";return}
  const clip=x=>Math.max(-1500,Math.min(1500,x)),drop=clip(altCtx.top)-clip(sc);
  const ours=altCtx.side===US()?sc:-sc,W=MATE/2;
  const worse=Math.abs(sc)>W||Math.abs(altCtx.top)>W?(sc<-W&&altCtx.top>=-W)||(altCtx.top>W&&sc<=W):drop>=60;
  /* ป้ายซ้าย: โดนกินทันทีกี่ตัว / ถ้าไม่โดนกินทันทีแต่คิดลึกแล้วแย่กว่าชัดเจน ก็ไม่เรียกว่าปลอดภัย */
  risk.className="risk "+(lost||worse?"bad":"ok");
  risk.textContent=lost?"เสีย "+lost:worse?"เสียเปรียบ":"ปลอดภัย";
  txt.textContent=verdict(ours)[0]+(Math.abs(sc)>W?"":drop>=30?" · แย่กว่าตาแรก "+(drop/100).toFixed(1)+" ตัว":" · พอ ๆ กับตาแรก");
}
function requestAlts(scored,side,depth){
  const need=[];scored.slice(1,5).forEach((x,i)=>{if(!x.near)need.push(i)});
  if(!need.length||!altCtx)return;
  altId=++reqId;altCtx.id=altId;altCtx.map=need;
  send({cmd:"alts",id:altId,board:Array.from(board),side,hist:gameKeys.slice(),depth,
        per:Math.min(700,Math.max(150,Math.round(LEVELS[lvIdx]/4))),moves:need.map(i=>altCtx.rows[i])});
}
/* กับดักในตาที่แนะนำ: เอนจินไล่ทุกตาตอบของเขาหลังเราเดิน แล้วบอกว่าตาไหนทำให้เขาเสียหมาก (เป็นข้อมูลให้เห็นแผน ไม่ได้เปลี่ยนตาที่แนะนำ) */
let trapId=0;
function requestTraps(mv,side,sc,depth){
  if(side!==US()||Math.abs(sc)>MATE/2||depth<6)return;
  trapId=++reqId;
  send({cmd:"traps",id:trapId,board:Array.from(board),side,mv:pk(mv),sc,depth,
        per:Math.min(450,Math.max(120,Math.round(LEVELS[lvIdx]/5)))});
}
function showTraps(m){
  const ul=$("result").querySelector("ul.notes");
  if(!ul||!m.items||!m.items.length||ul.querySelector(".trapnote"))return;
  const hid=m.items.filter(x=>x.hid),pickL=(hid.length?hid:m.items).slice().sort((a,b)=>b.gain-a.gain).slice(0,3);
  const gain=Math.min(...pickL.map(x=>x.gain));
  const li=document.createElement("li");li.className="ok trapnote";
  li.textContent=(hid.length?"กับดักซ่อน: ":"ถ้าเขาพลาด: ")+"ถ้าเขาเดิน "+pickL.map(moveText).join(" หรือ ")+
    " เราได้กำไรราว "+(gain>=1500?"หลายตัว":(gain/100).toFixed(1)+" ตัว")+"ขึ้นไป (เขาพลาดได้ "+m.items.length+" จาก "+m.n+" ทาง)";
  ul.appendChild(li);
}
function fmtNodes(n){return n>=1e6?(n/1e6).toFixed(1)+" ล้าน":n>=1e3?Math.round(n/1e3)+" พัน":String(n)}
function showFinal(res,side){
  const r=$("result");
  delete r.dataset.live;
  r.className="result";r.innerHTML="";
  if(!res.moves.length){
    r.className="result empty";
    r.innerHTML=side===US()?'<span style="color:var(--bad)">เราเดินไม่ได้เลย ตำแหน่งนี้คือแพ้</span>'
                           :'<span style="color:var(--good)">คู่ต่อสู้เดินไม่ได้เลย เราชนะแล้ว</span>';
    return;
  }
  const best=res.moves[0],mv=best.mv;
  const ours=side===US()?best.sc:-best.sc;
  let[txt,cls]=verdict(ours);
  const after=applyMove(board,mv,side);
  const foe=-side;
  const backBite=genCaptures(after,foe).reduce((m,x)=>Math.max(m,x.n),0);
  const foeMoves=genMoves(after,foe).length;
  const mobBefore=mobility(board,foe),mobAfter=mobility(after,foe);
  const repKey=hashOf(after,foe);
  const repeats=gameKeys.filter(x=>x===repKey).length;

  if(genCaptures(board,side).length)
    r.insertAdjacentHTML("beforeend",'<div class="banner gold">ตานี้มีทางกิน กติกาบังคับว่าต้องกิน</div>');
  if(repeats>=1&&side===US())
    r.insertAdjacentHTML("beforeend",'<div class="banner warn">ตานี้จะทำให้ตำแหน่งซ้ำอีกครั้ง เดินซ้ำครบ 3 ครั้งเกมจะเสมอ</div>');

  const tbNow=TB_READY?tbProbe(after,foe):-1;
  if(tbNow===0){txt="เสมอ";cls=""}                    // ตารางยืนยันว่าเสมอ: ไม่เรียกว่าได้เปรียบหรือเสียเปรียบ
  const depthTxt=(res.forced?"ตาบังคับ ไม่มีทางเลือกอื่น · ":"")+
    (tbNow>=0?"ตารางท้ายเกมยืนยันผล":
    "คิดล่วงหน้า "+res.depth+" ตา ลึกสุด "+(res.seldepth||res.depth)+
    (res.nodes>=1000?" · ดูไป "+fmtNodes(res.nodes)+" ตำแหน่ง":""));
  r.insertAdjacentHTML("beforeend",
    '<p class="headline">'+moveText(mv)+'</p>'+
    '<p class="sub">'+(side===US()?"ตาเรา":"คู่ต่อสู้น่าจะเดินแบบนี้")+
    ' · <b class="'+cls+'">'+txt+'</b> · '+depthTxt+'</p>');

  const notes=[];
  if(tbNow>0&&((tbNow-1)&1)===0){const left=(tbNow-1)/2+1;
    notes.push(["ok","ชนะได้ภายใน "+left+" ตาของ"+(side===US()?"เรา":"เขา")+" ถ้าเดินถูกทุกตา"]);}
  else if(tbNow===0)notes.push(["warn","ตำแหน่งนี้เสมอแน่นอน ต่อให้เดินต่ออีกนานก็ชนะไม่ได้"]);
  if(mv.n)notes.push(["ok","กิน "+mv.n+" ตัว ที่ช่อง "+mv.caps.join(", ")]);
  const dstRow=SQ_RC[mv.path[mv.path.length-1]][0];
  const toPromo=side===1?7-dstRow:dstRow;
  if(toPromo===0&&!isKing(board[mv.path[0]]))notes.push(["ok","ขึ้นเป็นฮอส"]);
  else if(toPromo<=2&&!isKing(board[mv.path[0]]))notes.push(["","เหลืออีก "+toPromo+" แถวก็เป็นฮอส"]);
  if(mobBefore-mobAfter>=2)notes.push(["ok","บีบทางเดินคู่ต่อสู้จาก "+mobBefore+" เหลือ "+mobAfter]);
  if(mv.n>=3)notes.push(["ok","กินรวด "+mv.n+" ตัวในตาเดียว"]);
  if(foeMoves===0)notes.push(["ok","คู่ต่อสู้เดินต่อไม่ได้เลย จบเกม"]);
  else if(foeMoves===1)notes.push(["ok","บังคับให้เขาเหลือทางเดินทางเดียว"]);
  else{
    const list=genMoves(after,foe);
    let trap=0;
    for(const m2 of list)if(genCaptures(applyMove(after,m2,foe),side).length)trap++;
    if(trap>0)notes.push([trap===list.length?"ok":"","เขาเหลือ "+list.length+" ทาง แต่ "+trap+
      " ทางเดินแล้วเรากินได้ทันที"+(trap===list.length?" ทุกทางติดกับ":"")]);
  }
  const biteRoutes=new Set(genCaptures(after,foe).map(x=>x.path[0]+">"+x.path[x.path.length-1]+":"+x.caps.slice().sort((a,b)=>a-b).join(","))).size;
  if(backBite>0)notes.push(["warn","ระวัง เขากินกลับได้ทันที"+(biteRoutes>1?" มี "+biteRoutes+" ทาง มากสุด "+backBite+" ตัว":" "+backBite+" ตัว")]);
  else notes.push(["ok","เดินแล้วปลอดภัย เขากินกลับไม่ได้"]);
  const ul=document.createElement("ul");ul.className="notes";
  notes.slice(0,4).forEach(([k,t])=>{const li=document.createElement("li");
    li.className=k;li.textContent=t;ul.appendChild(li)});
  r.appendChild(ul);

  r.insertAdjacentHTML("beforeend",
    '<div class="plan"><span>ถ้าทุกฝ่ายเล่นดีที่สุด เกมจะเดินต่อแบบนี้</span>'+
    '<div class="line wait" id="planLine">กำลังคำนวณ…</div></div>');

  if(res.moves.length>1){
    const box=document.createElement("div");box.className="alts";
    box.innerHTML="<span>ทางเลือกอื่น</span>";
    /* คะแนนของตาอื่นจากการค้นหาหลักเป็นแค่ขอบบน ("ไม่ดีกว่าตาแรก") จึงยังไม่ตัดสินว่าดีหรือปลอดภัย
       จนกว่าเอนจินจะค้นตานั้นจริง ๆ (คำสั่ง alts) แล้วค่อยเติมผลทีละแถว ; ตาที่พิสูจน์แล้วว่าดีใกล้เคียง (near) มีคะแนนจริงอยู่แล้ว */
    const alts=res.moves.slice(1,5);
    alts.forEach((m,i)=>{
      const lost=genCaptures(applyMove(board,m.mv,side),-side).reduce((a,x)=>Math.max(a,x.n),0);
      const btn=document.createElement("button");btn.className="altrow";btn.dataset.alt=i;btn.dataset.lost=lost;
      btn.innerHTML='<span class="mv">'+moveText(m.mv)+'</span><span class="risk"></span><span class="sc"></span>';
      btn.onclick=()=>{shown=m.mv;render()};
      box.appendChild(btn);
    });
    r.appendChild(box);
    altCtx={top:best.sc,side,rows:alts.map(m=>pk(m.mv))};
    alts.forEach((m,i)=>paintAlt(i,m.near?m.sc:null));
  }
  shown=mv;sel=null;destMap=new Map();render();
}

/* ================= โค้ช: ให้เกรดตาที่เดิน ================= */
function grade(bestSc,playedSc){
  const W=MATE/2,clip=x=>Math.max(-1500,Math.min(1500,x));
  if(bestSc>W&&playedSc<=W)return["ทิ้งทางชนะ","bad",0];
  if(playedSc<-W&&bestSc>=-W)return["เดินเข้าทางแพ้","bad",0];
  const drop=clip(bestSc)-clip(playedSc);
  if(bestSc>=200&&Math.abs(playedSc)<60)return["ปล่อยให้เกมเสมอ","warn",drop];
  if(drop<=15)return["ดีที่สุด","good",drop];
  if(drop<=60)return["ดี","good",drop];
  if(drop<=150)return["คลาดเคลื่อน","warn",drop];
  return["พลาด","bad",drop];
}
function coachHTML(mv,res){
  if(!res)return "";
  const[g,cls,drop]=grade(res.bestSc,res.playedSc);
  const same=sameMove(res.best,mv);
  let sub=same?"ตรงกับตาที่เครื่องเลือก":(drop<=15?"ดีพอ ๆ กับ "+moveText(res.best):"ตาที่ดีกว่า: "+moveText(res.best));
  if(!same&&drop>60)sub+=" · เสียเปรียบเพิ่มราว "+(drop/100).toFixed(1)+" ตัว";
  return '<div class="coach">ตาที่แล้ว <b>'+moveText(mv)+'</b><span class="tag '+cls+'">'+g+'</span><small>'+sub+'</small>'+trapHTML(res.line)+'</div>';
}
/* อ่านแนวที่เขาลงโทษ: เขากินทันที / ส่งหมากล่อแล้วกินรวด / ได้จังหวะบีบ */
function trapKind(line){
  if(!line||!line.length||line[0].end||!line[0].mv)return null;
  if(line[0].mv.n>0)return "hang";
  if(line.length>=3&&line[1].mv&&line[1].mv.n>0&&line[2].mv&&line[2].mv.n>line[1].mv.n)return "bait";
  return "slow";
}
const TRAPTXT={hang:"เดินแล้วเปิดให้เขากินได้ทันที",
  bait:"หลุมพราง: เขาส่งหมากให้เรากิน (บังคับกิน) แล้วกินคืนรวด",
  slow:"ไม่เสียหมากทันที แต่เขาได้จังหวะบีบต่อ"};
function lineText(line){return line.map(x=>x.end?"อีกฝ่ายเดินต่อไม่ได้":(x.side===US()?"เรา ":"เขา ")+moveText(x.mv)).join(" › ")}
function trapHTML(line){const k=trapKind(line);if(!k)return "";
  return '<small class="trap '+k+'">'+TRAPTXT[k]+'</small><small>ถ้าเขาตอบถูก: '+lineText(line)+'</small>'}

/* ================= โหมดซ้อมกับเครื่อง ================= */
function sparStatsGet(){const s=lsGet("makhos_spar_v1");
  return(s&&Array.isArray(s.lv)&&s.lv.length===4)?s:{lv:[0,1,2,3].map(()=>({w:0,d:0,l:0})),drill:{ok:0,fail:0}}}
function sparStatsAdd(r){const s=sparStatsGet();
  if(drill){r>0?s.drill.ok++:s.drill.fail++}
  else{const e=s.lv[sparLv];r>0?e.w++:r<0?e.l++:e.d++}
  lsSet("makhos_spar_v1",s);updateSparStats()}
function updateSparStats(){const el=$("sparStats");if(!el)return;const s=sparStatsGet(),e=s.lv[sparLv];
  el.textContent="สถิติระดับ"+SPAR[sparLv].name+": ชนะ "+e.w+" เสมอ "+e.d+" แพ้ "+e.l+
    " · โจทย์ผ่าน "+s.drill.ok+" จาก "+(s.drill.ok+s.drill.fail)}
function renderSparPanel(){
  if(mode!=="spar")return;
  const r=$("result");delete r.dataset.live;r.className="result";
  let h="";
  if(drill)h+='<div class="banner gold">'+drill.label+'</div>';
  if(spar.over){
    h+='<p class="headline">'+spar.over.title+'</p><p class="sub">'+spar.over.sub+'</p>';
  }
  if(spar.last&&clock&&!spar.over){
    h+='<div class="coach">ตาที่แล้ว <b>'+moveText(spar.last)+'</b><small>กำลังจับเวลา โค้ชจะสรุปให้หลังจบเกม</small></div>';
  }else if(spar.last){
    if(drill&&spar.coach)h+=spar.coach;
    else if(spar.coach)h+=coachHTML(spar.last,spar.coach);
    else if(!spar.over)h+='<div class="coach">ตาที่แล้ว <b>'+moveText(spar.last)+'</b><small>กำลังตรวจ…</small></div>';
  }
  if(!spar.over){
    if(spar.waiting)h+='<p class="sub">เครื่องกำลังคิด…</p>';
    else if(spar.reply)h+='<p class="sub">เครื่องเดิน <b>'+moveText(spar.reply)+'</b> · ถึงตาเรา</p>';
    else if(!spar.last)h+='<p class="sub">'+(!turnIsUs?"เครื่องกำลังคิด…":clock?"จับเวลาแล้ว นาฬิกาเราเดินตั้งแต่ตอนนี้ จบเกมแล้วโค้ชจะสรุปให้ทุกตา":"ตาเรา แตะหมากเพื่อเดิน เครื่องจะเดินตอบและบอกว่าตาที่เราเดินดีแค่ไหน")+'</p>';
  }
  if(drill&&spar.over)h+='<div class="btnrow"><button class="btn2" id="btnRetry">ลองโจทย์นี้ใหม่</button><button class="btn2" id="btnNextDrill">โจทย์ใหม่</button></div>';
  r.innerHTML=h;
  if(drill&&spar.over){$("btnRetry").onclick=retryDrill;$("btnNextDrill").onclick=newDrill}
  if(spar.reply&&!spar.waiting&&!sel)shown=spar.reply;
}
function sparFinish(res,title,sub){
  const wasTimed=!!clock;clockStop();
  spar.over={title,sub,res};spar.waiting=false;spar.replyId=0;spar.judgeId=0;
  sparStatsAdd(res);stopPonder();syncTurn();renderSparPanel();render(false);
  if(wasTimed&&history.some(h=>h.mv&&h.s===US()))setTimeout(()=>{if(mode==="spar"&&spar.over)startReview(title+" · "+sub)},700);
}
function sparDrawCheck(){
  const k=curKey();
  if(gameKeys.filter(x=>x===k).length>=2){sparFinish(0,"เสมอ","ตำแหน่งเดิมซ้ำครบ 3 ครั้ง");return true}
  if(TB_READY&&tbRulesOk()&&tbProbe(board,toMove())===0){
    sparFinish(0,"เสมอ","เหลือฮอสน้อยแล้ว ตารางท้ายเกมยืนยันว่าไม่มีใครชนะได้");return true}
  return false;
}
function engineMs(L){return clock?Math.min(L.ms,Math.max(120,Math.round(clock.them/25))):L.ms}
function sparRequest(before,mv){
  const L=SPAR[sparLv];
  spar.replyId=++reqId;
  send({cmd:"reply",id:spar.replyId,board:Array.from(board),side:THEM(),
        level:{ms:engineMs(L),maxDepth:L.maxDepth,temp:L.temp},hist:gameKeys.slice()});
  if(!drill&&!clock){spar.judgeId=++reqId;
    send({cmd:"judge",id:spar.judgeId,board:Array.from(before),side:US(),mv:pk(mv),ms:JUDGE_MS,hist:[]});}
}
function sparEngineMove(){
  if(mode!=="spar"||turnIsUs||spar.over)return;
  if(!genMoves(board,THEM()).length){endCheck();return}
  stopPonder();
  spar.waiting=true;spar.t0=Date.now();
  const L=SPAR[sparLv];spar.replyId=++reqId;
  send({cmd:"reply",id:spar.replyId,board:Array.from(board),side:THEM(),
        level:{ms:engineMs(L),maxDepth:L.maxDepth,temp:L.temp},hist:gameKeys.slice()});
  syncTurn();renderSparPanel();
}
function onReply(m){
  if(mode!=="spar"||m.id!==spar.replyId)return;
  if(!m.mv){spar.replyId=0;endCheck();return}
  const id=m.id,mv={path:m.mv.path,caps:m.mv.caps,n:m.mv.n};
  if(clock&&clock.run==="them"){clockSettle();clock.run=null;updateClocks()}   // หยุดนาฬิกาเครื่องตอนได้คำตอบ
  const wait=Math.max(0,450-(Date.now()-spar.t0));
  setTimeout(()=>{if(mode!=="spar"||spar.replyId!==id||turnIsUs)return;spar.replyId=0;doMove(mv,THEM())},wait);
}
function onJudge(m){
  if(m.id!==spar.judgeId)return;spar.judgeId=0;
  spar.coach=m.res||null;
  if(mode==="spar"&&!(job&&job.kind==="think")&&!pendingMove&&!$("result").querySelector("#planLine"))renderSparPanel();
}
function newSparGame(engineFirst){drill=null;startPos();updateSparStats();
  if(engineFirst===true){turnIsUs=false;syncTurn();saveGame()}
  clockStart();syncTurn();renderSparPanel();
  if(engineFirst===true)sparEngineMove()}

/* ---- นาฬิกา: ลดลงอย่างเดียว ไม่มีเวลาเพิ่ม ---- */
function clockStart(){
  if(mode!=="spar"||!clockSec||drill){clock=null;updateClocks();return}
  clock={us:clockSec*1000,them:clockSec*1000,run:turnIsUs?"us":"them",t:Date.now()};
  turnStartTs=Date.now();updateClocks();
}
function clockSettle(){if(!clock||!clock.run)return;const now=Date.now();clock[clock.run]-=now-clock.t;clock.t=now}
function clockSwitch(to){if(!clock)return;clockSettle();clock.run=to;clock.t=Date.now();updateClocks()}
function clockStop(){if(!clock)return;clockSettle();clock.run=null;updateClocks()}
function fmtClock(ms){ms=Math.max(0,ms);const s=Math.ceil(ms/1000),m=Math.floor(s/60),r=s%60;
  return ms<10000?(ms/1000).toFixed(1):m+":"+String(r).padStart(2,"0")}
function updateClocks(){
  const box=$("clocks");if(!box)return;
  box.hidden=!clock;if(!clock)return;
  for(const[k,id]of[["us","clkUs"],["them","clkThem"]]){const el=$(id);
    el.querySelector("b").textContent=fmtClock(clock[k]);
    el.className="clk "+k+(clock.run===k?" on":"")+(clock[k]<20000?" low":"");}
}
setInterval(()=>{
  if(!clock||!clock.run||document.hidden)return;
  clockSettle();
  if(clock.run==="us"&&clock.us<=0){clock.us=0;sparFinish(-1,"หมดเวลา","เวลาของเราหมดก่อน");return}
  if(clock.run==="them"&&clock.them<=0){clock.them=0;spar.replyId=0;sparFinish(1,"ชนะ!","เวลาของเครื่องหมดก่อน");return}
  updateClocks();
},200);
document.addEventListener("visibilitychange",()=>{       // สลับไปแอปอื่น นาฬิกาหยุดรอ
  if(!clock||!clock.run)return;
  if(document.hidden)clockSettle();else clock.t=Date.now();
});

/* ---- โจทย์ท้ายเกม (สุ่มจากตารางท้ายเกม) ---- */
function unrank(r,k){const out=[];for(let i=k;i>=1;i--){let s=i;while(s<32&&BIN[s][i]<=r)s++;out.push(s);r-=BIN[s-1][i]}return out.reverse()}
function newDrill(){
  if(viewing)exitView();
  if(!TB_READY){flashResult("ตารางท้ายเกมยังไม่พร้อม หรือเบราว์เซอร์นี้ใช้ไม่ได้");return}
  if(!tbRulesOk()){flashResult("โจทย์ใช้ได้เมื่อกติกาตรงกับค่าตั้งต้นเท่านั้น (ฮอสบินได้ กินแล้วลงช่องถัดไป ไม่บังคับกินมากสุด)");return}
  const key=$("drillType").value,D=DRILLS[key];
  const nb=BIN[32][D.b],size=BIN[32][D.a]*nb;
  for(let tries=0;tries<300000;tries++){
    const i=Math.floor(Math.random()*size),v=tbKings(D.a,D.b,i);if(!(v>0))continue;
    const d=v-1;if(!(d&1)||d<D.min||d>D.max)continue;
    const ws=unrank(Math.floor(i/nb),D.a),bs=unrank(i%nb,D.b);
    if(ws.some(s=>bs.includes(s)))continue;
    const bd=new Int8Array(33);for(const s of ws)bd[s]=US()*2;for(const s of bs)bd[s]=THEM()*2;
    if(genCaptures(bd,US()).length)continue;             // ตาแรกต้องเป็นตาเดินเงียบ ไม่ใช่ตากินบังคับ
    if(mode!=="spar"){mode="spar";setSeg("segMode","spar");applyModeUI()}
    const left=(d+1)/2;
    drill={key,start:Array.from(bd),left,label:"โจทย์"+D.name+": ตาเราเดิน ชนะได้ภายใน "+left+" ตาของเรา เครื่องจะแก้ทางเต็มที่"};
    loadDrillBoard();return;
  }
  flashResult("หาโจทย์ไม่เจอ ลองกดใหม่อีกครั้ง");
}
function loadDrillBoard(){
  board=Int8Array.from(drill.start);drill.cur=drill.left;
  history=[];gameKeys=[];ourKeys=[];moveNo=0;turnIsUs=true;spar=newSparState();
  clearAnalysis();syncTurn();render();saveGame();
}
function retryDrill(){if(drill)loadDrillBoard()}
function drillCheck(){                                   // เรียกหลังเราเดิน (ตาเขา)
  const t=tbProbe(board,THEM());
  if(t<0)return false;
  if(t===0){spar.coach='<div class="coach">ตาที่แล้ว <b>'+moveText(spar.last)+'</b><span class="tag bad">หลุดทางชนะ</span><small>ตำแหน่งนี้กลายเป็นเสมอแล้ว</small></div>';
    sparFinish(-1,"ยังไม่ผ่าน","ตาที่แล้วทำให้ทางชนะหายไป ลองใหม่ หรือกดขอคำใบ้ดูทางที่ถูก");return true}
  const d=t-1;
  if(d&1){spar.coach='<div class="coach">ตาที่แล้ว <b>'+moveText(spar.last)+'</b><span class="tag bad">พลิกเป็นแพ้</span></div>';
    sparFinish(-1,"ยังไม่ผ่าน","ตาที่แล้วเปิดทางให้เขากลับมาชนะ");return true}
  const left=d/2;
  const best=left<drill.cur;
  spar.coach='<div class="coach">ตาที่แล้ว <b>'+moveText(spar.last)+'</b><span class="tag '+(best?"good":"warn")+'">'+
    (best?"ทางที่สั้นที่สุด":"ยังชนะ แต่อ้อม")+'</span><small>ยังอยู่ในทางชนะ อีกไม่เกิน '+left+' ตาของเรา</small></div>';
  drill.cur=left;
  return false;
}
function flashResult(t){const r=$("result");r.className="result empty";r.textContent=t}

/* ================= ทบทวนเกม (มองทั้งเกม หาจุดเปลี่ยน แล้วตรวจลึก) ================= */
const EVAL_MS=200;
const clipSc=x=>Math.max(-800,Math.min(800,x));
function startReview(banner){
  if(viewing)exitView();
  const plies=[];
  history.forEach(h=>{if(h.mv&&(h.s===1||h.s===-1))plies.push({board:Array.from(h.b),side:h.s,mv:h.mv,no:h.n+1,tm:h.tm||0})});
  if(!plies.some(p=>p.side===US())){flashResult("ยังไม่มีตาที่เราเดินในเกมนี้ ใส่ตาเดินของทั้งสองฝ่ายในเกมที่เพิ่งเล่นก่อน แล้วค่อยกดทบทวน");return}
  stopPonder();stopThinking();
  if(review&&!review.done)send({cmd:"stop",what:"review"});
  const items=plies.map(p=>({board:p.board,side:p.side}));
  items.push({board:Array.from(board),side:toMove()});          // ตำแหน่งสุดท้าย
  review={id:++reqId,plies,ev:[],best:[],phase:"eval",deep:{},queue:[],deepId:0,done:false,sel:-1,turn:-1,surprise:[],
          banner:typeof banner==="string"?banner:"",n:items.length,deepMs:Math.min(6000,Math.max(3000,LEVELS[lvIdx]*2))};
  send({cmd:"review",kind:"eval",id:review.id,items,ms:EVAL_MS});
  renderReview();
}
/* คะแนนจากมุมของเรา ก่อนตาที่ i (i = จำนวนตาทั้งหมด คือตำแหน่งสุดท้าย) */
function evUs(i){const R=review,v=R.ev[i];if(v===undefined)return undefined;
  const side=i<R.plies.length?R.plies[i].side:toMove();return clipSc(side===US()?v:-v)}
function onReview(m){
  const R=review;if(!R||m.id!==R.id)return;
  if(m.type==="evalItem"){R.ev[m.i]=m.sc;R.best[m.i]=m.best;
    if(m.i%4===0||m.i===R.n-1)renderReview();return}
  if(m.type==="reviewDone"&&R.phase==="eval"){R.phase="deep";planDeep();nextDeep();renderReview()}
}
/* จุดเปลี่ยน: ตาของเราที่หลังจากนั้นความได้เปรียบหายไปมากที่สุด + ตาสุดท้ายที่ยังสูสีก่อนเกมเสีย */
function planDeep(){
  const R=review,P=R.plies,cand=[];
  for(let i=0;i<P.length;i++){if(P[i].side!==US())continue;
    const a=evUs(i),b1=evUs(i+1),b2=evUs(Math.min(i+2,P.length));
    if(a===undefined||b1===undefined)continue;
    const drop=a-Math.min(b1,b2===undefined?b1:b2);
    if(drop>80)cand.push({i,drop});}
  cand.sort((x,y)=>y.drop-x.drop);
  const pick=new Set(cand.slice(0,3).map(c=>c.i));
  let lastOk=-1;for(let i=0;i<P.length;i++){if(P[i].side!==US())continue;const a=evUs(i);if(a!==undefined&&a>-60)lastOk=i}
  const endV=evUs(P.length);
  if(lastOk>=0&&endV!==undefined&&endV<-150)pick.add(lastOk);
  R.turn=lastOk;
  R.queue=[...pick].sort((a,b)=>a-b);
  R.surprise=[];
  for(let j=0;j<P.length;j++){if(P[j].side===US())continue;
    const a=evUs(j),b=evUs(j+1);if(a===undefined||b===undefined)continue;
    if(a-b>100)R.surprise.push({j,drop:a-b});}
  R.surprise.sort((x,y)=>y.drop-x.drop);R.surprise=R.surprise.slice(0,3).sort((x,y)=>x.j-y.j);
}
function nextDeep(){
  const R=review;if(!R)return;
  const i=R.queue.find(k=>!R.deep[k]);
  if(i===undefined){R.phase="done";R.done=true;R.deepId=0;renderReview();return}
  R.deep[i]={pending:true};R.deepId=++reqId;R.deepAt=i;
  const p=R.plies[i];
  send({cmd:"judge",tag:"review",id:R.deepId,board:p.board,side:p.side,mv:p.mv,ms:R.deepMs,hist:[]});
}
function onDeep(m){
  const R=review;if(!R||m.id!==R.deepId)return;
  const i=R.deepAt;R.deep[i]=m.res||{none:true};
  /* ตรวจลึกแล้วตานี้ไม่ผิด: ย้อนไปตรวจตาก่อนหน้าของเราอีกหนึ่งตา (รวมไม่เกิน 6 จุด) */
  if(m.res&&R.queue.length<6){const cls=grade(m.res.bestSc,m.res.playedSc)[1];
    if(cls==="good"){let k=i-1;while(k>=0&&R.plies[k].side!==US())k--;if(k>=0&&!R.queue.includes(k))R.queue.push(k)}}
  renderReview();nextDeep();
}
function reviewGrade(i){const R=review,d=R.deep[i];
  if(d&&!d.pending&&!d.none)return grade(d.bestSc,d.playedSc).concat([d,true]);
  const a=R.ev[i],b=R.ev[i+1];if(a===undefined||b===undefined)return null;
  return grade(a,-b).concat([null,false]);
}
function evalGraph(){
  const R=review,n=R.n,W=320,H=110,mid=H/2;
  const pts=[];for(let i=0;i<n;i++){const v=evUs(i);if(v===undefined)break;pts.push([i,v])}
  if(pts.length<2)return "";
  const x=i=>(i/Math.max(1,n-1))*W,y=v=>mid-(v/800)*(mid-6);
  const line=pts.map(([i,v],k)=>(k?"L":"M")+x(i).toFixed(1)+" "+y(v).toFixed(1)).join("");
  const area=line+"L"+x(pts[pts.length-1][0]).toFixed(1)+" "+mid+"L0 "+mid+"Z";
  let marks="";
  for(const i of R.queue){const v=evUs(i);if(v===undefined)continue;
    const d=R.deep[i],bad=d&&!d.pending&&!d.none&&grade(d.bestSc,d.playedSc)[1]!=="good";
    marks+='<circle cx="'+x(i).toFixed(1)+'" cy="'+y(v).toFixed(1)+'" r="4" fill="'+(bad?"#D65A4E":"#F2C14E")+'" stroke="#0E1917" stroke-width="1.5"/>';}
  for(const s of R.surprise){const v=evUs(s.j+1);if(v===undefined)continue;
    marks+='<rect x="'+(x(s.j+1)-3.5).toFixed(1)+'" y="'+(y(v)-3.5).toFixed(1)+'" width="7" height="7" fill="#E07A3F" stroke="#0E1917" stroke-width="1.2"/>';}
  return '<div class="evgraph"><span class="evl top">เราได้เปรียบ</span><span class="evl bot">เขาได้เปรียบ</span>'+
    '<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none" role="img" aria-label="เส้นความได้เปรียบตลอดเกม">'+
    '<defs><clipPath id="cu"><rect x="0" y="0" width="'+W+'" height="'+mid+'"/></clipPath><clipPath id="cd"><rect x="0" y="'+mid+'" width="'+W+'" height="'+mid+'"/></clipPath></defs>'+
    '<path d="'+area+'" fill="rgba(123,192,138,.28)" clip-path="url(#cu)"/><path d="'+area+'" fill="rgba(214,90,78,.28)" clip-path="url(#cd)"/>'+
    '<line x1="0" y1="'+mid+'" x2="'+W+'" y2="'+mid+'" stroke="rgba(228,218,194,.35)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/>'+
    '<path d="'+line+'" fill="none" stroke="#E4DAC2" stroke-width="1.6" vector-effect="non-scaling-stroke"/>'+marks+'</svg>'+
    '<div class="evkey"><span><i class="dot"></i>จุดที่ตรวจลึก (แดง = พลาดจริง)</span><span><i class="sq"></i>ตาเด็ดของเขา</span></div></div>';
}
function renderReview(){
  const R=review,r=$("result");if(!R)return;
  r.className="result";delete r.dataset.live;
  const P=R.plies,evDone=R.ev.filter(v=>v!==undefined).length;
  const wasOpen=!!(r.querySelector("details.allmoves")&&r.querySelector("details.allmoves").open);
  let h=(R.banner?'<div class="banner gold">'+R.banner+'</div>':'')+'<p class="headline">ทบทวนเกม</p>';
  if(R.phase==="eval")h+='<p class="sub">ขั้น 1/2 ไล่ดูทั้งเกม '+evDone+' จาก '+R.n+' ตำแหน่ง · <button class="linkbtn" id="btnRevStop">หยุด</button></p>';
  else if(R.phase==="deep"){const left=R.queue.filter(k=>!R.deep[k]||R.deep[k].pending).length;
    h+='<p class="sub">ขั้น 2/2 ตรวจลึกตรงจุดเปลี่ยน เหลือ '+left+' จุด (จุดละราว '+Math.round(R.deepMs*2/1000)+' วินาที) · <button class="linkbtn" id="btnRevStop">หยุด</button></p>';}
  h+=evalGraph();
  if(R.phase!=="eval"){
    const endV=evUs(P.length);
    /* ต้นเหตุจริง: ตาแรกที่ตรวจลึกแล้วพลาดจริง */
    let root=-1;for(const k of R.queue.slice().sort((a,b)=>a-b)){const d=R.deep[k];
      if(d&&!d.pending&&!d.none&&grade(d.bestSc,d.playedSc)[1]!=="good"){root=k;break}}
    if(R.turn>=0&&endV!==undefined&&endV<-150){
      let t='เกมเริ่มเสียช่วงตาที่ '+P[R.turn].no+' หลังจากนั้นความได้เปรียบไม่กลับมาอีก';
      if(root>=0&&root<=R.turn)t+=' · ต้นเหตุจริงอยู่ที่ตาที่ '+P[root].no+' ('+moveText(P[root].mv)+') ควรเดิน '+moveText(R.deep[root].best);
      h+='<div class="banner warn">'+t+'</div>';}
    else if(root>=0)h+='<div class="banner warn">ตาที่ควรแก้ก่อน: ตาที่ '+P[root].no+' ('+moveText(P[root].mv)+') ควรเดิน '+moveText(R.deep[root].best)+'</div>';
    else if(endV!==undefined&&endV>150)h+='<div class="banner gold">เกมนี้เราคุมได้ ดูจุดที่ยังเล่นให้ดีขึ้นได้ด้านล่าง</div>';
  }
  const keys=R.queue.slice().sort((a,b)=>a-b);
  if(keys.length){
    h+='<p class="sec">จุดเปลี่ยนของเกม · ตรวจลึก</p>';
    for(const i of keys){const p=P[i],d=R.deep[i];
      let body;
      if(!d||d.pending)body='<small>กำลังตรวจลึก…</small>';
      else if(d.none)body='<small>ตรวจไม่ได้</small>';
      else{const[g,cls,drop]=grade(d.bestSc,d.playedSc);const same=sameMove(d.best,p.mv);
        body='<span class="tag '+cls+'">'+g+'</span>';
        if(cls==="good")body+='<small>มองลึกแล้วตานี้ไม่ได้แย่กว่าทางอื่น'+(same?"":" (ทางที่ดีพอ ๆ กันคือ "+moveText(d.best)+")")+' ปัญหาอยู่ที่ตาก่อนหน้า หรือแผนของเขาดีกว่า</small>';
        else body+='<small>ควรเดิน <b>'+moveText(d.best)+'</b>'+(drop>=20?' · เสียเปรียบเพิ่มราว '+(drop/100).toFixed(1)+' ตัว':'')+'</small>'+trapHTML(d.line);
      }
      h+='<button class="turncard'+(R.sel===i?" on":"")+'" data-i="'+i+'"><span class="no">ตา '+p.no+' · เรา '+moveText(p.mv)+'</span>'+body+'</button>';}
  }
  if(R.surprise.length){
    h+='<p class="sec">ตาเด็ดของเขา · เดินแล้วเราเสียเปรียบทันที</p>';
    for(const s of R.surprise){const p=P[s.j];
      h+='<button class="turncard'+(R.sel===s.j?" on":"")+'" data-i="'+s.j+'"><span class="no">ตา '+p.no+' · เขา '+moveText(p.mv)+'</span>'+
        '<small>หลังตานี้เราเสียเปรียบเพิ่มราว '+(s.drop/100).toFixed(1)+' ตัว แตะเพื่อดูบนกระดาน แล้วลองคิดว่าตาก่อนหน้าเราควรกันยังไง</small></button>';}
  }
  let counts={good:0,warn:0,bad:0,rushed:0},rows="";
  P.forEach((p,i)=>{if(p.side!==US())return;const g=reviewGrade(i);
    if(!g){rows+='<button class="revrow" disabled><span class="no">ตา '+p.no+'</span><span class="mv">'+moveText(p.mv)+'</span><span class="alt">กำลังตรวจ…</span><span></span></button>';return}
    const[gl,cls,,d,deep]=g;counts[cls]++;
    const bm=deep&&d?d.best:R.best[i];
    const alt=bm&&!sameMove(bm,p.mv)?(cls==="good"?"หรือ ":"ควร ")+moveText(bm):"";
    if(p.tm&&p.tm<5000&&cls!=="good")counts.rushed++;
    rows+='<button class="revrow'+(R.sel===i?" on":"")+'" data-i="'+i+'"><span class="no">ตา '+p.no+'</span><span class="mv">'+moveText(p.mv)+'</span>'+
      '<span><span class="tag '+cls+'">'+gl+(deep?" · ลึก":"")+'</span></span><span class="alt">'+alt+'</span></button>';
    if(R.sel===i&&p.tm)rows+='<div class="revdetail"><small>ใช้เวลาคิด '+(p.tm/1000).toFixed(1)+' วินาที</small></div>';});
  if(R.phase!=="eval"){
    h+='<p class="sub">ทุกตาของเรา (ตรวจเร็ว): ดี <b class="win">'+counts.good+'</b> · คลาดเคลื่อน <b>'+counts.warn+'</b> · พลาด <b class="lose">'+counts.bad+'</b></p>';
    if(counts.rushed)h+='<div class="banner warn">รีบเกินไป '+counts.rushed+' ตา: คิดไม่ถึง 5 วินาทีแล้วเสียเปรียบ</div>';}
  h+='<details class="allmoves"><summary>ดูทุกตาของเรา</summary><div class="revlist">'+rows+'</div></details>';
  h+='<div class="btnrow"><button class="btn2" id="btnCopyGame">คัดลอกตาเดินทั้งเกม</button></div><div id="copyBox"></div>';
  r.innerHTML=h;
  if(wasOpen)r.querySelector("details.allmoves").open=true;
  const st=$("btnRevStop");
  if(st)st.onclick=()=>{send({cmd:"stop",what:"review"});
    R.queue=R.queue.filter(k=>R.deep[k]&&!R.deep[k].pending);R.deepId=0;R.phase="done";R.done=true;renderReview()};
  r.querySelectorAll(".revrow[data-i],.turncard[data-i]").forEach(b=>b.onclick=()=>enterView(+b.dataset.i));
  $("btnCopyGame").onclick=copyGame;
}
function gameText(){
  const P=review?review.plies:history.filter(h=>h.mv).map(h=>({side:h.s,mv:h.mv,no:h.n+1}));
  const lines=["หมากฮอส · เราเล่นฝั่ง"+(usIsLow?"เลขน้อย (เริ่ม 1–8)":"เลขมาก (เริ่ม 25–32)")];
  for(const p of P)lines.push(p.no+". "+(p.side===US()?"เรา ":"เขา ")+moveText(p.mv));
  return lines.join("\n");
}
async function copyGame(){
  const t=gameText(),box=$("copyBox");
  try{await navigator.clipboard.writeText(t);box.innerHTML='<p class="sub">คัดลอกแล้ว วางในแชตกับ Claude ได้เลย</p>';}
  catch(e){box.innerHTML='<p class="sub">กดค้างที่ข้อความด้านล่างเพื่อคัดลอก</p><textarea class="copyta" readonly></textarea>';
    const ta=box.querySelector("textarea");ta.value=t;ta.focus();ta.select();}
}
function enterView(i){
  const R=review;if(!R)return;const p=R.plies[i];if(!p)return;
  R.sel=i;renderReview();
  if(!viewing)viewing={board,turn:turnIsUs};
  board=Int8Array.from(p.board);turnIsUs=(p.side===US());
  const d=R.deep[i],ours=p.side===US();
  const best=ours?((d&&!d.pending&&!d.none)?d.best:R.best[i]):null;
  viewArrows={played:p.mv,best:best||null};
  sel=null;destMap=new Map();shown=null;
  $("viewTxt").textContent="ก่อนตาที่ "+p.no+" ("+(ours?"เรา":"เขา")+") · แดง = ที่เดินจริง"+(best?" · ทอง = ที่ควรเดิน":"");
  $("viewBar").hidden=false;render(false);
  $("viewBar").scrollIntoView({block:"nearest",behavior:"smooth"});
}
function exitView(){
  if(!viewing)return;
  board=viewing.board;turnIsUs=viewing.turn;viewing=null;viewArrows=null;
  $("viewBar").hidden=true;render(false);
}

/* ================= SETTINGS ================= */
const CHECKS=["rLearn","rVary","rPonder","rAuto","rPush","rMax","rBack","rLand","rRemove"];
function readControls(){
  learnOn=$("rLearn").checked;varyOn=$("rVary").checked;
  ponderOn=$("rPonder").checked;autoThink=$("rAuto").checked;
  RULES.contempt=$("rPush").checked?110:15;
  RULES.maxCaptureForced=$("rMax").checked;
  RULES.menCaptureBackward=$("rBack").checked;
  RULES.kingLandsBehind=$("rLand").checked;
  RULES.removeImmediately=$("rRemove").checked;
  STYLE.keep=styleV==="safe"?22:0;
  STYLE.squeeze=styleV==="press"?2.6:1;
  STYLE.usSide=US();
  /* บอกตรง ๆ ว่าสไตล์ไหนแรงสุด: วัดจากแมตช์จำนวนตำแหน่งเท่ากัน 400 เกมต่อสไตล์ เทียบกับสมดุล */
  const sh=$("styleHint");
  if(sh)sh.textContent=styleV==="bal"?"สมดุล: แรงที่สุด เป็นค่าที่ปรับจากข้อมูลและผ่านการทดสอบ แนะนำให้ใช้แบบนี้"
    :styleV==="press"?"กดดัน: เน้นบีบทางเดินคู่ต่อสู้ แต่ทดสอบแล้วอ่อนกว่าสมดุลเล็กน้อย (ราว 25 Elo)"
    :"ไม่เสียหมาก: เน้นรักษาจำนวนหมาก แต่ทดสอบแล้วอ่อนกว่าสมดุลพอสมควร (ราว 45 Elo)";
  lvIdx=+$("rLevel").value;$("lvLabel").textContent=LVNAME[lvIdx];
  updateTBInfo();
}
function saveSettings(){
  const s={lv:lvIdx,low:usIsLow,style:styleV,mode:mode==="edit"?"play":mode,spar:sparLv,clock:clockSec};
  for(const id of CHECKS)s[id]=$(id).checked;
  lsSet("makhos_set_v2",s);
}
function setSeg(id,v){if(!$(id))return;[...$(id).querySelectorAll("button")].forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.v===String(v))))}
function loadSettings(){
  const s=lsGet("makhos_set_v2");
  if(s){
    if(s.lv>=0&&s.lv<LEVELS.length)$("rLevel").value=String(s.lv);
    if(typeof s.low==="boolean")usIsLow=s.low;
    if(s.style==="bal"||s.style==="safe"||s.style==="press")styleV=s.style;
    mode="play";
    if(s.spar>=0&&s.spar<=3)sparLv=s.spar;
    if([0,180,300,600].includes(s.clock))clockSec=s.clock;
    for(const id of CHECKS)if(typeof s[id]==="boolean")$(id).checked=s[id];
  }
  setSeg("segSide",usIsLow?"low":"high");setSeg("segStyle",styleV);
  setSeg("segMode",mode);setSeg("segLevel",sparLv);setSeg("segClock",clockSec);
  readControls();
}

/* ================= CONTROLS ================= */
function seg(id,fn){
  const el=$(id);if(!el)return;
  el.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
    [...el.querySelectorAll("button")].forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
    fn(b.dataset.v);});
}
function syncTurn(){
  [...document.querySelectorAll("#segTurn button")].forEach(b=>
    b.setAttribute("aria-pressed",String((b.dataset.v==="us")===turnIsUs)));
  const g=$("btnGo");
  if(!g||pendingMove||(job&&job.kind==="think"))return;
  g.classList.remove("apply");
  if(mode==="spar"){
    if(spar.over){g.textContent=drill?"ลองโจทย์นี้ใหม่":"เริ่มเกมซ้อมใหม่";g.disabled=false}
    else if(!turnIsUs){g.textContent="เครื่องกำลังคิด…";g.disabled=true}
    else if(clock){g.textContent="ตาเรา · เวลากำลังเดิน";g.disabled=true}
    else{g.textContent="ขอคำใบ้";g.disabled=false}
    g.hidden=g.disabled;                       // ปุ่มกดไม่ได้ ซ่อนไปเลย ไม่ให้บังกระดาน
    return;
  }
  g.disabled=false;g.hidden=false;
  g.textContent=turnIsUs?"คิดตาเดินให้":"ดูว่าคู่ต่อสู้จะเดินอะไร";
}
function applyModeUI(){
  $("brushes").hidden=(mode!=="edit");
  if($("sparBox"))$("sparBox").hidden=(mode!=="spar");
  $("styleBox").hidden=(mode==="spar");
  $("turnField").hidden=(mode==="spar");
  updateSparStats();
}
function settingsChanged(){readControls();sendConfig();clearAnalysis();render();saveSettings()}
seg("segSide",v=>{const low=v==="low";if(low===usIsLow)return;
  usIsLow=low;flip=!usIsLow;buildBoard();
  if(isStartBoard()){history=[];gameKeys=[];ourKeys=[];moveNo=0;turnIsUs=true;syncTurn()}
  drill=null;settingsChanged();saveGame()});
seg("segTurn",v=>{if(viewing)exitView();turnIsUs=v==="us";spar=newSparState();clearAnalysis();syncTurn();render();saveGame();
  if(mode==="spar"&&!turnIsUs)sparEngineMove()});
seg("segMode",v=>{if(viewing)exitView();mode=v;spar=newSparState();clock=null;updateClocks();if(v!=="spar")drill=null;
  applyModeUI();clearAnalysis();syncTurn();render();saveSettings();
  if(mode==="spar"&&!turnIsUs)sparEngineMove()});
seg("segLevel",v=>{sparLv=+v;updateSparStats();saveSettings()});
seg("segClock",v=>{clockSec=+v;saveSettings();
  if(mode==="spar"&&!spar.over&&moveNo===0&&!drill){clockStart();syncTurn();renderSparPanel()}
  else if(mode==="spar")$("sparStats").textContent=clockSec?"นาฬิกาจะเริ่มในเกมใหม่":"เกมถัดไปไม่จับเวลา";});
$("brushes").addEventListener("click",e=>{
  const b=e.target.closest("button");if(!b)return;
  [...e.currentTarget.querySelectorAll("button")].forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
  brush=parseInt(b.dataset.v,10);});
seg("segStyle",v=>{styleV=v;settingsChanged()});
$("btnFlip").onclick=()=>{flip=!flip;buildBoard();render(false)};
$("btnViewBack").onclick=exitView;
$("btnGo").onclick=()=>{
  if(viewing)exitView();
  if(mode==="spar"&&spar.over&&!pendingMove){drill?retryDrill():newSparGame();return}
  if(pendingMove){const m=pendingMove,sd=pendingSide;stopThinking();doMove(m,sd);return}
  if(mode==="spar"&&(!turnIsUs||(clock&&!spar.over)))return;
  runAnalysis();};
$("btnNew").onclick=()=>{if(mode==="spar"){newSparGame(false);return}drill=null;startPos();updateSparStats()};
for(const[id,fn]of[["btnSparNew",()=>newSparGame(false)],["btnSparNewThem",()=>newSparGame(true)],["btnDrill",newDrill]])
  if($(id))$(id).onclick=fn;
$("btnReview").onclick=startReview;
$("btnClear").onclick=()=>{if(viewing)exitView();
  history.push({b:Int8Array.from(board),t:turnIsUs,k:gameKeys.slice(),o:ourKeys.length,n:moveNo,mv:null,s:0});
  board=new Int8Array(33);gameKeys=[];drill=null;spar=newSparState();clearAnalysis();render();saveGame();};
$("btnUndo").onclick=()=>{if(viewing)exitView();
  if(clock&&!spar.over){$("repInfo").textContent="ระหว่างจับเวลาย้อนกลับไม่ได้";return}
  let h=history.pop();if(!h)return;
  if(mode==="spar")while(h&&!h.t&&history.length)h=history.pop();   // ย้อนกลับไปตาของเรา
  board=h.b;turnIsUs=h.t;gameKeys=h.k;moveNo=h.n||0;
  if(ourKeys.length>h.o)ourKeys.length=h.o;
  spar=newSparState();clock=null;updateClocks();turnStartTs=Date.now();
  syncTurn();clearAnalysis();render();saveGame();
  if(mode==="spar"&&!turnIsUs)sparEngineMove();};
for(const id of ["rPush","rMax","rBack","rLand","rRemove"])$(id).addEventListener("change",settingsChanged);
for(const id of ["rAuto","rLearn","rVary"])$(id).addEventListener("change",()=>{readControls();saveSettings()});
$("rPonder").addEventListener("change",()=>{readControls();saveSettings();if(!ponderOn)stopPonder()});
$("rLevel").addEventListener("input",()=>{readControls();saveSettings()});
$("btnWin").onclick=()=>{recordResult(1);flash("จำไว้แล้วว่าแนวนี้ชนะ")};
$("btnLose").onclick=()=>{recordResult(-1);flash("จำไว้แล้วว่าแนวนี้แพ้ จะเลี่ยงให้")};
$("btnForget").onclick=()=>{BOOK={};ourKeys=[];saveBook();flash("ล้างความจำแล้ว")};
function flash(t){const el=$("bookInfo");if(!el)return;
  el.textContent=t;setTimeout(()=>updateBookInfo(),1800)}

/* iPhone บางครั้งแสดงหน้าในสเกลย่อ (เช่น เปิดจากไอคอนหน้าจอโฮมผ่านหน้าคั่นของผู้ให้บริการลิงก์ หรือหลังหมุนเครื่อง)
   ทุกอย่างจึงเล็กและไม่เข้าโหมดแนวนอน: ถ้าหน้ากว้างกว่าจอจริง ให้ตั้ง viewport ใหม่เพื่อบังคับสเกล 1 */
let vpFixes=0;
function fixViewport(){
  const m=document.querySelector('meta[name="viewport"]');if(!m||!window.screen||!screen.width||vpFixes>=4)return;
  const land=window.innerWidth>window.innerHeight;
  const dev=land?Math.max(screen.width,screen.height):Math.min(screen.width,screen.height);
  if(window.innerWidth>dev*1.12){vpFixes++;const c=m.getAttribute("content");
    m.setAttribute("content","width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover");
    setTimeout(()=>m.setAttribute("content",c),400)}
}
window.addEventListener("orientationchange",()=>setTimeout(fixViewport,350));
window.addEventListener("pageshow",()=>setTimeout(fixViewport,60));
window.addEventListener("resize",()=>setTimeout(fixViewport,350));

/* ================= START ================= */
loadSettings();
flip=!usIsLow;
buildBoard();
applyModeUI();
if(loadGame()){clearAnalysis();syncTurn();render()}else startPos();
loadBook();
ENG=makeEngine();sendConfig();
loadTB();
if(mode==="spar"&&!turnIsUs)sparEngineMove();
