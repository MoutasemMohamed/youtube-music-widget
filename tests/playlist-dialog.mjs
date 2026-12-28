import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {savePlaylist} from '../plugins/youtube-music/playlists.mjs'

// Simulate a delayed render and a separate, serialized Playwright commit.
// A virtual clock keeps timeout and stale-notice scenarios deterministic.
function fixture({arabic=false,create=false,dropdown=false,ignorePrivacy=false,silent=false,lateDuplicate=false}={}){
 let clock=0,disposed=false
 const events=[]
 function node(tag,innerText='',attrs={}){
  return {tagName:tag.toUpperCase(),innerText,attrs,children:[],getClientRects(){return this.hidden?[]:[{}]},
   getAttribute:k=>attrs[k]??null,hasAttribute:k=>k in attrs,closest:()=>null,
   contains(el){return this===el||this.children.some(child=>child.contains(el))},
   querySelectorAll(selector){
    const hits=[]
    for(const child of this.children){
     if(selector.split(',').some(s=>s===child.tagName.toLowerCase()||
       s==='input[type="text"]'&&child.tagName==='INPUT'&&child.attrs.type==='text'||
       s==='#'+child.id||s==='[role="'+child.attrs.role+'"]'))hits.push(child)
     hits.push(...child.querySelectorAll(selector))
    }
    return hits
   },
   dispatchEvent(){},click(){throw Error('unexpected click on '+tag)}
  }
 }
 const document=node('document')
 document.getElementById=()=>null
 const dialog=node('ytmusic-add-to-playlist-renderer')
 if(lateDuplicate)dialog.attrs['aria-busy']='true'
 const toast=node('ytmusic-toast','stale message')
 document.children=[toast]
 const name=arabic?'أغاني':'Road Trip'
 const row=node('ytmusic-playlist-add-to-option-renderer',name+'\nPrivate')
 const option=node('tp-yt-paper-checkbox')
 const label=node('span',name);label.id='title'
 row.children=[label,option]
 const start=node('button',arabic?'قائمة تشغيل جديدة':'New playlist')
 const submit=node('button',arabic?'إنشاء':'Create')
 const form=node('ytmusic-playlist-form')
 const input=node('input','',{type:'text'});input.id='title'
 const pub=arabic?'عام':'Public',priv=arabic?'خاص':'Private'
 const control=node(dropdown?'button':'select',pub,dropdown?{role:'combobox'}:{})
 control.id='privacy'
 control.options=[node('option',pub),node('option',priv)]
 control.options[1].index=1
 control.selectedOptions=[control.options[0]]
 Object.defineProperty(control,'selectedIndex',{set(index){
  events.push('private')
  if(!ignorePrivacy)control.selectedOptions=[control.options[index]]
 }})
 const item=node('div',priv,{role:'option'})
 control.click=()=>{events.push('dropdown');form.children.push(item)}
 item.click=()=>{events.push('private');if(!ignorePrivacy)control.innerText=priv}
 start.click=()=>{events.push('start');document.children=[form,toast]}
 submit.click=()=>{
  assert.equal(input.value,name)
  assert.equal(dropdown?control.innerText:control.selectedOptions[0].innerText,priv)
  events.push('create')
  if(!silent)toast.innerText='Created'
 }
 option.click=()=>{events.push('add');if(!silent)toast.innerText='Added'}
 dialog.children=create?[start]:[start,row]
 const page={async evaluateHandle(fn,args){
  const handler=runInNewContext('('+fn.toString()+')',{
   document,location:{origin:'https://music.youtube.com'},Event,
   Date:{now:()=>clock},getComputedStyle:()=>({visibility:'visible'}),
   setTimeout:callback=>{
    clock+=100
    if(clock===300)document.children.push(dialog)
    if(clock===700&&lateDuplicate){dialog.attrs['aria-busy']='false';dialog.children.push(row)}
    if(clock===500&&create)form.children=[input,control,submit]
    callback()
   }
  })
  const closure=await handler(args)
  return {evaluate:actual=>actual(closure),async dispose(){disposed=true}}
 }}
 const save=(verify,playlist=name)=>savePlaylist(page,{playlist,create,verify:async()=>{
  events.push('verify')
  if(verify)await verify()
 }})
 return {page,name,events,save,dialog,control,option,row,disposed:()=>disposed}
}
for(const arabic of [false,true]){
 const f=fixture({arabic})
 assert.equal((await f.save()).notice,'Added')
 assert.deepEqual(f.events,['verify','add'])
 assert(f.disposed())
 for(const dropdown of [false,true]){
  const p=fixture({arabic,create:true,dropdown})
  assert.equal((await p.save()).confirmation,'Created')
  assert.deepEqual(p.events,['start',...(dropdown?['dropdown']:[]),'private','verify','create'])
 }
}
const exists=fixture()
exists.option.attrs['aria-checked']='true'
exists.option.hidden=true
assert.match((await exists.save()).notice,/Already/)
assert.deepEqual(exists.events,['verify'])
const duplicate=fixture()
duplicate.dialog.children.push({...duplicate.row})
await assert.rejects(duplicate.save(),/Multiple playlists/)
assert.deepEqual(duplicate.events,[])
const missing=fixture()
await assert.rejects(missing.save(null,'Road'),/No exact/)
assert.deepEqual(missing.events,[])
const drift=fixture()
await assert.rejects(drift.save(()=>{drift.dialog.children=[]}),/changed/)
assert.deepEqual(drift.events,['verify'])
const stale=fixture({silent:true})
assert.match((await stale.save()).confirmation,/Not verified/)
assert.deepEqual(stale.events,['verify','add'])
const denied=fixture({create:true,ignorePrivacy:true})
await assert.rejects(denied.save(),/Private/)
assert.deepEqual(denied.events,['start','private'])
const collision=fixture({create:true})
collision.dialog.children.push(collision.row)
await assert.rejects(collision.save(),/already exists/)
assert.deepEqual(collision.events,[])
const late=fixture({create:true,lateDuplicate:true})
await assert.rejects(late.save(),/already exists/)
assert.deepEqual(late.events,[])
const toggled=fixture({create:true,dropdown:true})
await assert.rejects(toggled.save(()=>{toggled.control.innerText='Public'}),/Private/)
assert(!toggled.events.includes('create'))
for(const create of [true,false]){
 const f=fixture({create})
 await assert.rejects(f.save(()=>{throw Error('Track changed')}),/Track changed/)
 assert(f.disposed())
 assert(!f.events.some(e=>['add','create'].includes(e)))
}
console.log('PASS delayed playlist dialogs, English/Arabic add and private create, exact unique names, checked and duplicate guards, stale notices, privacy and track revalidation')

