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
const OTHER = { page: 6, rect: [320, 60, 570, 400] } as const;

/** Reads the statblocks boxed; each fix of one reaches it alone. */
function teach(_pages: unknown, teaching: BookTeaching): Promise<TeachReply> {
  const candidates: Candidate[] = teaching.boxes.map((box) => ({ ...box, certainty: 1 }));
  const statblocks = candidates.map((candidate, at) => ({ ...(candidate.id === undefined ? {} : { of: candidate.id }), id: `statblock-${at}`, page: candidate.parts[0]?.page ?? 0, rect: candidate.parts[0]?.rect ?? [0, 0, 1, 1], fields: { name: `Found ${at}`, hp: (teaching.fixes ?? []).length > 0 ? 9 : 4 }, doubts: [] }));
  const fixes = (teaching.fixes ?? []).map((_fix, at) => ({ fix: at, reach: 'statblock' as const, contradicts: [] }));
  return Promise.resolve({ learning: { candidates, next: null, settled: true }, fixes, values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks }, skipped: [] });
}

describe('the line of the last fix', () => {
  it('goes once the user draws the next box, so its Undo cannot take back that fix in the box\'s place', async () => {
    const draft = draftOf(bookPdf('e'.repeat(64), 'Bestiary.pdf', 10), [], { templateId: null, createMode: 'with', folder: 'Bestiary' });
    const { extraction } = makeExtraction([], 10, { draft, sha256: 'e'.repeat(64), teach });
    const teacher = extraction.teacher;
    if (!teacher) throw new Error('no teacher');
    extraction.frames.box(BOXED.parts[0] ?? { page: 2, rect: [40, 60, 290, 400] });
    await settled(extraction, (state) => state.teach.state.phase.kind === 'settled');
    await teacher.fix({ statblock: BOXED, key: 'hp', value: { kind: 'typed', text: '9' } });
    expect((await settled(extraction, (state) => state.teach.result !== null)).teach.result).toMatchObject({ fix: { key: 'hp' } });
    extraction.frames.box(OTHER);
    const boxed = await settled(extraction, (state) => state.teach.state.phase.kind === 'settled');
    expect([boxed.teach.result, boxed.draft?.statblocks.length]).toEqual([null, 2]);
  });
});
