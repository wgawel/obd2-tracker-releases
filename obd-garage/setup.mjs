// Runs inside Home Assistant. Every address is relative, because ingress adds its own prefix.
const $=id=>document.getElementById(id)
const node=(tag,text='',cls='')=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el}
const when=t=>t?new Date(t).toLocaleString('pl-PL',{dateStyle:'medium',timeStyle:'short'}):''
let timer,known=''
async function api(path,body){
  const res=await fetch('api/'+path,body?{method:'POST',body:JSON.stringify(body)}:{cache:'no-store'})
  if(!res.ok)throw Error('Aplikacja nie odpowiada (HTTP '+res.status+'). Sprawdź jej dziennik.')
  return res.json()
}
function row(title,detail,button){
  const line=node('div','','line'),words=node('div')
  words.append(node('strong',title),node('small',detail));line.append(words)
  if(button)line.append(button)
  return line
}
async function refresh(){
  try{
    const s=await api('state'),phones=s.devices
    $('problem').textContent=''
    const now=phones.map(d=>d.id).join()
    if(known&&now.length>known.length)hide('Telefon połączony.')
    known=now
    $('phones').replaceChildren(...phones.map(d=>{
      let button=null
      if(!d.legacy){
        button=node('button','Odłącz')
        button.onclick=async()=>{
          if(button.dataset.sure!=='1'){button.dataset.sure='1';button.textContent='Na pewno odłączyć?';setTimeout(()=>{button.dataset.sure='';button.textContent='Odłącz'},4000);return}
          await api('remove',{id:d.id}).catch(e=>{$('problem').textContent=e.message});refresh()
        }
      }
      return row(d.name,(d.seen?'Ostatnio '+when(d.seen):'Jeszcze się nie odezwał')+(d.legacy?' · klucz z konfiguracji aplikacji':''),button)
    }))
    if(!phones.length)$('phones').append(node('p','Nie ma jeszcze żadnego telefonu.','muted'))
    $('github').textContent=s.github.github?s.github.message:'Bez kopii na GitHub'
    $('logs').replaceChildren(...s.logs.map(l=>{
      const a=node('a','Pobierz','plain');a.href='api/log?name='+encodeURIComponent(l.name);a.download=l.name
      return row(l.name.startsWith('trip')?'Trasa':'Skan na postoju',when(l.at)+' · '+Math.ceil(l.size/1024)+' KB'+(l.waiting?' · czeka na GitHub':''),a)
    }))
    if(!s.logs.length)$('logs').append(node('p','Logi pojawią się po włączeniu wysyłki w telefonie.','muted'))
    $('about').textContent='Wersja '+s.version+' · adres dla telefonów: '+s.url
  }catch(e){$('problem').textContent=e instanceof TypeError?'Brak połączenia z Home Assistant.':e.message}
}
function hide(text){clearInterval(timer);$('code-box').hidden=true;$('invite').hidden=false;$('invite').textContent='Pokaż nowy kod';if(text)$('problem').textContent=text}
function draw(rows){
  const c=$('qr'),n=rows.length+8,size=8,g=c.getContext('2d')
  c.width=c.height=n*size;g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.fillStyle='#000'
  rows.forEach((r,y)=>[...r].forEach((v,x)=>{if(v==='1')g.fillRect((x+4)*size,(y+4)*size,size,size)}))
}
$('invite').onclick=async()=>{
  try{
    const i=await api('invite',{}),end=Date.now()+i.seconds*1000
    draw(i.qr);$('code').textContent=i.code;$('here').href=i.url
    $('invite').hidden=true;$('code-box').hidden=false
    clearInterval(timer)
    const tick=()=>{
      const left=Math.round((end-Date.now())/1000)
      if(left<=0)return hide()
      $('left').textContent='Kod działa jeszcze '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0')+' i tylko raz.'
      if(left%3===0)refresh()
    }
    tick();timer=setInterval(tick,1000)
  }catch(e){$('problem').textContent=e.message}
}
refresh();setInterval(()=>{if($('code-box').hidden&&!document.hidden)refresh()},15000)
