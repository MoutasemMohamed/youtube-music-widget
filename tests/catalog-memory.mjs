import assert from 'node:assert/strict'
import {Player} from '../plugins/youtube-music/player.mjs'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const p=new Player(mkdtempSync(join(tmpdir(),'music-catalog-')),true)
let created=0,closed=0
p.page={isClosed:()=>false,url:()=>'https://music.youtube.com/'}
p.ctx={newPage:async()=>{
 created++
 let gone=false
 return {isClosed:()=>gone,close:async()=>{gone=true;closed++}}
}}
p.library=async()=>{assert(!p.catalog.isClosed());return ['offline']}
p.state=async()=>({playing:true})
p.visible=false
await p.run('get_library')
assert.equal(closed,1)
await p.run('get_playback_state')
await p.run('set_sleep_timer',{minutes:1})
await p.run('clear_sleep_timer')
assert.equal(created,1)
p.library=async()=>{throw Error('mock error')}
await assert.rejects(p.run('get_history'),/mock error/)
assert.equal(closed,2)
p.visible=true
await assert.rejects(p.run('get_history'),/mock error/)
assert.equal(created,3)
assert.equal(closed,3)
console.log('PASS temporary library cleanup in both window modes, controls do not reopen it')
