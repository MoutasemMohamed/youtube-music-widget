import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Player} from '../plugins/youtube-music/player.mjs'
import assert from 'node:assert/strict'

const scratch=mkdtempSync(join(tmpdir(),'music-test-'))
const player=new Player(scratch,true)
globalThis.location={origin:'https://music.youtube.com',href:'https://music.youtube.com/'}
globalThis.getComputedStyle=node=>node
const element={getClientRects:()=>[1],visibility:'visible'}
const hidden={...element,visibility:'hidden'}
player.page={evaluate:async fn=>fn()}
for(const [avatar,prompt,expected] of [[null,null,null],[element,null,true],[null,element,false],[element,element,null],[hidden,null,null],[element,hidden,true],[hidden,element,false]]){
 const nav={querySelectorAll:selector=>[selector.includes('#avatar-btn')?avatar:prompt].filter(Boolean)}
 globalThis.document={querySelector:s=>s==='ytmusic-nav-bar'?nav:null}
 assert.equal((await player.state()).signedIn,expected)
}
globalThis.document={querySelector:()=>null}
assert.equal((await player.state()).signedIn,null)
console.log('PASS 8 offline account state cases')
const video={paused:false,seeking:false,currentTime:59.93,duration:223,readyState:2,
 buffered:{length:2,start:i=>[0,70][i],end:i=>[60,90][i]}}
globalThis.document={querySelector:s=>s==='video'?video:null}
const stalled=await player.state()
assert.equal(stalled.bufferEnd,60)
assert.equal(stalled.paused,false)
assert.equal(stalled.seeking,false)
video.currentTime=65
video.seeking=true
assert.equal((await player.state()).bufferEnd,null)
assert.equal((await player.state()).seeking,true)
video.currentTime=71
video.paused=true
assert.equal((await player.state()).bufferEnd,90)
assert.equal((await player.state()).paused,true)
console.log('PASS buffer ranges, gap, pause and seek')
