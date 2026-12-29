import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { CreateMode } from '../../extract/extractionState';
import type { Rect } from '../../geometry/rect';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
import type { BoxedStatblock } from '../../textReader/teach/boxes/boxTypes';
import type { BoxReading } from '../reading/statblockReader';
import { folderPath } from '../noteNames';
import { plainDoubt } from '../doubtKind';
import { seenPdf, type DraftPdf } from '../../book/pdfRecord';
import { withArt, type BookDraft, type Crop, type DraftArt, type DraftStatblock, type PendingToken, type SavedRecord, type SaveScope } from './bookDraft';
import { withoutPending, withPending, withPendingBatch } from './pendingTokens';
import type { Matches } from './existingMatches';
import { sameValue } from './fieldChanges';
import { linkExisting } from './linkExisting';
import { savedContent } from './saveState';
import { adoptNotes, movePaths, type VaultNote } from './vaultChanges';
import { freeId } from './draftOrder';
import { withBoxed, withoutStatblock, withWork } from './ownWork';
import type { BookSchema } from '../../ownSchema/bookSchemaRecord';
import { keptFields, mergeOwn, mergeTeaching, type Pin } from './teachMerge';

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
  /** The user framed statblock `id` as `frame`, one there already or a new one (`boxedId`), which takes that ground (`withBoxed`). `alone`: its box is read by itself next (`boxRead`), and until it is nothing was. */
  | { readonly type: 'box'; readonly id: string; readonly frame: BoxedStatblock; readonly alone?: boolean }
  /** What the box the user drew around statblock `id` was read as, where it is still framed so. */
  | { readonly type: 'boxRead'; readonly id: string; readonly rect: Rect; readonly reading: BoxReading }
  /** The user removed the statblock: no reading brings it back. */
  | { readonly type: 'removeStatblock'; readonly id: string }
  /** The statblocks and tokens as they stood before what the user takes back, or after it (`BookHistory`). */
  | { readonly type: 'restore'; readonly moment: DraftMoment }
  /**
   * The book read again through what the user taught: its statblocks in place of the draft's, the user's work kept, and
   * with `adopt` the templates of the game system it was set to (`mergeTeaching`); `template`: the one the reading took for the book;
   * `schema`: the templates it made of the book instead.
   */
  | { readonly type: 'teach'; readonly statblocks: readonly ReadStatblock[]; readonly template: string | null; readonly adopt?: boolean; readonly pins?: readonly Pin[]; readonly schema?: BookSchema }
  | { readonly type: 'addToken'; readonly name: string; readonly crop: Crop }
  | { readonly type: 'renameToken'; readonly id: string; readonly name: string }
  /** The token's square moved or resized on its page. */
  | { readonly type: 'moveToken'; readonly id: string; readonly rect: Rect }
  | { readonly type: 'removeToken'; readonly id: string }
  | { readonly type: 'setFolder'; readonly folder: string }
  | { readonly type: 'chooseCollection'; readonly collectionId: string | null }
  | { readonly type: 'chooseScope'; readonly scope: SaveScope }
  /** Whether a new note gets a picture of the printed statblock. */
  | { readonly type: 'choosePrints'; readonly prints: boolean }
  /** What a save has written and put into Atlas's library so far. */
  | ({ readonly type: 'recordSaved' } & SavedRecord)
  /** A save is about to ask Atlas for `token` (or `tokens`) in `collectionId`, whose token ids were `known` before (`pendingTokens`). */
  | { readonly type: 'tokenPending'; readonly collectionId: string; readonly known: readonly string[]; readonly token?: PendingToken; readonly tokens?: readonly PendingToken[] }
  /** A save stopped or ended cleanly without crashing: clear leftover upfront pending entries. */
  | { readonly type: 'clearPending' }
  /** A save wrote everything it was asked for: the book is saved as `from`, the draft the save was made from. */
  | { readonly type: 'savedAll'; readonly from: BookDraft }
  /** An Import was taken back: the draft records again what it recorded before it, and counts as saved as it did then. */
  | ({ readonly type: 'recordUndone'; readonly savedContent: string | null } & SavedRecord)
  /** The PDF as it was just opened: its name and where in the vault it lies may have changed. */
  | { readonly type: 'seen'; readonly pdf: DraftPdf }
  /** The notes saves wrote, as the vault holds them now: what the user changed there is taken in. */
  | { readonly type: 'adopt'; readonly notes: readonly VaultNote[] }
  /** A file or folder moved in the vault: what the draft records under it follows. */
  | { readonly type: 'moved'; readonly from: string; readonly to: string }
  /** Notes and tokens an earlier import made that the draft no longer recorded, taken in as if a save had made them; `unnamed` names a statblock without a name. */
  | { readonly type: 'link'; readonly matches: Matches; readonly unnamed: string };

