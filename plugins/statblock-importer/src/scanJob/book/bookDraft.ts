import type { Rect } from '../../geometry/rect';
import type { Doubt } from '../doubtKind';
import type { NoteProperties } from '../noteText';
import { fieldsAsMarkdown, fieldsAsPrinted } from '../bookText';
import type { DraftPdf } from '../../book/pdfRecord';
import type { CreateMode } from '../../extract/extractionState';
import type { FieldRegions } from '../fieldRegions';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import type { BookCorrection } from '../../ownSchema/bookCorrection';
import type { OfferedPart } from '../../textReader/teach/boxes/boxTypes';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import type { CutChoice } from '../../cutOut/cutChoice';
import { placeOf, type Place } from './ground';
import { newId } from './ownWork';

export type { DraftPdf };

/**
 * A scanned book under review: every statblock as read and as the user has it now, whether it is
 * kept, its art (a square of a page or a picture of the vault), the squares that are plain tokens,
 * the collection its tokens go into, and what an unfinished save already wrote and put into Atlas's
 * library. Plain data, kept as a file while the user works, so a restart goes on where they stopped.
 */

/** A square of a page in page points. */
export interface Crop {
  readonly page: number;
  readonly rect: Rect;
  /** The figure in it is freed from the page; absent, the square is taken as printed. */
  readonly cut?: CutChoice;
}

/** A statblock's art: a square of one of the book's pages, or a picture already in the vault by its path. */
export type DraftArt =
  | { readonly kind: 'crop'; readonly crop: Crop }
  /** `token`: the token of Atlas's library it was chosen as, by its id; others may show the same picture. */
  | { readonly kind: 'vault'; readonly path: string; readonly token?: string };

export interface DraftStatblock {
  readonly id: string;
  readonly page: number;
  readonly rect: Rect;
  readonly continuation?: Rect;
  /** Where it goes on beyond its box and frame, in reading order: a statblock taught in parts on several pages, or in more than two on one. */
  readonly furtherParts?: readonly Crop[];
  /** Where the reader takes it to go on, or to begin, outside the box drawn: shown for the user to add, and no part of it. */
  readonly offers?: readonly OfferedPart[];
  /** The values as the reader handed them on. */
  readonly read: StatblockFields;
  /** The values as the user has them now. */
  readonly fields: StatblockFields;
  readonly doubts: readonly Doubt[];
  /** Where each value was read on the page; none for a statblock read before they were kept. */
  readonly regions?: FieldRegions;
  /** The same on its further pages, by zero-based page. */
  readonly regionsBeyond?: Readonly<Record<number, FieldRegions>>;
  /** The printed value each of the token's numbers was read from, by the number's key: only where the Book is read by its own print. */
  readonly tokenSources?: Readonly<Record<string, string>>;
  /** The doubts the user dismissed, finding the value right, by their stored form: they show nowhere again. None when absent. */
  readonly accepted?: readonly string[];
  /** Ticked: a note is written for it. */
  readonly included: boolean;
  /** The user ticked it by itself, not with all the others. */
  readonly ticked?: true;
  /** The next import takes it though it was imported as it stands: its note or token may be gone. */
  readonly again?: true;
  /** The user took its tick away: nothing read, taught or fixed after ticks it, only the user. */
  readonly unticked?: true;
  /** The user framed it, or framed it anew: its box, frame and further parts are theirs, whatever a reading frames there. */
  readonly boxed?: true;
  /** Its frame was drawn and nothing was read in it since: what is read next fits the frame to the statblock in it, and nothing after that does. */
  readonly drawn?: true;
  /** The user framed it anew, or asked for it: what is read of it next counts, whatever it was read as. */
  readonly anew?: true;
  /** The Book would read it otherwise by now than it is here: the user has worked on it, so its reading stays until they ask. */
  readonly otherwise?: true;
  /** The user set a value of it: a reading that no longer finds it leaves it. */
  readonly worked?: true;
  readonly art: DraftArt | null;
  /**
   * The picture of its note was taken out in the vault, which took the art away: the library token
   * the art made stays as Atlas has it, since maps may have placed it. Only while `art` is null.
   */
  readonly artRemovedInVault?: true;
  /** The library template its note names; `null`: the book's template. */
  readonly templateId: string | null;
  /** The kind of statblock its book's reading took it for; none where the reading tells no kinds. */
  readonly kind?: string;
}

export interface DraftToken {
  readonly id: string;
  readonly name: string;
  readonly crop: Crop;
  /** The statblock it was drawn for, by id, until the user names it otherwise (`statblockTokens`). */
  readonly statblock?: string;
  /** The next import makes it anew though it was imported as it stands. */
  readonly again?: true;
}

