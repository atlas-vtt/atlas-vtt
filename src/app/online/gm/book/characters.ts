import type { BookCharacter } from '../../protocol/index.ts';
import type { PlacedTokenSource } from '../../../characters/playerCharacters';
import type { ResourceDefinition, ResourceValue } from '../../../resources/resourceTypes';
import { tokenFace, type TokenFace } from '../../../services/playerRollSource';
import type { TokenEntity } from '../../../types';
import { LIBRARY_PREFIX, type LibraryCharacter } from '../offMap/libraryCharacter.ts';
import type { BookScene } from './bookScene.ts';
import { UNPLACED_PREFIX } from './BookShelf.ts';

/** The character a player plays, whose book is theirs for as long. */
export interface PlayedCharacter {
  /** The collection of the scene the character was read from. */
  readonly collection: string;
  /** The character: its library token's id, else `token:` and its token's id. It names the book and is never sent. */
  readonly key: string;
  /** The artwork its token is shown with: what the character's picture is read from. It is never sent. */
  readonly imagePath: string;
  /** The token the character was read from. */
  readonly tokenId: string;
  /** What names the library token that token was placed from: the character, while its token is in no shown scene. */
  readonly placed: PlacedTokenSource;
  /** The sheet as last read from the scene. */
  readonly sheet: BookCharacter;
  /**
   * The name the players' frame last showed its token by: what other players read of the character
   * (the allies of a rest). Null while the frame has never shown its token: its own player reads
   * their character all the same, and nobody else learns of it.
   */
  readonly shownName: string | null;
  /** The statblock note of the character: its token's, else the one of the library token it was placed from; null for none. */
  readonly statblockPath: string | null;
  /** What its statblock is drawn with, as last read from the scene: the scene's resources and the values its token holds. */
  readonly drawnWith: {
    readonly definitions: readonly ResourceDefinition[];
    readonly resources: Readonly<Record<string, ResourceValue>> | undefined;
  };
}

/** Who owns the tokens and who is at the table, and how a token becomes a sheet. */
export interface CharacterInputs {
  /** Who a token is given to, in the shared scene or (`placed`: what it was placed from) in none. */
  ownerOf(tokenId: string, placed?: PlacedTokenSource): string | undefined;
  /** Whether the table still knows the player. */
  isKnown(player: string): boolean;
  /** The sheet of a token for its own player, with its statblock note, or null when none can be made of it. `face`: the token as the players' frame shows it, else as the scene holds it; `definitions`: its resources where they are not the scene's. */
  sheet(face: TokenFace, token: TokenEntity, statblockPath: string | null, definitions?: readonly ResourceDefinition[]): BookCharacter | null;
  /** The characters the campaign gives a player, as their library tokens hold them (`libraryCharacter`), whether a scene has shown them or not. */
  library?(player: string): readonly LibraryCharacter[];
  /** The statblock note the library token a placed token came from links, or null. */
  libraryStatblock(placed: PlacedTokenSource): string | null;
}

const placedOf = (token: TokenEntity): PlacedTokenSource => (token.assetId === undefined ? { imagePath: token.imagePath } : { assetId: token.assetId, imagePath: token.imagePath });

/** A token's own statblock note, else its library token's. */
const statblockOf = (token: TokenEntity, inputs: CharacterInputs): string | null =>
  (token.kind === 'character' && token.statblockPath ? token.statblockPath : null) ?? inputs.libraryStatblock(placedOf(token));

/** The key of the book a token's character keeps: its library token, else the token itself, whose book lives in memory only. */
export const characterKeyOf = (token: TokenEntity): string => token.assetId ?? `${UNPLACED_PREFIX}${token.id}`;

/**
 * Which character each player of the table plays: the token they chose (`choose`: the one they act
 * with on their page), else the first token they own in the shared scene, in the scene's order (the
 * token the GM's player list shows them by), among those the players' frame shows. A choice of a
 * token that is not theirs is passed over, and one the frame does not show waits behind those it shows.
 * What the map hides is the token, never a character from its own player: a character's token the
 * frame does not show now (hidden, out of sight, under fog, on another floor) stays its player's
 * before any further token of theirs, and stays their choice once it shows again, and a player the frame shows no token of plays the first of
 * theirs in the scene all the same. Such a token is read as the scene holds it, for its own player
 * alone; what others read of a character (`shownName`) is only what the frame showed them.
 * A character stays its player's for the table while the shared scene holds none of their tokens
 * (another scene, or none is shared), with the look its token last had and its numbers as the GM's
 * library has them by then (`fromLibrary`): a rest or an edit of the GM's reaches the sheet, scene or
 * no scene. It ends when the GM gives it to
 * someone else or takes it back, whatever scene is shown (`release`), when the table no longer
 * knows the player, or when they play another character.
 * A book is open to one player at a time: a token of a library token someone else plays is passed
 * over, so two players never read one book.
 */
