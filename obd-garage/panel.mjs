import {totals,journeys,uniqueFills,tanks} from './stats.mjs'
const $=id=>document.getElementById(id)
const node=(tag,text='')=>{const el=document.createElement(tag);el.textContent=text;return el}
const num=(n,d=1,unit='')=>Number.isFinite(n)?n.toLocaleString('pl-PL',{minimumFractionDigits:d,maximumFractionDigits:d})+unit:'—'
const date=(t,time=false)=>new Date(t).toLocaleString('pl-PL',time?{dateStyle:'short',timeStyle:'short'}:{dateStyle:'medium'})
const hour=t=>new Date(t).toLocaleTimeString('pl-PL',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
const month=t=>{const d=new Date(t);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')}
const duration=t=>t<60000?Math.floor(t/1000)+' s':(t>=3600000?Math.floor(t/3600000)+' h ':'')+Math.floor(t/60000%60)+' min'
const countLabel=n=>n+(n===1?' podróż':(n%10>=2&&n%10<=4&&!(n%100>=12&&n%100<=14)?' podróże':' podróży'))
const sum=(list,k)=>list.reduce((v,e)=>v+e[k],0)
const metrics=[
  ['Prędkość','km/h',0,p=>p[7]??p[9]],['Przepływ paliwa','l/h',2,p=>p[12]],
  ['Spalanie chwilowe','l/100 km',1,p=>p[7]>=3&&p[12]!=null?p[12]*100/p[7]:null],
  ['Obroty','obr./min',0,p=>p[8]],['Temperatura płynu','°C',0,p=>p[10]],['Otoczenie','°C',0,p=>p[11]],
  ['Ciśnienie na listwie','bar',1,p=>p[15]],['Napięcie sterownika','V',2,p=>p[19]],
  ['Poziom paliwa','%',1,p=>p[17]],['Przebieg bez korekty','km',1,p=>p[18]],
  ['GPS','km/h',0,p=>p[16]],['Dystans','km',2,p=>p[2]/1000],['Zużyto','l',3,p=>p[1]?p[3]:null]]
metrics.forEach(([label],i)=>$('metric').add(new Option(label,i)))
let token='',records=[],tracks=new Set(),tab=0,parts=[],points=[],revision=0,run=0
let breaks=new Set(),background=false,tiles=new Map(),expiry
async function api(url,method='GET',credential=token){
  const res=await fetch(url,{method,headers:{Authorization:'Bearer '+credential},keepalive:method==='DELETE',cache:'no-store',redirect:'error',credentials:'omit'})
  if(res.status===401){if(token)logout();throw Error('Sesja wygasła lub klucz jest nieprawidłowy.')}
  if(!res.ok)throw Error('Nie udało się odczytać danych. HTTP '+res.status)
  return res.json()
}
function logout(){
  if(token)api('/v2/session','DELETE',token).catch(()=>{})
  token='';clearTimeout(expiry);location.replace(location.pathname)
}
$('exit').onclick=logout
async function enter(session){
  token=session
  expiry=setTimeout(logout,1800000)
  $('gate').hidden=true;$('actions').hidden=$('dashboard').hidden=false
  await refresh()
}
$('login').onsubmit=async e=>{
  e.preventDefault()
  const key=$('key').value.trim()
  $('key').value='';$('enter').disabled=true
  try{
    if(location.protocol!=='https:'&&!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Otwórz panel przez HTTPS.')
    await enter((await api('/v2/session','POST',key)).token)
  }catch(err){$('message').textContent=err.message}finally{$('enter').disabled=false}
}
function options(id,values){
  const menu=$(id),last=menu.value
  menu.length=1
  for(const name of values)menu.add(new Option(name,name))
  if(values.includes(last))menu.value=last
}
async function refresh(){
  $('refresh').disabled=true;$('state').textContent='Pobieranie…';$('notice').textContent=''
  try{
    const all=new Map(),available=new Set()
    let cursor=0
    for(;;){
      const page=await api('/v2/summary?cursor='+cursor)
      for(const row of page.events)all.set(row.uid,row)
      for(const id of page.tracks)available.add(id)
      if(!page.more)break
      cursor=page.cursor
    }
    tracks=available;records=[...all.values()]
    options('period',[...new Set(records.map(e=>month(e.at)))].sort().reverse())
    options('driver',[...new Set(records.map(e=>e.driver).filter(Boolean))].sort())
    $('state').textContent='Stan z '+hour(Date.now())
    render()
  }catch(e){$('state').textContent='Błąd odczytu';$('notice').textContent=e.message}
  finally{$('refresh').disabled=false}
}
$('refresh').onclick=refresh
for(const id of ['period','driver','gap'])$(id).onchange=render
for(let i=0;i<3;i++)$('tab'+i).onclick=()=>{tab=i;render()}
function render(){
  run++;points=[];tiles.clear()
  const matches=e=>(!$('period').value||month(e.at)===$('period').value)&&(!$('driver').value||e.driver===$('driver').value)
  const legs=records.filter(e=>e.type==='leg'),selected=legs.filter(matches)
  const allFills=uniqueFills(records),fills=allFills.filter(matches)
  const groups=journeys(selected,parseInt($('gap').value,10)).reverse()
  const t=totals(selected)
  $('kpi').replaceChildren()
  for(const [label,value,unit,note] of [
    ['Dystans',num(t.meters/1000),'km',countLabel(groups.length)+' · '+duration(t.ms)],
    ['Średnie spalanie',num(t.avg,2),'l/100 km',t.ms?'Pomiar · '+num(100*t.covered/t.ms,0,'% czasu'):'Brak pomiarów'],
    ['Zużycie wg OBD',num(t.covered?t.ml/1000:null,2),'l',t.ms>t.covered?'Niepełny pomiar':'Zarejestrowane etapy'],
    ['Koszt tankowań',num(sum(fills,'paid')/100,2),'zł',num(sum(fills,'ml')/1000,2,' l')+' · wpisów '+fills.length]]){
    const c=node('article'),v=node('b',value+' ')
    v.append(node('small',unit));c.append(node('small',label),v,node('small',note));$('kpi').append(c)
  }
  for(let i=0;i<3;i++)$('tab'+i).setAttribute('aria-pressed',String(tab===i))
  $('ledger').hidden=tab===0;$('routes').hidden=tab!==0
  if(tab===1)return table('Tankowania',['Kiedy','Kierowca','Stacja','Do pełna','Licznik','Litry','zł/l','Zapłacono'],
    fills.reverse().map(e=>[date(e.at,true),e.driver,e.station||'—',e.full?'Tak':'Nie',num(e.km<0?null:e.km,1,' km'),num(e.ml/1000,3),num(e.paid*10/e.ml,3),num(e.paid/100,2,' zł')]),
    'Prawdopodobne duplikaty pominięto tak jak w aplikacji.')
  if(tab===2)return table('Od pełnego do pełnego baku',['Okres','Dystans','Paliwo','Koszt / 100 km','Z tankowań','OBD','Różnica'],
    tanks(allFills,legs).filter(x=>matches(x.last)).reverse().map(x=>[date(x.first.at)+' – '+date(x.last.at),num(x.km,1,' km'),num(x.ml/1000,2,' l'),num(x.km?x.paid/x.km:null,2,' zł'),num(x.actual,2),num(x.obd,2),num(x.obd===null?null:x.actual-x.obd,2)]),
    'Spalanie i różnica w l/100 km. Filtry dotyczą tankowania końcowego. Obliczenia obejmują całe auto i wszystkie dolewki. Porównanie wymaga pokrycia OBD od 95% i różnicy dystansów do 5%.')
  $('items').replaceChildren();$('count').textContent=countLabel(groups.length)
  $('detail').hidden=true;$('placeholder').hidden=false
  $('placeholder').textContent=records.length?'Brak podróży dla wybranych filtrów.':'Połącz telefon i zsynchronizuj pierwszą podróż.'
  for(const g of groups){
    const b=node('button'),bar=node('div');bar.className='bar'
    bar.append(node('strong',date(g.at)),node('b',num(g.meters/1000,1,' km')))
    const drivers=[...new Set(g.parts.map(e=>e.driver))].join(' / ')
    b.append(bar,node('small',hour(g.at).slice(0,5)+' · '+duration(g.ms)+' · '+drivers))
    b.onclick=()=>{
      for(const row of $('items').children)row.setAttribute('aria-pressed',String(row===b))
      $('placeholder').hidden=true;$('detail').hidden=false
      $('when').textContent=date(g.at,true);$('who').textContent=drivers
      $('meta').textContent=[num(g.meters/1000,2,' km'),duration(g.ms),num(g.covered?g.ml/1000:null,2,' l'),num(g.avg,2,' l/100 km')].join('   ·   ')
      parts=g.parts;$('part').length=0
      parts.forEach((e,i)=>$('part').add(new Option((i+1)+' · '+hour(e.at)+' · '+e.driver+' · '+num(e.meters/1000,1,' km')+(tracks.has(e.uid)?'':' · podsumowanie'),i)))
      $('partLabel').hidden=parts.length<2
      const complete=parts.length>1&&parts.every((e,i)=>tracks.has(e.uid)&&(!i||e.at>=parts[i-1].until))
      if(complete)$('part').add(new Option('Cała podróż',-1),0)
      $('part').value=complete?'-1':String(Math.max(0,parts.findIndex(e=>tracks.has(e.uid))))
      load()
    }
    $('items').append(b)
  }
  $('items').firstChild?.click()
}
function table(title,columns,lines,note){
  $('heading').textContent=title
  const grid=$('table');grid.replaceChildren()
  for(const [i,row] of [columns,...lines].entries()){
    const tr=node('tr')
    for(const text of row)tr.append(node(i?'td':'th',text))
    grid.append(tr)
  }
  $('note').textContent=(lines.length?'':'Brak danych. ')+note
}
$('part').onchange=load
async function load(){
  const req=++run,index=Number($('part').value)
  const selected=index===-1?parts:[parts[index]],all=[],dtc=[],gaps=new Set()
  const e=selected[0]
  $('data').hidden=true;points=[];background=false;tiles.clear()
  if(!tracks.has(e.uid)){
    $('status').textContent='Dostępne jest podsumowanie. Aby zobaczyć mapę i wykres, włącz pełną synchronizację w telefonie nagrywającym trasę.'
    return
  }
  try{
    for(const segment of selected){
      const offset=segment.at-e.at,prior=all.at(-1),start=all.length
      if(prior)gaps.add(start)
      do{
        $('status').textContent='Pobieram pomiary… '+all.length
        const result=await api('/v2/track?uid='+segment.uid+'&start='+(all.length-start))
        if(req!==run)return
        for(const row of result.rows){
          row[0]+=offset
          if(prior)for(const col of [1,2,3,14])row[col]+=prior[col]
          all.push(row)
        }
        dtc.push(...result.faults)
        if(all.length-start>=result.total)break
      }while(true)
    }
    points=all;revision=e.at;breaks=gaps
    $('status').textContent='';$('data').hidden=false
    $('errors').textContent=dtc.map(f=>hour(f[0])+' · '+f[2]+' ('+f[1]+')').join('  /  ')
    $('cursor').max=all.length-1;$('cursor').value=0
    $('left').textContent=hour(e.at);$('right').textContent=hour(selected.at(-1).until)
    draw()
  }catch(err){if(req===run)$('status').textContent=err.message}
}
const finite=Number.isFinite
function surface(id){
  const c=$(id),ctx=c.getContext('2d'),w=c.clientWidth,h=c.clientHeight,r=Math.min(devicePixelRatio,2)
  c.width=w*r;c.height=h*r;ctx.scale(r,r)
  ctx.font='12px system-ui';ctx.lineJoin='round';ctx.lineCap='round'
  return [ctx,w,h]
}
function dot(c,x,y,color,r=5){
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill();c.strokeStyle='#112430';c.lineWidth=2;c.stroke()
}
function grid(c,w,h){
  c.strokeStyle='#1b3540';c.beginPath()
  for(let i=0;i<w;i+=30){c.moveTo(i,0);c.lineTo(i,h)}
  for(let i=0;i<h;i+=30){c.moveTo(0,i);c.lineTo(w,i)}
  c.stroke()
}
function map(index){
  if(!points.length||$('data').hidden)return
  const [c,w,h]=surface('route')
  grid(c,w,h)
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
  const coords=points.map(p=>{
    if(!finite(p[4])||!finite(p[5]))return null
    const x=(p[5]+180)/360,y=(1-Math.asinh(Math.tan(Math.max(-85,Math.min(85,p[4]))*Math.PI/180))/Math.PI)/2
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
    return [x,y]
  })
  $('tiles').hidden=!finite(l)
  $('tiles').textContent=background?'Ukryj mapę':'Wczytaj mapę OSM'
  $('credit').hidden=!background
  if(!finite(l)){c.fillStyle='#b8ced5';c.fillText('Brak pozycji GPS',18,32);return}
  const fit=Math.min((w-54)/(r-l||1e-10),(h-55)/(b-t||1e-10))
  const zoom=Math.max(0,Math.min(17,Math.floor(Math.log2(fit/256))))
  const scale=background?256*2**zoom:Math.min(fit,256*2**17)
  const ox=w/2-(l+r)*scale/2,oy=h/2-(t+b)*scale/2
  if(background){
    for(let i=Math.floor(-ox/256);i<(w-ox)/256;i++)for(let j=Math.floor(-oy/256);j<(h-oy)/256;j++){
      if(i<0||j<0||i>=2**zoom||j>=2**zoom)continue
      const url='https://tile.openstreetmap.org/'+zoom+'/'+i+'/'+j+'.png'
      let img=tiles.get(url)
      if(!img){
        img=new Image();tiles.set(url,img)
        img.onload=()=>{if(background&&tiles.has(url))map(+$('cursor').value)}
        img.src=url
      }
      if(img.complete&&img.naturalWidth)c.drawImage(img,Math.round(ox+i*256),Math.round(oy+j*256))
    }
  }
  c.beginPath()
  let prev=null,first,last
  coords.forEach((v,i)=>{
    if(!v){prev=null;return}
    const x=ox+v[0]*scale,y=oy+v[1]*scale
    if(prev===null||breaks.has(i)||points[i][0]-prev>15000)c.moveTo(x,y)
    else c.lineTo(x,y)
    prev=points[i][0];first??=[x,y];last=[x,y]
  })
  c.strokeStyle='#102530';c.lineWidth=6;c.stroke();c.strokeStyle='#3ed7b3';c.lineWidth=3.5;c.stroke()
  dot(c,...first,'#78efc7');dot(c,...last,'#ffb169')
  const v=coords[index]
  if(v)dot(c,ox+v[0]*scale,oy+v[1]*scale,'white',6)
}
function draw(){
  if(!points.length||$('data').hidden)return
  const i=+$('cursor').value,p=points[i],metric=+$('metric').value
  const [,unit,d,read]=metrics[metric],v=read(p)
  $('value').textContent=hour(revision+p[0])+' · '+num(v,d,' '+unit)
  $('point').replaceChildren()
  for(const k of [0,3,1,6,4,7,8,9]){
    const [label,u,d,get]=metrics[k],box=node('div')
    box.append(node('small',label),node('b',num(get(p),d,' '+u)));$('point').append(box)
  }
  const [c,w,h]=surface('plot')
  let min=Infinity,max=-Infinity
  for(const row of points)if(finite(read(row))){min=Math.min(min,read(row));max=Math.max(max,read(row))}
  c.fillStyle='#a1b7c1'
  if(finite(min)){
    const left=64,x=p=>left+(w-left-6)*p[0]/Math.max(1,points.at(-1)[0]),y=v=>max===min?h/2:10+(max-v)*(h-20)/(max-min)
    for(let n=0;n<=(max===min?0:3);n++){
      const label=min+n*(max-min)/3,pos=y(label)
      c.fillText(num(label,d),0,pos+4);c.strokeStyle='#28414c';c.beginPath();c.moveTo(left,pos);c.lineTo(w,pos);c.stroke()
    }
    let prev=null;c.beginPath();c.fillStyle='#70e1c0'
    for(const [index,row] of points.entries()){
      const value=read(row)
      if(!finite(value)){prev=null;continue}
      const xx=x(row),yy=y(value)
      if(prev===null||breaks.has(index)||row[0]-prev>6000){c.moveTo(xx,yy);c.fillRect(xx-1.6,yy-1.6,3.2,3.2)}
      else c.lineTo(xx,yy)
      prev=row[0]
    }
    c.strokeStyle='#70e1c0';c.lineWidth=2;c.stroke()
    c.strokeStyle='#ffba7d';c.lineWidth=1;c.beginPath();c.moveTo(x(p),0);c.lineTo(x(p),h);c.stroke()
    if(finite(v))dot(c,x(p),y(v),'#ffc28f')
  }else c.fillText('Brak pomiaru dla tego parametru.',12,30)
  map(i)
}
$('cursor').oninput=draw;$('metric').onchange=draw
$('tiles').onclick=()=>{background=!background;map(+$('cursor').value)}
function seek(e){
  if(!points.length)return
  const target=(e.offsetX-64)/Math.max(1,$('plot').clientWidth-70)*points.at(-1)[0]
  let lo=0,hi=points.length-1
  while(lo<hi){const mid=(lo+hi)>>1;if(points[mid][0]<target)lo=mid+1;else hi=mid}
  $('cursor').value=lo;draw()
}
$('plot').onpointerdown=seek
$('plot').onpointermove=e=>{if(e.buttons===1)seek(e)}
window.addEventListener('resize',draw)
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
// The phone opens the panel with a ready read-only session. Take it out of the address at once.
const ready=/^#s=([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1]
if(ready){history.replaceState(null,'',location.pathname);enter(ready)}
