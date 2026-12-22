import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {archive} from './tracks.mjs'
import {randomBytes,timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const string=(s,len)=>typeof s==='string' && s.length<=len && !/[\u0000-\u001f]/.test(s)
class ConfigurationError extends Error {}
function driverKeys(values) {
  if(!Array.isArray(values)||values.length!==2)throw new ConfigurationError('Nieprawidłowy układ opcji kierowców.')
  const keys=['driver_a_key','driver_b_key'].map((name,i)=>{
    const value=values[i]??''
    if(typeof value!=='string')throw new ConfigurationError(name+' musi być tekstem.')
    const key=value.trim()
    if(!key)return null
    if(key.length<32||key.length>128)throw new ConfigurationError(name+' musi mieć od 32 do 128 znaków.')
    if(!/^[A-Za-z0-9_-]+$/.test(key))throw new ConfigurationError(name+' zawiera niedozwolone znaki. Użyj liter A–Z, a–z, cyfr, łącznika lub podkreślenia.')
    return key
  })
  if(!keys.some(Boolean))throw new ConfigurationError('Brak kluczy. Ustaw driver_a_key lub driver_b_key. Drugi klucz może pozostać pusty.')
  if(keys[0]===keys[1])throw new ConfigurationError('driver_a_key i driver_b_key są identyczne. Wygeneruj różne klucze lub wyczyść nieużywane pole.')
  return keys
}
function validate(e) {
  if(!e || typeof e!=='object' || !/^[0-9a-f-]{36}$/.test(e.uid) ||
     !integer(e.stamp,1,Date.now()+86400000)) return false
  let fields=['uid','stamp','type']
  if(e.type==='deleted') return Object.keys(e).every(k=>fields.includes(k))
  fields.push('driver','at','ml')
  if(!string(e.driver,60)||!integer(e.at,1)||!integer(e.ml)) return false
  if(e.type==='fuel') {
    fields.push('paid','km','station','full')
    if(!integer(e.paid,0,1000000)||!integer(e.ml,1,200000)||!string(e.station,120)||
       typeof e.full!=='boolean'||!Number.isFinite(e.km)||e.km< -1||e.km>10000000) return false
  } else if(e.type==='leg') {
    fields.push('until','bins','meters','closed','covered')
    if(!integer(e.until,e.at+1)||!integer(e.meters)||!integer(e.covered,0,e.until-e.at)||
       typeof e.closed!=='boolean'||!Array.isArray(e.bins)||e.bins.length%4||e.bins.length>40000) return false
    const max=[e.until-e.at,e.ml,e.meters,e.covered]
    for(let i=0;i<e.bins.length;i++) if(!integer(e.bins[i],i<4?0:e.bins[i-4],max[i%4])) return false
  } else return false
  return Object.keys(e).every(k=>fields.includes(k))
}
export function garage(filename,values) {
  const keys=driverKeys(values)
  const db=new DatabaseSync(filename)
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records(seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, stamp INTEGER NOT NULL, data TEXT NOT NULL)')
  const current=db.prepare('SELECT data,stamp FROM records WHERE uid=?')
  const save=db.prepare('INSERT OR REPLACE INTO records(uid,stamp,data) VALUES(?,?,?)')
  const page=db.prepare('SELECT seq,data FROM records WHERE seq>? ORDER BY seq LIMIT 51')
  const tracks=archive(db,current,save)
  const sessions=new Map()
  const files=new Map([['/',['index.html','text/html']],['/panel.css',['panel.css','text/css']],
    ['/panel.mjs',['panel.mjs','text/javascript']],['/stats.mjs',['stats.mjs','text/javascript']]])
  const api=createServer(async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Referrer-Policy','strict-origin')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
    const send=(code,body={})=>{
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
      res.end(JSON.stringify(body))
    }
    try {
      if(req.method==='GET' && req.url==='/health') return send(200,{ok:true})
      if(req.method==='GET'&&files.has(req.url)){
        const [name,mime]=files.get(req.url)
        const content=readFileSync(new URL('./'+name,import.meta.url))
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'})
        return res.end(content)
      }
      const auth=Buffer.from(req.headers.authorization||'')
      const who=keys.findIndex(key=>{
        if(key===null)return false
        const expected=Buffer.from('Bearer '+key)
        return expected.length===auth.length && timingSafeEqual(auth,expected)
      })
      const now=Date.now(), bearer=req.headers.authorization
      for(const [key,expires] of sessions)if(expires<=now)sessions.delete(key)
      if(who<0&&!sessions.has(bearer))return send(401)
      const url=new URL(req.url,'http://garage')
      if(req.method==='GET'&&url.pathname==='/v2/track')return tracks.get(url.searchParams,send)
      if(req.method==='GET'&&url.pathname==='/v2/summary'){
        const cursor=Number(url.searchParams.get('cursor'))
        if(!integer(cursor))return send(400)
        const rows=page.all(cursor).slice(0,50)
        const events=rows.map(r=>JSON.parse(r.data)).filter(e=>e.type!=='deleted')
        return send(200,{events,tracks:events.filter(e=>tracks.complete(e.uid)).map(e=>e.uid),
          cursor:rows.at(-1)?.seq??cursor,more:rows.length===50})
      }
      if(req.method==='DELETE'&&req.url==='/v2/session'){sessions.delete(bearer);return send(200)}
      if(who<0)return send(403)
      if(req.method==='POST'&&req.url==='/v2/session'){
        if(sessions.size>=64)sessions.delete(sessions.keys().next().value)
        const token=randomBytes(32).toString('base64url')
        sessions.set('Bearer '+token,now+1800000)
        return send(200,{token})
      }
      if(req.method==='GET' && req.url==='/v1/me') return send(200,{garage:1,tracks:2,slot:who?'B':'A'})
      if(req.method!=='POST'||!['/v1/sync','/v2/track'].includes(req.url)) return send(404)
      let n=0,parts=[]
      for await(const part of req) {
        n+=part.length
        if(n>2000000) return send(413)
        parts.push(part)
      }
      const body=JSON.parse(Buffer.concat(parts).toString('utf8'))
      if(!body || typeof body!=='object')return send(400)
      if(req.url==='/v2/track')return tracks.put(body,send)
      const {cursor,changes}=body
      if(!integer(cursor)||!Array.isArray(changes)||changes.length>10||!changes.every(validate)) return send(400)
      const accepted=[]
      db.exec('BEGIN IMMEDIATE')
      try {
        for(const e of changes) {
          const old=current.get(e.uid)
          if(!old||e.stamp>old.stamp){
            const prior=old&&JSON.parse(old.data)
            if(!prior||e.type==='deleted'||prior.type==='fuel'&&e.type==='fuel'){
              save.run(e.uid,e.stamp,JSON.stringify(e))
              if(e.type==='deleted')tracks.remove(e.uid)
            }
          }
          accepted.push(JSON.parse(current.get(e.uid).data))
        }
        db.exec('COMMIT')
      } catch(err) { db.exec('ROLLBACK'); throw err }
      const rows=page.all(cursor)
      let bytes=0,count=0
      while(count<rows.length && count<50 && bytes<1500000) bytes+=Buffer.byteLength(rows[count++].data)
      const events=rows.slice(0,count)
      const data=events.map(x=>JSON.parse(x.data))
      send(200,{accepted,events:data,tracks:data.filter(e=>tracks.complete(e.uid)).map(e=>e.uid),
        cursor:events.at(-1)?.seq??cursor,more:count<rows.length})
    } catch(err) { send(err instanceof SyntaxError?400:500) }
  })
  api.requestTimeout=30000
  api.on('close',()=>db.close())
  return api
}
// Never open the database or accept keys over HTTP while configuration is incomplete.
export function configuredServer(filename,optionsFile,warn=console.warn) {
  let options
  try {
    options=JSON.parse(readFileSync(optionsFile,'utf8'))
  } catch {
    warn('OBD Tracker · nie można odczytać /data/options.json.')
  }
  try {
    if(!options||typeof options!=='object'||Array.isArray(options))throw new ConfigurationError('Brak prawidłowej konfiguracji dodatku.')
    return garage(filename,[options.driver_a_key,options.driver_b_key])
  } catch(e) {
    if(!(e instanceof ConfigurationError))throw e
    warn('OBD Tracker · '+e.message+' W telefonie wybierz Ustawienia → Kierowca i Home Assistant → Wygeneruj klucz i skopiuj. Zapisz konfigurację w Home Assistant i uruchom dodatek ponownie.')
    return createServer((req,res)=>{
      const home=req.method==='GET'&&req.url==='/'
      res.writeHead(503,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'X-OBD-Setup':'required','Content-Type':home?'text/plain; charset=utf-8':'application/json'})
      res.end(home?'OBD Tracker · Sprawdź konfigurację kluczy kierowców w Home Assistant. Szczegóły znajdziesz w dzienniku dodatku.':'{"ok":false,"error":"setup_required"}')
    })
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  configuredServer('/data/garage.db','/data/options.json').listen(8091,'0.0.0.0')
}
