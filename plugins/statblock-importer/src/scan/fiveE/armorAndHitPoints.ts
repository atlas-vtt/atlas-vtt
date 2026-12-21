import { diceOf } from './dice';
import { NO_LOOK, type Look } from './looks';
import { int, lookalikesOf, numberToken, oneLess, signed } from './numbers';
import type { PartialReading } from './partialReading';

const HIGHEST_ARMOR_CLASS = 30;
/** The armour classes that are common enough to be taken from the embedded layer without a flag. */
const LOWEST_USUAL_ARMOR_CLASS = 5;
const HIGHEST_USUAL_ARMOR_CLASS = 25;
const LOWEST_INITIATIVE = -5;
const HIGHEST_INITIATIVE = 30;
/** How much the recogniser's reading, the embedded layer's and a second look count when the initiative is voted on. */
const INITIATIVE_WEIGHTS = { read: 1, layer: 0.9, look: 1 } as const;
/** What Advantage on Initiative rolls adds to the printed score. */
const ADVANTAGE = 5;
/** What a second look at the initiative may read: "+7 (17)", or one of the two numbers. */
const INITIATIVE_SEEN = /^[+\-\u2212]?\s?\d{1,2}(?:\s*\(\s*\d{1,2}\s*\)?)?$|^\(\s*\d{1,2}\s*\)?$/;

/** A second look at an armour class counts when it read a number an armour class may be, and nothing else. */
function armorSeen(text: string | null): number | null {
  const seen = /^\d{1,2}$/.test((text ?? '').trim()) ? Number(text) : 0;
  return seen >= 1 && seen <= HIGHEST_ARMOR_CLASS ? seen : null;
}

/**
 * The armour class: a number of at most two digits. Where the reading is none, the embedded layer's
 * is taken, with a flag unless the layer has a plain number an armour class may be; where both read
 * a number and they differ by more than a look-alike digit, a flag says so. Anything after the
 * number ("13 plus your Wisdom modifier") is kept as printed.
 *
 * Where the reading is no plain number or the layer reads another, a second look is the third
 * reading: the number it shares with either of the two is the armour class, without a flag. A look
 * that reads nothing changes nothing. One that reads a third number leaves the choice and its flag,
 * but for a reading of ours that was no plain number: there the look's number stands in for ours,
 * and the layer's number, if it is taken, is flagged.
 */
