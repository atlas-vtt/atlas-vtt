import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Rect } from '../../src/geometry/rect';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxedStatblock, BoxPart, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../../src/worker/protocol';
import type { ReadInto } from '../../src/scanJob/reading/statblockReader';
import { fakeTextReader, makeExtraction, PLUGIN_DIR, settled } from '../scanJob/scanJobFixtures';
import { gate } from '../scanJob/scanBookSupport';
import { bookPdf, memoryAdapter } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const LOOK_ALIKE: Candidate = { parts: [{ page: 6, rect: [320, 60, 570, 400] }], certainty: 0.5 };
const SHA = 'd'.repeat(64);
const part = (page: number, rect: Rect): BoxPart => ({ page, rect });

function statblockOf(statblock: BoxedStatblock, at: number): ReadStatblock {
  const [first, second] = statblock.parts;
  return { id: `statblock-${at}`, page: first?.page ?? 0, rect: first?.rect ?? [0, 0, 1, 1], ...(second ? { continuation: second.rect } : {}), fields: { name: `Found ${at}` }, doubts: [] };
}

/** A teacher that reads every statblock boxed, and one more that nobody boxed. */
function fakeTeach(asked: BookTeaching[], readFor: ReadInto[] = []): (pages: unknown, teaching: BookTeaching, signal?: AbortSignal, only?: ReadInto) => Promise<TeachReply> {
  return (_pages, teaching, _signal, only = null) => {
    asked.push(teaching);
    readFor.push(only);
    const boxed = teaching.boxes.map((box, at) => ({ ...statblockOf(box, at), ...(box.id === undefined ? {} : { of: box.id }) }));
    const candidates: Candidate[] = [...teaching.boxes.map((box) => ({ ...box, certainty: 1 })), LOOK_ALIKE];
    return Promise.resolve({ learning: { candidates, next: LOOK_ALIKE, settled: false }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks: [...boxed, statblockOf(LOOK_ALIKE, boxed.length)] }, skipped: [] });
  };
}

function taughtBook(asked: BookTeaching[] = [], teach = fakeTeach(asked), disk = memoryAdapter()): ReturnType<typeof makeExtraction> {
  const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), [], { templateId: null, createMode: 'with', folder: 'Bestiary' });
  return makeExtraction([], 10, { draft, sha256: SHA, teach, disk });
}

const isSettled = (state: { readonly teach: { readonly state: { readonly phase: { readonly kind: string } } } }): boolean => state.teach.state.phase.kind === 'settled';

describe('a book with text read for another game system', () => {
  it('is read again through what its boxes taught, into the chosen template alone, keeping the values the user changed', async () => {
    const asked: BookTeaching[] = [];
    const readFor: ReadInto[] = [];
    const { extraction, books } = taughtBook(asked, fakeTeach(asked, readFor));
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    const first = (await settled(extraction, isSettled)).draft?.statblocks[0]?.id ?? '';
    extraction.book.edit({ type: 'setField', id: first, key: 'name', value: 'Marsh Hag' });
    extraction.chooseSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    const state = await settled(extraction, (current) => isSettled(current) && current.teach.state.step === 2);
    expect(readFor).toEqual([null, ['builtin:cairn-creature']]);
    expect(asked.at(-1)?.boxes).toEqual([{ id: first, parts: [part(2, [40, 60, 290, 400])] }]);
    expect([state.draft?.templateId, state.draft?.createMode, state.templateId]).toEqual(['builtin:cairn-creature', 'extended', 'builtin:cairn-creature']);
    expect(state.draft?.statblocks.map((statblock) => statblock.fields.name)).toEqual(['Marsh Hag']);
    await vi.waitFor(() => expect(books.entry(SHA)?.system).toEqual({ kind: 'template', templateId: 'builtin:cairn-creature' }));
  });
});

describe('a book with text and nothing taught, read for another game system', () => {
  it('is read again into the chosen template in no step, and brings no statblock in that the user drew no box around', async () => {
    const asked: BookTeaching[] = [];
    const readFor: ReadInto[] = [];
    const { extraction } = taughtBook(asked, fakeTeach(asked, readFor));
    extraction.chooseSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    const state = await settled(extraction, (current) => current.teach.state.toCheck !== null);
    expect(readFor).toEqual([['builtin:cairn-creature']]);
    expect(state.teach.state).toEqual({ phase: { kind: 'idle' }, step: 0, read: false, toCheck: 0, unsure: [], fixes: [] });
    expect([state.draft?.templateId, state.draft?.statblocks]).toEqual(['builtin:cairn-creature', []]);
  });
});

