import { parseTemplate } from '../../../src/atlasModel/statblocks/format/parseTemplate';
import type { StatblockTemplate } from '../../../src/atlasModel/statblocks/model/templateTypes';
import { fieldsShownBy, flattenReadingOrder } from '../../../src/atlasModel/statblocks/model/treeQueries';
import { isEmptyValue } from '../../../src/atlasModel/statblocks/values/emptyValue';
import { overlapArea } from '../../../src/geometry/rect';
import type { BookDraft, DraftStatblock } from '../../../src/scanJob/book/bookDraft';
import { draftFile, parseDraft } from '../../../src/scanJob/book/draftParse';
import { changedKeys, sameValue } from '../../../src/scanJob/book/fieldChanges';
import { boxesOf, placeOf, sameParts, startsIn } from '../../../src/scanJob/book/ground';
import { worked } from '../../../src/scanJob/book/ownWork';
import { parseTeaching, teachingFile } from '../../../src/teach/teachingParse';
import { propertiesOf } from '../../scanJob/bookSaveSupport';
import type { Kind } from './walkSteps';
import { notesIn, templatesIn, type WalkWorld } from './walkWorld';

/** What holds after every step of a walk, whatever came before it: each rule says what is wrong, or nothing. */

/** The height of a line, in points of the page. */
const LINE = 14;

const plain = (value: unknown): string => JSON.stringify(value, (_key, each: unknown) => (
  each && typeof each === 'object' && !Array.isArray(each) ? Object.fromEntries(Object.entries(each).filter(([, own]) => own !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))
    : typeof each === 'number' ? Math.round(each * 10) / 10 : each));

