$ErrorActionPreference='Stop'
$dest=Join-Path ([IO.Path]::GetTempPath()) ('music-widget-'+[Guid]::NewGuid().ToString('N'))
$src=Join-Path $PSScriptRoot '../widget'
Write-Host "Test artifacts in $dest"
New-Item -ItemType Directory -Force $dest | Out-Null
foreach($file in 'Widget.xaml','Build.ps1','music.ico'){Copy-Item (Join-Path $src $file) $dest -Force}
$s=Get-Content (Join-Path $src 'Widget.cs') -Raw -Encoding UTF8
$mock=@"
 static D state;static string opened;static ContextMenu menuTest;static int pauses;
 sealed class Bridge {
  public void Close(){}
  public Task<D> Call(string tool,object args=null){
   if(tool=="pause_playback"){pauses++;state["playing"]=false;}
   else if(tool!="get_playback_state")throw new Exception(tool);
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
   File.WriteAllText(log,"PASS eight widget menu scenarios");
  }catch(Exception ex){File.WriteAllText(log,ex.ToString());Environment.ExitCode=1;}
 }
}
"@
Set-Content -LiteralPath "$dest/Widget.cs" -Value $s -Encoding utf8BOM
& "$dest/Build.ps1"
$p=Start-Process "$dest/MusicWidget.exe" -WindowStyle Hidden -PassThru -Wait
Get-Content "$dest/result.txt"
if($p.ExitCode){throw 'Widget test failed'}

