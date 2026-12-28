import type { BookQuest, GmMessage } from '../../protocol/index.ts';
import type { PlacedTokenSource } from '../../../characters/playerCharacters';
import type { ResolvedStatblock } from '../../../statblocks/model/resolvedTypes';
import type { NotePatch } from '../../../statblocks/notes/patchTypes';
import type { ArmedCards } from '../armedCards.ts';
import type { AssetStoring } from '../assets/assetUses.ts';
import type { Timers } from '../companionTimers.ts';
import type { FogPictureFile } from '../fogPicture.ts';
import type { LightDrawer } from './lightPicture.ts';
import type { KnownPlayer, OwnedToken } from '../ownership.ts';
import type { VaultImage } from '../TokenShare.ts';
import type { BookScene } from './bookScene.ts';
import type { ResourceEdit } from './resourceEdit.ts';
import type { ResourceAnswer } from './resourceWrites.ts';
import type { LibraryCharacter } from '../offMap/libraryCharacter.ts';
import type { RestGate } from './restGate.ts';
import type { StatblockWriteOutcome } from './statblockGate.ts';
import type { FileStat, WorldMapAnswer } from './worldMap.ts';

/** What the players' books (`BookShare`) ask of Atlas and the table: everything that reaches beyond them. */
export interface BookSharePorts extends Timers {
  /** Sends a message, numbered where it changes what the page holds of its player's own book (`ToldCount.stamped`). */
  send(body: GmMessage, to: string): void;
  /** How new a whole book of `player`'s that reads `reading` is (`ToldCount.book`). */
  bookAt(player: string, reading: string): number;
  /** The GM's clock, which notes and items are stamped with. */
  clock(): number;
  /** A new item's id: 24 hex characters from the cryptographic source. */
  randomId(): string;
  /** The shared scene as the books read it, or null while none is shown: the books then stay as they were. */
  scene(): BookScene | null;
  /** Everyone the table knows, and who of them is connected. */
  players(): readonly KnownPlayer[];
  /** The owner of a token of the shared scene (`Ownership.ownerOf`). */
  ownerOf(tokenId: string, token: OwnedToken | undefined): string | undefined;
  /** The characters (library token ids) the campaign gives a player (`Ownership.charactersOf`). */
  charactersOf(player: string): readonly string[];
  /** The name of a library token, or null for one that is gone; without it only characters in the scene are named. */
  characterName?(characterId: string): string | null;
  /** The characters the campaign gives a player, as their library tokens hold them, for one no shared scene has shown yet; `resolved` reads a statblock note. */
  libraryCharacters?(player: string, resolved: (path: string) => ResolvedStatblock | null | undefined): readonly LibraryCharacter[];
  readImage(path: string): Promise<VaultImage | null>;
  /** How players are handed assets the store keeps for them; without it they are handed none. */
  stored?: AssetStoring | undefined;
  /** The file at a vault path as it is now, or null when there is none. */
  stat(path: string): FileStat | null;
  /** The world map players may be shown now with the maps it leads into (`WorldMapAnswer`). */
  worldMap(): Promise<WorldMapAnswer>;
  /** The vault's picture at a path as players may be sent it as the fog of a map of the book; without it that fog is plain. */
  readFogPicture?(path: string): Promise<FogPictureFile | null>;
  /** Draws the lights of a map of the book players see all of; without it such a map shows by its ambient light alone. */
  drawLights?: LightDrawer | undefined;
  /** The log entries that tell who found readable pins, by `foundPinKey`: the world map's signs show them found. */
  foundPins?(): ReadonlyMap<string, string>;
  /** Whether a found sign bears a tick; it does without. */
  pinTicks?(): boolean;
  /** Whether every player's book is saved for the time no table is open (`savedOpening`): their world map is then made in that form too, at the table or not. */
  readonly savesBooks?: boolean;
  /** Tells the GM something they need to act on (a world map whose image cannot be sent). */
  notice(text: string): void;
  /** The quests of the campaign being played, as players read them: the same for every character. */
  quests(): Promise<readonly BookQuest[]>;
  /** Writes a checked edit of a player's own resource into Atlas, and answers what the resource holds then (null when it was not taken), at once or later. */
  editResource(edit: ResourceEdit, answer: ResourceAnswer): void;
  /** The statblock note the library token a placed token came from links, or null for none. */
  libraryStatblock(placed: PlacedTokenSource): string | null;
  /** A character's statblock note as Atlas's resolver reads it now, or null where it defines none. */
  readStatblock(path: string): Promise<ResolvedStatblock | null>;
  /** Writes a checked edit of a player's own statblock into its note, through Atlas's note writer. */
  writeStatblock(path: string, patches: readonly NotePatch[]): Promise<StatblockWriteOutcome>;
  /** The text a link in an ability's name of a statblock note names (a heading of the note, another note), or null where there is none. */
  readStatblockLink?(path: string, link: string): Promise<string | null>;
  /** A player was sent their statblock, or none. */
  statblockSent?(): void;
  /** The width of the statblock panel beside a note on this device, which the players' cards are laid out at; unset, a default. */
  statblockPanelWidth?(): number | undefined;
  /** Atlas's recovery buttons of the characters players play: what each offers, a request checked, a rest taken. */
  readonly rests: Pick<RestGate, 'offers' | 'check' | 'take'>;
  /** The arming clock of the cards over the online control, which rest requests share with the knocks of newcomers. */
  readonly cards: ArmedCards;
  /** The rest requests' cards changed: the control draws them anew. */
  cardsChanged(): void;
}
