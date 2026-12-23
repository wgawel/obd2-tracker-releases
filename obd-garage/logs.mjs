// OBD logs from the phones. Kept here and, with a token in the app options, copied to the private repository.
import {existsSync,mkdirSync,readdirSync,readFileSync,renameSync,rmSync,statSync,utimesSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join} from 'node:path'

export const REPO='wgawel/obd2-tracker-logs'
const ID=1505988698,NAME=/^(trip|scan)-[0-9a-f]{64}\.txt$/,KEEP=100
export function logs(root,token,{fetcher=fetch,warn=console.warn}={}){
  const dir=join(root,'logs'),pending=name=>join(dir,name+'.pending')
  const state={github:!!token,message:token?'Czeka na pierwszy log.':''}
  let running=null
  const list=()=>existsSync(dir)?readdirSync(dir).filter(n=>NAME.test(n)).map(name=>{
    const s=statSync(join(dir,name));return {name,size:s.size,at:Math.round(s.mtimeMs),waiting:!!token&&existsSync(pending(name))}
  }).sort((a,b)=>b.at-a.at):[]
  const call=(path,options={})=>fetcher('https://api.github.com/repos/'+REPO+path,{redirect:'error',...options,
    headers:{Accept:'application/vnd.github+json','User-Agent':'ObdTracker-HA',Authorization:'Bearer '+token,...options.headers}})
  async function send(name){
    // Checked before every upload: a repository made public by mistake must not receive anything.
    const info=await call('')
    if(!info.ok)throw Error('GitHub nie przyjmuje tokenu (HTTP '+info.status+').')
    const repo=await info.json()
    if(repo.id!==ID||repo.full_name!==REPO||repo.private!==true||repo.visibility!=='private')throw Error('Wstrzymano wysyłkę. Repozytorium logów nie jest prywatne.')
    const data=readFileSync(join(dir,name)),path='/contents/sessions/'+name
    const res=await call(path,{method:'PUT',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({branch:'main',message:'Add sessions/'+name,content:data.toString('base64')})})
    if(res.status===201)return
    if([409,422].includes(res.status)){
      // The file name is a digest of the content, so an existing file means an earlier success.
      const old=await call(path+'?ref=main')
      if(old.ok)return
    }
    throw Error('GitHub zwrócił HTTP '+res.status+'.')
  }
  async function forward(){
    if(!token)return
    running??=(async()=>{
      try{
        for(const {name} of list().filter(l=>l.waiting).reverse()){
          await send(name);rmSync(pending(name),{force:true})
          state.message='Ostatnia kopia na GitHub: '+new Date().toLocaleString('pl-PL',{dateStyle:'medium',timeStyle:'short'})
        }
      }catch(e){state.message=e instanceof TypeError?'Brak połączenia z GitHub. Ponowię.':e.message;warn('OBD Tracker · logi · '+state.message)}
      finally{running=null}
    })()
    return running
  }
  return {
    state,list,forward,
    put(kind,data,send){
      if(!['trip','scan'].includes(kind)||!data.length)return send(400)
      const name=kind+'-'+createHash('sha256').update(data).digest('hex')+'.txt',file=join(dir,name)
      if(!existsSync(file)){
        mkdirSync(dir,{recursive:true})
        writeFileSync(file+'.tmp',data,{mode:0o600});renameSync(file+'.tmp',file)
        if(token)writeFileSync(pending(name),'')
        for(const old of list().slice(KEEP)){rmSync(join(dir,old.name),{force:true});rmSync(pending(old.name),{force:true})}
        forward()
      }else utimesSync(file,new Date(),new Date())
      send(200,{name,github:state.github})
    },
    read(name){return NAME.test(name)&&existsSync(join(dir,name))?readFileSync(join(dir,name)):null}
  }
}
