import { describe, expect, it } from 'vitest';
import { cutChoiceOf, cutKey, cutOfKey, cutWith, placeAsked, placeKey, type CutChoice } from '../../src/cutOut/cutChoice';
import { cropKey } from '../../src/scanJob/book/bookDraft';

const MARKED: CutChoice = { marks: [{ keep: true, radius: 3, points: [10, 20, 11.5, 21] }, { keep: false, radius: 5, points: [1, 2] }] };

describe('how a square is cut, as a draft keeps it', () => {
  it('comes back from a file as it went in', () => {
    expect(cutChoiceOf(JSON.parse(JSON.stringify(MARKED)))).toEqual(MARKED);
    expect(cutChoiceOf({})).toEqual({});
  });

  it('is no choice where the draft has none, so its square stays as printed', () => {
    for (const none of [undefined, null, true, 'cut', [1]]) expect(cutChoiceOf(none)).toBeNull();
  });

  it('leaves out marks that are none and keeps the others', () => {
    const broken = [{ keep: 'yes', radius: 3, points: [1, 2] }, { keep: true, radius: 0, points: [1, 2] }, { keep: true, radius: 3, points: [1] }, { keep: true, radius: 3, points: [1, 'a'] }, { keep: true, radius: 3, points: [] }];
    expect(cutChoiceOf({ marks: [...broken, MARKED.marks![1]] })).toEqual({ marks: [MARKED.marks![1]] });
  });

  it('takes nothing a page cannot hold, nor more than a hand can brush', () => {
    const far = { keep: true, radius: 1, points: [0, 0, 500_000, 0] };
    expect(cutChoiceOf({ marks: [far, MARKED.marks![1]] })).toEqual({ marks: [MARKED.marks![1]] });
    const long = { keep: true, radius: 1, points: Array.from({ length: 12_000 }, (_, at) => at % 500) };
    expect(cutChoiceOf({ marks: [long, long, long] })).toEqual({ marks: [long] });
  });

  it('keeps the place a creature was pointed at, through a file and through the name of its picture', () => {
    for (const at of [{ x: 12.5, y: 80 }, { x: 12.5, y: 80, turn: 2 }, { x: 12.5, y: 80, told: true }]) {
      for (const choice of [{ at }, { at, ...MARKED }]) {
        expect(cutChoiceOf(JSON.parse(JSON.stringify(choice)))).toEqual(choice);
        expect(cutOfKey(`square${cutKey(choice)}`, 'square')).toEqual(choice);
      }
    }
    expect(cutOfKey(`square${cutKey(MARKED)}`, 'square')).toEqual(MARKED);
  });

  it('is a cut of the square alone where the place is none of a page', () => {
    for (const at of [null, [1, 2], { x: 1 }, { x: 1, y: 500_000 }]) expect(cutChoiceOf({ at })).toEqual({});
    expect(cutChoiceOf({ at: { x: 1, y: 2, turn: -1, told: 'yes' } })).toEqual({ at: { x: 1, y: 2 } });
  });

  it('holds as many strokes as a file gives back, however they were made', () => {
    const long = { keep: true, radius: 1, points: Array.from({ length: 12_000 }, () => 5) };
    const choice = cutWith(null, [MARKED.marks![0]!, long, long]);
    expect(choice).toEqual({ marks: [MARKED.marks![0], long] });
    expect(cutChoiceOf(JSON.parse(JSON.stringify(choice)))).toEqual(choice);
  });

  it('asks for the very place its name says', () => {
    const at = { x: 12.3456, y: 78.91 };
    expect(placeAsked(at)).toEqual({ x: 12.3, y: 78.9, turn: 0, told: false });
    expect(placeKey(placeAsked(at))).toBe(placeKey(at));
  });

  it('makes another picture than the printed square, and another for each correction', () => {
    const crop = { page: 1, rect: [0, 0, 10, 10] as const };
    const keys = [undefined, {}, { at: { x: 1, y: 2 } }, { at: { x: 1, y: 2, turn: 1 } }, { at: { x: 1, y: 2 }, ...MARKED }, MARKED, { marks: [MARKED.marks![0]!] }, { marks: [...MARKED.marks!].reverse() }].map((cut) => cropKey({ ...crop, rect: [0, 0, 10, 10], ...(cut ? { cut } : {}) }));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys[0]).toBe('1|0.00,0.00,10.00,10.00');
    expect(cutKey(cutChoiceOf(JSON.parse(JSON.stringify(MARKED)))!)).toBe(cutKey(MARKED));
  });
});
