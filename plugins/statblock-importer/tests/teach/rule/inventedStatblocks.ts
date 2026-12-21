import type { FieldValue } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { diceFirstHitPoints, kindATraps, kindBTraps } from './inventedTraps';

/**
 * The statblocks of the invented books and the truth of every value they print, every word made up: the layout's own
 * kind (the 2024 layout of the fifth edition, its kind line holding size, type and alignment, some printing Gear, some
 * Immunities of damage and of conditions, some a Skills line long enough to wrap onto a second line), and a second kind
 * whose labels the layout's signature does not cover. A book may hold the traps the reviews found (`inventedTraps`).
 */

/** The kind a statblock is: the layout's own, a second one, or the one on the cover set unlike either. */
export type TruthKind = 'a' | 'b' | 'cover';

/** One run of a line: a label in the label font, or a value in the body font that fills `key` where it fills one whole. */
export interface Run {
  readonly text: string;
  readonly label?: boolean;
  readonly key?: string;
  /** Words of its text that fill fields, each as printed and in order: where a value set inside a longer run stands. */
  readonly parts?: readonly { readonly key: string; readonly text: string }[];
  /** Set at the start of the next line, hung as a wrapped value's next line is. */
  readonly wraps?: boolean;
  /** A table's cell: set this far right of the line's start, not after the run before it. */
  readonly cell?: number;
}

export interface Drafted {
  readonly name: string;
  readonly kind: TruthKind;
  readonly lines: readonly (readonly Run[])[];
  readonly values: Readonly<Record<string, FieldValue>>;
}

/** What varies in the statblocks of a book. */
export interface DraftSpec {
  readonly count: number;
  readonly twoKinds: boolean;
  /** How many of the first statblocks print a Gear line. */
  readonly armed: number;
  /** The armed statblocks are the first and the last of the layout's kind, on two pages, not the first few. */
  readonly split: boolean;
  /** A Gear value names a later field's word. */
  readonly laterWord: boolean;
  /** The traps the reviews found are printed. */
  readonly traps: boolean;
}

const FIRST = ['Mire', 'Thorn', 'Ash', 'Glass', 'Hollow', 'Reed', 'Fen', 'Moss'];
const SECOND_A = ['Lantern', 'Heron', 'Crawler', 'Wisp'];
const SECOND_B = ['Ward', 'Sentinel', 'Idol'];
const SIZES = ['Tiny', 'Small', 'Medium', 'Large'];
const ALIGNMENTS = ['Neutral', 'Chaotic Neutral', 'Lawful Evil', 'Unaligned', 'Neutral Good'];
/** No line of two statblocks at one place on two pages alike, which the reading would take for a running head. */
const LANGUAGES = ['Sylvan', 'Common', 'Elvish', 'Draconic', 'Giant'];
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
export const DAMAGES = ['Fire', 'Poison', 'Acid', 'Cold', 'Necrotic'];
const CONDITIONS = ['Poisoned', 'Charmed', 'Frightened', 'Prone'];

const modifier = (score: number): number => Math.floor((score - 10) / 2);
/** The save column prints each ability's modifier. */
const savesOf = (scores: readonly number[]): Record<string, number> => Object.fromEntries(ABILITIES.map((ability, at) => [ability, modifier(scores[at] ?? 10)]));
const signed = (value: number): string => (value < 0 ? `${value}` : `+${value}`);

function scoreLines(scores: readonly number[]): Run[][] {
  const abilities = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
  const cells = abilities.map((ability, at) => `${ability} ${scores[at] ?? 10} ${signed(modifier(scores[at] ?? 10))} ${signed(modifier(scores[at] ?? 10))}`);
  return [[{ text: cells.slice(0, 3).join(' ') }], [{ text: cells.slice(3).join(' ') }]];
}

