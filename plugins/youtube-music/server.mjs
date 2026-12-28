import {tools,validate} from './tools.mjs'
import {join,dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,mkdirSync,writeFileSync,rmSync,renameSync} from 'node:fs'
import {spawn} from 'node:child_process'
import net from 'node:net'
import {randomUUID,createHash} from 'node:crypto'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
const file=fileURLToPath(import.meta.url),root=dirname(file)
const dir=join(process.env.LOCALAPPDATA,'LocalMusic','YouTubeMusic-v2')
const marker=join(dir,'player.json')
const pipe=id=>'\\\\.\\pipe\\local-music-'+id
const ui='ui://youtube-music/player.html'
const card=readFileSync(join(root,'card.html'),'utf8')
const send=(socket,obj)=>socket.end(JSON.stringify(obj)+'\n')
const polls=new Set(['connection_status','get_playback_state','now_playing'])
const playbackRevision=7
// Named-pipe listeners are exclusive on Windows. Each lock is scoped to the
// dedicated data directory, and the OS releases it if its owning process exits.
// No waiter may remove another process's lock; no stale disk lock is needed.
const instanceKey=createHash('sha256').update(resolve(dir).toLowerCase()).digest('hex')
const acquire=kind=>new Promise((resolve,reject)=>{
 const lock=net.createServer(socket=>socket.destroy())
 lock.once('error',e=>e.code==='EADDRINUSE'?resolve(null):reject(e))
 lock.listen(pipe(kind+'-'+instanceKey),()=>resolve(lock))
})
const release=lock=>new Promise(resolve=>lock.close(resolve))
async function startupGate(){
 const until=Date.now()+155000
 do{
  const lock=await acquire('startup')
  if(lock)return lock
  await delay(100)
 }while(Date.now()<until)
 throw Error('Another music session is still starting. Try again.')
}
// A winning playback intent remains registered across independent MCP stdio
// processes and helper migration. Store only an opaque ID, never the song.
const intentFile=join(dir,'latest-playback-request')
function registerIntent(){
 mkdirSync(dir,{recursive:true})
 const ticket=randomUUID(),temp=join(dir,'intent-'+ticket)
 try{
  writeFileSync(temp,ticket,{flag:'wx'})
  renameSync(temp,intentFile)
 }finally{try{rmSync(temp)}catch{}}
 return ticket
}
function checkIntent(ticket){
 if(!ticket)return
 if(!/^[a-f0-9-]{36}$/.test(ticket))throw Error('Invalid playback request')
 let latest
 try{latest=readFileSync(intentFile,'utf8')}catch{}
 if(ticket!==latest)throw Error('Playback request superseded.')
}
if(process.argv[2]==='--player'){
 // Keep this listener alive throughout the helper lifetime, including delays
 // before publishing player.json. A second orphan/retry helper exits safely.
 const instance=await acquire('instance')
 if(!instance)process.exit(0)
 const {Player}=await import('./player.mjs')
 const player=new Player(dir)
 let idleSince=Date.now(),inflight=0,commands=0
 function idleClose(){
  if(commands)return {open:true}
  if(!player.ctx)return {open:false}
  const ctx=player.ctx
  const close=player.pending.then(async()=>{
   if(player.ctx!==ctx||player.pending!==guard||player.visible||player.until)return {open:!!player.ctx}
   // Verify actual window visibility, then sample playback immediately before closing.
   // A native picture-in-picture window can share the browser PID. Do not
   // mistake it for the full player and permanently change background mode.
   if((await player.state()).videoWindow||await player.windowMode('check'))return {open:true}
   const s=await player.state()
   if(player.ctx!==ctx||player.pending!==guard||player.until||!s.background||s.sleepUntil||
      s.playing!==false||s.ad!==false||s.seeking||s.buffering&&!s.stalled)return {open:!!player.ctx}
   // Already serialized here. Calling run() would queue behind this very promise.
   return player.act('close_player',{})
  }).catch(()=>({open:!!player.ctx}))
  const guard=player.pending=close
  return close
 }
 const id=randomUUID()
 const server=net.createServer(socket=>{
  // A client can connect just before the idle deadline and send its command later.
  inflight++
  const disconnected=()=>{inflight--}
  socket.once('close',disconnected)
  socket.on('error',()=>{});socket.setTimeout(150000,()=>socket.destroy())
  createInterface({input:socket}).once('line',async line=>{
   socket.off('close',disconnected)
   let command=false
   try{
    const {name,args={},ticket}=JSON.parse(line)
    if(name==='widget_cancel_search'){
     if(!args||Object.keys(args).length)throw Error('Invalid cancellation')
     return send(socket,{value:{cancelled:player.cancelSearch()}})
    }
    if(name==='widget_idle_close'){
     if(args?.session!==id||Object.keys(args).length!==1)throw Error('Invalid widget session')
     return send(socket,{value:await idleClose()})
    }
    if(name==='widget_video_mode'){
     if(!args||!['song','video'].includes(args.mode)||typeof args.id!=='string'||!/^[-\w]{11}$/.test(args.id)||
        Object.keys(args).length!==2)throw Error('Invalid video selection')
    }else validate(name,args)
    if(name==='start_playback')checkIntent(ticket)
    if(!polls.has(name)){command=true;commands++}
    send(socket,{value:await player.run(name,args)})
   }catch(e){send(socket,{error:e.message.slice(0,500)})}
   finally{
    if(command){commands--;idleSince=Date.now()}
    inflight--
   }
  })
 })
 server.listen(pipe(id),()=>writeFileSync(marker,JSON.stringify({id,pid:process.pid,widgetIdleClose:true,singleTab:true,videoModes:true,playbackRevision})))
 const idleTimer=setInterval(()=>{
  if(player.ctx){idleSince=null;return}
  idleSince??=Date.now()
  if(!inflight&&Date.now()-idleSince>=45000){
   clearInterval(idleTimer)
   try{if(JSON.parse(readFileSync(marker)).id===id)rmSync(marker)}catch{}
   server.close(()=>process.exit())
  }
 },1000)
}else{
 function connect(retired){
  return new Promise(resolve=>{
   try{
    const {id,singleTab,videoModes,playbackRevision}=JSON.parse(readFileSync(marker))
    if(id===retired||!/^[a-f0-9-]{36}$/.test(id))return resolve(null)
    const s=net.connect(pipe(id));s.once('connect',()=>resolve({socket:s,id,singleTab,videoModes,playbackRevision}));s.once('error',()=>resolve(null))
   }catch{resolve(null)}
  })
 }
 async function invoke(name,args){
  validate(name,args)
  const ticket=name==='start_playback'?registerIntent():null
  const outdated=connection=>connection&&(!connection.singleTab||!connection.videoModes||connection.playbackRevision!==playbackRevision)
  if(polls.has(name)){
   const current=await connect()
   if(current)return sendCommand(current.socket,name,args)
   return name==='connection_status'?{open:false,sleepUntil:null}:{open:false}
  }
  // Serialize startup, retirement and dispatch of mutating requests. A
  // normal control must not resurrect an old helper while another MCP
  // client is migrating it. The gate is released before command completion.
  const lock=await startupGate()
  let s
  try{
   checkIntent(ticket)
   let retired
   s=await connect()
   if(outdated(s)&&(name==='create_playlist'||name==='add_playlist_item'))
    throw Error('The player needs an update. Start a new song from the widget first.')
   if(!s&&name==='close_player')return {open:false}
   mkdirSync(dir,{recursive:true})
   if(outdated(s)&&ticket){
    const previous=await sendCommand(s.socket,'close_player',{})
    if(previous?.open!==false)throw Error('Could not close the previous music session.')
    retired=s.id
    s=null
   }
   // Once retirement begins, finish handing over to a new helper even if a
   // newer request arrives. Don't leave the retired helper marker as the sole
   // connection target for that request, otherwise it may retire it twice.
   if(!s){
    s=await connect(retired)
    if(!s)spawn(process.execPath,[file,'--player'],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'}).unref()
    for(let i=0;i<80&&!s;i++){await delay(100);s=await connect(retired)}
   }
   if(!s)throw Error('Player process could not start.')
   checkIntent(ticket)
   // Dispatch while the gate is owned. Processing happens after release, so
   // a newer request can interrupt an active search.
   const result=sendCommand(s.socket,name,args,ticket)
   return result
  }catch(e){s?.socket.destroy();throw e}
  finally{await release(lock)}
 }
 function sendCommand(s,name,args,ticket){
  return new Promise((resolve,reject)=>{
   s.on('error',reject);s.setTimeout(145000,()=>s.destroy(Error('Player timed out')))
   s.once('end',()=>reject(Error('Player closed before replying')))
   createInterface({input:s}).once('line',line=>{
    try{const r=JSON.parse(line);if(r.error)throw Error(r.error);resolve(r.value)}catch(e){reject(e)}
   })
   s.write(JSON.stringify({name,args,...(ticket?{ticket}:{})})+'\n')
  })
 }
 async function rpc(m){
  const p=m.params||{}
  switch(m.method){
   case 'initialize':return {protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(p.protocolVersion)?p.protocolVersion:'2025-06-18',capabilities:{tools:{},resources:{}},serverInfo:{name:'youtube-music',version:'2.2.5'}}
   case 'ping':return {}
   case 'tools/list':return {tools}
   case 'resources/list':return {resources:[{uri:ui,name:'Music player',mimeType:'text/html;profile=mcp-app'}]}
   case 'resources/templates/list':return {resourceTemplates:[]}
   case 'resources/read':if(p.uri!==ui)throw Error('Unknown resource')
    return {contents:[{uri:ui,mimeType:'text/html;profile=mcp-app',text:card,_meta:{ui:{csp:{resourceDomains:['https://i.ytimg.com','https://lh3.googleusercontent.com','https://yt3.googleusercontent.com','https://yt3.ggpht.com']}}}}]}
   case 'tools/call':try{
    const value=await invoke(p.name,p.arguments??{})
    return {content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value}
   }catch(e){return {isError:true,content:[{type:'text',text:e.message}]}}
   default:throw Error('Unknown method')
  }
 }
 for await(const line of createInterface({input:process.stdin})){
  let m
  try{m=JSON.parse(line);if(m.id===undefined)continue
   console.log(JSON.stringify({jsonrpc:'2.0',id:m.id,result:await rpc(m)}))
  }catch(e){console.log(JSON.stringify({jsonrpc:'2.0',id:m?.id??null,error:{code:m?-32601:-32700,message:e.message}}))}
 }
}


