import { getFrontMatterInfo, TFile, type App, type EventRef, type TAbstractFile } from 'obsidian';
import { isQuestFrontmatter } from '../campaigns/quests/questProperties';
import { partWithoutComments } from '../campaigns/quests/questText';
import { atlasPlayerSettings, followAtlasSettings } from '../online/gm/atlasLighting.ts';
import type { AssetStoring } from '../online/gm/assets/assetUses.ts';
import type { LinkedReading, NoteLinkGate, NotePlace } from '../online/gm/book/noteLinkGate.ts';
import { foundHandout } from '../online/gm/pins/foundNotes.ts';
import { headingSection } from '../services/noteHeadings';
import { noteFile, pinNoteLink } from '../tools/pinNoteLink';
import { playerText } from './linkedNoteText';
import { QuestImages, type ResolvedEmbed } from './questImages';

/** Whether a note is one a link may open: any note Obsidian has read but a quest, which players get as a quest where the GM shows it. */
function isOpenable(app: App, file: TFile): boolean {
  const cache = app.metadataCache.getFileCache(file);
  return file.extension === 'md' && cache !== null && !isQuestFrontmatter(cache.frontmatter);
}

/** The part of a note a place names, as offsets into it, with its title; null where the note lacks the heading. */
function partOf(app: App, file: TFile, heading: string | null, content: string): { readonly title: string; readonly start: number; readonly end: number } | null {
  if (heading === null) return { title: file.basename, start: getFrontMatterInfo(content).contentStart, end: content.length };
  const cache = app.metadataCache.getFileCache(file);
  const section = cache === null ? null : headingSection(cache, heading);
  return section === null ? null : { title: section.heading, start: section.start, end: section.end ?? content.length };
}

/**
 * The notes links lead to, over the vault: found as Obsidian finds them from the note the link stands
 * in, and read without what a reading view never shows (properties, the GM's comments, the blocks
 * plugins read) and without a name or path of the vault (`playerText`).
 */
export function vaultNoteLinks(app: App): NoteLinkGate {
  const vaultImages = new QuestImages(app);

  const placeOf = (target: string, source: string): NotePlace | null => {
    const { linkpath, heading } = pinNoteLink(target);
    // A note's own text may point at a heading of it, never at the whole of it
    if (heading?.startsWith('^') === true || (linkpath === '' && (source === '' || heading === null))) return null;
    const file = noteFile(app, linkpath === '' ? source : linkpath, source);
    if (file === null || !isOpenable(app, file) || (file.path === source && heading === null)) return null;
    const cache = app.metadataCache.getFileCache(file);
    return heading !== null && (cache === null || headingSection(cache, heading) === null) ? null : { path: file.path, heading };
  };

  const read = async (place: NotePlace, stored: AssetStoring | undefined): Promise<LinkedReading | null> => {
    const file = app.vault.getAbstractFileByPath(place.path);
    if (!(file instanceof TFile) || !isOpenable(app, file)) return null;
    const content = await app.vault.cachedRead(file);
    const part = partOf(app, file, place.heading, content);
    if (part === null) return null;
    const { text, links, images } = playerText(partWithoutComments(content, part.start, part.end), (target) => placeOf(target, file.path));
    const { note } = await foundHandout({ path: file.path, title: part.title, body: text }, {
      resolve: (path, embeds) => embeds.flatMap((embed): ResolvedEmbed[] => {
        const target = images.get(embed.target);
        return target === undefined ? [] : vaultImages.resolve(path, [{ ...embed, target }]).map((found) => ({ ...found, target: embed.target }));
      }),
      refOf: (image) => vaultImages.refOf(image),
    }, stored);
    return { note, links };
  };

  return {
    open: () => atlasPlayerSettings(app).playersOpenNotes === true,
    placeOf,
    read,
    onChange: (listener) => {
      const heard = (file: TAbstractFile): void => {
        if (file instanceof TFile && file.extension === 'md') listener();
      };
      const meta = app.metadataCache.on('changed', heard);
      const refs: EventRef[] = [app.vault.on('create', heard), app.vault.on('delete', heard), app.vault.on('rename', heard)];
      const stopSettings = followAtlasSettings(app, listener);
      return () => {
        app.metadataCache.offref(meta);
        for (const ref of refs) app.vault.offref(ref);
        stopSettings();
      };
    },
  };
}
