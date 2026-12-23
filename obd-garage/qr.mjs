// Small QR encoder: byte mode, error correction M, versions 1-6. That holds an address of up to 106 bytes.
const ECC=[0,10,16,26,18,24,16],BLOCKS=[0,1,1,1,2,2,4]
const modules=v=>{
  let n=(16*v+128)*v+64
  if(v>1)n-=(25*2-10)*2-55
  return n
}
const capacity=v=>(modules(v)>>3)-ECC[v]*BLOCKS[v]
function multiply(x,y){
  let z=0
  for(let i=7;i>=0;i--){z=(z<<1)^((z>>>7)*0x11d);z^=((y>>>i)&1)*x}
  return z
}
function divisor(degree){
  const d=Array(degree).fill(0);d[degree-1]=1
  for(let i=0,root=1;i<degree;i++,root=multiply(root,2))
    for(let j=0;j<degree;j++){d[j]=multiply(d[j],root);if(j+1<degree)d[j]^=d[j+1]}
  return d
}
function remainder(data,div){
  const r=div.map(()=>0)
  for(const b of data){
    const f=b^r.shift();r.push(0)
    div.forEach((c,i)=>{r[i]^=multiply(c,f)})
  }
  return r
}
function codewords(bytes,v){
  const bits=[],push=(value,n)=>{for(let i=n-1;i>=0;i--)bits.push((value>>>i)&1)}
  push(4,4);push(bytes.length,8);for(const b of bytes)push(b,8)
  const size=capacity(v)*8
  push(0,Math.min(4,size-bits.length));push(0,(8-bits.length%8)%8)
  for(let pad=0xec;bits.length<size;pad^=0xec^0x11)push(pad,8)
  const data=[]
  for(let i=0;i<bits.length;i+=8)data.push(parseInt(bits.slice(i,i+8).join(''),2))
  const raw=modules(v)>>3,count=BLOCKS[v],short=count-raw%count,length=Math.floor(raw/count),div=divisor(ECC[v]),blocks=[]
  for(let i=0,k=0;i<count;i++){
    const part=data.slice(k,k+length-ECC[v]+(i<short?0:1));k+=part.length
    const check=remainder(part,div)
    if(i<short)part.push(null)
    blocks.push(part.concat(check))
  }
  const out=[]
  for(let i=0;i<blocks[0].length;i++)for(const b of blocks)if(b[i]!==null)out.push(b[i])
  return out
}
const MASKS=[(x,y)=>(x+y)%2,(x,y)=>y%2,x=>x%3,(x,y)=>(x+y)%3,(x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2,
  (x,y)=>x*y%2+x*y%3,(x,y)=>(x*y%2+x*y%3)%2,(x,y)=>((x+y)%2+x*y%3)%2]
function penalty(m){
  const n=m.length
  let score=0,dark=0
  for(const get of [(a,b)=>m[a][b],(a,b)=>m[b][a]])for(let a=0;a<n;a++)for(let b=0,run=0,last=-1;b<n;b++){
    if(get(a,b)===last){if(++run===5)score+=3;else if(run>5)score++}else{last=get(a,b);run=1}
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    dark+=m[y][x]
    if(x&&y&&m[y][x]===m[y-1][x]&&m[y][x]===m[y][x-1]&&m[y][x]===m[y-1][x-1])score+=3
  }
  return score+10*Math.floor(Math.abs(dark*20-n*n*10)/(n*n))
}
/** Rows of '0' and '1' without the quiet zone, so a page and the phone can draw them the same way. */
export function qr(text){
  const bytes=Buffer.from(text,'utf8')
  let v=1
  while(v<7&&bytes.length>capacity(v)-2)v++
  if(v>6)throw new RangeError('QR')
  const n=17+4*v,m=Array.from({length:n},()=>Array(n).fill(0)),fixed=Array.from({length:n},()=>Array(n).fill(false))
  const set=(x,y,dark)=>{m[y][x]=dark?1:0;fixed[y][x]=true}
  for(let i=0;i<n;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
  for(const [cx,cy] of [[3,3],[n-4,3],[3,n-4]])for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
    const d=Math.max(Math.abs(dx),Math.abs(dy)),x=cx+dx,y=cy+dy
    if(x>=0&&x<n&&y>=0&&y<n)set(x,y,d!==2&&d!==4)
  }
  if(v>1)for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(n-7+dx,n-7+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1)
  const format=mask=>{
    let r=mask // Level M is 00.
    for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537)
    const bits=(mask<<10|r)^0x5412,bit=i=>(bits>>>i)&1
    for(let i=0;i<=5;i++)set(8,i,bit(i))
    set(8,7,bit(6));set(8,8,bit(7));set(7,8,bit(8))
    for(let i=9;i<15;i++)set(14-i,8,bit(i))
    for(let i=0;i<8;i++)set(n-1-i,8,bit(i))
    for(let i=8;i<15;i++)set(8,n-15+i,bit(i))
    set(8,n-8,true)
  }
  format(0)
  const data=codewords(bytes,v)
  let i=0
  for(let right=n-1;right>=1;right-=2){
    if(right===6)right=5
    for(let k=0;k<n;k++)for(let j=0;j<2;j++){
      const x=right-j,y=((right+1)&2)===0?n-1-k:k
      if(!fixed[y][x]&&i<data.length*8){m[y][x]=(data[i>>3]>>>(7-(i&7)))&1;i++}
    }
  }
  const flip=mask=>{for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(!fixed[y][x]&&MASKS[mask](x,y)===0)m[y][x]^=1}
  let best=0,low=Infinity
  for(let mask=0;mask<8;mask++){
    flip(mask);format(mask)
    const score=penalty(m)
    if(score<low){low=score;best=mask}
    flip(mask)
  }
  flip(best);format(best)
  return m.map(row=>row.join(''))
}
