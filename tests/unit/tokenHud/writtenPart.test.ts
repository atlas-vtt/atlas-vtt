import { describe, expect, it } from 'vitest';
import { writtenPart } from '../../../src/app/pixi/token-renderer/hud/fitText';

const width = (part: string): number => part.length;
const NAME = 'abcdefghijklmnopqrst';
/** What a field ten letters wide shows with the caret at `caret`, after it began at `from`. */
const seen = (text: string, caret: number, from: number): string => { const part = writtenPart(text, caret, from, 10, width); return text.slice(part.from, part.to); };

describe('what a field shows of a name being written', () => {
  it('is all of one that fits', () => {
    expect(seen('Mira', 4, 0)).toBe('Mira');
    expect(seen('', 0, 0)).toBe('');
  });

  it('is its end as letters are added there, each of them seen', () => {
    expect(seen(NAME, 20, 0)).toBe('klmnopqrst');
    expect(seen(`${NAME}!`, 21, 10)).toBe('lmnopqrst!');
  });

  it('stands still while the caret moves within it, and follows it out on either side', () => {
    expect(seen(NAME, 12, 10)).toBe('klmnopqrst');
    expect(seen(NAME, 7, 10)).toBe('hijklmnopq');
    expect(seen(NAME, 19, 5)).toBe('jklmnopqrs');
    expect(seen(NAME, 0, 7)).toBe('abcdefghij');
  });

  it('fills up again from the front as the end is deleted', () => {
    expect(seen(NAME.slice(0, 15), 15, 10)).toBe('fghijklmno');
    expect(seen(NAME.slice(0, 6), 6, 5)).toBe('abcdef');
  });
});
