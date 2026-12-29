import { describe, expect, it } from 'vitest';
import { pageDice, type PageDiceHit } from '../../src/read/pageDice';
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

  it('keeps the complete bonus and page range when a PDF spaces out signs or digits in saves and skills', () => {
    const saves = 'Saving Throws Dex +7, Con + 16, Wis +9, Cha +1 3';
    const skills = 'Skills Perception +\u202f1\u20096, Stealth +7';
    const found = hits(saves, skills);
    expect(found.map((hit) => hit.formula)).toEqual(['+7', '+16', '+9', '+13', '+16', '+7']);
    expect(found.map(({ from, to }) => (saves + skills).slice(from, to))).toEqual(['+7', '+ 16', '+9', '+1 3', '+\u202f1\u20096', '+7']);
    expect(formulas('Skills Stealth - 16, Perception −1 6, Arcana – 16')).toEqual(['-16', '-16', '-16']);
  });

  it('keeps measurements, page numbers and separate table rows out of bonuses', () => {
    expect(formulas('Move +10 feet. See page 16.', 'Skills Perception +1', '6', 'Skills Stealth +', '16')).toEqual(['+1']);
    expect(formulas('Rules for skills, see pages 12 – 16.', 'Skills on pages 6 - 16.')).toEqual([]);
    expect(formulas('Speed + 16 feet; on page 13.', '30 (+10)')).toEqual(['+10']);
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
