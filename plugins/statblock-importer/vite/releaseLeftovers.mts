import { BUILT_IN_TEMPLATES } from '../src/atlasModel/statblocks/presets';
import { en } from '../src/i18n/locales/en';
import { extractingTexts } from '../src/i18n/locales/en/extracting';
import type { Message } from '../src/i18n/types';
import { SRD_MONSTER_NAMES } from '../src/scan/fiveE/knownNames';

/**
 * What a build that extracts no statblocks must not contain: the recogniser's loader, Atlas's statblock templates and
 * their licence texts, the names of the SRD's statblocks, and the texts only extraction shows.
 */

const RECOGNISER = ['tesseract-core-simd-lstm', 'TessBaseAPI'];
/** One SRD name in a bundle can be a word of its own ("Bat"); the list leaves many. */
const MAX_SRD_NAMES = 5;
/** Shorter texts can be words of anything else. */
const MIN_TEXT_LENGTH = 16;

function forms(message: Message): string[] {
  return typeof message === 'string' ? [message] : Object.values(message).filter((form): form is string => typeof form === 'string');
}

const releaseForms = new Set(Object.entries(en).flatMap(([key, message]) => (key in extractingTexts || message === undefined ? [] : forms(message))));
const extractionForms = Object.values(extractingTexts).flatMap(forms).filter((text) => text.length >= MIN_TEXT_LENGTH && !releaseForms.has(text));
const templateTexts = BUILT_IN_TEMPLATES.flatMap(({ name, template }) => [name, template.source?.attribution, template.source?.trademarkNotice])
  .filter((text): text is string => typeof text === 'string' && text.length >= MIN_TEXT_LENGTH);

/** `text` as it stands in `code`, raw or as a double-quoted string literal escapes it. */
function holds(code: string, text: string): boolean {
  return code.includes(text) || code.includes(JSON.stringify(text).slice(1, -1));
}

/** What of extraction `code`, a bundle of the build that extracts no statblocks, still holds; empty where nothing. */
export function releaseLeftovers(code: string): string[] {
  const found: string[] = [];
  const recogniser = RECOGNISER.filter((marker) => code.includes(marker));
  if (recogniser.length) found.push(`the recogniser's loader (${recogniser.join(', ')})`);
  const templates = templateTexts.filter((text) => holds(code, text));
  if (templates.length) found.push(`statblock templates or their licence texts (${templates.slice(0, 3).map((text) => text.slice(0, 40)).join(' | ')})`);
  const names = SRD_MONSTER_NAMES.filter((name) => code.includes(JSON.stringify(name)));
  if (names.length > MAX_SRD_NAMES) found.push(`${names.length} names of the SRD's statblocks (${names.slice(0, 3).join(', ')})`);
  const texts = extractionForms.filter((text) => holds(code, text));
  if (texts.length) found.push(`texts only extraction shows (${texts.slice(0, 3).join(' | ')})`);
  return found;
}
