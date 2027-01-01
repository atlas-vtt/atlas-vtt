import type { FieldValue, StatblockTemplate } from '../../atlasModel/statblocks/model/templateTypes';
import type { CreateMode } from '../../extract/extractionState';
import { sameRect, type Rect } from '../../geometry/rect';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import type { BoxReading } from '../reading/statblockReader';
import { folderPath } from '../noteNames';
import { plainDoubt } from '../doubtKind';
import { seenPdf, type DraftPdf } from '../../book/pdfRecord';
import { cutKey, type CutChoice, type CutPlace } from '../../cutOut/cutChoice';
import { withArt, withoutGoneArt, type BookDraft, type Crop, type DraftArt, type DraftStatblock, type DraftToken, type Imported, type PendingToken, type SavedRecord, type SaveScope } from './bookDraft';
import { withoutPending, withPending, withPendingBatch } from './pendingTokens';
import type { Matches } from './existingMatches';
import { sameValue, withoutKeys } from './fieldChanges';
import { linkExisting } from './linkExisting';
import { forgettingGone, keepingImported, statblockStatus, withImported, type FinishedItems, type ItemKind } from './importList';
import { adoptNotes, movePaths, type VaultNote } from './vaultChanges';
import { freeId } from './draftOrder';
import type { Place } from './ground';
import { withBoxed, withoutStatblock, withWork, workedOn, type DraftWork } from './ownWork';
import type { BookCorrection } from '../../ownSchema/bookCorrection';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import { withTypedNumbers } from '../../ownSchema/tokenFields';
import { tokenLabels } from '../../ownSchema/tokenLabels';
import { mergeOwn, mergeTeaching, type Pin } from './teachMerge';