/** Skills, one of them or four, the four too long for one line of the column. */
function skills(at: number): { readonly text: string; readonly value: Record<string, number> } {
  if (at % 4 !== 3) return { text: `Stealth +${3 + at}`, value: { Stealth: 3 + at } };
  const value = { Insight: 5 + at, Perception: 7 + at, Persuasion: 6 + at, Stealth: 3 + at };
  return { text: Object.entries(value).map(([skill, bonus]) => `${skill} +${bonus}`).join(', '), value };
}

/** Immunities of damage, or of damage and conditions after a semicolon, no two alike, which the reading would take for a running head; none for most. */
function immunities(at: number): Run[] | null {
  const damage = DAMAGES[at % DAMAGES.length] ?? 'Poison';
  const condition = CONDITIONS[Math.floor(at / DAMAGES.length) % CONDITIONS.length] ?? 'Poisoned';
  if (at % 3 === 1) return [{ text: `${damage}; ${condition}`, parts: [{ key: 'damage_immunities', text: damage }, { key: 'condition_immunities', text: condition }] }];
  return at % 5 === 0 ? [{ text: damage, key: 'damage_immunities' }] : null;
}

/** The values a run list sets: each run's key, each part's key. */
function partValues(runs: readonly Run[]): Record<string, string> {
  return Object.fromEntries(runs.flatMap((run) => [...(run.key ? [[run.key, run.text]] : []), ...(run.parts ?? []).map((part) => [part.key, part.text])]));
}

export interface KindAOptions {
  readonly armed: boolean;
  readonly laterWord: boolean;
  readonly traps: boolean;
}

export function kindA(at: number, { armed, laterWord, traps }: KindAOptions): Drafted {
  const name = `${FIRST[at % FIRST.length] ?? 'Mire'} ${SECOND_A[Math.floor(at / FIRST.length) % SECOND_A.length] ?? 'Lantern'}`;
  const [size, alignment] = [SIZES[at % 4] ?? 'Small', ALIGNMENTS[at % 5] ?? 'Neutral'];
  const language = `${LANGUAGES[at % LANGUAGES.length] ?? 'Common'}${at % 2 ? ' and Primordial' : ''}`;
  const scores = [6 + at, 8 + at, 5 + at, 4 + at, 7 + at, 3 + at];
  const gear = laterWord ? `Reed Spear, Languages Primer (${at + 1})` : `Reed Spear, Net (${at + 1})`;
  const [skilled, immune] = [skills(at), immunities(at)];
  const trapped = traps ? kindATraps(at) : null;
  const senses = trapped?.senses ?? [{ text: `Darkvision ${30 + 5 * at} ft.; Passive Perception ${10 + at}`, key: 'senses' }];
  const traits: { name: string; desc: string }[] = [...(trapped?.traits ?? []), ...Array.from({ length: at % 3 }, (_, trait) => ({ name: `Trait ${trait + 1}`, desc: `It glows faintly ${at + trait} times a night.` }))];
  const kindLine: Run = { text: `${size} Fey, ${alignment}`, parts: [{ key: 'size', text: size }, { key: 'type', text: 'Fey' }, { key: 'alignment', text: alignment }] };
  const lines: (readonly Run[])[] = [
    [kindLine],
    [{ text: 'AC', label: true }, { text: `${11 + at}` }, { text: 'Initiative', label: true }, { text: `${signed(at)} (${10 + at})` }],
    [{ text: 'HP', label: true }, trapped?.hp ? { text: trapped.hp } : { text: `${7 + at} (${2 + at}d6)` }],
    [{ text: 'Speed', label: true }, { text: `${20 + at} ft.`, key: 'speed' }],
    ...scoreLines(scores),
    [{ text: 'Skills', label: true }, { text: skilled.text }],
    ...(immune ? [[{ text: traps ? 'Immunities:' : 'Immunities', label: true }, ...immune]] : []),
    ...(armed ? [[{ text: 'Gear', label: true }, { text: gear, key: 'gear' }]] : []),
    [{ text: 'Senses', label: true }, ...senses],
    [{ text: 'Languages', label: true }, { text: language, key: 'languages' }],
    ...(trapped?.stats ?? []),
    [{ text: 'CR', label: true }, { text: `${at + 1} (XP ${100 * (at + 1)}; PB +2)` }],
    ...(trapped?.traitLines ?? []),
    ...traits.slice(trapped?.traits.length ?? 0).map((trait) => [{ text: `${trait.name}.`, label: true }, { text: trait.desc }]),
  ];
  return {
    name,
    kind: 'a',
    lines,
    values: {
      name, size, type: 'Fey', alignment, ac: 11 + at, initiative: at, ...(trapped?.hp ? { hp: trapped.hp } : { hp: 7 + at, hit_dice: `${2 + at}d6` }), speed: `${20 + at} ft.`,
      stats: scores, saves: savesOf(scores), skillsaves: skilled.value, ...partValues(immune ?? []), ...(armed ? { gear } : {}),
      senses: trapped?.sensesValue ?? `Darkvision ${30 + 5 * at} ft.; Passive Perception ${10 + at}`, languages: language, cr: `${at + 1}`,
      ...partValues((trapped?.stats ?? []).flat()), ...(traits.length ? { traits } : {}),
    },
  };
}

