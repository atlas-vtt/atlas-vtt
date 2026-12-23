import { literalText } from '../../src/profiles/fieldHints';
import type { FieldHint, ProfilePattern, ReadingProfile } from '../../src/profiles/profileTypes';

/** The strings of a profile the text checks read: what may come from a book, and the field hints. */

function readersOf(profile: ReadingProfile): ProfilePattern[] {
  return profile.variants.flatMap((variant) => [
    ...variant.labels.flatMap((rule) => (rule.reader ? [rule.reader] : [])),
    ...variant.slots.flatMap((rule) => (rule.reader ? [rule.reader] : [])),
    ...variant.rareLabels.map((rule) => rule.reader),
  ]);
}

/** Label and heading words and the literal text of reader patterns: everything a book could have printed. */
export function bookWordsOf(profile: ReadingProfile): string[] {
  const texts: string[] = [...profile.recognise.labels, ...profile.fieldOrder.flatMap((entry) => entry.labels), ...profile.meaningHints.map((entry) => entry.label)];
  for (const variant of profile.variants) {
    texts.push(...variant.signature, ...variant.labels.map((rule) => rule.label));
    texts.push(...variant.entries.flatMap((rule) => (rule.head === null ? [] : [rule.head])), ...variant.rareLabels.flatMap((rule) => (rule.after === null ? [] : [rule.after])));
  }
  texts.push(...readersOf(profile).map((reader) => literalText(reader.pattern).trim()).filter(Boolean));
  return texts;
}

/** The labels of field hints: words of the template the profile was saved with, not of the book. */
export function hintLabelsOf(profile: ReadingProfile): string[] {
  const hints: FieldHint[] = readersOf(profile).flatMap((reader) => reader.fields);
  for (const variant of profile.variants) {
    hints.push(...variant.labels.flatMap((rule) => (rule.target ? [rule.target] : [])), ...variant.slots.flatMap((rule) => [...(rule.target ? [rule.target] : []), ...(rule.tail ? [rule.tail.target] : [])]));
    hints.push(...variant.entries.flatMap((rule) => (rule.target ? [rule.target] : [])), ...(variant.rest ? [variant.rest] : []), ...(variant.freeText ? [variant.freeText.target] : []));
  }
  return hints.map((hint) => hint.label);
}