/** Every change to a draft, as one action each; `draftReducer` applies them. */
export type DraftAction =
  | { readonly type: 'toggle'; readonly id: string }
  /** Every statblock of the book ticked, or every one unticked. */
  | { readonly type: 'tickAll'; readonly included: boolean }
  /** `undefined`: the value is cleared. */
  | { readonly type: 'setField'; readonly id: string; readonly key: string; readonly value: FieldValue | undefined }
  /** Back to the value as read; a key the reader did not fill goes. */
  | { readonly type: 'resetField'; readonly id: string; readonly key: string }
  /** Every value, as Atlas's sheet hands them back after an edit: a key it no longer holds was cleared there and goes. */
  | { readonly type: 'setFields'; readonly id: string; readonly values: StatblockFields }
  /** Every value back to what was read. */
  | { readonly type: 'resetFields'; readonly id: string }
  /** The user finds the values these flags doubt right: the doubts are dismissed for good. */
  | { readonly type: 'acceptDoubts'; readonly id: string; readonly flags: readonly string[] }
  | { readonly type: 'setArt'; readonly id: string; readonly art: DraftArt | null }
  /** `null`: the book's template. */
  | { readonly type: 'chooseTemplate'; readonly id: string; readonly templateId: string | null }
  /** The book is read for another game system: every statblock takes its template (`null`: one made from the book). */
  | { readonly type: 'chooseSystem'; readonly templateId: string | null; readonly createMode: CreateMode }
  /** Whether the chosen template takes a field for every key it lacks. */
  | { readonly type: 'chooseMode'; readonly createMode: Exclude<CreateMode, 'new'> }
  /** The user worked on the statblock where no value of the draft tells it (a fix taught): it is ticked, but where they took its tick away. */
  | { readonly type: 'workedOn'; readonly id: string }
  /** What is read of the statblock next counts, though the user worked on it as it was. */
  | { readonly type: 'readAnew'; readonly id: string }
  /** The user framed statblock `id` as `frame`, one there already or a new one (`newId`), as `withBoxed` says. `drawn`: by a box, which what is read next fits to its statblock. `alone`: its box is read by itself next, and until it is nothing was. */
  | { readonly type: 'box'; readonly id: string; readonly frame: Place; readonly drawn?: boolean; readonly alone?: boolean }
  /** The user removed the statblock: no reading brings it back. */
  | { readonly type: 'removeStatblock'; readonly id: string }
  /** What the user did as it stood before what they take back, or after it (`BookHistory`); `again`: the book is read again for it next; `sheets`: the templates it was done on. */
  | { readonly type: 'restore'; readonly work: DraftWork; readonly again: boolean; readonly sheets?: readonly StatblockTemplate[] }
  /** The draft as it was before a reading was asked for that failed. */
  | { readonly type: 'putBack'; readonly draft: BookDraft }
  /**
   * The book read again through what the user taught: its statblocks in place of the draft's, the user's work kept, and
   * with `adopt` the templates of the game system it was set to, or `first` the template a book opened unread is read into (`mergeTeaching`); `template`: the one the reading took for the book;
   * `schema`: the templates it made of the book instead, read through what was said of its words (`corrections`).
   */
  | { readonly type: 'teach'; readonly statblocks: readonly ReadStatblock[]; readonly template: string | null; readonly adopt?: boolean | 'first'; readonly pins?: readonly Pin[]; readonly schema?: BookSchema; readonly corrections?: readonly BookCorrection[] }
  /** `statblock`: the one, by id, whose name it was given. */
  | { readonly type: 'addToken'; readonly name: string; readonly crop: Crop; readonly statblock?: string }
  | { readonly type: 'renameToken'; readonly id: string; readonly name: string; readonly statblock?: string }
  /** The name a book prints for a token's figure in place of the one it was drawn with, `from`: read a moment after, it is no step of the user's. */
  | { readonly type: 'nameToken'; readonly id: string; readonly from: string; readonly name: string; readonly statblock?: string; readonly at?: CutPlace }
  /** The token's square moved or resized on its page. */
  | { readonly type: 'moveToken'; readonly id: string; readonly rect: Rect }
  /** How the art of these tokens is freed from its page; `null`: taken as printed. */
  | { readonly type: 'cutTokens'; readonly ids: readonly string[]; readonly cut: CutChoice | null }
  /** The token is of another reading of the place it was clicked at: its square and its cut, in one. */
  | { readonly type: 'rereadToken'; readonly id: string; readonly crop: Crop }
  | { readonly type: 'removeToken'; readonly id: string }
  | { readonly type: 'setFolder'; readonly folder: string }
  | { readonly type: 'chooseCollection'; readonly collectionId: string | null }
  | { readonly type: 'chooseScope'; readonly scope: SaveScope }
  /** Whether a statblock without art gets a token of its initials. */
  | { readonly type: 'chooseInitials'; readonly on: boolean }
  /** What a save has written and put into Atlas's library so far. */
  | ({ readonly type: 'recordSaved' } & SavedRecord)
  /** A save is about to ask Atlas for `token` (or `tokens`) in `collectionId`, whose token ids were `known` before (`pendingTokens`). */
  | { readonly type: 'tokenPending'; readonly collectionId: string; readonly known: readonly string[]; readonly token?: PendingToken; readonly tokens?: readonly PendingToken[] }
  /** A save stopped or ended cleanly without crashing: clear leftover upfront pending entries. */
  | { readonly type: 'clearPending' }
  /** An import ended, however: what it `finished` of `from`, the draft it was made from, is imported as it stood there. */
  | { readonly type: 'imported'; readonly from: BookDraft; readonly finished: FinishedItems; readonly at: number }
  /** The next import makes an item anew that an earlier one took as it stands and the user no longer has (`missingParts`). */
  | { readonly type: 'again'; readonly kind: ItemKind; readonly id: string }
  /** An Import was taken back: the draft records again what it recorded before it, and counts as saved as it did then. */
  | ({ readonly type: 'recordUndone'; readonly imported: Imported } & SavedRecord)
  /** An Undo took back pictures an Import had made, its tokens' too: no statblock has them for its art any more. */
  | { readonly type: 'artGone'; readonly pictures: readonly string[] }
  /** The PDF as it was just opened: its name and where in the vault it lies may have changed. */
  | { readonly type: 'seen'; readonly pdf: DraftPdf }
  /** The notes saves wrote, as the vault holds them now: what the user changed there is taken in. */
  | { readonly type: 'adopt'; readonly notes: readonly VaultNote[] }
  /** A file or folder moved in the vault: what the draft records under it follows. */
  | { readonly type: 'moved'; readonly from: string; readonly to: string }
  /** Notes and tokens an earlier import made that the draft no longer recorded, taken in as if a save had made them; `unnamed` names a statblock without a name. */
  | { readonly type: 'link'; readonly matches: Matches; readonly unnamed: string };

