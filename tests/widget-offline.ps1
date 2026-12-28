$ErrorActionPreference='Stop'
$dest=Join-Path ([IO.Path]::GetTempPath()) ('music-widget-'+[Guid]::NewGuid().ToString('N'))
$src=Join-Path $PSScriptRoot '../widget'
Write-Host "Test artifacts in $dest"
New-Item -ItemType Directory -Force $dest | Out-Null
foreach($file in 'Widget.xaml','Build.ps1','music.ico'){Copy-Item (Join-Path $src $file) $dest -Force}
$s=Get-Content (Join-Path $src 'Widget.cs') -Raw -Encoding UTF8
$mock=@"
 static D state;static string opened;static ContextMenu menuTest;static int pauses,volumeWrites;
 static int videoCalls;static bool failVideo;
 sealed class Bridge {
  public void Close(){}
  public Task<D> Call(string tool,object args=null){
   if(tool=="pause_playback"){pauses++;state["playing"]=false;}
   else if(tool=="set_volume"){
    volumeWrites++;state["volume"]=json.Deserialize<D>(json.Serialize(args))["percent"];
   }else if(tool=="widget_video_mode"){
    var request=json.Deserialize<D>(json.Serialize(args));
    if(Val(request,"mode")!="video"||Val(request,"id")!=Val(state,"id"))throw new Exception("Unexpected Video request");
    videoCalls++;
    if(failVideo)throw new Exception("Video player disconnected");
    state["videoAvailable"]=false;state["videoMode"]=false;state["videoWindow"]=false;
   }else if(tool!="get_playback_state")throw new Exception(tool);
   return Task.FromResult(state);
  }
 }
