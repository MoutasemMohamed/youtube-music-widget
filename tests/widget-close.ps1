param([string]$ScratchRoot=[IO.Path]::GetTempPath())
$ErrorActionPreference='Stop'
$dest=Join-Path $ScratchRoot ('widget-close-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$dest/YouTubeMusic-v2" | Out-Null
$src=Join-Path $PSScriptRoot '../widget'
foreach($file in 'Widget.xaml','Build.ps1','music.ico'){Copy-Item (Join-Path $src $file) $dest}
$code=Get-Content "$src/Widget.cs" -Raw -Encoding UTF8
$code=$code.Replace('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalMusic"','root')
$code=$code.Substring(0,$code.IndexOf(' [STAThread]static void Main'))+@"
 [STAThread]static void Main(){
  var app=new Application{ShutdownMode=ShutdownMode.OnExplicitShutdown};
  var mini=new Widget();
  mini.w.Opacity=0;mini.w.ShowInTaskbar=false;mini.w.ShowActivated=false;
  bool didClose=false;
  mini.w.Closed+=(s,e)=>didClose=true;
  Action<bool,string> check=(ok,label)=>{if(!ok)throw new Exception(label);};
  mini.w.Dispatcher.BeginInvoke((Action)(async ()=>{
   try{
    mini.w.Show();
    for(int n=0;n<2;n++){
     mini.w.Close();
     for(int i=0;i<100&&mini.closed;i++)await Task.Delay(30);
     check(!mini.closed&&!didClose&&mini.w.IsEnabled&&mini.w.IsVisible&&mini.timer.IsEnabled,"widget must stay open and enabled after failure");
     check(mini.L("Status").Text.Contains("click X to retry")&&Convert.ToString(mini.L("Status").ToolTip).Contains("Click X to retry"),"actionable retry note");
    }
    mini.w.Close();
    for(int i=0;i<100&&!didClose;i++)await Task.Delay(30);
    check(didClose&&mini.closed&&mini.allowClose&&!mini.timer.IsEnabled,"confirmed shutdown must close widget");
    File.WriteAllText(Path.Combine(root,"result.txt"),"PASS real WPF close: pipe failure and malformed confirmation keep widget retryable; explicit open:false permits exit");
   }catch(Exception e){File.WriteAllText(Path.Combine(root,"result.txt"),e.ToString());Environment.ExitCode=1;}
   finally{mini.allowClose=true;app.Shutdown();}
  }));
  app.Run();
 }
}
"@
Set-Content "$dest/Widget.cs" $code -Encoding utf8BOM
& "$dest/Build.ps1"
@'
import net from 'node:net'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
const id=randomUUID()
let tries=0
const server=net.createServer(s=>s.once('data',buf=>{
 const {name}=JSON.parse(buf)
 if(name==='get_playback_state')s.end(JSON.stringify({value:{background:true,playing:false}})+'\n')
 else if(name==='close_player'){
  tries++
  if(tries===1)s.end(JSON.stringify({error:'mock close failed'})+'\n')
  else if(tries===2)s.end(JSON.stringify({value:{}})+'\n')
  else{
   fs.writeFileSync('closed.txt',String(tries))
   s.end(JSON.stringify({value:{open:false}})+'\n')
   server.close()
  }
 }else{s.end(JSON.stringify({error:'unexpected call'})+'\n')}
}))
server.listen('\\\\.\\pipe\\local-music-'+id,()=>fs.writeFileSync('YouTubeMusic-v2/player.json',JSON.stringify({id,widgetIdleClose:true})))
'@ | Set-Content "$dest/mock.mjs" -Encoding utf8
$p=Start-Process node.exe -WorkingDirectory $dest -ArgumentList 'mock.mjs' -WindowStyle Hidden -PassThru
try{
 for($i=0;$i -lt 50 -and !(Test-Path "$dest/YouTubeMusic-v2/player.json");$i++){Start-Sleep -Milliseconds 100}
 if(!(Test-Path "$dest/YouTubeMusic-v2/player.json")){throw 'Mock player failed to start'}
 $widget=Start-Process "$dest/MusicWidget.exe" -WindowStyle Hidden -PassThru
 if(!$widget.WaitForExit(15000)){$widget.Kill();throw 'Widget close test timed out'}
 Get-Content "$dest/result.txt"
 if($widget.ExitCode -or !(Test-Path "$dest/closed.txt") -or (Get-Content "$dest/closed.txt" -Raw) -ne '3'){throw 'Close test failed'}
}finally{if(!$p.HasExited){$p.Kill()}}
