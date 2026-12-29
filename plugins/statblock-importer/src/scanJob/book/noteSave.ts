import type { FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { textFingerprint } from '../fingerprint';
import type { NoteVault } from '../noteWriter';
import { baseProperties, IMAGE_KEY, noteFrontmatter, noteImage, noteText, tidyProperties, type NoteProperties } from '../noteText';
import type { WrittenFile } from './bookDraft';
import type { PlannedNote } from './bookPlan';
import { mergeNote, sameProperties } from './noteMerge';

/**
 * A statblock's note brought to what the draft asks. One that is new, gone, or as a save last wrote
 * it is written whole. One the user changed since keeps their changes: only the values the draft
 * changed and the note did not are set in it (`noteMerge`), and its picture is set where it is still
 * the one a save set. A note's record keeps the properties a save last wrote or agreed with (`base`)
 * and the picture a save last wrote or set (`image`). A record written before it kept a base gets
 * only its picture set, and one written before it kept a picture has its values fingerprinted with
 * the picture (`made`).
 */

/** Its art could not be made in this save: the note keeps the picture it names. */
export const UNMADE = Symbol('unmade');

/** The picture the draft asks of a note: its art's path, none, or `UNMADE`. */
export type WantedImage = string | null | typeof UNMADE;

export interface NoteOutcome {
  /** What to record of the note; `null` where its record stays as it is. */
  readonly file: WrittenFile | null;
  /** A note the user changed since, into which values or a picture of the draft were written. */
  readonly patched: boolean;
  /** A note the user changed since that holds values of theirs where the draft asks others: theirs stayed. */
  readonly conflicts: boolean;
  /** A note whose picture the user changed since, which the draft asks another of: theirs stayed. */
  readonly keptPicture: boolean;
}

const UNCHANGED = { patched: false, conflicts: false, keptPicture: false } as const;

/** The picture a note the user changed since gets: `patch` sets one (`null` takes it out), and `image` is what its record keeps. */
interface PictureStep {
  readonly image: string | null;
  readonly patch?: string | null;
  readonly kept: boolean;
}

function pictureStep(before: WrittenFile, current: string | null, wanted: WantedImage): PictureStep {
  // A record written before records kept the picture: the picture the note names is taken for the one a save set.
  const last = before.image === undefined ? current : before.image;
  if (wanted === UNMADE) return { image: last, kept: false };
  if (wanted === current) return { image: wanted, kept: false };
  if (current !== last) return { image: last, kept: true };
  return { image: wanted, patch: wanted, kept: false };
}

/** Writes `set`, `remove` and the picture's step into the note's properties; whether anything was written. */
async function patch(vault: NoteVault, path: string, set: NoteProperties, remove: readonly string[], picture: PictureStep): Promise<boolean> {
  const properties: Record<string, FieldValue> = { ...set };
  const gone = [...remove];
  if (picture.patch === null) gone.push(IMAGE_KEY);
  else if (picture.patch !== undefined) properties[IMAGE_KEY] = picture.patch;
  if (Object.keys(properties).length === 0 && gone.length === 0) return false;
  await vault.patchProperties(path, properties, gone);
  return true;
}

/** `makePrint` draws the picture the note's body shows; a note the user changed since keeps its body, and gets none. */
export async function ensureNote(vault: NoteVault, note: PlannedNote, templateId: string, wanted: WantedImage, before: WrittenFile | undefined, makePrint: () => Promise<void> = () => Promise.resolve()): Promise<NoteOutcome> {
  const of = { kind: 'note', id: note.id } as const;
  const textWith = (image: string | null): string => noteText(note.fields, note.name, templateId, image, note.print?.path ?? null);
  const values = textFingerprint(textWith(null));
  const ours = baseProperties(note.fields, note.name, templateId);
  const now = before ? await vault.read(before.path) : null;
  if (!before || now === null) {
    const image = wanted === UNMADE ? null : wanted;
    const text = textWith(image);
    await makePrint();
    await vault.create(note.path, text);
    return { file: { of, path: note.path, written: textFingerprint(text), made: values, image, base: ours }, ...UNCHANGED };
  }
  const current = noteImage(now);
  const fingerprint = textFingerprint(now);
  if (fingerprint === before.written) {
    const image = wanted === UNMADE ? current : wanted;
    const text = textWith(image);
    const written = textFingerprint(text);
    await makePrint();
    if (written !== fingerprint) await vault.replace(before.path, text);
    const same = written === before.written && values === before.made && image === before.image && before.base !== undefined && sameProperties(before.base, ours);
    return { file: same ? before : { of, path: before.path, written, made: values, image, base: ours }, ...UNCHANGED };
  }
  if (before.base) return mergedNote(vault, before, before.base, now, ours, wanted);
  return olderEditedNote(vault, before, current, wanted, (image) => textFingerprint(textWith(image)));
}

/**
 * A note the user changed since a save wrote it: the values only the draft changed are set, the
 * picture by its rules, and nothing else of it is touched. Its record stays "changed", so no later
 * save writes it whole over the user's lines; its base moves where note and draft now agree.
 */
async function mergedNote(vault: NoteVault, before: WrittenFile, base: NoteProperties, text: string, ours: NoteProperties, wanted: WantedImage): Promise<NoteOutcome> {
  const frontmatter = noteFrontmatter(text);
  // Properties that cannot be read are not written into: the note stays as the user has it.
  if (!frontmatter) return { file: null, patched: false, conflicts: !sameProperties(base, ours), keptPicture: false };
  const merge = mergeNote(base, ours, tidyProperties(frontmatter));
  const picture = pictureStep(before, noteImage(text), wanted);
  const patched = await patch(vault, before.path, merge.set, merge.remove, picture);
  const same = sameProperties(merge.nextBase, base) && picture.image === before.image;
  return { file: same ? null : { ...before, base: merge.nextBase, image: picture.image }, patched, conflicts: merge.kept.length > 0, keptPicture: picture.kept };
}

/** A note the user changed since a save whose record kept no base: its picture is set by its rules, and nothing else. */
async function olderEditedNote(vault: NoteVault, before: WrittenFile, current: string | null, wanted: WantedImage, madeWith: (image: string | null) => string): Promise<NoteOutcome> {
  const picture = pictureStep(before, current, wanted);
  const values = madeWith(null);
  // Records written before `made` left the picture out fingerprint the whole note, with its picture.
  const conflicts = before.made !== values && before.made !== madeWith(before.image === undefined ? current : before.image);
  const made = conflicts ? before.made : values;
  const patched = await patch(vault, before.path, {}, [], picture);
  return { file: picture.image === before.image && made === before.made ? null : { ...before, image: picture.image, made }, patched, conflicts, keptPicture: picture.kept };
}
