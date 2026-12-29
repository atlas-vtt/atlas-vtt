import { describe, expect, it } from 'vitest';
import { pageDice, type PageDiceHit } from '../../src/read/pageDice';
import type { ReaderLine } from '../../src/read/readerTypes';
import type { TextLine } from '../../src/read/pageReferences';
import { standInRolls } from '../support/standInRolls';

/** The rolls a page offers from Atlas's answer: every roll, a bonus alone too, rolls across lines, page offsets. */

const lines = (...texts: string[]): TextLine[] => {
  let first = 0;
  return texts.map((text) => {
    const line = { text, first };
    first += text.length;
    return line;
  });
};

const ATLAS = standInRolls({
  '2d6 + 3': '2d6+3',
  '2d6': '2d6',
  '3d6': '3d6',
  '1d8 − 1': '1d8-1',
  '1d8 – 2': '1d8-2',
  'd20': 'd20',
  '2d6[fire] + 1d6[cold]': '2d6[fire]+1d6[cold]',
  '1d20+5 adv': '1d20+5 adv',
  '+4': '+4',
  '+1': '+1',
  '+7': '+7',
  '+9': '+9',
  '+10': '+10',
  '+13': '+13',
  '+16': '+16',
  '+41': '+41',
  '-20': '-20',
  '-14': '-14',
  '−16': '-16',
  '-16': '-16',
  '+4 dis': '+4 dis',
  '−2': '-2',
  'ATK: +4 dis': '+4 dis',
  'Attack: +5': '+5',
  '+2 + 1d6': '+2+1d6',
});

const hits = (...texts: string[]): PageDiceHit[] => pageDice(lines(...texts), ATLAS);
const formulas = (...texts: string[]): string[] => hits(...texts).map((hit) => hit.formula);

describe('rolls in page text', () => {
  it('offers every roll Atlas finds, labels and side words included', () => {
    expect(formulas('Deals 2d6[fire] + 1d6[cold], or 1d20+5 adv, or d20.')).toEqual(['2d6[fire]+1d6[cold]', '1d20+5 adv', 'd20']);
  });

  it('rolls a bonus alone, for the game\'s dice to be added to, with or without an attack label', () => {
    expect(hits('+4 to hit, a −2 penalty, +4 dis on stealth')).toEqual([
      { formula: '+4', text: '+4', from: 0, to: 2 },
      { formula: '-2', text: '−2', from: 13, to: 15 },
      { formula: '+4 dis', text: '+4 dis', from: 25, to: 31 },
    ]);
    expect(formulas('Melee Weapon Attack: +5 to hit. ATK: +4 dis.')).toEqual(['+5', '+4 dis']);
    expect(formulas('Sneak +2 + 1d6 more')).toEqual(['+2+1d6']);
  });

  it('leaves punctuation, footnotes, page numbers and measurements out of rolls', () => {
    expect(formulas('Skills – 20', 'Saving Throws - 14', 'Rules for skills, see pages 12 – 16.')).toEqual([]);
    expect(formulas('Skills Stealth +4 1,', 'bonus to saving throws of +1 3.')).toEqual(['+4', '+1']);
    expect(formulas('Move +10 feet. See page 16.', 'Con +10', 'Feet of Clay', '30 (+10)')).toEqual(['+10', '+10']);
    expect(formulas('Skills Stealth +', '16', 'Skills Perception +1', '6')).toEqual(['+1']);
  });

  it('hands Atlas the wide spaces a PDF sets around operators as spaces', () => {
    expect(formulas('Take 1d8\u00a0–\u00a02 damage.')).toEqual(['1d8-2']);
  });

  it('gives each roll\'s page offsets, words around it left out', () => {
    expect(hits('Hit: 7 (2d6 + 3) fire damage, or d20!')).toEqual([
      { formula: '2d6+3', text: '2d6 + 3', from: 8, to: 15 },
      { formula: 'd20', text: 'd20', from: 33, to: 36 },
    ]);
  });

  it('hands Atlas a roll across a line break only where an operator ends the line', () => {
    expect(hits('Deals 2d6 +', '3 fire damage')).toEqual([{ formula: '2d6+3', text: '2d6 + 3', from: 6, to: 12 }]);
    expect(hits('Deals 1d8 −', '1 cold damage')).toEqual([{ formula: '1d8-1', text: '1d8 − 1', from: 6, to: 12 }]);
    expect(formulas('Damage 2d6', '+ 3 Goblin')).toEqual(['2d6']);
  });
});

