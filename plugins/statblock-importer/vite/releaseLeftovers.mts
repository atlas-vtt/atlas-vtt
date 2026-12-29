import { BUILT_IN_TEMPLATES } from '../src/atlasModel/statblocks/presets';
import { de } from '../src/i18n/locales/de';
import { extractingTexts as deExtracting } from '../src/i18n/locales/de/extracting';
import { en } from '../src/i18n/locales/en';
import { extractingTexts as enExtracting } from '../src/i18n/locales/en/extracting';
import { es } from '../src/i18n/locales/es';
import { extractingTexts as esExtracting } from '../src/i18n/locales/es/extracting';
import { fr } from '../src/i18n/locales/fr';
import { extractingTexts as frExtracting } from '../src/i18n/locales/fr/extracting';
import { it } from '../src/i18n/locales/it';
import { extractingTexts as itExtracting } from '../src/i18n/locales/it/extracting';
import { pt } from '../src/i18n/locales/pt';
import { extractingTexts as ptExtracting } from '../src/i18n/locales/pt/extracting';
import { ru } from '../src/i18n/locales/ru';
import { extractingTexts as ruExtracting } from '../src/i18n/locales/ru/extracting';
import { zh } from '../src/i18n/locales/zh';
import { extractingTexts as zhExtracting } from '../src/i18n/locales/zh/extracting';
import type { Message, Translation } from '../src/i18n/types';
import { SRD_MONSTER_NAMES } from '../src/scan/fiveE/knownNames';

/**
 * What a build that extracts no statblocks must not contain: the recogniser's loader, Atlas's statblock templates and
 * their licence texts, the names of the SRD's statblocks, any extracting locale module, and the texts only extraction
 * shows across every registered locale.
 */

const RECOGNISER = ['tesseract-core-simd-lstm', 'TessBaseAPI'];
/** One SRD name in a bundle can be a word of its own ("Bat"); the list leaves many. */
const MAX_SRD_NAMES = 5;
/** Shorter texts can be words of anything else. */
const MIN_TEXT_LENGTH = 16;
const EXTRACTING_LOCALE_MODULE = /(?:^|\/)src\/i18n\/locales\/[^/]+\/extracting(?:\/|\.|$)/;

const LOCALES: readonly { readonly all: Translation; readonly extracting: Translation }[] = [
  { all: en, extracting: enExtracting },
  { all: de, extracting: deExtracting },
  { all: es, extracting: esExtracting },
  { all: fr, extracting: frExtracting },
  { all: it, extracting: itExtracting },
  { all: pt, extracting: ptExtracting },
  { all: ru, extracting: ruExtracting },
  { all: zh, extracting: zhExtracting },
];

function forms(message: Message): string[] {
  return typeof message === 'string' ? [message] : Object.values(message).filter((form): form is string => typeof form === 'string');
}

const releaseForms = new Set(LOCALES.flatMap(({ all, extracting }) => (
  Object.entries(all).flatMap(([key, message]) => (key in extracting || message === undefined ? [] : forms(message)))
)));
const releaseTexts = [...releaseForms];
/** A text that begins or lies within one the release shows ("Import statblocks", "Import statblocks with art") proves nothing. */
const inReleaseText = (text: string): boolean => releaseTexts.some((shown) => shown.includes(text));
const extractionForms = [...new Set(LOCALES.flatMap(({ extracting }) => (
  Object.values(extracting).flatMap((message) => (message === undefined ? [] : forms(message)))
)).filter((text) => text.length >= MIN_TEXT_LENGTH && !inReleaseText(text)))];
const templateTexts = BUILT_IN_TEMPLATES.flatMap(({ name, template }) => [name, template.source?.attribution, template.source?.trademarkNotice])
  .filter((text): text is string => typeof text === 'string' && text.length >= MIN_TEXT_LENGTH);

/** `text` as it stands in `code`, raw or as a double-quoted string literal escapes it. */
function holds(code: string, text: string): boolean {
  return code.includes(text) || code.includes(JSON.stringify(text).slice(1, -1));
}

/** Extracting-only locale modules that contributed rendered code to a release chunk. */
export function extractingLocaleModules(modules: Readonly<Record<string, { readonly renderedLength: number }>>): string[] {
  return Object.entries(modules)
    .filter(([id, mod]) => mod.renderedLength > 0 && EXTRACTING_LOCALE_MODULE.test(id.split('?')[0]!.replace(/\\/g, '/')))
    .map(([id]) => id.split('?')[0]!);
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
