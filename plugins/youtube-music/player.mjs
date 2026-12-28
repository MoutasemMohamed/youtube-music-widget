import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {validate} from './tools.mjs'
import {attachDiagnostics} from './diagnostics.mjs'
import {videoControls,switchVideoMode} from './video.mjs'
import {origin,launch,search,tracks,delay,normalize,rank,clean} from './catalog.mjs'
import {join} from 'node:path'
import {detectBrowser} from './browser.mjs'
import {readFileSync,writeFileSync,renameSync} from 'node:fs'
const watch=id=>origin+'/watch?v='+id
// Only the dedicated player page needs this fallback. Keep the setting in
// this tab across searches, never in the profile or the system mixer.
export function installVolumeFallback(){
 if(window!==window.top||location.origin!=='https://music.youtube.com')return
 const main=()=>document.querySelector('#movie_player video.html5-main-video')||
  document.querySelector('ytmusic-player video.html5-main-video')||document.querySelector('video')
 let inputUntil=0
 const markInput=event=>{if(event.isTrusted)inputUntil=Date.now()+1500}
 for(const name of ['pointerdown','pointerup','keydown','wheel'])document.addEventListener(name,markInput,true)
 // Respect adjustments made in the dedicated browser. Ignore automatic
 // changes during ads, element creation or normalization between songs.
 document.addEventListener('volumechange',event=>{
  const v=event.target
  if(Date.now()>inputUntil||v!==main()||!v.readyState||document.querySelector('.ad-showing,.ad-interrupting'))return
  try{sessionStorage.setItem('localMusic.volume',String(v.muted?0:Math.round(v.volume*100)))}catch{}
 },true)
 document.addEventListener('loadedmetadata',event=>{
  const v=main()
  if(!v||event.target!==v)return
  let value
  try{value=sessionStorage.getItem('localMusic.volume')}catch{return}
  if(value===null||!/^([0-9]{1,2}|100)$/.test(value))return
  v.volume=Number(value)/100
  if(value==='0')v.muted=true
 },true)
}
function setPlayerVolume(percent){
 const movie=document.querySelector('#movie_player')
 const v=document.querySelector('#movie_player video.html5-main-video')||
  document.querySelector('ytmusic-player video.html5-main-video')||document.querySelector('video')
 if(!v)throw Error('Wait for the track to load.')
 try{
  if(typeof movie?.setVolume==='function'){
   movie.setVolume(percent)
   if(percent===0)movie.mute?.()
   else movie.unMute?.()
  }
 }catch{}
 try{sessionStorage.setItem('localMusic.volume',String(percent))}catch{}
 v.volume=percent/100
 v.muted=percent===0
}
async function cancellable(signal,operation){
 if(!signal)return operation()
 signal.throwIfAborted()
 let abort
 const interrupted=new Promise((_,reject)=>{
  abort=()=>reject(signal.reason)
  signal.addEventListener('abort',abort,{once:true})
 })
 try{return await Promise.race([operation(),interrupted])}
 finally{signal.removeEventListener('abort',abort)}
}
async function bounded(promise,ms,message){
 let alarm
 try{return await Promise.race([promise,new Promise((_,reject)=>{alarm=setTimeout(()=>reject(Error(message)),ms)})])}
 finally{clearTimeout(alarm)}
}
const wait=async(fn,ms=5000)=>{
 const end=Date.now()+ms
 do{const result=await fn().catch(()=>null);if(result)return result;await delay(220)}while(Date.now()<end)
 return null
}
export class Player{
 constructor(dir,test=false,testOptions={}){
  this.selectBrowser=test&&testOptions.selectBrowser||detectBrowser;this.launchBrowser=test&&testOptions.launchBrowser||launch;
  this.dir=dir;this.test=test;this.file=join(dir,'mixes.json');this.mixes={}
  try{this.mixes=JSON.parse(readFileSync(this.file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
  this.pending=Promise.resolve();this.timer=null;this.until=null
 }
 cancelSearch(){
  if(!this.request||this.request.signal.aborted)return false
  this.request.abort(Error('Playback request superseded.'))
  return true
 }
 run(name,a={}){
  if(name==='connection_status')return this.act(name,a)
  if(name==='get_playback_state'||name==='now_playing'){
   if(!this.ctx||!this.page||this.page.isClosed())return Promise.resolve({open:false})
   return this.state()
  }
  if(name==='start_playback'||name==='close_player')this.cancelSearch()
  const request=name==='start_playback'?(this.request=new AbortController()):null
  const p=this.pending.then(async()=>{
   try{
    request?.signal.throwIfAborted()
    return await this.act(name,a,request?.signal)
   }
   finally{
    if(request&&this.request===request)this.request=null
    // Only library/history and recommendations use a separate scratch page.
    const catalog=this.catalog
    if(catalog&&!catalog.isClosed())await catalog.close().catch(()=>{})
   }
  })
  this.pending=p.catch(()=>{})
  return p
 }
 async windowMode(mode){
  const helper=fileURLToPath(new URL('./MusicWindow.exe',import.meta.url))
  const {stdout}=await promisify(execFile)(helper,[String(this.playerPid),mode],{windowsHide:true,timeout:4500})
  this.visible=Number(stdout.trim())>0
  return this.visible
 }
 // Keep ownership until the context has actually closed. A failed close must
 // never allow an upgrade to open a second browser on the same profile.
 async closeContext(ctx=this.ctx){
  if(!ctx)return
  if(this.closingCtx===ctx&&this.closingPromise)return this.closingPromise
  this.closingCtx=ctx
  const operation=Promise.resolve().then(async()=>{
   try{
    await ctx.close()
    if(this.ctx===ctx){this.ctx=null;this.catalog=null;this.cancelTimer()}
   }catch(error){
    if(this.ctx===ctx)throw error
    // A genuine context-close event may already have confirmed shutdown.
   }finally{
    if(this.closingCtx===ctx){this.closingCtx=null;this.closingPromise=null}
   }
  })
  this.closingPromise=operation
  return operation
 }
 async open(visible=false){
  if(this.ctx&&this.page&&!this.page.isClosed()){
   return
  }
  if(this.ctx)await this.closeContext()
  this.browser=this.selectBrowser()
  const ctx=await this.launchBrowser(join(this.dir,this.browser.profileDirectory),this.test,visible,this.browser)
  this.ctx=ctx;this.page=null;this.catalog=null;this.awaitingTrack=null
  ctx.on('close',()=>{if(this.ctx===ctx){this.ctx=null;this.cancelTimer()}})
  try{
   const session=await ctx.browser().newBrowserCDPSession()
   const {processInfo}=await session.send('SystemInfo.getProcessInfo')
   await session.detach()
   this.playerPid=processInfo.find(p=>p.type==='browser').id
   await this.windowMode(visible?'show':'hide')
  }catch(e){await this.closeContext(ctx);throw Error('Unable to set the music window mode: '+e.message)}
  const pages=ctx.pages()
  const music=t=>t.url().startsWith(origin+'/')
  try{
   this.page=pages.find(t=>t.url()==='about:blank')||pages.find(music)||await ctx.newPage()
   for(const tab of pages){
    if(tab!==this.page&&music(tab)&&!tab.isClosed())await tab.close()
   }
  }catch(e){await this.closeContext(ctx);throw e}
  this.ctx=ctx;this.catalog=null;this.awaitingTrack=null
  this.page.on('close',()=>{if(this.ctx===ctx&&this.closingCtx!==ctx){this.cancelTimer();this.closeContext(ctx).catch(()=>{})}})
  attachDiagnostics(this.page,this.dir)
  await this.page.addInitScript?.(installVolumeFallback)
  if(!visible)await this.windowMode('hide')
  await this.page.goto(origin,{waitUntil:'domcontentloaded',timeout:30000})
 }
 cancelTimer(){clearTimeout(this.timer);this.timer=null;this.until=null}
 async state(){
  const s=await bounded(this.page.evaluate(()=>{
   if(location.origin!=='https://music.youtube.com')return {status:'Outside player. Finish sign-in in the dedicated browser.'}
   const bar=document.querySelector('ytmusic-player-bar,ytmusic-miniplayer')
   const v=document.querySelector('#movie_player video.html5-main-video')||
    document.querySelector('ytmusic-player video.html5-main-video')||document.querySelector('video')
   const el=q=>bar?.querySelector(q)
   const meta=navigator.mediaSession?.metadata;const text=q=>el(q)?.textContent.trim()||''
   const ad=!!document.querySelector('.ad-showing,.ad-interrupting')||bar?.innerText.includes('Sponsored')
   const id=new URL(el('a[href*="/watch?v="]')?.href||location.href).searchParams.get('v')
   let mediaId
   try{mediaId=document.querySelector('#movie_player')?.getVideoData?.()?.video_id}catch{}
   const transitioning=!ad&&(!v||v.readyState===0||!!(mediaId&&id&&mediaId!==id))
   const repeat=el('[title^="Repeat"],[aria-label^="Repeat"]')
   const shuffle=el('[title*="Shuffle"],[title*="shuffle"],[aria-label*="Shuffle"]')
   // An unloaded or changed navigation bar gives no account information.
   // Neither the avatar nor the sign-in prompt establishes membership level.
   const nav=document.querySelector('ytmusic-nav-bar')
   const visible=selector=>Array.from(nav?.querySelectorAll(selector)??[]).some(node=>
    node.getClientRects().length>0&&getComputedStyle(node).visibility==='visible')
   const avatar=visible('#avatar-btn,yt-img-shadow#avatar,ytmusic-settings-button-renderer #avatar,ytmusic-settings-button-renderer .avatar')
   const prompt=visible('a[href*="accounts.google.com/ServiceLogin"],a[href*="/signin"],a[href*="/login"]')
   let bufferEnd=null
   if(v)for(let i=0;i<v.buffered.length;i++){
    if(v.buffered.start(i)<=v.currentTime&&v.currentTime<=v.buffered.end(i)){
     bufferEnd=Math.round(v.buffered.end(i)*100)/100
     break
    }
   }
   return {title:text('.title')||meta?.title||'',artist:text('.byline a')||text('.byline')||meta?.artist||'',art:meta?.artwork?.at(-1)?.src||el('img')?.src||'',
    id,ad:!!ad,transitioning,
    playing:!!v&&!v.paused&&!v.ended,seconds:transitioning?0:Math.floor(v?.currentTime||0),
    paused:v?.paused??null,seeking:v?.seeking??null,bufferEnd:transitioning?null:bufferEnd,
    buffering:!!v&&!v.paused&&!v.ended&&!v.seeking&&v.readyState<3,
    ended:!!v?.ended,mediaError:v?.error?.code||null,
    duration:transitioning?0:Math.floor(v?.duration||0),
    volume:!transitioning&&Number.isFinite(v?.volume)?Math.round(v.volume*100):null,muted:!!v?.muted,
    repeat:repeat?.title||repeat?.getAttribute('aria-label'),shuffle:shuffle?.getAttribute('aria-pressed')??shuffle?.querySelector('[aria-pressed]')?.getAttribute('aria-pressed')??shuffle?.title,
    signedIn:avatar===prompt?null:avatar}
  }),3500,'Waiting for the music tab. Search is still available.')
  const key=JSON.stringify([s.id,s.title,s.seconds,s.ad])
  const pending=s.buffering||(!s.playing&&s.title&&!s.duration&&!s.ended)
  if(!pending)this.stuck=null
  else if(this.stuck?.key!==key)this.stuck={key,since:Date.now()}
  s.stalled=!!s.mediaError||!!(this.stuck&&Date.now()-this.stuck.since>6500)
  if(s.stalled)s.buffering=true
  if(s.id)s.url=watch(s.id)
  if(s.id&&!s.ad&&!s.transitioning&&!s.ended){
   // A disappearing video element must not break normal playback polling.
   const modes=await bounded(this.page.evaluate(videoControls,{id:s.id}),1000,'Video status unavailable').catch(()=>null)
   if(modes)Object.assign(s,modes)
  }
  if(this.awaitingTrack){
   s.requestedId=this.awaitingTrack
   s.pendingPlayback=true
   if(!s.ad&&!s.transitioning&&s.playing&&!s.buffering&&!s.stalled&&!s.seeking&&s.id&&s.title){
    s.pendingPlayback=false
    s.playbackConfirmed=s.id===this.awaitingTrack
    this.awaitingTrack=null
   }
  }
  return {...s,background:!this.visible,sleepUntil:this.until}
 }
 async bar(action){
  const p=this.page
    let opened=false
  if(['Shuffle','Repeat'].includes(action)&&!await p.locator('ytmusic-player-bar [title^="'+action+'"]:visible').count()){
    const more=p.locator('ytmusic-player-bar [title="More player controls"]:visible,ytmusic-player-bar [aria-label="More player controls"]:visible').first()
    if(await more.isVisible()){await more.click();opened=true;await delay(300)}
  }
  const clicked=await p.evaluate(action=>{
   if(location.origin!=='https://music.youtube.com')return false
   const bar=document.querySelector('ytmusic-player-bar,ytmusic-miniplayer')
   const button=[...bar.querySelectorAll('[aria-label],[title]')].find(el=>{
    const label=el.getAttribute('aria-label')||el.title||''
    return (label===action||(['Repeat','Shuffle'].includes(action)&&label.toLowerCase().includes(action.toLowerCase())))&&el.getClientRects().length
   })
   if(!button){
     const compact=bar?.querySelector(action==='Repeat'?'#expand-repeat':action==='Shuffle'?'#expand-shuffle':'[data-unavailable]')
     if(!compact)return false
     compact.click();return true
   }
   button.click();return true
  },action)
  if(!clicked)throw Error('Control unavailable: '+action+'. Expand the player or use its visible controls.')
  await delay(420);if(opened)await p.keyboard.press('Escape')
 }
 async play(id,signal){
  if(!/^[\w-]{11}$/.test(id))throw Error('Invalid track ID')
  signal?.throwIfAborted()
  this.stuck=null;this.awaitingTrack=null
  await cancellable(signal,()=>this.page.goto(watch(id),{waitUntil:'domcontentloaded',timeout:30000}))
  const confirm=async ms=>{
   const end=Date.now()+ms
   do{
    signal?.throwIfAborted()
    const s=await this.state().catch(()=>null)
    signal?.throwIfAborted()
    if(s?.playing&&s.ad){
     this.awaitingTrack=id
     return {...s,pendingPlayback:true,playbackConfirmed:false}
    }
    if(s?.playing&&!s.transitioning&&!s.buffering&&!s.stalled&&!s.seeking&&s.id===id&&s.title)return {...s,playbackConfirmed:true}
    await delay(220)
   }while(Date.now()<end)
  }
  let s=await confirm(6500)
  if(!s){
   signal?.throwIfAborted()
   const current=await this.state()
   signal?.throwIfAborted()
   if(current.id===id&&!current.playing&&!current.ad)await this.bar('Play').catch(()=>{})
   s=await confirm(4500)
  }
  if(!s)throw Error('Playback was not confirmed. Check the dedicated browser player for a prompt.')
  return {...s,requestedId:id}
 }
 async library(n,history=false){
  const p=this.catalog
  await p.goto(origin+(history?'/history':'/library/songs'),{waitUntil:'domcontentloaded',timeout:23000})
  if(!p.url().startsWith(origin+'/'))throw Error('Sign in using the dedicated player first.')
  const items=await tracks(p,n)
  if(!items.length)throw Error('No visible songs. Sign in to the dedicated browser player or add songs to the library.')
  return items
 }
 async queue(){
  const expand=this.page.locator('ytmusic-player-bar [title="Open player page"]:visible,ytmusic-miniplayer [aria-label="Open player page"]:visible').first()
  if(await expand.isVisible()){await expand.click();await delay(550)}
  else if(new URL(this.page.url()).pathname!=='/watch'){
   const np=this.page.locator('ytmusic-miniplayer [aria-label="Now playing"]:visible').first()
   if(await np.isVisible()){await np.click();await delay(750)}
  }
  return this.page.locator('ytmusic-player-queue-item').evaluateAll(els=>els.filter(e=>e.innerText.trim()&&e.getClientRects().length).slice(0,80).map((e,index)=>{
   const [title,...details]=e.innerText.split('\n');const duration=details.pop(),artist=details.join('').trim()
   return {index,title,artist,duration,selected:e.hasAttribute('selected'),art:e.querySelector('img')?.src||''}
  }))
 }
 async item(a,previous,removing){
  const rows=await this.queue(),r=rows[a.index]
  if(!r||!previous||r.title!==previous.title||r.artist!==previous.artist||normalize(r.title)!==normalize(a.title))
   throw Error('Queue changed. Read the queue and check index and title.')
  if(removing&&(r.selected||previous.selected))throw Error('Cannot remove the current song.')
  return this.page.locator('ytmusic-player-queue-item:visible').nth(a.index)
 }
 async menu(row,re,verify){
  const p=this.page
    await row.waitFor({state:'attached',timeout:6500})
  const menu=row.locator('ytmusic-menu-renderer button,button[aria-label="Action menu"]').first()
  if(!await menu.count())await row.click({button:'right'})
  else await menu.evaluate(b=>b.click())
  const choice=p.getByText(re).filter({visible:true}).first()
  try{
   if(verify){
    await choice.waitFor({state:'visible'})
    await verify()
   }
   await choice.click()
  }catch(e){
   await p.keyboard.press('Escape')
   if(e.message==='Queue changed. Refresh Up next.')throw e
   throw Error('Requested menu option unavailable. Check sign-in and player language.')
  }
  await delay(600)
 }
 async searchInPlayer(q){
  const p=this.page
  const input=p.locator('ytmusic-search-box input').first()
  if(!await input.isVisible())await p.getByRole('button',{name:/^(Initiate search|Search|بحث|بدء البحث)$/i}).first().click()
  await input.fill(q);await input.press('Enter')
  await p.waitForURL(u=>u.pathname==='/search'&&u.searchParams.get('q')===q)
  await delay(750)
 }
 async lookup(query,n=8){
  const q=clean(query)
  await this.searchInPlayer(q)
  const found=await tracks(this.page,30,'ytmusic-search-page ytmusic-card-shelf-renderer,ytmusic-search-page ytmusic-responsive-list-item-renderer')
  return {query:q,results:rank(found,q).slice(0,n),url:this.page.url()}
 }
 async playlistAction(name,a){
  let step='checking the player'
  try{
   return await this.saveSong(name,a,value=>{step=value})
  }catch(error){
   const message=String(error.message).split('\n')[0].replace(/^(?:page|jsHandle|locator)\.\w+: (?:Error: )?/i,'')
   if(/timeout|timed out|execution context|strict mode violation|target page|^TypeError|^Cannot read|^waiting for/i.test(message))
    throw Error('YouTube Music stopped responding while '+step+'. Check the playlist before retrying.')
   throw Error(message)
  }
 }
 async saveSong(name,a,stage){
  const p=this.page
  const {savePlaylist}=await import('./playlists.mjs')
  const signedOut='Sign in to the dedicated YouTube Music player first. Use SignIn.ps1 when ready to stop playback.'
  const verify=async()=>{
   if(!p.url().startsWith(origin+'/'))throw Error(signedOut)
   const s=await this.state()
   if(s.signedIn===false)throw Error(signedOut)
   if(a.id&&(s.id!==a.id||!s.title||s.ad||s.transitioning||s.pendingPlayback||s.ended||s.seeking))
    throw Error('Current song changed or is still loading. Check the song and try again.')
   return s
  }
  const before=await verify()
  let hit,row
  if(a.id){
   // Use the actual player menu. Searching by title could save another version.
   hit={id:a.id,title:before.title,artist:before.artist,url:watch(a.id)}
   row=p.locator('ytmusic-player-bar:visible,ytmusic-miniplayer:visible').first()
  }else{
   stage('searching for the song')
   hit=(await this.lookup(a.query,1)).results[0]
   if(!hit)throw Error('No song found. Try another title or artist.')
   const link=p.locator('a[href*="watch?v='+hit.id+'"]')
   const rows=p.locator('ytmusic-search-page ytmusic-responsive-list-item-renderer:visible,ytmusic-search-page ytmusic-card-shelf-renderer:visible')
   row=rows.filter({has:link}).first()
  }
  const checkRow=async()=>{
   await verify()
   if(!a.id){
    const href=await row.locator('a[href*="watch?v="]').first().getAttribute('href',{timeout:2000})
    if(!href||new URL(href,origin).searchParams.get('v')!==hit.id)
     throw Error('The search results changed. Search for the song again.')
   }
  }
  stage('opening the song menu')
  const menu=row.locator('ytmusic-menu-renderer yt-icon-button#button,ytmusic-menu-renderer button[aria-haspopup],button[aria-label="Action menu"],button[aria-label="More actions"],button[aria-label="قائمة الإجراءات"],ytmusic-menu-renderer > #button').filter({visible:true})
  let opened=false
  try{
   await row.waitFor({state:'visible',timeout:5500})
   if(!a.id)await row.hover()
   await checkRow()
   if(await menu.count())await menu.first().click({timeout:3500})
   else if(!a.id)await row.click({button:'right'})
   else throw Error('Current song menu unavailable. Type a song in the search box instead.')
   opened=true
   stage('opening Save to playlist')
   const popup=p.locator('ytmusic-menu-popup-renderer:visible,ytmusic-menu-service-item-renderer:visible,ytmusic-menu-navigation-item-renderer:visible,[role="menu"]:visible,tp-yt-paper-listbox:visible')
   const save=popup.getByText(/^(?:(?:save|add) to (?:a )?playlist|(?:حفظ|إضافة|اضافة) (?:إلى|الى|في) قائمة (?:ال)?تشغيل)$/i).filter({visible:true}).first()
   await save.waitFor({state:'visible',timeout:5000}).catch(()=>{throw Error('Save to playlist is unavailable. Check sign-in in the dedicated player.')})
   await checkRow()
   await save.click({timeout:3500})
   stage(name==='create_playlist'?'creating the private playlist':'adding the song')
   const result=await savePlaylist(p,{playlist:a.playlist.trim(),create:name==='create_playlist',verify})
   return {track:hit,playlist:a.playlist.trim(),...result}
  }finally{
   // Close only menus opened by this command. Never repeat an account write.
   if(opened&&p.url().startsWith(origin+'/')){
    const modal=p.locator('ytmusic-menu-popup-renderer:visible,ytmusic-add-to-playlist-renderer:visible,ytmusic-playlist-form:visible,ytmusic-playlist-add-to-option-renderer:visible,ytmusic-add-to-playlist-dialog-renderer:visible')
    for(let i=0;i<2&&await modal.count().catch(()=>0);i++){
     await p.keyboard.press('Escape').catch(()=>{})
     await delay(120)
    }
   }
  }
 }
 async addToQueue(a){
  const p=this.page,hit=(await this.lookup(a.query,1)).results[0]
  if(!hit)throw Error('No song found')
  const before=await this.state()
  if(!before.title)throw Error('Start a song first.')
  const count=async()=> (await this.queue()).filter(r=>normalize(r.title)===normalize(hit.title)).length
  const old=await count()
  await this.searchInPlayer(clean(a.query))
  let row=p.locator('ytmusic-search-page ytmusic-card-shelf-renderer,ytmusic-search-page ytmusic-responsive-list-item-renderer').filter({has:p.locator('a[href*="watch?v='+hit.id+'"]')}).first()
  if(!await row.count()){
   const candidates=p.locator('ytmusic-search-page ytmusic-card-shelf-renderer,ytmusic-search-page ytmusic-responsive-list-item-renderer').filter({has:p.getByText(hit.title,{exact:true})})
   const match=hit.artist?candidates.filter({has:p.getByText(hit.artist,{exact:true})}):candidates
   if(await match.count()===1)row=match
  }
  await this.menu(row,a.next?/^Play next$/i:/^Add to queue$/i)
  const confirmed=await wait(async()=>await count()>old)
  if(!confirmed)throw Error('Queue change unconfirmed. Check Up next before retrying.')
  return {added:hit}
 }
 async act(name,a,signal){
  if(name==='connection_status')return {open:!!this.ctx&&!!this.page&&!this.page.isClosed(),background:!!this.ctx&&!this.visible,sleepUntil:this.until}
  if(name==='widget_video_mode'){
   if(!this.ctx||!this.page||this.page.isClosed())throw Error('Play a song first.')
   const result=await bounded(switchVideoMode(this.page,{action:a.mode,id:a.id}),11000,'Video switch timed out.')
   const current=await this.state()
   // A failed offer is a normal Song result. Never overwrite a later
   // track or a video window opened while the next snapshot was loading.
   if(result.unavailable&&current.id===a.id&&!current.ad&&!current.videoWindow&&!current.videoMode)
    current.videoAvailable=false
   return current
  }
  if(name==='list_mixes')return {mixes:Object.entries(this.mixes).map(([name,v])=>({name,count:v.length}))}
  if(name==='get_mix'){if(!Object.hasOwn(this.mixes,a.name))throw Error('Unknown mix');return {tracks:this.mixes[a.name]}}
  if(name==='save_mix'){
   if(Object.hasOwn(this.mixes,a.name)&&!a.replace)throw Error('Mix exists. Choose a new name or explicitly replace it.')
   const next={...this.mixes,[a.name]:a.ids.map(id=>({id,url:watch(id)}))}
   writeFileSync(this.file+'.tmp',JSON.stringify(next));renameSync(this.file+'.tmp',this.file);this.mixes=next
   return {saved:a.name,count:a.ids.length,location:'local'}
  }
  if(name==='clear_sleep_timer'){this.cancelTimer();return {sleepUntil:null}}
  if(name==='close_player'){await this.card?.close().catch(()=>{});await this.closeContext();this.cancelTimer();return {open:false}}
  if(!this.ctx&&!['open_player','open_card','search','start_playback','get_library','get_history','recommend','create_playlist','add_playlist_item'].includes(name))throw Error('Player closed. Open it or start playback first.')
  if(name==='hide_player'){
   await this.windowMode('hide')
   return this.state()
  }
  await this.open(name==='open_player'||name==='open_card')
  signal?.throwIfAborted()
  if(['get_library','get_history','recommend'].includes(name)){
   if(!this.catalog||this.catalog.isClosed())this.catalog=await this.ctx.newPage()
  }
  if(name==='open_player'||name==='open_card')await this.windowMode('show')
  const p=this.page
  if(name==='open_card'){
   if(!this.card||this.card.isClosed()||this.card.url()!=='https://music-card.invalid/'){
    const card=this.card=await this.ctx.newPage()
    await card.exposeBinding('music',({frame},cmd,args)=>{
     if(frame!==card.mainFrame()||frame.url()!=='https://music-card.invalid/'||!['pause_playback','resume_playback','get_playback_state','set_sleep_timer','clear_sleep_timer','skip_to_next','skip_to_previous','toggle_shuffle','get_queue','play_queue_item','set_repeat','set_volume','seek_to_position'].includes(cmd))throw Error('Invalid card command')
     validate(cmd,args);return this.run(cmd,args)
    })
    await card.route('https://music-card.invalid/',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:readFileSync(new URL('./card.html',import.meta.url),'utf8')}))
    await card.goto('https://music-card.invalid/',{waitUntil:'domcontentloaded'})
   }
   await this.card.bringToFront();return this.state()
  }
  if(name==='open_player'){await p.bringToFront();return this.state()}
  if(name==='search')return this.lookup(a.query,a.limit)
  if(name==='get_library'||name==='get_history')return {tracks:await this.library(a.limit||25,name==='get_history')}
  if(name==='recommend'){
   const seeds=a.seed?[{title:a.seed,artist:a.seed}]:await this.library(35)
   const artists=[...new Set(seeds.map(t=>t.artist||t.title))].slice(0,4)
   const items=new Map()
   for(const artist of artists){
    const {results}=await search(this.catalog,artist,10)
    for(const t of results)if(!seeds.some(x=>x.id===t.id))items.set(t.id,t)
   }
   const candidates=[...items.values()].sort((x,y)=>artists.indexOf(x.artist)-artists.indexOf(y.artist))
   const groups=artists.map(a=>candidates.filter(x=>normalize(x.artist).includes(normalize(a))))
   const sorted=[];for(let i=0;i<10;i++)for(const g of groups)if(g[i])sorted.push(g[i])
   return {basedOn:artists,tracks:[...new Set([...sorted,...candidates])].slice(0,a.limit||8)}
  }
  if(name==='start_playback'){
   if(a.id)return this.play(a.id,signal)
   // A replacement song can navigate the player itself. A late result must
   // never navigate the tab back to a previously requested recording.
   const hit=(await cancellable(signal,()=>search(p,a.query,1))).results[0]
   signal?.throwIfAborted()
   if(!hit)throw Error('No match')
   return {...await this.play(hit.id,signal),match:hit}
  }
  if(!p.url().startsWith(origin+'/'))throw Error('Complete sign-in in the dedicated browser first.')
  if(name==='get_playback_state'||name==='now_playing')return this.state()
  if(name==='set_sleep_timer'){
   this.cancelTimer();this.until=new Date(Date.now()+a.minutes*60000).toISOString()
   this.timer=setTimeout(()=>{this.until=null;this.run('pause_playback').catch(()=>{})},a.minutes*60000)
   return {sleepUntil:this.until}
  }
  if(name==='add_to_queue')return this.addToQueue(a)
  if(name==='create_playlist'||name==='add_playlist_item')return this.playlistAction(name,a)
  if(name==='get_queue')return {queue:await this.queue()}
  if(name==='remove_from_queue'||name==='play_queue_item'){
   const before=await this.queue(),expected=before[a.index],row=await this.item(a,expected,name==='remove_from_queue')
   if(normalize((await row.innerText()).split('\n')[0])!==normalize(a.title))throw Error('Queue row changed. Read it again.')
   if(name==='remove_from_queue'){
    await this.menu(row,/^Remove from queue$/i,async()=>{
     const safe=await row.evaluate((el,expected)=>{
      const [title,...details]=el.innerText.split('\n')
      details.pop()
      return !el.hasAttribute('selected')&&title===expected.title&&details.join('').trim()===expected.artist
     },expected)
     if(!safe)throw Error('Queue changed. Refresh Up next.')
    })
    const queue=await this.queue()
    if(!queue.length&&before.length>1||queue.filter(r=>normalize(r.title)===normalize(a.title)).length>=before.filter(r=>normalize(r.title)===normalize(a.title)).length)throw Error('Removal unconfirmed. Read the queue again.')
    return {queue}
   }
   await row.hover();await row.locator('#play-button,ytmusic-play-button-renderer').first().click()
   await delay(800);return this.state()
  }
  const s=await this.state()
  if(!s.title&&!s.duration&&!s.playing)throw Error('No active track.')
  if(s.ad&&!['pause_playback','resume_playback','set_volume'].includes(name))throw Error('An ad is playing. Wait until the track begins.')
  if(name==='pause_playback'||name==='resume_playback'){
   const desired=name==='resume_playback'
   if(s.playing!==desired)await bounded(p.evaluate(yes=>{
    const v=document.querySelector('#movie_player video.html5-main-video')||
     document.querySelector('ytmusic-player video.html5-main-video')||document.querySelector('video')
    if(yes)return v.play()
    v.pause()
   },desired),6000,'Still buffering. You can search for a different song.')
   const after=await wait(async()=>{const x=await this.state();return x.playing===desired&&x})
   if(!after)throw Error('Playback change not confirmed')
   return after
  }else if(name==='skip_to_next'||name==='skip_to_previous'){
   await this.bar(name==='skip_to_next'?'Next':'Previous');if(!await wait(async()=>{const now=await this.state();return now.title&&(now.title!==s.title||now.artist!==s.artist||now.seconds+1<s.seconds||now.ad)},8000))throw Error('Track change unconfirmed. Check now playing.')
  }else if(name==='set_volume'){
   await p.evaluate(setPlayerVolume,a.percent)
   await delay(350)
   const result=await wait(async()=>{
    const current=await this.state()
    if(current.volume===a.percent&&current.muted===(a.percent===0))return current
    if(!current.transitioning)await p.evaluate(setPlayerVolume,a.percent)
   },2500)
   if(!result)throw Error('Volume not confirmed.')
   return result
  }else if(name==='seek_to_position'){
   if(s.transitioning)throw Error('Wait for the track to load.')
   await p.evaluate(seconds=>{
    const v=document.querySelector('#movie_player video.html5-main-video')||
     document.querySelector('ytmusic-player video.html5-main-video')||document.querySelector('video')
    if(seconds>=v.duration)throw Error('Position outside track')
    v.currentTime=seconds
   },a.seconds)
   await delay(350)
  }else if(name==='toggle_shuffle'){await this.bar('Shuffle')}
  else if(name==='set_repeat'){
   for(let i=0;i<3;i++){
    const mode=(await this.state()).repeat?.toLowerCase()
    if(mode?.includes(a.mode)||(a.mode==='all'&&mode==='repeat on'))return this.state()
    await this.bar('Repeat')
   }
   throw Error('Repeat mode not verified.')
  }else throw Error('Unknown command')
  return this.state()
 }
}








