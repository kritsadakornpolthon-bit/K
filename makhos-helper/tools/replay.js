/* เล่นซ้ำเกมจริงของผู้ใช้ แล้วให้เอนจินแต่ละรุ่นคิดที่ตำแหน่งของ "เรา" ทุกตา: node replay.js moves.txt [msNew] [msOld] */
const path=require("path"),fs=require("fs");
const T=__dirname;
const {loadEngine,startBoard,fen}=require(path.join(T,"load.js"));
const NEW=loadEngine(path.join(__dirname,"..","engine.js"));NEW.tbSet(new Uint8Array(fs.readFileSync(path.join(__dirname,"..","tb2.bin"))));
const OLD=loadEngine(path.join(T,"baseline","engine-v4.js"),{tb:path.join(T,"baseline","tb-v4.bin")});
const toks=fs.readFileSync(process.argv[2],"utf8").trim().split(/\s+/);
const msNew=+(process.argv[3]||1500),msOld=+(process.argv[4]||1500),deep=+(process.argv[5]||6000);
let b=startBoard(),side=1;const out=[];const keysN=[],keysO=[];
const txt=m=>m.path.join(m.n?"x":"-");
for(let i=0;i<toks.length;i++){
  const t=toks[i],sq=t.split(/[-x]/).map(Number),legal=NEW.genMoves(b,side);
  let mv=legal.find(m=>m.path.join(",")===sq.join(","));
  if(!mv)mv=legal.find(m=>m.path[0]===sq[0]&&m.path[m.path.length-1]===sq[sq.length-1]&&m.n===(t.includes("x")?sq.length-1:0));
  if(!mv){console.log("ILLEGAL at ply",i+1,t,"legal:",legal.map(txt).join(" "));process.exit(1)}
  if(side===1){
    NEW.ttNuke();const rn=NEW.think(b,side,{ms:msNew},keysN.slice());
    OLD.ttNuke();const ro=OLD.think(b,side,{ms:msOld},keysO.slice(),{margin:26});
    /* คะแนนของตาที่เดินจริง ด้วยการคิดลึกของรุ่นใหม่ */
    NEW.ttNuke();const rd=NEW.think(b,side,{ms:deep},keysN.slice());
    const after=NEW.applyMove(b,mv,side);let played;
    if(NEW.sameMove(rd.moves[0].mv,mv))played=rd.moves[0].sc;
    else{const r2=NEW.think(b,side,{ms:deep},keysN.slice(),{only:[mv],maxDepth:rd.depth});played=Math.min(rd.moves[0].sc,r2.moves[0].sc)}
    const cl=x=>Math.abs(x)>5e7?(x>0?"ชนะ":"แพ้"):String(x);
    console.log(String(i+1).padStart(2)+". เรา "+t.padEnd(12)+" | รุ่นเดิมเลือก "+txt(ro.moves[0].mv).padEnd(11)+(NEW.sameMove(ro.moves[0].mv,mv)?"=":" ")+" | รุ่นใหม่เลือก "+txt(rn.moves[0].mv).padEnd(11)+" d"+rn.depth+" | คิดลึก: ดีสุด "+txt(rd.moves[0].mv).padEnd(11)+cl(rd.moves[0].sc).padStart(6)+"  ตาที่เดินจริง "+cl(played).padStart(6)+"  (d"+rd.depth+")"+(Math.max(-1500,Math.min(1500,rd.moves[0].sc))-Math.max(-1500,Math.min(1500,played))>60?"  <<< เสีย":"")+"   "+fen(b,side));
  }
  const isMan=Math.abs(b[mv.path[0]])===1;keysN.push(NEW.hashOf(b,side));keysO.push(OLD.hashOf(b,side));
  b=NEW.applyMove(b,mv,side);if(mv.n||isMan){keysN.length=0;keysO.length=0}side=-side;
}
