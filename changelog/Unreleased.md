## New

- Companion plugins can bring books into Atlas: they fill the asset manager's Books tab, with collections and tags like the other tabs, and a book opens in a panel over the map.
- A book a companion plugin is adding shows on the Books tab at once, with its name and how far it has come, and takes its place there as its cover arrives. A book you have not opened since it was added carries a small "New" on its cover.
- The Books tab is always in the asset manager and tells you how to get Atlas Books. Hide it if you don't need it; Settings → Optional tabs brings it back.
- The DM screen can hold a book instead of a note: with a companion plugin that reads books, choose Books when you link, and read the book beside your statblocks.
- With a companion plugin that reads books, the Books tab's search also finds your words inside the books.
- Deleting a book from the Books tab also removes your highlights, notes and bookmarks in it, and can move its PDF to the trash. Statblocks and tokens made from it stay.
- A companion plugin can show players part of a page as a handout, in the player window and at an online table, and you take it back with the player window bar like any other handout.
- Map pins can link to a page of a book: hold Ctrl/Cmd over the pin to preview the page, zoom it with the wheel or trackpad, pin it to drag it around the map, or open that page in the reader.

## Atlas Online

- Players can turn their own tokens, so a token with a vision cone looks where they want: hold Shift and drag the token with the mouse, press Q or E, or use the two turn keys in the token's sheet on a phone or tablet and on the remote. The keys that step and turn a token go by their place on the keyboard, so they work on any layout, and each player can change them under More → Keys. While you have paused play, or while a token waits for its turn, it cannot be turned.
- Sidekick no longer shows what a roll came to under the statblock, so it never gives away a result before the dice land in Atlas. A roll you pressed still shows whether Atlas rolled it.

## Improved

- In the asset manager, Back and Forward now stand in the row with the folder path, right before it, so the tabs have more room and fold into their menu only in a narrower window. In the Armarium, Back to the library stands beside the store's actions.
- Tags are listed alphabetically in the asset manager's sidebar and under Manage tags and collections.
- The asset manager's tabs no longer show how many items each holds, so the header has more room.
- Versatile damage such as "1d8/1d10" in statblocks and notes rolls as two separate rolls.

## Fixed

- Creatures under Fog of War no longer show a ring above the fog to your players, in the player window, session view or online, when their vision is switched on. Only the party keeps its ring there: player characters, tokens you gave a player, and tokens you moved to the players' side.
- Closing the player window takes back the picture it showed.
- With the player window open, Atlas's messages, dialogs and shortcuts such as Tab, and other plugins' pickers, stay in your window instead of going to the players' screen. Messages show in your other Obsidian windows too.
- A fogged world map, and every fogged place its pins lead into, shows in the players' Map section under its fog as at the table, and lit places as each player sees them there, instead of being left out or saying that no world map was chosen.
- World map pins you renamed show their own name in the players' Map section.
- Duplicating, or copying and pasting, a tile in the statblock template editor makes an independent copy with a field of its own, so editing the copy no longer changes the original.
- Statblock templates from the Armarium or another GM no longer open as "Made with a newer Atlas": you can edit them, their statblocks and players' sheets again, and sharing them works.
- The drag distance on the player window and a TrueScale TV no longer grows and shrinks when the GM zooms.
- Kept measurements and range rings on the player window and a TrueScale TV keep their size when the GM zooms, and their labels no longer overlap or flash oversized.
- Holding H to see what the players see hides the pins they can't see, and shared pins come and go with the players' sight as tokens move.
- Rolling several results of a random table or generator whose rows link other tables no longer shows only a note's name from the third result on, and no longer stalls on a large linked note.
- A track's Loudness + and − keep stepping with every press and show the new value while the menu stays open.
- Round tokens without their ring no longer show too zoomed in on their initiative card, which cut off faces.
- Deleting a token whose art another token still uses no longer says its art file goes to the trash.
- Deleting a collection now also takes its tokens off the maps that stay, where they were left behind without art, and its confirmation names those maps and the encounters the tokens leave.
- A delete that fails no longer moves anything to the trash or takes tokens off your maps: everything stays as it was, and deleting several collections at once is all or nothing.
- Undo and redo no longer bring back a token you deleted from the asset manager as an empty ring.
- Deleting a token also removes it from a scene where you had only just placed it, and from a scene that is still opening.
- Deleting a token now finds the encounters you saved from a map as well: the confirmation names them and the token leaves them.
- An encounter that loses a token through a delete says how many tokens it holds now and gets a new picture. A description you wrote yourself stays.
- Deleting a token whose art its linked statblock note shows takes that picture out of the note, and the confirmation names the note.
- A damaged encounter file no longer stops you from deleting tokens.
- The delete confirmation says the tokens leave "the maps" when they are placed on several.
- Turning the token ring on for a token made without one crops its art to fill the ring, as for a new token, instead of shrinking the whole picture into it.
- Replacing a token's art in its editor keeps the token's name.
- Closing the asset manager while the creator saves no longer offers the images it had already saved a second time.
- A map or token whose file cannot be written is no longer reported as created, and the message that a save failed can be read while the creator is open.
- A running timer pauses at the time it had left when you switch to another scene, close its tab or quit Obsidian, and a timer shared by a collection keeps running while you move between its scenes.
- The widget bar no longer wakes up by itself while the mouse rests on it.
- The tags of the starter tokens show right after the download, without a restart.
- Unlinking a token from its statblock gives its tokens on your maps their own name back.
- A token in the library whose picture cannot be loaded shows its first letter instead of an empty ring.
- When Sidekick won't start because its link belongs to another Atlas account, New link now takes the place of Start and starts Sidekick on a new link.
- A token you delete while you switch scenes or drag a pin no longer stays on the scene you were on.
- Deleting several collections at once says so in its confirmation, and in the message when it fails.
- An encounter whose file was edited by hand no longer breaks its collection's Encounters tab: it shows with every token that can still be read.
- Linking a statblock names the tokens on closed maps exactly as on open ones: never with stray spaces, and never "Unknown".
- A search or a filter in the asset manager unselects what it hides, so the count and Delete, Move and Tag reach only what you see. Escape clears selected folders as well.
- After a save Atlas could not confirm, the creator keeps those tokens and says why until it can tell whether they were saved, so pressing Create again cannot add them twice.
- A save that stored nothing no longer shows a tick in the creator, or says it saved 0 of 1.
- A creator reopened while a save is still finishing shows placeholders until it knows which images are left, and never lists ones already saved.
- A collection folder copied in your file manager comes into the library whole: its encounters keep their names, tags and pictures and use the copy's own tokens, so deleting the original collection or one of its tokens no longer empties them, and its scenes keep their snapshots.
- A delete whose save fails no longer leaves copies of library files in the system trash.
- Deleting a collection also takes off your maps the tokens that were moved into it while the confirmation was open.
- When Atlas cannot save a library file to your vault, it tells you once and keeps trying.
- A map import that fails no longer leaves its collection looking changed to sync tools.
- In Italian, the initiative tracker, its rules, the turn banner and the players' view say Giro instead of Round.
