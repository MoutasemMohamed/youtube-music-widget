$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$tempRoot = [IO.Path]::GetTempPath()
$scratch = Join-Path $tempRoot ('music-install-test-' + [Guid]::NewGuid().ToString('N'))
$oldPath = $env:PATH
$oldAppData = $env:LOCALAPPDATA
$oldCodexHome = $env:CODEX_HOME
$oldLog = $env:MUSIC_TEST_LOG
$oldCache = $env:MUSIC_TEST_CACHE
$oldConfig = $env:MUSIC_TEST_CONFIG

function Assert($condition, [string]$message) {
    if (!$condition) { throw $message }
}
try {
    New-Item -ItemType Directory -Path $scratch | Out-Null
    $project = Join-Path $scratch 'Extracted widget'
    New-Item -ItemType Directory -Path $project | Out-Null
    foreach ($part in @('Install.ps1','plugins','widget','.agents')) {
        Copy-Item -LiteralPath (Join-Path $source $part) -Destination $project -Recurse -Force
    }
    $installer = Join-Path $project 'Install.ps1'
    $plugin = Join-Path $project 'plugins\youtube-music'
    $config = Join-Path $plugin '.mcp.json'
    if (Test-Path -LiteralPath $config) { Remove-Item -LiteralPath $config -Force }
    $env:LOCALAPPDATA = Join-Path $scratch 'LocalAppData'
    $env:CODEX_HOME = Join-Path $scratch 'CodexHome'
    $env:PATH = (Split-Path -Parent $node) + ';' + (Join-Path $env:SystemRoot 'System32')
    Assert (!(Get-Command codex -CommandType Application -ErrorAction SilentlyContinue)) 'Codex must be absent from test PATH.'

    & $installer
    $installed = Get-Content -LiteralPath $config -Raw -Encoding UTF8 | ConvertFrom-Json
    Assert ($installed.mcpServers.youtube_music.command -eq $node) 'Wrong Node executable.'
    $server = Join-Path $plugin 'server.mjs'
    Assert ($installed.mcpServers.youtube_music.args[0] -eq $server) 'Widget must call its own bundled server.'
    Assert (!(Test-Path -LiteralPath $env:CODEX_HOME)) 'Standalone installation touched Codex data.'
    $request = '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"connection_status","arguments":{}}}'
    $reply = $request | & $installed.mcpServers.youtube_music.command $installed.mcpServers.youtube_music.args[0] | ConvertFrom-Json
    Assert ($reply.id -eq 1 -and $reply.result.structuredContent.open -eq $false) 'Bundled server failed offline connection status.'
    Write-Host 'PASS: fresh standalone installation and bundled backend with no Codex.'

    $failedAsExpected = $false
    try { & $installer -WithCodex } catch {
        $failedAsExpected = $_.Exception.Message -like '*Codex CLI on PATH*'
    }
    Assert $failedAsExpected 'Missing Codex should fail only optional integration.'
    Assert (Test-Path -LiteralPath $config) 'Optional failure removed the working widget configuration.'

    # A harmless fake CLI verifies the opt-in contract without touching a real installation.
    $fake = Join-Path $scratch 'Mock CLI'
    New-Item -ItemType Directory -Path $fake | Out-Null
    $env:MUSIC_TEST_LOG = Join-Path $scratch 'calls.txt'
    $manifest = Get-Content -LiteralPath (Join-Path $plugin '.codex-plugin\plugin.json') -Raw | ConvertFrom-Json
    $env:MUSIC_TEST_CACHE = Join-Path $env:CODEX_HOME "plugins\cache\local-music\youtube-music\$($manifest.version)"
    $env:MUSIC_TEST_CONFIG = $config
    $stub = @'
@echo off
echo %*>>"%MUSIC_TEST_LOG%"
if "%1 %2"=="plugin add" (
    mkdir "%MUSIC_TEST_CACHE%"
    copy /Y "%MUSIC_TEST_CONFIG%" "%MUSIC_TEST_CACHE%\.mcp.json" >nul
)
exit /b 0
'@
    [IO.File]::WriteAllText((Join-Path $fake 'codex.cmd'), $stub, [Text.Encoding]::ASCII)
    $env:PATH = $fake + ';' + $env:PATH
    & $installer
    Assert (!(Test-Path -LiteralPath $env:MUSIC_TEST_LOG)) 'Default install invoked Codex.'
    & $installer -WithCodex
    $calls = @(Get-Content -LiteralPath $env:MUSIC_TEST_LOG)
    Assert ($calls.Count -eq 2 -and $calls[0] -like 'plugin marketplace add *' -and $calls[1] -like 'plugin add youtube-music@local-music *') 'Unexpected Codex integration commands.'
    $cached = Get-Content -LiteralPath (Join-Path $env:MUSIC_TEST_CACHE '.mcp.json') -Raw | ConvertFrom-Json
    Assert ($cached.mcpServers.youtube_music.args[0] -eq $server) 'Optional Codex plugin must share the bundled server.'
    Write-Host 'PASS: missing Codex leaves widget installed; default skips available Codex; opt-in uses expected CLI and shared backend.'
} finally {
    $env:PATH = $oldPath
    $env:LOCALAPPDATA = $oldAppData
    $env:CODEX_HOME = $oldCodexHome
    $env:MUSIC_TEST_LOG = $oldLog
    $env:MUSIC_TEST_CACHE = $oldCache
    $env:MUSIC_TEST_CONFIG = $oldConfig
    if (Test-Path -LiteralPath $scratch) {
        $resolved = (Resolve-Path -LiteralPath $scratch).Path
        $resolvedTemp = (Resolve-Path -LiteralPath $tempRoot).Path.TrimEnd('\') + '\'
        if ($resolved.StartsWith($resolvedTemp, [StringComparison]::OrdinalIgnoreCase) -and ((Split-Path -Leaf $resolved) -match '^music-install-test-[0-9a-f]{32}$')) {
            Remove-Item -LiteralPath $resolved -Recurse -Force
        }
    }
}
