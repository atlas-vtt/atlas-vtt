/**
 * What this GM side can serve a player page. Raise it, with a line below, whenever the GM learns
 * something a player page will rely on; the relay's minimum may then follow, once an Atlas with the
 * new level is published.
 *
 * 1: everything up to the campaign players' codes (2026-10-18).
 * 2: rest requests from a player character's recovery buttons (`book-rest`, `book-rest-answer`) and the `rest` log entry (2026-10-20).
 * 3: rest steps: actions picked in a rest, for oneself or another character (2026-10-20).
 * 4: entries added to or taken out of a character's list values (`book-list`: words, labels with values) (2026-10-21).
 * 5: a player's formula may name its numbers (`+4+3[Str mod]`, a bonus too), as a value's `@` references fill it in (2026-10-22).
 * 6: a player's roll may ask for advantage or disadvantage (`advantage`), rolled by the GM's dice set rules; the scene's rules and a player's tokens name the dice it rolls with (`dice`) (2026-10-22).
 * 7: a player sets the maximum of their character's resources, tracked numbers and Counters rows (`book-resource` with `max`, `SheetResource.maxEditable`) (2026-10-22).
 * 8: a player takes an item out of their character's book (`book-item-delete`) (2026-10-27).
 * 9: assets are stored for players (`AssetRef.id`, `asset-progress`) and the explored memory comes inline where it is small (`explored.png`), else stored (`explored.mask`) (2026-10-29); the first level without the GM serving assets over the table's socket (`asset-request`, `asset-chunk` and the scaled copies are gone).
 * 10: an explored memory carries the GM's count of removals from it (`explored.serial`): players replace theirs where it changed, and add the memory to theirs otherwise (2026-10-30).
 * 11: a table's sound: its whole state on the table's clock (`sound`), what to fetch ahead (`sound-prepare`), and a page saying how sound stands with it (`sound-state`) (2026-11-02).
 * 12: measurements in full (`MeasureState.full`: a ruler with its corners, a square, a line with its width, an area that walls do not stop), taken from players and sent on to them, and the rules areas and distances go by (`SharedMeasurement.manhattan`, `coneEnd`, `cellRule`, `unitName`); the GM's own carry their colour, their effect and the token an aura lies around (`FullMeasure.color`, `effect`, `aura`), and a light says the area it glows from and the token it rides (`SharedLight.area`, `token`) (2026-11-12).
 * 13: drawings and texts as the Draw tool makes them (`DRAW_GM_LEVEL`): a drawing's shape, fill, holes, dashes and arrowheads beside its line, a stamp's turn, a text's outline and wrapped lines, the one order of both, those that lie on the map (`SharedAnnotations.onMap`), and the drawing under way (`MarksMessage.strokes`) (2026-11-13).
 * 14: players draw while the GM lets them (`SharedRules.draw`): their Draw tool's requests are taken (`draw-add`, `draw-text`, `draw-change`, `draw-remove`, `draw-erase`), each is told which drawings and texts are theirs (`draw-mine`, by the `rev` of the `annotations` message) and why a request was not taken (`draw-refused`), and the drawing a player is making is sent on in the marks (`stroke`) (2026-11-13).
 * 15: a token's move as the GM reads it: the scene's movement steps (`SharedRules.moveSteps`) and each token's speed and what it moved in the running turn (`SharedToken.move`) (2026-11-14).
 * 16: the GM's dice row: the scene's rules name the dice and saved rolls the GM pinned to the tray (`SharedRules.diceRow`), and a player's roll may name a designed roll of it (`PlayerRoll.preset`), which the GM's Atlas rolls with that roll's own dice (2026-11-20).
 * 17: a measurement a player keeps is the scene's (`MEASURE_KEEP_GM_LEVEL`): the page asks (`measure-keep`), the GM keeps it as its own and tells it with its keeper (`FullMeasure.by`, `id`), who lets it go by that id (`measure-drop`); the GM moves, changes and deletes it like any other (2026-11-22).
 * 18: a map of the book whose players' view hides anything goes with its veil (`BookMapVeil`: its fog, the party's memory of a lit scene) to a page that says it draws one (`book-parts` with `fog`), and to no other page (2026-12-17).
 * 19: a player turns their own token (`TURN_GM_LEVEL`): the page says which way it looks (`turn`), the GM turns it under the rules of a move without a place (the sender's own token, not while play is paused, not out of its turn) and says when it did not (`turn-refused`) (2026-12-17).
 * 20: what players asked for after the beta (2026-12-22):
 *     - what stops a token and nothing seen by, a window, is told beside the walls (`SharedLightingScene.stops`).
 *     - a player's drag and drop name the corners of their way (`via`) and the tokens moved along (`with`), the GM may limit how far a token goes in its turn (`SharedTokenMove.left`, a refusal's `limit`), and a token follows another (`follow`, `SharedToken.follows`).
 *     - the party has an inventory of its own (`PARTY_GM_LEVEL`): the page is sent it (`book-party`) and its character's bag alone (`book-bag`), and moves items and coins between the two (`book-party-give`, `book-party-take`, `book-party-coins`), told why where it was not made whole (`book-party-refused`).
 *     - notes lie in folders and in the player's order and notes and pins may be shared (`NOTES_GM_LEVEL`: `book-note-file`, `book-note-order`, `book-share`, `book-shared`), a stamped write is answered (`book-taken`) and done once (`taken` of the `book` message), a character says which it is (`BookCharacter.who`), and a quest names the one it is part of (`BookQuest.parent`).
 *     - a hidden combatant's turn tells players nothing; initiative numbers where the GM shows them (`SharedInitiative.numbers`), asked of a player for a token of theirs (`mine.asks`) and answered by them (`RollAnswer`); the resources each player sees on their own tokens alone (`mine.bars`).
 *     - an ability carries uses of its own (`AbilityEntry.counter`, spent with `book-ability` `use`) and is sorted and moved between its component's tabs (`move`) (`ABILITY_ORDER_GM_LEVEL`).
 *     - a value says it may be added to the next roll (`SheetValue.adds`): the page adds it to the formula it sends.
 *     - dice roll while no scene is shared (`table-dice`, a roll that names `NO_SCENE`).
 *     - the GM calls a rest for the party (`book-rest-call`), whose request is then taken without another word of the GM's.
 *     - links open notes in the folders the GM names (`book-links`, `note-ask`, `linked-note`), an ability or item is posted to the log (`log-post`, the `post` entry), and a section of the sheet says it stands with the abilities (`SheetFrame.place`).
 *     - the book's maps: a campaign's world maps and a scene's floors beside each other (`BookMapOrder`), the drawings on each (`BookMapDrawings`), ways shown but closed (`MapLock`), the light its lights give a map seen whole (`BookMapLight.lights`), and a pin's name only where the GM's map shows it (`name` of an entrance, a sign and a table's pin).
 *     - found pins without a tick (`unmarked`) and found notes the log shows no line of (`FoundEntry.quiet`).
 *     - what a floor's open parts show of the floors below it (`below`, `below-ground`, `below-sight`).
 *     - players place stamps where they may draw (`draw-stamp`, and a stamp's symbol among the picks of `draw-change`).
 *     - a player raises their hand (`hand`) and everyone hears whose are up (`hands`).
 * 21: what players asked for after 0.25.0-beta.0 (2026-12-24):
 *     - players add items to their character's inventory and to the party's (`ITEM_ADD_GM_LEVEL`: `book-item-add`, `book-party-add`).
 *     - a player adds copies of an item they carry (`of` of `book-item-add`) and takes out several at once (`more` of `book-item-delete`) (`ITEM_AMOUNT_GM_LEVEL`).
 *     - a player steps a resource by a number that is added to what it holds then (`BookResourceStep`), and a sheet's resource names the bar or wheel of the token that shows it (`SheetResource.slot`), so it is stepped on the map (`RESOURCE_STEP_GM_LEVEL`).
 *     - an edit names the character it is for whatever the thing it changes reads by now, also one that is sent without a number (`CHARACTER_BASE_GM_LEVEL`: `characterBase`).
 *     - an ability or item is posted to the log for the players and the GM it names (`LOG_POST_READERS_GM_LEVEL`: `to` of `log-post` and of the `post` entry).
 *     - a purse holds up to 20 currencies instead of 6 (`PURSE_ROWS_GM_LEVEL`).
 *     - a note or pin is shared with the GM and players by name (`WRITING_READERS_GM_LEVEL`: a list in `book-share`), each reader is sent only what is shared with them, and a page is told the campaign's other players (`book-shared` with `players`).
 * 22: what players change in their books waits on the relay as a list of writes, and the GM's Atlas takes it from there, at the table and for players who are away (`WAITING_EDITS_GM_LEVEL`) (2026-12-29).
 *     A player's dice may take a die's size from a reference (`1d@dex`) (2026-12-31).
 */
export const GM_LEVEL = 22;

/** The level of a GM that names none: one from before levels, which serves level 1. */
export const UNNAMED_GM_LEVEL = 1;

const MAX_LEVEL = 10_000;

/** A level as sent: a whole number from 0 to 10,000; anything else is 0. */
export function readLevel(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_LEVEL ? value : 0;
}

/** The level a frame names in `field`, or that of a GM that names none. */
export function levelIn(value: Readonly<Record<string, unknown>>, field: string): number {
  return value[field] === undefined ? UNNAMED_GM_LEVEL : readLevel(value[field]);
}