export class Characters {
  private readonly played = new Map<string, PlayedCharacter>();
  /** The name the players' frame last showed each character's token by, by the character's key. */
  private readonly shownAs = new Map<string, string>();
  /** The resources each character's token last held in a shared scene, by the character's key. */
  private readonly lastHeld = new Map<string, Readonly<Record<string, ResourceValue>>>();
  /** The token each player chose to play, by GM id, until they choose another. */
  private readonly chosen = new Map<string, string>();

  of(player: string): PlayedCharacter | null {
    return this.played.get(player) ?? null;
  }

  /** A player chose the token they play; it counts from the next `update`. False when it was their choice already. */
  choose(player: string, tokenId: string): boolean {
    if (this.chosen.get(player) === tokenId) return false;
    this.chosen.set(player, tokenId);
    return true;
  }

  /** Every player who plays a character now, with it. */
  playedBy(): { player: string; character: PlayedCharacter }[] {
    return [...this.played].map(([player, character]) => ({ player, character }));
  }

  /** Every character played now. */
  all(): PlayedCharacter[] {
    return [...this.played.values()];
  }

  /** The players who play the character `key` now. */
  playersOf(key: string): string[] {
    return [...this.played].flatMap(([player, character]) => (character.key === key ? [player] : []));
  }

  /** The players whose character's statblock is the note at `path`. */
  playersOfNote(path: string): string[] {
    return [...this.played].flatMap(([player, character]) => (character.statblockPath === path ? [player] : []));
  }

  /** The name other players read each player's character by now (`shownName`), by player. */
  names(): Map<string, string | null> {
    return new Map([...this.played].map(([player, character]) => [player, character.shownName]));
  }

  /** The statblock notes of every character played. */
  statblockPaths(): Set<string> {
    return new Set([...this.played.values()].flatMap((character) => (character.statblockPath === null ? [] : [character.statblockPath])));
  }

  /** The sheet of a player's character with a resource's value (and its maximum, where it was set) as it was written, for a character whose token no shown scene holds to be read from. */
  setValue(player: string, key: string, current: number, max?: number): void {
    const character = this.played.get(player);
    if (character === undefined) return;
    const set = <T extends { readonly max: number }>(value: T): T & { current: number } => ({ ...value, current, ...(max !== undefined && { max }) });
    const resources = character.sheet.resources.map((resource) => (resource.key === key ? set(resource) : resource));
    const held = character.drawnWith.resources;
    // A tracked number the token held none of yet takes the maximum the sheet offered it with
    const offered = character.sheet.resources.find((resource) => resource.key === key);
    const value = held?.[key] ?? (offered && { current: offered.current, max: offered.max });
    const drawnWith = value === undefined ? character.drawnWith : { ...character.drawnWith, resources: { ...held, [key]: set(value) } };
    this.played.set(player, { ...character, sheet: { ...character.sheet, resources }, drawnWith });
  }

  /** Whoever the GM's list no longer gives their character, or who is no longer at the table, plays it no more. */
  release(inputs: Pick<CharacterInputs, 'ownerOf' | 'isKnown'>): void {
    for (const [player, { tokenId, placed }] of [...this.played]) if (!inputs.isKnown(player) || inputs.ownerOf(tokenId, placed) !== player) this.played.delete(player);
    for (const player of [...this.chosen.keys()]) if (!inputs.isKnown(player)) this.chosen.delete(player);
  }

  /**
   * Reads from the library who has no token in the shared scene (`tokens`; none without a scene). Each
   * of `players` who plays nobody yet is given a character the campaign gave them, until a token of
   * theirs is in a shared scene (`update`); one given so is read anew, and goes with the campaign's
   * gift. A character read from a scene before keeps its token's look and takes the library's numbers.
   */
  fromLibrary(players: Iterable<string>, inputs: Pick<CharacterInputs, 'sheet' | 'library'>, tokens: BookScene['tokens'] = {}): void {
    for (const player of players) {
      const held = this.played.get(player);
      if (held !== undefined && !held.tokenId.startsWith(LIBRARY_PREFIX)) {
        if (tokens[held.tokenId] === undefined) this.played.set(player, this.withLibraryNumbers(held, inputs.library?.(player) ?? [], inputs));
        continue;
      }
      this.played.delete(player);
      for (const entry of inputs.library?.(player) ?? []) {
        const { collection, definitions } = entry;
        const key = characterKeyOf(entry.token);
        const token = this.withLastHeld(key, entry);
        const statblockPath = token.kind === 'character' ? token.statblockPath ?? null : null;
        const sheet = this.playersOf(key).length > 0 ? null : inputs.sheet(tokenFace(token), token, statblockPath, definitions);
        if (sheet === null) continue;
        this.played.set(player, {
          collection, key, imagePath: token.imagePath, tokenId: token.id, placed: placedOf(token), sheet, shownName: this.shownAs.get(key) ?? null, statblockPath,
          drawnWith: { definitions, resources: token.resources },
        });
        break;
      }
    }
  }

