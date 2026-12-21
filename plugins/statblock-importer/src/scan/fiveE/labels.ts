import type { FiveEBonus, FiveEFields } from '../scanTypes';
import { ENTRY } from './entries';
import { headingOf } from './headings';
import type { ReadLine } from './lines';
import { signed } from './numbers';
import { distance } from './textDistance';
import { tidy } from './tidy';

/** The labelled lines between the ability table and the body. */
export type LabelKey = 'skills' | 'damage_vulnerabilities' | 'damage_resistances' | 'immunities' | 'gear' | 'senses' | 'languages' | 'cr';

const LABELS: readonly (readonly [string, LabelKey])[] = [
  ['Skills', 'skills'], ['Vulnerabilities', 'damage_vulnerabilities'], ['Resistances', 'damage_resistances'], ['Immunities', 'immunities'],
  ['Gear', 'gear'], ['Senses', 'senses'], ['Languages', 'languages'], ['CR', 'cr'],
];
const PLAIN_LABELS = ['damage_vulnerabilities', 'damage_resistances', 'gear', 'senses', 'languages'] as const;
const CONDITIONS: readonly string[] = [
  'blinded', 'charmed', 'deafened', 'exhaustion', 'frightened', 'grappled', 'incapacitated', 'invisible', 'paralyzed', 'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious',
];

export type LabelledLines = Partial<Record<LabelKey, string>>;

/** The label a line begins with and what follows it; a long label may be misread by a letter or two. */
export function labelOf(text: string): { key: LabelKey; rest: string } | null {
  // Some statblocks spell the label out ("Challenge 21 (XP …)").
  const challenge = /^(?:C\s?R|Challenge)\s*(?=[\dOolI]|None)(.*)$/.exec(text) ?? /^(?:C\s?R|Challenge)(\S{0,3}\s*\(XP.*)$/.exec(text);
  if (challenge) return { key: 'cr', rest: challenge[1] ?? '' };
  const match = /^([A-Z][A-Za-z]{1,15})\b[.:]?\s*(.*)$/.exec(text);
  if (!match) return null;
  const word = (match[1] ?? '').toLowerCase();
  for (const [label, key] of LABELS) {
    const off = distance(word, label.toLowerCase());
    if (off === 0 || (label.length >= 5 && off <= 1) || (label.length >= 9 && off <= 2)) return { key, rest: match[2] ?? '' };
  }
  return null;
}

/**
 * The label a line of the statblock begins with; a line that runs on from the one above has none.
 * A label whose capital read small ("skills") is one where the embedded layer has the same label.
 */
export function labelOfLine(line: ReadLine): { key: LabelKey; rest: string } | null {
  if (line.indented) return null;
  const own = labelOf(line.text);
  if (own || !/^[a-z]/.test(line.text)) return own;
  const capital = labelOf(line.text.charAt(0).toUpperCase() + line.text.slice(1));
  return capital && labelOf(line.layerText)?.key === capital.key ? capital : null;
}

/**
 * The labelled lines from `start` on, each with the lines it runs over (`read`, by label), and the
 * index of the first line after them. The challenge rating is the last of them.
 */
export function readLabelled(lines: readonly ReadLine[], start: number, pitch: number): { labelled: LabelledLines; next: number; read: Partial<Record<LabelKey, ReadLine[]>> } {
  const labelled: LabelledLines = {};
  const read: Partial<Record<LabelKey, ReadLine[]>> = {};
  const took = (key: LabelKey, line: ReadLine): void => {
    (read[key] ??= []).push(line);
  };
  let last: LabelKey | null = null;
  let i = start;
  for (let line = lines[i]; line; line = lines[i]) {
    const label = labelOfLine(line);
    if (label) {
      labelled[label.key] = label.rest;
      took(label.key, line);
      last = label.key;
      i++;
      if (label.key !== 'cr') continue;
      for (let more = lines[i]; more && more.gap < pitch * 1.3 && !headingOf(more.text) && !ENTRY.test(more.text); more = lines[i]) {
        labelled.cr = `${labelled.cr ?? ''} ${more.text}`;
        took('cr', more);
        i++;
      }
      break;
    }
    if (headingOf(line.text) || !last || line.gap > pitch * 1.3 || (ENTRY.test(line.text) && line.x0 < line.width * 0.04)) break;
    labelled[last] = `${labelled[last] ?? ''} ${line.text}`;
    took(last, line);
    i++;
  }
  return { labelled, next: i, read };
}

function readSkills(text: string): FiveEBonus[] {
  const out: FiveEBonus[] = [];
  for (const part of text.split(/,\s*/)) {
    const match = /^(.*?)\s*([+\-\u2014\u2013\u2212]?\s*[\dlIO]+)\s*$/.exec(part.trim());
    const bonus = match ? signed(match[2] ?? '') : null;
    if (match && bonus) out.push({ [(match[1] ?? '').trim().toLowerCase().replace(/\s+/g, '_')]: (bonus.sign || 1) * bonus.n });
  }
  return out;
}

function isCondition(word: string): boolean {
  return CONDITIONS.some((condition) => distance(condition, word.toLowerCase().replace(/[^a-z]/g, '')) <= 1);
}

function firstWord(text: string): string {
  return text.split(/[,\s]/)[0] ?? '';
}

/** "Fire, Poison; Charmed, Poisoned": damage types before the semicolon, conditions after it, or only one of the two. */
function splitImmunities(text: string): Pick<FiveEFields, 'damage_immunities' | 'condition_immunities'> {
  const halves = text.split(/\s*;\s*/);
  if (halves.length === 2) return { damage_immunities: (halves[0] ?? '').trim(), condition_immunities: (halves[1] ?? '').trim() };
  const colon = /^(.*?)\s*[:.]\s*([A-Z].*)$/.exec(text);
  if (colon && isCondition(firstWord(colon[2] ?? '')) && !isCondition(firstWord(colon[1] ?? ''))) {
    return { damage_immunities: (colon[1] ?? '').trim(), condition_immunities: (colon[2] ?? '').trim() };
  }
  return isCondition(firstWord(text)) ? { condition_immunities: text.trim() } : { damage_immunities: text.trim() };
}

function withoutTrailingMarks(text: string): string {
  return tidy(text).replace(/\s*[:;,]+$/, '');
}

/** The fields the labelled lines give, but for the challenge rating. */
export function labelFields(labelled: LabelledLines): FiveEFields {
  const fields: FiveEFields = {};
  for (const key of PLAIN_LABELS) {
    const text = labelled[key];
    if (text) fields[key] = withoutTrailingMarks(text);
  }
  if (labelled.immunities) Object.assign(fields, splitImmunities(withoutTrailingMarks(labelled.immunities)));
  if (labelled.skills) fields.skillsaves = readSkills(labelled.skills);
  return fields;
}