/** What a written file stands for. */
export type FileOf =
  /** The book's template; `for` the template a kind beside the book's was read into, of which this is a copy. */
  | { readonly kind: 'template'; readonly for?: string }
  | { readonly kind: 'note'; readonly id: string }
  | { readonly kind: 'art'; readonly id: string }
  | { readonly kind: 'token'; readonly id: string };

export interface WrittenFile {
  readonly of: FileOf;
  readonly path: string;
  /** A fingerprint of what was written, to tell later whether the file is still as it was. */
  readonly written: string;
  /** A fingerprint of what it was made from, to tell whether the draft still asks for the same; of a note, its values without its picture. */
  readonly made: string;
  /** The id of a template file. */
  readonly templateId?: string;
  /**
   * The picture a note names, as a save last wrote or set it: a note the user changed since gets its
   * picture set again only where the draft asks for another one. Absent in records written before.
   */
  readonly image?: string | null;
  /**
   * The properties of a note, without its picture, as a save last wrote them or found the note and
   * the draft agreeing on them: who changed a key since is told against it. Absent in records written before.
   */
  readonly base?: NoteProperties;
}

/**
 * What a library token was made from, part by part: a save sends Atlas only the parts the draft
 * asks otherwise for. The collection is no part: a token stays in the collection it was made in.
 */
export interface TokenMade {
  /** Its art (`artKey`). */
  readonly art: string;
  readonly name: string;
  /** The note it is linked to. */
  readonly statblockPath: string | null;
  /** Ring opening geometry applied when drawing a crop (`ringKey`); absent when drawn without a ring or from non-crop art. */
  readonly ring?: string;
}

/** A token a save put into Atlas's library: a statblock's art (`art`, by the statblock's id) or a plain token. */
export interface LibraryToken {
  readonly of: { readonly kind: 'art' | 'token'; readonly id: string };
  /** Atlas's id of the token, which maps that placed it name: it stays while the token is changed. */
  readonly tokenId: string;
  /** The vault file Atlas keeps the token's picture in, which a statblock's note names. */
  readonly imagePath: string;
  readonly made: TokenMade;
  /** A token an earlier import made that the draft had lost and took in again: Undo import leaves it in the library. */
  readonly linked?: true;
  /** The importer gave it the book's tag: it gives it once, so a tag the user took off in Atlas stays off. */
  readonly tagged?: true;
}

/**
 * What saves have made so far: the files they wrote and the tokens they put into Atlas's library.
 * A later save goes on from it, and Undo import takes it back.
 */
/** A token an Import asked Atlas to make and has not heard back of: its art or square, and what it is made from. */
export interface PendingToken {
  readonly of: LibraryToken['of'];
  readonly made: TokenMade;
  /** What Atlas keeps with it (`NewToken.key`), so it is known again whatever the user made of it; absent in drafts written before. */
  readonly key?: string;
}

/** The tokens Imports into `collectionId` asked Atlas for unheard (`pendingTokens`); `known`: the collection's token ids before the first of them. */
export interface PendingTokens {
  readonly collectionId: string;
  readonly known: readonly string[];
  readonly tokens: readonly PendingToken[];
}

export interface SavedRecord {
  readonly saved: readonly WrittenFile[];
  readonly library: readonly LibraryToken[];
}

/** What a save writes: the ticked statblocks and the tokens drawn on the pages, or those tokens alone. */
export type SaveScope = 'ticked' | 'tokens';

/** What imports took, by item (`itemKey`): when, `null` where that was not written down, and a fingerprint of what they were asked for (`importList`). */
export type Imported = Readonly<Record<string, { readonly at: number | null; readonly asked: string }>>;

export interface BookDraft extends SavedRecord {
  readonly version: 1;
  readonly pdf: DraftPdf;
  readonly templateId: string | null;
  readonly createMode: CreateMode;
  readonly folder: string;
  /** The Atlas collection the tokens go into, as last chosen. */
  readonly collectionId: string | null;
  /** In the order of the book. */
  readonly statblocks: readonly DraftStatblock[];
  /** Where the statblocks the user removed stood, which no reading brings back; absent where none is. */
  readonly removed?: readonly Place[];
  readonly tokens: readonly DraftToken[];
  /** The number of the last token drawn: no later one has the id of one that is gone, which going back a step may bring back. Absent before the first. */
  readonly tokensMade?: number;
  readonly saveScope: SaveScope;
  /** Off: an import makes no token of its initials for a statblock without art. On where absent. */
  readonly initials?: false;
  readonly imported: Imported;
  /** Tokens an Import cut off may have made unheard; absent where none waits. */
  readonly pending?: PendingTokens;
  /** The templates made of the Book itself and the keys its notes use, where it is read by its own print: each statblock names its own of them. */
  readonly schema?: BookSchema;
  /** What the user had said of the Book's words when its statblocks were read last, where it is read by its own print; absent for nothing. */
  readonly through?: readonly BookCorrection[];
}

