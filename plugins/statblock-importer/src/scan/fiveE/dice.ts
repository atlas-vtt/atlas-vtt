import { digits, lookalikesOf, oneLess } from './numbers';

const DIE_SIZES: readonly number[] = [4, 6, 8, 10, 12, 20, 100];

/** `count` dice of `size` sides plus `bonus`. */
interface Dice {
  readonly count: number;
  readonly size: number;
  readonly bonus: number;
}

export interface DiceReading {
  /** The dice as the book prints them: "8d8 + 16". */
  readonly text: string;
  /** Whether the dice give the printed average. */
  readonly checked: boolean;
  readonly average: number;
}

function parseDice(text: string): Dice | null {
  const match = /^(\d{1,3})\s*[dD]\s*(\d{1,3})(?:\s*([+\-\u2014\u2013\u2212])\s*(\d{1,4}))?$/.exec(text);
  if (!match) return null;
  const bonus = match[4] ? (match[3] === '+' ? 1 : -1) * Number(match[4]) : 0;
  return { count: Number(match[1]), size: Number(match[2]), bonus: bonus || 0 };
}

function averageOf(dice: Dice): number {
  return Math.floor(dice.count * (dice.size + 1) / 2) + dice.bonus;
}

function printed(dice: Dice): string {
  const bonus = dice.bonus ? ` ${dice.bonus > 0 ? '+' : '\u2212'} ${Math.abs(dice.bonus)}` : '';
  return `${dice.count}d${dice.size}${bonus}`;
}

/** The candidates in the order they were found, each once. */
class Candidates {
  private readonly found = new Map<string, Dice>();

  add(dice: Dice): void {
    const key = `${dice.count}d${dice.size}b${dice.bonus}`;
    if (!this.found.has(key)) this.found.set(key, dice);
  }

  list(): Dice[] {
    return [...this.found.values()];
  }
}

/** The spellings a reading of dice may stand for: as read, with letters for digits put right, with a split number joined. */
function spellings(text: string): string[] {
  return [
    text,
    digits(text.replace(/d/g, '\u0000')).replaceAll('\u0000', 'd'),
    text.replace(/l\s?(?=\d)/g, '1').replace(/(?<=d\d?)\s+(?=\d)/g, '').replace(/[lI|]/g, '1').replace(/[Oo]/g, '0'),
  ];
}

/** "848 + 16" with an average of 52: one digit of the first number is the d, read as a digit or lost beside one. */
function addGlued(candidates: Candidates, text: string, average: number): void {
  const glued = /^(\d{2,5})(.*)$/.exec(digits(text).replace(/(?<=\d)\s+(?=\d)/g, ''));
  if (!glued) return;
  const number = glued[1] ?? '';
  const rest = glued[2] ?? '';
  for (let i = 1; i < number.length; i++) {
    for (const body of [`${number.slice(0, i)}d${number.slice(i + 1)}`, `${number.slice(0, i)}d${number.slice(i)}`]) {
      const dice = parseDice(`${body}${rest}`);
      if (dice && DIE_SIZES.includes(dice.size) && averageOf(dice) === average) candidates.add(dice);
    }
  }
}

/** A die that does not exist ("d70") is the real die one digit away from it. */
function addNearbySizes(candidates: Candidates): void {
  for (const dice of candidates.list()) {
    if (DIE_SIZES.includes(dice.size)) continue;
    const read = String(dice.size);
    for (const size of DIE_SIZES) {
      const real = String(size);
      if (real.length === read.length && [...real].filter((char, i) => char !== read[i]).length === 1) candidates.add({ ...dice, size });
    }
  }
}

/** Whether one number may be a misreading of the other: one digit a look-alike, or one digit lost. */
function looksLike(wanted: number, read: number): boolean {
  const a = String(wanted);
  const b = String(read);
  if (a.length !== b.length) return oneLess(a, b) || oneLess(b, a);
  return [...a].filter((char, i) => char !== b[i]).length === 1
    && [...a].every((char, i) => char === b[i] || lookalikesOf(char).includes(Number(b[i])));
}

/** The readings that give the average once one of their numbers is replaced by one that looks like it. */
function repaired(list: readonly Dice[], average: number): Dice[] {
  const fixes: Dice[] = [];
  for (const dice of list) {
    const count = (average - dice.bonus) * 2 / (dice.size + 1);
    for (const candidate of new Set([Math.floor(count), Math.ceil(count)])) {
      if (candidate > 0 && averageOf({ ...dice, count: candidate }) === average && looksLike(candidate, dice.count)) fixes.push({ ...dice, count: candidate });
    }
    const bonus = average - Math.floor(dice.count * (dice.size + 1) / 2);
    if (bonus !== dice.bonus && dice.bonus !== 0 && looksLike(Math.abs(bonus), Math.abs(dice.bonus)) && Math.sign(bonus) === Math.sign(dice.bonus)) fixes.push({ ...dice, bonus });
  }
  return fixes;
}

/** Reads "8d8 + 16" out of noisy text ("848 + 16", "4dl 0 + 5"), settled by the printed average where it is known. */
export function diceOf(text: string, average?: number | null): DiceReading | null {
  const tidy = text.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const candidates = new Candidates();
  for (const spelling of spellings(tidy)) {
    const dice = parseDice(spelling.replace(/(?<=d)\s+|\s+(?=d)/g, '').replace(/(?<=\d)\s+(?=\d)/g, ''));
    if (dice) candidates.add(dice);
  }
  if (average != null) addGlued(candidates, tidy, average);
  addNearbySizes(candidates);
  const list = candidates.list().filter((dice) => dice.count > 0 && DIE_SIZES.includes(dice.size));
  const right = average == null ? list : list.filter((dice) => averageOf(dice) === average);
  const pick = right[0] ?? list[0];
  if (!pick) return null;
  if (average != null && !right.length) {
    // one number was misread: the average says which, if what it asks for looks like what was read
    const fixes = repaired(list, average);
    const fix = fixes[0];
    if (fix && fixes.length === 1) return { text: printed(fix), checked: true, average };
  }
  return { text: printed(pick), checked: average != null && right.length > 0, average: averageOf(pick) };
}
