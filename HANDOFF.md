# Brody's Server Setter Upper (BSSU): technical handoff

(The code calls it "the hub" internally. The program used to be named "Game Server Hub", and some internal names such as `GameServerHub.cs` and the `gsh-theme` localStorage key keep that old name.)

Read this before changing anything. It explains how the project is built, how it starts, where state lives, and how to debug and extend it. Give this file to an AI or a developer as the starting context.

---

## 1. What it is
A **local web control panel** for game servers on one Windows PC (Windows 11, Node.js 24, user is not an admin).

- Backend: `hub/server.js`, **plain Node.js with zero npm dependencies** (built-ins plus global `fetch` only). Keep it that way: no `npm install` is needed to run it.
- Frontend: static files in `hub/public/` (`index.html`, `hub.css`, `hub.js`) in vanilla JS with hash routing. No build step.
- Desktop app: `hub/app/BSSU.exe` is a tiny C# WinForms + WebView2 window that shows `http://localhost:8765`. Its icon comes from `hub/launcher/brand.jpg` (the user's picture), which is also `public/brand.png` (sidebar logo) and `public/favicon.ico`.
- Installer: `dist/BSSU-Setup.exe` (source `hub/installer/Setup.cs`) is one exe with the hub and a portable Node.js embedded, for sending to friends. See section 13.
- Games: one module per game in `hub/games/` (`palworld`, `minecraft`, `terraria`, `cs2`, `gmod`, `tf2`, `rust`, `zomboid`, `hytale`, `subnautica`).
- Binds to `127.0.0.1:8765` only. It rejects requests whose `Host` header isn't localhost (DNS-rebinding guard) and rejects cross-origin POSTs. There's no login because it's local-only. **Don't** bind to `0.0.0.0` without adding authentication.

## 2. Folder layout (`E:\GameServers`)
```
hub/
  server.js            HTTP API, instance management, process control, backups, files, SSE events
  lib/util.js          paths, download/extract (Windows tar.exe), run(), SteamCMD, ensureJava (Adoptium), key=value file read/write
  lib/content.js       generic tracking of installed mods/plugins: files per item, enable/disable (move to data/disabled), remove
  lib/source.js        everything CS2, Garry's Mod and TF2 share: start/stop, modes, maps, server.cfg, plugins
  lib/rcon.js          Source RCON, and Rust's WebSocket RCON
  lib/workshop.js      Steam Workshop search, details, collections and downloads (no Steam account)
  lib/gma.js           unpacks Garry's Mod addons (.gma, also the old LZMA ones)
  games/<game>.js      game modules (interface in section 5)
  public/              UI (index.html, hub.css, hub.js, favicon.ico)
  launcher/            GameServerHub.cs + build.ps1 (builds hub/app/Game Server Hub.exe) + hub.ico
  app/                 built desktop app + WebView2 DLLs
  start-hub.vbs        starts `node server.js` with no console window
  data/                ALL hub state (see section 4)
  legacy/              the original Palworld-only panel (unused, kept for reference)
servers/<id>/          one folder per server instance (game files, worlds, mods)
backups/<id>/<timestamp>_<tag>/   world backups
tools/steamcmd/        SteamCMD (Palworld install, Terraria Workshop downloads)
tools/java/<major>/    Java runtimes downloaded on demand (Temurin JRE)
tools/webview2-sdk/    WebView2 SDK from NuGet (only needed to rebuild the exe)
README.md              user-facing guide
HANDOFF.md             this file
```

## 3. How it starts
1. A shortcut in the user's **Startup folder**, `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Brody's Server Setter Upper (background).lnk`, runs `wscript.exe "<root>\hub\start-hub.vbs"` at logon. The VBS runs `node server.js` hidden, using the bundled `tools\node\node.exe` if present, otherwise the system Node.
   - It's switched on and off in **Hub settings → Startup** (`GET/POST /api/startup`), which no admin rights are needed for. Older setups used a Task Scheduler task called "Game Server Hub". Changing the startup setting removes that task, and on this PC it has already been replaced by the shortcut.
2. On startup `server.js` listens on port 8765, cleans `data/tmp`, and starts servers. **"Start when PC starts" (`autoStart`) servers start only when the hub was launched with `--boot`**, which the Startup shortcut passes (`start-hub.vbs` forwards its arguments to node). Opening the app or restarting the hub never auto-starts them. `/api/restart-hub` saves the list of running servers to `data/resume.json`, and the next hub (within 10 minutes) brings back only those. Servers start 2 seconds apart. The hub also refreshes the version-list cache after 15 seconds, downloads game icons if they're missing, starts the playit agent if that mode is set up, and starts the No-IP updater.
3. The desktop app (`BSSU.exe`) checks `http://127.0.0.1:8765/api/hub`. If that fails it runs `start-hub.vbs`, waits up to 30 seconds, then opens the window. Closing the window doesn't stop the hub or the servers.
4. **To restart the hub** (for example after changing code): `POST /api/restart-hub`. It stops the servers gracefully, waits for the old process to exit, then starts a new hub. The helper is launched through WMI (`Win32_Process.Create`) because a normal detached child process gets killed along with node's job object. Manual alternative: stop the node process, then open the Startup shortcut.

