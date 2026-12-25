import {appendFileSync,lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {performance} from 'node:perf_hooks'

const limit=1_000_000
const day=86_400_000
const events=['playing','pause','waiting','stalled','error','seeking','seeked','ended','emptied','visibilitychange','freeze','resume']
const noop=()=>{}
const seconds=n=>Number.isFinite(n)&&n>=0?Math.round(n*100)/100:null
const code=(v,max)=>Number.isInteger(v)&&v>=0&&v<=max?v:null
const flag=v=>typeof v==='boolean'?v:null
function expireAt(file){
 try{
  const info=lstatSync(file)
  if(!info.isFile()||info.size>100)return 0
  const iso=readFileSync(file,'utf8').replace(/^\uFEFF/,'').trim()
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?(?:Z|\+00:00)$/.test(iso))return 0
  const end=Date.parse(iso)
  return Number.isFinite(end)&&new Date(end).toISOString().slice(0,19)===iso.slice(0,19)?end:0
 }catch{return 0}
}

// Executed only in the music page. No transport interception or playback changes.
function inspect({events,stop}){
 if(location.origin!=='https://music.youtube.com')return null
 const key=Symbol.for('localmusic.temporary.media.events')
 if(stop){window[key]?.remove();return}
 if(!window[key]){
  const queue=[]
  const capture=e=>{
   if(e.target!==document&&e.target.tagName!=='VIDEO')return
   if(queue.length>=20)queue.shift()
   queue.push({type:e.type,pos:e.target.currentTime})
  }
  const remove=()=>{
   for(const name of events)document.removeEventListener(name,capture,true)
   delete window[key]
  }
  for(const name of events)document.addEventListener(name,capture,true)
  window[key]={queue,remove}
 }
 const v=document.querySelector('video')
 if(!v)return null
 let end=0
 for(let i=0;i<v.buffered.length;i++){
  if(v.buffered.start(i)<=v.currentTime+0.05&&v.buffered.end(i)>=v.currentTime-0.05)end=v.buffered.end(i)
 }
 return {position:v.currentTime,bufferEnd:end,readyState:v.readyState,networkState:v.networkState,
  paused:v.paused,seeking:v.seeking,ended:v.ended,hidden:document.hidden,error:v.error?.code,
  ad:!!document.querySelector('.ad-showing,.ad-interrupting')||!!document.querySelector('ytmusic-player-bar,ytmusic-miniplayer')?.innerText.includes('Sponsored'),
  events:window[key].queue.splice(0)}
}

function category(r){
 try{
  const url=new URL(r.url())
  if(url.protocol!=='https:')return
  if(url.hostname.endsWith('.googlevideo.com')||r.resourceType()==='media')return 'media'
  if(url.hostname.endsWith('.youtube.com')&&url.pathname==='/youtubei/v1/player')return 'player'
 }catch{}
}
function reason(r){
 const name=r.failure()?.errorText?.replace(/^net::ERR_/,'')
 return ['BLOCKED_BY_CLIENT','ABORTED','TIMED_OUT','INTERNET_DISCONNECTED','CONNECTION_RESET','CONNECTION_CLOSED',
  'NAME_NOT_RESOLVED','NETWORK_CHANGED','FAILED','QUIC_PROTOCOL_ERROR'].includes(name)?name:'OTHER'
}

export function attachDiagnostics(page,dir){
 const marker=join(dir,'diagnostics-until.txt'),log=join(dir,'playback.jsonl')
 const end=expireAt(marker),remaining=end-Date.now()
 if(remaining<=0||remaining>day||page.isClosed())return noop
 let stopped=false,busy=false,seen=false,lastSample=0,interval,deadline
 const listeners=[],requests=new WeakMap()
 let sequence=0
 function cleanup(){
  if(stopped)return
  stopped=true
  clearInterval(interval);clearTimeout(deadline)
  for(const [key,cb] of listeners)page.off(key,cb)
  if(seen&&!page.isClosed())page.evaluate(inspect,{events,stop:true}).catch(noop)
 }
 function enabled(){
  if(!stopped&&(Date.now()>=end||expireAt(marker)!==end))cleanup()
  return !stopped
 }
 function write(event,fields={}){
  if(!enabled())return
  try{
   const line=JSON.stringify({time:new Date().toISOString(),event,...fields})+'\n'
   const info=lstatSync(log,{throwIfNoEntry:false})
   if((info&&(!info.isFile()||info.nlink!==1))||(info?.size||0)+Buffer.byteLength(line)>limit)return cleanup()
   appendFileSync(log,line,{encoding:'utf8',mode:0o600})
  }catch{cleanup()}
 }
 function on(key,cb){
  const safe=(...args)=>{if(!stopped)try{cb(...args)}catch{}}
  listeners.push([key,safe]);page.on(key,safe)
 }
 on('request',r=>{
  if(!page.url().startsWith('https://music.youtube.com/'))return
  const kind=category(r)
  if(!kind)return
  const requestId=++sequence
  requests.set(r,{kind,requestId,start:performance.now()})
  write('request',{kind,requestId})
 })
 on('response',res=>{
  const rec=requests.get(res.request())
  if(!rec)return
  rec.status=code(res.status(),599)
  write('response',{kind:rec.kind,requestId:rec.requestId,status:rec.status,headersMs:Math.round(performance.now()-rec.start)})
 })
 for(const name of ['requestfinished','requestfailed'])on(name,r=>{
  const rec=requests.get(r)
  if(!rec)return
  requests.delete(r)
  const fields={kind:rec.kind,requestId:rec.requestId,status:rec.status??null,elapsedMs:Math.round(performance.now()-rec.start)}
  if(name==='requestfailed')return write(name,{...fields,failure:reason(r)})
  if(rec.kind!=='media')return write(name,fields)
  Promise.resolve().then(()=>r.sizes()).then(s=>code(s.responseBodySize,Number.MAX_SAFE_INTEGER))
   .catch(()=>null).then(responseBytes=>write(name,{...fields,responseBytes})).catch(noop)
 })
 on('crash',()=>write('crash'))
 on('close',()=>{write('closed');cleanup()})
 async function sample(){
  if(!enabled()||busy||page.isClosed())return
  busy=true
  try{
   if(!page.url().startsWith('https://music.youtube.com/'))return
   seen=true
   const s=await page.evaluate(inspect,{events})
   if(!s||stopped)return
   const changes=Array.isArray(s.events)?s.events.filter(e=>events.includes(e?.type)).slice(-20)
    .map(e=>({type:e.type,position:seconds(e.pos)})):[]
   if(!changes.length&&Date.now()-lastSample<(s.paused?30000:5000))return
   lastSample=Date.now()
   write('sample',{position:seconds(s.position),bufferEnd:seconds(s.bufferEnd),readyState:code(s.readyState,4),
    networkState:code(s.networkState,3),paused:flag(s.paused),seeking:flag(s.seeking),ended:flag(s.ended),
    hidden:flag(s.hidden),error:code(s.error,4),ad:flag(s.ad),changes})
  }catch{}finally{busy=false}
 }
 deadline=setTimeout(cleanup,remaining);deadline.unref()
 interval=setInterval(sample,1000);interval.unref()
 write('started')
 void sample()
 return cleanup
}
