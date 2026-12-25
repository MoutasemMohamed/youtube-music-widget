# YouTube Music Widget for Windows

Control YouTube Music from a small desktop widget or from Codex. Search in Arabic or English, manage Up next, and set a sleep timer. Both interfaces share a dedicated Brave player that runs in the background.

<p align="center"><img src="docs/mini.png" width="308" alt="Mini player with track title and playback controls"></p>
<p align="center"><img src="docs/compact.png" width="378" alt="Compact widget with playback controls and search"></p>

## Setup

Use 64-bit Windows with Brave, PowerShell 7, Node.js 20 or newer, and a Codex CLI that supports local plugin marketplaces. Make sure `node.exe` and `codex` are on your PATH. Download and extract the repository or clone it with Git. In PowerShell 7, run the following commands, skipping the first two if you already opened the project folder.

```powershell
git clone https://github.com/MoutasemMohamed/youtube-music-widget.git
Set-Location youtube-music-widget
.\Install.ps1
.\widget\MusicWidget.exe
```

The installer registers the `local-music` marketplace and installs `youtube-music@local-music`. It fills in the local Node and server paths from `plugins/youtube-music/.mcp.template.json` and writes a Git-ignored `.mcp.json` beside it. Keep the project folder in place. Start a new Codex chat to use the plugin.

For library and playlist access, run `.\plugins\youtube-music\SignIn.ps1`. **This closes the dedicated player.** Sign in privately with Google in the Brave window, then close that window before playing music. Check Premium separately in YouTube Music. Keep the player interface in English so the plugin can find its menus.

## Using the widget

- **Play** by typing a song and artist and pressing Enter. If a search is loading, the most recent pending search runs next.
- **Shrink** with the minus button. Drag the strip to move it and double-click the title to expand. The pin keeps the widget on top.
- **Set a sleep timer** with the clock. It pauses the dedicated player while the computer is awake.
- **Close** the widget to keep listening. Choose **⋯ → Stop and close player** to stop playback too.

<p align="center">
  <img src="docs/queue.png" width="378" alt="Up next panel with queue actions">
  <img src="docs/playlists.png" width="378" alt="Playlists panel with a playlist name field and save actions">
</p>

For either panel, type the song and artist in the main search box **without pressing Enter**. The buttons use the best search match. Click the active tab again to collapse it.

**Up next** requires active playback. Choose **Play next** or **Add to queue**, or refresh and select a different track to play or remove. Only loaded rows are available. If the queue changes, refresh before trying again.

**Playlists** changes the signed-in account. Enter a name and choose **Create private playlist** to start one with the song, or **Add song** for an existing playlist with a unique name. Check any unconfirmed result before retrying. The default browser may use a different account.

## Playback issues

Playback can stall near one minute on some setups. If it does, pause the track and choose **⋯ → Continue on YouTube in browser**. This opens regular YouTube about two seconds before the paused position. It requires a track with a known duration, no ad, and no active sleep timer. Control playback in the browser afterward. Availability depends on the site and browser session.

## Build and test

The widget executable is included. To rebuild it, close the widget and run `.\widget\Build.ps1` with the Windows .NET Framework compiler and WPF assemblies installed. Run the offline checks from the repository root in PowerShell 7.

```powershell
node tests/protocol.mjs
node tests/account-state.mjs
node tests/queue-guards.mjs
node tests/logger-test.mjs
.\tests\widget-offline.ps1
.\tests\widget-collections-test.ps1
```

These checks do not verify live streaming, Premium access, or account changes.

## Privacy and removal

Search and playback requests go to YouTube Music. Codex tool results may include track metadata and requested library information. The local Node helper uses a Windows named pipe. Keep the dedicated browser profile, local mixes and any opt-in diagnostic logs under `%LOCALAPPDATA%\LocalMusic\YouTubeMusic-v2` private.

To uninstall, close the dedicated player and widget. Remove the marketplace only if you no longer use it.

```powershell
codex plugin remove youtube-music@local-music
codex plugin marketplace remove local-music
```

This independent project bundles Playwright Core. See its [LICENSE](plugins/youtube-music/vendor/package/LICENSE), [NOTICE](plugins/youtube-music/vendor/package/NOTICE) and [third-party notices](plugins/youtube-music/vendor/package/ThirdPartyNotices.txt).
