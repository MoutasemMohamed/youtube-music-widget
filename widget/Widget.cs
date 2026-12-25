using System;
using System.IO;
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
 public void Close(){
  try{if(writer!=null)writer.Dispose();}catch{}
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
  canContinue=CanContinue(r)||Yes(r,"stalled");
  if(DateTime.UtcNow>=notice)ShowNote(Yes(r,"stalled")?"STALLED · SEE ⋯ FOR OPTIONS":Yes(r,"buffering")?"BUFFERING…":ad?"ADVERTISEMENT":playing?"NOW PLAYING":active?"PAUSED":"READY",0);
  Cover(Val(r,"art"));
  var icon=Get<System.Windows.Shapes.Path>("PlayIcon");
  icon.Data=Geometry.Parse(playing?"M0,0 H5 V17 H0Z M10,0 H15 V17 H10Z":"M0,0 L0,17 14,8.5Z");
  icon.Margin=new Thickness(playing?0:3,0,0,0);
  int s=Num(r,"seconds"),d=Num(r,"duration"),v=Yes(r,"muted")?0:Num(r,"volume");
  L("Elapsed").Text=Time(s);L("Duration").Text=Time(d);
  if(!S("Seek").IsMouseCaptureWithin){S("Seek").Maximum=Math.Max(1,d-1);S("Seek").Value=s;}
  if(!S("Volume").IsMouseCaptureWithin)S("Volume").Value=active?v:0;
  if(v>0)previous=v;
  B("Sound").Content=v>0?"\uE767":"\uE74F";
  B("Sound").ToolTip=v>0?"Mute music":"Unmute music";
  B("Timer").Foreground=hasTimer?color("#FF8DA6"):Brushes.White;
  B("Timer").ToolTip=hasTimer?"Timer set · click to change":"Sleep timer";
  B("Shuffle").Foreground=Yes(r,"shuffle")?color("#FF8DA6"):Brushes.White;
  repeat=Val(r,"repeat");
  foreach(string n in new[]{"Prev","Next","Shuffle"})B(n).IsEnabled=active&&!ad;
  B("Timer").IsEnabled=B("Sound").IsEnabled=S("Volume").IsEnabled=active;
  S("Seek").IsEnabled=active&&!ad&&d>1;
 }
 bool polling;
 async void Run(string action=null,object args=null){
  if(closed)return;
  if(action==null){
   if(busy||polling)return;
   int epoch=generation;polling=true;
   try{
    D status=await monitor.Call("connection_status");
    if(epoch==generation && Yes(status,"open"))status=await monitor.Call("get_playback_state");
    if(!closed && epoch==generation)Display(status);
   }catch(Exception ex){
    if(!closed&&epoch==generation&&DateTime.UtcNow>=notice)ShowNote(ex.Message,3);
   }finally{polling=false;}
   return;
  }
  if(busy){
   if(action=="start_playback"){
    string phrase=Q.Text.Trim();
    nextSearch=phrase==submittedSearch?null:phrase;
    ShowNote(nextSearch==null?"FINDING YOUR SONG…":"NEXT SEARCH QUEUED",60);
   }
   return;
  }
  busy=true;generation++;string submitted=action=="start_playback"?(string)((D)args)["query"]:null;
  submittedSearch=submitted;
  try{
   notice=DateTime.MinValue;
   if(action=="start_playback")ShowNote("FINDING YOUR SONG…",75);
   var r=await commands.Call(action,args);
   if(action=="start_playback"){
    if(Q.Text.Trim()==submitted&&nextSearch==null)Q.Clear();
    notice=DateTime.MinValue;
   }
   if(r.ContainsKey("playing")||r.ContainsKey("open"))Display(r);
  }catch(Exception ex){
   if(!closed)ShowNote(ex.Message.Contains("launchPersistentContext")?"Close the sign-in window and retry":ex.Message,7);
  }finally{
   busy=false;submittedSearch=null;
   if(nextSearch!=null){
    var phrase=nextSearch;nextSearch=null;
    if(action!="start_playback"||phrase!=submitted)Run("start_playback",new D{{"query",phrase}});
   }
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
  finally{busy=false;if(nextSearch!=null){var phrase=nextSearch;nextSearch=null;Run("start_playback",new D{{"query",phrase}});}}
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
   item("Exit widget",()=>w.Close());
  }
  menu.PlacementTarget=B(source);menu.IsOpen=true;
 }
 void Pin(bool set){w.Topmost=set;B("Pin").Foreground=set?color("#FF8DA6"):Brushes.White;B("Pin").ToolTip=set?"Unpin":"Keep on top";}
 void Save(){
  try{Directory.CreateDirectory(Path.GetDirectoryName(settings));File.WriteAllText(settings,json.Serialize(new{left=(int)w.Left,top=(int)w.Top,pin=w.Topmost}));}catch{}
 }
 void Position(){
  var area=SystemParameters.WorkArea;w.Left=area.Right-w.Width-18;w.Top=area.Bottom-w.Height-18;
  try{
   var d=json.Deserialize<D>(File.ReadAllText(settings));
   w.Left=Math.Max(area.Left,Math.Min(area.Right-w.Width,Num(d,"left")));
   w.Top=Math.Max(area.Top,Math.Min(area.Bottom-w.Height,Num(d,"top")));
   Pin(Yes(d,"pin"));
  }catch{}
 }
 void Slide(string n,Action<int> change){
  var slider=S(n);
  slider.AddHandler(UIElement.PreviewMouseLeftButtonUpEvent,new MouseButtonEventHandler((s,e)=>change((int)Math.Round(slider.Value))),true);
  slider.KeyUp+=(s,e)=>{if(e.Key==Key.Left||e.Key==Key.Right||e.Key==Key.End||e.Key==Key.Home)change((int)slider.Value);};
 }
 ListBox QueueList{get{return Get<ListBox>("QueueList");}}
 TextBox PlaylistName{get{return Get<TextBox>("PlaylistName");}}
 D SelectedRow{get{var item=QueueList.SelectedItem as ListBoxItem;return item==null?null:item.Tag as D;}}
 void Selection(){
  var row=SelectedRow;
  B("PlaySelected").IsEnabled=B("RemoveSelected").IsEnabled=row!=null&&!Yes(row,"selected");
 }
 void PanelMessage(string message){
  L("PanelNote").Text=message;L("PanelNote").ToolTip=message;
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
  w.Height=Math.Min(area.Height,up?604:lists?571:334);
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
  if(closed||busy)return;
  string query=Q.Text.Trim(),name=PlaylistName.Text.Trim();
  bool account=tool=="create_playlist"||tool=="add_playlist_item";
  bool add=tool=="add_to_queue",remove=tool=="remove_from_queue";
  D row=SelectedRow;
  if((account||add)&&query==""){PanelMessage("Type a song in the search box above.");Q.Focus();return;}
  if(account&&name==""){PanelMessage("Enter a playlist name.");PlaylistName.Focus();return;}
  if((remove||tool=="play_queue_item")&&(row==null||Yes(row,"selected"))){
   PanelMessage("Select a different song in Up next.");return;
  }
  busy=true;generation++;
  Get<StackPanel>("QueuePanel").IsEnabled=Get<StackPanel>("PlaylistsPanel").IsEnabled=false;
  PanelMessage(tool=="get_queue"?"Loading Up next…":account||add?"Finding the best match…":"Checking the queue…");
  try{
   if(account){
    D result=await commands.Call(tool,new{playlist=name,query=query});
    string notice=Val(result,"notice");
    PanelMessage(MatchLabel(result,"track")+(notice==""?"Not verified. Check the playlist before retrying.":"YouTube Music · "+notice));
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
   PanelMessage((account?"Not verified. Check the playlist before retrying. ":add||remove?"Check Up next before retrying. ":"")+ex.Message);
  }finally{
   Get<StackPanel>("QueuePanel").IsEnabled=Get<StackPanel>("PlaylistsPanel").IsEnabled=true;
   busy=false;
   if(nextSearch!=null){var phrase=nextSearch;nextSearch=null;Run("start_playback",new D{{"query",phrase}});}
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
 public Widget(){
  using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Widget.xaml"))w=(Window)XamlReader.Load(stream);
  Position();Display(new D());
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
  B("Pin").Click+=(s,e)=>{Pin(!w.Topmost);Save();};
  B("Close").Click+=(s,e)=>w.Close();
  B("More").Click+=(s,e)=>Menu("More");B("Timer").Click+=(s,e)=>Menu("Timer");
  B("Prev").Click+=(s,e)=>Run("skip_to_previous");B("Next").Click+=(s,e)=>Run("skip_to_next");
  B("Play").Click+=(s,e)=>Toggle();B("Shuffle").Click+=(s,e)=>Run("toggle_shuffle");
  B("Sound").Click+=(s,e)=>Run("set_volume",new{percent=S("Volume").Value>0?0:previous});
  Slide("Seek",v=>Run("seek_to_position",new{seconds=v}));Slide("Volume",v=>Run("set_volume",new{percent=v}));
  B("Go").Click+=(s,e)=>Search();
  Q.TextChanged+=(s,e)=>{L("Hint").Visibility=Q.Text.Length==0?Visibility.Visible:Visibility.Collapsed;
   Q.FlowDirection=System.Text.RegularExpressions.Regex.IsMatch(Q.Text,@"^\s*[\u0600-\u06ff]")?FlowDirection.RightToLeft:FlowDirection.LeftToRight;};
  Q.KeyDown+=(s,e)=>{if(e.Key==Key.Enter)Search();else if(e.Key==Key.Escape)Q.Clear();};
  timer.Interval=TimeSpan.FromMilliseconds(1800);timer.Tick+=(s,e)=>Run();
  w.Closed+=(s,e)=>{closed=true;timer.Stop();commands.Close();monitor.Close();};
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
    var wait=ThreadPool.RegisterWaitForSingleObject(show,(o,b)=>mini.w.Dispatcher.BeginInvoke((Action)delegate{mini.w.WindowState=WindowState.Normal;mini.w.Activate();}),null,-1,false);
    mini.w.Loaded+=(s,e)=>{mini.Run();mini.timer.Start();};app.Run(mini.w);wait.Unregister(null);
   }
  }
 }
}



