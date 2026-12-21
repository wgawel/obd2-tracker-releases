// An immutable route is published only after receipt of its final page.
// The page contains rows in Android points order, omitting the local numeric trip id.
const id=s=>typeof s==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s)
const uint=v=>Number.isSafeInteger(v)&&v>=0
const nullable=(v,max)=>v===null||Number.isFinite(v)&&Math.abs(v)<=max
const source=new Set(['','01A2','015E','ustaw cylindry i gęstość'])
const fault=f=>Array.isArray(f)&&f.length===3&&uint(f[0])&&['Zapisane','Oczekujące'].includes(f[1])&&
    typeof f[2]==='string'&&/^[PBCU][0-3][0-9A-F]{3}$/.test(f[2])
function valid(p,prev,end) {
  return Array.isArray(p)&&p.length===21&&uint(p[0])&&p[0]>prev&&p[0]<=end&&
    uint(p[1])&&p[1]<=p[0]&&Number.isFinite(p[2])&&p[2]>=0&&Number.isFinite(p[3])&&p[3]>=0&&
    nullable(p[4],90)&&nullable(p[5],180)&&(p[4]===null)===(p[5]===null)&&source.has(p[13])&&
    p.every((v,i)=>i===13||i===20||v===null||Number.isFinite(v)&&Math.abs(v)<1e14)&&
    Number.isFinite(p[14])&&[null,'01A6','DD01'].includes(p[20])
}
export function archive(db,current,save) {
  db.exec('CREATE TABLE IF NOT EXISTS routes(uid TEXT PRIMARY KEY, bundle TEXT, total INTEGER, received INTEGER, last INTEGER);'+
    'CREATE TABLE IF NOT EXISTS pages(uid TEXT, start INTEGER, payload TEXT, PRIMARY KEY(uid,start))')
  const state=db.prepare('SELECT * FROM routes WHERE uid=?')
  const load=db.prepare('SELECT payload FROM pages WHERE uid=? AND start=?')
  const complete=uid=>{const r=state.get(uid);return !!r&&r.total===r.received}
  function remove(uid) {
    db.prepare('DELETE FROM pages WHERE uid=?').run(uid)
    db.prepare('DELETE FROM routes WHERE uid=?').run(uid)
  }
  function get(query,send) {
    const uid=query.get('uid'), start=Number(query.get('start'))
    if(!id(uid)||!uint(start))return send(400)
    if(!complete(uid))return send(410)
    const page=load.get(uid,start)
    return page?send(200,JSON.parse(page.payload)):send(404)
  }
  function put(body,send) {
    const {uid,bundle,total,start,rows,faults}=body
    if(!id(uid)||!id(bundle)||!uint(total)||!total||total>1000000||!uint(start)||start>=total||
      !Array.isArray(rows)||!rows.length||rows.length>600||rows.length+start>total||
      !Array.isArray(faults)||faults.length>(start?0:10000)||!faults.every(fault)) return send(400)
    const record=current.get(uid)
    if(!record)return send(409)
    const leg=JSON.parse(record.data)
    if(leg.type!=='leg')return send(410)
    const old=state.get(uid)
    if(old&&(old.total!==total||old.bundle!==bundle))return send(409)
    const received=old?.received??0
    const payload=JSON.stringify({uid,bundle,total,start,rows,faults})
    if(start<received&&load.get(uid,start)?.payload===payload)return send(200,{next:received})
    if(start!==received)return send(409,{next:received})
    let last=old?.last??-1
    for(const row of rows) {
      if(!valid(row,last,leg.until-leg.at))return send(400)
      last=row[0]
    }
    const next=start+rows.length
    if(next===total&&Math.max(1,last)!==leg.until-leg.at)return send(400)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO pages VALUES(?,?,?)').run(uid,start,payload)
      db.prepare('INSERT OR REPLACE INTO routes VALUES(?,?,?,?,?)').run(uid,bundle,total,next,last)
      // Issue a fresh sequence number, keeping the summary compatible with 1.0 clients.
      if(next===total)save.run(uid,leg.stamp,record.data)
      db.exec('COMMIT')
    } catch(e){db.exec('ROLLBACK');throw e}
    send(200,{next})
  }
  return {put,get,remove,complete}
}
