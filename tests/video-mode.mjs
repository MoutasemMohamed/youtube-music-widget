import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {videoControls} from '../plugins/youtube-music/video.mjs'

const id='11111111111'
const other='22222222222'
const watch=value=>'https://music.youtube.com/watch?v='+value
const visible={getClientRects:()=>[{}],visibility:'visible',display:'block'}

function fixture({toggle=true,disabled=false,paused=false,ad=false,blocked=false,barId,arabic=false,advance=false,title="",artist="",nextTitle=title,nextArtist=artist,paired=null,songFails=false,songAdvances=false,songAd=false,kind=null,videoKind=null,selectedItemHasVideo=false,parentDisabled=false,nonInteractive=false,pointerDisabled=false}={}){
 const events=[]
 let selected='Song'
 function button(text){
  return {
   ...visible,tagName:nonInteractive?"YT-FORMATTED-STRING":"BUTTON",pointerEvents:text==="Video"&&pointerDisabled?"none":"auto",innerText:arabic?(text==='Video'?'فيديو':'أغنية'):text,disabled:text==='Video'&&disabled,
   closest(selector){return text==="Video"&&parentDisabled&&selector.includes("disabled")?{}:null},
   getAttribute(key){
    if(key==='data-video-id')return text==='Video'?paired:null
    if(key==='aria-pressed')return String(selected===text)
    if(key==='active'||key==='selected')return 'false'
    if(key==='aria-disabled')return String(this.disabled)
    return null
   },
   hasAttribute(key){return key==='disabled'&&this.disabled},
   click(){
    events.push(text)
    if(text==='Song'&&songFails)return
    selected=text
    if(text==="Video"&&videoKind)kind=videoKind
    video.paused=false // simulate site autoplay during either format switch
    if(text==='Video'&&advance||text==='Song'&&songAdvances){barId=other;title=nextTitle;artist=nextArtist}
    if(text==='Song'&&songAd)ad=true
   }
  }
 }
 const buttons=[button('Song'),button('Video')]
 const av={...visible,selectedItemHasVideo,querySelectorAll:()=>buttons}
 const bar={...visible,innerText:'Test title',querySelector:selector=>
  selector.includes('watch')&&barId?{href:watch(barId)}:
  selector==='.title'&&title?{textContent:title}:selector.startsWith('.byline')&&artist?{textContent:artist}:null}
 const video={
  ...visible,paused,ended:false,readyState:4,videoWidth:1280,videoHeight:720,disablePictureInPicture:false,
  pause(){this.paused=true},
  async requestPictureInPicture(){
   events.push('open')
   if(blocked)throw new DOMException('User gesture required','NotAllowedError')
   document.pictureInPictureElement=this
  }
 }
 const document={
  pictureInPictureEnabled:true,pictureInPictureElement:null,
  async exitPictureInPicture(){events.push('exit');this.pictureInPictureElement=null},
  querySelector(selector){
   if(selector==="video")return video
   if(selector==="#movie_player"&&kind)return {getPlayerResponse:()=>({videoDetails:{videoId:barId||id,musicVideoType:kind}})}
   if(selector.includes('ad-showing'))return ad?visible:null
   if(selector.includes('ytmusic-player-bar'))return bar
   if(selector.includes('ytmusic-av-toggle'))return toggle?av:null
   return null
  },
  querySelectorAll(selector){
   if(selector.includes('ytmusic-av-toggle')&&toggle)return selector.includes('button')?buttons:[av]
   return []
  }
 }
 // A serialized page.evaluate function must work without Node or module closures.
 const run=runInNewContext('('+videoControls.toString()+')',{
  document,location:new URL(watch(id)),URL,getComputedStyle:node=>node,setTimeout,clearTimeout
 })
 return {events,document,video,inspect:()=>run(),act:(action,value=id)=>run({action,id:value})}
}

for(const options of [{disabled:true},{toggle:false},{parentDisabled:true},{nonInteractive:true},{pointerDisabled:true},{ad:true}]){
 const f=fixture(options)
 // A wide rectangular album art video must also fail; width/height is not eligibility.
 assert.equal((await f.inspect()).videoAvailable,false)
 await assert.rejects(f.act('video'),options.ad?/ad to finish/:/unavailable/)
 if(options.ad)await assert.rejects(f.act('song'),/ad to finish/)
 assert.deepEqual(f.events,[])
}

const stale=fixture({barId:other})
const advancing=fixture({advance:true})
await assert.rejects(advancing.act('video'),/Track changed/)
assert.deepEqual(advancing.events,['Video'])
const arabic=fixture({arabic:true})
assert((await arabic.act('video')).videoWindow)
assert(!(await arabic.act('song')).videoWindow)
for(const action of ['song','video']){
 await assert.rejects(stale.act(action,''),/Track changed/)
 await assert.rejects(stale.act(action),/Track changed/)
}
assert.deepEqual(stale.events,[])
assert.equal((await stale.act('video',other)).videoWindow,true)

