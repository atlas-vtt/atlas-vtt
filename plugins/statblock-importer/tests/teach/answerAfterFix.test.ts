import { beforeAll, describe, expect, it, vi } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxedStatblock, Candidate } from '../../src/textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../../src/worker/protocol';
import { makeExtraction, settled } from '../scanJob/scanJobFixtures';
import { bookPdf } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const BOXED: BoxedStatblock = { parts: [{ page: 2, rect: [40, 60, 290, 400] }] };
const LOOK_ALIKE: Candidate = { parts: [{ page: 6, rect: [320, 60, 570, 400] }], certainty: 0.5 };

/** Finds the statblock boxed, and the look-alike until it is answered; each fix of the boxed statblock reaches it alone. */
function teach(_pages: unknown, teaching: BookTeaching): Promise<TeachReply> {
  const answered = teaching.answers.length > 0;
  const candidates: Candidate[] = [{ ...BOXED, certainty: 1 }, ...(answered ? [] : [LOOK_ALIKE])];
  const statblocks = candidates.map((candidate, at) => ({ id: `statblock-${at}`, page: candidate.parts[0]?.page ?? 0, rect: candidate.parts[0]?.rect ?? [0, 0, 1, 1], fields: { name: `Found ${at}`, hp: (teaching.fixes ?? []).length > 0 ? 9 : 4 }, doubts: [] }));
  const fixes = (teaching.fixes ?? []).map((_fix, at) => ({ fix: at, reach: 'statblock' as const, contradicts: [] }));
  return Promise.resolve({ learning: { candidates, next: answered ? null : LOOK_ALIKE, settled: answered }, fixes, values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks }, skipped: [] });
}

describe('the line of the last fix', () => {
  it('goes once the user answers the question whether a box is a statblock, so its Undo cannot take back that fix in the answer\'s place', async () => {
    const draft = draftOf(bookPdf('e'.repeat(64), 'Bestiary.pdf', 10), [], { templateId: null, createMode: 'with', folder: 'Bestiary' });
    const { extraction } = makeExtraction([], 10, { draft, sha256: 'e'.repeat(64), teach });
    const teacher = extraction.teacher;
    if (!teacher) throw new Error('no teacher');
    extraction.frames.box(BOXED.parts[0] ?? { page: 2, rect: [40, 60, 290, 400] });
    await settled(extraction, (state) => state.teach.state.phase.kind === 'asking');
    await teacher.fix({ statblock: BOXED, key: 'hp', value: { kind: 'typed', text: '9' } });
    expect((await settled(extraction, (state) => state.teach.result !== null)).teach.result).toMatchObject({ fix: { key: 'hp' } });
    await teacher.answer('no');
    const answered = await settled(extraction, (state) => state.teach.state.phase.kind === 'settled');
    expect([answered.teach.result, answered.draft?.statblocks.length]).toEqual([null, 1]);
  });
});
