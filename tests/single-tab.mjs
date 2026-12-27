import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {fileURLToPath} from 'node:url'
import {Player} from '../plugins/youtube-music/player.mjs'
import {origin} from '../plugins/youtube-music/catalog.mjs'

const ids=new Map([['Morning','11111111111'],['مساء','22222222222'],['Final','33333333333']])
const visits=[]
let stall
function holdNextSearch(){
 let enter,release
 const entered=new Promise(resolve=>{enter=resolve})
 const blocked=new Promise(resolve=>{release=resolve})
 stall=async()=>{enter();await blocked}
 return {entered,release}
}

class Page extends EventEmitter{
 constructor(url){super();this.href=url}
 url(){return this.href}
 isClosed(){return !!this.closed}
 async close(){if(!this.closed){this.closed=true;this.emit('close')}}
 async goto(href){
  assert(!this.closed)
  this.href=href
  const url=new URL(href)
  if(url.pathname==='/watch')visits.push(url.searchParams.get('v'))
  if(url.pathname==='/search'&&stall){
   const hold=stall
   stall=null
   await hold()
  }
 }
 locator(){
  const title=new URL(this.href).searchParams.get('q')
  const link={innerText:title,href:origin+'/watch?v='+ids.get(title)}
  const row={
   getClientRects:()=>[{}],innerText:title,
   querySelector:selector=>selector.includes('watch?v=')?link:null
  }
  return {
   first(){return this},async waitFor(){},
   async evaluateAll(fn,limit){return fn([row],limit)}
  }
 }
}

const restored=new Page(origin+'/watch?v=00000000000')
const unrelated=new Page('https://music.youtube.com.example.org/')
const blank=new Page('about:blank')
const ctx=new EventEmitter()
ctx.pages=()=>[restored,unrelated,blank].filter(p=>!p.isClosed())
ctx.newPage=async()=>assert.fail('Playback opened an extra tab')
ctx.browser=()=>({
 async newBrowserCDPSession(){
  return {async send(){return {processInfo:[{type:'browser',id:1}]}},async detach(){}}
 }
})
ctx.close=async()=>{
 for(const page of ctx.pages())await page.close()
 ctx.emit('close')
}
let launches=0
const player=new Player(fileURLToPath(new URL('./unused-single-tab-profile/',import.meta.url)),true,{
 selectBrowser:()=>({profileDirectory:'mock'}),
 launchBrowser:async()=>{assert.equal(++launches,1,'Old request relaunched player');return ctx}
})
player.windowMode=async mode=>{player.visible=mode==='show'}
player.state=async()=>{
 const id=new URL(player.page.url()).searchParams.get('v')
 return {id,title:[...ids].find(([,v])=>id===v)?.[0],playing:!!id}
}
const start=query=>player.run('start_playback',{query})
function assertSuperseded(result){
 assert.equal(result.status,'rejected')
 assert.match(result.reason.message,/superseded/i)
}
for(const query of ['Morning','مساء']){
 const result=await start(query)
 assert.equal(result.requestedId,ids.get(query))
 assert.equal(player.page,blank)
 assert(restored.isClosed())
 assert(!unrelated.isClosed())
 assert.equal(unrelated.url(),'https://music.youtube.com.example.org/')
}

// Block a real search in navigation while two newer requests arrive.
const pending=holdNextSearch()
const first=start('Morning')
await pending.entered
const burst=Promise.allSettled([first,start('مساء'),start('Final')])
pending.release()
const [old,queued,latest]=await burst
assertSuperseded(old)
assertSuperseded(queued)
assert.equal(latest.status,'fulfilled')
assert.equal(latest.value.requestedId,ids.get('Final'))
assert.deepEqual(visits,[...ids.values()])

const closing=holdNextSearch()
const active=start('Morning')
await closing.entered
const outstanding=Promise.allSettled([active,start('مساء')])
const close=player.run('close_player')
closing.release()
assert.equal((await close).open,false)
for(const result of await outstanding)assertSuperseded(result)
assert.equal((await player.run('connection_status')).open,false)
assert.equal(launches,1)
assert.deepEqual(visits,[...ids.values()])
console.log('PASS single-tab playback, restored-tab cleanup, newest query and close cancellation')

// A pre-roll must not be reported as the requested song. Use the player
// bar link to identify the recording even when the page is on /search.
const playerWithAd=new Player(fileURLToPath(new URL('./unused-single-tab-profile/',import.meta.url)),true)
let ad=true
const requested=ids.get('Final')
const bar={
 innerText:'',querySelector:q=>q==='.title'?{textContent:ad?'Advertisement':'Final'}:
  q.includes('watch?v=')?{href:origin+'/watch?v='+requested}:null
}
const video={paused:false,ended:false,currentTime:1,readyState:4,buffered:{length:0}}
globalThis.document={querySelector:q=>q==='video'?video:q.includes('player-bar')?bar:q.includes('.ad-showing')&&ad?{}:null}
globalThis.location={origin,href:origin+'/search?q=Final'}
playerWithAd.page={goto:async()=>{},evaluate:async fn=>fn()}
const preRoll=await playerWithAd.play(requested)
assert(preRoll.pendingPlayback&&!preRoll.playbackConfirmed)
ad=false
const song=await playerWithAd.state()
assert.equal(song.id,requested)
assert(song.playbackConfirmed&&!song.pendingPlayback)
assert.equal(song.title,'Final')
console.log('PASS pending ad followed by requested recording with player-bar identity')


// A rejected context shutdown is not false success; the same context remains
// owned and the next close retries it instead of opening a second profile.
{
 const retryPlayer=new Player('unused-close-profile',true)
 let attempts=0
 const old={close:async()=>{if(++attempts===1)throw Error('simulated close failure')}}
 retryPlayer.ctx=old;retryPlayer.page={isClosed:()=>false}
 await assert.rejects(retryPlayer.run('close_player'),/simulated close failure/)
 assert.equal(retryPlayer.ctx,old)
 assert.equal((await retryPlayer.run('connection_status')).open,true)
 assert.equal((await retryPlayer.run('close_player')).open,false)
 assert.equal(attempts,2)
 assert.equal(retryPlayer.ctx,null)
 console.log('PASS failed close retains context ownership and retries actual shutdown')
}