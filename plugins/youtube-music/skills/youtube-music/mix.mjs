import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

function clean(s) {
  if (typeof s !== 'string' || !s.trim()) throw Error('Expected non-empty text')
  return s.trim()
}
const escape = s => clean(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')

export function render({title,tracks}) {
  if (!Array.isArray(tracks) || !tracks.length) throw Error('Add at least one track')
  const seen = new Set()
  const rows = []
  for (const track of tracks) {
    const artist = clean(track.artist), song = clean(track.title)
    const link = new URL('https://music.youtube.com/search')
    if (track.url) {
      const source = new URL(clean(track.url))
      const id = source.searchParams.get('v')
      if (source.origin !== link.origin || source.pathname !== '/watch' || !id || !/^[\w-]{11}$/.test(id)) throw Error('Invalid YouTube Music track URL')
      link.pathname = '/watch'
      link.searchParams.set('v',id)
    } else link.searchParams.set('q',artist+' '+song)
    if (seen.has(link.href)) continue
    seen.add(link.href)
    rows.push(`<li><a href="${escape(link.href)}" target="_blank" rel="noopener noreferrer"><small>${String(rows.length+1).padStart(2,'0')}</small><span><strong>${escape(song)}</strong><br>${escape(artist)}</span><b>${track.url?'Open ↗':'Search ↗'}</b></a></li>`)
  }
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><style>
body{margin:0 auto;max-width:680px;padding:9vh 6vw;background:#141219;color:#fff;font:16px/1.5 system-ui;overflow-wrap:anywhere}
header{border-left:5px solid #ff5475;padding-left:20px}h1{font-size:clamp(32px,7vw,60px);line-height:1.1;margin:12px 0}
small,b{color:#ff879e;font-size:14px}ol{padding:0;list-style:none;margin-top:36px}
a{display:grid;grid-template-columns:auto 1fr auto;gap:18px;align-items:center;color:#c5bfcb;text-decoration:none;padding:16px 8px;border-top:1px solid #38343e}
strong{color:white;font-size:18px}a:hover,a:focus{background:#302630}
</style><header><small>YOUTUBE MUSIC / LOCAL MIX</small><h1>${escape(title)}</h1>${rows.length} ${rows.length===1?'track':'tracks'}</header><ol>${rows.join('')}</ol></html>`
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input,output] = process.argv.slice(2)
  const data = JSON.parse(readFileSync(input,'utf8').replace(/^\uFEFF/,''))
  writeFileSync(output,render(data),{flag:'wx'})
}
