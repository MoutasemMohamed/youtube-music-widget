import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import net from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
const scratch=mkdtempSync(join(tmpdir(),'music-singleton-'))
const dir=join(scratch,'LocalMusic','YouTubeMusic-v2')
const marker=join(dir,'player.json'),flag=join(dir,'constructors'),intent=join(dir,'latest-playback-request')
mkdirSync(dir,{recursive:true})
for(const file of ['server.mjs','tools.mjs','card.html'])copyFileSync(new URL('../plugins/youtube-music/'+file,import.meta.url),join(scratch,file))
// Use a fake Player, never instantiate a browser or access any music.
writeFileSync(join(scratch,'player.mjs'),[
 "import {appendFileSync} from 'node:fs'",
 "import {join} from 'node:path'",
 "import {setTimeout as delay} from 'node:timers/promises'",
 "await delay(400)",
 "export class Player{",
 " constructor(dir){this.dir=dir;this.ctx={};this.pending=Promise.resolve();appendFileSync(join(dir,'constructors'),process.pid+'\\n')}",
 " async run(name,args){return {title:args.query}}",
 "}"
].join('\n'))
const children=[]
function launch(){
 const child=spawn(process.execPath,[join(scratch,'server.mjs'),'--player'],{env:{...process.env,LOCALAPPDATA:scratch},windowsHide:true,stdio:['ignore','ignore','inherit']})
 children.push(child)
 return child
}
async function eventually(test){
 for(let i=0;i<160;i++){const value=test();if(value)return value;await delay(50)}
 throw Error('Isolated helper did not become ready')
}
function stop(child){
 if(child.exitCode!==null||child.signalCode!==null)return Promise.resolve()
 const done=once(child,'exit')
 child.kill()
 return done
}
function request(id,query,ticket){
 return new Promise((resolve,reject)=>{
  const s=net.connect('\\\\.\\pipe\\local-music-'+id)
  s.setTimeout(5000,()=>s.destroy(Error('Mock helper timed out')))
  s.once('error',reject)
  s.once('connect',()=>s.write(JSON.stringify({name:'start_playback',args:{query},ticket})+'\n'))
  createInterface({input:s}).once('line',line=>{s.destroy();resolve(JSON.parse(line))})
 })
}
try{
 // Competing startup before player.json exists can create only one Player.
 const a=launch(),b=launch()
 const first=await eventually(()=>existsSync(marker)&&JSON.parse(readFileSync(marker,'utf8')))
 const loser=first.pid===a.pid?b:a,owner=first.pid===a.pid?a:b
 await eventually(()=>loser.exitCode===0)
 assert.equal(readFileSync(flag,'utf8').trim(),String(owner.pid))
 assert.equal(first.playbackRevision,4)
 // Real updated helper must reject a delayed request even after dispatch.
 const latest=randomUUID(),stale=randomUUID()
 writeFileSync(intent,latest)
 assert.match((await request(first.id,'Old',stale)).error,/superseded/i)
 assert.deepEqual(await request(first.id,'New',latest),{value:{title:'New'}})
 // An exited owner leaves a stale marker, but no live OS lock. Replacement
 // may acquire ownership without deleting a lock belonging to someone else.
 await stop(owner)
 const third=launch()
 const second=await eventually(()=>{try{const state=JSON.parse(readFileSync(marker,'utf8'));return state.id!==first.id&&state}catch{return null}})
 assert.equal(second.pid,third.pid)
 assert.deepEqual(readFileSync(flag,'utf8').trim().split('\n'),[String(owner.pid),String(third.pid)])
 console.log('PASS competing helper startup before publication, helper-side stale ticket rejection, and OS lock recovery after owner termination')
}finally{await Promise.all(children.map(stop))}
