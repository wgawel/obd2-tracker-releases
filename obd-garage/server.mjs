import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {archive} from './tracks.mjs'
import {devices,cleanName} from './devices.mjs'
import {service} from './service.mjs'
import {logs} from './logs.mjs'
import {car} from './car.mjs'
import {qr} from './qr.mjs'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {pathToFileURL} from 'node:url'

export const VERSION='1.3.0' // The same as in config.yaml. A test compares them.
const DEFAULT_URL='https://obd.gaw.ovh',RELEASES='https://github.com/wgawel/obd2-tracker-releases/releases'
// Lets Android open pairing links in the app without asking. The fingerprint is public: every APK carries it.
const ASSETLINKS=JSON.stringify([{relation:['delegate_permission/common.handle_all_urls'],target:{namespace:'android_app',
  package_name:'pl.wgawel.obd',sha256_cert_fingerprints:['FC:E5:7C:F4:ED:FF:2E:F5:BB:09:1A:B4:80:36:3D:A8:AC:CC:1C:EC:0A:5A:D2:BC:39:14:47:D4:DE:5D:12:AD']}}])
/** Address without a path, or null. */
export function origin(value){
  try{
    const u=new URL(value)
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname==='/'&&value.length<=70?u.origin:null
  }catch{return null}
}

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
  if(keys[0]!==null&&keys[0]===keys[1])throw new ConfigurationError('driver_a_key i driver_b_key są identyczne. Wygeneruj różne klucze lub wyczyść nieużywane pole.')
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
async function read(req,limit) {
  let n=0
  const parts=[]
  for await(const part of req) {
    n+=part.length
    if(n>limit) return null
    parts.push(part)
  }
  return Buffer.concat(parts)
}
/** Address of the newest APK: a stable one when it exists. Asked for at most once in ten minutes. */
function apk(fetcher) {
  let link='',until=0
  return async()=>{
    if(Date.now()<until)return link||RELEASES
    until=Date.now()+600000
    try{
      const list=await (await fetcher('https://api.github.com/repos/wgawel/obd2-tracker-releases/releases?per_page=30',
        {headers:{'User-Agent':'ObdTracker-HA'},signal:AbortSignal.timeout(8000)})).json()
      const found=list.filter(r=>!r.draft).flatMap(r=>r.assets.map(a=>({test:r.prerelease,url:a.browser_download_url,code:+(/^obd2-tracker-(\d+)\.apk$/.exec(a.name)?.[1]??0)})))
        .filter(a=>a.code&&a.url.startsWith(RELEASES+'/download/')).sort((a,b)=>a.test-b.test||b.code-a.code)
      link=found[0]?.url??''
    }catch{link=''}
    return link||RELEASES
  }
}
/** The public server for phones and the browser. Its panel property serves Home Assistant only. */
export function garage(filename,values,{publicUrl=DEFAULT_URL,root,token='',fetcher=fetch,warn=console.warn,trusted=ip=>ip==='172.30.32.2'}={}) {
  const keys=driverKeys(values)
  const address=origin(publicUrl)
  if(!address)throw new ConfigurationError('public_url musi być adresem HTTPS bez ścieżki, np. '+DEFAULT_URL+'.')
  root??=filename===':memory:'?mkdtempSync(join(tmpdir(),'obd-garage-')):dirname(filename)
  const db=new DatabaseSync(filename)
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records(seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, stamp INTEGER NOT NULL, data TEXT NOT NULL)')
  const current=db.prepare('SELECT data,stamp FROM records WHERE uid=?')
  const save=db.prepare('INSERT OR REPLACE INTO records(uid,stamp,data) VALUES(?,?,?)')
  const page=db.prepare('SELECT seq,data FROM records WHERE seq>? ORDER BY seq LIMIT 51')
  const tracks=archive(db,current,save)
  const phones=devices(db,keys),book=service(db,root),obd=logs(root,token,{fetcher,warn}),newest=apk(fetcher)
  const invitation=(base=address)=>{
    const {code,seconds}=phones.invite(),url=base+'/polacz#'+code
    return {code:code.slice(0,4)+'-'+code.slice(4),seconds,url,qr:qr(url)}
  }
  const sessions=new Map()
  const vehicle=car(db,phones)
  const files=new Map([['/',['index.html','text/html']],['/panel.css',['panel.css','text/css']],
    ['/panel.mjs',['panel.mjs','text/javascript']],['/stats.mjs',['stats.mjs','text/javascript']],
    ['/polacz',['polacz.html','text/html']],['/polacz.mjs',['polacz.mjs','text/javascript']]])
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
      if(req.method==='GET'&&req.url==='/.well-known/assetlinks.json'){
        res.writeHead(200,{'Content-Type':'application/json'})
        return res.end(ASSETLINKS)
      }
      if(req.method==='GET'&&req.url==='/apk'){
        res.writeHead(302,{Location:await newest()})
        return res.end()
      }
      if(req.method==='POST'&&req.url==='/v3/pair'){
        const body=JSON.parse((await read(req,2000))?.toString('utf8')??'null')
        const {status,...result}=phones.pair(body?.code,body?.name)
        return send(status,status===200?result:{error:status===429?'wait':'code'})
      }
      const now=Date.now(), bearer=req.headers.authorization, who=phones.find(bearer)
      for(const [key,expires] of sessions)if(expires<=now)sessions.delete(key)
      if(!who&&!sessions.has(bearer))return send(401)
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
      if(!who)return send(403)
      if(req.method==='POST'&&req.url==='/v2/session'){
        if(sessions.size>=64)sessions.delete(sessions.keys().next().value)
        const token=randomBytes(32).toString('base64url')
        sessions.set('Bearer '+token,now+1800000)
        return send(200,{token})
      }
      if(req.method==='GET' && req.url==='/v1/me') return send(200,{garage:1,tracks:2,api:3,version:VERSION,slot:who.slot,
        device:{id:who.id,name:who.name},github:obd.state.github})
      if(req.method==='GET'&&req.url==='/v3/devices')return send(200,{devices:phones.list(who.id)})
      if(url.pathname==='/v3/file'){
        const name=url.searchParams.get('name')??''
        return req.method==='POST'?await book.putFile(name,req,send):req.method==='GET'?book.getFile(name,res,send):send(404)
      }
      if(req.method==='POST'&&url.pathname==='/v3/log'){
        const data=await read(req,6000000)
        return data?obd.put(url.searchParams.get('kind'),data,send):send(413)
      }
      if(req.method!=='POST'||!['/v1/sync','/v2/track','/v3/invite','/v3/device','/v3/device/remove','/v3/service','/v3/car'].includes(req.url)) return send(404)
      const data=await read(req,2000000)
      if(!data)return send(413)
      const body=JSON.parse(data.toString('utf8'))
      if(!body || typeof body!=='object')return send(400)
      if(req.url==='/v2/track')return tracks.put(body,send)
      if(req.url==='/v3/service')return book.sync(body,send)
      if(req.url==='/v3/car'){
        const state=vehicle.exchange(who.id,body)
        return state?send(200,state):send(400)
      }
      if(req.url==='/v3/invite')return send(200,invitation(origin(body.origin??'')??address))
      if(req.url==='/v3/device'){
        const name=cleanName(body.name)
        return send(name&&(who.legacy||phones.rename(who.id,name))?200:400)
      }
      if(req.url==='/v3/device/remove')return send(phones.remove(String(body.id))?200:404)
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
      const list=events.map(x=>JSON.parse(x.data))
      send(200,{accepted,api:3,events:list,tracks:list.filter(e=>tracks.complete(e.uid)).map(e=>e.uid),
        cursor:events.at(-1)?.seq??cursor,more:count<rows.length})
    } catch(err) { send(err instanceof SyntaxError?400:500) }
  })
  api.requestTimeout=120000 // Invoice photos over a mobile network.
  // Home Assistant has already logged the person in and is the only one who can reach this port.
  const assets=new Map([['/',['setup.html','text/html']],['/setup.mjs',['setup.mjs','text/javascript']],['/panel.css',['panel.css','text/css']]])
  api.panel=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'")
    const send=(code,body={})=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(body))}
    try{
      if(!trusted((req.socket.remoteAddress??'').replace(/^::ffff:/,'')))return send(403)
      const url=new URL(req.url,'http://panel')
      if(req.method==='GET'&&assets.has(url.pathname)){
        const [name,mime]=assets.get(url.pathname)
        res.writeHead(200,{'Content-Type':mime+'; charset=utf-8'})
        return res.end(readFileSync(new URL('./'+name,import.meta.url)))
      }
      if(req.method==='GET'&&url.pathname==='/api/state')return send(200,{version:VERSION,url:address,devices:phones.list(),
        logs:obd.list().slice(0,20),github:obd.state})
      if(req.method==='GET'&&url.pathname==='/api/log'){
        const name=url.searchParams.get('name')??'',data=obd.read(name)
        if(!data)return send(404)
        res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="'+name+'"'})
        return res.end(data)
      }
      if(req.method==='POST'&&url.pathname==='/api/invite')return send(200,invitation())
      if(req.method==='POST'&&url.pathname==='/api/remove')return send(phones.remove(JSON.parse((await read(req,2000))??'{}').id)?200:404)
      send(404)
    }catch(err){send(err instanceof SyntaxError?400:500)}
  })
  const retry=setInterval(()=>obd.forward(),900000)
  retry.unref()
  api.on('close',()=>{clearInterval(retry);api.panel.close();db.close()})
  api.phones=phones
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
    const api=garage(filename,[options.driver_a_key,options.driver_b_key],
      {publicUrl:options.public_url||DEFAULT_URL,token:typeof options.logs_token==='string'?options.logs_token.trim():'',warn})
    if(!api.phones.list().length)warn('OBD Tracker · Brak połączonych telefonów. Otwórz OBD Tracker w Home Assistant i wybierz Dodaj telefon.')
    return api
  } catch(e) {
    if(!(e instanceof ConfigurationError))throw e
    warn('OBD Tracker · '+e.message+' Popraw konfigurację w Home Assistant i uruchom aplikację ponownie. Klucze kierowców mogą zostać puste: telefony łączy się kodem QR.')
    return createServer((req,res)=>{
      const home=req.method==='GET'&&req.url==='/'
      res.writeHead(503,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
        'X-OBD-Setup':'required','Content-Type':home?'text/plain; charset=utf-8':'application/json'})
      res.end(home?'OBD Tracker · Sprawdź konfigurację w Home Assistant. Szczegóły są w dzienniku aplikacji.':'{"ok":false,"error":"setup_required"}')
    })
  }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const api=configuredServer('/data/garage.db','/data/options.json').listen(8091,'0.0.0.0')
  api.panel?.listen(8099,'0.0.0.0')
}