// A printed row where a PDF space can extend well into the next glyph. The gap is measured between the ink boxes.
function row(text: string, gaps: Record<number, number> = {}, first = 0, left = 0, top = 0): Omit<ReaderLine, 'dir'> {
  let x = left;
  const boxes = [...text].flatMap((char, index) => {
    const start = x;
    const width = /\s/.test(char) ? 3 : 6;
    x += gaps[index] ?? width;
    return [start, top, start + width, top + 12];
  });
  return { text, first, boxes, box: [left, top, x, top + 12] as const };
}

describe('the printed spacing of a bonus', () => {
  it('closes only tight gaps and keeps the original character ranges on a mixed line', () => {
    const text = 'Saving Throws Dex +7, Con + 16, Wis +9, Cha +1 3';
    const line = row(text, { [text.indexOf('+ 16') + 1]: -0.5, [text.indexOf('+1 3') + 2]: 0.4 });
    const found = pageDice([line], ATLAS);
    expect(found.map((hit) => hit.formula)).toEqual(['+7', '+16', '+9', '+13']);
    expect(found.map(({ from, to }) => text.slice(from, to))).toEqual(['+7', '+ 16', '+9', '+1 3']);
  });

  it('works on wrapped lists and other systems regardless of the label', () => {
    const first = row('Skills Stealth +7,');
    const next = row('Perception + 16', { 12: 0.3 }, first.text.length, 0, 15);
    expect(pageDice([first, next], ATLAS).map((hit) => hit.formula)).toEqual(['+7', '+16']);
    for (const [text, formula] of [['Fort + 16', '+16'], ['Réflexes − 16', '-16'], ['Probe - 16', '-16'], ['Con +\u202f16', '+16']] as const) {
      expect(pageDice([row(text, { [text.length - 3]: 0.5 })], ATLAS).map((hit) => hit.formula)).toEqual([formula]);
    }
  });

  it('does not close ordinary spaces, including a space as narrow as the other word spaces', () => {
    for (const text of ['Skills – 20', 'Saving Throws - 14', 'Skills Stealth +4 1,', 'bonus to saving throws of +1 3.']) {
      expect(pageDice([row(text)], ATLAS).map((hit) => hit.formula)).toEqual(text.includes('+4') ? ['+4'] : text.includes('+1') ? ['+1'] : []);
    }
    expect(pageDice([row('Fort + 16', { 4: 0.8, 6: 0.8 })], ATLAS)).toEqual([]);
    expect(pageDice([row('Fort – 16', { 6: 0.4 })], ATLAS)).toEqual([]);
    expect(pageDice([row('Fort +1 3d6', { 7: 0.4 })], ATLAS).map((hit) => hit.formula)).toEqual(['+1', '3d6']);
  });

  it.each(['- 14', '– 14', '–14'])('refuses an isolated %s even if Atlas accepts the whole page as a formula', (text) => {
    const whole = standInRolls({ [text]: '-14' });
    expect(pageDice([row(text)], whole)).toEqual([]);
  });

  it('never joins only the first two digits of a longer number', () => {
    const text = 'Fort +1 0 0';
    const tight = row(text, { 7: 0.4, 9: 0.3 });
    expect(pageDice([tight], ATLAS)).toEqual([]);
    const pair = row('Fort +1 0', { 7: 0.4 });
    const tail = row('0', {}, pair.text.length, pair.box[2] + 0.3);
    expect(pageDice([pair, tail], ATLAS)).toEqual([]);
    expect(pageDice([row(text, { 7: 0.4 })], ATLAS).map((hit) => hit.formula)).toEqual(['+10']);
  });

  it('joins overlapping runs but never a digit in a different column or on a different baseline', () => {
    const sign = row('Fort +');
    const digits = row('16', {}, sign.text.length, sign.box[2] + 0.4);
    expect(pageDice([sign, digits], ATLAS).map((hit) => hit.formula)).toEqual(['+16']);
    const start = row('Skills Stealth +1');
    const end = (gap: number, top = 0) => row('3', {}, start.text.length, start.box[2] + gap, top);
    expect(pageDice([start, end(-0.5)], ATLAS).map((hit) => hit.formula)).toEqual(['+13']);
    for (const part of [end(14), end(16), end(0, 12), end(0, -4)]) {
      expect(pageDice([start, part], ATLAS).map((hit) => hit.formula)).toEqual(['+1']);
    }
  });
});
