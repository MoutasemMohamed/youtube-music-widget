$ErrorActionPreference='Stop'
$dest=Join-Path ([IO.Path]::GetTempPath()) ('widget-idle-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path "$dest/YouTubeMusic-v2" | Out-Null
$src=Join-Path $PSScriptRoot '../widget'
foreach($file in 'Widget.xaml','Build.ps1','music.ico'){Copy-Item (Join-Path $src $file) $dest}
$code=Get-Content "$src/Widget.cs" -Raw -Encoding UTF8
$code=$code.Replace('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalMusic"','root')
$code=$code.Replace('warning.Show();','warning.Opacity=0;warning.ShowInTaskbar=false;warning.Show();')
$code=$code.Substring(0,$code.IndexOf(' [STAThread]static void Main'))+@"
 [STAThread]static void Main(){
  var app=new Application{ShutdownMode=ShutdownMode.OnExplicitShutdown};
  var mini=new Widget();
  Action<bool,string> check=(ok,label)=>{if(!ok)throw new Exception(label);};
  mini.w.Dispatcher.BeginInvoke((Action)(async ()=>{
   try{
    var state=await mini.monitor.Call("get_playback_state");
    check(Yes(state,"background")&&!Yes(state,"playing"),"pipe status");
    Action<long> sample=now=>{mini.Display(state);mini.CheckIdle(state,now);};
    sample(0);sample(3599999);check(mini.warning==null,"too early");
    sample(3600000);check(mini.warning!=null&&mini.remaining.Text.EndsWith("5:00"),"warning");
    sample(3899999);check(mini.remaining.Text.EndsWith("0:01"),"grace");
    mini.keep.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    check(mini.warning==null&&mini.idleSince<0,"Continue");
    sample(3900000);sample(7499999);check(mini.warning==null,"renewed hour");
    sample(7500000);state["playing"]=true;sample(7800000);
    check(mini.warning==null&&!mini.busy,"playback cancels");
    state["playing"]=false;
    foreach(var field in new[]{"ad","seeking","sleepUntil","buffering"}){
     state[field]=true;sample(0);sample(3600000);check(mini.warning==null,field);state.Remove(field);
    }
    state["background"]=false;sample(0);sample(3600000);check(mini.warning==null,"visible");
    state["background"]=true;sample(0);sample(3600000);sample(3900000);
    for(int i=0;i<100&&mini.busy;i++)await Task.Delay(30);
    check(!mini.connected&&!mini.closed&&!mini.busy,"idle close");
    File.WriteAllText(Path.Combine(root,"result.txt"),"PASS real widget pipe, 60+5 boundaries, Continue, playback, ad, seeking, sleep, buffering and visible player guards");
   }catch(Exception e){File.WriteAllText(Path.Combine(root,"result.txt"),e.ToString());Environment.ExitCode=1;}
   finally{app.Shutdown();}
  }));
  app.Run();
 }
}
"@
Set-Content "$dest/Widget.cs" $code -Encoding utf8BOM
& "$dest/Build.ps1"
@"
import net from 'node:net'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
const id=randomUUID()
const server=net.createServer(s=>s.once('data',buf=>{
 const {name,args}=JSON.parse(buf)
 if(name==='get_playback_state')s.end(JSON.stringify({value:{background:true,playing:false}})+'\n')
 else if(name==='widget_idle_close'&&args.session===id){
  fs.writeFileSync('closed.txt','ok')
  s.end(JSON.stringify({value:{open:false}})+'\n')
  server.close()
 }else throw Error('unexpected call')
}))
server.listen('\\\\.\\pipe\\local-music-'+id,()=>fs.writeFileSync('YouTubeMusic-v2/player.json',JSON.stringify({id,widgetIdleClose:true})))
"@ | Set-Content "$dest/mock.mjs"
$p=Start-Process node.exe -WorkingDirectory $dest -ArgumentList 'mock.mjs' -WindowStyle Hidden -PassThru
try{
 for($i=0;$i -lt 50 -and !(Test-Path "$dest/YouTubeMusic-v2/player.json");$i++){Start-Sleep -Milliseconds 100}
 $widget=Start-Process "$dest/MusicWidget.exe" -WindowStyle Hidden -PassThru
 if(!$widget.WaitForExit(15000)){$widget.Kill();throw 'Widget test timed out'}
 Get-Content "$dest/result.txt"
 if($widget.ExitCode -or !(Test-Path "$dest/closed.txt")){throw 'Idle test failed'}
}finally{if(!$p.HasExited){$p.Kill()}}
