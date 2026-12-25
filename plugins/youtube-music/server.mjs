import {tools,validate} from './tools.mjs'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {spawn} from 'node:child_process'
import net from 'node:net'
import {randomUUID} from 'node:crypto'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
const file=fileURLToPath(import.meta.url),root=dirname(file)
const dir=join(process.env.LOCALAPPDATA,'LocalMusic','YouTubeMusic-v2')
const marker=join(dir,'player.json')
const pipe=id=>'\\\\.\\pipe\\local-music-'+id
const ui='ui://youtube-music/player.html'
const card=readFileSync(join(root,'card.html'),'utf8')
const send=(socket,obj)=>socket.end(JSON.stringify(obj)+'\n')
if(process.argv[2]==='--player'){
 const {Player}=await import('./player.mjs')
 const player=new Player(dir)
 let last=Date.now(),inflight=0
 const id=randomUUID()
 const server=net.createServer(socket=>{
  socket.on('error',()=>{});socket.setTimeout(150000,()=>socket.destroy())
  createInterface({input:socket}).once('line',async line=>{
   inflight++
   try{
    const {name,args}=JSON.parse(line);validate(name,args)
    send(socket,{value:await player.run(name,args)})
   }catch(e){send(socket,{error:e.message.slice(0,500)})}
   finally{last=Date.now();inflight--}
  })
 })
 server.listen(pipe(id),()=>writeFileSync(marker,JSON.stringify({id,pid:process.pid})))
 setInterval(()=>{
  if(!player.ctx&&!inflight&&Date.now()-last>45000){
   try{if(JSON.parse(readFileSync(marker)).id===id)rmSync(marker)}catch{}
   process.exit()
  }
 },5000)
}else{
 function connect(){
  return new Promise(resolve=>{
   try{
    const {id}=JSON.parse(readFileSync(marker))
    if(!/^[a-f0-9-]{36}$/.test(id))return resolve(null)
    const s=net.connect(pipe(id));s.once('connect',()=>resolve(s));s.once('error',()=>resolve(null))
   }catch{resolve(null)}
  })
 }
 async function invoke(name,args){
  validate(name,args)
  let s=await connect()
  if(!s&&name==='connection_status')return {open:false,sleepUntil:null}
  if(!s){
   mkdirSync(dir,{recursive:true})
   const lock=join(dir,'starting')
   let owner=false
   try{mkdirSync(lock);owner=true}catch{}
   try{
    if(owner){
     s=await connect()
     if(!s)spawn(process.execPath,[file,'--player'],{cwd:root,detached:true,windowsHide:true,stdio:'ignore'}).unref()
    }
    for(let i=0;i<80&&!s;i++){await delay(100);s=await connect()}
   }finally{if(owner||!s)try{rmSync(lock,{recursive:true})}catch{}}
   if(!s)throw Error('Player process could not start.')
  }
  return new Promise((resolve,reject)=>{
   s.on('error',reject);s.setTimeout(145000,()=>s.destroy(Error('Player timed out')))
   s.once('end',()=>reject(Error('Player closed before replying')))
   createInterface({input:s}).once('line',line=>{
    try{const r=JSON.parse(line);if(r.error)throw Error(r.error);resolve(r.value)}catch(e){reject(e)}
   })
   s.write(JSON.stringify({name,args})+'\n')
  })
 }
 async function rpc(m){
  const p=m.params||{}
  switch(m.method){
   case 'initialize':return {protocolVersion:['2024-11-05','2025-03-26','2025-06-18','2025-11-25'].includes(p.protocolVersion)?p.protocolVersion:'2025-06-18',capabilities:{tools:{},resources:{}},serverInfo:{name:'youtube-music',version:'2.1.1'}}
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


