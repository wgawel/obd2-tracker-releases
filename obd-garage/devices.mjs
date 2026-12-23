// Phones and their keys. The server keeps only a digest of each key, so the database never reveals one.
import {createHash,randomBytes,randomInt,timingSafeEqual} from 'node:crypto'

const LETTERS='0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Without I, L, O and U, which are easy to misread.
const LIFE=600000,LIVE=5,MISSES=30
const digest=key=>createHash('sha256').update(key).digest('hex')
export const cleanName=name=>typeof name==='string'?name.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,60):''
/** Accepts what people type: lower case, spaces, dashes and the letters that look like digits. */
export const cleanCode=code=>typeof code==='string'?code.toUpperCase().replace(/[\s-]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1'):''

export function devices(db,keys,clock=Date.now){
  db.exec('CREATE TABLE IF NOT EXISTS devices(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, seen INTEGER NOT NULL)')
  const byHash=db.prepare('SELECT id,name,created,seen FROM devices WHERE hash=?')
  const all=db.prepare('SELECT id,name,created,seen FROM devices ORDER BY id')
  const touch=db.prepare('UPDATE devices SET seen=? WHERE id=?')
  const seen={A:0,B:0},codes=new Map()
  let misses=0,since=0
  const live=()=>{const now=clock();for(const [code,c] of codes)if(c.expires<=now)codes.delete(code);return codes.size}
  return {
    /** The phone behind an Authorization header, or null. */
    find(header){
      const auth=Buffer.from(header||''),now=clock()
      const old=keys.findIndex(key=>{
        if(key===null)return false
        const expected=Buffer.from('Bearer '+key)
        return expected.length===auth.length&&timingSafeEqual(auth,expected)
      })
      if(old>=0){const slot=old?'B':'A';seen[slot]=now;return {id:slot,slot,name:'Telefon '+slot,legacy:true}}
      const key=/^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(header||'')?.[1]
      const row=key&&byHash.get(digest(key))
      if(!row)return null
      if(now-row.seen>60000)touch.run(now,row.id)
      return {id:String(row.id),slot:'',name:row.name,legacy:false}
    },
    list(me=''){
      return [...keys.map((key,i)=>key&&{id:i?'B':'A',name:'Telefon '+(i?'B':'A'),created:0,seen:seen[i?'B':'A'],legacy:true}).filter(Boolean),
        ...all.all().map(d=>({...d,id:String(d.id),legacy:false}))].map(d=>({...d,me:d.id===me}))
    },
    rename(id,name){return db.prepare('UPDATE devices SET name=? WHERE id=?').run(name,Number(id)).changes>0},
    /** Keys from the app options can only be removed there. */
    remove(id){return /^\d+$/.test(id)&&db.prepare('DELETE FROM devices WHERE id=?').run(Number(id)).changes>0},
    invite(){
      if(live()>=LIVE)codes.delete(codes.keys().next().value)
      const code=Array.from({length:8},()=>LETTERS[randomInt(32)]).join('')
      codes.set(code,{expires:clock()+LIFE})
      return {code,expires:clock()+LIFE,seconds:LIFE/1000}
    },
    /** Returns a new key once per code. Guessing is limited while any code is valid. */
    pair(input,name){
      const now=clock()
      if(!live())return {status:404}
      if(now-since>LIFE){since=now;misses=0}
      if(misses>=MISSES)return {status:429}
      const code=cleanCode(input)
      if(!codes.delete(code)){misses++;return {status:404}}
      const key=randomBytes(32).toString('base64url'),label=cleanName(name)||'Telefon'
      const id=db.prepare('INSERT INTO devices(name,hash,created,seen) VALUES(?,?,?,?)').run(label,digest(key),now,now).lastInsertRowid
      return {status:200,key,id:String(id),name:label}
    }
  }
}
