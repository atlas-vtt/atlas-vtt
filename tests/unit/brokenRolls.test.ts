import { describe, expect, it } from 'vitest';
import { fillReferences } from '../../src/app/statblocks/values/fillReferences';
import { rollPieces } from '../../src/app/tools/textRolls';

const NUMBERS: Readonly<Record<string, number>> = { dex: 8, str: 6, level: 3, one: 1, neg: -2, half: 2.5, big: 1001 };
const rolled = (text: string): string[] =>
  rollPieces(fillReferences(text, (path) => NUMBERS[path]).text).flatMap((piece) => (piece.formula === null ? [] : [piece.formula]));

/** Formulas drawn by a seed, so that a failing one comes again. */
class Formulas {
  constructor(private seed: number) {}

  private below(count: number): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((this.seed / 2 ** 32) * count);
  }

  pick<T>(from: readonly T[]): T { return from[this.below(from.length)]!; }

  private whole(): string {
    return this.pick(['2', '13', '1d8', '2d6', 'd20', '3d6kh2', '1d6!!', '2d8r1', '1d@dex', '2d@str', '@level', '@level d6', '@level d@dex', '@leveld@str', '1d8[fire]', '1d@dex[DEX]', '3[Might]']);
  }

  /** A term that cannot be made: a name nothing holds, or a size no die has. */
  private broken(): string {
    return this.pick(['@luck', '1d@luck', 'd@luck', '2d@luck[LCK]', '1d@luck!!', '@luck d6', '@luckd6', '@luck d@dex', '@luckd@dex', '@level d@luck', '1d@one', '1d@neg', 'd@half', '1d@big', '@luck[LCK]', '2d@luckro<2', '1d@dexr<=2', '2d@luckkh1', '1d@luckxo>5', '@luck d6kh1[fire]']);
  }

  private joined(terms: readonly string[]): string {
    return terms.reduce((sum, term) => {
      const space = this.pick(['', ' ', ' ']);
      // A slash before a die would part two rolls.
      const operator = this.pick(/^\(|^\d+(?![\dd])/.test(term) ? ['+', '-', '−', '*', '×', '/'] : ['+', '-', '−', '*', '×']);
      return `${sum}${space}${operator}${space}${term}`;
    });
  }

  private grouped(formula: string): string { return `(${formula})${this.pick(['', '', '[fire]'])}`; }

  /** A formula of one broken term among whole ones, in brackets here and there. */
  next(): string {
    const terms = Array.from({ length: 1 + this.below(4) }, () => (this.below(4) === 0 ? this.grouped(this.joined([this.whole(), this.whole()])) : this.whole()));
    const broken = this.below(3) === 0 ? this.grouped(this.joined(this.below(2) ? [this.whole(), this.broken()] : [this.broken(), this.whole()])) : this.broken();
    terms.splice(this.below(terms.length + 1), 0, broken);
    const formula = this.joined(terms);
    return this.below(6) === 0 ? this.grouped(formula) : formula;
  }
}

describe('a formula one term of which cannot be made', () => {
  it('rolls no part of itself, however it is written', () => {
    const formulas = new Formulas(20261231);
    const leaks = new Set<string>();
    for (let count = 0; count < 20_000; count++) {
      const formula = formulas.next();
      const got = rolled(formula);
      if (got.length > 0) leaks.add(`${formula}  rolls  ${got.join(', ')}`);
    }
    expect([...leaks].sort((a, b) => a.length - b.length).slice(0, 12)).toEqual([]);
  });

  it('holds back nothing beside it that words or a sentence part from it', () => {
    const formulas = new Formulas(7);
    const lost = new Set<string>();
    for (let count = 0; count < 10_000; count++) {
      const parted = formulas.pick([', then ', '. ', '; ', ' or else ', ', ']);
      const text = count % 2 ? `${formulas.next()}${parted}1d12+4` : `1d12+4${parted}${formulas.next()}`;
      const got = rolled(text);
      if (got.join() !== '1d12+4') lost.add(`${text}  rolls  ${got.join(', ')}`);
    }
    expect([...lost].sort((a, b) => a.length - b.length).slice(0, 12)).toEqual([]);
  });

  it.each([
    ['1d8 + 3 / 1d10 + @luck', ['1d8+3']], ['1d@luck + 3 / 1d8 + 3', ['1d8+3']], ['1d8/1d@luck', ['1d8']],
    ['Email 123@example.org - 1d6', ['1d6']], ['john-d@example.com - 1d12+2', ['1d12+2']], ['Hit-1d6 + @luck', []], ['2d8@luck', []], ['+4@luck', []], ['ATK: +4 / 1d@luck', ['+4']], ['Versatile 1d@luck+2/1d8+2 slashing', ['1d8+2']], ['1d8+4@luck', []], ['1d20 adv + @luck', []], ['1d20+5 dis - @luck', []],
  ])('%s', (text, rolls) => {
    expect(rolled(text)).toEqual(rolls);
  });
});
