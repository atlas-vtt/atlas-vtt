import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BookStore } from '../../src/store/bookStore';
import { NO_TEACHING, withAnswer, withBox, withFix, withFixes, withoutBox, withoutFixes, withPart, withPartOf, type BookTeaching } from '../../src/teach/bookTeaching';
import { parseTeaching, teachingFile } from '../../src/teach/teachingParse';
import type { BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import type { DraggedWord } from '../../src/textReader/teach/fixes/fixTypes';
import { memoryAdapter } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const DIR = '.obsidian/plugins/atlas-books';
const A = 'a'.repeat(64);
const top: BoxPart = { page: 2, rect: [40, 60, 290, 400] };
const below: BoxPart = { page: 2, rect: [310, 60, 560, 200] };
const later: BoxPart = { page: 5, rect: [40, 60, 290, 500] };
const candidate = { parts: [{ page: 7, rect: [40, 80, 290, 420] as const }] };
const speed: DraggedWord = { text: '30', page: 7, line: 3, rect: [60, 120, 72, 130] };
const climb: DraggedWord = { text: 'climb', page: 7, line: 4, rect: [40, 132, 66, 142] };

describe('a book\'s teaching', () => {
  it('holds each statblock boxed once, however often the same box is drawn', () => {
    const once = withBox(NO_TEACHING, top);
    const twice = withBox(once.teaching, top);
    expect(twice.teaching).toEqual({ version: 1, boxes: [{ parts: [top] }], answers: [] });
    expect(twice.growing).toEqual({ kind: 'box', index: 0 });
  });

  it('adds a part to the statblock boxed last, and boxes a new statblock where none is growing', () => {
    const boxed = withBox(withBox(NO_TEACHING, later).teaching, top);
    const split = withPart(boxed.teaching, boxed.growing, below);
    expect(split.teaching.boxes).toEqual([{ parts: [later] }, { parts: [top, below] }]);
    expect(withPart(split.teaching, split.growing, below).teaching).toEqual(split.teaching);
    expect(withPart(split.teaching, null, below).teaching.boxes).toEqual([{ parts: [later] }, { parts: [top, below] }, { parts: [below] }]);
  });

  it('takes a box back with the fixes of the statblocks it gave, and keeps every other box, answer and fix', () => {
    const framed = { parts: [{ page: 2, rect: [40, 58, 290, 420] as const }] };
    const boxed = withBox(withBox(NO_TEACHING, later).teaching, top).teaching;
    const answered = withAnswer(boxed, { candidate, verdict: 'yes' }).teaching;
    const kept = withFix(answered, { statblock: candidate, key: 'speed', value: { kind: 'none' } });
    const both = withFix(kept, { statblock: framed, key: 'speed', value: { kind: 'none' } });
    expect(withoutBox(both, 1, [framed])).toEqual({ ...kept, boxes: [{ parts: [later] }] });
    expect(withoutBox(both, 5, [framed])).toBe(both);
  });

  it('keeps only the last answer about a candidate, and grows the boxes an adjusting answer gave it', () => {
    const yes = withAnswer(NO_TEACHING, { candidate, verdict: 'yes' });
    expect(yes.growing).toBeNull();
    const adjusted = withAnswer(yes.teaching, { candidate, verdict: 'adjust', to: { parts: [top] } });
    expect(adjusted.teaching.answers).toEqual([{ candidate, verdict: 'adjust', to: { parts: [top] } }]);
    const split = withPart(adjusted.teaching, adjusted.growing, below);
    expect(split.teaching.answers).toEqual([{ candidate, verdict: 'adjust', to: { parts: [top, below] } }]);
    expect(split.teaching.boxes).toEqual([]);
    expect(withAnswer(split.teaching, { candidate, verdict: 'no' }).teaching.answers).toEqual([{ candidate, verdict: 'no' }]);
  });

  it('reads back from its file as written, and refuses a file with a part that is not a box on a page', () => {
    const teaching: BookTeaching = withAnswer(withBox(NO_TEACHING, top).teaching, { candidate, verdict: 'adjust', to: { parts: [top, later] } }).teaching;
    expect(parseTeaching(JSON.stringify(teaching))).toEqual({ teaching, unread: [] });
    expect(parseTeaching(JSON.stringify({ ...teaching, version: 2 }))).toBeNull();
    expect(parseTeaching(JSON.stringify({ ...teaching, boxes: [{ parts: [{ page: -1, rect: [0, 0, 10, 10] }] }] }))).toBeNull();
    expect(parseTeaching(JSON.stringify({ ...teaching, boxes: [{ parts: [{ page: 1, rect: [50, 0, 10, 10] }] }] }))).toBeNull();
    expect(parseTeaching(JSON.stringify({ ...teaching, boxes: [{ parts: [] }] }))).toBeNull();
    expect(parseTeaching(JSON.stringify({ ...teaching, answers: [{ candidate, verdict: 'adjust' }] }))).toBeNull();
    expect(parseTeaching(JSON.stringify({ ...teaching, answers: [{ candidate, verdict: 'maybe' }] }))).toBeNull();
    expect(parseTeaching('{"version":1,')).toBeNull();
  });

  it('keeps only the last fix of a field of a statblock, at the end, and every fix of another field or statblock', () => {
    const speeds = withFix(NO_TEACHING, { statblock: candidate, key: 'speed', value: { kind: 'region', words: [speed] } });
    const hp = withFix(speeds, { statblock: candidate, key: 'hp', value: { kind: 'none' } });
    const other = withFix(hp, { statblock: { parts: [later] }, key: 'speed', value: { kind: 'right' } });
    const again = withFix(other, { statblock: candidate, key: 'speed', value: { kind: 'typed', text: '30 ft.' } });
    expect(again.fixes?.map((fix) => [fix.key, fix.value.kind])).toEqual([['hp', 'none'], ['speed', 'right'], ['speed', 'typed']]);
    expect(again.boxes).toEqual([]);
  });

  it('keeps a value set by a region, an empty or a typed fix when the same field of the same statblock is confirmed after it', () => {
    const set = withFixes(NO_TEACHING, [
      { statblock: candidate, key: 'speed', value: { kind: 'region', words: [speed] } },
      { statblock: candidate, key: 'hp', value: { kind: 'none' } },
      { statblock: candidate, key: 'ac', value: { kind: 'typed', text: '12' } },
    ]);
    const confirmed = withFixes(set, ['name', 'speed', 'hp', 'ac'].map((key) => ({ statblock: candidate, key, value: { kind: 'right' } as const })));
    expect(confirmed.fixes?.map((fix) => [fix.key, fix.value.kind])).toEqual([['speed', 'region'], ['hp', 'none'], ['ac', 'typed'], ['name', 'right']]);
    expect(withFix(set, { statblock: candidate, key: 'speed', value: { kind: 'right' } })).toBe(set);
  });

  it('confirms a whole statblock in one change, takes a fix back, and adds a part to the statblock a fix reached outside of', () => {
    const whole = withFixes(NO_TEACHING, ['name', 'speed', 'hp'].map((key) => ({ statblock: candidate, key, value: { kind: 'right' } as const })));
    expect(whole.fixes?.map((fix) => fix.key)).toEqual(['name', 'speed', 'hp']);
    const back = withoutFixes(whole, (fix) => fix.key === 'speed');
    expect(back.fixes?.map((fix) => fix.key)).toEqual(['name', 'hp']);
    expect(withoutFixes(back, () => false)).toBe(back);
    const found = withPartOf(NO_TEACHING, candidate, later);
    expect([found.teaching.boxes, found.statblock]).toEqual([[{ parts: [...candidate.parts, later] }], { parts: [...candidate.parts, later] }]);
    const boxed = withBox(NO_TEACHING, top).teaching;
    const grown = withPartOf(boxed, { parts: [top] }, later);
    expect([grown.teaching.boxes, grown.statblock]).toEqual([[{ parts: [top, later] }], { parts: [top, later] }]);
  });

  it('reads its fixes back as written, and a record kept before fixes as fixing nothing', () => {
    const fixed = withFix(withBox(NO_TEACHING, top).teaching, { statblock: candidate, key: 'speed', value: { kind: 'region', words: [speed, climb] } });
    expect(parseTeaching(JSON.stringify(fixed))).toEqual({ teaching: fixed, unread: [] });
    const before = withBox(NO_TEACHING, top).teaching;
    expect(parseTeaching(JSON.stringify(before))).toEqual({ teaching: before, unread: [] });
    expect(parseTeaching(JSON.stringify(before))?.teaching.fixes).toBeUndefined();
  });

  it('reads a drag fix whose words carry the text beside them, which an earlier form of the file held, as words without it', () => {
    const earlier = { statblock: candidate, key: 'speed', value: { kind: 'region', words: [{ ...speed, before: 'Speed', after: 'ft.' }] } };
    const read = parseTeaching(JSON.stringify({ ...withBox(NO_TEACHING, top).teaching, fixes: [earlier] }));
    expect([read?.teaching.fixes, read?.unread]).toEqual([[{ ...earlier, value: { kind: 'region', words: [speed] } }], []]);
  });

  it('leaves out a fix it cannot read with an error logged, keeps it to write back in its place, and still refuses a record whose boxes it cannot read', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = withBox(NO_TEACHING, top).teaching;
    const known = { statblock: candidate, key: 'hp', value: { kind: 'none' } } as const;
    const newer = { statblock: candidate, key: 'speed', value: { kind: 'measured', inches: 3 } };
    const file = { ...before, fixes: [newer, known, { ...known, key: '' }] };
    const read = parseTeaching(JSON.stringify(file));
    expect(read?.teaching).toEqual({ ...before, fixes: [known] });
    expect(read?.unread).toEqual([{ at: 0, fix: newer }, { at: 2, fix: { ...known, key: '' } }]);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(read && teachingFile({ sha256: 'f'.repeat(64), ...read })).toEqual(file);
    expect(parseTeaching(JSON.stringify({ ...file, boxes: [{ parts: [] }] }))).toBeNull();
    expect(parseTeaching(JSON.stringify({ ...before, fixes: 'none' }))).toBeNull();
    errors.mockRestore();
  });

  it('is kept in its book\'s own file as the record alone, and read back with its book', async () => {
    const disk = memoryAdapter();
    const store = new BookStore(disk, DIR);
    const { teaching } = withBox(NO_TEACHING, top);
    await store.teachings.write({ sha256: A, teaching });
    expect(JSON.parse(disk.files.get(`${DIR}/teaching/${A}.json`) ?? 'null')).toEqual(teaching);
    expect(await new BookStore(disk, DIR).teachings.read(A)).toEqual({ sha256: A, teaching, unread: [] });
  });
});