/** A kind the layout's signature does not cover: no Initiative, Skills or Senses. */
function kindB(at: number, traps: boolean): Drafted {
  const name = `${FIRST[(at + 3) % FIRST.length] ?? 'Ash'} ${SECOND_B[at % SECOND_B.length] ?? 'Ward'}`;
  const scores = [12 + (at % 5), 9 + (at % 3), 14, 3 + (at % 4), 10, 1 + (at % 2)];
  const language = at % 2 ? 'none' : 'Common';
  const cr = traps ? kindBTraps(at) : null;
  const hit = traps ? diceFirstHitPoints(at) : { runs: [{ text: `${20 + at} (${3 + at}d8)` }], hp: 20 + at, dice: `${3 + at}d8` };
  const kindLine = `${SIZES[(at + 2) % 4] ?? 'Medium'} Construct, ${ALIGNMENTS[(at + 1) % 5] ?? 'Unaligned'}`;
  return {
    name,
    kind: 'b',
    lines: [
      [{ text: kindLine }],
      [{ text: 'AC', label: true }, { text: `${14 + (at % 4)}` }],
      [{ text: 'HP', label: true }, ...hit.runs],
      [{ text: 'Speed', label: true }, { text: `${25 + at} ft.`, key: 'speed' }],
      ...scoreLines(scores),
      [{ text: 'Languages', label: true }, { text: language, key: 'languages' }],
      ...(cr?.lines ?? [[{ text: 'CR', label: true }, { text: `${(at % 4) + 1} (XP ${100 * ((at % 4) + 1)}; PB +2)` }]]),
    ],
    values: {
      name, size: SIZES[(at + 2) % 4] ?? 'Medium', type: 'Construct', alignment: ALIGNMENTS[(at + 1) % 5] ?? 'Unaligned', ac: 14 + (at % 4), hp: hit.hp, ...(hit.dice ? { hit_dice: hit.dice } : {}),
      speed: `${25 + at} ft.`, stats: scores, saves: savesOf(scores), languages: language, cr: cr?.value ?? `${(at % 4) + 1}`,
    },
  };
}

/** The statblocks of a book in the order it prints them: every third one of the second kind where it holds two. */
export function drafts(spec: DraftSpec): Drafted[] {
  const kinds = Array.from({ length: spec.count }, (_, at) => (spec.twoKinds && at % 3 === 2 ? 'b' : 'a'));
  const ownCount = kinds.filter((kind) => kind === 'a').length;
  const armedAt = (a: number): boolean => (spec.split ? a === 0 || a === ownCount - 1 : a < spec.armed);
  let [a, b] = [0, 0];
  return kinds.map((kind) => (kind === 'b' ? kindB(b++, spec.traps) : kindA(a, { armed: armedAt(a++), laterWord: spec.laterWord, traps: spec.traps })));
}
