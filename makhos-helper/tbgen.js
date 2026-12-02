// Kings-only endgame tablebase, white(side 1) to move, a white kings vs b black kings, a+b<=4.
// Value byte: 0 = draw / invalid, else d+1 where d = plies to end (odd = side to move wins, even = loses).
const fs=require('fs'),vm=require('vm');
const ctx=vm.createContext({console,Date,Math,Set,Map});
const E=vm.runInContext(fs.readFileSync('engine.js','utf8')+'\n;({genMoves,RULES})',ctx);
const C=(n,k)=>{if(k<0||k>n)return 0;let r=1;for(let i=1;i<=k;i++)r=r*(n-k+i)/i;return Math.round(r)};
const COMBS={};for(let k=1;k<=3;k++){const L=[];
  const rec=(start,acc)=>{if(acc.length===k){L.push(acc.slice());return}for(let s=start;s<=32;s++){acc.push(s);rec(s+1,acc);acc.pop()}};
  rec(1,[]);COMBS[k]=L;}
const cidx=(sq)=>{let r=0;for(let i=0;i<sq.length;i++)r+=C(sq[i]-1,i+1);return r}; // sq sorted asc (colex rank)
for(let k=1;k<=3;k++){const A=new Array(COMBS[k].length);for(const c of COMBS[k])A[cidx(c)]=c;COMBS[k]=A;}
// check combinatorial index matches enumeration order
for(let k=1;k<=3;k++)COMBS[k].forEach((c,i)=>{if(cidx(c)!==i)throw new Error('cidx '+k)});
const SIGS=[[1,1],[2,1],[1,2],[3,1],[1,3],[2,2]];
const OFF={},SIZE={};let total=0;
for(const[a,b]of SIGS){OFF[a+','+b]=total;SIZE[a+','+b]=C(32,a)*C(32,b);total+=SIZE[a+','+b];}
console.log('total entries',total);
const V=new Uint8Array(total);
const VALID=new Uint8Array(total);
// children: CSR arrays
const CH_START=new Int32Array(total+1);const chList=[];
const WIN_NOW=-1;
function childId(board){ // board after white's move: black to move -> swap colors
  const w=[],bl=[];for(let s=1;s<=32;s++){if(board[s]>0)w.push(s);else if(board[s]<0)bl.push(s);}
  if(bl.length===0)return WIN_NOW;
  const key=bl.length+','+w.length;
  return OFF[key]+cidx(bl)*C(32,w.length)+cidx(w);
}
let t0=Date.now();
for(const[a,b]of SIGS){const off=OFF[a+','+b],nb=C(32,b);
  COMBS[a].forEach((ws,iw)=>COMBS[b].forEach((bs,ib)=>{
    const id=off+iw*nb+ib;
    CH_START[id]=chList.length;
    if(ws.some(s=>bs.includes(s)))return;
    VALID[id]=1;
    const bd=new Int8Array(33);for(const s of ws)bd[s]=2;for(const s of bs)bd[s]=-2;
    for(const mv of E.genMoves(bd,1)){
      const nb2=Int8Array.from(bd);nb2[mv.path[0]]=0;for(const c of mv.caps)nb2[c]=0;nb2[mv.path[mv.path.length-1]]=2;
      chList.push(childId(nb2));}
  }));}
// fill CH_START for ids processed in order (ids are contiguous in loop order)
CH_START[total]=chList.length;
// fix: ensure monotone (ids visited in increasing order) 
for(let i=1;i<=total;i++)if(CH_START[i]<CH_START[i-1])throw new Error('order');
const CH=Int32Array.from(chList);
console.log('children',CH.length,'gen ms',Date.now()-t0);
// solve by increasing total pieces; within a group iterate distance n
const groups={2:[[1,1]],3:[[2,1],[1,2]],4:[[3,1],[1,3],[2,2]]};
const DIST=new Int16Array(total).fill(-1); // resolved distance
for(const N of [2,3,4]){
  const ids=[];for(const[a,b]of groups[N]){const off=OFF[a+','+b];for(let i=0;i<SIZE[a+','+b];i++)if(VALID[off+i])ids.push(off+i);}
  let unresolved=ids.slice();
  let maxSmall=0;for(let i=0;i<total;i++)if(DIST[i]>maxSmall)maxSmall=DIST[i];
  let quiet=0;
  for(let n=0;n<=600;n++){
    let changed=0;const next=[];
    for(const id of unresolved){
      const s=CH_START[id],e=CH_START[id+1];
      let res=false;
      if(n%2===1){ // win in n if some child is loss with distance n-1 and none smaller (else resolved earlier)
        for(let j=s;j<e;j++){const c=CH[j];
          if(c===WIN_NOW){if(n===1){res=true;break}continue}
          const d=DIST[c];if(d>=0&&d%2===0&&d===n-1){res=true;break}}
      }else{ // loss in n: has moves? all children wins (odd distance) and max = n-1
        if(e===s){res=(n===0);}
        else{let all=true,mx=-1;
          for(let j=s;j<e;j++){const c=CH[j];if(c===WIN_NOW){all=false;break}
            const d=DIST[c];if(d<0||d%2===0){all=false;break}if(d>mx)mx=d;}
          res=all&&mx===n-1;}
      }
      if(res){DIST[id]=n;changed++}else next.push(id);
    }
    // apply after pass (values at distance n only depend on n-1, so in-place is fine)
    unresolved=next;
    if(changed===0)quiet++;else quiet=0;
    if(n>maxSmall+2&&quiet>=2)break;
  }
  console.log('N',N,'done; unresolved(draw)',unresolved.length,'of',ids.length,'ms',Date.now()-t0);
}
for(let i=0;i<total;i++)V[i]=DIST[i]>=0?DIST[i]+1:0;
for(const[a,b]of SIGS){const off=OFF[a+','+b];let w=0,l=0,d=0,mx=0;
  for(let i=0;i<SIZE[a+','+b];i++){if(!VALID[off+i])continue;const v=V[off+i];if(v===0)d++;else if((v-1)%2===1){w++;if(v-1>mx)mx=v-1}else l++;}
  console.log(`K${a} vs K${b} (white to move): win ${w}  draw ${d}  loss ${l}  longest win ${mx} plies`);}
fs.writeFileSync('tb.bin',Buffer.from(V));
fs.writeFileSync('tb_meta.json',JSON.stringify({SIGS,OFF,SIZE,total}));
