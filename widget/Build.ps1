$ErrorActionPreference='Stop'
$refs=foreach($name in 'PresentationFramework','PresentationCore','WindowsBase','System.Xaml'){
 $gac=if($name -eq 'PresentationCore'){'GAC_64'}else{'GAC_MSIL'}
 $dll=Get-ChildItem "$env:windir/Microsoft.NET/assembly/$gac/$name" -Recurse -Filter "$name.dll"|Select-Object -First 1
 '/r:'+$dll.FullName
}
& "$env:windir/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /platform:x64 /target:winexe "/win32icon:$PSScriptRoot\music.ico" "/resource:$PSScriptRoot\Widget.xaml,Widget.xaml" "/out:$PSScriptRoot\MusicWidget.exe" @refs "$PSScriptRoot\Widget.cs"
if($LASTEXITCODE){throw 'Build failed'}


