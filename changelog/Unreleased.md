## Improved

- Statblocks Choices blocks now formats several choices in the expected YAML format. This allows existing "showWhen" conditional formatting to work with several choices.
- You can now determine the positioning of entries extras fields to appear before the entry's or after the entry's description, including after the name which is the current default behaviour. This behaviour can be set via the template editor.
- You can now toggle if entries extras fields' labels are shown or hidden.  This behaviour can be set via the template editor.
- One popover stands open on the map at a time: opening the popover of stairs or of an opening closes the popover of a light, a zone or a measurement, and the other way round

## Fixed

- Sounds on the map follow the scene again while a token is selected: a moved, new or removed sound, a wall, a door, a dropped token and undo are heard at once, and so is the last of several quick changes
- While Atlas builds the lighting again after the graphics card was reset, players at an online table are no longer sent tokens the lit scene hides from them, and rolls in the player window no longer name them
- Entering Table mode ends Position floor: the table no longer sees the see-through copy of the other floor, and a finger dragged across the map no longer moves the floor
- Atlas no longer overwrites your settings when it can't read its settings file; a damaged file is moved aside instead
- With "Show toolbar on hover" on, the map tour shows the toolbar while it points at it instead of an empty frame
- Right-click an image in a note in Reading view to show it on the player view, as in Live Preview
- A game system's built-in senses, like Darkvision, can now be removed from a collection and restored later
- A new scene no longer opens with the dice log and fight of the scene shown before it in the same tab
- Before a fight starts, the tracker no longer highlights the first combatant added or dims the others
- Deleting a token keeps its art and its placements when another token uses the same image
- Deleting a scene from an older collection also removes its map file
- A wall line or stairs corner you're drawing no longer freezes over a note pin, and a click there places the next point

## Atlas Online

- A pin that opens another map can be hidden from online players: untick "Reveal to players" in the pin menu
- The GM's rest request card shows the player's name again; long names are shortened and the buttons move below