## 4. State and config files (`hub/data/`)
| File | Contents |
|---|---|
| `instances.json` | Array of server instances: `{id, game, name, flavor, version, dir, port, maxPlayers, autoStart, autoRestart, backupOnStart, keepBackups, …game-specific}`. Minecraft adds `memoryMB, jvmArgs, eulaAccepted, java, launch:{jar|argsFile}, build`. Terraria adds `launch:{exe|dotnet}`. Palworld adds `launchArgs`. |
| `hub.json` | `{port: 8765, curseforgeKey, setupDone, network: 'portforward'\|'playit'\|'lan', forwardedPorts: [..], defaultPorts: {game: port}, noip: {enabled, hostname, username, password}, theme: {preset, vars: {'--accent': '#hex', ...}, radius, fontSize, icons: 'real'\|'letters'}}`. Keys and passwords are typed in by the user and stored only here. `GET /api/hub` hides the CurseForge key and the No-IP settings. |
| `icons/<game>-icon.*`, `<game>-header.jpg` | Real game icons and art: Steam's public app info for Palworld (1623730) and Terraria (105600), the minecraft.net favicon for Minecraft. Served at `/icons/<game>` and `/icons/<game>-header` (see `lib/icons.js`). |
| `playit/secret.txt`, `playitd.log` | playit.gg agent secret (created when the user approves the agent) and its log |
| `packs/` | Modpack files kept while a new server installs, then deleted |
| `instances/<id>/content.json` | Installed mods/plugins for that instance: `{id, name, source, version, icon, url, files:[paths relative to instance dir], enabled, kind, tags, modName?}` |
| `instances/<id>/pid.json` | PID of the last started server process (used to kill leftovers after a crash of the hub) |
| `instances/<id>/world-names.json` | Palworld only: friendly names for world GUIDs |
| `disabled/<id>/<itemId>/…` | Files of disabled mods, moved here with the same relative paths |
| `cache/versions-<game>-<flavor>.json` | Saved version lists for offline use: `{savedAt, versions}` |
| `hub.log` | Hub log (panel messages, errors, commands; not raw server output) |
| `webview2/` | Desktop app browser profile |
| `tmp/` | Downloads and extraction staging (wiped on start) |

Migration: if `instances.json` doesn't exist and `servers/palworld/PalServer.exe` does, a `palworld` instance is created from the old panel's `data/config.json`, keeping port 25565, 32 players and autoStart.