  /** A character whose token no shared scene holds now, with its numbers as the library has them; as it was where the library has none of it. */
  private withLibraryNumbers(held: PlayedCharacter, library: readonly LibraryCharacter[], inputs: Pick<CharacterInputs, 'sheet'>): PlayedCharacter {
    const entry = library.find(({ token }) => characterKeyOf(token) === held.key);
    if (entry === undefined) return held;
    const token = this.withLastHeld(held.key, entry);
    const sheet = inputs.sheet(tokenFace(token), token, held.statblockPath, entry.definitions);
    return sheet === null ? held : { ...held, sheet: { ...held.sheet, resources: sheet.resources }, drawnWith: { definitions: entry.definitions, resources: token.resources } };
  }

  /** The library's token of a character; a number no campaign keeps is what its token last held in a shared scene, not where the statblock starts it. */
  private withLastHeld(key: string, { token, starting }: LibraryCharacter): TokenEntity {
    const last = Object.entries(this.lastHeld.get(key) ?? {}).filter(([resource]) => starting.has(resource) || token.resources?.[resource] === undefined);
    return last.length === 0 ? token : { ...token, resources: { ...token.resources, ...Object.fromEntries(last) } };
  }

  /**
   * Reads the shared scene: who plays which character now. With `only`, the characters of those
   * players alone are read again (nothing else in the scene changed for the others).
   */
  update(scene: BookScene, inputs: CharacterInputs, only?: ReadonlySet<string>): void {
    this.release(inputs);
    const holders = new Map([...this.played].map(([player, character]) => [character.key, player]));
    const owned = Object.keys(scene.tokens).filter((tokenId) => {
      const owner = inputs.ownerOf(tokenId);
      return owner !== undefined && (only === undefined || only.has(owner));
    });
    const shown = scene.shown(owned);
    // Their character's token in the scene that the frame does not show stays their choice: their page lists
    // only their other tokens meanwhile and acts with one of those, and hiding a token never costs a player their sheet.
    for (const tokenId of owned) {
      const owner = inputs.ownerOf(tokenId);
      if (owner !== undefined && shown.get(tokenId) === undefined && this.played.get(owner)?.tokenId === tokenId) this.chosen.set(owner, tokenId);
    }
    const settled = new Set<string>();
    const isChosen = (tokenId: string): boolean => {
      const owner = inputs.ownerOf(tokenId);
      return owner !== undefined && this.chosen.get(owner) === tokenId;
    };
    // The token a player chose comes before their others (the sort keeps the scene's order otherwise).
    const inTurn = [...owned].sort((a, b) => Number(isChosen(b)) - Number(isChosen(a)));
    // First what the frame shows, and each player's own character's token though it does not; then,
    // for the players that left without a character of this scene, their tokens it does not show.
    for (const round of ['shown', 'unshown'] as const) {
      for (const tokenId of inTurn) {
        const owner = inputs.ownerOf(tokenId);
        const token = scene.tokens[tokenId];
        if (owner === undefined || token === undefined || settled.has(owner) || !inputs.isKnown(owner)) continue;
        const before = this.played.get(owner);
        const seen = shown.get(tokenId);
        const theirs = before?.tokenId === tokenId;
        if ((seen !== undefined || theirs) !== (round === 'shown')) continue;
        // Their own player reads a token the frame does not show as the scene holds it.
        const face = seen ?? tokenFace(token);
        const { imagePath } = face;
        const key = characterKeyOf(token);
        const holder = holders.get(key);
        const statblockPath = statblockOf(token, inputs);
        const sheet = imagePath !== undefined && (holder === undefined || holder === owner) ? inputs.sheet(face, token, statblockPath) : null;
        if (imagePath === undefined || sheet === null) {
          // Their character's token, without artwork or not shown and no sheet to be made of it: it stays as it was, before any further token of theirs.
          if (theirs && (seen === undefined || imagePath === undefined)) settled.add(owner);
          continue;
        }
        if (before !== undefined) holders.delete(before.key);
        holders.set(key, owner);
        if (seen !== undefined) this.shownAs.set(key, sheet.name);
        this.lastHeld.set(key, token.resources ?? {});
        const drawnWith = { definitions: scene.resources, resources: token.resources };
        this.played.set(owner, {
          collection: scene.collection, key, imagePath, tokenId, placed: placedOf(token), sheet, shownName: this.shownAs.get(key) ?? null, statblockPath, drawnWith,
        });
        settled.add(owner);
      }
    }
  }
}

/** Whether two lists of the names the characters are shown by, in the players' order, read the same. */
export function sameNames(a: ReadonlyMap<string, string | null>, b: ReadonlyMap<string, string | null>): boolean {
  return a.size === b.size && [...a].every(([player, name]) => b.get(player) === name);
}