/** What a user sees of the draft and what they taught, each statblock and each thing beside them as one text. */
export function seen(world: WalkWorld): readonly string[] {
  const draft = world.draft();
  const { statblocks, tokens } = draft;
  return [
    // One nobody worked on is what is printed there, under whichever id it was found last. Of two on one ground it is shown
    // while the other holds no work either, which the next reading settles.
    ...statblocks.filter((each) => worked(each, draft) || !statblocks.some((other) => other !== each && (startsIn(placeOf(each), boxesOf(other)) || startsIn(placeOf(other), boxesOf(each))))).map((statblock) => ({ ...statblock, id: worked(statblock, draft) ? statblock.id : null })).map(({ id, fields, included, ticked, unticked, boxed, art, accepted, ...frame }) => plain({ id, parts: boxesOf(frame).parts, fields: Object.fromEntries(Object.entries(fields).filter(([, value]) => !isEmptyValue(value))), included, ticked, unticked, boxed, art, accepted })),
    plain({ tokens, taught: world.extraction().teacher?.taught }),
  ];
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

const heldKeys = (fields: DraftStatblock['fields']): string[] => Object.keys(fields).filter((key) => !isEmptyValue(fields[key]));

export function wrongInDraft(world: WalkWorld): string | null {
  const draft = world.draft();
  const ids = draft.statblocks.map((statblock) => statblock.id);
  if (new Set(ids).size < ids.length) return `two statblocks have one id: ${ids.join()}`;
  const { schema } = draft;
  for (const template of schema?.templates ?? []) {
    const blocks = flattenReadingOrder(template.layout.blocks).map((block) => block.id);
    if (new Set(blocks).size < blocks.length) return `two blocks of a template have one id: ${blocks.join()}`;
  }
  for (const statblock of schema ? draft.statblocks : []) {
    const template = schema?.templates.find((each) => each.id === statblock.templateId);
    if (!template && !statblock.drawn) return `${statblock.id} names no template of the book`;
    const lost = template && !statblock.drawn && !world.tookNotes() ? undrawn(template, heldKeys(statblock.fields)) : [];
    if (lost.length > 0) return `the sheet of ${statblock.id} has no line for ${lost.join()}`;
  }
  for (const statblock of draft.statblocks) {
    const { parts } = boxesOf(statblock);
    const read = [[statblock.page, statblock.regions ?? {}] as const, ...Object.entries(statblock.regionsBeyond ?? {})].flatMap(([page, regions]) => Object.values(regions).flatMap((rects) => rects.map((rect) => ({ page: Number(page), rect }))));
    // The reader takes a line whole that a frame's edge cuts or touches.
    const inside = read.filter(({ page, rect: [x0, y0, x1, y1] }) => parts.some((part) => part.page === page && overlapArea(part.rect, [x0, y0 - LINE, x1, y1 + LINE]) > 0));
    if (inside.length < read.length / 2) return `${statblock.id} holds what is printed outside its frame: ${plain(parts)}, ${plain(statblock.fields.name)}`;
  }
  for (const gone of draft.removed ?? []) {
    const back = draft.statblocks.find((each) => !worked(each, draft) && gone.name !== undefined && plain(each.regions?.name?.[0]) === plain(gone.name));
    if (back) return `${back.id} was removed and is back`;
  }
  const taught = world.extraction().teacher?.taught;
  const lone = taught?.boxes.find((box) => box.id === undefined || !ids.includes(box.id));
  if (lone) return `a box taught is of no statblock: ${plain(lone)}`;
  const file = parseDraft(JSON.stringify(draftFile(draft)), draft.pdf.sha256);
  if (plain(file) !== plain(draft)) return `the draft is read otherwise from its file: ${difference([plain(draft.schema)], [plain(file?.schema)]) ?? 'not its templates'}`;
  const kept = taught && parseTeaching(JSON.stringify(teachingFile({ sha256: '', teaching: taught })))?.teaching;
  if (taught && plain({ fixes: [], corrections: [], ...kept }) !== plain({ fixes: [], corrections: [], ...taught })) return 'what is taught is read otherwise from its file';
  return null;
}

/** What the user made of a statblock is where they left it, but on the one the step was about (`on`). */
export function workLost(before: BookDraft, after: BookDraft, kind: Kind, on: string | null): string | null {
  if (kind === 'undoes' || kind === 'redoes') return null;
  const vault = kind === 'imports' || kind === 'undoesImport' || kind === 'editsNote' || kind === 'movesNote';
  for (const was of before.statblocks) {
    if (!worked(was, before)) continue;
    const now = after.statblocks.find((each) => each.id === was.id);
    if (!now) {
      if (kind === 'removes' && on === was.id) continue;
      return `${was.id}, which the user worked on, is gone`;
    }
    if (on === was.id) continue;
    if (!was.drawn && !sameParts(boxesOf(was), boxesOf(now))) return `the frame of ${was.id} moved from ${plain(boxesOf(was).parts)} to ${plain(boxesOf(now).parts)}`;
    if (vault) continue;
    const lost = changedKeys(was).filter((key) => !sameValue(was.fields[key], now.fields[key]));
    if (lost.length > 0) return `${was.id} lost what was typed under ${lost.join()}: ${plain(lost.map((key) => [was.fields[key], now.fields[key]]))}`;
    if (plain(was.art) !== plain(now.art)) return `${was.id} lost its art`;
    if (kind !== 'ticksAll' && was.included !== now.included) return `the tick of ${was.id} changed`;
  }
  return null;
}

/** A number pointed at on one statblock takes none from another. */
export function numbersLost(before: BookDraft, after: BookDraft, on: string | null): string | null {
  for (const was of before.statblocks) {
    const now = after.statblocks.find((each) => each.id === was.id);
    const lost = was.id === on || !now ? [] : ['hp', 'ac', 'initiative'].filter((key) => !isEmptyValue(was.fields[key]) && isEmptyValue(now.fields[key]));
    if (lost.length > 0) return `${was.id} lost its ${lost.join()}`;
  }
  return null;
}

/** Every note names a template there is, which draws all it holds. */
export function wrongInVault(world: WalkWorld): string | null {
  const files = world.files();
  const templates = templatesIn(files).flatMap((path) => parseTemplate(files.get(path)).template ?? []);
  const { saved, statblocks } = world.draft();
  for (const path of notesIn(files)) {
    // Only what this import was asked for is its to bring up to date.
    if (!saved.some(({ of, path: own }) => own === path && of.kind === 'note' && statblocks.some(({ id, included }) => included && id === of.id))) continue;
    const { statblock: _mark, 'atlas-template': id, ...values } = propertiesOf(files.get(path));
    const template = templates.find((each) => each.id === id);
    if (!template) return `${path} names the template ${String(id)}, which is no file: ${templatesIn(files).join()}`;
    const lost = world.tookNotes() ? [] : undrawn(template, Object.keys(values).filter((key) => !isEmptyValue(values[key])));
    if (lost.length > 0) return `the template of ${path} has no line for ${lost.join()}`;
  }
  return null;
}