/** The part of a draft the user's own steps change, which going back a step restores. */
export type DraftMoment = Pick<BookDraft, 'statblocks' | 'tokens' | 'removed' | 'schema'>;

/** Actions that are no edit made in the book (what saves record, what the vault says): what the last undo did is still said after them. */
export const QUIET_ACTIONS: ReadonlySet<DraftAction['type']> = new Set(['recordSaved', 'tokenPending', 'clearPending', 'savedAll', 'recordUndone', 'seen', 'adopt', 'moved']);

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

/** Statblock `id` with what its box was read as, the values the user changed meanwhile or before kept; the draft as it is where the box is another by now. */
function boxRead(draft: BookDraft, id: string, rect: Rect, reading: BoxReading): BookDraft {
  return withStatblock(draft, id, (statblock) => {
    if (!sameRect(statblock.rect, rect)) return statblock;
    const { regions: _before, ...rest } = statblock;
    return { ...rest, read: reading.fields, fields: keptFields(statblock, reading.fields), doubts: [plainDoubt('added-by-hand'), ...reading.doubts], ...(reading.regions ? { regions: reading.regions } : {}) };
  });
}

/** Ticks the statblock or takes its tick away, which then stays away until the user ticks it. */
function toggled({ unticked: _away, ...statblock }: DraftStatblock): DraftStatblock {
  return statblock.included ? { ...statblock, included: false, unticked: true } : { ...statblock, included: true };
}

/** Every statblock ticked or none: a tick taken from all is one nobody chose, not one taken away. */
function allTicked(draft: BookDraft, included: boolean): BookDraft {
  if (draft.statblocks.every((statblock) => statblock.included === included)) return draft;
  return { ...draft, statblocks: draft.statblocks.map((statblock) => {
    if (statblock.included === included) return statblock;
    const { unticked: _away, ...rest } = statblock;
    return { ...rest, included };
  }) };
}

/** A new token's id: none a token has, nor one a save still keeps a picture or library token under, which would be taken for the new token's. */
function newTokenId(draft: BookDraft): string {
  const recorded = [...draft.saved, ...draft.library].flatMap((each) => (each.of.kind === 'token' ? [each.of.id] : []));
  return freeId('t', [...draft.tokens.map((token) => token.id), ...recorded]);
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.every((value, index) => value === b[index]);
}

function movedToken(draft: BookDraft, id: string, rect: Rect): BookDraft {
  const token = draft.tokens.find((each) => each.id === id);
  if (!token || sameRect(token.crop.rect, rect)) return draft;
  return { ...draft, tokens: draft.tokens.map((each) => (each === token ? { ...token, crop: { page: token.crop.page, rect } } : each)) };
}

function withoutKey(fields: DraftStatblock['fields'], key: string): DraftStatblock['fields'] {
  return Object.fromEntries(Object.entries(fields).filter(([own]) => own !== key));
}