const f=fixture({paused:true})
assert.deepEqual({...await f.inspect()},{
 videoAvailable:true,videoMode:false,videoWindow:false,songAvailable:true
})
await assert.rejects(f.act('invalid'),/Invalid video mode/)
assert.equal((await f.act('video')).videoWindow,true)
assert.equal(f.video.paused,true)
await f.act('video') // already open
assert.deepEqual(f.events,['Video','open'])
await assert.rejects(f.act('song',other),/Track changed/)
assert.equal(f.document.pictureInPictureElement,f.video)
f.document.pictureInPictureElement=null // OS close, no Song click
assert.deepEqual({...await f.inspect()},{
 videoAvailable:true,videoMode:true,videoWindow:false,songAvailable:true
})
await f.act('video')
assert.equal((await f.act('song')).videoMode,false)
assert.deepEqual(f.events,['Video','open','open','exit','Song'])
assert.equal(f.video.paused,true)

const native=fixture({toggle:false,kind:"MUSIC_VIDEO_TYPE_OMV"})
assert.equal((await native.act('video')).videoWindow,true)
assert.equal((await native.act('song')).videoWindow,false)
assert.deepEqual(native.events,['open','exit'])

const blocked=fixture({blocked:true,paused:true})
await assert.rejects(blocked.act('video'),/Picture-in-picture is unavailable/)
assert.deepEqual(blocked.events,['Video','open','Song'])
assert.equal(blocked.video.paused,true)
assert.equal((await blocked.inspect()).videoWindow,false)
for(const options of [
 {title:'Same Song',artist:'First Artist',nextArtist:'Different Artist'},
 {title:'Song',artist:'Artist',nextTitle:'Song (Live)'},
 {title:'Same Song',artist:''},
 {title:'Same Song',artist:'Artist',paired:'33333333333'}
]){
 const staleIdentity=fixture({advance:true,paused:true,...options})
 await assert.rejects(staleIdentity.act('video'),/Track changed/)
 assert.deepEqual(staleIdentity.events,['Video'])
 assert.equal(staleIdentity.video.paused,false,'must not pause the new track')
}
const exact=fixture({advance:true,title:'Exact Song',artist:'Exact Artist',nextTitle:'  EXACT  SONG ',nextArtist:'EXACT ARTIST'})
assert((await exact.act('video')).videoWindow)
const declared=fixture({advance:true,paired:other})
assert((await declared.act('video')).videoWindow)
const failedSong=fixture({songFails:true,paused:true})
await failedSong.act('video')
await assert.rejects(failedSong.act('song'),/Song format switch was not confirmed/)
assert.equal(failedSong.video.paused,true)
assert.equal((await failedSong.inspect()).videoWindow,false)
const changedSong=fixture({songAdvances:true,title:'Original',artist:'First',nextArtist:'Different',paused:true})
await changedSong.act('video')
await assert.rejects(changedSong.act('song'),/Track changed/)
assert.equal(changedSong.video.paused,false,'must not pause the newly advanced track')
const adSong=fixture({songAd:true})
await adSong.act('video')
await assert.rejects(adSong.act('song'),/ad to finish/)
console.log('PASS video eligibility, strict track identity, confirmed Song/Video switch, paused playback, OS close, ad and failed switch handling, and blocked PiP rollback')


// Regression: the platform's "selected item has video" property is not
// the selected format; clicking Video must switch from the Song control first.
const misleading=fixture({selectedItemHasVideo:true,paused:true,kind:"MUSIC_VIDEO_TYPE_ATV",videoKind:"MUSIC_VIDEO_TYPE_OMV"})
assert.equal((await misleading.inspect()).videoMode,false)
assert.equal((await misleading.inspect()).videoAvailable,true)
assert((await misleading.act("video")).videoWindow)
assert.deepEqual(misleading.events,["Video","open"])
assert.equal(misleading.video.paused,true)

// Aspect ratio and an HTML video element never establish a moving video.
for(const kind of [null,"MUSIC_VIDEO_TYPE_ATV"]){
 const art=fixture({toggle:false,kind})
 assert.equal((await art.inspect()).videoAvailable,false)
 assert.equal((await art.inspect()).videoMode,false)
 await assert.rejects(art.act("video"),/unavailable/)
 assert.deepEqual(art.events,[])
}
// An enabled switch whose provider still reports audio cannot open PiP.
const audioOnly=fixture({kind:"MUSIC_VIDEO_TYPE_ATV"})
await assert.rejects(audioOnly.act("video"),/Video not ready/)
assert(!audioOnly.events.includes("open"))
console.log("PASS false selected attributes, disabled ancestors, decorative labels, rectangular art, metadata-only video and real format switch")