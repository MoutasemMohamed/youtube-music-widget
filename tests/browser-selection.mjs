import assert from 'node:assert/strict'
import path from 'node:path'
import {chooseBrowser} from '../plugins/youtube-music/browser.mjs'
const env={ProgramFiles:'C:\\Program Files','ProgramFiles(x86)':'C:\\Program Files (x86)',LOCALAPPDATA:'C:\\Users\\Example\\AppData\\Local'}
const edge=path.win32.join(env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe')
const chrome=path.win32.join(env.ProgramFiles,'Google/Chrome/Application/chrome.exe')
const brave=path.win32.join(env.LOCALAPPDATA,'BraveSoftware/Brave-Browser/Application/brave.exe')
const select=(progId,installed,appPath=()=>'' )=>chooseBrowser({progId,env,exists:p=>installed.includes(p),appPath})
for(const [id,selected] of [['MSEdgeHTM','edge'],['ChromeHTML','chrome'],['BraveHTML','brave'],['FirefoxURL-123','edge'],['','edge'],['Unknown','edge']]){
 assert.equal(select(id,[edge,chrome,brave]).id,selected)
}
assert.equal(select('ChromeHTML',[edge,brave]).id,'edge')
assert.equal(select('FirefoxURL-123',[chrome,brave]).id,'chrome')
assert.equal(select('FirefoxURL-123',[brave]).id,'brave')
assert.equal(select('BraveHTML',[brave]).profileDirectory,'Brave')
assert.equal(select('MSEdgeHTM',[edge]).profileDirectory,'Edge')
assert.equal(select('ChromeHTML',[chrome]).profileDirectory,'Chrome')
assert.equal(select('ChromeHTML.abc',[chrome]).id,'chrome')
const custom='D:\\Browser\\chrome.exe'
assert.equal(select('ChromeHTML',[custom],exe=>exe==='chrome.exe'?custom:'').executable,custom)
const invalid='D:\\Browser\\unknown.exe'
assert.equal(select('ChromeHTML',[invalid,edge],()=>invalid).id,'edge')
assert.throws(()=>select('FirefoxURL-123',[]),/Install Microsoft Edge, Google Chrome or Brave/)
console.log('PASS 16 browser preference, fallback, path and profile cases')