## 5. Game module interface (`hub/games/*.js`)
Each module exports:
```
id, name, description, defaultPort, protocol ('UDP'|'TCP'), maxPlayersLimit
flavors: [{id, name, description, content: 'mods'|'plugins'|null}]
versions(flavor) -> [{id, label}]          newest first; the server caches it (section 7)
defaults(flavor) -> {maxPlayers, ...}       merged into a new instance
install(inst, ctx)                          download/update server files; may set inst.launch / inst.java etc.
installed(inst) -> bool
launch(inst, ctx) -> {cmd, args, cwd, env?} the process to spawn (stdin is piped for console commands)
ready: RegExp                               stdout line meaning "server is up" (state starting -> running)
probeReady?(inst)                           optional poll (Palworld: REST API answers)
stop(inst, ctx)                             graceful stop (send 'stop'/'exit', or REST). The core force-kills after 60 s
command(inst, cmd, ctx)                     run a console command
quickCommands, help, broadcast(msg)->cmd, playerActions?
stats(inst, ctx) -> {players, maxPlayers, fps?, day?, version}
players(inst, ctx) -> [{name, id, detail?}], kick(inst,id,ctx), ban(inst,id,ctx)
settings: { get(inst) -> [{key,label,type:'bool'|'num'|'text'|'select'|'raw',value,options?,optionLabels?,quick,order}] | null,
            set(inst, {key: uiValue}) }
onOptionsChanged?(inst)
worlds: { createFields, list(inst)->[{id,name,active,size,modified,pending?}], create(inst,opts)->{id,note}, activate, remove, rename?, dir(inst,id) }
backupDir(inst) -> folder copied for backups (the active world / save folder)
content: { label, sources(inst,hub)->[{id,name,description,needsKey?,sorts?,filters?}], banner(inst), search(inst,source,q,hub,{page,sort,filter})->{items,page,pages,total},
           install(inst,source,item,ctx,hub), installFile(inst,file,filename,meta,ctx), accept, untracked(inst),
           configFiles(inst,item)->[relative paths], onToggle?, onRemove? }
```
Optional keys: `letter`, `color`, `steamIcon`; `portSpan` (how many ports in a row one server uses) and `extraPorts: [{offset, protocol}]`; `createFields` + `applyCreate(inst, o)` (extra questions in New server); `worldsUi` (renames the Worlds tab, for example to Maps); `notice(inst)` (a banner such as Hytale's sign-in link); `liveContent` (plugins work without a restart); `content.onConfigSaved` (reload a plugin after its settings are saved); `sizeNote`, `howto`, `connect`.

`ctx` (from `ctxFor(inst)` in server.js) provides: `log(line, kind)`, `send(line)` (write to the server's stdin), `capture(cmd, untilRegex, timeoutMs)` (send a command and collect the following output lines), and `cache` (a per-run object).

**Adding a game:** write `games/<newgame>.js` that implements the interface, add it to `GAMES` at the top of `server.js`, and add its Steam id (or icon link) to `lib/icons.js` and its port to `Game.All` in `installer/Setup.cs`. Nothing else in the UI is game-specific.

## 6. Per-game details
### Palworld (`games/palworld.js`)
- Install: SteamCMD `+app_update 2394010 validate` into the instance dir.
- Launch: `Pal/Binaries/Win64/PalServer-Win64-Shipping-Cmd.exe Pal -port=<port> -players=<n> <launchArgs>`. It's launched directly, not through `PalServer.exe`, so the hub owns the real process.
- Settings: `Pal/Saved/Config/WindowsServer/PalWorldSettings.ini`, a single `OptionSettings=(...)` line. The parser handles quotes and nested parentheses. If that file is empty, `DefaultPalWorldSettings.ini` is used as the template. `ensureSettings` forces `RCONEnabled=True`, `RESTAPIEnabled=True`, `PublicPort=<port>`, `ServerPlayerMaxNum=<maxPlayers>`, and a random `AdminPassword` if empty.
- Control: REST API `http://127.0.0.1:<RESTAPIPort|8212>/v1/api/*` (basic auth `admin:<AdminPassword>`) for info, metrics, players, save, shutdown, kick and ban. RCON (port 25575) for raw console commands. The REST API is the fallback if RCON fails.
- Worlds: `Pal/Saved/SaveGames/0/<GUID>/`. The active world is `DedicatedServerName=<GUID>` in `GameUserSettings.ini` under `[/Script/Pal.PalGameLocalSettings]`. "New world" writes a fresh random GUID; the game creates it on the next start.
- Mods: `placeMod()` detects what an archive contains: a `Pal/…` mirror (copied as-is), the UE4SS loader (`UE4SS.dll` / `dwmapi.dll`, which go to `Win64`), UE4SS Lua mods (a folder containing `Scripts/main.lua` goes to `Win64/ue4ss/Mods/<name>/` plus `enabled.txt`), and `.pak/.ucas/.utoc` files (`Content/Paks/~mods`, or `LogicMods`). The catalog is Thunderstore (`/c/palworld/api/v1/package/`). UE4SS comes from the GitHub `UE4SS-RE/RE-UE4SS` latest release (`UE4SS_v*.zip`).
- The original instance uses **port 25565 UDP** (the user's choice). New Palworld instances default to 8211.

### Minecraft (`games/minecraft.js`)
- Versions and downloads:
  - Vanilla: Mojang `piston-meta` manifest.
  - Paper: `fill.papermc.io/v3` (`builds/latest` → `downloads['server:default'].url`).
  - Purpur: `api.purpurmc.org/v2`.
  - Fabric: `meta.fabricmc.net/v2/.../server/jar`.
  - Forge: `promotions_slim.json` + maven installer `--installServer`.
  - NeoForge: `maven.neoforged.net` metadata + installer.
  - NeoForge to Minecraft version mapping is `neoToMc()`. Versions 26+ use `26.x.y.build`; older ones use `21.1.x` for 1.21.1.
- Java: `javaFor(mc)` reads `javaVersion.majorVersion` from Mojang's version JSON. `ensureJava(major)` uses a matching system JDK under `C:\Program Files\{Eclipse Adoptium,Java,Microsoft,Zulu}` (this PC has 17 and 25), or downloads Temurin into `tools/java/<major>`.
- Launch: `java -Xms… -Xmx<memoryMB> <jvmArgs> (-jar server.jar | @libraries/…/win_args.txt) nogui`. Forge and NeoForge use the args file.
- **EULA:** the server refuses to start until `inst.eulaAccepted` is true. Only the user may tick it, in the create wizard, the Overview banner or Options. `eula.txt` is written at launch. **Never accept it on the user's behalf.**
- Console: stdin. Players: `list`, parsed from "There are X of a max of Y players online: a, b".
- Settings: `server.properties` via `readKV/writeKV`, which preserve comments and order. It only exists fully after the first start.
- Worlds: folders containing `level.dat`. The active world is `level-name`. "New world" sets `level-name`, `level-seed` and `level-type`.
- Content: `mods/` for Fabric/Forge/NeoForge, `plugins/` for Paper/Purpur.
  - Modrinth API v2 (search facets: project_type, loader category, version, server_side). Required dependencies are installed recursively.
  - CurseForge API v1 needs the `x-api-key` from `hub.json`: classId 6 = mods, 5 = Bukkit plugins; modLoaderType 1 = Forge, 4 = Fabric, 6 = NeoForge. If `downloadUrl` is null the author blocks outside downloads; see 12h.
  - Hangar API v1.
  - Spiget, for SpigotMC. External and premium resources can't be auto-downloaded; the UI says so.

### Terraria (`games/terraria.js`)
- Vanilla: `terraria.org/api/get/dedicated-servers-names` and `/api/download/pc-dedicated-server/<file>`. Only the zip's `*/Windows/` folder is copied. Exe: `TerrariaServer.exe`.
- tModLoader: GitHub `tModLoader/tModLoader` latest `tModLoader.zip`. Run as `dotnet tModLoader.dll -server -nosteam -modpath <dir>\Mods -tmlsavedirectory <dir>\tModLoaderData -config serverconfig.txt`. Needs .NET 8, which is installed.
- TShock: GitHub `Pryaxis/TShock` latest `*win-x64-Release.zip`. Exe: `TShock.Server.exe`, with `-configpath`/`-logpath` set to `<dir>\tshock`. Needs .NET 9, which is installed. Plugins go in `ServerPlugins/*.dll`.
- Config: `serverconfig.txt`. **The vanilla zip ships an example file with everything commented out.** `writeKV` un-comments `#key=` lines when it sets them. `launch()` always ensures `world` and `autocreate` are set; otherwise the server stops at an interactive world menu.
- Worlds: `worlds/*.wld`. The active world is the `world=` path. "New world" sets `world`, `worldname`, `autocreate` (1/2/3 = small/medium/large), `difficulty` (0–3) and `seed`.
- Workshop mods (tModLoader): search scrapes `steamcommunity.com/workshop/browse/?appid=1281930` for IDs, then calls `ISteamRemoteStorage/GetPublishedFileDetails`, which needs no key. Install runs SteamCMD `+workshop_download_item 1281930 <id>` and copies the newest `.tmod` to `Mods/`. `Mods/enabled.json` lists enabled mod names, and `onToggle`/`onRemove` keep it in sync.
- Console: stdin (`playing`, `say`, `kick`, `ban`, `save`, `exit`; TShock uses `off` to stop).

### Counter-Strike 2, Garry's Mod, Team Fortress 2 (`lib/source.js` + `games/{cs2,gmod,tf2}.js`)
- **"Use my Counter-Strike 2" (flavor `steam`):** `lib/steamlib.js` finds the user's Steam copy (registry + libraryfolders.vdf). `D.root` points the game folder there and `borrowed()` turns on the safe path: no SteamCMD, no plugins or files added, settings go to `cfg/bssu_<id>.cfg` (named with +servercfgfile and run again after start and each map change, because Valve's mode configs run after it), the game files the server writes (boot.vcfg, console.log, steam_appid.txt) are saved before start and put back after exit, and deleting removes only that cfg.
- Installed with SteamCMD (apps 730, 4020, 232250). Servers run hidden with `< CON` (they need a console for input) and `-condebug`; BSSU reads `console.log` and sends commands by RCON, which listens on this PC only unless the server does. CS2 gives empty RCON answers, so its answers are read from the log (`viaLog`). With Metamod loaded, CS2 writes that log to `csgo/addons/metamod/console.log`.
- `modes` lists every game mode with its map, plugins or Workshop items, slots and cvars. `applyMode` runs on each start: it installs what's missing and turns the other modes' plugins off. Items it added are marked `byMode`.
- `server.cfg`: BSSU writes between its own marker lines and leaves the rest alone.
- Plugins come from GitHub releases. Metamod + CounterStrikeSharp on CS2, Metamod + SourceMod on TF2. They hook into game code, so after a game update (`buildid` changed) `refreshPlugins` gets them again. TF2Attributes takes its gamedata from the project's main branch, because that is fixed days before a release.
- `place()` skips files that belong to an installed shared library: the Dodgeball zip carries an old TF2Attributes that breaks Prop Hunt.
- `findRoots()` decides where a CS2 zip goes: a folder with a `.dll` is one plugin (`plugins/<dll name>/`), and one named `...Api`/`...Shared` in a bundle goes to `shared/`. CounterStrikeSharp logs plugin failures only to its own file, so `beforeLaunch` in `cs2.js` repeats them in the console. CS2 with plugins crashes after it has already shut down; BSSU deletes the dump files.
- Workshop items a normal addon needs are only listed on its Steam page, so `children()` in `workshop.js` reads them there.
- Garry's Mod: the dedicated server ignores packed `.gma` files in `addons`, so Workshop items are unpacked to `addons/bssu_<id>/`. `bssu_workshop.lua` tells players' games to fetch them from Steam.
- Mann vs. Machine only starts with 32 slots (`slots`).
- "Unable to load plugin addons/metamod/bin/win64/server" in TF2 is harmless: the 64-bit entry is skipped by the 32-bit server.

### Rust (`games/rust.js`)
- App 258550. Ports: game, +1 query, +2 RCON (this PC only). WebSocket RCON, one connection per server: Rust stops answering when many are opened.
- Oxide or Carbon installs itself on start and updates with the game (`frameBuild`). Plugins are from uMod's public search; `// Requires:` lines bring in dependencies. Plugin files load and unload while the server runs, and a saved config reloads its plugin.
- A map is a size and seed (or a link). Switching maps keeps the old save.

### Project Zomboid (`games/zomboid.js`)
- App 380870, Build 42, with its own Java. All server data is in `<server>/Zomboid`. Ports: game, +1. `UPnP=false`, so BSSU never opens router ports.
- The Settings page is made from the game's own `.ini` and `SandboxVars.lua` comments and its language files.
- Mods: `WorkshopItems=` gets the Workshop id and `Mods=` the mod id written as `\\id` (Build 42). The server downloads them itself.

### Subnautica (`games/subnautica.js`)
- `unofficial: true` puts a game in the "Not official" section on the home page and in the sidebar.
- Nitrox's server (GitHub release, checksum checked) lives once per version in `tools/nitrox/<version>`; `inst.nitrox` says which one a server uses. Needs .NET 9 (`ensureDotnet(9)`).
- It reads the world from an installed Subnautica. The owner can choose the folder (`gameFolder` in the module, saved in `hub/data/gamefolders.json`, `/api/games/:game/folder`); otherwise BSSU looks for Steam, Epic and Microsoft Store copies, or `SUBNAUTICA_INSTALLATION_PATH`, and never writes there. A `PreferredGamePath` in `HKCU\SOFTWARE\Nitrox` (set by Nitrox's launcher) wins over the folder BSSU passes.
- `--data-path` keeps worlds in `<server>/data/saves/<world>`, each with its own `server.cfg`. `SavesFolderDir` in that registry key would override it, so `launch` refuses then.
- Nitrox's defaults open the router port and make players from 127.0.0.1 admins (everyone, behind a tunnel). BSSU writes both as off.
- **Not tested with a running game yet:** starting, players, kick and stop follow Nitrox 1.8.1.0's source code.

### Hytale (`games/hytale.js`)
- Uses Hytale's official downloader and the server's own sign-in; `notice` shows the link. **Never sign in for the owner.** Not tested with a real account yet.

### Deleting while a download runs
`U.run` keeps a list of running downloaders. `cancelRuns(dir)` stops the ones working on a server that is being deleted, so nothing keeps filling the disk.

## 7. Online/offline
`versionsFor()` in server.js tries the live API. On success it writes `data/cache/versions-<game>-<flavor>.json`. On failure it returns the saved list with `offline: true, savedAt`, and the wizard shows "Offline — saved <date>". `refreshVersionCache()` runs 15 seconds after start and every 6 hours. Installing servers and mods needs internet. Already-installed servers run offline.

## 8. HTTP API (all JSON; `/api/i/:id/...` targets one instance)
- `GET /api/games`, `GET /api/games/:game/versions?flavor=`, `GET/POST /api/hub`, `GET /api/instances`, `POST /api/instances` (create: `{game, flavor, version, name, port, maxPlayers, memoryMB, autoStart, startAfterInstall, eulaAccepted}` — installs in the background), `GET /api/status` (per-instance state, uptime, mem, cpu, players, memBudget, plus `_system`).
- Per instance: `start`, `stop`, `restart`, `install`, `command {command}`, `broadcast {message}`, `GET log`, `GET/POST options`, `delete {deleteFiles}`, `GET players`, `kick {id}`, `ban {id}`, `GET/POST settings`, `GET worlds`, `worlds/create|activate|rename|delete`, `GET backups`, `backup`, `backup/restore {name}`, `GET content`, `GET content/search?source=&q=`, `content/install {source,item}`, `content/install-url {url}`, `content/upload` (raw body, header `X-Filename`), `content/toggle {id,enabled}`, `content/remove {id}`, `GET/POST files?path=` (text files under 2 MB inside the instance dir only), `GET/POST content-file`.
- `GET /api/events` is Server-Sent Events: `state {inst,state}`, `stats {…allStatus}` every 3 seconds, `log {inst,t,kind,line}`. Log kinds: `out`, `err`, `panel`, `cmd`, `resp`, `steam`.

## 9. RAM/CPU health
`memBudget(inst)` in server.js is the "healthy" RAM per server: Minecraft uses `memoryMB × 1.3` (heap plus JVM overhead), Palworld 16 GB (Pocketpair's recommendation), Terraria 2 GB (4 GB for tModLoader). The UI colours meters green below 70%, yellow below 90%, red above. System RAM and CPU come from `os` in `systemStats()`. Process memory and CPU come from one `Get-Process` call every 3 seconds.

## 10. Debugging checklist
- **Hub won't open:** check `http://localhost:8765/api/hub`. If it's down, run `node E:\GameServers\hub\server.js` in a terminal to see the error. "Port 8765 already in use" means another hub is running. Also see `hub/data/hub.log`.
- **Server won't start:** read the Console tab (the exact launch command is logged as `Starting: …`). Common causes: Minecraft EULA not accepted; Java missing (re-run Install/Update); port taken by another program (`Get-NetTCPConnection -LocalPort <p>` / `Get-NetUDPEndpoint -LocalPort <p>`); Terraria stuck at the world menu (`world=`/`autocreate=` missing in serverconfig.txt).
- **Server stuck after a hub crash:** `killLeftover()` stops the previous PID (from `pid.json`) only if its exe or command line is inside the instance dir.
- **Mod install fails:** the error appears as a toast and in the console. Check the API host is reachable. CurseForge errors usually mean no key or an invalid key.
- **Desktop app shows nothing:** WebView2 runtime missing (it falls back to the browser), or the hub didn't start (message box points at hub.log).
- Syntax-check after edits: `node --check hub\server.js` (and the other .js files).

## 11. Rebuilding the desktop app and the installer
- App: `powershell -ExecutionPolicy Bypass -File E:\GameServers\hub\launcher\build.ps1`. It uses Windows' built-in `csc.exe` (.NET Framework 4) and the WebView2 SDK (downloaded from NuGet if missing). It makes `hub.ico`, `public/favicon.ico` and `public/brand.png` from `launcher/brand.jpg` (centre square crop with rounded corners), and writes `hub/app/BSSU.exe` plus three DLLs. **To change the logo, replace `brand.jpg` and rebuild.**
- Installer: `powershell -ExecutionPolicy Bypass -File E:\GameServers\hub\installer\build-installer.ps1`. It packs `hub\{server.js, start-hub.vbs, lib, games, public, app, launcher, installer}`, README, HANDOFF and `tools\node-dist\node.exe` (official Node 24.14.0 win-x64, checksum and signature verified) into `payload.zip`, embeds it, and writes `dist\BSSU-Setup.exe`. No `hub\data`, servers or worlds are included. Rebuild the app first if you changed the icon.

## 12a. Network, ports, playit.gg, No-IP
- Ports: every instance's `port` can be edited (Options tab, the Hub settings Ports table, the create wizard). The default for new servers is `hub.defaultPorts[game]`, falling back to the module's `defaultPort` (`defPort()` in server.js; `/api/games` returns `defaultPort` plus `standardPort`).
- playit.gg (`lib/playit.js`): downloads the signed `playit.exe` (CLI) and `playitd.exe` (daemon) from GitHub releases into `tools/playit`. Setup flow: `playit claim generate` → `playit claim url <code>` (shown to the user) → `playit claim exchange <code> --wait 900`, which returns the secret once the user approves on playit.gg → `data/playit/secret.txt`. It then runs `playitd --secret <s>` as a child of the hub, with no Windows service and no admin. The user creates tunnels on the playit.gg website.
- No-IP (`lib/noip.js`): every 5 minutes it checks the public IP (api.ipify.org). When the IP changes, or at least daily, it calls `https://dynupdate.no-ip.com/nic/update?hostname=..&myip=..` with basic auth. After `nohost`/`badauth`/`abuse`/`!donator`/`badagent` it stops retrying until the settings change, as No-IP's rules require. The UI shows the hostname in each server's connect box.

## 12b. Modpacks
Each module can export `modpack: { accept, formats, sources: [{id, name, kind: 'search'|'text'}], createsServer, search?, fetch(source, ref), read(file, filename) -> info, newServer?(info), apply(inst, file, filename, info, ctx, hub) }`. In `server.js`, `importPack()` either creates a new instance (with `afterInstall` = apply) or applies to an existing one. Routes: `GET /api/modpacks/:game`, `GET .../search`, `POST .../import {source, ref, target, ...}`, `POST .../upload` (raw body, `X-Filename`, `X-Options`).
- Minecraft: `.mrpack` (Modrinth index: files downloaded, client-only skipped, mods identified through the `version_files` hash lookup, `overrides`/`server-overrides` copied) or a CurseForge `.zip` (`manifest.json`; files fetched through `/v1/mods/files`, needs the key). `inst.loaderVersion` pins the exact Fabric, Forge or NeoForge build.
- Palworld: r2modman/Gale `.r2z` (`export.r2x` mod list → Thunderstore installs) or a profile code (`thunderstore.io/api/experimental/legacyprofile/get/<code>`); `.zip` bundles go through the normal mod placement.
- Terraria: tModLoader pack `.zip` (`.tmod` files, `enabled.json`, `install.txt` Workshop IDs), Workshop collections (`GetCollectionDetails`), TShock plugin bundles.

## 12e. Updating with the installer, and the title bar

- Running a newer `BSSU-Setup.exe` where BSSU is installed (found through the uninstall registry key, or by picking its folder) shows **Update** instead of the setup questions. `/update [/dir=] [/force] [/nostart]` does it silently.
- `Installer.Update` in `Setup.cs`: notes the running servers, shuts the hub down, copies only files that differ (unpacked as `*.bssu-new`, then swapped), refreshes the Startup shortcut if it belongs to this copy, writes `hub/data/resume.json` and starts the hub, which starts those servers again. It never writes `hub.json`, `instances.json`, `servers` or `backups`.
- `hub/build.txt` (in the payload only) is the build time, used to warn before a downgrade.
- Title bar: `applyTheme` in `hub.js` posts `titlebar:<bg>:<text>` to the desktop app, which colours its window through `DwmSetWindowAttribute`.

## 12m. No localhost on screen

Use `ask()` in `hub.js` for questions, never `confirm`/`prompt`/`alert` (the browser titles those "localhost:8765 says"). The app keeps its own title and retries by itself when the page can't load.

## 12l. Settings pages

Quick settings and the Settings tab share `SETFORM[id]` in `hub.js` (`saved` from the server, `draft` = not saved yet), so a change typed in one shows in the other. Every save emits the `settings` event and open pages update. `needsRestart` is set when settings are saved while the server runs.

## 12k. When BSSU starts a server by itself

Only three cases, each logged in the server's console: `--boot` with `autoStart` on, resuming what ran before a BSSU restart/update (`resume.json`, under 10 minutes old), and a crash (non-zero exit code with `autoRestart` on). Opening the app never starts one. Stop cancels a pending crash restart.

## 12j. Updates over the internet

- `hub/update.json` = `{ url, key }`: the GitHub "latest release" download folder and the public signing key. A copy without `hub/build.txt` (the source folder) never updates itself.
- `lib/update.js` fetches `update.json` + `update.json.sig` from the release every 5 minutes, checks the Ed25519 signature, and offers the build if it is newer. On "Update now" it downloads `BSSU-Setup.exe`, checks size and SHA-256 against the signed file, and runs it with `/update /dir=`. Never weaken these checks.
- Updates only ever install after a click. `updatePrompt: 'never'` in `hub.json` stops the pop-up; `#ver` in the bottom right always shows the version and the update button.
- The installer reopens the app if it was open. If it fails it writes `data/update-error.txt`, which the hub shows.
- Versions: `publish.ps1` takes the highest `vN.NN` tag on GitHub and adds 0.01 (1.0, 1.01 ... 1.99). `-Major` starts 2.0, and only when the owner says so. The number is in `hub/version.txt`, the signed `update.json` and the tag. `build.txt` (time) still decides what is newer, so copies from the old date-named release update too.
- Release: `hub/installer/publish.ps1 -Notes "..."`. It builds, signs (`sign-update.js`), pushes and creates the GitHub release (`github.js`, using Git's saved GitHub sign-in). The GitHub front page is `.github/README.md`.
- The private key is `%USERPROFILE%\.bssu\update-key.pem`. Never commit or share it. If it is lost, installed copies can't be updated online again.

## 12f. Terraria console input is UTF-16

All three Terraria servers read stdin as UTF-16LE on Windows (tested: UTF-8 commands are ignored, UTF-16 works). `stdinEncoding` in `games/terraria.js` sets it, and `send`/`capture` in `server.js` use it; other games default to UTF-8.

## 12i. Overview graphs and startup screen

- Graphs: `remember()` in `server.js` keeps an hour of samples per server in memory; `/api/i/:id/history` returns them and `drawCharts()` in `hub.js` draws one small SVG per measure.
- Startup screen: `Splash` in `launcher/GameServerHub.cs`. The window opens at once and starts the hub in the background; the page posts `ready` when it has drawn. Its colours come from `data/app-theme.txt`, which the page updates through `splash:bg:text:accent`.

## 12h. Minecraft modpacks and CurseForge

- New server > Modpack: search (`packSearch`), then a version list (`packVersions`, `/api/modpacks/:game/versions`); the import call takes `packVersion`.
- CurseForge uses the official API with the user's own key (`cfApi`). Never ship or borrow another launcher's key.
- Files with `downloadUrl: null` are blocked by their author. BSSU doesn't work around that: `addBlocked` lists them in `data/instances/<id>/blocked.json`, the Mods tab shows the links, and `findBlocked` picks the files up from Downloads by size and SHA-1. A new server isn't auto-started while any are missing.

## 12g. Palworld player tweaks

- Heat/cold off, hunger off, carry weight, health per point and points per level have no official server setting. `TWEAKS` in `games/palworld.js` defines them; values live in `inst.tweaks` and reach the settings API as `tweak.<name>`.
- `applyTweaks` runs on every start. If any tweak isn't at its default it backs up the world, installs UE4SS (pinned to `UE4SS_TESTED`), copies `games/palworld-tweaks/main.lua` and writes `config.lua`. With all tweaks at default it removes the script, and the loader too if BSSU only added it for tweaks (`forTweaks`).
- The script edits the live `PalGameSetting` object and calls `SetEnable(false)` on each `PalBodyTemperatureComponent` (a replicated switch). It writes `status.txt`, which BSSU reports in the server console.
- Players tab > Edit stats (`playerStats` in `palworld.js`): the hub and `main.lua` exchange `request.txt`/`reply.txt` in the BSSUTweaks folder. The script calls `SetStatusPoint` on the player's `PalIndividualCharacterParameter`. Players are matched by REST `playerId` = `PlayerUId`, else by a unique name. Only players who are online can be edited. It's available whenever any tweak is on; `playerEditor` turns it on by itself. BSSU backs up the world before the first edit of each server run.
- Each player number has a comfortable range (`ok`) and a `max`, in `TWEAKS` and `RANGES`. The page shows them and warns while typing; the server refuses anything outside `min`/`max`. They're estimates, not tested breaking points.
- Max carry weight is also calculated by each player's own game (`base + points * 50`, its own numbers) when points or gear bonuses change, which undid the server's value on their side. `resendWeight` in `main.lua` moves `PalPlayerInventoryData.MaxInventoryWeight` by a tiny amount every second so it's replicated again; `OnRep_maxInventoryWeight` uses the received value as is. The routine can be found in the exe by its use of the `AddMaxInventoryWeightPerStatusPoint` offset.
- Per-point stats: health and attack are read live from `PalGameSetting`. Max stamina and work speed are stored in the character's `SaveParameter` and only recalculated by `UpdateApplyDatabaseToIndividualParameter`, so `main.lua` calls that (`recalc`) when a player joins and after an edit. Capture is used in `BP_PalGameSetting:CalcCaptureRate` with the player's capture points (effigies).
- Old UE4SS builds blocked Steam on dedicated servers, so players got new characters (UE4SS issues 836 and 1091). With v4.0.0 the same Steam DLLs load with and without it. If someone gets a new character, stop the server and turn the tweaks off.

## 12d. Right-click menu and page reloads

- The `contextmenu` handler in `public/hub.js` shows the app menu. Inputs, and clicks directly on selected text, keep the browser's Copy/Paste menu. Don't test for "any selection": a selection left elsewhere on the page then disables the menu everywhere. No app menu while a `<dialog>` is open (it would render behind it).
- `GET /api/ui-version` changes when `hub.js`, `hub.css` or `index.html` change. Open windows check it on focus and on SSE reconnect and reload themselves, unless a dialog is open or a text box is in use.

## 12c. Themes and icons
`public/hub.js`: `PRESETS`, `BASE` and `THEME_KEYS`. `applyTheme()` sets CSS variables on `:root` (the whole stylesheet uses `var(--...)`), `--r` (roundness) and the body font size. Light versus dark `color-scheme` is picked from the background brightness. The saved theme lives in `hub.json` and is mirrored to localStorage (only after saving) so the page loads already themed. `gicon()` shows `/icons/<game>` with a fallback to the letter badge.

## 13. Installer (`hub/installer/Setup.cs`)
- WinForms wizard: folder (default `%USERPROFILE%\GameServers`, or the existing install) → "Have you port forwarded?" (pick the first game, then its port only; or playit.gg or home network only) → options (start with Windows, shortcuts, firewall rule) → install → open.
- It writes `hub.json` (`network`, `forwardedPorts`, `defaultPorts`, `setupDone`; playit leaves `setupDone` false so the hub's welcome screen walks the user through approval). It creates the Startup shortcut and desktop/Start menu shortcuts, copies itself to `<dir>\Setup.exe`, and registers `HKCU\...\Uninstall\BSSU`. The firewall option runs `New-NetFirewallRule` elevated, so the user gets a UAC prompt.
- When installing over an existing copy, it first stops that hub (`POST /api/shutdown`), but only if `/api/hub` reports the same `root`.
- Command line: `/silent /dir=.. /network=.. /ports=.. /<game>port=.. /nostart /noshortcuts /nostartup`; `/uninstall [/silent]`. Uninstall asks whether to keep `servers` and `backups`.

## 12. Constraints and decisions (don't undo without asking the user)
- The program's name is **Brody's Server Setter Upper (BSSU)** and its icon is the user's picture (`launcher/brand.jpg`).
- The user isn't an admin: no Windows services, boot triggers or firewall rules from code. Firewall rules are given to the user as commands to run themselves; the installer's firewall option asks for UAC on the friend's own PC.
- Palworld stays on port **25565 UDP**, with 32 max players.
- Everything lives on the **E:** drive (the user's request).
- No npm dependencies; no build step for the UI.
- The Minecraft EULA must only ever be accepted by the user.
- API keys (CurseForge) are typed in by the user in Hub settings and stored in `hub/data/hub.json` (plain text, local only).
