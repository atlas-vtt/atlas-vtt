import { describe, expect, it, vi } from 'vitest';
import { withCorrectionIn, type BookCorrection } from '../../src/ownSchema/bookCorrection';
import { nothingTaught, NO_TEACHING, withCorrection, withFix, withFrame, withoutCorrection } from '../../src/teach/bookTeaching';
import { parseTeaching, teachingFile } from '../../src/teach/teachingParse';
import type { PrintedPlace } from '../../src/bookSchema/schemaTypes';
import type { BoxedStatblock } from '../../src/textReader/teach/boxes/boxTypes';

const one: BoxedStatblock = { id: 'a', parts: [{ page: 2, rect: [40, 60, 290, 400] }] };
const other: BoxedStatblock = { id: 'b', parts: [{ page: 5, rect: [40, 60, 290, 500] }] };
const words = (top: number, page = 2): PrintedPlace => ({ page, rects: [[60, top, 120, top + 10]] });

const armour: BookCorrection = { statblock: one, correction: { kind: 'role', role: 'armour', at: words(100) } };
const speed: BookCorrection = { statblock: one, correction: { kind: 'value', at: words(130), label: 'Speed' } };
const read: BookCorrection = { statblock: one, correction: { kind: 'value', at: words(130), label: words(120) } };
const entry: BookCorrection = { statblock: other, correction: { kind: 'entry', at: words(200, 5) } };
const stretch: BookCorrection = { statblock: one, correction: { kind: 'printed', at: { page: 2, rects: [[60, 100, 120, 170]] } } };
const fix = { statblock: one, key: 'hp', value: { kind: 'typed', text: '9' } } as const;

describe('what the user said of words on the page', () => {
  it('takes the place of what was said of the same words, of the same role and of the name on one statblock', () => {
    expect(withCorrectionIn([armour, speed, entry], read)).toEqual([armour, entry, read]);
    // Another layout of the book may print the role elsewhere: both words stand. That it prints none is said of the whole book.
    const elsewhere: BookCorrection = { statblock: other, correction: { kind: 'role', role: 'armour', at: words(80, 5) } };
    const nowhere: BookCorrection = { statblock: other, correction: { kind: 'role', role: 'armour', at: null } };
    expect(withCorrectionIn([armour, speed], elsewhere)).toEqual([armour, speed, elsewhere]);
    expect(withCorrectionIn([armour, speed, elsewhere], nowhere)).toEqual([speed, nowhere]);
    expect(withCorrectionIn([speed, nowhere], armour)).toEqual([speed, armour]);
    const named = (top: number, statblock = one): BookCorrection => ({ statblock, correction: { kind: 'name', at: words(top) } });
    expect(withCorrectionIn([named(60), named(60, other)], named(90))).toEqual([named(60, other), named(90)]);
  });

  it('stands beside a stretch as printed that holds its words, and takes the place of one as small; a stretch takes back nothing that was said for the others too', () => {
    expect(withCorrectionIn([stretch], speed)).toEqual([stretch, speed]);
    expect(withCorrectionIn([armour, speed], stretch)).toEqual([armour, speed, stretch]);
    const small: BookCorrection = { statblock: one, correction: { kind: 'printed', at: words(130) } };
    expect(withCorrectionIn([small], speed)).toEqual([speed]);
    expect(withCorrectionIn([speed], small)).toEqual([speed, small]);
  });

  it('goes along with its statblock to a new frame, and is gone once taken back', () => {
    const taught = withCorrection(withCorrection(NO_TEACHING, armour), entry);
    expect(nothingTaught(taught)).toBe(false);
    const grown: BoxedStatblock = { id: 'a', parts: [{ page: 2, rect: [40, 60, 290, 480] }] };
    expect(withFrame(taught, one, grown).corrections?.map(({ statblock }) => statblock)).toEqual([grown, other]);
    expect(nothingTaught(withoutCorrection(withoutCorrection(taught, armour), entry))).toBe(true);
  });

  it('is read back from its file as it was given', () => {
    const taught = [armour, speed, read, entry, stretch, { statblock: one, correction: { kind: 'role', role: 'initiative', at: null } } as const].reduce(withCorrection, withFix(NO_TEACHING, fix));
    expect(parseTeaching(JSON.stringify(teachingFile({ sha256: 'a', teaching: taught })))).toEqual({ teaching: taught, unread: [] });
  });

  it("stands among the file's fixes, where a plugin that knows no corrections keeps what it cannot read", () => {
    const file = teachingFile({ sha256: 'a', teaching: withCorrection(withFix(NO_TEACHING, fix), armour) });
    expect(file.fixes).toEqual([fix, armour]);
    expect(Object.keys(file)).not.toContain('corrections');
  });

  it('is kept aside, and the rest read, where a later version wrote one this version does not know', () => {
    const later = { statblock: one, correction: { kind: 'picture', at: words(10) } };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const kept = parseTeaching(JSON.stringify({ version: 1, boxes: [], answers: [], fixes: [later, armour] }));
    expect(kept?.teaching.corrections).toEqual([armour]);
    expect(teachingFile({ sha256: 'a', teaching: kept?.teaching ?? NO_TEACHING, unread: kept?.unread ?? [] }).fixes).toEqual([later, armour]);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });
});
