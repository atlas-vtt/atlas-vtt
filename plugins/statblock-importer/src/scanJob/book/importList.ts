import { textFingerprint } from '../fingerprint';
import { fileKey, isBlank, type BookDraft, type DraftStatblock, type DraftToken, type SaveScope } from './bookDraft';
import { canonical } from './canonical';
import { cropKey, vaultKey } from './cropKey';
import { drawnTokens } from './statblockTokens';

/**
 * What the next import takes and what earlier ones took. A book is worked through a few creatures at a time, over days:
 * each ticked statblock and each token drawn waits until an import took it as it stands, and waits again once the user
 * changes it or asks for it again. It is told from what the import was asked for (`Imported`), so what was imported and
 * left alone is neither counted nor written again. Pure.
 */

export type ItemKind = 'statblock' | 'token';
/** `waiting`: the next import takes it; `imported`: an import took it as it stands, or the user holds a change of it back. */
export type ImportStatus = 'waiting' | 'imported';

export const itemKey = (kind: ItemKind, id: string): string => `${kind}:${id}`;

/** What an import came to, by id. */
export interface FinishedItems {
  /** The notes that hold what was asked, with the picture that was. */
  readonly statblocks: readonly string[];
  readonly tokens: readonly string[];
  /** The notes written without all of that: what they hold is neither what an earlier import left nor what was asked. */
  readonly begun?: readonly string[];
}

type Drawn = Pick<BookDraft, 'statblocks' | 'tokens'>;
type Recorded = Pick<BookDraft, 'saved' | 'library'>;
type Told = Pick<BookDraft, 'imported' | 'templateId'> & Drawn & Recorded;

/** What is looked up of a draft again and again. */
interface Looked {
  readonly drawn: ReadonlyMap<string, DraftToken>;
  /** Where the picture of an item of an import's records is now, by `fileKey`, and what it was made of. */
  readonly pictures: ReadonlyMap<string, { readonly path: string; readonly made: string }>;
}

const looked = new WeakMap<object, Looked>();

function lookedUp(draft: Drawn & Recorded): Looked {
  let known = looked.get(draft);
  if (!known) {
    // A token of the library is what a note names, also where the picture of before still lies beside it.
    const pictures = new Map([...draft.saved.map((file) => [fileKey(file.of), { path: file.path, made: file.made }] as const), ...draft.library.map((token) => [fileKey(token.of), { path: token.imagePath, made: token.made.art }] as const)]);
    known = { drawn: drawnTokens(draft), pictures };
    looked.set(draft, known);
  }
  return known;
}

/** The token drawn on the pages a statblock's note names, for want of art of its own; `null` for none. */
export const wornToken = (draft: Drawn & Recorded, statblock: DraftStatblock): DraftToken | null => (statblock.art ? null : lookedUp(draft).drawn.get(statblock.id) ?? null);

/** The picture the statblock's note is to name, where it lies now; `null` for none, or one not made yet. */
export function namedPicture(draft: Drawn & Recorded, statblock: DraftStatblock): string | null {
  const { art } = statblock;
  const worn = wornToken(draft, statblock);
  if (!worn && !art) return null;
  const made = lookedUp(draft).pictures.get(fileKey(worn ? { kind: 'token', id: worn.id } : { kind: 'art', id: statblock.id }));
  // What was made of other art before is none of a picture of the vault, which the note names where it is.
  return art?.kind === 'vault' && made?.made !== vaultKey(art.path) ? art.path : made?.path ?? null;
}

const made = new WeakMap<object, { readonly from: string; readonly asked: string }>();

/** `what` as a fingerprint, worked out once for `item` as long as `from`, what it depends on beside the item, is the same. */
function fingerprint(item: object, from: string, what: () => unknown): string {
  const known = made.get(item);
  if (known?.from === from) return known.asked;
  const asked = textFingerprint(canonical(what()));
  made.set(item, { from, asked });
  return asked;
}

/**
 * What an import makes of a statblock: its values, its art or the token its note names instead, its template, and where
 * that picture lies: one made anew, or moved in the vault, has its note written again.
 */
