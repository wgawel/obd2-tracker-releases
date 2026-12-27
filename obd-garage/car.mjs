// One adapter, several phones: which one goes first, which one holds it now and who asks for it.
// Only the primary phone is stored. The rest is true for seconds, so it stays in memory.
const HELD=40000,ASKED=60000

export function car(db,phones,clock=Date.now){
  db.exec('CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const read=db.prepare("SELECT value FROM settings WHERE name='primary'")
  const write=db.prepare("INSERT OR REPLACE INTO settings(name,value) VALUES('primary',?)")
  let holder=null,wish=null
  return {
    /** The state as the phone `me` sees it, or null for a request that makes no sense. */
    exchange(me,{holding,take,primary}={}){
      const now=clock(),list=phones.list(me)
      const known=id=>list.find(d=>d.id===id)
      if(holding!==undefined&&typeof holding!=='boolean')return null
      if(take!==undefined&&typeof take!=='boolean')return null
      if(primary!==undefined&&primary!==''&&!known(primary))return null
      if(primary!==undefined)write.run(primary)
      if(holder&&(now-holder.at>=HELD||!known(holder.id)))holder=null
      if(wish&&(now-wish.at>=ASKED||!known(wish.id)))wish=null
      if(take)wish={id:me,at:now}
      if(holding){holder={id:me,at:now};if(wish?.id===me)wish=null}
      else if(holding===false&&holder?.id===me)holder=null
      const view=id=>{const d=id?known(id):null;return d?{name:d.name,me:d.me}:null}
      return {primary:view(read.get()?.value),holder:view(holder?.id),release:holding===true&&!!wish&&wish.id!==me}
    }
  }
}
