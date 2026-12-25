param(
    [switch]$WithCodex
)
$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (!$node) { throw 'Node.js 20 or newer is required. Install it from https://nodejs.org/ and reopen PowerShell.' }
$version = (& $node --version).Trim()
if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 20) {
    throw 'Node.js 20 or newer is required.'
}
$plugin = Join-Path $PSScriptRoot 'plugins\youtube-music'
$server = Join-Path $plugin 'server.mjs'
$widget = Join-Path $PSScriptRoot 'widget\MusicWidget.exe'
foreach ($required in @($server, $widget, (Join-Path $plugin 'MusicWindow.exe'), (Join-Path $plugin 'vendor\package\index.mjs'))) {
    if (!(Test-Path -LiteralPath $required -PathType Leaf)) {
        throw "Missing release file: $required. Extract the entire release before installing."
    }
}
$config = Get-Content -LiteralPath (Join-Path $plugin '.mcp.template.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$config.mcpServers.youtube_music.command = $node
$config.mcpServers.youtube_music.args = @($server)
# The widget always uses the bundled backend, not Codex's cache.
# UTF-8 without BOM works with both Windows PowerShell and PowerShell 7.
[IO.File]::WriteAllText((Join-Path $plugin '.mcp.json'), ($config | ConvertTo-Json -Depth 8), [Text.UTF8Encoding]::new($false))
Write-Host 'Standalone widget installed. Launch widget\MusicWidget.exe.'
if (!$WithCodex) {
    Write-Host 'Codex is optional. To add its integration later, run .\Install.ps1 -WithCodex.'
    return
}

# Explicit opt-in: do not touch Codex for ordinary widget installations.
$codex = (Get-Command codex -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (!$codex) { throw 'The standalone widget is installed, but Codex integration requires the Codex CLI on PATH.' }
$manifest = Get-Content -LiteralPath (Join-Path $plugin '.codex-plugin\plugin.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$homeDir = if ($env:CODEX_HOME) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($env:CODEX_HOME) } else { Join-Path $HOME '.codex' }
$cache = Join-Path $homeDir "plugins\cache\local-music\youtube-music\$($manifest.version)"

& $codex plugin marketplace add $PSScriptRoot --json
if ($LASTEXITCODE) { throw 'Widget installed; could not register local-music. Check for an existing marketplace with that name.' }
& $codex plugin add youtube-music@local-music --json
if ($LASTEXITCODE -or !(Test-Path -LiteralPath (Join-Path $cache '.mcp.json') -PathType Leaf)) {
    throw 'Widget installed; the optional Codex plugin installation failed.'
}
$installed = Get-Content -LiteralPath (Join-Path $cache '.mcp.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($installed.mcpServers.youtube_music.command -ne $node -or $installed.mcpServers.youtube_music.args[0] -ne $server) {
    throw 'Widget installed; the cached Codex settings differ. Remove the old youtube-music@local-music plugin and run this command again.'
}
Write-Host 'Optional Codex integration installed. Start a new Codex chat to use it.'