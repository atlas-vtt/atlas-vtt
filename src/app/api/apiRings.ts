import type { App } from 'obsidian';
import { headerOf } from '../imageProcessing/imageDimensions';
import type { Measure } from '../ringPanel/import/importRings';
import { RingLibrary, type LibraryRing, type NewRing as LibraryNewRing, type RingPictureField } from '../services/rings/RingLibrary';
import { builtInRingPicture } from '../tokenLooks/builtInRings';
import { lookSource } from '../tokenLooks/lookSource';
import { LOOK_SCALE, type RingOpening } from '../tokenLooks/lookTypes';
import type { PictureRef } from '../tokenLooks/shownLook';
import { isRecord, isStringArray } from '../utils/guards';
import { apiError } from './apiError';
import { checkStills, pictureBytes, readPicture, type PictureSource } from './apiPictures';
import { RING_TEXT_LIMITS, type RingSummary } from './apiRingTypes';
import { stillRunning, type Running } from './apiRunning';

const ADD = 'rings.add';
const UPDATE = 'rings.update';
const OPTIONAL_PICTURES = ['animation', 'shape', 'background'] as const;
const TEXTS = ['author', 'licence', 'source'] as const;

/** A ring or a change another plugin handed in, checked and copied; `null` takes an optional picture away. */
interface ReadRing {
  name?: string;
  tags?: string[];
  opening?: RingOpening;
  span?: number;
  colouring?: 'recolour' | 'none';
  author?: string;
  licence?: string;
  source?: string;
  pictures: Partial<Record<RingPictureField, PictureSource | null>>;
}

const freeze = Object.freeze;

function urlOf(app: App, picture: PictureRef | null): string | undefined {
  if (picture?.kind === 'built-in') return builtInRingPicture(picture.ringId) ?? undefined;
  if (picture?.kind !== 'vault') return undefined;
  const file = app.vault.getFileByPath(picture.path);
  return file ? app.vault.getResourcePath(file) : undefined;
}

/** A ring of the library as plugins read it, frozen. */
export function ringSummary(app: App, { ring, shown, builtIn }: LibraryRing): RingSummary {
  const text = Object.fromEntries(TEXTS.flatMap((key) => (ring[key] ? [[key, ring[key]]] : [])));
  const pictures = Object.fromEntries((['shape', 'background'] as const).flatMap((key) => {
    const url = urlOf(app, shown[key]);
    return url ? [[key, url]] : [];
  }));
  return freeze({
    id: ring.id, name: ring.name, tags: freeze([...(ring.tags ?? [])]), builtIn, animated: shown.animation !== null,
    opening: freeze({ ...shown.opening }), aspect: shown.aspect, span: shown.span, colouring: ring.colouring,
    ...text, picture: urlOf(app, shown.picture) ?? '', ...pictures,
  });
}

const summaries = new WeakMap<readonly LibraryRing[], readonly RingSummary[]>();

/** `rings.list`: the same array while no ring changed. */
export function listRings(app: App): readonly RingSummary[] {
  const listed = RingLibrary.forApp(app).list();
  let list = summaries.get(listed);
  if (!list) {
    list = freeze(listed.map((entry) => ringSummary(app, entry)));
    summaries.set(listed, list);
  }
  return list;
}

/** `rings.defaultId`: what a token without a choice wears. */
export const defaultRingId = (): string | null => lookSource.defaultRing()?.id ?? null;

function readText(call: string, field: string, value: unknown, limit: number = RING_TEXT_LIMITS.name): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > limit) throw apiError(call, `${field} is no text of 1 to ${limit} characters.`);
  return value.trim();
}