/** Actions that are no edit made in the book (what saves record, what the vault says): what the last undo did is still said after them. */
export const QUIET_ACTIONS: ReadonlySet<DraftAction['type']> = new Set(['recordSaved', 'tokenPending', 'clearPending', 'imported', 'recordUndone', 'artGone', 'seen', 'adopt', 'moved', 'nameToken']);

function withStatblock(draft: BookDraft, id: string, change: (statblock: DraftStatblock) => DraftStatblock): BookDraft {
  let changed = false;
  const statblocks = draft.statblocks.map((statblock) => {
    if (statblock.id !== id) return statblock;
    const next = change(statblock);
    changed ||= next !== statblock;
    return next;
  });
  return changed ? { ...draft, statblocks } : draft;
}

/** What a box read by itself holds, as a reading of statblock `id`. */
export function boxStatblock(id: string, { page, rect }: Crop, reading: BoxReading): ReadStatblock {
  return { id, of: id, page, rect, fields: reading.fields, doubts: [plainDoubt('added-by-hand'), ...reading.doubts], ...(reading.regions ? { regions: reading.regions } : {}) };
}

/**
 * Ticks the statblock or takes its tick away, which then stays away until the user ticks it. One imported as it stands
 * is the user's already and keeps its tick; one asked for again (`again`) is asked for no more.
 */
function pressed(draft: BookDraft, statblock: DraftStatblock): DraftStatblock {
  const { again, ...asked } = statblock;
  if (again) return statblockStatus(draft, asked) === 'imported' ? asked : toggled(asked);
  return statblock.included && statblockStatus(draft, statblock) === 'imported' ? statblock : toggled(statblock);
}

function toggled({ unticked: _away, ticked: _own, ...statblock }: DraftStatblock): DraftStatblock {
  return statblock.included ? { ...statblock, included: false, unticked: true } : { ...statblock, included: true, ticked: true };
}

/** Every statblock ticked or none: a tick taken from all is one nobody chose, not one taken away. */
function allTicked(draft: BookDraft, included: boolean): BookDraft {
  const stands = (statblock: DraftStatblock): boolean => statblock.included === included && (included || !statblock.again);
  if (draft.statblocks.every(stands)) return draft;
  return { ...draft, statblocks: draft.statblocks.map((statblock) => {
    if (stands(statblock)) return statblock;
    const { unticked: _away, ticked: _own, again: _again, ...rest } = statblock;
    return { ...rest, included };
  }) };
}

/** A new token's id: none a token ever had (`tokensMade`), nor one a save still keeps a picture or library token under, which would be taken for the new token's. */
function newTokenId(draft: BookDraft): string {
  const recorded = [...draft.saved, ...draft.library].flatMap((each) => (each.of.kind === 'token' ? [each.of.id] : []));
  return freeId('t', [...draft.tokens.map((token) => token.id), ...recorded], (draft.tokensMade ?? draft.tokens.length) + 1);
}

/** The token a name was read for, still called as then, and of the same reading of its place: going back to another gives back its name. */
function isNamed({ id, name, crop }: DraftToken, { id: read, from, at }: Extract<DraftAction, { type: 'nameToken' }>): boolean {
  const { at: own } = crop.cut ?? {};
  return id === read && name === from && (!at || !own || (own.x === at.x && own.y === at.y && (own.turn ?? 0) === (at.turn ?? 0)));
}

function movedToken(draft: BookDraft, id: string, rect: Rect): BookDraft {
  const token = draft.tokens.find((each) => each.id === id);
  if (!token || sameRect(token.crop.rect, rect)) return draft;
  return { ...draft, tokens: draft.tokens.map((each) => (each === token ? { ...token, crop: { ...token.crop, rect } } : each)) };
}

