import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ExtractionState } from '../../src/extract/extractionState';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import type { TeachReply } from '../../src/worker/protocol';
import { checks } from '../../src/ui/scan/book/checkQueue';
import { makeExtraction, settled } from '../scanJob/scanJobFixtures';
import { gate } from '../scanJob/scanBookSupport';
import { bookPdf } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const SHA = 'e'.repeat(64);
const FRAMES: readonly BoxedStatblock[] = [{ parts: [{ page: 2, rect: [40, 60, 290, 400] }] }, { parts: [{ page: 6, rect: [40, 60, 290, 400] }] }];

const read = (frame: BoxedStatblock, at: number): ReadStatblock => ({ id: `statblock-${at}`, page: frame.parts[0]?.page ?? 0, rect: frame.parts[0]?.rect ?? [0, 0, 1, 1], fields: { name: `Found ${at}` }, doubts: [] });

/** Two statblocks; the first lacks a speed the kind holds, which is unsure until a fix of it is taught. */
function teach(_pages: unknown, teaching: BookTeaching): Promise<TeachReply> {
  const fixed = (teaching.fixes ?? []).some((fix) => fix.key === 'speed' && fix.value.kind !== 'right');
  const unsure = fixed ? [] : [{ statblock: FRAMES[0] ?? { parts: [] }, key: 'speed', why: 'empty' as const, certainty: 0 }];
  const candidates = FRAMES.map((frame) => ({ ...frame, certainty: 1 }));
  return Promise.resolve({ learning: { candidates, next: null, settled: true }, fixes: [], values: { check: unsure[0] ?? null, toCheck: unsure.length, unsure }, read: { template: null, statblocks: FRAMES.map(read) }, skipped: [] });
}

/** What the bar counts left to check. */
const left = (state: ExtractionState): number => (state.draft ? checks(state.draft, state.teach.state, () => []).items.length : -1);
const still = (state: ExtractionState): boolean => state.teach.state.phase.kind !== 'reading';

describe('the count of what is left to check on a book nothing was taught', () => {
  it('holds from the opening what teaching will ask about, as after the first answer, and falls back once a fix is taken back', async () => {
    const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), FRAMES.map(read), { templateId: null, createMode: 'with', folder: 'Bestiary' });
    const { extraction } = makeExtraction([], 10, { draft, sha256: SHA, teach });
    const { teacher } = extraction;
    if (!teacher) throw new Error('A book with text is taught.');
    await teacher.resume();
    await vi.waitFor(() => expect(teacher.busy).toBe(false));
    const opened = extraction.store.getState();
    expect([opened.teach.state.phase.kind, opened.teach.state.step, left(opened)]).toEqual(['asking', 0, 1]);
    await teacher.resume();
    expect(extraction.store.getState().teach.state.step).toBe(0);
    await teacher.fix({ statblock: FRAMES[1] ?? { parts: [] }, key: 'name', value: { kind: 'right' } });
    expect(left(await settled(extraction, still))).toBe(1);
    const typed: FieldFix = { statblock: FRAMES[0] ?? { parts: [] }, key: 'speed', value: { kind: 'typed', text: '30 ft.' } };
    await teacher.fix(typed);
    expect(left(await settled(extraction, still))).toBe(0);
    await teacher.unfix((fix) => fix === typed);
    expect(left(await settled(extraction, still))).toBe(1);
  });
});

/** The two statblocks' book, nothing taught, read by `reads`. */
function opened(reads: typeof teach = teach): ReturnType<typeof makeExtraction>['extraction'] {
  const draft = draftOf(bookPdf(SHA, 'Bestiary.pdf', 10), FRAMES.map(read), { templateId: null, createMode: 'with', folder: 'Bestiary' });
  return makeExtraction([], 10, { draft, sha256: SHA, teach: reads }).extraction;
}

describe('a quiet read of a book nothing was taught', () => {
  it('gives way to the step a fix made while it ran, which ends in that step\'s own state', async () => {
    const first = gate();
    let calls = 0;
    const extraction = opened(async (pages, teaching) => {
      calls += 1;
      if (calls === 1) await first.wait;
      return teach(pages, teaching);
    });
    const { teacher } = extraction;
    if (!teacher) throw new Error('A book with text is taught.');
    await teacher.resume();
    await teacher.fix({ statblock: FRAMES[0] ?? { parts: [] }, key: 'speed', value: { kind: 'typed', text: '30 ft.' } });
    first.open();
    await vi.waitFor(() => expect(teacher.busy).toBe(false));
    expect([extraction.store.getState().teach.state.phase.kind, extraction.store.getState().teach.state.step, calls]).toEqual(['settled', 1, 2]);
  });

  it('is no longer quiet once a fix was taught: a change of system then reads the book in a step of its own', async () => {
    const extraction = opened();
    const { teacher } = extraction;
    if (!teacher) throw new Error('A book with text is taught.');
    await teacher.fix({ statblock: FRAMES[0] ?? { parts: [] }, key: 'speed', value: { kind: 'typed', text: '30 ft.' } });
    await settled(extraction, still);
    extraction.chooseSystem({ kind: 'template', templateId: 'builtin:cairn-creature' });
    await vi.waitFor(() => expect(extraction.store.getState().teach.state.step).toBe(2));
    expect((await settled(extraction, still)).teach.state.phase.kind).toBe('settled');
  });
});

describe('the quiet read as a book opens for checking', () => {
  it('only counts: it leaves the draft as it is, keeps the question teaching asks, which the count holds, and is made once', async () => {
    let calls = 0;
    // The reading asks whether the second statblock is one, and finds a third statblock the draft does not hold.
    const extraction = opened(async (pages, teaching) => {
      calls += 1;
      const reply = await teach(pages, teaching);
      const found = { parts: [{ page: 8, rect: [40, 60, 290, 400] as const }] };
      return { ...reply, learning: { ...reply.learning, next: { ...(FRAMES[1] ?? { parts: [] }), certainty: 0.5 }, settled: false }, read: { ...reply.read, statblocks: [...reply.read.statblocks, read(found, 2)] } };
    });
    const { teacher } = extraction;
    if (!teacher) throw new Error('A book with text is taught.');
    const before = extraction.store.getState().draft;
    await teacher.resume();
    await vi.waitFor(() => expect(teacher.busy).toBe(false));
    await teacher.resume();
    const state = extraction.store.getState();
    expect(state.draft).toBe(before);
    expect([state.teach.state.phase.kind, state.teach.state.step, left(state), calls]).toEqual(['asking', 0, 2, 1]);
    // The box question stays counted through a fix and its removal.
    const typed: FieldFix = { statblock: FRAMES[0] ?? { parts: [] }, key: 'speed', value: { kind: 'typed', text: '30 ft.' } };
    await teacher.fix(typed);
    expect(left(await settled(extraction, still))).toBe(1);
    await teacher.unfix((fix) => fix === typed);
    expect(left(await settled(extraction, still))).toBe(2);
  });
});
