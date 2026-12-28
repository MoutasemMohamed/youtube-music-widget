$ErrorActionPreference='Stop'

$dest=Join-Path ([IO.Path]::GetTempPath()) ('music-widget-'+[Guid]::NewGuid().ToString('N'))
$src=Join-Path $PSScriptRoot '../widget'
Write-Host "Test artifacts in $dest"
New-Item -Force -ItemType Directory $dest | Out-Null
foreach($file in 'Widget.xaml','Build.ps1','music.ico'){Copy-Item (Join-Path $src $file) $dest -Force}
$code=Get-Content (Join-Path $src 'Widget.cs') -Raw -Encoding UTF8
$mock=@"
 sealed class Bridge {
  public bool changed,removed,fail;
  public string failure="Offline error";
  public string last;
  public D args;
  public int removes,searches,saves;
  public void Close(){}
  static D Pack(object obj){return json.Deserialize<D>(json.Serialize(obj));}
  public async Task<D> Call(string tool,object input=null){
   D a=Pack(input??new object());
   if(tool!="get_queue"){last=tool;args=a;}
   if(tool=="start_playback")searches++;
   if(tool=="create_playlist"||tool=="add_playlist_item")saves++;
   if(tool=="remove_from_queue")removes++;
   await Task.Delay(tool=="start_playback"?100:10);
   if(fail)throw new Exception(failure);
   if(tool=="close_player")return Pack(new{open=false});
   if(tool=="pause_playback"||tool=="resume_playback")return Pack(new{playing=tool=="resume_playback",title="أغنية جديدة",duration=200});
   if(tool=="get_playback_state")return Pack(new{playing=true,title="Current",duration=200,id=changed?"abcdefghijl":"abcdefghijk"});
   if(tool=="get_queue"||tool=="remove_from_queue"){
    if(tool=="remove_from_queue")removed=true;
    var rows=new System.Collections.Generic.List<object>();
    rows.Add(new{index=0,title="Current",artist="Artist",duration="3:00",selected=!changed});
    if(!removed)rows.Add(new{index=1,title="أغنية",artist="فنان",duration="4:10",selected=changed});
    return Pack(new{queue=rows});
   }
   string query=Val(a,"query");
   if(tool=="add_to_queue")return Pack(new{added=new{title=query}});
   if(tool=="add_playlist_item"||tool=="create_playlist")
    return Pack(new{playlist=Val(a,"playlist"),track=new{title=query},notice="",confirmation="Not verified. Check the playlist before retrying."});
   if(tool=="play_queue_item"||tool=="start_playback")
    return Pack(new{playing=true,title=query==""?Val(a,"title"):query,duration=300,id="abcdefghijk"});
   throw new Exception("Unexpected command: "+tool);
  }
 }
