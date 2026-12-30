import { describe, expect, it } from 'vitest';
import type { DraftStatblock } from '../../src/scanJob/book/bookDraft';
import { numberPiece } from '../../src/ui/scan/book/numberPiece';

const statblock = { id: 'one', page: 3, rect: [50, 100, 200, 300], fields: {}, read: {}, doubts: [], accepted: [], regions: { initiative: [[150, 120, 158, 130]], hp: [[55, 140, 195, 150]], ac: [[55, 160, 60, 170]] } } as unknown as DraftStatblock;

describe('the piece of the page beside a token\u2019s number', () => {
  it('shows what stands around a number out of a line, and which of it is the number', () => {
    const piece = numberPiece(statblock, 'initiative', 8);
    expect(piece).toEqual({ page: 3, rect: [118, 121, 190, 130], mark: [150, 121, 158, 130] });
  });

  it('goes no further than the statblock, and leaves a whole line as it is', () => {
    expect(numberPiece(statblock, 'ac', 8)?.rect[0]).toBe(50);
    const line = numberPiece(statblock, 'hp', 8);
    expect(line?.rect).toEqual(line?.mark);
    expect(numberPiece(statblock, 'other', 8)).toBeNull();
  });
});
