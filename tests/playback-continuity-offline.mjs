import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Player } from '../plugins/youtube-music/player.mjs'
import { launch, origin, delay } from '../plugins/youtube-music/catalog.mjs'

// No external audio, account, media file, video or catalog is used.
// The browser decodes two original silent PCM blobs and the first naturally
// ends before the fixture advances to the second item in the same tab.
const executable=process.argv[2]
assert(executable,'Provide an installed supported browser executable.')
const browserName={'brave.exe':'Brave','chrome.exe':'Chrome','msedge.exe':'Edge'}[path.basename(executable).toLowerCase()]
assert(browserName,'Unsupported browser.')
const root=fs.mkdtempSync(path.join(os.tmpdir(),'music-continuity-test-'))
const first='00000000001',second='00000000002'
const fixture='<!doctype html><title>Offline continuity fixture</title>'+
'<ytmusic-player-bar><div class="title">Silent fixture A</div><div class="byline">Local test</div></ytmusic-player-bar><video muted playsinline preload="auto"></video>'+
'<script>const v=document.querySelector("video"),title=document.querySelector(".title");'+
'function silence(seconds){const rate=8000,bytes=new ArrayBuffer(44+rate*seconds*2),d=new DataView(bytes);'+
'function str(i,s){for(let j=0;j<s.length;j++)d.setUint8(i+j,s.charCodeAt(j))}'+
'str(0,"RIFF");d.setUint32(4,bytes.byteLength-8,true);str(8,"WAVEfmt ");d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);str(36,"data");d.setUint32(40,bytes.byteLength-44,true);return URL.createObjectURL(new Blob([bytes],{type:"audio/wav"}))}'+
'let url=null,track=0;async function play(n){track=n;if(url)URL.revokeObjectURL(url);history.replaceState({},"","/watch?v="+(n===0?"00000000001":"00000000002"));title.textContent=n===0?"Silent fixture A":"Silent fixture B";url=silence(n===0?68:20);v.src=url;v.playbackRate=n===0?4:1;v.muted=true;await v.play();v.playbackRate=n===0?4:1;}'+
'v.addEventListener("ended",()=>{if(track===0)play(1).catch(()=>{})});'+
'if(location.search)play(0).catch(()=>{});</script>'
let ctx
let routed=0
const browser={executable,name:browserName,profileDirectory:browserName}
const p=new Player(root,true,{
 selectBrowser:()=>browser,
 launchBrowser:async(profile,muted,visible,selected)=>{
  assert.equal(profile,path.join(root,browserName));assert.equal(muted,true);assert.equal(selected,browser)
  ctx=await launch(profile,muted,visible,selected)
  await ctx.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin===origin&&(url.pathname==='/'||url.pathname==='/watch')&&route.request().isNavigationRequest()){
      routed++;return route.fulfill({status:200,contentType:'text/html',body:fixture})
    }
    return route.abort()
  })
  return ctx
 }
})
try{
 const a=await p.run('start_playback',{id:first})
 assert.equal(a.id,first);assert.equal(a.playbackConfirmed,true);assert.equal(a.playing,true)
 assert.equal(a.muted,true)
 const initialPage=p.page
 let beyond59=false,transitioned=false,secondAdvanced=false,count=0
 const deadline=Date.now()+65000
 while(Date.now()<deadline){
  const state=await p.run('get_playback_state')
  assert.equal(p.page,initialPage);assert.equal(ctx.pages().length,1)
  if(state.id===first){
    if(state.seconds>59&&state.playing&&!state.ad&&!state.stalled){beyond59=true;console.log('PASS synthetic media position '+state.seconds+' seconds, bufferEnd '+state.bufferEnd);break}
  }else if(state.id===second){break}
  if(++count%10===0)console.log('Offline fixture position: '+state.seconds)
  await delay(250)
 }
 assert(beyond59,'First synthetic media did not advance beyond 59 seconds before track change.')
 while(Date.now()<deadline){
  const state=await p.run('get_playback_state')
  assert.equal(p.page,initialPage);assert.equal(ctx.pages().length,1)
  if(state.id===second&&state.playing){
   transitioned=true
   if(state.seconds>=1){secondAdvanced=true;break}
  }
  await delay(250)
 }
 assert(transitioned,'Natural synthetic end did not transition to the second fixture.')
 assert(secondAdvanced,'The second synthetic item did not progress.')
 console.log('PASS natural synthetic track transition and continued playback on one tab')
 assert.equal(routed,2,'Only the isolated home and first watch page should load.')
 assert.equal((await p.run('close_player')).open,false)
 assert.equal((await p.run('connection_status')).open,false)
 console.log('PASS closed isolated dedicated browser and player')
}finally{
 if(p.ctx)await p.run('close_player',{}).catch(()=>{})
 else if(ctx)await ctx.close().catch(()=>{})
 if(root.startsWith(os.tmpdir()+path.sep)&&path.basename(root).startsWith('music-continuity-test-'))fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:200})
}
