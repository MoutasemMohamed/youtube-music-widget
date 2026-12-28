const str={type:'string',minLength:1,maxLength:180}
const num=(minimum,maximum)=>({type:'integer',minimum,maximum})
const limit=num(1,40),index=num(0,79),id={type:'string',pattern:'^[a-zA-Z0-9_-]{11}$'}
export const tools=[]
function tool(name,description,properties={},required=Object.keys(properties),read=false){
 const t={name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:read,openWorldHint:true}}
 if(['now_playing','start_playback','search','recommend','get_library','get_history'].includes(name))t._meta={ui:{resourceUri:'ui://youtube-music/player.html'}}
 tools.push(t)
}
tool('connection_status','Check the dedicated player without opening it.',{},[],true)
tool('open_player','Show the dedicated music window without restarting playback.')
tool('hide_player','Hide the music window without pausing playback or cancelling a timer.')
tool('open_card','Show an interactive mini player in the dedicated window.')
tool('close_player','Close only the dedicated player window and stop its timer.')
tool('search','Search for tracks. Handles Arabic commands and alternate spellings.',{query:str,limit},['query'],true)
tool('start_playback','Play a search phrase or an exact ID from YouTube Music. An ad may play first.',{query:str,id},[])
tool('now_playing','Show an interactive now-playing card.',{},[],true)
tool('get_playback_state','Get playback status, title, artist, progress, volume and timer.',{},[],true)
for(const n of ['pause_playback','resume_playback','skip_to_next','skip_to_previous','toggle_shuffle','clear_sleep_timer'])tool(n,n.replaceAll('_',' ')+' in the dedicated player.')
tool('seek_to_position','Seek in seconds.',{seconds:num(0,86400)})
tool('set_volume','Change only the player volume.',{percent:num(0,100)})
tool('set_repeat','Set the playback repeat mode.',{mode:{type:'string',enum:['off','all','one']}})
tool('set_sleep_timer','Pause playback after this many minutes.',{minutes:num(1,1440)})
tool('get_queue','Read Up next including zero-based indexes.',{},[],true)
tool('add_to_queue','Add a song to Up next, optionally immediately after the current song.',{query:str,next:{type:'boolean'}},['query'])
tool('remove_from_queue','Remove one verified queue entry.',{index,title:str})
tool('play_queue_item','Play a verified queue entry.',{index,title:str})
tool('get_library','Read visible library songs only when requested.',{limit},[],true)
tool('get_history','Read visible history only on explicit request.',{limit},[],true)
tool('recommend','Find songs by artists in the visible library or supply a seed artist to avoid personal data.',{seed:str,limit},[],true)
tool('create_playlist','Create a private account playlist with a first song. Supply a query or the exact current track id. Verify the result.',{playlist:str,query:str,id},['playlist'])
tool('add_playlist_item','Save a song to an existing account playlist. Supply a query or the exact current track id. Verify the result.',{playlist:str,query:str,id},['playlist'])
tool('save_mix','Save an ordered list of track IDs locally. To reorder or remove, provide the complete revised list with replace true.',{name:str,ids:{type:'array',minItems:1,maxItems:200,items:id},replace:{type:'boolean'}},['name','ids'])
tool('list_mixes','List saved local mixes.',{},[],true)
tool('get_mix','Read a saved mix in order.',{name:str},['name'],true)
function check(v,s){
 if(s.type==='array')return Array.isArray(v)&&v.length>=s.minItems&&v.length<=s.maxItems&&v.every(x=>check(x,s.items))
 if(s.type==='integer')return Number.isInteger(v)&&v>=s.minimum&&v<=s.maximum
 if(s.type==='string')return typeof v==='string'&&!!v.trim()&&v.length<=(s.maxLength||180)&&(!s.pattern||new RegExp(s.pattern).test(v))&&(!s.enum||s.enum.includes(v))
 return typeof v===s.type
}
export function validate(name,args){
 const t=tools.find(t=>t.name===name)
 if(!t||!args||typeof args!=='object'||Array.isArray(args))throw Error('Unknown tool or invalid input')
 const {properties,required}=t.inputSchema
 for(const k of required)if(!Object.hasOwn(args,k))throw Error('Missing '+k)
 for(const [k,v] of Object.entries(args))if(!Object.hasOwn(properties,k)||!check(v,properties[k]))throw Error('Invalid '+k)
 if(['start_playback','create_playlist','add_playlist_item'].includes(name)&&!!args.id===!!args.query)throw Error('Supply either query or id.')
}