function askedOfStatblock(draft: Pick<BookDraft, 'templateId'> & Drawn & Recorded, statblock: DraftStatblock): string {
  const worn = wornToken(draft, statblock);
  const token = worn && [worn.id, cropKey(worn.crop), worn.again === true];
  const picture = namedPicture(draft, statblock);
  return fingerprint(statblock, `${draft.templateId ?? ''}|${token?.join('|') ?? ''}|${picture ?? ''}`, () => [statblock.fields, statblock.art ?? token, statblock.templateId ?? draft.templateId, picture]);
}

const askedOfToken = (token: DraftToken): string => fingerprint(token, '', () => [token.name.trim(), token.crop]);

export function statblockStatus(draft: Told, statblock: DraftStatblock): ImportStatus | null {
  const taken = draft.imported[itemKey('statblock', statblock.id)];
  if (statblock.included && !isBlank(statblock) && (statblock.again === true || taken?.asked !== askedOfStatblock(draft, statblock))) return 'waiting';
  return taken ? 'imported' : null;
}

export function tokenStatus({ imported }: Pick<BookDraft, 'imported'>, token: DraftToken): ImportStatus {
  return token.again !== true && imported[itemKey('token', token.id)]?.asked === askedOfToken(token) ? 'imported' : 'waiting';
}

/** An item as the list shows it, a statblock with the token it wears; `at`: when it was imported, `null` where that was not written down. */
export type ListedItem = { readonly at: number | null } & (
  /** `held`: the user changed it since it was imported, and took that off the list. */
  | { readonly kind: 'statblock'; readonly statblock: DraftStatblock; readonly worn: DraftToken | null; readonly held: boolean }
  | { readonly kind: 'token'; readonly token: DraftToken }
);

export interface ImportList {
  /** What waits: the statblocks in the order of the book, then the tokens in that of their pages. */
  readonly statblocks: readonly DraftStatblock[];
  readonly tokens: readonly DraftToken[];
  /** The same as rows: a token a waiting statblock wears shows on that statblock's. */
  readonly waiting: readonly ListedItem[];
  /** What was imported, the last first, that of one import in the order of the book. */
  readonly done: readonly ListedItem[];
}

const lists = new WeakMap<BookDraft, ImportList>();
const pageOf = (item: ListedItem): number => (item.kind === 'statblock' ? item.statblock.page : item.token.crop.page);
const wornBy = (items: readonly ListedItem[]): ReadonlySet<DraftToken | null> => new Set(items.map((item) => (item.kind === 'statblock' ? item.worn : null)));

export function importList(draft: BookDraft): ImportList {
  const known = lists.get(draft);
  if (known) return known;
  const at = (kind: ItemKind, id: string): number | null => draft.imported[itemKey(kind, id)]?.at ?? null;
  const ofStatblock = (statblock: DraftStatblock): ListedItem => ({ kind: 'statblock', statblock, worn: wornToken(draft, statblock), held: draft.imported[itemKey('statblock', statblock.id)]?.asked !== askedOfStatblock(draft, statblock), at: at('statblock', statblock.id) });
  const ofToken = (token: DraftToken): ListedItem => ({ kind: 'token', token, at: at('token', token.id) });
  const statblocks = draft.statblocks.filter((statblock) => statblockStatus(draft, statblock) === 'waiting');
  const byPage = draft.tokens.toSorted((a, b) => a.crop.page - b.crop.page);
  const tokens = byPage.filter((token) => tokenStatus(draft, token) === 'waiting');
  const waiting = statblocks.map(ofStatblock);
  const imported = draft.statblocks.filter((statblock) => statblockStatus(draft, statblock) === 'imported').map(ofStatblock);
  const onWaiting = wornBy(waiting);
  const shown = new Set([...onWaiting, ...wornBy(imported)]);
  const done = [...imported, ...byPage.filter((token) => tokenStatus(draft, token) === 'imported' && !shown.has(token)).map(ofToken)];
  const list: ImportList = {
    statblocks,
    tokens,
    waiting: [...waiting, ...tokens.filter((token) => !onWaiting.has(token)).map(ofToken)],
    done: done.toSorted((a, b) => (b.at ?? 0) - (a.at ?? 0) || pageOf(a) - pageOf(b)),
  };
  lists.set(draft, list);
  return list;
}

