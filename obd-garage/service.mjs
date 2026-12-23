// Service book: entries, deadlines and, after separate consent on the phone, invoice files. The newest change wins.
import {createWriteStream,existsSync,mkdirSync,readdirSync,renameSync,rmSync,statSync,createReadStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'

const UID=/^(?:[0-9a-f-]{36}|plan:(?:c-[0-9a-f-]{36}|[a-z][a-z0-9-]{0,39}))$/
export const FILE=/^[0-9a-f-]{36}\.(jpg|pdf)$/
const FILE_LIMIT=31000000,DAY=86400000
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
function valid(c){
  return plain(c)&&Object.keys(c).every(k=>['uid','stamp','data'].includes(k))&&typeof c.uid==='string'&&UID.test(c.uid)&&
    Number.isSafeInteger(c.stamp)&&c.stamp>0&&c.stamp<=Date.now()+DAY&&
    (c.data===null||plain(c.data)&&(c.uid.startsWith('plan:')||c.data.uid===c.uid)&&JSON.stringify(c.data).length<=20000)
}
export function service(db,root){
  db.exec('CREATE TABLE IF NOT EXISTS service(seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, stamp INTEGER NOT NULL, data TEXT NOT NULL)')
  const dir=join(root,'files')
  const current=db.prepare('SELECT stamp,data FROM service WHERE uid=?')
  const save=db.prepare('INSERT OR REPLACE INTO service(uid,stamp,data) VALUES(?,?,?)')
  const page=db.prepare('SELECT seq,uid,stamp,data FROM service WHERE seq>? ORDER BY seq LIMIT 51')
  const row=(uid,r)=>({uid,stamp:r.stamp,data:JSON.parse(r.data)})
  function used(){
    const names=new Set()
    for(const r of db.prepare('SELECT data FROM service').iterate())
      for(const name of JSON.parse(r.data)?.files??[])if(typeof name==='string'&&FILE.test(name))names.add(name)
    return names
  }
  const stored=()=>existsSync(dir)?readdirSync(dir).filter(n=>FILE.test(n)):[]
  /** A day of grace protects a file sent before its entry. */
  function sweep(){
    const keep=used()
    for(const name of stored())if(!keep.has(name)&&Date.now()-statSync(join(dir,name)).mtimeMs>DAY)rmSync(join(dir,name))
  }
  return {
    sync(body,send){
      const {cursor,changes}=body
      if(!Number.isSafeInteger(cursor)||cursor<0||!Array.isArray(changes)||changes.length>50||!changes.every(valid))return send(400)
      const accepted=[]
      let removed=false
      db.exec('BEGIN IMMEDIATE')
      try{
        for(const c of changes){
          const old=current.get(c.uid)
          if(!old||c.stamp>old.stamp){save.run(c.uid,c.stamp,JSON.stringify(c.data));removed||=!!old}
          accepted.push(row(c.uid,current.get(c.uid)))
        }
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      if(removed)sweep()
      const rows=page.all(cursor),part=rows.slice(0,50),more=rows.length>50
      send(200,{accepted,events:part.map(r=>row(r.uid,r)),cursor:part.at(-1)?.seq??cursor,more,...(more?{}:{files:stored()})})
    },
    async putFile(name,req,send){
      if(!FILE.test(name))return send(400)
      const target=join(dir,name)
      if(existsSync(target)){req.resume();return send(200)}
      mkdirSync(dir,{recursive:true})
      const temp=join(dir,'.'+randomUUID())
      let size=0
      try{
        await pipeline(req,async function*(source){
          for await(const chunk of source){if((size+=chunk.length)>FILE_LIMIT)throw Object.assign(Error('size'),{status:413});yield chunk}
        },createWriteStream(temp,{mode:0o600}))
        if(!size)throw Object.assign(Error('empty'),{status:400})
        renameSync(temp,target)
      }catch(e){rmSync(temp,{force:true});if(e.status)return send(e.status);throw e}
      send(200)
    },
    getFile(name,res,send){
      if(!FILE.test(name))return send(400)
      const file=join(dir,name)
      if(!existsSync(file))return send(404)
      res.writeHead(200,{'Content-Type':name.endsWith('.pdf')?'application/pdf':'image/jpeg','Content-Length':statSync(file).size})
      createReadStream(file).on('error',()=>res.destroy()).pipe(res)
    }
  }
}
