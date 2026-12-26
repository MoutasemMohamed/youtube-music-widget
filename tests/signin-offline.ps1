$ErrorActionPreference='Stop'
$source=Split-Path -Parent $PSScriptRoot
$temp=[IO.Path]::GetTempPath()
$scratch=Join-Path $temp ('music-signin-test-'+[Guid]::NewGuid().ToString('N'))
$oldAppData=$env:LOCALAPPDATA
$oldCodexHome=$env:CODEX_HOME
$capture=[System.Collections.Generic.List[object]]::new()
# Never open a real browser or inspect running user browsers in this test.
function Start-Process([string]$FilePath,[string[]]$ArgumentList){
    $capture.Add(@{FilePath=$FilePath;ArgumentList=$ArgumentList})
}
function Get-CimInstance([string]$ClassName,[string]$Filter){ return }
try{
    New-Item -ItemType Directory -Path $scratch | Out-Null
    $project=Join-Path $scratch 'Extracted widget'
    New-Item -ItemType Directory -Path $project | Out-Null
    foreach($part in @('Install.ps1','plugins','widget')){
        Copy-Item -LiteralPath (Join-Path $source $part) -Destination $project -Recurse -Force
    }
    $env:LOCALAPPDATA=Join-Path $scratch 'LocalAppData'
    $env:CODEX_HOME=Join-Path $scratch 'CodexHome'
    & (Join-Path $project 'Install.ps1')
    $plugin=Join-Path $project 'plugins\youtube-music'
    $runtime=(Get-Content -LiteralPath (Join-Path $plugin '.mcp.json') -Raw | ConvertFrom-Json).mcpServers.youtube_music.command
    $selected=& $runtime (Join-Path $plugin 'browser.mjs') --describe | ConvertFrom-Json
    if ($LASTEXITCODE -or !$selected.executable){throw 'This smoke test requires one supported installed browser.'}
    & (Join-Path $plugin 'SignIn.ps1')
    if(!$capture[0] -or $capture[0].FilePath -ne $selected.executable){throw 'Sign-in did not select the same browser as playback.'}
    $profileArg='--user-data-dir="'+$selected.profile+'"'
    if($capture[0].ArgumentList -notcontains $profileArg -or !$selected.profile.StartsWith($env:LOCALAPPDATA)){throw 'Wrong sign-in profile.'}
    if($capture[0].ArgumentList -notcontains 'https://music.youtube.com/'){throw 'Wrong sign-in destination.'}
    if($capture[0].ArgumentList -contains '--remote-debugging-pipe'){throw 'Sign-in must not use the automated player.'}
    Write-Host 'PASS sign-in uses the exact detected browser and its isolated profile without automation.'
} finally {
    $env:LOCALAPPDATA=$oldAppData
    $env:CODEX_HOME=$oldCodexHome
    if(Test-Path -LiteralPath $scratch){
        $resolved=(Resolve-Path -LiteralPath $scratch).Path
        $resolvedTemp=(Resolve-Path -LiteralPath $temp).Path.TrimEnd('\')+'\'
        if($resolved.StartsWith($resolvedTemp,[StringComparison]::OrdinalIgnoreCase) -and ((Split-Path -Leaf $resolved) -match '^music-signin-test-[0-9a-f]{32}$')){
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}