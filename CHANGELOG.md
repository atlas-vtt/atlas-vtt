# Atlas VTT changelog

<!-- Generated from changelog/*.md. Run npm run changelog:generate. -->

## 0.26.2 — Maintenance release

2026-12-31

### Improved

- **Saving:** Works as in 0.25.0 again, without the crash protection added in 0.26.0, which Obsidian's plugin review mistook for a self-update

## 0.26.1 — Hotfix for 3D tokens on Windows

2026-12-31

### Fixed

- Fixed a bug where 3D token shaders would crash on Windows

## 0.26.0 — 3D tokens and bulk editing

2026-12-31

### New

**3D tokens**
- Token art stands out of its ring and throws shadows that move with the lights on the map
- New tokens start in 3D, the ones you have stay flat until you change them
- **Graphics Settings**: turn 3D tokens on or off and set the quality of their shadows

**General**
- **Atlas VTT - Books:** Cut creatures out of PDF pages as tokens, without background or text (comes with Books update)
- **Edit token:** Select several tokens and edit them all at once
- **Plugin API:** Plugins can open the token creator and editor, and make tokens player characters ([docs](https://atlas-vtt.dev/docs/api)). Partly contributed by young-george

### Atlas Online

- **3D tokens:** Players see tokens in 3D too
- **Between sessions:** Changes players make to their sheet are kept on the server until the next session, on all their devices

### Improved

- **Starter tokens:** All 155 now have a 3D effect
- **Maps from images:** Create maps from images in the file explorer. Contributed by young-george
- **DM screen:** Hide the note or book to give the statblocks the whole screen. Contributed by young-george
- **Statblock rolls:** A value can set a die's size, such as `1d@dex`. Contributed by jorgegomzar
- **Dynamic lighting:** Faster on maps with torches, most of all on weaker graphics
- **Create tokens:** Multiple refinements to zooming and to the overflow area

### Fixed

- **Saving:** A crash while Atlas saves can no longer empty a map or remove a campaign
- **Tokens:** Editing a token keeps its picture and crop
- **Token lists:** Tokens with a lot of overflow no longer look tiny in lists and statblocks
- **Maps:** Pictures saved with a rotation no longer open as shuffled pieces
- **Lights:** Dragging a light is smooth on maps with many walls
- **Health bars:** Saving collection settings no longer hides them on new scenes
- **Initiative and dice:** Players no longer see "Unknown Creature" for creatures without a nameplate or where it's hidden

### Atlas Online Fixes

- **Character sheets:** Deleting or reassigning a character removes its sheet from the previous player
- **Music:** Plays through in Firefox instead of stopping after two seconds
- **Animated tokens:** Players see a token's picture even when its video cannot play
- **Graphics:** The table comes back by itself when a browser loses its graphics, without showing what fog hides

## 0.25.0 — Token rings, inventories and the Atlas Update Hub

2026-12-28

### New

**Token rings**
- 4 new token rings and the ability to add custom rings including animated ones
- Let parts of artworks reach over rings, and erase stray bits
- Add a background in any colour behind see-through token art
- Zoom and move a token's art at any time in Edit token
- Choose the default ring for tokens in Appearance settings
- Other plugins can add their own rings via an API

**Characters**
- **Inventory:** Manage a character's items and coins in a tab beside their note
- **Party inventory:** One shared inventory for the whole party
- **Abilities:** Give abilities limited uses that come back with a rest
- **Feats, spells and boons:** Keep them as notes and give them to characters as abilities

**Updates and plugins**
- **Atlas Update Hub:** One window that tells you when updates for Atlas and its add-ons are available, and lets you read their changelogs
- **Open to other plugins:** Third-party plugins can join the Update Hub, so you get notified about their updates and can read their changelogs there too
- **Plugin API:** Plugins can also add rings, tint tokens and extend the token menu ([docs](https://atlas-vtt.dev/docs/api))

**General**
- **Player window:** Players can move the party's tokens by touch or mouse (off by default)
- **Followers:** Let a token follow another one
- **Movement limit:** Limit players to their token's speed on their turn
- **Extra turns:** Give a creature several turns per round in the initiative tracker

### Atlas Online

- **Between sessions:** Players can now view their character sheet when no table is running
- **Notes:** Players can sort notes into folders. Notes can now be selectively shared with chosen players or everyone
- **Hit points:** Players can change their hit points and resources directly on their token
- **Items:** Players can add items, change their amounts and trade with the party
- **Sharing:** Players can show an item or ability to everyone or only to chosen users
- **Abilities:** Players can sort their abilities and move them between tabs
- **Purse:** New coin design with room for up to 20 currencies
- **Rests:** Call a rest for the whole party
- **Initiative:** Ask players to roll their own initiative
- **Moving tokens:** Players can add corners to a move and move several tokens at once
- **Map screen:** Switch between levels and world maps
- **Raise a hand:** Press H or the button next to More
- **Drawing:** Players can place stamps and draw in custom colours
- **Keyboard layouts:** Shortcuts adapt to QWERTY, Colemak and Dvorak
- **Display:** New options for a plain font, a small top bar and a compact initiative list
- **Dice volume:** Players can set the volume of other players' dice
- **Loading screen:** Updated animation
- **Quick start:** Start a table without creating a campaign first

### Improved

- **Dynamic lighting:** Up to three times faster when dragging tokens, even on huge maps
- **Create tokens:** Much faster saving and scrolling, with a cleaner sidebar UI
- **Token bars:** Updated Token UI with better UX
- **Dice:** New roll animations and sounds that match the reverb of your music and ambience
- **Hide the map:** The player window shows your campaign's world map instead of a black screen
- **Ruler:** You can now override measurement units for collections with relative range bands
- **Quests:** Drag to sort quests and nest them inside other quests
- **Remote Control:** Shows hit points, and the ruler can turn corners
- **Pins:** Show pin names to players and lock pins
- **Doors:** "Ask to open" no longer covers tokens
- **Resources:** "Own" shows a resource to players on their own tokens only
- **Statblock templates:** Choose where each tile appears on the players' page
- **Statblocks:** Linking and creating statblocks moved from the token's map menu to its card in the asset manager
- **Initiative tracker:** Portraits show the token art without its ring

### Fixed

- **Large tokens:** Rings now fill the token's squares at every size
- **Player view:** Tokens stop at walls while you hold H
- **Character sheets:** Hold four times as much text, so long spell lists fit
- **Hidden creatures:** Their turns, rolls and lighting no longer give them away to players
- **Token bars:** Bars shown to one side update when a token changes sides
- **Comments:** `%%comments%%` in notes, statblocks, items and quests stay hidden from players
- **Fog of war:** Soft and crackled edges look the same in every browser
- **Tabs:** The Obsidian tab shows the name of the current scene

### Atlas Online Fixes

- **Dice:** Players can roll when you're on another map or no map is shared
- **World maps:** Pins to animated maps now show and open for players
- **Joining:** Players keep their character when they rejoin with the page still open
- **Vision:** Creatures, auras and measurements match what each character can see
- **Music:** Starts faster

## 0.24.0 — Atlas VTT - Books

2026-12-21

### New

- **Books in Atlas:** New **Atlas VTT - Books** companion plugin. Organise your RPG PDFs in the **Books** tab with collections, folders, tags, and cross-book text search, and read them right over the map or beside your statblocks in the **DM screen**. Hide the Books tab anytime under **Settings → Optional tabs**.
- **Tokens, maps & handouts from books:** Extract tokens, maps, and scenes straight to your library and show page crops as handouts in the player window or at an online table.
- **Book-page & bookmark map pins:** Link map pins to a book page or bookmark. Hold Ctrl/Cmd to preview and zoom, pin previews onto the map (persisting across restarts), stash them (M) alongside stashed books, close them (W), or jump straight into the book.

### Atlas Online

- **Founder Edition:** Limited lifetime Founder licences are still available (233 of 500 seats left) and include immediate access to the Atlas Online closed beta at [atlas-vtt.dev/pricing](https://atlas-vtt.dev/pricing).
- **Token rotation for players:** Players can turn their own tokens (for vision cones) with Shift + drag, Q/E, or the turn buttons on mobile and Remote Control, with customizable keys under **More → Keys**.
- **Sidekick rolls:** Sidekick no longer reveals roll results under the statblock before the 3D dice finish landing in Atlas.

### Improved

- **Asset manager layout:** Moved Back and Forward into the folder bar aligned with the sidebar's Tags header, sorted tags alphabetically, and removed tab item counts for a cleaner header.
- **Map-to-scene tags:** Scenes created from a map now inherit the map's tags automatically.
- **Versatile damage rolls:** Formulas like `1d8/1d10` in statblocks and notes now roll as two separate rolls.

### Fixed

- **Fog of war & player vision:** Hidden creatures no longer show rings above Fog of War when player vision is enabled, and holding H hides unseen pins as tokens move.
- **Player window & TrueScale:** Closing the player window dismisses active handouts, shortcuts and dialogs stay in your main Obsidian window, and drag distances, measurements, and range rings keep their size when the GM zooms.
- **World maps:** Fogged world maps and linked scenes now appear under their fog and lighting in the players' Map view, with updated pin names.
- **Statblock templates:** Duplicating or pasting tiles now creates independent fields, and templates from the Armarium or other GMs no longer open as "Made with a newer Atlas".
- **Asset manager, creators & deletion:** Hardened saving and deleting across tokens, maps, encounters, and collections (preserving shared art, keeping encounter previews in sync, preventing duplicate saves, and clearing hidden selections when filtering).
- **Timers, sound & Sidekick:** Timers pause cleanly across scene switches and restarts, track loudness buttons step reliably while open, and Sidekick offers **New link** when a link belongs to another account.
- And many more smaller fixes and stability improvements.

## 0.23.0 — Founder Edition

2026-12-10

### New

**Atlas Online**
- **Founder Edition:** Now available on atlas-vtt.dev/pricing as a single one-time purchase. Get lifetime Mythos tier access, no subscription needed. Founders get into the closed beta right away and keep their access through the open beta and beyond. There are 500 available seats, and reservations are held for you for 14 days.
- Available until 1 April, 2027
- **Supporter Discount:** Everyone who supported Atlas on Patreon, contributed code, or playtested the closed beta gets a lifetime 10% discount on all purchases on the Atlas VTT website.

  Closed beta accounts receive it automatically. Patreon supporters and code contributors can email `support@atlas-vtt.dev` with their Atlas account email and Patreon or GitHub username to claim it. Thank you for believing in Atlas and helping make it better
- **Closed Beta**: Another 500 invite keys went out to people on the waitlist. The free, Legend and Mythos tiers of Atlas online remain in closed beta until Q1 2027

**Lights**
- Copy, cut, paste and duplicate placed lights with map clipboard shortcuts, keeping their settings, direction and shape. Contributed by CatapultTV
- Edit multiple placed lights at once: `Shift`-click (or `Ctrl/Cmd`-click) to select several and change, turn off or delete them together in one undoable step

**Pathfinder 2e statblocks**
- Dedicated Monster Core creature and GM Core hazard templates, with Perception-based initiative for creatures

**General**
- **Atlas Online** No longer an experimental feature (still in closed beta)
- **Rooms**: Room bucket fill is no longer an experimental feature

### Improved

- **Asset manager:** asset bulk deletion is more performant
- **Tokens:** clicking/dragging a token now always brings it to the top of the token stack
- **Widgets:** Accept relative changes such as `+3`, `-2`, or `-9/2` on counters, and `+5` or `-1:30` on stopped timers. Contributed by young-george
- **Dice:** Roll results dismiss after 4 seconds instead of 10 with 'Fast Dice' enabled. Click any result to dismiss immediately or hover to keep it open
- **Shortcuts:** `Ctrl/Cmd+D` duplicates selected tokens and lights now
- **Pins:** Previewing a pin linked to a note heading shows only that section (matching Atlas Online), with a button to view the full note
- **Sidekick:** Added an **Open Sidekick** command to Obsidian's and Atlas's command palettes for better discoverability
- **Graphics acceleration notice:** Persistent notice with a help link now shows when graphics acceleration fails on any operating system

### Fixed

- **Player window:** condition tooltips no longer show unless the token is hovered over in the initiative tracker
- **Player window:** More stable upon scene changes and level switches
- **Statblocks:** Computed template values (like proficiency from level) work in `@` references (e.g. `@proficiency + 3`) and can be added to the next roll, including templates using `addToRolls`
- **Notes:** fixed dice roll issues within obsidian notes
- **Encounters:** encounter thumbnails won't stop showing anymore when moving/sharing the encounter
- **Levels:** Fixed grid alignment being messed up in multi-level scenes
- **Grid detection:** fixed grid detection animation sometimes bugging out
- **Random tables:** Adding, removing or reordering tables in a note preserves imported tables' settings, and the picker offers only new tables
- **Combat banners:** "Combat has started" and "Combat has ended" display in full again in Obsidian 1.7 and Firefox, and wrap on narrow screens
- **Scene saves:** Selecting a token or switching tools no longer saves the scene when nothing changed

### Atlas Online Fixes

- Players without an assigned token now show **No token yet** beside their name in the online panel
- Token conditions load faster

Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Alex M. Griciuc, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daria Ambrose, Deus Ex Minima, Dewwww, Dirk, DM Teddy B, Dom Bosco, Erv Walter, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, James, Joe Wehr, Josh Zindler, Joshua Herrin, Justin Wright, Kevin Hait, Krangal, LittleBlueShyGuy, lmc, Lynn Martin, Markus Baumann, Mason Parrish, Michael Breuer, MrEhm, Nick, Nug Nug's Dry and Boney Tug Tug, Pau Benazet Montobbio, purahfi, SamDark, Scaradeus, ShonkyMapCo, TH, The Bittersteel, Tim, Tim Roddick-Hull, Tobias Redlich, Venivici, Voider Elf, Xethgnur, z-lf, Zack Samuels and ΩPUS. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.22.1 — Maintenance release

2026-12-03

### Fixed

- Republished so Obsidian's Community Store reviews Atlas again; nothing in Atlas changed

## 0.22.0 — Weather and animated tokens

2026-12-02

### New

**New Feature: Weather**
- Snow, rain, embers, a sandstorm, drifting clouds or mist over the whole scene, from the lighting tool's menu
- Set the wind, its speed and how dense the weather is while you play
- Players see weather only where they see the ground

**New Feature: Animated tokens**
- Use a video (WebM, MP4, M4V) or an animated GIF, WebP or PNG as token art, transparency included
- Add one in the token creator like any image

**New Feature: A picture as the fog**
- In the fog tool's More menu, choose Picture and pick an image from your vault: players see it wherever the fog covers
- Stretch it over the map or tile it at the size you set

**Statblock templates**
- Native Atlas Statblocks are no longer experimental
- Statblocks from Fantasy Statblocks work as before

**General**
- Lights: Vision cones fade softly at their sides
- Starter music: Scott Buckley's music, almost 18 hours in eleven packs, sci-fi and cyberpunk among them

### Improved

- GM view: ground under fog or out of every token's sight turns grey, so the map stays readable
- Fog opacity in GM view: at 100 % you see the fog as the players do
- Large maps: panning and zooming feels smoother
- Large scenes with several floors use less graphics memory
- Fog on large maps takes far less memory and paints faster

### Fixed

- Roofs now show correctly to the players of a token with a vision cone
- The selection box takes a large token as soon as it touches its art, and no longer a small token it only passes
- After a graphics card reset, players are no longer shown tokens the lighting hides
- DM screen: saves and skills written as quoted numbers (`"9"`) now show their sign and can be rolled
- "Update sight when a token is dropped": the light of an area that follows a token now waits for the drop too
- Sidekick: statblock tabs such as Bonus actions or spell levels now switch when you tap them
- Atlas no longer overwrites your settings when it can't read its settings file; a damaged file is moved aside instead
- With "Show toolbar on hover" on, the map tour shows the toolbar while it points at it instead of an empty frame
- Right-click an image in a note in Reading view to show it on the player view, as in Live Preview
- A game system's built-in senses, like Darkvision, can now be removed from a collection and restored later
- A new scene no longer opens with the dice log and fight of the scene shown before it in the same tab
- Before a fight starts, the tracker no longer highlights the first combatant added or dims the others
- Deleting a token keeps its art and its placements when another token uses the same image
- Deleting a scene from an older collection also removes its map file
- A wall line or stairs corner you're drawing no longer freezes over a note pin, and a click there places the next point

### Atlas Online

- Players see the scene's weather, animated tokens and your fog picture
- Phones and tablets use less memory on large maps, so the page reloads less often
- Character sheet: a long ability no longer runs off the bottom of the window, its card scrolls
- Character sheet: a value you change no longer flips back while you edit the field beside it in case of conflicts
- A pin that opens another map can be hidden from online players: untick "Reveal to players" in the pin menu
- The GM's rest request card shows the player's name again; long names are shortened and the buttons move below

Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, James, Joe Wehr, Josh Zindler, Joshua Herrin, Justin Wright, Kevin Hait, Krangal, LittleBlueShyGuy, lmc, Lynn Martin, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, purahfi, SamDark, Scaradeus, ShonkyMapCo, Tim, Tim Roddick-Hull, Tobias Redlich, Venivici, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.21.3 — Back in the Community Store

2026-11-28

### Fixed

- Atlas passes Obsidian's automated plugin review again and is back in the Community Store

## 0.21.2 — Sidekick polish

2026-11-28

### Improved

**Sidekick**
- The fight list looks more like the initiative tracker's compact view
- Changing a Token's HP and finding it via the locate button in a statblock now works with your Sidekick
- While a campaign is played, its world map shows faintly behind screens
- Statblocks slide in, a key's options move from step to step, and panels look like your phone's own
- Sidekick's panel in Atlas shows a bigger QR code, easier to scan from across the table
- A new Sidekick key opens and closes the player view
- Sidekick's QR code stays blurred until you click it, so it never shows on stream
- Sound view: switched position of Levels and "Now playing" widgets so that on phones you don't accidentally changes volumes while swiping

### Fixed

- On Android phones and tablets, a button you tapped no longer stays highlighted
- Sidekick: a tap while the screens slide no longer changes a level or presses a key
- Initiative by cards: after a delayed combatant acts now, swapping two cards no longer gives the turn again to someone who already acted
- Laser pointer and grid alignment: the mouse cursor no longer turns back into an arrow while you move it over the map

### Atlas Online

- A player whose token waits beside the map sees "You" on its initiative card and is told when it is their turn again

## 0.21.1 — Sidekick fix

2026-11-27

### Fixed

- Sidekick works with any free Atlas account, no Atlas Online access needed

Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, James, Joe Wehr, Josh Zindler, Joshua Herrin, Justin Wright, Kevin Hait, Krangal, LittleBlueShyGuy, lmc, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Tim, Tim Roddick-Hull, Tobias Redlich, Venivici, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.21.0 — Sidekick

2026-11-27

### New

**New Feature: Sidekick (Atlas Online)**
- Your DM screen on a phone or tablet: a Stream Deck-style grid of keys, sound controls and the statblocks of your current map with initiative and rolls. Start it on the DM screen and scan the QR code

### Fixed

- Fixed bug where music would sometimes drops out while the Sound page was open
- Scroll bars in the music list, the library and the asset manager work again on older Obsidian installs
- Statblocks: counters on the DM screen and on hover cards update at once, and quick presses all count
- After a graphics driver crash, maps, lighting, fog, token art and 3D dice come back by themselves instead of staying black or blank
- Dice: numbers on coloured dice now have better contrast
- Faint text such as hints, counts and placeholders is easier to read in every look
- Medieval and Sci-fi looks: in source mode, only a bold word that opens a line uses the heading font
- Table log: roll totals are readable with any accent colour
- Appearance settings: dragging in the colour picker is smooth now
- Stream Deck: Freeze, Curtain and handout keys now work at an online table without a player window
- Initiative: removing the combatant whose turn it is passes the turn to the next one who can act
- Initiative by cards: a combatant's menu now offers Delay Turn and Act Now

### Atlas Online

- Changes to settings such as Shared vision or remote mode reach players at once instead of up to a second later
- Players see initiative grouped by sides on maps that use a game system preset you made
- Character sheet on a phone: Bonus Actions no longer shows as an empty Actions section

Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, James, Joe Wehr, Josh Zindler, Joshua Herrin, Justin Wright, Kevin Hait, Krangal, LittleBlueShyGuy, lmc, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Tim, Tim Roddick-Hull, Tobias Redlich, Venivici, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.20.0 — Remote Control and Appearance Settings

2026-11-25

### New

**New Feature: Remote Control (Atlas Online)**
- Switch between "Token Control" and "Remote Control" play modes for your players
- Remote control allows them to move their tokens with their phones in a gamepad-like style while watching the local player view together

**New Feature: Door actions (Atlas Online)**
- Players in Atlas Online can now ask to open doors which will prompt the DM to accept or deny

**New Experimental Feature: Bucket Fill for room placement**
- Easily fills a room up to the walls drawn on the map. Contributed by ThatMattLatt

**New Feature: Welcome wizard and looks**
- Introduced a welcome wizard for a better first time user experience
- Atlas now has looks of its own, no theme to install: Medieval, a new Sci-fi look, or keep your own theme
- Pick a look in the welcome wizard or under Appearance settings in the command palette

**Appearance settings**
- Choose between running your native Obsidian theme, the classic Atlas Ivy theme or a new modern/sci-fi theme
- Change your accent color, toggle transparency, remove rounded corners or hide Atlas UI elements for a more minimal look

**Player view**
- New settings for resource visibility: All, enemies, party or none
- Redesigned table settings

**Armarium: Music**
- Share a track or an album from the Sound library, with a cover, an artist and a track order
- Install albums and tracks from the Armarium into your music folder, ready to play

**General**
- Reorder widgets by dragging them in the command palette's Widgets page

### Improved

**Performance**
- Moving and selecting tokens: about 5x smoother
- Going back to a scene you had open: about 3x faster
- Switching floors: about 3x smoother
- Importing very large maps: more than twice as fast
- Atlas' share of Obsidian's start-up time: cut in half
- Opening a scene for the first time: about 25% faster
- Panning and zooming: about 70% less processor load
- Opening Dice settings and Appearance settings: about 8x faster

**General Improvements**
- Initiative cards show conditions for combatants without tokens
- Stream Deck: keys set to "Music in mix" now work as the Music key
- Rooms: a menu with brush size and Stabilization, hold Shift to keep strokes straight. With a contribution by ThatMattLatt

### Fixed

- The toolbar's Lighting button is now translated
- Initiative cards show cut-out tokens whole instead of zoomed in
- DM screen: arrow keys and Enter work in the list of notes to link to a map
- Sound settings: the Master slider follows the Sound page and the Stream Deck
- Stream Deck: a Master volume change is no longer undone by the next setting change
- Stream Deck: volume keys stop at +6 dB
- Sound: the library's Music and Ambience counts match the list
- Sound: long tag names show in full on hover
- Sound: turning up reverb no longer makes a sound louder
- Stream Deck: the Music and Ambience keys now move the Sound page's faders correctly
- Deleting a scene stops showing it to players: a new scene made later with the same name no longer appears on the player view by itself

### Atlas Online

- Shared Vision is now a setting toggle
- Hide the map and Pause now reach online players too
- Opening a local player view is now easier during an online session
- Better error messages
- Party tokens under Fog of War stay visible and movable for their players
- Letting in several waiting players at once no longer removes all but the first


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, James, Joe Wehr, Josh Zindler, Joshua Herrin, Justin Wright, Kevin Hait, Krangal, LittleBlueShyGuy, lmc, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Tim, Tim Roddick-Hull, Tobias Redlich, Venivici, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.19.0 — Music packs and Stream Deck

2026-11-22

### New

**Music packs**
- Atlas now ships with an optional, premium music collection of over 28 hours, 365 free, beautiful fantasy tracks by Swedish artist Vindsvept on the Sound page, in ten packs sorted by mood 
- For streaming credits: You can copy a credit line from the Sound entry in Obsidian's Atlas settings

**Native Atlas Stream Deck Support**
- start or end combat, hide or reveal the local player view, switch the shared scene, play moods, pause, skip and change volume all directly from your stream deck 
- hover your mouse over any image in obsidian and click the stream deck button to share the handout with players. clicking again will dismiss it. works with Atlas Online and the local player view
- Configure under Settings → Stream Deck

**Downloads**
- a button at the bottom of the Sound page shows your downloads and lets you cancel or retry them

### Improved

- Improved performance for download of starter ambience pack
- Improved performance of sound page with many tracks
- You can hide the starter ambience and starter music offers
- Sort the Sound library by name or length by clicking a column heading
- Smoother dragging for initiative tracker entries
- The dice tray only offers advantage and disadvantage where the collection's dice rules support it
- When combatants act by sides, drag a side's heading to choose who goes first
- Ranges from the measure tool now show in the player view and to online players

### Fixed

- Long translations no longer overlap in rows of buttons
- Clicking a hex linked to a note works again when a drawing covers the hex
- Clicking the map while a light's panel is open now only closes the panel
- FLAC files no longer fail to import on the Sound page
- Values written with `adv` or `dis` (`+7 adv`) now work in statblocks, references, sums and saved rolls
- "Combat has started" and "Combat has ended" now show in the middle of the player view when the initiative list is vertical
- The initiative list shows a fade at the bottom when there is more to scroll
- Forget explored areas now forgets every floor of a scene
- Sharing to the Armarium no longer fails when the server has a short hiccup
- Fitting the grid of a moved floor no longer turns the map black
- Position floor on a hex grid no longer jumps a row at the map's edge

### Atlas Online

- Players can roll and edit values written with `adv` or `dis`, in the dice tray and on the character sheet
- The character sheet shows statblock text formatted as in Obsidian: bold, links, no raw HTML
- Improved performance of lit scenes on Windows hybrid graphics laptops
- The laser dot no longer stays on the map after a player lifts their finger on a phone or tablet
- Pinch-zooming the world map in Safari on a Mac is now smooth
- Numbers with a reference (`@dex.mod`) on the character sheet show their value
- New modern/sci-fi theme available for Atlas Online


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, Jake kulig, Josh Zindler, Joshua Herrin, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Tim, Tim Roddick-Hull, Tobias Redlich, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.18.0 — Initiative, dice and seven languages

2026-11-21

### New


**Initiative Improvements** (contributed by ThatMattLatt)
- Party tab in collection settings: add your players to the tracker without tokens
- Add enemy adds a generic combatant without a token
- Reset initiative clears numbers and conditions and keeps the combatants
- Compact view for the tracker
- Players' list as a column or a row (Horizontal initiative), and mirrored for both tables sides
- Turn banners for the start and end of a fight
- Player view settings for list size and maximum cards shown

**Dice**
- Click dice in your notes (2d6+3, d20, +4) to roll them in Atlas. Contributed by young-george
- Write adv or dis after a roll to roll it with advantage or disadvantage (1d20+5 adv), also in statblocks (Stealth +5 adv)
- Saved rolls: save a roll under a name and roll it with one click
- Edit the tray's dice row: reorder, remove, add any die and pin saved rolls
- Saved rolls can have their own dice look and rules, as in the Dice Lab
- Saved rolls and the dice row belong to the collection
- Atlas Online players will see the same pinned dice as the DM

**Sound**
- Loop points for music, set from the waveform or the library menu. Contributed by ThatMattLatt
- Crossfade and start-at-loop buttons for each track. Contributed by ThatMattLatt
- Hover the waveform to see the time
- New Hotkey: S to open the soundboard directly and again to close it
  
**Position floor**
- Drag a floor over the one below to line up maps of different sizes
- Tokens, walls and lights move with the floor

**Tokens**
- Small and Tiny token sizes. Contributed by Jackson98Tomphson
- Shift-drag a token to turn it towards the pointer
- Kept measurements can follow a token (Follows token in their menu)

**Armarium**
- Share and install single statblock templates, game systems and dice sets
- Share or export them from their menus
- A shared template's page shows its statblock card, filled with sample values
- My uploads shows everything you shared and whether a new version is still processing

**Translations**
- Atlas is now available in German, French, Spanish, Portuguese, Italian, Russian and Chinese. Italian contributed by Jackson98Tomphson

**General**
- Hold down shift while dragging a token to rotate it
- New setting to only show toolbar on hover, in Customize toolbar
- Initiative by sides can roll once at the start of a fight. Contributed by iviaxpow3r
- Quests can be hidden from players. Contributed by young-george
- Forget explored areas is now in the command palette. Contributed by CatapultTV

### Improved

- Redesigned Initiative Tracker with support for the Atlas VTT obsidian theme
- Improved animations for measurements
- Hold M and drag to measure without changing your equipped tool
- Kept cones, squares and lines have a rotate handle. Contributed by aryistia
- Condition badges grow with the token
- Token height shows only on hover or selection
- Images shown to players appear even while map is hidden on local player view
- Dice labels cover whole brackets: (1d10+12)[necrotic]
- The DM screen can show only the player characters' statblocks: pick Players beside This fight and All

### Fixed

- On Windows, converting linked music now moves the originals to the trash when you chose that
- The asset manager sidebar shows the Armarium's tags while the Armarium is open
- Roll results show only after the dice land in the log
- Improved long track length display in the sounds view

### Atlas Online

- The character sheet shows every value a table works out (a 5E sheet's Save beside its Mod), and each one rolls
- Rolls from the character sheet show the token's portrait, also for players with several tokens
- Tokens that have to wait for their turn show a not-allowed pointer
- Fixed issue where the page went black when the GM changed a statblock with counters
- Fixed issue where text fields on the character sheet didn't grow with their text in older Safari


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, Jake kulig, Josh Zindler, Joshua Herrin, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Tim, Tim Roddick-Hull, Tobias Redlich, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.17.0 — Armarium, documentation and the dice tray

2026-11-18

### New

**New Feature: Armarium and Documentation directly within Atlas**
- Browse the Armarium right inside the asset manager: choose the shop icon at the end of the tabs, or Armarium in the command palette
- Install a collection with one click. The import review shows what's included before anything is added
- Share your own collections in the Armarium without leaving Atlas
- Read the documentation inside Atlas: choose Documentation in the command palette

**Updated: Dice tray**
- Updated UI/UX for Dice tray
- Roll history: open it to see your recent rolls and roll any of them again. Enter repeats the last roll
- Formulas can add, subtract, multiply and divide with brackets, and roll d% and Fate dice (dF). Dice can reroll (4d6r1), explode (2d6!), keep or drop the highest or lowest (4d6kh3, 2d20kl1), count successes (8d10cs>=8) and carry a label (2d6[fire])
- Everything has a key: number keys add dice, N, A and D choose advantage, S shows the roll to players and / jumps to the formula
- Right-click or Alt-click a die to take one away, Shift-click it to roll it at once
- Results show the formula and whether players saw them, and stay on screen while you hover them. Dropped dice show in brackets

**Cheat sheet and documentation**
- A question mark button at the bottom right of the map opens the cheat sheet with every keyboard shortcut, as do ? and Cheat sheet in the command palette
- Customize toolbar can hide the cheat sheet button and the online play button too

### Improved

- The command palette opens the DM screen and the Sound page, and Escape closes the DM screen. Contributed by young-george
- TrueScale: drag the frame players see by its new grip to move them with you at once, as before 0.13.1. Alt moves it off the grid, Escape puts the players back. Contributed by aryistia
- TrueScale: Show players here keeps the staged frame in place while the players' frame glides to it. Contributed by aryistia
- Sound is no longer an experimental feature: the Sound page, its commands and its shortcuts are there without switching anything on
- Experimental features can now be switched on and off in Atlas's settings tab, not only in the command palette
- The Saver lighting now shows light reflected into shadows, like the other quality levels
- Various UI/UX improvements across Atlas. Atlas now uses it's own tokens for corner rounding of UI components in order to ensure Atlas looks the same across all platforms which wasn't previously the case by using the native Obsidian tokens. If you want your Obsidian theme to also change the corner rounding of Atlas you'll have to adjust the theme to include Atlas in it's scope

### Fixed

- Edit Token stays where it opened: switching vision or a carried light on or off no longer moves the dialog away from the pointer. Contributed by bbell-sys
- The token creator saves zoom and position for tokens without a ring. Contributed by aecorn
- Players no longer see tokens standing just outside a lantern's beam in the dark
- A door drawn in Rooms mode now stays where you put it instead of stretching to the nearest corner, and opening it opens the wall it was drawn on
- Music tracks in a linked folder now show their waveform while they play, as dragged-in tracks always did. They have to finish processing for the waveform to show
- Map photos taken in portrait on a phone no longer show parts of the map in the wrong places or squeezed when zoomed out
- The TrueScale frame on the map no longer lags behind, flickers or shakes while you pan with the player window open
- Tokens without a ring are now as large as tokens with a ring and fill their square
- Grid alignment by measuring now accepts corners anywhere on the map, so levels padded with black can be aligned
- The player window keeps following the map when it sits on another virtual desktop
- On Windows and Linux, with the tab bar hidden (Atlas Sidebar), the widgets slide out from under the window's minimise, maximise and close buttons while you use them

### Atlas Online

- Players now see the fog edge the GM chose instead of a hard edge
- Quest pins on maps inside the world map now show to players while the quest is Active, and the campaign page says when players see a quest's pin
- A note shared with players that contains a table now shows it as a table instead of raw | lines


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Dom Bosco, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, Jake kulig, Josh Zindler, Joshua Herrin, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Tim Roddick-Hull, Tobias Redlich, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.16.0 — Draw, Text and Fog tools

2026-11-14

### New

**Updated: Draw and Text tool**
- Draw and Text are now one tool with its own toolbar: Pen, Line, Rectangle, Ellipse, Text, Stamp, Cells and Eraser
- Drag to draw a line or shape, or click point by point
- Shapes and stamps snap to the grid, hold Alt to place them freely
- The eraser cuts only where it passes, hold Alt to remove whole drawings
- Shortcuts: B for the Draw tool, T for Text, E for the eraser remain

**Text on the map**
- Type on the map: click for a label, drag for a text box
- Three fonts (Medieval, Sci-fi, Mono) and three looks (outline, dark plate, plain)

**Hide, layer and edit drawings**
- Hide a drawing or text from your players
- Lock, group, bring to front and send to back

**Stamps and cells**
- Stamps use every pin symbol in any colour
- Cells colours whole squares and hexes

**Updated: Fog tools**
- The fog tool has its own toolbar: Fog and Eraser, with the shapes Brush, Rectangle, Polygon, Lasso, Cells and Room
- Cover all hides the whole map, Delete all fog clears it
- Rectangles and polygons snap to the grid and to walls, hold Ctrl or Cmd to place them freely
- Cells adds or erases fog on whole grid cells
- Hold Alt to do the opposite: erase with Fog, add fog with Eraser
- , and . change the brush size
- Set how dark fog looks to you in GM View, and hold H to see it as your players do

**Reveal, hide and delete fog**
- Fog that touches becomes one area
- Right-click fog to reveal it, hide it again or delete it

**Rooms from walls**
- Room: click inside a room to fill it with fog or clear it
- Hide all rooms covers every room on the map in one step

### Improved

- Carving and filling rooms is much faster on large maps. (Thanks ThatMattLatt)
- On Windows and Linux, the window buttons hide over a map so they no longer cover the widgets (hover to reveal)
- Players now see a dragged token's move description as you do
- Freeze player view is no renamed to "Pause player view" and has a button in the player view bar shown when opening a local player view
- Local player view settings renamed to "Player View Settings". Now separates options which pertain to online play
- Optimised search for Atlas Command Palette

### Fixed

- Tokens and pins under fog can be clicked and dragged
- The TrueScale frame and its bar show only while TrueScale is on
- The player window no longer says "Camera paused" after you return to its scene
- The eye and the close button on a scene tab are easy to click again. Reported by Tanaros, Meisterdieb, George and Theo Chronis (thanks guys)
- Online, the eye on a floor shows that floor to players at once.
- Ctrl/Cmd and hover shows a token's statblock with every tool.
- Laser pointer is no longer pixelated on Linux

### Atlas Online

- Draw tool added for players (can be toggled in player view settings)


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, Josh Zindler, Joshua Herrin, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Tim Roddick-Hull, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.15.0 — Measure tool, spell effects and movement

2026-11-13

### New

**New Feature: Measure tool Updates**
- The Measure tool now has it's own secondary toolbar
- Measure around corners: press Space while you drag, or click point by point. The ruler shows each leg and the total
- Keep (K) leaves measurements on the map and saves them with the scene. Hold Shift as you let go to do the opposite once
- A kept measurement has a handle: drag it to move the measurement, click it to change its colour, hide it from players or delete it
- Areas snap the way the collection settings measure, tint the cells they cover and stop at walls and closed doors (optional)
- Tokens inside an area get a ring and are counted
- Option to select all tokens within a measurment
- Hold Alt to measure without snapping to the grid

**Spell effects, light and auras**
- Persistent areas can show Fire, Frost, Lightning, Mist, Radiance or Shadow effects
- Persistent measurements can emit light. Shadows count as magical darkness
- Auras: give a token an area that follows it, from the token's menu

**Movement, height and ranges**
- Movement steps: a collection names its moves, such as Move and Dash. A dragged token's line takes the step's colour and shows moved / speed
- A token's speed comes from its statblock, or you set one in Edit token
- Height: lift a token off the floor from its menu. Rulers count the height between two tokens
- Range check: select a token and point at another with the measure tool to see the distance between them
- Ranges: click a token for rings that show its range bands, or how far each movement step gets it

**General**
- Custom units: give a collection's unit a name of its own, such as mi. A single scene can have its own unit
- Choose whether a dragged token shows its distance always, only in combat or never

### Improved

- Rooms are real walls now: drag their points, delete them and give them doors
- The lights you can place sit in the bar beside the lighting modes
- The Rooms panel is gone: rooms from 0.14.0 become walls when you open the scene
- Improved low light visuals with dynamic lighting enabled

### Fixed

- Creating a statblock from a token no longer says it failed when only the link to the token went wrong
- Creating a statblock from a token also offers your own statblock templates
- A statblock value that tracks a number shows its own pattern instead of "current / max"
- Fixed the spacing between the name and the text of actions and traits in statblocks
- Statblock descriptions with several paragraphs or a list no longer hide the rest of the card on older Obsidian installers
- Statblock text no longer leaves a stray bracket after some links
- Hovering a link to an Atlas statblock note shows the statblock, not only its properties
- A Counter's maximum changed in a statblock template reaches the statblocks that use it
- Statblocks moved from Fantasy Statblocks show their Tier and the text of their features
- Moving Fantasy Statblocks statblocks into their notes no longer leaves notes behind
- The statblock preview of the initiative tracker is no longer cut off near the bottom of the window
- Initiative by sides puts player characters on the players' side in scenes without dynamic lighting
- Renaming a folder in the asset manager keeps the new name and the assets inside
- Creating subfolders and moving folders in the asset manager now last
- Deleting a folder in the asset manager moves what it holds to the parent folder
- Saving changes in the asset manager no longer slows down as the library grows
- Moving the Atlas folder inside the vault and back no longer leaves scenes without their map images
- A Base that Atlas cannot read no longer hangs on "Reading…"
- Collection and campaign settings no longer close on a click outside or Escape while they hold unsaved changes
- The scene's Token Settings follow the played campaign's game system at once
- The Scene levels page lets you change the map image of a scene with a single floor
- Transparent parts of an upper floor show the floor below on scenes without dynamic lighting
- A large map can always be zoomed out until all of it shows
- A map without a grid no longer searches for one each time its scene opens
- Text placed on the map stays sharp when you zoom in and on the player screen
- A click on a wall selects only the walls joined to it
- Ctrl+click on a Mac trackpad opens the right-click menu on the map
- The first click with the pin, pen or fog tool after clicking a pin or token works again
- Note pins can no longer be placed while the players' view hides them
- A note pinned to the map stays pinned after you click its pin or use its Open file button
- A tooltip no longer blocks the buttons it covers, and shows again when the pointer slips off an icon and back
- Notices go away properly when the system has animations switched off
- Obsidian quits properly on macOS with Atlas enabled

### Atlas Online

- Players see your measurements as you made them, with their colour, effect, light and auras, and measure with the same five shapes
- Note pins your players may read on the world map and the maps it leads into show in their book
- Large world maps open at once and stay sharp when players zoom in
- The start menu says when a campaign's game system replaces the collection's
- A Public roll always reaches your players
- Players read the new note when you point a pin they found at another note
- A player whose page fell out of step with the table catches up by itself
- Two tokens linked to the same statblock no longer freeze Obsidian when two players play them
- A player keeps their character sheet while their token is hidden or out of sight
- A token given to a player shows its statblock and abilities before the map shows the token
- Abilities named with a long link show their plain name and text
- A token a player drops no longer rests halfway through a wall
- The GM's map always shows the table log button while a table runs


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daniel Mensinga, Daria Ambrose, Deus Ex Minima, Dewwww, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, Josh Zindler, Joshua Herrin, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, MrEhm, Nick, Pau Benazet Montobbio, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Tim Roddick-Hull, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.14.0 — Rooms, pin names and a tidier lighting tool

2026-11-10

### New

- Rooms: place rooms with the lighting tool instead of drawing walls one by one. Contributed by ThatMattLatt
- Pins can show their name on the map: the note's name or one you give them
- Pins you show to players appear in the player window with their names
- New button to pause audio asset conversion in Soundboard

### Improved

- The lighting tool's modes and tools sit in two small bars above the toolbar, and its menu is much shorter
- Rooms are listed in their own panel at the top left of the map
- Lighting settings are now a page in the command palette, like the grid and token settings
- Right-click a wall to add a point where you clicked
- Various improvements to the Asset Manager UI

### Fixed

- Defeated tokens no longer give their players sight under dynamic lighting
- Fixed bug where hovering a token linked to a Fantasy Statblocks note showed its plain note without the statblock when FS wasn't done parsing the vault
- A token whose statblock note is gone shows a red badge, and clicking it lets you link another
- One-way walls no longer draw a dark line across passages when ray tracing is off
- "New statblock…" in the Link Statblock dialog opens its menu in front of the dialog
- Recovery buttons restore HP, Stress and other tracked numbers again when a resource has the same name
- Tokens on an open map take the new maximum when a resource is pointed at another statblock field
- Counters such as spell slots can be ticked off in statblock hover previews and the DM screen
- Saved snapshots that were missing from the snapshot tray show again
- The player window is live again when you reopen the scene it was showing
- Statblocks with large tables no longer freeze Obsidian
- Sound uses far less memory while preparing long files
- Dice rolled from a statblock within the Asset Manager show in front of the AM instead of behind it 

### Atlas Online

- Abilities named with a link show their plain name and the linked text in the players' Abilities tab


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daria Ambrose, Deus Ex Minima, Dewwww, Eskil Bolsøy, George Young, Giodude, Hannes Pingel, Ionazh, Joshua Herrin, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, Nick, Pau Benazet Montobbio, Pavel Zinoviev, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.13.1 — Scene tab dragging, TrueScale staging and sound sync

2026-11-06

### Improved

- Drag open scene tabs into a new order
- TrueScale: dragging the frame on the map no longer moves your players. Set it up, then press play on the frame and their view glides there

### Fixed

- Token names are readable in the light theme again

### Atlas Online

- Fixed issue where sometimes when playing sounds in Atlas Online the client play state would desync from the DM's host machine


Thanks to my Patreon supporters Aaron, Aaron W Scott, Aiden Hatcher, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daria Ambrose, Deus Ex Minima, Dewwww, George Young, Giodude, Hannes Pingel, Ionazh, Kevin Hait, Krangal, LittleBlueShyGuy, Markus Baumann, Michael Breuer, Pau Benazet Montobbio, Pavel Zinoviev, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.13.0 — Sound, free starter tokens and fog edges

2026-11-05

### New

**New Feature: Sound**
- A new Sound page on the DM screen for music and ambience, from folders in your vault or anywhere on your computer. It also opens in its own tab from the command palette, no map needed
- Starter ambience: download six free loops (forest, campfire, thunderstorm, beach, night marsh, cave) to play right away
- Moods: press a mood and the sound crossfades to it, while sounds both moods share keep playing. Save a mood from whatever is playing, and drag moods into the order you like
- Mix up to 8 ambience layers beside the music, each with its own fader. Every track plays at an even loudness
- Reverb on every layer. Each mood can sound like a room, a hall, a cave or a cathedral
- Music queue: crossfades between tracks, drag to reorder, repeat the list or one track, stop after this track, and see what played
- Search your tracks and moods with `/`, and filter by tags
- Stop all fades everything out, and one more press brings it back
- Link a mood to a scene or the initiative tracker for combat and it plays by itself

**New Feature: Free starter tokens**
- An empty collection offers 155 free creature and class tokens, sorted into tags, with 5E (SRD 5.2.1) or Cairn statblocks depending on what you choose

**General**
- Fog edges: in Atlas settings, Maps, make the edge of the fog soft or crackled, for you and your players. Contributed by ThatMattLatt

### Improved
- Right-click a scene in the asset manager and choose Open Scene. Contributed by marinojoey
- Tooltips only fade in and out when your system is set to reduce motion
- Confirm and delete buttons are easier to read

### Fixed
- The DM screen's text is sharp on screens without high resolution
- The DM screen keeps your All statblocks choice after you close it
- Statblocks: the choices of a "One of a list" value and of ability parts open over the card instead of being cut off
- A note previewed from a link in a statblock preview opens in front of the statblock
- Statblocks: emptying a linked statblock's hit points, or setting them to 0, removes the bar from tokens on the map
- Deleting a map also removes its image and thumbnail, unless something else still uses them
- Renamed statblock notes no longer show twice when you link a statblock to a token
- Statblocks: hit points a template stores under another name (such as `pv`) are no longer counted twice
- Statblocks: a renamed Counter row no longer shows twice
- Enlarged text boxes can be rotated again
- Settings opened from the command palette no longer close right after a quick click
- Holding Shift places a note pin in the centre of a square, as on hex grids
- With Show nameplates on in the player view, players only see the names your map shows: on the map, in the initiative list, the turn banner and rolls
- Deleted assets no longer come back from copies a sync tool left behind
- Exported collections include their random tables correctly again
- Encounter folder pins keep working after an import under another collection name
- Fixed memory leak when reloading Obsidian with Atlas enabled

### Atlas Online
- Players hear your music and ambience in sync on their own devices
- Players set their own music, ambience and dice volume under More, and can turn sound off on their device


Thanks to my Patreon supporters Aaron, Aaron W Scott, Andrew, Anna B. Meyer, basilisk, Bradley Bell, Carl Corneil, Chris Del Gigante, Daria Ambrose, Deus Ex Minima, Dewwww, George Young, Giodude, Hannes Pingel, Ionazh, Kevin Hait, Krangal, Markus Baumann, Michael Breuer, Pau Benazet Montobbio, Pavel Zinoviev, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.12.1 — TrueScale fixes, levels and multi-token actions

2026-11-02

### Improved
- TrueScale: better tooltips for various buttons
- TrueScale: the chips on the map have a cleaner look
- TrueScale: the frame players see no longer tints the map inside it
- Player window: better animation when switching between saved frames and when showing/hiding the map to players
- Tokens: The context menu options "Kill, Delete, Reset" now work with multiple tokens selected
- Tokens: Clicking on a HP bar with multiple tokens selected now allows adjusting for all selected tokens

### Fixed
- Scenes with several levels open on the level they were last shown on
- Fixed bug where player window couldn't be dragged
- TrueScale: saved frames can be shown and removed every time
- TrueScale: a moved Bring players here frame goes back to its place when a drag is cancelled, and no longer carries its position over to the next map
- Editing a value in the statblock beside a note no longer jumps away from what you are editing
- Picking or resetting a game system now correctly updates token resource widgets
- The confirmation for deleting a collection no longer opens behind the asset manager
- Tags in a selection of several assets: a tag only some of them have now goes to all of them when pressed, and from all of them when pressed again
- Statblocks: a backslash keeps a comma in a label or word (`Fire\, cold: 3` shows as Fire, cold)
- Statblocks: rows added to a Counter block in a template now show on notes that already had some of its rows


Thanks to my Patreon supporters Aaron, Aaron W Scott, Andrew, Anna B. Meyer, Bradley Bell, Carl Corneil, Chris Del Gigante, Daria Ambrose, Deus Ex Minima, Dewwww, George Young, Giodude, Hannes Pingel, Ionazh, Kevin Hait, Krangal, Markus Baumann, Michael Breuer, Pau Benazet Montobbio, Pavel Zinoviev, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Voider Elf, Xethgnur, z-lf and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.12.0 — TrueScale and the player window bar

2026-11-01

### New

**New Feature: TrueScale**
- For a TV lying on the table: the players' zoom locks so a grid cell measures an inch, or 25 or 30 mm, on the glass, on every map
- Set up without typing a number: lay a bank card on the TV and turn one dial until the outline hugs it. Atlas remembers the set-up for that screen
- The players' screen is a frame on your map that you can slide and pin, snapping to the grid
- Saved frames: bookmark a frame on the scene and send the players back to it with a click
- Contributions by ThatMattLatt

**New Feature: Player Window Bar**
- Opening the local player view now reveals a toolbar
- Full screen on the TV with one click
- Hide the map: the player window goes black until you reveal it, also across scenes and restarts
- Choose what players see: widgets, initiative, dice rolls, resource bars and nameplates
- Take back a handout with one click

**General**
- Improved Cave map generation with more varied rooms
- Walls on forest maps follow the edge of the trees, and roads and rivers stay open
- Render the player view up to 4K, in the command palette's player view settings, for a 4K TV or an ultrawide screen

### Fixed
- Bright dots no longer flash on the floor at the Saver lighting quality while a light moves
- Magical darkness no longer shows a room's shape to players when a token stands in a companion's light that outshines it
- A note pin on a repeated heading opens the one you picked, and the heading list shows the sections around it
- Roofs stay on the map at every zoom and pan
- The Roofs switch hides roofs from your GM view at every zoom, and is disabled in session view
- Animated maps and water keep moving on the player view while the Obsidian window is hidden or minimised
- On Windows and Linux the mouse wheel scrolls a note or statblock opened with Ctrl held, and no longer resizes the toolbar
- Fixed issue where Asset Manager would bug out on Mac
### Atlas Online
- A campaign can no longer hold two players with the same name
- Notes and pins a player sets on the world map stay when you present another scene
- The online table menu closes when you click outside it
- Improved tooltip panel UI for abilities and inventory

## 0.11.0 — Mosaic Canvas, procedural forest maps and new crayon style

2026-10-30

### New

**New Feature: Mosaic Canvas**
- Maps of up to 1,000 megapixels and 65,535 pixels a side, up to 20 million squares in one scene. Atlas now works with maps roughly seven times the largest maps other virtual tabletops take
- No megabyte limit: a 200 MB map or a 2 GB one imports as it is, and every pixel is kept
- How it works: Atlas reads the map once and cuts it into tesserae using pyramid tiling, small lossless tiles laid in a pyramid from a thumbnail of the whole map down to every pixel of the original. The scene opens within seconds and sharpens as the finer tesserae are cut
-  Processing indicator shown in the asset manager

**New Feature: Forests**
- The dungeon generator makes forests: clearings joined by glades, lone trees for cover, brooks, rivers, lakes and roads
- Multi-level forest maps use caves as underground levels

**New Feature: Crayon Style**
- New default style for all generated map types: pencil lines and hatching on vellum, coloured in with wax crayon

**General**
- Graphics settings page in the command palette: three quality presets as tabs
- Dice volume in Atlas' settings; slide it down to turn dice sounds off. Contributed by ISorokaI

### Improved
- Optimised grid drawing with Mosaic Canvas
- Saver lighting quality runs smoother on low-power machines
- Improvements to Dynamic Lighting performance and visuals
- Russian translation of online play, native statblocks, the template editor, random tables, campaigns, the dungeon generator, scene levels and the dice lab. Contributed by ISorokaI

### Fixed
- Widgets that do not fit beside the scene tabs stack in the map's corner instead of covering the initiative tracker
- Create scenes from several selected maps at once
- Fixed a bug where a deleted scene would re-appear
- The number badge on look-alike tokens no longer grows past the token on a very fine grid
- Menus in Edit Token open at their button. Contributed by ISorokaI
- A pinned statblock scrolled down can be moved up again. Contributed by ISorokaI

### Atlas Online
- Room pins of a generated dungeon readable by players show on the players' page
- Players see the resource wheels shown to them, not only the bars
- Explored areas no longer black out while players move on
- Fixed bug where values typed into a table on the character sheet would disappear
- Several improvements to mobile UI

### Important changes
- Atlas draws with WebGL only. Where it cannot start, a new notice will display why


Thanks to my Patreon supporters Aaron, Andrew, Bradley Bell, Carl Corneil, Chris Del Gigante, Daria Ambrose, Deus Ex Minima, Dewwww, George Young, Giodude, Hannes Pingel, Ionazh, Kevin Hait, Krangal, Markus Baumann, Michael Breuer, Pavel Zinoviev, s g, SamDark, Scaradeus, ShonkyMapCo, Silo Slate, Tim, Voider Elf, Xethgnur and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.10.2 — Token numbers, dark maps and the main window

2026-10-28

### Atlas Online
- Players see animated maps move, and the water, lava and acid of generated dungeons
- Maps whose grid alignment stretched or turned them now line up correctly for players
- Players can remove items from their inventory
- Ticking the boxes of a Track on a player's sheet no longer overwrites the resource's maximum

### Important changes
- Atlas runs in your main Obsidian window: moved into another window, it moves back. To use two screens, move your notes into a new window
- Players see the same token numbers as the GM in the player view and Atlas Online, and hidden tokens still count

### Fixed
- "Kill" no longer disappears from the token menu after switching an HP resource to static and back
- Dark maps no longer look darker and purple with dynamic lighting in daylight
- A small light that outshines magical darkness no longer gives the token next to it sight on some grids

## 0.10.1 — Lit maps on Windows

2026-10-26

### Fixed
- Maps with dynamic lighting no longer turn black on Windows with the Balanced or Saver lighting quality

## 0.10.0 — Dungeon generator, map layers and random encounters

2026-10-26

### New

**New Feature: Dungeon Generator**
- Generate multi-layer Dungeons from the asset manager or directly through the pin tool on a scene
- 16 different styles, 3 themes, animated water, lava, acid and automatic placement of walls, doors and lighting.

**New Feature: Map Layers**
- Maps can now have multiple layers
- Switch between layers with a layer switch panel on the left of each scene

**New Feature: Random Encounters**
- Use the note pin tool to pin a folder of premade encounters in a dungeon room
- Left clicking the pin will spawn a random encounter from your pinned folder
- The Encounter Builder now allows random creature counts such as 2d4 Wolves etc.

**General**
- Notes can now be created through the note pin tool
- Generators: a note table whose rows are parts rolls them into one result, with a reroll and a lock per part, Give for results with a Type and Save as note; a link to a generator rolls all of it
- A random table row that links its own table rolls that table again without itself, for rows such as "Mithral + reroll"
- Animated maps: WebM and MP4 videos play as maps, on the map and in the player window; Animate maps in Atlas' settings shows their first frame instead
- Replace map image: put a video, a gridless version or a larger export of the same map in its place, keeping the grid, walls, lights and tokens

### Improved
- Improved performance of Dynamic Lighting and the look of light reflections off of walls and map floors
- Atlas command palette now has max and min width to accommodate for varied setup
- Import a building's Universal VTT files together as one scene with a floor each

### Fixed
- Tags removed in an asset's Manage Tags dialog are removed from it
- Fixed issue where Atlas would crash with third party Atlas plugins installed
- A token exactly at the edge of a light's reach, such as one standing next to a token carrying a 5 ft light, no longer counts as lit from one side and unlit from another. Inside magical darkness it no longer gets its sight back
- One-way walls no longer show a thick black line where they stop a light


Thanks to my Patreon supporters Aaron, Andrew, Bradley Bell, Carl Corneil, Daria Ambrose, Deus Ex Minima, Dewwww, Giodude, Ionazh, Kevin Hait, Michael Breuer, Pavel Zinoviev, s g, SamDark, Scaradeus, Silo Slate, Tim, Xethgnur and Zack Samuels. You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.9.1 — Dynamic lighting for everyone and a richer player sheet online

2026-10-22

### New
- Turn several selected tokens at once with the button above their selection
- Dynamic lighting is no longer experimental
### Improved
- Improved UI for selected tokens, rulers, templates and drag rulers, sharp at any zoom
- Turn spotlight of the initiative tracker now only flashes temporarily instead of always showing
- Improved behaviour of resource wheels on zoomed out tokens

### Fixed
- Maps work in a scene moved to its own window
- Dice in statblock tables roll, and so does any formula or bonus such as +4+1
- An tracked value written in a note, such as 15 (natural armor), shows on its token
- Holding Backspace in a statblock's Abilities component no longer erases the entry above it
- Random tables from notes can be added when a collection already has tables
- Statblock previews can be moved, pinned and shown to players again, and can no longer be dragged out of reach
- @ references also find a value by its label, such as @str for Strength
- Fixed issue where sometimes dice rolls triggered from within the encounter builder would show twice

### Atlas Online
- The played campaign auto stops when a stable goes offline
- Aligned character sheet sidebar with statblock layout
- Typing @ in a statblock field suggests values to reference like 2d8+@strength
- Rolls name the values they use: 2d8 + @agility shows Agility, and so does a click on Agility in a table of traits
- Players can change every value on their sheet, even max values etc.
- Players roll with advantage or disadvantage: right-click or long-press a die
- Players can click a combatant in the initiative list to find its token
- Better error logging for world map issues
- Performance improvements for Notes, Abilities and Inventory panels


Thanks to my Patreon supporters @ekorngutt  , @theandrew93, @giodude  , @imhkr , @ionazh  , @menacingspade  , @m0eb1us  , @.orlon  , @.samdark  , @scaradeus  , @sero_sen  , @xethgnur  , @_zlf__21340  and @zookus  . You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.9.0 — Encounter builder, recovery actions and a new initiative tracker

2026-10-20

### New
- Smarter Token Placement: A preview now shows where tokens land before you accept their position and orientation
- New Encounter Builder feature: Access through the plus button in the Asset Manager
- Send specific items to players right from a Table or Base while an online session is active
- Statblock templates: recovery actions such as Short rest and Long rest can now be configured
- Statblock templates: counters, tracked numbers, clickable bonuses and `@` references such as `1d8 + @str.mod`
- Initiative by cards, more sides, and sides that roll their order each round
- Initiative: add combatants without placing them, start a fight from an encounter, and roll hit points
- Initiative: delay turns, a turn banner, a ring on the active token, and many new tracker options
- Change HP of several tokens at once
- Atlas now shows a notification message when a new update is available
- DM Screen: Filter to only those statblocks currently in a fight
- Simplified Chinese Translation. Contributed by kun041011

### Improved/Fixed
- Statblock numbers can show as boxes or a gauge
- Many initiative tracker improvements: typing numbers, skipping defeated combatants, tie-breaks, and more. With a contribution by Jackson98Tomphson
- Dragging a token no longer selects it
- Smaller improvements to filters, random tables, HP input, messages and animations
- Improvements to Dynamic Lighting on integrated graphics
- Various improvements in initiative, dice, statblocks, menus and online play. With contributions by aecorn, young-george and ISorokaI (Russian translations)

### Atlas Online
- Optimisations to online play performance
- Tokens of the same player character share their hit points
- Statblocks assigned to player tokens now show in the online character sheet
- New Abilities tab which allows players to input their character's abilities
- Let players move only on their turn
- Atlas Dice Chrome Extension - Rolls on DnDBeyond or for Daggerheart on Demiplane  
  sync with Atlas Online: https://github.com/atlas-vtt/atlas-dice

Thanks to my Patreon supporters @ekorngutt  , @theandrew93, @giodude  , @imhkr , @ionazh  , @menacingspade  , @m0eb1us  , @.orlon  , @.samdark  , @scaradeus  , @sero_sen  , @xethgnur  , @_zlf__21340  and @zookus  . You mean everything to me :heart:

Help me develop Atlas: https://www.patreon.com/cw/atlas_vtt

## 0.8.0 — Online play and native statblocks

2026-10-14

### What's New
#### New Feature: Online Play
- Online play (closed beta): host a table that your players join in their web browser. It is off until you turn it on under Experimental features in the command palette.
- Campaigns on the dashboard: create and search campaigns, and play one to track its scenes and player characters.
- Right-click a token to make it a player character. Player characters have their own Players tab in the asset manager.
- A campaign keeps one set of values for each player character. Hit points changed on one scene show on every scene and sync to your other devices.
- The token and map creators have a From vault tab, so you can use images already in your vault.
- Dice formulas support the notation of Foundry and Roll20: keep and drop (2d20kh1), rerolls, explosions, success counts, d%, Fate dice, labels and brackets. Dropped and rerolled dice are shown struck through.
- Initiative rolls add each creature's modifier from its statblock. With a contribution by anacletoTM.

#### New Feature: Native Statblocks
- Atlas draws statblocks itself, so they show without the Fantasy Statblocks plugin.
- Statblock templates for 5E (2014 and 2024), Cairn, Draw Steel and Fate, plus general ones for creatures, NPCs and hazards.
- A template value can be limited to a list of choices, picked from a dropdown.
- A template value can be shown in a box, with a small label over a large number, like hit points in a printed statblock.
#### General
- The Loot Feature is now "Random Tables": roll on tables in your notes and on your loot bases.
- Each collection sets its item rarities and their colours in its Random tables settings.
- New table: paste a table from a PDF, web page or spreadsheet and save it as a file.
- You can give a combatant your own initiative modifier in its edit dialog, which replaces the statblock's modifier until you clear it. With a contribution by anacletoTM.
- The initial opening of scenes is now faster. The Spectral Engine now visualises grid detection with an animation
- Added Toggle to turn off Grid Detection in the Grid Settings
### What's Fixed / Improved

- The asset manager's Characters tab is now called Tokens.
- Tokens no longer snap to a default hidden grid if no grid was found during automatic detection
- Improved UX for Grid Alignment panel
- Atlas' toast messages now match the look of your theme.
- Several tokens can share one statblock, for example colour variants of a creature.
- Linking a token no longer replaces a statblock's own picture. A token copied to another collection keeps its statblock.
- The creature filter Layout is now called Template. `layout:` still works in the search.
- Fixed bug where note pin and statblock previews would open in a shifted position while an Obsidian sidebar was open
- Measured distances show one decimal place, so a 1.5 m cell reads 1.5 m. Contributed by giopalma.
- The fog brush draws an even stroke while you drag it. Contributed by MavethGH.
- The first fog stroke after deleting all fog shows while you draw it. Contributed by MavethGH.
- Saving an encounter from the asset manager or scene browser no longer opens the name dialog behind it.
- Cmd+A (Ctrl+A) in an asset manager text field selects the text, not every asset.
- Creating maps, tokens and scenes only offers the tags of the chosen collection.
- A fixed value such as armour class now shows on its token when it is 0.
- A ring colour picked from the right-click menu colours all selected tokens, in one undo step.
- Resource wheels that players may see now show in the player window. Every resource has its own switch in the player view settings.

## 0.7.1 — Local player window and more precise grid alignment

2026-10-10

### New

- New command in Atlas Command Palette: Show Current Map in Local Player Window as a differentiation between online player view and local player view

### Improved

- Significantly improved reliability and precision of grid alignment both in auto and manual mode
- Grid alignment now detects stretched hexes and pointy hex grids much better
### Fixed

- A collection's cover and the thumbnails of small images are saved as WebP, as their file names say, and an export no longer carries one that is a PNG or JPEG under a WebP name
- Fixed a bug where too small cover images of exported collections weren't converted to .webp correctly as expected by the Armarium parser
- Fixed a bug where modifier rolls in FS statblock tables weren't clickable

## 0.7.0 — Huge sharp maps, gliding tokens and a lighting quality setting

2026-10-09

### New

- Huge maps of up to 144 megapixels (about 16,000 × 9,000 pixels) stay sharp at every zoom
- Imported maps keep their full quality: PNG, JPEG and WebP files are no longer compressed
- Tokens glide to their place instead of jumping
- Lighting quality setting (High, Balanced, Saver) for laptops with weaker graphics

### Important changes

- Local player view window no longer adapts in size and resolution to host windows and instead adapts to it's own monitor
- When the map pane changes size, the map keeps its centre in place instead of its top-left corner
- Hidden tokens no longer give players sight or explore new areas. Areas already explored stay explored
- Tokens and door icons under fog are hidden from players, with their names and rulers
- Players see a roll's token picture and name only when they can see that token
- Measurements that start on a token players can't see are hidden from players
- Look-alike token numbers in the player view count only the tokens players can see
- Atlas skips statblocks, note properties and loot files larger than 32 KB

### Improved

- Large maps open faster, and much faster the second time. Settings show the space this uses and clear it
- Grid on maps now correctly adjusts again to host changes on the player view
- New toggle for public dice rolls in the dice tray
- Invalid or oversized dice formulas are rejected with a clear message
- Sight and light are much faster on maps with thousands of walls
- Fog strokes keep consistent shapes

### Fixed

- The map no longer flickers when a sidebar opens or closes
- Fit map (Shift+1) shows very large maps entirely
- Maps larger than the graphics card can show no longer stay black
- The player window no longer zooms in, cuts off the map or turns blocky when you open a sidebar or use a small pane
- The frozen player camera no longer jumps or resizes when you switch tabs or open a sidebar
- Freezing the player camera right after switching scenes freezes it in the right place
- Obsidian no longer turns sluggish after a right-click menu while Fantasy Statblocks is enabled
- Dragging tokens and measuring no longer slow Obsidian down
- Fixed performance for DM screen after fresh Obsidian start
- Empty or broken statblock entries no longer break the toolbar or the asset manager. With a contribution by ISorokaI
- Dice in statblocks can be clicked in every Fantasy Statblocks layout, including custom ones with scripts
- Dice rolls, sounds and history stay in the map view that made them
- Undo and redo change only what that edit changed
- The ruler and token dragging measure the same distance everywhere on the map
- Distance per square takes decimals with a comma or a point, and values below 1
- Ruler labels are readable in the light theme
- Timers keep correct time while Obsidian is in the background
- Fog updates correctly when you return to a map or cancel a drawing
- Erasing part of a drawing keeps the drawing's settings
- Map shortcuts keep working after two note previews open at once
- Scenes no longer fail with "Failed to fetch" on older Obsidian installers
- A scene that fails to open no longer leaves the previous scene's tokens on screen
- The command palette no longer takes focus back after you close it
- Without graphics acceleration, areas that two tokens see are no longer black for players

## 0.6.0 — Customizable toolbar, links to scenes in notes, Russian and library sync

2026-10-05

### New

- Customize the toolbar from the command palette. With a contribution by oscar-eriksson
- You can now link and embed scenes, snapshots and encounters in your notes
- Atlas uses Obsidian's language. Russian is the first translation and more will follow Contributed by ISorokaI

### Important changes

- Your library now syncs with Obsidian Sync, Remotely Save and Self-hosted LiveSync. Update Atlas on every device before you edit your library there
- With Obsidian Sync, turn on "Sync all other types"
- Atlas settings now sync with your plugin settings

### Improved

- Set a different distance per cell for each scene in Grid Settings. Contributed by ISorokaI
- Number the cells on square grids. New format: A1, B1, …
- Maps use much less graphics memory
- On narrow windows, the command palette button always stays in the toolbar
- Walls join at their end points
- Right-click a wall to place a door
- Right-click a door, point or wall to remove it

### Fixed

- Grid lines no longer disappear at some zoom levels. Contributed by ISorokaI
- Links in Fantasy Statblocks statblocks work. Contributed by ISorokaI
- The asset manager is faster with many tokens. Contributed by ISorokaI
- Zooming a map without a grid no longer distorts it
- The laser pointer no longer disappears
- Rolls show as cards when 3D dice can't be drawn. Contributed by ISorokaI
- Fixed the swapped export and import icons in the asset manager. Contributed by anacletoTM
- Large and Gargantuan tokens snap to whole cells
- The selection outline follows a resized token
- A d100 shows the right tens die in 3D
- Fixed graphics memory leaks after a reload and after loading a scene
- With dynamic lighting, the grid, pins and ruler stay visible in the dark
- Brush rings stay under the pointer when you scroll with a trackpad. With a contribution by Lobby444
- The DM screen fits narrow maps
- Restoring a snapshot works with dynamic lighting on

## 0.5.0 — Dynamic lighting as an experimental feature, 3D dice, token resources and map imports

2026-10-02

### New

- Dynamic lighting. It is off by default. Switch it on in the Atlas command palette under Experimental features
- Experimental features page in the command palette
- Import maps from Dungeondraft, DungeonFog and Dungeon Alchemist (.dd2vtt, .uvtt, .df2vtt)
- 3D dice
- Dice rules for each collection: default roll, critical rule, exploding dice
- Token resources: up to six for each collection. New Resources tab in the collection settings
- Cairn game system preset
- Draw Steel game system preset. Contributed by jSQrD-dev
- Initiative by sides
- Initiative rules for each collection
- Clear button in the initiative tracker

### Improved

- Initiative: you add the combatants yourself. Right-click a token and choose Add to Initiative
- Players see every combatant whose token is not hidden
- The GM dashboard is now the DM screen. Press Tab to open it
- The token you drop last lies on top
- Edit Token has two columns
- Hold Ctrl/Cmd over a token in the asset manager to see its statblock
- The asset manager shows placeholders while it loads, and scrolls smoothly
- Large token imports are much faster. With a contribution by DeastinY
- A collection export includes linked notes, images, PDFs and loot tables
- New dice looks and a new dice tray
- HP and secondary bars are now in the Resources tab
- A map larger than 8192 pixels is scaled down. Its card shows the new size
- SVG maps stay sharp
- Cone measurements follow the game system. Contributed by ISorokaI
- The player view button of a scene tab is now on the left. Contributed by ISorokaI
- Map shortcuts work on every keyboard layout. Contributed by ISorokaI
- Maps open with software rendering when WebGL does not start
- A statblock with a `token` property is found when you create tokens
- Fixed: scenes that became black or empty when you switched, renamed or opened them
- Fixed: wrong dice totals and critical results
- Fixed: right-click menus and right-drag pan over fog of war
- Fixed: the DM screen shows its statblocks side by side again
- Fixed: Edit Token did not open
- Fixed: Spawn on Map did nothing in some asset managers
- Fixed: a collection with missing files could not be deleted
- Fixed: a moved text went back to its old position
- Fixed: the player window stayed dark in a light theme
- Fixed: many small layout problems

## 0.4.2 — Faster imports with progress bars, a toolbar that fits small windows, and scene and map fixes

2026-09-29

### Improved

- The map toolbar fits any window size. Tools that don't fit move into a "More tools" menu
- Menus, the dice tray and the command palette stay inside small map views
- Importing tokens and maps is now roughly 2.5x faster and images that are already small enough won't get re-compressed any longer
- Importing tokens/maps now shows a progress bar
- The Fantasy Statblocks import opens much faster in large vaults
- Create token from statblock image now saves a small, optimized thumbnail instead of a full size copy

### Fixed

- Maps and scenes can be moved into folders in the asset manager again
- Scenes keep their background when the map image is renamed or moved
- Fixed bug where the dashboard would open map images as a black canvas. It now lists only scenes again
- Scenes that can't be opened now show an error instead of a black canvas
- Token images can be moved and zoomed again after turning on the ring. Edit token now saves the new framing
- Maps now show up when Obsidian can't use the graphics card, for example on some Linux systems
- The laser pointer works again after closing a map view
- Fixed an issue where recently created scenes wouldn't show their thumbnail in the asset manager

## 0.4.1 — Fixes the asset manager's menus on older Obsidian installs and note pins linked to a heading

2026-09-28

### Fixed

- The asset manager's Create menu works again on older Obsidian installs. Only the top of Create Token reacted to clicks, and clicking Add Map or Create Collection closed the menu. The other menus and search suggestions below the asset manager's header had the same problem.
- Note pins linked to a heading open the note at that heading again, also for headings further down the note and headings with links, formatting or a # in them.
- Picking a heading for a note pin lists the headings of the note you picked, even when another note has the same name. Notes that share a name show their folder, and a heading you already typed is kept.

## 0.4.0 — Creature filters, hexcrawl maps, loot roller, progress clocks and moving between collections

2026-09-28

### New

**Creature Filters**
- Filter characters by challenge rating, level, type, alignment and more. Type `cr:1-3` or `type:beast` in the search, or use the filter panel.
- Sort characters by Rating.

**Hexcrawl Maps**
- Number every hex on a hex grid.
- Link a note to a hex: Shift-click it with the Note Pin tool.

**Progress Clocks**
- A new Clock widget, like in Blades in the Dark. Show it to your players too.

**Move and Copy Between Collections**
- Right-click any asset and choose Move or Copy to Collection. Artwork, statblocks and links come along.

**Loot Roller**
- Roll random loot from your item notes in Obsidian Bases. Press L to open it.
- Show an item to your players with the eye button.

**Player View and Starter Tokens**
- Share your dice rolls with players. Turn on "Show dice rolls" in the player view settings.
- Ten new class tokens in the default collection.

### Improved

- New laser pointer that is easy to see on any map.
- Place a grid by eye with the new Freehand tab.
- The asset manager opens where you left it.
- Start, pause and reset timers from the keyboard.
- Open map tabs scroll when there are too many.

### Fixed

- Many fixes for note previews, the player view, widgets and settings.
- Atlas now notices when you rename, move or delete its files outside Atlas.
- Saved encounters go to the right collection.

### Important changes

- A collection's folder now always has the collection's name. Atlas renames old folders once, for example `default` to `5e`.
- The Quick tab in Grid alignment is gone. Use Intersections or Freehand instead.

## 0.3.1 — Completes 0.3.0 with game systems, new pin icons and conditions

2026-09-24

### Important changes

- This release completes 0.3.0. Several finished features were missing from the 0.3.0 build and are included now. Pins that show no icon in 0.3.0 get their icons back.

### New

**New Feature: Game System Presets**

- Set a collection's measurement, conditions and token bars in one click in Collection Settings → Game System.
- Built-in presets: Daggerheart, D&D 5e, Old-School Essentials, Shadowdark, Pathfinder 2e, Call of Cthulhu 7th Edition and Cyberpunk RED.
- Save your own rules as a preset and use them in other collections.
- Choose the game system when you create a collection.

**New Feature: Place Pins**

- 65 new place icons for pins, from a world map down to a single room. Hover the location marker in the pin picker to open them.

**General**

- Share a counter or timer with every scene of a collection ("Share across collection" in Widget Settings).
- Tokens at 0 hit points turn grey and show a skull.
- Tag assets right from their card in the asset manager.
- Measure in yards.
- Conditions can carry a number, like Frightened 2 or Exhaustion 3.
- Apply a condition to several selected tokens at once.
- Join the Atlas community on Discord. The changelog and settings now link to it.

### Improved

- New Atlas app icon.
- New fantasy icons for map pins. Existing pins switch to the new icons on their own.
- Change a pin's icon in one click with Edit Pin.
- Conditions show as badges on the token, with a hover card that names them.
- Resource bars stay at a normal size and grow when you select a token.
- Resource bars animate when their value changes.
- Rotate and resize handles stay in place on rotated tokens.
- Smooth mouse-wheel zoom and a gentle stop after panning.
- Widgets float on their own cards above the map.
- Redesigned Link Statblock dialog with a statblock preview.
- Search and tag filters in the asset manager find assets in every folder.
- The asset manager sidebar floats over the library on narrow windows.
- Smoother animations for the asset manager, its dialogs, the pin menu and the command palette.
- Every panel closes with the same × button and shares the same rounded corners.
- Atlas shows its own tooltips instead of plain grey browser tooltips.
- Shift+Enter in the map switcher opens the map in both views.
- The End Combat button shows a white flag.

### Fixed

- The asset manager fits narrow and tall windows.
- Conditions show on the token at once.
- Every resource bar can be edited and has working +/- buttons.
- Tokens without a statblock no longer get a hit point bar of 100.
- Range band fields in Grid & Measure can be cleared and retyped.
- Sorting in the asset manager works.
- Map tags and character tags are kept apart.
- Tags created from an asset's right-click menu are saved.
- Manage Tags & Collections no longer reacts to Ctrl/Cmd shortcuts.

## 0.3.0 — Map switcher, scene snapshots and copy and paste

2026-09-24

### New

**New Feature: Map Switcher**

- Hit 'g' to open a keyboard friendly map/tab switcher (hotkey adjustable in settings)

**New Feature: Snapshots**

- Save multiple save states of a map under a name. Restore it later, for example to run the same fight with another group. Open the command palette (spacebar) and choose Scene snapshots. Snapshots move with their scene and export with their collection.

**General**

- Copy, cut, paste and duplicate on maps. This works for tokens, drawings, texts and pins. Use Ctrl/Cmd+C, X, V and D. Paste puts the objects at the cursor, also on another open map.
- Spawn many copies of a token at once. In the asset manager, hover a token, type a number and press Go. You can also right-click it and choose Spawn Multiple. On the map, hold Alt/Option while you drag to make copies.
- Updated Collection Export to include more granular Settings and a thumbnail
- See the drag distance when you drag tokens
- Choose how diagonals count on square grids in the collection settings

### Improved

- Improved Performance for Atlas Maps. They use much less CPU and GPU
- The player view copies a new frame only when the map changes.
- Switching maps is much faster now.
- Improved animations throughout Atlas
- Improved performance of Maps tab in Asset Manager
- Token controls grow with the token. Large creatures get large bars, nameplates and handles.
- Delete and Backspace also remove selected texts and pins.
- Import and export dialogs stay open and show the result until you close them.
- Dates in the note picker use your app language.

### Fixed

- Fixed memory leak when map switching
- Old player windows no longer stay open in the background after you reload Obsidian.
- Atlas releases token art and the player view's old map when you leave them.
- The player view shows the initiative tracker and widgets of its own map. Another open map no longer changes them.
- Pinned note previews are saved with their map. They come back in the same place, with the same scroll position and mode.
- Import of a collection you already have no longer stops without a message.
- Import asks for a new name when the name is already in use.
- A new collection no longer replaces a collection with the same name.
- Collection updates also update token art.
- Imports check each file. Atlas refuses damaged files and files that go outside its folder.
- A failed import undoes its changes. Atlas backs up each file before it replaces or removes it.
- Export tells you about missing files. It no longer skips them without a message.
- Imports during an asset manager refresh no longer add duplicate tokens or remove tokens.
- The Show Nameplate setting of a token stays as you set it when you link or unlink a statblock.
- Ctrl/Cmd no longer opens a preview from a map you left.
- Number badges show on new tokens at once. Before, you had to move a token first.
- Dice cards and the roll log show a token's portrait as it looks on the map.
- Encounters keep the ring setting of their tokens.
- Renamed collections keep their scenes, maps and tokens. This includes the default collection.
- When you rename, move or delete a collection folder in the file explorer, the asset manager and dashboard update.
- Collections with the same name get a number, for example "Default (2)".
- Collections with a name of more than one word show their assets.
- Manage Tags & Collections: "Delete selected" deletes the items.
- Manage Tags & Collections: tag names you change are saved.
- Manage Tags & Collections: right-click → Delete removes the row you clicked.
- Atlas no longer removes tokens at startup before Obsidian lists all files.
- If Atlas cannot read its asset index at startup, it tries again. If it fails again, it keeps a copy and builds a new index from your collection files.

## 0.2.3 — Maintenance release

2026-09-22

### Fixed

- Obsidian's community directory can complete its source review. The lint suppressions file moved to a name ESLint does not load on its own, so the review's own ESLint run no longer exits with a configuration error. The plugin itself is unchanged from 0.2.0.

## 0.2.2 — Maintenance release

2026-09-22

### Fixed

- Obsidian's community directory can complete its source review. Every script file in the repository now belongs to a TypeScript project, so the review's parser no longer fails on the test suite and build scripts. The plugin itself is unchanged from 0.2.0.

## 0.2.1 — Maintenance release

2026-09-22

### Fixed

- Obsidian's community directory can review the plugin source again. The lint configuration no longer aborts on `package.json`. The plugin itself is unchanged from 0.2.0.

## 0.2.0 — Token resources, bulk statblock import and asset manager upgrades

2026-09-22

### New

- Set maximum HP and secondary resource values in Edit Token, with per-token overrides of linked statblock defaults.

- Choose a token's size from its right-click menu on the map: Medium (1×1), Large (2×2), Huge (3×3) or Gargantuan (4×4).
- Give token assets a default size in the token creator, when editing a token, or from the asset manager's right-click menu. Tokens spawn at that size, and it travels with collection exports. Fantasy Statblocks imports pick it up from the creature's size.
- The ruler follows the grid's Snap to grid setting: switch snapping off to measure from any point.
- Click a selected token's HP or secondary-resource bar to edit it: the bar highlights on hover, and a popover opens below it with current and maximum fields. Type a number or a `+5`/`-3` adjustment, use the arrow keys to step (Shift for tens), Tab between fields, Enter or click away to apply, Escape to cancel.
- Choose whether to share the DM’s initiative tracker in the local player view. The read-only player panel appears only while the DM tracker is open and player sharing is enabled, independently of other widgets. Turn order and rounds update live; hidden tokens stay private.

- Select several assets or folders in the asset manager like in a file manager: Ctrl/Cmd-click adds or removes single items, Shift-click selects everything between the last clicked item and the one you click.
- Tab and Shift+Tab cycle through the asset manager tabs, like in the command palette.
- Ctrl/Cmd+F in the asset manager jumps to the search box.
- Ctrl/Cmd+A in the asset manager selects all items of one kind: every folder when a folder is selected, otherwise every asset in the current view.
- Import tokens from Fantasy Statblocks in bulk. Preview creatures with local artwork, choose a collection, and create linked tokens while skipping existing imports and preserving original notes and images.
- Hold Shift and click tokens to add them to or remove them from the selection, then drag any of them to move the whole group.
- New scenes align their grid to the map image on their own the first time they open. Maps without a grid simply open without one; the grid alignment tool remains available for corrections.
- Read what's new after an Atlas update and browse previous releases in an offline changelog. Open it anytime with the View changelog command or from Atlas settings.
- Turn automatic update announcements on or off in Atlas settings or in the changelog.
- Report a bug or suggest a feature from inside Obsidian with the Report an issue command or from Atlas settings under Help and feedback. Atlas fills in your Atlas and Obsidian versions and submits your report directly, preserving the chosen issue type and affected area. No GitHub account or second form is needed.

### Improved

- Browse release notes in a fixed-size changelog with a scrolling history, release sections and a feature-update-only announcement option. Beta builds include their pending notes.
- The issue-report form uses Atlas dropdowns and grouped categories, with only its text fields scrolling.

- Exporting a collection now packs everything it needs: scenes with their map files, backgrounds and previews, token art and thumbnails, encounters, and the Fantasy Statblocks notes tokens link to together with their artwork, plus the collection's tags and settings. Importing restores all of it into the new vault with working scene previews and statblock links, and a progress dialog shows what is being packed or written.
- Hover highlights in the asset manager, dropdown menus and context menus now appear and disappear instantly, and every item also shows a pressed highlight while you click it.
- Deleting a token asset now tells you which encounters and maps still use it, removes it from them on confirm, and deletes encounters that would be left empty.
- Fantasy Statblocks artwork now opens in the same token import cards as uploaded images, with crop controls, tags for selected tokens, and individual or global ring choices.

- Dice roll toasts now look like a game HUD: a large glowing result, a ringed portrait, an accent-tinted ability label and knotwork corners. Natural 20s glow gold and natural 1s glow crimson, and the number lands with the reveal chime.
- The asset manager stays quick with large libraries: it keeps its index in memory, shows small thumbnails instead of full-size token art (existing tokens get theirs in the background), and only renders the cards on screen.
- Fantasy Statblocks imports now open inside the existing token creator. Filter by system/layout and choose the Atlas ring for all tokens or individually. Tokens imported without a ring retain their full artwork on the map.

- Grid auto-detect now lines up across the whole map instead of drifting towards the edges, finds faint grids on busy art, and no longer reports a grid on maps that have none or picks the wrong grid type. The result tells you how much of the map the grid was found on.
- Grids draw in black or white, whichever stands out against the map image, instead of cyan. Maps still on the old cyan default switch over automatically; pick Auto in the grid colour swatches to return to this after choosing a colour.

### Fixed

- Spawning several selected tokens from the asset manager keeps each token's ring setting and default size, matching single spawns.
- The current and maximum numbers on token gauges sit close together around the slash. Changing a maximum in the bar popover preserves it as a token override.
- Deleting an open scene no longer makes Atlas and Obsidian both close its view. Closing the active scene loads the next scene and restores its viewport and undo history.
- Closing a map waits for its pending saves to finish, and overlapping saves keep their original order.

- Token HP and secondary-resource fills keep their rounded leading edge at low values. Clicking a selected token's bar keeps the value editor open, and changing only the secondary-resource maximum refreshes its bar and label.
- Token artwork and glass overlays update throughout resize and rotation gestures, including after release.
- Edit Token no longer draws an extra frame around its fields, and its actions use the shared button states.

- Scene tabs and widgets share the top row, with widgets aligned right and the initiative tracker kept clear. The view-actions menu sits at the bottom right.

- Resize and rotation handles on selected tokens respond to clicks and drags again instead of deselecting the token.
- Deleting or renaming a collection in Manage Tags & Collections now sticks: the collection and its assets are removed from the vault, and the dropdown no longer shows it after reopening the asset manager. Deleting asks for confirmation first, and the default collection cannot be deleted.
- Right-clicking assets, folders and tags in the asset manager opened from the dashboard shows the context menu again, including when no map is open or another map tab was closed.
- Fantasy Statblocks import actions stay in a padded footer while the list scrolls, and the system/layout filter uses the Atlas dropdown.

- The local player window no longer shows hidden tokens, the selection outline, marquee, token controls or resize and rotation handles from the DM view.
- Imported collections open their scenes again and keep each token's ring setting and statblock link.
- Token ring toggles keep their full button height in the importer sidebar and use the consistent label “Toggle token ring”.

- Clicking controls in Manage Tags or closing the dialog no longer closes the asset manager behind it.
- Token import ring controls now share the editable preview state, and fast-loading images no longer get stuck optimizing.

- Shift+2 centers the selected token at a readable on-screen size across map resolutions and window sizes, with room around it in small panes.

- Local player windows refresh at the display frame rate without the display-only label or FPS counter, and reconnect to the presented scene after Obsidian reloads.

- Creating a token from a statblock image no longer mistakes the source artwork for an existing token.
- Opening a settings dropdown closes the previous one, including when switching with the keyboard or between map views.
- Grid settings dropdowns keep opening after other map tabs close, and size to their button unless longer options need more room.
- The unit type picker in collection default settings uses the Atlas dropdown menu instead of the native system menu.
- Ctrl/Cmd+hover statblock previews open when you press the key while already over a token, and tall statblocks scroll inside the card with a soft edge shadow instead of running off the screen.

### Important changes

- Removed the music and ambience player.
- Removed the vault-wide and current-folder image optimization commands. Images are still optimized during import.
- Removed the New map from image command. Create scenes through the scene browser.

## 0.1.6 — Scene settings and reliable map switching

2026-09-20

### Improved

- Switch command-palette tabs with Tab and Shift+Tab. Keyboard navigation inside settings panels continues to work as usual.
- Creating a scene no longer asks you to select an unused campaign.

### Fixed

- Grid and token settings now update the active scene correctly.
- Pending map changes are saved before switching scenes.

### Important changes

- Removed the legacy generic-token command. Use the token tools in the asset manager instead.

## 0.1.5 — Creating scenes in collections

2026-09-20

### Fixed

- Creating a scene in a named collection now uses the correct collection folder, including on Windows and when the collection name contains spaces.
- New scenes use the selected collection's grid defaults consistently.
- If scene creation fails, Atlas displays a notice explaining that it could not create the scene.

## 0.1.4 — Compatibility and dependency maintenance

2026-09-20

### Improved

- Updated dependencies and adjusted the plugin bundle for Obsidian's community-plugin requirements.
- ZIP import and export remain available with the updated bundle.

## 0.1.3 — Map switching and asset-manager dialogs

2026-09-20

### Fixed

- Leaving a map clears its old interaction handlers so they cannot respond after switching scenes.
- Confirming or cancelling a deletion keeps the asset manager open.

## 0.1.2 — Atlas VTT for Obsidian

2026-09-20

### New

- Run tabletop sessions with battle maps, square and hex grids, tokens, fog of war, note pins, drawing, measuring, dice, initiative and music.
- Present your game in a separate player window.

### Important changes

- Atlas requires Obsidian 1.8.7 or newer on desktop.
