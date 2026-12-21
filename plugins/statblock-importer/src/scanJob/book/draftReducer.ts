import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import type { CreateMode } from '../../extract/extractionState';
import type { Rect } from '../../geometry/rect';
import type { ReadStatblock, StatblockFields } from '../scanJobTypes';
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
import { bookIndex, freeId } from './draftOrder';
import { mergeTeaching, type Pin } from './teachMerge';

/** Every change to a draft, as one action each; `draftReducer` applies them. */
export type DraftAction =
  | { readonly type: 'toggle'; readonly id: string }
  /** Every statblock of the book ticked, or every one unticked. */
  | { readonly type: 'tickAll'; readonly included: boolean }
  | { readonly type: 'setField'; readonly id: string; readonly key: string; readonly value: FieldValue }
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
  /** A statblock the reading missed, read from the box the user drew. */
  | { readonly type: 'addStatblock'; readonly page: number; readonly rect: Rect; readonly reading: BoxReading }
  /**
   * The book read again through what the user taught: its statblocks in place of the draft's, the user's work kept, and
   * with `adopt` the templates of the game system it was set to (`mergeTeaching`); `template`: the one the reading took for the book.
   */
  | { readonly type: 'teach'; readonly statblocks: readonly ReadStatblock[]; readonly template: string | null; readonly adopt?: boolean; readonly pins?: readonly Pin[] }
  | { readonly type: 'addToken'; readonly name: string; readonly crop: Crop }
  | { readonly type: 'renameToken'; readonly id: string; readonly name: string }
  /** The token's square moved or resized on its page. */
  | { readonly type: 'moveToken'; readonly id: string; readonly rect: Rect }
  | { readonly type: 'removeToken'; readonly id: string }
  | { readonly type: 'setFolder'; readonly folder: string }
  | { readonly type: 'chooseCollection'; readonly collectionId: string | null }
  | { readonly type: 'chooseScope'; readonly scope: SaveScope }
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

function added(draft: BookDraft, page: number, rect: Rect, reading: BoxReading): BookDraft {
  const statblock: DraftStatblock = {
    id: freeId('added-', draft.statblocks.map((each) => each.id), 1),
    page,
    rect,
    read: reading.fields,
    fields: reading.fields,
    doubts: [plainDoubt('added-by-hand'), ...reading.doubts],
    ...(reading.regions ? { regions: reading.regions } : {}),
    included: true,
    art: null,
    templateId: null,
  };
  const at = bookIndex(draft.statblocks, page, rect);
  return { ...draft, statblocks: [...draft.statblocks.slice(0, at), statblock, ...draft.statblocks.slice(at)] };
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
      return withStatblock(draft, action.id, (statblock) => ({ ...statblock, included: !statblock.included }));
    case 'tickAll':
      return draft.statblocks.every((statblock) => statblock.included === action.included) ? draft : { ...draft, statblocks: draft.statblocks.map((statblock) => (statblock.included === action.included ? statblock : { ...statblock, included: action.included })) };
    case 'setField':
      return withStatblock(draft, action.id, (statblock) => (statblock.fields[action.key] === action.value ? statblock : { ...statblock, fields: { ...statblock.fields, [action.key]: action.value } }));
    case 'setFields':
      return withStatblock(draft, action.id, (statblock) => {
        const keys = new Set([...Object.keys(statblock.fields), ...Object.keys(action.values)]);
        const same = [...keys].every((key) => sameValue(action.values[key], statblock.fields[key]));
        return same ? statblock : { ...statblock, fields: action.values };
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
      return withStatblock(draft, action.id, (statblock) => withArt(statblock, action.art));
    case 'chooseTemplate':
      return withStatblock(draft, action.id, (statblock) => (statblock.templateId === action.templateId ? statblock : { ...statblock, templateId: action.templateId }));
    case 'chooseSystem': {
      if (action.templateId === draft.templateId && action.createMode === draft.createMode && draft.statblocks.every((statblock) => statblock.templateId === null)) return draft;
      return { ...draft, templateId: action.templateId, createMode: action.createMode, statblocks: draft.statblocks.map((statblock) => (statblock.templateId === null ? statblock : { ...statblock, templateId: null })) };
    }
    case 'chooseMode':
      return draft.templateId === null || action.createMode === draft.createMode ? draft : { ...draft, createMode: action.createMode };
    case 'addStatblock':
      return added(draft, action.page, action.rect, action.reading);
    case 'teach':
      return mergeTeaching(draft, action.statblocks, action.template, action.adopt, action.pins);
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
