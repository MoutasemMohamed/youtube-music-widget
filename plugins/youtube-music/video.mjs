// Executed in the existing YouTube Music document. Use only site-provided
// format controls and the browser's native picture-in-picture window.
export async function videoControls({action='inspect',id,prepare=false,resume}={}){
 const allowed=location.origin==='https://music.youtube.com'
 const empty={videoAvailable:false,videoMode:false,videoWindow:false,songAvailable:false}
 if(!allowed){
  if(action==='inspect')return empty
  throw Error('Return to YouTube Music first.')
 }
 const visible=el=>!!el?.getClientRects?.().length&&
  !el.closest?.('[hidden],[inert],[aria-hidden="true"]')&&getComputedStyle(el).visibility!=='hidden'&&getComputedStyle(el).display!=='none'
 const affirmative=(el,name)=>{const v=el?.getAttribute?.(name);return v===''||v==='true'||v===name}
 const selected=el=>!!el&&(el.selected===true||el.active===true||
  affirmative(el,'selected')||affirmative(el,'active')||
  el.getAttribute('aria-pressed')==='true'||el.getAttribute('aria-selected')==='true'||
  !!el.matches?.('.selected,.active'))
 const enabled=el=>visible(el)&&el.disabled!==true&&!el.hasAttribute?.('disabled')&&
  el.getAttribute?.('aria-disabled')!=='true'&&!el.closest?.('[disabled],[aria-disabled="true"],[inert]')&&
  getComputedStyle(el).pointerEvents!=='none'
 const normalized=value=>(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
 const actions='button,[role="button"],[role="tab"],tp-yt-paper-button,yt-button-shape,#song-button,#video-button'
 const aliases={
  song:['song','audio','\u0623\u063a\u0646\u064a\u0629','\u0627\u0644\u0623\u063a\u0646\u064a\u0629','\u0635\u0648\u062a','\u0627\u0644\u0635\u0648\u062a'],
  video:['video','\u0641\u064a\u062f\u064a\u0648','\u0627\u0644\u0641\u064a\u062f\u064a\u0648']
 }
 // Only use existing in-page player metadata. A rectangular HTML <video>
 // is not proof of a music video: YouTube renders Art Tracks that way too.
 function mediaType(current){
  const movie=document.querySelector('#movie_player'),player=document.querySelector('ytmusic-player')
  let stale=false,matched=false
  for(const source of [movie,player,player?.playerApi,player?.playerApi_]){
   if(!source)continue
   for(const get of [()=>source.getPlayerResponse?.(),()=>source.playerResponse])try{
    const resp=get()
    const details=resp?.videoDetails
    if(!details?.videoId)continue
    if(details.videoId!==current){stale=true;continue}
    matched=true
    const kind=details.musicVideoType||resp?.microformat?.microformatDataRenderer?.musicVideoType
    if(typeof kind==='string'&&/^MUSIC_VIDEO_TYPE_[A-Z_]+$/.test(kind))return kind
   }catch{}
  }
  return stale&&!matched?'STALE_TRACK':null
 }
 function findAction(toggle,label){
  if(!toggle)return null
  const pool=Array.from(toggle.querySelectorAll(actions+',yt-formatted-string,.song-button,.video-button,#song,#video,.song,.video'))
  const matches=el=>el.classList?.contains(label+'-button')||
    [el.innerText,el.textContent,el.getAttribute?.('aria-label'),el.title,el.id?.replace('-button','')]
    .some(value=>aliases[label].includes(normalized(value)))
  for(const el of pool){
   if(!visible(el)||!matches(el))continue
   // Bind an actual interactive control, not a decorative text label.
   let target=el.matches?.(actions)?el:el.closest?.(actions)
   if(!target&&el.tagName==='BUTTON')target=el
   if(target&&target!==toggle&&(!toggle.contains||toggle.contains(target))&&visible(target)){
    const real=target.querySelector?.('button,[role="button"],[role="tab"]')
    if(real&&visible(real))target=real
    return target
   }
  }
  return null
 }
 function pairedId(button){
  const value=button?.getAttribute('data-video-id')
  if(/^[\w-]{11}$/.test(value||''))return value
  try{
   const url=button?.href&&new URL(button.href,location.href)
   const id=url?.origin===location.origin&&url.pathname==='/watch'&&url.searchParams.get('v')
   return /^[\w-]{11}$/.test(id||'')?id:null
  }catch{return null}
 }
 // Keep just one rejected offer in this document, never across sessions.
 const rejected=Symbol.for('LocalMusic.rejectedVideoOffer')
 function read(){
  const v=document.querySelector('#movie_player video.html5-main-video')||document.querySelector('ytmusic-player video.html5-main-video')||document.querySelector('video')
  const bar=document.querySelector('ytmusic-player-bar,ytmusic-miniplayer')
  const current=new URL(bar?.querySelector('a[href*="/watch?v="]')?.href||location.href).searchParams.get('v')
  const ad=!!document.querySelector('.ad-showing,.ad-interrupting')||!!bar?.innerText?.includes('Sponsored')
  const toggles=Array.from(document.querySelectorAll?.('ytmusic-av-toggle')||[])
  const toggle=toggles.find(visible)
  const song=findAction(toggle,'song'),video=findAction(toggle,'video')
  const kind=mediaType(current)
  const audioArt=kind==='MUSIC_VIDEO_TYPE_ATV'||kind==='MUSIC_VIDEO_TYPE_AUDIO'
  const siteVideoOnly=kind==='MUSIC_VIDEO_TYPE_OMV'||kind==='MUSIC_VIDEO_TYPE_OFFICIAL_MUSIC_VIDEO'
  const pip=!!v&&document.pictureInPictureElement===v
  const ready=!!v&&v.readyState>=2&&v.videoWidth>0&&v.videoHeight>0
  const canPop=!!v&&!!document.pictureInPictureEnabled&&!v.disablePictureInPicture&&typeof v.requestPictureInPicture==='function'
  const videoDisabled=toggle?.videoDisabled===true||toggle?.videoAvailable===false||
   toggle?.selectedItemHasVideo===false||toggle?.getAttribute?.('selected-item-has-video')==='false'||
   toggle?.getAttribute?.('video-available')==='false'||
   toggle?.hasAttribute?.('video-disabled')&&toggle.getAttribute('video-disabled')!=='false'
  // The site can render both buttons for an audio-only item. Require an
  // affirmative availability signal specific to this item before clicking.
  const paired=pairedId(video)
  const previous=document[rejected]
  if(previous&&!ad&&current&&(current!==previous.id||paired&&paired!==current&&paired!==previous.paired))
   delete document[rejected]
  const offered=toggle?.selectedItemHasVideo===true||toggle?.videoAvailable===true||
   affirmative(toggle,'selected-item-has-video')||affirmative(toggle,'video-available')||
   !!paired&&paired!==current
  // selectedItemHasVideo indicates availability, not the currently selected
  // format. Ignore it as a mode signal. Ambiguous selected flags fail closed.
  const songSelected=selected(song), videoSelected=selected(video)
  const nativeChoice=!!current&&!!song&&!!video&&enabled(video)&&!videoDisabled&&
   offered&&!document[rejected]&&enabled(toggle)&&songSelected&&!videoSelected
  const nativeVideoMode=!!toggle&&!!video&&!videoDisabled&&videoSelected&&!songSelected&&!audioArt&&
   (offered||siteVideoOnly||!!paired&&paired===current)&&enabled(toggle)
  const verifiedVideoOnly=!toggle&&siteVideoOnly&&ready
  const status=kind==='STALE_TRACK'?empty:{
   videoAvailable:!ad&&canPop&&(nativeChoice||(nativeVideoMode&&ready)||verifiedVideoOnly),
   songAvailable:!ad&&!!song&&!!video&&enabled(song)&&enabled(toggle),
   videoMode:!ad&&(nativeVideoMode||verifiedVideoOnly),
   videoWindow:pip
  }
  const title=normalized(bar?.querySelector('.title')?.textContent)
  const artist=normalized(bar?.querySelector('.byline a')?.textContent||bar?.querySelector('.byline')?.textContent)
  return {v,video,song,current,ad,status,ready,canPop,title,artist,nativeChoice,audioArt,kind,paired}
 }
 const before=read()
 if(action==='inspect')return id&&id!==before.current?empty:before.status
 if(!id||id!==before.current)throw Error('Track changed. Try again.')
 if(before.ad)throw Error('Wait for the ad to finish.')
 if(!before.v)throw Error('No active player.')
 const paused=resume?.paused??before.v.paused
 // A declared paired ID is authoritative. Otherwise require exact nonempty
 // song and artist metadata; a shared/partial title cannot establish identity.
 function matcher(from,button){
  const paired=pairedId(button)
  return live=>live.current===from.current||
   !!live.current&&(paired?live.current===paired:
    !!from.title&&!!from.artist&&live.title===from.title&&live.artist===from.artist)
 }
 const matches=matcher(before,before[action])
 const checked=(live,match)=>{
  if(live.ad)throw Error('Wait for the ad to finish.')
  if(!match(live))throw Error('Track changed. Try again.')
  return live
 }
 const pauseIfNeeded=live=>{
  if(paused&&live.v&&!live.v.paused&&!live.ad)live.v.pause()
 }
 async function selectSong(next){
  if(selected(next.song)&&!next.status.videoMode)return next.status
  if(!next.status.songAvailable)throw Error('Song format unavailable. The small screen has closed.')
  const match=matcher(next,next.song)
  next.song.click()
  for(let n=0;n<20;n++){
   const live=checked(read(),match)
   pauseIfNeeded(live)
   if(selected(live.song)&&!live.status.videoMode&&(!paused||n>=3))return live.status
   await new Promise(resolve=>setTimeout(resolve,100))
  }
  throw Error('Song format switch was not confirmed. Try again.')
 }
 if(action==='song'){
  if(before.status.videoWindow)await document.exitPictureInPicture()
  // PiP closure alone is valid for a video-only recording.
  const next=checked(read(),live=>live.current===id)
  if(!before.status.songAvailable){
   if(!before.status.videoWindow)throw Error("Song format unavailable for this track.")
   pauseIfNeeded(next)
   return next.status
  }
  return selectSong(next)
 }
 if(action!=='video')throw Error('Invalid video mode.')
 const unavailable=live=>({...live.status,videoAvailable:false,unavailable:true})
 if(before.kind==='STALE_TRACK')throw Error('Track changed. Try again.')
 if(before.status.videoWindow)return before.status
 if(!resume&&!before.status.videoAvailable){
  if(!before.canPop&&(before.nativeChoice||before.status.videoMode))
   throw Error('Picture-in-picture is unavailable in this browser.')
  if(!before.status.videoMode&&!document.pictureInPictureElement)return unavailable(before)
  throw Error('Video not ready. Try again.')
 }
 const changed=resume?.changed??(before.nativeChoice&&!before.status.videoMode)
 const match=changed&&!resume?matches:live=>live.current===id
 let unchangedAudio=changed&&!resume&&before.audioArt,timedOut=false
 if(changed&&!resume)before.video.click()
 try{
  let live=read()
  // Let the media and player bar settle together. During a native switch
  // these can refresh separately, leaving a missing ID or a stale frame.
  let previousReady=null
  for(let n=0;;n++){
   if(live.ad||live.current)checked(live,match)
   unchangedAudio=unchangedAudio&&live.current===id&&live.kind===before.kind&&live.paired===before.paired
   const ready=live.current&&live.ready&&live.status.videoMode&&live.canPop&&
    (!(before.audioArt||resume?.requireKind)||live.kind)
   if(ready&&(resume||!changed||previousReady?.current===live.current&&
      previousReady.v===live.v&&previousReady.kind===live.kind))break
   if(resume||n>=60){
    timedOut=!resume
    throw Error('Video not ready. Try again.')
   }
   previousReady=ready?live:null
   if(live.current)pauseIfNeeded(live)
   await new Promise(resolve=>setTimeout(resolve,100))
   live=read()
  }
  pauseIfNeeded(live)
  if(prepare&&changed)return {id:live.current,resume:{paused,changed,requireKind:before.audioArt}}
  await live.v.requestPictureInPicture()
  const after=checked(read(),match)
  pauseIfNeeded(after)
  if(!after.status.videoWindow)throw Error('Picture-in-picture was not confirmed. Try again.')
  return after.status
 }catch(error){
  // Only undo the format change on a verified matching track. Preserve the
  // original error if rollback fails and report the additional failure.
  let message=error.name==='NotAllowedError'||error.name==='SecurityError'||error.name==='NotSupportedError'
   ?'Picture-in-picture is unavailable in this browser.':error.message
  const latest=read()
  if(changed&&!latest.ad&&match(latest)){
   try{
    await selectSong(latest)
    if(timedOut){
     const restored=read()
     if(!restored.ad&&restored.current===id&&restored.kind!=='STALE_TRACK'&&restored.v&&
        !document.pictureInPictureElement&&!restored.status.videoMode&&
        selected(restored.song)&&!selected(restored.video)){
      pauseIfNeeded(restored)
      if(unchangedAudio&&restored.kind===before.kind&&restored.paired===before.paired)
       document[rejected]={id,paired:before.paired}
      return unavailable(restored)
     }
    }
   }
   catch(rollback){message+=' Could not confirm return to Song: '+rollback.message}
  }
  throw Error(message)
 }
}

// The native switch can outlive the transient activation of a single
// browser evaluation. Open PiP in a fresh evaluation of the same page,
// rechecking the resolved track and format without a second toggle click.
export async function switchVideoMode(page,{action,id}){
 const result=await page.evaluate(videoControls,{action,id,prepare:true})
 if(!result.resume)return result
 return page.evaluate(videoControls,{action,...result})
}