function cutTokens(draft: BookDraft, ids: readonly string[], cut: CutChoice | null): BookDraft {
  const changes = (token: DraftToken): boolean => ids.includes(token.id) && ((token.crop.cut === undefined) !== (cut === null) || cutKey(token.crop.cut) !== cutKey(cut ?? undefined));
  if (!draft.tokens.some(changes)) return draft;
  const cropOf = ({ page, rect }: Crop): Crop => ({ page, rect, ...(cut ? { cut } : {}) });
  return { ...draft, tokens: draft.tokens.map((token) => (changes(token) ? { ...token, crop: cropOf(token.crop) } : token)) };
}

/** The draft with a line in its templates for every number typed for a token, which its statblocks and their notes hold though the Book prints none. */
function showingNumbers(draft: BookDraft): BookDraft {
  const { schema, statblocks } = draft;
  const templates = schema?.templates.map((template) => withTypedNumbers(template, statblocks.flatMap((statblock) => (statblock.templateId === template.id ? [statblock.fields] : [])), tokenLabels()));
  return !schema || !templates || templates.every((template, at) => template === schema.templates[at]) ? draft : { ...draft, schema: { ...schema, templates } };
}

/** The draft after `action`; the same object where nothing changed. */
export const draftReducer = (draft: BookDraft, action: DraftAction): BookDraft => showingNumbers(reduced(draft, action));