"@
$s=$s.Substring(0,$s.IndexOf(' sealed class Bridge'))+$mock+$s.Substring($s.IndexOf(' void ShowNote'))
$s=$s.Replace('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)','root').Replace('menu.IsOpen=true;', 'menuTest=menu;').Replace('Process.Start(new ProcessStartInfo(url){UseShellExecute=true});','opened=url;').Replace('Position();Display(new D());','Display(new D());')
if($s.Contains('Process.Start') -or $s.Contains('menu.IsOpen=true')){throw 'Isolation failed'}
$s=$s.Substring(0,$s.IndexOf(' [STAThread]static void Main'))+@"
 [STAThread]static void Main(){
  var log=Path.Combine(root,"result.txt");
  try{
   var app=new Application();var mini=new Widget();
   foreach(string scenario in new[]{"ok","ad","stalled","recovered","timer","changed","badId","old"}){
    opened=null;pauses=0;
    state=new D{{"id",scenario=="badId"?"abc&list=xy":"abcdefghijk"},{"title","Test"},{"playing",true},{"stalled",true},{"seconds",59},{"duration",200}};
    if(scenario!="old"&&scenario!="stalled"){state["playing"]=false;state["stalled"]=false;}
    mini.Display(state);mini.B("More").RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    if(scenario=="ad")state["ad"]=true;

    if(scenario=="recovered")state["playing"]=true;
    if(scenario=="timer")state["sleepUntil"]="active";
    if(scenario=="changed")state["id"]="kkkkkkkkkkk";
    MenuItem click=null;
    foreach(MenuItem m in menuTest.Items)if(m.Header.ToString().Contains(scenario=="old"?"Open song in default browser":"YouTube"))click=m;
    if(click==null)throw new Exception("No action "+scenario);
    click.RaiseEvent(new RoutedEventArgs(MenuItem.ClickEvent));
    bool valid=scenario=="ok"||scenario=="old";
    if(pauses!=(scenario=="old"?1:0)||valid!=(opened!=null))throw new Exception("Guard "+scenario);
    if(scenario=="ok"&&opened!="https://www.youtube.com/watch?v=abcdefghijk&t=57s")throw new Exception(opened);
    if(scenario=="old"&&opened!="https://music.youtube.com/watch?v=abcdefghijk")throw new Exception(opened);
   }
   Action<bool,string> check=(ok,msg)=>{if(!ok)throw new Exception(msg);};
   state=new D{{"id","abcdefghijk"},{"title","Track A"},{"playing",true},{"seconds",199},{"duration",200},{"volume",43},{"videoAvailable",true}};
   mini.Display(state);
   var volume=mini.S("Volume");var seek=mini.S("Seek");var video=mini.B("VideoTab");
   check(volume.Value==43&&seek.Value==199&&video.IsEnabled,"first valid sample");
   state["id"]="abcdefghijl";state["title"]="Track B";state["volume"]=100;
   mini.Display(state);
   check(seek.Value==0&&mini.L("Elapsed").Text=="0:00"&&!seek.IsEnabled&&!video.IsEnabled&&volume.Value==43,"stale last frame");
   state["ended"]=true;state["seconds"]=200;
   for(int n=0;n<8;n++)mini.Display(state);
   check(mini.changingTrack&&seek.Value==0&&!seek.IsEnabled&&mini.L("Elapsed").Text=="0:00","lingering ended frame");
   state["transitioning"]=true;state["seconds"]=12;state.Remove("volume");
   mini.Display(state);
   check(volume.Value==43&&!video.IsEnabled&&seek.Value==0,"transition with missing volume");
   state["seconds"]=200;state["transitioning"]=false;mini.Display(state);
   check(mini.changingTrack&&seek.Value==0&&!seek.IsEnabled,"stale last frame after incomplete sample");
   state["ended"]=false;
   state["transitioning"]=false;state["videoAvailable"]=false;state["seconds"]=1;state["duration"]=80;
   mini.Display(state);
   check(!video.IsEnabled&&seek.IsEnabled&&seek.Value==1&&seek.Maximum==79,"audio-only successor");
   foreach(string key in new[]{"seeking","buffering","ad","stalled","ended","pendingPlayback"}){
    state["videoAvailable"]=true;state[key]=true;state["volume"]=100;
    mini.Display(state);check(!video.IsEnabled,"Video guard "+key);
    state.Remove(key);state["volume"]=43;mini.Display(state);
    check(video.IsEnabled&&volume.Value==43,"recovered "+key);
   }
   state["volume"]=16;mini.Display(state);check(volume.Value==43,"transient player volume");
   mini.Display(state);check(volume.Value==16,"stable external volume");
   mini.busy=true;mini.ChangeVolume(65);mini.ChangeVolume(32);mini.Display(state);
   check(volume.Value==32&&volumeWrites==0,"busy volume coalescing");
   mini.FinishCommand();
   check(Num(state,"volume")==32&&volumeWrites==1&&volume.Value==32,"latest volume persists");
   mini.B("Sound").RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
   check(volume.Value==0&&volumeWrites==2,"mute");
   mini.B("Sound").RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
   check(volume.Value==32&&volumeWrites==3,"unmute");
   video.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
   check(videoCalls==1&&!mini.busy&&mini.playing&&mini.L("Status").Text=="NOW PLAYING","resolved audio-only request clears switching status");
   check(mini.Get<StackPanel>("ModeTabs").IsEnabled&&Equals(mini.B("SongTab").Tag,"active")&&
         video.Tag==null&&!video.IsEnabled&&!Yes(state,"videoWindow"),"Song active and Video disabled without PiP");
   video.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
   check(videoCalls==1,"disabled Video cannot send another request");
   state["videoAvailable"]=true;failVideo=true;mini.Display(state);
   video.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
   check(videoCalls==2&&!mini.busy&&video.IsEnabled&&mini.L("Status").Text=="Video player disconnected","real failure stays visible");
   File.WriteAllText(log,"PASS eight widget menu scenarios, track rollover, video eligibility, audio-only response, real video failure, volume stability, rapid changes and mute");
  }catch(Exception ex){File.WriteAllText(log,ex.ToString());Environment.ExitCode=1;}
 }
}
"@
Set-Content -LiteralPath "$dest/Widget.cs" -Value $s -Encoding utf8BOM
& "$dest/Build.ps1"
$p=Start-Process "$dest/MusicWidget.exe" -WindowStyle Hidden -PassThru -Wait
Get-Content "$dest/result.txt"
if($p.ExitCode){throw 'Widget test failed'}