/** The draft after `action`; the same object where nothing changed. Pure. */
export function draftReducer(draft: BookDraft, action: DraftAction): BookDraft {
  switch (action.type) {
    case 'toggle':
      return withStatblock(draft, action.id, toggled);
    case 'tickAll':
      return allTicked(draft, action.included);
    case 'setField':
      return withStatblock(draft, action.id, (statblock) => {
        const { key, value } = action;
        if (statblock.fields[key] === value) return statblock;
        return withWork({ ...statblock, fields: value === undefined ? withoutKey(statblock.fields, key) : { ...statblock.fields, [key]: value } });
      });
    case 'setFields':
      return withStatblock(draft, action.id, (statblock) => {
        const keys = new Set([...Object.keys(statblock.fields), ...Object.keys(action.values)]);
        const same = [...keys].every((key) => sameValue(action.values[key], statblock.fields[key]));
        return same ? statblock : withWork({ ...statblock, fields: action.values });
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
        return { ...statblock, fields: read === undefined ? withoutKey(statblock.fields, action.key) : { ...statblock.fields, [action.key]: read } };
      });
    case 'setArt':
      return withStatblock(draft, action.id, (statblock) => (action.art ? withWork(withArt(statblock, action.art)) : withArt(statblock, null)));
    case 'chooseTemplate':
      return withStatblock(draft, action.id, (statblock) => (statblock.templateId === action.templateId ? statblock : { ...statblock, templateId: action.templateId }));
    case 'chooseSystem': {
      if (action.templateId === draft.templateId && action.createMode === draft.createMode && draft.statblocks.every((statblock) => statblock.templateId === null)) return draft;
      return { ...draft, templateId: action.templateId, createMode: action.createMode, statblocks: draft.statblocks.map((statblock) => (statblock.templateId === null ? statblock : { ...statblock, templateId: null })) };
    }
    case 'chooseMode':
      return draft.templateId === null || action.createMode === draft.createMode ? draft : { ...draft, createMode: action.createMode };
    case 'workedOn':
      return withStatblock(draft, action.id, withWork);
    case 'box':
      return withBoxed(draft, action.id, action.frame, action.alone ? [plainDoubt('box-not-read')] : []);
    case 'boxRead':
      return boxRead(draft, action.id, action.rect, action.reading);
    case 'removeStatblock':
      return withoutStatblock(draft, action.id);
    case 'restore': {
      const { removed: _now, ...rest } = draft;
      return { ...rest, ...action.moment };
    }
    case 'teach':
      return action.schema ? mergeOwn(draft, action.statblocks, action.schema) : mergeTeaching(draft, action.statblocks, action.template, action.adopt, action.pins);
    case 'addToken':
      return { ...draft, tokens: [...draft.tokens, { id: newTokenId(draft), name: action.name, crop: action.crop }] };
    case 'renameToken':
      return { ...draft, tokens: draft.tokens.map((token) => (token.id === action.id ? { ...token, name: action.name } : token)) };
    case 'moveToken':
      return movedToken(draft, action.id, action.rect);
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
    case 'choosePrints': {
      const { noPrints: _off, ...rest } = draft;
      return action.prints === !draft.noPrints ? draft : action.prints ? rest : { ...rest, noPrints: true };
    }
    case 'recordSaved':
      return withoutPending({ ...draft, saved: action.saved, library: action.library });
    case 'tokenPending':
      return action.tokens
        ? withPendingBatch(draft, action.collectionId, action.known, action.tokens)
        : action.token ? withPending(draft, action.collectionId, action.known, action.token) : draft;
    case 'clearPending':
      return withoutPending(draft, true);
    case 'recordUndone':
      return { ...draft, saved: action.saved, library: action.library, savedContent: action.savedContent };
    case 'savedAll': {
      const content = savedContent(action.from);
      const settled = withoutPending(draft, true);
      return content === settled.savedContent ? settled : { ...settled, savedContent: content };
    }
    case 'seen': {
      const pdf = seenPdf(draft.pdf, action.pdf);
      return pdf === draft.pdf ? draft : { ...draft, pdf };
    }
    case 'adopt':
      return adoptNotes(draft, action.notes);
    case 'moved':
      return movePaths(draft, action.from, action.to);
    case 'link':
      return linkExisting(draft, action.matches, action.unnamed);
  }
}
