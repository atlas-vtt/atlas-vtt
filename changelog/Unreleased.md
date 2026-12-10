## New

**Lights**
- Copy, cut, paste and duplicate placed lights with map clipboard shortcuts, keeping their settings, direction and shape. Contributed by CatapultTV
- Edit multiple placed lights at once: `Shift`-click (or `Ctrl/Cmd`-click) to select several and change, turn off or delete them together in one undoable step; only the fields you touch update, while presets apply to all

**Pathfinder 2e statblocks**
- Dedicated Monster Core creature and GM Core hazard templates, with Perception-based initiative for creatures
- PF2e collections use them for new creatures and gain a **Hazard** statblock kind; existing statblocks keep their template

**Statblocks**
- A reference can set a die's size: `1d@dex + 1d@ins + 1` rolls a d8 and a d10 when Dexterity is 8 and Insight is 10, and follows them when they change

**General**
- **Atlas Online is no longer experimental:** Its bottom-left button, commands and settings are enabled by default (requires Obsidian 1.11.4 or newer)
- **Room bucket fill is no longer experimental:** The Bucket tool and its radius/sensitivity settings are now always available in the lighting tool's Draw rooms mode
- **Sound library:** An **Untagged** filter appears under Music and Ambience whenever tracks lack tags, making newly imported audio easy to find and tag. Contributed by bbell-sys
- **Asset manager:** Select multiple scenes and press `Enter` to open them as background tabs with their maps preloaded. Contributed by ThatMattLatt
- **Pins:** Right-click a pin → **Copy link** to link to it from notes; opening the link jumps to its scene and level and glides to the pin. Contributed by CatapultTV

## Improved

- **Asset manager:** Bulk-deleting tokens, maps, scenes or encounters removes them from the grid together in a single library save
- **Tokens:** Clicking or dragging a token immediately brings it to the top of the stack so dragged tokens always move above others
- **Counter & timer widgets:** Accept relative changes such as `+3`, `-2`, or `-9/2` on counters, and `+5` or `-1:30` on stopped timers. Contributed by young-george
- **Fast dice:** Roll results dismiss after 4 seconds instead of 10; click any result to dismiss immediately or hover to keep it open
- **Shortcuts:** `Ctrl/Cmd+D` duplicates selected tokens and lights on the map without breaking Obsidian's Delete paragraph hotkey in notes
- **Pins:** Previewing a pin linked to a note heading shows only that section (matching Atlas Online), with a button to view the full note
- **Sidekick:** Added an **Open Sidekick** command to Obsidian's and Atlas's command palettes
- **Graphics acceleration notice:** When a device cannot draw maps because graphics acceleration is off or missing, the map view now shows a persistent notice with a help link instead of a fleeting message

## Fixed

- **Player window:** Hovering a token on the map no longer shows its condition card to players (hovering a combatant in the initiative tracker still shows its conditions)
- **Player window:** Measurement labels keep a steady size when the GM zooms
- **Player window:** Resumes going live when the shown level is deleted while viewing another level, or when the shown scene tab is closed and reopened
- **Statblocks:** Computed template values (like proficiency from level) work in `@` references (e.g. `@proficiency + 3`) and can be added to the next roll, including templates using `addToRolls`
- **Statblocks:** Empty sections opened from their chip (such as Spellcasting) can fold back into their chip again
- **Statblock import:** Only marks creatures already in the chosen collection as imported; creatures in other collections show their collection name and stay selectable
- **Notes:** Clicking an inline roll fires once even when the note was open at startup or after toggling plugins; embedded statblocks roll without a map open and their counters respond again
- **Encounters:** Pictures sync across devices, travel in exported collections, and stay intact on copies in other collections when edited
- **Levels:** Applying grid alignment keeps the floor aligned immediately, and switching tools cleanly exits Position floor
- **Grid detection:** The scan light and lines cover the whole map again instead of only the top-left corner
- **Random tables:** Adding, removing or reordering tables in a note preserves imported tables' settings, and the picker offers only new tables
- **Combat banners:** "Combat has started" and "Combat has ended" display in full again in Obsidian 1.7 and Firefox, and wrap on narrow screens
- **Scene saves:** Selecting a token or switching tools no longer saves the scene when nothing changed

## Atlas Online

- Players without an assigned token now show **No token yet** beside their name in the online panel
- Token conditions appear for online players right away when a table starts shortly after Obsidian opens
