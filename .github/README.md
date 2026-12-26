<div align="center">

<img src="../hub/public/brand.png" width="128" alt="BSSU logo">

# Brody's Server Setter Upper

**Run game servers on your own PC, without touching a config file.**

Palworld · Minecraft · Terraria · Counter-Strike 2 · Garry's Mod · Team Fortress 2 · Rust · Project Zomboid · Hytale · Subnautica

[![Download BSSU for Windows](https://img.shields.io/badge/Download-BSSU%20for%20Windows-4fb3ff?style=for-the-badge)](https://github.com/zastrixs2/BSSU/releases/latest/download/BSSU-Setup.exe)

[![Latest version](https://img.shields.io/github/v/release/zastrixs2/BSSU?label=latest)](https://github.com/zastrixs2/BSSU/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/zastrixs2/BSSU/BSSU-Setup.exe)](https://github.com/zastrixs2/BSSU/releases)

</div>

![A server's Overview page with its join address, status and live graphs](images/overview.jpg)

## What it does

| | |
|---|---|
| **Ten games, one app** | See the table below. A game is only downloaded when you make a server for it. |
| **Game modes ready to go** | Pick Prop Hunt, TTT, DarkRP, Dodgeball, Retakes, 1v1 Arenas and more from a list. BSSU gets the plugins and map. |
| **One-click mods** | Search, filter, sort and install mods and plugins from Modrinth, CurseForge, Hangar, Spigot, Thunderstore, uMod, GitHub and the Steam Workshop. Turn them off, configure them or remove them later. |
| **Modpacks** | Pick a Minecraft pack and version while creating the server. BSSU sets up the loader, Minecraft version and mods. |
| **Easy joining** | Copy an invite with the right address. Works with port forwarding, playit.gg, No-IP or just your home network. |
| **Live graphs** | CPU, RAM and players, plus server FPS on Palworld, for the last 10 minutes or hour. |
| **Palworld extras** | Turn off hunger, heat and cold, change carry weight and stat gains, and edit an online player's stats. |
| **Safe worlds** | Backups, world switching and one-click restore. |
| **Your look** | Themes, colors, corner rounding and text size. |

## Games

| Game | Server types | Ready-made modes | Download size |
|---|---|---|---|
| **Palworld** | Official, with UE4SS and .pak mods | | 6 GB |
| **Minecraft** | Vanilla, Paper, Purpur, Fabric, Forge, NeoForge | Modpacks | under 1 GB |
| **Terraria** | Vanilla, tModLoader, TShock | | under 1 GB |
| **Counter-Strike 2** | Standard, or modded with CounterStrikeSharp | Competitive, Casual, Wingman, Deathmatch, Arms Race, Retakes, 1v1 Arenas, GunGame, Practice, Surf, Bunnyhop | 70 GB |
| **Garry's Mod** | Official, with Workshop addons | Sandbox, TTT, Prop Hunt, Murder, DarkRP, Deathrun, Zombie Survival, Guess Who, Hide and Seek | 7 GB |
| **Team Fortress 2** | Standard, or modded with SourceMod | Every official mode, plus Dodgeball, Deathrun, Prop Hunt and Deathmatch | 15 GB |
| **Rust** | Vanilla, Oxide, Carbon | Over 1,400 one-click plugins | 6 GB |
| **Project Zomboid** | Build 42, with Workshop mods | The game's own difficulty presets | 6 GB |
| **Hytale** (early access) | Official, with CurseForge mods | | 4 GB |

### Not official

These servers are made by modders, not by the game's makers.

| Game | Server types | Ready-made modes | Download size |
|---|---|---|---|
| **Subnautica** | Co-op through the [Nitrox](https://nitrox.rux.gg) mod | | 60 MB, plus your own copy of the game |

## Screenshots

| Pick a game mode, BSSU sets it up | Find plugins with filters and sorting |
|---|---|
| ![New Team Fortress 2 server window with Dodgeball picked](images/modes.jpg) | ![Rust plugins from uMod with install buttons](images/plugins.jpg) |

| Change a plugin's settings in a form | Start from a modpack |
|---|---|
| ![Settings of a Rust plugin shown as a form](images/configure.jpg) | ![New Minecraft server window with the modpack list](images/modpack.jpg) |

| Edit a player's stats in Palworld | Every server in one place |
|---|---|
| ![Palworld player stat editor](images/stats.jpg) | ![Home page listing the games and their servers](images/home.jpg) |

<sub>Server names, addresses, players and graph numbers in these pictures are examples.</sub>

## Install

1. [Download **BSSU-Setup.exe**](https://github.com/zastrixs2/BSSU/releases/latest/download/BSSU-Setup.exe) and open it.
2. Windows may say it doesn't recognize the app, because BSSU doesn't have a paid Windows publisher certificate. If you downloaded it from this page, click **More info**, then **Run anyway**.
3. Choose a folder, the game you want to host first, and how your friends will connect.
4. Open BSSU, pick a game and click **New server**.

You need Windows 10 or 11 (64-bit). It doesn't need admin rights, except if you let it add a Windows Firewall rule. Nothing is downloaded until you create a server, and then only what that server needs.

## Updates

BSSU tells you when there's a new version and shows what changed. Click **Update now** and it installs and opens again. Your servers, worlds and settings stay as they are. Every update is signed, and BSSU refuses files that don't match.

Already have a copy from before updates were built in? Run the installer above once and choose **Update**.

## Good to know

- **CurseForge** needs your own free API key from [console.curseforge.com](https://console.curseforge.com/). Paste it in **Hub settings**. Modrinth works without one.
- **Minecraft** asks you to agree to Mojang's EULA before a server can start.
- **Counter-Strike 2** needs a free Steam server token before friends can join over the internet. Make one at [steamcommunity.com/dev/managegameservers](https://steamcommunity.com/dev/managegameservers) and paste it in the server's settings.
- **Counter-Strike 2 without the 70 GB download:** if you already have CS2 in Steam, pick **Use my Counter-Strike 2** and BSSU runs the server from that copy. Valve's modes and Workshop maps only: plugins would change the game you play, so they are off.
- **Hytale** needs your own Hytale account. BSSU shows the official sign-in link when you make a server. This part is new and hasn't been tested with a real account yet.
- **Subnautica** has no server of its own, so BSSU uses the free [Nitrox](https://nitrox.rux.gg) mod. You need Subnautica installed on the server PC (BSSU finds Steam, Epic Games and Microsoft Store copies, or you choose the folder), and every player needs the game and the same Nitrox version. This part is new and hasn't been tested with a running game yet.
- **Whitelist and bans:** each server's **Players** tab has a ban list, and a whitelist for games that have one (Minecraft, Terraria with TShock, Rust with plugins, Project Zomboid and Hytale). The whitelist stays off until you turn it on. Palworld, Counter-Strike 2, Garry's Mod, Team Fortress 2 and Subnautica have no whitelist: use a join password there. Subnautica has no ban list either.
- **RAM:** Palworld servers do best with 16 GB, Rust with 8 to 12 GB, and Minecraft and Project Zomboid usually need 4 to 8 GB.
- **Privacy:** the control panel only opens on your own PC. BSSU has no account. It goes online to download games and mods, look up your public IP and check for updates.

## Help

Found a bug or have an idea? [Open an issue](https://github.com/zastrixs2/BSSU/issues). Leave out passwords and IP addresses.

The [user guide](../README.md) covers every page, and [HANDOFF.md](../HANDOFF.md) explains the code.

<sub>BSSU is a fan-made tool. It isn't affiliated with Pocketpair, Mojang, Microsoft, Re-Logic, Valve, Facepunch Studios, The Indie Stone, Hypixel Studios, CurseForge or Modrinth.</sub>