describe('teaching a book with text by its boxes', () => {
  it('teaches a book with text by its boxes, whatever template its draft names, but not a scanned one, whose boxes the scan reader reads one by one', () => {
    expect(taughtBook().extraction.teaches).toBe(true);
    const scanned = draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), [], { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Bestiary' });
    expect(makeExtraction([], 10, { draft: scanned, sha256: SHA, teach: fakeTeach([]) }).extraction.teaches).toBe(true);
    expect(makeExtraction([], 10, { draft: scanned, sha256: SHA }).extraction.teaches).toBe(false);
  });

  it('teaches a book with text from the first box on', async () => {
    const { extraction } = makeExtraction([], 10, { sha256: SHA, text: { ...fakeTextReader([]), teach: fakeTeach([]) } });
    extraction.goOn();
    await settled(extraction, (state) => state.phase.kind === 'read');
    expect(extraction.teaches).toBe(true);
  });

  it('reads the book again after a box, lays what it holds over the draft and nothing else it found, and keeps the box in the book\'s file', async () => {
    const asked: BookTeaching[] = [];
    const { extraction, disk } = taughtBook(asked);
    const { teacher } = extraction;
    if (!teacher) throw new Error('A book with text is taught.');
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    const state = await settled(extraction, isSettled);
    expect(state.teach.state).toEqual({ phase: { kind: 'settled' }, step: 1, read: true, toCheck: 0, unsure: [], fixes: [] });
    expect(state.draft?.statblocks.map((statblock) => [statblock.page, statblock.fields.name])).toEqual([[2, 'Found 0']]);
    await teacher.flush();
    expect(JSON.parse(disk.files.get(`${PLUGIN_DIR}/teaching/${SHA}.json`) ?? 'null')).toEqual({ version: 1, boxes: [{ id: 'at-3-40-60', parts: [part(2, [40, 60, 290, 400])] }], answers: [] });
  });

  it('takes the template its first box is read into, for a book opened with none', async () => {
    const teach = fakeTeach([]);
    const { extraction } = taughtBook([], async (pages, teaching) => {
      const reply = await teach(pages, teaching);
      return { ...reply, read: { ...reply.read, template: teaching.boxes.length < 2 ? 'builtin:cairn-creature' : 'builtin:generic-creature' } };
    });
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    expect((await settled(extraction, isSettled)).draft).toMatchObject({ templateId: 'builtin:cairn-creature' });
    // It stays the book's, whatever more boxes make of it: the notes name it.
    extraction.frames.box(part(3, [40, 60, 290, 400]));
    const { draft } = await settled(extraction, (state) => isSettled(state) && state.teach.state.step === 2);
    expect([draft?.templateId, draft?.statblocks.map(({ templateId }) => templateId)]).toEqual(['builtin:cairn-creature', [null, 'builtin:generic-creature']]);
  });

  it('reads what was taught meanwhile in one more step, and lays only that one over the draft', async () => {
    const asked: BookTeaching[] = [];
    const first = gate();
    const teach = fakeTeach(asked);
    const { extraction } = taughtBook(asked, async (pages, teaching) => {
      if (asked.length === 0) {
        const reply = teach(pages, teaching);
        await first.wait;
        return reply;
      }
      return teach(pages, teaching);
    });
    const edits = vi.spyOn(extraction.book, 'edit');
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    extraction.frames.box(part(3, [40, 60, 290, 400]));
    first.open();
    const state = await settled(extraction, (each) => isSettled(each) && each.teach.state.step === 2);
    expect(asked.map((teaching) => teaching.boxes.length)).toEqual([1, 2]);
    expect(edits.mock.calls.filter(([action]) => action.type === 'teach')).toHaveLength(1);
    expect(state.draft?.statblocks.map((statblock) => statblock.page)).toEqual([2, 3]);
  });

  it('says a step failed and reads again at the next change', async () => {
    const asked: BookTeaching[] = [];
    const teach = fakeTeach(asked);
    let fail = true;
    const { extraction } = taughtBook(asked, (pages, teaching) => (fail ? Promise.reject(new Error('The PDF reader was closed.')) : teach(pages, teaching)));
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    expect((await settled(extraction, (state) => state.teach.state.phase.kind === 'failed')).teach.state.phase).toEqual({ kind: 'failed', message: 'The PDF reader was closed.' });
    fail = false;
    extraction.frames.box(part(3, [40, 60, 290, 400]));
    await settled(extraction, isSettled);
  });

  it('goes on where teaching was left when the book opens again, and not where nothing was taught', async () => {
    const disk = memoryAdapter();
    const before = taughtBook([], undefined, disk);
    before.extraction.frames.box(part(2, [40, 60, 290, 400]));
    await settled(before.extraction, isSettled);
    before.extraction.dispose();
    await before.extraction.teacher?.flush();
    const asked: BookTeaching[] = [];
    const { extraction } = taughtBook(asked, fakeTeach(asked), disk);
    await extraction.teacher?.resume();
    await settled(extraction, isSettled);
    expect(asked).toHaveLength(1);
    const fresh = taughtBook([]);
    await fresh.extraction.teacher?.resume();
    expect(fresh.extraction.store.getState().teach.state.step).toBe(0);
  });

  it('writes nothing over a teaching file it cannot read, and writes back a fix it cannot read in its place', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const file = `${PLUGIN_DIR}/teaching/${SHA}.json`;
    const broken = JSON.stringify({ version: 1, boxes: [{ parts: [] }], answers: [] });
    const disk = memoryAdapter();
    await disk.write(file, broken);
    const held = taughtBook([], undefined, disk);
    held.extraction.frames.box(part(2, [40, 60, 290, 400]));
    await held.extraction.teacher?.flush();
    expect(disk.files.get(file)).toBe(broken);
    const newer = { statblock: { parts: [part(2, [40, 60, 290, 400])] }, key: 'hp', value: { kind: 'measured' } };
    await disk.write(file, JSON.stringify({ version: 1, boxes: [], answers: [], fixes: [newer] }));
    const kept = taughtBook([], undefined, disk);
    kept.extraction.frames.box(part(3, [40, 60, 290, 400]));
    await kept.extraction.teacher?.flush();
    expect(JSON.parse(disk.files.get(file) ?? 'null')).toEqual({ version: 1, boxes: [{ id: 'at-4-40-60', parts: [part(3, [40, 60, 290, 400])] }], answers: [], fixes: [newer] });
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('teaches a fix, tells which statblocks it changed and which kept a value the user confirmed, and takes it back on Undo', async () => {
    const asked: BookTeaching[] = [];
    const teach = fakeTeach(asked);
    const spreading = async (pages: unknown, teaching: BookTeaching): Promise<TeachReply> => {
      const reply = await teach(pages, teaching);
      const fixes = teaching.fixes ?? [];
      const climbs = fixes.some((fix) => fix.key === 'speed' && fix.value.kind === 'region');
      const statblocks = reply.read.statblocks.map((statblock) => ({ ...statblock, fields: { ...statblock.fields, speed: climbs ? '30 ft., climb 30 ft.' : '30 ft.' } }));
      return { ...reply, read: { ...reply.read, statblocks }, fixes: fixes.map((fix, at) => ({ fix: at, reach: fix.value.kind === 'region' ? 'kind' : 'statblock', contradicts: [] })) };
    };
    const { extraction, disk } = taughtBook(asked, spreading);
    const teacher = extraction.teacher;
    if (!teacher) throw new Error('no teacher');
    for (const page of [2, 3, 4]) extraction.frames.box(part(page, [40, 60, 290, 400]));
    await settled(extraction, (state) => isSettled(state) && state.teach.state.step === 3);
    const ids = (extraction.store.getState().draft?.statblocks ?? []).map((statblock) => statblock.id);
    await teacher.fix({ statblock: { id: ids[1] ?? '', parts: [part(3, [40, 60, 290, 400])] }, key: 'speed', value: { kind: 'right' } });
    expect((await settled(extraction, (each) => each.teach.state.phase.kind !== 'reading' && each.teach.fixes.length === 1)).teach.result).toBeNull();
    const region = { statblock: { id: ids[0] ?? '', parts: [part(2, [40, 60, 290, 400])] }, key: 'speed', value: { kind: 'region', words: [{ text: 'climb', page: 2, line: 9, rect: [60, 200, 200, 212], before: '', after: '' }] } } as const;
    await teacher.fix(region);
    const state = await settled(extraction, (each) => each.teach.result !== null);
    expect(state.teach.result).toEqual({ fix: region, reach: 'kind', changed: [ids[0], ids[2]], kept: [ids[1]], differ: [], unseen: [ids[2]] });
    expect(state.draft?.statblocks.map((statblock) => statblock.fields.speed)).toEqual(['30 ft., climb 30 ft.', '30 ft.', '30 ft., climb 30 ft.']);
    expect(state.teach.fixes.map((fix) => fix.value.kind)).toEqual(['right', 'region']);
    teacher.seen(ids[2] ?? '');
    expect(extraction.store.getState().teach.result?.unseen).toEqual([]);
    await teacher.unfix((fix) => fix === region);
    const undone = await settled(extraction, (each) => each.teach.state.phase.kind !== 'reading' && each.teach.fixes.length === 1);
    expect([undone.teach.result, undone.draft?.statblocks.map((statblock) => statblock.fields.speed)]).toEqual([null, ['30 ft.', '30 ft.', '30 ft.']]);
    await teacher.flush();
    expect(JSON.parse(disk.files.get(`${PLUGIN_DIR}/teaching/${SHA}.json`) ?? 'null').fixes).toEqual([{ statblock: { id: ids[1], parts: [part(3, [40, 60, 290, 400])] }, key: 'speed', value: { kind: 'right' } }]);
  });

  it('keeps the rule a fix taught for the kind when its statblock is then confirmed whole, and tells no result for the confirmation', async () => {
    const asked: BookTeaching[] = [];
    const teach = fakeTeach(asked);
    const ruling = async (pages: unknown, teaching: BookTeaching): Promise<TeachReply> => {
      const reply = await teach(pages, teaching);
      const fixes = teaching.fixes ?? [];
      const ruled = fixes.some((fix) => fix.key === 'hp' && fix.value.kind === 'region');
      const statblocks = reply.read.statblocks.map((statblock) => ({ ...statblock, fields: { ...statblock.fields, hp: ruled ? 4 : 9 } }));
      return { ...reply, read: { ...reply.read, statblocks }, fixes: fixes.map((fix, at) => ({ fix: at, reach: fix.value.kind === 'region' ? 'kind' : 'statblock', contradicts: [] })) };
    };
    const { extraction, disk } = taughtBook(asked, ruling);
    const teacher = extraction.teacher;
    if (!teacher) throw new Error('no teacher');
    for (const page of [2, 3, 4]) extraction.frames.box(part(page, [40, 60, 290, 400]));
    await settled(extraction, (state) => isSettled(state) && state.teach.state.step === 3);
    const own = { parts: [part(2, [40, 60, 290, 400])] };
    const region = { statblock: own, key: 'hp', value: { kind: 'region', words: [{ text: '4', page: 2, line: 9, rect: [60, 200, 200, 212], before: '', after: '' }] } } as const;
    await teacher.fix(region);
    expect((await settled(extraction, (each) => each.teach.result !== null)).draft?.statblocks.map((statblock) => statblock.fields.hp)).toEqual([4, 4, 4]);
    const steps = asked.length;
    await teacher.fixAll(['name', 'hp'].map((key) => ({ statblock: own, key, value: { kind: 'right' } as const })));
    const state = await settled(extraction, (each) => asked.length > steps && each.teach.state.phase.kind !== 'reading');
    expect(state.draft?.statblocks.map((statblock) => statblock.fields.hp)).toEqual([4, 4, 4]);
    expect([state.teach.result, state.teach.fixes.map((fix) => [fix.key, fix.value.kind])]).toEqual([null, [['hp', 'region'], ['name', 'right']]]);
    await teacher.flush();
    expect(JSON.parse(disk.files.get(`${PLUGIN_DIR}/teaching/${SHA}.json`) ?? 'null').fixes).toEqual([region, { statblock: own, key: 'name', value: { kind: 'right' } }]);
  });

  it('is let go of once the teaching it holds is written', async () => {
    const { extraction, disk } = taughtBook();
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    await settled(extraction, isSettled);
    await extraction.book.flush();
    const [write, held] = [disk.write, gate()];
    disk.write = async (path, data) => (path.includes('/teaching/') ? held.wait.then(() => write(path, data)) : write(path, data));
    let done = false;
    const disposed = extraction.dispose().then(() => {
      done = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(done).toBe(false);
    held.open();
    await disposed;
    expect(disk.files.has(`${PLUGIN_DIR}/teaching/${SHA}.json`)).toBe(true);
  });

  it('teaches no book of scanned pages, and forgets the teaching with the book', async () => {
    expect(makeExtraction([], 4).extraction.teacher).toBeNull();
    const { extraction, disk } = taughtBook();
    extraction.frames.box(part(2, [40, 60, 290, 400]));
    await extraction.forget();
    extraction.frames.box(part(3, [40, 60, 290, 400]));
    await extraction.teacher?.flush();
    expect(disk.files.has(`${PLUGIN_DIR}/teaching/${SHA}.json`)).toBe(false);
  });
});
