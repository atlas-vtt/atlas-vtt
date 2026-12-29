import { EMPTY_RECT, unionAll, type Rect } from '../../../src/geometry/rect';
import type { DraftArt, DraftStatblock } from '../../../src/scanJob/book/bookDraft';
import { boxesOf } from '../../../src/scanJob/book/ground';
import { offersOf } from '../../../src/scanJob/book/offers';
import { worked } from '../../../src/scanJob/book/ownWork';
import { correctionFor, labelIn, markedOn, markOver, wordsInside } from '../../../src/ui/scan/book/markWords';
import { firstLine, pointedWords, type PageWord } from '../../../src/ui/scan/book/pointWords';
import { seeded } from '../../teach/rule/seeded';
import { notesIn, templatesIn, type WalkWorld } from './walkWorld';

/** What a user may do next in a walk, in whatever order, each by a few numbers from 0 to 1 that say to what and how. */

type Numbers = readonly [number, number, number, number, number];
/** The statblock the act was about, by its id; `null` for none of those there. */
type Act = (world: WalkWorld, by: Numbers) => string | null | Promise<string | null>;

const pick = <T>(all: readonly T[], by: number): T | undefined => all[Math.floor(by * all.length)];
const any = (world: WalkWorld, by: number): DraftStatblock | undefined => pick(world.draft().statblocks, by);
/** The area a drag over the words covers. */
const aroundOf = (words: readonly PageWord[]): Rect => unionAll(words.map(({ rect }) => rect)) ?? EMPTY_RECT;
const between = (by: number, least: number, most: number): number => Math.round(least + by * (most - least));

/** The user draws a box, the first line in it known as the screen knows it. */
function box(world: WalkWorld, page: number, rect: Rect): string | null {
  return world.extraction().frames.box({ page, rect }, firstLine(world.book.words[page] ?? [], rect));
}

/** Two statblocks of one page, one under the other or side by side. */
function pairs(world: WalkWorld, across: boolean): readonly [WalkWorld['book']['drawn'][number], WalkWorld['book']['drawn'][number]][] {
  const { drawn } = world.book;
  return drawn.flatMap((a, at) => drawn.slice(at + 1).flatMap((b) => (a.page === b.page && Math.abs(a.box[0] - b.box[0]) < 20 !== across ? [[a, b] as [typeof a, typeof b]] : [])));
}

const onStatblock = (run: (world: WalkWorld, statblock: DraftStatblock, by: Numbers) => void): Act => (world, by) => {
  const statblock = any(world, by[0]);
  if (statblock) run(world, statblock, by);
  return statblock?.id ?? null;
};

