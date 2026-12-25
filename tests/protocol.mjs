import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

const scratch=mkdtempSync(join(tmpdir(),'music-test-'))
const server=fileURLToPath(new URL('../plugins/youtube-music/server.mjs',import.meta.url))
const p=spawn(process.execPath,[server],{env:{...process.env,LOCALAPPDATA:scratch},stdio:['pipe','pipe','inherit'],windowsHide:true})
let i=0;const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
async function rpc(method,params={}){
 p.stdin.write(JSON.stringify({jsonrpc:'2.0',method,id:++i,params})+'\n')
 let r=JSON.parse((await lines.next()).value);assert.equal(r.id,i);assert(!r.error,JSON.stringify(r.error));return r.result
}
const call=(name,args={})=>rpc('tools/call',{name,arguments:args})
try{
console.log(await rpc('initialize',{protocolVersion:'2025-06-18'}))
const {tools}=await rpc('tools/list');console.log(tools.length,'tools');assert.equal(new Set(tools.map(t=>t.name)).size,tools.length)
assert.equal((await call('set_volume',{percent:101})).isError,true)
assert.equal((await call('start_playback',{id:'https://example.org'})).isError,true)
assert.equal((await call('connection_status')).structuredContent.open,false)
const res=await rpc('resources/read',{uri:'ui://youtube-music/player.html'});assert(res.contents[0].text.includes('Play or pause'))
const ids=['aaaaaaaaaaa','bbbbbbbbbbb']
const saved=await call('save_mix',{name:'Testing',ids,replace:true});assert(!saved.isError,JSON.stringify(saved))
assert.equal((await call('save_mix',{name:'Testing',ids})).isError,true)
assert.deepEqual((await call('get_mix',{name:'Testing'})).structuredContent.tracks.map(t=>t.id),ids)
console.log('PASS: stdio, widget resource, validation, local player IPC, mix save and read')
}finally{p.stdin.end()}
