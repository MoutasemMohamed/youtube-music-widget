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
  await player.page.evaluate(()=>{
   const main=document.querySelector('video')
   const movie=document.createElement('div')
   movie.id='movie_player'
   main.className='html5-main-video'
   movie.append(main)
   document.body.append(movie)
   document.body.prepend(document.createElement('video'))
   movie.getVideoData=()=>({video_id:'abcdefghijk'})
  })
  assert.equal((await player.state()).duration,120,'ignore inactive preview')
  assert.equal((await player.run('pause_playback')).playing,false)
  assert.equal((await player.run('resume_playback')).playing,true)
  assert.equal((await player.run('set_volume',{percent:45})).volume,45)
  assert.equal((await player.run('seek_to_position',{seconds:30})).seconds,30)
  await player.page.evaluate(()=>{
   history.replaceState(null,'','/watch?v=12345678901')
   document.querySelector('.title').textContent='Next fixture'
  })
  const changing=await player.state()
  assert.equal(changing.transitioning,true)
  assert.equal(changing.seconds,0)
  assert.equal(changing.duration,0)
  assert.equal(changing.volume,null)
  assert(!changing.videoAvailable)
  await player.page.evaluate(()=>{
   const movie=document.querySelector('#movie_player')
   movie.getVideoData=()=>({video_id:'12345678901'})
   const next=document.createElement('video')
   next.className='html5-main-video'
   Object.defineProperties(next,{duration:{value:80},readyState:{value:4}})
   movie.replaceChildren(next)
   next.dispatchEvent(new Event('loadedmetadata'))
  })
  const fresh=await player.state()
  assert.equal(fresh.duration,80)
  assert.equal(fresh.seconds,0)
  assert.equal(fresh.volume,45)
  await player.page.evaluate(()=>{
   const movie=document.querySelector('#movie_player')
   movie.setVolume=n=>{movie.lastVolume=n}
   movie.mute=()=>{movie.silent=true}
   movie.unMute=()=>{movie.silent=false}
  })
  assert.equal((await player.run('set_volume',{percent:0})).muted,true)
  assert.equal((await player.run('set_volume',{percent:34})).muted,false)
  assert.deepEqual(await player.page.evaluate(()=>{
   const m=document.querySelector('#movie_player')
   return [m.lastVolume,m.silent,document.querySelector('video').volume]
  }),[34,false,1])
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
