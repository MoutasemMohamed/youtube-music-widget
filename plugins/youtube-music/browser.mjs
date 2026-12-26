import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const defs={
 edge:{name:'Microsoft Edge',profileDirectory:'Edge',exe:'msedge.exe',relative:'Microsoft/Edge/Application/msedge.exe',id:/^MSEdgeHTM(?:\.|$)/i},
 chrome:{name:'Google Chrome',profileDirectory:'Chrome',exe:'chrome.exe',relative:'Google/Chrome/Application/chrome.exe',id:/^ChromeHTML(?:\.|$)/i},
 brave:{name:'Brave',profileDirectory:'Brave',exe:'brave.exe',relative:'BraveSoftware/Brave-Browser/Application/brave.exe',id:/^BraveHTML(?:\.|$)/i}
}
const fallback=['edge','chrome','brave']

function readRegistry(key,value){
 try{
  const reg=path.join(process.env.SystemRoot||'C:/Windows','System32','reg.exe')
  const text=execFileSync(reg,['query',key,value?'/v':'/ve',...(value?[value]:[])],{encoding:'utf8',windowsHide:true,timeout:2500,stdio:['ignore','pipe','ignore']})
  return text.match(/\sREG_(?:EXPAND_)?SZ\s+([^\r\n]+)/i)?.[1].trim()||''
 }catch{return ''}
}
function registeredPath(exe){
 for(const hive of ['HKCU','HKLM','HKLM\\SOFTWARE\\WOW6432Node']){
  const key=hive.includes('\\')?hive+'\\Microsoft\\Windows\\CurrentVersion\\App Paths\\'+exe:hive+'\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\'+exe
  const found=readRegistry(key)
  if(found)return found.replace(/^"|"$/g,'')
 }
 return ''
}
export function chooseBrowser({progId='',env=process.env,exists=fs.existsSync,appPath=()=>''}={}){
 const preferred=fallback.find(key=>defs[key].id.test(progId))
 const candidates=[...new Set([preferred,...fallback].filter(Boolean))]
 for(const id of candidates){
  const d=defs[id]
  const registered=appPath(d.exe)
  const roots=[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)'],env.LOCALAPPDATA].filter(Boolean)
  const paths=[registered,...roots.map(root=>path.win32.join(root,d.relative))]
  const executable=paths.find(p=>p&&path.win32.isAbsolute(p)&&path.win32.basename(p).toLowerCase()===d.exe&&exists(p))
  if(executable)return {id,name:d.name,executable,profileDirectory:d.profileDirectory}
 }
 throw Error('Install Microsoft Edge, Google Chrome or Brave to use the dedicated player.')
}
export function detectBrowser(){
 const progId=readRegistry('HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice','ProgId')
 return chooseBrowser({progId,appPath:registeredPath})
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)&&process.argv[2]==='--describe'){
 try{
  const browser=detectBrowser()
  console.log(JSON.stringify({...browser,profile:path.join(process.env.LOCALAPPDATA,'LocalMusic','YouTubeMusic-v2',browser.profileDirectory)}))
 }catch(e){console.error(e.message);process.exitCode=1}
}