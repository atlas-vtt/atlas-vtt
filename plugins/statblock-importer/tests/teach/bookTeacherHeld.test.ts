import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createStore } from 'zustand/vanilla';
import { initialExtractionState, type ExtractionState } from '../../src/extract/extractionState';
import { BookTeacher } from '../../src/teach/BookTeacher';
import type { BookTeaching } from '../../src/teach/bookTeaching';
import type { BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import type { TeachReply } from '../../src/worker/protocol';
import { PLUGIN_DIR, storeOn } from '../scanJob/scanJobFixtures';
import { memoryAdapter } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** A book whose teaching file this version cannot read: nothing is written over it, and what is taught goes beside it. */

const SHA = 'e'.repeat(64);
const FILE = `${PLUGIN_DIR}/teaching/${SHA}.json`;
const BESIDE = `${PLUGIN_DIR}/teaching/${SHA}.new.json`;
const BROKEN = JSON.stringify({ version: 1, boxes: [{ parts: [] }], answers: [] });
const part = (page: number): BoxPart => ({ page, rect: [40, 60, 290, 400] });

function readsNothing(teaching: BookTeaching): Promise<TeachReply> {
  return Promise.resolve({ learning: { candidates: teaching.boxes.map((box) => ({ ...box, certainty: 1 })), next: null, settled: true }, fixes: [], values: { check: null, toCheck: 0, unsure: [] }, read: { template: null, statblocks: [] }, skipped: [] });
}

function teacherOn(disk: ReturnType<typeof memoryAdapter>, notices: string[]): BookTeacher {
  return new BookTeacher({
    store: createStore<ExtractionState>(() => initialExtractionState('Bestiary.pdf', 'Bestiary')),
    edit: () => undefined,
    history: { step: (_place, run) => run(), quietly: (run) => run(), asks: () => undefined, laid: () => undefined, putBack: () => undefined },
    sha256: SHA,
    files: storeOn(disk).teachings,
    notify: (message) => notices.push(message),
    takes: () => false,
    teach: readsNothing,
    autosaveMs: 1,
  });
}

describe('a book whose teaching file cannot be read', () => {
  it('says so once, keeps that file as it is, saves what is taught beside it, and goes on from there when the book opens again', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const disk = memoryAdapter();
    await disk.write(FILE, BROKEN);
    const notices: string[] = [];
    const first = teacherOn(disk, notices);
    await first.frame(null, { parts: [part(2)] });
    await first.frame(null, { parts: [part(3)] });
    await first.flush();
    expect(disk.files.get(FILE)).toBe(BROKEN);
    expect(JSON.parse(disk.files.get(BESIDE) ?? 'null')).toMatchObject({ version: 1, boxes: [{ parts: [part(2)] }, { parts: [part(3)] }] });
    expect(notices).toEqual([`The teaching kept for this book could not be read, so it stays as it is and what you teach now is saved in ${BESIDE}.`]);
    const again = teacherOn(disk, notices);
    await again.frame(null, { parts: [part(4)] });
    await again.flush();
    expect(disk.files.get(FILE)).toBe(BROKEN);
    expect(JSON.parse(disk.files.get(BESIDE) ?? 'null').boxes).toEqual([{ parts: [part(2)] }, { parts: [part(3)] }, { parts: [part(4)] }]);
    await again.forget();
    expect([disk.files.has(FILE), disk.files.has(BESIDE)]).toEqual([false, false]);
    errors.mockRestore();
  });
});
