import { parseTemplate } from '../../../src/atlasModel/statblocks/format/parseTemplate';
import type { StatblockTemplate } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { fieldsShownBy, flattenReadingOrder } from '../../../src/atlasModel/statblocks/model/treeQueries';
import { isEmptyValue } from '../../../src/atlasModel/statblocks/values/emptyValue';
import { overlapArea } from '../../../src/geometry/rect';
import type { BookDraft, DraftStatblock } from '../../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../../src/scanJob/book/draftParse';
import { boxesOf, placeOf, sameParts, startsIn } from '../../../src/scanJob/book/ground';
import { worked } from '../../../src/scanJob/book/ownWork';
import { noteFrontmatter } from '../../../src/scanJob/noteText';
import { parseTeaching, teachingFile } from '../../../src/teach/teachingParse';
import { propertiesOf } from '../../scanJob/bookSaveSupport';
import { notesIn, templatesIn, type WalkWorld } from './walkWorld';

/** What holds after every step of a walk, whatever came before it: each rule says what is wrong, or nothing. */

/** The height of a line, in points of the page. */
const LINE = 14;

export const plain = (value: unknown): string => JSON.stringify(value, (_key, each: unknown) => (
  each && typeof each === 'object' && !Array.isArray(each) ? Object.fromEntries(Object.entries(each).filter(([, own]) => own !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))
    : typeof each === 'number' ? Math.round(each * 10) / 10 : each));

const filled = (fields: DraftStatblock['fields']): DraftStatblock['fields'] => Object.fromEntries(Object.entries(fields).filter(([, value]) => !isEmptyValue(value)));

/** What a user sees of a statblock. One nobody worked on is what is printed there, under whichever id it was found last. */
export const seenOf = (statblock: DraftStatblock, draft: BookDraft): string => (({ id, fields, included, ticked, unticked, boxed, art, accepted, ...frame }) => plain({ id: worked(statblock, draft) ? id : null, parts: boxesOf(frame).parts, fields: filled(fields), included, ticked, unticked, boxed, art, accepted }))(statblock);

/** What a user sees of the draft and what they taught, each statblock and each thing beside them as one text. */
export function seen(world: WalkWorld): readonly string[] {
  const draft = world.draft();
  const { statblocks, tokens } = draft;
  const onGround = (each: DraftStatblock): boolean => statblocks.some((other) => other !== each && (startsIn(placeOf(each), boxesOf(other)) || startsIn(placeOf(other), boxesOf(each))));
  // Of two on one ground the one without work is shown while the other holds none either, which the next reading settles.
  return [...statblocks.filter((each) => worked(each, draft) || !onGround(each)).map((each) => seenOf(each, draft)), plain({ tokens, taught: world.extraction().teacher?.taught })];
}

/** Where two states differ; `null` where they do not. */
export function difference(wanted: readonly string[], now: readonly string[]): string | null {
  const [missing, more] = [wanted.filter((each) => !now.includes(each)), now.filter((each) => !wanted.includes(each))];
  if (missing.length + more.length === 0) return null;
  // Only what differs in the first pair is told, by its keys.
  const parts = (text: string | undefined): [string, unknown][] => Object.entries(JSON.parse(text ?? '{}') as Record<string, unknown>).flatMap(([key, value]) => (key === 'fields' ? Object.entries(value as object) : [[key, value]]));
  const [was, is] = [parts(missing[0]).map(plain), parts(more.find((each) => (JSON.parse(each) as { id?: string }).id === (JSON.parse(missing[0] ?? '{}') as { id?: string }).id)).map(plain)];
  return `${missing.length} wanted, ${more.length} there instead\nwanted ${was.filter((each) => !is.includes(each)).join(' ')}\nnow ${is.filter((each) => !was.includes(each)).join(' ') || more.join('\n').slice(0, 800)}`;
}

/** The keys a template has no line for; its name, picture and hit points stand in the header. */
function undrawn(template: StatblockTemplate, keys: readonly string[]): string[] {
  const drawn = new Set(flattenReadingOrder(template.layout.blocks).flatMap((block) => fieldsShownBy(block)));
  const fields = new Set(template.fields.map((field) => field.key));
  return keys.filter((key) => !['name', 'image'].includes(key) && !(fields.has(key) && (key === 'hp' || drawn.has(key))));
}

/** A value a note holds that nothing read any more: Atlas lists it under the sheet, whatever lines that has. */
const isNotes = ({ saved }: BookDraft, { id, read }: DraftStatblock, key: string): boolean => read[key] === undefined && saved.some(({ of, base }) => of.kind === 'note' && of.id === id && base?.[key] !== undefined);

