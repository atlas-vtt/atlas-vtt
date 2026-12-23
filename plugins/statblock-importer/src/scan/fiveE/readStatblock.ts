import type { FiveEFields, ReadContext, ScanFlag, ScanPart, ScanRecord } from '../scanTypes';
import { wordCounts } from '../vocabulary';
import { isAbilityRow, readAbilityTable, TABLE_HEADING } from './abilityTable';
import { readArmor, readHitPoints, readInitiative } from './armorAndHitPoints';
import { readChallenge, type ChallengeLooks } from './challenge';
import { bodyItems, readEntries } from './entries';
import { Places, placeLabelled, placeSections, placeTable, type FieldPlaces } from './fieldPlaces';
import { headingOf, resolveHeadings } from './headings';
import { labelFields, labelOf, labelOfLine, readLabelled } from './labels';
import { voteLines } from './lineVote';
import { flatten, pitchOf, type ReadLine } from './lines';
import { Looks, spanOf, type WantedLook } from './looks';
import { nameConfidence, nameText, nameWords, settleSeenName } from './names';
import type { PartialReading } from './partialReading';
import { numberAfter, wordsAfter } from './places';
import { tidy } from './tidy';
import type { WordChange } from './wordVote';
import { readTypeLine, sizeOf } from './typeLine';

/** A statblock as read, with the lines it was read from. */
export interface StatblockReading extends ScanRecord {
  readonly lines: readonly ReadLine[];
  /** The words of running text that the word vote replaced. */
  readonly changes: readonly WordChange[];
  /** The places of what the reading could not make sure of and no second look was taken at yet, in pixels of the page raster. */
  readonly wanted: readonly WantedLook[];
  /** Where each value was read. */
  readonly places: FieldPlaces;
}

/** A reading that went on over some lines; `next` is the first line after them. */
interface Step extends PartialReading {
  readonly next: number;
}

const HIT_POINTS = /^H\s?P\b/i;
const HIT_POINTS_LABEL = /^H\s?P\s*/i;
const ARMOR_LABEL = /^A\s?C\s*/i;
const INITIATIVE_LABEL = /^Init\w*\s*/i;
/** The lines of the head that are a label and numbers: armour class, initiative, hit points. */
const HEAD_NUMBERS = /^(?:A\s?C|H\s?P|Init)/i;
const SPEED = /^Spe+d\b/i;
const SPEED_LABEL = /^Spe+d\s*/i;
/** A line no further below the last than this many line pitches still belongs to it. */
const SAME_PARAGRAPH = 1.3;
const MOST_TABLE_LINES = 6;

/** The line every statblock has: "AC 15", with the initiative beside it or the hit points below. */
function armorLineAt(lines: readonly ReadLine[]): number {
  return lines.findIndex((line, index) => /^A\s?C\s*[\dlIO]/.test(line.text)
    || /^A\s?C\S{0,2}\s+Init/i.test(line.text)
    || (/^A\s?C\b/.test(line.text) && HIT_POINTS.test(lines[index + 1]?.text ?? '')));
}

/** The line that begins with a size, at most three lines above the armour class. */
function typeLineAt(lines: readonly ReadLine[], armorAt: number): number {
  for (let i = armorAt - 1; i >= Math.max(0, armorAt - 3); i--) {
    if (sizeOf(lines[i]?.text ?? '')) return i;
  }
  return -1;
}

