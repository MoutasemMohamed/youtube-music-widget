export async function savePlaylist(page,{playlist,create=false,verify=async()=>{}}){
 if(typeof playlist!=='string'||!playlist.trim())throw Error('Enter a playlist name.')
 const prepared=await page.evaluateHandle(async({playlist,create})=>{
  if(location.origin!=='https://music.youtube.com')throw Error('Return to YouTube Music and check sign-in.')
  const normalize=s=>(s||'').replace(/[\u200e\u200f\u061c]/g,'').trim().replace(/\s+/g,' ')
  const text=el=>normalize(el?.innerText||el?.textContent)
  const visible=el=>el.getClientRects().length&&!el.closest('[hidden],[inert],[aria-hidden="true"]')&&
   getComputedStyle(el).visibility!=='hidden'
  const all=(root,selector)=>Array.from(root.querySelectorAll(selector)).filter(visible)
  // Prefer the innermost control when Polymer wrappers repeat the same label.
  const inner=items=>items.filter(el=>!items.some(child=>child!==el&&el.contains(child)))
  function one(items,reason){
   const candidates=inner(items)
   if(candidates.length>1)throw Error(reason)
   return candidates[0]
  }
  const buttons='button,[role="button"],tp-yt-paper-button,yt-button-renderer,ytmusic-button-renderer,yt-button-shape'
  const labeled=(root,pattern)=>one(all(root,buttons).filter(b=>pattern.test(text(b))||
   pattern.test(normalize(b.getAttribute('aria-label')))),'Multiple matching playlist buttons. Choose one in the player.')
  const enabled=el=>el&&!el.disabled&&!el.closest('[disabled],[aria-disabled="true"]')
  const delay=()=>new Promise(resolve=>setTimeout(resolve,100))
  const deadline=Date.now()+9000
  async function wait(read,error){
   while(Date.now()<deadline){
    const value=read()
    if(value)return value
    await delay()
   }
   throw Error(error)
  }
  const playlistRows='ytmusic-playlist-add-to-option-renderer,ytmusic-playlist-add-to-option,ytmusic-playlist-add-to-item-renderer,ytmusic-playlist-add-to-option-view-model,ytd-playlist-add-to-option-renderer'
  const rows=playlistRows+',[role="option"],[role="menuitemcheckbox"]'
  const addDialog='ytmusic-add-to-playlist-renderer,ytmusic-add-to-playlist-dialog,ytmusic-playlist-add-to-renderer'
  const newLabel=/^(new playlist|create new playlist|create playlist|قائمة تشغيل جديدة|إنشاء قائمة تشغيل(?: جديدة)?)$/i
  const name=normalize(playlist)
  const list=()=>one(all(document,addDialog),'Multiple save dialogs are open.')||
   one(all(document,'[role="dialog"],tp-yt-paper-dialog,dialog').filter(d=>
    all(d,playlistRows).length||labeled(d,newLabel)||
    /save to playlist|add to playlist|حفظ في قائمة تشغيل|إضافة إلى قائمة تشغيل/i.test(text(d))),'Multiple save dialogs are open.')
  const notice=()=>text(all(document,'ytmusic-notification-action-renderer,ytmusic-toast,tp-yt-paper-toast,yt-notification-action-renderer').at(-1))
  const result=notice=>({notice,confirmation:notice||'Not verified. Check the playlist before retrying.'})
  const checked=el=>el.checked===true||el.selected===true||
   ['checked','selected','aria-checked','aria-selected','aria-pressed'].some(k=>
    el.hasAttribute(k)&&el.getAttribute(k)!=='false')
  const exact=()=>{
    const root=list()
    if(!root||root.getAttribute('aria-busy')==='true')return
    const options=all(root,rows)
    const entries=options.length?options:all(root,'[role="checkbox"],tp-yt-paper-checkbox,ytmusic-responsive-list-item-renderer')
    return one(entries.filter(row=>{
     const title=all(row,'#title,.title,.playlist-title,[slot="title"]')[0]||all(row,'#label')[0]
     return (title?text(title):normalize(row.innerText?.split('\n')[0])||normalize(row.getAttribute('aria-label')))===name
    }),'Multiple playlists have that name. Choose one in the player.')
  }
  let commit
  if(!create){
   let last
   const row=await wait(()=>{
    const current=exact()
    if(current&&current===last)return current
    last=current
   },'No exact playlist match. Check the name and sign-in in YouTube Music.')
   commit=()=>{
    if(exact()!==row)throw Error('Playlist selection changed. Nothing added.')
    const checkbox='input[type="checkbox"],[role="checkbox"],tp-yt-paper-checkbox,yt-checkbox-renderer'
    if([row,...row.querySelectorAll(checkbox)].some(checked))return result('Already in this playlist.')
    const box=one(all(row,checkbox),'Ambiguous playlist state. Check the playlist in the player.')
    if(!enabled(row)||box&&!enabled(box))throw Error('This playlist cannot be edited.')
    const target=box||row
    target.click()
   }
  }else{
   let previous
   const start=await wait(()=>{
    const root=list()
    if(!root||root.getAttribute('aria-busy')==='true'||all(root,'[aria-busy="true"],tp-yt-paper-spinner-lite[active]').length){
     previous=null
     return
    }
    const button=labeled(root,newLabel)
    if(enabled(button)&&previous===button)return button
    previous=button
   },'New playlist is unavailable. Check sign-in in YouTube Music.')
   if(exact())throw Error('A playlist with this name already exists. Choose Add song or another name.')
   start.click()
   const createLabel=/^(create|إنشاء)$/i
   const form=()=>one(all(document,'ytmusic-playlist-form,ytmusic-playlist-form-renderer,ytmusic-create-playlist-dialog,[role="dialog"],tp-yt-paper-dialog,dialog')
    .filter(el=>(el.tagName.startsWith('YTMUSIC-')||/playlist|قائمة تشغيل/i.test(text(el)))&&
     all(el,'input,textarea').length&&labeled(el,createLabel)),'Multiple playlist forms are open.')
   const title=el=>{
    const fields=all(el,'input:not([type]),input[type="text"],textarea')
    return one(fields.filter(f=>/title|name|العنوان|الاسم|اسم قائمة التشغيل/i.test(
     [f.id,f.name,f.placeholder,f.getAttribute('aria-label')].join(' '))),'Multiple playlist title fields.')||
     one(fields.filter(f=>f.tagName==='INPUT'),'Multiple playlist title fields.')||
     one(fields,'Cannot identify the playlist title field.')
   }
   const field=await wait(()=>{const f=form();return f&&title(f)},'Playlist title field unavailable.')
   const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value')?.set
   if(setter)setter.call(field,playlist)
   else field.value=playlist
   for(const type of ['input','change'])field.dispatchEvent(new Event(type,{bubbles:true,composed:true}))
   const privateLabel=/^(private|خاص|خاصة)$/i
   const privacyLabel=/^(private|public|unlisted|خاص|خاصة|عام|عامة|غير مدرج|غير مدرجة)$/i
   const privacy=f=>one(all(f,'select,[role="combobox"],[aria-haspopup="listbox"],tp-yt-paper-dropdown-menu,ytmusic-dropdown-renderer,#privacy,#privacy-dropdown')
    .filter(el=>/privacy|الخصوصية/i.test([el.id,el.name,el.getAttribute('aria-label')].join(' '))||
     privacyLabel.test(text(el))||el.tagName==='SELECT'&&Array.from(el.options).some(o=>privateLabel.test(text(o)))),'Ambiguous privacy setting. Nothing created.')
   const isPrivate=el=>{
    if(!el)return false
    if(el.tagName==='SELECT')return privateLabel.test(text(el.selectedOptions[0]))
    if(el.getAttribute('aria-expanded')==='true')return false
    const chosen=one(all(el,'[aria-selected="true"],[selected]:not([selected="false"]),#selected-value,.selected-value')
     .filter(option=>privacyLabel.test(text(option))),'Conflicting privacy settings. Nothing created.')
    return privateLabel.test(text(chosen||el))
   }
   const privacyError='Cannot confirm Private visibility. Nothing created.'
   const control=await wait(()=>{const f=form();return f&&privacy(f)},privacyError)
   if(!isPrivate(control)){
    if(!enabled(control))throw Error(privacyError)
    if(control.tagName==='SELECT'){
     const choices=Array.from(control.options).filter(o=>privateLabel.test(text(o))&&!o.disabled)
     if(choices.length!==1)throw Error(privacyError)
     control.selectedIndex=choices[0].index
     for(const type of ['input','change'])control.dispatchEvent(new Event(type,{bubbles:true}))
    }else{
     if(control.getAttribute('aria-expanded')!=='true')control.click()
     const option=await wait(()=>{
      const linked=document.getElementById(control.getAttribute('aria-controls')||'')
      const root=linked||form()
      if(!root)return
      return one(all(root,'[role="option"],[role="menuitem"],tp-yt-paper-item,ytmusic-dropdown-item-renderer')
       .filter(o=>enabled(o)&&privateLabel.test(text(o))),privacyError)
     },privacyError)
     option.click()
    }
   }
   // Re-read after the form re-renders. A Private entry somewhere in a
   // menu is not proof that the current selection is Private.
   await delay()
   const ready=()=>{
    const f=form()
    if(!f||title(f)?.value!==playlist||!isPrivate(privacy(f)))return
    const button=labeled(f,createLabel)
    if(enabled(button))return button
   }
   const submit=await wait(ready,privacyError)
   commit=()=>{
    if(ready()!==submit)throw Error(privacyError)
    submit.click()
   }
  }
  return async()=>{
   if(location.origin!=='https://music.youtube.com')throw Error('Return to YouTube Music first.')
   const oldNotice=notice()
   const existing=commit()
   if(existing)return existing
   // Only observe after submission. Never repeat a write on uncertain feedback.
   for(let n=0;n<20;n++){
    const message=notice()
    if(message&&message!==oldNotice)return result(message)
    await delay()
   }
   return result('')
  }
 },{playlist,create})
 try{
  await verify()
  return await prepared.evaluate(commit=>commit())
 }finally{await prepared.dispose().catch(()=>{})}
}
