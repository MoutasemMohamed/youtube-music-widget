$ErrorActionPreference = 'Stop'
$profile = Join-Path $env:LOCALAPPDATA 'LocalMusic\YouTubeMusic-v2\Brave'
$brave = @($env:ProgramFiles, $env:LOCALAPPDATA) | ForEach-Object {
    Join-Path $_ 'BraveSoftware\Brave-Browser\Application\brave.exe'
} | Where-Object {Test-Path -LiteralPath $_} | Select-Object -First 1
if (!$brave) { throw 'Brave was not found.' }
function Get-MusicBrowser {
    Get-CimInstance Win32_Process -Filter "Name='brave.exe'" | Where-Object {
        $_.CommandLine -like "*$profile*" -and $_.CommandLine -notmatch '--type='
    }
}
$running = Get-MusicBrowser
if ($running.CommandLine -match '--remote-debugging-pipe') {
    $config = Get-Content (Join-Path $PSScriptRoot '.mcp.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $runtime = $config.mcpServers.youtube_music.command
    $server = Join-Path $PSScriptRoot 'server.mjs'
    $reply = '{"jsonrpc":"2.0","method":"tools/call","id":1,"params":{"name":"close_player","arguments":{}}}' | & $runtime $server | ConvertFrom-Json
    if ($reply.result.structuredContent.open -ne $false) { throw 'Close the dedicated player first.' }
    for ($i=0; $i -lt 15 -and (Get-MusicBrowser); $i++) { Start-Sleep -Milliseconds 600 }
    if (Get-MusicBrowser) { throw 'The dedicated Brave profile is still running. Close its windows and retry.' }
}
Start-Process -FilePath $brave -ArgumentList @("--user-data-dir=`"$profile`"", '--new-window', 'https://music.youtube.com/')
Write-Output 'Sign in to YouTube Music in the new Brave window, then close that window before using the player.'
