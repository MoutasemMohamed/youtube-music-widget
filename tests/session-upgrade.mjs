import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {mkdtempSync,mkdirSync,writeFileSync,copyFileSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import net from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
const scratch=mkdtempSync(join(tmpdir(),'music-upgrade-'))
const dir=join(scratch,'LocalMusic','YouTubeMusic-v2')
mkdirSync(dir,{recursive:true})
// A legacy abandoned directory must neither block the upgrade nor be deleted.
mkdirSync(join(dir,'starting'))
for(const file of ['server.mjs','tools.mjs','card.html'])copyFileSync(new URL('../plugins/youtube-music/'+file,import.meta.url),join(scratch,file))
const old=randomUUID(),fresh=randomUUID(),marker=join(dir,'player.json'),latest=join(dir,'latest-playback-request')
const packets=[]
let closing,allowRetirement
const retirementStarted=new Promise(resolve=>closing=resolve)
const retirementPermit=new Promise(resolve=>allowRetirement=resolve)
function serve(id){
 return net.createServer(socket=>{
  createInterface({input:socket}).once('line',async line=>{
   const {name,args,ticket}=JSON.parse(line)
   packets.push([id,name])
   if(id===old&&name==='close_player'){
    closing()
    await retirementPermit
    writeFileSync(marker,JSON.stringify({id:fresh,singleTab:true,videoModes:true,playbackRevision:7}))
   }
   if(id===fresh&&name==='start_playback')assert.equal(ticket,readFileSync(latest,'utf8'))
   socket.end(JSON.stringify({value:name==='close_player'?{open:false}:name==='connection_status'?{open:true}:{title:args.query}})+'\n')
  })
 }).listen('\\\\.\\pipe\\local-music-'+id)
}
const one=serve(old),two=serve(fresh)
writeFileSync(marker,JSON.stringify({id:old,singleTab:true,videoModes:true,playbackRevision:6}))
const client=()=>{
 const child=spawn(process.execPath,[join(scratch,'server.mjs')],{env:{...process.env,LOCALAPPDATA:scratch},windowsHide:true,stdio:['pipe','pipe','inherit']})
 const output=createInterface({input:child.stdout})[Symbol.asyncIterator]()
 let n=0
 return {child,async call(name,args={}){
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++n,method:'tools/call',params:{name,arguments:args}})+'\n')
  return JSON.parse((await output.next()).value).result
 }}
}
const a=client(),b=client()
const startup=net.createServer(socket=>socket.destroy())
const gate='\\\\.\\pipe\\local-music-startup-'+createHash('sha256').update(resolve(dir).toLowerCase()).digest('hex')
try{
 // Compatible status must not trigger upgrading until explicit playback.
 assert.equal((await a.call('connection_status')).structuredContent.open,true)
 for(const name of ['create_playlist','add_playlist_item']){
  const refused=await a.call(name,{playlist:'Fixture',query:'Test'})
  assert(refused.isError)
  assert.match(refused.content[0].text,/player needs an update/)
 }
 assert.deepEqual(packets,[[old,'connection_status']])
 await new Promise(resolve=>startup.listen(gate,resolve))
 const stale=a.call('start_playback',{query:'Night'})
 for(let i=0;i<100&&!existsSync(latest);i++)await delay(25)
 assert(existsSync(latest))
 assert.deepEqual(packets,[[old,'connection_status']])
 // Owner's OS lock remains exclusive; releasing its handle allows progress.
 const contender=net.createServer()
 assert.equal(await new Promise(resolve=>{contender.once('error',e=>resolve(e.code));contender.listen(gate,()=>resolve('unexpected success'))}),'EADDRINUSE')
 await new Promise(resolve=>startup.close(resolve))
 await retirementStarted
 const firstTicket=readFileSync(latest,'utf8')
 const newer=b.call('start_playback',{query:'Final'})
 for(let i=0;i<100&&readFileSync(latest,'utf8')===firstTicket;i++)await delay(25)
 assert.notEqual(readFileSync(latest,'utf8'),firstTicket)
 allowRetirement()
 const [first,last]=await Promise.all([stale,newer])
 assert(first.isError)
 assert.match(first.content[0].text,/superseded/i)
 assert.equal(last.structuredContent.title,'Final')
 assert.equal((await a.call('start_playback',{query:'Next'})).structuredContent.title,'Next')
 assert.deepEqual(packets,[[old,'connection_status'],[old,'close_player'],[fresh,'start_playback'],[fresh,'start_playback']])
 assert(existsSync(join(dir,'starting')))
 console.log('PASS status preserves old revision; live startup owner remains exclusive; abandoned directory ignored; racing clients retire old helper once and only newest reaches upgraded helper')
}finally{
 allowRetirement()
 a.child.stdin.end();b.child.stdin.end()
 if(startup.listening)startup.close()
 one.close();two.close()
}
