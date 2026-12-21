import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {timingSafeEqual} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const string=(s,len)=>typeof s==='string' && s.length<=len && !/[\u0000-\u001f]/.test(s)
const validKey=k=>typeof k==='string' && /^[A-Za-z0-9_-]{32,128}$/.test(k)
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
export function garage(filename,keys) {
  if(keys.length!==2 || !keys.every(validKey) || keys[0]===keys[1])
    throw new Error('Ustaw dwa różne klucze kierowców, 32–128 znaków A-Z a-z 0-9 _ -')
  const db=new DatabaseSync(filename)
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS records(seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, stamp INTEGER NOT NULL, data TEXT NOT NULL)')
  const current=db.prepare('SELECT data,stamp FROM records WHERE uid=?')
  const save=db.prepare('INSERT OR REPLACE INTO records(uid,stamp,data) VALUES(?,?,?)')
  const page=db.prepare('SELECT seq,data FROM records WHERE seq>? ORDER BY seq LIMIT 51')
  const api=createServer(async (req,res)=>{
    const send=(code,body={})=>{
      res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
      res.end(JSON.stringify(body))
    }
    try {
      if(req.method==='GET' && req.url==='/health') return send(200,{ok:true})
      const auth=Buffer.from(req.headers.authorization||'')
      const who=keys.findIndex(key=>{
        const expected=Buffer.from('Bearer '+key)
        return expected.length===auth.length && timingSafeEqual(auth,expected)
      })
      if(who<0) return send(401)
      if(req.method==='GET' && req.url==='/v1/me') return send(200,{garage:1,slot:who?'B':'A'})
      if(req.method!=='POST'||req.url!=='/v1/sync') return send(404)
      let n=0,parts=[]
      for await(const part of req) {
        n+=part.length
        if(n>2000000) return send(413)
        parts.push(part)
      }
      const {cursor,changes}=JSON.parse(Buffer.concat(parts).toString('utf8'))
      if(!integer(cursor)||!Array.isArray(changes)||changes.length>10||!changes.every(validate)) return send(400)
      const accepted=[]
      db.exec('BEGIN IMMEDIATE')
      try {
        for(const e of changes) {
          const old=current.get(e.uid)
          if(!old||e.stamp>old.stamp) save.run(e.uid,e.stamp,JSON.stringify(e))
          accepted.push(JSON.parse(current.get(e.uid).data))
        }
        db.exec('COMMIT')
      } catch(err) { db.exec('ROLLBACK'); throw err }
      const rows=page.all(cursor)
      let bytes=0,count=0
      while(count<rows.length && count<50 && bytes<1500000) bytes+=Buffer.byteLength(rows[count++].data)
      const events=rows.slice(0,count)
      send(200,{accepted,events:events.map(x=>JSON.parse(x.data)),cursor:events.at(-1)?.seq??cursor,more:count<rows.length})
    } catch(err) { send(err instanceof SyntaxError?400:500) }
  })
  api.requestTimeout=30000
  api.on('close',()=>db.close())
  return api
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const options=JSON.parse(readFileSync('/data/options.json','utf8'))
  garage('/data/garage.db',[options.driver_a_key,options.driver_b_key]).listen(8091,'0.0.0.0')
}
