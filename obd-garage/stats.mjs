// Cumulative values at a boundary, interpolated from the minute samples.
function value(e,at,i){
  if(at<=e.at)return 0
  const total=[0,e.ml,e.meters,e.covered][i]
  if(at>=e.until)return total
  let t=0,v=0
  for(let n=0;n<e.bins.length;n+=4){
    const end=e.bins[n],y=e.bins[n+i]
    if(at-e.at<=end)return v+(y-v)*(at-e.at-t)/Math.max(1,end-t)
    t=end;v=y
  }
  return total*(at-e.at)/(e.until-e.at)
}
export function totals(legs,from=0,to=Infinity){
  const events=[]
  for(const leg of legs)if(leg.at<to&&leg.until>from){
    events.push([Math.max(leg.at,from),true,leg],[Math.min(leg.until,to),false,leg])
  }
  const active=new Set()
  let ms=0,ml=0,meters=0,covered=0,t=0
  for(const [end,add,leg] of events.sort((a,b)=>a[0]-b[0])){
    if(end>t&&active.size){
      const best=[...active].sort((a,b)=>b.covered/(b.until-b.at)-a.covered/(a.until-a.at)||b.meters-a.meters)[0]
      ms+=end-t
      ml+=value(best,end,1)-value(best,t,1)
      meters+=value(best,end,2)-value(best,t,2)
      covered+=value(best,end,3)-value(best,t,3)
    }
    if(add)active.add(leg)
    else active.delete(leg)
    t=end
  }
  return {ms,ml,meters,covered,avg:ms&&covered>0&&covered>=ms*.95&&meters>=100?ml*100/meters:null}
}
export function journeys(legs,gap=30){
  const groups=[]
  for(const leg of [...legs].sort((a,b)=>a.at-b.at)){
    let g=groups.at(-1)
    if(!g||leg.at>=g.end&&(g.closed||leg.at-g.end>=gap*60000)){
      g={at:leg.at,end:0,parts:[],closed:false}
      groups.push(g)
    }
    g.parts.push(leg)
    if(leg.until>=g.end){g.end=leg.until;g.closed=leg.closed}
  }
  return groups.map(g=>({...g,...totals(g.parts)}))
}
export function uniqueFills(records){
  const fills=[]
  for(const e of records.filter(x=>x.type==='fuel').sort((a,b)=>a.at-b.at||a.uid.localeCompare(b.uid))){
    let repeat=false
    for(let i=fills.length-1;i>=0&&e.at-fills[i].at<=900000;i--){
      if(Math.abs(e.ml-fills[i].ml)<=20&&Math.abs(e.paid-fills[i].paid)<=2){repeat=true;break}
    }
    if(!repeat) fills.push(e)
  }
  return fills
}
export function tanks(fills,legs){
  let first,ml=0,paid=0
  const list=[]
  for(const f of fills){
    ml+=f.ml;paid+=f.paid
    if(!f.full)continue
    if(first){
      const km=first.km>=0&&f.km>first.km?f.km-first.km:null
      const t=totals(legs,first.at,f.at)
      const ok=km&&t.covered>0&&t.covered>=t.ms*.95&&Math.abs(t.meters/1000-km)<=km*.05
      list.push({first,last:f,ml,paid,km,actual:km?ml/10/km:null,obd:ok?t.ml/10/km:null})
    }
    first=f;ml=0;paid=0
  }
  return list
}
