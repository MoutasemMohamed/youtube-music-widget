using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Input;
using System.Windows.Threading;
using System.Windows.Markup;
using System.Web.Script.Serialization;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Globalization;
using System.Reflection;
using System.Threading;
using D=System.Collections.Generic.Dictionary<string,object>;
using Path=System.IO.Path;
class Widget {
 static readonly string root=AppDomain.CurrentDomain.BaseDirectory;
 static readonly string settings=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"LocalMusic","widget.json");
 static readonly JavaScriptSerializer json=new JavaScriptSerializer();
 static readonly Encoding utf=new UTF8Encoding(false);
 Window w;bool busy,playing,active,closed,hasTimer,background,connected,canContinue;
 readonly Bridge commands=new Bridge(),monitor=new Bridge();
 string nextSearch,submittedSearch,trackId;int generation;
 Task cancelling;
 bool allowClose,reopen;
 int previous=65;string art="",repeat="";DateTime notice;DispatcherTimer timer=new DispatcherTimer();
 T Get<T>(string name) where T:class{return (T)w.FindName(name);}
 Button B(string n){return Get<Button>(n);}
 TextBlock L(string n){return Get<TextBlock>(n);}
 Slider S(string n){return Get<Slider>(n);}
 TextBox Q{get{return Get<TextBox>("Query");}}
 static string Val(D d,string key){return d.ContainsKey(key)?Convert.ToString(d[key],CultureInfo.InvariantCulture):"";}
 static bool Yes(D d,string key){return Val(d,key).Equals("true",StringComparison.OrdinalIgnoreCase);}
 static int Num(D d,string key){int v;return int.TryParse(Val(d,key),out v)?v:0;}
 static string Time(int s){return (s/60)+":"+(s%60).ToString("00");}
 static Brush color(string value){return (Brush)new BrushConverter().ConvertFromString(value);}
 sealed class Bridge {
 Process node;StreamWriter writer;int id;
 static async Task<D> ReadPlayer(string tool,object args){
  string marker=Path.Combine(Path.GetDirectoryName(settings),"YouTubeMusic-v2","player.json");
  var offline=new D{{"open",false}};
  if(!File.Exists(marker))return offline;
  var codec=new JavaScriptSerializer();
  var info=codec.Deserialize<D>(File.ReadAllText(marker));
  if(tool=="widget_cancel_search"&&!Yes(info,"singleTab"))return new D{{"unsupported",true}};
  string key=Val(info,"id");
  Guid guid;
  if(!Guid.TryParseExact(key,"D",out guid)){
   if(tool=="close_player")throw new Exception("Invalid player session marker.");
   return offline;
  }
  using(var pipe=new NamedPipeClientStream(".","local-music-"+key,PipeDirection.InOut,PipeOptions.Asynchronous)){
   try{await Task.Run(()=>pipe.Connect(tool=="close_player"?4000:350));}
   catch(TimeoutException){
    if(tool=="close_player"&&File.Exists(marker))throw new Exception("Player did not respond.");
    return offline;
   }
   using(var output=new StreamWriter(pipe,utf,1024,true))
   using(var input=new StreamReader(pipe,utf,false,1024,true)){
    output.AutoFlush=true;
    await output.WriteLineAsync(codec.Serialize(new{name=tool,args=args??new object()}));
    var read=input.ReadLineAsync();
    int timeout=tool=="close_player"?150000:tool=="widget_idle_close"?30000:tool=="widget_video_mode"?20000:5000;
    if(await Task.WhenAny(read,Task.Delay(timeout))!=read)
     throw new Exception("Player timed out.");
    var line=await read;
    if(line==null)throw new Exception("Player connection closed.");
    var reply=codec.Deserialize<D>(line);
    if(reply.ContainsKey("error"))throw new Exception(Val(reply,"error"));
    var state=(D)reply["value"];
    state["session"]=key;
    state["widgetIdleClose"]=Yes(info,"widgetIdleClose");
    return state;
   }
  }
 }
 public void Close(){
  try{if(writer!=null)writer.Dispose();}catch{}
  if(node!=null)node.Dispose();
  writer=null;node=null;
 }
 void Connect(){
  var package=Path.GetFullPath(Path.Combine(root,@"..\plugins\youtube-music"));
  D cfg=json.Deserialize<D>(File.ReadAllText(Path.Combine(package,".mcp.json")));
  D m=(D)((D)cfg["mcpServers"])["youtube_music"];
  string command=(string)m["command"],file=(string)((System.Collections.IList)m["args"])[0];
  if(!File.Exists(file))file=Path.Combine(package,"server.mjs");
  if(!File.Exists(command))throw new Exception("Run Install.ps1 to refresh Node.");
  var si=new ProcessStartInfo(command,"\""+file+"\""){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Path.GetDirectoryName(file),RedirectStandardInput=true,RedirectStandardOutput=true,StandardOutputEncoding=utf};
  node=Process.Start(si);
  writer=new StreamWriter(node.StandardInput.BaseStream,utf){AutoFlush=true};
 }
 public async Task<D> Call(string tool,object args=null){
  if(tool=="connection_status"||tool=="get_playback_state"||tool=="widget_idle_close"||
     tool=="widget_cancel_search"||tool=="widget_video_mode"||tool=="close_player")
   return await ReadPlayer(tool,args);
  if(node==null||node.HasExited)Connect();
  var req=new {jsonrpc="2.0",id=++id,method="tools/call",@params=new {name=tool,arguments=args??new object()}};
  await writer.WriteLineAsync(json.Serialize(req));
  var read=node.StandardOutput.ReadLineAsync();
  int timeout=tool=="connection_status"||tool=="get_playback_state"?5000:tool=="start_playback"?75000:
   tool=="add_to_queue"||tool=="remove_from_queue"||tool=="create_playlist"||tool=="add_playlist_item"?150000:30000;
  if(await Task.WhenAny(read,Task.Delay(timeout))!=read){
   Close();throw new Exception("Player timed out.");
  }
  var line=await read;
  if(line==null)throw new Exception("Player connection closed.");
  D r=(D)json.Deserialize<D>(line)["result"];
  if(Yes(r,"isError"))throw new Exception(Val((D)((System.Collections.IList)r["content"])[0],"text").Split('\n')[0]);
  return (D)r["structuredContent"];
 }
 }
 void ShowNote(string s,int seconds){
  notice=DateTime.UtcNow.AddSeconds(seconds);L("Status").Text=s;L("Status").ToolTip=s;
 }
 readonly Stopwatch clock=Stopwatch.StartNew();
 readonly DispatcherTimer countdown=new DispatcherTimer();
 long idleSince=-1,warningSince=-1,lastCommand;
 string idleSession="";
 Window warning;
 TextBlock remaining;
 Button keep;
 void ResetIdle(){
  countdown.Stop();
  idleSince=warningSince=-1;
  if(warning!=null){var old=warning;warning=null;old.Close();}
 }
 void Warn(long now){
  warningSince=now;
  var box=new StackPanel{Margin=new Thickness(22)};
  var white=Brushes.White;
  box.Children.Add(new TextBlock{Text="Still listening?",Foreground=white,FontSize=22,FontWeight=FontWeights.SemiBold});
  box.Children.Add(new TextBlock{Text="YouTube Music has been idle for an hour. The background player will close in 5 minutes to free memory. The widget will stay open.",TextWrapping=TextWrapping.Wrap,Foreground=white,FontSize=14,Margin=new Thickness(0,10,0,12)});
  remaining=new TextBlock{Foreground=color("#FF93A9"),FontSize=18};
  box.Children.Add(remaining);
  keep=new Button{Content="Continue",IsDefault=true,Height=36,FontSize=15,Margin=new Thickness(0,14,0,0),Background=color("#FF93A9"),Foreground=Brushes.Black};
  keep.Click+=(s,e)=>ResetIdle();
  box.Children.Add(keep);
  warning=new Window{Title="YouTube Music · Inactivity",Content=box,Width=365,SizeToContent=SizeToContent.Height,ResizeMode=ResizeMode.NoResize,Background=color("#241B29"),WindowStartupLocation=WindowStartupLocation.CenterScreen,Topmost=true,ShowActivated=false};
  warning.Closing+=(s,e)=>{if(warning==s){e.Cancel=true;warning.WindowState=WindowState.Minimized;}};
  warning.Show();countdown.Start();
 }
 long ShowCountdown(long now){
  long left=300000-(now-warningSince);
  remaining.Text=left<=0?"Checking playback…":"Closing in "+Time((int)((left+999)/1000));
  return left;
 }
 void CheckIdle(D state,long now){
  string session=Val(state,"session");
  if(session!=idleSession){ResetIdle();idleSession=session;}
  if(!Yes(state,"widgetIdleClose")||!connected||!background||hasTimer||Yes(state,"videoWindow")||Yes(state,"ad")||Yes(state,"seeking")||
     !state.ContainsKey("playing")||playing||(Yes(state,"buffering")&&!Yes(state,"stalled"))){
   ResetIdle();return;
  }
  if(idleSince<0)idleSince=now;
  if(now-idleSince<3600000)return;
  if(warningSince<0)Warn(now);
  if(ShowCountdown(now)<=0){
   ResetIdle();
   Run("widget_idle_close",new{session=session});
  }
 }
 void Cover(string url){
  if(url==art)return;art=url;
  var panel=Get<Border>("Cover");panel.Background=null;
  Uri uri;
  if(!Uri.TryCreate(url,UriKind.Absolute,out uri)||uri.Scheme!="https"||
     Array.IndexOf(new[]{"yt3.googleusercontent.com","lh3.googleusercontent.com","yt3.ggpht.com","i.ytimg.com"},uri.Host)<0)return;
  try{
   var img=new BitmapImage();
   img.BeginInit();img.DecodePixelWidth=180;img.UriSource=uri;img.EndInit();
   img.DownloadFailed+=(s,e)=>{if(art==url)panel.Background=null;};
   panel.Background=new ImageBrush(img){Stretch=Stretch.UniformToFill};
  }catch{}
 }
 int? nextVolume,volumeCandidate;
 bool haveVolume;
 string timelineKey="";
 bool changingTrack;
 int oldDuration;
 static bool Changing(D state){
  return Yes(state,"transitioning")||Yes(state,"pendingPlayback");
 }
 void MediaTabs(D state){
  var song=B("SongTab");var video=B("VideoTab");
  bool valid=active&&!Yes(state,"ad")&&!Changing(state)&&!changingTrack&&
   System.Text.RegularExpressions.Regex.IsMatch(trackId,@"\A[A-Za-z0-9_-]{11}\z");
  bool window=Yes(state,"videoWindow"),available=Yes(state,"videoAvailable");
  bool isVideo=window||(available&&Yes(state,"videoMode")&&Yes(state,"songAvailable"));
  song.Tag=valid&&!isVideo?"active":null;
  video.Tag=valid&&isVideo?"active":null;
  song.IsEnabled=valid&&isVideo;
  video.IsEnabled=valid&&!window&&available&&!Yes(state,"ended")&&!Yes(state,"seeking")&&
   !Yes(state,"buffering")&&!Yes(state,"stalled")&&Num(state,"duration")>0;
  string unavailable=Yes(state,"ad")?"Available after the ad":active?"Waiting for the current track":"Play a song first";
  song.ToolTip=!valid?unavailable:!isVideo?"Song · Audio playback":
   Yes(state,"songAvailable")?"Song · Switch to audio and close the small screen":"Song · Hide the small screen";
  video.ToolTip=!valid?unavailable:window?"Video · Small screen open":
   video.IsEnabled?"Video · Watch in a small floating window":available?"Waiting for playback":"No music video available for this song";
 }
 void SwitchMedia(bool video){
  if(closed||busy||!B(video?"VideoTab":"SongTab").IsEnabled)return;
  Run("widget_video_mode",new{mode=video?"video":"song",id=trackId});
 }
 void PaintVolume(int value){
  if(value>0)previous=value;
  haveVolume=true;volumeCandidate=null;
  S("Volume").Value=value;
  B("Sound").Content=value>0?"\uE767":"\uE74F";
  B("Sound").ToolTip=value>0?"Mute music":"Unmute music";
 }
 void ChangeVolume(int value){
  if(closed||!active)return;
  PaintVolume(value);
  if(busy){nextVolume=value;return;}
  Run("set_volume",new{percent=value});
 }
 void ShowVolume(D state){
  var slider=S("Volume");
  int value;
  if(!active||Changing(state)||changingTrack||Yes(state,"ad")||Yes(state,"buffering")||
     nextVolume.HasValue||Editing(slider)||!int.TryParse(Val(state,"volume"),out value)||value<0||value>100){
   volumeCandidate=null;return;
  }
  if(Yes(state,"muted"))value=0;
  // Ignore one-off defaults from a replacement player. External controls still
  // sync once a second consecutive sample confirms the change.
  if(haveVolume&&slider.Value!=value&&volumeCandidate!=value){volumeCandidate=value;return;}
  PaintVolume(value);
 }
 void ShowTimeline(D state){
  var seek=S("Seek");
  int pos=Math.Max(0,Num(state,"seconds")),duration=Math.Max(0,Num(state,"duration"));
  string key=active&&!Yes(state,"ad")?(trackId!=""?trackId:Val(state,"title")):"";
  bool changed=key!=timelineKey;
  if(changed){
   // Metadata can switch before the old media element has left its last frame.
   changingTrack=key!=""&&timelineKey!=""&&seek.Value>=seek.Maximum-5&&seek.Maximum>5;
   oldDuration=(int)seek.Maximum+1;
   timelineKey=key;
  }
  // An ended frame can linger indefinitely while the provider loads the successor.
  if(changingTrack&&duration>0&&!Changing(state)&&(duration!=oldDuration||pos<oldDuration-6))
   changingTrack=false;
  bool reset=!active||Changing(state)||changingTrack||duration==0;
  if(reset){pos=0;duration=0;}
  L("Elapsed").Text=Time(pos);L("Duration").Text=Time(duration);
  if(changed||reset||!Editing(seek)){
   seek.Maximum=Math.Max(1,duration-1);seek.Value=pos;
  }
  seek.IsEnabled=active&&!Yes(state,"ad")&&duration>1;
 }
 void Display(D r){
  connected=Yes(r,"open")||r.ContainsKey("playing");active=Val(r,"title")!="";playing=Yes(r,"playing");background=Yes(r,"background");
  bool ad=Yes(r,"ad");hasTimer=Val(r,"sleepUntil")!="";
  string title=active?Val(r,"title"):"Pick a song",artist=active?Val(r,"artist"):"Enter a title or artist below";
  L("Song").Text=title;L("Song").ToolTip=title;L("Artist").Text=artist;L("Artist").ToolTip=artist;
  string caption=ad?"Advertisement":active?title:"YouTube Music";
  w.Title=active||ad?caption+" · YouTube Music":"YouTube Music Widget";
  L("MiniTitle").Text=caption;L("MiniTitle").ToolTip=caption;
  L("MiniArtist").Text=Yes(r,"stalled")?"Stalled":Yes(r,"buffering")?"Buffering…":
   !active?"Restore to search":!playing?"Paused":ad||artist==""?"YouTube Music":artist;
  B("MiniPlay").Content=playing?"\uE769":"\uE768";
  B("MiniPlay").ToolTip=playing?"Pause":"Play";B("MiniPlay").IsEnabled=active;
  trackId=ad?"":Val(r,"id");
  ShowTimeline(r);
  playlistTrack=changingTrack?"":PlaylistTrackId(r);
  PlaylistPreview();
  MediaTabs(r);
  canContinue=CanContinue(r)||Yes(r,"stalled");
  if(DateTime.UtcNow>=notice)ShowNote(Yes(r,"stalled")?"STALLED · SEE ⋯ FOR OPTIONS":Yes(r,"buffering")?"BUFFERING…":ad?"ADVERTISEMENT":playing?"NOW PLAYING":active?"PAUSED":"READY",0);
  Cover(Val(r,"art"));
  var icon=Get<System.Windows.Shapes.Path>("PlayIcon");
  icon.Data=Geometry.Parse(playing?"M0,0 H5 V17 H0Z M10,0 H15 V17 H10Z":"M0,0 L0,17 14,8.5Z");
  icon.Margin=new Thickness(playing?0:3,0,0,0);
  ShowVolume(r);
  B("Timer").Foreground=hasTimer?color("#FF8DA6"):Brushes.White;
  B("Timer").ToolTip=hasTimer?"Timer set · click to change":"Sleep timer";
  B("Shuffle").Foreground=Yes(r,"shuffle")?color("#FF8DA6"):Brushes.White;
  repeat=Val(r,"repeat");
  foreach(string n in new[]{"Prev","Next","Shuffle"})B(n).IsEnabled=active&&!ad;
  B("Timer").IsEnabled=B("Sound").IsEnabled=S("Volume").IsEnabled=active;
 }
 bool polling;
 long lastSample;
 async Task CancelSearch(){
  // Startup can precede both the marker and the cancellable browser operation.
  while(submittedSearch!=null){
   try{
    D result=await monitor.Call("widget_cancel_search");
    if(Yes(result,"cancelled"))return;
   }catch{ /* The current command can still finish normally. */ }
   await Task.Delay(200);
  }
 }
 void InterruptSearch(){
  if(submittedSearch!=null&&cancelling==null)cancelling=CancelSearch();
 }
 async void FinishCommand(){
  submittedSearch=null;
  // A late cancellation must never reach the next request.
  if(cancelling!=null){await cancelling;cancelling=null;}
  lastCommand=clock.ElapsedMilliseconds;busy=false;
  if(!closed&&nextSearch!=null){
   var phrase=nextSearch;nextSearch=null;
   Run("start_playback",new D{{"query",phrase}});
  }else if(nextVolume.HasValue){
   int value=nextVolume.Value;nextVolume=null;
   ChangeVolume(value);
  }
 }
 async void Run(string action=null,object args=null){
  if(closed)return;
  if(action==null){
   if(busy||polling)return;
   int epoch=generation;polling=true;
   try{
    if(clock.ElapsedMilliseconds-lastCommand>=15000)commands.Close();
    D status=await monitor.Call("get_playback_state");
    if(!closed && epoch==generation){
     long now=clock.ElapsedMilliseconds;
     if(now-lastSample>30000)ResetIdle();
     lastSample=now;
     Display(status);
     CheckIdle(status,now);
    }
   }catch(Exception ex){
    if(!closed&&epoch==generation){
     ResetIdle();
     if(DateTime.UtcNow>=notice)ShowNote(ex.Message,3);
    }
   }finally{polling=false;}
   return;
  }
  if(busy){
   if(action=="start_playback"){
    string phrase=Q.Text.Trim();
    if(phrase==submittedSearch&&nextSearch==null)return;
    nextSearch=phrase;
    InterruptSearch();
    ShowNote("NEXT SEARCH QUEUED",60);
   }
   return;
  }
  ResetIdle();
  busy=true;generation++;string submitted=action=="start_playback"?(string)((D)args)["query"]:null;
  submittedSearch=submitted;
  try{
   notice=DateTime.MinValue;
   if(action=="start_playback")ShowNote("FINDING YOUR SONG…",75);
   if(action=="widget_video_mode"){
    Get<StackPanel>("ModeTabs").IsEnabled=false;
    ShowNote("SWITCHING PLAYBACK…",20);
   }
   var r=await commands.Call(action,args);
   if(closed||(submitted!=null||action=="widget_video_mode")&&nextSearch!=null)return;
   if(action=="widget_video_mode"){
    notice=DateTime.MinValue;
    if(!r.ContainsKey("playing"))throw new Exception("Player unavailable. Try again.");
   }
   if(action=="start_playback"){
    if(Q.Text.Trim()==submitted&&nextSearch==null)Q.Clear();
    notice=DateTime.MinValue;
   }
   if(action=="widget_idle_close"&&Yes(r,"open"))return;
   if(r.ContainsKey("playing")||r.ContainsKey("open"))Display(r);
   if(action=="close_player"||action=="widget_idle_close"){
    commands.Close();QueueList.Items.Clear();PanelMessage("");
    if(action=="widget_idle_close")ShowNote("Idle player closed · Search to play",6);
   }
  }catch(Exception ex){
   if(!closed&&nextSearch==null)ShowNote(ex.Message.Contains("launchPersistentContext")?"Close the sign-in window and retry":ex.Message,7);
  }finally{
   if(action=="widget_video_mode")Get<StackPanel>("ModeTabs").IsEnabled=true;
   FinishCommand();
  }
 }
 void Search(){
  string text=Q.Text.Trim();
  if(text.Length==0){Q.Focus();return;}
  Run("start_playback",new D{{"query",text}});
 }
 void Toggle(){if(!active||Q.Text.Trim()!="")Search();else Run(playing?"pause_playback":"resume_playback");}
 static bool CanContinue(D s){
  return s.ContainsKey("playing")&&!Yes(s,"playing")&&!Yes(s,"ad")&&!Yes(s,"ended")&&
   Val(s,"sleepUntil")==""&&Num(s,"seconds")>0&&Num(s,"seconds")<Num(s,"duration");
 }
 async void OpenInBrowser(string expectedId,bool continueOnYouTube){
  if(closed||busy||String.IsNullOrEmpty(expectedId)||expectedId!=trackId)return;
  busy=true;generation++;
  try{
   D s=await commands.Call("get_playback_state");
   if(closed||nextSearch!=null)return;
   if(Yes(s,"ad")||Val(s,"id")!=expectedId||!System.Text.RegularExpressions.Regex.IsMatch(expectedId,@"\A[A-Za-z0-9_-]{11}\z")){
    ShowNote("Track changed. Try again.",4);return;
   }
   string url="https://music.youtube.com/watch?v="+expectedId;
   if(continueOnYouTube){
    if(!CanContinue(s)){Display(s);ShowNote("Pause first, then choose Continue.",4);return;}
    int start=Math.Max(0,Num(s,"seconds")-2);
    url="https://www.youtube.com/watch?v="+expectedId+"&t="+start.ToString(CultureInfo.InvariantCulture)+"s";
   }
   else if(Yes(s,"playing"))await commands.Call("pause_playback");
   if(closed||nextSearch!=null)return;
   Process.Start(new ProcessStartInfo(url){UseShellExecute=true});
  }catch(Exception ex){ShowNote(ex.Message,6);}
  finally{FinishCommand();}
 }
 void Menu(string source){
  var menu=new ContextMenu();
  Action<string,Action> item=(name,act)=>{var m=new MenuItem{Header=name};m.Click+=(s,e)=>act();menu.Items.Add(m);};
  if(source=="Timer"){
   foreach(int n in new[]{15,30,45,60,90}){int minutes=n;item("Pause in "+n+" minutes",()=>Run("set_sleep_timer",new{minutes}));}
   if(hasTimer)item("Cancel sleep timer",()=>Run("clear_sleep_timer"));
  }else{
   item(background||!connected?"Show full player":"Hide full player",()=>Run(background||!connected?"open_player":"hide_player"));
   if(active){
    string expectedId=trackId;
    if(!String.IsNullOrEmpty(expectedId)){
     if(canContinue)item("Continue on YouTube in browser",()=>OpenInBrowser(expectedId,true));
     item("Open song in default browser",()=>OpenInBrowser(expectedId,false));
    }
    foreach(string s in new[]{"off","all","one"}){string mode=s;item("Repeat "+mode+(repeat.ToLowerInvariant().EndsWith(mode)?"   ✓":""),()=>Run("set_repeat",new{mode}));}

   }
   if(connected)item("Stop and close player",()=>Run("close_player"));
   item("Minimize",()=>w.WindowState=WindowState.Minimized);
   item("Exit widget and stop music",()=>w.Close());
  }
  menu.PlacementTarget=B(source);menu.IsOpen=true;
 }
 void Save(){
  try{Directory.CreateDirectory(Path.GetDirectoryName(settings));File.WriteAllText(settings,json.Serialize(new{left=(int)w.Left,top=(int)w.Top}));}catch{}
 }
 void Position(){
  var area=SystemParameters.WorkArea;w.Left=area.Right-w.Width-18;w.Top=area.Bottom-w.Height-18;
  try{
   var d=json.Deserialize<D>(File.ReadAllText(settings));
   w.Left=Math.Max(area.Left,Math.Min(area.Right-w.Width,Num(d,"left")));
   w.Top=Math.Max(area.Top,Math.Min(area.Bottom-w.Height,Num(d,"top")));
  }catch{}
 }
 static bool SliderKey(Key key){
  return key==Key.Left||key==Key.Right||key==Key.Up||key==Key.Down||
   key==Key.End||key==Key.Home||key==Key.PageUp||key==Key.PageDown;
 }
 Slider adjusting;
 bool Editing(Slider slider){
  return slider.IsMouseCaptureWithin||(slider.IsMouseOver&&Mouse.LeftButton==MouseButtonState.Pressed)||
   adjusting==slider;
 }
 void Slide(string n,Action<int> change){
  var slider=S(n);
  string started=null;
  Action commit=()=>{
   if(slider.IsEnabled&&started!=null&&(n!="Seek"||started==timelineKey))change((int)Math.Round(slider.Value));
   started=null;
  };
  slider.AddHandler(UIElement.PreviewMouseLeftButtonDownEvent,new MouseButtonEventHandler((s,e)=>started=timelineKey),true);
  slider.AddHandler(UIElement.PreviewMouseLeftButtonUpEvent,new MouseButtonEventHandler((s,e)=>commit()),true);
  slider.PreviewKeyDown+=(s,e)=>{if(SliderKey(e.Key)&&!e.IsRepeat){started=timelineKey;adjusting=slider;}};
  slider.KeyUp+=(s,e)=>{if(SliderKey(e.Key)){adjusting=null;commit();}};
  slider.LostKeyboardFocus+=(s,e)=>{if(adjusting==slider){adjusting=null;started=null;}};
 }
 ListBox QueueList{get{return Get<ListBox>("QueueList");}}
 TextBox PlaylistName{get{return Get<TextBox>("PlaylistName");}}
 string playlistTrack="";
 static string PlaylistTrackId(D state){
  string id=Val(state,"id");
  return state.ContainsKey("playing")&&Val(state,"title").Trim()!=""&&Num(state,"duration")>0&&
   !Changing(state)&&!Yes(state,"ad")&&!Yes(state,"ended")&&!Yes(state,"seeking")&&
   System.Text.RegularExpressions.Regex.IsMatch(id,@"\A[A-Za-z0-9_-]{11}\z")?id:"";
 }
 void PlaylistPreview(){
  string query=Q.Text.Trim();
  string label=query!=""?"Best match for “"+query+"”":playlistTrack!=""?"Current song · "+L("Song").Text:
   "Type a song above or wait for playback.";
  var line=L("PlaylistTrack");
  line.Text=label;line.ToolTip=label;
 }
 D SelectedRow{get{var item=QueueList.SelectedItem as ListBoxItem;return item==null?null:item.Tag as D;}}
 void Selection(){
  var row=SelectedRow;
  B("PlaySelected").IsEnabled=B("RemoveSelected").IsEnabled=row!=null&&!Yes(row,"selected");
 }
 void PanelMessage(string message){
  var note=L("PanelNote");
  note.Text=message;note.ToolTip=message;
  if(message!=""&&Get<StackPanel>("PlaylistsPanel").Visibility==Visibility.Visible){
   // Wait for wrapping and layout before revealing a multi-line result.
   note.Dispatcher.BeginInvoke(DispatcherPriority.Loaded,(Action)(()=>{
    if(!closed&&note.IsVisible&&note.Text==message)note.BringIntoView();
   }));
  }
 }
 static string PlaylistError(Exception ex,bool submitted){
  string message=ex.Message.Trim();
  bool interrupted=ex is IOException||ex is TimeoutException||ex is OperationCanceledException||
   System.Text.RegularExpressions.Regex.IsMatch(message,@"(?i)timed out|timeout|disconnect|connection|interrupted|broken pipe|cancelled|canceled|unexpected end");
  if(submitted&&interrupted&&message.IndexOf("before retrying",StringComparison.OrdinalIgnoreCase)<0)
   return message+" Not verified. Check the playlist before retrying.";
  return message;
 }
 static string MatchLabel(D result,string key){
  var hit=result.ContainsKey(key)?result[key] as D:null;
  if(hit==null||Val(hit,"title")=="")return "";
  string artist=Val(hit,"artist");
  return Val(hit,"title")+(artist==""?"":" · "+artist)+"\n";
 }
 void Drawer(string panel){
  var queue=Get<StackPanel>("QueuePanel");var playlists=Get<StackPanel>("PlaylistsPanel");
  bool up=panel=="queue"&&queue.Visibility!=Visibility.Visible;
  bool lists=panel=="lists"&&playlists.Visibility!=Visibility.Visible;
  queue.Visibility=up?Visibility.Visible:Visibility.Collapsed;
  playlists.Visibility=lists?Visibility.Visible:Visibility.Collapsed;
  var drawer=Get<ScrollViewer>("Drawer");
  drawer.Visibility=up||lists?Visibility.Visible:Visibility.Collapsed;
  drawer.ScrollToTop();
  B("QueueTab").Tag=up?"active":null;
  B("PlaylistsTab").Tag=lists?"active":null;
  var area=SystemParameters.WorkArea;
  w.Height=Math.Min(area.Height,up?604:lists?610:334);
  w.Top=Math.Max(area.Top,Math.Min(w.Top,area.Bottom-w.Height));
  w.Left=Math.Max(area.Left,Math.Min(w.Left,area.Right-w.Width));
  if(!busy)PanelMessage("");
  if(up&&!busy){
   if(active)PanelAction("get_queue");
   else{QueueList.Items.Clear();PanelMessage("Play a song first, then refresh.");}
  }
 }
 static System.Collections.IList Rows(D result){
  var rows=result.ContainsKey("queue")?result["queue"] as System.Collections.IList:null;
  if(rows==null)throw new Exception("Queue unavailable. Refresh Up next.");
  return rows;
 }
 void ShowQueue(D result){
  QueueList.Items.Clear();
  ListBoxItem current=null;
  foreach(D row in Rows(result)){
   bool selected=Yes(row,"selected");
   string artist=Val(row,"artist");
   string label=(selected?"▶  ":"")+Val(row,"title")+(artist==""?"":"  ·  "+artist);
   var item=new ListBoxItem{Tag=row,ToolTip=label,Content=new TextBlock{Text=label,
    Foreground=color(selected?"#FF93A9":"#FAF6FA"),TextTrimming=TextTrimming.CharacterEllipsis}};
   QueueList.Items.Add(item);
   if(selected)current=item;
  }
  if(current!=null)QueueList.ScrollIntoView(current);
  Selection();
 }
 async void PanelAction(string tool,bool next=false){
  if(closed)return;
  if(busy){PanelMessage("Player busy. Wait for the current action, then try again.");return;}
  string query=Q.Text.Trim(),name=PlaylistName.Text.Trim();
  bool account=tool=="create_playlist"||tool=="add_playlist_item";
  bool submitted=false;
  bool add=tool=="add_to_queue",remove=tool=="remove_from_queue";
  string current=playlistTrack;
  D row=SelectedRow;
  if(account&&name==""){PanelMessage("Enter a playlist name.");PlaylistName.Focus();return;}
  if(account&&query==""&&current==""){PanelMessage("Type a song above or wait for a current song.");Q.Focus();return;}
  if(add&&query==""){PanelMessage("Type a song in the search box above.");Q.Focus();return;}
  if((remove||tool=="play_queue_item")&&(row==null||Yes(row,"selected"))){
   PanelMessage("Select a different song in Up next.");return;
  }
  busy=true;generation++;
  Get<StackPanel>("QueuePanel").IsEnabled=Get<StackPanel>("PlaylistsPanel").IsEnabled=false;
  PanelMessage(tool=="get_queue"?"Loading Up next…":account&&query==""?"Checking the current song…":
   account||add?"Finding the best match…":"Checking the queue…");
  try{
   if(account){
    var args=new D{{"playlist",name}};
    if(query!="")args["query"]=query;
    else{
     D live=await monitor.Call("get_playback_state");
     if(closed)return;
     if(nextSearch!=null||Q.Text.Trim()!=""||PlaylistTrackId(live)!=current){
      PanelMessage("Song changed. Check the selection and try again.");return;
     }
     args["id"]=current;
     PanelMessage(tool=="create_playlist"?"Creating private playlist…":"Adding current song…");
    }
    submitted=true;
    D result=await commands.Call(tool,args);
    string notice=Val(result,"notice");
    PanelMessage((notice==""?"Not verified. Check the playlist before retrying.":"YouTube Music · "+notice)+
     "\n"+MatchLabel(result,"track").TrimEnd());
    return;
   }
   if(remove||tool=="play_queue_item"){
    int index=Num(row,"index");string title=Val(row,"title");
    D live=await commands.Call("get_queue");
    if(closed||nextSearch!=null){PanelMessage("Queue action cancelled.");return;}
    var rows=Rows(live);
    D target=index>=0&&index<rows.Count?rows[index] as D:null;
    if(target==null||Yes(target,"selected")||Num(target,"index")!=index||Val(target,"title")!=title||
      Val(target,"artist")!=Val(row,"artist")||(remove&&title==L("Song").Text)){
     ShowQueue(live);PanelMessage("Queue changed or song is current. Select another song.");return;
    }
    D result=await commands.Call(tool,new{index=index,title=title});
    if(remove){ShowQueue(result);PanelMessage("Removed from Up next.");return;}
    Display(result);
   }
   string matched="";
   if(add)matched=MatchLabel(await commands.Call(tool,new{query=query,next=next}),"added");
   if(closed||nextSearch!=null){PanelMessage("Refresh to see the latest queue.");return;}
   ShowQueue(await commands.Call("get_queue"));
   PanelMessage(matched+(QueueList.Items.Count==0?"No queue entries visible.":add?"Added to Up next.":"Select a song to play or remove it."));
  }catch(Exception ex){
   PanelMessage(account?PlaylistError(ex,submitted):(add||remove?"Check Up next before retrying. ":"")+ex.Message);
  }finally{
   Get<StackPanel>("QueuePanel").IsEnabled=Get<StackPanel>("PlaylistsPanel").IsEnabled=true;
   FinishCommand();
  }
 }
 double fullWidth,fullHeight;
 void FoldPlayer(bool fold){
  var strip=Get<Grid>("MiniStrip");
  if((strip.Visibility==Visibility.Visible)==fold)return;
  if(fold){fullWidth=w.Width;fullHeight=w.Height;}
  var area=SystemParameters.WorkArea;
  double right=w.Left+w.Width,bottom=w.Top+w.Height;
  Get<Grid>("FullPlayer").Visibility=fold?Visibility.Collapsed:Visibility.Visible;
  strip.Visibility=fold?Visibility.Visible:Visibility.Collapsed;
  w.Width=fold?308:fullWidth;w.Height=fold?60:fullHeight;
  w.Left=Math.Max(area.Left,Math.Min(right,area.Right)-w.Width);
  w.Top=Math.Max(area.Top,Math.Min(bottom,area.Bottom)-w.Height);
  B(fold?"Restore":"Fold").Focus();
 }
 void ActivateWidget(){
  if(closed){reopen=true;return;}
  w.WindowState=WindowState.Normal;w.Activate();
 }
 async void ExitWidget(){
  closed=true;generation++;timer.Stop();ResetIdle();nextSearch=null;nextVolume=null;
  w.IsEnabled=false;
  ShowNote("CLOSING PLAYER…",180);
  L("MiniTitle").Text="Closing player…";
  InterruptSearch();
  // Leave Closing before calling Close again, even when no helper is running.
  await Task.Yield();
  // Wait for startup and any queued cancellation before addressing the pipe.
  while(busy)await Task.Delay(50);
  string failure=null;
  try{
   var result=await monitor.Call("close_player");
   if(!result.ContainsKey("open")||!(result["open"] is bool)||Yes(result,"open"))throw new Exception("Player shutdown was not confirmed.");
  }catch(Exception ex){
   failure=ex.Message;
  }
  commands.Close();monitor.Close();
  if(failure!=null||reopen){
   reopen=closed=false;w.IsEnabled=true;
   if(failure!=null){
    // Never discard the only player controls when shutdown was not confirmed.
    // Re-enable the same window and permit the user to attempt closing again.
    FoldPlayer(false);
    ShowNote("Player shutdown unconfirmed - click X to retry",120);
    L("Status").ToolTip="Could not confirm player shutdown: "+failure+" Click X to retry.";
   }else notice=DateTime.MinValue;
   ActivateWidget();Run();timer.Start();return;
  }
  allowClose=true;w.Close();
 }
 public Widget(){
  using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Widget.xaml"))w=(Window)XamlReader.Load(stream);
  Position();Display(new D());
  B("SongTab").Click+=(s,e)=>SwitchMedia(false);
  B("VideoTab").Click+=(s,e)=>SwitchMedia(true);
  B("Fold").Click+=(s,e)=>FoldPlayer(true);
  B("Restore").Click+=(s,e)=>FoldPlayer(false);
  B("MiniPlay").Click+=(s,e)=>Run(playing?"pause_playback":"resume_playback");
  Get<Grid>("MiniStrip").MouseLeftButtonDown+=(s,e)=>{
   if(e.ClickCount==2)FoldPlayer(false);
   else if(e.ButtonState==MouseButtonState.Pressed)w.DragMove();
  };
  B("QueueTab").Click+=(s,e)=>Drawer("queue");B("PlaylistsTab").Click+=(s,e)=>Drawer("lists");
  B("RefreshQueue").Click+=(s,e)=>PanelAction("get_queue");
  B("PlaySelected").Click+=(s,e)=>PanelAction("play_queue_item");
  B("RemoveSelected").Click+=(s,e)=>PanelAction("remove_from_queue");
  B("PlayNext").Click+=(s,e)=>PanelAction("add_to_queue",true);
  B("AddQueue").Click+=(s,e)=>PanelAction("add_to_queue");
  B("CreatePlaylist").Click+=(s,e)=>PanelAction("create_playlist");
  B("AddSong").Click+=(s,e)=>PanelAction("add_playlist_item");
  B("BrowsePlaylists").Click+=(s,e)=>{
   try{string url="https://music.youtube.com/library/playlists";Process.Start(new ProcessStartInfo(url){UseShellExecute=true});}
   catch(Exception ex){PanelMessage(ex.Message);}
  };
  QueueList.SelectionChanged+=(s,e)=>Selection();Selection();
  PlaylistName.TextChanged+=(s,e)=>PlaylistName.FlowDirection=System.Text.RegularExpressions.Regex.IsMatch(PlaylistName.Text,@"^\s*[\u0600-\u06ff]")?FlowDirection.RightToLeft:FlowDirection.LeftToRight;
  Get<Grid>("Header").MouseLeftButtonDown+=(s,e)=>{if(e.ButtonState==MouseButtonState.Pressed){w.DragMove();Save();}};
  B("Close").Click+=(s,e)=>w.Close();
  B("More").Click+=(s,e)=>Menu("More");B("Timer").Click+=(s,e)=>Menu("Timer");
  B("Prev").Click+=(s,e)=>Run("skip_to_previous");B("Next").Click+=(s,e)=>Run("skip_to_next");
  B("Play").Click+=(s,e)=>Toggle();B("Shuffle").Click+=(s,e)=>Run("toggle_shuffle");
  B("Sound").Click+=(s,e)=>ChangeVolume(S("Volume").Value>0?0:previous);
  Slide("Seek",v=>Run("seek_to_position",new{seconds=v}));Slide("Volume",ChangeVolume);
  B("Go").Click+=(s,e)=>Search();
  Q.TextChanged+=(s,e)=>{L("Hint").Visibility=Q.Text.Length==0?Visibility.Visible:Visibility.Collapsed;
   PlaylistPreview();
   Q.FlowDirection=System.Text.RegularExpressions.Regex.IsMatch(Q.Text,@"^\s*[\u0600-\u06ff]")?FlowDirection.RightToLeft:FlowDirection.LeftToRight;};
  Q.KeyDown+=(s,e)=>{if(e.Key==Key.Enter)Search();else if(e.Key==Key.Escape)Q.Clear();};
  countdown.Interval=TimeSpan.FromSeconds(1);
  countdown.Tick+=(s,e)=>{if(warning!=null)ShowCountdown(clock.ElapsedMilliseconds);};
  w.PreviewKeyDown+=(s,e)=>ResetIdle();
  w.PreviewMouseDown+=(s,e)=>ResetIdle();
  w.PreviewMouseWheel+=(s,e)=>ResetIdle();
  timer.Interval=TimeSpan.FromMilliseconds(1800);timer.Tick+=(s,e)=>Run();
  w.Closing+=(s,e)=>{
   if(allowClose)return;
   e.Cancel=true;
   if(!closed)ExitWidget();
  };
  w.Closed+=(s,e)=>{closed=true;timer.Stop();ResetIdle();commands.Close();monitor.Close();};
 }
 void Snapshot(string output){
  var frame=(FrameworkElement)w.Content;frame.Measure(new Size(w.Width,w.Height));frame.Arrange(new Rect(0,0,w.Width,w.Height));frame.UpdateLayout();
  var bitmap=new RenderTargetBitmap((int)w.Width*2,(int)w.Height*2,192,192,PixelFormats.Pbgra32);
  bitmap.Render(frame);var png=new PngBitmapEncoder();png.Frames.Add(BitmapFrame.Create(bitmap));
  using(var f=File.Create(output))png.Save(f);
 }
 [STAThread]static void Main(string[] args){
  if(args.Length==2&&args[0]=="--check"){
   try{
    var mini=new Widget();
    var result=Task.Run(async()=>await mini.monitor.Call("connection_status")).GetAwaiter().GetResult();
    File.WriteAllText(args[1],json.Serialize(result));mini.monitor.Close();
   }catch(Exception ex){File.WriteAllText(args[1],ex.ToString());Environment.ExitCode=1;}
   return;
  }
  if(args.Length==2&&args[0]=="--preview"){
   var mini=new Widget();mini.Snapshot(args[1]);
   var record=(FrameworkElement)mini.Get<Border>("Cover").Parent;
   var cover=(FrameworkElement)record.Parent;
   var image=new RenderTargetBitmap(160,158,192,192,PixelFormats.Pbgra32);image.Render(cover);
   var png=new PngBitmapEncoder();png.Frames.Add(BitmapFrame.Create(image));
   using(var f=File.Create(args[1]+".icon.png"))png.Save(f);
   return;
  }
  bool fresh;
  using(var mutex=new Mutex(true,@"Local\LocalMusicWidgetV2",out fresh)){
   if(!fresh){using(var show=EventWaitHandle.OpenExisting(@"Local\ShowLocalMusicWidgetV2"))show.Set();return;}
   using(var show=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\ShowLocalMusicWidgetV2")){
    var app=new Application();var mini=new Widget();
    var wait=ThreadPool.RegisterWaitForSingleObject(show,(o,b)=>mini.w.Dispatcher.BeginInvoke((Action)mini.ActivateWidget),null,-1,false);
    mini.w.Loaded+=(s,e)=>{mini.Run();mini.timer.Start();};app.Run(mini.w);wait.Unregister(null);
   }
  }
 }
}



