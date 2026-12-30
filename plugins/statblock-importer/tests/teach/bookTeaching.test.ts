import { beforeAll, describe, expect, it, vi } from 'vitest';
import { BookStore } from '../../src/store/bookStore';
import { NO_TEACHING, withAnswer, withFix, withFixes, withFrame, withoutFixes, withoutFrame, type BookTeaching } from '../../src/teach/bookTeaching';
import { parseTeaching, teachingFile } from '../../src/teach/teachingParse';
import type { BoxedStatblock, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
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

/** A statblock set in one box. */
const whole = (part: BoxPart): BoxedStatblock => ({ parts: [part] });

describe('a book\'s teaching', () => {
  it('holds one frame of a statblock, the last the user gave it, however often it is boxed, grown and drawn otherwise', () => {
    const once = withFrame(NO_TEACHING, null, whole(top));
    expect(withFrame(once, null, whole(top))).toEqual({ version: 1, boxes: [whole(top)], answers: [] });
    const both = withFrame(withFrame(NO_TEACHING, null, whole(later)), null, whole(top));
    const grown = withFrame(both, whole(top), { parts: [top, below] });
    expect(grown.boxes).toEqual([whole(later), { parts: [top, below] }]);
    const larger: BoxPart = { page: 5, rect: [36, 50, 300, 620] };
    expect(withFrame(grown, whole(later), whole(larger)).boxes).toEqual([whole(larger), { parts: [top, below] }]);
  });

  it('takes the fixes made on a statblock along to its new frame, and leaves those of another', () => {
    const fixed = withFixes(withFrame(NO_TEACHING, null, whole(top)), [
      { statblock: whole(top), key: 'hp', value: { kind: 'typed', text: '9' } },
      { statblock: whole(later), key: 'hp', value: { kind: 'none' } },
    ]);
    // Drawn a third as high: too little of the ground of both for the learner to know it by its old frame.
    const small: BoxPart = { page: 2, rect: [40, 60, 290, 170] };
    expect(withFrame(fixed, whole(top), whole(small)).fixes?.map((fix) => [fix.statblock, fix.value.kind])).toEqual([[whole(small), 'typed'], [whole(later), 'none']]);
  });

  it('drops an answer about ground the user has framed since, a yes that would frame it as it was and a no that would leave it out', () => {
    const asked: BoxPart = { page: 7, rect: [40, 80, 290, 420] };
    const framed: BoxPart = { page: 7, rect: [40, 70, 290, 640] };
    for (const verdict of ['yes', 'no'] as const) {
      const answered = withAnswer(NO_TEACHING, { candidate: whole(asked), verdict });
      expect(withFrame(answered, null, whole(framed))).toEqual({ version: 1, boxes: [whole(framed)], answers: [] });
      expect(withFrame(answered, null, whole(top)).answers).toHaveLength(1);
    }
  });

  it('forgets the box of a statblock the user removed and the yes to it, and keeps what its fixes taught of the others', () => {
    const fix = { statblock: whole(top), key: 'hp', value: { kind: 'region', words: [speed] } } as const;
    const taught = withFix(withAnswer(withFrame(withFrame(NO_TEACHING, null, whole(top)), null, whole(later)), { candidate, verdict: 'yes' }), fix);
    expect(withoutFrame(taught, whole(top))).toEqual({ ...taught, boxes: [whole(later)] });
    expect(withoutFrame(taught, candidate).answers).toEqual([]);
    expect(withoutFrame(taught, whole(below))).toBe(taught);
  });

  it('keeps only the last answer about a candidate', () => {
    const yes = withAnswer(NO_TEACHING, { candidate, verdict: 'yes' });
    expect(withAnswer(yes, { candidate, verdict: 'no' }).answers).toEqual([{ candidate, verdict: 'no' }]);
  });

  it('reads back from its file as written, and refuses a file with a part that is not a box on a page', () => {
    const teaching: BookTeaching = withAnswer(withFrame(NO_TEACHING, null, whole(top)), { candidate, verdict: 'adjust', to: { parts: [top, later] } });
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

  it('confirms a whole statblock in one change, and takes a fix back', () => {
    const whole = withFixes(NO_TEACHING, ['name', 'speed', 'hp'].map((key) => ({ statblock: candidate, key, value: { kind: 'right' } as const })));
    expect(whole.fixes?.map((fix) => fix.key)).toEqual(['name', 'speed', 'hp']);
    const back = withoutFixes(whole, (fix) => fix.key === 'speed');
    expect(back.fixes?.map((fix) => fix.key)).toEqual(['name', 'hp']);
    expect(withoutFixes(back, () => false)).toBe(back);
  });

  it('reads its fixes back as written, and a record kept before fixes as fixing nothing', () => {
    const fixed = withFix(withFrame(NO_TEACHING, null, whole(top)), { statblock: candidate, key: 'speed', value: { kind: 'region', words: [speed, climb] } });
    expect(parseTeaching(JSON.stringify(fixed))).toEqual({ teaching: fixed, unread: [] });
    const before = withFrame(NO_TEACHING, null, whole(top));
    expect(parseTeaching(JSON.stringify(before))).toEqual({ teaching: before, unread: [] });
    expect(parseTeaching(JSON.stringify(before))?.teaching.fixes).toBeUndefined();
  });

  it('reads a drag fix whose words carry the text beside them, which an earlier form of the file held, as words without it', () => {
    const earlier = { statblock: candidate, key: 'speed', value: { kind: 'region', words: [{ ...speed, before: 'Speed', after: 'ft.' }] } };
    const read = parseTeaching(JSON.stringify({ ...withFrame(NO_TEACHING, null, whole(top)), fixes: [earlier] }));
    expect([read?.teaching.fixes, read?.unread]).toEqual([[{ ...earlier, value: { kind: 'region', words: [speed] } }], []]);
  });

  it('leaves out a fix it cannot read with an error logged, keeps it to write back in its place, and still refuses a record whose boxes it cannot read', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = withFrame(NO_TEACHING, null, whole(top));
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
    const teaching = withFrame(NO_TEACHING, null, whole(top));
    await store.teachings.write({ sha256: A, teaching });
    expect(JSON.parse(disk.files.get(`${DIR}/teaching/${A}.json`) ?? 'null')).toEqual(teaching);
    expect(await new BookStore(disk, DIR).teachings.read(A)).toEqual({ sha256: A, teaching, unread: [] });
  });
});