function reduced(draft: BookDraft, action: DraftAction): BookDraft {
  switch (action.type) {
    case 'toggle':
      return withStatblock(draft, action.id, (statblock) => pressed(draft, statblock));
    case 'tickAll':
      return allTicked(draft, action.included);
    case 'setField':
      return withStatblock(draft, action.id, (statblock) => {
        const { key, value } = action;
        if (statblock.fields[key] === value) return statblock;
        return workedOn({ ...statblock, fields: value === undefined ? withoutKeys(statblock.fields, [key]) : { ...statblock.fields, [key]: value } });
      });
    case 'setFields':
      return withStatblock(draft, action.id, (statblock) => {
        const keys = new Set([...Object.keys(statblock.fields), ...Object.keys(action.values)]);
        const same = [...keys].every((key) => sameValue(action.values[key], statblock.fields[key]));
        return same ? statblock : workedOn({ ...statblock, fields: action.values });
      });
    case 'resetFields':
      return withStatblock(draft, action.id, (statblock) => (statblock.fields === statblock.read ? statblock : { ...statblock, fields: statblock.read }));
    case 'acceptDoubts':
      return withStatblock(draft, action.id, (statblock) => {
        const had = statblock.accepted ?? [];
        const fresh = [...new Set(action.flags)].filter((flag) => statblock.doubts.some((doubt) => doubt.flag === flag) && !had.includes(flag));
        return fresh.length === 0 ? statblock : { ...statblock, accepted: [...had, ...fresh] };
      });
    case 'resetField':
      return withStatblock(draft, action.id, (statblock) => {
        const read = statblock.read[action.key];
        return { ...statblock, fields: read === undefined ? withoutKeys(statblock.fields, [action.key]) : { ...statblock.fields, [action.key]: read } };
      });
    case 'setArt':
      return withStatblock(draft, action.id, (statblock) => {
        if (JSON.stringify(statblock.art) === JSON.stringify(action.art) && !statblock.artRemovedInVault) return statblock;
        return action.art ? workedOn(withArt(statblock, action.art)) : withArt(statblock, null);
      });
    case 'chooseTemplate':
      return withStatblock(draft, action.id, (statblock) => (statblock.templateId === action.templateId ? statblock : { ...statblock, templateId: action.templateId }));
    case 'chooseSystem': {
      if (action.templateId === draft.templateId && action.createMode === draft.createMode && draft.statblocks.every((statblock) => statblock.templateId === null)) return draft;
      return { ...draft, templateId: action.templateId, createMode: action.createMode, statblocks: draft.statblocks.map((statblock) => (statblock.templateId === null ? statblock : { ...statblock, templateId: null })) };
    }
    case 'chooseMode':
      return draft.templateId === null || action.createMode === draft.createMode ? draft : { ...draft, createMode: action.createMode };
    case 'workedOn':
      return withStatblock(draft, action.id, workedOn);
    case 'readAnew':
      return withStatblock(draft, action.id, (statblock) => ({ ...statblock, anew: true }));
    case 'box':
      return withBoxed(draft, action.id, action.frame, action.drawn === true, action.alone ? [plainDoubt('box-not-read')] : []);
    case 'removeStatblock':
      return withoutStatblock(draft, action.id);
    case 'restore':
      return withWork(draft, action.work, action.again, action.sheets);
    case 'putBack':
      return action.draft;
    case 'teach':
      return action.schema ? mergeOwn(draft, action.statblocks, action.schema, action.corrections) : mergeTeaching(draft, action.statblocks, action.template, Boolean(action.adopt), action.pins);
    case 'addToken': {
      const id = newTokenId(draft);
      return { ...draft, tokensMade: Number(id.slice(1)), tokens: [...draft.tokens, { id, name: action.name, crop: action.crop, ...(action.statblock === undefined ? {} : { statblock: action.statblock }) }] };
    }
    case 'renameToken':
      // Named otherwise it is a token of its own, or that of the statblock whose name it now bears.
      return { ...draft, tokens: draft.tokens.map((token) => (token.id === action.id && token.name !== action.name ? { id: token.id, name: action.name, crop: token.crop, ...(action.statblock === undefined ? {} : { statblock: action.statblock }), ...(token.again ? { again: true } : {}) } : token)) };
    case 'nameToken':
      return draft.tokens.some((token) => isNamed(token, action)) ? { ...draft, tokens: draft.tokens.map((token) => (isNamed(token, action) ? { id: token.id, name: action.name, crop: token.crop, ...(action.statblock === undefined ? {} : { statblock: action.statblock }) } : token)) } : draft;
    case 'moveToken':
      return movedToken(draft, action.id, action.rect);
    case 'cutTokens':
      return cutTokens(draft, action.ids, action.cut);
    case 'rereadToken':
      return { ...draft, tokens: draft.tokens.map((token) => (token.id === action.id ? { ...token, crop: action.crop } : token)) };
    case 'removeToken':
      return { ...draft, tokens: draft.tokens.filter((token) => token.id !== action.id) };
    case 'setFolder': {
      const folder = folderPath(action.folder);
      return folder === draft.folder ? draft : { ...draft, folder };
    }
    case 'chooseCollection':
      return action.collectionId === draft.collectionId ? draft : { ...draft, collectionId: action.collectionId };
    case 'chooseScope':
      return action.scope === draft.saveScope ? draft : { ...draft, saveScope: action.scope };
    case 'chooseInitials': {
      const { initials: _off, ...rest } = draft;
      return action.on === (draft.initials !== false) ? draft : action.on ? rest : { ...rest, initials: false };
    }
    case 'recordSaved':
      return forgettingGone(withoutPending({ ...draft, saved: action.saved, library: action.library }));
    case 'tokenPending':
      return action.tokens
        ? withPendingBatch(draft, action.collectionId, action.known, action.tokens)
        : action.token ? withPending(draft, action.collectionId, action.known, action.token) : draft;
    case 'clearPending':
      return withoutPending(draft, true);
    case 'recordUndone':
      return { ...draft, saved: action.saved, library: action.library, imported: action.imported };
    case 'artGone':
      return withoutGoneArt(draft, action.pictures);
    case 'imported':
      return withImported(draft, action.from, action.finished, action.at);
    case 'again':
      return action.kind === 'statblock'
        ? withStatblock(draft, action.id, (statblock) => ({ ...(statblock.included ? statblock : toggled(statblock)), again: true }))
        : { ...draft, tokens: draft.tokens.map((token) => (token.id === action.id ? { ...token, again: true } : token)) };
    case 'seen': {
      const pdf = seenPdf(draft.pdf, action.pdf);
      return pdf === draft.pdf ? draft : { ...draft, pdf };
    }
    case 'adopt':
      return keepingImported(draft, adoptNotes(draft, action.notes));
    case 'moved':
      // A note names its picture by its path: one that moved is named anew by the next import.
      return movePaths(draft, action.from, action.to);
    case 'link':
      return linkExisting(draft, action.matches, action.unnamed);
  }
}
