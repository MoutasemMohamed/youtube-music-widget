import {tmpdir} from 'node:os'
import {attachDiagnostics} from '../plugins/youtube-music/diagnostics.mjs'
import {EventEmitter} from 'node:events'
import {mkdtempSync,readFileSync,writeFileSync,existsSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {strict as assert} from 'node:assert'
import {setTimeout as delay} from 'node:timers/promises'

const scratch=mkdtempSync(join(tmpdir(),'music-test-'))
const dir=scratch,marker=join(dir,'diagnostics-until.txt'),log=join(dir,'playback.jsonl')
let closed=false
const p=Object.assign(new EventEmitter(),{
 isClosed:()=>closed,url:()=> 'https://music.youtube.com/watch?v=private',
 evaluate:async (fn,a)=>a.stop?undefined:{position:59.978,bufferEnd:60,paused:false,error:2,hidden:true,readyState:2,networkState:2,ad:false,title:'private',events:[{type:'waiting',pos:59.989},{type:'private',pos:1}]}
})
for(const invalid of [null,'no',new Date(Date.now()-999).toISOString(),new Date(Date.now()+90_000_000).toISOString(),'2099-02-30T00:00:00Z']){
 if(invalid)writeFileSync(marker,invalid)
 attachDiagnostics(p,dir)()
 assert.equal(p.eventNames().length,0)
 assert(!existsSync(log))
}
const enable=ms=>writeFileSync(marker,new Date(Date.now()+ms).toISOString())
enable(10_000)
const stop=attachDiagnostics(p,dir)
await delay(5)
const req={url:()=> 'https://x.googlevideo.com/videoplayback?private',resourceType:()=> 'fetch',failure:()=>({errorText:'net::ERR_BLOCKED_BY_CLIENT'})}
p.emit('request',req);p.emit('response',{request:()=>req,status:()=>403});p.emit('requestfailed',req)
req.sizes=async()=>({responseBodySize:1234,private:'private'})
p.emit('request',req);p.emit('response',{request:()=>req,status:()=>206});p.emit('requestfinished',req)
await delay(5)
p.emit('request',req);req.failure=()=>({errorText:'private'});p.emit('requestfailed',req)
req.sizes=async()=>{throw Error('private')}
p.emit('request',req);p.emit('requestfinished',req)
await delay(5)
closed=true;p.emit('close');stop()
assert.equal(p.eventNames().length,0)
const raw=readFileSync(log,'utf8')
assert(!/private|https|googlevideo|youtube/.test(raw))
const rows=raw.trim().split('\n').map(JSON.parse)
assert.equal(rows[1].position,59.98)
assert.equal(rows[1].changes[0].type,'waiting')
assert(rows.some(r=>r.status===403&&r.failure==='BLOCKED_BY_CLIENT'))
assert(rows.some(r=>r.status===206&&r.elapsedMs>=0))
assert.deepEqual(rows.filter(r=>r.requestId===2).map(r=>r.event),['request','response','requestfinished'])
assert(rows.some(r=>r.requestId===2&&r.responseBytes===1234))
assert(rows.some(r=>r.requestId===4&&r.responseBytes===null))
assert(rows.some(r=>r.failure==='OTHER'))
closed=false;enable(90);attachDiagnostics(p,dir);await delay(140)
assert.equal(p.eventNames().length,0)
const size=statSync(log).size
p.emit('request',req);assert.equal(statSync(log).size,size)
enable(10000);attachDiagnostics(p,dir);writeFileSync(marker,'stopped');p.emit('request',req)
assert.equal(p.eventNames().length,0)
enable(10000);writeFileSync(log,' '.repeat(999990));attachDiagnostics(p,dir)
assert.equal(statSync(log).size,999990);assert.equal(p.eventNames().length,0)
console.log('PASS opt-in, event whitelist, redaction, request IDs, response sizes, HTTP status, timing, failure classification, close, expiry, opt-out and size cap')