// Exercise the full widget command path through the actual dialog handler.
import {Player} from '../plugins/youtube-music/player.mjs'
import {validate} from '../plugins/youtube-music/tools.mjs'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const scratch=mkdtempSync(join(tmpdir(),'playlist-command-'))
const id='aaaaaaaaaaa'
async function command({create,current,problem,arabic=false}){
 const f=fixture({create,arabic}),player=new Player(scratch,true)
 const tool=create?'create_playlist':'add_playlist_item'
 const args={playlist:f.name,...(current?{id}:{query:'fixture'})}
 validate(tool,args)
 assert.throws(()=>validate(tool,{playlist:f.name}))
 assert.throws(()=>validate(tool,{playlist:f.name,query:'fixture',id}))
 const clicks=[]
 const leaf={
  first(){return this},filter(){return this},async count(){return 1},
  async click(){clicks.push('menu')},async waitFor(){},async hover(){},
  async getAttribute(){return '/watch?v='+(problem==='drift'?'bbbbbbbbbbb':id)}
 }
 const row={...leaf,locator:()=>leaf}
 const popup={getByText(re){
  assert(re.test(arabic?'حفظ في قائمة تشغيل':'Save to playlist'))
  return {...leaf,async click(){clicks.push('save')}}
 }}
 player.ctx={}
 player.page={...f.page,url:()=> 'https://music.youtube.com/',isClosed:()=>false,
  keyboard:{press:async()=>{}},locator(selector){
   if(selector.includes('ytmusic-add-to-playlist-renderer'))return {count:async()=>0}
   if(selector.includes('ytmusic-menu-popup-renderer'))return popup
   return row
  }}
 player.lookup=async()=>{
  assert(!current)
  if(problem==='timeout')throw Error('locator.fill: Timeout 5500ms exceeded.\nCall log: private internal detail')
  return {results:[{id,title:'Fixture'}]}
 }
 player.state=async()=>({title:'Fixture',id:problem==='changed'&&clicks.length===2?'bbbbbbbbbbb':id,
  signedIn:problem!=='signedOut',ad:problem==='ad'})
 if(problem){
  const expected={changed:/Current song changed/,drift:/search results changed/,ad:/Current song changed/,signedOut:/Sign in/,timeout:/stopped responding while searching for the song/}
  await assert.rejects(player.run(tool,args),expected[problem])
  assert(!f.events.some(e=>['create','add'].includes(e)))
  return
 }
 const result=await player.run(tool,args)
 assert.equal(result.track.id,id)
 assert.equal(result.notice,create?'Created':'Added')
 assert.deepEqual(clicks,['menu','save'])
 assert.equal(f.events.filter(e=>['create','add'].includes(e)).length,1)
}
for(const create of [true,false]){
 for(const current of [true,false])await command({create,current,arabic:current})
 for(const problem of ['changed','ad','signedOut','drift','timeout'])
  await command({create,problem,current:!['drift','timeout'].includes(problem)})
}
console.log('PASS playlist tool validation, current and searched songs, stale selection, sign-in, ads, timeout and single submission')
