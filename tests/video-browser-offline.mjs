import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launch,origin} from '../plugins/youtube-music/catalog.mjs'
import {videoControls} from '../plugins/youtube-music/video.mjs'
const executable=process.argv[2]
assert(executable,'Supply an installed browser executable.')
const profile=mkdtempSync(join(tmpdir(),'music-video-test-'))
let ctx
try{
 ctx=await launch(profile,true,false,{executable})
 await ctx.route('**/*',r=>r.request().isNavigationRequest()
  ?r.fulfill({contentType:'text/html',body:'<div id="movie_player" data-kind="MUSIC_VIDEO_TYPE_ATV"><video muted playsinline></video></div>'})
  :r.abort())
 const page=ctx.pages()[0]||await ctx.newPage()
 const id='12345678901'
 await page.goto(origin+'/watch?v='+id)
 await page.evaluate(async()=>{
  const v=document.querySelector('video')
  const movie=document.querySelector('#movie_player')
  movie.getPlayerResponse=()=>({videoDetails:{videoId:new URL(location.href).searchParams.get('v'),musicVideoType:movie.dataset.kind}})
  const c=document.createElement('canvas')
  c.width=480;c.height=270
  const g=c.getContext('2d')
  function draw(){
   g.fillStyle='#201b25';g.fillRect(0,0,480,270)
   g.fillStyle='#ff93a9';g.fillRect(Math.floor(performance.now()/6)%460,120,20,30)
  }
  setInterval(draw,50);draw()
  v.srcObject=c.captureStream(20)
  await v.play()
 })
 const before=ctx.pages().length
 // A rectangular, actively decoded video element can still be an Art Track.
 assert.equal((await page.evaluate(videoControls)).videoAvailable,false)
 await assert.rejects(page.evaluate(videoControls,{action:'video',id}),/unavailable/)
 await page.evaluate(()=>document.querySelector('#movie_player').dataset.kind='MUSIC_VIDEO_TYPE_OMV')
 assert((await page.evaluate(videoControls)).videoAvailable)
 assert((await page.evaluate(videoControls,{action:'video',id})).videoWindow)
 assert(!(await page.evaluate(videoControls,{action:'song',id})).videoWindow)
 assert.equal(ctx.pages().length,before)
 await page.evaluate(()=>{
  const movie=document.querySelector('#movie_player')
  movie.dataset.kind='MUSIC_VIDEO_TYPE_ATV'
  const toggle=document.createElement('ytmusic-av-toggle');toggle.selectedItemHasVideo=true
  toggle.innerHTML='<button aria-pressed="true" active="false">Song</button><button aria-pressed="false" active="false" disabled>Video</button>'
  document.body.append(toggle)
  const [song,video]=toggle.querySelectorAll('button')
  for(const b of [song,video])b.onclick=()=>{
   song.setAttribute('aria-pressed',String(b===song));video.setAttribute('aria-pressed',String(b===video))
   movie.dataset.kind=b===song?'MUSIC_VIDEO_TYPE_ATV':'MUSIC_VIDEO_TYPE_OMV'
  }
 })
 assert.equal((await page.evaluate(videoControls)).videoAvailable,false)
 await page.evaluate(()=>document.querySelector('ytmusic-av-toggle button:last-child').disabled=false)
 const initial=await page.evaluate(videoControls)
 assert(initial.videoAvailable);assert.equal(initial.videoMode,false)
 const switched=await page.evaluate(videoControls,{action:'video',id})
 assert(switched.videoWindow&&switched.videoMode)
 const audio=await page.evaluate(videoControls,{action:'song',id})
 assert.equal(audio.videoMode,false);assert.equal(audio.videoWindow,false)
 assert.equal(ctx.pages().length,before)
 console.log('PASS real browser: rectangular art rejected, explicitly identified video-only PiP, disabled native control rejected, genuine Song/Video button switch and return in one tab')
}finally{
 if(ctx)await ctx.close()
 rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200})
}
