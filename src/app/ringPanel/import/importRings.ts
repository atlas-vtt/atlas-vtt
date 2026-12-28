import { headerOf } from '../../imageProcessing/imageDimensions';
import type { App } from 'obsidian';
import { isAnimatedImageFile } from '../../imageProcessing/animatedImages';
import { videoPosterBlob } from '../../pixi/mosaicCanvas/video/videoPoster';
import { RingLibrary, type NewRing } from '../../services/rings/RingLibrary';
import { MAX_FIRST_SPAN } from './findOpening';
import { FOUNDRY_INNER_EDGE, foundrySpan, readFoundrySet, type FoundrySet } from './foundryRingSet';
import type { Measured, MeasureRequest } from './measureRing';

/** Why a file did not become a ring; said in a word beside its name. */
export type RefusalReason = 'noTransparency' | 'notPicture' | 'noOpening' | 'noSheet' | 'failed';

export interface ImportOutcome {
  readonly added: readonly string[];
  readonly refused: readonly { readonly name: string; readonly reason: RefusalReason }[];
}

/** What measures a picture; the worker in Atlas (`ringMeasurer.ts`), the function itself in a browser test. */
export type Measure = (request: Omit<MeasureRequest, 'id'>) => Promise<Measured>;

class Refused extends Error {
  constructor(readonly reason: RefusalReason) {
    super(reason);
  }
}

const extension = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const stem = (name: string): string => name.replace(/^.*[/\\]/, '').replace(/\.[^.]+$/, '').trim() || 'Ring';

const STILLS = new Set(['png', 'webp', 'avif', 'gif', 'apng']);
const OPAQUE = new Set(['jpg', 'jpeg', 'jfif', 'bmp']);

async function bytes(blob: Blob): Promise<ArrayBuffer> {
  return blob.arrayBuffer();
}

/**
 * The extension of a picture, read from its bytes, or `named` where they tell none: the store players' pictures come
 * from takes no file whose bytes are of another kind than its name says.
 */
const kindOf = (data: ArrayBuffer, named: string): string => {
  const format = headerOf(new DataView(data))?.format;
  return format === 'jpeg' ? 'jpg' : format ?? named;
};

/** A ring from one picture: a still as it is, a moving one kept as `animation` with its first frame made the still. */
async function pictureRing(file: File, measure: Measure): Promise<{ ring: NewRing; files: Record<string, ArrayBuffer> }> {
  const kind = extension(file.name);
  if (OPAQUE.has(kind)) throw new Refused('noTransparency');
  const video = kind === 'webm';
  if (!video && !STILLS.has(kind)) throw new Refused('notPicture');
  const moving = video || await isAnimatedImageFile(file).catch(() => false);
  const picture = video ? await videoPosterBlob(file, 'video/webm').catch(() => { throw new Refused('notPicture'); }) : file;
  const { found, still } = await measure({ picture, still: moving && !video });
  if (!found) throw new Refused('noOpening');
  const stillBytes = await bytes(moving ? still ?? picture : file);
  const stillName = moving ? `still.${kindOf(stillBytes, 'webp')}` : `ring.${kindOf(stillBytes, kind)}`;
  const files: Record<string, ArrayBuffer> = { [stillName]: stillBytes };
  if (moving) files[`animation.${kind}`] = await bytes(file);
  if (found.shape) files['shape.png'] = await bytes(found.shape);
  const ring: NewRing = {
    name: stem(file.name),
    picture: stillName,
    ...(moving && { animation: `animation.${kind}` }),
    opening: found.opening,
    ...(found.aspect !== undefined && { aspect: found.aspect }),
    ...(found.shape && { shape: 'shape.png' }),
    span: found.span,
    colouring: 'recolour',
    source: file.name,
  };
  return { ring, files };
}

/** A ring from a Foundry ring set: its sheet's ring for one square, cut out, with its background. */
async function setRing(set: FoundrySet, sheet: File, name: string, measure: Measure): Promise<{ ring: NewRing; files: Record<string, ArrayBuffer> }> {
  const { found, still, background } = await measure({ picture: sheet, crop: set.ring.ring, ...(set.ring.background && { background: set.ring.background }) });
  if (!still) throw new Refused('failed');
  const files: Record<string, ArrayBuffer> = { 'ring.webp': await bytes(still) };
  if (background) files['background.webp'] = await bytes(background);
  const ring: NewRing = {
    name,
    picture: 'ring.webp',
    opening: found?.opening ?? { x: 0, y: 0, radius: FOUNDRY_INNER_EDGE },
    span: Math.min(MAX_FIRST_SPAN, foundrySpan(set.ring.thickness)),
    colouring: 'recolour',
    ...(background && { background: 'background.webp' }),
    source: sheet.name,
  };
  return { ring, files };
}

async function readJson(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text()) as unknown;
  } catch {
    return null;
  }
}

/**
 * Makes rings of pictures and Foundry ring sets: each picture with a transparent opening becomes a
 * ring of its own, a set's `.json` with its sheet one ring. A file that cannot become a ring is told
 * with its reason and never stops the others. Tells `progress` after each.
 */
export async function importRings(app: App, files: readonly File[], measure: Measure, progress: (done: number, total: number) => void): Promise<ImportOutcome> {
  const library = RingLibrary.forApp(app);
  const added: string[] = [];
  const refused: { name: string; reason: RefusalReason }[] = [];
  const sets = new Map<File, FoundrySet>();
  for (const file of files) {
    if (extension(file.name) !== 'json') continue;
    const set = readFoundrySet(await readJson(file));
    if (set) sets.set(file, set);
    else refused.push({ name: file.name, reason: 'notPicture' });
  }
  const sheets = new Map<File, File>();
  for (const [json, set] of sets) {
    const wanted = (set.image ?? '').toLowerCase();
    const sheet = files.find((file) => file !== json && extension(file.name) !== 'json'
      && (file.name.toLowerCase() === wanted || stem(file.name).toLowerCase() === stem(json.name).toLowerCase()));
    if (sheet) sheets.set(json, sheet);
    else refused.push({ name: json.name, reason: 'noSheet' });
  }
  const usedSheets = new Set(sheets.values());
  const jobs: { name: string; make: () => Promise<{ ring: NewRing; files: Record<string, ArrayBuffer> }> }[] = [
    ...[...sheets].map(([json, sheet]) => ({ name: json.name, make: () => setRing(sets.get(json)!, sheet, stem(json.name), measure) })),
    ...files.filter((file) => extension(file.name) !== 'json' && !usedSheets.has(file)).map((file) => ({ name: file.name, make: () => pictureRing(file, measure) })),
  ];
  progress(0, jobs.length);
  for (const [index, job] of jobs.entries()) {
    try {
      const made = await job.make();
      added.push((await library.add(made.ring, made.files)).ring.id);
    } catch (error) {
      if (!(error instanceof Refused)) console.error(`[Atlas] ${job.name} could not become a ring:`, error);
      refused.push({ name: job.name, reason: error instanceof Refused ? error.reason : 'failed' });
    }
    progress(index + 1, jobs.length);
  }
  return { added, refused };
}