/** The ring or change `value`; throws, saying what is wrong, for anything that is none. */
function readRingInput(app: App, call: string, value: unknown, change: boolean): ReadRing {
  if (!isRecord(value)) throw apiError(call, 'the ring is no object.');
  const read: ReadRing = { pictures: {} };
  if (!change || value.name !== undefined) read.name = readText(call, 'name', value.name);
  if (!change || value.picture !== undefined) read.pictures.picture = readPicture(app, call, 'picture', value.picture, 'still');
  for (const field of OPTIONAL_PICTURES) {
    const picture = value[field];
    if (picture === undefined) continue;
    if (picture === null && !change) throw apiError(call, `${field} is null.`);
    read.pictures[field] = picture === null ? null : readPicture(app, call, field, picture, field === 'animation' ? 'any' : 'still');
  }
  if (value.tags !== undefined) {
    const { tags } = value;
    if (!isStringArray(tags) || tags.length > RING_TEXT_LIMITS.tags) throw apiError(call, `tags is no list of at most ${RING_TEXT_LIMITS.tags} texts.`);
    read.tags = [...new Set(tags.map((tag) => readText(call, 'a tag', tag, RING_TEXT_LIMITS.tag)))];
  }
  if (value.opening !== undefined) {
    const { opening } = value;
    // Below or above the centre as far as a picture may be tall (`measured` holds it within this one's proportions).
    const ok = isRecord(opening) && typeof opening.x === 'number' && Math.abs(opening.x) <= 1 && typeof opening.y === 'number' && Math.abs(opening.y) <= LOOK_SCALE.max
      && typeof opening.radius === 'number' && opening.radius > 0 && opening.radius <= 1 && (opening.reach === undefined || (typeof opening.reach === 'number' && opening.reach > 0 && opening.reach <= 2 * LOOK_SCALE.max));
    if (!ok) throw apiError(call, 'opening is no { x, y, radius } within the picture.');
    read.opening = { x: opening.x as number, y: opening.y as number, radius: opening.radius as number, ...(opening.reach !== undefined && { reach: opening.reach as number }) };
  }
  if (value.span !== undefined) {
    const { span } = value;
    if (typeof span !== 'number' || !(span >= LOOK_SCALE.min && span <= LOOK_SCALE.max)) throw apiError(call, `span is no number from ${LOOK_SCALE.min} to ${LOOK_SCALE.max}.`);
    read.span = span;
  }
  if (value.colouring !== undefined) {
    if (value.colouring !== 'recolour' && value.colouring !== 'none') throw apiError(call, "colouring is neither 'recolour' nor 'none'.");
    read.colouring = value.colouring;
  }
  for (const key of TEXTS) if (value[key] !== undefined) read[key] = readText(call, key, value[key]);
  return read;
}

/** The files a ring's pictures are written as, by field. */
async function pictureFiles(app: App, read: ReadRing): Promise<Partial<Record<RingPictureField, { name: string; data: ArrayBuffer } | null>>> {
  await checkStills(Object.values(read.pictures).flatMap((source) => source ?? []));
  const files: Partial<Record<RingPictureField, { name: string; data: ArrayBuffer } | null>> = {};
  for (const [field, source] of Object.entries(read.pictures) as [RingPictureField, PictureSource | null][]) {
    if (source === null) {
      files[field] = null;
      continue;
    }
    const { data, extension } = await pictureBytes(app, source);
    files[field] = { name: `${field}.${extension}`, data };
  }
  return files;
}

/** Refuses an opening whose centre lies below or above a picture `aspect` times as tall as it is wide. */
function checkOpeningWithin(call: string, opening: RingOpening | undefined, aspect: number | undefined): void {
  if (opening && aspect !== undefined && Math.abs(opening.y) > aspect) throw apiError(call, 'opening is no { x, y, radius } within the picture.');
}

/**
 * What the ring's opening, proportions, span and shape are: as given, else found from the still's transparency
 * (`measure`), as the panel's import finds them. Null where nothing is to be found (no new still, an opening given).
 */
async function measured(call: string, read: ReadRing, still: { name: string; data: ArrayBuffer } | null | undefined, measure: Measure): Promise<Partial<LibraryNewRing> & { shapeFile?: { name: string; data: ArrayBuffer } | null }> {
  if (!still) return {};
  const header = headerOf(new DataView(still.data));
  const aspect = header ? { aspect: header.height / header.width } : {};
  checkOpeningWithin(call, read.opening, aspect.aspect);
  if (read.opening) return aspect;
  const { found } = await measure({ picture: new Blob([still.data]) });
  if (!found) throw apiError(call, 'picture has no see-through opening, and no opening was given.');
  // A shape found goes with the new still; a round opening found takes the old one's shape away. One given wins.
  const shapeFile = read.pictures.shape !== undefined ? undefined : found.shape ? { name: 'shape.png', data: await found.shape.arrayBuffer() } : null;
  return { opening: found.opening, ...(found.aspect !== undefined ? { aspect: found.aspect } : aspect), ...(read.span === undefined && { span: found.span }), ...(shapeFile !== undefined && { shapeFile }) };
}

