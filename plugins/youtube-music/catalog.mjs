import fs from 'node:fs'
import path from 'node:path'
import {chromium} from './vendor/package/index.mjs'
export const origin='https://music.youtube.com'
export const delay=ms=>new Promise(r=>setTimeout(r,ms))
export function normalize(s){
 return s.normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/gu,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]/gu,'')
}
export function clean(s){
 let q=s.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/gu,'').trim()
 .replace(/^(?:(?:please\s+)?play|(?:لو سمحت\s+|من فضلك\s+)?[اأ]?شغل(?:وا|ي|لي| لي)?)[،,:\s]+(?:[أا]غني[ةه]\s+)?/i,'').trim()
 if(/^(?:غلي|شغللي|شغلي)?(?:للولا|الول[اي])حمو(?:جيه|جد|جه|جي)$/.test(normalize(q)))return 'الولا حمو جيه'
 if(!q)throw Error('Give a song or artist.')
 return q
}
export function distance(a,b){
 let row=Array.from({length:b.length+1},(_,i)=>i)
 for(let i=1;i<=a.length;i++){
  let last=row;row=[i]
  for(let j=1;j<=b.length;j++)row[j]=Math.min(last[j]+1,row[j-1]+1,last[j-1]+(a[i-1]!==b[j-1]))
 }
 return row[b.length]
}
export function rank(items,q){
 const key=normalize(q),parts=q.split(/\s+/).map(normalize).filter(w=>w.length>1)
 const alt=/\b(?:remix|live|karaoke|slowed|sped up|cover|reverb)\b|ريمكس|بطيء|مسرع/i
 return items.map((x,i)=>{
  const t=normalize(x.title),a=normalize(x.artist),both=t+a
  let score=10/(i+1)+parts.filter(w=>both.includes(w)).length*2
  if(t===key||both===key||a+t===key)score+=15
  if(key.length>=5&&distance(key,both.slice(0,250))<=2)score+=6
  if(alt.test(x.title)&&!alt.test(q))score-=16
  return {...x,score}
 }).sort((a,b)=>b.score-a.score).map(({score,...x})=>x)
}
function executable(){
 const exe=[process.env.PROGRAMFILES,process.env.LOCALAPPDATA,'C:/Program Files'].filter(Boolean).map(d=>path.join(d,'BraveSoftware/Brave-Browser/Application/brave.exe')).find(f=>fs.existsSync(f))
 if(!exe)throw Error('Brave is required for the dedicated player.')
 return exe
}
export async function launch(profile,test=false,visible=false){
 const ctx=await chromium.launchPersistentContext(profile,{executablePath:executable(),headless:false,timeout:30000,chromiumSandbox:true,viewport:null,
  ignoreDefaultArgs:['--enable-automation','--disable-extensions','--disable-component-update'],
  args:['--lang=en-US','--no-default-browser-check','--autoplay-policy=no-user-gesture-required',...(visible?[]:['--start-minimized']),...(test?['--mute-audio']:[])]})
 ctx.setDefaultTimeout(5500)
 return ctx
}
export async function tracks(page,limit=20,selector='ytmusic-responsive-list-item-renderer,ytmusic-two-row-item-renderer,ytmusic-card-shelf-renderer'){
 const rows=page.locator(selector)
 await rows.first().waitFor({state:'attached',timeout:11000}).catch(()=>{})
 return rows.evaluateAll((els,n)=>{
  const seen=new Set(),out=[]
  for(const el of els){
   if(!el.getClientRects().length)continue
   const a=el.querySelector('a[href*="watch?v="]'),v=a&&new URL(a.href).searchParams.get('v')
   if(!v||seen.has(v)||!/^[\w-]{11}$/.test(v))continue
   const title=el.querySelector('.title a, a.title, .title, #title')?.innerText?.trim()||a.innerText.trim()
   if(!title)continue
   seen.add(v)
   const artist=el.querySelector('a[href*="channel/"],a[href*="artist/"]')?.innerText?.trim()||''
   out.push({title,artist,id:v,url:'https://music.youtube.com/watch?v='+v,art:el.querySelector('img')?.src||'',detail:el.innerText.split('MORE FROM YOUTUBE')[0].trim().slice(0,150)})
   if(out.length>=n)break
  }
  return out
 },limit)
}
export async function search(page,query,n=8){
 const q=clean(query)
 await page.goto(origin+'/search?q='+encodeURIComponent(q),{waitUntil:'domcontentloaded',timeout:25000})
 await page.locator('ytmusic-search-page a[href*="watch?v="]').first().waitFor({state:'attached',timeout:12000}).catch(()=>{})
 const found=await tracks(page,30,'ytmusic-search-page ytmusic-card-shelf-renderer,ytmusic-search-page ytmusic-responsive-list-item-renderer')
 return {query:q,results:rank(found,q).slice(0,n),url:page.url()}
}



