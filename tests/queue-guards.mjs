import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {Player} from '../plugins/youtube-music/player.mjs'

const scratch=mkdtempSync(join(tmpdir(),'music-test-'))
for(const change of ['current','became-current','changed-artist','last-current','last-artist','ok']){
 const p=new Player(scratch,true)
 let clicks=0,reads=0
 const initial={index:0,title:'Song',artist:'Artist',selected:change==='current'}
 p.ctx={};p.open=async()=>{}
 p.queue=async()=>++reads===1?[initial]:clicks?[]:[{...initial,artist:change==='changed-artist'?'Replacement':'Artist',selected:change==='became-current'}]
 const choice={waitFor:async()=>{},click:async()=>{clicks++}}
 const row={innerText:async()=>'Song\nArtist\n3:00',waitFor:async()=>{},locator:()=>({first:()=>({count:async()=>0})}),click:async()=>{},
 evaluate:async(f,a)=>f({innerText:change==='last-artist'?'Song\nReplacement\n3:00':'Song\nArtist\n3:00',hasAttribute:()=>change==='last-current'},a)}
 p.page={url:()=> 'https://music.youtube.com/',locator:()=>({nth:()=>row}),keyboard:{press:async()=>{}},getByText:()=>({filter:()=>({first:()=>choice})})}
 const op=p.run('remove_from_queue',{index:0,title:'Song'})
 if(change==='ok')await op
 else await assert.rejects(op,/current song|Queue changed/)
 assert.equal(clicks,change==='ok'?1:0)
}
console.log('PASS six queue removal scenarios')
