import { describe, expect, it } from 'vitest';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import type { Rect } from '../../src/geometry/rect';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import type { ReadingProfile } from '../../src/profiles/profileTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { doubtMarks, shownDoubts } from '../../src/scanJob/book/doubts';
import { detailDoubt } from '../../src/scanJob/doubtKind';
import { doubtText } from '../../src/scanJob/doubt';
import { regionOf } from '../../src/scanJob/fieldRegions';
import type { ReaderProgress, ReadInto } from '../../src/scanJob/reading/statblockReader';
import { ofBookTemplate, type ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { keyCounts, rankTemplates } from '../../src/scanJob/templateFit';
import { createTextReader } from '../../src/scanJob/text/textReader';
import type { ReaderPages } from '../../src/scanJob/reading/statblockReader';
import { WorkerTaskError } from '../../src/worker/protocol';
import { bookPdf } from './scanFixtures';
import { FIVE_E_PROFILE, fiveEBook, layoutDBook, proseBook, textPages } from './textBooks';

const TEMPLATES = templatesFrom([]);

function readerWith(profiles: readonly ReadingProfile[] = BUILT_IN_PROFILES): ReturnType<typeof createTextReader> {
  return createTextReader({ templates: () => Promise.resolve(TEMPLATES), profiles: () => Promise.resolve(profiles) });
}

function progress(checkpoints: unknown[] = []): ReaderProgress {
  return { onPage: () => undefined, onFound: () => undefined, onPageDone: (checkpoint) => checkpoints.push(checkpoint) };
}

const hp = (statblock: ReadStatblock): unknown => statblock.fields.hp;

type Call = ReaderPages['worker']['call'];

/** `pages` whose worker fails the first readings, each with the error `fails` gives it, after a step at page 1; the skips each reading was asked for land in `skips`. */
function failingFirst(pages: ReaderPages, fails: readonly WorkerTaskError[], skips: (readonly number[])[]): ReaderPages {
  let calls = 0;
  const call = ((request: Parameters<Call>[0], options: Parameters<Call>[1]) => {
    if (request.method === 'read-text') skips.push([...request.skip]);
    const failure = fails[calls++];
    if (!failure) return pages.worker.call(request, options);
    options?.onProgress?.({ pass: 'summary', page: 1 });
    return Promise.reject(failure);
  }) as Call;
  return { ...pages, worker: { ...pages.worker, call } as ReaderPages['worker'] };
}

const within = ([x0, y0, x1, y1]: Rect, [left, top, right, bottom]: Rect): boolean => x0 >= left && y0 >= top && x1 <= right && y1 <= bottom;

describe('the text reader', () => {
  it('reads a book in a layout a shipped profile knows by its text, each statblock boxed where it was printed, keyed for the template that reads it, and says so', async () => {
    const { bytes, drawn } = await layoutDBook();
    const { pages } = await textPages(bytes);
    const outcome = await readerWith().read(pages, new AbortController().signal, progress(), null);
    if (!outcome) throw new Error('No layout was known.');
    expect([outcome.reader, outcome.template, outcome.complete]).toEqual([{ reader: 'text', version: 2 }, 'builtin:cairn-creature', true]);
    expect(outcome.statblocks.map((statblock) => statblock.fields.name)).toEqual(drawn.map((statblock) => statblock.name));
    expect(outcome.statblocks.map(hp)).toEqual(drawn.map((_, at) => 4 + at));
    for (const [at, statblock] of outcome.statblocks.entries()) {
      const printed = drawn[at];
      expect(statblock.page).toBe(printed?.page);
      statblock.rect.forEach((side, index) => expect(Math.abs(side - (printed?.box[index] ?? 0))).toBeLessThan(6));
    }
    expect(outcome.statblocks.filter((statblock) => statblock.templateId !== undefined)).toEqual([]);
    expect(rankTemplates(keyCounts(ofBookTemplate(outcome.statblocks)), TEMPLATES, outcome.template)[0]).toMatchObject({ templateId: 'builtin:cairn-creature', share: 1 });
  });

  it('reads a fifth-edition book where a profile knows its layout, and by the rules alone where none does', async () => {
    const { bytes, drawn } = await fiveEBook();
    const read = await readerWith([...BUILT_IN_PROFILES, FIVE_E_PROFILE]).read((await textPages(bytes)).pages, new AbortController().signal, progress(), null);
    expect(read?.template).toEqual(expect.any(String));
    expect(read?.statblocks.map((statblock) => statblock.fields.name)).toEqual(drawn.map((statblock) => statblock.name));
    expect(read?.statblocks.map(hp)).toEqual(drawn.map((_, at) => 7 + at));
    const rules = await readerWith().read((await textPages(bytes)).pages, new AbortController().signal, progress(), null);
    expect([rules?.reader, rules?.complete]).toEqual([{ reader: 'text', version: 2 }, true]);
    expect(rules?.statblocks.map((statblock) => statblock.fields.name)).toEqual(drawn.map((statblock) => statblock.name));
    expect(rules?.statblocks.map(hp)).toEqual(drawn.map((_, at) => 7 + at));
  });

  it('reads every statblock into the template chosen for the book alone, into the best of several, and ranks every template where those are gone', async () => {
    const { bytes } = await fiveEBook();
    const read = async (only: ReadInto): Promise<{ template: string | null; keys: string[]; others: number; count: number }> => {
      const outcome = await readerWith().read((await textPages(bytes)).pages, new AbortController().signal, progress(), only);
      const statblocks = outcome?.statblocks ?? [];
      return { template: outcome?.template ?? null, keys: Object.keys(statblocks[0]?.fields ?? {}), others: statblocks.filter((statblock) => statblock.templateId !== undefined).length, count: statblocks.length };
    };
    const ranked = await read(null);
    expect(ranked).toMatchObject({ template: 'builtin:5e-2014-monster', others: 0, count: 20 });
    const chosen = await read(['builtin:cairn-creature']);
    expect(chosen).toMatchObject({ template: 'builtin:cairn-creature', others: 0, count: 20 });
    expect(chosen.keys).toEqual(expect.arrayContaining(['name', 'armor', 'hp']));
    expect(chosen.keys).not.toContain('ac');
    expect(await read(['builtin:cairn-creature', 'builtin:5e-2014-monster'])).toEqual(ranked);
    expect(await read(['a-template-since-deleted-x1y2z3'])).toEqual(ranked);
  });

  it('reads nothing of a book in whose text the rules find no statblock', async () => {
    const { bytes } = await proseBook();
    expect(await readerWith().read((await textPages(bytes)).pages, new AbortController().signal, progress(), null)).toBeNull();
  });

  it('keeps where on its page each value was read, inside the statblock\'s box', async () => {
    const { bytes } = await layoutDBook();
    const outcome = await readerWith().read((await textPages(bytes)).pages, new AbortController().signal, progress(), null);
    for (const statblock of outcome?.statblocks ?? []) {
      for (const key of ['name', 'hp']) {
        const region = regionOf(statblock, key);
        expect(region, `${String(statblock.fields.name)} ${key}`).not.toBeNull();
        for (const rect of region ?? []) expect(within(rect, statblock.rect), `${String(statblock.fields.name)} ${key}`).toBe(true);
      }
    }
  });

  it('puts each doubt on the value it is about, where a book\'s draft marks it', async () => {
    const { bytes } = await fiveEBook();
    const outcome = await readerWith([...BUILT_IN_PROFILES, FIVE_E_PROFILE]).read((await textPages(bytes)).pages, new AbortController().signal, progress(), null);
    const draft = draftOf(bookPdf('abc', 'Fey.pdf', 4), outcome?.statblocks ?? [], { templateId: outcome?.template ?? null, createMode: 'with', folder: 'Fey' });
    const [first] = draft.statblocks;
    if (!first) throw new Error('Nothing was read.');
    const marks = doubtMarks(shownDoubts(first), doubtText);
    expect(marks.ac).toEqual({ text: doubtText(detailDoubt('field-misfit', 'ac')) });
    expect(marks.stats).toEqual({ text: doubtText(detailDoubt('field-check', 'stats')) });
    expect(regionOf(first, 'ac')?.every((rect) => within(rect, first.rect))).toBe(true);
  });

  it('reads the book again without passing over the page it was on when the reader was started again for another task', async () => {
    const { bytes, drawn } = await layoutDBook();
    const { pages } = await textPages(bytes);
    const skips: (readonly number[])[] = [];
    const outcome = await readerWith().read(failingFirst(pages, [new WorkerTaskError('interrupted', 'Restarted.')], skips), new AbortController().signal, progress(), null);
    expect(skips).toEqual([[], []]);
    expect(outcome?.statblocks.map((statblock) => statblock.fields.name)).toEqual(drawn.map((statblock) => statblock.name));
    expect(pages.skipped).toEqual([]);
  });

  it('ends the reading when the page it passed over hangs the reader again, or when the reader keeps being started again', async () => {
    const { bytes } = await layoutDBook();
    const { pages } = await textPages(bytes);
    const hung = new WorkerTaskError('hung', 'Page 2 took too long and was skipped.');
    const skips: (readonly number[])[] = [];
    await expect(readerWith().read(failingFirst(pages, [hung, hung], skips), new AbortController().signal, progress(), null)).rejects.toBe(hung);
    expect(skips).toEqual([[], [1]]);
    const interrupted = new WorkerTaskError('interrupted', 'Restarted.');
    const restarts: (readonly number[])[] = [];
    await expect(readerWith().read(failingFirst(pages, Array.from({ length: 20 }, () => interrupted), restarts), new AbortController().signal, progress(), null)).rejects.toBe(interrupted);
    expect(restarts.length).toBeLessThan(10);
  });

  it('hands out no checkpoint, and ends a stopped reading with nothing', async () => {
    const { bytes } = await layoutDBook();
    const { pages } = await textPages(bytes);
    const checkpoints: unknown[] = [];
    const stop = new AbortController();
    const stopping = { ...pages, worker: { call: (...args: Parameters<typeof pages.worker.call>) => {
      stop.abort();
      return pages.worker.call(...args).then(() => Promise.reject(new Error('Cancelled.')));
    } } } as typeof pages;
    expect(await readerWith().read(stopping, stop.signal, progress(checkpoints), null)).toEqual({ reader: { reader: 'text', version: 2 }, template: null, statblocks: [], complete: false });
    await readerWith().read(pages, new AbortController().signal, progress(checkpoints), null);
    expect(checkpoints).toEqual([]);
  });
});
