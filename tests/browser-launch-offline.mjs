import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {launch} from '../plugins/youtube-music/catalog.mjs'
const run=promisify(execFile)
const helper=fileURLToPath(new URL('../plugins/youtube-music/MusicWindow.exe',import.meta.url))
const executables=process.argv.slice(2)
assert(executables.length,'Pass installed browser executable paths to test.')
for(const executable of executables){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'music-browser-test-'))
 let ctx
 try{
  ctx=await launch(profile,true,false,{executable})
  await ctx.route('**/*',route=>route.abort())
  const session=await ctx.browser().newBrowserCDPSession()
  const proc=await session.send('SystemInfo.getProcessInfo')
  await session.detach()
  const pid=proc.processInfo.find(p=>p.type==='browser')?.id
  assert(pid>0)
  const page=ctx.pages()[0]||await ctx.newPage()
  await page.setContent('<button id="play">Play</button><span id="state">Paused</span><script>document.querySelector("#play").onclick=()=>document.querySelector("#state").textContent="Playing";</script>')
  await page.locator('#play').click()
  assert.equal(await page.locator('#state').textContent(),'Playing')
  const mode=async(action)=>Number((await run(helper,[String(pid),action],{windowsHide:true,timeout:5000})).stdout.trim())
  assert.equal(await mode('hide'),0)
  assert.equal(await mode('check'),0)
  assert((await mode('show'))>0)
  assert((await mode('check'))>0)
  assert.equal(await mode('hide'),0)
  await assert.rejects(run(helper,[String(process.pid),'hide'],{windowsHide:true,timeout:5000}),e=>e.code===3)
  console.log('PASS dedicated profile, DOM controls, browser PID, hide/show and unrelated-process guard: '+path.basename(executable))
 }finally{
  if(ctx)await ctx.close()
  if(profile.startsWith(os.tmpdir()+path.sep)&&path.basename(profile).startsWith('music-browser-test-'))fs.rmSync(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200})
 }
}