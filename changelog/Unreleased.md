## Important changes

- Statblock templates are no longer experimental. Everyone can make statblocks with Atlas' own templates, edit them beside the note, design templates in the template editor and set up the Statblocks tab of a collection, with no switch to turn on first. Statblocks from Fantasy Statblocks show and work as before

## New

- Get starter music on the Sound page also offers Scott Buckley's music: almost 18 hours in eleven packs, sci-fi and cyberpunk among them
- **Softer beams and vision cones.** Beside a light's Beam, its Core sets how wide the full brightness reaches, and the light fades from there to the beam's edges. A token's vision cone fades softly at its sides instead of ending on a hard line
- **A picture as the fog.** In the fog tool's More menu, choose Picture and pick an image from your vault: players see it wherever the fog covers, stretched over the map or tiled at the size you set, and you see it over the map. Edges and fades work on it as on plain fog
- **Animated tokens.** A token's art can be a WebM, MP4 or M4V video, transparency included, or an animated GIF, WebP or PNG: it plays on the map wherever the map's animation plays, and the initiative tracker, statblocks, dice and turn banners show a video's first frame. Add one in the token creator like any image
- **Weather.** Snow, rain, embers, a sandstorm, drifting clouds or mist over the whole scene, from the lighting tool's menu. Turn the wind and set its speed and how dense the weather is while you play, and the map follows as you drag. Players see weather only where they see the ground, and embers glow in the dark

## Improved

- Hidden ground in the GM's view keeps the map readable: under fog and out of every token's sight it turns grey, darker and cooler, while cleared ground keeps its colours. Fog opacity in GM view sets how dark it gets, and at 100 % the GM sees the fog as the players do
- Panning and zooming over a large map no longer stutters while its sharper parts load in
- A fast pan or zoom across a large map no longer shows a blank patch where the map has not loaded yet
- A scene with roofs or levels below keeps all its map images within one graphics memory limit, the map you look at first, so a large multi-floor scene no longer runs short of it
- Fog on a large map takes far less memory and paints faster. On a map wider than 8,000 px its edge is a little softer, and it covers a few pixels more around what you reveal, never less
- One popover stands open on the map at a time: opening the popover of stairs or of an opening closes the popover of a light, a zone or a measurement, and the other way round
- The search of the note pin tool has no frame any more: it is a row as wide as the icons above it, in line with the results under it

## Fixed

- The Sound page's library lights a root or a tag's whole row when you point at it or press it, its count and ⋯ included
- A very long map no longer shows players its whole fog as black on graphics cards that hold smaller pictures: revealed ground shows, and the fog of such a map is a little softer instead
- A token with a vision cone sees roofs the way it looks. Roofs showed to its players behind the token and were hidden in front of it
- A selection box takes a large token as soon as it touches the token's art, and no longer takes a small token it only passes beside
- Sounds on the map follow the scene again while a token is selected: a moved, new or removed sound, a wall, a door, a dropped token and undo are heard at once, and so is the last of several quick changes
- While Atlas builds the lighting again after the graphics card was reset, players at an online table are no longer sent tokens the lit scene hides from them, and rolls in the player window no longer name them
- Entering Table mode ends Position floor: the table no longer sees the see-through copy of the other floor, and a finger dragged across the map no longer moves the floor
- Saves and skills written as quoted numbers in a creature note (`intelligence: "9"`) show their sign and roll on the DM screen, as they do in the note
- With "Update sight when a token is dropped" on, an area that follows a token no longer lights the way while you drag that token: its light waits for the drop like the token's own, for you, the player window and online players
- A statblock's tabs switch on the Sidekick: a tap on "Bonus actions" or a spell level shows that tab, as a click does in Atlas

## Atlas Online

- Online players see the scene's weather, with the wind and density you set, wherever they see the ground
- Online players see animated tokens move: animated images play, and a video token plays where the player's device can, with its first frame elsewhere
- Online players see your fog picture wherever the fog covers
- A phone or tablet at an online table keeps its map and fog within a smaller memory limit, so large maps are less likely to make the page reload
- A long ability on a player's sheet, such as a class feature from a note, no longer runs past the bottom of the window: its card stays inside it and scrolls, so every line can be read
- A value a player changes on their character sheet, such as gold or silver, no longer flips back to its old number while they edit the field beside it
