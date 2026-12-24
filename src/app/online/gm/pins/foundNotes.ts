import { getFrontMatterInfo, type App, type TFile } from 'obsidian';
import { bookLine, MAX_FOUND_TITLE, type FoundNote, type QuestImage } from '../../protocol/index.ts';
import type { QuestImages } from '../../../plugin/questImages';
import { headingSection } from '../../../services/noteHeadings';
import { noteTextForPlayers, textForPlayers } from '../../../services/noteText/noteText';
import { plainText } from '../../../services/noteText/playerText';
import { withoutDefinitions } from '../../../services/noteText/playerTags';
import { noteFile, pinNoteLink } from '../../../tools/pinNoteLink';
import { questTextParts } from '../book/questTexts.ts';
import { storedRefOf } from '../book/storedQuests.ts';
import type { AssetStoring } from '../assets/assetUses.ts';

/** What players read of a pin's note: the note's file, a title, and its text as Markdown. */
export interface NoteReading {
  readonly path: string;
  readonly title: string;
  readonly body: string;
}

/** A found note as players are sent it, and the vault images its text embeds (whose changes it follows). */
export interface FoundHandout {
  readonly note: FoundNote;
  readonly images: ReadonlySet<string>;
}

/**
 * What players read of the note a link names (a pin's `notePath`, from the map `sourcePath`; a
 * link in a statblock note): the whole note without its frontmatter, or, for `note#heading`, only
 * that heading's section (to the next heading of its level or higher, as Obsidian resolves the
 * link), without the heading's own line, which is the title; `#heading` alone is a heading of the
 * source. What of it is not for players is left out (`noteTextForPlayers`), and so are the addresses
 * set apart from their links, which reading view shows nobody. Null where the note or its
 * heading is gone or is no Markdown.
 */
export async function readPinNote(app: App, notePath: string, sourcePath: string): Promise<NoteReading | null> {
  const file = pinNoteFile(app, notePath, sourcePath);
  if (file === null) return null;
  const { heading } = pinNoteLink(notePath);
  const content = await app.vault.cachedRead(file);
  const part = readNotePart(app, file, heading, content, getFrontMatterInfo(content).contentStart);
  return part === null ? null : { path: file.path, title: part.title, body: withoutDefinitions(part.body).text.trim() };
}

/** What players read of a note, or of the section `heading` opens in it: its title and text; null where it lacks the heading, or the GM's comments hold it. */
export function readNotePart(app: App, file: TFile, heading: string | null, content: string, bodyStart: number): Omit<NoteReading, 'path'> | null {
  const cache = app.metadataCache.getFileCache(file);
  const section = heading === null || cache === null ? null : headingSection(cache, heading);
  if (heading !== null && section === null) return null;
  const body = noteTextForPlayers(content, bodyStart, section?.start ?? bodyStart, section?.end ?? content.length, file.path);
  return body === null ? null : { title: section === null ? textForPlayers(file.basename, file.path) : plainText(section.heading, file.path), body };
}

/** The note file a pin's link names from the map `sourcePath` (`#heading` alone names the map's own note), or null. */
export function pinNoteFile(app: App, notePath: string, sourcePath: string): TFile | null {
  const { linkpath } = pinNoteLink(notePath);
  return noteFile(app, linkpath === '' ? sourcePath : linkpath, sourcePath);
}

/**
 * The text of a heading of the note at `notePath` that `link` names (`#Heading`, or the note's own
 * name with a heading), as `readPinNote` reads it; null for a whole note, another note, or a heading
 * the note lacks. What a statblock's ability names link: players wrote such names before they were
 * refused one, so a link never reaches beyond the character's own note.
 */
export async function readOwnSection(app: App, link: string, notePath: string): Promise<string | null> {
  if (pinNoteLink(link).heading === null) return null;
  const reading = await readPinNote(app, link, notePath);
  return reading?.path === notePath ? reading.body : null;
}

/** A title as players are sent it: one line, cut with an ellipsis where it is longer than a title may be. */
function shownTitle(title: string): string {
  const characters = [...title.replace(/\s+/g, ' ').trim()];
  const cut = characters.length <= MAX_FOUND_TITLE ? characters.join('') : `${characters.slice(0, MAX_FOUND_TITLE - 1).join('')}…`;
  return bookLine(cut, MAX_FOUND_TITLE) ?? '…';
}

/**
 * A reading as players are sent it, as a quest's text is (`questTextParts`): its opening, the whole
 * text where the opening is not all of it, and the vault images its text embeds, each stored for
 * players and named by its id; what the store does not keep is left out.
 */
export async function foundHandout(reading: NoteReading, images: Pick<QuestImages, 'resolve' | 'refOf'>, stored?: AssetStoring): Promise<FoundHandout> {
  const parts = await questTextParts(reading.body);
  const resolved = images.resolve(reading.path, parts.embeds);
  const hashed = await Promise.all(resolved.map((embed) => images.refOf(embed.file)));
  const shown: QuestImage[] = [];
  const paths = new Set<string>();
  for (const [index, { target, width, height, file }] of resolved.entries()) {
    const ref = hashed[index];
    paths.add(file.path);
    const image = ref === null || ref === undefined || stored === undefined ? null : await storedRefOf(stored, ref, { path: file.path }, 'image');
    if (image !== null) shown.push({ target, width, height, image });
  }
  const text = parts.whole === null || stored === undefined ? null : await storedRefOf(stored, parts.whole.ref, { bytes: parts.whole.bytes }, 'text');
  const note: FoundNote = {
    title: shownTitle(reading.title), body: parts.opening,
    ...(text !== null && { text }),
    ...(shown.length > 0 && { images: shown }),
  };
  return { note, images: paths };
}
