import type { FieldValue, StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { readSchema, type SchemaRead } from '../bookSchema/bookSchema';
import { bookTemplates, type BookTemplates } from '../bookSchema/bookTemplates';
import type { FrameCorrection, PrintedPlace, SchemaBlock, TokenRole, TokenValues } from '../bookSchema/schemaTypes';
import type { SchemaStatblock } from '../bookSchema/writeStatblock';
import type { BookLine } from '../detect/detectTypes';
import type { GlyphsOf } from '../bookSchema/frameWords';
import { framed } from '../scanJob/book/ground';
import { plainDoubt } from '../scanJob/doubtKind';
import { wholePoints, type FieldRegions } from '../scanJob/fieldRegions';
import type { ReadStatblock } from '../scanJob/scanJobTypes';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { BookSchema, OwnReading } from './bookSchemaRecord';
import { mayHoldTwo, writtenAlike } from './doubledFrames';
import { openTokens, printDoubts } from './printDoubts';
import { withFittingTypes, withSigns, withUsualHeadings } from './fittingValues';
import { steadyRandom, withStableIds } from './stableTemplates';
import { printedKeys, TOKEN_FIELDS, tokenNumbers, withTokenFields } from './tokenFields';

/**
 * The statblocks of a Book read in their frames by what the Book prints, as every reader hands its statblocks on: values
 * under the keys of a template made from the Book, where each was read, its doubts, and beside them the token's numbers.
 */

export interface OwnRead {
  readonly schema: BookSchema;
  /** One per frame, in the frames' order. */
  readonly statblocks: readonly ReadStatblock[];
}

/** The templates and values of the statblocks, frames of two apart (`writtenAlike`); no printed line stands under a key Atlas has a use of its own for. */
function madeOf(own: OwnReading, blocks: readonly SchemaBlock[], tokens: readonly TokenValues[]): BookTemplates {
  const templates: StatblockTemplate[] = [];
  const statblocks: BookTemplates['statblocks'][number][] = [];
  let keys = own.schema?.keys ?? {};
  for (const members of writtenAlike(blocks)) {
    const alike = members.flatMap((at) => blocks[at] ?? []);
    const taken = members.map((at) => tokens[at] ?? {});
    const first = bookTemplates(own.name, alike, keys, steadyRandom(), taken);
    const moved = printedKeys(first.keys);
    const made = moved === first.keys ? first : bookTemplates(own.name, alike, moved, steadyRandom(), taken);
    members.forEach((at, index) => {
      const statblock = made.statblocks[index];
      if (statblock) statblocks[at] = { ...statblock, template: statblock.template + templates.length };
    });
    templates.push(...made.templates);
    keys = made.keys;
  }
  return { templates, statblocks, keys };
}

/** Where the values stand on the statblock's first page, and on each further one. */
function regionsOf(places: Readonly<Record<string, readonly PrintedPlace[]>>, first: number): Pick<ReadStatblock, 'regions' | 'regionsBeyond'> {
  const pages = new Map<number, Record<string, FieldRegions[string]>>();
  for (const [path, own] of Object.entries(places)) for (const { page, rects } of own) {
    const regions = pages.get(page) ?? {};
    regions[path] = [...(regions[path] ?? []), ...rects.map(wholePoints)];
    pages.set(page, regions);
  }
  const { [first]: regions, ...beyond } = Object.fromEntries(pages) as Record<number, FieldRegions>;
  return { ...(regions ? { regions } : {}), ...(Object.keys(beyond).length > 0 ? { regionsBeyond: beyond } : {}) };
}

/**
 * The Book read through what the user said, a token's numbers by their last word on each. Two layouts of a book name their
 * hit points each their own way: a statblock that word finds nothing in, or that they spoke of itself before, has its
 * number by the words before it, down to its label.
 */
function readSaid(corrections: readonly FrameCorrection[], read: (corrections: readonly FrameCorrection[]) => SchemaRead): SchemaRead {
  const said = read(corrections);
  const last = new Map(corrections.flatMap((each) => (each.correction.kind === 'role' ? [[each.correction.role, each] as const] : [])));
  const roles = [...last].filter(([, { correction }]) => correction.kind === 'role' && correction.at !== null);
  if (roles.length === 0) return said;
  const spoken = corrections.flatMap(({ correction }) => (correction.kind === 'role' ? [correction.role] : []));
  const twice = [...last.keys()].filter((role) => spoken.indexOf(role) < spoken.lastIndexOf(role));
  // A role spoken of once is so in every reading but the last, which has none: its words are cut alike.
  const earlier = corrections.filter((each) => each.correction.kind !== 'role' || last.get(each.correction.role) !== each || (twice.length > 0 && !twice.includes(each.correction.role)));
  const before = readSaid(earlier, read).tokens;
  const spokenOf = (role: TokenRole, at: number): boolean => earlier.some(({ frame, correction }) => frame === at && correction.kind === 'role' && correction.role === role);
  return { ...said, tokens: said.tokens.map((own, at) => ({ ...own, ...Object.fromEntries(roles.flatMap(([role, { frame }]) => {
    const was = before[at]?.[role];
    return was && ((own[role]?.value ?? null) === null || (frame !== at && was.value !== null && spokenOf(role, at))) ? [[role, was]] : [];
  })) })) };
}

/** The printed value each of the token's numbers was read from, by path. */
function sourcesOf(tokens: TokenValues, { places }: SchemaStatblock): Record<string, string> {
  const at = (own: readonly PrintedPlace[]): string => JSON.stringify(own);
  return Object.fromEntries(TOKEN_FIELDS.flatMap(({ role, key }) => {
    const token = tokens[role];
    const path = token && Object.keys(places).find((each) => at(places[each] ?? []) === at(token.places));
    return path === undefined ? [] : [[key, path]];
  }));
}

/** The name, the token's numbers, then what the Book prints; a statblock no name was read for has none, and a number only the token's field shows is written there alone. */
function fieldsOf(written: Readonly<Record<string, FieldValue>>, tokens: TokenValues, template: StatblockTemplate): Readonly<Record<string, FieldValue>> {
  const { name = '', ...rest } = written;
  const shown = new Set(template.fields.map((field) => field.key));
  return { ...(name === '' ? {} : { name }), ...tokenNumbers(tokens), ...Object.fromEntries(Object.entries(rest).filter(([key]) => shown.has(key))) };
}

export function readBySchema(lines: readonly BookLine[], frames: readonly BoxedStatblock[], glyphs: GlyphsOf, own: OwnReading, corrections: readonly FrameCorrection[] = []): OwnRead {
  const { blocks, tokens } = readSaid(corrections, (said) => readSchema(lines, frames, glyphs, said));
  const made = madeOf(own, blocks, tokens);
  const tokensOf = (kind: number): TokenValues[] => made.statblocks.flatMap((statblock, at) => (statblock.template === kind ? [tokens[at] ?? {}] : []));
  const valuesOf = (kind: number): Readonly<Record<string, FieldValue>>[] => made.statblocks.flatMap((statblock) => (statblock.template === kind ? [statblock.fields] : []));
  const headingsOf = (kind: number): Set<string>[] => made.statblocks.flatMap((statblock, at) => (statblock.template === kind ? [new Set((blocks[at]?.items ?? []).flatMap((item) => (item.kind === 'heading' ? [item.value] : [])))] : []));
  const templates = withStableIds(own.name, made.templates.map((template, kind) => withTokenFields(withUsualHeadings(withFittingTypes(template, valuesOf(kind)), headingsOf(kind)), tokensOf(kind), made.keys, own.labels)), own.schema?.templates ?? []);
  const statblocks = frames.map((frame, at): ReadStatblock => {
    const place = framed(frame) ?? { page: 0, rect: [0, 0, 0, 0] };
    const written = made.statblocks[at];
    const template = templates[written?.template ?? 0];
    const id = `statblock-${at}`;
    if (!written || !template || (blocks[at]?.items ?? []).every((item) => item.value === '')) return { id, ...place, fields: {}, doubts: [plainDoubt('box-not-read')], ...(templates[0] ? { templateId: templates[0].id } : {}) };
    const numbers = tokens[at] ?? {};
    const places = { ...written.places, ...Object.fromEntries(TOKEN_FIELDS.flatMap(({ role, key }) => (numbers[role] ? [[key, numbers[role].places]] : []))) };
    const sources = sourcesOf(numbers, written);
    return {
      id,
      ...place,
      fields: fieldsOf(withSigns(written.fields, template), numbers, template),
      doubts: [...(blocks[at] && mayHoldTwo(blocks[at]) ? [plainDoubt('box-of-two')] : []), ...openTokens(numbers), ...printDoubts(written.doubts)],
      ...regionsOf(places, place.page),
      ...(Object.keys(sources).length > 0 ? { tokenSources: sources } : {}),
      templateId: template.id,
    };
  });
  return { schema: { templates, keys: made.keys }, statblocks };
}
