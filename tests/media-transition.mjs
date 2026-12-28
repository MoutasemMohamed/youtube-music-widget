import assert from 'node:assert/strict'
import {Player,installVolumeFallback} from '../plugins/youtube-music/player.mjs'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const player=new Player(mkdtempSync(join(tmpdir(),'widget-media-')),true)
const original='aaaaaaaaaaa',next='bbbbbbbbbbb'
globalThis.location={origin:'https://music.youtube.com',href:'https://music.youtube.com/watch?v='+original}
globalThis.window=globalThis
window.top=window
const saved=new Map(),listeners={}
globalThis.sessionStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)}
const media=()=>({volume:1,muted:false,duration:180,currentTime:178,readyState:4,paused:false,buffered:{length:0}})
const preview=media()
let main=media(),id=original
const movie={getVideoData:()=>({video_id:id}),setVolume(n){this.level=n},mute(){this.silent=true},unMute(){this.silent=false}}
const bar={innerText:'',querySelector:s=>s==='.title'?{textContent:'Fixture'}:null}
globalThis.document={
 addEventListener:(name,fn)=>listeners[name]=fn,
 querySelector:s=>({'#movie_player':movie,'#movie_player video.html5-main-video':main,
 'video':preview,'ytmusic-player-bar,ytmusic-miniplayer':bar})[s]??null
}
installVolumeFallback()
player.ctx={}
player.page={isClosed:()=>false,url:()=>location.href,evaluate:async(fn,args)=>fn(args)}
const volume=percent=>player.run('set_volume',{percent})
assert.equal((await volume(42)).volume,42)
assert.equal(movie.level,42)
assert.equal(preview.volume,1)
assert.equal((await player.run('seek_to_position',{seconds:174})).seconds,174)
assert.equal(preview.currentTime,178)
location.href=location.origin+'/watch?v='+next
const pending=await player.state()
assert(pending.transitioning&&!pending.videoAvailable)
assert.deepEqual([pending.seconds,pending.duration,pending.volume],[0,0,null])
id=next
const replace=()=>{
 main={...media(),duration:210,currentTime:0}
 listeners.loadedmetadata({target:main})
}
replace()
assert.equal((await player.state()).volume,42)
assert.equal((await player.state()).duration,210)
listeners.pointerup({isTrusted:true})
main.volume=.28
listeners.volumechange({target:main})
replace()
assert.equal(main.volume,.28)
assert((await volume(0)).muted&&movie.silent)
replace()
assert(main.muted&&main.volume===0)
assert.equal((await volume(31)).muted,false)
assert.equal(movie.silent,false)
delete movie.setVolume
await volume(19)
replace()
assert.equal(main.volume,.19)
// An unavailable format is delivered to the widget as an ordinary Song
// snapshot, even if the next poll still advertises the rejected offer.
player.page.evaluate=async()=>({unavailable:true,videoAvailable:false})
const snapshot={id:next,playing:true,seconds:12,videoAvailable:true}
player.state=async()=>({...snapshot})
const chooseVideo=()=>player.run('widget_video_mode',{mode:'video',id:next})
assert.deepEqual(await chooseVideo(),{...snapshot,videoAvailable:false})
snapshot.id=original
assert.deepEqual(await chooseVideo(),snapshot)
player.page.evaluate=async()=>{throw Error('Could not confirm return to Song')}
await assert.rejects(chooseVideo(),/Could not confirm return to Song/)
console.log('PASS quiet Song fallback, newer track protection and genuine rollback failure')
console.log('PASS active player targeting, stale time reset, replacement volume, external changes, mute and fallback')
