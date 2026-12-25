$ErrorActionPreference = 'Stop'
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
$codex = (Get-Command codex -CommandType Application -ErrorAction Stop).Source
$plugin = Join-Path $PSScriptRoot 'plugins\youtube-music'
$manifest = Get-Content -LiteralPath (Join-Path $plugin '.codex-plugin\plugin.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.version -ne '2.1.1') { throw 'Expected YouTube Music 2.1.1.' }
$homeDir = if ($env:CODEX_HOME) { $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($env:CODEX_HOME) } else { Join-Path $HOME '.codex' }
$cache = Join-Path $homeDir "plugins\cache\local-music\youtube-music\$($manifest.version)"
$server = Join-Path $cache 'server.mjs'
$config = Get-Content -LiteralPath (Join-Path $plugin '.mcp.template.json') -Raw | ConvertFrom-Json
$config.mcpServers.youtube_music.command = $node
$config.mcpServers.youtube_music.args = @($server)
# Both the widget and the marketplace read the generated file.
[IO.File]::WriteAllText((Join-Path $plugin '.mcp.json'), ($config | ConvertTo-Json -Depth 8))
& $codex plugin marketplace add $PSScriptRoot --json
if ($LASTEXITCODE) { throw 'Could not register local-music. Check for an existing marketplace with that name.' }
& $codex plugin add youtube-music@local-music --json
if ($LASTEXITCODE -or !(Test-Path -LiteralPath $server -PathType Leaf)) { throw 'Installation failed.' }
$installed = Get-Content -LiteralPath (Join-Path $cache '.mcp.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($installed.mcpServers.youtube_music.command -ne $node -or $installed.mcpServers.youtube_music.args[0] -ne $server) {
    throw 'Installed MCP configuration differs from the generated settings. Check the existing installation.'
}
