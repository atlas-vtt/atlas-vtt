<p align="center">
  <img src=".github/images/atlas-vtt-icon.webp" alt="Atlas VTT icon" width="160" height="160">
</p>

# Atlas VTT

A game system agnostic virtual tabletop for tabletop RPGs that runs inside [Obsidian](https://obsidian.md). Your battle maps, tokens, fog of war and dice sit beside your campaign notes, as files in your own vault.

[![Watch the Atlas VTT trailer on YouTube](.github/images/trailer.webp)](https://www.youtube.com/watch?v=1oLAEWFxmQw)

I built Atlas as part of my bachelor's thesis to give the TTRPG community a virtual tabletop that's open source, hackable, and free to use. Every file Atlas creates, every token, every map, every world you build, stays yours and stays local. It follows the same philosophy as Obsidian: your work lives on your machine, in formats you control, with no account and no server in between. Atlas VTT also has an online play service, Atlas Online, to share your maps with players over the internet. Hosting with Atlas Online requires an account, an internet connection and, for now, payment or a beta invite (see [What costs money](#what-costs-money)).

TTRPG worlds in my opinion are something very personal and players and DMs get attached to them. That attachment deserves better than a subscription and someone else's database. Atlas makes sure your creative output stays yours, just like a sheet of paper would.

Ease of use matters just as much to me. Atlas aims for a minimal interface that feels native to Obsidian, with clear controls and simple workflows that keep your attention on the game.

Atlas VTT is desktop only for now. The guides, with screenshots and clips of every feature, are on **[atlas-vtt.dev](https://atlas-vtt.dev)**.

## At the table

![Atlas VTT during a fight in a cave: a lightning spell measured across the map, tokens with health bars, the statblock of a fire elemental, the turn order and a rolled die](.github/images/atlas-tabletop.webp)

- **Maps and grids:** Build scenes from your own map images, still or animated, with several floors if the place has them. Maps of up to 2 GB stay sharp at every zoom, and maps from Dungeondraft, DungeonFog and Dungeon Alchemist arrive with their walls and lights. Align square or hex grids manually or with automatic detection.
- **Tokens and statblocks:** Atlas comes with 155 free tokens, and a token's art can be a still image or an animation. Link creatures to statblocks from Atlas's own templates or from the optional [Fantasy Statblocks](https://github.com/javalent/fantasy-statblocks) plugin. Simple die syntax like 2d8+2 will be turned into a clickable dice roll.
- **Fog and player view:** Reveal the map as your players explore. Show a separate player window on a second screen while keeping GM information hidden, or lay a TV on the table and show the map at its true size with [TrueScale](https://atlas-vtt.dev/docs/guides/truescale).
- **Notes on the map:** Pin an Obsidian note or another Atlas map to a location, then read and edit it in a floating panel without leaving the map. Press Tab for the [DM screen](https://atlas-vtt.dev/docs/guides/dm-screen), your adventure note beside the statblock of every creature in play.
- **Drawing and measuring:** Sketch, add text, and measure distances and spell areas, with effects such as fire, frost and lightning.
- **Dice and initiative:** Roll 3D dice, review the roll log, track turns, hit points and conditions, and keep counters and timers close at hand.
- **Weather:** Snow, rain, embers, sand, clouds or mist drift with the wind you set.
- **Stream Deck:** Change the music and run commands from the keys of a [Stream Deck](https://atlas-vtt.dev/stream-deck).
- **Languages:** English, German, French, Spanish, Portuguese, Italian, Russian and Chinese. Atlas follows Obsidian's language.

## Dungeons, light and sound

![The dungeon generator with its styles beside a generated map, a cave with animated lava, a scene under dynamic lighting and the Sound page](.github/images/atlas-dungeons-light-sound.webp)

### Dungeon generator

Dungeons, caves and forests in 17 styles, several floors deep. Every map arrives ready to play, with walls, doors, secret doors and rooms, lights already placed, and animated water, lava and acid. [Generate a dungeon](https://atlas-vtt.dev/docs/guides/dungeon-generator)

### Dynamic lighting

Walls, doors and torches cast light and shadow. Players see only what their characters can see, and the rooms they have explored can stay dimly visible behind them. [Lights and darkness](https://atlas-vtt.dev/docs/guides/lights)

### Music and ambience

A mood keeps music and up to eight ambience tracks, each with its own volume and reverb. One click changes the mood, and the tracks fade into one another. Over 45 hours of free music by Vindsvept and Scott Buckley come with Atlas. [Music and ambience](https://atlas-vtt.dev/docs/guides/sound)

## Your campaign, in collections

![The asset manager with the tokens of a collection, its tags and folders, beside the encounter builder](.github/images/atlas-collections.webp)

Keep scenes, maps, encounters, and characters together in collections. Use folders and tags to find what you need, then bring it onto the map. A [campaign](https://atlas-vtt.dev/docs/guides/campaigns) keeps its world map and its quests on one page.

### Encounter builder

Build fights from monster stats and let dice set the numbers, so 2d4 wolves means two to eight. Pin a folder of encounters to the map, and it works like a random encounter table: one click picks a fight and rolls how many appear. [Build encounters](https://atlas-vtt.dev/docs/guides/encounters)

### Random tables and loot

Roll on the tables in your notes, build generators from them, and show the party what it finds. **Random tables → New table** turns pasted text into a Markdown table in your collection. Copy a table from a PDF, spreadsheet, website or Markdown note, enter its name and review the preview before choosing **Save and roll**. [Random tables and loot](https://atlas-vtt.dev/docs/guides/loot)

The imports stay on your device. The XLSX reader uses the `http://schemas.openxmlformats.org` XML namespace identifiers locally and makes no requests to that address.

### The Armarium

A library of content made by game masters, inside Atlas: maps, tokens, monster stats, music, templates and rule presets. A collection installs with one click, and you share your own the same way. [Browse the Armarium](https://atlas-vtt.dev/docs/guides/armarium)

## Sidekick

![Sidekick on three phones: the command keys, the turn order with wounded combatants, and the sound controls](.github/images/atlas-sidekick.webp)

Your DM screen on your phone or tablet, with command keys, music, turn order, dice and the stats of every creature in play. Start it from the DM screen, scan the code with your phone and allow the device in Atlas. It is end-to-end encrypted and free with any Atlas account. [Use Sidekick](https://atlas-vtt.dev/docs/online/sidekick)

## Make it yours

![The Appearance settings, and one statblock in the Medieval and in the Sci-fi look](.github/images/atlas-looks.webp)

Keep any Obsidian theme, or pick one of the two looks Atlas brings. Medieval sets your notes on parchment and grows ivy over the panels, with parchment by day and candle light by night. Sci-fi is clean, with contour lines like a star chart. Both follow your light or dark scheme, and the dice, the accent and the ivy take the colours you choose. [Change how Atlas looks](https://atlas-vtt.dev/docs/guides/theme)

The rules are yours to set as well. Presets for popular systems set the dice, measurement and conditions. Adjust any of them, or build a system of your own for your homebrew game. [Game system presets](https://atlas-vtt.dev/docs/guides/game-systems)

## Atlas Online (closed beta)

For groups that are not in the same room. You run the game in Obsidian as always, and your players open a link in the browser on a computer, a phone or a tablet. Only you need an Atlas account. Your players need neither Obsidian nor an account. At a table at home, Remote Control lets players move their tokens from their phones while everyone watches the same screen.

Hosting needs an Atlas account with a beta invite or a paid Founder seat (see [What costs money](#what-costs-money)). [About Atlas Online](https://atlas-vtt.dev/online)

## Atlas Sidebar

[Atlas Sidebar](https://github.com/atlas-vtt/atlas-sidebar) is an optional companion plugin. It turns Obsidian's tabs into a vertical list with pinned tabs, folders, essentials and spaces, and keeps a pin at the top that takes you back to your scene in one click.

[![Atlas Sidebar, vertical tabs for Atlas VTT. The sidebar with the Atlas pin and the open notes beside a world map in Atlas.](.github/images/atlas-sidebar.webp)](https://github.com/atlas-vtt/atlas-sidebar)

## What costs money

Atlas is free and open source. Everything at your own table (maps, tokens, fog, lighting, dice, sound, the player window on a second screen) works offline, without an account and without payment.

Hosting **online play** is the one part that needs an Atlas account and, for full access, payment. While online play is in closed beta, you can host with a beta invite or with a paid Founder seat, a one-time purchase with lifetime access. A free plan for tables of up to two players comes with the open beta, and paid subscriptions for larger tables are planned. Players never pay and need no account. Plans and prices are on [atlas-vtt.dev/pricing](https://atlas-vtt.dev/pricing).

**Sidekick** needs an Atlas account and is free with any account.

## Install

Requires **Obsidian 1.8.7 or newer on desktop**; signing in to an Atlas account, Sidekick and online play need Obsidian 1.11.4 or newer. Atlas VTT is available through Obsidian's community plugins.

1. Open **Settings → Community plugins** and turn off **Restricted mode** if it is enabled.
2. Select **Browse** and search for **Atlas VTT**.
3. Select **Install**, then **Enable**.

Check for updates under **Settings → Community plugins**.

New to Atlas? [Start here](https://atlas-vtt.dev/docs/start/install) takes you from installing it to showing your first map to your players.

Want to try upcoming features early? Beta builds are available through BRAT, see [.github/beta-testing.md](.github/beta-testing.md).

<details>
<summary>Manual installation</summary>

Download `main.js`, `manifest.json`, and `styles.css` from a [GitHub release](https://github.com/atlas-vtt/atlas-vtt/releases). Place them in `<your vault>/.obsidian/plugins/atlas-vtt/`, then enable Atlas VTT under **Settings → Community plugins**.

</details>

## Your first scene

1. Run **Atlas VTT: Open dashboard** from the command palette.
2. Use the **+** button in the asset manager to import a map image, then create a scene using that map.
3. Align the grid with automatic detection or the manual alignment tool.
4. Import tokens and place them on your scene.
5. For a local game, open the player view and move it to your second screen.

## Privacy and network use

Atlas works offline with files in your vault. It has no telemetry and no ads, and you need no account to use it. Its updates window links to Atlas Online, Atlas's paid online play. Scenes are saved as `.atlasmap` files, and the rest of your library (tokens, encounters, collection settings, game system presets) as JSON files in the `atlas-vtt` folder, so it syncs with your vault. With Obsidian Sync, turn on "Sync all other types". On its Standard plan Obsidian Sync does not carry files over 5 MB, so Atlas's `main.js` does not reach your other devices, and Obsidian offers no update there because the synced manifest already names the new version. After an update, copy `main.js` to the other device by hand (see **Manual installation** under [Install](#install)), or switch off **Installed community plugins** in Obsidian Sync's settings and install and update Atlas on each device itself.

### Network use

Atlas connects to the internet only for the features below, each of which you start yourself, except the update check. Unless a line says otherwise, nothing about you or your vault is sent; the server sees your IP address, as with any web request. Atlas never downloads code to run, and never installs or updates itself; the documentation and the Armarium are web pages shown in a sandboxed frame, kept apart from Obsidian and your vault.

- **Update check** (`raw.githubusercontent.com`): to tell you when an update is out, Atlas reads the version number of its newest release from GitHub once when Obsidian starts and then every hour, one small file for Atlas and one for each installed Atlas add-on that signed in to it (such as Atlas VTT - Books), from that add-on's GitHub repository. The release notes of an update you have not installed yet are read from the same repository when you look at them in the updates window. Switch the check off in **Settings → Atlas VTT → Updates**. Obsidian, not Atlas, installs updates.
- **Images from a web address**: if you use an external image URL for a token or map background, or copy an externally hosted image from a note, Atlas downloads that image from the address you gave. Images in your vault need no network.
- **Starter ambience** (`assets.atlas-vtt.dev`): when you press **Get starter ambience** on the Sound page, Atlas downloads six CC0 ambient sounds (about 9 MB, audio only) into your ambience folder.
- **Music packs** (`assets.atlas-vtt.dev`): when you choose a pack under **Get starter music** on the Sound page, Atlas downloads its music (CC BY 4.0, audio and a credits note) into the composer's folder of your music folder: Vindsvept's ten packs (about 1.2 GB in all) into `Vindsvept`, Scott Buckley's eleven packs (about 780 MB in all) into `Scott Buckley`.
- **Starter tokens** (`assets.atlas-vtt.dev`): when you press **Get 155 free tokens** in an empty Tokens tab of the asset manager, Atlas downloads 155 tokens (about 26 MB, images and a credits note; creatures from Oozejar's art under CC BY-SA 4.0, class tokens from Sketch Studio's icons under CC BY 4.0) into the collection you have open, and, if you choose them, their statblocks from the 5E SRD 5.2.1 (CC BY 4.0) or the Cairn bestiary (CC BY-SA 4.0).
- **Documentation** (`atlas-vtt.dev`): when you open the documentation panel, Atlas shows `https://atlas-vtt.dev/docs` in a frame inside the map view.
- **Armarium** (`atlas-vtt.dev`, `api.atlas-vtt.dev`, `atlasvttusercontent.com`, `raw.githubusercontent.com`): when you open the Armarium, Atlas shows `https://atlas-vtt.dev/armarium` inside the asset manager. When you install a free collection, album or track from it (or open its `obsidian://atlas-vtt-install` link), Atlas reads the list of installable listings from `https://atlas-vtt.dev/api/armarium/v1`, downloads the file through `https://api.atlas-vtt.dev`, which counts the download, from `atlasvttusercontent.com` (or `raw.githubusercontent.com`), checks it against its listed fingerprint and writes it into your vault (music into your music folder) only after you confirm the review. A collection is data (maps, images, notes, JSON) and music is audio, never code. To mark what you already have, the Armarium's page is told which of the Armarium's own listings your vault and music folder hold, and at which version.
- **Atlas account** (`api.atlas-vtt.dev`, optional): only sharing in the Armarium and hosting online play need one. You sign in from **Settings → Atlas VTT → Atlas account** and approve the sign-in at `https://atlas-vtt.dev/device`. The token is kept in Obsidian's secret storage on this device and sent only to `https://api.atlas-vtt.dev` and, for online play, `https://play.atlas-vtt.dev`.
- **Sharing in the Armarium** (`api.atlas-vtt.dev`, needs an account): when you choose **Share in the Armarium** for one of your collections, Atlas packs it in memory as **Export collection** would, uploads it, shows what the Armarium's checks found, and publishes it with the listing details you write only when you confirm; if you stop before that, the upload is discarded. Sharing a track or an album from the Sound library works the same way and uploads only the audio of the tracks you chose, with the cover and the names you give them; Atlas' own notes in the audio (where it came from, your file names) are left out.
- **Issue reports** (`srv1871379.hstgr.cloud`): only when you submit a report does Atlas send it, with the versions and system details listed in [PRIVACY.md](PRIVACY.md), to `https://srv1871379.hstgr.cloud/atlas/reports`, which publishes it as a public GitHub issue.
- **Online play** (closed beta; `play.atlas-vtt.dev`, `assets.atlas-vtt.dev`, needs an account): hosting a table needs an Atlas account with a beta invite or a paid Founder seat. While you are signed in, Atlas asks `https://play.atlas-vtt.dev` what your account may host when it starts and when you sign in. A running table connects to `https://play.atlas-vtt.dev`, which passes what your players may see (the shared scene, dice, chat, handouts, their sheets and quests, the sound that plays) on to their browsers. It keeps none of it except each player's character sheet, which Atlas saves there at Cloudflare while the table runs so players can read it between sessions: their character, abilities, items, notes, quests and pins, and the maps and notes their pages link to. Only that player can read it, with their own code or in a browser that was at the table. It is deleted 180 days after it was last saved or opened, when you remove the player, delete the campaign or give it a new link, or delete your account. What a player changes in their sheet while no table runs waits there too, until Atlas fetches it at the next table and tells the server what became of each change, and is deleted with the sheet. The files players need for it, sound from the Sound page included, are uploaded to `https://assets.atlas-vtt.dev` and kept there for 30 days after they were last used (60 days on the Mythos and Founder plans): shared by you or looked at by a player. Players need no account. **Sidekick** on the DM screen connects there too, only from Start until it has seen the room ended after Stop (where the server cannot be reached then, until it can), and its messages to your phone or tablet are encrypted with a key the server never receives. Those messages carry the statblocks of the map in front, the running fight and their token art, only while Sidekick runs.

### Stream Deck

**Control Atlas from a Stream Deck** (Settings → Atlas VTT → Stream Deck, off by default, desktop only) makes Atlas listen on this computer alone (`127.0.0.1`, port 47823) for the Atlas plugin for Stream Deck. It accepts only requests from programs on this computer, never from web pages, and does nothing until you allow a controller in the prompt Atlas shows; the controller then gets a key that only this device stores (as a fingerprint, in Obsidian's local storage, never synced) and that **Revoke** cancels. It plays moods, stops, pauses, skips and sets levels, starts and ends the fight and rolls initiative, presents the map, freezes the players' camera, hides the map, shows and takes back images, and rolls saved dice. It hears which mood plays, the moods' names, crests and colours, the name of the track that plays and the levels, whether a fight runs with its round and number of combatants, what the player window shows, and the names, formulas and colours of the saved rolls. Nothing of it leaves your computer.

### Files outside your vault

Atlas reads files outside your vault only when you pick them for an import, or link a folder of music or ambience on the Sound page, so that you can play a sound library you keep elsewhere without copying it into your vault. Atlas then lists that folder and reads the sounds you play. Only if you agree, it converts the sounds there to Opus in the same folder (keeping or trashing the originals, as you choose), and it renames, moves or trashes files there only when you tell it to. Nothing from that folder leaves your computer unless you play it at an online table.

See [PRIVACY.md](PRIVACY.md) for the details of every connection and what each service keeps.

## Help and contributing

Found a bug or have an idea? Run the **Report an issue** command inside Obsidian or use **Settings → Atlas VTT → Help and feedback**. Atlas fills in your versions and submits your report directly, without a GitHub account or a second form; see [.github/reporting-issues.md](.github/reporting-issues.md). To contribute code, see [CONTRIBUTING.md](CONTRIBUTING.md). Questions are welcome on [Discord](https://discord.gg/p8unR7zQVr).

<details>
<summary>Build from source</summary>

Requires Node.js 22 or newer.

```bash
npm ci
npm run build   # production build into ./dist
npm run dev     # watch build
npm test
```

The build also copies the plugin into local test vaults when they are present.

</details>

## Game system templates

Atlas VTT comes with statblock templates for 5E, Cairn, Draw Steel, Fate and Pathfinder 2e. Each holds the fields and layout of a statblock, not rules text or creatures. Atlas VTT arranged the stat block structure as an editable template.

- 5E (2014 rules): This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.
- 5E (2024 rules): This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
- Cairn: The Cairn template is based on Cairn by Yochai Gal (https://cairnrpg.com), licensed under CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Atlas VTT adapted the creature format into an editable template; this template is available under CC BY-SA 4.0 or GPL-3.0.
- Fate: This work is based on Fate Core System and Fate Accelerated Edition (found at https://www.faterpg.com/), products of Evil Hat Productions, LLC, developed, authored, and edited by Leonard Balsera, Brian Engard, Jeremy Keller, Ryan Macklin, Mike Olson, Clark Valentine, Amanda Valentine, Fred Hicks, and Rob Donoghue, and licensed for our use under the Creative Commons Attribution 3.0 Unported license (https://creativecommons.org/licenses/by/3.0/).
- Pathfinder 2e: ORC Notice: This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations. All warranties are disclaimed as set forth therein. Attribution: This product is based on the following Licensed Material: Pathfinder Monster Core © 2024 Paizo Inc., by Logan Bonner, Jason Bulmahn, Stephen Radney-MacFarland, and Mark Seifter. Pathfinder GM Core © 2023 Paizo Inc., by Logan Bonner and Mark Seifter. If you use our Licensed Material in your own published works, please credit us as follows: Atlas VTT © 2025-2026 Fabian Urbanek. Reserved Material: the name and logo of Atlas VTT. Expressly Designated Licensed Material: none. Pathfinder is a trademark of Paizo Inc. Atlas VTT is not published, endorsed, or specifically approved by Paizo Inc.

The Draw Steel statblock template and system preset in Atlas VTT are an independent product published under the DRAW STEEL Creator License and are not affiliated with MCDM Productions, LLC. DRAW STEEL © 2026 MCDM Productions, LLC.

## Credits and license

Widget icons, map pin icons, the sound moods' crests, light marker icons, the dashboard's icons, the token icon, the end-combat icon and the inventories' pictures are by Lorc, Delapouite, Skoll, sbed, Carl Olsen, Willdabeast, Lucas, and Caro Asercion from [game-icons.net](https://game-icons.net), under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Their backgrounds were removed and glyphs recoloured. The music packs on the Sound page are by [Vindsvept](https://vindsvept.se) and [Scott Buckley](https://www.scottbuckley.com.au), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), converted to Ogg Opus. The starter class tokens are icons by [Sketch Studio](https://www.fiverr.com/sketchstudioart), commissioned by Maatlock of [maatlockstavern.com](https://maatlockstavern.com), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), redrawn as pencil sketches on parchment. Other asset and library credits are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Atlas VTT is free software. Copyright (C) 2025-2026 Fabian Urbanek.

You can use it for any purpose, including streamed, recorded, and paid games. You can redistribute and modify it under the terms of the [GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`) as published by the Free Software Foundation. If you distribute Atlas VTT or a modified version, or let others use a modified version over a network, you must make the complete source code available under the same license. It is distributed in the hope that it will be useful, but without any warranty; see the license for details.

Additional permission under GNU AGPL version 3 section 7: if you modify this program, or any covered work, by linking or combining it with [Obsidian](https://obsidian.md) (or a modified version of that program), the licensors of this program grant you additional permission to convey the resulting work.

Releases up to and including 0.1.6 were published under the PolyForm Noncommercial License 1.0.0. If you want to use the code under different terms, contact Fabian Urbanek.

Your campaign content remains yours. Third-party components retain their own licenses.