export function readArmor(text: string, layerText: string, look: Look = NO_LOOK): PartialReading {
  const match = /^(\S+)\s*(.*)$/.exec(text.trim());
  const layerRead = /^A\s?C\s*([\dlIOoi'\u2018\u2019`]+)/.exec(layerText)?.[1];
  const other = layerRead === undefined ? null : int(layerRead.replace(/['\u2018\u2019`]/g, ''));
  const plainLayer = layerRead !== undefined && /^\d{1,2}$/.test(layerRead) && other !== null && other >= LOWEST_USUAL_ARMOR_CLASS && other <= HIGHEST_USUAL_ARMOR_CLASS;
  if (!match) return other !== null ? { fields: { ac: other }, flags: plainLayer ? [] : ['ac-from-layer'] } : { fields: {}, flags: ['ac-unread'] };
  const first = match[1] ?? '';
  const plain = /^\d{1,2}$/.test(first);
  const value = plain ? Number(first) : int(first);
  // what follows the number is kept as printed, unless it is a speck: no letter and no digit
  if (/[A-Za-z0-9]/.test(match[2] ?? '')) return { fields: { ac: `${value ?? first} ${match[2]}` }, flags: [] };
  const isSound = plain && value !== null && value <= HIGHEST_ARMOR_CLASS;
  if (isSound && (other === null || other === value)) return { fields: { ac: value }, flags: [] };
  const layer = other !== null && other <= HIGHEST_ARMOR_CLASS ? other : null;
  const seen = armorSeen(look());
  // the typeface's bare 1 is lost at the first look and at the second alike: the two do not outvote a layer that reads one digit more
  const lostDigit = seen !== null && layer !== null && oneLess(String(layer), String(seen));
  if (seen !== null && ((seen === value && !lostDigit) || seen === layer)) return { fields: { ac: seen }, flags: [] };
  if (!isSound) {
    if (layer !== null) return { fields: { ac: layer }, flags: plainLayer && (seen === null || lostDigit) ? [] : ['ac-from-layer'] };
    const kept = seen ?? value;
    return { fields: kept !== null ? { ac: kept } : {}, flags: ['ac-doubtful'] };
  }
  const differs = other !== null && !(numberToken(String(other))?.far.has(value) ?? false);
  return { fields: { ac: value }, flags: differs ? [`ac-differs:${other}`] : [] };
}

/** What follows "Initiative" in the embedded layer's reading of the armour class line; the layer often has its capital as a small L. */
function layerInitiative(layerText: string): string {
  return /[Il]nit\w*\s*(.*)$/i.exec(layerText)?.[1] ?? '';
}

/** The two numbers of one reading of "+2 (12)": its modifier, with whether it was read with a sign, and the initiative its score gives. */
function initiativeNumbers(source: string): { modifier: { value: number; signed: boolean } | null; byScore: number | null } {
  // a sign set apart from its number ("+ 1") is that number's
  const text = source.trim().replace(/^([+\-\u2212\u2013\u2014])\s+(?=[\dlIO])/, '$1');
  const match = /^(\S+)\s*\(?\s*([^)\s]*)/.exec(text);
  if (!match) return { modifier: null, byScore: null };
  const modifier = signed((match[1] ?? '').replace(/\(.*$/, ''));
  // between the brackets stands one number, whatever spaces and specks a reading has in it ("(l l)", "(1.l)")
  const bracketed = /\(\s*([^)]*)/.exec(text)?.[1];
  const score = int(bracketed === undefined ? match[2] ?? '' : bracketed.replace(/[^0-9A-Za-z]/g, ''));
  return { modifier: modifier ? { value: (modifier.sign || 1) * modifier.n, signed: modifier.sign !== 0 } : null, byScore: score === null ? null : score - 10 };
}

/**
 * The initiative most agreed on by some readings of "+2 (12)", each with its weight. It is checked
 * when the agreement is strong and clear of the runner-up, and more readings bear it out by
 * themselves (their modifier and their score give it) than read another modifier with its sign.
 *
 * Votes alone do not do: two readings that take the same stroke for the same wrong digit agree with
 * each other in what they got wrong. "+11 (27)" and "+17 (27)" for a printed +11 (21) are three
 * votes for 17 against one, and the second reading even agrees with itself; what tells it from one
 * misread modifier beside a sound reading is only that nobody else bears the 17 out.
 */
function votedInitiative(witnesses: readonly (readonly [string, number])[]): { value: number; checked: boolean } | null {
  const votes = new Map<number, number>();
  const read = witnesses.map(([source]) => initiativeNumbers(source));
  const vote = (value: number, weight: number): void => {
    if (value >= LOWEST_INITIATIVE && value <= HIGHEST_INITIATIVE) votes.set(value, (votes.get(value) ?? 0) + weight);
  };
  read.forEach(({ modifier, byScore }, index) => {
    const weight = witnesses[index]?.[1] ?? 0;
    // a modifier read without its sign may be a misread score
    if (modifier) vote(modifier.value, modifier.signed ? weight : 0.6 * weight);
    if (byScore !== null) vote(byScore, weight);
  });
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  const [top, runnerUp] = ranked;
  if (!top) return null;
  const bornOut = read.filter(({ modifier, byScore }) => modifier?.value === top[0] && byScore === top[0]).length;
  const against = read.filter(({ modifier }) => modifier?.signed && modifier.value !== top[0]).length;
  return { value: top[0], checked: top[1] >= 1.8 && (!runnerUp || top[1] - runnerUp[1] >= 0.8) && bornOut > against };
}

/**
 * The initiative of a creature that rolls it with Advantage, whose printed score is fifteen above
 * its modifier ("+7 (22)"), where the recogniser and the embedded layer both read just that. Null
 * where they do not, and where the same pair is one look-alike digit from a plain one ("+2 (17)"
 * may be +7 (17) with its modifier misread): that is left to the vote.
 */
function withAdvantage(read: string, layer: string): number | null {
  const own = initiativeNumbers(read);
  const other = initiativeNumbers(layer);
  const modifier = own.modifier;
  if (!modifier?.signed || !other.modifier?.signed || other.modifier.value !== modifier.value || own.byScore !== other.byScore || own.byScore !== modifier.value + ADVANTAGE) return null;
  const plain = modifier.value + ADVANTAGE;
  const lookAlike = modifier.value >= 0 && plain < 10 && lookalikesOf(String(modifier.value)).includes(plain);
  return lookAlike ? null : modifier.value;
}

/**
 * Initiative prints its modifier and the score that follows from it ("+2 (12)"): each witness, the
 * recogniser and the embedded layer, gives two readings of one number, and the most agreed wins.
 * Where that is not checked (`votedInitiative`), a second look joins the vote as a third witness.
 * A score fifteen above the modifier is the print of a creature with Advantage (`withAdvantage`).
 */
export function readInitiative(text: string, layerText = '', look: Look = NO_LOOK): PartialReading {
  const layer = layerInitiative(layerText);
  const witnesses: readonly (readonly [string, number])[] = [[text, INITIATIVE_WEIGHTS.read], [layer, INITIATIVE_WEIGHTS.layer]];
  const favoured = withAdvantage(text, layer);
  if (favoured !== null) return { fields: { initiative: favoured }, flags: [] };
  let voted = votedInitiative(witnesses);
  if (!voted?.checked) {
    const seen = (look() ?? '').trim();
    if (INITIATIVE_SEEN.test(seen)) voted = votedInitiative([...witnesses, [seen, INITIATIVE_WEIGHTS.look]]);
  }
  if (!voted) return { fields: {}, flags: [] };
  return { fields: { initiative: voted.value }, flags: voted.checked ? [] : ['initiative-unchecked'] };
}

/** Hit points split into their number and what follows it. */
function pointsAndRest(text: string): { points: number | null; rest: string } | null {
  const match = /^(\S+)\s*(.*)$/.exec(text);
  return match ? { points: int(match[1] ?? ''), rest: match[2] ?? '' } : null;
}

/** A second look's hit points, which may have lost the space before the dice: "81(9d10 + 32)". */
function seenPointsAndRest(text: string): { points: number | null; rest: string } | null {
  const match = /^([^\s(]*)\s*(.*)$/.exec(text.trim());
  return match && text.trim() ? { points: int(match[1] ?? ''), rest: match[2] ?? '' } : null;
}

/**
 * The hit points and dice that check each other once a second look's reading stands in for the
 * points, the dice or both; null unless exactly one such pair is found.
 */
function checkedWithLook(own: { points: number | null; rest: string }, seen: { points: number | null; rest: string }): PartialReading | null {
  const found = new Map<string, PartialReading>();
  const pairs: readonly (readonly [number | null, string])[] = [[seen.points, own.rest], [own.points, seen.rest], [seen.points, seen.rest]];
  for (const [points, rest] of pairs) {
    const dice = points === null ? null : diceOf(rest, points);
    if (points !== null && dice?.checked) found.set(`${points} ${dice.text}`, { fields: { hp: points, hit_dice: dice.text }, flags: [] });
  }
  return found.size === 1 ? [...found.values()][0] ?? null : null;
}

/**
 * "81 (9d10 + 32)": the hit points, and their dice held to them. What is no number with dice is kept
 * as printed. Where the dice do not give the points, a second look at the line may: its points with
 * our dice, our points with its dice, or both its own.
 */
export function readHitPoints(text: string, look: Look = NO_LOOK): PartialReading {
  const own = pointsAndRest(text);
  if (!own) return text.trim() ? { fields: { hp: text.trim() }, flags: [] } : { fields: {}, flags: ['no-hp'] };
  const { points, rest } = own;
  const dice = diceOf(rest, points);
  if (points === null || (!dice && rest.trim())) return { fields: { hp: text }, flags: [] };
  if (!dice) return { fields: { hp: points }, flags: [] };
  if (dice.checked) return { fields: { hp: points, hit_dice: dice.text }, flags: [] };
  const seen = seenPointsAndRest(look() ?? '');
  return (seen ? checkedWithLook(own, seen) : null) ?? { fields: { hp: points, hit_dice: dice.text }, flags: ['hp-unchecked'] };
}