"@
$start=$code.IndexOf(' sealed class Bridge {')
$end=$code.IndexOf(' void ShowNote(',$start)
if($start -lt 0 -or $end -lt $start){throw 'Bridge boundaries changed'}
$code=$code.Substring(0,$start)+$mock+$code.Substring($end)
$code=$code.Replace('Process.Start(new ProcessStartInfo(url){UseShellExecute=true});','opened=url;')
$code=$code.Replace('Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)','root')
$code=$code.Substring(0,$code.IndexOf(' [STAThread]static void Main'))+@"
 static string log=Path.Combine(root,"result.txt");
 string opened;
 void Check(bool ok,string test){
  if(!ok)throw new Exception(test+" failed; last="+commands.last+" args="+json.Serialize(commands.args)+" note="+L("PanelNote").Text);
  File.AppendAllText(log,"PASS "+test+"\n");
 }
 void Click(string name){
  var button=B(name);
  if(!button.IsEnabled||!button.IsVisible)throw new Exception(name+" unavailable");
  button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
 }
 async Task Press(string name){
  Click(name);
  for(int n=0;n<100;n++){await Task.Delay(15);if(!busy)return;}
  throw new Exception("busy after "+name);
 }
 async Task Tests(){
  Display(new D{{"playing",true},{"title","Current"},{"duration",200}});
  await Task.Delay(80);Snapshot(Path.Combine(root,"compact.png"));
  await Press("QueueTab");
  Check(Equals(B("QueueTab").Tag,"active") && B("PlaylistsTab").Tag==null,"only queue tab active");
  var list=Get<ListBox>("QueueList");
  Check(list.IsVisible && list.Items.Count==2,"open queue");
  await Task.Delay(80);Snapshot(Path.Combine(root,"queue.png"));
  await Press("Fold");
  var strip=Get<Grid>("MiniStrip");
  Check(strip.IsVisible && !list.IsVisible && B("MiniPlay").IsVisible,"fold queue into mini strip");
  Check(L("MiniTitle").IsVisible && L("MiniTitle").Text=="Current","mini strip shows current title");
  Display(new D{{"playing",true},{"title","أغنية جديدة"},{"duration",200}});
  Check(L("MiniTitle").Text=="أغنية جديدة" && w.Title.Contains("أغنية جديدة"),"mini and window titles follow playback");
  await Task.Delay(80);Snapshot(Path.Combine(root,"mini.png"));
  Q.Text="unsent";
  await Press("MiniPlay");
  Check(commands.last=="pause_playback"&&!playing&&Q.Text=="unsent","mini pauses without submitting search");
  await Press("MiniPlay");
  Check(commands.last=="resume_playback"&&playing&&Q.Text=="unsent","mini resumes without submitting search");
  Q.Clear();
  await Press("Restore");
  Check(!strip.IsVisible && list.IsVisible && list.Items.Count==2 && Equals(B("QueueTab").Tag,"active"),"restore open queue after folding");
  Display(new D{{"playing",true},{"title","Current"},{"duration",200}});
  list.SelectedIndex=0;
  if(B("RemoveSelected").IsEnabled)await Press("RemoveSelected");
  Check(commands.removes==0,"current item protected");
  list.SelectedIndex=1;
  commands.changed=true;
  await Press("RemoveSelected");
  Check(commands.removes==0,"changed current item protected");
  commands.changed=false;
  await Press("RefreshQueue");
  list.SelectedIndex=1;
  await Press("PlaySelected");
  Check(commands.last=="play_queue_item" && Num(commands.args,"index")==1 && Val(commands.args,"title")=="أغنية","play selection");
  await Press("RefreshQueue");
  list.SelectedIndex=1;
  await Press("RemoveSelected");
  Check(commands.removes==0,"current title protected despite stale flags");
  Display(new D{{"playing",true},{"title","Current"},{"duration",200}});
  list.SelectedIndex=1;await Press("RemoveSelected");
  Check(commands.removes==1 && list.Items.Count==1 && Num(commands.args,"index")==1 && Val(commands.args,"title")=="أغنية","remove selection");
  foreach(string control in new[]{"PlayNext","AddQueue"}){
   Q.Text="أغنية";
   await Press(control);
   Check(commands.last=="add_to_queue" && Val(commands.args,"query")=="أغنية" && Yes(commands.args,"next")==(control=="PlayNext"),control);
  }
  await Press("PlaylistsTab");
  var name=Get<TextBox>("PlaylistName");
  Check(name.IsVisible && !list.IsVisible,"switch panels");
  Check(Equals(B("PlaylistsTab").Tag,"active") && B("QueueTab").Tag==null,"only playlists tab active");
  await Press("BrowsePlaylists");
  Check(opened=="https://music.youtube.com/library/playlists","browse playlists on explicit click");
  foreach(string control in new[]{"CreatePlaylist","AddSong"}){
   name.Text="قائمة";Q.Text="أغنية";
   await Press(control);
   Check(commands.last==(control=="CreatePlaylist"?"create_playlist":"add_playlist_item") && Val(commands.args,"playlist")=="قائمة" && Val(commands.args,"query")=="أغنية"&&!commands.args.ContainsKey("id")&&Q.Text=="أغنية"&&L("PlaylistTrack").Text.Contains("أغنية"),control);
  }
  Check(L("PanelNote").Text.Contains("Not verified"),"unverified playlist feedback");
  await Task.Delay(80);Snapshot(Path.Combine(root,"playlists.png"));
  var song=new D{{"id","abcdefghijk"},{"title","Current"},{"duration",200},{"playing",false}};
  Display(song);Q.Clear();
  Check(L("PlaylistTrack").Text.Contains("Current song · Current"),"blank search previews current song");
  foreach(string control in new[]{"CreatePlaylist","AddSong"}){
   await Press(control);
   Check(commands.last==(control=="CreatePlaylist"?"create_playlist":"add_playlist_item")&&Val(commands.args,"playlist")=="قائمة"&&
    Val(commands.args,"id")=="abcdefghijk"&&!commands.args.ContainsKey("query")&&Q.Text=="",control+" exact current ID");
  }
  int saved=commands.saves;
  name.Clear();await Press("CreatePlaylist");
  Check(saved==commands.saves&&L("PanelNote").Text.Contains("playlist name"),"playlist name required");
  name.Text="List";
  foreach(var field in new[]{"ad","pendingPlayback","transitioning","ended","seeking"}){
   song[field]=true;Display(song);await Press("AddSong");
   Check(saved==commands.saves&&L("PanelNote").Text.Contains("Type a song"),field+" cannot save as current song");
   song.Remove(field);
  }
  Display(song);monitor.changed=true;await Press("CreatePlaylist");
  Check(saved==commands.saves&&L("PanelNote").Text.Contains("Song changed"),"rollover before save");
  monitor.changed=false;busy=true;Click("AddSong");busy=false;
  Check(saved==commands.saves&&L("PanelNote").Text.Contains("busy"),"busy feedback");
  commands.fail=true;
  name.Text="List";Q.Text="Song";
  await Press("AddSong");
  Check(L("PanelNote").Text=="Offline error","error surfaced without obscuring prefix");
  commands.failure="Save to playlist is unavailable. Check sign-in in the dedicated player.";
  await Press("AddSong");Run();await Task.Delay(60);
  Check(L("PanelNote").Text==commands.failure,"actionable message survives polling");
  foreach(string failure in new[]{"Player timed out.","Player connection closed."}){
   commands.failure=failure;
   await Press("CreatePlaylist");
   Check(L("PanelNote").Text==failure+" Not verified. Check the playlist before retrying.","uncertain result "+failure);
  }
  commands.fail=false;
  await Press("PlaylistsTab");
  Check(!name.IsVisible,"collapse");
  Check(B("QueueTab").Tag==null && B("PlaylistsTab").Tag==null,"both tabs inactive after collapse");
  Q.Text="first";Click("Go");
  await Task.Delay(15);
  Q.Text="آخر";await Press("Go");
  Check(commands.searches==2 && L("Song").Text=="آخر","rapid search final selection");
 }
 [STAThread]static void Main(){
  File.WriteAllText(log,"Offline widget test\n");
  try{
   var app=new Application();var mini=new Widget();
   mini.w.Opacity=0;mini.w.ShowInTaskbar=false;mini.w.ShowActivated=false;
   mini.w.Loaded+=async(s,e)=>{
    try{await mini.Tests();}
    catch(Exception ex){File.AppendAllText(log,ex.ToString());Environment.ExitCode=1;}
    finally{mini.w.Close();}
   };
   app.Run(mini.w);
  }catch(Exception ex){File.AppendAllText(log,ex.ToString());Environment.ExitCode=1;}
 }
}
"@
if($code.Contains('Process.Start') -or $code.Contains('SpecialFolder.LocalApplicationData')){throw 'Isolation failed'}
$code | Set-Content (Join-Path $dest 'Widget.cs') -Encoding utf8BOM
& (Join-Path $dest 'Build.ps1')
$p=Start-Process -FilePath (Join-Path $dest 'MusicWidget.exe') -WindowStyle Hidden -PassThru
if(!$p.WaitForExit(15000)){$p.Kill();throw 'Test timeout'}
Get-Content (Join-Path $dest 'result.txt')
if($p.ExitCode){throw 'Widget assertions failed'}



