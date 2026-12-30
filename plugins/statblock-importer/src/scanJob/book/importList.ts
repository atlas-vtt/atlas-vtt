import { textFingerprint } from '../fingerprint';
import { cropKey, fileKey, isBlank, type BookDraft, type DraftStatblock, type DraftToken, type Imported, type SaveScope } from './bookDraft';

/**
 * What the next import takes and what earlier ones took. A book is worked through a few creatures at a time, over days:
 * each ticked statblock and each token drawn waits until an import took it as it stands, and waits again once the user
 * changes it. It is told from what the import was asked for (`Imported`), so a tick is never taken away, and what was
 * imported and left alone is neither counted nor written again. Pure.
 */

export type ItemKind = 'statblock' | 'token';
/** `waiting`: the next import takes it; `imported`: an import took it as it stands, or the user holds a change of it back. */
export type ImportStatus = 'waiting' | 'imported';

export const itemKey = (kind: ItemKind, id: string): string => `${kind}:${id}`;

const askedOf = new WeakMap<DraftStatblock | DraftToken, { readonly book: string | null; readonly asked: string }>();

/** What an import makes of the item, as a fingerprint; `book`, the book's own template, names the note's where the statblock names none. */
function asked(item: DraftStatblock | DraftToken, book: string | null): string {
  const known = askedOf.get(item);
  if (known?.book === book) return known.asked;
  const made = 'fields' in item ? [item.fields, item.art, item.templateId ?? book] : [item.name.trim(), item.crop];
  const text = textFingerprint(JSON.stringify(made));
  askedOf.set(item, { book, asked: text });
  return text;
}

type Listed = Pick<BookDraft, 'imported' | 'templateId'>;

export function statblockStatus({ imported, templateId }: Listed, statblock: DraftStatblock): ImportStatus | null {
  const taken = imported[itemKey('statblock', statblock.id)];
  if (statblock.included && !isBlank(statblock) && taken?.asked !== asked(statblock, templateId)) return 'waiting';
  return taken ? 'imported' : null;
}

export function tokenStatus({ imported }: Pick<BookDraft, 'imported'>, token: DraftToken): ImportStatus {
  return imported[itemKey('token', token.id)]?.asked === asked(token, null) ? 'imported' : 'waiting';
}

/** An item an import took, with when it did; `null` for one taken before that was written down. */
export type DoneItem = { readonly at: number | null } & ({ readonly kind: 'statblock'; readonly statblock: DraftStatblock } | { readonly kind: 'token'; readonly token: DraftToken });

export interface ImportList {
  /** In the order of the book. */
  readonly statblocks: readonly DraftStatblock[];
  readonly tokens: readonly DraftToken[];
  /** The last imported first, those of one import in the order of the book. */
  readonly done: readonly DoneItem[];
}

const lists = new WeakMap<BookDraft, ImportList>();
const pageOf = (item: DoneItem): number => (item.kind === 'statblock' ? item.statblock.page : item.token.crop.page);

export function importList(draft: BookDraft): ImportList {
  const known = lists.get(draft);
  if (known) return known;
  const at = (kind: ItemKind, id: string): number | null => draft.imported[itemKey(kind, id)]?.at ?? null;
  const done: DoneItem[] = [
    ...draft.statblocks.flatMap((statblock): DoneItem[] => (statblockStatus(draft, statblock) === 'imported' ? [{ kind: 'statblock', statblock, at: at('statblock', statblock.id) }] : [])),
    ...draft.tokens.flatMap((token): DoneItem[] => (tokenStatus(draft, token) === 'imported' ? [{ kind: 'token', token, at: at('token', token.id) }] : [])),
  ];
  const list: ImportList = {
    statblocks: draft.statblocks.filter((statblock) => statblockStatus(draft, statblock) === 'waiting'),
    tokens: draft.tokens.filter((token) => tokenStatus(draft, token) === 'waiting').toSorted((a, b) => a.crop.page - b.crop.page),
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

/**
 * The draft after an import of `from` ended at `at`: what it asked for and what was made of it is imported; what the
 * user left out of it still waits. Of what is no longer in the book nothing is remembered, as the import's records drop
 * it too (`withoutGone`): the same place framed again is a new creature's.
 */
export function withImported(draft: BookDraft, from: BookDraft, at: number): BookDraft {
  const { statblocks, tokens } = waitingFor(from, from.saveScope);
  const notes = new Set(draft.saved.flatMap((file) => (file.of.kind === 'note' ? [file.of.id] : [])));
  const pictures = new Map([...draft.saved.map((file) => [fileKey(file.of), file.made] as const), ...draft.library.map((token) => [fileKey(token.of), token.made.art] as const)]);
  const there = new Set([...from.statblocks.map(({ id }) => itemKey('statblock', id)), ...from.tokens.map(({ id }) => itemKey('token', id))]);
  const imported: Record<string, Imported[string]> = Object.fromEntries(Object.entries(draft.imported).filter(([key]) => there.has(key)));
  for (const statblock of statblocks) if (notes.has(statblock.id)) imported[itemKey('statblock', statblock.id)] = { at, asked: asked(statblock, from.templateId) };
  for (const token of tokens) if (pictures.get(fileKey({ kind: 'token', id: token.id })) === cropKey(token.crop)) imported[itemKey('token', token.id)] = { at, asked: asked(token, null) };
  return { ...draft, imported };
}

/** The item waits for the next import though it was imported as it stands: its note or token may be gone. */
export function withAgain(draft: BookDraft, kind: ItemKind, id: string): BookDraft {
  const key = itemKey(kind, id);
  const taken = draft.imported[key];
  return taken ? { ...draft, imported: { ...draft.imported, [key]: { ...taken, asked: '' } } } : draft;
}

/** `after`, changed as the vault has it: what was imported in `before` still is, as the vault holds that change already. */
export function keepingImported(before: BookDraft, after: BookDraft): BookDraft {
  if (before === after) return after;
  const was = new Map(before.statblocks.map((statblock) => [statblock.id, statblock]));
  const imported: Record<string, Imported[string]> = { ...after.imported };
  let kept = false;
  for (const statblock of after.statblocks) {
    const old = was.get(statblock.id);
    const key = itemKey('statblock', statblock.id);
    const taken = before.imported[key];
    if (!old || old === statblock || !taken || taken.asked !== asked(old, before.templateId)) continue;
    imported[key] = { ...taken, asked: asked(statblock, after.templateId) };
    kept = true;
  }
  return kept ? { ...after, imported } : after;
}

/** The items a draft written before this was kept records as made: taken for imported as they stand, but a token drawn or framed otherwise since. */
export function importedBefore(draft: Omit<BookDraft, 'imported'>): Imported {
  const of = new Set([...draft.saved, ...draft.library].map((each) => fileKey(each.of)));
  const pictures = new Map([...draft.saved.map((file) => [fileKey(file.of), file.made] as const), ...draft.library.map((token) => [fileKey(token.of), token.made.art] as const)]);
  const names = new Map(draft.library.map((token) => [fileKey(token.of), token.made.name]));
  return Object.fromEntries([
    ...draft.statblocks.filter(({ id }) => of.has(fileKey({ kind: 'note', id }))).map((statblock) => [itemKey('statblock', statblock.id), { at: null, asked: asked(statblock, draft.templateId) }] as const),
    ...draft.tokens.filter((token) => {
      const key = fileKey({ kind: 'token', id: token.id });
      return pictures.get(key) === cropKey(token.crop) && (names.get(key) ?? token.name.trim()) === token.name.trim();
    }).map((token) => [itemKey('token', token.id), { at: null, asked: asked(token, null) }] as const),
  ]);
}