/** The name, which stands above the type line, and the type line itself. */
function readHead(lines: readonly ReadLine[], armorAt: number, context: ReadContext, looks: Looks, places: Places): PartialReading {
  const fields: FiveEFields = {};
  const flags: ScanFlag[] = [];
  const typeAt = typeLineAt(lines, armorAt);
  const nameLine = lines[(typeAt >= 0 ? typeAt : armorAt) - 1];
  if (nameLine) {
    const ownWords = wordCounts(lines.slice(armorAt + 1).map((line) => line.text));
    const place = spanOf(nameWords(nameLine));
    const settled = settleSeenName(nameText(nameLine), nameLine.layerText, { ...context, ownWords }, nameConfidence(nameLine), [looks.at(place, 'name'), looks.at(place, 'raw')]);
    fields.name = settled.name;
    places.lines(['name'], [nameLine]);
    if (!settled.sure) flags.push('name-unverified');
  } else flags.push('no-name');
  const typeLine = lines[typeAt];
  if (typeLine) {
    const typed = readTypeLine(typeLine.text);
    Object.assign(fields, typed);
    places.lines(Object.keys(typed), [typeLine]);
  } else flags.push('no-meta');
  return { fields, flags };
}

/** "AC 15 Initiative +7 (17)"; the initiative may stand on a line of its own below. */
function readArmorLine(lines: readonly ReadLine[], at: number, looks: Looks, places: Places): Step {
  const line = lines[at];
  const match = /^A\s?C\s*(.*?)\s*(?:Init\w*\s*(.*))?$/i.exec(line?.text ?? '');
  const words = line?.words ?? [];
  const initiativeAt = words.findIndex((word) => INITIATIVE_LABEL.test(word.text));
  const armorWords = wordsAfter(initiativeAt < 0 ? words : words.slice(0, initiativeAt), ARMOR_LABEL);
  const armor = readArmor(match?.[1] ?? '', line?.layerText ?? '', looks.at(spanOf(armorWords)));
  if (line) places.words(['ac'], line.part, armorWords);
  let next = at + 1;
  let initiativeText = match?.[2];
  let initiativeWords = initiativeAt < 0 ? [] : words.slice(initiativeAt);
  if (initiativeText === undefined) {
    const below = /^Init\w*\s*(.*)$/i.exec(lines[next]?.text ?? '');
    if (below) {
      initiativeText = below[1] ?? '';
      initiativeWords = [...(lines[next]?.words ?? [])];
      next++;
    }
  }
  if (initiativeText === undefined) return { ...armor, next };
  const initiativePlace = wordsAfter(initiativeWords, INITIATIVE_LABEL);
  const initiativeLine = lines[next - 1];
  if (initiativeLine) places.words(['initiative'], initiativeLine.part, initiativePlace);
  const initiative = readInitiative(initiativeText, line?.layerText ?? '', looks.at(spanOf(initiativePlace)));
  return { fields: { ...armor.fields, ...initiative.fields }, flags: [...armor.flags, ...initiative.flags], next };
}

/** The hit points; a companion's run over more than one line. */
function readHitPointLines(lines: readonly ReadLine[], at: number, pitch: number, looks: Looks, places: Places): Step {
  const first = lines[at];
  if (!first || !HIT_POINTS.test(first.text)) return { fields: {}, flags: ['no-hp'], next: at };
  let next = at + 1;
  let text = first.text.replace(HIT_POINTS_LABEL, '');
  for (let line = lines[next]; line && !SPEED.test(line.text) && !TABLE_HEADING.test(line.text) && line.gap < pitch * SAME_PARAGRAPH; line = lines[next]) {
    text += ` ${line.text}`;
    next++;
  }
  places.lines(['hp', 'hit_dice'], lines.slice(at, next));
  return { ...readHitPoints(text, looks.at(spanOf(wordsAfter(first.words, HIT_POINTS_LABEL)))), next };
}

/** The speed, which may wrap. */
function readSpeedLines(lines: readonly ReadLine[], at: number, pitch: number, places: Places): Step {
  const first = lines[at];
  if (!first || !SPEED.test(first.text)) return { fields: {}, flags: ['no-speed'], next: at };
  let next = at + 1;
  let text = first.text.replace(SPEED_LABEL, '');
  for (let line = lines[next]; line && !TABLE_HEADING.test(line.text) && !isAbilityRow(line) && line.gap < pitch * SAME_PARAGRAPH; line = lines[next]) {
    text += ` ${line.text}`;
    next++;
  }
  places.lines(['speed'], lines.slice(at, next));
  return { fields: { speed: tidy(text) }, flags: [], next };
}

