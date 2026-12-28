# YouTube Music Widget for Windows

**Release 2.1 (widget/backend version 2.2.5)** adds a current-song option to both playlist buttons and waits for the playlist picker to load. It keeps the normal Song status when a video is unavailable or the player confirms a return to the same song. The volume slider ignores brief resets and keeps the latest adjustment. The timeline clears while the next track loads.

**Release 2.0 (widget/backend version 2.2.2):** one-tab playback, improved Song/Video picture-in-picture eligibility, safer shutdown and revision-aware helper migration. [Release 1.0](https://github.com/MoutasemMohamed/youtube-music-widget/releases/tag/v1.0) and [Release 2.0](https://github.com/MoutasemMohamed/youtube-music-widget/releases/tag/v2.0) remain available.

Control YouTube Music from a small desktop widget or from Codex. Search in Arabic or English, manage Up next, and set a sleep timer. Both interfaces share a dedicated browser player that runs in the background.

The screenshots below use synthetic widget test data, not a connected account.

<p align="center"><img src="docs/mini.png" width="308" alt="Mini player with track title and playback controls"></p>
<p align="center"><img src="docs/compact.png" width="378" alt="Compact widget with playback controls and search"></p>

## Setup

### Standalone widget (no Codex or ChatGPT account required)

You need 64-bit Windows, [Node.js 20 or newer](https://nodejs.org/) and one supported browser: Microsoft Edge, Google Chrome or Brave. Brave is not required. Download and extract the [portable ZIP from Release 2.1](https://github.com/MoutasemMohamed/youtube-music-widget/releases/tag/v2.1), or clone the repository with Git. Make sure Node is on PATH, then open PowerShell in the extracted project directory.

```powershell
.\Install.ps1
.\widget\MusicWidget.exe
```

The widget automatically chooses your Windows default HTTPS browser if it is supported and installed. Otherwise it tries Edge, then Chrome, then Brave. Your standard browsing profile and Windows defaults are never changed. Each supported browser has its own dedicated music profile. If the default changes, close the dedicated player before starting it again; you may need to sign in in the new browser.

The installer generates the local, Git-ignored MCP configuration for the bundled Node.js backend. It does not look for or install Codex. Keep the whole project directory in place. If you move it, rerun the installer to refresh the local paths.

### Optional Codex integration

If you already use Codex, install its CLI with local plugin marketplace support and ensure it is on PATH. Then run:

```powershell
.\Install.ps1 -WithCodex
```

This registers the local-music marketplace and installs youtube-music@local-music. Both the desktop widget and the optional Codex plugin use the bundled server and share the dedicated browser player. Start a new Codex chat to use the integration. If you only want the widget, skip this step.

For library and playlist access, run `.\plugins\youtube-music\SignIn.ps1`. **This closes the dedicated player.** Sign in privately with Google in the selected browser window, then close that window before playing music. Check Premium separately in YouTube Music. Keep the player interface in English so the plugin can find its menus.

## Using the widget

- **Play** by typing a song and artist and pressing Enter. Song searches and playback reuse one dedicated YouTube Music tab. A newer search cancels the previous lookup. Changing songs navigates away from the old song, even if the replacement search finds no match.
- **Video** (screen icon) opens a movable picture-in-picture window for the current song using the same tab. The button is unavailable during ads or when YouTube Music has no genuinely available native Video format or confirmed video-only media. Album art inside a rectangular HTML video element is not treated as a video. The browser may still deny PiP. Choose **Song** (music notes) to close the window and switch back to the audio version when available. For a video-only recording this hides the picture and leaves the same recording playing. A new search can close the floating window. Use Video again on the next track.
- **Shrink** with the minus button. Drag the strip to move it and double-click the title to expand.
- **Set a sleep timer** with the clock. It pauses the dedicated player while the computer is awake.
- **Close** or press Alt+F4 to stop the dedicated player and exit. If shutdown cannot be confirmed, the widget stays open with a retry message. Choose **⋯ → Minimize** to keep listening, or **⋯ → Stop and close player** to stop playback and keep the widget open.
- **Idle warning** works while the widget is open, including when minimized. After an hour with the background player paused or stopped and no widget interaction, a popup gives you five minutes to select **Continue**. This starts a fresh hour without resuming a paused song. If the countdown expires and the player is still idle, only the dedicated player closes. The widget stays ready for a new search. Playing music, ads, an active sleep timer or a visible player prevent the idle shutdown.
- **Memory use** is designed to be lower by reusing the playback tab. Actual active-playback memory depends on the browser and media. Library, history and recommendation requests use a temporary page that closes afterward. The widget checks playback without a separate Node monitor and releases its command helper between uses. Starting the widget alone does not launch a browser.

After an upgrade, exit the old widget and reopen it from the desktop shortcut. The first new song request closes an older dedicated helper before starting the updated one. Updated clients coordinate startup and newest playback intent across processes; legacy installed clients do not participate until updated. The browser profile and sign-in are preserved.

<p align="center">
  <img src="docs/queue.png" width="378" alt="Up next panel with queue actions">
  <img src="docs/playlists.png" width="378" alt="Playlists panel with a playlist name field and save actions">
</p>

For either panel, type the song and artist in the main search box **without pressing Enter**. The buttons use the best search match. Click the active tab again to collapse it.

**Up next** requires active playback. Choose **Play next** or **Add to queue**, or refresh and select a different track to play or remove. Only loaded rows are available. If the queue changes, refresh before trying again.

**Playlists** uses the account signed in to the dedicated player. Leave the search box empty to save the current song, or type a song and artist without pressing Enter to use the best match. Check the selection displayed in Playlists. Enter a playlist name and choose **Create private playlist** to start one with that song, or **Add song** to save it to an existing playlist with a unique name. Creation stops if the player cannot confirm Private visibility. Check any unconfirmed result before retrying. The default browser may use a different account.

## Playback issues

Playback can stall near one minute on some setups. If it does, pause the track and choose **⋯ → Continue on YouTube in browser**. This opens regular YouTube about two seconds before the paused position. It requires a track with a known duration, no ad, and no active sleep timer. Control playback in the browser afterward. Availability depends on the site and browser session.

## Build and test

The widget executable is included. To rebuild it, close the widget and run `.\widget\Build.ps1` with the Windows .NET Framework compiler and WPF assemblies installed. Run the offline checks from the repository root in PowerShell 7.

```powershell
.\tests\install-offline.ps1
node tests/browser-selection.mjs
node tests/protocol.mjs
node tests/account-state.mjs
node tests/catalog-memory.mjs
node tests/single-tab.mjs
node tests/session-upgrade.mjs
node tests/startup-singleton.mjs
node tests/video-mode.mjs
node tests/media-transition.mjs
node tests/playlist-dialog.mjs
node tests/queue-guards.mjs
node tests/logger-test.mjs
.\tests\widget-offline.ps1
.\tests\widget-idle.ps1
.\tests\widget-collections-test.ps1
.\tests\widget-close.ps1
```

To smoke-test an installed browser against a local synthetic page without streaming, run the following with the browser executable path:

~~~powershell
node tests/browser-launch-offline.mjs "C:\path\to\browser.exe"
node tests/player-browser-offline.mjs "C:\path\to\browser.exe"
node tests/video-browser-offline.mjs "C:\path\to\browser.exe"
node tests/playback-continuity-offline.mjs "C:\path\to\browser.exe"
.\tests\signin-offline.ps1
~~~

These use fresh profiles and verify browser window controls, the unrelated-process guard, simulated player controls and isolated sign-in selection.

The continuity test uses two local silent PCM blobs, advances the browser media position beyond 59 seconds, verifies a natural move into the second item in the same tab, and closes the isolated browser. These checks do not verify upstream YouTube streaming, Premium access, real-site ads/format availability, or account changes.

## Privacy and removal

Search and playback requests go to YouTube Music. Codex tool results may include track metadata and requested library information. The local Node helper uses a Windows named pipe. Keep the dedicated browser profile, local mixes and any opt-in diagnostic logs under `%LOCALAPPDATA%\LocalMusic\YouTubeMusic-v2` private.

To uninstall the standalone widget, close the dedicated player and widget and delete the extracted project folder. Your local profile and settings remain separate. If you enabled the optional Codex integration, remove its plugin and marketplace only if you no longer use them.

```powershell
codex plugin remove youtube-music@local-music
codex plugin marketplace remove local-music
```

## Disclaimer for unofficial modifications

This repository is the official source of the YouTube Music Widget. Any changes made outside this repository, including modified builds or redistributed copies, are unofficial unless explicitly approved by the repository owner.

Anyone who modifies or redistributes a modified version is responsible for their own changes and any consequences arising from them, including malfunction, security or privacy issues, and data loss. To the extent permitted by applicable law, the original repository owner and maintainer are not responsible for damage or issues caused by third-party modifications. Modified versions should be clearly identified as unofficial and must not be represented as an official release.

This independent project bundles Playwright Core. See its [LICENSE](plugins/youtube-music/vendor/package/LICENSE), [NOTICE](plugins/youtube-music/vendor/package/NOTICE) and [third-party notices](plugins/youtube-music/vendor/package/ThirdPartyNotices.txt).

**2.2.2 format eligibility:** only real interactive, enabled site format controls are used for Song/Video switching; false selected attributes and placeholder album-art rectangles are ignored. Video-only PiP requires explicit matching in-page video metadata. Uncertain availability fails closed rather than opening album art.
