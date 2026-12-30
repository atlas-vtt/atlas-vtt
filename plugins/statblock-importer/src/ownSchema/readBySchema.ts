import type { FieldValue, StatblockTemplate } from '../atlasModel/statblocks/model/templateTypes';
import { schemaReader } from '../bookSchema/bookSchema';
import { bookTemplates, type BookTemplates } from '../bookSchema/bookTemplates';
import type { FrameCorrection, PrintedPlace, SchemaBlock, TokenValues } from '../bookSchema/schemaTypes';
import { withStretched } from '../bookSchema/stretchedSheets';
import type { SchemaStatblock } from '../bookSchema/writeStatblock';
import type { BookLine } from '../detect/detectTypes';
import type { GlyphsOf } from '../bookSchema/frameWords';
import { framed } from '../scanJob/book/ground';
import { detailDoubt, plainDoubt } from '../scanJob/doubtKind';
import { changedNumbers } from './numberGuard';
import { wholePoints, type FieldRegions } from '../scanJob/fieldRegions';
import type { ReadStatblock } from '../scanJob/scanJobTypes';
import type { BoxedStatblock } from '../textReader/teach/boxes/boxTypes';
import type { BookSchema, OwnReading } from './bookSchemaRecord';
import { mayHoldTwo, writtenAlike } from './doubledFrames';
import { openTokens, printDoubts } from './printDoubts';
import { withFittingTypes, withSigns, withUsualHeadings } from './fittingValues';
import { steadyRandom, withStableIds } from './stableTemplates';
import { printedKeys, roleOfKey, TOKEN_FIELDS, tokenNumbers, withTokenFields } from './tokenFields';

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
  const sheets: BookTemplates['sheets'][number][] = [];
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
    sheets.push(...made.sheets.map((sheet) => ({ ...sheet, members: sheet.members.flatMap((index) => members[index] ?? []) })));
    keys = made.keys;
  }
  return { templates, sheets, statblocks, keys };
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

/** `read`: the frames cut before, for other corrections. */
export function readBySchema(lines: readonly BookLine[], frames: readonly BoxedStatblock[], glyphs: GlyphsOf, own: OwnReading, corrections: readonly FrameCorrection[] = [], read = schemaReader(lines, frames, glyphs)): OwnRead {
  const { blocks, words, stretched, tokens, labelled } = read(corrections);
  const made = madeOf(own, blocks, labelled);
  const of = <T>(kind: number, each: (at: number) => T): T[] => made.statblocks.flatMap((statblock, at) => (statblock.template === kind ? [each(at)] : []));
  const templates = made.templates.map((template, kind) => {
    const fitting = withFittingTypes(template, of(kind, (at) => made.statblocks[at]?.fields ?? {}));
    const headings = of(kind, (at) => new Set((blocks[at]?.items ?? []).flatMap((item) => (item.kind === 'heading' ? [item.value] : []))));
    return withTokenFields(withUsualHeadings(fitting, headings), of(kind, (at) => tokens[at] ?? {}), made.keys, own.labels);
  });
  const stands = withStretched({ ...made, templates }, stretched, steadyRandom());
  const kept = withStableIds(own.name, stands.templates, own.schema?.templates ?? []);
  const statblocks = frames.map((frame, at): ReadStatblock => {
    const place = framed(frame) ?? { page: 0, rect: [0, 0, 0, 0] };
    const written = stands.statblocks[at];
    const template = kept[written?.template ?? 0];
    const id = `statblock-${at}`;
    if (!written || !template || (blocks[at]?.items ?? []).every((item) => item.value === '')) return { id, ...place, fields: {}, doubts: [plainDoubt('box-not-read')], ...(kept[0] ? { templateId: kept[0].id } : {}) };
    const numbers = tokens[at] ?? {};
    const taken = Object.fromEntries(TOKEN_FIELDS.flatMap(({ role, key }) => (numbers[role] ? [[key, numbers[role].places]] : [])));
    const places = { ...written.places, ...taken };
    const sources = sourcesOf(numbers, written);
    const fields = fieldsOf(withSigns(written.fields, template), numbers, template);
    const changed = changedNumbers({ fields, items: written.items, tokens: taken, words: words[at] ?? [] });
    return {
      id,
      ...place,
      // A token takes no number the page does not print so.
      fields: Object.fromEntries(Object.entries(fields).filter(([key]) => !changed.includes(key) || roleOfKey(key) === null)),
      doubts: [...(blocks[at] && mayHoldTwo(blocks[at]) ? [plainDoubt('box-of-two')] : []), ...openTokens(numbers), ...printDoubts(written.doubts), ...changed.map((path) => detailDoubt(roleOfKey(path) ? 'token-unsure' : 'print-number', path))],
      ...regionsOf(places, place.page),
      ...(Object.keys(sources).length > 0 ? { tokenSources: sources } : {}),
      templateId: template.id,
    };
  });
  return { schema: { templates: kept, keys: stands.keys }, statblocks };
}