/** The templates of the draft: whole, each block with an id of its own, and a line for every value of the statblocks that name them. */
function wrongInSheets(draft: BookDraft): string | null {
  const { schema, statblocks } = draft;
  for (const template of schema?.templates ?? []) {
    const blocks = flattenReadingOrder(template.layout.blocks).map((block) => block.id);
    if (new Set(blocks).size < blocks.length) return `two blocks of a template have one id: ${blocks.join()}`;
    const { template: read, problems } = parseTemplate(template);
    if (!read) return `the template ${template.id} is none: ${problems.join('; ')}`;
  }
  for (const statblock of schema ? statblocks : []) {
    const template = schema?.templates.find((each) => each.id === statblock.templateId);
    if (!template && !statblock.anew) return `${statblock.id} names no template of the book`;
    const lost = template && !statblock.anew ? undrawn(template, Object.keys(filled(statblock.fields)).filter((key) => !isNotes(draft, statblock, key))) : [];
    if (lost.length > 0) return `the sheet of ${statblock.id} has no line for ${lost.join()}`;
  }
  return null;
}

/** `loose`: ticks were set or taken since the book was read, which decides who stands on ground the user cleared. */
export function wrongInDraft(world: WalkWorld, loose = false): string | null {
  const draft = world.draft();
  const ids = draft.statblocks.map((statblock) => statblock.id);
  if (new Set(ids).size < ids.length) return `two statblocks have one id: ${ids.join()}`;
  const inSheets = wrongInSheets(draft);
  if (inSheets) return inSheets;
  for (const statblock of draft.statblocks) {
    const { parts } = boxesOf(statblock);
    const read = [[statblock.page, statblock.regions ?? {}] as const, ...Object.entries(statblock.regionsBeyond ?? {})].flatMap(([page, regions]) => Object.values(regions).flatMap((rects) => rects.map((rect) => ({ page: Number(page), rect }))));
    // The reader takes a line whole that a frame's edge cuts or touches.
    const inside = read.filter(({ page, rect: [x0, y0, x1, y1] }) => parts.some((part) => part.page === page && overlapArea(part.rect, [x0, y0 - LINE, x1, y1 + LINE]) > 0));
    if (inside.length < read.length / 2) return `${statblock.id} holds what is printed outside its frame: ${plain(parts)}, ${plain(statblock.fields.name)}`;
  }
  for (const gone of loose ? [] : draft.removed ?? []) {
    const back = draft.statblocks.find((each) => !worked(each, draft) && gone.name !== undefined && plain(each.regions?.name?.[0]) === plain(gone.name));
    if (back) return `${back.id} was removed and is back`;
  }
  const taught = world.extraction().teacher?.taught;
  const lone = taught?.boxes.find((box) => box.id === undefined || !ids.includes(box.id));
  if (lone) return `a box taught is of no statblock: ${plain(lone)}`;
  const moved = taught?.boxes.find((box) => box.exact && !draft.statblocks.some((each) => each.id === box.id && sameParts(boxesOf(each), box)));
  if (moved) return `the edges set for ${String(moved.id)} are not where they were set: ${plain(moved.parts)}`;
  const file = parseDraft(JSON.stringify(draftFile(draft)), draft.pdf.sha256);
  if (plain(file) !== plain(draft)) return `the draft is read otherwise from its file: ${difference([plain(draft.schema)], [plain(file?.schema)]) ?? 'not its templates'}`;
  const kept = taught && parseTeaching(JSON.stringify(teachingFile({ sha256: '', teaching: taught })))?.teaching;
  if (taught && plain({ fixes: [], corrections: [], ...kept }) !== plain({ fixes: [], corrections: [], ...taught })) return 'what is taught is read otherwise from its file';
  return null;
}

/** Every note is one, and names a template there is; one this import wrote is drawn with all it holds. */
export function wrongInVault(world: WalkWorld): string | null {
  const files = world.files();
  const templates = templatesIn(files).flatMap((path) => parseTemplate(files.get(path)).template ?? []);
  const draft = world.draft();
  for (const path of notesIn(files)) {
    if (!noteFrontmatter(files.get(path) ?? '')) return `${path} has no properties`;
    // Only what this import was asked for is its to bring up to date.
    const statblock = draft.statblocks.find(({ id, included }) => included && draft.saved.some(({ of, path: own }) => own === path && of.kind === 'note' && id === of.id));
    if (!statblock) continue;
    const { statblock: _mark, 'atlas-template': id, ...values } = propertiesOf(files.get(path));
    const template = templates.find((each) => each.id === id);
    if (!template) return `${path} names the template ${String(id)}, which is no file: ${templatesIn(files).join()}`;
    const lost = undrawn(template, Object.keys(values).filter((key) => !isEmptyValue(values[key]) && !isNotes(draft, statblock, key)));
    if (lost.length > 0) return `the template of ${path} has no line for ${lost.join()}`;
  }
  return null;
}