/** The ring's fields as the library stores them; its pictures as named in `files`. */
function ringFields(read: ReadRing, found: Partial<LibraryNewRing>): Partial<LibraryNewRing> {
  const { pictures: _pictures, ...fields } = read;
  return { ...(found.opening && { opening: found.opening }), ...(found.aspect !== undefined && { aspect: found.aspect }), ...(found.span !== undefined && { span: found.span }), ...fields };
}

const sourceLocks = new Map<string, Promise<unknown>>();

/** Runs `task` after every earlier one for the same `source`, so two adds of one source never make two rings. */
function bySource<T>(source: string | undefined, task: () => Promise<T>): Promise<T> {
  if (source === undefined) return task();
  const run = (sourceLocks.get(source) ?? Promise.resolve()).catch(() => undefined).then(task);
  sourceLocks.set(source, run);
  void run.finally(() => { if (sourceLocks.get(source) === run) sourceLocks.delete(source); }).catch(() => undefined);
  return run;
}

/** `rings.add`; a ring of a `source` an own ring has already changes that one (`updateRing`). */
export function addRing(app: App, running: Running, measure: Measure, value: unknown): Promise<RingSummary> {
  const read = readRingInput(app, ADD, value, false);
  return bySource(read.source, async () => {
    const library = RingLibrary.forApp(app);
    // At Atlas's start the vault's rings may not be read yet: a ring of this source among them is changed, not added again.
    await stillRunning(running, library.load());
    const same = read.source === undefined ? undefined : library.list().find((entry) => !entry.builtIn && !entry.readOnly && entry.ring.source === read.source);
    if (same) return (await changeRing(app, running, measure, same.ring.id, read, ADD))!;
    const files = await stillRunning(running, pictureFiles(app, read));
    const found = await stillRunning(running, measured(ADD, read, files.picture, measure));
    const named: Record<string, ArrayBuffer> = {};
    const ring: Record<string, unknown> = { colouring: 'recolour', span: 1, ...ringFields(read, found) };
    for (const [field, file] of Object.entries({ ...files, ...(found.shapeFile && { shape: found.shapeFile }) })) {
      if (!file) continue;
      named[file.name] = file.data;
      ring[field] = file.name;
    }
    return ringSummary(app, await stillRunning(running, library.add(ring as LibraryNewRing, named)));
  });
}

async function changeRing(app: App, running: Running, measure: Measure, id: string, read: ReadRing, call: string): Promise<RingSummary | null> {
  const library = RingLibrary.forApp(app);
  await stillRunning(running, library.load());
  const entry = library.get(id);
  if (!entry) return null;
  if (entry.readOnly) throw apiError(call, `the ring ${id} is ${entry.builtIn ? 'built in' : 'written by a newer Atlas'} and cannot be changed.`);
  const files = await stillRunning(running, pictureFiles(app, read));
  if (!files.picture) checkOpeningWithin(call, read.opening, entry.shown.aspect);
  const found = await stillRunning(running, measured(call, read, files.picture, measure));
  const { shapeFile, ...fields } = found;
  const shape = shapeFile === null && !entry.ring.shape ? {} : shapeFile !== undefined ? { shape: shapeFile } : {};
  await stillRunning(running, library.replace(id, ringFields(read, fields), { ...files, ...shape }));
  const changed = library.get(id);
  return changed ? ringSummary(app, changed) : null;
}

/** `rings.update`: null for an id that names no ring. */
export function updateRing(app: App, running: Running, measure: Measure, id: unknown, value: unknown): Promise<RingSummary | null> {
  if (typeof id !== 'string') throw apiError(UPDATE, 'id is no ring id.');
  const read = readRingInput(app, UPDATE, value, true);
  return changeRing(app, running, measure, id, read, UPDATE);
}

/** `rings.remove`: an id of no own ring does nothing. */
export async function removeRing(app: App, running: Running, id: unknown): Promise<void> {
  if (typeof id !== 'string') throw apiError('rings.remove', 'id is no ring id.');
  const library = RingLibrary.forApp(app);
  await stillRunning(running, library.load());
  await stillRunning(running, library.remove(id));
}
