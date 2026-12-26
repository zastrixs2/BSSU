# Brody's Server Setter Upper (BSSU)

One app to run game servers on this PC: **Palworld**, **Minecraft**, **Terraria**, **Counter-Strike 2**, **Garry's Mod**, **Team Fortress 2**, **Rust**, **Project Zomboid**, **Hytale** and **Subnautica**.

## Open it
- **Desktop / taskbar:** the **Brody's Server Setter Upper** shortcut (`E:\GameServers\hub\app\BSSU.exe`). To pin it, right-click the shortcut and choose **Pin to taskbar**.
- **Browser:** <http://localhost:8765>. It only works on this PC.

Closing the window does **not** stop your servers. BSSU keeps running in the background.

## How it's organised
**Games → Servers → server page.** Each server page has these tabs:

| Tab | What it does |
|---|---|
| Overview | Status, live graphs (CPU, RAM, players, and FPS on Palworld) for the last 10 minutes or hour, quick settings, how friends connect |
| Console | Live output; type commands; quick buttons |
| Worlds / Maps | Switch, create or delete worlds (a deleted world is backed up first). For Counter-Strike 2, Garry's Mod and Team Fortress 2 this picks the map and adds Workshop maps |
| Mods / Plugins | One-click install from Modrinth, CurseForge, Hangar, Spigot, Thunderstore, uMod, GitHub or the Steam Workshop, with pages, filters and sorting; enable, disable, configure or remove; drop in files; **Import modpack** |
| Settings | Every server setting, with search |
| Players | Who's online; kick, ban, op, broadcast |
| Files | Edit any text/config file. **Open folder** shows the folder in File Explorer |
| Backups | Automatic on every start, back up now, restore |
| Options | Port, max players, start on startup, auto-restart, RAM, EULA, remove |

## Hub settings
- **Startup:** turn on "Start BSSU when Windows starts", and pick which servers start with it.
- **Appearance:** 7 themes (Default dark, Midnight, OLED black, Forest, Sunset, Grape, Light). You can change every colour, the corner roundness and the text size, and switch between real game icons and coloured letters.
- **Network:** how friends join (below), plus the **Ports** table, where you can change every server's port. To set the port new servers start with, pick the game first, then type its port.
- **CurseForge API key:** free from console.curseforge.com. Needed for CurseForge mods and modpacks.

## Letting friends join
Pick one in **Hub settings → Network**:
- **My ports are forwarded:** forward each server's port on your router to this PC. Friends join with `<your public IP>:<port>`.
  - **No-IP (optional):** make a free hostname at noip.com (like `myserver.ddns.net`) and enter it in the No-IP box. BSSU keeps it pointed at your IP, so the address never changes for your friends.
  - Allow the port in Windows Firewall once. In an **admin** PowerShell run: `New-NetFirewallRule -DisplayName "BSSU" -Direction Inbound -Protocol TCP -LocalPort 25565 -Action Allow`. Minecraft and Terraria use TCP; the other games use UDP. Rust and Project Zomboid also need the next port up (the server's page shows both).
- **No port forwarding (playit.gg):** click **Set up playit.gg** and approve it at the link (free account). Then add a tunnel per server on playit.gg. Friends use the address playit gives you.
- **Home network only:** nothing to set up.

## The newer games
- **Counter-Strike 2, Garry's Mod, Team Fortress 2:** choose a game mode when you make the server, or later in Settings. BSSU downloads the plugins, addons and map that mode needs. Choose **Modded** for community modes on Counter-Strike 2 and Team Fortress 2. Counter-Strike 2 needs a free Steam server token for internet play (game ID 730, at steamcommunity.com/dev/managegameservers).
- **Rust:** plugins come from uMod and install while the server runs. **Configure** opens a plugin's settings as a form, and saving applies them right away. A new map under **Maps** is a wipe; the old map is kept.
- **Project Zomboid:** pick a difficulty when you make the server. Every sandbox setting is in Settings. Workshop mods download on the next start, for you and your friends.
- **Subnautica (not official):** runs through the Nitrox mod and needs Subnautica installed on this PC (BSSU finds Steam, Epic Games and Microsoft Store copies, or you choose the folder in New server or Options). Everyone who joins needs the same Nitrox version, shown on the server's page.
- **Hytale:** the server files come from Hytale and need your own account. BSSU shows the sign-in link at the top of the server's page. Mods come from CurseForge and need your CurseForge key.

## Modpacks
Use **Import modpack** on a game's page (this makes a new server from the pack) or on a server's Mods tab:
- **Minecraft:** choose **Modpack** in New server to search Modrinth or CurseForge and pick the pack version, or import a Modrinth `.mrpack` or CurseForge `.zip`. Some CurseForge authors only allow downloads on their own site: the Mods tab lists those with links and picks them up from your Downloads folder. A new server gets the pack's exact Minecraft and loader versions.
- **Palworld:** r2modman/Gale `.r2z` file or profile code, or a `.zip` bundle of mods.
- **Terraria:** a tModLoader mod pack `.zip` or a Steam Workshop collection link; TShock plugin `.zip` bundles.

## Sharing it with friends
Send **`E:\GameServers\dist\BSSU-Setup.exe`** (about 34 MB). If they already have BSSU, running a newer one just updates it: servers, worlds and settings stay as they are. It needs no admin rights and nothing preinstalled: Node.js is built in, and Java, SteamCMD and .NET download only when a server needs them. It asks for:
1. an install folder;
2. the game they'll host first, and how friends join: if they port forwarded, they type that game's port; otherwise playit.gg or home network only;
3. startup and shortcuts.

They can uninstall it from Windows Settings → Apps, and it asks whether to keep their worlds.

## Updates
BSSU checks for a new version while it's open and asks before installing it. It never updates or stops a server without a click. Choose **Update now**, **Later** (asks again next time) or **Never** (stops asking). The version and an update button are always in the bottom right, and Hub settings -> About turns the question back on. Running servers are saved, stopped and started again.

## Offline
Version lists are saved whenever BSSU is online. Offline, you see the saved list and the date it was saved. Installed servers run fine offline.

## Folder layout
```
E:\GameServers\
  hub\        the app (Node.js server, web UI, desktop app, installer source)
  servers\    one folder per server
  backups\    world backups
  tools\      SteamCMD, Java, .NET, playit, portable Node (for the installer)
  dist\       BSSU-Setup.exe to send to friends
```
For how it all works (to fix it, or to hand it to an AI), see **HANDOFF.md**.

## Palworld player tweaks

A Palworld server's **Settings** tab starts with a **Players** group: turn off heat and cold, turn off hunger, carry weight, health per stat point, damage, regeneration and more. The ones Palworld has no setting for run through a small server-side script; BSSU backs up the world and adds the UE4SS mod loader the first time you use one. Friends install nothing. Restart the server after changing them.

To change one player's stats, open the **Players** tab, turn on stat editing once (the server restarts), then click **Edit stats** next to someone who is online.