/** Half of the boxes are drawn with care, the rest up to 25 points off on every side. */
function boxesOne(world: WalkWorld, [a, b, ...sides]: Numbers): string | null {
  const drawn = pick(world.book.drawn, a);
  const off = b < 0.5 ? [-3, -3, 3, 3] : [...sides, (b - 0.5) * 2].map((by) => between(by, -25, 25));
  if (!drawn) return null;
  const [x0, y0, x1, y1] = drawn.box.map((side, at) => side + (off[at] ?? 0)) as unknown as Rect;
  // A drag has its corners in order, however far its ends slip past each other.
  return box(world, drawn.page, [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
}

/** What the user does to the draft, each one step back in the history. */
export const DONE = {
  boxes: boxesOne,
  boxesTwo: (world, [a, b]) => {
    const pair = pick(pairs(world, b < 0.4), a);
    if (!pair) return null;
    const [one, other] = pair;
    return box(world, one.page, [Math.min(one.box[0], other.box[0]) - 2, Math.min(one.box[1], other.box[1]) - 2, Math.max(one.box[2], other.box[2]) + 2, Math.max(one.box[3], other.box[3]) + 2]);
  },
  boxesOverWork: (world, [a, b]) => {
    const draft = world.draft();
    const statblock = pick(draft.statblocks.filter((each) => worked(each, draft)), a);
    if (!statblock) return null;
    const [x0, y0, x1, y1] = statblock.rect;
    const over: readonly Rect[] = [[x0, Math.max(0, y0 - 70), x1, y1], [x0 - 2, y0 - 2, x1 + 5, y1 + 10], [x0, y0 + 0.4 * (y1 - y0), x1, y1 + 20]];
    return box(world, statblock.page, pick(over, b) ?? statblock.rect);
  },
  adjusts: onStatblock((world, { id, rect: [x0, y0, x1, y1] }, [, b, c]) => {
    const by = between(c, -40, 120);
    const moved: readonly Rect[] = [[x0, Math.max(0, Math.min(y1 - 20, y0 - by)), x1, y1], [x0, y0, x1, Math.max(y0 + 20, y1 + by)], [Math.max(0, Math.min(x1 - 20, x0 - by)), y0, x1, y1], [x0, y0, Math.max(x0 + 20, x1 + by), y1]];
    world.extraction().frames.adjust(id, 0, pick(moved, b) ?? [x0, y0, x1, y1]);
  }),
  addsPart: onStatblock((world, { id }, [, b]) => {
    const { page, box: [x0, y0, x1, y1] } = pick(world.book.drawn, b) ?? world.book.drawn[0]!;
    world.extraction().frames.addPart(id, { page, rect: [x0, y0, x1, Math.min(y1, y0 + 40)] });
  }),
  takesOffer: (world, [a, b]) => {
    const { statblocks } = world.draft();
    const [statblock, offer] = pick(statblocks.flatMap((each) => offersOf(each, statblocks).map((place) => [each, place] as const)), a) ?? [];
    if (statblock && offer) world.extraction().frames.takeOffer(statblock.id, offer);
    else if (b < 0.8) return boxesOne(world, [a, 0.1, 0, 0, 0]);
    return statblock?.id ?? null;
  },
  removesPart: (world, [a]) => {
    const statblock = pick(world.draft().statblocks.filter((each) => boxesOf(each).parts.length > 1), a);
    if (statblock) world.extraction().frames.removePart(statblock.id, boxesOf(statblock).parts.length - 1);
    return statblock?.id ?? null;
  },
  removes: onStatblock((world, { id }) => world.extraction().frames.remove(id)),
  editsSheet: onStatblock((world, statblock, [, b, c]) => {
    const key = pick(Object.keys(statblock.fields).filter((each) => !['hp', 'ac', 'initiative'].includes(each)), b);
    if (key !== undefined) world.actions().edited(statblock, { ...statblock.fields, [key]: `Edited ${between(c, 1, 99)}` });
  }),
  typesNumber: onStatblock((world, statblock, [, b, c]) => world.actions().typed(statblock, pick(['hp', 'ac', 'initiative'], b) ?? 'hp', `${between(c, 1, 99)}`)),
  emptiesNumber: onStatblock((world, statblock, [, b]) => world.actions().empty(statblock, pick(['hp', 'ac', 'initiative'], b) ?? 'hp')),
  marksWords: onStatblock((world, statblock, [, b, c, d]) => {
    const words = world.book.words[statblock.page] ?? [];
    const inside = wordsInside(words, statblock.page, statblock);
    const line = pick([...Map.groupBy(inside, (word) => word.line).values()], b);
    if (!line) return;
    const mark = markOver(words, statblock.page, statblock, aroundOf(line));
    if (!mark) return;
    const labelled = labelIn(markedOn(words, mark), inside, null);
    const printed = labelled.label.map(({ text }) => text).join(' ').replace(/\s*:$/, '');
    world.actions().said(statblock, correctionFor(pick(['name', 'value', 'entry', 'joined'] as const, c) ?? 'name', mark, labelled, d < 0.4 || printed === '' ? `Custom ${between(d, 0, 9)}` : printed));
  }),
  marksAsPrinted: onStatblock((world, statblock, [, b, c]) => {
    const words = world.book.words[statblock.page] ?? [];
    const lines = [...Map.groupBy(wordsInside(words, statblock.page, statblock), (word) => word.line).values()];
    const from = Math.floor(b * lines.length);
    const mark = lines.length > 0 && markOver(words, statblock.page, statblock, aroundOf(lines.slice(from, from + 1 + Math.floor(c * 4)).flat()));
    if (mark) world.actions().said(statblock, { kind: 'printed', at: { page: mark.page, rects: mark.rects } });
  }),
  labelsNumber: onStatblock((world, statblock, [, b, c]) => {
    const words = world.book.words[statblock.page] ?? [];
    const inside = wordsInside(words, statblock.page, statblock);
    const number = pick(inside.filter(({ text }) => /^[+-]?\d+$/.test(text)), b);
    const mark = number && markOver(words, statblock.page, statblock, number.rect);
    if (mark) world.actions().said(statblock, correctionFor('value', mark, labelIn(markedOn(words, mark), inside, null), pick(['Hit Points', 'Armor', 'Initiative', 'Grit', 'Guard'], c) ?? 'Grit'));
  }),
  readsAnew: (world, [a]) => {
    const statblock = pick(world.draft().statblocks.filter(({ otherwise }) => otherwise), a);
    if (statblock) world.extraction().teacher?.readAnew(statblock.id);
    return statblock?.id ?? null;
  },
  pointsAtNumber: onStatblock((world, statblock, [, b, c]) => {
    const words = world.book.words[statblock.page] ?? [];
    const number = pick(wordsInside(words, statblock.page, statblock).filter(({ text }) => /\d/.test(text)), c);
    if (number) world.actions().pointed(statblock, pick(['hp', 'ac', 'initiative'], b) ?? 'hp', pointedWords(words, statblock.page, number.rect));
  }),
  saysNone: onStatblock((world, statblock, [, b]) => world.actions().said(statblock, { kind: 'role', role: pick(['hit-points', 'armour', 'initiative'] as const, b) ?? 'armour', at: null })),
  ticks: onStatblock((world, { id }) => world.extraction().book.edit({ type: 'toggle', id })),
  ticksAll: (world, [a]) => {
    world.extraction().book.edit({ type: 'tickAll', included: a < 0.5 });
    return null;
  },
  setsArt: onStatblock((world, { id, page }, [, b]) => {
    const arts: readonly (DraftArt | null)[] = [{ kind: 'crop', crop: { page, rect: [10, 10, 60, 60] } }, { kind: 'crop', crop: { page, rect: [80, 10, 140, 70] } }, null];
    world.extraction().book.edit({ type: 'setArt', id, art: pick(arts, b) ?? null });
  }),
  changesToken: (world, [a, b, c]) => {
    const { book } = world.extraction();
    const token = pick(world.draft().tokens, a);
    if (!token || b < 0.4) book.edit({ type: 'addToken', name: `Token ${between(c, 1, 99)}`, crop: { page: 0, rect: [10, 10, 50, 50] } });
    else if (b < 0.6) book.edit({ type: 'renameToken', id: token.id, name: `Renamed ${between(c, 1, 99)}` });
    else if (b < 0.8) book.edit({ type: 'moveToken', id: token.id, rect: [20, 20, between(c, 60, 90), 70] });
    else book.edit({ type: 'removeToken', id: token.id });
    return null;
  },
  takesWordBack: (world, [a]) => {
    const { teacher, history } = world.extraction();
    const correction = pick(teacher?.taught?.corrections ?? [], a);
    if (correction && !history.endsWith(correction)) void teacher?.uncorrect(correction);
    return null;
  },
} as const satisfies Record<string, Act>;

/** What happens beside: steps back and forward, imports, the vault, the worker, the book closed and opened. */
export const BESIDE = {
  undoes: (world) => {
    world.extraction().history.undo();
    return null;
  },
  redoes: (world) => {
    world.extraction().history.redo();
    return null;
  },
  imports: async (world, [a]) => {
    const { book, store } = world.extraction();
    await world.release();
    await book.save();
    if (store.getState().saving.kind === 'asking') {
      await book.answer(pick(['replace', 'keepBoth', 'skip', 'cancel'] as const, a) ?? 'cancel');
    }
    if (store.getState().step === 'saved') book.reopen();
    return null;
  },
  importsTwice: async (world, by) => {
    const { store, book } = world.extraction();
    const { lastImport } = store.getState();
    await BESIDE.imports(world, [0, by[1], by[2], by[3], by[4]]);
    const before = notesIn(world.files());
    if (store.getState().saving.kind !== 'idle' || store.getState().lastImport === lastImport) return null;
    await book.save();
    if (store.getState().saving.kind === 'asking') throw new Error('An import right after another asks about the notes of that one.');
    if (store.getState().step === 'saved') book.reopen();
    if (notesIn(world.files()).join() !== before.join()) throw new Error('An import right after another makes other notes.');
    return null;
  },
  undoesImport: async (world) => {
    const { book, store } = world.extraction();
    if (store.getState().lastImport) await book.undo();
    return null;
  },
  deletesFile: (world, [a, b]) => {
    const files = world.files();
    files.delete(pick(b < 0.7 ? notesIn(files) : templatesIn(files), a) ?? '');
    return null;
  },
  movesNote: (world, [a, b]) => {
    const files = world.files();
    const from = pick(notesIn(files), a);
    const to = `Bestiary/Moved ${between(b, 1, 99)}.md`;
    if (!from || files.has(to)) return null;
    files.set(to, files.get(from) ?? '');
    files.delete(from);
    world.extraction().book.edit({ type: 'moved', from, to });
    return null;
  },
  editsNote: async (world, [a, b]) => {
    const files = world.files();
    const path = pick(notesIn(files), a);
    if (path) files.set(path, (files.get(path) ?? '').replace(/\nspeed:.*\n/, `\nspeed: ${between(b, 1, 99)} ft.\n`));
    await world.extraction().book.readVault();
    return null;
  },
  editsTemplate: (world, [a]) => {
    const files = world.files();
    const path = pick(templatesIn(files), a);
    if (path) files.set(path, JSON.stringify({ ...JSON.parse(files.get(path) ?? '{}') as object, description: 'Mine' }));
    return null;
  },
  holdsWorker: (world) => {
    world.hold();
    return null;
  },
  letsWorkerGo: async (world) => {
    await world.release();
    return null;
  },
  failsWorker: (world, [a]) => {
    world.fail(true, a < 0.6);
    return null;
  },
  /** Atlas makes no token the next time it is asked for one of this name. */
  failsToken: (world, [a]) => {
    const name = any(world, a)?.fields.name;
    if (typeof name === 'string') world.tokens.refuse.add(name);
    return null;
  },
} as const satisfies Record<string, Act>;

export type Kind = keyof typeof DONE | keyof typeof BESIDE | 'reopens';
/** What is done, by which numbers, and to which of the books that are open. */
export type Step = readonly [kind: Kind, ...by: Numbers, book: number];

export const isDone = (kind: Kind): kind is keyof typeof DONE => kind in DONE;

/** How often each is done, out of all. */
const WEIGHTS: Readonly<Record<Kind, number>> = {
  boxes: 14, boxesTwo: 5, boxesOverWork: 6, adjusts: 6, addsPart: 4, takesOffer: 5, removesPart: 2, removes: 6, editsSheet: 6, typesNumber: 5, emptiesNumber: 2, marksWords: 7, marksAsPrinted: 7, labelsNumber: 4, readsAnew: 3, pointsAtNumber: 6, saysNone: 2, ticks: 4, ticksAll: 3, setsArt: 4, changesToken: 3, takesWordBack: 2,
  undoes: 5, redoes: 3, imports: 5, importsTwice: 1, undoesImport: 2, deletesFile: 2, movesNote: 2, editsNote: 2, editsTemplate: 1, holdsWorker: 2, letsWorkerGo: 2, failsWorker: 3, failsToken: 1, reopens: 2,
};

/** A walk of `length` steps, the same for the same `seed`. */
export function walkOf(seed: number, length: number): Step[] {
  const next = seeded(seed);
  const kinds = Object.entries(WEIGHTS).flatMap(([kind, weight]) => Array.from({ length: weight }, () => kind as Kind));
  const by = (): number => Math.round(next() * 1000) / 1000 % 1;
  return Array.from({ length }, (): Step => [pick(kinds, next()) ?? 'boxes', by(), by(), by(), by(), by(), by()]);
}
