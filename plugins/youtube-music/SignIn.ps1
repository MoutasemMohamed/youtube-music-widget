$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath (Join-Path $PSScriptRoot '.mcp.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$runtime = $config.mcpServers.youtube_music.command
$server = Join-Path $PSScriptRoot 'server.mjs'
$browser = & $runtime (Join-Path $PSScriptRoot 'browser.mjs') --describe | ConvertFrom-Json
if ($LASTEXITCODE -or !$browser.executable -or !$browser.profile) { throw 'No supported browser was found.' }

function Invoke-PlayerTool([string]$name) {
    $request = @{jsonrpc='2.0';method='tools/call';id=1;params=@{name=$name;arguments=@{}}} | ConvertTo-Json -Depth 4 -Compress
    $reply = $request | & $runtime $server | ConvertFrom-Json
    if ($LASTEXITCODE -or $reply.error -or $reply.result.isError) { throw "Could not complete $name for the dedicated music player." }
    $reply.result.structuredContent
}
function Get-MusicBrowser {
    $exe = [IO.Path]::GetFileName($browser.executable)
    $profilePattern = [Regex]::Escape($browser.profile)
    Get-CimInstance Win32_Process -Filter "Name='$exe'" | Where-Object {
        $_.CommandLine -match $profilePattern -and $_.CommandLine -notmatch '--type='
    }
}
# A running player may still use the previous Windows default. Close it via its own IPC,
# never by stopping the user's ordinary browser.
$status = Invoke-PlayerTool 'connection_status'
$running = Get-MusicBrowser
if ($status.open -or $running.CommandLine -match '--remote-debugging-pipe') {
    if ((Invoke-PlayerTool 'close_player').open -ne $false) { throw 'Close the dedicated player first.' }
    for ($i=0; $i -lt 15 -and (Get-MusicBrowser); $i++) { Start-Sleep -Milliseconds 600 }
    if ((Get-MusicBrowser).CommandLine -match '--remote-debugging-pipe') { throw 'The dedicated music profile is still running. Close its windows and retry.' }
}
Start-Process -FilePath $browser.executable -ArgumentList @("--user-data-dir=$([char]34)$($browser.profile)$([char]34)", '--new-window', '--no-default-browser-check', 'https://music.youtube.com/')
Write-Output "Sign in privately to YouTube Music in the dedicated $($browser.name) window, then close that window before using the player."