/** What an import of `scope` takes. */
export function waitingFor(draft: BookDraft, scope: SaveScope): Pick<ImportList, 'statblocks' | 'tokens'> {
  const { statblocks, tokens } = importList(draft);
  return { statblocks: scope === 'tokens' ? [] : statblocks, tokens };
}

/** The list with `finished` no longer asked for again; the same list where none was. */
export function askedNoMore<Item extends { readonly id: string; readonly again?: true }>(items: readonly Item[], finished: readonly string[]): readonly Item[] {
  const ids = new Set(finished);
  if (!items.some((item) => item.again && ids.has(item.id))) return items;
  return items.map((item) => {
    if (!item.again || !ids.has(item.id)) return item;
    const { again: _again, ...rest } = item;
    return rest as Item;
  });
}

/** The draft after an import of `from`, however it ended: what it finished by `at` is imported as `from` asked for it, and what it only began waits. */
export function withImported(draft: BookDraft, from: BookDraft, finished: FinishedItems, at: number): BookDraft {
  const { begun = [] } = finished;
  // Of the tokens a note names, those that waited for nothing keep their day.
  const waited = new Set(finished.tokens.filter((id) => from.tokens.some((token) => token.id === id && tokenStatus(from, token) === 'waiting')));
  const statblocks = new Set(finished.statblocks);
  if (statblocks.size + waited.size + begun.length === 0) return draft;
  // Asked for again no more, or a token a statblock wears would count as changed since.
  const settled: BookDraft = { ...from, statblocks: askedNoMore(from.statblocks, finished.statblocks), tokens: askedNoMore(from.tokens, finished.tokens) };
  const there = { ...settled, saved: draft.saved, library: draft.library };
  return {
    ...draft,
    statblocks: askedNoMore(draft.statblocks, finished.statblocks),
    tokens: askedNoMore(draft.tokens, finished.tokens),
    imported: {
      ...draft.imported,
      ...Object.fromEntries(begun.map((id) => [itemKey('statblock', id), { at, asked: '' }])),
      ...Object.fromEntries(settled.statblocks.filter(({ id }) => statblocks.has(id)).map((statblock) => [itemKey('statblock', statblock.id), { at, asked: askedOfStatblock(there, statblock) }])),
      ...Object.fromEntries(settled.tokens.filter(({ id }) => waited.has(id)).map((token) => [itemKey('token', token.id), { at, asked: askedOfToken(token) }])),
    },
  };
}

/** The draft without what it remembers of items neither it nor an import's records hold any more: what is framed in the same place next is another creature. */
export function forgettingGone(draft: BookDraft): BookDraft {
  const known = new Set([
    ...draft.statblocks.map(({ id }) => itemKey('statblock', id)), ...draft.tokens.map(({ id }) => itemKey('token', id)),
    ...[...draft.saved, ...draft.library].flatMap(({ of }) => (of.kind === 'template' ? [] : [itemKey(of.kind === 'token' ? 'token' : 'statblock', of.id)])),
  ]);
  const kept = Object.entries(draft.imported).filter(([key]) => known.has(key));
  return kept.length === Object.keys(draft.imported).length ? draft : { ...draft, imported: Object.fromEntries(kept) };
}

/** `after`, changed as the vault has it: what was imported in `before` still is, as the vault holds that change already. */
export function keepingImported(before: BookDraft, after: BookDraft): BookDraft {
  if (before === after) return after;
  const was = new Map(before.statblocks.map((statblock) => [statblock.id, statblock]));
  const kept = after.statblocks.flatMap((statblock) => {
    const [old, key] = [was.get(statblock.id), itemKey('statblock', statblock.id)];
    const taken = before.imported[key];
    return old && old !== statblock && taken?.asked === askedOfStatblock(before, old) ? [[key, { ...taken, asked: askedOfStatblock(after, statblock) }] as const] : [];
  });
  return kept.length === 0 ? after : { ...after, imported: { ...after.imported, ...Object.fromEntries(kept) } };
}