/** The ability table's lines: everything up to the first labelled line or heading. */
function tableLines(lines: readonly ReadLine[], at: number): { table: ReadLine[]; next: number } {
  const table: ReadLine[] = [];
  let next = at;
  for (let line = lines[next]; line && !labelOf(line.text) && !labelOfLine(line) && !headingOf(line.text) && table.length < MOST_TABLE_LINES; line = lines[next]) {
    table.push(line);
    next++;
  }
  return { table, next };
}

/** The second looks at the three numbers of the challenge line. */
function challengeLooks(line: ReadLine | undefined, looks: Looks): ChallengeLooks {
  const words = line?.words ?? [];
  return {
    rating: looks.at(spanOf(wordsAfter(words, /^(?:C\s?R|Challenge)\s*/, /XP/i).slice(0, 1))),
    xp: looks.at(numberAfter(words, /XP/i)),
    bonus: looks.at(numberAfter(words, /PB/i)),
  };
}

/**
 * Reads one statblock of the 2024 rules from the parts of its box: the name and type line, armour
 * class, initiative, hit points and speed, the ability table, the labelled lines down to the
 * challenge rating, and the entries of each section. Whatever could not be made sure of is flagged.
 *
 * A number that stays in doubt is held to the second look taken at its place, where the parts bring
 * one; the places they bring none for are handed back as `wanted`.
 */
export function readStatblock(parts: readonly ScanPart[], context: ReadContext = {}): StatblockReading {
  const read = flatten(parts);
  const armorAt = armorLineAt(read);
  if (armorAt < 0) return { fields: {}, flags: ['no-ac'], lines: read, changes: [], wanted: [], places: {} };
  const looks = new Looks(parts);
  // from the type line on the words are held to the layer and the book; the name is display type, and the head's numbers check themselves
  const typeAt = typeLineAt(read, armorAt);
  const { lines, changes } = voteLines(read, (line, index) => index >= (typeAt >= 0 ? typeAt : armorAt) && !HEAD_NUMBERS.test(line.text), context.bothReadings ?? null, looks);
  const pitch = pitchOf(lines);
  const fields: FiveEFields = {};
  const flags: ScanFlag[] = [];
  const take = (reading: PartialReading): void => {
    Object.assign(fields, reading.fields);
    flags.push(...reading.flags);
  };
  const places = new Places();
  take(readHead(lines, armorAt, context, looks, places));
  const armor = readArmorLine(lines, armorAt, looks, places);
  take(armor);
  const hitPoints = readHitPointLines(lines, armor.next, pitch, looks, places);
  take(hitPoints);
  const speed = readSpeedLines(lines, hitPoints.next, pitch, places);
  take(speed);
  const { table, next: labelsAt } = tableLines(lines, speed.next);
  placeTable(places, table);
  const { labelled, next: bodyAt, read: labelLines } = readLabelled(lines, labelsAt, pitch);
  placeLabelled(places, labelLines);
  Object.assign(fields, labelFields(labelled));
  const challengeLine = lines.slice(labelsAt, bodyAt).find((line) => !line.indented && labelOf(line.text)?.key === 'cr');
  const challenge = labelled.cr === undefined ? null : readChallenge(labelled.cr, challengeLooks(challengeLine, looks));
  if (challenge?.cr != null) fields.cr = challenge.cr;
  if (challenge) flags.push(...challenge.flags);
  else flags.push('no-cr');
  const scores = readAbilityTable(table, challenge?.proficiency ?? null, looks);
  fields.stats = scores.stats;
  if (scores.saves.length) fields.saves = scores.saves;
  flags.push(...scores.flags);
  const body = resolveHeadings(bodyItems(lines.slice(bodyAt), pitch), looks);
  flags.push(...body.flags);
  take(readEntries(body.items, pitch));
  placeSections(places, body.items);
  return { fields, flags, lines, changes, wanted: looks.wanted(), places: places.result() };
}