export interface DraftChoice {
  readonly templateId: string | null;
  readonly createMode: CreateMode;
  readonly folder: string;
}

/** Where a statblock's values were read, as its reading says. */
export function readPlaces({ regions, regionsBeyond, tokenSources }: Pick<ReadStatblock, 'regions' | 'regionsBeyond' | 'tokenSources'>): Pick<DraftStatblock, 'regions' | 'regionsBeyond' | 'tokenSources'> {
  return { ...(regions ? { regions } : {}), ...(regionsBeyond ? { regionsBeyond } : {}), ...(tokenSources ? { tokenSources } : {}) };
}

/**
 * A statblock as a reader hands it on, its values as a draft holds them: the only way what was read of a book comes into
 * one. `own`: it was read by its own print, line by line, where a dash opening a line is one the Book prints.
 */
export const asDrafted = (statblock: ReadStatblock, own: boolean): ReadStatblock => ({ ...statblock, fields: fieldsAsMarkdown(statblock.fields, !own), ...(statblock.before ? { before: fieldsAsMarkdown(statblock.before, !own) } : {}) });

/** A new draft of what was read: no statblock ticked, as the user chose none yet, no art, no tokens. */
export function draftOf(pdf: DraftPdf, statblocks: readonly ReadStatblock[], choice: DraftChoice, schema: BookSchema | null = null): BookDraft {
  const ids: string[] = [];
  // A Book read by its own print is read again and again: a creature found anew has the id it had here.
  if (schema) for (const statblock of statblocks) ids.push(newId({ statblocks: [], saved: [], library: [] }, placeOf(statblock), ids));
  return {
    version: 1,
    pdf,
    ...choice,
    collectionId: null,
    statblocks: statblocks.map((statblock) => asDrafted(statblock, schema !== null)).map((statblock, at) => ({
      id: ids[at] ?? statblock.id,
      page: statblock.page,
      rect: statblock.rect,
      ...(statblock.continuation ? { continuation: statblock.continuation } : {}),
      ...(statblock.furtherParts ? { furtherParts: statblock.furtherParts } : {}),
      read: statblock.fields,
      fields: statblock.fields,
      doubts: statblock.doubts,
      ...readPlaces(statblock),
      included: false,
      art: null,
      templateId: statblock.templateId ?? null,
    })),
    tokens: [],
    saved: [],
    library: [],
    saveScope: 'ticked',
    imported: {},
    ...(schema ? { schema } : {}),
  };
}

/** The draft's statblocks as the reader handed them on: what templates are fitted to. */
export function readStatblocks(draft: BookDraft): ReadStatblock[] {
  return draft.statblocks.map((statblock) => ({
    id: statblock.id,
    page: statblock.page,
    rect: statblock.rect,
    ...(statblock.continuation ? { continuation: statblock.continuation } : {}),
    ...(statblock.furtherParts ? { furtherParts: statblock.furtherParts } : {}),
    fields: fieldsAsPrinted(statblock.read),
    doubts: statblock.doubts,
    ...(statblock.templateId === null ? {} : { templateId: statblock.templateId }),
    ...readPlaces(statblock),
  }));
}

/** The statblock with `art`, marked where the vault took its art away; any other art drops the mark. */
export function withArt(statblock: DraftStatblock, art: DraftArt | null, removedInVault = false): DraftStatblock {
  const { artRemovedInVault: _mark, ...rest } = statblock;
  return art === null && removedInVault ? { ...rest, art, artRemovedInVault: true } : { ...rest, art };
}

/** The draft without art that is one of the vault's `pictures`, by path, that are no more; the same object where none of it was. */
export function withoutGoneArt(draft: BookDraft, pictures: readonly string[]): BookDraft {
  const isGone = (art: DraftArt | null): boolean => art?.kind === 'vault' && pictures.includes(art.path);
  if (!draft.statblocks.some(({ art }) => isGone(art))) return draft;
  return { ...draft, statblocks: draft.statblocks.map((statblock) => (isGone(statblock.art) ? withArt(statblock, null) : statblock)) };
}

/** The key a written file is found by. */
export function fileKey(of: FileOf): string {
  if (of.kind === 'template') return of.for === undefined ? 'template' : `template:${of.for}`;
  return `${of.kind}:${of.id}`;
}

/** A statblock that holds nothing, as a box over a picture without text does: there is nothing of it to write. */
export const isBlank = ({ fields }: Pick<DraftStatblock, 'fields'>): boolean => Object.keys(fields).length === 0;

/** Whether a save under `scope` writes the statblock: one that holds nothing yet, as a box without text does, is no note. */
export function inSaveScope(statblock: Pick<DraftStatblock, 'included' | 'fields'>, scope: SaveScope): boolean {
  return scope !== 'tokens' && statblock.included && !isBlank(statblock);
}
