import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {Player} from '../plugins/youtube-music/player.mjs'
import {launch} from '../plugins/youtube-music/catalog.mjs'
const fixture='<!doctype html><title>Offline music fixture</title><ytmusic-player-bar><div class="title">Synthetic test track</div><div class="byline">Test artist</div></ytmusic-player-bar><video></video><script>const v=document.querySelector("video");let paused=!location.search,position=2;Object.defineProperties(v,{paused:{get:()=>paused},ended:{get:()=>false},duration:{get:()=>120},currentTime:{get:()=>position,set:n=>position=n},readyState:{get:()=>4}});v.play=async()=>{paused=false};v.pause=()=>{paused=true};</script>'
const names={'msedge.exe':'Edge','chrome.exe':'Chrome','brave.exe':'Brave'}
assert(process.argv.length>2,'Provide installed browser paths.')
for(const executable of process.argv.slice(2)){
 const name=names[path.basename(executable).toLowerCase()]
 assert(name)
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'music-player-test-'))
 let context
 const browser={executable,name,profileDirectory:name}
 const player=new Player(root,true,{
  selectBrowser:()=>browser,
  launchBrowser:async(profile,test,visible,selected)=>{
   assert.equal(profile,path.join(root,name))
   assert.equal(selected,browser)
   context=await launch(profile,test,visible,selected)
   await context.route('**/*',async route=>{
    if(new URL(route.request().url()).origin==='https://music.youtube.com')
     await route.fulfill({status:200,contentType:'text/html',body:fixture})
    else await route.abort()
   })
   return context
  }
 })
 try{
  const state=await player.run('start_playback',{id:'abcdefghijk'})
  assert.equal(state.title,'Synthetic test track')
  assert.equal(state.playing,true)
  assert.equal(state.background,true)
  assert.equal((await player.run('pause_playback')).playing,false)
  assert.equal((await player.run('resume_playback')).playing,true)
  assert.equal((await player.run('set_volume',{percent:45})).volume,45)
  assert.equal((await player.run('seek_to_position',{seconds:30})).seconds,30)
  assert.equal((await player.run('open_player')).background,false)
  assert.equal((await player.run('hide_player')).background,true)
  assert.equal((await player.run('close_player')).open,false)
  assert.equal((await player.run('connection_status')).open,false)
  console.log('PASS actual Player open/fixture playback/pause/resume/volume/seek/show/hide/close: '+name)
 }finally{
  if(player.ctx)await player.run('close_player',{}).catch(()=>{})
  else if(context)await context.close().catch(()=>{})
  if(root.startsWith(os.tmpdir()+path.sep)&&path.basename(root).startsWith('music-player-test-'))fs.rmSync(root,{recursive:true,force:true,maxRetries:3,retryDelay:200})
 }
}